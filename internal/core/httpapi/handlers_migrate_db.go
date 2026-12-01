package httpapi

// 数据库迁移端点（迁移导入的第三个页签）：
//
//	POST /api/v1/migrate/db/preview  —— 只读解析源面板元数据库 + 读目标端现有库，给逐库计划
//	POST /api/v1/migrate/db/apply    —— 勾选后经 db-mysql / db-postgres 插件建库、建账号、授权、回读
//
// 契约要点：
//   - 两个端点都要求 system:admin（预览会读目标实例的库列表，应用会写库与账号）。
//   - 预览只读：源文件 os.ReadFile（只读 SQLite 页），目标端只调插件只读方法 databases / instances。
//   - 应用只走插件受控写方法（createDatabase / createUser / grant / dropDatabase / dropUser），
//     本层不拼 SQL、不连数据库、不碰插件进程（G-01）。
//   - 预检失败（参数 / 源文件 / 目标不可用）返回 4xx 且**没有任何写入**；
//     写入开始后的失败返回 200 + applied=false + 完整 steps（含回滚记录），让用户看到已经
//     回滚了什么，而不是只收到一句报错。
//   - 挂点与 siteimport 同策略：server.go 的 New() 里加一行 s.registerMigrateDB()，
//     不改 handlers.go 的 routes()（并行写域）。
//   - 源库口令列不读入（G-30）：预览与结果只标「需重置口令」。

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/pengtang1024/kore/pkg/pluginapi"
)

const (
	// migrateDBPreviewPath / migrateDBApplyPath 是本页签的两个端点。
	migrateDBPreviewPath = "/api/v1/migrate/db/preview"
	migrateDBApplyPath   = "/api/v1/migrate/db/apply"
	// migrateDBMaxBody 是请求体上限；本端点只收路径与勾选列表。
	migrateDBMaxBody = 64 << 10
	// migrateDBPreviewTimeout 覆盖「读源库 + 探测目标实例 + 列现有库」。
	migrateDBPreviewTimeout = 15 * time.Second
	// migrateDBApplyTimeout 覆盖建库 / 建账号 / 授权 / 回读的整条链路。
	migrateDBApplyTimeout = 120 * time.Second
	// migrateDBMaxPathLen 是源文件路径长度上限。
	migrateDBMaxPathLen = 512
)

// migrateDBPreviewRequest 是预览请求（显式 DTO）。
type migrateDBPreviewRequest struct {
	Path     string `json:"path"`
	Panel    string `json:"panel"`    // bt / 1panel / auto（空 = 自动识别）
	Instance string `json:"instance"` // 目标实例名；空 = 取插件里的 default 或第一个可用实例
}

// migrateDBApplyRequestWire 是应用请求（显式 DTO）。
type migrateDBApplyRequestWire struct {
	Path      string               `json:"path"`
	Panel     string               `json:"panel"`
	Instance  string               `json:"instance"`
	Databases []migrateDBSelection `json:"databases"`
}

// registerMigrateDB 注册数据库迁移路由；由 server.go 的 New() 调用。
func (s *Server) registerMigrateDB() {
	s.mux.HandleFunc("POST "+migrateDBPreviewPath, s.handleMigrateDBPreview)
	s.mux.HandleFunc("POST "+migrateDBApplyPath, s.handleMigrateDBApply)
	s.mux.HandleFunc(migrateDBPreviewPath+"/", s.handleNotFound)
	s.mux.HandleFunc(migrateDBApplyPath+"/", s.handleNotFound)
}

// authorizeMigrateDB 要求 system:admin：预览暴露目标实例库清单，应用会写库与账号。
func (s *Server) authorizeMigrateDB(w http.ResponseWriter, r *http.Request, target string) bool {
	if s.auth == nil {
		return true // 探活骨架
	}
	subject, granted := s.capResolver(r)
	if subject == "" {
		writeError(w, http.StatusUnauthorized, pluginapi.E_UNAUTHORIZED, "未授权", "")
		return false
	}
	if !hasCapability(granted, "system:admin") {
		s.auditDenied(subject, "migrate-db", target, "", "缺少 system:admin 特权能力")
		writeError(w, http.StatusUnauthorized, pluginapi.E_UNAUTHORIZED,
			"越权：数据库迁移端点需要 system:admin 能力", "system:admin")
		return false
	}
	return true
}

