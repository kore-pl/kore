#!/usr/bin/env bash
# kore 前端首屏门禁（G-03 / R4；ADR-0080 阶段1 口径：SolidJS + Vite + pnpm）
# 用法: bash scripts/frontend-check.sh
# 退出码: 三件套缺失 / index.html 引用不自洽 / 首屏 gzip 超 300 KiB /
#         产物含 *.map/.vite/全量字体 → 1；否则 0
#        （「体积漂移告警」只打印 [WARN]、列出逐文件增量，不改退出码）
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

DIST="web/dist"
BUDGET=307200  # 300 KiB，来自 FRONTEND.md §7 / G-03

if [ ! -d "$DIST" ]; then
  printf '[FAIL] 产物目录不存在: %s（先跑 make web-build / make frontend）\n' "$DIST"
  exit 1
fi

# 首屏 = Vite 三件套，也是 web/embed.go 的 //go:embed 精确路径——没有第四件。
# vite.config.ts 关闭了 hash 命名并把 assetsDir 设为 ''，所以产物平铺在 dist/ 根下。
FILES=("$DIST/index.html" "$DIST/index.js" "$DIST/index.css")
for f in "${FILES[@]}"; do
  if [ ! -f "$f" ]; then
    printf '[FAIL] 首屏文件缺失: %s（先跑 make web-build）\n' "$f"
    exit 1
  fi
done

# R4：dist 不得含 source map / .vite 中间产物 / 全量字体
JUNK=$(find "$DIST" -type f \( -name '*.map' -o -path '*/.vite/*' -o -name '*.woff' -o -name '*.woff2' -o -name '*.ttf' -o -name '*.otf' \) 2>/dev/null | sort || true)
if [ -n "$JUNK" ]; then
  printf '[FAIL] dist 含禁止产物（*.map / .vite / 全量字体）:\n'
  printf '%s\n' "$JUNK" | sed 's/^/       /'
  exit 1
fi
printf '[OK] dist 无 source map / .vite / 全量字体\n'

# index.html 引用自洽：静态路由只有 GET / 与 GET /assets/{file}（server.go 把 /assets/<name>
# 映射到 dist/<name>），引用名一旦漂移（例如 Vite 重新开启 hash 命名），页面 404 而门禁看不出来。
REFS=$(grep -oE '/assets/[A-Za-z0-9._-]+' "$DIST/index.html" | sort -u || true)
if [ -z "$REFS" ]; then
  printf '[FAIL] %s/index.html 未引用任何 /assets/ 资源\n' "$DIST"
  exit 1
