#!/usr/bin/env bash
# kore 插件仓规范门禁（G-17）
#
# 用法: bash scripts/store-check.sh [repo-dir ...]
#   无参数 = 扫描 ../kore-plugin-*；无兄弟仓时 [SKIP] 并 exit 0。
#   --self-test = 只跑版本漂移检查的正反例（临时夹具，不读仓库文件）。
#
# 逐仓检查（判据来源 G-17 / G-27，不改判据、不为变绿放宽）：
#   1) 三件套：info.json / Makefile 内含 dist 目标 / CHANGELOG.md
#   2) info.json 必填 14 字段（唯一真源 = docs/PLUGIN-PROTOCOL.md §3.1 必填口径）：
#      id name version protocol entry capabilities resources requires_kore triggers
#      + depends_on conflicts scenario_tags size_bytes（G-17 增补）
#      + depth_level（G-20）
#      = 协议 §3.1 的 9 项 ∪ G-17 的 5 项 ∪ G-20 的 depth_level，去重后 14 项。
#      REQ_FIELDS 必须与协议 §3.1 逐字一致；改清单先改协议。
#   2b) 描述类字段四选一：description / title / summary / name
#      （协议 §3.1 的 name 是必填展示名；G-17 与协议顶层 schema 都不要求
#        description，因此四者全缺只报 WARN、不判 FAIL——2026-11-23 对账）
#   3) id 匹配 ^[a-z][a-z0-9-]*$ 且等于目录名后缀 kore-plugin-<id>
#   4) info.json.version == manifest.json.version（manifest 存在时）
#   5) go.mod 的 replace 只拦 `=> ../` 与绝对路径（`=> ./` 允许，G-17 原文）
#   6) 本地 dist sha ↔ 索引记录 sha（WARN 级，只读，2026-11-24 补）
#      对 dist/<id>-<ver>.tar.gz 逐个比对：ver 命中索引账本（plugins.json 当前版本
#      或 versions.lock.json 版本→sha 基线）时，sha256 必须相等；不等只 WARN 并输出
#      `DIST_SHA_DIFF <id> <version> index=<sha> dist=<sha>`，不 FAIL。
#      为什么 WARN 不 FAIL：dist/ 是构建产物、不入库，本地不一致不等于索引错
#      （已发布物与索引自洽才是硬判据，那个归 validate-index.sh）。它的危害是
#      **污染验收核对口径**：round5 就报过 `SHA_DIFF firewall 0.2.3`。
#      为什么比对全部版本而不是只比当前版本：0.2.3 的野产物在版本 bump 到 0.2.6
#      之后仍留在 dist/，只比当前版本会漏掉它——这正是漏洞本体。
#      索引未记录该版本（如 pre-lock 的 0.1.0）→ 不是本判据，计入「索引未收录跳过」。
#      **缺件必须可见（2026-11-24 修）**：索引记录的当前版本本地无 dist 时，逐个
#      `[SKIP] <id> <ver>: 本地无 dist，未比对`，并在末尾汇总行分账
#      `DIST 检查: <N> 一致 [/ <D> 漂移(WARN)] / <M> 缺件跳过 [/ <K> 索引未收录跳过]`。
#      为什么不再静默跳过：`0 warn` 原先有两种不可区分的含义——「全部一致」与
#      「全部没检查」（dist/ 不入库，新检出必然全缺）。门禁的绿必须证明检查过。
#      为什么缺件不 FAIL：dist/ 是构建产物、不入库，缺件是常态；本条只负责让
#      「没检查」可见，硬判据仍是「已发布物与索引自洽」（归 validate-index.sh）。
#   7) README / CONTRIBUTING 全文 dist/<id>-<ver>.tar.gz 版本 ↔ info.json.version
#      （WARN 级，只读）
#      2026-11-24 起 README 从「只比发布产物行」扩到「全文所有 rev 引用」：
#      代码块示例（`tar -tzf dist/app-deploy-0.3.1.tar.gz`）、`make dist` 说明行、
#      `sha256sum dist/...` 与「发布产物」行同源，只查后者会漏掉前者
#      （app-deploy README:98 就是这样裸奔到 bump 的）。
#      2026-11-30 起同一正则、同一 WARN 口径扩展为 DOC_VERSION_DRIFT 并覆盖
#      CONTRIBUTING.md：repo-audit-r2 P2-6 实测 CONTRIBUTING 漂移 22 仓却全程
#      无告警——两份文档都手写 `dist/<id>-<ver>.tar.gz` 与 `打 tag v<ver>`，
#      只扫 README 等于每轮漏一半。
#      每条与 info.json.version 不一致的引用单独输出
#      `DOC_VERSION_DRIFT <id> info=<ver> doc=<ver> (file <file>:<line>)`——
#      带 file:line、多处漂移全部列出（不只报第一个），只 WARN 不 FAIL：
#      文档不是制品，漂移不改 dist sha，但它每轮都要人工追：
#      container 在 cf50949 修过一次版本示例，bump 后再次漂移，故收进机制。
#      解析必须可靠、不猜：某文档内无 dist/<id>-<ver>.tar.gz 引用 → 该文档 [SKIP]
#      并说明原因；只比对 <id> == info.json.id 的引用——他插件产物示例不是本仓
#      制品，拿本仓 info.json.version 去判它等于制造假 WARN。
#      `--self-test` 用临时夹具跑正例（两文档一致 → 0 warn）与多条反例
#      （CONTRIBUTING / README 各自漂移 → DOC_VERSION_DRIFT + file:line；
#        2 段 semver `1.2` 的文档漂移同样必须命中，不能因「只匹配三段」漏检）。
#
# 失败逐条指名到「仓 + 文件 + 字段」，不做汇总掩盖。
# 不联网、不调用 git、不修改任何文件。退出码: 0 全过；1 有 FAIL；2 参数错误。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# 索引侧只读数据源（与 presets-check.sh 的 INDEX_FILE 同名口径）：
#   INDEX_FILE = 签名索引正文（当前版本 + sha，信任根）
#   LOCK_FILE  = 版本→sha 账本（全量历史版本基线）
INDEX_FILE="${INDEX_FILE:-$ROOT/../kore-plugins/index/plugins.json}"
LOCK_FILE="${LOCK_FILE:-$ROOT/../kore-plugins/index/versions.lock.json}"
export INDEX_FILE LOCK_FILE

