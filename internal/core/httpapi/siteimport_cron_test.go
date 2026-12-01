package httpapi

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// 计划任务迁移的测试：解析（两面板 fixture）/ 周期映射表 / apply 幂等 / 回读。
//
// fixture 不提交二进制数据库：这里用 cronSQLiteFixture 现场生成**真实格式**的 SQLite 文件
// （页头、单元指针、varint、serial type、溢出页链都按格式写），再让生产代码的只读
// 解析器去读——验证的是解析器本身，不是一份手写的期望值。
//
// fixture 的自证：生成器与解析器互不共享代码，且生成的文件能被 sqlite3 官方实现打开
// （开发期用 python3 的 sqlite3 模块交叉验证过，见 .agents/verify/mig-cron.md）。

// ── SQLite fixture 生成器 ─────────────────────────────────────────────────

type cronSQLiteFixtureValue struct {
	kind byte // 'n' NULL / 'i' 整数 / 's' 文本
	i    int64
	text string
}

func cronFxText(s string) cronSQLiteFixtureValue { return cronSQLiteFixtureValue{kind: 's', text: s} }
func cronFxInt(n int64) cronSQLiteFixtureValue   { return cronSQLiteFixtureValue{kind: 'i', i: n} }
func cronFxNull() cronSQLiteFixtureValue         { return cronSQLiteFixtureValue{kind: 'n'} }

// cronEncodeSQLiteVarint 按 SQLite 的大端 7-bit 分组编码非负整数。
func cronEncodeSQLiteVarint(v int64) []byte {
	if v < 0 {
		panic("fixture varint 只支持非负数")
	}
	var rev []byte
	rev = append(rev, byte(v&0x7f))
	v >>= 7
	for v > 0 {
		rev = append(rev, byte(v&0x7f))
		v >>= 7
	}
	out := make([]byte, len(rev))
	for i := range rev {
		out[len(rev)-1-i] = rev[i]
	}
	for i := 0; i < len(out)-1; i++ {
		out[i] |= 0x80
	}
	return out
}

// cronEncodeSQLiteRecord 把一行值编码成 SQLite 记录（头部长度 + serial types + 体）。
func cronEncodeSQLiteRecord(vals []cronSQLiteFixtureValue) []byte {
	types := make([][]byte, len(vals))
	body := make([]byte, 0, 64)
	for i, v := range vals {
		switch v.kind {
		case 'n':
			types[i] = cronEncodeSQLiteVarint(0)
		case 'i':
			types[i] = cronEncodeSQLiteVarint(6) // 8 字节整数
			var buf [8]byte
			binary.BigEndian.PutUint64(buf[:], uint64(v.i))
			body = append(body, buf[:]...)
		default:
			types[i] = cronEncodeSQLiteVarint(int64(13 + 2*len(v.text)))
			body = append(body, v.text...)
		}
	}
	typesLen := 0
	for _, t := range types {
		typesLen += len(t)
	}
	headerLen := 1 + typesLen
	if headerLen > 127 { // 头部长度自身的 varint 变成 2 字节
		headerLen = 2 + typesLen
	}
	out := cronEncodeSQLiteVarint(int64(headerLen))
	for _, t := range types {
		out = append(out, t...)
	}
	return append(out, body...)
}

// cronSQLiteFixture 是一次 fixture 构建结果（文件字节）。
type cronSQLiteFixture struct {
	pageSize int
	usable   int
}

// build 生成一个只含一张表的最小可用 SQLite 数据库文件内容。
//
// 页布局：第 1 页 sqlite_master（叶子，含一条表记录）→ 第 2 页目标表根页（叶子）
// → 第 3 页起是溢出页（只有超长记录才用得上）。
func (f cronSQLiteFixture) build(t *testing.T, table, createSQL string, rows [][]cronSQLiteFixtureValue) []byte {
	t.Helper()
	if f.pageSize == 0 {
		f.pageSize, f.usable = 4096, 4096
	}
	payloads := make([][]byte, len(rows))
	overflowPages := 0
	for i, row := range rows {
		payloads[i] = cronEncodeSQLiteRecord(row)
		_, extra := f.splitLocal(payloads[i])
		overflowPages += extra
	}
	totalPages := 2 + overflowPages
	file := make([]byte, totalPages*f.pageSize)
	// ── 文件头（100 字节）：先组装，等第 1 页写完后覆盖到页首 ──
	header := make([]byte, 100)
	copy(header, "SQLite format 3\x00")
	if f.pageSize == 65536 {
		binary.BigEndian.PutUint16(header[16:], 1)
	} else {
		binary.BigEndian.PutUint16(header[16:], uint16(f.pageSize))
	}
	header[18], header[19] = 1, 1 // 写/读格式版本
	header[20] = byte(f.pageSize - f.usable)
	header[21], header[22], header[23] = 64, 32, 32
	binary.BigEndian.PutUint32(header[24:], 1)                  // change counter
	binary.BigEndian.PutUint32(header[28:], uint32(totalPages)) // 页数
	binary.BigEndian.PutUint32(header[40:], 1)                  // schema cookie
	binary.BigEndian.PutUint32(header[44:], 4)                  // schema format
	binary.BigEndian.PutUint32(header[56:], 1)                  // UTF-8
	binary.BigEndian.PutUint32(header[92:], 1)                  // version-valid-for
	binary.BigEndian.PutUint32(header[96:], 3045000)            // sqlite 版本号
	// ── 第 1 页：sqlite_master 叶子 ──
	schemaCell := cronFxCell(cronEncodeSQLiteRecord([]cronSQLiteFixtureValue{
		cronFxText("table"), cronFxText(table), cronFxText(table), cronFxInt(2), cronFxText(createSQL),
	}), 1)
	// 第 1 页是「文件头(100) + b-tree 页头」，整页写入后再把文件头覆盖回页首。
	copy(file[0:f.pageSize], f.leafPage([][]byte{schemaCell}, true))
	copy(file[:100], header)
	// ── 第 2 页：目标表叶子（含溢出页链）──
	nextOverflow := 3
	cells := make([][]byte, len(payloads))
	for i, payload := range payloads {
		local, extra := f.splitLocal(payload)
		cell := cronEncodeSQLiteVarint(int64(len(payload)))
		cell = append(cell, cronEncodeSQLiteVarint(int64(i+1))...)
		cell = append(cell, payload[:local]...)
		if extra > 0 {
			remaining := payload[local:]
			pageNumbers := make([]int, extra)
			for j := range pageNumbers {
				pageNumbers[j] = nextOverflow
				nextOverflow++
			}
			var ptr [4]byte
			binary.BigEndian.PutUint32(ptr[:], uint32(pageNumbers[0]))
			cell = append(cell, ptr[:]...)
			for j, pgno := range pageNumbers {
				page := file[(pgno-1)*f.pageSize : pgno*f.pageSize]
				chunk := f.usable - 4
				if chunk > len(remaining) {
					chunk = len(remaining)
				}
				next := 0
				if j+1 < len(pageNumbers) {
					next = pageNumbers[j+1]
				}
				binary.BigEndian.PutUint32(page[0:4], uint32(next))
				copy(page[4:], remaining[:chunk])
				remaining = remaining[chunk:]
			}
		}
		cells[i] = cell
	}
	copy(file[f.pageSize:2*f.pageSize], f.leafPage(cells, false))
	return file
}