// readMigrateDBBody 读并做基础形状校验（限长 + 只解析显式字段）。
func readMigrateDBBody(w http.ResponseWriter, r *http.Request, into any) bool {
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, migrateDBMaxBody))
	if err := dec.Decode(into); err != nil {
		writeError(w, http.StatusBadRequest, pluginapi.E_INVALID,
			"请求体不是合法的 JSON", "请从「数据库迁移」页签发起；路径请填源面板元数据库的绝对路径")
		return false
	}
	return true
}

// validateMigrateDBPath 校验源文件路径与面板参数（在打开文件之前）。
func validateMigrateDBPath(w http.ResponseWriter, path, panel string) bool {
	if strings.TrimSpace(path) == "" {
		writeError(w, http.StatusBadRequest, pluginapi.E_INVALID,
			"请填写源面板元数据库文件的绝对路径",
			"宝塔一般是 /www/server/panel/data/default.db；1Panel 是 /opt/1panel/db/1Panel.db")
		return false
	}
	if len(path) > migrateDBMaxPathLen {
		writeError(w, http.StatusBadRequest, pluginapi.E_INVALID, "路径过长", "请直接填到 .db 文件，不要带多余层级")
		return false
	}
	switch strings.ToLower(strings.TrimSpace(panel)) {
	case "", "auto", migrateDBPanelBT, migrateDBPanelOnePanel:
		return true
	default:
		writeError(w, http.StatusBadRequest, pluginapi.E_INVALID,
			"不支持的面板类型", "目前支持宝塔面板与 1Panel；其它面板请导出 SQL 后用数据库插件的导入功能")
		return false
	}
}

// handleMigrateDBPreview 只读解析源库并给出逐库计划（不写任何状态）。
func (s *Server) handleMigrateDBPreview(w http.ResponseWriter, r *http.Request) {
	if !s.authorizeMigrateDB(w, r, "preview") {
		return
	}
	var req migrateDBPreviewRequest
	if !readMigrateDBBody(w, r, &req) {
		return
	}
	if !validateMigrateDBPath(w, req.Path, req.Panel) {
		return
	}
	if s.opts.Backend == nil {
		writeError(w, http.StatusInternalServerError, pluginapi.E_INTERNAL, "插件后端未装配", "")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), migrateDBPreviewTimeout)
	defer cancel()

	src, err := loadPanelDB(req.Path, strings.ToLower(strings.TrimSpace(req.Panel)))
	if err != nil {
		writeError(w, http.StatusBadRequest, pluginapi.E_INVALID, err.Error(),
			"请确认路径指向面板的 SQLite 元数据库（不是 mysql 数据目录）；1Panel 也可在「数据库」页先确认连接已配好")
		return
	}
	ops := pluginMigrateDBOps{backend: s.opts.Backend, requestID: requestIDFrom(r.Context())}
	targets := s.resolveMigrateDBTargets(ctx, src, req.Instance, ops)
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, buildMigrateDBPreview(src, targets))
}

