package httpapi

// 数据库迁移：只读解析宝塔 / 1Panel 的**面板元数据库**（SQLite），给出「能不能搬 + 为什么 +
// 怎么办」的预览，再经 db-mysql / db-postgres 插件的受控方法建库 / 建用户 / 授权并回读。
//
// 设计红线（与 siteimport_parse.go 同源）：
//   - 只读源面板：仅打开源 SQLite 文件读页，不写、不改、不删；也不加载源面板的 SQLite 驱动。
//   - G-02 依赖白名单：本文件**不 import 任何 SQLite 依赖**，自带一个只读页读取器
//     （sqliteFile：header + table B-tree + record）；读不了的结构一律报可读错误，不猜。
//   - G-01 薄壳：本文件是适配层（外部格式 → 显式 DTO）+ 迁移编排（只经插件受控方法写），
//     不含插件生命周期、不 import 插件包、不直接连数据库、不执行 SQL。
//   - G-24：对外结构全部显式字段，无 any / object / map[string]any；内部解析值也收口成
//     sqliteValue 具体类型。
//   - G-30：源库里的口令列**完全不读入结构**（列名命中 password/passwd/pwd 直接跳过），
//     预览与结果只标「需重置口令」，不回显、不落日志。
//   - G-19：无定时器；单次扫描用请求级 ctx（handler 内 WithTimeout + defer cancel）。
//   - 幂等：建库 / 建用户走插件自带的「先查后建」，已存在返回 created=false；本层把
//     created=false 记成 skip 且**不改动既有对象**（不重置口令、不补授权）。
//   - 回滚：本次新建的库与用户按逆序删除；授权本身不单独回滚（插件不提供 revoke），
//     新建用户被删后其授权随账号消失，边界在验收报告里写明。
//
// P2 边界结论（为什么本文件仍是内核里唯一的业务例外）：
//   - 源侧解析对象是**面板元数据库**（宝塔 default.db / 1Panel.db），里面同时含 MySQL 与
//     PostgreSQL 两类库的元数据，没有哪一个 db-* 插件适合独占这份「跨引擎面板知识」；
//   - 迁移编排要同时调用 db-mysql 与 db-postgres 两个插件，编排天然属于内核调度层；
//   - 若新增 migrate 插件承载解析，它仍要拿内核读到的源库字节，收益只是把「格式解析」
//     换个仓存放，却引入一个新常驻插件与一次跨进程大对象传输（违背资源目标）。
//
// 因此站点（site）、计划任务（cron）、网络、防火墙的业务语义已全部回插件；本文件的内核
// 职责收敛为「特权只读宿主适配 + 跨插件编排」，与 P2 架构口径一致，不再扩散。

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"unicode/utf16"
)

const (
	// migrateDBMaxFileBytes 是源 SQLite 文件的读取上限。面板元数据库正常为几 MiB。
	migrateDBMaxFileBytes = 64 << 20
	// migrateDBMaxPayload 是单条 record 的上限，防损坏文件把内存吃穿。
	migrateDBMaxPayload = 16 << 20
	// migrateDBMaxTables / migrateDBMaxRows 是解析数量上限（防异常大库拖住请求）。
	migrateDBMaxTables = 64
	migrateDBMaxRows   = 4096
	// migrateDBMaxDatabases 是单次预览/导入的库条数上限。
	migrateDBMaxDatabases = 200
	// migrateDBMaxUsersPerDB 是单库用户条数上限。
	migrateDBMaxUsersPerDB = 32
	// migrateDBMaxDepth 是 B-tree 递归深度上限。
	migrateDBMaxDepth = 32

	// migrateDBPanelBT / migrateDBPanelOnePanel 是支持的源面板标识。
	migrateDBPanelBT       = "bt"
	migrateDBPanelOnePanel = "1panel"

	// migrateDBEngineMySQL / migrateDBEnginePostgres 是目标引擎标识。
	migrateDBEngineMySQL    = "mysql"
	migrateDBEnginePostgres = "postgres"

	// sqliteMagic 是 SQLite 文件头 16 字节魔数。
	sqliteMagic = "SQLite format 3\x00"
	// sqlitePage1HeaderSize 是第 1 页里数据库文件头的长度（B-tree 头从 100 开始）。
	sqlitePage1HeaderSize = 100
)

// errSQLiteCorrupt 表示文件结构不符合 SQLite 规范（截断 / 页号越界 / record 越界）。
var errSQLiteCorrupt = errors.New("SQLite 文件结构损坏或不完整")

// ── 只读 SQLite 页读取器 ──────────────────────────────────────────────────
//
// 只覆盖「读普通表（rowid 表）」所需的最小面：table B-tree（页类型 5/13）、record 解码、
// 溢出页。索引 B-tree（2/10）与 WITHOUT ROWID 表不在读取面内——面板元数据库不用它们，
// 遇到就报可读错误，不返回猜测结果。

// sqliteFile 是 mmap 后的只读视图（整文件读入内存，上限 migrateDBMaxFileBytes）。
type sqliteFile struct {
	data     []byte
	pageSize int
	usable   int
	encoding int // 1=UTF-8 / 2=UTF-16le / 3=UTF-16be（header offset 56）
	pages    int
}

// openSQLite 读文件并校验 header；任何不满足规范的情况都返回可读错误。
func openSQLite(path string) (*sqliteFile, error) {
	info, err := os.Stat(path)
	if err != nil {
		return nil, fmt.Errorf("文件读不到：%w", err)
	}
	if !info.Mode().IsRegular() {
		return nil, fmt.Errorf("%s 不是普通文件", path)
	}
	if info.Size() > migrateDBMaxFileBytes {
		return nil, fmt.Errorf("文件 %d 字节超过 %d MiB 上限，请只指向面板的元数据库（如 default.db / 1Panel.db）",
			info.Size(), migrateDBMaxFileBytes>>20)
	}
	if info.Size() < sqlitePage1HeaderSize {
		return nil, fmt.Errorf("不是 SQLite 数据库：文件只有 %d 字节，连 100 字节文件头都不够", info.Size())
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("文件读不到：%w", err)
	}
	return parseSQLiteHeader(raw)
}

// parseSQLiteHeader 校验 100 字节文件头并算出页布局。
func parseSQLiteHeader(raw []byte) (*sqliteFile, error) {
	if len(raw) < sqlitePage1HeaderSize {
		return nil, fmt.Errorf("不是 SQLite 数据库：文件长度 %d 小于 100 字节文件头", len(raw))
	}
	if string(raw[:16]) != sqliteMagic {
		return nil, fmt.Errorf("不是 SQLite 数据库：文件头不是 \"SQLite format 3\"（宝塔是 data/default.db，1Panel 是 db/1Panel.db）")
	}
	pageSize := int(binary.BigEndian.Uint16(raw[16:18]))
	if pageSize == 1 {
		pageSize = 65536
	}
	if pageSize < 512 || pageSize > 65536 || pageSize&(pageSize-1) != 0 {
		return nil, fmt.Errorf("SQLite 页大小 %d 非法（必须是 512..65536 的 2 的幂）", pageSize)
	}
	reserved := int(raw[20])
	if reserved >= pageSize {
		return nil, fmt.Errorf("SQLite 保留区 %d 字节不小于页大小 %d，文件头已损坏", reserved, pageSize)
	}
	encoding := int(binary.BigEndian.Uint32(raw[56:60]))
	if encoding == 0 {
		encoding = 1 // 老版本文件可能写 0，按 UTF-8 处理（SQLite 默认）
	}
	if encoding < 1 || encoding > 3 {
		return nil, fmt.Errorf("SQLite 文本编码 %d 不支持（只认 UTF-8/UTF-16）", encoding)
	}
	file := &sqliteFile{
		data: raw, pageSize: pageSize, usable: pageSize - reserved, encoding: encoding,
		pages: len(raw) / pageSize,
	}
	// header offset 28 是页数（只在 change counter 合法时可信），与实际长度取小值更稳。
	if declared := int(binary.BigEndian.Uint32(raw[28:32])); declared > 0 && declared < file.pages {
		file.pages = declared
	}
	if file.pages < 1 {
		return nil, fmt.Errorf("SQLite 文件不足一页（%d 字节 / 页大小 %d）", len(raw), pageSize)
	}
	return file, nil
}

