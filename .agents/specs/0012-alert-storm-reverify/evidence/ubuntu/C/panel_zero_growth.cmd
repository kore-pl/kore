# isolated instance: /tmp/kore-c6-iso/config.yaml, 127.0.0.1:18787, state/run/log under /tmp/kore-c6-iso/
curl -sS -b cookies.txt -o panel_before.json http://127.0.0.1:18787/api/v1/alerts
for ep in plugins system/metrics system/info; do for i in $(seq 1 10); do curl -sS -b cookies.txt -o /dev/null http://127.0.0.1:18787/api/v1/$ep; done; done
curl -sS -b cookies.txt -o panel_after.json http://127.0.0.1:18787/api/v1/alerts
python3 -c 'import json;a=json.load(open("panel_before.json"));b=json.load(open("panel_after.json"));print("panel_zero_growth=",a["count"]==b["count"]==0 and a["unread"]==b["unread"]==0)'