// handleMigrateDBApply 应用勾选的库：预检 → 建库 → 建账号 → 授权 → 回读，失败按逆序回滚。
func (s *Server) handleMigrateDBApply(w http.ResponseWriter, r *http.Request) {
	if !s.authorizeMigrateDB(w, r, "apply") {
		return
	}
	var req migrateDBApplyRequestWire
	if !readMigrateDBBody(w, r, &req) {
		return
	}
	if !validateMigrateDBPath(w, req.Path, req.Panel) {
		return
	}
	if len(req.Databases) > migrateDBMaxDatabases {
		writeError(w, http.StatusBadRequest, pluginapi.E_INVALID,
			fmt.Sprintf("一次最多导入 %d 个库", migrateDBMaxDatabases), "请分批勾选后再试")
		return
	}
	if s.opts.Backend == nil {
		writeError(w, http.StatusInternalServerError, pluginapi.E_INTERNAL, "插件后端未装配", "")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), migrateDBApplyTimeout)
	defer cancel()

	src, err := loadPanelDB(req.Path, strings.ToLower(strings.TrimSpace(req.Panel)))
	if err != nil {
		writeError(w, http.StatusBadRequest, pluginapi.E_INVALID, err.Error(),
			"请确认路径指向面板的 SQLite 元数据库；也确认当前账号可读该文件")
		return
	}
	ops := pluginMigrateDBOps{backend: s.opts.Backend, requestID: requestIDFrom(r.Context())}
	targets := s.resolveMigrateDBTargets(ctx, src, req.Instance, ops)
	targetByEngine := make(map[string]migrateDBTarget, len(targets))
	for _, target := range targets {
		targetByEngine[target.Engine] = target
	}

	body, err := runMigrateDBApply(ctx, src, migrateDBApplyRequest{Databases: req.Databases},
		targetByEngine, ops)
	if err != nil {
		// 预检失败：没有任何写入，按 4xx 返回可读原因。
		writeError(w, http.StatusBadRequest, pluginapi.E_INVALID, "数据库迁移未开始："+err.Error(),
			"请先修正上面的原因再试；本步骤尚未写入目标端")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, body)
}

// resolveMigrateDBTargets 解析源库里出现的每个引擎：插件是否可用、用哪个实例、现有库清单。
func (s *Server) resolveMigrateDBTargets(ctx context.Context, src migrateDBSource, instance string,
	ops migrateDBOps) []migrateDBTarget {
	engines := make([]string, 0, 2)
	seen := make(map[string]struct{}, 2)
	for _, db := range src.Databases {
		if _, ok := seen[db.Engine]; ok {
			continue
		}
		seen[db.Engine] = struct{}{}
		engines = append(engines, db.Engine)
	}
	targets := make([]migrateDBTarget, 0, len(engines))
	for _, engine := range engines {
		targets = append(targets, s.resolveMigrateDBTarget(ctx, engine, instance, ops))
	}
	return targets
}

// resolveMigrateDBTarget 解析单个引擎的目标状态；失败原因写进 Reason/Hint 供前端展示「怎么办」。
func (s *Server) resolveMigrateDBTarget(ctx context.Context, engine, instance string,
	ops migrateDBOps) migrateDBTarget {
	target := migrateDBTarget{Engine: engine, Plugin: migrateDBPluginFor(engine), Instance: instance}
	if target.Plugin == "" {
		target.Reason = "源记录的数据库类型无法识别"
		target.Hint = "请确认源面板版本；也可在数据库插件里手工建库"
		return target
	}
	status, exists, err := s.opts.Backend.Plugin(ctx, target.Plugin)
	if err != nil {
		target.Reason = "读取插件状态失败：" + err.Error()
		target.Hint = "刷新页面重试；持续失败请查「系统」页的插件状态"
		return target
	}
	if !exists {
		target.Reason = "本机没有安装 " + target.Plugin + " 插件"
		target.Hint = "先到「软件商店」安装并启用 " + target.Plugin + "，再回来预览"
		return target
	}
	target.Installed = true
	target.Enabled = status.Enabled
	if !status.Enabled {
		target.Reason = target.Plugin + " 插件已安装但未启用"
		target.Hint = "到「插件管理」启用 " + target.Plugin + "，或先到「数据库」页连一次"
		return target
	}
	instances, err := ops.Instances(ctx, target.Plugin)
	if err != nil {
		target.ReadError = migrateDBErrorText(err)
		target.Reason = "读取 " + target.Plugin + " 的连接失败"
		target.Hint = "到「数据库」页确认插件里的连接能正常连上（默认用第一条可用连接）"
		return target
	}
	chosen := pickMigrateDBInstance(instances, instance)
	if chosen.Name == "" {
		target.Reason = migrateDBEngineLabel(engine) + " 还没有可用的连接"
		target.Hint = "到「数据库」页配置连接（或设置 KORE_MYSQL_* / KORE_PG_* 环境变量）后再预览"
		return target
	}
	target.Instance = chosen.Name
	target.Reachable = chosen.Reachable
	if instance != "" && chosen.Name != instance {
		target.Reason = "连接 " + instance + " 不存在"
		target.Hint = "可选连接：" + migrateDBInstanceNames(instances)
		return target
	}
	if !chosen.Reachable {
		target.Reason = "连接 " + chosen.Name + " 连不上"
		target.Hint = "先在「数据库」页把连接调通；预览必须能读到目标端现有库列表"
		return target
	}
	list, err := ops.ListDatabases(ctx, target.Plugin, target.Instance)
	if err != nil {
		target.ReadError = migrateDBErrorText(err)
		target.Reason = "读取目标端库列表失败"
		target.Hint = "先在「数据库」页确认能正常打开数据库列表，再回来预览"
		return target
	}
	target.Existing = list
	return target
}