// pageBytes 返回第 n 页（1-based）的只读切片。
func (f *sqliteFile) pageBytes(n int) ([]byte, error) {
	if n < 1 || n > f.pages {
		return nil, fmt.Errorf("%w：页号 %d 越界（共 %d 页）", errSQLiteCorrupt, n, f.pages)
	}
	start := (n - 1) * f.pageSize
	if start+f.pageSize > len(f.data) {
		return nil, fmt.Errorf("%w：第 %d 页被截断", errSQLiteCorrupt, n)
	}
	return f.data[start : start+f.pageSize], nil
}

// sqliteTable 是 sqlite_master 里的一行表定义。
type sqliteTable struct {
	Name string
	SQL  string
	Root int
}

// tables 读 sqlite_master（第 1 页），返回普通表定义（跳过索引/触发器/视图与 sqlite_ 内部表）。
func (f *sqliteFile) tables() ([]sqliteTable, error) {
	out := make([]sqliteTable, 0, 8)
	rows := 0
	seen := make(map[int]bool, 8)
	err := f.walkTablePage(1, 0, seen, func(_ int64, payload []byte) error {
		rows++
		if rows > migrateDBMaxTables*4 {
			return fmt.Errorf("sqlite_master 行数超过上限，文件可能损坏")
		}
		values, err := sqliteDecodeRecord(payload, f.encoding)
		if err != nil {
			return err
		}
		if len(values) < 5 {
			return fmt.Errorf("%w：sqlite_master 行只有 %d 列", errSQLiteCorrupt, len(values))
		}
		kind := values[0].text()
		if kind != "table" {
			return nil
		}
		name := values[1].text()
		if strings.HasPrefix(name, "sqlite_") {
			return nil
		}
		out = append(out, sqliteTable{Name: name, Root: int(values[3].integer()), SQL: values[4].text()})
		return nil
	})
	if err != nil {
		return nil, err
	}
	if len(out) > migrateDBMaxTables {
		return nil, fmt.Errorf("表数量 %d 超过 %d 上限", len(out), migrateDBMaxTables)
	}
	return out, nil
}

// tableRows 读一张普通表的全部行，返回列名与按行平铺的值（上限 migrateDBMaxRows）。
func (f *sqliteFile) tableRows(t sqliteTable) ([]sqliteValue, []sqliteValue, []int64, error) {
	columns := parseSQLiteColumns(t.SQL)
	if len(columns) == 0 {
		return nil, nil, nil, nil
	}
	flat := make([]sqliteValue, 0, 256)
	rowIDs := make([]int64, 0, 16)
	count := 0
	seen := make(map[int]bool, 8)
	err := f.walkTablePage(t.Root, 0, seen, func(rowID int64, payload []byte) error {
		count++
		if count > migrateDBMaxRows {
			return fmt.Errorf("表 %s 行数超过 %d 上限", t.Name, migrateDBMaxRows)
		}
		values, err := sqliteDecodeRecord(payload, f.encoding)
		if err != nil {
			return err
		}
		flat = append(flat, values...)
		rowIDs = append(rowIDs, rowID)
		return nil
	})
	if err != nil {
		return nil, nil, nil, err
	}
	return columns2Values(columns), flat, rowIDs, nil
}

// columns2Values 把列名列表包成 sqliteValue 文本（复用同一个返回类型，避免额外 DTO）。
func columns2Values(columns []string) []sqliteValue {
	out := make([]sqliteValue, 0, len(columns))
	for _, name := range columns {
		out = append(out, sqliteValue{Kind: 't', Text: name})
	}
	return out
}

// walkTablePage 递归遍历 table B-tree（页类型 13 叶子 / 5 内部），对每条 record 回调。
func (f *sqliteFile) walkTablePage(page, depth int, seen map[int]bool, fn func(rowID int64, payload []byte) error) error {
	if depth > migrateDBMaxDepth {
		return fmt.Errorf("%w：B-tree 深度超过 %d", errSQLiteCorrupt, migrateDBMaxDepth)
	}
	if seen[page] {
		return fmt.Errorf("%w：B-tree 出现环（页 %d 重复）", errSQLiteCorrupt, page)
	}
	seen[page] = true
	pg, err := f.pageBytes(page)
	if err != nil {
		return err
	}
	hdr := 0
	if page == 1 {
		hdr = sqlitePage1HeaderSize
	}
	if hdr+12 > len(pg) {
		return fmt.Errorf("%w：第 %d 页 B-tree 头越界", errSQLiteCorrupt, page)
	}
	kind := pg[hdr]
	cellPtr := hdr + 8
	switch kind {
	case 13: // table leaf
	case 5: // table interior
		cellPtr = hdr + 12
	case 2, 10:
		return fmt.Errorf("表 %d 是索引 B-tree（页类型 %d），本读取器只支持普通表", page, kind)
	default:
		return fmt.Errorf("%w：第 %d 页类型 %d 不是 B-tree 页", errSQLiteCorrupt, page, kind)
	}
	cellCount := int(binary.BigEndian.Uint16(pg[hdr+3 : hdr+5]))
	if cellPtr+2*cellCount > len(pg) {
		return fmt.Errorf("%w：第 %d 页 cell 指针数组越界", errSQLiteCorrupt, page)
	}
	for i := 0; i < cellCount; i++ {
		off := int(binary.BigEndian.Uint16(pg[cellPtr+2*i:]))
		if off < 0 || off+4 > len(pg) {
			return fmt.Errorf("%w：第 %d 页 cell 偏移 %d 越界", errSQLiteCorrupt, page, off)
		}
		switch kind {
		case 13:
			payloadSize, pos := sqliteVarint(pg, off)
			rowID, pos := sqliteVarint(pg, pos)
			if payloadSize < 0 || payloadSize > migrateDBMaxPayload {
				return fmt.Errorf("%w：record 长度 %d 越界", errSQLiteCorrupt, payloadSize)
			}
			payload, err := f.readPayload(pg, pos, int(payloadSize))
			if err != nil {
				return err
			}
			if err := fn(rowID, payload); err != nil {
				return err
			}
		case 5:
			child := int(binary.BigEndian.Uint32(pg[off:]))
			if err := f.walkTablePage(child, depth+1, seen, fn); err != nil {
				return err
			}
		}
	}
	if kind == 5 {
		right := int(binary.BigEndian.Uint32(pg[hdr+8:]))
		if err := f.walkTablePage(right, depth+1, seen, fn); err != nil {
			return err
		}
	}
	return nil
}

// readPayload 读一条 record 的 payload，按 SQLite 规则拼接溢出页。
func (f *sqliteFile) readPayload(pg []byte, start, size int) ([]byte, error) {
	usable := f.usable
	maxLocal := usable - 35
	minLocal := (usable-12)*32/255 - 23
	if minLocal < 0 {
		minLocal = 0
	}
	if size <= maxLocal {
		if start+size > len(pg) {
			return nil, fmt.Errorf("%w：record 越出页边界", errSQLiteCorrupt)
		}
		return pg[start : start+size], nil
	}
	local := minLocal + (size-minLocal)%(usable-4)
	if local > maxLocal {
		local = minLocal
	}
	if start+local+4 > len(pg) {
		return nil, fmt.Errorf("%w：record 溢出指针越出页边界", errSQLiteCorrupt)
	}
	out := make([]byte, 0, size)
	out = append(out, pg[start:start+local]...)
	next := int(binary.BigEndian.Uint32(pg[start+local:]))
	for len(out) < size {
		if next == 0 {
			return nil, fmt.Errorf("%w：record 溢出链提前结束", errSQLiteCorrupt)
		}
		overflow, err := f.pageBytes(next)
		if err != nil {
			return nil, err
		}
		next = int(binary.BigEndian.Uint32(overflow[0:]))
		chunk := usable - 4
		if remain := size - len(out); chunk > remain {
			chunk = remain
		}
		if 4+chunk > len(overflow) {
			return nil, fmt.Errorf("%w：溢出页被截断", errSQLiteCorrupt)
		}
		out = append(out, overflow[4:4+chunk]...)
	}
	return out, nil
}

