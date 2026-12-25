set -uo pipefail
ROUND=${1:?round a|b}
PORT=${2:?port}
shift 2
PLUGINS=("$@")
BASE=/tmp/kore-g28b2-$ROUND
UNIT=kore-g28b2-$ROUND
KF=/home/kore/kore-pl/kore/bin/kored
SRC=/home/kore/kore-pl
CFG=$BASE/config/config.yaml
URL="http://127.0.0.1:$PORT"
COOKIE=$BASE/cookie.txt

sudo systemctl stop "$UNIT" 2>/dev/null || true
sudo rm -rf "$BASE"
mkdir -p "$BASE"/{config,run,log,index,bin}
cp "$KF" "$BASE/kored"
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
  index_dir: "$SRC/kore-plugins/index"
panel:
  web_plugin_ids: [panel-web]
  default_entry: shell
log:
  level: info
resources:
  enforce: false
CFGEOF
PW=$(head -c 64 /dev/urandom | tr -dc 'A-Za-z0-9' | head -c 18)
printf '%s' "$PW" > "$BASE/admin.pw"; chmod 600 "$BASE/admin.pw"
printf '%s' "$PW" | sudo "$BASE/kored" admin-password --set --stdin --config "$CFG" >"$BASE/admin-password.log" 2>&1
echo "ADMINPW_EXIT=$?"

if [ "$ROUND" = a ]; then
  INSTALL_ALL=(runtime-python ssh-guard waf backup cron db-mysql db-postgres)
else
  INSTALL_ALL=(runtime-python ssh-guard waf backup cron db-postgres db-mysql)
fi
for id in "${INSTALL_ALL[@]}"; do
  ver=$(python3 -c "import json;print(json.load(open('$SRC/kore-plugin-$id/info.json'))['version'])")
  pkg="$SRC/kore-plugin-$id/dist/$id-$ver.tar.gz"
  sha=$(awk '{print $1}' "$SRC/kore-plugin-$id/dist/$id-$ver.tar.gz.sha256")
  cp "$pkg" "$BASE/$id-$ver.tar.gz"
  echo "INSTALL $id@$ver sha=$sha"
  sudo "$BASE/kored" install --config "$CFG" --package "$BASE/$id-$ver.tar.gz" --sha256 "$sha" 2>&1 | tail -6
  echo "INSTALL_EXIT[$id]=${PIPESTATUS[0]}"
done

sudo systemd-run --unit="$UNIT" --property=WorkingDirectory="$BASE" \
  --property=StandardOutput=append:"$BASE/log/kored.log" \
  --property=StandardError=append:"$BASE/log/kored.log" \
  "$BASE/kored" serve --config "$CFG" >/dev/null 2>&1
echo "SYSTEMD_RUN_EXIT=$?"
for _ in $(seq 1 150); do [ "$(curl -s -o /dev/null -w '%{http_code}' "$URL/-/healthz")" = 200 ] && { echo HEALTHZ_READY=1; break; }; sleep 0.2; done
echo "HEALTHZ=$(curl -s -o /dev/null -w '%{http_code}' "$URL/-/healthz")"
echo "SYSTEM_INFO=$(curl -s "$URL/api/v1/system/info")"

LOGIN_CODE=$(curl -s -o "$BASE/login.json" -w '%{http_code}' -c "$COOKIE" -X POST "$URL/api/v1/auth/login" \
  -H 'Content-Type: application/json' -d "{\"username\":\"admin\",\"password\":\"$PW\"}")
echo "LOGIN_CODE=$LOGIN_CODE"
CSRF=$(awk '$6 == "kore_csrf" { print $7 }' "$COOKIE")
echo "CSRF_PRESENT=$([ -n "$CSRF" ] && echo yes || echo no)"

for id in "${PLUGINS[@]}"; do
  code=$(curl -s -o "$BASE/enable-$id.json" -w '%{http_code}' -b "$COOKIE" -c "$COOKIE" \
    -X POST -H "X-Kore-CSRF: $CSRF" "$URL/api/v1/plugins/$id/enable")
  echo "ENABLE[$id]=$code $(head -c 200 "$BASE/enable-$id.json")"
done

if [ "$ROUND" = a ]; then
  code=$(curl -s -o "$BASE/conflict-db-postgres.json" -w '%{http_code}' -b "$COOKIE" -c "$COOKIE" \
    -X POST -H "X-Kore-CSRF: $CSRF" "$URL/api/v1/plugins/db-postgres/enable")
  echo "CONFLICT_ENABLE[db-postgres]=$code $(head -c 300 "$BASE/conflict-db-postgres.json")"
fi

echo "PLUGINS_LIST=$(curl -s -b "$COOKIE" "$URL/api/v1/plugins")"
echo "INSTANCE_${ROUND}_READY"