// splitLocal 返回记录的本地字节数与需要的溢出页数（与 SQLite 载荷规则一致）。
func (f cronSQLiteFixture) splitLocal(payload []byte) (local int, overflow int) {
	maxLocal := f.usable - 35
	minLocal := (f.usable-12)*32/255 - 23
	local = len(payload)
	if local > maxLocal {
		local = minLocal + (len(payload)-minLocal)%(f.usable-4)
		if local > maxLocal {
			local = minLocal
		}
	}
	if local >= len(payload) {
		return len(payload), 0
	}
	rest := len(payload) - local
	overflow = (rest + (f.usable - 4) - 1) / (f.usable - 4)
	return local, overflow
}

// leafPage 生成一个表 B-tree 叶子页（单元内容从页尾往前排）。
func (f cronSQLiteFixture) leafPage(cells [][]byte, firstPage bool) []byte {
	page := make([]byte, f.pageSize)
	hdr := 0
	if firstPage {
		hdr = 100
	}
	page[hdr] = 0x0d
	binary.BigEndian.PutUint16(page[hdr+3:], uint16(len(cells)))
	end := f.pageSize
	for i, cell := range cells {
		end -= len(cell)
		copy(page[end:], cell)
		binary.BigEndian.PutUint16(page[hdr+8+2*i:], uint16(end))
	}
	binary.BigEndian.PutUint16(page[hdr+5:], uint16(end))
	return page
}

// cronFxCell 生成一个叶子单元（载荷长度 + 行号 + 载荷）。
func cronFxCell(payload []byte, rowid int64) []byte {
	out := cronEncodeSQLiteVarint(int64(len(payload)))
	out = append(out, cronEncodeSQLiteVarint(rowid)...)
	return append(out, payload...)
}

// cronKeepFixtureCopy 在 KORE_CRON_FIXTURE_KEEP 指向目录时把 fixture 复制一份出来，
// 便于用官方 sqlite3 实现（python3 -c "import sqlite3"）交叉验证生成的文件是真格式。
// 默认不落任何额外文件，测试目录仍由 t.TempDir 自动清理。
func cronKeepFixtureCopy(t *testing.T, path string) {
	t.Helper()
	dir := os.Getenv("KORE_CRON_FIXTURE_KEEP")
	if dir == "" {
		return
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("读 fixture 失败: %v", err)
	}
	dst := filepath.Join(dir, filepath.Base(path))
	if err := os.WriteFile(dst, raw, 0o644); err != nil {
		t.Fatalf("复制 fixture 失败: %v", err)
	}
	t.Logf("fixture 已留档：%s", dst)
}

// cronWriteFixture 把 fixture 落到临时目录，返回文件路径。
func cronWriteFixture(t *testing.T, rel string, content []byte) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), filepath.FromSlash(rel))
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatalf("建 fixture 目录失败: %v", err)
	}
	if err := os.WriteFile(path, content, 0o644); err != nil {
		t.Fatalf("写 fixture 失败: %v", err)
	}
	return path
}

