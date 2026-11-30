package main

import (
	"errors"
	"flag"
	"fmt"
	"io"
	"log/slog"
	"regexp"

	coreconfig "github.com/pengtang1024/kore/internal/core/config"
	"github.com/pengtang1024/kore/internal/core/installer"
	"github.com/pengtang1024/kore/internal/core/store"
)

// cliSHA256Pattern 是 CLI 接受的包摘要形态：64 位小写十六进制（ADR-0063 B1）。
// 刻意不复用 installer 内部的归一化：大写 / 空白输入在 CLI 入口就拒绝，
// 保证「--sha256 的形态」与文档、脚本、错误提示只有一种口径。
var cliSHA256Pattern = regexp.MustCompile(`^[0-9a-f]{64}$`)

// parsePackageSHA256 校验 --sha256：缺失与非法都返回可操作的中文原因。
func parsePackageSHA256(raw string) (string, error) {
	if raw == "" {
		return "", errors.New("必须提供 --sha256 <64位小写hex>，用于校验本地包摘要（取得：sha256sum <包>）")
	}
	if !cliSHA256Pattern.MatchString(raw) {
		return "", fmt.Errorf("--sha256 非法：%q 不是 64 位小写 hex（0-9a-f），请提供 sha256sum 输出的 64 字符小写摘要", raw)
	}
	return raw, nil
}

// installOptions 是 install 子命令解析后的参数。
type installOptions struct {
	// config 是配置文件路径（--config，缺省取 KORE_CONFIG）。
	config string
	// stateDir 是状态目录（--state-dir，缺省取 KORE_STATE_DIR）。
	stateDir string
	// packagePath 是本地包路径（--package）。
	packagePath string
	// sha256 是本地包摘要（--sha256，64 位小写 hex）；--package 必填。
	// --scenario 复用该字段传规划期解析出的期望摘要（ADR-0067），不要求用户显式给。
	sha256 string
	// scenario 是场景预设 id（--scenario）：离线批量预设安装（需停服，不进静默主链）。
	scenario string
	// presetsDir 是预设目录（--presets-dir，缺省取 KORE_PRESETS_DIR）。
	presetsDir string
	// packagesDir 是离线包目录（--packages-dir，缺省取 KORE_PACKAGES_DIR）。
	packagesDir string
	// indexDir 是索引目录（--index-dir，缺省取 KORE_INDEX_DIR / 配置 paths.index_dir）；
	// 依赖序与摘要首选都取自其中的 plugins.json（ADR-0067）。
	indexDir string
}

// parseInstallFlags 解析 install 参数；flag 自身错误由调用方映射退出码 2。
func parseInstallFlags(args []string, stderr io.Writer) (installOptions, error) {
	fs := flag.NewFlagSet("install", flag.ContinueOnError)
	fs.SetOutput(stderr)
	var opts installOptions
	fs.StringVar(&opts.config, "config", "", "配置文件路径（默认取 KORE_CONFIG）")
	fs.StringVar(&opts.stateDir, "state-dir", "", "状态目录（默认取 KORE_STATE_DIR / 配置文件）")
	fs.StringVar(&opts.packagePath, "package", "", "插件包路径 <id>-<version>.tar.gz")
	fs.StringVar(&opts.sha256, "sha256", "", "本地包 sha256（64 位小写 hex；--package 必填）")
	fs.StringVar(&opts.scenario, "scenario", "", "场景预设 id（离线批量安装预设插件，需先停服；摘要取自索引或包旁 .sha256，缺失即拒绝）")
	fs.StringVar(&opts.presetsDir, "presets-dir", "", "预设目录（缺省取 KORE_PRESETS_DIR）")
	fs.StringVar(&opts.packagesDir, "packages-dir", "", "离线包目录（缺省取 KORE_PACKAGES_DIR，包文件名 <id>-<version>.tar.gz）")
	fs.StringVar(&opts.indexDir, "index-dir", "", "索引目录（缺省取 KORE_INDEX_DIR / 配置 paths.index_dir；读 depends_on 排依赖序、读 sha256 作摘要首选）")
	fs.Usage = func() { printInstallUsage(stderr) }
	if err := fs.Parse(args); err != nil {
		return installOptions{}, err
	}
	return opts, nil
}

