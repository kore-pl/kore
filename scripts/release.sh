#!/usr/bin/env bash
# scripts/release.sh — kore 多仓发布一键化（默认 dry-run，零写入）
#
# target: kore + 18 插件仓 + index（索引仓序列恒最后，共 20 个 target）
#   插件: site / waf / dns / ssh-guard / monitor / ssl / backup / network /
#         container / db-postgres / runtime-node / runtime-python / db-mysql /
#         redis / app-deploy / firewall / service / sysconfig（仓目录 ../kore-plugin-<id>）
#   顺序: kore → site → waf → dns → ssh-guard → monitor → ssl → backup → network →
#         container → db-postgres → runtime-node → runtime-python → db-mysql →
#         redis → app-deploy → firewall → service → sysconfig → index
#   （未纳入 target 集的插件需要发版时，先扩 TARGETS_ALL 与 docs/RELEASE.md §6.0 覆盖表）
# 默认只预演：打印每一步将执行的完整命令与前置校验结果；不 tag / 不 push / 不建 release。
# 真实执行：--yes（必须同时给 --version=... 显式版本断言；tracked 工作树必须干净）。
# 每仓步骤：前置（干净树/HEAD/tag 不存在/dist sha+size 与索引一致/verify-package 安装期校验/URL 预检）
#   → annotated tag（显式钉 sha）→ 三端 push（权威源先、镜像后）
#   → gh release create 挂 dist tar.gz + .sha256 → 打印 Gitee 补建引用
#   （scripts/gitee-release-fill.sh --dir <仓> --require-dist，本脚本不代跑）。
#
# 用法:
#   bash scripts/release.sh [--dry-run] [--only=kore,site,waf,...] [--skip-push]
#   bash scripts/release.sh --yes --version=<按选中代码仓 canonical 顺序的逗号列表>
#   target 覆盖表与真实执行前置见 docs/RELEASE.md §6。
#
# 退出码: 0 = 预检/执行成功; 1 = 参数错误或任一前置校验失败。
# 口径: 用法与真实执行前置见 docs/RELEASE.md §6；脚本假定 workspace = kore 仓父目录。
# 写操作边界: 所有写入都经 act()，dry-run 下只打印不执行；预检只做只读命令
#   （git status/ls-remote、sha256sum、gh release view、validate-index.sh 验签）。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WS="$(cd "$ROOT/.." && pwd)"
IDX="$WS/kore-plugins"

TARGETS_ALL=(kore site waf dns ssh-guard monitor ssl backup network container db-postgres runtime-node runtime-python db-mysql redis app-deploy firewall service sysconfig index)
REAL=0
ONLY_SPEC=""
SKIP_PUSH=0
VERSION_SPEC=""
CHECKS=0
PLANS=0

die() { printf '[FAIL] %s\n' "$*" >&2; exit 1; }
ok()  { CHECKS=$((CHECKS + 1)); printf '[ OK ] %s\n' "$*"; }
warn() { printf '[WARN] %s\n' "$*"; }
section() { printf '\n== %s ==\n' "$*"; }
plan() { PLANS=$((PLANS + 1)); printf '  [PLAN] %s\n' "$*"; }

usage() {
  sed -n '2,25p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
  exit 0
}

for arg in "$@"; do
  case "$arg" in
    --dry-run)   [ "$REAL" -eq 1 ] && die "--dry-run 与 --yes 不能同时出现";;
    --yes)       REAL=1;;
    --skip-push) SKIP_PUSH=1;;
    --only=*)    ONLY_SPEC="${arg#*=}";;
    --version=*) VERSION_SPEC="${arg#*=}";;
    -h|--help)   usage;;
    *)           die "未知参数: $arg（支持 --dry-run / --yes / --only= / --version= / --skip-push）";;
  esac
done

repo_of() {
  case "$1" in
    kore)  printf '%s\n' "$WS/kore" ;;
    index) printf '%s\n' "$WS/kore-plugins" ;;
    *)     printf '%s\n' "$WS/kore-plugin-$1" ;;
  esac
}
ghrepo_of() {
  case "$1" in
    kore)  printf 'kore-pl/kore\n' ;;
    index) printf '\n' ;;
    *)     printf 'kore-pl/kore-plugin-%s\n' "$1" ;;
  esac
}
auth_remote() { # 权威源：优先 gitea（kore 的 SSH 权威名），否则 origin
  local repo; repo="$(repo_of "$1")"
  if git -C "$repo" remote | grep -qx 'gitea'; then printf 'gitea\n'; else printf 'origin\n'; fi
}