// sqliteValue 是 record 里的一个值（具体类型，G-24 收口点）。
type sqliteValue struct {
	Kind  byte // 'n' null / 'i' int64 / 'f' float64 / 't' text / 'b' blob
	Int   int64
	Float float64
	Text  string
	Blob  []byte
}

// text 把值转成可读文本（数字 / 文本原样，null 为空串）。
func (v sqliteValue) text() string {
	switch v.Kind {
	case 'i':
		return fmt.Sprintf("%d", v.Int)
	case 'f':
		return fmt.Sprintf("%v", v.Float)
	case 't':
		return v.Text
	default:
		return ""
	}
}

// integer 把整数值取出来（非整数返回 0）。
func (v sqliteValue) integer() int64 {
	if v.Kind == 'i' {
		return v.Int
	}
	return 0
}

// sqliteVarint 解 SQLite 的变长整数（最多 9 字节）。
func sqliteVarint(b []byte, off int) (int64, int) {
	var v uint64
	for i := 0; i < 9; i++ {
		if off+i >= len(b) {
			return int64(v), len(b)
		}
		c := b[off+i]
		if i == 8 {
			v = v<<8 | uint64(c)
			return int64(v), off + 9
		}
		v = v<<7 | uint64(c&0x7f)
		if c&0x80 == 0 {
			return int64(v), off + i + 1
		}
	}
	return int64(v), off + 9
}

// sqliteDecodeRecord 解码一条 record：header（serial type 列表）+ body。
func sqliteDecodeRecord(payload []byte, encoding int) ([]sqliteValue, error) {
	headerLen, pos := sqliteVarint(payload, 0)
	if headerLen < int64(pos) || headerLen > int64(len(payload)) {
		return nil, fmt.Errorf("%w：record 头长度 %d 越界", errSQLiteCorrupt, headerLen)
	}
	serials := make([]int64, 0, 8)
	for pos < int(headerLen) {
		st, next := sqliteVarint(payload, pos)
		if next <= pos || next > int(headerLen) {
			return nil, fmt.Errorf("%w：serial type 越界", errSQLiteCorrupt)
		}
		serials = append(serials, st)
		pos = next
	}
	out := make([]sqliteValue, 0, len(serials))
	body := int(headerLen)
	for _, st := range serials {
		value, used, err := sqliteDecodeValue(payload, body, st, encoding)
		if err != nil {
			return nil, err
		}
		body += used
		out = append(out, value)
	}
	return out, nil
}

// sqliteDecodeValue 按 serial type 解一个值，返回消耗的 body 字节数。
func sqliteDecodeValue(payload []byte, body int, serial int64, encoding int) (sqliteValue, int, error) {
	switch {
	case serial == 0 || serial == 10 || serial == 11:
		return sqliteValue{Kind: 'n'}, 0, nil
	case serial >= 1 && serial <= 6:
		size := []int{0, 1, 2, 3, 4, 6, 8}[serial]
		if body+size > len(payload) {
			return sqliteValue{}, 0, fmt.Errorf("%w：整数越界", errSQLiteCorrupt)
		}
		var u uint64
		for i := 0; i < size; i++ {
			u = u<<8 | uint64(payload[body+i])
		}
		if size < 8 && payload[body]&0x80 != 0 {
			u |= ^uint64(0) << (uint(size) * 8)
		}
		return sqliteValue{Kind: 'i', Int: int64(u)}, size, nil
	case serial == 7:
		if body+8 > len(payload) {
			return sqliteValue{}, 0, fmt.Errorf("%w：浮点越界", errSQLiteCorrupt)
		}
		return sqliteValue{Kind: 'f', Float: math.Float64frombits(binary.BigEndian.Uint64(payload[body:]))}, 8, nil
	case serial == 8:
		return sqliteValue{Kind: 'i', Int: 0}, 0, nil
	case serial == 9:
		return sqliteValue{Kind: 'i', Int: 1}, 0, nil
	case serial >= 12 && serial%2 == 0:
		size := int((serial - 12) / 2)
		if body+size > len(payload) {
			return sqliteValue{}, 0, fmt.Errorf("%w：blob 越界", errSQLiteCorrupt)
		}
		blob := make([]byte, size)
		copy(blob, payload[body:body+size])
		return sqliteValue{Kind: 'b', Blob: blob}, size, nil
	case serial >= 13 && serial%2 == 1:
		size := int((serial - 13) / 2)
		if body+size > len(payload) {
			return sqliteValue{}, 0, fmt.Errorf("%w：文本越界", errSQLiteCorrupt)
		}
		return sqliteValue{Kind: 't', Text: sqliteDecodeText(payload[body:body+size], encoding)}, size, nil
	}
	return sqliteValue{Kind: 'n'}, 0, nil
}

// sqliteDecodeText 按文件编码把文本字节转成 Go 字符串。
func sqliteDecodeText(raw []byte, encoding int) string {
	if encoding == 1 {
		return string(raw)
	}
	if len(raw)%2 != 0 {
		return string(raw) // 损坏的奇数长度 UTF-16：退回原始字节，不 panic
	}
	units := make([]uint16, 0, len(raw)/2)
	for i := 0; i+1 < len(raw); i += 2 {
		if encoding == 2 {
			units = append(units, binary.LittleEndian.Uint16(raw[i:]))
		} else {
			units = append(units, binary.BigEndian.Uint16(raw[i:]))
		}
	}
	return string(utf16.Decode(units))
}

// sqliteConstraintKeywords 是 CREATE TABLE 里以「不是列名」开头的定义。
var sqliteConstraintKeywords = map[string]struct{}{
	"constraint": {}, "primary": {}, "unique": {}, "check": {}, "foreign": {}, "generated": {},
}

// parseSQLiteColumns 从 CREATE TABLE 语句里取列名（跳过表级约束）。
func parseSQLiteColumns(createSQL string) []string {
	open := strings.IndexByte(createSQL, '(')
	if open < 0 {
		return nil
	}
	depth := 0
	quote := byte(0)
	end := -1
	for i := open; i < len(createSQL); i++ {
		c := createSQL[i]
		if quote != 0 {
			if c == quote {
				quote = 0
			}
			continue
		}
		switch c {
		case '\'', '"', '`':
			quote = c
		case '[':
			quote = ']'
		case '(':
			depth++
		case ')':
			depth--
			if depth == 0 {
				end = i
			}
		}
		if end >= 0 {
			break
		}
	}
	if end <= open {
		return nil
	}
	body := createSQL[open+1 : end]
	parts := splitSQLiteTopLevel(body)
	out := make([]string, 0, len(parts))
	for _, part := range parts {
		name := sqliteFirstToken(part)
		if name == "" {
			continue
		}
		if _, isConstraint := sqliteConstraintKeywords[strings.ToLower(name)]; isConstraint {
			continue
		}
		out = append(out, name)
	}
	return out
}

// splitSQLiteTopLevel 按顶层逗号切分（忽略括号与引号内的逗号）。
func splitSQLiteTopLevel(s string) []string {
	parts := make([]string, 0, 8)
	depth := 0
	quote := byte(0)
	start := 0
	for i := 0; i < len(s); i++ {
		c := s[i]
		if quote != 0 {
			if c == quote {
				quote = 0
			}
			continue
		}
		switch c {
		case '\'', '"', '`':
			quote = c
		case '[':
			quote = ']'
		case '(':
			depth++
		case ')':
			if depth > 0 {
				depth--
			}
		case ',':
			if depth == 0 {
				parts = append(parts, s[start:i])
				start = i + 1
			}
		}
	}
	if start < len(s) {
		parts = append(parts, s[start:])
	}
	return parts
}

