package main

// M9 自测：--scenario 离线批量的解析 / 依赖序 / 摘要 fail-closed / 部分失败汇总 / 停服提示。
// 摘要用例在 t.TempDir() 里走真实 runPackageInstall（隔离 state.db），其余走注入的假单条安装；
// 不执行 serve / upgrade，不联网，不碰共享运行态（G-29）。

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// scenarioFixture 隔离测试目录：预设 + 离线包 + 索引各自独立。
type scenarioFixture struct {
	root        string
	presetsDir  string
	packagesDir string
	indexDir    string
}

// newScenarioFixture 隔离测试目录：预设 + 离线包 + 索引各自独立，不碰运行态资产（G-29）。
func newScenarioFixture(t *testing.T, preset scenarioPreset, deps map[string][]string, packages map[string][]string) scenarioFixture {
	t.Helper()
	items := make([]scenarioIndexItem, 0, len(deps))
	for id, dependsOn := range deps {
		items = append(items, scenarioIndexItem{ID: id, DependsOn: dependsOn})
	}
	fixture := newScenarioIndexFixture(t, preset, items)
	payload := []byte("fake-package")
	sum := sha256.Sum256(payload)
	digest := hex.EncodeToString(sum[:])
	for id, versions := range packages {
		for _, version := range versions {
			path := filepath.Join(fixture.packagesDir, id+"-"+version+".tar.gz")
			if err := os.WriteFile(path, payload, 0o600); err != nil {
				t.Fatalf("写包失败: %v", err)
			}
			// 老用例聚焦依赖序 / 汇总，不测摘要；这里给假包配一份内容真实的 sidecar，
			// 让它们在新 fail-closed 契约下仍然走到单条安装，而不是被缺摘要提前拦下。
			writeScenarioSidecar(t, path+".sha256", digest)
		}
	}
	return fixture
}

// newScenarioIndexFixture 建目录并写预设 / 索引，不写包；摘要用例随后用
// writeCLITestPackage 生成真实最小包，保证索引 / 旁路摘要与包实算值一致。
func newScenarioIndexFixture(t *testing.T, preset scenarioPreset, items []scenarioIndexItem) scenarioFixture {
	t.Helper()
	fixture := scenarioFixture{
		root:        t.TempDir(),
		presetsDir:  filepath.Join(t.TempDir(), "presets"),
		packagesDir: filepath.Join(t.TempDir(), "packages"),
		indexDir:    filepath.Join(t.TempDir(), "index"),
	}
	for _, dir := range []string{fixture.presetsDir, fixture.packagesDir, fixture.indexDir} {
		if err := os.MkdirAll(dir, 0o700); err != nil {
			t.Fatalf("建目录失败: %v", err)
		}
	}
	data, err := json.Marshal(preset)
	if err != nil {
		t.Fatalf("编码预设失败: %v", err)
	}
	if err := os.WriteFile(filepath.Join(fixture.presetsDir, preset.ID+".json"), data, 0o600); err != nil {
		t.Fatalf("写预设失败: %v", err)
	}
	writeScenarioIndex(t, fixture, items)
	return fixture
}

// writeScenarioIndex 覆盖写 fixture 索引（摘要用例需要先写包、再按实算值写条目）。
func writeScenarioIndex(t *testing.T, fixture scenarioFixture, items []scenarioIndexItem) {
	t.Helper()
	if items == nil {
		items = make([]scenarioIndexItem, 0)
	}
	indexData, err := json.Marshal(scenarioIndex{Plugins: items})
	if err != nil {
		t.Fatalf("编码索引失败: %v", err)
	}
	if err := os.WriteFile(filepath.Join(fixture.indexDir, "plugins.json"), indexData, 0o600); err != nil {
		t.Fatalf("写索引失败: %v", err)
	}
}

// scenarioOptions 把 fixture 目录塞进 installOptions，并把停服提示所需路径对齐到临时目录。
func (f scenarioFixture) scenarioOptions(id string) installOptions {
	return installOptions{
		scenario:    id,
		presetsDir:  f.presetsDir,
		packagesDir: f.packagesDir,
		indexDir:    f.indexDir,
	}
}

// installOptions 在 scenarioOptions 上补 --config / --state-dir，供真实 runPackageInstall
// 走完整安装链路；全部落在 fixture.root 的临时目录，不碰共享运行态（G-29）。
func (f scenarioFixture) installOptions(t *testing.T, id string) installOptions {
	t.Helper()
	opts := f.scenarioOptions(id)
	stateDir := filepath.Join(f.root, "state")
	opts.config = writeCLIConfig(t, filepath.Join(f.root, "cfg"), stateDir, "127.0.0.1:1")
	opts.stateDir = stateDir
	return opts
}

// writeScenarioSidecar 写 sha256sum 格式的包旁摘要（首字段 + 文件名）。
func writeScenarioSidecar(t *testing.T, path, sum string) {
	t.Helper()
	body := sum + "  " + filepath.Base(path) + "\n"
	if err := os.WriteFile(path, []byte(body), 0o600); err != nil {
		t.Fatalf("写摘要文件 %s 失败: %v", path, err)
	}
}

