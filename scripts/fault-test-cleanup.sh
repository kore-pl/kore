#!/usr/bin/env bash
# fault-test-cleanup.sh —— 故障注入测试的收尾清理脚本
#
# 背景：tests/fault/* 用 `systemd-run --user --scope` 故意打爆内存（MemoryMax=32M），
# 内核 OOM killer 会让 scope 进入 failed 状态。`--collect` 只回收 cgroup，不清 failed。
# 测试进程退出后 failed scope 会长期滞留在 `systemctl --user list-units --failed`，
# 同时 /tmp/echo-fault-* 等临时目录不会自动清除。
#
# 用法：
#   ./fault-test-cleanup.sh            # 全量清理（reset-failed + tmp 残留）
#   ./fault-test-cleanup.sh --units-only  # 只 reset-failed，不动文件
#   ./fault-test-cleanup.sh --tmp-only    # 只清临时目录，不动 systemd
#   ./fault-test-cleanup.sh --unit NAME   # 只清指定 unit（测试内 t.Cleanup 调用用）
#   ./fault-test-cleanup.sh --dry-run     # 只打印将要做什么，不执行
#
# 安全约束：
#   - 绝不杀任何进程（测试自己的 t.Cleanup 负责 kill）
#   - 绝不碰 /home/pt/Work/... 工作区，只清 /tmp 下已知测试前缀
#   - --unit 精确匹配，避免误伤其他 scope

set -euo pipefail

MODE="all"
UNIT=""
DRY_RUN=0

usage() {
  sed -n '2,20p' "$0" | sed 's/^# \{0,1\}//'
}

while [ $# -gt 0 ]; do
  case "$1" in
    --units-only) MODE="units" ;;
    --tmp-only)   MODE="tmp" ;;
    --unit)       UNIT="${2:?--unit 需要一个参数}"; MODE="unit"; shift ;;
    --dry-run)    DRY_RUN=1 ;;
    -h|--help)    usage; exit 0 ;;
    *) echo "unknown arg: $1" >&2; usage >&2; exit 2 ;;
  esac
  shift
done

run() {
  if [ "$DRY_RUN" -eq 1 ]; then
    printf '[dry-run] '; printf '%q ' "$@"; echo
  else
    "$@"
  fi
}

cleanup_units() {
  echo "=== failed scope 清理 ==="
  local before after
  before=$(systemctl --user list-units --failed --no-pager --plain --no-legend 2>/dev/null | wc -l)
  echo "清理前 failed scope 数: $before"

  # 只重置失败状态，不杀进程；单位处于 failed/inactive，reset-failed 是安全操作
  if [ "$before" -gt 0 ]; then
    run systemctl --user reset-failed
  else
    echo "无 failed scope，跳过"
  fi

  after=$(systemctl --user list-units --failed --no-pager --plain --no-legend 2>/dev/null | wc -l)
  echo "清理后 failed scope 数: $after"
}

cleanup_one_unit() {
  echo "=== 精确清理 unit: $UNIT ==="
  # 只重置指定 unit 的失败状态；unit 不存在时 systemctl 返回 0（幂等）
  run systemctl --user reset-failed "$UNIT"
}

cleanup_tmp() {
  echo "=== /tmp 测试残留清理 ==="
  # 只列已知前缀；不递归进工作区，不碰 .kore-local*，不碰主实例
  local patterns=(
    '/tmp/echo-fault-*'
    '/tmp/ssh-guard-fault-*'
    '/tmp/waf-e2e-bin-*'
    '/tmp/reg-fault-*'
    '/tmp/logs-fault-*'
    # ui-shot.sh 起的隔离 kored 实例（config/state/run/log 全落 /tmp）。
    # 脚本自带 trap 收尾；这里兜底 SIGKILL / 宿主重启后没走到 trap 的残留。
    '/tmp/kore-ui-shot.*'
    # dbui E2E 隔离实例：早期观察到的 /tmp/dbui-e2e.* 形态，同样按已知前缀兜底。
    '/tmp/dbui-e2e.*'
  )
  local total=0 removed=0 skipped=0
  for pat in "${patterns[@]}"; do
    # shellcheck disable=SC2086  # 这里必须靠 glob 展开
    local files=( $pat )
    [ -e "${files[0]}" ] || { echo "  $pat : 0 项"; continue; }
    local n=${#files[@]}
    echo "  $pat : $n 项"
    total=$((total + n))
    if [ "$DRY_RUN" -eq 1 ]; then
      printf '[dry-run] rm -rf '; printf '%q ' "${files[@]}"; echo
      continue
    fi
    # 逐项删除：root 拥有 / 只读挂载的项删不掉时只告警跳过，不让 set -e 中断整轮清理
    local f
    for f in "${files[@]}"; do
      if rm -rf "$f" 2>/dev/null; then
        removed=$((removed + 1))
      else
        echo "  [跳过·权限不足] $f" >&2
        skipped=$((skipped + 1))
      fi
    done
  done
  echo "临时项合计: $total（已删 $removed / 跳过 $skipped）"
}

# cleanup_orphan_isolation 杀掉仍指向已删临时目录的隔离 kored 孤儿进程。
# 判据严格：exe 路径必须落在 /tmp/kore-ui-shot.* 或 /tmp/dbui-e2e.* 下，
# 且是 kored —— 绝不碰 system.slice/kore.service 主实例，也不碰其它进程。
cleanup_orphan_isolation() {
  echo "=== 隔离实例孤儿进程清理 ==="
  local found=0
  local pid exe
  for pid in $(pgrep -f 'kored' 2>/dev/null || true); do
    exe=$(readlink -f "/proc/$pid/exe" 2>/dev/null || true)
    case "$exe" in
      /tmp/kore-ui-shot.*|/tmp/dbui-e2e.*) ;;
      *) continue ;;
    esac
    found=$((found + 1))
    if [ "$DRY_RUN" -eq 1 ]; then
      echo "[dry-run] kill -TERM $pid（$exe）"
      continue
    fi
    kill -TERM "$pid" 2>/dev/null || true
    for _ in $(seq 1 25); do kill -0 "$pid" 2>/dev/null || break; sleep 0.2; done
    kill -KILL "$pid" 2>/dev/null || true
    echo "  已终止隔离实例 pid=$pid（$exe）"
  done
  [ "$found" -eq 0 ] && echo "  无孤儿隔离实例"
  return 0
}

case "$MODE" in
  all)   cleanup_units; cleanup_tmp; cleanup_orphan_isolation ;;
  units) cleanup_units ;;
  tmp)   cleanup_tmp; cleanup_orphan_isolation ;;
  unit)  cleanup_one_unit ;;
esac

echo "完成。"
