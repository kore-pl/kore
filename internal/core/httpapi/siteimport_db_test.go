package httpapi

// 数据库迁移（siteimport_db.go / handlers_migrate_db.go）的测试：
//   - 解析：真实 sqlite3 生成的宝塔 / 1Panel 元数据库 fixture（page_size=512，口令是假值），
//     外加损坏文件、空库、非 SQLite 文件三类反例；
//   - 预览：可搬 / 已存在 / 不可搬三类状态与原因；
//   - 应用：成功链路（建库 → 建账号 → 授权 → 回读）、幂等（已存在跳过）、失败回滚；
//   - HTTP：路由注册 + 预览/应用的请求校验与响应形状（fake Backend）；
//   - E2E：docker mysql:8 / postgres:16 真跑建库/建账号/授权/回读，docker 或镜像不可用时
//     skip 并打印原因；设 KORE_MIGDB_E2E=0 可显式关闭。

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// 真实 sqlite3 生成的宝塔 data/default.db 样本：databases 表内联账号（口令列是假值，
// 本功能完全不读该列），另有 logs 表与 sqlite_sequence 作为「非库表要被跳过」的干扰项。
const migrateDBFixtureBT = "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"

// 1Panel db/1Panel.db 样本：databases + database_users（database_id 关联）+ 一条系统库记录，
// 同时包含 mysql 与 postgres 两种类型的库。
const migrateDBFixtureOnePanel = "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"

// 空库：建表后删表，sqlite_master 为空。
const migrateDBFixtureEmpty = "U1FMaXRlIGZvcm1hdCAzAAIAAQEAQCAgAAAAAgAAAAIAAAACAAAAAQAAAAIAAAAEAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAC56cQ0AAAAAAgAAAdUAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=="

func writeMigrateDBFixture(t *testing.T, name, encoded string) string {
	t.Helper()
	raw, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		t.Fatalf("fixture %s base64 解码失败: %v", name, err)
	}
	return writeMigrateDBRaw(t, name, raw)
}

func writeMigrateDBRaw(t *testing.T, name string, raw []byte) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), name)
	if err := os.WriteFile(path, raw, 0o600); err != nil {
		t.Fatalf("写 fixture %s 失败: %v", name, err)
	}
	return path
}

func readMigrateDBFixture(t *testing.T, encoded string) []byte {
	t.Helper()
	raw, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		t.Fatalf("fixture base64 解码失败: %v", err)
	}
	return raw
}

// findMigrateDB 按库名取解析结果（测试辅助）。
func findMigrateDB(src migrateDBSource, name string) (migrateDBSourceDatabase, bool) {
	for _, db := range src.Databases {
		if db.Name == name {
			return db, true
		}
	}
	return migrateDBSourceDatabase{}, false
}

// TestLoadPanelDBBT 覆盖宝塔样本：内联账号、字符集、非库表跳过、口令不进入结构。
func TestLoadPanelDBBT(t *testing.T) {
	path := writeMigrateDBFixture(t, "default.db", migrateDBFixtureBT)
	src, err := loadPanelDB(path, "")
	if err != nil {
		t.Fatalf("解析宝塔样本失败: %v", err)
	}
	if src.Panel != migrateDBPanelBT || src.PanelLabel != "宝塔面板" {
		t.Fatalf("面板识别错误: panel=%q label=%q", src.Panel, src.PanelLabel)
	}
	if len(src.Databases) != 3 {
		t.Fatalf("库数量=%d，期望 3：%+v", len(src.Databases), src.Databases)
	}
	shop, ok := findMigrateDB(src, "shop_db")
	if !ok {
		t.Fatal("没有解析出 shop_db")
	}
	if shop.Engine != migrateDBEngineMySQL {
		t.Fatalf("shop_db 引擎=%q，期望 mysql", shop.Engine)
	}
	if shop.Charset != "utf8mb4" {
		t.Fatalf("shop_db 字符集=%q，期望 utf8mb4", shop.Charset)
	}
	if len(shop.Users) != 1 || shop.Users[0].Name != "shop_user" {
		t.Fatalf("shop_db 账号=%+v，期望只有 shop_user", shop.Users)
	}
	order, ok := findMigrateDB(src, "order_db")
	if !ok {
		t.Fatal("没有解析出 order_db")
	}
	if len(order.Users) != 0 {
		t.Fatalf("order_db 不该有账号: %+v", order.Users)
	}
	// 口令列是硬红线：解析结构里不能出现口令值，也不能出现 password 字段。
	encoded, err := json.Marshal(src)
	if err != nil {
		t.Fatalf("序列化解析结果失败: %v", err)
	}
	if strings.Contains(string(encoded), "BT_SECRET") {
		t.Fatalf("解析结果含源库口令值（G-30 违规）：%s", encoded)
	}
	if strings.Contains(string(encoded), "password") {
		t.Fatalf("解析结果含 password 字段（G-30 违规）：%s", encoded)
	}
}

// TestLoadPanelDBOnePanel 覆盖 1Panel 样本：按 database_id 关联账号、按行识别引擎、系统库过滤。
func TestLoadPanelDBOnePanel(t *testing.T) {
	path := writeMigrateDBFixture(t, "1Panel.db", migrateDBFixtureOnePanel)
	src, err := loadPanelDB(path, "")
	if err != nil {
		t.Fatalf("解析 1Panel 样本失败: %v", err)
	}
	if src.Panel != migrateDBPanelOnePanel {
		t.Fatalf("面板识别=%q，期望 1panel（database_users 表）", src.Panel)
	}
	if len(src.Databases) != 2 {
		t.Fatalf("库数量=%d，期望 2（系统库要被过滤）：%+v", len(src.Databases), src.Databases)
	}
	app, ok := findMigrateDB(src, "appdb")
	if !ok {
		t.Fatal("没有解析出 appdb")
	}
	if app.Engine != migrateDBEngineMySQL || len(app.Users) != 1 || app.Users[0].Name != "app_user" {
		t.Fatalf("appdb 解析错误: %+v", app)
	}
	if app.Users[0].Host != "localhost" {
		t.Fatalf("appdb 账号 host=%q，期望 localhost", app.Users[0].Host)
	}
	analytics, ok := findMigrateDB(src, "analytics")
	if !ok {
		t.Fatal("没有解析出 analytics")
	}
	if analytics.Engine != migrateDBEnginePostgres {
		t.Fatalf("analytics 引擎=%q，期望 postgres", analytics.Engine)
	}
	if len(analytics.Users) != 1 || analytics.Users[0].Name != "ana_user" {
		t.Fatalf("analytics 账号关联错误: %+v", analytics.Users)
	}
	if _, hit := findMigrateDB(src, "information_schema"); hit {
		t.Fatal("系统库 information_schema 不该出现在结果里")
	}
}