// scenarioWrongDigest 返回一个合法但不等于 actual 的 64 位小写 hex。
func scenarioWrongDigest(actual string) string {
	wrong := strings.Repeat("0", 64)
	if wrong == actual {
		wrong = strings.Repeat("1", 64)
	}
	return wrong
}

// stubScenarioInstall 替换单条安装：记录调用顺序与返回码，绝不落盘。
func stubScenarioInstall(t *testing.T, results map[string]int) *[]string {
	t.Helper()
	calls := make([]string, 0)
	previous := scenarioSingleInstall
	scenarioSingleInstall = func(opts installOptions, stdout, stderr io.Writer) int {
		id, version := scenarioIDVersion(filepath.Base(opts.packagePath))
		calls = append(calls, id+"@"+version)
		code := results[id]
		if code == exitOK {
			_, _ = io.WriteString(stdout, "installed "+id+" "+version+"\n")
			return exitOK
		}
		_, _ = io.WriteString(stderr, "安装失败: 模拟的失败\n")
		return code
	}
	t.Cleanup(func() { scenarioSingleInstall = previous })
	return &calls
}

// scenarioIDVersion 从 <id>-<version>.tar.gz 还原 id/版本，供假安装器记录。
func scenarioIDVersion(base string) (string, string) {
	stem := strings.TrimSuffix(base, ".tar.gz")
	index := strings.LastIndex(stem, "-")
	if index < 0 {
		return stem, ""
	}
	return stem[:index], stem[index+1:]
}

// TestScenarioBatchDependencyOrder 验证按 depends_on 拓扑序逐条安装，且条目数正确。
func TestScenarioBatchDependencyOrder(t *testing.T) {
	preset := scenarioPreset{
		SchemaVersion: 1, ID: "web", Plugins: []scenarioPresetItem{
			{ID: "site", Version: "0.1.0"}, // 依赖 ssl，但在文件最前 → 拓扑序必须把它后移
			{ID: "ssl", Version: "0.2.0"},
			{ID: "echo", Version: "0.3.0"},
		},
	}
	deps := map[string][]string{
		"site": {"ssl"}, // site 依赖 ssl → ssl 必须先装
		"ssl":  {},
		"echo": {},
	}
	packages := map[string][]string{
		"site": {"0.1.0"}, "ssl": {"0.2.0"}, "echo": {"0.3.0"},
	}
	fixture := newScenarioFixture(t, preset, deps, packages)
	calls := stubScenarioInstall(t, map[string]int{"site": 0, "ssl": 0, "echo": 0})

	var out, errOut bytes.Buffer
	code := runScenarioBatch(fixture.scenarioOptions("web"), &out, &errOut)
	if code != exitOK {
		t.Fatalf("全成功退出码 = %d，期望 0；stderr=%s", code, errOut.String())
	}
	got := strings.Join(*calls, ",")
	// 核心约束：site 依赖 ssl，ssl 必须先装；三项都必须各装一次。
	sslIndex, siteIndex := strings.Index(got, "ssl@"), strings.Index(got, "site@")
	if sslIndex < 0 || siteIndex < 0 || sslIndex > siteIndex {
		t.Fatalf("依赖序 = %q，期望 ssl 在 site 之前", got)
	}
	if len(*calls) != 3 {
		t.Fatalf("应逐条安装全部 3 项，实际 %v", *calls)
	}
	for _, want := range []string{"echo@0.3.0", "ssl@0.2.0", "site@0.1.0"} {
		if !strings.Contains(got, want) {
			t.Fatalf("依赖序 %q 缺 %q", got, want)
		}
	}
	if !strings.Contains(out.String(), "成功 3 项，失败 0 项") {
		t.Fatalf("汇总缺成功计数：%s", out.String())
	}
}

// TestScenarioBatchPartialFailureSummary 验证部分失败时继续安装后续项、汇总成功/失败、返回非 0。
func TestScenarioBatchPartialFailureSummary(t *testing.T) {
	preset := scenarioPreset{
		SchemaVersion: 1, ID: "mixed", Plugins: []scenarioPresetItem{
			{ID: "echo", Version: "0.1.0"},
			{ID: "site", Version: "0.2.0"},
			{ID: "ssl", Version: "0.3.0"},
		},
	}
	packages := map[string][]string{
		"echo": {"0.1.0"}, "site": {"0.2.0"}, "ssl": {"0.3.0"},
	}
	fixture := newScenarioFixture(t, preset, map[string][]string{}, packages)
	calls := stubScenarioInstall(t, map[string]int{"echo": 0, "site": exitStore, "ssl": 0})

	var out, errOut bytes.Buffer
	code := runScenarioBatch(fixture.scenarioOptions("mixed"), &out, &errOut)
	if code != exitStore {
		t.Fatalf("部分失败退出码 = %d，期望最高失败码 %d；stderr=%s", code, exitStore, errOut.String())
	}
	if len(*calls) != 3 {
		t.Fatalf("失败后应继续装后续项，实际调用 %v", *calls)
	}
	summary := out.String()
	for _, want := range []string{"共 3 项", "成功 2 项", "失败 1 项"} {
		if !strings.Contains(summary, want) {
			t.Fatalf("汇总缺 %q：%s", want, summary)
		}
	}
	if !strings.Contains(errOut.String(), "site 0.2.0") || !strings.Contains(errOut.String(), "退出码 4") {
		t.Fatalf("失败分诊缺失败项：%s", errOut.String())
	}
	if !strings.Contains(errOut.String(), "成功项不会被回滚") {
		t.Fatalf("应明确不整批回滚：%s", errOut.String())
	}
}