// pickMigrateDBInstance 选实例：显式名字优先，其次 default，其次第一个可达实例。
func pickMigrateDBInstance(instances []migrateDBInstance, want string) migrateDBInstance {
	if want != "" {
		for _, inst := range instances {
			if inst.Name == want {
				return inst
			}
		}
		return migrateDBInstance{}
	}
	for _, inst := range instances {
		if inst.Name == "default" {
			return inst
		}
	}
	for _, inst := range instances {
		if inst.Reachable {
			return inst
		}
	}
	if len(instances) > 0 {
		return instances[0]
	}
	return migrateDBInstance{}
}

// migrateDBInstanceNames 拼接实例名列表（给「怎么办」文案）。
func migrateDBInstanceNames(instances []migrateDBInstance) string {
	names := make([]string, 0, len(instances))
	for _, inst := range instances {
		names = append(names, inst.Name)
	}
	if len(names) == 0 {
		return "（无）"
	}
	return strings.Join(names, "、")
}

// migrateDBErrorText 取插件错误的可读文案（去掉协议前缀，保留原始信息）。
func migrateDBErrorText(err error) string {
	var perr *pluginapi.Error
	if errors.As(err, &perr) && strings.TrimSpace(perr.Message) != "" {
		return perr.Message
	}
	return err.Error()
}

// ── 受控写通道：插件 Backend.Invoke 的薄封装 ────────────────────────────────

// pluginMigrateDBOps 是 migrateDBOps 的生产实现：所有动作都走插件方法，参数显式。
type pluginMigrateDBOps struct {
	backend   Backend
	requestID string
}

// call 把显式参数编码后经 Backend.Invoke 转发，返回插件原始 result。
func (o pluginMigrateDBOps) call(ctx context.Context, plugin, method string, params any) (json.RawMessage, error) {
	if o.backend == nil {
		return nil, fmt.Errorf("插件后端未装配")
	}
	raw, err := json.Marshal(params)
	if err != nil {
		return nil, fmt.Errorf("参数编码失败：%w", err)
	}
	return o.backend.Invoke(ctx, plugin, method, json.RawMessage(raw), o.requestID)
}

// instancesParams 是 <plugin>.instances 的入参（空对象 = 列全部实例）。
type instancesParams struct{}

// instanceParams 是 <plugin>.databases 的入参。
type instanceParams struct {
	Instance string `json:"instance"`
}

// instancesResult 是 <plugin>.instances 的结果形状（mysql / pg 同构）。
type instancesResult struct {
	Instances []migrateDBInstance `json:"instances"`
}

// databaseListResult 兼容两侧 databases 结果：mysql 是 []string，pg 是 [{name,...}]。
type databaseListResult struct {
	Databases []json.RawMessage `json:"databases"`
}

// createdResult 是 createDatabase / createUser 的结果形状（created=false 表示已存在）。
type createdResult struct {
	Created bool `json:"created"`
}

// droppedResult 是 dropDatabase / dropUser 的结果形状。
type droppedResult struct {
	Dropped bool `json:"dropped"`
}