// TestLoadPanelDBCorruptAndEmpty 覆盖损坏文件、空库、非 SQLite 三类反例。
func TestLoadPanelDBCorruptAndEmpty(t *testing.T) {
	raw := readMigrateDBFixture(t, migrateDBFixtureBT)

	// 只有 60 字节：连 100 字节文件头都不够。
	short := writeMigrateDBRaw(t, "short.db", raw[:60])
	if _, err := loadPanelDB(short, ""); err == nil || !strings.Contains(err.Error(), "SQLite") {
		t.Fatalf("截断文件应报不是 SQLite：err=%v", err)
	}

	// header 完整但页被截断：页数不足。
	truncated := writeMigrateDBRaw(t, "truncated.db", raw[:120])
	if _, err := loadPanelDB(truncated, ""); err == nil {
		t.Fatal("截断到 120 字节的文件应报错")
	}

	// 非 SQLite 文件：魔数不对。
	notSQLite := writeMigrateDBRaw(t, "notes.db", []byte(strings.Repeat("not a database ", 20)))
	if _, err := loadPanelDB(notSQLite, ""); err == nil || !strings.Contains(err.Error(), "SQLite format 3") {
		t.Fatalf("非 SQLite 文件应报魔数错误：err=%v", err)
	}

	// 空库：能打开，但没有表 → 给「没有任何表」的提示而不是报错。
	emptyPath := writeMigrateDBFixture(t, "empty.db", migrateDBFixtureEmpty)
	src, err := loadPanelDB(emptyPath, "")
	if err != nil {
		t.Fatalf("空库不该报错: %v", err)
	}
	if len(src.Databases) != 0 {
		t.Fatalf("空库不该有库记录: %+v", src.Databases)
	}
	joined := strings.Join(src.Warnings, "；")
	if !strings.Contains(joined, "没有任何表") {
		t.Fatalf("空库应给可读提示，实际 warnings=%q", joined)
	}

	// 相对路径：先提示绝对路径，不去猜 cwd。
	if _, err := loadPanelDB("data/default.db", ""); err == nil || !strings.Contains(err.Error(), "绝对路径") {
		t.Fatalf("相对路径应要求绝对路径：err=%v", err)
	}
}

// TestParseSQLiteColumns 覆盖 CREATE TABLE 列名解析（引号、方括号、表级约束）。
func TestParseSQLiteColumns(t *testing.T) {
	cases := []struct {
		sql  string
		want []string
	}{
		{"CREATE TABLE t (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT)", []string{"id", "name"}},
		{"CREATE TABLE \"t\" (\"a b\" TEXT, `c` BLOB, [d] INT)", []string{"a b", "c", "d"}},
		{"CREATE TABLE t (id INT, PRIMARY KEY (id))", []string{"id"}},
		{"CREATE TABLE t (id INT, CONSTRAINT pk PRIMARY KEY (id), UNIQUE (id))", []string{"id"}},
		{"CREATE TABLE t (amount DECIMAL(10,2), label TEXT)", []string{"amount", "label"}},
	}
	for _, tc := range cases {
		got := parseSQLiteColumns(tc.sql)
		if strings.Join(got, ",") != strings.Join(tc.want, ",") {
			t.Fatalf("parseSQLiteColumns(%q)=%v，期望 %v", tc.sql, got, tc.want)
		}
	}
}

// TestBuildMigrateDBPreview 覆盖三类状态：可搬 / 已存在 / 不可搬（含原因与怎么办）。
func TestBuildMigrateDBPreview(t *testing.T) {
	src := migrateDBSource{
		Panel: migrateDBPanelBT, PanelLabel: "宝塔面板",
		Databases: []migrateDBSourceDatabase{
			{Name: "shop_db", Engine: migrateDBEngineMySQL, Charset: "utf8mb4",
				Users: []migrateDBSourceUser{{Name: "shop_user"}}},
			{Name: "new_db", Engine: migrateDBEngineMySQL, Charset: "utf8mb4"},
			{Name: "bad-name", Engine: migrateDBEngineMySQL},
			{Name: "ana_db", Engine: migrateDBEnginePostgres},
		},
	}
	targets := []migrateDBTarget{
		{Engine: migrateDBEngineMySQL, Plugin: "db-mysql", Installed: true, Enabled: true,
			Instance: "default", Reachable: true, Existing: []string{"shop_db"}},
		{Engine: migrateDBEnginePostgres, Plugin: "db-postgres", Reason: "本机没有安装 db-postgres 插件"},
	}
	preview := buildMigrateDBPreview(src, targets)
	status := map[string]string{}
	for _, item := range preview.Databases {
		status[item.Name] = item.Status
		if item.Status == migrateDBStatusBlocked && (item.Reason == "" || item.Hint == "") {
			t.Fatalf("不可搬项必须同时给原因与怎么办: %+v", item)
		}
	}
	if status["shop_db"] != migrateDBStatusExists {
		t.Fatalf("shop_db 状态=%q，期望 exists", status["shop_db"])
	}
	if status["new_db"] != migrateDBStatusReady {
		t.Fatalf("new_db 状态=%q，期望 ready：%+v", status["new_db"], preview.Databases)
	}
	if status["bad-name"] != migrateDBStatusBlocked {
		t.Fatalf("bad-name 状态=%q，期望 blocked", status["bad-name"])
	}
	if status["ana_db"] != migrateDBStatusBlocked {
		t.Fatalf("ana_db 状态=%q，期望 blocked（插件未装）", status["ana_db"])
	}
	if preview.ReadyCount != 1 {
		t.Fatalf("ReadyCount=%d，期望 1", preview.ReadyCount)
	}
	// 账号计划：口令只标需重置，且给出默认授权集合。
	for _, item := range preview.Databases {
		if item.Name != "shop_db" {
			continue
		}
		if len(item.Users) != 1 || !item.Users[0].PasswordReset || len(item.Users[0].Privileges) == 0 {
			t.Fatalf("账号计划不完整: %+v", item.Users)
		}
	}
}