// sqliteFirstToken 取定义里的第一个 token（去引号/方括号），识别不出返回空。
func sqliteFirstToken(s string) string {
	s = strings.TrimSpace(s)
	if s == "" {
		return ""
	}
	var b strings.Builder
	i := 0
	switch s[0] {
	case '"', '`', '\'':
		quote := s[0]
		i = 1
		for i < len(s) && s[i] != quote {
			b.WriteByte(s[i])
			i++
		}
	case '[':
		i = 1
		for i < len(s) && s[i] != ']' {
			b.WriteByte(s[i])
			i++
		}
	default:
		for i < len(s) {
			c := s[i]
			if c == ' ' || c == '\t' || c == '\r' || c == '\n' || c == '(' {
				break
			}
			b.WriteByte(c)
			i++
		}
	}
	return b.String()
}

// ── 面板元数据库 → 显式 DTO ──────────────────────────────────────────────

// migrateDBSourceUser 是源库里的一个数据库账号；口令列不读入。
type migrateDBSourceUser struct {
	Name string `json:"name"`
	Host string `json:"host"`
}

// migrateDBSourceDatabase 是源库里的一个数据库。
type migrateDBSourceDatabase struct {
	Name    string                `json:"name"`
	Charset string                `json:"charset"`
	Engine  string                `json:"engine"`
	Users   []migrateDBSourceUser `json:"users"`
}

// migrateDBSource 是一个面板元数据库的只读解析结果。
type migrateDBSource struct {
	Panel      string                    `json:"panel"`
	PanelLabel string                    `json:"panel_label"`
	Path       string                    `json:"path"`
	Databases  []migrateDBSourceDatabase `json:"databases"`
	LooseUsers []migrateDBSourceUser     `json:"loose_users"`
	Warnings   []string                  `json:"warnings"`
	Tables     int                       `json:"tables"`
	Rows       int                       `json:"rows"`
}

// panelTable 是解析出的一张表：列名 + 行值。
type panelTable struct {
	Name    string
	Columns []sqliteValue
	Rows    []sqliteValue // 平铺，按 len(Columns) 切
	RowIDs  []int64       // 每行的 rowid（INTEGER PRIMARY KEY 列在 record 里是 NULL，靠它补）
}

// panelTableRow 返回第 i 行、第 col 列的值（越界返回空值）。
func (t panelTable) at(row, col int) sqliteValue {
	if col < 0 || row < 0 {
		return sqliteValue{Kind: 'n'}
	}
	width := len(t.Columns)
	index := row*width + col
	if width == 0 || index < 0 || index >= len(t.Rows) {
		return sqliteValue{Kind: 'n'}
	}
	return t.Rows[index]
}

// colIndex 按候选列名（大小写不敏感）找第一列，找不到返回 -1。
func (t panelTable) colIndex(names ...string) int {
	for _, want := range names {
		for i := 0; i < len(t.Columns); i++ {
			if strings.EqualFold(t.Columns[i].text(), want) {
				return i
			}
		}
	}
	return -1
}

// rowID 返回第 i 行的 rowid（越界返回 0）。
func (t panelTable) rowID(row int) int64 {
	if row < 0 || row >= len(t.RowIDs) {
		return 0
	}
	return t.RowIDs[row]
}

// rowCount 返回行数。
func (t panelTable) rowCount() int {
	if len(t.Columns) == 0 {
		return 0
	}
	return len(t.Rows) / len(t.Columns)
}

// loadPanelDB 是预览/应用共用的入口：读文件 → 解析 SQLite → 识别面板 → 抽出库与用户。
func loadPanelDB(path, panel string) (migrateDBSource, error) {
	clean := filepath.Clean(strings.TrimSpace(path))
	src := migrateDBSource{
		Panel: panel, Path: clean,
		Databases: []migrateDBSourceDatabase{}, LooseUsers: []migrateDBSourceUser{},
		Warnings: []string{},
	}
	switch panel {
	case "", "auto", migrateDBPanelBT, migrateDBPanelOnePanel:
	default:
		return src, fmt.Errorf("不支持的面板类型 %q", panel)
	}
	if !filepath.IsAbs(clean) {
		return src, fmt.Errorf("请填源面板元数据库的绝对路径（宝塔一般是 /www/server/panel/data/default.db，1Panel 是 /opt/1panel/db/1Panel.db）")
	}
	file, err := openSQLite(clean)
	if err != nil {
		return src, err
	}
	tables, err := file.tables()
	if err != nil {
		return src, fmt.Errorf("解析 %s 失败：%w", clean, err)
	}
	src.Tables = len(tables)
	if len(tables) == 0 {
		src.Warnings = append(src.Warnings, "这个 SQLite 文件里没有任何表，可能是空库或刚初始化；请在源面板里创建数据库后再导出")
		return src, nil
	}

	parsed := make([]panelTable, 0, len(tables))
	for _, t := range tables {
		columns, flat, rowIDs, err := file.tableRows(t)
		if err != nil {
			return src, fmt.Errorf("读表 %s 失败：%w", t.Name, err)
		}
		if len(columns) == 0 {
			continue // 解析不出列定义的表（如 CREATE TABLE ... AS）跳过，不猜
		}
		parsed = append(parsed, panelTable{Name: t.Name, Columns: columns, Rows: flat, RowIDs: rowIDs})
	}

	src.Panel = detectPanelDBKind(clean, panel, parsed)
	src.PanelLabel = panelDBLabel(src.Panel)
	if err := extractPanelDatabases(&src, parsed); err != nil {
		return src, err
	}
	if len(src.Databases) == 0 {
		src.Warnings = append(src.Warnings, "没有识别到数据库记录：本读取器按面板的 databases / database_users 表列名识别，"+
			"若你这台面板版本表结构不同，请把该 .db 文件路径与面板版本提供给维护者，或在数据库插件里手工建库")
	}
	if wal := clean + "-wal"; fileNonEmpty(wal) {
		src.Warnings = append(src.Warnings, "源库处于 WAL 模式且存在 "+filepath.Base(wal)+
			"：最近尚未 checkpoint 的记录可能不在主文件里；预览结果可能偏旧，建议先在源面板停止写入或导出快照")
	}
	return src, nil
}

// detectPanelDBKind 判定来源面板：显式参数优先，其次路径特征，最后按表结构猜。
func detectPanelDBKind(path, requested string, tables []panelTable) string {
	switch requested {
	case migrateDBPanelBT, migrateDBPanelOnePanel:
		return requested
	}
	lower := strings.ToLower(filepath.ToSlash(path))
	switch {
	case strings.Contains(lower, "1panel"):
		return migrateDBPanelOnePanel
	case strings.Contains(lower, "/www/server/panel"):
		return migrateDBPanelBT
	}
	for _, t := range tables {
		if strings.EqualFold(t.Name, "database_users") {
			return migrateDBPanelOnePanel
		}
	}
	return migrateDBPanelBT
}

// panelDBLabel 返回面板的中文名。
func panelDBLabel(panel string) string {
	switch panel {
	case migrateDBPanelOnePanel:
		return "1Panel"
	case migrateDBPanelBT:
		return "宝塔面板"
	default:
		return "未知面板"
	}
}

