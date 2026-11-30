#!/usr/bin/env bash
# kore 开源资产门禁（G-26）— 根级开源文件 / MIT LICENSE / CI 入口 / 占位符 / Go 协议头
# 用法: bash scripts/oss-check.sh [--self-test]
#   --self-test 只跑 Go 协议头扫描的 prune 用例（临时夹具，验证缓存目录不触发）
# 退出码: 存在 FAIL → 1；仅 WARN → 0（占位符未替换只告警，不阻断）
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

PASS=0
WARN=0
FAIL=0

pass()    { PASS=$((PASS + 1)); printf '[PASS] %s\n' "$*"; }
warn()    { WARN=$((WARN + 1)); printf '[WARN] %s\n' "$*"; }
failed()  { FAIL=$((FAIL + 1)); printf '[FAIL] %s\n' "$*"; }
section() { printf '\n-- %s --\n' "$*"; }

# non_mit_go_files <root>：打印 <root> 下「头 10 行含 Copyright 但非 MIT」的 *.go。
#
# 只扫入库源码：工作区里 gitignored 的临时/运行态目录不属于发布资产，
# 第三方依赖的非 MIT 头不得计入本仓门禁；干净树（git archive HEAD）不含这些目录，
# 显式 -prune 后工作区与干净树口径一致。prune 名单显式列出验证缓存
# （.verify-gocache-* / .verify-modcache-* / .tmp-gotmp / .tmp* / .gocache-*），
# 任何一项缺失都会让 `GOCACHE=.verify-gocache-*` 的验证跑把第三方 Go 文件扫进来。
# 自测复用本函数，保证测的就是门禁用同一条 find。
non_mit_go_files() {
  local root="$1"
  local head10
  while IFS= read -r f; do
    head10="$(head -n 10 "$f" 2>/dev/null || true)"
    if printf '%s\n' "$head10" | grep -qi 'Copyright'; then
      if ! printf '%s\n' "$head10" | grep -qE 'MIT|SPDX-License-Identifier:[[:space:]]*MIT'; then
        printf '%s\n' "$f"
      fi
    fi
  done < <(find "$root" \
    \( -name .git -o -name tmp -o -name '.tmp*' -o -name '.tmp-gotmp' \
       -o -name '.gocache-*' -o -name '.verify-gocache-*' -o -name '.verify-modcache-*' \
       -o -name '.verify-tmp' -o -name '.kore-local-*' \
       -o -path "$root/web/node_modules" -o -path "$root/web/dist" -o -path "$root/web/.cache" \) -prune -o \
    -name '*.go' -print | sort)
}