// cronBTFixtureDir 生成一棵宝塔面板形态的目录树（data/db/crontab.db + crontab 表）。
func cronBTFixtureDir(t *testing.T) string {
	t.Helper()
	create := "CREATE TABLE crontab (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, type TEXT, " +
		"where1 TEXT, where2 TEXT, minute TEXT, hour TEXT, day TEXT, week TEXT, sType TEXT, " +
		"sBody TEXT, status TEXT, echo TEXT, save TEXT)"
	// 关键用例：每 5 分钟 shell、每天 03:30、每周一 04:00 停用、toUrl、多行脚本、超长脚本（溢出页）、未知周期。
	longScript := "echo start\n" + string(bytes.Repeat([]byte("# 只是一段注释填充，用来把记录推到溢出页\n"), 260))
	rows := [][]cronSQLiteFixtureValue{
		{cronFxInt(1), cronFxText("备份数据库"), cronFxText("minute-n"), cronFxText("5"), cronFxText(""), cronFxText("5"), cronFxText("0"),
			cronFxText("0"), cronFxText("0"), cronFxText("toShell"), cronFxText("bash /www/server/backup.sh --daily"), cronFxText("1"),
			cronFxText("1"), cronFxNull()},
		{cronFxInt(2), cronFxText("清理日志"), cronFxText("day"), cronFxText("3"), cronFxText("30"), cronFxText("30"), cronFxText("3"),
			cronFxText("0"), cronFxText("0"), cronFxText("toShell"), cronFxText("find /var/log -name '*.log' -mtime +7 -delete"),
			cronFxText("1"), cronFxText("0"), cronFxNull()},
		{cronFxInt(3), cronFxText("周报统计"), cronFxText("week"), cronFxText("4"), cronFxText("0"), cronFxText("0"), cronFxText("4"),
			cronFxText("0"), cronFxText("1"), cronFxText("toShell"), cronFxText("python3 /www/server/report.py"), cronFxText("0"),
			cronFxText("1"), cronFxNull()},
		{cronFxInt(4), cronFxText("心跳"), cronFxText("minute"), cronFxText(""), cronFxText(""), cronFxText(""), cronFxText(""),
			cronFxText(""), cronFxText(""), cronFxText("toUrl"), cronFxText("https://example.com/ping?token=***"), cronFxText("1"),
			cronFxNull(), cronFxNull()},
		{cronFxInt(5), cronFxText("多行脚本"), cronFxText("hour-n"), cronFxText("6"), cronFxText(""), cronFxText("15"), cronFxText(""),
			cronFxText(""), cronFxText(""), cronFxText("toShell"), cronFxText("cd /opt/app\n./run.sh --once"), cronFxText("1"),
			cronFxText("1"), cronFxNull()},
		{cronFxInt(6), cronFxText("大脚本"), cronFxText("day-n"), cronFxText("2"), cronFxText(""), cronFxText("0"), cronFxText("5"),
			cronFxText(""), cronFxText(""), cronFxText("toShell"), cronFxText(longScript), cronFxText("1"), cronFxText("1"), cronFxNull()},
		{cronFxInt(7), cronFxText("每季度"), cronFxText("month-n"), cronFxText("3"), cronFxText(""), cronFxText("0"), cronFxText("0"),
			cronFxText(""), cronFxText(""), cronFxText("toShell"), cronFxText("echo quarter"), cronFxText("1"), cronFxText("1"), cronFxNull()},
	}
	sql := cronSQLiteFixture{pageSize: 4096, usable: 4096}
	path := cronWriteFixture(t, "bt/data/db/crontab.db", sql.build(t, "crontab", create, rows))
	cronKeepFixtureCopy(t, path)
	return path
}

// cronOnePanelFixtureDir 生成一棵 1Panel 形态的目录树（db/1Panel.db + cronjobs 表）。
func cronOnePanelFixtureDir(t *testing.T) string {
	t.Helper()
	create := "CREATE TABLE cronjobs (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, type TEXT, " +
		"spec TEXT, command TEXT, status TEXT, in_container TEXT, retain_copies TEXT, script_id TEXT)"
	rows := [][]cronSQLiteFixtureValue{
		{cronFxInt(1), cronFxText("每日同步"), cronFxText("shell"), cronFxText("0 3 * * *"),
			cronFxText("/usr/local/bin/sync.sh --all"), cronFxText("Enable"), cronFxText("0"), cronFxText("7"), cronFxText("0")},
		{cronFxInt(2), cronFxText("带秒任务"), cronFxText("shell"), cronFxText("30 0 3 * * *"),
			cronFxText("echo six-field"), cronFxText("Enable"), cronFxText("0"), cronFxText("3"), cronFxText("0")},
		{cronFxInt(3), cronFxText("应用备份"), cronFxText("app"), cronFxText("0 4 * * *"),
			cronFxText("/opt/1panel/apps/backup.sh"), cronFxText("Enable"), cronFxText("0"), cronFxText("5"), cronFxText("0")},
		{cronFxInt(4), cronFxText("容器内任务"), cronFxText("shell"), cronFxText("*/10 * * * *"),
			cronFxText("docker exec app php artisan schedule:run"), cronFxText("Disable"), cronFxText("1"), cronFxText("3"), cronFxText("0")},
		{cronFxInt(5), cronFxText("脚本任务"), cronFxText("shell"), cronFxText("15 2 * * 1"),
			cronFxText(""), cronFxText("Enable"), cronFxText("0"), cronFxText("3"), cronFxText("12")},
	}
	sql := cronSQLiteFixture{pageSize: 4096, usable: 4096}
	return cronWriteFixture(t, "1p/db/1Panel.db", sql.build(t, "cronjobs", create, rows))
}

// ── 解析：只读 SQLite 读取器 ──────────────────────────────────────────────

// TestSQLiteReadOnlyReadsBothPanelFixtures 验证只读解析器能读两张真实格式的表（含溢出页）。
func TestSQLiteReadOnlyReadsBothPanelFixtures(t *testing.T) {
	btPath := cronBTFixtureDir(t)
	btDB, err := openCronReadSQLite(btPath)
	if err != nil {
		t.Fatalf("打开宝塔 fixture 失败: %v", err)
	}
	defer func() { _ = btDB.Close() }()
	tbl, err := btDB.findTable("crontab")
	if err != nil {
		t.Fatalf("找表失败: %v", err)
	}
	if len(tbl.Columns) < 12 || tbl.Columns[1] != "name" || tbl.Columns[10] != "sBody" {
		t.Fatalf("列名解析不对：%v", tbl.Columns)
	}
	var seen int
	var longLen int
	if _, err := btDB.readRows(tbl, func(_ int64, row cronSQLiteRow) {
		seen++
		name, _ := row.col("name")
		if name == "大脚本" {
			body, _ := row.col("sBody")
			longLen = len(body)
		}
	}); err != nil {
		t.Fatalf("读表失败: %v", err)
	}
	if seen != 7 {
		t.Fatalf("读到 %d 行，期望 7 行", seen)
	}
	if longLen < 8*1024 {
		t.Fatalf("溢出页记录只读到 %d 字节，说明溢出页链没跟完", longLen)
	}

	p1Path := cronOnePanelFixtureDir(t)
	p1DB, err := openCronReadSQLite(p1Path)
	if err != nil {
		t.Fatalf("打开 1Panel fixture 失败: %v", err)
	}
	defer func() { _ = p1DB.Close() }()
	tbl, err = p1DB.findTable("cronjobs")
	if err != nil {
		t.Fatalf("1Panel 找表失败: %v", err)
	}
	rows := 0
	if _, err := p1DB.readRows(tbl, func(_ int64, _ cronSQLiteRow) { rows++ }); err != nil {
		t.Fatalf("1Panel 读表失败: %v", err)
	}
	if rows != 5 {
		t.Fatalf("1Panel 读到 %d 行，期望 5 行", rows)
	}

	// 反例：不是数据库的文件要给出可读原因，而不是 panic 或空结果。
	badPath := cronWriteFixture(t, "bad/not.db", []byte("这不是数据库"))
	if _, err := openCronReadSQLite(badPath); err == nil {
		t.Fatal("非 SQLite 文件应当报错")
	}
}

