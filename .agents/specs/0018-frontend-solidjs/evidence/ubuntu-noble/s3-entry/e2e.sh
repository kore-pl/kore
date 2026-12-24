#!/usr/bin/env bash
# ADR-0081 S3 隔离实例 E2E：GET / 的并存入口矩阵。
# 在临时 Ubuntu 24.04 VM 内以 kore 用户运行；独立 config/state/run/log，端口 18891。
set -uo pipefail

BASE=/home/kore/s3e
KF=$BASE/kored
CFG=$BASE/config/config.yaml
COOKIE=$BASE/cookie.txt
PORT=18891
URL="http://127.0.0.1:$PORT"
PW='S3e-Vm-Pass-2026'
PASS=0
FAIL=0
KPID=""

ok() { PASS=$((PASS + 1)); echo "[PASS] $*"; }
bad() { FAIL=$((FAIL + 1)); echo "[FAIL] $*"; }
check() { # 名称 期望 实际
  if [ "$2" = "$3" ]; then ok "$1 = $3"; else bad "$1: 期望 [$2] 实际 [$3]"; fi
}
jget() { # 从 stdin JSON 取点路径，如 panel.entry_url
  python3 -c 'import json,sys
d=json.load(sys.stdin)
for k in sys.argv[1].split("."):
    d=d.get(k) if isinstance(d,dict) else None
print("" if d is None else d)' "$1"
}
status() { curl -s -o /dev/null -w '%{http_code}' "$@"; }

stop_kored() {
  if [ -n "$KPID" ] && kill -0 "$KPID" 2>/dev/null; then
    kill "$KPID"
    for _ in $(seq 1 50); do kill -0 "$KPID" 2>/dev/null || break; sleep 0.2; done
    kill -9 "$KPID" 2>/dev/null || true
    wait "$KPID" 2>/dev/null || true
  fi
  KPID=""
}
start_kored() { # $1 = 日志后缀
  "$KF" serve --config "$CFG" >"$BASE/kored-$1.log" 2>&1 &
  KPID=$!
  for _ in $(seq 1 100); do
    [ "$(status "$URL/-/healthz")" = 200 ] && return 0
    sleep 0.2
  done
  echo "kored 启动失败（$1）："; tail -30 "$BASE/kored-$1.log"
  return 1
}
login() {
  local code
  code=$(status -c "$COOKIE" -X POST "$URL/api/v1/auth/login" -H 'Content-Type: application/json' \
    -d "{\"username\":\"admin\",\"password\":\"$PW\"}")
  check "登录 HTTP" 200 "$code"
}
csrf() { awk '$6 == "kore_csrf" { print $7 }' "$COOKIE"; }
enable_plugin() {
  local act=$1 code
  code=$(status -b "$COOKIE" -c "$COOKIE" -X POST -H "X-Kore-CSRF: $(csrf)" "$URL/api/v1/plugins/panel-web/$act")
  check "POST panel-web/$act HTTP" 200 "$code"
}
write_config() { # $1 = default_entry
  cat >"$CFG" <<EOF
server:
  addr: "127.0.0.1:$PORT"
  socket: "$BASE/run/kore.sock"
auth:
  admin_username: admin
  session_ttl: "12h"
  cookie_secure: "auto"
paths:
  state_dir: "$BASE/state"
  run_dir: "$BASE/run"
  log_dir: "$BASE/log"
  index_dir: "$BASE/index"
panel:
  web_plugin_ids: [panel-web]
  default_entry: $1
log:
  level: info
resources:
  enforce: false
EOF
}

echo "=== 准备隔离实例 $BASE（端口 $PORT） ==="
stop_kored
rm -rf "$BASE"
mkdir -p "$BASE"/{config,run,log,index,bin}
cp /home/kore/kore-src/bin/kored "$BASE/kored"
chmod +x "$BASE/kored"
cp /home/kore/s3e-assets/panel-web-0.1.0.tar.gz /home/kore/s3e-assets/panel-web-0.1.0.tar.gz.sha256 "$BASE/"
write_config panel
printf '%s' "$PW" | "$KF" admin-password --set --stdin --config "$CFG" >/dev/null 2>&1
echo "admin-password 写入 exit=$?"

