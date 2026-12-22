#!/usr/bin/env bash
# kore 产品可用性门禁（G-33）
#
# 用法: bash scripts/usability-check.sh [--self-test] [--no-run-tests] [--help]
#
# 判据（G-33 原文，不放宽）：
#   自动 7 条
#     A1 写操作零参数不得返回 E_INVALID（允许 E_NEED_ROOT / E_UNAVAILABLE / E_CONFIRM_REQUIRED）
#        实现：插件仓必须有命中 `func Test.*ZeroParam` 的 in-process 用例（package main 的
#        dispatch() 或 internal/* 的 Call()，fakeExec 级替身，不碰真系统），
#        并由本段 `GOWORK=off go test -run ZeroParam -count=1 ./...` 真跑 PASS。
#        只登记不跑 = 空口声明，按不满足处理。
#     A2 info.json 必填 presets；create 类插件（methods 含 *.create / *.add）≥1 个预设
#     A3 invalid("...") 的 message ≥8 字且含「请/应/需/例/如」（变量入参无法静态核对，计入 unverified）
#     A4 用户可见字符串零内部术语（实例 / 生命周期 / capability / revision）
#        扫 web/src/**/*.ts|*.tsx（中文字面量、含术语的字面量、JSX 中文文案；注释与 i18n key 不计）
#        + 插件 web/*.js|*.html 的字符串字面量 / 可见文本
#     A5 每个视图必须有空状态 + 跳转（empty-state + button/navigate/scrollIntoView/href）
#        视图集合 = web/src/views/registry.tsx 的 VIEW_KEYS，逐 key 查 web/src/views/<key>/index.tsx
#     A6 一级菜单 ≤10 且 store / plugins 不得并存（web/src/Shell.tsx HUB_DEFS 的一级 id）
#        tab 数（单 hub ≤6 / 全站 ≤24）为推荐提示：只 INFO/WARN 计数，不 FAIL、不改 exit code
#     A7 主流程 ≤3 点击（web/usability.yaml 的 views.<id>.main_flow 标注；id 全集 = VIEW_KEYS）
#   人工 4 条（WARN，不自动判）
#     M1 抽 3 个错误码看「怎么办」；M2 小白 60 秒完成；M3 空状态按钮可达；
#     M4 对标宝塔差距记入 docs/PLUGIN-MATURITY.md §3.5
#
# 解析口径（ADR-0080 阶段1，旧 web/*.js 不再决定结果）：
#   主壳真源是 web/src/**：一级菜单取 Shell.tsx 的 HUB_DEFS，视图全集取 views/registry.tsx 的
#   VIEW_KEYS，术语扫描取 web/src 的用户可见文案。旧 web/*.js 只是迁移过渡文件，本脚本不解析；
#   新结构缺失 / 格式漂移一律显式 FAIL，不静默跳过。
#
# 分层上线（存量不一次性打红）：
#   违规登记在 scripts/usability-pending.txt → [WARN]，不阻断
#     格式：`<规则> <目标>` 全部豁免；`<规则> <目标> <N>` 只豁免按序前 N 条，
#     超出 N 条的新违规仍 [FAIL]（防止「登记一个插件就永久免疫」）
#   未登记（新增违规） → [FAIL]，本脚本 exit 1
#   清单条目已不再违规 / 条数下降 → [WARN] 提示移除或下调 N（转硬判据）
#   make check 第 20 段只取 WARN 级（打印 N 处 FAIL 但不阻断），与 store-check 分层口径一致；
#   脚本单跑仍为严格判据（exit 1），转阻断只需把 make check 的调用改成 if ! bash ...。
#
# 不联网、不调 git、不改仓库文件；A1 的 go test 只写 GOCACHE 与 t.TempDir()。
# 退出码：0 无 FAIL；1 有 FAIL；2 参数错误。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export USABILITY_ROOT="$ROOT"

exec python3 - "$@" <<'PY'
import contextlib
import io
import json
import os
import re
import subprocess
import sys
import tempfile

