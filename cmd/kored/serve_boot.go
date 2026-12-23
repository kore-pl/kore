package main

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/pengtang1024/kore/internal/core/auth"
	"github.com/pengtang1024/kore/internal/core/envprobe"
	"github.com/pengtang1024/kore/internal/core/httpapi"
	"github.com/pengtang1024/kore/internal/core/installer"
	"github.com/pengtang1024/kore/internal/core/market"
	"github.com/pengtang1024/kore/internal/core/metrics"
	"github.com/pengtang1024/kore/internal/core/store"
	"github.com/pengtang1024/kore/internal/platform"
)

// socketPath 返回主壳 UDS 路径（平台运行目录下的 kore.sock）。
func socketPath(app *platform.Platform) string {
	return filepath.Join(app.Paths.Dir(platform.DirRun), "kore.sock")
}

// selfUpdateSocketPath 返回 ADR-0058 本机专用更新端点的独立 UDS 路径。
// 与主 socket 分离：专用通道只承载 POST /api/v1/system/self-update，0600 属主可写，
// 不放宽公开门；由 transport.Listen 创建并收紧权限（不 chown）。
func selfUpdateSocketPath(app *platform.Platform) string {
	return filepath.Join(app.Paths.Dir(platform.DirRun), "kore-selfupdate.sock")
}

// selfUpdateCapabilityFor 是 ADR-0058 §3.1.4 的专用能力解析器：本机专用通道
// 只授予单一 system:self_update，绝不返回 6 项 admin 能力，也不进入会话能力集。
// 它不读取 cookie / session / Authorization——身份只来自 UDS + SO_PEERCRED。
func selfUpdateCapabilityFor(_ int32) []string {
	return []string{httpapi.LocalUpdateCapability()}
}

// selfUpdateAuditFromStore 把专用端点的审计事件接到 audit bucket（fail-closed）。
// 与 httpAuditRecorderFromStore 不同，Record 返回错误：写不进就不执行更新
// （ADR-0058 §3.1.5）。detail 由 httpapi 收口，只含 uid/channel/capability/target_version，
// 本适配器不注入任何凭据字段（G-30）。
type selfUpdateAuditFromStore struct {
	db *store.Store
}

// Record 实现 httpapi.SelfUpdateAuditRecorder。
func (a *selfUpdateAuditFromStore) Record(ev httpapi.AuditEvent) error {
	return a.db.PutAudit(store.AuditRecord{
		Subject: ev.Subject,
		Action:  ev.Action,
		Plugin:  ev.Plugin,
		Target:  ev.Target,
		Result:  ev.Result,
		Detail:  ev.Detail,
	})
}

// cleanupService 是 market.Service.CleanupAfterInstall 的最小接口：装配层只依赖
// 这一个方法，service 结构无需引入 market 包（G-01/G-02 依赖面不扩大）。
type cleanupService interface {
	CleanupAfterInstall(market.CleanupOptions) (market.CleanupResult, error)
}

// cleanupAuditorFromStore 把一次旧版本清理结果写进 audit bucket（ADR-0059 §3.5）。
// 字段映射沿用 market 的受控 detail（≤16 键、值 ≤256 rune）；写入失败只 WARN，
// 由 market 清理层把错误返回给调用方，但不回滚已完成的删除。
type cleanupAuditorFromStore struct{ db *store.Store }

// Audit 实现 market.CleanupAuditor；result 归一为 store 的 ok / error。
func (a *cleanupAuditorFromStore) Audit(ev market.CleanupAuditEvent) error {
	result := store.AuditResultOK
	if ev.Result != "ok" {
		result = store.AuditResultError
	}
	return a.db.PutAudit(store.AuditRecord{
		Subject: ev.Actor,
		Action:  market.CleanupAction,
		Plugin:  ev.PluginID,
		Target:  ev.Root,
		Result:  result,
		Detail:  ev.AuditDetail(),
	})
}

