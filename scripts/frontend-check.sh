#!/usr/bin/env bash
# kore 前端首屏门禁（M2-D / G-03 / R4）
# 用法: bash scripts/frontend-check.sh
# 退出码: 首屏 gzip 超 300 KiB 或产物含 *.map/.vite/全量字体 → 1；否则 0
#        （「体积漂移告警」只打印 [WARN]、列出逐文件增量，不改退出码）
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

DIST="web/dist"
BUDGET=307200  # 300 KiB，来自 FRONTEND.md §7 / G-03

if [ ! -d "$DIST" ]; then
  printf '[FAIL] 产物目录不存在: %s\n' "$DIST"
  exit 1
fi

# R4：dist 不得含 source map / .vite 中间产物 / 全量字体
JUNK=$(find "$DIST" -type f \( -name '*.map' -o -path '*/.vite/*' -o -name '*.woff' -o -name '*.woff2' -o -name '*.ttf' -o -name '*.otf' \) 2>/dev/null | sort || true)
if [ -n "$JUNK" ]; then
  printf '[FAIL] dist 含禁止产物（*.map / .vite / 全量字体）:\n'
  printf '%s\n' "$JUNK" | sed 's/^/       /'
  exit 1
fi
printf '[OK] dist 无 source map / .vite / 全量字体\n'

# 语法门禁：66 个 web/*.js + i18n 包必须能过 node --check。
# 为什么放在这里：`make frontend` 是 G-03 第 10 段的入口，改前端必跑；没有这道检查时
# 语法错误只会在用户打开页面时才暴露（2026-12-07 核查确认此前零语法门禁）。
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
  printf '[OK] JavaScript 语法检查通过（%s 个文件）\n' "$N_JS"
else
  printf '[WARN] 未找到 node，跳过 JavaScript 语法检查\n'
fi

# 首屏六件套：index.html + style.css + app.js + shell.js + i18n.js + i18n-zh-CN.js，
# 按 gzip -9 合计。shell.js 是布局壳（侧栏导航 + 视图路由），i18n.js 与中文文案表
# 是导航首屏渲染的输入，三者与 app.js 同批同步加载，故一并计入首屏；
# store.js / monitor.js / settings.js 等视图模块按需注入（web/app.js 的 ensureModule），
# 不计首屏——首屏体积不随视图数增长（FRONTEND §7：d(首屏)/d(视图数)=0）。
FILES=("$DIST/index.html" "$DIST/style.css" "$DIST/app.js" "$DIST/shell.js" "$DIST/i18n.js" "$DIST/i18n-zh-CN.js")
for f in "${FILES[@]}"; do
  if [ ! -f "$f" ]; then
    printf '[FAIL] 首屏文件缺失: %s\n' "$f"
    exit 1
  fi