derive_version() {
  case "$1" in
    kore)
      sed -n 's/^VERSION[[:space:]]*?=[[:space:]]*\([0-9][0-9.]*\).*/\1/p' "$WS/kore/Makefile" | head -n1 ;;
    index) printf 'static\n' ;;
    *)
      python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["version"])' \
        "$(repo_of "$1")/info.json" ;;
  esac
}

index_field() { # <plugin-id> <field>
  python3 - "$IDX/index/plugins.json" "$1" "$2" <<'PY'
import json, sys
idx = json.load(open(sys.argv[1]))
pid, field = sys.argv[2], sys.argv[3]
for p in idx.get("plugins", []):
    if p.get("id") == pid:
        print(p.get(field, ""))
        break
PY
}

sidecar_sha() { awk 'NR==1{print $1}' "$1"; }

# kore 瘦包就绪判定（预检 4/7 与序列 A 共用同一口径）：
#   tar + sidecar 存在且 sidecar sha == 包体 sha → 0，并导出 KORE_SHA / KORE_SIZE；
#   缺文件（含 sidecar 缺失）→ 1；sha 不一致 → 2。
kore_pkg_meta() { # <version>
  local ver="$1" tar="$WS/kore/dist/kore-$ver.tar.gz" sc="$WS/kore/dist/kore-$ver.tar.gz.sha256"
  [ -f "$tar" ] && [ -f "$sc" ] || return 1
  KORE_SHA="$(sha256sum "$tar" | awk '{print $1}')"
  [ "$(sidecar_sha "$sc")" = "$KORE_SHA" ] || return 2
  KORE_SIZE="$(stat -c%s "$tar")"
  return 0
}

# release notes 资产表读取：docs/RELEASE-NOTES-<ver>.md 中 `dist/kore-<ver>.tar.gz`
# 行必须同时含 64 位 sha256 与十进制 size；输出 "<sha> <size>"，无表返回 1。
kore_notes_meta() { # <version>
  local notes="$WS/kore/docs/RELEASE-NOTES-$1.md"
  [ -f "$notes" ] || return 1
  python3 - "$notes" "$1" <<'PY'
import re
import sys

text = open(sys.argv[1], encoding="utf-8").read()
row_re = re.compile(r"dist/kore-%s\.tar\.gz(?!\.sha256)" % re.escape(sys.argv[2]))
sha_re = re.compile(r"[0-9a-f]{64}")
for line in text.splitlines():
    if not line.lstrip().startswith("|") or not row_re.search(line):
        continue
    cells = [c.strip().strip("`") for c in line.strip().strip("|").split("|")]
    shas = [c for c in cells if sha_re.fullmatch(c)]
    sizes = [c.replace(",", "") for c in cells if c.replace(",", "").isdigit()]
    if shas and sizes:
        print(shas[0], sizes[0])
        sys.exit(0)
sys.exit(1)
PY
}

# 选择与顺序：canonical 顺序 kore → site → waf → dns → ssh-guard → monitor → ssl →
# backup → network → container → db-postgres → runtime-node → runtime-python →
# db-mysql → redis → app-deploy → firewall → service → sysconfig → index，与 --only 书写顺序无关
SELECTED=()
if [ -n "$ONLY_SPEC" ]; then
  IFS=',' read -r -a _only <<< "$ONLY_SPEC"
  for want in "${_only[@]}"; do
    case "$want" in
      kore|site|waf|dns|ssh-guard|monitor|ssl|backup|network|container|db-postgres|runtime-node|runtime-python|db-mysql|redis|app-deploy|firewall|service|sysconfig|index) ;;
      *) die "非法 --only 值: $want（合法值 kore|site|waf|dns|ssh-guard|monitor|ssl|backup|network|container|db-postgres|runtime-node|runtime-python|db-mysql|redis|app-deploy|firewall|service|sysconfig|index）" ;;
    esac
  done
  for t in "${TARGETS_ALL[@]}"; do
    for want in "${_only[@]}"; do
      [ "$want" = "$t" ] && SELECTED+=("$t")
    done
  done
else
  SELECTED=("${TARGETS_ALL[@]}")
fi
[ "${#SELECTED[@]}" -gt 0 ] || die "没有选中任何 target"

CODE_TARGETS=()
for t in "${SELECTED[@]}"; do
  [ "$t" != "index" ] && CODE_TARGETS+=("$t")
done

# 版本断言：dry-run 给不给均可（给了就校验）；--yes 且有代码仓时必填，逐项与声明版本一致
declare -A VER=()
for t in "${CODE_TARGETS[@]}"; do
  VER[$t]="$(derive_version "$t")"
  [ -n "${VER[$t]}" ] || die "无法从 $t 声明中解析版本"