# --self-test：临时目录里同时放「根目录非 MIT 文件」与各缓存目录内的非 MIT 文件，
# 断言扫描只命中根目录那一个——即 prune 名单真的生效，造缓存目录不再触发误报。
if [ "${1:-}" = "--self-test" ]; then
  st_fail=0
  st_pass()   { printf '[PASS] oss-check self-test %s\n' "$*"; }
  st_failed() { printf '[FAIL] oss-check self-test %s\n' "$*"; st_fail=$((st_fail + 1)); }
  st_dir="$(mktemp -d)"
  case "$st_dir" in
    /tmp/*) trap 'rm -rf -- "$st_dir"' EXIT ;;
    *) printf '[FAIL] oss-check self-test 临时目录不在 /tmp: %s\n' "$st_dir" >&2; exit 1 ;;
  esac
  st_non_mit() { printf '// Copyright 2020 Third Party\n// All rights reserved.\n\npackage fixture\n' >"$1"; }
  st_mit()     { printf '// Copyright 2020 kore authors\n// SPDX-License-Identifier: MIT\n\npackage fixture\n' >"$1"; }
  mkdir -p "$st_dir"/{.git,.gocache-selftest,.verify-gocache-selftest,.verify-modcache-selftest,.tmp-gotmp,.tmp,.tmp-scratch,web/node_modules,web/dist,web/.cache}
  st_non_mit "$st_dir/bad.go"
  st_mit "$st_dir/good.go"
  for st_cache in .git .gocache-selftest .verify-gocache-selftest .verify-modcache-selftest .tmp-gotmp .tmp .tmp-scratch web/node_modules web/dist web/.cache; do
    st_non_mit "$st_dir/$st_cache/bad.go"
  done
  st_hits="$(non_mit_go_files "$st_dir")"
  st_count="$(printf '%s\n' "$st_hits" | grep -c . || true)"
  if [ "$st_count" -ne 1 ] || [ "$st_hits" != "$st_dir/bad.go" ]; then
    st_failed "缓存目录未被完全 prune：期望唯一命中 $st_dir/bad.go，实际 $st_count 个: $st_hits"
  else
    st_pass "造 10 类缓存/临时目录（.git / .gocache-* / .verify-gocache-* / .verify-modcache-* / .tmp* / web 构建目录）均不触发，只命中根 bad.go"
  fi
  if [ "$st_fail" -gt 0 ]; then
    printf 'oss-check self-test: %d FAIL\n' "$st_fail"
    exit 1
  fi
  printf 'oss-check self-test: 1 pass, 0 fail\n'
  exit 0
fi

# ---------------------------------------------------------------- 1/8 根文件
section "1/8 根级开源文件"
REQUIRED=(LICENSE CONTRIBUTING.md CODE_OF_CONDUCT.md SECURITY.md CHANGELOG.md)
MISSING=()
for f in "${REQUIRED[@]}"; do
  if [ ! -f "$f" ]; then
    MISSING+=("$f")
    failed "缺文件: $f"
  fi
done
if [ "${#MISSING[@]}" -eq 0 ]; then
  pass "根文件齐全: ${REQUIRED[*]}"
fi

# ---------------------------------------------------------------- 2/8 LICENSE 首行
section "2/8 LICENSE（MIT，首行）"
if [ -f LICENSE ]; then
  FIRST="$(sed -n '1p' LICENSE)"
  case "$FIRST" in
    *"MIT License"*) pass "LICENSE 首行含 'MIT License'" ;;
    *) failed "LICENSE 首行不是 MIT License: '$FIRST'" ;;
  esac
else
  failed "LICENSE 不存在，无法校验首行"
fi

# ---------------------------------------------------------------- 3/8 LICENSE 许可条款
section "3/8 LICENSE（MIT，许可条款）"
if [ -f LICENSE ] && grep -qF 'Permission is hereby granted' LICENSE; then
  pass "LICENSE 含标准 MIT 许可句"
else
  failed "LICENSE 缺 'Permission is hereby granted'（不是完整 MIT 模板）"
fi

# ---------------------------------------------------------------- 4/8 CI 存在且含 make check
section "4/8 CI 工作流（存在 + make check）"
CI_FILE=".github/workflows/ci.yml"
if [ ! -f "$CI_FILE" ]; then
  failed "缺 $CI_FILE"
elif grep -q 'make check' "$CI_FILE"; then
  pass "$CI_FILE 存在且调用 make check"
else
  failed "$CI_FILE 未调用 make check（门禁没进 CI）"
fi

# ---------------------------------------------------------------- 5/8 CI 跨平台
section "5/8 CI 跨平台构建（windows / darwin）"
if [ -f "$CI_FILE" ] && grep -q 'GOOS' "$CI_FILE"; then
  pass "$CI_FILE 含 GOOS 交叉构建"
else
  failed "$CI_FILE 缺 GOOS 交叉构建（windows / darwin 未覆盖）"
fi

# ---------------------------------------------------------------- 6/8 CI 文档门禁
section "6/8 CI 文档门禁（make docs-check）"
if [ -f "$CI_FILE" ] && grep -q 'make docs-check' "$CI_FILE"; then
  pass "$CI_FILE 调用 make docs-check"
else
  failed "$CI_FILE 未调用 make docs-check"
fi

# ---------------------------------------------------------------- 7/8 占位符
section "7/8 占位符扫描（<HOLDER> / TODO）"
SCAN_FILES=()
for f in LICENSE CONTRIBUTING.md CODE_OF_CONDUCT.md SECURITY.md; do
  if [ -f "$f" ]; then SCAN_FILES+=("$f"); fi
done
if [ "${#SCAN_FILES[@]}" -eq 0 ]; then
  warn "占位符扫描无对象（根文档缺失）"
else
  HITS="$(grep -nH '<HOLDER>\|TODO' "${SCAN_FILES[@]}" 2>/dev/null || true)"
  if [ -z "$HITS" ]; then
    pass "无占位符（发布前无需替换）"
  else
    pass "占位符扫描完成：命中项以 WARN 列出（不阻断）"
    while IFS= read -r line; do
      if [ -n "$line" ]; then warn "占位符待替换: $line"; fi
    done <<< "$HITS"
  fi
fi

# ---------------------------------------------------------------- 8/8 Go 协议头
section "8/8 Go 协议头（Copyright 必须为 MIT）"
# 只扫入库源码：工作区里 gitignored 的临时/运行态目录（.git、.verify-gocache-*、
# .verify-modcache-*、.tmp-gotmp、.tmp*、.gocache-*、.kore-local-* 等）不属于发布资产，
# 第三方依赖的非 MIT 头不得计入本仓门禁；干净树（git archive HEAD）不含这些目录，
# 显式 -prune 后工作区与干净树口径一致（prune 名单见 non_mit_go_files）。
GO_BAD=0
while IFS= read -r f; do
  if [ -n "$f" ]; then
    failed "Go 文件头部含 Copyright 但非 MIT: $f"
    GO_BAD=$((GO_BAD + 1))
  fi
done < <(non_mit_go_files ".")
if [ "$GO_BAD" -eq 0 ]; then
  pass "全部入库 *.go 头部未发现非 MIT 协议声明（已排除 gitignored 临时/运行态目录）"
fi

# ---------------------------------------------------------------- 汇总
printf '\n'
printf 'oss-check: %d pass, %d warn, %d fail\n' "$PASS" "$WARN" "$FAIL"
if [ "$FAIL" -gt 0 ]; then
  printf '结果: 门禁未通过（%d FAIL）\n' "$FAIL"
  exit 1
fi
if [ "$WARN" -gt 0 ]; then
  printf '结果: 门禁通过（%d WARN 不阻断；发布前必须替换占位符）\n' "$WARN"
else
  printf '结果: 门禁通过\n'
fi
exit 0
