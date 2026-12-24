curl -sS -m 5 -o /dev/null -w "http_code=%{http_code}\n" http://127.0.0.1:8787/-/healthz