// TestScenarioStopHintMeetsG33A3 验证停服提示文案 ≥8 字且含「请/应/需」之一。
func TestScenarioStopHintMeetsG33A3(t *testing.T) {
	runes := []rune(scenarioStopHint)
	if len(runes) < 8 {
		t.Fatalf("停服提示不足 8 字：%d", len(runes))
	}
	if !strings.ContainsAny(scenarioStopHint, "请应需") {
		t.Fatalf("停服提示缺引导词（请/应/需）：%s", scenarioStopHint)
	}
	// 必须如实说明 bbolt 独占锁与 serve 冲突。
	for _, want := range []string{"bbolt", "独占", "state.db", "systemctl --user stop"} {
		if !strings.Contains(scenarioStopHint, want) {
			t.Fatalf("停服提示缺 %q：%s", want, scenarioStopHint)
		}
	}
	preset := scenarioPreset{SchemaVersion: 1, ID: "empty", Plugins: []scenarioPresetItem{}}
	fixture := newScenarioFixture(t, preset, map[string][]string{}, map[string][]string{})
	var out, errOut bytes.Buffer
	if code := runScenarioBatch(fixture.scenarioOptions("empty"), &out, &errOut); code != exitOK {
		t.Fatalf("空预设应成功返回，code=%d", code)
	}
	if !strings.Contains(errOut.String(), "需先停止 Kore 服务") {
		t.Fatalf("入口未先给停服提示：%s", errOut.String())
	}
}

// TestScenarioVersionSpec 验证精确/区间解析与选取最高满足版本。
func TestScenarioVersionSpec(t *testing.T) {
	tests := []struct {
		spec    string
		version string
		want    bool
	}{
		{"0.1.0", "0.1.0", true},
		{"0.1.0", "0.1.1", false},
		{"^0.1.0", "0.1.9", true},
		{"^0.1.0", "0.2.0", false},
		{"~0.1.2", "0.1.9", true},
		{"~0.1.2", "0.2.0", false},
		{">=0.1.0 <0.2.0", "0.1.9", true},
		{">=0.1.0 <0.2.0", "0.2.0", false},
		{">0.1.0 <=0.2.0", "0.1.0", false},
		{">0.1.0 <=0.2.0", "0.2.0", true},
		{"=0.1.0", "0.1.0", true},
	}
	for _, test := range tests {
		constraint, err := parseScenarioVersionSpec(test.spec)
		if err != nil {
			t.Errorf("解析 %q 失败: %v", test.spec, err)
			continue
		}
		got := constraint.Matches(scenarioSemverMust(test.version))
		if got != test.want {
			t.Errorf("%q 匹配 %v = %v，期望 %v", test.spec, test.version, got, test.want)
		}
	}
	for _, bad := range []string{"", "latest", "1.x", "*", "0.1.0 || 0.2.0", ">=0.1"} {
		if _, err := parseScenarioVersionSpec(bad); err == nil {
			t.Errorf("非法区间 %q 未被拒绝", bad)
		}
	}
}

// TestScenarioResolvesHighestSatisfyingVersion 验证多个可用包时挑最高满足版本。
func TestScenarioResolvesHighestSatisfyingVersion(t *testing.T) {
	preset := scenarioPreset{
		SchemaVersion: 1, ID: "range", Plugins: []scenarioPresetItem{
			{ID: "echo", Version: "^0.1.0"},
		},
	}
	packages := map[string][]string{"echo": {"0.1.0", "0.1.7", "0.1.2"}}
	fixture := newScenarioFixture(t, preset, map[string][]string{}, packages)
	calls := stubScenarioInstall(t, map[string]int{"echo": 0})

	var out, errOut bytes.Buffer
	if code := runScenarioBatch(fixture.scenarioOptions("range"), &out, &errOut); code != exitOK {
		t.Fatalf("区间批量退出码 = %d，stderr=%s", code, errOut.String())
	}
	if got := strings.Join(*calls, ","); got != "echo@0.1.7" {
		t.Fatalf("应满足 ^0.1.0 并取最高版本 0.1.7，实际 %q", got)
	}
}