// ── fake 目标端（单元测试） ────────────────────────────────────────────────

type fakeMigrateDBOps struct {
	instances     []migrateDBInstance
	existing      map[string][]string
	existingUsers map[string]bool
	createDBErr   map[string]error
	createUserErr map[string]error
	grantErr      map[string]error
	dropErr       map[string]error
	createdDBs    map[string]bool
	createdUsers  map[string]bool
	createDBCalls int
	createUserCnt int
	grantCalls    int
	dropCalls     int
}

func newFakeMigrateDBOps() *fakeMigrateDBOps {
	return &fakeMigrateDBOps{
		instances:     []migrateDBInstance{{Name: "default", Reachable: true}},
		existing:      map[string][]string{"db-mysql": {}},
		existingUsers: map[string]bool{},
		createDBErr:   map[string]error{},
		createUserErr: map[string]error{},
		grantErr:      map[string]error{},
		dropErr:       map[string]error{},
		createdDBs:    map[string]bool{},
		createdUsers:  map[string]bool{},
	}
}

func (f *fakeMigrateDBOps) Instances(ctx context.Context, plugin string) ([]migrateDBInstance, error) {
	return f.instances, nil
}

func (f *fakeMigrateDBOps) ListDatabases(ctx context.Context, plugin, instance string) ([]string, error) {
	out := append([]string{}, f.existing[plugin]...)
	for name := range f.createdDBs {
		out = append(out, name)
	}
	return out, nil
}

func (f *fakeMigrateDBOps) CreateDatabase(ctx context.Context, plugin, instance, engine, name, charset string) (bool, error) {
	f.createDBCalls++
	if err := f.createDBErr[name]; err != nil {
		return false, err
	}
	for _, have := range f.existing[plugin] {
		if have == name {
			return false, nil
		}
	}
	if f.createdDBs[name] {
		return false, nil
	}
	f.createdDBs[name] = true
	return true, nil
}

func (f *fakeMigrateDBOps) CreateUser(ctx context.Context, plugin, instance, engine, user, host, password string) (bool, error) {
	f.createUserCnt++
	if password == "" {
		return false, errors.New("测试替身：口令不能为空")
	}
	if err := f.createUserErr[user]; err != nil {
		return false, err
	}
	if f.existingUsers[user] || f.createdUsers[user] {
		return false, nil
	}
	f.createdUsers[user] = true
	return true, nil
}

func (f *fakeMigrateDBOps) Grant(ctx context.Context, plugin, instance, engine, user, host, database string, privileges []string) error {
	f.grantCalls++
	return f.grantErr[user]
}

func (f *fakeMigrateDBOps) DropDatabase(ctx context.Context, plugin, instance, name string) error {
	f.dropCalls++
	if err := f.dropErr[name]; err != nil {
		return err
	}
	delete(f.createdDBs, name)
	return nil
}

func (f *fakeMigrateDBOps) DropUser(ctx context.Context, plugin, instance, engine, user, host string) error {
	f.dropCalls++
	if err := f.dropErr[user]; err != nil {
		return err
	}
	delete(f.createdUsers, user)
	return nil
}

// applyFixtureSource 是应用测试共用的源数据（两库两账号）。
func applyFixtureSource() migrateDBSource {
	return migrateDBSource{
		Panel: migrateDBPanelBT, PanelLabel: "宝塔面板", Path: "/www/server/panel/data/default.db",
		Databases: []migrateDBSourceDatabase{
			{Name: "shop_db", Engine: migrateDBEngineMySQL, Charset: "utf8mb4",
				Users: []migrateDBSourceUser{{Name: "shop_user"}}},
			{Name: "blog_db", Engine: migrateDBEngineMySQL, Charset: "utf8mb4",
				Users: []migrateDBSourceUser{{Name: "blog_user"}}},
		},
	}
}

func mysqlTarget() map[string]migrateDBTarget {
	return map[string]migrateDBTarget{
		migrateDBEngineMySQL: {Engine: migrateDBEngineMySQL, Plugin: "db-mysql",
			Installed: true, Enabled: true, Instance: "default", Reachable: true},
	}
}

func selections(names ...string) []migrateDBSelection {
	out := make([]migrateDBSelection, 0, len(names))
	for _, name := range names {
		out = append(out, migrateDBSelection{Name: name, Engine: migrateDBEngineMySQL})
	}
	return out
}

// TestRunMigrateDBApplySuccess 覆盖成功链路：建库 → 建账号 → 授权 → 回读。
func TestRunMigrateDBApplySuccess(t *testing.T) {
	ops := newFakeMigrateDBOps()
	body, err := runMigrateDBApply(context.Background(), applyFixtureSource(),
		migrateDBApplyRequest{Databases: selections("shop_db", "blog_db")}, mysqlTarget(), ops)
	if err != nil {
		t.Fatalf("应用不该失败: %v", err)
	}
	if !body.Applied {
		t.Fatalf("Applied=false：%s", body.Message)
	}
	if strings.Join(body.CreatedDatabases, ",") != "shop_db,blog_db" {
		t.Fatalf("CreatedDatabases=%v", body.CreatedDatabases)
	}
	if strings.Join(body.CreatedUsers, ",") != "shop_user,blog_user" {
		t.Fatalf("CreatedUsers=%v", body.CreatedUsers)
	}
	if ops.grantCalls != 2 {
		t.Fatalf("授权次数=%d，期望 2", ops.grantCalls)
	}
	kinds := map[string]int{}
	readback := map[string]string{}
	for _, step := range body.Steps {
		kinds[step.Kind]++
		if step.Kind == "readback" {
			readback[step.Target] = step.Readback
		}
	}
	if kinds["database"] != 2 || kinds["user"] != 2 || kinds["grant"] != 2 || kinds["readback"] != 2 {
		t.Fatalf("步骤分布不对: %+v", kinds)
	}
	if readback["shop_db"] != "exists" || readback["blog_db"] != "exists" {
		t.Fatalf("回读结果不对: %+v", readback)
	}
	if len(body.ManualSteps) == 0 || !strings.Contains(strings.Join(body.ManualSteps, "；"), "重置口令") {
		t.Fatalf("结果必须提示重置口令: %+v", body.ManualSteps)
	}
}