ROOT = os.environ.get("USABILITY_ROOT") or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PLUGIN_REPOS_DIR = os.environ.get("PLUGIN_REPOS_DIR") or os.path.join(ROOT, "..")
WEB_DIR = os.environ.get("USABILITY_WEB_DIR") or os.path.join(ROOT, "web")
SRC_DIR = os.environ.get("USABILITY_SRC_DIR") or os.path.join(WEB_DIR, "src")
SHELL_FILE = os.environ.get("USABILITY_SHELL_FILE") or os.path.join(SRC_DIR, "Shell.tsx")
REGISTRY_FILE = os.environ.get("USABILITY_REGISTRY_FILE") or os.path.join(SRC_DIR, "views", "registry.tsx")
VIEWS_DIR = os.environ.get("USABILITY_VIEWS_DIR") or os.path.join(SRC_DIR, "views")
YAML_FILE = os.environ.get("USABILITY_YAML_FILE") or os.path.join(WEB_DIR, "usability.yaml")
PENDING_FILE = os.environ.get("USABILITY_PENDING_FILE") or os.path.join(ROOT, "scripts", "usability-pending.txt")
TEST_TIMEOUT = int(os.environ.get("USABILITY_TEST_TIMEOUT", "120"))

ARGS = set(sys.argv[1:])
if "--help" in ARGS or "-h" in ARGS:
    print(__doc__ or "用法: bash scripts/usability-check.sh [--self-test] [--no-run-tests]")
    sys.exit(0)
SELFTEST = "--self-test" in ARGS
NO_RUN_TESTS = "--no-run-tests" in ARGS or SELFTEST
for a in ARGS:
    if a not in ("--self-test", "--no-run-tests"):
        print(f"未知参数: {a}（--help 看用法）", file=sys.stderr)
        sys.exit(2)

JARGON = ["实例", "生命周期", "capability", "revision"]
POLITE = ("请", "应", "需", "例", "如")
WRITE_CREATE = re.compile(r"\.(create|add)$")

violations = []  # (rule, target, detail)
unverified = []


def add(rule, target, detail):
    violations.append((rule, target, detail))


def read(path):
    try:
        with open(path, encoding="utf-8", errors="replace") as f:
            return f.read()
    except OSError:
        return ""


def plugin_dirs():
    if not os.path.isdir(PLUGIN_REPOS_DIR):
        return []
    out = []
    for name in sorted(os.listdir(PLUGIN_REPOS_DIR)):
        if not name.startswith("kore-plugin-"):
            continue
        path = os.path.join(PLUGIN_REPOS_DIR, name)
        if os.path.isdir(path) and os.path.isfile(os.path.join(path, "info.json")):
            out.append((name[len("kore-plugin-"):], path))
    return out