// mysqlCreateDatabaseParams 是 db-mysql.createDatabase 的入参。
type mysqlCreateDatabaseParams struct {
	Instance  string `json:"instance"`
	Name      string `json:"name"`
	Charset   string `json:"charset"`
	Collation string `json:"collation"`
}

// pgCreateDatabaseParams 是 db-postgres.createDatabase 的入参。
type pgCreateDatabaseParams struct {
	Instance string `json:"instance"`
	Name     string `json:"name"`
}

// mysqlCreateUserParams 是 db-mysql.createUser 的入参（口令只在本次调用里出现，不落日志）。
type mysqlCreateUserParams struct {
	Instance string `json:"instance"`
	User     string `json:"user"`
	Host     string `json:"host"`
	Password string `json:"password"`
}

// pgCreateUserParams 是 db-postgres.createUser 的入参。
type pgCreateUserParams struct {
	Instance string `json:"instance"`
	User     string `json:"user"`
	Password string `json:"password"`
}

// mysqlGrantParams 是 db-mysql.grant 的入参。
type mysqlGrantParams struct {
	Instance   string   `json:"instance"`
	User       string   `json:"user"`
	Host       string   `json:"host"`
	Database   string   `json:"database"`
	Privileges []string `json:"privileges"`
}

// pgGrantParams 是 db-postgres.grant 的入参。
type pgGrantParams struct {
	Instance   string   `json:"instance"`
	User       string   `json:"user"`
	Database   string   `json:"database"`
	Privileges []string `json:"privileges"`
}

// dropDatabaseParams 是两侧 dropDatabase 的入参（confirm 必须 true）。
type dropDatabaseParams struct {
	Instance string `json:"instance"`
	Name     string `json:"name"`
	Confirm  bool   `json:"confirm"`
}

// mysqlDropUserParams 是 db-mysql.dropUser 的入参。
type mysqlDropUserParams struct {
	Instance string `json:"instance"`
	User     string `json:"user"`
	Host     string `json:"host"`
	Confirm  bool   `json:"confirm"`
}

// pgDropUserParams 是 db-postgres.dropUser 的入参。
type pgDropUserParams struct {
	Instance string `json:"instance"`
	User     string `json:"user"`
	Confirm  bool   `json:"confirm"`
}

// Instances 列目标插件的实例与连通性。
func (o pluginMigrateDBOps) Instances(ctx context.Context, plugin string) ([]migrateDBInstance, error) {
	raw, err := o.call(ctx, plugin, plugin+".instances", instancesParams{})
	if err != nil {
		return nil, err
	}
	var out instancesResult
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, fmt.Errorf("解析 %s.instances 结果失败：%w", plugin, err)
	}
	return out.Instances, nil
}

// ListDatabases 列目标端现有库（mysql: []string / pg: [{name}]，两种形状都收）。
func (o pluginMigrateDBOps) ListDatabases(ctx context.Context, plugin, instance string) ([]string, error) {
	raw, err := o.call(ctx, plugin, plugin+".databases", instanceParams{Instance: instance})
	if err != nil {
		return nil, err
	}
	var out databaseListResult
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, fmt.Errorf("解析 %s.databases 结果失败：%w", plugin, err)
	}
	names := make([]string, 0, len(out.Databases))
	for _, item := range out.Databases {
		trimmed := bytes.TrimSpace(item)
		if len(trimmed) == 0 {
			continue
		}
		switch trimmed[0] {
		case '"':
			var name string
			if err := json.Unmarshal(trimmed, &name); err == nil && name != "" {
				names = append(names, name)
			}
		case '{':
			var row struct {
				Name string `json:"name"`
			}
			if err := json.Unmarshal(trimmed, &row); err == nil && row.Name != "" {
				names = append(names, row.Name)
			}
		}
	}
	return names, nil
}

