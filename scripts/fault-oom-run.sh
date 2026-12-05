#!/usr/bin/env bash
# fault-oom-run.sh —— 故障注入 cgroup OOM 用例的**唯一**真跑入口（全局串行 + 文件锁）
#
# 背景（实测）：每个 cgroup OOM 用例都会**故意**让内核 OOM killer 杀掉 32 MiB scope 里
# 的替身进程——这是判据本身要求的物理事实，不是缺陷、不能消除。真正的问题在副作用：
#   1. 并发跑多仓时，多个 32 MiB scope 叠加，回收窗口内的取证进程（cat/sh/替身）
#      会被二次 OOM 杀掉，单轮 OOM 次数被放大；
#   2. OOM 后 transient scope 进 failed 记账（--collect 只回收 cgroup，不清 failed），
#      跑完一轮就堆一批 failed scope；
#   3. 没有统一的「本轮产生了多少 OOM」观测量，噪音只能靠肉眼看 journalctl。
#
# **并发失控（2026-12-02 复盘的真因）**：单轮已降到 23 次，但多张卡各自直接跑
# `go test ./tests/fault/...`（绕过本入口），叠加后仍持续 OOM（实测近 20 分钟 50 次，
# 全部落在 kore-test-echo-cg / kore-test-dns-cg / kore-test-ssh-guard-cgroup-real
# 三个 scope 前缀，节奏约 47 秒一轮、每轮 2 次）。所以本脚本加 **flock 全局串行锁**：
# 同一时刻只允许一个 fault 真跑，后到者阻塞等待——这是约束，不是建议。
#
# 本脚本做四件事，全部是基础设施收尾，不碰任何故障断言：
#   - 串行执行（flock 全局锁，一次只跑一个仓，杜绝 scope 叠加导致的二次击杀）；
#   - 每仓跑完立即 reset-failed，跑完不留账；
#   - 每仓打印 journalctl 内核 OOM 增量，给出「每仓每次 ≈ N 次」的实测口径；
#   - 入口打印「预计 OOM 次数 = 参与仓数 × 1~2」，让使用者先有预期再开跑。
#
# 判据不变：KORE_REAL_FAULT=1 照常真跑，用例的 skip/FAIL 语义、断言强度、
# 「内核必须真的 OOM」这条物理判据全部原样保留。本脚本不 skip、不放宽、不删用例。
#
# 用法：
#   ./fault-oom-run.sh                            # 串行跑全部含 cgroup OOM 用例的仓
#   ./fault-oom-run.sh --repo=kore-plugin-echo    # 只跑某仓（改谁跑谁，推荐）
#   ./fault-oom-run.sh --repo=echo --repo=dns     # 可重复；短 id 自动补 kore-plugin- 前缀
#   ./fault-oom-run.sh redis logs                 # 位置参数同样支持
#   ./fault-oom-run.sh --list                     # 列出会被跑的仓（不占锁）
#   ./fault-oom-run.sh --dry-run                  # 只打印将执行的命令（不占锁、不产生 OOM）
#   ./fault-oom-run.sh --all-tests                # 跑整包 ./tests/fault/...（默认只跑 OOM 用例）
#
# **什么时候才该跑真跑（硬规则，见 AGENTS.md §4 与 .agents/QUALITY-GATES.md §8）**：
#   只有本次改动触及 `tests/fault/**` 或故障分类代码（classify / FaultKind / 故障注入实现）
#   才需要真跑。**未改 fault 代码的卡不需要跑真跑**——默认 `go test`（不带 KORE_REAL_FAULT）
#   的 skip 路径足够，且不产生任何 OOM。
#
# 环境变量：
#   KORE_REAL_FAULT=1    必须显式设置（默认脚本会替你设，但可用 =0 覆盖成不真跑）
#   GOCACHE / GOTMPDIR   透传给 go test（验收要求用 /tmp/gocache-oomsg、/tmp/gotmp-oomsg）
#   KORE_FAULT_OOM_LOCK  覆盖锁文件路径（默认 /tmp/kore-fault-oom.lock，联调用）
#
# 安全约束：
#   - 不 kill 任何进程（用例自己的 t.Cleanup 负责）；
#   - 不改任何 *_test.go；
#   - reset-failed 只在每仓跑完后对本轮新产生的 failed scope 执行，不动历史单元；
#   - 不碰主实例（/opt/kore）与用户其它 systemd 单元。

set -uo pipefail

LOCK_FILE=${KORE_FAULT_OOM_LOCK:-/tmp/kore-fault-oom.lock}
OWNER_FILE="$LOCK_FILE.owner"
LOCK_FD=9

RUN_ALL_TESTS=0
DRY_RUN=0
LIST_ONLY=0
TARGETS=()
REPO_FILTER=()

usage() {
  awk 'NR > 1 { if ($0 !~ /^#/) exit; sub(/^# ?/, ""); print }' "$0"
}