// TestScenarioMissingPackageFailsItemOnly 验证缺包只失败该条、不阻塞其它项、计入汇总。
func TestScenarioMissingPackageFailsItemOnly(t *testing.T) {
	preset := scenarioPreset{
		SchemaVersion: 1, ID: "missing", Plugins: []scenarioPresetItem{
			{ID: "echo", Version: "0.1.0"},
			{ID: "site", Version: "0.2.0"},
		},
	}
	fixture := newScenarioFixture(t, preset, map[string][]string{}, map[string][]string{"site": {"0.2.0"}})
	calls := stubScenarioInstall(t, map[string]int{"site": 0})

	var out, errOut bytes.Buffer
	code := runScenarioBatch(fixture.scenarioOptions("missing"), &out, &errOut)
	if code != exitConfig {
		t.Fatalf("缺包退出码 = %d，期望 2；stderr=%s", code, errOut.String())
	}
	if len(*calls) != 1 || (*calls)[0] != "site@0.2.0" {
		t.Fatalf("缺包项不应调用安装，实际 %v", *calls)
	}
	if !strings.Contains(errOut.String(), "没有 echo 的包") || !strings.Contains(out.String(), "失败 1 项") {
		t.Fatalf("缺包失败未如实汇总：stdout=%s stderr=%s", out.String(), errOut.String())
	}
}

// TestScenarioCycleFailsBeforeInstalling 验证依赖成环在规划期拒绝，一条都不装。
func TestScenarioCycleFailsBeforeInstalling(t *testing.T) {
	preset := scenarioPreset{
		SchemaVersion: 1, ID: "cycle", Plugins: []scenarioPresetItem{
			{ID: "echo", Version: "0.1.0"},
			{ID: "site", Version: "0.2.0"},
		},
	}
	fixture := newScenarioFixture(t, preset, map[string][]string{
		"echo": {"site"}, "site": {"echo"},
	}, map[string][]string{"echo": {"0.1.0"}, "site": {"0.2.0"}})
	calls := stubScenarioInstall(t, map[string]int{"echo": 0, "site": 0})

	var out, errOut bytes.Buffer
	code := runScenarioBatch(fixture.scenarioOptions("cycle"), &out, &errOut)
	if code != exitConfig {
		t.Fatalf("成环退出码 = %d，期望 2；stderr=%s", code, errOut.String())
	}
	if len(*calls) != 0 {
		t.Fatalf("规划期失败不应安装任何一条，实际 %v", *calls)
	}
	if !strings.Contains(errOut.String(), "循环依赖") {
		t.Fatalf("成环未给出原因：%s", errOut.String())
	}
}

// TestLoadScenarioIndexRejectsDuplicateIDVersion 验证索引重复 id@version 在解析期
// fail-closed（不是 last-wins 静默覆盖），错误可读且带 E_INVALID。
func TestLoadScenarioIndexRejectsDuplicateIDVersion(t *testing.T) {
	indexDir := t.TempDir()
	duplicated := []scenarioIndexItem{
		{ID: "echo", Version: "0.1.0", SHA256: strings.Repeat("a", 64)},
		{ID: "echo", Version: "0.1.0", SHA256: strings.Repeat("b", 64)},
	}
	data, err := json.Marshal(scenarioIndex{Plugins: duplicated})
	if err != nil {
		t.Fatalf("编码索引失败: %v", err)
	}
	if err := os.WriteFile(filepath.Join(indexDir, "plugins.json"), data, 0o600); err != nil {
		t.Fatalf("写索引失败: %v", err)
	}
	_, loadErr := loadScenarioIndex(indexDir)
	if loadErr == nil {
		t.Fatal("重复 id@version 应在解析期失败，不允许 last-wins 静默覆盖")
	}
	for _, want := range []string{pluginapi.E_INVALID, "重复条目", "echo@0.1.0", "sha256 无法确定"} {
		if !strings.Contains(loadErr.Error(), want) {
			t.Fatalf("错误信息缺 %q：%v", want, loadErr)
		}
	}
}

// TestLoadScenarioIndexKeepsDistinctIDVersions 验证同 id 的不同版本是合法的，
// 不因「重复检查」误伤（判据只拦同一 id@version）。
func TestLoadScenarioIndexKeepsDistinctIDVersions(t *testing.T) {
	indexDir := t.TempDir()
	distinct := []scenarioIndexItem{
		{ID: "echo", Version: "0.1.0", SHA256: strings.Repeat("a", 64)},
		{ID: "echo", Version: "0.1.1", SHA256: strings.Repeat("b", 64)},
		{ID: "site", Version: "0.1.0", SHA256: strings.Repeat("c", 64)},
	}
	data, err := json.Marshal(scenarioIndex{Plugins: distinct})
	if err != nil {
		t.Fatalf("编码索引失败: %v", err)
	}
	if err := os.WriteFile(filepath.Join(indexDir, "plugins.json"), data, 0o600); err != nil {
		t.Fatalf("写索引失败: %v", err)
	}
	index, err := loadScenarioIndex(indexDir)
	if err != nil {
		t.Fatalf("不同 id@version 不应被拒: %v", err)
	}
	for key, want := range map[string]string{
		"echo@0.1.0": strings.Repeat("a", 64),
		"echo@0.1.1": strings.Repeat("b", 64),
		"site@0.1.0": strings.Repeat("c", 64),
	} {
		if got := index.digests[key]; got != want {
			t.Fatalf("digests[%s] = %q，期望 %q", key, got, want)
		}
	}
}