fi
while IFS= read -r ref; do
  [ -n "$ref" ] || continue
  name=${ref#/assets/}
  if [ ! -f "$DIST/$name" ]; then
    printf '[FAIL] index.html 引用 %s，但 %s/%s 不存在\n' "$ref" "$DIST" "$name"
    exit 1
  fi
done <<< "$REFS"
# 入口名是 embed 契约（web/embed.go 固定 index.js / index.css），单独断言。
for ref in /assets/index.js /assets/index.css; do
  if ! grep -q -- "$ref" "$DIST/index.html"; then
    printf '[FAIL] index.html 缺少入口引用 %s（vite.config.ts 的固定产物名被改动？）\n' "$ref"
    exit 1
  fi
done
printf '[OK] index.html 引用自洽: %s\n' "$(printf '%s' "$REFS" | tr '\n' ' ')"

TOTAL=0
for f in "${FILES[@]}"; do
  bytes=$(gzip -9 -c "$f" | wc -c)
  printf '[INFO] %-24s gzip -9: %6d 字节\n' "${f#$DIST/}" "$bytes"
  TOTAL=$((TOTAL + bytes))
done

printf '[INFO] 首屏合计（gzip -9）: %d 字节 / 预算 %d 字节（300 KiB）\n' "$TOTAL" "$BUDGET"
if [ "$TOTAL" -gt "$BUDGET" ]; then
  printf '[FAIL] 首屏超预算 %d 字节（G-03 红线）\n' "$((TOTAL - BUDGET))"
  exit 1
fi
printf '[OK] 首屏体积达标：%d 字节 ≤ %d 字节，余量 %d 字节\n' "$TOTAL" "$BUDGET" "$((BUDGET - TOTAL))"

# ---- 体积漂移告警（WARN，不阻断；本条不是 G-03 红线）---------------------------
# G-03 只判 300 KiB 红线，红线以下的增长此前无人看守（旧架构曾有一条「文案改名」提交
# 把他人 728 行概览实现带进首屏、期间零报警）。这里保留同一条非阻断告警，让漂移在
# review 里可见。
#
# 基线语义：一份「已评审、来源写清」的首屏快照。当前基线 = 2026-12-23
# 45 个视图全部迁移完成后的 VM 集成构建实测值（ADR-0080 阶段1，独立 verifier
# integration-build2 在 Ubuntu 24.04 VM 内构建），逐文件 gzip -9：
#   index.html 259 B · index.js 52280 B · index.css 17001 B = 合计 69540 B
# 相对上一快照（2026-12-20 三视图骨架 34105 B）的增长来自视图迁移（共享壳层与
# 大量视图进入入口 bundle）；2026-12-23 英文表改为按需加载（独立 chunk）后入口
# 再降 25106 B。距 G-03 红线 307200 B 仍有约 77% 余量；后续若继续拆小入口，
# 属性能优化卡，届时再更新本快照。
# 来源命令：for f in web/dist/index.html web/dist/index.js web/dist/index.css; do
#             gzip -9 -c "$f" | wc -c; done
# 合法增长落地时，同轮把下面三个数字更新为新快照并在提交说明里写明来源；
# 不更新就会每次跑都 WARN——这正是设计意图：首屏变大必须有人签字，不能靠余量悄悄吃掉。
# 触发条件：合计 > 基线 +5%（当前 73017 B）。
declare -A BASE_FILES=(
  [index.html]=259 [index.js]=52280 [index.css]=17001
)
BASE_TOTAL=0
for f in "${FILES[@]}"; do
  BASE_TOTAL=$((BASE_TOTAL + ${BASE_FILES[${f#"$DIST"/}]:-0}))
done
BASE_LIMIT=$((BASE_TOTAL * 105 / 100))
if [ "$TOTAL" -gt "$BASE_LIMIT" ]; then
  printf '[WARN] 首屏体积漂移：%d 字节 > 基线+5%%（%d，基线 %d）\n' "$TOTAL" "$BASE_LIMIT" "$BASE_TOTAL"
  printf '[WARN]   %-18s %8s %8s %8s %7s\n' 文件 当前 基线 增量 占比
  for f in "${FILES[@]}"; do
    name=${f#"$DIST"/}
    cur=$(gzip -9 -c "$f" | wc -c)
    base=${BASE_FILES[$name]:-0}
    printf '[WARN]   %-18s %8d %8d %+8d %6d%%\n' "$name" "$cur" "$base" "$((cur - base))" "$((cur * 100 / TOTAL))"
  done
  printf '[WARN] 处理口径：增长若是已评审的首屏必需功能 → 同轮更新脚本里的 BASE_FILES 快照并写来源；\n'
  printf '[WARN]           若是「本该懒加载却被塞进首屏」→ 拆成按需 chunk 后再跑本条复核。\n'
else
  printf '[OK] 首屏体积无漂移告警：%d 字节 ≤ 基线+5%%（%d）\n' "$TOTAL" "$BASE_LIMIT"
fi

# ---- 过渡期语法门禁（阶段1迁移中）----------------------------------------------
# 旧原生 JS（web/*.js + web/i18n/*.js）在 ADR-0080 阶段1结束前仍保留在树里，但已不进
# dist、不被 embed。保留 node --check 只防迁移期把旧源文件改坏；阶段1完成后旧文件删除，
# 本段自然变成 0 个文件（届时可连同旧文件一起删除）。
if command -v node >/dev/null 2>&1; then
  SYNTAX_FAIL=""
  for f in web/*.js web/i18n/*.js; do
    [ -f "$f" ] || continue
    if ! node --check "$f" >/dev/null 2>&1; then
      SYNTAX_FAIL="${SYNTAX_FAIL}${f}"$'\n'
    fi
  done
  if [ -n "$SYNTAX_FAIL" ]; then
    printf '[FAIL] JavaScript 语法检查未通过（node --check）：\n'
    printf '%s' "$SYNTAX_FAIL" | sed 's/^/       /'
    exit 1
  fi
  N_JS=$(ls web/*.js web/i18n/*.js 2>/dev/null | wc -l)
  printf '[OK] JavaScript 语法检查通过（%s 个旧文件，过渡期）\n' "$N_JS"
else
  printf '[WARN] 未找到 node，跳过旧 JavaScript 语法检查\n'
fi

# i18n 增量（ADR-0021 的 3 KiB 独立预算）不再单列：SolidJS 单文件 bundle 把语言包编进
# index.js，没有独立的 i18n.js / i18n-zh-CN.js 可计量；语言骨架体积随首屏总预算一并受控。
exit 0
