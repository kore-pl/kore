#!/usr/bin/env bash
# kore `make check` 聚合门禁的 Go 缓存回退片段（由 check recipe 首位 source，不外溢其它 target）
#
# 沙箱里默认 GOCACHE / GOPATH / GOMODCACHE（如 ~/.cache/go-build、~/go）可能是只读挂载：
# 依赖解析 / 编译期写缓存失败会被误记成门禁失败（并非测试断言红）。仅当变量未被显式
# 指定（未 export，显式空值也算外部意图）且探测到对应目录不可写时，回退到本仓工作区内
# 可写目录（.tmp 已 gitignore）；外部显式设置的 GOCACHE / GOPATH / GOMODCACHE 一律原样尊重。
# 判据本体零改动：21 段仍按原命令逐段真跑。逻辑与 presets-check.sh / race-gate-check.sh
# 同构，仅回退目录与 INFO 标签不同。
#
# 本文件是「被 source 的片段」：export 作用于调用者的 shell，从而对同一条 check recipe
# 后续所有段（含 $(MAKE) 子进程）可见；末尾始终返回 0，不影响 fail 聚合。

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

writable_dir() {
  local dir="$1" probe
  [ -n "$dir" ] || return 1
  mkdir -p "$dir" 2>/dev/null || return 1
  probe="$dir/.cache-fallback-probe.$$"
  if ( : > "$probe" ) 2>/dev/null; then
    rm -f "$probe" 2>/dev/null || true
    return 0
  fi
  return 1
}

if command -v go >/dev/null 2>&1; then
  if [ -z "${GOCACHE+x}" ] && ! writable_dir "$(go env GOCACHE 2>/dev/null || true)"; then
    GOCACHE="$ROOT/.tmp/gocache-check"
    mkdir -p "$GOCACHE"
    export GOCACHE
    echo "[INFO] 默认 GOCACHE 不可写，make check 回退工作区缓存: $GOCACHE"
  fi
  if [ -z "${GOPATH+x}" ] && ! writable_dir "$(go env GOPATH 2>/dev/null || true)"; then
    GOPATH="$ROOT/.tmp/gopath-check"
    mkdir -p "$GOPATH"
    export GOPATH
    echo "[INFO] 默认 GOPATH 不可写，make check 回退工作区 GOPATH: $GOPATH"
  fi
  if [ -z "${GOMODCACHE+x}" ] && ! writable_dir "$(go env GOMODCACHE 2>/dev/null || true)"; then
    GOMODCACHE="$ROOT/.tmp/gomodcache-check"
    mkdir -p "$GOMODCACHE"
    export GOMODCACHE
    echo "[INFO] 默认 GOMODCACHE 不可写，make check 回退工作区模块缓存: $GOMODCACHE"
  fi
fi

# 作为片段被 source 时始终返回 0（直接执行时也不会非 0）
return 0 2>/dev/null || true