// TestLoadScenarioIndexRejectsDuplicateEmptyVersion 验证空版本同样参与重复查重：
// 两条同 id + version:"" 的条目必须在解析期 fail-closed，不得静默通过。
// 空版本条目本就不进摘要表（resolveScenarioDigest 的 key 由非空解析版本拼出），
// 但重复条目本身是索引损坏；不查重就会留下同 id 空版本的 last-wins 歧义
// （两条带不同 sha256 时无从判权威），与有版本条目同一判据（round3 验收 P2-3）。
func TestLoadScenarioIndexRejectsDuplicateEmptyVersion(t *testing.T) {
	indexDir := t.TempDir()
	duplicated := []scenarioIndexItem{
		{ID: "echo", DependsOn: []string{"site"}},
		{ID: "echo", DependsOn: []string{"file"}},
	}
	data, err := json.Marshal(scenarioIndex{Plugins: duplicated})
	if err != nil {
		t.Fatalf("编码索引失败: %v", err)
	}
	if err := os.WriteFile(filepath.Join(indexDir, "plugins.json"), data, 0o600); err != nil {
		t.Fatalf("写索引失败: %v", err)
	}
	_, loadErr := loadScenarioIndex(indexDir)
	if loadErr == nil {
		t.Fatal("重复 id + 空版本应在解析期失败，不允许静默通过")
	}
	for _, want := range []string{pluginapi.E_INVALID, "重复条目", "echo@（空版本）", "sha256 无法确定"} {
		if !strings.Contains(loadErr.Error(), want) {
			t.Fatalf("错误信息缺 %q：%v", want, loadErr)
		}
	}
}

// TestLoadScenarioIndexAllowsSingleEmptyVersion 验证单条空版本条目仍被接受
// （保持既有索引形态兼容：无版本条目只是不参与摘要解析），并证明判据只拦重复，
// 不误伤「同 id 的空版本 + 非空版本」这种不同身份共存。
func TestLoadScenarioIndexAllowsSingleEmptyVersion(t *testing.T) {
	indexDir := t.TempDir()
	items := []scenarioIndexItem{
		{ID: "echo"}, // 空版本：无摘要可解析，但不是重复
		{ID: "echo", Version: "0.1.0", SHA256: strings.Repeat("a", 64)},
		{ID: "site", Version: "0.1.0", SHA256: strings.Repeat("c", 64)},
	}
	data, err := json.Marshal(scenarioIndex{Plugins: items})
	if err != nil {
		t.Fatalf("编码索引失败: %v", err)
	}
	if err := os.WriteFile(filepath.Join(indexDir, "plugins.json"), data, 0o600); err != nil {
		t.Fatalf("写索引失败: %v", err)
	}
	index, err := loadScenarioIndex(indexDir)
	if err != nil {
		t.Fatalf("单条空版本条目不应被拒: %v", err)
	}
	if _, hit := index.digests["echo@"]; hit {
		t.Fatal("空版本条目不应写入摘要表（key 由非空解析版本拼出，永不可达）")
	}
	for key, want := range map[string]string{
		"echo@0.1.0": strings.Repeat("a", 64),
		"site@0.1.0": strings.Repeat("c", 64),
	} {
		if got := index.digests[key]; got != want {
			t.Fatalf("digests[%s] = %q，期望 %q", key, got, want)
		}
	}
}

// TestScenarioRejectsPathTraversal 验证 id 带路径穿越被拒，且不读越界文件。
func TestScenarioRejectsPathTraversal(t *testing.T) {
	fixture := newScenarioFixture(t, scenarioPreset{SchemaVersion: 1, ID: "safe"}, map[string][]string{}, map[string][]string{})
	opts := fixture.scenarioOptions("../etc/passwd")
	var out, errOut bytes.Buffer
	code := runScenarioBatch(opts, &out, &errOut)
	if code != exitConfig || !strings.Contains(errOut.String(), "非法") {
		t.Fatalf("路径穿越未被拒：code=%d stderr=%s", code, errOut.String())
	}
}

// TestRunInstallScenarioRouting 验证 runInstall 把 --scenario 路由到批量实现（文案与停服提示出现）。
func TestRunInstallScenarioRouting(t *testing.T) {
	preset := scenarioPreset{SchemaVersion: 1, ID: "routed"}
	fixture := newScenarioFixture(t, preset, map[string][]string{}, map[string][]string{})
	var out, errOut bytes.Buffer
	code := runInstall([]string{
		"--scenario", "routed",
		"--presets-dir", fixture.presetsDir,
		"--packages-dir", fixture.packagesDir,
		"--index-dir", fixture.indexDir,
	}, &out, &errOut)
	if code != exitOK {
		t.Fatalf("路由退出码 = %d，stderr=%s", code, errOut.String())
	}
	if !strings.Contains(errOut.String(), "需先停止 Kore 服务") {
		t.Fatalf("runInstall 未走离线批量（缺停服提示）：%s", errOut.String())
	}
}