while [ $# -gt 0 ]; do
  case "$1" in
    --all-tests) RUN_ALL_TESTS=1 ;;
    --dry-run)   DRY_RUN=1 ;;
    --list)      LIST_ONLY=1 ;;
    --repo=*)    REPO_FILTER+=("${1#--repo=}") ;;
    --repo)
      [ $# -ge 2 ] || { echo "--repo 需要一个仓库 id" >&2; exit 2; }
      REPO_FILTER+=("$2"); shift ;;
    -h|--help)   usage; exit 0 ;;
    -*)          echo "unknown arg: $1" >&2; usage >&2; exit 2 ;;
    *)           TARGETS+=("$1") ;;
  esac
  shift
done

# 工作区根：脚本位于 <root>/kore/scripts/，仓都在 <root>/ 下平铺。
SCRIPT_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
ROOT_DIR=$(cd -- "$SCRIPT_DIR/../.." && pwd)

# 统一观测口径：内核 memcg OOM 击杀行。只认 "Memory cgroup out of memory"，
# 不用宽泛的 "oom"（会把 oom_score_adj、oom_reaper 等无关行算进来，实测差 4 倍）。
OOM_PATTERN='Memory cgroup out of memory'

oom_count() {
  journalctl -k --no-pager 2>/dev/null | grep -c -- "$OOM_PATTERN" || true
}

# 只跑真会触发内核 OOM 的用例：名字里带 OOM 的 Test 函数。
# 用 `go test -list` 动态取，不在脚本里硬编码函数名（仓库演进时不漂移）。
oom_tests_for() {
  local dir=$1
  ( cd "$dir" && go test -list '.*' ./tests/fault/ 2>/dev/null \
      | grep -E '^Test.*(OOM|Oom|Cgroup|CGroup)' | paste -sd'|' - ) || true
}

has_fault_dir() {
  [ -d "$1/tests/fault" ]
}

discover_repos() {
  local d
  for d in "$ROOT_DIR"/kore-plugin-*/; do
    d=${d%/}
    has_fault_dir "$d" || continue
    # 只有真跑 systemd scope 的仓才进列表：抓 MemoryMax 字样即可判定。
    grep -rqs 'MemoryMax' "$d/tests/fault/" || continue
    basename "$d"
  done
}

# 归一化仓库 id：接受 `echo` / `kore-plugin-echo` 两种写法。
normalize_repo() {
  case "$1" in
    kore-plugin-*) printf '%s' "$1" ;;
    *)             printf 'kore-plugin-%s' "$1" ;;
  esac
}

ALL_REPOS=()
mapfile -t ALL_REPOS < <(discover_repos)