done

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
# G-03 只判 300 KiB 红线，红线以下的增长此前无人看守：e86b97c 一条「文案改名」提交
# 把他人 728 行概览实现带进首屏（app.js gzip 39163→49329，+10166 B），期间零报警，
# 到 533d938 才被撤回。故这里加一条非阻断告警，让漂移在 review 里可见。
#
# 基线语义：一份「已评审、来源写清」的首屏快照。当前 = 2026-12-01 task-112 死代码清理后的
# 快照（合计 84974 B）。相对 2026-11-25 快照（83182 B）的差额逐项有来源，无未签字的漂移：
#   · app.js 38003→37648：task-112 / [agent:firstscreen-90k] 删除 P1「KPI 下沉」后遗留的
#     死函数与死 CSS（paintOvMetrics / paintOvStatus / buildOvSysDetails / ovTrend / ovNetCard /
#     ovCountRow / ovBar / ovMetricCard / ovSeries / ovPushSample / paintOvAlerts），并停掉
#     首屏对 site.list / discover.services 的空请求；清理前实测 43766 B，清理后 37648 B；
#   · shell.js 19015→20268：dccecd7（agent:ui-p0）顶栏收敛与 tab 推荐提示、482b3eb（agent:ui-p1）
#     的 HUB_DEFS / sectionView / LEGACY_SUB 分区导航；
#   · style.css 22217→23111：ead8908（agent:ui-p2）行按钮减法 / 详情抽屉，以及 565cb1e 起的
#     手机端宽表卡片化（均已经双端截图验收）；
#   · index.html / i18n.js / i18n-zh-CN.js 三项不变。
# 合法增长落地时，同轮把下面六个数字更新为新快照并在提交说明里写明来源；
# 不更新就会每次跑都 WARN——这正是设计意图：首屏变大必须有人签字，不能靠余量悄悄吃掉。
# 触发条件：合计 > 基线 +5%（当前 89222 B）或 > 绝对线 90000 B。
declare -A BASE_FILES=(
  [index.html]=1006 [style.css]=23111 [app.js]=37648
  [shell.js]=20268 [i18n.js]=1594 [i18n-zh-CN.js]=1347
)
BASE_TOTAL=0
for f in "${FILES[@]}"; do
  BASE_TOTAL=$((BASE_TOTAL + ${BASE_FILES[${f#"$DIST"/}]:-0}))
done
BASE_LIMIT=$((BASE_TOTAL * 105 / 100))
WARN_ABS=90000
if [ "$TOTAL" -gt "$BASE_LIMIT" ] || [ "$TOTAL" -gt "$WARN_ABS" ]; then
  printf '[WARN] 首屏体积漂移：%d 字节 > 基线+5%%（%d）或绝对线（%d）\n' "$TOTAL" "$BASE_LIMIT" "$WARN_ABS"
  printf '[WARN]   %-18s %8s %8s %8s %7s\n' 文件 当前 基线 增量 占比
  for f in "${FILES[@]}"; do
    name=${f#"$DIST"/}
    cur=$(gzip -9 -c "$f" | wc -c)
    base=${BASE_FILES[$name]:-0}
    printf '[WARN]   %-18s %8d %8d %+8d %6d%%\n' "$name" "$cur" "$base" "$((cur - base))" "$((cur * 100 / TOTAL))"
  done
  printf '[WARN] 处理口径：增长若是已评审的首屏必需功能（如概览页本体）→ 同轮更新脚本里的 BASE_FILES 快照并写来源；\n'
  printf '[WARN]           若是「本该懒加载却被塞进首屏」→ 拆回 /assets/<视图>.js 懒加载视图，再跑本条复核。\n'
else
  printf '[OK] 首屏体积无漂移告警：%d 字节 ≤ 基线+5%%（%d）\n' "$TOTAL" "$BASE_LIMIT"
fi


# i18n 增量（ADR-0021）：i18n.js + i18n-zh-CN.js 合计 gzip ≤ 3 KiB（3072 字节）。
# 独立于 300 KiB 总预算：语言骨架不能靠总预算的余量悄悄膨胀。
I18N_BUDGET=3072
I18N_TOTAL=0
for f in "$DIST/i18n.js" "$DIST/i18n-zh-CN.js"; do
  if [ ! -f "$f" ]; then
    printf '[FAIL] i18n 文件缺失: %s\n' "${f#$DIST/}"
    exit 1
  fi
  bytes=$(gzip -9 -c "$f" | wc -c)
  printf '[INFO] %-24s gzip -9: %6d 字节\n' "${f#$DIST/}" "$bytes"
  I18N_TOTAL=$((I18N_TOTAL + bytes))
done
printf '[INFO] i18n 增量（gzip -9）: %d 字节 / 预算 %d 字节（3 KiB）\n' "$I18N_TOTAL" "$I18N_BUDGET"
if [ "$I18N_TOTAL" -gt "$I18N_BUDGET" ]; then
  printf '[FAIL] i18n 骨架超预算 %d 字节（ADR-0021）\n' "$((I18N_TOTAL - I18N_BUDGET))"
  exit 1
fi
printf '[OK] i18n 增量达标：%d 字节 ≤ %d 字节，余量 %d 字节\n' "$I18N_TOTAL" "$I18N_BUDGET" "$((I18N_BUDGET - I18N_TOTAL))"
exit 0