// TestScenarioResolveDigest 直接覆盖 ADR-0067 的三档优先级与索引条目形态校验。
func TestScenarioResolveDigest(t *testing.T) {
	pkg := filepath.Join(t.TempDir(), "echo-0.1.0.tar.gz")
	if err := os.WriteFile(pkg, []byte("payload"), 0o600); err != nil {
		t.Fatalf("写包失败: %v", err)
	}
	indexSum := strings.Repeat("a", 64)
	index := scenarioIndexData{digests: map[string]string{"echo@0.1.0": indexSum}}
	got, source, err := resolveScenarioDigest(index, "/srv/index", pkg, "echo", "0.1.0")
	if err != nil || got != indexSum || source != "索引" {
		t.Fatalf("索引命中应返回索引摘要：got=%q source=%q err=%v", got, source, err)
	}

	malformed := scenarioIndexData{digests: map[string]string{"echo@0.1.0": strings.Repeat("A", 64)}}
	if _, _, err := resolveScenarioDigest(malformed, "/srv/index", pkg, "echo", "0.1.0"); err == nil ||
		!strings.Contains(err.Error(), "不是 64 位小写 hex") {
		t.Fatalf("索引条目形态非法应 fail-closed，实际 err=%v", err)
	}

	sidecarSum := strings.Repeat("b", 64)
	writeScenarioSidecar(t, strings.TrimSuffix(pkg, ".tar.gz")+".sha256", sidecarSum)
	empty := scenarioIndexData{digests: map[string]string{}}
	got, source, err = resolveScenarioDigest(empty, "/srv/index", pkg, "echo", "0.1.0")
	if err != nil || got != sidecarSum || source != "包旁 .sha256" {
		t.Fatalf("sidecar 命中应返回包旁摘要：got=%q source=%q err=%v", got, source, err)
	}

	if err := os.Remove(strings.TrimSuffix(pkg, ".tar.gz") + ".sha256"); err != nil {
		t.Fatalf("删摘要文件失败: %v", err)
	}
	if _, _, err := resolveScenarioDigest(empty, "/srv/index", pkg, "echo", "0.1.0"); err == nil ||
		!strings.Contains(err.Error(), "缺少摘要") || !strings.Contains(err.Error(), "不会跳过校验") {
		t.Fatalf("两者都缺应返回可操作 fail-closed 错误，实际 err=%v", err)
	}
}

// TestScenarioDigestFromIndexTakesPriority 覆盖优先级 ①：索引命中时用索引 sha256，
// 即使包旁放着另一份合法摘要也不得回退（回退会让本地 sidecar 覆盖索引信任根）。
func TestScenarioDigestFromIndexTakesPriority(t *testing.T) {
	preset := scenarioPreset{
		SchemaVersion: 1, ID: "digest-index",
		Plugins: []scenarioPresetItem{{ID: "echo", Version: "0.1.0"}},
	}
	fixture := newScenarioIndexFixture(t, preset, nil)
	pkg, sum := writeCLITestPackage(t, fixture.packagesDir, "echo", "0.1.0")
	writeScenarioIndex(t, fixture, []scenarioIndexItem{{ID: "echo", Version: "0.1.0", SHA256: sum}})
	// 故意放一份不同的合法 sidecar：若实现错误地优先 sidecar，安装会因摘要不符失败。
	writeScenarioSidecar(t, pkg+".sha256", scenarioWrongDigest(sum))

	var out, errOut bytes.Buffer
	code := runScenarioBatch(fixture.installOptions(t, preset.ID), &out, &errOut)
	if code != exitOK {
		t.Fatalf("索引命中应安装成功，code=%d stdout=%s stderr=%s", code, out.String(), errOut.String())
	}
	if !strings.Contains(out.String(), "installed echo 0.1.0") {
		t.Fatalf("缺少安装成功输出：%s", out.String())
	}
	if !strings.Contains(out.String(), "摘要来源: 索引") {
		t.Fatalf("应标明摘要来源为索引：%s", out.String())
	}
	if _, err := os.Stat(filepath.Join(fixture.root, "state", "plugins", "echo", "0.1.0")); err != nil {
		t.Fatalf("索引摘要通过后应真实落位：%v", err)
	}
}

// TestScenarioDigestFromSidecar 覆盖优先级 ②：索引无同 id@version 条目时，
// 两种包旁命名（<pkg>.sha256 / <pkg 去 .tar.gz>.sha256）都必须被接受。
func TestScenarioDigestFromSidecar(t *testing.T) {
	preset := scenarioPreset{
		SchemaVersion: 1, ID: "digest-sidecar",
		Plugins: []scenarioPresetItem{{ID: "echo", Version: "0.1.0"}},
	}
	cases := []struct {
		name    string
		sidecar func(string) string
	}{
		{"包名全称", func(pkg string) string { return pkg + ".sha256" }},
		{"去arch后缀", func(pkg string) string { return strings.TrimSuffix(pkg, ".tar.gz") + ".sha256" }},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			fixture := newScenarioIndexFixture(t, preset, nil)
			pkg, sum := writeCLITestPackage(t, fixture.packagesDir, "echo", "0.1.0")
			writeScenarioSidecar(t, tc.sidecar(pkg), sum)

			var out, errOut bytes.Buffer
			code := runScenarioBatch(fixture.installOptions(t, preset.ID), &out, &errOut)
			if code != exitOK {
				t.Fatalf("sidecar 命中应安装成功，code=%d stdout=%s stderr=%s", code, out.String(), errOut.String())
			}
			if !strings.Contains(out.String(), "installed echo 0.1.0") ||
				!strings.Contains(out.String(), "摘要来源: 包旁 .sha256") {
				t.Fatalf("sidecar 命中输出不完整：%s", out.String())
			}
		})
	}
}