// CreateDatabase 建库；created=false 表示目标端已存在（插件先查后建）。
func (o pluginMigrateDBOps) CreateDatabase(ctx context.Context, plugin, instance, engine, name, charset string) (bool, error) {
	var params any
	switch engine {
	case migrateDBEngineMySQL:
		params = mysqlCreateDatabaseParams{Instance: instance, Name: name, Charset: charset}
	case migrateDBEnginePostgres:
		params = pgCreateDatabaseParams{Instance: instance, Name: name}
	default:
		return false, fmt.Errorf("不支持的引擎 %q", engine)
	}
	raw, err := o.call(ctx, plugin, plugin+".createDatabase", params)
	if err != nil {
		return false, err
	}
	var out createdResult
	if err := json.Unmarshal(raw, &out); err != nil {
		return false, fmt.Errorf("解析 %s.createDatabase 结果失败：%w", plugin, err)
	}
	return out.Created, nil
}

// CreateUser 建账号；created=false 表示账号已存在（插件不改既有口令）。
func (o pluginMigrateDBOps) CreateUser(ctx context.Context, plugin, instance, engine, user, host, password string) (bool, error) {
	var params any
	switch engine {
	case migrateDBEngineMySQL:
		params = mysqlCreateUserParams{Instance: instance, User: user, Host: host, Password: password}
	case migrateDBEnginePostgres:
		params = pgCreateUserParams{Instance: instance, User: user, Password: password}
	default:
		return false, fmt.Errorf("不支持的引擎 %q", engine)
	}
	raw, err := o.call(ctx, plugin, plugin+".createUser", params)
	if err != nil {
		return false, err
	}
	var out createdResult
	if err := json.Unmarshal(raw, &out); err != nil {
		return false, fmt.Errorf("解析 %s.createUser 结果失败：%w", plugin, err)
	}
	return out.Created, nil
}

// Grant 给账号授权（库级；权限集合在 siteimport_db.go 里按引擎固定）。
func (o pluginMigrateDBOps) Grant(ctx context.Context, plugin, instance, engine, user, host, database string,
	privileges []string) error {
	var params any
	switch engine {
	case migrateDBEngineMySQL:
		params = mysqlGrantParams{Instance: instance, User: user, Host: host, Database: database, Privileges: privileges}
	case migrateDBEnginePostgres:
		params = pgGrantParams{Instance: instance, User: user, Database: database, Privileges: privileges}
	default:
		return fmt.Errorf("不支持的引擎 %q", engine)
	}
	_, err := o.call(ctx, plugin, plugin+".grant", params)
	return err
}

// DropDatabase 回滚删库（confirm=true 是插件的强制参数）。
func (o pluginMigrateDBOps) DropDatabase(ctx context.Context, plugin, instance, name string) error {
	raw, err := o.call(ctx, plugin, plugin+".dropDatabase",
		dropDatabaseParams{Instance: instance, Name: name, Confirm: true})
	if err != nil {
		return err
	}
	var out droppedResult
	if err := json.Unmarshal(raw, &out); err != nil {
		return fmt.Errorf("解析 %s.dropDatabase 结果失败：%w", plugin, err)
	}
	return nil
}

// DropUser 回滚删账号（confirm=true 是插件的强制参数）。
func (o pluginMigrateDBOps) DropUser(ctx context.Context, plugin, instance, engine, user, host string) error {
	var params any
	switch engine {
	case migrateDBEngineMySQL:
		params = mysqlDropUserParams{Instance: instance, User: user, Host: host, Confirm: true}
	case migrateDBEnginePostgres:
		params = pgDropUserParams{Instance: instance, User: user, Confirm: true}
	default:
		return fmt.Errorf("不支持的引擎 %q", engine)
	}
	raw, err := o.call(ctx, plugin, plugin+".dropUser", params)
	if err != nil {
		return err
	}
	var out droppedResult
	if err := json.Unmarshal(raw, &out); err != nil {
		return fmt.Errorf("解析 %s.dropUser 结果失败：%w", plugin, err)
	}
	return nil
}

// 编译期断言：生产实现必须满足迁移编排的窄接口。
var _ migrateDBOps = pluginMigrateDBOps{}