// runInstall 是 install 子命令入口：--package 走单包装载，--scenario 走离线批量预设安装。
func runInstall(args []string, stdout, stderr io.Writer) int {
	opts, err := parseInstallFlags(args, stderr)
	if err != nil {
		return exitConfig
	}
	switch {
	case opts.scenario != "":
		return runScenarioInstall(opts, stdout, stderr)
	case opts.packagePath == "":
		fmt.Fprintln(stderr, "install: 必须指定 --package（单包）或 --scenario（离线批量预设，需先停服）")
		printInstallUsage(stderr)
		return exitConfig
	default:
		// ADR-0063 B1：CLI 单包安装是唯一没有认证摘要来源的安装路径，必须显式给摘要。
		// 校验放在这里而不是 runPackageInstall：--scenario 复用后者，行为保持不要求 --sha256。
		sum, err := parsePackageSHA256(opts.sha256)
		if err != nil {
			fmt.Fprintf(stderr, "install: %v\n", err)
			printInstallUsage(stderr)
			return exitConfig
		}
		opts.sha256 = sum
		return runPackageInstall(opts, stdout, stderr)
	}
}

// runScenarioInstall 离线批量安装场景预设：读 presets/*.json → 解析插件 id/版本 →
// 按依赖序逐条调现有单条安装（CLI 离线路径，需停服）→ 汇总成功/失败。
//
// 只作离线 / 演练补充，不进静默主链，不改对外 schema（G-24）；停服限制如实提示
// （store.go:95-100 的 bbolt 独占锁）。实现与测试见 install_scenario.go / _test.go。
func runScenarioInstall(opts installOptions, stdout, stderr io.Writer) int {
	return runScenarioBatch(opts, stdout, stderr)
}

// runPackageInstall 先做无副作用的包前置校验，再打开状态库并原子安装单个包。
//
// sha256 由调用方先解析为非空：--package 强制 --sha256（runInstall），--scenario
// 按 ADR-0067 从索引 id@version 或包旁 .sha256 解析（缺失即该条失败、不进入本函数），
// 因此 installer.Options.ExpectedSHA256 恒非空，不会落到「两者都缺就跳过」。
// 顺序刻意把「包不存在/包名非法」挡在状态目录之前：只读或错误路径不该先撞权限。
// 统一前置：先解析并对齐「配置文件 + 状态目录」并打印，配置文件缺失且没给 --config 时 fail-closed。
func runPackageInstall(opts installOptions, stdout, stderr io.Writer) int {
	targets, err := resolveCLITargets(opts.config, opts.stateDir, false)
	if err != nil {
		fmt.Fprintf(stderr, "安装失败: %v\n", err)
		return exitConfig
	}
	printCLITargets(stdout, targets)
	// ADR-0055：安装期统一入口，在打开 state.db 之前生成/交付一次性管理员凭据。
	// 只认「首次安装」：已有哈希/initialized 或本实例凭据文件已存在则完全跳过；
	// 凭据落点绑定本次 --config/--state-dir 解析出的实例，不碰共享 InstallRoot/data。
	ensureInitialAdminCredential(targets.ConfigPath, targets.StateDir, stderr)
	if err := installer.ValidatePackage(opts.packagePath); err != nil {
		fmt.Fprintf(stderr, "安装失败: %v\n", err)
		return exitConfig
	}
	snapshot, _, err := coreconfig.Load(coreconfig.Options{
		FlagPath: opts.config, StateDir: opts.stateDir, Logger: slog.Default(),
	})
	if err != nil {
		fmt.Fprintf(stderr, "配置错误: %v\n", err)
		return exitConfig
	}
	state, err := store.Open(snapshot.Paths.StateDir, slog.Default())
	if err != nil {
		fmt.Fprintf(stderr, "状态存储打开失败: %v\n", err)
		if errors.Is(err, store.ErrLocked) {
			printStoreLockedHint(stderr)
		}
		return storeExitCode(err)
	}
	defer func() {
		if closeErr := state.Close(); closeErr != nil {
			fmt.Fprintf(stderr, "状态存储关闭失败: %v\n", closeErr)
		}
	}()
	inst, err := installer.New(installer.Options{
		StateDir:       snapshot.Paths.StateDir,
		PluginDir:      snapshot.Paths.PluginDir,
		KoreVersion:    version,
		Logger:         slog.Default(),
		Store:          state,
		ExpectedSHA256: opts.sha256,
	})
	if err != nil {
		reportInstallError(stderr, err)
		return installExitCode(err)
	}
	result, err := inst.Install(opts.packagePath)
	if err != nil {
		reportInstallError(stderr, err)
		return installExitCode(err)
	}
	fmt.Fprintf(stdout, "installed %s %s\n", result.ID, result.Version)
	// 离线升级不经过 reloadOne（serve 停止时 CLI 独占 state.db），post_upgrade 无法当场执行：
	// 明确告知用户它已被登记、由谁在什么时候补跑，避免「装完以为迁移完」。
	if result.PostUpgradePending != "" {
		fmt.Fprintf(stdout, "post_upgrade 待补跑: %s 已升级到 %s，但升级后置动作尚未执行（离线安装无热重载入口）\n",
			result.ID, result.PostUpgradePending)
		fmt.Fprintln(stdout, "  下次 serve 启动时若该插件为启用态会自动补跑；禁用态则在下次启用该插件时补跑")
	}
	return exitOK
}