if [ ${#ALL_REPOS[@]} -eq 0 ]; then
  echo "[FAIL] 没找到任何含 cgroup 故障用例的仓（在 $ROOT_DIR 下）" >&2
  exit 1
fi

# --repo 过滤与校验：写错仓名时直接报错并列出可用仓，不静默跑全量。
if [ ${#REPO_FILTER[@]} -gt 0 ]; then
  for raw in "${REPO_FILTER[@]}"; do
    want=$(normalize_repo "$raw")
    hit=""
    for r in "${ALL_REPOS[@]}"; do
      [ "$r" = "$want" ] && hit=$r
    done
    if [ -z "$hit" ]; then
      echo "[FAIL] --repo=$raw 不是含 cgroup 故障用例的仓。可用仓：" >&2
      printf '  %s\n' "${ALL_REPOS[@]}" >&2
      exit 2
    fi
    TARGETS+=("$hit")
  done
fi

if [ ${#TARGETS[@]} -eq 0 ]; then
  mapfile -t TARGETS < <(printf '%s\n' "${ALL_REPOS[@]}")
fi

if [ "$LIST_ONLY" -eq 1 ]; then
  printf '%s\n' "${TARGETS[@]}"
  exit 0
fi

export KORE_REAL_FAULT=${KORE_REAL_FAULT:-1}

# ---------------------------------------------------------------- 全局串行锁
# dry-run 不产生 OOM，不占锁（否则一个 dry-run 能卡在别人 10 分钟的真跑后面）。
lock_holder() {
  head -c 300 "$OWNER_FILE" 2>/dev/null | tr '\n' ' ' || true
}

lock_acquire() {
  local holder
  exec 9>>"$LOCK_FILE" || { echo "[FAIL] 打不开锁文件 $LOCK_FILE" >&2; exit 2; }
  if ! flock -n 9; then
    holder=$(lock_holder)
    echo "[WAIT] 已有 fault 真跑在跑，等待中……（锁 $LOCK_FILE${holder:+；持有者：$holder}）"
    # 阻塞直到持有者释放：这是串行化的本体，不可跳过、不可降级为「警告后继续」。
    flock 9
    echo "[WAIT] 前一轮已结束，本轮 $(date '+%H:%M:%S') 获得执行权，开始真跑"
  fi
  printf 'pid=%s start=%s cmd=%s\n' "$$" "$(date '+%F %T')" "$0 $*" >"$OWNER_FILE"
  trap 'rm -f "$OWNER_FILE"' EXIT
}

echo "=== fault cgroup OOM 串行执行 ==="
echo "工作区根      : $ROOT_DIR"
echo "KORE_REAL_FAULT: $KORE_REAL_FAULT"
echo "模式          : $([ "$RUN_ALL_TESTS" -eq 1 ] && echo '整包 tests/fault' || echo '仅 OOM 用例')"
echo "仓数          : ${#TARGETS[@]}"
# 预期管理：真跑的代价是内核真的 OOM，先给数再开跑。
echo "预计 OOM 次数 : ${#TARGETS[@]} 仓 × 1~2 = $((${#TARGETS[@]}))~$((${#TARGETS[@]} * 2)) 次（内核 memcg 击杀，判据要求的物理事实）"
echo "串行锁        : $LOCK_FILE（同一时刻只允许一个 fault 真跑，后到者阻塞等待）"
if [ "$DRY_RUN" -eq 1 ]; then
  echo "锁            : dry-run 不占锁、不产生 OOM"
fi
echo ""

[ "$DRY_RUN" -eq 1 ] || lock_acquire "$@"

total_before=$(oom_count)
declare -a ROWS=()
fail_count=0

for repo in "${TARGETS[@]}"; do
  dir="$ROOT_DIR/$repo"
  if ! has_fault_dir "$dir"; then
    echo "[SKIP] $repo：无 tests/fault 目录"
    continue
  fi

  if [ "$RUN_ALL_TESTS" -eq 1 ]; then
    run_args=(./tests/fault/)
    filter_desc="整包"
  else
    filter=$(oom_tests_for "$dir")
    if [ -z "$filter" ]; then
      echo "[SKIP] $repo：tests/fault 下没有名字含 OOM 的用例"
      continue
    fi
    run_args=(-run "^($filter)\$" ./tests/fault/)
    filter_desc="$filter"
  fi

  cmd=(go test -count=1 "${run_args[@]}")
  echo "── $repo"
  echo "   过滤: $filter_desc"

  if [ "$DRY_RUN" -eq 1 ]; then
    printf '   [dry-run] (cd %s && KORE_REAL_FAULT=%s %q ' "$dir" "$KORE_REAL_FAULT" "${cmd[0]}"
    printf '%q ' "${cmd[@]:1}"
    printf ')\n\n'
    continue
  fi

  before=$(oom_count)
  # 9>&- ：不把锁 fd 泄漏给 go test 及其子进程，避免测试残留进程替我「占锁」。
  ( cd "$dir" && "${cmd[@]}" ) 9>&- >"/tmp/fault-oom-$repo.log" 2>&1
  exit_code=$?
  after=$(oom_count)
  delta=$((after - before))

  # 每仓跑完立即收尾：只对本轮新产生的 failed scope 做 reset-failed。
  # reset-failed 不带单元名会清掉用户全部 failed 记账（含别人的），所以先枚举再精确清。
  if command -v systemctl >/dev/null 2>&1; then
    mapfile -t new_failed < <(systemctl --user list-units --failed --all --plain --no-legend 2>/dev/null \
      | awk '{print $1}' | grep -E '\.scope$' || true)
    for unit in "${new_failed[@]}"; do
      systemctl --user reset-failed "$unit" >/dev/null 2>&1 || true
    done
    cleaned=${#new_failed[@]}
  else
    cleaned=0
  fi

  if [ "$exit_code" -eq 0 ]; then
    status="PASS"
  else
    status="FAIL(exit=$exit_code)"
    fail_count=$((fail_count + 1))
  fi

  printf '   %-14s OOM增量=%-3s reset-failed=%-3s 日志=/tmp/fault-oom-%s.log\n' \
    "$status" "$delta" "$cleaned" "$repo"
  ROWS+=("$repo|$delta|$status|$cleaned")
  echo ""
done

if [ "$DRY_RUN" -eq 1 ]; then
  echo "[dry-run] 未执行，未产生任何 OOM"
  exit 0
fi

total_after=$(oom_count)
total_delta=$((total_after - total_before))

echo "=== 汇总：每仓每次 OOM 实测表 ==="
printf '%-30s %-10s %-16s %s\n' '仓' 'OOM 增量' '状态' 'reset-failed'
for row in "${ROWS[@]}"; do
  IFS='|' read -r r_repo r_delta r_status r_cleaned <<<"$row"
  printf '%-30s %-10s %-16s %s\n' "$r_repo" "$r_delta" "$r_status" "$r_cleaned"
done
echo ""
echo "本轮内核 OOM 总增量: $total_delta（预估上限 $((${#TARGETS[@]} * 2))）"
echo "失败仓数          : $fail_count / ${#ROWS[@]}"

# 残余 failed scope 兜底核对：跑完不应再有本前缀的 failed 记账。
if command -v systemctl >/dev/null 2>&1; then
  residual=$(systemctl --user list-units --failed --all --plain --no-legend 2>/dev/null | grep -c '\.scope$' || true)
  echo "残余 failed scope : $residual"
fi

[ "$fail_count" -eq 0 ] || exit 1
exit 0