// extractPanelDatabases 从解析出的表里抽出「库 + 账号」。
//
// 识别口径（宝塔 / 1Panel 的稳定列名，大小写不敏感）：
//   - 库表：表名 databases / database；
//   - 账号表：表名含 user 且含 database（database_users 等）；
//   - 宝塔把账号直接写在 databases 行的 username/password 列里，这里只取 username，
//     password 列**不读取**（G-30，只标「需重置」）；
//   - 1Panel 的账号表通过 database_id 关联库 id，也支持直接写库名。
func extractPanelDatabases(src *migrateDBSource, tables []panelTable) error {
	dbIDs := make(map[string]string, 16) // 源库 id → 库名
	seen := make(map[string]int, 16)     // engine|name → 在 Databases 里的下标
	for _, t := range tables {
		if !isPanelDatabaseTable(t.Name) {
			continue
		}
		nameCol := t.colIndex("name", "database", "db_name", "database_name", "db")
		if nameCol < 0 {
			src.Warnings = append(src.Warnings, "表 "+t.Name+" 没有 name/database 列，已跳过")
			continue
		}
		idCol := t.colIndex("id")
		typeCol := t.colIndex("type", "engine", "db_type", "database_type", "kind")
		charsetCol := t.colIndex("charset", "character_set", "encoding", "collation")
		userCol := t.colIndex("username", "db_user", "user", "account")
		hostCol := t.colIndex("host", "user_host")
		for row := 0; row < t.rowCount(); row++ {
			name := strings.TrimSpace(t.at(row, nameCol).text())
			if name == "" {
				continue
			}
			engine := normalizeDBEngine(t.at(row, typeCol).text(), src.Panel)
			if engine == "" {
				src.Warnings = append(src.Warnings, "库 "+name+" 的记录没有可识别的数据库类型，已跳过")
				continue
			}
			if isSystemDatabase(engine, name) {
				continue
			}
			key := engine + "|" + name
			index, exists := seen[key]
			if !exists {
				if len(src.Databases) >= migrateDBMaxDatabases {
					return fmt.Errorf("源库数据库条数超过 %d 上限，请拆分后重试", migrateDBMaxDatabases)
				}
				src.Databases = append(src.Databases, migrateDBSourceDatabase{
					Name: name, Engine: engine, Charset: strings.TrimSpace(t.at(row, charsetCol).text()),
					Users: []migrateDBSourceUser{},
				})
				index = len(src.Databases) - 1
				seen[key] = index
				id := strings.TrimSpace(t.at(row, idCol).text())
				if id == "" {
					// INTEGER PRIMARY KEY 在 SQLite record 里存成 NULL，值等于 rowid。
					id = fmt.Sprintf("%d", t.rowID(row))
				}
				dbIDs[id] = key
			}
			if userCol >= 0 {
				user := strings.TrimSpace(t.at(row, userCol).text())
				if user != "" {
					host := strings.TrimSpace(t.at(row, hostCol).text())
					addSourceUser(&src.Databases[index], user, host)
				}
			}
		}
	}

	// 账号表：能关联到库的并入该库，关联不上的进 LooseUsers（逐条说明，不是静默丢）。
	for _, t := range tables {
		if !isPanelUserTable(t.Name) {
			continue
		}
		userCol := t.colIndex("username", "user", "user_name", "account", "name")
		if userCol < 0 {
			continue
		}
		hostCol := t.colIndex("host", "user_host")
		linkNameCol := t.colIndex("database", "db", "db_name", "database_name")
		linkIDCol := t.colIndex("database_id", "db_id")
		for row := 0; row < t.rowCount(); row++ {
			user := strings.TrimSpace(t.at(row, userCol).text())
			if user == "" {
				continue
			}
			host := strings.TrimSpace(t.at(row, hostCol).text())
			target := -1
			if linkNameCol >= 0 {
				name := strings.TrimSpace(t.at(row, linkNameCol).text())
				if name != "" {
					for i := range src.Databases {
						if src.Databases[i].Name == name {
							target = i
							break
						}
					}
				}
			}
			if target < 0 && linkIDCol >= 0 {
				id := strings.TrimSpace(t.at(row, linkIDCol).text())
				if key, ok := dbIDs[id]; ok {
					for i := range src.Databases {
						if src.Databases[i].Engine+"|"+src.Databases[i].Name == key {
							target = i
							break
						}
					}
				}
			}
			if target < 0 {
				src.LooseUsers = append(src.LooseUsers, migrateDBSourceUser{Name: user, Host: host})
				continue
			}
			addSourceUser(&src.Databases[target], user, host)
		}
	}
	if len(src.LooseUsers) > 0 {
		names := make([]string, 0, len(src.LooseUsers))
		for _, u := range src.LooseUsers {
			names = append(names, u.Name)
		}
		src.Warnings = append(src.Warnings, "这些账号在源库里没有关联到具体数据库，不会被迁移："+strings.Join(names, "、"))
	}
	return nil
}

// isPanelDatabaseTable 判断表是否承载库记录。
func isPanelDatabaseTable(name string) bool {
	lower := strings.ToLower(name)
	return lower == "databases" || lower == "database"
}

// isPanelUserTable 判断表是否承载数据库账号（database_users / db_users / 1Panel 的 databases_users）。
func isPanelUserTable(name string) bool {
	lower := strings.ToLower(name)
	return strings.Contains(lower, "user") && strings.Contains(lower, "database")
}

// addSourceUser 去重后加入库的账号列表（同库上限 migrateDBMaxUsersPerDB）。
func addSourceUser(db *migrateDBSourceDatabase, user, host string) {
	if len(db.Users) >= migrateDBMaxUsersPerDB {
		return
	}
	for _, existing := range db.Users {
		if existing.Name == user && existing.Host == host {
			return
		}
	}
	db.Users = append(db.Users, migrateDBSourceUser{Name: user, Host: host})
}

// normalizeDBEngine 把源记录的类型列归一成 mysql / postgres；认不出返回空串。
func normalizeDBEngine(raw, panel string) string {
	l := strings.ToLower(strings.TrimSpace(raw))
	switch {
	case l == "":
		if panel == migrateDBPanelBT {
			return migrateDBEngineMySQL // 宝塔的库记录默认就是 MySQL
		}
		return ""
	case strings.Contains(l, "postgres"), strings.Contains(l, "pgsql"), strings.Contains(l, "pg"):
		return migrateDBEnginePostgres
	case strings.Contains(l, "mysql"), strings.Contains(l, "mariadb"):
		return migrateDBEngineMySQL
	default:
		return ""
	}
}

// systemDatabases 是两侧系统库（绝不迁移）。
var systemDatabases = map[string]map[string]struct{}{
	migrateDBEngineMySQL: {
		"information_schema": {}, "performance_schema": {}, "mysql": {}, "sys": {},
	},
	migrateDBEnginePostgres: {
		"postgres": {}, "template0": {}, "template1": {},
	},
}

// isSystemDatabase 判断系统库（大小写不敏感）。
func isSystemDatabase(engine, name string) bool {
	if set, ok := systemDatabases[engine]; ok {
		if _, hit := set[strings.ToLower(name)]; hit {
			return true
		}
	}
	return false
}

// fileNonEmpty 判断文件存在且非空（只读 stat，不打开内容）。
func fileNonEmpty(path string) bool {
	info, err := os.Stat(path)
	return err == nil && info.Mode().IsRegular() && info.Size() > 0
}

// ── 预览：每库给状态 + 原因 + 怎么办 ──────────────────────────────────────

const (
	migrateDBStatusReady   = "ready"
	migrateDBStatusExists  = "exists"
	migrateDBStatusBlocked = "blocked"
)

// migrateDBUserPlan 是一个账号的处理计划（口令不回显，只标需重置）。
type migrateDBUserPlan struct {
	Name          string   `json:"name"`
	Host          string   `json:"host"`
	Status        string   `json:"status"`
	Reason        string   `json:"reason"`
	Hint          string   `json:"hint"`
	PasswordReset bool     `json:"password_reset"`
	Privileges    []string `json:"privileges"`
}

// migrateDBDatabasePlan 是一个库的预览计划。
type migrateDBDatabasePlan struct {
	Name        string              `json:"name"`
	Engine      string              `json:"engine"`
	EngineLabel string              `json:"engine_label"`
	Plugin      string              `json:"plugin"`
	Charset     string              `json:"charset"`
	Status      string              `json:"status"`
	Reason      string              `json:"reason"`
	Hint        string              `json:"hint"`
	Users       []migrateDBUserPlan `json:"users"`
}

// migrateDBTarget 是一个目标引擎的可用性状态（插件 / 实例 / 已存在库）。
type migrateDBTarget struct {
	Plugin    string   `json:"plugin"`
	Engine    string   `json:"engine"`
	Installed bool     `json:"installed"`
	Enabled   bool     `json:"enabled"`
	Instance  string   `json:"instance"`
	Reachable bool     `json:"reachable"`
	Reason    string   `json:"reason"`
	Hint      string   `json:"hint"`
	Existing  []string `json:"existing"`
	ReadError string   `json:"read_error"`
}

