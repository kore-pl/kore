#!/usr/bin/env bash
# G-13 第 2 项：源码中不得出现 kore-plugin- 引用（内核不得 import 插件仓库）。
#
# 扫描范围 = git 跟踪的文件：工作区的 .tmp/ 模块缓存、.verify-gocache*/ 构建缓存、
# dist 归档等不是源码，不能左右门禁（此前裸 grep 会把 .tmp 里的 SDK 旧版本副本算成违规）。
# 允许清单 scripts/repo-check-allowlist.txt 逐文件锁定命中次数：只放行已核实是
# 「测试夹具镜像插件生成文本 / 注释引用」的命中；新增文件或次数增长仍然 FAIL。
#
# 退出码：0 = 无违规；1 = 存在清单外或超次数的命中。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
ALLOW="$ROOT/scripts/repo-check-allowlist.txt"

# 1) 取扫描面：优先 git 跟踪的 *.go；无 git 时退回 find（排除缓存目录）。
FILES=""
if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  FILES="$(git ls-files -- '*.go')"
else
  FILES="$(find . -name '*.go' -not -path './.git/*' -not -path './.tmp/*' \
    -not -path './.verify-gocache*' -not -path './.gomodcache-pyext/*' \
    -not -path './web/node_modules/*' 2>/dev/null || true)"
fi
if [ -z "$FILES" ]; then
  echo "[OK] 无 kore-plugin- 源码导入（扫描面为空）"
  exit 0
fi

# 2) 收集命中（file:line:content），按文件计数。
HITS="$(printf '%s\n' "$FILES" | while IFS= read -r f; do
  [ -n "$f" ] || continue
  # 单文件 grep 不输出文件名前缀，这里显式补上，统一成 file:line:content。
  grep -n 'kore-plugin-' "$f" 2>/dev/null | sed "s|^|${f}:|" || true
done)"

if [ -z "$HITS" ]; then
  echo "[OK] 无任何 kore-plugin- 源码导入"
  exit 0
fi

# 3) 逐文件与允许清单比对次数。
ALLOWED_FOR() {
  local file="$1"
  [ -f "$ALLOW" ] || { echo 0; return; }
  awk -v f="$file" '$1==f {print $2; found=1; exit} END {if (!found) print 0}' "$ALLOW"
}

FAILED=0
for f in $(printf '%s\n' "$HITS" | cut -d: -f1 | sort -u); do
  n="$(printf '%s\n' "$HITS" | grep -c "^${f}:" || true)"
  a="$(ALLOWED_FOR "$f")"
  if [ "${n:-0}" -gt "${a:-0}" ]; then
    echo "[FAIL] ${f}: ${n} 处 kore-plugin- 引用，允许清单上限 ${a:-0}"
    printf '%s\n' "$HITS" | grep "^${f}:" | head -5 | sed 's/^/       /'
    FAILED=1
  else
    echo "[INFO] ${f}: ${n} 处，在允许清单内（上限 ${a}）"
  fi
done

if [ "$FAILED" -ne 0 ]; then
  echo "[FAIL] 源码中出现清单外的 kore-plugin- 引用（内核不得 import 插件仓库）"
  exit 1
fi
echo "[OK] kore-plugin- 引用均在允许清单内"
exit 0