def load_info(plugin_dir):
    try:
        with open(os.path.join(plugin_dir, "info.json"), encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


# ---------- A1 零参数写操作 ----------
def a1(pid, pdir):
    hits = []
    for base, _, files in os.walk(pdir):
        if "node_modules" in base or "/.git" in base:
            continue
        for fn in files:
            if fn.endswith("_test.go") and re.search(r"func\s+Test\w*ZeroParam", read(os.path.join(base, fn))):
                hits.append(os.path.relpath(os.path.join(base, fn), pdir))
    if not hits:
        add("A1", pid, "无命中 Test.*ZeroParam 的 in-process 零参数用例")
        return
    if NO_RUN_TESTS:
        return
    try:
        proc = subprocess.run(
            ["go", "test", "-run", "ZeroParam", "-count=1", "./..."],
            cwd=pdir, env={**os.environ, "GOWORK": "off"},
            capture_output=True, text=True, timeout=TEST_TIMEOUT,
        )
    except FileNotFoundError:
        add("A1", pid, "go 不可用，无法真跑 ZeroParam 用例")
        return
    except subprocess.TimeoutExpired:
        add("A1", pid, f"ZeroParam 真跑超时（>{TEST_TIMEOUT}s）")
        return
    if proc.returncode != 0:
        tail = (proc.stdout + proc.stderr).strip().splitlines()[-3:]
        add("A1", pid, "ZeroParam 真跑失败: " + " / ".join(tail))


# ---------- A2 presets ----------
def a2(pid, pdir):
    info = load_info(pdir)
    if info is None:
        add("A2", pid, "info.json 无法解析")
        return
    presets = info.get("presets")
    if presets is None:
        add("A2", pid, "info.json 缺必填 presets")
        return
    if not isinstance(presets, list):
        add("A2", pid, "presets 必须是数组")
        return
    if any(isinstance(m, str) and WRITE_CREATE.search(m) for m in info.get("methods") or []) and not presets:
        add("A2", pid, "create 类插件 presets 为空")


# ---------- A3 invalid() 文案 ----------
INVALID_LIT = re.compile(r'invalid\(\s*"((?:[^"\\]|\\.)*)"')
INVALID_ANY = re.compile(r"invalid\(\s*([^)\s]+)")


def a3(pid, pdir):
    for base, _, files in os.walk(pdir):
        if "node_modules" in base or "/.git" in base:
            continue
        for fn in files:
            if not fn.endswith(".go") or fn.endswith("_test.go"):
                continue
            src = read(os.path.join(base, fn))
            rel = os.path.relpath(os.path.join(base, fn), pdir)
            for m in INVALID_LIT.finditer(src):
                msg = m.group(1)
                if len(re.sub(r"\\.", "", msg)) < 8 or not any(p in msg for p in POLITE):
                    add("A3", pid, f"{rel} 文案不合格（<8字或缺请/应/需/例/如）: {msg}")
            for m in INVALID_ANY.finditer(src):
                if not m.group(1).startswith('"'):
                    unverified.append(f"A3 {pid} {rel}: invalid({m.group(1)}) 变量入参无法静态核对")


# ---------- A4 内部术语 ----------
STR_LIT = re.compile(r"""(['"`])((?:\\.|(?!\1).)*)\1""", re.S)
CJK = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]")
I18N_KEY = re.compile(r"^[a-z][a-z0-9]*(?:[._-][a-zA-Z0-9]+)+$")


def strip_comments(src):
    """去掉 // 与 /* */ 注释，保留字符串与换行（行号不漂）。"""
    out = []
    i, n = 0, len(src)
    quote = None
    while i < n:
        c = src[i]
        if quote:
            out.append(c)
            if c == "\\" and i + 1 < n:
                out.append(src[i + 1])
                i += 2
                continue
            if c == quote:
                quote = None
            i += 1
            continue
        if c in "'\"`":
            quote = c
            out.append(c)
            i += 1
            continue
        if c == "/" and i + 1 < n and src[i + 1] == "/":
            j = src.find("\n", i)
            i = n if j < 0 else j
            continue
        if c == "/" and i + 1 < n and src[i + 1] == "*":
            j = src.find("*/", i + 2)
            seg = src[i:] if j < 0 else src[i:j + 2]
            out.append("\n" * seg.count("\n"))
            i = n if j < 0 else j + 2
            continue
        out.append(c)
        i += 1
    return "".join(out)


def mask_strings(src):
    """把字符串字面量整段替换成空格（保留换行），用于括号配对 / 字段定位。"""
    return STR_LIT.sub(lambda m: re.sub(r"[^\n]", " ", m.group(0)), src)


def strip_braces(seg):
    """把 JSX 文本里的 {...} 表达式替换成空白（表达式里的标识符不是用户文案）。"""
    out = []
    depth = 0
    for c in seg:
        if c == "{":
            depth += 1
            out.append(" ")
        elif c == "}":
            if depth > 0:
                depth -= 1
            out.append(" ")
        elif depth == 0:
            out.append(c)
        else:
            out.append("\n" if c == "\n" else " ")
    return "".join(out)