done
if [ -n "$VERSION_SPEC" ]; then
  IFS=',' read -r -a _vers <<< "$VERSION_SPEC"
  [ "${#CODE_TARGETS[@]}" -gt 0 ] || die "--only=index 不需要 --version"
  if [ "${#_vers[@]}" -ne "${#CODE_TARGETS[@]}" ]; then
    die "--version 需要 ${#CODE_TARGETS[@]} 个值（按 ${CODE_TARGETS[*]} 顺序），实际 ${#_vers[@]} 个"
  fi
  for i in "${!CODE_TARGETS[@]}"; do
    t="${CODE_TARGETS[$i]}"
    [ "${_vers[$i]}" = "${VER[$t]}" ] || \
      die "--version 第 $((i + 1)) 项 ${_vers[$i]} 与 $t 声明版本 ${VER[$t]} 不一致"
  done
elif [ "$REAL" -eq 1 ] && [ "${#CODE_TARGETS[@]}" -gt 0 ]; then
  spec=""
  for t in "${CODE_TARGETS[@]}"; do spec="${spec:+$spec,}${VER[$t]}"; done
  die "--yes 需要显式版本断言: --version=$spec"
fi

printf 'kore release · %s · targets: %s%s\n' \
  "$([ "$REAL" -eq 1 ] && printf 'REAL' || printf 'DRY-RUN')" \
  "${SELECTED[*]}" \
  "$([ "$SKIP_PUSH" -eq 1 ] && printf ' · skip-push' || true)"

# ---------------------------------------------------------------- 预检
section "预检 1/7 · 工具链与仓目录"
for c in git python3 sha256sum tar; do
  command -v "$c" >/dev/null 2>&1 || die "缺少命令: $c"
done
if [ "$REAL" -eq 1 ] && [ "$SKIP_PUSH" -eq 0 ] && [ "${#CODE_TARGETS[@]}" -gt 0 ]; then
  command -v gh >/dev/null 2>&1 || die "真实执行需要 gh（建 release / 回读）"
fi
for t in "${SELECTED[@]}"; do
  [ -d "$(repo_of "$t")/.git" ] || die "$t 不是 git 仓: $(repo_of "$t")"
done
ok "工具链与 ${#SELECTED[@]} 个仓目录就位"

section "预检 2/7 · tracked 干净树与 HEAD 记录"
declare -A HEAD_SHA=() BRANCH=()
for t in "${SELECTED[@]}"; do
  d="$(repo_of "$t")"
  dirty="$(git -C "$d" status --porcelain --untracked-files=no)"
  if [ -n "$dirty" ]; then
    if [ "$REAL" -eq 1 ]; then
      printf '%s\n' "$dirty" | head -n3 >&2
      die "$t 工作树有未提交的 tracked 改动（发布窗口必须冻结）"
    fi
    warn "$t tracked 改动 $(printf '%s\n' "$dirty" | wc -l) 项：dry-run 继续（--yes 会拒绝），$(printf '%s' "$dirty" | head -n2 | tr '\n' ' ')"
  fi
  untracked="$(git -C "$d" status --porcelain --untracked-files=normal | grep -c '^??' || true)"
  HEAD_SHA[$t]="$(git -C "$d" rev-parse HEAD)"
  BRANCH[$t]="$(git -C "$d" branch --show-current)"
  [ -n "${BRANCH[$t]}" ] || die "$t 处于 detached HEAD，拒绝发布"
  tstate="clean"
  [ -n "$dirty" ] && tstate="dirty($(printf '%s\n' "$dirty" | wc -l))"
  ok "$t HEAD=${HEAD_SHA[$t]:0:8} branch=${BRANCH[$t]} tracked=$tstate untracked=${untracked}"
done

section "预检 3/7 · 索引验签（kore-plugins/scripts/validate-index.sh）"
[ -f "$IDX/scripts/validate-index.sh" ] || die "缺少 $IDX/scripts/validate-index.sh"
if ! out="$(cd "$IDX" && bash scripts/validate-index.sh 2>&1)"; then
  printf '%s\n' "$out" | tail -n 8 >&2
  die "validate-index.sh 失败（schema/账本/签名/market 任一不通过）"
fi
ok "validate-index.sh exit 0（$(printf '%s' "$out" | grep -c '^\[OK\]') 项通过）"