// cleanupAfterInstall 在新版本生效确认后调用一次旧版本清理（ADR-0059 §3.5）：
// backup.keep_count / backup.max_disk_bytes 来自配置快照，审计经 store.PutAudit 落库。
// 清理由 market.Service 同步执行，不起 goroutine / ticker（G-19）；失败只 WARN，
// 不把已经成功的安装/重载改判为失败。
func cleanupAfterInstall(cfg config, svc *service, id string) {
	if cfg.snapshot == nil || svc == nil || svc.marketSvc == nil || svc.db == nil {
		return
	}
	backup := cfg.snapshot.Backup
	current, err := installer.PreviousVersion(svc.db, id)
	if err != nil {
		slog.Warn("读取已装版本失败，清理按最大版本视为当前", "plugin_id", id, "err", err)
		current = ""
	}
	result, err := svc.marketSvc.CleanupAfterInstall(market.CleanupOptions{
		Root:           filepath.Join(svc.pluginRootDir, id),
		PluginID:       id,
		CurrentVersion: current,
		KeepCount:      backup.KeepCount,
		MaxDiskBytes:   backup.MaxDiskBytes,
		Confirmed:      true, // reloadOne 成功 = 新版本生效确认
		Actor:          "kored",
		Auditor:        (&cleanupAuditorFromStore{db: svc.db}).Audit,
	})
	if err != nil {
		slog.Warn("安装成功后旧版本清理失败（不影响已完成的安装）",
			"plugin_id", id, "err", err)
		return
	}
	slog.Info("安装成功后旧版本清理完成", "plugin_id", id,
		"kept", strings.Join(result.Kept, ","), "deleted", strings.Join(result.Deleted, ","))
}

// installRefreshWithCleanup 包装安装/升级成功后的重载回调：只有 reload 成功
// 才视为生效确认并触发旧版本清理（ADR-0059 §3.5 第 3 条）。reload 作为显式参数
// 注入，便于隔离测试用替身验证接线，不执行真实 install / CLI。
func installRefreshWithCleanup(cfg config, svc *service, reload func(string) (string, error)) func(string) (string, error) {
	return func(id string) (string, error) {
		result, err := reload(id)
		if err != nil {
			return result, err // 未确认生效，清理前置门不成立
		}
		cleanupAfterInstall(cfg, svc, id)
		return result, nil
	}
}

// bootstrap 绑定平台实现、探测环境并创建运行期目录，返回退出码。
func bootstrap(cfg config) (*platform.Platform, envprobe.Report, int) {
	app, err := platform.New(platform.Config{
		ConfigDir: cfg.ConfigDir,
		StateDir:  cfg.StateDir,
		RunDir:    cfg.RunDir,
		LogDir:    cfg.LogDir,
	})
	if err != nil {
		slog.Error("平台初始化失败", "err", err)
		if errors.Is(err, platform.ErrUnsupported) {
			return nil, envprobe.Report{}, exitEnv
		}
		return nil, envprobe.Report{}, exitConfig
	}
	facts, err := envprobe.Collect(app)
	if err != nil {
		slog.Error("环境探测失败（按硬要求不满足处理）", "err", err)
		return nil, envprobe.Report{}, exitEnv
	}
	report, err := envprobe.Probe(facts)
	if err != nil {
		slog.Error("环境不满足硬要求", "err", err)
		return nil, envprobe.Report{}, exitEnv
	}
	slog.Info("环境探测完成", "summary", report.String())
	if err := app.Paths.Ensure(); err != nil {
		code := exitState
		if errors.Is(err, platform.ErrUnsupportedFS) {
			code = exitEnv
		}
		slog.Error("运行期目录不可用", "err", err)
		return nil, envprobe.Report{}, code
	}
	return app, report, exitOK
}