usage() {
  cat <<'USAGE'
用法: bash scripts/store-check.sh [repo-dir ...] [--self-test]

  无参数    扫描 ../kore-plugin-*
  repo-dir  指定要校验的插件仓目录，可多个
  --self-test 只跑版本漂移检查正反例（临时夹具，不读仓库文件）
  --help    打印本帮助

环境变量: INDEX_FILE（签名索引正文，默认 ../kore-plugins/index/plugins.json）
          LOCK_FILE （版本→sha 账本，默认 ../kore-plugins/index/versions.lock.json）
          索引不可达时 dist sha 比对打印 [SKIP]，其余判据照跑。

退出码: 0 无 FAIL；1 有 FAIL；2 参数错误。
USAGE
}

REPOS=()
SELFTEST=0
while [ $# -gt 0 ]; do
  case "$1" in
    --help|-h) usage; exit 0 ;;
    --self-test) SELFTEST=1; shift ;;
    --*) echo "[FAIL] 未知参数: $1" >&2; usage >&2; exit 2 ;;
    *) REPOS+=("$1"); shift ;;
  esac
done

# JSON 解析不做 grep 降级：字段级判据靠猜等于没判据。
if ! command -v python3 >/dev/null 2>&1; then
  echo "[FAIL] 需要 python3 解析 info.json / manifest.json（门禁不降级为 grep 猜测）"
  exit 1
fi