def scan_jargon_source(path, label):
    """扫一个 TS/TSX：字符串字面量 + JSX 文本节点；注释与 i18n key 不计。"""
    src = strip_comments(read(path))
    for m in STR_LIT.finditer(src):
        lit = m.group(2)
        if I18N_KEY.match(lit):
            continue
        if not (CJK.search(lit) or any(t in lit for t in JARGON)):
            continue
        lineno = src.count("\n", 0, m.start()) + 1
        for term in JARGON:
            if term in lit:
                add("A4", label, f"第 {lineno} 行用户可见字符串含「{term}」: {lit[:60]}")
    # JSX 文本节点：> 文案 < ；先去掉 {...} 表达式，避免 row.capability 这类标识符误报。
    rest = mask_strings(src)
    for m in re.finditer(r">([^<]*)<", rest, re.S):
        seg = strip_braces(m.group(1))
        if not CJK.search(seg):
            continue
        lineno = rest.count("\n", 0, m.start()) + 1
        for term in JARGON:
            if term in seg:
                add("A4", label, f"第 {lineno} 行用户可见文案含「{term}」: {seg.strip()[:60]}")


def scan_jargon_legacy(path, label):
    """插件 web/ 的旧口径：JS 字符串字面量 / HTML 可见文本行。"""
    is_html = path.endswith(".html")
    for lineno, line in enumerate(read(path).splitlines(), 1):
        s = line.strip()
        if s.startswith("//") or s.startswith("*") or s.startswith("/*") or s.startswith("<!--"):
            continue
        if is_html:
            for term in JARGON:
                if term in line:
                    add("A4", label, f"第 {lineno} 行用户可见文案含「{term}」: {line.strip()[:60]}")
            continue
        for _, lit in STR_LIT.findall(line):
            for term in JARGON:
                if term in lit:
                    add("A4", label, f"第 {lineno} 行用户可见字符串含「{term}」: {lit[:60]}")


def a4(pid, pdir):
    web = os.path.join(pdir, "web")
    if os.path.isdir(web):
        for fn in sorted(os.listdir(web)):
            if fn.endswith((".js", ".html")):
                scan_jargon_legacy(os.path.join(web, fn), f"{pid}/web/{fn}")


def a4_shell():
    if not os.path.isdir(SRC_DIR):
        add("A4", "web/src", "SolidJS 源码目录不存在")
        return
    for base, dirs, files in os.walk(SRC_DIR):
        dirs[:] = sorted(d for d in dirs if d not in ("node_modules", ".git"))
        for fn in sorted(files):
            if not fn.endswith((".ts", ".tsx")):
                continue
            path = os.path.join(base, fn)
            label = "web/" + os.path.relpath(path, WEB_DIR).replace(os.sep, "/")
            scan_jargon_source(path, label)


# ---------- 主壳注册表解析（web/src：Shell.tsx / views/registry.tsx） ----------
def balanced_end(src, open_index):
    """src[open_index] 是 [ { (，返回配对闭括号之后的下标；找不到返回 None。"""
    pairs = {"[": "]", "{": "}", "(": ")"}
    stack = []
    for i in range(open_index, len(src)):
        c = src[i]
        if c in pairs:
            stack.append(pairs[c])
        elif c in ")]}":
            if not stack or c != stack[-1]:
                return None
            stack.pop()
            if not stack:
                return i + 1
    return None


def top_level_id(obj_masked, obj_raw):
    """在 hub 对象里取一级字段 id（深度 1），嵌套对象里的 id 不算。"""
    depth = 0
    for i, c in enumerate(obj_masked):
        if c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
        elif depth == 1:
            # 深度 1 才是 hub 字段；位置以 masked 为准，值从 raw 读（masked 的空白长度与 raw 不同）。
            vm = re.match(r"id\s*:\s*(['\"])([^'\"]*)", obj_raw[i:])
            if vm:
                return vm.group(2)
    return None


def count_subs(obj_masked):
    """hub 对象里 tabs: [...] 的 sub: 个数。"""
    m = re.search(r"tabs\s*:\s*\[", obj_masked)
    if not m:
        return 0
    start = obj_masked.index("[", m.start())
    end = balanced_end(obj_masked, start)
    if end is None:
        return 0
    return len(re.findall(r"\bsub\s*:", obj_masked[start:end]))