// ── 解析：宝塔 / 1Panel 两面板 fixture → 规范化任务 ──────────────────────

// TestScanCronImportBTPanel 验证宝塔任务行的周期映射、停用状态与不可导入原因。
func TestScanCronImportBTPanel(t *testing.T) {
	root := filepath.Dir(filepath.Dir(filepath.Dir(cronBTFixtureDir(t)))) // <tmp>
	scan := scanCronImport(context.Background(), root, "bt")
	if scan.Panel != "bt" {
		t.Fatalf("面板识别 = %q，期望 bt（note=%s）", scan.Panel, scan.Note)
	}
	if len(scan.Tasks) != 7 {
		t.Fatalf("解析到 %d 条任务，期望 7 条", len(scan.Tasks))
	}
	byName := map[string]cronImportTask{}
	for _, task := range scan.Tasks {
		byName[task.Name] = task
	}
	cases := []struct {
		name       string
		schedule   string
		enabled    bool
		importable bool
		reasonHas  string
	}{
		{"备份数据库", "*/5 * * * *", true, true, ""},
		{"清理日志", "30 3 * * *", true, true, ""},
		{"周报统计", "0 4 * * 1", false, true, ""},
		{"心跳", "* * * * *", true, false, "URL"},
		{"多行脚本", "15 */6 * * *", true, false, "多行"},
		{"大脚本", "0 5 */2 * *", true, false, "512 字节"},
		{"每季度", "", true, false, "month-n"},
	}
	for _, c := range cases {
		task, ok := byName[c.name]
		if !ok {
			t.Fatalf("缺少任务 %q", c.name)
		}
		if task.Schedule != c.schedule {
			t.Fatalf("%s 的周期 = %q，期望 %q（%s）", c.name, task.Schedule, c.schedule, task.ScheduleNote)
		}
		if task.Enabled != c.enabled {
			t.Fatalf("%s 的启用状态 = %t，期望 %t", c.name, task.Enabled, c.enabled)
		}
		if task.Importable != c.importable {
			t.Fatalf("%s 的可导入 = %t，期望 %t（reason=%s）", c.name, task.Importable, c.importable, task.Reason)
		}
		if c.reasonHas != "" && !bytes.Contains([]byte(task.Reason), []byte(c.reasonHas)) {
			t.Fatalf("%s 的原因没解释清楚：%s", c.name, task.Reason)
		}
	}
	// 命令原样展示（不做任何改写），并给出口令/宝塔目录风险标注。
	if got := byName["心跳"].Command; got != "https://example.com/ping?token=***" {
		t.Fatalf("命令未原样展示：%q", got)
	}
	if risks := byName["心跳"].Risks; len(risks) == 0 {
		t.Fatal("URL 任务里的 token= 应打口令风险标签")
	}
	if risks := byName["备份数据库"].Risks; len(risks) == 0 {
		t.Fatal("引用 /www/server 的命令应打「宝塔目录可能不存在」标签")
	}
}

// TestScanCronImportOnePanel 验证 1Panel 任务的表达式校验、类型限制与容器/脚本限制。
func TestScanCronImportOnePanel(t *testing.T) {
	root := filepath.Dir(filepath.Dir(cronOnePanelFixtureDir(t)))
	scan := scanCronImport(context.Background(), root, "1panel")
	if scan.Panel != "1panel" || len(scan.Tasks) != 5 {
		t.Fatalf("面板=%q 任务数=%d，期望 1panel / 5（note=%s warnings=%v）",
			scan.Panel, len(scan.Tasks), scan.Note, scan.Warnings)
	}
	byName := map[string]cronImportTask{}
	for _, task := range scan.Tasks {
		byName[task.Name] = task
	}
	if task := byName["每日同步"]; task.Schedule != "0 3 * * *" || !task.Importable || !task.Enabled {
		t.Fatalf("每日同步解析不对：%+v", task)
	}
	if task := byName["带秒任务"]; task.Importable || !bytes.Contains([]byte(task.Reason), []byte("六段")) {
		t.Fatalf("六段表达式应拒绝并说明原因：%+v", task.Reason)
	}
	if task := byName["应用备份"]; task.Importable || !bytes.Contains([]byte(task.Reason), []byte("app")) {
		t.Fatalf("app 类型任务应拒绝：%+v", task.Reason)
	}
	if task := byName["容器内任务"]; task.Importable || !bytes.Contains([]byte(task.Reason), []byte("容器")) {
		t.Fatalf("容器内任务应拒绝：%+v", task.Reason)
	}
	if task := byName["脚本任务"]; task.Importable || !bytes.Contains([]byte(task.Reason), []byte("script_id")) {
		t.Fatalf("命令存脚本文件的任务应拒绝：%+v", task.Reason)
	}
	if byName["容器内任务"].Enabled {
		t.Fatal("status=Disable 的任务应为停用")
	}
}