// TestRunMigrateDBApplyIdempotent 覆盖幂等：已存在的库/账号一律跳过，不重复建、不补授权。
func TestRunMigrateDBApplyIdempotent(t *testing.T) {
	ops := newFakeMigrateDBOps()
	ops.existing["db-mysql"] = []string{"shop_db"}
	ops.existingUsers["blog_user"] = true

	body, err := runMigrateDBApply(context.Background(), applyFixtureSource(),
		migrateDBApplyRequest{Databases: selections("shop_db", "blog_db")}, mysqlTarget(), ops)
	if err != nil {
		t.Fatalf("幂等应用不该失败: %v", err)
	}
	if !body.Applied {
		t.Fatalf("Applied=false：%s", body.Message)
	}
	if len(body.CreatedDatabases) != 1 || body.CreatedDatabases[0] != "blog_db" {
		t.Fatalf("应只新建 blog_db，实际 %v", body.CreatedDatabases)
	}
	if len(body.Skipped) != 1 || body.Skipped[0] != "shop_db" {
		t.Fatalf("应跳过 shop_db，实际 %v", body.Skipped)
	}
	if ops.grantCalls != 0 {
		t.Fatalf("账号已存在时不该补授权，实际 %d 次", ops.grantCalls)
	}

	// 再跑一次：目标端已全部存在 → 全部跳过，不建任何对象。
	ops2 := newFakeMigrateDBOps()
	ops2.existing["db-mysql"] = []string{"shop_db", "blog_db"}
	body2, err := runMigrateDBApply(context.Background(), applyFixtureSource(),
		migrateDBApplyRequest{Databases: selections("shop_db", "blog_db")}, mysqlTarget(), ops2)
	if err != nil {
		t.Fatalf("第二次应用不该失败: %v", err)
	}
	if !body2.Applied || len(body2.CreatedDatabases) != 0 || ops2.createDBCalls != 0 {
		t.Fatalf("第二次应用应全部跳过: body=%+v createCalls=%d", body2, ops2.createDBCalls)
	}
}

// TestRunMigrateDBApplyRollback 覆盖失败回滚：建第二个库失败时，把已建的第一个库删掉。
func TestRunMigrateDBApplyRollback(t *testing.T) {
	ops := newFakeMigrateDBOps()
	ops.createDBErr["blog_db"] = errors.New("模拟建库失败")
	body, err := runMigrateDBApply(context.Background(), applyFixtureSource(),
		migrateDBApplyRequest{Databases: selections("shop_db", "blog_db")}, mysqlTarget(), ops)
	if err != nil {
		t.Fatalf("写入开始后的失败应由 body 承载，不该返回 error: %v", err)
	}
	if body.Applied {
		t.Fatal("失败时 Applied 必须为 false")
	}
	if body.RolledBack != 1 {
		t.Fatalf("RolledBack=%d，期望 1（shop_db）", body.RolledBack)
	}
	if ops.createdDBs["shop_db"] {
		t.Fatal("回滚后 shop_db 不该还在目标端")
	}
	if !strings.Contains(body.Message, "回滚") {
		t.Fatalf("失败信息要说明回滚: %s", body.Message)
	}
	rolled := 0
	for _, step := range body.Steps {
		if step.Kind == "rollback" && step.OK {
			rolled++
		}
	}
	if rolled != 1 {
		t.Fatalf("回滚步骤数=%d，期望 1", rolled)
	}
}

// TestRunMigrateDBApplyRollbackGrant 覆盖授权失败回滚：已建账号与库都要删掉。
func TestRunMigrateDBApplyRollbackGrant(t *testing.T) {
	ops := newFakeMigrateDBOps()
	ops.grantErr["shop_user"] = errors.New("模拟授权失败")
	body, err := runMigrateDBApply(context.Background(), applyFixtureSource(),
		migrateDBApplyRequest{Databases: selections("shop_db")}, mysqlTarget(), ops)
	if err != nil {
		t.Fatalf("授权失败应由 body 承载: %v", err)
	}
	if body.Applied || body.RolledBack != 2 {
		t.Fatalf("应回滚账号+库共 2 个：applied=%t rolled=%d msg=%s", body.Applied, body.RolledBack, body.Message)
	}
	if ops.createdDBs["shop_db"] || ops.createdUsers["shop_user"] {
		t.Fatalf("回滚不彻底: dbs=%v users=%v", ops.createdDBs, ops.createdUsers)
	}
}

// TestRunMigrateDBApplyPrecheck 覆盖预检失败：目标插件不可用时一笔都不写。
func TestRunMigrateDBApplyPrecheck(t *testing.T) {
	ops := newFakeMigrateDBOps()
	targets := map[string]migrateDBTarget{
		migrateDBEngineMySQL: {Engine: migrateDBEngineMySQL, Plugin: "db-mysql",
			Reason: "本机没有安装 db-mysql 插件"},
	}
	_, err := runMigrateDBApply(context.Background(), applyFixtureSource(),
		migrateDBApplyRequest{Databases: selections("shop_db")}, targets, ops)
	if err == nil {
		t.Fatal("目标不可用应在预检阶段报错")
	}
	if ops.createDBCalls != 0 || ops.grantCalls != 0 {
		t.Fatalf("预检失败不该写任何对象: create=%d grant=%d", ops.createDBCalls, ops.grantCalls)
	}

	// 勾选了源库里不存在的库：也要在写之前拒绝。
	ops2 := newFakeMigrateDBOps()
	if _, err := runMigrateDBApply(context.Background(), applyFixtureSource(),
		migrateDBApplyRequest{Databases: selections("missing_db")}, mysqlTarget(), ops2); err == nil {
		t.Fatal("勾选不存在的库应报错")
	}
	if ops2.createDBCalls != 0 {
		t.Fatalf("勾选不存在的库不该写: %d", ops2.createDBCalls)
	}
}

// ── fake Backend（HTTP 路由测试） ──────────────────────────────────────────

type fakeMigrateDBBackend struct {
	ops     *fakeMigrateDBOps
	plugins map[string]PluginStatus
}