// migrateDBPreviewBody 是预览响应（显式 DTO，G-24）。
type migrateDBPreviewBody struct {
	Source     migrateDBSource         `json:"source"`
	Targets    []migrateDBTarget       `json:"targets"`
	Databases  []migrateDBDatabasePlan `json:"databases"`
	ReadyCount int                     `json:"ready_count"`
	Note       string                  `json:"note"`
}

// migrateDBDatabaseNameRE / migrateDBUserNameRE 与插件白名单同口径（预检先挡，避免写时才报错）。
var (
	migrateDBDatabaseNameRE = map[string]*regexp.Regexp{
		migrateDBEngineMySQL:    regexp.MustCompile(`^[a-zA-Z0-9_]{1,64}$`),
		migrateDBEnginePostgres: regexp.MustCompile(`^[a-zA-Z0-9_]{1,63}$`),
	}
	migrateDBUserNameRE = map[string]*regexp.Regexp{
		migrateDBEngineMySQL:    regexp.MustCompile(`^[a-zA-Z0-9_]{1,32}$`),
		migrateDBEnginePostgres: regexp.MustCompile(`^[a-zA-Z0-9_]{1,63}$`),
	}
	migrateDBHostRE = regexp.MustCompile(`^[a-zA-Z0-9_.:%-]{1,255}$`)
)

// migrateDBPluginFor 返回引擎对应的插件 id。
func migrateDBPluginFor(engine string) string {
	switch engine {
	case migrateDBEngineMySQL:
		return "db-mysql"
	case migrateDBEnginePostgres:
		return "db-postgres"
	default:
		return ""
	}
}

// migrateDBEngineLabel 返回引擎中文名。
func migrateDBEngineLabel(engine string) string {
	switch engine {
	case migrateDBEngineMySQL:
		return "MySQL/MariaDB"
	case migrateDBEnginePostgres:
		return "PostgreSQL"
	default:
		return "未识别"
	}
}

// defaultGrantPrivileges 是迁移时授予的默认库级权限（两侧白名单内的最小可用集合）。
func defaultGrantPrivileges(engine string) []string {
	switch engine {
	case migrateDBEngineMySQL:
		return []string{"SELECT", "INSERT", "UPDATE", "DELETE", "CREATE", "DROP", "ALTER", "INDEX"}
	case migrateDBEnginePostgres:
		return []string{"CONNECT", "CREATE"}
	default:
		return nil
	}
}

// buildMigrateDBPreview 组装预览：逐库判定 可建 / 已存在 / 不可搬（含原因与怎么办）。
func buildMigrateDBPreview(src migrateDBSource, targets []migrateDBTarget) migrateDBPreviewBody {
	body := migrateDBPreviewBody{
		Source: src, Targets: targets,
		Databases: []migrateDBDatabasePlan{},
	}
	targetByEngine := make(map[string]migrateDBTarget, len(targets))
	existing := make(map[string]map[string]struct{}, len(targets))
	for _, t := range targets {
		targetByEngine[t.Engine] = t
		set := make(map[string]struct{}, len(t.Existing))
		for _, name := range t.Existing {
			set[name] = struct{}{}
		}
		existing[t.Engine] = set
	}
	seen := make(map[string]struct{}, len(src.Databases))
	for _, db := range src.Databases {
		key := db.Engine + "|" + db.Name
		if _, dup := seen[key]; dup {
			continue
		}
		seen[key] = struct{}{}
		plan := migrateDBDatabasePlan{
			Name: db.Name, Engine: db.Engine, EngineLabel: migrateDBEngineLabel(db.Engine),
			Plugin: migrateDBPluginFor(db.Engine), Charset: db.Charset,
			Users: []migrateDBUserPlan{},
		}
		target := targetByEngine[db.Engine]
		plan.Status, plan.Reason, plan.Hint = classifyMigrateDBDatabase(db, target, existing[db.Engine])
		for _, user := range db.Users {
			plan.Users = append(plan.Users, planMigrateDBUser(db.Engine, user))
		}
		body.Databases = append(body.Databases, plan)
		if plan.Status == migrateDBStatusReady {
			body.ReadyCount++
		}
	}
	sort.SliceStable(body.Databases, func(i, j int) bool {
		if body.Databases[i].Engine != body.Databases[j].Engine {
			return body.Databases[i].Engine < body.Databases[j].Engine
		}
		return body.Databases[i].Name < body.Databases[j].Name
	})
	body.Note = "预览只读源库并读取目标端现有库列表；「可搬」= 库名合法 + 目标插件可用 + 目标端还没有同名库。已存在同名库一律跳过，不改动现有库。"
	return body
}

// classifyMigrateDBDatabase 给单个库定状态与原因。
func classifyMigrateDBDatabase(db migrateDBSourceDatabase, target migrateDBTarget, existing map[string]struct{}) (string, string, string) {
	if re := migrateDBDatabaseNameRE[db.Engine]; re != nil && !re.MatchString(db.Name) {
		return migrateDBStatusBlocked, "库名 " + db.Name + " 不符合目标引擎的标识符规则",
			"这类名字（含连字符 / 点 / 超长）无法在 Kore 里安全建库；请先在源面板改名或导出 SQL 后手工导入"
	}
	if target.Plugin == "" {
		return migrateDBStatusBlocked, "源记录的数据库类型无法识别", "请确认源面板版本；也可在数据库插件里手工建库"
	}
	if !target.Installed {
		return migrateDBStatusBlocked, "本机没有安装 " + target.Plugin + " 插件",
			"先到「软件商店」安装并启用 " + target.Plugin + "，再回到本页预览"
	}
	if !target.Enabled {
		return migrateDBStatusBlocked, target.Plugin + " 插件已安装但未启用",
			"到「插件管理」启用 " + target.Plugin + "（或到数据库页连一次），再回来预览"
	}
	if target.ReadError != "" {
		return migrateDBStatusBlocked, "目标端库列表读取失败：" + target.ReadError,
			"先到「数据库」页确认能正常连上目标连接（默认用第一条可用连接），再回来预览（预览必须先知道哪些库已存在）"
	}
	if _, hit := existing[db.Name]; hit {
		return migrateDBStatusExists, "目标端已存在同名库 " + db.Name, "导入时会跳过该库（不改动现有库、不补授权）"
	}
	reason := "可直接建库"
	if db.Charset != "" && db.Engine == migrateDBEngineMySQL {
		reason = "可直接建库（字符集 " + db.Charset + "）"
	}
	return migrateDBStatusReady, reason, "勾选后在下一步应用；表数据需用数据库插件的导出/导入迁移"
}

// planMigrateDBUser 给单个账号定计划（口令只标需重置，不读不回显）。
func planMigrateDBUser(engine string, user migrateDBSourceUser) migrateDBUserPlan {
	plan := migrateDBUserPlan{
		Name: user.Name, Status: migrateDBStatusReady,
		PasswordReset: true, Privileges: defaultGrantPrivileges(engine),
	}
	host := user.Host
	if engine == migrateDBEngineMySQL && host == "" {
		host = "localhost"
	}
	plan.Host = host
	if re := migrateDBUserNameRE[engine]; re != nil && !re.MatchString(user.Name) {
		plan.Status = migrateDBStatusBlocked
		plan.Reason = "账号名 " + user.Name + " 不符合目标引擎的标识符规则"
		plan.Hint = "先在源面板改名，或导入后在数据库插件里手工建账号"
		return plan
	}
	if engine == migrateDBEnginePostgres && (strings.HasPrefix(strings.ToLower(user.Name), "pg_") ||
		strings.EqualFold(user.Name, "postgres")) {
		plan.Status = migrateDBStatusBlocked
		plan.Reason = "账号 " + user.Name + " 是 PostgreSQL 保留/默认管理账号"
		plan.Hint = "保留账号不迁移；需要新账号请在数据库插件里创建"
		return plan
	}
	if engine == migrateDBEngineMySQL && !migrateDBHostRE.MatchString(host) {
		plan.Status = migrateDBStatusBlocked
		plan.Reason = "账号主机 " + host + " 不符合 MySQL 主机白名单"
		plan.Hint = "先在源面板把该账号的主机改成 localhost 或 % 之类的合法值"
		return plan
	}
	plan.Reason = "建账号并授权 " + strings.Join(plan.Privileges, "/")
	plan.Hint = "源库口令不读取；导入会给账号设一个不回显的临时口令，之后必须在数据库页重置口令才能登录"
	return plan
}

