set -uo pipefail
BASE=/tmp/kore-pwg28
KF=$BASE/kored
CFG=$BASE/config/config.yaml
PORT=18893
URL="http://127.0.0.1:$PORT"
COOKIE=$BASE/cookie.txt
PW=$(head -c 64 /dev/urandom | tr -dc 'A-Za-z0-9' | head -c 18)
PASS=0; FAIL=0
ok(){ PASS=$((PASS+1)); echo "[PASS] $*"; }
bad(){ FAIL=$((FAIL+1)); echo "[FAIL] $*"; }
check(){ if [ "$2" = "$3" ]; then ok "$1 = $3"; else bad "$1: 期望 [$2] 实际 [$3]"; fi; }
status(){ curl -s -o /dev/null -w '%{http_code}' "$@"; }

sudo systemctl stop kore-pwg28 2>/dev/null || true
sudo rm -rf "$BASE"
mkdir -p "$BASE"/{config,run,log,index,bin}
cp /home/kore/kore/bin/kored "$BASE/kored"
cp /home/kore/kore-plugin-panel-web/dist/panel-web-0.1.0.tar.gz "$BASE/"
cat >"$CFG" <<CFGEOF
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
  default_entry: shell
log:
  level: info
resources:
  enforce: false
CFGEOF
printf '%s' "$PW" > "$BASE/admin.pw"; chmod 600 "$BASE/admin.pw"
printf '%s' "$PW" | sudo "$KF" admin-password --set --stdin --config "$CFG" >/dev/null 2>&1
echo "ADMINPW_EXIT=$?"
PKG_SHA=$(sha256sum "$BASE/panel-web-0.1.0.tar.gz" | awk '{print $1}')
sudo "$KF" install --config "$CFG" --package "$BASE/panel-web-0.1.0.tar.gz" --sha256 "$PKG_SHA" 2>&1 | tail -5
echo "INSTALL_EXIT=${PIPESTATUS[0]}"

sudo systemd-run --unit=kore-pwg28 --property=WorkingDirectory="$BASE" \
  --property=StandardOutput=append:"$BASE/log/kored.log" \
  --property=StandardError=append:"$BASE/log/kored.log" \
  "$KF" serve --config "$CFG" >/dev/null 2>&1
echo "SYSTEMD_RUN_EXIT=$?"
for _ in $(seq 1 150); do [ "$(status "$URL/-/healthz")" = 200 ] && { echo HEALTHZ_READY=1; break; }; sleep 0.2; done
check "healthz" 200 "$(status "$URL/-/healthz")"

LOGIN=$(curl -s -c "$COOKIE" -X POST "$URL/api/v1/auth/login" -H 'Content-Type: application/json' \
  -d "{\"username\":\"admin\",\"password\":\"$PW\"}")
check "登录 HTTP" 200 "$(curl -s -o /dev/null -w '%{http_code}' -c "$COOKIE" -X POST "$URL/api/v1/auth/login" -H 'Content-Type: application/json' -d "{\"username\":\"admin\",\"password\":\"$PW\"}")"
echo "LOGIN_BODY=$LOGIN"
CSRF=$(awk '$6 == "kore_csrf" { print $7 }' "$COOKIE")
check "CSRF cookie 存在" yes "$([ -n "$CSRF" ] && echo yes || echo no)"

check "启用 panel-web HTTP" 200 "$(status -b "$COOKIE" -c "$COOKIE" -X POST -H "X-Kore-CSRF: $CSRF" "$URL/api/v1/plugins/panel-web/enable")"
MAN=$(curl -s -b "$COOKIE" -X POST -H "X-Kore-CSRF: $CSRF" -H 'Content-Type: application/json' -d '{}' "$URL/api/v1/invoke/panel-web/panel-web.manifest")
echo "MANIFEST_BODY_HEAD=$(printf '%s' "$MAN" | head -c 400)"
check "manifest 含 panel.ui.v1" yes "$(printf '%s' "$MAN" | grep -q 'panel.ui.v1' && echo yes || echo no)"
ENTRY="/plugin-assets/panel-web@0.1.0/index.html"
check "面板入口（已登录）" 200 "$(status -b "$COOKIE" "$URL$ENTRY")"
check "面板入口（未登录）" 401 "$(status "$URL$ENTRY")"
check "入口 Content-Type" "text/html; charset=utf-8" "$(curl -s -o /dev/null -w '%{content_type}' -b "$COOKIE" "$URL$ENTRY")"
check "主壳登录页" 200 "$(status "$URL/")"
echo "INSTANCE_PASS=$PASS INSTANCE_FAIL=$FAIL"
echo INSTANCE_READY
exit $((FAIL > 0))