func (b *fakeMigrateDBBackend) Plugins(ctx context.Context) ([]PluginStatus, error) {
	out := make([]PluginStatus, 0, len(b.plugins))
	for _, p := range b.plugins {
		out = append(out, p)
	}
	return out, nil
}

func (b *fakeMigrateDBBackend) Plugin(ctx context.Context, id string) (PluginStatus, bool, error) {
	p, ok := b.plugins[id]
	return p, ok, nil
}

func (b *fakeMigrateDBBackend) Enable(ctx context.Context, id string) error  { return nil }
func (b *fakeMigrateDBBackend) Disable(ctx context.Context, id string) error { return nil }
func (b *fakeMigrateDBBackend) Stats(ctx context.Context) (SupervisorStats, error) {
	return SupervisorStats{}, nil
}

func (b *fakeMigrateDBBackend) Invoke(ctx context.Context, plugin, method string, params json.RawMessage, reqID string) (json.RawMessage, error) {
	switch method {
	case plugin + ".instances":
		return json.Marshal(instancesResult{Instances: b.ops.instances})
	case plugin + ".databases":
		var p instanceParams
		_ = json.Unmarshal(params, &p)
		list, err := b.ops.ListDatabases(ctx, plugin, p.Instance)
		if err != nil {
			return nil, err
		}
		if plugin == "db-postgres" {
			rows := make([]map[string]string, 0, len(list))
			for _, name := range list {
				rows = append(rows, map[string]string{"name": name})
			}
			return json.Marshal(map[string]any{"databases": rows})
		}
		return json.Marshal(map[string]any{"databases": list})
	case plugin + ".createDatabase":
		var p struct {
			Name    string `json:"name"`
			Charset string `json:"charset"`
		}
		_ = json.Unmarshal(params, &p)
		created, err := b.ops.CreateDatabase(ctx, plugin, "default", plugin, p.Name, p.Charset)
		if err != nil {
			return nil, err
		}
		return json.Marshal(createdResult{Created: created})
	case plugin + ".createUser":
		var p struct {
			User     string `json:"user"`
			Host     string `json:"host"`
			Password string `json:"password"`
		}
		_ = json.Unmarshal(params, &p)
		created, err := b.ops.CreateUser(ctx, plugin, "default", plugin, p.User, p.Host, p.Password)
		if err != nil {
			return nil, err
		}
		return json.Marshal(createdResult{Created: created})
	case plugin + ".grant":
		var p struct {
			User       string   `json:"user"`
			Host       string   `json:"host"`
			Database   string   `json:"database"`
			Privileges []string `json:"privileges"`
		}
		_ = json.Unmarshal(params, &p)
		if err := b.ops.Grant(ctx, plugin, "default", plugin, p.User, p.Host, p.Database, p.Privileges); err != nil {
			return nil, err
		}
		return json.Marshal(map[string]any{"granted": true})
	case plugin + ".dropDatabase":
		var p struct {
			Name string `json:"name"`
		}
		_ = json.Unmarshal(params, &p)
		if err := b.ops.DropDatabase(ctx, plugin, "default", p.Name); err != nil {
			return nil, err
		}
		return json.Marshal(droppedResult{Dropped: true})
	case plugin + ".dropUser":
		var p struct {
			User string `json:"user"`
			Host string `json:"host"`
		}
		_ = json.Unmarshal(params, &p)
		if err := b.ops.DropUser(ctx, plugin, "default", plugin, p.User, p.Host); err != nil {
			return nil, err
		}
		return json.Marshal(droppedResult{Dropped: true})
	default:
		return nil, fmt.Errorf("fake backend 不认方法 %s", method)
	}
}

// newMigrateDBTestServer 组装仅装配 fake Backend 的服务器；路由由 New() 内的
// registerMigrateDB() 统一挂载（task-192 接线），测试不再手动重复注册（否则同 pattern panic）。
func newMigrateDBTestServer(t *testing.T) (*Server, *fakeMigrateDBOps) {
	t.Helper()
	ops := newFakeMigrateDBOps()
	backend := &fakeMigrateDBBackend{
		ops: ops,
		plugins: map[string]PluginStatus{
			"db-mysql": {ID: "db-mysql", Name: "MySQL/MariaDB 管理插件", Version: "0.6.2",
				Lifecycle: "lazy", Desired: "enabled", Enabled: true, State: "ready"},
		},
	}
	srv := New(Options{Version: "0.1.0-test", Backend: backend}, nil)
	return srv, ops
}

// TestMigrateDBRoutes 覆盖路由注册与两个端点的请求/响应契约（含参数校验）。
func TestMigrateDBRoutes(t *testing.T) {
	srv, ops := newMigrateDBTestServer(t)
	path := writeMigrateDBFixture(t, "default.db", migrateDBFixtureBT)

	post := func(target string, body string) *httptest.ResponseRecorder {
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, newJSONRequest(t, "POST", target, body))
		return rec
	}

	// 1) 预览：正常返回逐库计划。
	rec := post(migrateDBPreviewPath, fmt.Sprintf(`{"path":%q,"panel":"bt"}`, path))
	if rec.Code != 200 {
		t.Fatalf("预览状态码=%d body=%s", rec.Code, rec.Body.String())
	}
	var preview migrateDBPreviewBody
	if err := json.Unmarshal(rec.Body.Bytes(), &preview); err != nil {
		t.Fatalf("预览响应不是合法 JSON: %v (%s)", err, rec.Body.String())
	}
	if len(preview.Databases) != 3 || preview.ReadyCount != 3 {
		t.Fatalf("预览结果不对: ready=%d dbs=%+v", preview.ReadyCount, preview.Databases)
	}

	// 2) 应用：成功并带回读结果。
	rec = post(migrateDBApplyPath, fmt.Sprintf(
		`{"path":%q,"panel":"bt","databases":[{"name":"shop_db","engine":"mysql"}]}`, path))
	if rec.Code != 200 {
		t.Fatalf("应用状态码=%d body=%s", rec.Code, rec.Body.String())
	}
	var applied migrateDBApplyBody
	if err := json.Unmarshal(rec.Body.Bytes(), &applied); err != nil {
		t.Fatalf("应用响应不是合法 JSON: %v", err)
	}
	if !applied.Applied || len(applied.CreatedDatabases) != 1 || ops.grantCalls != 1 {
		t.Fatalf("应用结果不对: %+v grant=%d", applied, ops.grantCalls)
	}

	// 3) 参数校验：面板非法 / 路径为空 / 路径过长 → 400。
	if rec := post(migrateDBPreviewPath, fmt.Sprintf(`{"path":%q,"panel":"cpanel"}`, path)); rec.Code != http.StatusBadRequest {
		t.Fatalf("非法面板应 400，实际 %d", rec.Code)
	}
	if rec := post(migrateDBPreviewPath, `{"path":""}`); rec.Code != http.StatusBadRequest {
		t.Fatalf("空路径应 400，实际 %d", rec.Code)
	}
	if rec := post(migrateDBPreviewPath, fmt.Sprintf(`{"path":%q}`, strings.Repeat("a", migrateDBMaxPathLen+1))); rec.Code != http.StatusBadRequest {
		t.Fatalf("超长路径应 400，实际 %d", rec.Code)
	}
	// 4) 源文件不存在 → 400 且带怎么办。
	rec = post(migrateDBPreviewPath, `{"path":"/nonexistent/kore/default.db"}`)
	if rec.Code != http.StatusBadRequest || !strings.Contains(rec.Body.String(), "detail") {
		t.Fatalf("源文件不存在应 400 并给 detail（怎么办）：%d %s", rec.Code, rec.Body.String())
	}
}