section "预检 4/7 · 版本 / dist / 索引一致性"
for t in "${CODE_TARGETS[@]}"; do
  d="$(repo_of "$t")"; ver="${VER[$t]}"; tag="v$ver"
  tar="$d/dist/$t-$ver.tar.gz"
  if [ "$t" = "kore" ]; then
    # 资产已存在：sha 与 sidecar 逐字比对，size/sha 与 release notes 资产表比对；
    # 缺失（tar 或 sidecar）才在序列 A 走构建分支（dry-run 只打印）。
    rc=0
    kore_pkg_meta "$ver" || rc=$?
    if [ "$rc" -eq 0 ]; then
      if notes="$(kore_notes_meta "$ver")"; then
        nsha="${notes%% *}"; nsize="${notes##* }"
        [ "$nsha" = "$KORE_SHA" ] || die "kore dist sha 与 release notes 资产表不一致（dist=$KORE_SHA notes=$nsha）"
        [ "$nsize" = "$KORE_SIZE" ] || die "kore dist size 与 release notes 资产表不一致（dist=$KORE_SIZE notes=$nsize）"
        ok "kore dist 已就绪 sha=${KORE_SHA:0:8} size=$KORE_SIZE（sidecar + release notes 资产表逐字一致）"
      else
        warn "release notes 无资产表记录（docs/RELEASE-NOTES-$ver.md）→ 本轮跳过 notes sha/size 对照"
        ok "kore dist 已就绪 sha=${KORE_SHA:0:8} size=$KORE_SIZE（sidecar 自洽；内核不进索引，无索引对照）"
      fi
    elif [ "$rc" -eq 2 ]; then
      die "kore dist sha 与 sidecar 不一致（dist=$KORE_SHA sidecar=$(sidecar_sha "$tar.sha256")）"
    else
      warn "kore dist 缺失: dist/kore-$ver.tar.gz（或 sidecar 缺失）→ 真实执行时在序列 A 构建（dry-run 不写盘）"
    fi
    continue
  fi
  [ -f "$tar" ] || die "$t dist 缺失: $tar（插件包由各仓 make dist 产出，release.sh 不代打）"
  [ -f "$tar.sha256" ] || die "$t dist 缺 sidecar: $tar.sha256"
  got_sha="$(sha256sum "$tar" | awk '{print $1}')"
  got_size="$(stat -c%s "$tar")"
  sc_sha="$(sidecar_sha "$tar.sha256")"
  [ "$got_sha" = "$sc_sha" ] || die "$t dist sha 与 sidecar 不一致（dist=$got_sha sidecar=$sc_sha）"
  idx_ver="$(index_field "$t" version)"
  idx_sha="$(index_field "$t" sha256)"
  idx_size="$(index_field "$t" size_bytes)"
  idx_url="$(index_field "$t" download_url)"
  [ "$idx_ver" = "$ver" ] || die "$t 版本不一致: 仓=$ver 索引=$idx_ver（先收索引再发版）"
  [ "$idx_sha" = "$got_sha" ] || die "$t dist sha 与索引不一致: dist=$got_sha 索引=$idx_sha"
  [ "$idx_size" = "$got_size" ] || die "$t dist size 与索引不一致: dist=$got_size 索引=$idx_size"
  case "$idx_url" in
    "https://github.com/kore-pl/kore-plugin-$t/releases/download/$tag/$t-$ver.tar.gz") ;;
    *) die "$t 索引 download_url 形状不符（期望 .../download/$tag/$t-$ver.tar.gz）: $idx_url" ;;
  esac
  # 安装期校验（2026-12-08 增补）：门禁全绿 ≠ 装得上。
  # 2026-12-07 曾出现 service 因 requires_root 与 root_actions 错配从商店装失败，
  # 而当时 dist sha/size、索引、21 段门禁全部通过。这里用内核安装器的同一套
  # registry.Parse 再验一次，把「装不上」挡在打 tag 之前。
  if [ -x "$ROOT/bin/kored" ]; then
    if ! "$ROOT/bin/kored" verify-package "$tar" >/dev/null 2>&1; then
      printf '  [FAIL] %s 安装期校验未通过（%s verify-package），拒绝发版\n' "$t" "$tar" >&2
      "$ROOT/bin/kored" verify-package "$tar" 2>&1 | head -n3 >&2 || true
      die "$t 的包内核安装期校验失败（改 info.json 后重新 make dist）"
    fi
    ok "$t v$ver 安装期校验通过（kored verify-package）"
  fi
done