// reportInstallError 打印安装错误；状态库被占用时追加可操作的下一步提示。
//
// 原始错误始终原样打印（含持有者 pid），提示只做追加，不替换证据。
func reportInstallError(w io.Writer, err error) {
	fmt.Fprintf(w, "安装失败: %v\n", err)
	if errors.Is(err, store.ErrLocked) {
		printStoreLockedHint(w)
	}
}

// printStoreLockedHint 给出"状态库被占用"时的下一步：先停服务，装完再启动。
func printStoreLockedHint(w io.Writer) {
	fmt.Fprintln(w, "提示: Kore 服务正在运行并独占 state.db，安装插件前请先停止服务：")
	fmt.Fprintln(w, "  systemctl --user stop kored-local       # 用户级实例（portable，bin/kored serve）")
	fmt.Fprintln(w, "  sudo systemctl stop kore                # 系统级实例（fhs，/etc/systemd/system/kore.service）")
	fmt.Fprintln(w, "安装完成后再启动：systemctl --user start kored-local / sudo systemctl start kore")
	fmt.Fprintln(w, "若你用的是商店页面安装（POST /api/v1/store/install），服务无需停止，可直接安装。")
}

// installExitCode 把安装错误映射为退出码：校验 2 / 状态目录或锁 3 / 存储 4。
func installExitCode(err error) int {
	switch {
	case errors.Is(err, installer.ErrStateDir), errors.Is(err, store.ErrLocked), errors.Is(err, store.ErrStateDir):
		return exitState
	case errors.Is(err, installer.ErrStore), errors.Is(err, store.ErrCorrupt),
		errors.Is(err, store.ErrSchemaTooNew), errors.Is(err, store.ErrValueTooLarge), errors.Is(err, store.ErrBucket):
		return exitStore
	default:
		return exitConfig
	}
}

// storeExitCode 把状态库打开失败映射为：锁/目录 3，其余（损坏/schema）4。
func storeExitCode(err error) int {
	if errors.Is(err, store.ErrLocked) || errors.Is(err, store.ErrStateDir) {
		return exitState
	}
	return exitStore
}

// printInstallUsage 打印 install 参数说明。
func printInstallUsage(w io.Writer) {
	fmt.Fprintln(w, "用法: kored install --package <tar.gz> --sha256 <64位小写hex>   |   kored install --scenario <预设id>（离线批量，需先停服）")
	fmt.Fprintln(w, "  --package  安装本地插件包 <id>-<version>.tar.gz")
	fmt.Fprintln(w, "  --sha256   本地包 sha256（--package 必填；用 sha256sum <包> 取得 64 位小写摘要）")
	fmt.Fprintln(w, "  --scenario 场景预设离线批量安装（已实现）：读 presets/<id>.json，按依赖序安装；摘要优先取索引 id@version，其次包旁 .sha256，缺失即拒绝（不要求显式 --sha256）；需先停服（CLI 独占 state.db）")
	fmt.Fprintln(w, "  --config    配置文件路径（缺省按 profile 解析）")
	fmt.Fprintln(w, "  --state-dir 状态目录（覆盖配置）")
	fmt.Fprintln(w, "注意: install 与 serve 独占同一 state.db，serve 运行时请用 POST /api/v1/store/install 安装；CLI install 仅离线使用（在线运行会撞锁 exit 3）")
	fmt.Fprintln(w, "退出码: 0 正常 / 2 校验失败 / 3 状态目录或锁 / 4 存储")
}