// startHTTP 装配并启动 httpapi，返回退出码（绑定失败 = 5）。
// noWeb 为 true 时不注册主壳静态路由（serve --no-web），API / UDS 照常可用。
func startHTTP(app *platform.Platform, cfg config, report envprobe.Report, svc *service, noWeb bool) (*httpapi.Server, int) {
	// 任务进度扇出中心：安装器写、SSE 端点读，纯内存（G-19：无后台 goroutine）。
	events := httpapi.NewTaskEvents()
	server := httpapi.New(httpapi.Options{
		Version:                   version,
		Report:                    report,
		Paths:                     pathsInfo(cfg),
		NoWeb:                     noWeb,
		PanelWebPluginIDs:         panelWebPluginIDs(cfg),
		PanelDefaultEntry:         panelDefaultEntry(cfg),
		SocketPath:                socketPath(app),
		Addr:                      cfg.Addr,
		Backend:                   svc.backend,
		Auth:                      svc.auth,
		PasswordWriter:            passwordWriterFor(cfg),
		LoginLimiter:              loginLimiter(cfg),
		AdminUsername:             adminUsername(cfg),
		Market:                    buildMarket(cfg, svc, events),
		TaskEvents:                events,
		PluginEvents:              svc.bus.Events(),
		AuditLister:               &auditListerFromStore{db: svc.db},
		AuditRecorder:             &httpAuditRecorderFromStore{db: svc.db},
		AuditInvokeAll:            cfg.snapshot != nil && cfg.snapshot.Audit.InvokeAll,
		CapabilityAuditor:         (&capabilityAuditorFromStore{db: svc.db}).Audit,
		CapabilityAuditorDetailed: &capabilityAuditorFromStore{db: svc.db},
		RestartService:            newRestartRuntime(svc.db, cfg),
		ConfigWriter:              newConfigWriterAdapter(cfg),
		InstallRefresh:            installRefreshWithCleanup(cfg, svc, svc.reloadOne),
		Metrics:                   metrics.New(app.Paths.Dir(platform.DirState)),
		Privilege:                 svc.privilege,
		PluginAuth:                svc.pluginTokenAuth,
		ChannelSocket:             svc.channelSocket,
		ChannelGroup:              "kore",
		PluginPeer:                svc.manager.PluginPeer,
		Scheduler:                 svc.sched,
		Credentials:               svc.credential,
		Alerts:                    alertSink(svc.db),
		InstallState:              installStateProvider(svc.db),
		// ADR-0058：独立 UDS 专用更新端点（公开门零变化，严格双向鉴权）。
		SelfUpdateSocket:             selfUpdateSocketPath(app),
		SelfUpdateCapabilityResolver: selfUpdateCapabilityFor,
		SelfUpdateAuditRecorder:      &selfUpdateAuditFromStore{db: svc.db},
	}, app.Transport)
	// ADR-0077 §1.1：supervisor 早于 httpapi 创建，这里在 New 成功后立刻回填
	// 统一出口（落库 + webhook 派发）；之前的启动期事件已由适配器直接落库，不丢。
	svc.alertRecorder.bind(server.RecordAlert)
	if err := server.Start(); err != nil {
		slog.Error("HTTP 监听失败", "err", err)
		return nil, exitListen
	}
	enforceSocketPerms(socketPath(app))
	return server, exitOK
}

// buildMarket 装配商店：本地索引目录 + 内置公钥验签 + 安装触发器（走现有 installer）。
//
// 信任边界：AllowUnsigned 仅来自显式配置（coreconfig 零值 false），不在默认配置放行。
func buildMarket(cfg config, svc *service, events *httpapi.TaskEvents) *market.Service {
	if cfg.snapshot == nil {
		return nil
	}
	dir := cfg.snapshot.Paths.IndexDir
	if dir == "" {
		dir = "/var/lib/kore/index"
	}
	opts := market.Options{
		IndexDir:      dir,
		PresetsDir:    os.Getenv("KORE_PRESETS_DIR"), // 预设目录（可选；空则 presets 返回空列表），不写进默认配置
		AllowUnsigned: cfg.snapshot.Store.AllowUnsigned,
		Installer:     installerAdapter(cfg, svc, events),
	}
	marketSvc := market.New(opts)
	svc.marketSvc = marketSvc
	return marketSvc
}

// installerAdapter 把现有 installer 包装成 market.Installer：
// 每次安装按索引声明的 expectedSHA 新建 installer（ExpectedSHA256 是构造参数）。
func installerAdapter(cfg config, svc *service, events *httpapi.TaskEvents) marketInstaller {
	return marketInstaller{cfg: cfg, svc: svc, events: events}
}

type marketInstaller struct {
	cfg config
	svc *service
	// events 是任务进度扇出中心；nil 时安装照常进行、不上报进度（测试/CLI）。
	events *httpapi.TaskEvents
}

func (m marketInstaller) Install(path, expectedSHA string) error {
	inst, err := m.newInstaller(expectedSHA, false)
	if err != nil {
		return err
	}
	_, err = inst.Install(path)
	return err
}