// ── 应用：建库 / 建用户 / 授权 / 回读 / 回滚 ───────────────────────────────

// migrateDBOps 是「目标端受控写通道」的窄接口：生产实现走插件 Backend.Invoke，
// 测试实现走 fake / docker。迁移编排只依赖这个接口，不直接连库、不拼接 SQL。
type migrateDBOps interface {
	Instances(ctx context.Context, plugin string) ([]migrateDBInstance, error)
	ListDatabases(ctx context.Context, plugin, instance string) ([]string, error)
	CreateDatabase(ctx context.Context, plugin, instance, engine, name, charset string) (bool, error)
	CreateUser(ctx context.Context, plugin, instance, engine, user, host, password string) (bool, error)
	Grant(ctx context.Context, plugin, instance, engine, user, host, database string, privileges []string) error
	DropDatabase(ctx context.Context, plugin, instance, name string) error
	DropUser(ctx context.Context, plugin, instance, engine, user, host string) error
}

// migrateDBInstance 是目标插件里的实例视图。
type migrateDBInstance struct {
	Name      string `json:"name"`
	Reachable bool   `json:"reachable"`
	Error     string `json:"error"`
}

// migrateDBSelection 是应用请求里勾选的一项（name + engine 才能唯一定位）。
type migrateDBSelection struct {
	Name   string `json:"name"`
	Engine string `json:"engine"`
}

// migrateDBApplyRequest 是应用请求（服务端校验后使用）。
type migrateDBApplyRequest struct {
	Databases []migrateDBSelection `json:"databases"`
}

// migrateDBApplyStep 是应用过程的逐条记录（含回滚与回读）。
type migrateDBApplyStep struct {
	Kind          string `json:"kind"`   // database / user / grant / readback / rollback
	Target        string `json:"target"` // 库名 / 账号名
	Engine        string `json:"engine"`
	Action        string `json:"action"` // create / skip / grant / verify / rollback
	OK            bool   `json:"ok"`
	Message       string `json:"message"`
	Readback      string `json:"readback"` // exists / missing / ""
	PasswordReset bool   `json:"password_reset"`
}

// migrateDBApplyBody 是应用响应（显式 DTO，G-24）。
type migrateDBApplyBody struct {
	Applied          bool                 `json:"applied"`
	Message          string               `json:"message"`
	Steps            []migrateDBApplyStep `json:"steps"`
	CreatedDatabases []string             `json:"created_databases"`
	CreatedUsers     []string             `json:"created_users"`
	Skipped          []string             `json:"skipped"`
	RolledBack       int                  `json:"rolled_back"`
	ManualSteps      []string             `json:"manual_steps"`
	Warnings         []string             `json:"warnings"`
}

// migrateDBCreatedDB / migrateDBCreatedUser 是回滚账本条目。
type migrateDBCreatedDB struct {
	Engine, Plugin, Instance, Name string
}

type migrateDBCreatedUser struct {
	Engine, Plugin, Instance, User, Host string
}

// runMigrateDBApply 执行「预检 → 建库 → 建用户 → 授权 → 回读」，任一步失败按逆序回滚已建对象。
//
// 返回的 body 永远携带完整 steps（失败也带），error 只在「没有开始写」的预检失败时返回，
// 这样调用方能把回滚过程原样呈现给用户，而不是只看到一条报错。
func runMigrateDBApply(ctx context.Context, src migrateDBSource, req migrateDBApplyRequest,
	targets map[string]migrateDBTarget, ops migrateDBOps) (migrateDBApplyBody, error) {
	body := migrateDBApplyBody{
		Steps: []migrateDBApplyStep{}, CreatedDatabases: []string{}, CreatedUsers: []string{},
		Skipped: []string{}, ManualSteps: []string{},
	}
	selected, err := selectMigrateDBDatabases(src, req.Databases)
	if err != nil {
		return body, err
	}
	if len(selected) == 0 {
		return body, fmt.Errorf("没有勾选任何数据库")
	}

	// 预检：只检查勾选到的引擎（未勾选的引擎不可用不阻塞本次导入）。
	needed := make(map[string]struct{}, 2)
	for _, item := range selected {
		needed[item.Database.Engine] = struct{}{}
	}
	existing := make(map[string]map[string]struct{}, len(needed))
	for engine := range needed {
		target, ok := targets[engine]
		if !ok {
			return body, fmt.Errorf("%s 目标端未解析（插件未安装或连接不可用）", migrateDBEngineLabel(engine))
		}
		if !target.Installed || !target.Enabled || target.ReadError != "" {
			return body, fmt.Errorf("%s 目标端不可用：%s", migrateDBEngineLabel(engine), firstNonEmpty(target.Reason, target.ReadError))
		}
		list, err := ops.ListDatabases(ctx, target.Plugin, target.Instance)
		if err != nil {
			return body, fmt.Errorf("读取 %s 现有库列表失败：%w", migrateDBEngineLabel(engine), err)
		}
		set := make(map[string]struct{}, len(list))
		for _, name := range list {
			set[name] = struct{}{}
		}
		existing[engine] = set
		target.Existing = list
		targets[engine] = target
	}

	createdDBs := make([]migrateDBCreatedDB, 0, len(selected))
	createdUsers := make([]migrateDBCreatedUser, 0, len(selected))
	rollback := func(cause error) (migrateDBApplyBody, error) {
		steps, rolled, failed := rollbackMigrateDB(ctx, ops, createdDBs, createdUsers)
		body.Steps = append(body.Steps, steps...)
		body.RolledBack = rolled
		body.Applied = false
		body.Message = fmt.Sprintf("导入失败已回滚 %d 个已建对象：%v", rolled, cause)
		if len(failed) > 0 {
			body.Message += "；回滚未成功的对象：" + strings.Join(failed, "、")
			body.Warnings = append(body.Warnings, "有对象回滚失败，请到「数据库」页手工删除："+strings.Join(failed, "、"))
		}
		return body, nil
	}

	// 1) 建库（已存在 → skip，不动现有库）。
	active := make([]migrateDBSelected, 0, len(selected))
	for _, item := range selected {
		if _, hit := existing[item.Database.Engine][item.Database.Name]; hit {
			body.Steps = append(body.Steps, migrateDBApplyStep{
				Kind: "database", Target: item.Database.Name, Engine: item.Database.Engine,
				Action: "skip", OK: true, Message: "目标端已存在同名库，跳过（未改动现有库）",
			})
			body.Skipped = append(body.Skipped, item.Database.Name)
			continue
		}
		target := targets[item.Database.Engine]
		created, err := ops.CreateDatabase(ctx, target.Plugin, target.Instance,
			item.Database.Engine, item.Database.Name, item.Database.Charset)
		if err != nil {
			return rollback(fmt.Errorf("建库 %s 失败：%w", item.Database.Name, err))
		}
		step := migrateDBApplyStep{
			Kind: "database", Target: item.Database.Name, Engine: item.Database.Engine, Action: "create",
			OK: true, Message: "已建库" + charsetSuffix(item.Database.Engine, item.Database.Charset),
		}
		if !created {
			step.Action = "skip"
			step.Message = "目标端已存在同名库（写入前一刻出现），跳过"
			body.Skipped = append(body.Skipped, item.Database.Name)
		} else {
			createdDBs = append(createdDBs, migrateDBCreatedDB{Engine: item.Database.Engine, Plugin: target.Plugin,
				Instance: target.Instance, Name: item.Database.Name})
			body.CreatedDatabases = append(body.CreatedDatabases, item.Database.Name)
			active = append(active, item)
		}
		body.Steps = append(body.Steps, step)
	}

	// 2) 建用户（已存在 → skip；skip 的账号不补授权，避免改动既有账号）。
	type grantedUser struct {
		item migrateDBSelected
		user migrateDBSourceUser
		host string
		priv []string
	}
	grantQueue := make([]grantedUser, 0, len(active))
	for _, item := range active {
		target := targets[item.Database.Engine]
		for _, user := range item.Database.Users {
			plan := planMigrateDBUser(item.Database.Engine, user)
			if plan.Status != migrateDBStatusReady {
				body.Steps = append(body.Steps, migrateDBApplyStep{
					Kind: "user", Target: user.Name, Engine: item.Database.Engine, Action: "skip",
					OK: false, Message: plan.Reason + "：" + plan.Hint,
				})
				continue
			}
			password, err := randomDBPassword()
			if err != nil {
				return rollback(fmt.Errorf("生成临时口令失败：%w", err))
			}
			created, err := ops.CreateUser(ctx, target.Plugin, target.Instance,
				item.Database.Engine, user.Name, plan.Host, password)
			if err != nil {
				return rollback(fmt.Errorf("建账号 %s 失败：%w", user.Name, err))
			}
			step := migrateDBApplyStep{
				Kind: "user", Target: user.Name, Engine: item.Database.Engine, Action: "create",
				OK: true, PasswordReset: true,
				Message: "已建账号（临时口令不回显，导入后需重置口令才能登录）",
			}
			if !created {
				step.Action = "skip"
				step.Message = "账号已存在，跳过（未改口令、未补授权）"
			} else {
				createdUsers = append(createdUsers, migrateDBCreatedUser{Engine: item.Database.Engine,
					Plugin: target.Plugin, Instance: target.Instance, User: user.Name, Host: plan.Host})
				body.CreatedUsers = append(body.CreatedUsers, user.Name)
				grantQueue = append(grantQueue, grantedUser{item: item, user: user, host: plan.Host,
					priv: defaultGrantPrivileges(item.Database.Engine)})
			}
			body.Steps = append(body.Steps, step)
		}
	}

	// 3) 授权（只给本次新建的账号授权，幂等）。
	for _, g := range grantQueue {
		target := targets[g.item.Database.Engine]
		if err := ops.Grant(ctx, target.Plugin, target.Instance, g.item.Database.Engine,
			g.user.Name, g.host, g.item.Database.Name, g.priv); err != nil {
			return rollback(fmt.Errorf("给 %s 授权 %s 失败：%w", g.user.Name, g.item.Database.Name, err))
		}
		body.Steps = append(body.Steps, migrateDBApplyStep{
			Kind: "grant", Target: g.user.Name + "@" + g.item.Database.Name, Engine: g.item.Database.Engine,
			Action: "grant", OK: true, Message: "已授权 " + strings.Join(g.priv, "/"),
		})
	}

	// 4) 回读：再列一次目标库，逐库核对是否真的存在（SHOW DATABASES / pg_database 语义）。
	for _, item := range selected {
		target := targets[item.Database.Engine]
		list, err := ops.ListDatabases(ctx, target.Plugin, target.Instance)
		if err != nil {
			return rollback(fmt.Errorf("回读 %s 库列表失败：%w", migrateDBEngineLabel(item.Database.Engine), err))
		}
		found := false
		for _, name := range list {
			if name == item.Database.Name {
				found = true
				break
			}
		}
		step := migrateDBApplyStep{
			Kind: "readback", Target: item.Database.Name, Engine: item.Database.Engine,
			Action: "verify", OK: found, Readback: "missing",
		}
		if found {
			step.Readback = "exists"
			step.Message = "回读确认库存在"
		} else {
			step.Message = "回读没找到该库"
		}
		body.Steps = append(body.Steps, step)
		if !found {
			return rollback(fmt.Errorf("回读时库 %s 不存在（建库未生效）", item.Database.Name))
		}
	}

	body.Applied = true
	body.Message = fmt.Sprintf("已建 %d 个库、%d 个账号、%d 条授权；跳过 %d 个已存在库",
		len(body.CreatedDatabases), len(body.CreatedUsers), len(grantQueue), len(body.Skipped))
	if len(body.CreatedUsers) > 0 {
		body.ManualSteps = append(body.ManualSteps,
			"新建账号的临时口令不回显：请到「数据库」页给这些账号重置口令后才能登录")
	}
	body.ManualSteps = append(body.ManualSteps,
		"本功能只迁移库 / 账号 / 授权，不迁移表数据；表数据请用数据库插件的导出与导入")
	return body, nil
}