// TestScenarioDigestMissingFailsClosed 覆盖优先级 ③：索引无条目且包旁无摘要时
// 该条失败、不得调用安装，并给出「缺什么 / 怎么补 / 为什么不接受」的可操作文案。
func TestScenarioDigestMissingFailsClosed(t *testing.T) {
	preset := scenarioPreset{
		SchemaVersion: 1, ID: "digest-missing",
		Plugins: []scenarioPresetItem{{ID: "echo", Version: "0.1.0"}},
	}
	fixture := newScenarioIndexFixture(t, preset, nil)
	writeCLITestPackage(t, fixture.packagesDir, "echo", "0.1.0")

	var out, errOut bytes.Buffer
	code := runScenarioBatch(fixture.installOptions(t, preset.ID), &out, &errOut)
	if code != exitConfig {
		t.Fatalf("缺摘要退出码 = %d，期望 %d；stderr=%s", code, exitConfig, errOut.String())
	}
	text := errOut.String()
	for _, want := range []string{
		"缺少摘要", "echo-0.1.0.tar.gz.sha256", "echo-0.1.0.sha256",
		"--index-dir", "不接受无摘要安装", "无法判断包是否被替换", "不会跳过校验",
	} {
		if !strings.Contains(text, want) {
			t.Fatalf("缺摘要错误缺少 %q：\n%s", want, text)
		}
	}
	if strings.Contains(out.String(), "installed ") {
		t.Fatalf("缺摘要不得进入安装：stdout=%s", out.String())
	}
	if !strings.Contains(out.String(), "成功 0 项，失败 1 项") {
		t.Fatalf("缺摘要必须计入失败汇总：%s", out.String())
	}
	if _, err := os.Stat(filepath.Join(fixture.root, "state")); !os.IsNotExist(err) {
		t.Fatalf("缺摘要不应打开 / 创建状态目录，stat err=%v", err)
	}

	for _, tc := range []struct {
		name string
		body string
		want string
	}{
		{"空摘要文件", "", "为空"},
		{"大写摘要", strings.Repeat("A", 64) + "\n", "不是 64 位小写 hex"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			local := newScenarioIndexFixture(t, preset, nil)
			localPkg, _ := writeCLITestPackage(t, local.packagesDir, "echo", "0.1.0")
			if err := os.WriteFile(localPkg+".sha256", []byte(tc.body), 0o600); err != nil {
				t.Fatalf("写非法摘要失败: %v", err)
			}
			var localOut, localErr bytes.Buffer
			if code := runScenarioBatch(local.installOptions(t, preset.ID), &localOut, &localErr); code != exitConfig {
				t.Fatalf("非法 sidecar 退出码 = %d，期望 %d；stderr=%s", code, exitConfig, localErr.String())
			}
			if !strings.Contains(localErr.String(), tc.want) || strings.Contains(localOut.String(), "installed ") {
				t.Fatalf("非法 sidecar 未 fail-closed：stdout=%s stderr=%s", localOut.String(), localErr.String())
			}
		})
	}
}

// TestScenarioDigestMismatchRejected 覆盖摘要不符：索引给错摘要时由真实 installer
// 返回 ErrChecksum（exitConfig），不得落位、不得吞错、必须计入汇总。
func TestScenarioDigestMismatchRejected(t *testing.T) {
	preset := scenarioPreset{
		SchemaVersion: 1, ID: "digest-mismatch",
		Plugins: []scenarioPresetItem{{ID: "echo", Version: "0.1.0"}},
	}
	fixture := newScenarioIndexFixture(t, preset, nil)
	_, actual := writeCLITestPackage(t, fixture.packagesDir, "echo", "0.1.0")
	wrong := scenarioWrongDigest(actual)
	writeScenarioIndex(t, fixture, []scenarioIndexItem{{ID: "echo", Version: "0.1.0", SHA256: wrong}})

	var out, errOut bytes.Buffer
	code := runScenarioBatch(fixture.installOptions(t, preset.ID), &out, &errOut)
	if code != exitConfig {
		t.Fatalf("摘要不符退出码 = %d，期望 %d；stderr=%s", code, exitConfig, errOut.String())
	}
	text := errOut.String()
	for _, want := range []string{"包 sha256 不符", wrong, actual} {
		if !strings.Contains(text, want) {
			t.Fatalf("摘要不符错误缺少 %q：\n%s", want, text)
		}
	}
	if strings.Contains(out.String(), "installed ") {
		t.Fatalf("摘要不符不得宣告安装成功：stdout=%s", out.String())
	}
	if !strings.Contains(out.String(), "成功 0 项，失败 1 项") {
		t.Fatalf("摘要不符必须计入汇总：%s", out.String())
	}
	if _, err := os.Stat(filepath.Join(fixture.root, "state", "plugins", "echo", "0.1.0")); !os.IsNotExist(err) {
		t.Fatalf("摘要不符不得落位，stat err=%v", err)
	}
}