# --self-test：临时夹具跑 DOC_VERSION_DRIFT 正反例（正例 0 warn；反例必须带 file:line）。
# 不进默认门禁路径，不读兄弟仓。
if [ "$SELFTEST" -eq 1 ]; then
  st_dir="$(mktemp -d)"
  case "$st_dir" in
    /tmp/*) trap 'rm -rf -- "$st_dir"' EXIT ;;
    *) echo "[FAIL] self-test 临时目录不在 /tmp: $st_dir" >&2; exit 1 ;;
  esac
  st_repo="$st_dir/kore-plugin-selftest"
  mkdir -p "$st_repo"
  # info.json.version 由参数控制：2 段 semver 正反例也要能改真源版本再比对。
  write_info() { # $1=info.json.version
    cat >"$st_repo/info.json" <<JSON
{"id":"selftest","name":"自测插件","version":"$1","protocol":"kore.plugin.v1","entry":"bin/selftest","capabilities":[],"resources":{},"requires_kore":">=0.1.0 <0.2.0","triggers":[],"depends_on":[],"conflicts":[],"scenario_tags":[],"size_bytes":1,"depth_level":"production"}
JSON
  }
  write_info 0.1.2
  printf 'dist:\n\t@true\n' >"$st_repo/Makefile"
  printf '# 0.1.2\n' >"$st_repo/CHANGELOG.md"

  # 两个文档各写一行 dist 引用；版本由参数控制（便于造 / 不造漂移）。
  write_docs() { # $1=README 版本 $2=CONTRIBUTING 版本
    printf 'make dist 产出 dist/selftest-%s.tar.gz\n' "$1" >"$st_repo/README.md"
    printf 'make dist 产出 dist/selftest-%s.tar.gz\n' "$2" >"$st_repo/CONTRIBUTING.md"
  }
  st_out=""
  st_rc=0
  run_case() {
    set +e
    st_out="$(bash "$ROOT/scripts/store-check.sh" "$st_repo" 2>&1)"
    st_rc=$?
    set -e
  }
  st_fail=0
  st_pass_n=0
  st_pass() { printf '[PASS] self-test %s\n' "$*"; st_pass_n=$((st_pass_n + 1)); }
  st_failed() { printf '[FAIL] self-test %s\n' "$*"; st_fail=$((st_fail + 1)); }

  # 正例：README / CONTRIBUTING 与 info.json.version 全部一致 → 无 DOC_VERSION_DRIFT。
  write_docs 0.1.2 0.1.2
  run_case
  if [ "$st_rc" -ne 0 ]; then
    st_failed "正例（两文档一致）应 exit 0，实际 exit=$st_rc"
  elif grep -q 'DOC_VERSION_DRIFT selftest' <<<"$st_out"; then
    st_failed "正例（两文档一致）不应报 DOC_VERSION_DRIFT：$st_out"
  else
    st_pass "正例：README + CONTRIBUTING 一致，无 DOC_VERSION_DRIFT"
  fi

  # 反例①：CONTRIBUTING 漂移 → WARN（不阻断）+ file:line。
  write_docs 0.1.2 0.1.1
  run_case
  want='DOC_VERSION_DRIFT selftest info=0.1.2 doc=0.1.1 (file CONTRIBUTING.md:1)'
  if [ "$st_rc" -ne 0 ]; then
    st_failed "CONTRIBUTING 漂移是 WARN，应 exit 0，实际 exit=$st_rc"
  elif ! grep -qF "$want" <<<"$st_out"; then
    st_failed "CONTRIBUTING 漂移未输出期望行: $want"
  else
    st_pass "反例①：CONTRIBUTING 漂移 → DOC_VERSION_DRIFT + file:line"
  fi

  # 反例②：README 漂移沿用同一口径 → 同样 DOC_VERSION_DRIFT + file:line。
  write_docs 0.1.1 0.1.2
  run_case
  want='DOC_VERSION_DRIFT selftest info=0.1.2 doc=0.1.1 (file README.md:1)'
  if [ "$st_rc" -ne 0 ]; then
    st_failed "README 漂移是 WARN，应 exit 0，实际 exit=$st_rc"
  elif ! grep -qF "$want" <<<"$st_out"; then
    st_failed "README 漂移未输出期望行: $want"
  else
    st_pass "反例②：README 漂移 → DOC_VERSION_DRIFT + file:line"
  fi

  # 反例③：文档写 2 段 semver（0.1）而 info 是 0.1.2 → 仍必须报漂移，
  # 不能被「只匹配三段」漏掉（round3 验收 P2-4 的直接回归锁）。
  write_docs 0.1 0.1.2
  run_case
  want='DOC_VERSION_DRIFT selftest info=0.1.2 doc=0.1 (file README.md:1)'
  if [ "$st_rc" -ne 0 ]; then
    st_failed "2 段 semver 漂移是 WARN，应 exit 0，实际 exit=$st_rc"
  elif ! grep -qF "$want" <<<"$st_out"; then
    st_failed "2 段 semver（0.1 vs 0.1.2）漂移未输出期望行: $want"
  else
    st_pass "反例③：2 段 semver 文档漂移（0.1 vs 0.1.2）→ DOC_VERSION_DRIFT + file:line"
  fi

  # 正例②：info 真源本身是 2 段版本（1.2）且两文档一致 →
  # 证明 2 段引用被识别并逐字判等（不是「匹配了但从不相等」）。
  write_info 1.2
  write_docs 1.2 1.2
  run_case
  if [ "$st_rc" -ne 0 ]; then
    st_failed "正例（info=1.2 两文档一致）应 exit 0，实际 exit=$st_rc"
  elif grep -q 'DOC_VERSION_DRIFT selftest' <<<"$st_out"; then
    st_failed "正例（info=1.2 两文档一致）不应报 DOC_VERSION_DRIFT：$st_out"
  else
    st_pass "正例②：2 段 semver 真源（1.2）与文档一致，无 DOC_VERSION_DRIFT"
  fi

  # 反例④：info=1.2、README 写 1.2.0 → 字符串不一致即漂移；
  # 版本比较是逐字的，2 段与 3 段是不同文档事实，不归一化、不猜。
  write_docs 1.2.0 1.2
  run_case
  want='DOC_VERSION_DRIFT selftest info=1.2 doc=1.2.0 (file README.md:1)'
  if [ "$st_rc" -ne 0 ]; then
    st_failed "1.2.0 vs 1.2 漂移是 WARN，应 exit 0，实际 exit=$st_rc"
  elif ! grep -qF "$want" <<<"$st_out"; then
    st_failed "1.2.0 vs 1.2 漂移未输出期望行: $want"
  else
    st_pass "反例④：3 段文档（1.2.0）vs 2 段真源（1.2）→ DOC_VERSION_DRIFT + file:line"
  fi

  if [ "$st_fail" -gt 0 ]; then
    printf 'store-check self-test: %d FAIL\n' "$st_fail"
    exit 1
  fi
  printf 'store-check self-test: %d pass, 0 fail\n' "$st_pass_n"
  exit 0
fi

if [ "${#REPOS[@]}" -eq 0 ]; then
  shopt -s nullglob
  for d in "$ROOT"/../kore-plugin-*; do
    if [ -d "$d" ]; then REPOS+=("$d"); fi
  done
  shopt -u nullglob
  if [ "${#REPOS[@]}" -eq 0 ]; then
    echo "[SKIP] 无兄弟插件仓（../kore-plugin-*），G-17 校验跳过"
    exit 0
  fi
fi

python3 - "${REPOS[@]}" <<'PY'
import hashlib
import json
import os
import re
import sys

# 必填字段：唯一真源 = docs/PLUGIN-PROTOCOL.md §3.1「必填口径」
# = 协议 9 项（id name version protocol entry capabilities resources requires_kore triggers）
#   ∪ G-17 的 5 项（depends_on conflicts scenario_tags size_bytes requires_kore）
#   ∪ G-20 的 depth_level，去重后 14 项。description 不在其中。
# 与本清单不一致 = 第四份口径，禁止；改判据先改协议 §3.1。
REQ_FIELDS = [
    # 协议 §3.1 必填 9 项
    "id", "name", "version", "protocol", "entry",
    "capabilities", "resources", "requires_kore", "triggers",
    # G-17 增补 4 项（requires_kore 与上面去重）
    "depends_on", "conflicts", "scenario_tags", "size_bytes",
    # G-20 增补
    "depth_level",
]
# 描述类字段四选一即可（name 是协议 §3.1 的必填展示名，等价承担「一句话说明」；
# title / summary 为向前兼容的等价命名）。全缺只 WARN，不 FAIL。
DESC_FIELDS = ("description", "title", "summary", "name")
ID_RE = re.compile(r"^[a-z][a-z0-9-]*$")
DIST_RE = re.compile(r"^dist\s*:", re.M)
PREFIX = "kore-plugin-"
# README / CONTRIBUTING 全文中 `dist/<id>-<semver>.tar.gz` 引用解析（代码块 / 正文同一形态）
# semver 段数 = 2–3：文档里既可能写 `dist/<id>-1.2.tar.gz` 也可能写 3 段；
# 只认三段会让 2 段写法的漂移整段隐形（round3 验收 P2-4）。正则只服务于文档版本串，
# 不用于判 dist 文件名合法性（那是 dist 检查与索引账本的判据）。
DOC_FILES = ("README.md", "CONTRIBUTING.md")
DOC_VER_RE = re.compile(
    r"dist/(?P<pid>[a-z][a-z0-9-]*)-"
    r"(?P<ver>\d+\.\d+(?:\.\d+)?(?:-[0-9A-Za-z][0-9A-Za-z.-]*)?(?:\+[0-9A-Za-z][0-9A-Za-z.-]*)?)"
    r"\.tar\.gz"
)

n_pass = 0
n_fail = 0
n_warn = 0
# 第 6 条 dist sha 比对的「检查过 / 没检查」分账（见文件头第 6 条）：
#   一致 + 漂移 + 缺件跳过 + 索引未收录跳过 = 可核对的检查面
dist_ok = 0          # 比对过且相等
dist_drift = 0       # 比对过但不等（已进 warnings，WARN）
dist_missing = 0     # 索引记录的当前版本本地无 dist（缺件可见、不阻断）
dist_unrecorded = 0  # 本地有 dist 但索引未记录该版本（不是判据）

# 索引侧只读数据源（不联网、不改索引）：
#   INDEX_PLUGINS = plugins.json 的 id → 当前版本条目（信任根）
#   INDEX_LOCK    = versions.lock.json 的 id → [{version, sha256}]（全量账本）
INDEX_PLUGINS = {}
INDEX_LOCK = {}
index_errors = []

def load_json_quiet(path):
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)

_index_file = os.environ.get("INDEX_FILE", "")
if _index_file and os.path.isfile(_index_file):
    try:
        _raw = load_json_quiet(_index_file)
        for _item in _raw.get("plugins", []) if isinstance(_raw, dict) else []:
            if isinstance(_item, dict) and isinstance(_item.get("id"), str):
                INDEX_PLUGINS[_item["id"]] = _item
    except Exception as exc:  # noqa: BLE001 - 索引读不动要报出来，不能假装比对过
        index_errors.append(f"{_index_file}: {exc}")

_lock_file = os.environ.get("LOCK_FILE", "")
if _lock_file and os.path.isfile(_lock_file):
    try:
        _raw = load_json_quiet(_lock_file)
        if isinstance(_raw, dict) and isinstance(_raw.get("plugins"), dict):
            INDEX_LOCK = _raw["plugins"]
    except Exception as exc:  # noqa: BLE001
        index_errors.append(f"{_lock_file}: {exc}")

HAS_INDEX = bool(INDEX_PLUGINS or INDEX_LOCK)

def load_json(path):
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)

for raw in sys.argv[1:]:
    repo = os.path.abspath(raw)
    name = os.path.basename(repo)

    if not os.path.isdir(repo):
        print(f"[FAIL] {name}: 不是目录: {raw}")
        n_fail += 1
        continue

    problems = []
    warnings = []

    # 1) 三件套
    info_path = os.path.join(repo, "info.json")
    mk_path = os.path.join(repo, "Makefile")
    cl_path = os.path.join(repo, "CHANGELOG.md")

    if not os.path.isfile(info_path):
        problems.append("缺 info.json")
    if not os.path.isfile(mk_path):
        problems.append("缺 Makefile")
    else:
        with open(mk_path, encoding="utf-8", errors="replace") as fh:
            mk_text = fh.read()
        if not DIST_RE.search(mk_text):
            problems.append("Makefile 缺 dist 目标")
    if not os.path.isfile(cl_path):
        problems.append("缺 CHANGELOG.md")

    # 2)~4) info.json 必填字段 / id / 版本一致
    info = None
    if os.path.isfile(info_path):
        try:
            info = load_json(info_path)
        except Exception as exc:  # noqa: BLE001 - 解析失败要原样透出
            problems.append(f"info.json 解析失败: {exc}")
        if info is not None and not isinstance(info, dict):
            problems.append("info.json 顶层不是 JSON 对象")
            info = None

    if isinstance(info, dict):
        for field in REQ_FIELDS:
            if field not in info:
                problems.append(f"info.json 缺必填字段 {field}")

        # 描述类字段：四选一（description / title / summary / name），全缺只 WARN。
        # 依据：description 不在协议 §3.1 必填 14 项内（name 在其中，承担展示名）。
        desc_src = None
        for f in DESC_FIELDS:
            v = info.get(f)
            if isinstance(v, str) and v.strip():
                desc_src = f
                break
        if desc_src is None:
            warnings.append(
                "info.json 无描述类字段（description/title/summary/name 全缺）——"
                "建议补 description，当前不阻断（G-17 未要求该字段）"
            )

        pid = info.get("id")
        if isinstance(pid, str):
            if not ID_RE.match(pid):
                problems.append(f"info.json.id={pid} 不匹配 ^[a-z][a-z0-9-]*$（G-27）")
            if not name.startswith(PREFIX):
                problems.append(f"目录名 {name} 非 {PREFIX}<id> 形态（G-27）")
            else:
                suffix = name[len(PREFIX):]
                if pid != suffix:
                    problems.append(f"info.json.id={pid} ≠ 目录名后缀 {suffix}（G-27）")
        elif "id" in info:
            problems.append("info.json.id 不是字符串")

        manifest_path = os.path.join(repo, "manifest.json")
        if os.path.isfile(manifest_path):
            try:
                manifest = load_json(manifest_path)
            except Exception as exc:  # noqa: BLE001
                problems.append(f"manifest.json 解析失败: {exc}")
                manifest = None
            if isinstance(manifest, dict):
                iv = info.get("version")
                mv = manifest.get("version")
                if iv != mv:
                    problems.append(
                        f"版本不一致: info.json.version={iv} ≠ manifest.json.version={mv}"
                    )

    # 5) go.mod replace：只拦跨仓 / 绝对路径（`=> ./` 是 Go 标准做法，放行）
    gomod_path = os.path.join(repo, "go.mod")
    if os.path.isfile(gomod_path):
        with open(gomod_path, encoding="utf-8", errors="replace") as fh:
            for lineno, line in enumerate(fh, 1):
                stripped = line.strip()
                if not stripped.startswith("replace ") or "=>" not in stripped:
                    continue
                target = stripped.split("=>", 1)[1].strip()
                if target.startswith("../") or target.startswith("/"):
                    problems.append(
                        f"go.mod:{lineno} 跨仓/绝对路径 replace 禁止提交（只放 go.work）: {stripped}"
                    )

    if problems:
        n_fail += 1
        for item in problems:
            print(f"[FAIL] {name}: {item}")
    else:
        n_pass += 1
        if desc_src is not None:
            print(f"[OK] {name} (desc-source: {desc_src})")
        else:
            print(f"[OK] {name}")

    # 6) 本地 dist sha ↔ 索引记录 sha（WARN 级，只读；见文件头第 6 条）
    #    id 取 info.json（已校验与目录一致），info 读不动时退回目录后缀。
    pid_for_dist = None
    if isinstance(info, dict) and isinstance(info.get("id"), str):
        pid_for_dist = info["id"]
    elif name.startswith(PREFIX):
        pid_for_dist = name[len(PREFIX):]
    dist_dir = os.path.join(repo, "dist")
    # 守卫只按「索引可达 + 有本仓 id」判：**不再以 dist/ 存在为前提**——
    # 以 dist_dir 存在为前提时，整个目录缺失会连分支都进不来，缺件继续静默（漏洞本体）。
    if HAS_INDEX and pid_for_dist:
        dist_prefix = pid_for_dist + "-"
        dist_files = []           # 本地实际存在的 dist 文件名
        dist_versions = set()     # 其中能解析出的版本号
        if os.path.isdir(dist_dir):
            for fn in sorted(os.listdir(dist_dir)):
                if not fn.startswith(dist_prefix) or not fn.endswith(".tar.gz"):
                    continue
                dist_files.append(fn)
                dist_versions.add(fn[len(dist_prefix):-len(".tar.gz")])
        for fn in dist_files:
            ver = fn[len(dist_prefix):-len(".tar.gz")]
            expected = None
            # 当前版本以 plugins.json（信任根）为准，其余历史版本查账本
            cur = INDEX_PLUGINS.get(pid_for_dist)
            if (
                isinstance(cur, dict)
                and cur.get("version") == ver
                and isinstance(cur.get("sha256"), str)
            ):
                expected = cur["sha256"].strip().lower()
            else:
                for entry in INDEX_LOCK.get(pid_for_dist, []) or []:
                    if (
                        isinstance(entry, dict)
                        and entry.get("version") == ver
                        and isinstance(entry.get("sha256"), str)
                    ):
                        expected = entry["sha256"].strip().lower()
                        break
            if not expected:
                # 索引未记录该版本（pre-lock 历史版本）→ 不是本检查判据；
                # 但不许静默吞掉：计入汇总的「未收录跳过」计数，总数可核对。
                dist_unrecorded += 1
                continue
            try:
                with open(os.path.join(dist_dir, fn), "rb") as fh:
                    got = hashlib.sha256(fh.read()).hexdigest()
            except OSError as exc:  # noqa: BLE001 - 读不动就报出来，不静默
                warnings.append(f"dist/{fn} 读取失败，无法比对 sha: {exc}")
                continue
            if got != expected:
                dist_drift += 1
                warnings.append(
                    f"DIST_SHA_DIFF {pid_for_dist} {ver} index={expected} dist={got}"
                )
            else:
                dist_ok += 1
        # 「应有却没有」分支：索引记录的当前版本本地无 dist → 显式可见，不阻断。
        # 缺件是常态（dist/ 不入库），所以只 [SKIP] 计数，不 WARN / 不 FAIL。
        cur_entry = INDEX_PLUGINS.get(pid_for_dist)
        cur_ver = cur_entry.get("version") if isinstance(cur_entry, dict) else None
        if isinstance(cur_ver, str) and cur_ver and cur_ver not in dist_versions:
            dist_missing += 1
            print(f"[SKIP] {pid_for_dist} {cur_ver}: 本地无 dist，未比对")

    # 7) README / CONTRIBUTING 全文 dist/<id>-<ver>.tar.gz 版本 ↔ info.json.version
    #    （WARN 级，只读；见文件头第 7 条）
    #    两文档同一正则、同一口径：都手写 dist/<id>-<ver>.tar.gz，漂移必须都能看见。
    #    全文逐行扫，不只「发布产物」行——代码块示例与正文同源、同会漂移。
    #    只比 <id> == info.json.id 的引用；解析不出引用就 [SKIP] 说明原因，
    #    不拿「行内任意版本号」硬猜。
    doc_version = info.get("version") if isinstance(info, dict) else None
    if not isinstance(doc_version, str):
        print(f"[SKIP] {name}: README/CONTRIBUTING 版本比对跳过——info.json.version 不可读")
    else:
        own_pid = info.get("id") if isinstance(info.get("id"), str) else None
        for doc_name in DOC_FILES:
            doc_path = os.path.join(repo, doc_name)
            if not os.path.isfile(doc_path):
                print(f"[SKIP] {name}: {doc_name} 版本比对跳过——无 {doc_name}")
                continue
            refs = []  # (lineno, pid, ver)，保留行号用于定位
            with open(doc_path, encoding="utf-8", errors="replace") as fh:
                for lineno, ln in enumerate(fh, 1):
                    for match in DOC_VER_RE.finditer(ln):
                        refs.append((lineno, match.group("pid"), match.group("ver")))
            own_refs = [r for r in refs if own_pid and r[1] == own_pid]
            if not own_refs:
                if refs:
                    skip_reason = (
                        f"{doc_name} 有 dist 引用但无本仓 <id>={own_pid} 的产物示例"
                        f"（他插件示例不计）"
                    )
                else:
                    skip_reason = f"{doc_name} 内未找到 dist/<id>-<ver>.tar.gz 引用"
                print(f"[SKIP] {name}: {doc_name} 版本比对跳过——{skip_reason}")
                continue
            # 同一文档同一行重复引用同一版本只报一次；不同文档 / 行分别报——
            # 全部列出，不只报首个。
            seen = set()
            for lineno, _pid, doc_ver in own_refs:
                if doc_ver == doc_version:
                    continue
                key = (doc_name, lineno, doc_ver)
                if key in seen:
                    continue
                seen.add(key)
                warnings.append(
                    f"DOC_VERSION_DRIFT {own_pid} info={doc_version} "
                    f"doc={doc_ver} (file {doc_name}:{lineno})"
                )

    for item in warnings:
        n_warn += 1
        print(f"[WARN] {name}: {item}")

print("")
if not HAS_INDEX:
    print("[SKIP] 索引账本不可达（INDEX_FILE / LOCK_FILE），本地 dist sha 比对跳过")
for item in index_errors:
    print(f"[WARN] 索引账本读取失败，dist sha 比对可能不完整: {item}")
# dist 比对分账汇总：「0 warn」不再能同时表示「全部一致」与「全部没检查」。
# 一致 / 漂移 / 缺件跳过三者并列，跳过的具体 id 与版本另有 [SKIP] 行可查。
if HAS_INDEX:
    dist_summary = f"DIST 检查(按 dist 文件计): {dist_ok} 一致"
    if dist_drift:
        dist_summary += f" / {dist_drift} 漂移(WARN)"
    dist_summary += f" / {dist_missing} 缺件跳过"
    if dist_unrecorded:
        dist_summary += f" / {dist_unrecorded} 索引未收录跳过"
    print(dist_summary)
print("检查范围: 三件套 + info.json 必填 14 字段(协议 §3.1 ∪ G-17 ∪ G-20) + "
      "描述类字段四选一(WARN) + id/目录一致(G-27) + info/manifest 版本一致 + "
      "go.mod replace 跨仓拦截 + 本地 dist sha ↔ 索引记录 sha(WARN, DIST_SHA_DIFF) + "
      "README/CONTRIBUTING 全文 dist/<id>-<ver>.tar.gz 版本 ↔ info.json.version"
      "(WARN, DOC_VERSION_DRIFT, 带 file:line)")
print(f"store-check: {n_pass} pass, {n_fail} fail, {n_warn} warn")
sys.exit(1 if n_fail else 0)
PY

# ---- 安装期校验（2026-12-07 增补）----
# 为什么加这一段：2026-12-07 的端到端验证发现 service 0.2.0/0.2.1 因
# requires_root 与 root_actions 错配**从商店安装必然失败**，而当时 store-check 全绿——
# 它只检查字段存在性与版本一致性，没跑内核真实的安装期校验。
# 这里用 `kored verify-package`（内部即 registry.Parse，与安装器同一套代码路径）
# 对每个已存在的 dist 包再验一次，把「装不上」挡在发版前。
#
# 二进制来源：优先 bin/kored；没有就跳过（不为校验一个包去构建整个内核）。
# 跳过时打 [SKIP] 而非静默通过——「没检查」与「检查通过」必须可区分。
KORED_BIN="$ROOT/bin/kored"
if [ -x "$KORED_BIN" ]; then
  PKGS=()
  # 只校验**索引在用的版本**：dist/ 里还有大量历史产物（旧版本、已废弃形状），
  # 拿它们做安装期校验会把「历史考古问题」误报成「当前发版阻塞」。
  SIBLINGS="$(dirname "$ROOT")"
  INDEX_JSON="$SIBLINGS/kore-plugins/index/plugins.json"
  if [ -f "$INDEX_JSON" ]; then
    while IFS= read -r pkg; do
      [ -n "$pkg" ] && [ -f "$pkg" ] && PKGS+=("$pkg")
    done < <(python3 - "$INDEX_JSON" "$SIBLINGS" <<'PYIDX'
import json, os, sys
index, siblings = sys.argv[1], sys.argv[2]
for p in json.load(open(index, encoding="utf-8"))["plugins"]:
    print(os.path.join(siblings, f"kore-plugin-{p['id']}", "dist", f"{p['id']}-{p['version']}.tar.gz"))
PYIDX
    )
  fi
  if [ ${#PKGS[@]} -gt 0 ]; then
    echo ""
    echo "[RUN ] 安装期校验：kored verify-package（与安装器同源 registry.Parse）"
    if VERIFY_OUT=$("$KORED_BIN" verify-package "${PKGS[@]}" 2>&1); then
      N_OK=$(printf '%s\n' "$VERIFY_OUT" | grep -c '^\[ OK \]')
      echo "[ OK ] $N_OK 个本地 dist 包通过安装期校验"
    else
      printf '%s\n' "$VERIFY_OUT" | grep '^\[FAIL\]' | head -20
      echo "[FAIL] 有包未通过安装期校验（这些包装上会失败；修 info.json 后重新出包）"
      exit 1
    fi
  fi
else
  echo ""
  echo "[SKIP] 未找到 $KORED_BIN，跳过安装期校验（make build 后重跑可覆盖）"
fi