def parse_hub_defs(src):
    """解析 Shell.tsx 的 HUB_DEFS，返回 [(一级 id, tab 数)]；解析失败返回 []。"""
    src = strip_comments(src)
    masked = mask_strings(src)
    m = re.search(r"\bHUB_DEFS\b\s*(?::[^=]+)?=\s*\[", masked)
    if not m:
        return []
    start = m.end() - 1  # 匹配以 [ 结尾；不能用 index 找，类型标注 HubDef[] 也含 [
    end = balanced_end(masked, start)
    if end is None:
        return []
    block_masked = masked[start:end]
    block_raw = src[start:end]
    hubs = []
    depth = 0
    obj_start = None
    for i, c in enumerate(block_masked):
        if c == "{":
            depth += 1
            if depth == 1:
                obj_start = i
        elif c == "}":
            if depth == 1 and obj_start is not None:
                obj_masked = block_masked[obj_start:i + 1]
                obj_raw = block_raw[obj_start:i + 1]
                hid = top_level_id(obj_masked, obj_raw)
                if hid:
                    hubs.append((hid, count_subs(obj_masked)))
                obj_start = None
            depth -= 1
    return hubs


def find_hub_defs():
    return parse_hub_defs(read(SHELL_FILE))


def find_view_keys():
    """解析 views/registry.tsx 的 VIEW_KEYS；解析失败返回 []。"""
    src = strip_comments(read(REGISTRY_FILE))
    masked = mask_strings(src)
    m = re.search(r"\bVIEW_KEYS\b\s*(?::[^=]+)?=\s*\[", masked)
    if not m:
        return []
    start = m.end() - 1  # 匹配以 [ 结尾
    end = balanced_end(masked, start)
    if end is None:
        return []
    return re.findall(r"['\"]([a-z][a-z0-9-]*)['\"]", src[start:end])


# ---------- A6 tab 计数推荐提示（只输出，不进入 violations） ----------
def display_tab_hints(hubs):
    """逐 hub / 全站直 print；绝不 add()、不计 violations、不改 exit code。"""
    for hub, count in hubs:
        level = "WARN" if count > 6 else "INFO"
        print(f"[{level}] A6-tab-hint 单 hub {hub} 有 {count} 个 tab（推荐 ≤6，非强制）")
    total = sum(count for _, count in hubs)
    level = "WARN" if total > 24 else "INFO"
    print(f"[{level}] A6-total-hint 全站共 {total} 个 tab（推荐 ≤24，非强制）")
    return hubs, total


# ---------- A5 空状态 + 跳转 ----------
JUMP = re.compile(r"navigate\(|data-route|scrollIntoView|button\(|<button|href=|onAction=")
EMPTY = re.compile(r"<EmptyState|empty-state")


def a5(view_keys):
    for key in view_keys:
        label = f"web/src/views/{key}/index.tsx"
        path = os.path.join(VIEWS_DIR, key, "index.tsx")
        if not os.path.isfile(path):
            add("A5", label, "视图文件不存在")
            continue
        src = strip_comments(read(path))
        if not EMPTY.search(src):
            add("A5", label, "无空状态（EmptyState / empty-state）")
        if not JUMP.search(src):
            add("A5", label, "空状态无跳转（button/navigate/scrollIntoView/href/onAction）")


# ---------- A6 一级菜单 ----------
def a6(ids):
    if not ids:
        add("A6", "web/src/Shell.tsx", "无法解析一级菜单注册表（HUB_DEFS 缺失或格式漂移）")
        return
    if len(ids) > 10:
        add("A6", "web/src/Shell.tsx", f"一级菜单 {len(ids)} 项 > 10")
    if "store" in ids and "plugins" in ids:
        add("A6", "web/src/Shell.tsx", "一级菜单 store 与 plugins 并存")