echo
echo "=== 1) 面板未安装：default_entry=panel 也必须回退主壳 ==="
start_kored phase1 || exit 1
check "未登录 GET / HTTP" 200 "$(status "$URL/")"
login
check "已登录 GET / HTTP（回退 200）" 200 "$(status -b "$COOKIE" "$URL/")"
INFO=$(curl -s -b "$COOKIE" "$URL/api/v1/system/info")
check "panel.default_entry" panel "$(printf '%s' "$INFO" | jget panel.default_entry)"
check "panel.entry_url（未安装应为空）" "" "$(printf '%s' "$INFO" | jget panel.entry_url)"
check "主壳 /assets/index.js 仍在" 200 "$(status "$URL/assets/index.js")"
stop_kored

echo
echo "=== 2) 安装 panel-web 包（停服时经 CLI） ==="
cd "$BASE"
"$KF" install --config "$CFG" --package "$BASE/panel-web-0.1.0.tar.gz" --sha256 "$(awk '{print $1}' "$BASE/panel-web-0.1.0.tar.gz.sha256")"
check "kored install exit" 0 "$?"
start_kored phase2 || exit 1
login
INFO=$(curl -s -b "$COOKIE" "$URL/api/v1/system/info")
check "已安装未启用 entry_url" "" "$(printf '%s' "$INFO" | jget panel.entry_url)"
check "已安装未启用 GET / HTTP" 200 "$(status -b "$COOKIE" "$URL/")"

echo
echo "=== 3) 启用面板：入口出现，GET / 302 到面板 ==="
enable_plugin enable
INFO=$(curl -s -b "$COOKIE" "$URL/api/v1/system/info")
ENTRY=$(printf '%s' "$INFO" | jget panel.entry_url)
check "entry_url" "/plugin-assets/panel-web@0.1.0/index.html" "$ENTRY"
REC=$(curl -s -D - -o /dev/null -b "$COOKIE" "$URL/")
check "GET / 状态码" 302 "$(printf '%s' "$REC" | head -1 | awk '{print $2}')"
check "Location" "/plugin-assets/panel-web@0.1.0/index.html" "$(printf '%s' "$REC" | awk 'tolower($1)=="location:"{print $2}' | tr -d '\r')"
check "未登录 GET / 仍 200（先给登录页）" 200 "$(status "$URL/")"
check "面板入口带会话 200" 200 "$(status -b "$COOKIE" "$URL$ENTRY")"
check "面板入口未登录 401" 401 "$(status "$URL$ENTRY")"
check "面板入口 Content-Type" "text/html; charset=utf-8" "$(curl -s -o /dev/null -w '%{content_type}' -b "$COOKIE" "$URL$ENTRY")"

echo
echo "=== 4) 禁用面板：入口消失，GET / 回退主壳 ==="
enable_plugin disable
INFO=$(curl -s -b "$COOKIE" "$URL/api/v1/system/info")
check "禁用后 entry_url" "" "$(printf '%s' "$INFO" | jget panel.entry_url)"
check "禁用后 GET / HTTP" 200 "$(status -b "$COOKIE" "$URL/")"
enable_plugin enable
stop_kored

echo
echo "=== 5) default_entry=shell：入口存在也不跳转 ==="
write_config shell
printf '%s' "$PW" | "$KF" admin-password --set --stdin --config "$CFG" >/dev/null 2>&1
start_kored phase3 || exit 1
login
INFO=$(curl -s -b "$COOKIE" "$URL/api/v1/system/info")
check "entry_url 仍存在" "/plugin-assets/panel-web@0.1.0/index.html" "$(printf '%s' "$INFO" | jget panel.entry_url)"
check "default_entry" shell "$(printf '%s' "$INFO" | jget panel.default_entry)"
check "GET / 仍是主壳 200" 200 "$(status -b "$COOKIE" "$URL/")"
stop_kored

echo
echo "=== 6) 非法枚举值：serve 退出码 2 ==="
write_config desktop
"$KF" serve --config "$CFG" >"$BASE/kored-invalid.log" 2>&1
check "serve 退出码" 2 "$?"
grep -m2 'panel.default_entry' "$BASE/kored-invalid.log" || true

echo
echo "=== 静态检查：前端产物包含入口与回退文案 ==="
grep -q 'nav.panelFallback' /home/kore/kore-src/web/dist/index.js && ok "bundle 含 nav.panelFallback" || bad "bundle 缺 nav.panelFallback"
grep -q '已回退到主壳' /home/kore/kore-src/web/dist/index.js && ok "bundle 含 panel 回退中文文案" || bad "bundle 缺 panel 回退中文文案"

echo
echo "=== 汇总：PASS=$PASS FAIL=$FAIL ==="
exit $((FAIL > 0))