// TestScenarioDigestPartialFailureSummary 覆盖多包部分失败：缺摘要与摘要不符各失败一条，
// 其余包继续安装并成功；汇总计数与退出码如实，已成功项不回滚。
func TestScenarioDigestPartialFailureSummary(t *testing.T) {
	preset := scenarioPreset{
		SchemaVersion: 1, ID: "digest-partial",
		Plugins: []scenarioPresetItem{
			{ID: "echo", Version: "0.1.0"},
			{ID: "file", Version: "0.1.0"},
			{ID: "site", Version: "0.2.0"},
		},
	}
	fixture := newScenarioIndexFixture(t, preset, nil)
	_, echoSum := writeCLITestPackage(t, fixture.packagesDir, "echo", "0.1.0")
	writeCLITestPackage(t, fixture.packagesDir, "file", "0.1.0") // 无索引条目、无 sidecar
	_, siteSum := writeCLITestPackage(t, fixture.packagesDir, "site", "0.2.0")
	writeScenarioIndex(t, fixture, []scenarioIndexItem{
		{ID: "echo", Version: "0.1.0", SHA256: echoSum},
		{ID: "site", Version: "0.2.0", SHA256: scenarioWrongDigest(siteSum)},
	})

	var out, errOut bytes.Buffer
	code := runScenarioBatch(fixture.installOptions(t, preset.ID), &out, &errOut)
	if code != exitConfig {
		t.Fatalf("部分失败退出码 = %d，期望 %d；stderr=%s", code, exitConfig, errOut.String())
	}
	summary := out.String()
	for _, want := range []string{"共 3 项，成功 1 项，失败 2 项", "installed echo 0.1.0"} {
		if !strings.Contains(summary, want) {
			t.Fatalf("汇总缺 %q：%s", want, summary)
		}
	}
	if strings.Contains(summary, "installed file ") || strings.Contains(summary, "installed site ") {
		t.Fatalf("失败项不得宣告安装成功：%s", summary)
	}
	text := errOut.String()
	for _, want := range []string{"缺少摘要", "包 sha256 不符", "成功项不会被回滚"} {
		if !strings.Contains(text, want) {
			t.Fatalf("部分失败分诊缺 %q：\n%s", want, text)
		}
	}
	if _, err := os.Stat(filepath.Join(fixture.root, "state", "plugins", "echo", "0.1.0")); err != nil {
		t.Fatalf("已成功项不应被后续失败回滚：%v", err)
	}
}

// TestScenarioDigestDefaultIndexFromConfig 覆盖「未给 --index-dir 时回退配置 paths.index_dir」：
// 索引命中后应正常安装，证明默认索引分支与显式 --index-dir 同语义。
func TestScenarioDigestDefaultIndexFromConfig(t *testing.T) {
	t.Setenv(envScenarioIndexDir, "")
	t.Setenv("KORE_CONFIG", "")
	preset := scenarioPreset{
		SchemaVersion: 1, ID: "digest-default-index",
		Plugins: []scenarioPresetItem{{ID: "echo", Version: "0.1.0"}},
	}
	fixture := newScenarioIndexFixture(t, preset, nil)
	_, sum := writeCLITestPackage(t, fixture.packagesDir, "echo", "0.1.0")
	writeScenarioIndex(t, fixture, []scenarioIndexItem{{ID: "echo", Version: "0.1.0", SHA256: sum}})

	stateDir := filepath.Join(fixture.root, "state")
	cfgPath := filepath.Join(fixture.root, "cfg-default", "config.yaml")
	if err := os.MkdirAll(filepath.Dir(cfgPath), 0o700); err != nil {
		t.Fatalf("建配置目录失败: %v", err)
	}
	body := "server:\n  addr: \"127.0.0.1:1\"\npaths:\n  state_dir: " + stateDir +
		"\n  index_dir: " + fixture.indexDir + "\n"
	if err := os.WriteFile(cfgPath, []byte(body), 0o600); err != nil {
		t.Fatalf("写配置失败: %v", err)
	}
	opts := installOptions{
		scenario:    preset.ID,
		presetsDir:  fixture.presetsDir,
		packagesDir: fixture.packagesDir,
		config:      cfgPath,
		stateDir:    stateDir,
	}
	var out, errOut bytes.Buffer
	code := runScenarioBatch(opts, &out, &errOut)
	if code != exitOK {
		t.Fatalf("默认索引命中应安装成功，code=%d stdout=%s stderr=%s", code, out.String(), errOut.String())
	}
	if !strings.Contains(out.String(), "摘要来源: 索引") || !strings.Contains(out.String(), "installed echo 0.1.0") {
		t.Fatalf("默认索引分支输出不完整：%s", out.String())
	}
}