# ---------- A7 usability.yaml ----------
def a7(ids):
    src = read(YAML_FILE)
    entries = {}
    cur = None
    for line in src.splitlines():
        m = re.match(r"^\s{2}([a-z][a-z0-9-]*):\s*$", line)
        if m:
            cur = m.group(1)
            entries[cur] = []
            continue
        m = re.match(r"^\s{4}main_flow:\s*\[(.*)\]\s*(#.*)?$", line)
        if m and cur:
            entries[cur] = [s.strip().strip("'\"") for s in m.group(1).split(",") if s.strip()]
    for vid in ids:
        steps = entries.get(vid)
        if not steps:
            add("A7", f"web/usability.yaml#{vid}", "缺 views.<id>.main_flow 标注")
        elif len(steps) > 3:
            add("A7", f"web/usability.yaml#{vid}", f"主流程 {len(steps)} 步 > 3")
    extra = sorted(set(entries) - set(ids))
    if extra:
        print(f"[INFO] A7 usability.yaml 有 {len(extra)} 条不在视图 key 全集（建议移除）：{', '.join(extra)}")


# ---------- 汇总 ----------
def load_pending():
    out = {}
    for line in read(PENDING_FILE).splitlines():
        line = line.split("#", 1)[0].strip()
        if not line:
            continue
        parts = line.split()
        if len(parts) == 2:
            out[(parts[0], parts[1])] = None  # 全部豁免
        elif len(parts) == 3 and parts[2].isdigit():
            out[(parts[0], parts[1])] = int(parts[2])  # 只豁免前 N 条
    return out


def report(viol, pending):
    grouped = {}
    for rule, target, detail in sorted(viol):
        grouped.setdefault((rule, target), []).append((rule, target, detail))
    warn = fail = 0
    for key in sorted(grouped):
        items = grouped[key]
        limit = pending.get(key, "absent")
        if limit == "absent":
            for _, _, detail in items:
                print(f"[FAIL] {key[0]} {key[1]}: {detail}")
            fail += len(items)
            continue
        allowed = len(items) if limit is None else min(limit, len(items))
        for i, (_, _, detail) in enumerate(items):
            if i < allowed:
                warn += 1
                print(f"[WARN] {key[0]} {key[1]}: {detail}（usability-pending.txt 存量豁免）")
            else:
                fail += 1
                print(f"[FAIL] {key[0]} {key[1]}: {detail}（超出登记条数 {allowed}，新增违规）")
        if limit is not None and len(items) < limit:
            print(f"[WARN] {key[0]} {key[1]}: 清单登记 {limit} 条、实际 {len(items)} 条，请下调")
    for key in sorted(pending):
        if key not in grouped:
            print(f"[WARN] {key[0]} {key[1]}: 清单条目已不再违规，请从 usability-pending.txt 移除")
    return warn, fail


def run(hub_ids, view_keys):
    plugins = plugin_dirs()
    for pid, pdir in plugins:
        a1(pid, pdir)
        a2(pid, pdir)
        a3(pid, pdir)
        a4(pid, pdir)
    a4_shell()
    a5(view_keys)
    a6(hub_ids)  # 硬判据原文不动
    display_tab_hints(find_hub_defs())  # 推荐提示：只 INFO/WARN，不进 violations
    a7(view_keys)
    return plugins


def main():
    if SELFTEST:
        return selftest()
    hubs = find_hub_defs()
    hub_ids = [h for h, _ in hubs]
    view_keys = find_view_keys()
    if not view_keys:
        add("A5", "web/src/views/registry.tsx", "无法解析视图注册表 VIEW_KEYS（缺失或格式漂移）")
        add("A7", "web/src/views/registry.tsx", "无法解析 VIEW_KEYS，A7 无法核对")
    plugins = plugin_dirs()
    if not plugins:
        print(f"[FAIL] 未找到任何 ../kore-plugin-*/info.json（PLUGIN_REPOS_DIR={PLUGIN_REPOS_DIR}）")
        return 1
    run(hub_ids, view_keys)
    pending = load_pending()
    warn, fail = report(violations, pending)
    total_tabs = sum(c for _, c in hubs)
    print(f"usability-check: {len(violations) - warn - fail} pass, {warn} warn, {fail} fail, "
          f"{len(unverified)} unverified（{len(plugins)} 插件 / {len(hub_ids)} 一级菜单 / {len(view_keys)} 视图）")
    print(f"tab 计数（推荐提示，不影响判定）：{len(hubs)} hub / {total_tabs} tab，单 hub ≤6 / 全站 ≤24")
    for u in unverified[:8]:
        print(f"[INFO] {u}")
    if len(unverified) > 8:
        print(f"[INFO] …另有 {len(unverified) - 8} 处变量入参（人工 WARN 面）")
    if fail:
        print("[FAIL] G-33 有新违规：修插件/视图，或登记到 scripts/usability-pending.txt 并写明裁决期限")
        return 1
    return 0