// InstallForce 实现 market.ForceInstaller：先停用 → 备份旧目录 → 安装 → 恢复期望态。
// 安装失败时 installer 已回滚目录，本方法再把旧版本拉回来，避免重装失败把插件打停。
func (m marketInstaller) InstallForce(id, path, expectedSHA string) error {
	return m.withForce(id, expectedSHA, func(inst *installer.Installer) error {
		_, err := inst.Install(path)
		return err
	})
}

// InstallFromURL 让 marketInstaller 同时满足 market.URLInstaller（下载安装）。
//
// 与本地包安装共用同一个 installer：下载只多一段"拉到 <state_dir>/tmp"，
// 摘要比对、解包、落位、落库仍是同一份逻辑，内核不存在第二条安装链路。
func (m marketInstaller) InstallFromURL(ctx context.Context, id, version, url, wantSHA256 string) error {
	inst, err := m.newInstaller(wantSHA256, false)
	if err != nil {
		return err
	}
	return inst.InstallFromURL(ctx, id, version, url, wantSHA256)
}

// InstallFromURLForce 实现 market.ForceURLInstaller（下载路径的强制重装）。
func (m marketInstaller) InstallFromURLForce(ctx context.Context, id, version, url, wantSHA256 string) error {
	return m.withForce(id, wantSHA256, func(inst *installer.Installer) error {
		return inst.InstallFromURL(ctx, id, version, url, wantSHA256)
	})
}

// withForce 串起强制重装的三个装配层动作：停用 → 强制安装 → 恢复期望态。
//
// 停用保证旧进程在目录被替换前退出；恢复只写 desired，enabled 的插件由随后的
// reloadOne 用新清单统一拉起（避免旧二进制先起一次再被杀）。安装失败时把旧插件
// 重新拉起（installer 已回滚旧目录）。
func (m marketInstaller) withForce(id, expectedSHA string, run func(*installer.Installer) error) error {
	if m.svc == nil {
		return fmt.Errorf("service 未装配，无法强制重装")
	}
	wasEnabled, err := m.svc.disableForInstall(id)
	if err != nil {
		return err
	}
	inst, err := m.newInstaller(expectedSHA, true)
	if err != nil {
		m.svc.restoreForInstall(id, wasEnabled, true)
		return err
	}
	installErr := run(inst)
	m.svc.restoreForInstall(id, wasEnabled, installErr != nil)
	return installErr
}

// PreviousVersion 实现 market.PreviousVersionLookup：读已装记录里的版本。
func (m marketInstaller) PreviousVersion(id string) (string, error) {
	if m.svc == nil || m.svc.db == nil {
		return "", nil
	}
	return installer.PreviousVersion(m.svc.db, id)
}

// StaleVersions 实现 market.StaleVersionLister：列出 <plugin_dir>/<id>/ 下
// 除"当前已装版本"与临时目录之外的版本目录，供前端提示清理（内核不自动删除）。
func (m marketInstaller) StaleVersions(id string) ([]string, error) {
	root := m.pluginRoot()
	entries, err := os.ReadDir(filepath.Join(root, id))
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	current, err := m.PreviousVersion(id)
	if err != nil {
		return nil, err
	}
	stale := make([]string, 0, len(entries))
	for _, entry := range entries {
		name := entry.Name()
		if !entry.IsDir() || name == current || !isVersionDirName(name) {
			continue
		}
		stale = append(stale, name)
	}
	sort.Strings(stale)
	return stale, nil
}

// pluginRoot 返回插件落盘根目录（与 installer 的派生规则一致）。
func (m marketInstaller) pluginRoot() string {
	if m.cfg.snapshot != nil {
		if dir := m.cfg.snapshot.Paths.PluginDir; dir != "" {
			return dir
		}
	}
	return filepath.Join(m.cfg.StateDir, "plugins")
}

// isVersionDirName 只认 MAJOR.MINOR.PATCH 三段数字目录，避免把 .staging /
// <ver>.bak-<ts> 这类临时目录当成可清理版本。
func isVersionDirName(name string) bool {
	parts := strings.Split(name, ".")
	if len(parts) != 3 {
		return false
	}
	for _, part := range parts {
		if part == "" {
			return false
		}
		for _, r := range part {
			if r < '0' || r > '9' {
				return false
			}
		}
	}
	return true
}

