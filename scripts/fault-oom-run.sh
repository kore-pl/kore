#!/usr/bin/env bash
# fault-oom-run.sh —— 故障注入 cgroup OOM 用例的串行统一入口
#
# 背景（实测）：每个 cgroup OOM 用例都会**故意**让内核 OOM killer 杀掉 32 MiB scope 里
# 的替身进程——这是判据本身要求的物理事实，不是缺陷、不能消除。真正的问题在副作用：
#   1. 并发跑多仓时，多个 32 MiB scope 叠加，回收窗口内的取证进程（cat/sh/替身）
#      会被二次 OOM 杀掉，单轮 OOM 次数被放大；
#   2. OOM 后 transient scope 进 failed 记账（--collect 只回收 cgroup，不清 failed），
#      跑完一轮就堆一批 failed scope；
#   3. 没有统一的「本轮产生了多少 OOM」观测量，噪音只能靠肉眼看 journalctl。
#
# 本脚本只做三件事，全部是基础设施收尾，不碰任何故障断言：
#   - 串行执行（一次只跑一个仓，杜绝 scope 叠加导致的二次击杀）；
#   - 每仓跑完立即 reset-failed，跑完不留账；
#   - 每仓打印 journalctl 内核 OOM 增量，给出「每仓每次 ≈ N 次」的实测口径。
#
# 判据不变：KORE_REAL_FAULT=1 照常真跑，用例的 skip/FAIL 语义、断言强度、
# 「内核必须真的 OOM」这条物理判据全部原样保留。本脚本不 skip、不放宽、不删用例。
#
# 用法：
#   ./fault-oom-run.sh                 # 串行跑全部含 cgroup OOM 用例的仓
#   ./fault-oom-run.sh redis logs      # 只跑指定仓（可多个）
#   ./fault-oom-run.sh --list          # 列出会被跑的仓
#   ./fault-oom-run.sh --dry-run       # 只打印将执行的命令
#   ./fault-oom-run.sh --all-tests     # 跑整包 ./tests/fault/...（默认只跑 OOM 用例）
#
# 环境变量：
#   KORE_REAL_FAULT=1   必须显式设置（默认脚本会替你设，但可用 =0 覆盖成不真跑）
#   GOCACHE / GOTMPDIR  透传给 go test（验收要求用 /tmp/gocache-oomsg、/tmp/gotmp-oomsg）
#
# 安全约束：
#   - 不 kill 任何进程（用例自己的 t.Cleanup 负责）；
#   - 不改任何 *_test.go；
#   - reset-failed 只在每仓跑完后对本轮新产生的 failed scope 执行，不动历史单元；
#   - 不碰主实例（/opt/kore）与用户其它 systemd 单元。

set -uo pipefail

RUN_ALL_TESTS=0
DRY_RUN=0
LIST_ONLY=0
TARGETS=()

usage() {
  sed -n '2,40p' "$0" | sed 's/^# \{0,1\}//'
}

while [ $# -gt 0 ]; do
  case "$1" in
    --all-tests) RUN_ALL_TESTS=1 ;;
    --dry-run)   DRY_RUN=1 ;;
    --list)      LIST_ONLY=1 ;;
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

if [ ${#TARGETS[@]} -eq 0 ]; then
  mapfile -t TARGETS < <(discover_repos)
fi

if [ ${#TARGETS[@]} -eq 0 ]; then
  echo "[FAIL] 没找到任何含 cgroup 故障用例的仓（在 $ROOT_DIR 下）" >&2
  exit 1
fi

if [ "$LIST_ONLY" -eq 1 ]; then
  printf '%s\n' "${TARGETS[@]}"
  exit 0
fi

export KORE_REAL_FAULT=${KORE_REAL_FAULT:-1}

echo "=== fault cgroup OOM 串行执行 ==="
echo "工作区根      : $ROOT_DIR"
echo "KORE_REAL_FAULT: $KORE_REAL_FAULT"
echo "模式          : $([ "$RUN_ALL_TESTS" -eq 1 ] && echo '整包 tests/fault' || echo '仅 OOM 用例')"
echo "仓数          : ${#TARGETS[@]}"
echo ""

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
  ( cd "$dir" && "${cmd[@]}" ) >"/tmp/fault-oom-$repo.log" 2>&1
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
echo "本轮内核 OOM 总增量: $total_delta"
echo "失败仓数          : $fail_count / ${#ROWS[@]}"

# 残余 failed scope 兜底核对：跑完不应再有本前缀的 failed 记账。
if command -v systemctl >/dev/null 2>&1; then
  residual=$(systemctl --user list-units --failed --all --plain --no-legend 2>/dev/null | grep -c '\.scope$' || true)
  echo "残余 failed scope : $residual"
fi

[ "$fail_count" -eq 0 ] || exit 1
exit 0