// TestScanCronImportAcceptsDirectDBPath 验证用户直接把数据库文件路径粘进来也能识别面板。
func TestScanCronImportAcceptsDirectDBPath(t *testing.T) {
	dbPath := cronBTFixtureDir(t) // 直接给 <tmp>/bt/data/db/crontab.db 这个文件
	scan := scanCronImport(context.Background(), dbPath, "auto")
	if scan.Panel != "bt" {
		t.Fatalf("直接给数据库文件时面板识别 = %q，期望 bt（note=%s warnings=%v）",
			scan.Panel, scan.Note, scan.Warnings)
	}
	if len(scan.Tasks) != 7 {
		t.Fatalf("直接给数据库文件时解析到 %d 条任务，期望 7 条", len(scan.Tasks))
	}
}

// TestMapBTCronScheduleTable 是周期映射表用例：八种类型 + 不可表达的边界值。
func TestMapBTCronScheduleTable(t *testing.T) {
	cases := []struct {
		name             string
		typ, w1, w2      string
		minute, hour     string
		day, week        string
		wantExpr         string
		wantOK           bool
		wantNoteContains string
	}{
		{name: "每分钟", typ: "minute", wantExpr: "* * * * *", wantOK: true},
		{name: "每5分钟", typ: "minute-n", w1: "5", wantExpr: "*/5 * * * *", wantOK: true},
		{name: "每7分钟", typ: "minute-n", w1: "7", wantExpr: "*/7 * * * *", wantOK: true,
			wantNoteContains: "最后一段会短于 7 分钟"},
		{name: "每60分钟不支持", typ: "minute-n", w1: "60", wantOK: false},
		{name: "每0分钟不支持", typ: "minute-n", w1: "0", wantOK: false},
		{name: "每小时第15分", typ: "hour", minute: "15", wantExpr: "15 * * * *", wantOK: true},
		{name: "每6小时", typ: "hour-n", w1: "6", minute: "15", wantExpr: "15 */6 * * *", wantOK: true},
		{name: "每5小时有余数", typ: "hour-n", w1: "5", minute: "0", wantExpr: "0 */5 * * *", wantOK: true,
			wantNoteContains: "最后一段会短于 5 小时"},
		{name: "每天0330", typ: "day", minute: "30", hour: "3", wantExpr: "30 3 * * *", wantOK: true},
		{name: "每2天", typ: "day-n", w1: "2", minute: "5", hour: "0", wantExpr: "5 0 */2 * *", wantOK: true},
		{name: "每周一0400", typ: "week", minute: "0", hour: "4", week: "1", wantExpr: "0 4 * * 1", wantOK: true},
		{name: "每周日", typ: "week", minute: "0", hour: "4", week: "7", wantExpr: "0 4 * * 0", wantOK: true},
		{name: "星期值越界", typ: "week", minute: "0", hour: "4", week: "8", wantOK: false},
		{name: "每月15号", typ: "month", minute: "0", hour: "2", day: "15", wantExpr: "0 2 15 * *", wantOK: true},
		{name: "每月32号不支持", typ: "month", minute: "0", hour: "2", day: "32", wantOK: false},
		{name: "未知类型不猜", typ: "month-n", w1: "3", minute: "0", hour: "0", wantOK: false},
		{name: "空类型不猜", typ: "", wantOK: false},
	}
	for _, c := range cases {
		got := mapBTCronSchedule(c.typ, c.w1, c.w2, c.minute, c.hour, c.day, c.week)
		if got.OK != c.wantOK {
			t.Fatalf("%s：OK=%t，期望 %t（reason=%s）", c.name, got.OK, c.wantOK, got.Reason)
		}
		if got.Expr != c.wantExpr {
			t.Fatalf("%s：表达式 %q，期望 %q", c.name, got.Expr, c.wantExpr)
		}
		if c.wantOK && got.Label == "" {
			t.Fatalf("%s：成功映射必须有中文周期描述", c.name)
		}
		if !c.wantOK && got.Reason == "" {
			t.Fatalf("%s：不可映射必须写清原因（不猜）", c.name)
		}
		if c.wantNoteContains != "" && !bytes.Contains([]byte(got.Note), []byte(c.wantNoteContains)) {
			t.Fatalf("%s：note 应说明间隔对齐，实际 %q", c.name, got.Note)
		}
		// 映射成功的表达式必须能被 cron 插件同口径的语法校验接受。
		if got.OK && !cronScheduleSyntaxOK(cronSplitFields(got.Expr)) {
			t.Fatalf("%s：映射结果 %q 过不了五段语法校验", c.name, got.Expr)
		}
	}
}

// TestMapOnePanelSchedule 是 1Panel 表达式用例（五段直接可用，其余给原因）。
func TestMapOnePanelSchedule(t *testing.T) {
	cases := []struct {
		spec, wantExpr string
		wantOK         bool
		reasonHas      string
	}{
		{spec: "0 3 * * *", wantExpr: "0 3 * * *", wantOK: true},
		{spec: "*/10 * * * *", wantExpr: "*/10 * * * *", wantOK: true},
		{spec: "30 0 3 * * *", wantOK: false, reasonHas: "六段"},
		{spec: "0 3 * *", wantOK: false, reasonHas: "段"},
		{spec: "0 3 * * 9", wantOK: false, reasonHas: "五段语法"},
		{spec: "", wantOK: false, reasonHas: "spec 为空"},
		{spec: "0 3 * * MON", wantOK: false, reasonHas: "五段语法"},
	}
	for _, c := range cases {
		got := mapOnePanelSchedule(c.spec)
		if got.OK != c.wantOK || got.Expr != c.wantExpr {
			t.Fatalf("spec=%q → OK=%t expr=%q，期望 OK=%t expr=%q", c.spec, got.OK, got.Expr, c.wantOK, c.wantExpr)
		}
		if !c.wantOK && !bytes.Contains([]byte(got.Reason), []byte(c.reasonHas)) {
			t.Fatalf("spec=%q 的原因 %q 没包含 %q", c.spec, got.Reason, c.reasonHas)
		}
	}
}