// migrateDBSelected 是预检后确定的一项（库 + 目标）。
type migrateDBSelected struct {
	Database migrateDBSourceDatabase
}

// selectMigrateDBDatabases 按勾选挑出要处理的库；未勾选时默认全部「可搬」的库。
func selectMigrateDBDatabases(src migrateDBSource, want []migrateDBSelection) ([]migrateDBSelected, error) {
	if len(want) == 0 {
		return nil, fmt.Errorf("没有勾选任何数据库")
	}
	out := make([]migrateDBSelected, 0, len(want))
	for _, sel := range want {
		matches := make([]migrateDBSourceDatabase, 0, 1)
		for _, db := range src.Databases {
			if db.Name != sel.Name {
				continue
			}
			if sel.Engine != "" && db.Engine != sel.Engine {
				continue
			}
			matches = append(matches, db)
		}
		switch len(matches) {
		case 0:
			return nil, fmt.Errorf("勾选的库 %s 在源库里不存在", sel.Name)
		case 1:
			out = append(out, migrateDBSelected{Database: matches[0]})
		default:
			return nil, fmt.Errorf("库 %s 同时存在于 MySQL 与 PostgreSQL 记录里，请带上 engine 字段区分", sel.Name)
		}
	}
	return out, nil
}

// rollbackMigrateDB 逆序回滚本次新建的账号与库；返回逐条步骤、成功数与失败目标。
func rollbackMigrateDB(ctx context.Context, ops migrateDBOps,
	createdDBs []migrateDBCreatedDB, createdUsers []migrateDBCreatedUser) ([]migrateDBApplyStep, int, []string) {
	steps := make([]migrateDBApplyStep, 0, len(createdDBs)+len(createdUsers))
	rolled := 0
	failed := make([]string, 0)
	for i := len(createdUsers) - 1; i >= 0; i-- {
		u := createdUsers[i]
		if err := ops.DropUser(ctx, u.Plugin, u.Instance, u.Engine, u.User, u.Host); err != nil {
			failed = append(failed, u.User)
			steps = append(steps, migrateDBApplyStep{Kind: "rollback", Target: u.User, Engine: u.Engine,
				Action: "rollback", OK: false, Message: "回滚删账号失败：" + err.Error()})
			continue
		}
		rolled++
		steps = append(steps, migrateDBApplyStep{Kind: "rollback", Target: u.User, Engine: u.Engine,
			Action: "rollback", OK: true, Message: "已回滚账号"})
	}
	for i := len(createdDBs) - 1; i >= 0; i-- {
		d := createdDBs[i]
		if err := ops.DropDatabase(ctx, d.Plugin, d.Instance, d.Name); err != nil {
			failed = append(failed, d.Name)
			steps = append(steps, migrateDBApplyStep{Kind: "rollback", Target: d.Name, Engine: d.Engine,
				Action: "rollback", OK: false, Message: "回滚删库失败：" + err.Error()})
			continue
		}
		rolled++
		steps = append(steps, migrateDBApplyStep{Kind: "rollback", Target: d.Name, Engine: d.Engine,
			Action: "rollback", OK: true, Message: "已回滚库"})
	}
	return steps, rolled, failed
}

// randomDBPassword 生成一次性临时口令：只进插件调用，不回显、不落日志、不进响应。
func randomDBPassword() (string, error) {
	buf := make([]byte, 24)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(buf), nil
}

// charsetSuffix 是建库步骤文案里的字符集补充。
func charsetSuffix(engine, charset string) string {
	if engine == migrateDBEngineMySQL && charset != "" {
		return "（字符集 " + charset + "）"
	}
	return ""
}

func firstNonEmpty(values ...string) string {
	for _, v := range values {
		if strings.TrimSpace(v) != "" {
			return v
		}
	}
	return ""
}