# ---------- 自证：正例 PASS + 反例 FAIL ----------
def write_fixture(base, *, presets=True, invalid_msg='请选择备份预设后再试', jargon=False,
                  nav_extra=False, tabs_over=False, missing_empty=False):
    pdir = os.path.join(base, "kore-plugin-foo")
    os.makedirs(os.path.join(pdir, "web"))
    info = {"id": "foo", "name": "示例", "version": "0.1.0", "methods": ["foo.create"]}
    if presets:
        info["presets"] = [{"id": "site-full", "label": "网站全量"}]
    with open(os.path.join(pdir, "info.json"), "w", encoding="utf-8") as f:
        json.dump(info, f, ensure_ascii=False)
    with open(os.path.join(pdir, "methods.go"), "w", encoding="utf-8") as f:
        f.write('package main\n\nfunc invalid(msg string) {}\n\n'
                'func create() {\n\tinvalid("' + invalid_msg + '")\n}\n')
    with open(os.path.join(pdir, "methods_test.go"), "w", encoding="utf-8") as f:
        f.write("package main\n\nimport \"testing\"\n\nfunc TestZeroParamCreate(t *testing.T) {}\n")
    with open(os.path.join(pdir, "web", "index.html"), "w", encoding="utf-8") as f:
        f.write("<button>创建备份</button>" + ("<p>共有 3 个实例</p>" if jargon else ""))

    web = os.path.join(base, "web")
    src = os.path.join(web, "src")
    views = os.path.join(src, "views")
    os.makedirs(views)
    ids = ["dashboard", "store", "files", "sites", "tasks", "monitor", "settings", "backup"]
    if nav_extra:
        ids += ["plugins", "logs", "ssl"]

    # 每个 VIEW_KEY 一个目录；missing_empty 时让 files 视图既无空状态也无跳转。
    for vid in ids:
        vdir = os.path.join(views, vid)
        os.makedirs(vdir)
        if missing_empty and vid == "files":
            body = "export default function View() {\n  return <div>占位</div>\n}\n"
        else:
            body = ("import EmptyState from '../../components/EmptyState'\n\n"
                    "export default function View() {\n  return (\n"
                    f"    <EmptyState title=\"{vid}\" href=\"#/dashboard\" />\n  )\n}}\n")
        with open(os.path.join(vdir, "index.tsx"), "w", encoding="utf-8") as f:
            f.write(body)

    reg = ["export const VIEW_KEYS = ["]
    reg += [f"  '{vid}'," for vid in ids]
    reg += ["] as const", "", "export const VIEWS = {"]
    reg += [f"  {vid}: lazy(() => import('./{vid}/index'))," for vid in ids]
    reg += ["}"]
    with open(os.path.join(views, "registry.tsx"), "w", encoding="utf-8") as f:
        f.write("\n".join(reg) + "\n")

    hub_lines = []
    for vid in ids:
        if vid == "monitor" and tabs_over:
            subs = ", ".join("{ sub: '%s' }" % s for s in
                              ["monitor", "health", "report", "topology", "logs", "process", "alert-rules"])
            hub_lines.append("  { id: 'monitor', label: '监控', tabs: [%s] }," % subs)
        else:
            hub_lines.append(f"  {{ id: '{vid}', label: '{vid}', tabs: [{{ sub: '{vid}' }}] }},")
    shell = "const HUB_DEFS: HubDef[] = [\n" + "\n".join(hub_lines) + "\n]\n"
    with open(os.path.join(src, "Shell.tsx"), "w", encoding="utf-8") as f:
        f.write(shell)

    if jargon:
        with open(os.path.join(src, "bad-copy.ts"), "w", encoding="utf-8") as f:
            f.write("// 注释里的「实例」不算用户可见文案\nexport const badCopy = '共有 3 个实例'\n")

    with open(os.path.join(web, "usability.yaml"), "w", encoding="utf-8") as f:
        f.write("# 视图主流程标注\nviews:\n")
        for vid in ids:
            f.write(f"  {vid}:\n    main_flow: [打开页面, 点主按钮]\n")
    return base