// newInstaller 构造一个绑定当前状态目录与状态库的安装器。
func (m marketInstaller) newInstaller(expectedSHA string, force bool) (*installer.Installer, error) {
	if m.svc == nil || m.svc.db == nil {
		return nil, fmt.Errorf("状态库未装配，无法安装")
	}
	var progress installer.ProgressFunc
	if m.events != nil {
		progress = m.events.PublishProgress
	}
	return installer.New(installer.Options{
		StateDir:       m.cfg.StateDir,
		PluginDir:      m.cfg.snapshot.Paths.PluginDir,
		KoreVersion:    version,
		ExpectedSHA256: expectedSHA,
		Force:          force,
		Logger:         slog.Default(),
		Store:          m.svc.db,
		Progress:       progress,
	})
}

// installStateAdapter 把 store.Store 的安装一次性标记映射成 httpapi 依赖的只读接口。
// 装配层职责：httpapi 不 import store（G-01），store 只暴露显式标量（G-24）。
type installStateAdapter struct{ db *store.Store }

func (a installStateAdapter) GetInstallState() (httpapi.InstallState, error) {
	st, err := a.db.GetInstallState()
	if err != nil {
		return httpapi.InstallState{}, err
	}
	return httpapi.InstallState{
		InstallGeneration: st.InstallGeneration,
		OnboardingDone:    st.OnboardingDone,
		ShouldAutoOpen:    st.ShouldAutoOpen,
	}, nil
}

func (a installStateAdapter) MarkOnboardingDone() error { return a.db.MarkOnboardingDone() }

// installStateProvider 在状态库未装配时返回 nil：httpapi 的稳定默认"不自动弹"（不假装成功）。
func installStateProvider(db *store.Store) httpapi.InstallStateProvider {
	if db == nil {
		return nil
	}
	return installStateAdapter{db: db}
}

// closeStore 关闭状态库；关闭失败只 WARN，不影响退出码。
func closeStore(state storeCloser) {
	if err := state.Close(); err != nil {
		slog.Warn("状态库关闭失败", "err", err)
	}
}

// storeCloser 是 closeStore 的最小依赖（*store.Store 实现）。
type storeCloser interface {
	// Close 关闭状态库，重复调用幂等。
	Close() error
}

// adminUsername 返回固定单管理员账号标识符（ADR-0057 T1/T3）。
// 配置快照缺失或字段为空时归一为 auth.DefaultAdminUsername，老实例无需写盘即可用 admin 登录。
func adminUsername(cfg config) string {
	if cfg.snapshot != nil {
		return cfg.snapshot.Auth.AdminUsername
	}
	return auth.DefaultAdminUsername
}

// loginLimiter 按配置装配登录失败限速器（docs/SECURITY §3.5 / CORE §2.3）。
//
// 口径来自 security.login_rate_limit（默认 5 次 / 60s 窗口 / 锁 300s）；
// 配置快照缺失时退回 auth 包默认值，绝不因为配置缺位而跳过限速。
// 状态是纯内存，重启清零（不假装持久化）。
func loginLimiter(cfg config) *auth.LoginLimiter {
	if cfg.snapshot == nil {
		return auth.NewLoginLimiter(auth.DefaultMaxFailures, auth.DefaultWindow, auth.DefaultLockout)
	}
	r := cfg.snapshot.Security.LoginRateLimit
	return auth.NewLoginLimiter(r.Attempts, r.Window, r.Lock)
}

// enforceSocketPerms 把主 socket 权限收敛到 0600（ADR-0041）：socket 是"本机即管理员"
// 的唯一凭据载体，组/其他用户可读写等于把管理员权限发给全机。属主保持运行用户，
// 绝不 chown 成 root（root 只是平台层的额外 permit 项，不是必需属主）。
func enforceSocketPerms(path string) {
	fi, err := os.Stat(path)
	if err != nil {
		slog.Warn("读取 socket 权限失败", "socket", path, "err", err)
		return
	}
	mode := fi.Mode().Perm()
	if mode == 0o600 {
		slog.Debug("socket 权限符合预期", "socket", path, "mode", fmt.Sprintf("%04o", mode))
		return
	}
	if err := os.Chmod(path, 0o600); err != nil {
		slog.Error("收紧 socket 权限失败", "socket", path, "from", fmt.Sprintf("%04o", mode), "err", err)
		return
	}
	slog.Warn("socket 权限已收紧到 0600", "socket", path, "from", fmt.Sprintf("%04o", mode), "to", "0600")
}