section "预检 5/7 · 目标 tag 不存在 + push target URL 预检"
URL_TOTAL=0
for t in "${CODE_TARGETS[@]}"; do
  d="$(repo_of "$t")"; tag="v${VER[$t]}"; br="${BRANCH[$t]}"
  if git -C "$d" rev-parse -q --verify "refs/tags/$tag" >/dev/null; then
    die "$t 本地已存在 tag $tag（不改写历史 tag；请 bump 版本）"
  fi
  for rem in "$(auth_remote "$t")" github gitee; do
    git -C "$d" remote | grep -qx "$rem" || die "$t 缺少 remote: $rem"
    url="$(git -C "$d" remote get-url "$rem")"
    set +e
    out="$(timeout 30 git -C "$d" ls-remote "$rem" "refs/heads/$br" 'refs/tags/*' 2>&1)"
    rc=$?
    set -e
    [ "$rc" -eq 0 ] || die "URL 预检失败 $t/$rem ($url): $(printf '%s' "$out" | tail -n1)"
    head_sha="$(printf '%s\n' "$out" | awk -v r="refs/heads/$br" '$2==r{print $1; exit}')"
    tag_hit="$(printf '%s\n' "$out" | awk -v r="refs/tags/$tag" -v r2="refs/tags/$tag^{}" '$2==r||$2==r2{print $1; exit}')"
    [ -z "$tag_hit" ] || die "$t 远端 $rem 已存在 tag $tag（禁止覆盖远端已发布 tag）"
    URL_TOTAL=$((URL_TOTAL + 1))
    if [ -z "$head_sha" ]; then
      warn "$t/$rem 远端分支 $br 不存在（首次推送将创建）"
    elif git -C "$d" cat-file -e "$head_sha^{commit}" 2>/dev/null; then
      git -C "$d" merge-base --is-ancestor "$head_sha" HEAD || \
        die "$t/$rem 远端 $br 不是本地 HEAD 祖先（存在分叉，禁止 force push）"
    else
      warn "$t/$rem 远端 $br=${head_sha:0:8} 本地不可见，无法离线确认 FF；实执行前建议 fetch"
    fi
    ok "URL $t/$rem 可达 · tag $tag 不存在 · remote_head=${head_sha:0:8}"
  done