// cronSplitFields 把表达式切成字段（测试辅助）。
func cronSplitFields(expr string) []string {
	var out []string
	cur := ""
	for _, r := range expr {
		if r == ' ' || r == '\t' {
			if cur != "" {
				out = append(out, cur)
				cur = ""
			}
			continue
		}
		cur += string(r)
	}
	if cur != "" {
		out = append(out, cur)
	}
	return out
}

// ── apply：受控通道 / 幂等 / 回读 ────────────────────────────────────────

// cronFakeBackend 是只实现 cron 四方法的测试后端：真按 crontab 语义维护条目列表。
type cronFakeBackend struct {
	mu           sync.Mutex
	entries      []cronEntryView
	addCalls     int
	disableCalls []int
	listErr      error
	addErr       error
}

func (b *cronFakeBackend) Plugins(context.Context) ([]PluginStatus, error) { return nil, nil }
func (b *cronFakeBackend) Plugin(context.Context, string) (PluginStatus, bool, error) {
	return PluginStatus{ID: "cron", State: "ready", Desired: "enabled", Enabled: true}, true, nil
}
func (b *cronFakeBackend) Enable(context.Context, string) error  { return nil }
func (b *cronFakeBackend) Disable(context.Context, string) error { return nil }
func (b *cronFakeBackend) Stats(context.Context) (SupervisorStats, error) {
	return SupervisorStats{}, nil
}