// newJSONRequest 构造带 JSON body 的请求（Content-Type + Content-Length 必备）。
func newJSONRequest(t *testing.T, method, target, body string) *http.Request {
	t.Helper()
	req := httptest.NewRequest(method, target, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	return req
}

// ── E2E：docker mysql:8 / postgres:16 ──────────────────────────────────────

// e2eDockerReady 判断 docker 可用且镜像已在本地；不可用时 skip 并打印原因。
func e2eDockerReady(t *testing.T, image string) {
	t.Helper()
	if os.Getenv("KORE_MIGDB_E2E") == "0" {
		t.Skip("KORE_MIGDB_E2E=0：已显式关闭 Docker E2E")
	}
	if _, err := exec.LookPath("docker"); err != nil {
		t.Skip("docker 不可用，跳过数据库迁移 E2E：" + err.Error())
	}
	if err := exec.Command("docker", "info").Run(); err != nil {
		t.Skip("docker 守护进程不可用，跳过数据库迁移 E2E：" + err.Error())
	}
	if err := exec.Command("docker", "image", "inspect", image).Run(); err != nil {
		t.Skip("本机没有镜像 " + image + "（拉取需要联网），跳过数据库迁移 E2E")
	}
}

// dockerRunDetached 启动一次性容器并在测试结束强制清理。
func dockerRunDetached(t *testing.T, image string, env []string) string {
	t.Helper()
	name := fmt.Sprintf("kore-migdb-e2e-%d", time.Now().UnixNano())
	args := []string{"run", "-d", "--name", name}
	for _, e := range env {
		args = append(args, "-e", e)
	}
	args = append(args, image)
	out, err := exec.Command("docker", args...).CombinedOutput()
	if err != nil {
		t.Skipf("启动容器 %s 失败，跳过 E2E：%v：%s", image, err, strings.TrimSpace(string(out)))
	}
	cid := strings.TrimSpace(string(out))
	t.Cleanup(func() { _ = exec.Command("docker", "rm", "-f", cid).Run() })
	return cid
}

// dockerExecOutput 在容器内执行命令并返回 stdout（失败带 stderr）。
func dockerExecOutput(ctx context.Context, cid string, args ...string) (string, error) {
	full := append([]string{"exec", cid}, args...)
	out, err := exec.CommandContext(ctx, "docker", full...).CombinedOutput()
	if err != nil {
		return "", fmt.Errorf("docker exec %s 失败：%v：%s", strings.Join(args, " "), err, strings.TrimSpace(string(out)))
	}
	return strings.TrimSpace(string(out)), nil
}

// waitDockerReady 轮询就绪探针，最多 120s。
func waitDockerReady(t *testing.T, cid string, args ...string) {
	t.Helper()
	deadline := time.Now().Add(120 * time.Second)
	for time.Now().Before(deadline) {
		if _, err := dockerExecOutput(context.Background(), cid, args...); err == nil {
			return
		}
		time.Sleep(time.Second)
	}
	t.Skipf("容器 120s 内未就绪（%s），跳过 E2E", strings.Join(args, " "))
}

// waitDockerLogCount 等容器日志里出现至少 want 次 marker。
//
// mysql:8 的 entrypoint 会先起一个临时实例做初始化、再重启正式实例：`mysqladmin ping`
// 在临时实例阶段就会成功，直接开始建库会撞上重启窗口。等日志里出现第二次
// "ready for connections" 才是真的稳定可用。
//
// 注意：X Plugin 也会打印 "X Plugin ready for connections"，用裸 "ready for connections"
// 会把临时实例的两行（mysqld + X Plugin）凑成 2 次、在临时实例关停窗口里误判就绪
// （mysql:8 的 8.4.x 镜像稳定复现：建库成功后建账号撞 socket 不存在）。marker 必须
// 收窄到 "mysqld: ready for connections"，两次分别来自临时实例与正式实例。
func waitDockerLogCount(t *testing.T, cid, marker string, want int) {
	t.Helper()
	deadline := time.Now().Add(120 * time.Second)
	for time.Now().Before(deadline) {
		out, err := exec.Command("docker", "logs", cid).CombinedOutput()
		if err == nil && strings.Count(string(out), marker) >= want {
			return
		}
		time.Sleep(time.Second)
	}
	t.Skipf("容器日志里 %q 未在 120s 内出现 %d 次，跳过 E2E", marker, want)
}

// e2eMySQLOps 用 docker exec 里的 mysql 客户端模拟插件执行面（真实的建库/授权/回读）。
type e2eMySQLOps struct{ cid string }

func (o e2eMySQLOps) Instances(ctx context.Context, plugin string) ([]migrateDBInstance, error) {
	return []migrateDBInstance{{Name: "default", Reachable: true}}, nil
}

func (o e2eMySQLOps) sql(ctx context.Context, query string) (string, error) {
	return dockerExecOutput(ctx, o.cid, "mysql", "-uroot", "-N", "-B", "-e", query)
}

func (o e2eMySQLOps) ListDatabases(ctx context.Context, plugin, instance string) ([]string, error) {
	out, err := o.sql(ctx, "SHOW DATABASES")
	if err != nil {
		return nil, err
	}
	names := make([]string, 0, 8)
	for _, line := range strings.Split(out, "\n") {
		if name := strings.TrimSpace(line); name != "" {
			names = append(names, name)
		}
	}
	return names, nil
}

func (o e2eMySQLOps) has(ctx context.Context, query string) (bool, error) {
	out, err := o.sql(ctx, query)
	if err != nil {
		return false, err
	}
	return strings.TrimSpace(out) != "0", nil
}

func (o e2eMySQLOps) CreateDatabase(ctx context.Context, plugin, instance, engine, name, charset string) (bool, error) {
	exists, err := o.has(ctx, fmt.Sprintf("SELECT COUNT(*) FROM information_schema.SCHEMATA WHERE SCHEMA_NAME='%s'", name))
	if err != nil || exists {
		return false, err
	}
	ddl := "CREATE DATABASE `" + name + "`"
	if charset != "" {
		ddl += " DEFAULT CHARACTER SET " + charset
	}
	_, err = o.sql(ctx, ddl)
	return err == nil, err
}

func (o e2eMySQLOps) CreateUser(ctx context.Context, plugin, instance, engine, user, host, password string) (bool, error) {
	exists, err := o.has(ctx, fmt.Sprintf("SELECT COUNT(*) FROM mysql.user WHERE User='%s' AND Host='%s'", user, host))
	if err != nil || exists {
		return false, err
	}
	_, err = o.sql(ctx, fmt.Sprintf("CREATE USER '%s'@'%s' IDENTIFIED BY '%s'", user, host, password))
	return err == nil, err
}

func (o e2eMySQLOps) Grant(ctx context.Context, plugin, instance, engine, user, host, database string, privileges []string) error {
	_, err := o.sql(ctx, fmt.Sprintf("GRANT %s ON `%s`.* TO '%s'@'%s'",
		strings.Join(privileges, ","), database, user, host))
	return err
}

func (o e2eMySQLOps) DropDatabase(ctx context.Context, plugin, instance, name string) error {
	_, err := o.sql(ctx, "DROP DATABASE IF EXISTS `"+name+"`")
	return err
}

func (o e2eMySQLOps) DropUser(ctx context.Context, plugin, instance, engine, user, host string) error {
	_, err := o.sql(ctx, fmt.Sprintf("DROP USER IF EXISTS '%s'@'%s'", user, host))
	return err
}

// e2ePostgresOps 用 docker exec 里的 psql 模拟插件执行面。
type e2ePostgresOps struct{ cid string }

func (o e2ePostgresOps) Instances(ctx context.Context, plugin string) ([]migrateDBInstance, error) {
	return []migrateDBInstance{{Name: "default", Reachable: true}}, nil
}

func (o e2ePostgresOps) sql(ctx context.Context, query string) (string, error) {
	return dockerExecOutput(ctx, o.cid, "psql", "-U", "postgres", "-t", "-A", "-c", query)
}

func (o e2ePostgresOps) ListDatabases(ctx context.Context, plugin, instance string) ([]string, error) {
	out, err := o.sql(ctx, "SELECT datname FROM pg_database")
	if err != nil {
		return nil, err
	}
	names := make([]string, 0, 8)
	for _, line := range strings.Split(out, "\n") {
		if name := strings.TrimSpace(line); name != "" {
			names = append(names, name)
		}
	}
	return names, nil
}

func (o e2ePostgresOps) has(ctx context.Context, query string) (bool, error) {
	out, err := o.sql(ctx, query)
	if err != nil {
		return false, err
	}
	return strings.TrimSpace(out) == "1", nil
}

func (o e2ePostgresOps) CreateDatabase(ctx context.Context, plugin, instance, engine, name, charset string) (bool, error) {
	exists, err := o.has(ctx, fmt.Sprintf("SELECT COUNT(*) FROM pg_database WHERE datname='%s'", name))
	if err != nil || exists {
		return false, err
	}
	_, err = o.sql(ctx, `CREATE DATABASE "`+name+`"`)
	return err == nil, err
}

func (o e2ePostgresOps) CreateUser(ctx context.Context, plugin, instance, engine, user, host, password string) (bool, error) {
	exists, err := o.has(ctx, fmt.Sprintf("SELECT COUNT(*) FROM pg_roles WHERE rolname='%s'", user))
	if err != nil || exists {
		return false, err
	}
	_, err = o.sql(ctx, fmt.Sprintf(`CREATE ROLE "%s" LOGIN PASSWORD '%s'`, user, password))
	return err == nil, err
}

func (o e2ePostgresOps) Grant(ctx context.Context, plugin, instance, engine, user, host, database string, privileges []string) error {
	_, err := o.sql(ctx, fmt.Sprintf(`GRANT %s ON DATABASE "%s" TO "%s"`,
		strings.Join(privileges, ","), database, user))
	return err
}

func (o e2ePostgresOps) DropDatabase(ctx context.Context, plugin, instance, name string) error {
	_, err := o.sql(ctx, `DROP DATABASE IF EXISTS "`+name+`"`)
	return err
}

func (o e2ePostgresOps) DropUser(ctx context.Context, plugin, instance, engine, user, host string) error {
	_, err := o.sql(ctx, `DROP ROLE IF EXISTS "`+user+`"`)
	return err
}

// TestMigrateDBApplyE2EMySQL 在真实 MySQL 8 上验证：建库 / 建账号 / 授权 / 回读 / 幂等。
func TestMigrateDBApplyE2EMySQL(t *testing.T) {
	e2eDockerReady(t, "mysql:8")
	cid := dockerRunDetached(t, "mysql:8", []string{"MYSQL_ALLOW_EMPTY_PASSWORD=yes"})
	waitDockerReady(t, cid, "mysqladmin", "ping", "-uroot", "--silent")
	// 初始化实例与正式实例各打一次 ready：等第二次才是真正可写。
	waitDockerLogCount(t, cid, "mysqld: ready for connections", 2)
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()
	ops := e2eMySQLOps{cid: cid}

	// 目标端预置一个同名库，验证「已存在跳过」。
	if _, err := dockerExecOutput(ctx, cid, "mysql", "-uroot", "-e", "CREATE DATABASE `legacy_db`"); err != nil {
		t.Skipf("预置 legacy_db 失败，跳过 E2E：%v", err)
	}
	src := migrateDBSource{
		Panel: migrateDBPanelBT,
		Databases: []migrateDBSourceDatabase{
			{Name: "legacy_db", Engine: migrateDBEngineMySQL, Charset: "utf8mb4"},
			{Name: "kore_e2e_db", Engine: migrateDBEngineMySQL, Charset: "utf8mb4",
				Users: []migrateDBSourceUser{{Name: "kore_e2e_user"}}},
		},
	}
	targets := mysqlTarget()
	body, err := runMigrateDBApply(ctx, src, migrateDBApplyRequest{Databases: []migrateDBSelection{
		{Name: "legacy_db", Engine: migrateDBEngineMySQL},
		{Name: "kore_e2e_db", Engine: migrateDBEngineMySQL},
	}}, targets, ops)
	if err != nil {
		t.Fatalf("E2E 应用失败: %v", err)
	}
	if !body.Applied {
		t.Fatalf("E2E 应用未成功: %s", body.Message)
	}
	if strings.Join(body.CreatedDatabases, ",") != "kore_e2e_db" {
		t.Fatalf("应只新建 kore_e2e_db，实际 %v", body.CreatedDatabases)
	}
	if len(body.Skipped) != 1 || body.Skipped[0] != "legacy_db" {
		t.Fatalf("应跳过 legacy_db，实际 %v", body.Skipped)
	}
	for _, step := range body.Steps {
		if step.Kind == "readback" && step.Target == "kore_e2e_db" && step.Readback != "exists" {
			t.Fatalf("回读失败: %+v", step)
		}
	}
	// 真实读数：库存在、账号存在、授权生效。
	if out, err := ops.sql(ctx, "SELECT COUNT(*) FROM information_schema.SCHEMATA WHERE SCHEMA_NAME='kore_e2e_db'"); err != nil || strings.TrimSpace(out) != "1" {
		t.Fatalf("MySQL 里没有 kore_e2e_db: out=%q err=%v", out, err)
	}
	if out, err := ops.sql(ctx, "SELECT COUNT(*) FROM mysql.user WHERE User='kore_e2e_user'"); err != nil || strings.TrimSpace(out) != "1" {
		t.Fatalf("MySQL 里没有 kore_e2e_user: out=%q err=%v", out, err)
	}
	if out, err := ops.sql(ctx, "SHOW GRANTS FOR 'kore_e2e_user'@'localhost'"); err != nil || !strings.Contains(out, "kore_e2e_db") {
		t.Fatalf("账号没有拿到 kore_e2e_db 的授权: out=%q err=%v", out, err)
	}

	// 第二次应用：全部跳过，不重复建。
	body2, err := runMigrateDBApply(ctx, src, migrateDBApplyRequest{Databases: []migrateDBSelection{
		{Name: "kore_e2e_db", Engine: migrateDBEngineMySQL},
	}}, targets, ops)
	if err != nil || !body2.Applied || len(body2.CreatedDatabases) != 0 {
		t.Fatalf("幂等重跑失败: err=%v body=%+v", err, body2)
	}
}

// TestMigrateDBApplyE2EPostgres 在真实 PostgreSQL 16 上验证同一条链路。
func TestMigrateDBApplyE2EPostgres(t *testing.T) {
	e2eDockerReady(t, "postgres:16")
	cid := dockerRunDetached(t, "postgres:16", []string{"POSTGRES_HOST_AUTH_METHOD=trust"})
	waitDockerReady(t, cid, "pg_isready", "-U", "postgres")
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()
	ops := e2ePostgresOps{cid: cid}

	if _, err := dockerExecOutput(ctx, cid, "psql", "-U", "postgres", "-c", `CREATE DATABASE "legacy_pg"`); err != nil {
		t.Skipf("预置 legacy_pg 失败，跳过 E2E：%v", err)
	}
	src := migrateDBSource{
		Panel: migrateDBPanelOnePanel,
		Databases: []migrateDBSourceDatabase{
			{Name: "legacy_pg", Engine: migrateDBEnginePostgres},
			{Name: "kore_e2e_pg", Engine: migrateDBEnginePostgres,
				Users: []migrateDBSourceUser{{Name: "kore_e2e_pg_user"}}},
		},
	}
	targets := map[string]migrateDBTarget{
		migrateDBEnginePostgres: {Engine: migrateDBEnginePostgres, Plugin: "db-postgres",
			Installed: true, Enabled: true, Instance: "default", Reachable: true},
	}
	body, err := runMigrateDBApply(ctx, src, migrateDBApplyRequest{Databases: []migrateDBSelection{
		{Name: "legacy_pg", Engine: migrateDBEnginePostgres},
		{Name: "kore_e2e_pg", Engine: migrateDBEnginePostgres},
	}}, targets, ops)
	if err != nil {
		t.Fatalf("E2E 应用失败: %v", err)
	}
	if !body.Applied || strings.Join(body.CreatedDatabases, ",") != "kore_e2e_pg" {
		t.Fatalf("E2E 结果不对: applied=%t created=%v msg=%s", body.Applied, body.CreatedDatabases, body.Message)
	}
	if out, err := ops.sql(ctx, "SELECT COUNT(*) FROM pg_database WHERE datname='kore_e2e_pg'"); err != nil || strings.TrimSpace(out) != "1" {
		t.Fatalf("PG 里没有 kore_e2e_pg: out=%q err=%v", out, err)
	}
	if out, err := ops.sql(ctx, "SELECT COUNT(*) FROM pg_roles WHERE rolname='kore_e2e_pg_user'"); err != nil || strings.TrimSpace(out) != "1" {
		t.Fatalf("PG 里没有 kore_e2e_pg_user: out=%q err=%v", out, err)
	}
	if out, err := ops.sql(ctx, "SELECT has_database_privilege('kore_e2e_pg_user','kore_e2e_pg','CONNECT')"); err != nil || strings.TrimSpace(out) != "t" {
		t.Fatalf("PG 账号没有 CONNECT 授权: out=%q err=%v", out, err)
	}
}