done
[ "$URL_TOTAL" -eq $((3 * ${#CODE_TARGETS[@]})) ] || die "URL 预检数量异常: $URL_TOTAL"
ok "$URL_TOTAL 个 target URL 预检通过（${#CODE_TARGETS[@]} 仓 × 三端）"

section "预检 6/7 · GitHub release 状态"
if [ "$SKIP_PUSH" -eq 1 ]; then
  warn "--skip-push：跳过 gh release 存在性检查（本轮不建 release）"
elif [ "${#CODE_TARGETS[@]}" -eq 0 ]; then
  ok "无代码仓 target（--only=index），不需要 GitHub release"
else
  gh auth status >/dev/null 2>&1 || die "gh 未登录（真实执行需要 GitHub release 权限）"
  for t in "${CODE_TARGETS[@]}"; do
    d="$(repo_of "$t")"; tag="v${VER[$t]}"; want="$(ghrepo_of "$t")"
    path="$(git -C "$d" remote get-url github 2>/dev/null | sed -E 's#^(git@github\.com:|https://github\.com/)##; s#\.git$##')"
    [ "$path" = "$want" ] || die "$t 的 github remote 指向 $path，与预期 $want 不一致（防止挂错 release 仓）"
    set +e
    out="$(gh release view "$tag" -R "$want" --json tagName 2>&1)"
    rc=$?
    set -e
    [ "$rc" -eq 0 ] && die "$t 的 GitHub release $tag 已存在（禁止覆盖同版本资产）"
    printf '%s' "$out" | grep -qi 'release not found' || die "$t 无法确认 release 状态: $(printf '%s' "$out" | tail -n1)"
    ok "$t GitHub release $tag 不存在（$want）"
  done
fi

section "预检 7/7 · 索引推送状态"
if [[ " ${SELECTED[*]} " != *" index "* ]]; then
  ok "未选中 index target，跳过索引推送预检"
else
  idx_head="$(git -C "$IDX" rev-parse HEAD)"
  idx_dirty="$(git -C "$IDX" status --porcelain --untracked-files=no)"
  if [ -n "$idx_dirty" ]; then
    if [ "$REAL" -eq 1 ]; then
      printf '%s\n' "$idx_dirty" | head -n3 >&2
      die "kore-plugins 有未提交 tracked 改动（发布窗口必须冻结）"
    fi
    warn "kore-plugins tracked 改动 $(printf '%s\n' "$idx_dirty" | wc -l) 项：dry-run 继续（--yes 会拒绝）"
  fi
  set +e
  out="$(timeout 30 git -C "$IDX" ls-remote origin refs/heads/main 2>&1)"
  rc=$?
  set -e
  [ "$rc" -eq 0 ] || die "索引仓 origin 不可达: $(printf '%s' "$out" | tail -n1)"
  origin_main="$(printf '%s\n' "$out" | awk '$2=="refs/heads/main"{print $1; exit}')"
  if [ -z "$origin_main" ]; then
    warn "索引 origin/main 不存在（首次推送将创建）"
  elif [ "$origin_main" = "$idx_head" ]; then
    warn "索引 origin/main == HEAD（${idx_head:0:8}），推送为空操作"
  else
    if git -C "$IDX" cat-file -e "$origin_main^{commit}" 2>/dev/null; then
      git -C "$IDX" merge-base --is-ancestor "$origin_main" HEAD || die "索引 origin/main 不是本地 HEAD 祖先（存在分叉）"
      n="$(git -C "$IDX" rev-list --count "$origin_main..HEAD")"
    else
      n="?"
      warn "索引 origin/main=${origin_main:0:8} 本地不可见，无法确认 FF"
    fi
    ok "索引待推送 $n 个提交（$origin_main…${idx_head:0:8}）"
  fi
  for rem in github gitee; do
    git -C "$IDX" remote | grep -qx "$rem" || die "索引仓缺少 remote: $rem"
    set +e
    out="$(timeout 30 git -C "$IDX" ls-remote "$rem" refs/heads/main 2>&1)"
    rc=$?
    set -e
    [ "$rc" -eq 0 ] || die "索引 $rem 不可达: $(printf '%s' "$out" | tail -n1)"
    ok "索引 $rem 可达"
  done
fi

# ---------------------------------------------------------------- 执行序列
prepare_kore_pkg() {
  local ver="$1" pkgdir="$WS/kore/dist/kore-$ver" tar="$WS/kore/dist/kore-$ver.tar.gz"
  if kore_pkg_meta "$ver"; then
    ok "kore 包已就绪: dist/kore-$ver.tar.gz sha=${KORE_SHA:0:8} size=$KORE_SIZE B"
    return 0
  fi
  warn "kore 包缺失或 sidecar 不一致 → 走构建分支（dry-run 仅打印，不写盘）"
  printf '  [CMD ] make -C %q build BIN=%q\n' "$WS/kore" "dist/kore-$ver/kored"
  printf '  [CMD ] ( cd %q && sha256sum kored > checksums.txt )\n' "$pkgdir"
  printf '  [CMD ] ( cd %q && tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner --mode=%s -cf - %q | gzip -9n > %q )\n' \
    "$WS/kore/dist" "'u+rwX,go+rX'" "kore-$ver" "kore-$ver.tar.gz"
  printf '  [CMD ] ( cd %q && sha256sum %q > %q )\n' "$WS/kore/dist" "kore-$ver.tar.gz" "kore-$ver.tar.gz.sha256"
  PLANS=$((PLANS + 1))
  if [ "$REAL" -eq 1 ]; then
    case "$pkgdir" in "$WS/kore/dist/kore-"*) ;; *) die "拒绝清理非预期路径: $pkgdir" ;; esac
    rm -rf -- "$pkgdir"
    make -C "$WS/kore" build BIN="dist/kore-$ver/kored"
    ( cd "$pkgdir" && sha256sum kored > checksums.txt )
    ( cd "$WS/kore/dist" && tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner --mode='u+rwX,go+rX' \
        -cf - "kore-$ver" | gzip -9n > "kore-$ver.tar.gz" )
    ( cd "$WS/kore/dist" && sha256sum "kore-$ver.tar.gz" > "kore-$ver.tar.gz.sha256" )
    kore_pkg_meta "$ver" || die "kore 包构建后自检失败: dist/kore-$ver.tar.gz 与 sidecar 不一致"
    if notes="$(kore_notes_meta "$ver")"; then
      nsha="${notes%% *}"; nsize="${notes##* }"
      [ "$nsha" = "$KORE_SHA" ] || die "构建产物 sha 与 release notes 资产表不一致（dist=$KORE_SHA notes=$nsha），先回填资产表再发版"
      [ "$nsize" = "$KORE_SIZE" ] || die "构建产物 size 与 release notes 资产表不一致（dist=$KORE_SIZE notes=$nsize），先回填资产表再发版"
    else
      warn "release notes 无资产表记录：构建后未做 sha/size 对照（建议回填 docs/RELEASE-NOTES-$ver.md）"
    fi
    ok "kore 包构建完成: sha=$KORE_SHA size=$KORE_SIZE B"
  fi
}

act() { # 真实执行入口；dry-run 只打印完整命令
  local cmd="$*"
  plan "$cmd"
  [ "$REAL" -eq 1 ] || return 0
  bash -c "$cmd"
}

act_soft() { # 镜像端失败只 WARN（ADR-0024：权威源成功即算成功）
  local cmd="$*"
  plan "$cmd"
  [ "$REAL" -eq 1 ] || return 0
  if ! bash -c "$cmd"; then
    warn "镜像推送失败（不阻塞权威源，重跑补齐）: $cmd"
  fi
}

gitee_fill_hint() { # <repo-dir> — Gitee release 补建引用（打印不执行；脚本幂等，token 经 GITEE_TOKEN 注入）
  plan "Gitee 补建引用: bash scripts/gitee-release-fill.sh --dir '$1' --require-dist  # GITEE_TOKEN 经环境注入，幂等补建（docs/GITEE-MIRROR.md §8.4）"
}

for t in "${SELECTED[@]}"; do
  if [ "$t" = "index" ]; then
    section "序列 · index（kore-plugins 索引推送）"
    if [ "$SKIP_PUSH" -eq 1 ]; then
      warn "--skip-push：跳过索引推送"
      continue
    fi
    idx_head="$(git -C "$IDX" rev-parse HEAD)"
    act "git -C '$IDX' push origin refs/heads/main:refs/heads/main"
    act_soft "git -C '$IDX' push github refs/heads/main:refs/heads/main"
    act_soft "git -C '$IDX' push gitee refs/heads/main:refs/heads/main"
    plan "git -C '$IDX' ls-remote origin refs/heads/main  # 回读 == $idx_head"
    if [ "$REAL" -eq 1 ]; then
      back="$(git -C "$IDX" ls-remote origin refs/heads/main | awk '{print $1}')"
      [ "$back" = "$idx_head" ] || die "索引回读不一致: origin/main=$back 本地=$idx_head"
      ok "索引回读 origin/main == ${idx_head:0:8}"
    fi
    continue
  fi

  ver="${VER[$t]}"; tag="v$ver"; d="$(repo_of "$t")"
  section "序列 · $t v$ver（$tag）"
  if [ "$t" = "kore" ]; then
    prepare_kore_pkg "$ver"
  fi
  tar="$d/dist/$t-$ver.tar.gz"
  if [ "$REAL" -eq 1 ]; then
    [ -f "$tar" ] || die "$t 包不存在: $tar"
    [ -f "$tar.sha256" ] || die "$t 缺 sidecar: $tar.sha256"
    dist_sha="$(sha256sum "$tar" | awk '{print $1}')"
  else
    dist_sha="(实执行时计算)"
  fi

  # A) annotated tag，显式钉住 HEAD sha（RELEASE.md §2.1 规则 2）
  tag_sha="${HEAD_SHA[$t]}"
  act "git -C '$d' tag -a '$tag' '$tag_sha' -m '$t $tag: release via scripts/release.sh'"
  plan "git -C '$d' cat-file -t '$tag'  # 必须输出 tag（annotated）"
  plan "git -C '$d' rev-parse '$tag^{}'  # 必须 == $tag_sha"
  if [ "$REAL" -eq 1 ]; then
    [ "$(git -C "$d" cat-file -t "$tag")" = "tag" ] || die "$t tag 不是 annotated"
    [ "$(git -C "$d" rev-parse "$tag^{}")" = "$tag_sha" ] || die "$t tag peeled 与钉住的 sha 不一致"
  fi

  # B) 三端 push：权威源失败中止，镜像失败只 WARN
  if [ "$SKIP_PUSH" -eq 1 ]; then
    warn "--skip-push：跳过 $t 三端推送、GitHub release 与回读"
    for rem in "$(auth_remote "$t")" github gitee; do
      plan "git -C '$d' push '$rem' refs/heads/${BRANCH[$t]}:refs/heads/${BRANCH[$t]} refs/tags/$tag:refs/tags/$tag"
    done
    gitee_fill_hint "$d"
    continue
  fi

  a="$(auth_remote "$t")"
  act "git -C '$d' push '$a' refs/heads/${BRANCH[$t]}:refs/heads/${BRANCH[$t]} refs/tags/$tag:refs/tags/$tag"
  for rem in github gitee; do
    [ "$rem" = "$a" ] && continue
    act_soft "git -C '$d' push '$rem' refs/heads/${BRANCH[$t]}:refs/heads/${BRANCH[$t]} refs/tags/$tag:refs/tags/$tag"
  done
  plan "git -C '$d' ls-remote '$a' 'refs/tags/$tag^{}'  # 回读 peeled == $tag_sha"
  if [ "$REAL" -eq 1 ]; then
    peeled="$(git -C "$d" ls-remote "$a" "refs/tags/$tag^{}" | awk '{print $1}')"
    [ "$peeled" = "$tag_sha" ] || die "$t 远端 tag peeled 不一致: $peeled != $tag_sha"
    ok "$t 三端 tag 回读 peeled=${peeled:0:8}"
  fi

  # C) GitHub release（资产 = tar.gz + .sha256）
  ghrepo="$(ghrepo_of "$t")"
  if [ -f "$d/docs/RELEASE-NOTES-$ver.md" ]; then
    act "gh release create '$tag' -R '$ghrepo' --verify-tag --notes-file '$d/docs/RELEASE-NOTES-$ver.md' -t '$tag' '$tar' '$tar.sha256'"
  else
    act "gh release create '$tag' -R '$ghrepo' --verify-tag -t '$tag' -n '$t $tag' '$tar' '$tar.sha256'"
  fi

  # D) 回读 release URL + 资产 sha
  plan "gh release view '$tag' -R '$ghrepo' --json url,assets  # 回读 url 与 asset digest"
  if [ "$REAL" -eq 1 ]; then
    json="$(gh release view "$tag" -R "$ghrepo" --json url,assets)"
    back="$(printf '%s' "$json" | python3 -c '
import json,sys
d=json.load(sys.stdin); want=sys.argv[1]
for a in d.get("assets",[]):
    if a.get("name")==want:
        print(a.get("digest") or "", a.get("url",""), sep="\t"); break
' "$(basename "$tar")")"
    digest="${back%%$'\t'*}"; aurl="${back##*$'\t'}"
    [ -n "$aurl" ] || die "回读不到资产 URL: $(basename "$tar")"
    [ -n "$digest" ] || die "回读资产缺 sha256 digest: $(basename "$tar")"
    got="${digest#sha256:}"
    [ "$got" = "$dist_sha" ] || die "回读资产 sha 不一致: release=$got dist=$dist_sha"
    ok "回读 release URL=$aurl"
    ok "回读资产 sha256=$got（== dist）"
  fi

  # E2) Gitee release 补建引用（打印不执行：token 注入与幂等补建见 docs/GITEE-MIRROR.md §8.4）
  gitee_fill_hint "$d"
done

# ---------------------------------------------------------------- 摘要
section "摘要"
printf '  %-8s %-9s %-10s %-9s %s\n' "target" "version" "tag" "HEAD" "mode"
for t in "${SELECTED[@]}"; do
  if [ "$t" = "index" ]; then
    printf '  %-8s %-9s %-10s %-9s %s\n' "index" "static" "-" "$(git -C "$IDX" rev-parse --short HEAD)" "push-only"
  else
    mode="tag+push+release"
    [ "$SKIP_PUSH" -eq 1 ] && mode="tag-only(skip-push)"
    printf '  %-8s %-9s %-10s %-9s %s\n' "$t" "${VER[$t]}" "v${VER[$t]}" "${HEAD_SHA[$t]:0:8}" "$mode"
  fi
done
if [ "$REAL" -eq 0 ]; then
  spec=""
  for t in "${CODE_TARGETS[@]}"; do spec="${spec:+$spec,}${VER[$t]}"; done
  printf '\n[RESULT] dry-run 完成：预检 %d 项通过，规划 %d 条命令，0 个写操作。\n' "$CHECKS" "$PLANS"
  printf '[NEXT] 真实执行（会 tag / push / 建 release / 推索引，需用户授权 + 冻结窗口）：\n'
  printf '       bash scripts/release.sh --yes%s%s\n' \
    "$([ -n "$spec" ] && printf ' --version=%s' "$spec")" \
    "$([ "$SKIP_PUSH" -eq 1 ] && printf ' --skip-push')"
else
  printf '\n[RESULT] 真实执行完成：预检 %d 项通过，执行 %d 条命令。\n' "$CHECKS" "$PLANS"
fi
if [ "$SKIP_PUSH" -eq 1 ]; then
  printf '\n[WARN] --skip-push：本地 tag 已创建，远端未推送。后续手工推送命令：\n'
  for t in "${CODE_TARGETS[@]}"; do
    d="$(repo_of "$t")"; tag="v${VER[$t]}"
    printf '  git -C %q push %s refs/heads/%s:refs/heads/%s refs/tags/%s:refs/tags/%s\n' \
      "$d" "$(auth_remote "$t")" "${BRANCH[$t]}" "${BRANCH[$t]}" "$tag" "$tag"
  done
  printf '  注意：本地 tag 已存在时不要重复跑本脚本（预检会按「tag 已存在」拒绝）。\n'
fi
exit 0