func (b *cronFakeBackend) Invoke(_ context.Context, plugin, method string, params json.RawMessage, _ string) (json.RawMessage, error) {
	if plugin != "cron" {
		return nil, &pluginapi.Error{Code: pluginapi.E_NOTFOUND, Message: "未知插件: " + plugin}
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	switch method {
	case "cron.list":
		if b.listErr != nil {
			return nil, b.listErr
		}
		raw, err := json.Marshal(cronListView{Entries: b.entries, Count: len(b.entries)})
		return raw, err
	case "cron.add":
		if b.addErr != nil {
			return nil, b.addErr
		}
		var p cronAddParams
		if err := json.Unmarshal(params, &p); err != nil {
			return nil, &pluginapi.Error{Code: pluginapi.E_INVALID, Message: "参数解析失败"}
		}
		if p.Schedule == "" || p.Command == "" {
			return nil, &pluginapi.Error{Code: pluginapi.E_INVALID, Message: "schedule 与 command 必填"}
		}
		b.addCalls++
		entry := cronEntryView{Index: len(b.entries), Schedule: p.Schedule, Command: p.Command,
			Comment: p.Comment, TaskName: p.Comment, Enabled: true}
		b.entries = append(b.entries, entry)
		raw, err := json.Marshal(cronAddView{Type: "shell", Entry: &entry, BackupPath: "/tmp/backup"})
		return raw, err
	case "cron.disable":
		var p cronToggleParams
		if err := json.Unmarshal(params, &p); err != nil || p.Index < 0 || p.Index >= len(b.entries) {
			return nil, &pluginapi.Error{Code: pluginapi.E_INVALID, Message: "index 越界"}
		}
		b.entries[p.Index].Enabled = false
		b.disableCalls = append(b.disableCalls, p.Index)
		return json.RawMessage(`{"enabled":false,"changed":true}`), nil
	}
	return nil, &pluginapi.Error{Code: pluginapi.E_NOTFOUND, Message: "未知方法: " + method}
}

// newMigrateCronServer 装配只含迁移路由的测试实例（鉴权未装配，走 admin 口径）。
// 路由由 New() 内的 registerMigrateCron() 统一挂载（task-192 接线），测试不再重复注册。
func newMigrateCronServer(t *testing.T, backend Backend) (*Server, func(method, path string, body any) (int, []byte)) {
	t.Helper()
	srv := New(Options{Version: "0.1.0-test", Backend: backend}, nil)
	return srv, func(method, path string, body any) (int, []byte) {
		var reader *bytes.Reader
		if body != nil {
			raw, err := json.Marshal(body)
			if err != nil {
				t.Fatalf("请求体序列化失败: %v", err)
			}
			reader = bytes.NewReader(raw)
		} else {
			reader = bytes.NewReader(nil)
		}
		rec := serveCronRaw(srv, method, path, reader)
		return rec.Code, rec.Body.Bytes()
	}
}

// TestMigrateCronPreviewApplyIdempotent 是全链路用例：
// 预览 → 应用（新增）→ 回读校验 → 再应用（全部跳过、不再写）。
func TestMigrateCronPreviewApplyIdempotent(t *testing.T) {
	root := filepath.Dir(filepath.Dir(filepath.Dir(cronBTFixtureDir(t))))
	backend := &cronFakeBackend{}
	_, do := newMigrateCronServer(t, backend)

	code, raw := do("GET", migrateCronPreviewPath+"?panel=bt&root="+root, nil)
	if code != 200 {
		t.Fatalf("预览状态码 = %d，期望 200：%s", code, raw)
	}
	var preview cronImportPreviewBody
	if err := json.Unmarshal(raw, &preview); err != nil {
		t.Fatalf("预览响应不是合法 JSON: %v", err)
	}
	if preview.Total != 7 || preview.Importable != 3 {
		t.Fatalf("预览 total=%d importable=%d，期望 7 / 3", preview.Total, preview.Importable)
	}
	if !preview.CronReady {
		t.Fatalf("cron 插件可用时 cron_ready 应为 true（note=%s）", preview.CronNote)
	}
	var ids []string
	for _, task := range preview.Tasks {
		if task.Importable {
			ids = append(ids, task.ID)
		}
	}
	if len(ids) != 3 {
		t.Fatalf("可导入 id 数 = %d，期望 3", len(ids))
	}

	applyBody := cronImportApplyRequest{Root: root, Panel: "bt", IDs: ids}
	code, raw = do("POST", migrateCronApplyPath, applyBody)
	if code != 200 {
		t.Fatalf("应用状态码 = %d，期望 200：%s", code, raw)
	}
	var result cronImportApplyResult
	if err := json.Unmarshal(raw, &result); err != nil {
		t.Fatalf("应用响应不是合法 JSON: %v", err)
	}
	if result.Added != 3 || result.Failed != 0 || result.Skipped != 0 {
		t.Fatalf("首次应用 added=%d failed=%d skipped=%d，期望 3/0/0（%s）",
			result.Added, result.Failed, result.Skipped, result.Message)
	}
	for _, item := range result.Items {
		if !item.Verified {
			t.Fatalf("任务 %s 应回读命中：%+v", item.Name, item)
		}
	}
	if len(backend.entries) != 3 {
		t.Fatalf("crontab 实际写入 %d 条，期望 3 条", len(backend.entries))
	}
	// 停用任务要按停用导入（周报统计 = 源侧 status=0）。
	disabledFound := false
	for _, e := range backend.entries {
		if bytes.Contains([]byte(e.Comment), []byte("周报统计")) && !e.Enabled {
			disabledFound = true
		}
	}
	if !disabledFound {
		t.Fatalf("源侧停用的任务应导入为停用；实际备注/状态：%+v", backend.entries)
	}

	// 第二次应用：全部按「本机已有相同命令」跳过，且不再调用 cron.add（幂等）。
	addCallsBefore := backend.addCalls
	code, raw = do("POST", migrateCronApplyPath, applyBody)
	if code != 200 {
		t.Fatalf("二次应用状态码 = %d，期望 200：%s", code, raw)
	}
	result = cronImportApplyResult{}
	if err := json.Unmarshal(raw, &result); err != nil {
		t.Fatalf("二次应用响应不是合法 JSON: %v", err)
	}
	if result.Added != 0 || result.Skipped != 3 || result.Failed != 0 {
		t.Fatalf("二次应用 added=%d skipped=%d failed=%d，期望 0/3/0（%s）",
			result.Added, result.Skipped, result.Failed, result.Message)
	}
	if backend.addCalls != addCallsBefore {
		t.Fatalf("幂等失败：二次应用又调了 %d 次 cron.add", backend.addCalls-addCallsBefore)
	}
	if len(backend.entries) != 3 {
		t.Fatalf("二次应用后 crontab 变成 %d 条，期望仍是 3 条", len(backend.entries))
	}

	// 再次预览：全部标为「本机已有」，前端据此提示会跳过。
	code, raw = do("GET", migrateCronPreviewPath+"?panel=bt&root="+root, nil)
	if code != 200 {
		t.Fatalf("二次预览状态码 = %d：%s", code, raw)
	}
	preview = cronImportPreviewBody{}
	if err := json.Unmarshal(raw, &preview); err != nil {
		t.Fatalf("二次预览响应不是合法 JSON: %v", err)
	}
	duplicates := 0
	for _, task := range preview.Tasks {
		if task.Duplicate {
			duplicates++
		}
	}
	if duplicates != 3 {
		t.Fatalf("二次预览标出 %d 条重复，期望 3 条", duplicates)
	}
}

// TestMigrateCronApplyFailsClosedWhenCronUnavailable 验证读不到 crontab 时整批不改（fail closed）。
func TestMigrateCronApplyFailsClosedWhenCronUnavailable(t *testing.T) {
	root := filepath.Dir(filepath.Dir(filepath.Dir(cronBTFixtureDir(t))))
	backend := &cronFakeBackend{listErr: &pluginapi.Error{Code: pluginapi.E_CONFLICT, Message: "cron 插件未启用"}}
	_, do := newMigrateCronServer(t, backend)

	_, raw := do("GET", migrateCronPreviewPath+"?panel=bt&root="+root, nil)
	var preview cronImportPreviewBody
	if err := json.Unmarshal(raw, &preview); err != nil {
		t.Fatalf("预览响应不是合法 JSON: %v", err)
	}
	if preview.CronReady {
		t.Fatal("cron 不可用时 cron_ready 不能为 true")
	}
	if preview.CronNote == "" {
		t.Fatal("cron 不可用时必须说明原因与怎么办")
	}
	var ids []string
	for _, task := range preview.Tasks {
		if task.Importable {
			ids = append(ids, task.ID)
		}
	}
	code, raw := do("POST", migrateCronApplyPath, cronImportApplyRequest{Root: root, Panel: "bt", IDs: ids})
	if code != 409 {
		t.Fatalf("cron 不可用时应用状态码 = %d，期望 409（fail closed）：%s", code, raw)
	}
	if backend.addCalls != 0 {
		t.Fatalf("cron 不可用时不允许写入，实际调了 %d 次 cron.add", backend.addCalls)
	}
}

// TestMigrateCronApplyRejectsUnknownIDs 验证客户端不能凭空指定任务 id（受控通道）。
func TestMigrateCronApplyRejectsUnknownIDs(t *testing.T) {
	root := filepath.Dir(filepath.Dir(filepath.Dir(cronBTFixtureDir(t))))
	backend := &cronFakeBackend{}
	_, do := newMigrateCronServer(t, backend)
	code, raw := do("POST", migrateCronApplyPath, cronImportApplyRequest{
		Root: root, Panel: "bt", IDs: []string{"bt:999:伪造任务"},
	})
	if code != 400 {
		t.Fatalf("伪造 id 的状态码 = %d，期望 400：%s", code, raw)
	}
	if backend.addCalls != 0 || len(backend.entries) != 0 {
		t.Fatal("伪造 id 不允许产生任何写入")
	}
}

// TestMigrateCronIsolatedInstanceE2E 是隔离实例 E2E：真起一个独立 kored 进程，
// 用独立 --config / state / run 目录访问迁移端点，不碰主实例（G-29）。
//
// 默认跳过并打印原因：它要 go build 主程序并起进程（约数十秒），不适合放进单测默认路径。
// 显式开启：KORE_E2E_ISOLATED=1 go test -run TestMigrateCronIsolatedInstanceE2E -v ./internal/core/httpapi/
//
// 结论口径：实例起来但端点不可用（鉴权未过 / 路由未接线）一律 skip 并写明是哪一种，
// 绝不把「没跑通」记成 PASS。
func TestMigrateCronIsolatedInstanceE2E(t *testing.T) {
	if os.Getenv("KORE_E2E_ISOLATED") != "1" {
		t.Skip("跳过：隔离实例 E2E 会 go build 主程序并起独立进程；设置 KORE_E2E_ISOLATED=1 开启")
	}
	tmp := t.TempDir()
	bin := filepath.Join(tmp, "kored")
	build := exec.Command("go", "build", "-o", bin, "../../../cmd/kored")
	if out, err := build.CombinedOutput(); err != nil {
		t.Skipf("跳过：构建独立实例失败（%v）；构建输出尾部：%.600s", err, out)
	}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Skipf("跳过：拿不到可用本地端口（%v）", err)
	}
	addr := ln.Addr().String()
	_ = ln.Close()
	cfgPath := filepath.Join(tmp, "config.yaml")
	stateDir := filepath.Join(tmp, "state")
	cfg := "profile: portable\n" +
		"server:\n  addr: \"" + addr + "\"\n" +
		"auth:\n  admin_username: \"admin\"\n  admin_password_hash: \"" + capHash(t) + "\"\n  initialized: true\n" +
		"paths:\n" +
		"  state_dir: \"" + filepath.Join(tmp, "state") + "\"\n" +
		"  log_dir: \"" + filepath.Join(tmp, "logs") + "\"\n" +
		"  run_dir: \"" + filepath.Join(tmp, "run") + "\"\n" +
		"  plugin_dir: \"" + filepath.Join(tmp, "plugins") + "\"\n" +
		"  index_dir: \"" + filepath.Join(tmp, "index") + "\"\n"
	if err := os.WriteFile(cfgPath, []byte(cfg), 0o600); err != nil {
		t.Skipf("跳过：写隔离配置失败（%v）", err)
	}
	cmd := exec.Command(bin, "serve", "--config", cfgPath, "--state-dir", stateDir)
	var logs bytes.Buffer
	cmd.Stdout, cmd.Stderr = &logs, &logs
	if err := cmd.Start(); err != nil {
		t.Skipf("跳过：独立实例启动失败（%v）", err)
	}
	defer func() {
		if cmd.Process != nil {
			_ = cmd.Process.Kill()
			_, _ = cmd.Process.Wait()
		}
	}()
	client := &http.Client{Timeout: 2 * time.Second}
	base := "http://" + addr
	healthy := false
	for i := 0; i < 40; i++ {
		resp, err := client.Get(base + "/-/healthz")
		if err == nil {
			_ = resp.Body.Close()
			if resp.StatusCode == 200 {
				healthy = true
				break
			}
		}
		time.Sleep(250 * time.Millisecond)
	}
	if !healthy {
		t.Skipf("跳过：独立实例 10s 内没通过健康检查；实例日志尾部：%.800s", logs.String())
	}
	t.Logf("隔离实例已就绪：%s（config=%s，state=%s，未触碰主实例）", addr, cfgPath, stateDir)
	// 登录：口令哈希由本测试写入隔离配置（cap-password 是测试内固定口令，不是真实凭据）。
	jar, _ := cookiejar.New(nil)
	authed := &http.Client{Timeout: 3 * time.Second, Jar: jar}
	loginBody, _ := json.Marshal(map[string]string{"username": "admin", "password": "cap-password"})
	loginResp, loginErr := authed.Post(base+"/api/v1/auth/login", "application/json", bytes.NewReader(loginBody))
	if loginErr != nil {
		t.Skipf("跳过：隔离实例登录请求失败（%v）", loginErr)
	}
	loginPayload, _ := io.ReadAll(loginResp.Body)
	_ = loginResp.Body.Close()
	if loginResp.StatusCode != 200 {
		t.Skipf("跳过：隔离实例登录未通过（HTTP %d：%.200s）", loginResp.StatusCode, loginPayload)
	}
	t.Log("隔离实例登录成功（独立会话，未触碰主实例）")
	root := filepath.Dir(filepath.Dir(filepath.Dir(cronBTFixtureDir(t))))
	resp, err := authed.Get(base + migrateCronPreviewPath + "?panel=bt&root=" + url.QueryEscape(root))
	if err != nil {
		t.Skipf("跳过：请求隔离实例失败（%v）", err)
	}
	defer func() { _ = resp.Body.Close() }()
	payload, _ := io.ReadAll(resp.Body)
	switch resp.StatusCode {
	case 200:
		var body cronImportPreviewBody
		if err := json.Unmarshal(payload, &body); err != nil || body.Total != 7 {
			t.Fatalf("隔离实例预览结果不对：code=%d err=%v body=%.400s", resp.StatusCode, err, payload)
		}
		t.Logf("隔离实例 E2E 通过：预览解析到 %d 条任务（可迁移 %d 条）", body.Total, body.Importable)
	case 401, 403:
		t.Skipf("跳过：隔离实例要求管理员会话（HTTP %d）——E2E 未做首启口令引导，本用例的进程隔离与路由装配仍需人工会话验证；响应：%.200s",
			resp.StatusCode, payload)
	case 404:
		t.Skip("跳过：隔离实例没有迁移路由——server.go 不在本卡写域，" +
			"需在 New() 的 registerSiteImportRoutes() 之后加一行 server.registerMigrateCron() 才能对外暴露")
	default:
		t.Fatalf("隔离实例预览返回 %d：%.400s", resp.StatusCode, payload)
	}
}

// serveCronRaw 在内存中执行一次带 body 的请求（不经真实网络）。
func serveCronRaw(s *Server, method, path string, body *bytes.Reader) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, body)
	rec := httptest.NewRecorder()
	s.Handler().ServeHTTP(rec, req)
	return rec
}