def selftest():
    cases = [
        ("正例（backup 式：预设+好文案+无术语+≤10 导航+标注完整）", {}, 0),
        ("反例① 去掉 presets", {"presets": False}, 1),
        ("反例② message 改成纯错误码", {"invalid_msg": "E_INVALID"}, 1),
        ("反例③ UI 字符串加「实例」", {"jargon": True}, 1),
        ("反例④ 导航加到 11 项（并让 store/plugins 并存）", {"nav_extra": True}, 1),
        ("反例⑤ 视图缺空状态与跳转", {"missing_empty": True}, 1),
        ("tab 超推荐值（单 hub 7 个）仍 INFO/WARN 且 exit 0", {"tabs_over": True}, 0),
    ]
    all_ok = True
    for name, kwargs, want in cases:
        with tempfile.TemporaryDirectory() as tmp:
            base = write_fixture(os.path.join(tmp, "fx"), **kwargs)
            globals().update(
                PLUGIN_REPOS_DIR=base,
                WEB_DIR=os.path.join(base, "web"),
                SRC_DIR=os.path.join(base, "web", "src"),
                SHELL_FILE=os.path.join(base, "web", "src", "Shell.tsx"),
                REGISTRY_FILE=os.path.join(base, "web", "src", "views", "registry.tsx"),
                VIEWS_DIR=os.path.join(base, "web", "src", "views"),
                YAML_FILE=os.path.join(base, "web", "usability.yaml"),
                PENDING_FILE=os.path.join(tmp, "empty-pending.txt"),
            )
            violations.clear()
            hub_ids = [h for h, _ in find_hub_defs()]
            view_keys = find_view_keys()
            if kwargs.get("tabs_over"):
                # 真跑 main()：断言超推荐值只出 WARN 提示、无 FAIL、退出码仍 0。
                buf = io.StringIO()
                saved_selftest = globals()['SELFTEST']
                globals()['SELFTEST'] = False  # 避免 main() 再次进入 selftest（递归）
                try:
                    with contextlib.redirect_stdout(buf):
                        rc = main()
                finally:
                    globals()['SELFTEST'] = saved_selftest
                text = buf.getvalue()
                lines = [line for line in text.splitlines() if "[FAIL]" in line]
                ok = rc == 0 and "[WARN] A6-tab-hint" in text and not lines
                all_ok = all_ok and ok
                print(f"[{'OK' if ok else 'FAIL'}] self-test {name}: exit={rc}, A6-tab-hint WARN={ '[WARN] A6-tab-hint' in text }, FAIL={len(lines)}")
                for line in text.splitlines():
                    if "A6-tab-hint" in line or "A6-total-hint" in line:
                        print(f"       {line}")
                continue
            run(hub_ids, view_keys)
            lines = [f"{r} {t}: {d}" for r, t, d in sorted(violations)]
            ok = (len(lines) == want) if want == 0 else (len(lines) >= 1)
            all_ok = all_ok and ok
            print(f"[{'OK' if ok else 'FAIL'}] self-test {name}: 违规 {len(lines)} 条（期望 {'0' if want == 0 else '≥1'}）")
            for line in lines:
                print(f"       {line}")
    negatives = sum(1 for _, _, want in cases if want != 0)
    print(f"[OK] self-test 全部通过：正例 PASS、{negatives} 个反例均被拦下、tab 超推荐值仍 exit 0"
          if all_ok else "[FAIL] self-test 未通过")
    return 0 if all_ok else 1


sys.exit(main())
PY
