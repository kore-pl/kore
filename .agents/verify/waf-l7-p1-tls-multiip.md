# WAF L7 P1 TLS + 多 IP 真机 E2E 验收报告（task-75 / waf-tls-e2e）

> owner：`waf-tls-e2e`（独立实测 agent）· 时间：2026-12-01 02:00–02:08 +08
> 工作区：`/home/pt/Work/GolandProjects/kore-pl/kore`（本报告唯一写域）；被测插件仓：`kore-plugin-site`、`kore-plugin-waf`。
> 被测：kore HEAD `b8608c1370a6baf36cca26d9618456df11334a33` 构建的 `kored 0.1.15` + `site-0.10.1`（`aa594e9a…`）+ `waf-0.8.2`（`531bbc5b…`）。
> 依据：`AGENTS.md` G-29、ADR-0068 §3.9（含 2026-12-01 §15 覆盖度口径注）、`.agents/verify/waf-l7-p1-e2e.md`、`.agents/verify/p1-s1.md`、`kore-plugin-waf/info.json`、`internal/wafop/{p1,p1dump,l7}.go`、`kore-plugin-site/{render,ssl}.go`。
> 执行契约：真容器 / 真 nginx / 真 TLS / 真状态码；宿主 8787 与主运行态零改动；只提交本文件，不 push、不 amend、不 `git add .`。

## 0. 结论（先给结果）

**task-75 全部验收项 PASS，无 P0 / P1。** 在 debian:12 容器内用 HEAD `b8608c1` 构建的 kored + `site 0.10.1` + `waf 0.8.2`，真实创建 HTTP:8080 与 TLS:8443 两站点；`p1Enable` HTTP 200、覆盖度 2/2；HTTP/HTTPS 两协议上 sqlmap→403、正常→200、`/.git/config`→444；CC `rate=2 burst=1 status=503` 在 127.0.0.2 / 127.0.0.3 间按 `$binary_remote_addr` 正确隔离；TLS 握手（TLSv1.3/TLSv1.2）与 SNI 选择均以证书主体为证；TLS vhost 缺 include 的负例真返回 `E_UNSUPPORTED` 且回滚零残留、还原后重新启用 200。发现 4 条 P2（均为产品能力/可观测性，不阻断本卡）。

| 验收项 | 结果 | 关键证据 |
| --- | --- | --- |
| 3 制品挂载 + 自算 sha | **PASS** | kored `8b7720…`；site `aa594e…`（2969481 B）；waf `531bbc…`（3002035 B），与 sidecar 逐字一致 |
| 两站点 + TLS server 内 include 位置 | **PASS** | `nginx -T` 第 211–232 行：`listen 8443 ssl` → SSL 块 → `include …kore-waf-*.inc;` → `root` |
| 覆盖度 2/2 | **PASS** | `p1Status` / `p1Enable` 均 `coverage={expected:2,actual:2,inc_sections:1,matched:true}` |
| `p1Enable` 成功 | **PASS** | HTTP 200，`applied/verified/applied=true`，两文件 231 B / 281 B，五步全 ok |
| HTTP/HTTPS 拦截矩阵 | **PASS** | sqlmap→403、恶意 Referer→403、正常/白名单/无 Referer→200、`/.git/config`→444（curl 52 / 000），两协议一致 |
| CC 多 IP 隔离 | **PASS** | HTTP/HTTPS 各两轮：超速 IP 序列 `200 200 503×8`，限速内 IP `200×10` |
| TLS 握手 + SNI | **PASS** | curl TLSv1.3；`openssl s_client -servername tls-waf.test` → CN=tls-waf.test；无 SNI → CN=default-sni.test |
| `nginx -t` / `-T` 退出码 | **PASS** | 适配后、缺 include、还原后、终态均 `0 / 0` |
| 负例：TLS vhost 缺 include | **PASS** | HTTP 501 `E_UNSUPPORTED`，`coverage={2,1,1,false}`、`reverted=true/config_valid=true`、零残留；还原后重新启用 200 |
| 清理 / 8787 零改动 | **PASS** | 容器已删；宿主 8787 仍 401、无 18995；`.kore-local.yaml` sha/mtime 未变；HEAD 未变 |

分级：**P0 = 0，P1 = 0，P2 = 4**（§9）。

## 1. 制品、拓扑与快照

| 项 | 值 |
| --- | --- |
| 宿主工作区 | `/home/pt/Work/GolandProjects/kore-pl/kore`；主实例 8787 全程只读探测（401） |
| kore 代码 | HEAD `b8608c1370a6baf36cca26d9618456df11334a33`（任务期间未提交、未改动） |
| kored | HEAD 现场构建；`kored 0.1.15 / 协议 kore.plugin.v1`；sha256 `8b77203479c303a9a195aa548759d66a9bbd410a698d2f83661f390db5386338` |
| site 包 | `site-0.10.1.tar.gz`，2969481 B，sha256 `aa594e9a8af8841851affbb85e6d31fe6066d660c22b5ef0f90d686e33958217`（与 `dist/*.sha256` 一致；包内 `info.json` version 0.10.1、size_bytes 2969481） |
| waf 包 | `waf-0.8.2.tar.gz`，3002035 B，sha256 `531bbc5bcc351c2edbbff106f690a1ea77e329b669373af5a27bea82189ba71f`（与 sidecar 一致；包内 version 0.8.2、size_bytes 3002035、20 条 root_actions） |
| 容器 | `kore-waf-tls-e2e`，ID `695733fb4970a69566d50d04e58017aec1a610a2277e66c26144019a736ea8de` |
| 镜像 | `debian:12`，digest `sha256:1d04200c2ece1d4d75a2a6f8e11ebce7d86a2ae28b34bb2c9cbb3ee9f4953e75` |
| 容器内系统 | Debian GNU/Linux 12 (bookworm)；`nginx/1.22.1`；`curl 7.88.1`；`OpenSSL 3.0.22`；`jq 1.6`；root 操作 |
| 端口 | kored `127.0.0.1:18995`（容器内）；nginx 默认站 `:80` + HTTP 站点 `:8080` + TLS 站点 `:8443`；**无 `-p` 宿主端口映射** |
| 隔离 | kored state/run/log 全在容器 `/tmp/e2e/{state,run,log}`；证书在 `/tmp/e2e/state/ssl/`；宿主只构建 kored 到 `/tmp/kore-waf-tls-e2e/`，验收后删除 |

宿主构建命令（exit 0）：

```text
CGO_ENABLED=0 GOAMD64=v1 GOFLAGS= \
  go build -trimpath -buildvcs=false \
  -ldflags="-s -w -X main.version=0.1.15" \
  -o /tmp/kore-waf-tls-e2e/kored ./cmd/kored
# BUILD_EXIT=0
# kored version → 0.1.15 / kore.plugin.v1
# sha256=8b77203479c303a9a195aa548759d66a9bbd410a698d2f83661f390db5386338
```

制品 sha 为本轮**宿主实算**（`sha256sum`），非引用旧报告：

```text
aa594e9a…  site-0.10.1.tar.gz   2969481 B
531bbc5b…  waf-0.8.2.tar.gz     3002035 B
```

## 2. 容器、依赖与安装（命令 + 退出码）

| # | 命令（宿主或容器内，已注明） | 退出码 / 观测 |
| --- | --- | --- |
| 1 | `docker run -d --name kore-waf-tls-e2e --hostname kore-tls-e2e debian:12 sleep infinity` | 0 |
| 2 | `apt-get update -qq && apt-get install -y -qq nginx curl passwd procps jq openssl ca-certificates` | 0；`nginx/1.22.1`、`curl 7.88.1`、`openssl 3.0.22` |
| 3 | 自签证书：`openssl req -x509 -newkey rsa:2048 -nodes -days 2 … -subj "/CN=tls-waf.test" -addext "subjectAltName=DNS:tls-waf.test"`（另生成 `default-sni.test` 供 SNI 对照） | 0；`notAfter=Dec 2 18:01:59 2026 GMT` |
| 4 | 拷贝制品：`kored → /usr/local/bin/kored`；`site-0.10.1.tar.gz`、`waf-0.8.2.tar.gz` → `/pkg/` | 0 |
| 5 | `kored install --config /tmp/e2e/config.yaml --package /pkg/site-0.10.1.tar.gz --sha256 aa594e…` | 0；`installed site 0.10.1` |
| 6 | `kored install … --package /pkg/waf-0.8.2.tar.gz --sha256 531bbc…` | 0；`installed waf 0.8.2` |
| 7 | `nginx`（默认配置启动） | 0；`GET /`→200 |
| 8 | `KORE_FILE_WRITE_ALLOW_DIRS=/tmp/e2e/state/ssl kored serve --config /tmp/e2e/config.yaml` | `kore ready pid=3588 version=0.1.15 addr=127.0.0.1:18995`；`/-/healthz`→200 |
| 9 | `POST /api/v1/auth/login`（凭据从 `<state>/initial-admin-credential` 读取，值未落档、未打印） | **200**；`{"authenticated":true}`；下发 session/CSRF cookie |
| 10 | `POST /api/v1/plugins/site/enable`；`POST /api/v1/plugins/waf/enable` | **200 / 200**；site `state=ready pid=…`，waf lazy 待首次调用 |
| 11 | 插件系统用户 | `kore-site` uid 999 / `kore-waf` uid 998 均由内核创建（Debian 12 的 `useradd` 属 `passwd` 包，无独立 `shadow` 包） |

> 说明（dev 实例边界，非产品缺陷）：`kored serve` 手工启动不自动推断证书白名单，必须注入 `KORE_FILE_WRITE_ALLOW_DIRS=<证书目录>`；正式安装脚本会把它写入 systemd unit（`scripts/install.sh:153`、`scripts/install-service.sh:68`）。未注入时 `site.bindSSL` 返回 400 `E_INVALID`「证书目录白名单为空」（§9 P2-3）。

## 3. 两站点创建与 TLS vhost 渲染

### 3.1 HTTP:8080（`site.create`，产品原样）

```json
{"domain":"http-waf.test","port":8080}
```

响应 HTTP 200：`applied=true,test_passed=true,reloaded=true`，默认根 `/var/www/http-waf.test`。落盘 vhost：

```nginx
server {
    listen 8080;
    server_name http-waf.test;
    include /etc/nginx/conf.d/kore-waf-*.inc;
    root /var/www/http-waf.test;
    …
}
```

### 3.2 HTTPS 站点：产品渲染 + 8443 适配（差量披露）

`site.create {"domain":"tls-waf.test","port":8443}`（HTTP 200）后 `site.bindSSL {"domain":"tls-waf.test",…,"force_https":false}`（HTTP 200，`ssl_bound=true,test_passed=true,reloaded=true`）。产品渲染的 TLS vhost 如下（**原样**）：

```nginx
server {
    listen 8443;                     # 站点 HTTP 端口
    server_name tls-waf.test;
    # >>> kore-site:ssl >>>
    listen 443 ssl;                  # site 0.10.1 的 TLS 监听固定 443
    ssl_certificate "/tmp/e2e/state/ssl/tls-waf.test.crt";
    ssl_certificate_key "/tmp/e2e/state/ssl/tls-waf.test.key";
    ssl_protocols TLSv1.2 TLSv1.3;
    …
    # <<< kore-site:ssl <<<
    include /etc/nginx/conf.d/kore-waf-*.inc;
    root /var/www/tls-waf.test;
    …
}
```

`site.bindSSL` 把 TLS 监听硬编码为 443（`kore-plugin-site/render.go:66`、`parse.go:144`），无法直接得到任务要求的 `HTTPS:8443`。为在 8443 上做**真 TLS 监听**，对本 vhost 做且仅做 2 行差量（已在容器内、已披露）：

```diff
-    listen 8443;
     server_name tls-waf.test;
     # >>> kore-site:ssl >>>
-    listen 443 ssl;
+    listen 8443 ssl;
```

适配后 `nginx -t` exit 0、`nginx -s reload` exit 0；`HTTP:8080`→200、`HTTPS:8443`→200（自签 + `-k`）。include 位置与数量未动。产品原样渲染副本另存对照（容器销毁前已记录，见上）。

> 该适配是测试夹具，不是产品能力：任何 site 业务调用都会按 v2 模板重渲染并把它覆盖（§9 P2-2 有实证）。**Workaround 过期条件：site 支持自定义 TLS 端口，或所有验证改用 443。**

### 3.3 `nginx -T`：TLS server 内 include 位置与覆盖度

`nginx -T` exit 0；dump 中 TLS vhost 段（行号为 dump 实际行号）：

```text
211: # configuration file /etc/nginx/conf.d/kore-site-tls-waf.test.conf:
214: server {
215:     server_name tls-waf.test;
217:     listen 8443 ssl;
218:     ssl_certificate "/tmp/e2e/state/ssl/tls-waf.test.crt";
219:     ssl_certificate_key "/tmp/e2e/state/ssl/tls-waf.test.key";
220:     ssl_protocols TLSv1.2 TLSv1.3;
…
225:     # <<< kore-site:ssl <<<
226:     include /etc/nginx/conf.d/kore-waf-*.inc;
227:     root /var/www/tls-waf.test;
228:     index index.html;
```

位置判据：include 在 `listen … ssl` 与整个 TLS 块之后、`root` 与任何 `location` 之前，满足 ADR-0068 §3.2。逐 vhost 计数（dump 段内统计）：

| vhost | `server {` 块数 | 固定 include 行数 |
| --- | --- | --- |
| `/etc/nginx/conf.d/kore-site-http-waf.test.conf` | 1 | 1 |
| `/etc/nginx/conf.d/kore-site-tls-waf.test.conf` | 1 | 1 |
| **合计（覆盖度 expected / actual）** | **2** | **2** |

覆盖度产品口径（`p1Status`，P1 未启用时）：

```json
{"pair":"none","enabled":false,"coverage":{"expected":2,"actual":2,"inc_sections":0,"matched":true}}
```

## 4. 正向 `p1Enable`：HTTP 200、覆盖 2/2

请求：

```json
{"uaPatterns":["sqlmap"],"blockScanners":["/.git/"],"refererAllow":["good.example.com"],"confirm":true}
```

响应 **HTTP 200**：

```json
{"applied":true,"enabled":true,"verified":true,"reverted":false,"config_valid":true,"pair":"both",
 "maps":{"exists":true,"size":231,"sha256":"ec57f3012661074684005dbc4969963330d2a06993490975a9676f2a6f4914d9","marker_present":true},
 "server":{"exists":true,"size":281,"sha256":"46eb2f042642f48b7efc0649144d8c568aed767e2e2f2644abab0e2ae19554b4","marker_present":true},
 "coverage":{"expected":2,"actual":2,"inc_sections":1,"matched":true},
 "steps":[
  {"action":"waf-p1-maps-write","ok":true},
  {"action":"waf-p1-server-write","ok":true},
  {"action":"nginx-test","ok":true},
  {"action":"nginx-dump","ok":true,"detail":"两 marker 在位、map 定义唯一、执行面覆盖 2/2 个 server 块"},
  {"action":"nginx-reload","ok":true}]}
```

`nginx -T` 复核（终态 dump）：

| 指标 | 实测 |
| --- | --- |
| maps marker `# kore-waf-p1-maps v1` | 1 次 |
| server marker `# kore-waf-p1-server v1` | 1 次 |
| `$kore_waf_ua_block` map 定义 | 1 次 |
| `$kore_waf_scan_block` map 定义 | 1 次 |
| 执行面 `.inc` 文件段（辅助字段 `inc_sections`） | 1 段 |
| site vhost 固定 include 行 | 2 行（2/2） |

> `.inc` 段数固定为 1 不参与判据——这是 ADR-0068 §15 对 `nginx -T`「同一被 include 文件只输出一段」的修正口径；本轮再次实机复现（2 行 include / 1 段）。

## 5. HTTP / HTTPS 真流量矩阵

客户端均在容器内；HTTPS 使用 `-k` + `--resolve tls-waf.test:8443:127.0.0.1`（真 SNI）；HTTP 使用 `Host: http-waf.test`。`444` 在 curl 侧表现为 `http_code=000` + `curl exit 52`（连接被 nginx 直接关闭，无响应行）。

| 场景 | 请求要点 | HTTP:8080 | HTTPS:8443 |
| --- | --- | --- | --- |
| 正常 UA | `-A "Mozilla/5.0" /` | **200** | **200** |
| sqlmap UA | `-A "sqlmap/1.7" /` | **403** | **403** |
| 恶意 Referer | `-e "http://evil.example.net/x"` | **403** | **403** |
| 白名单 Referer | `-e "http://good.example.com/page"` | **200** | **200** |
| 无 Referer | `-A "Mozilla/5.0" /` | **200** | **200** |
| 目录扫描 | `GET /.git/config` | **444**（000 / exit 52） | **444**（000 / exit 52） |
| 正常静态页 | `GET /` | **200** | **200** |

启用前基线（P1 未启用）：`HTTP 8080 normal=200`、`HTTPS 8443 normal=200`；未启用时不误伤。还原/重新启用后终态冒烟（每探针换源 IP 以避开 CC 桶）：HTTP `200 / 403 / 000(52)`、HTTPS `200 / 403 / 000(52)`，与上表一致。

## 6. CC 多 IP：`l7.enable(rate=2,burst=1,status=503)`

请求：

```json
{"rate":2,"burst":1,"status":503,"confirm":true}
```

响应 **HTTP 200**：`applied=true,verified=true,enabled=true`，片段 209 B、sha256 `85d80bb64b16ca3516ef7ea7f2c8aaf3c524641a118eff7bf6a0aec3aaf26f80`，`rate=2/burst=1/status=503`；`nginx -t` exit 0。落盘片段（http 上下文）：

```nginx
# kore-waf-cc v1 - generated by kore-plugin-waf (nginx.waf.v1); do not edit
limit_req_zone $binary_remote_addr zone=kore_waf_cc:10m rate=2r/s;
limit_req zone=kore_waf_cc burst=1 nodelay;
limit_req_status 503;
```

客户端源 IP 用 `curl --interface 127.0.0.2 / 127.0.0.3` 指定（容器内 loopback 别名）。每轮前空闲 3s 排空桶；超速轮为 10 次**连续**请求，限速轮为 10 次、每次间隔 600ms（1.67 req/s < 2 req/s）。状态序列与分布：

| 协议 | 源 IP / 节奏 | 10 次状态序列 | 分布 |
| --- | --- | --- | --- |
| HTTP:8080 | 127.0.0.2 · 连续 | `200 200 503 503 503 503 503 503 503 503` | 200×2 / **503×8** |
| HTTP:8080 | 127.0.0.3 · 600ms | `200 200 200 200 200 200 200 200 200 200` | **200×10** |
| HTTPS:8443 | 127.0.0.2 · 连续 | `200 200 503 503 503 503 503 503 503 503` | 200×2 / **503×8** |
| HTTPS:8443 | 127.0.0.3 · 600ms | `200 200 200 200 200 200 200 200 200 200` | **200×10** |

结论：超速 IP 被限到 503、另一 IP 同时保持 200，两协议一致 ⇒ 限速确实按 `$binary_remote_addr` 每源 IP 独立计数，HTTP 与 HTTPS 共用同一 IP 桶。`l7.status` 回读 `enabled=true`、`contains_marker=true`、参数 2/1/503。

## 7. TLS 握手、SNI 与 `-t/-T` 退出码

### 7.1 curl / openssl 握手

```text
$ curl -skv --resolve tls-waf.test:8443:127.0.0.1 https://tls-waf.test:8443/
* SSL connection using TLSv1.3 / TLS_AES_256_GCM_SHA384
*  subject: CN=tls-waf.test
```

```text
$ echo | openssl s_client -connect 127.0.0.1:8443 -servername tls-waf.test \
      -CAfile /tmp/e2e/state/ssl/tls-waf.test.crt
subject=CN = tls-waf.test
issuer=CN = tls-waf.test
New, TLSv1.3, Cipher is TLS_AES_256_GCM_SHA384
Verify return code: 0 (ok)

$ echo | openssl s_client -connect 127.0.0.1:8443 \
      -CAfile /tmp/e2e/state/ssl/default-sni.test.crt        # 不带 -servername
subject=CN = default-sni.test
issuer=CN = default-sni.test
New, TLSv1.3, Cipher is TLS_AES_256_GCM_SHA384
Verify return code: 0 (ok)

$ echo | openssl s_client -connect 127.0.0.1:8443 -servername tls-waf.test -tls1_2
New, TLSv1.2, Cipher is ECDHE-RSA-AES128-GCM-SHA256
```

SNI 判据：同一 8443 端口上，带 `-servername tls-waf.test` 返回站点证书，不带 SNI 落到 `default_server` 夹具证书；证明 TLS 虚拟主机确实按 SNI 选择，且站点证书链在该 SNI 下校验通过（verify 0）。TLS1.2 强制协商成功，符合 site 固定 `TLSv1.2 TLSv1.3` 的配置（该次未带 CAfile，`verify 18` 为自签预期，不是失败）。

> SNI 对照用的 `zz-sni-default.conf` 是**测试夹具**（手写、非 site 管理、无 WAF include），只用于证明 SNI 选择；验收后已连同容器删除，不参与 P1 覆盖度。

### 7.2 `nginx -t` / `nginx -T` 退出码

| 时点 | `nginx -t` | `nginx -T` |
| --- | --- | --- |
| 8443 适配后 | 0 | 0 |
| 负例前（TLS vhost 已删 include） | 0 | 0 |
| 还原 include 后 | 0 | 0 |
| 终态（P1 + CC 均在位） | 0 | 0 |

`-t` 只证明可解析；生效性以 `-T` 的 marker/唯一性/覆盖度与真实状态码为准（ADR-0068 §3.9）。

## 8. 负例：TLS vhost 缺 include → 覆盖度门 `E_UNSUPPORTED` 并还原

步骤（P1 先 `p1Disable` 至干净态；只改 TLS vhost，删除其固定 include 行）：

1. `p1Disable {"confirm":true}` → **200**，两文件删除、`pair=none`、`nginx -t` exit 0。
2. `sed -i '/include …kore-waf-\*\.inc;/d' /etc/nginx/conf.d/kore-site-tls-waf.test.conf` → TLS vhost include 行数 0（HTTP vhost 仍 1）。
3. `nginx -t` exit 0、`nginx -T` exit 0（缺 include 仍是合法配置——正是第 3 道门存在的理由）。
4. `p1Enable` 同参 → **HTTP 501 `E_UNSUPPORTED`**：

```json
{"code":"E_UNSUPPORTED",
 "detail":{"reverted":true,"config_valid":true,"verified":false,"pair":"none",
  "coverage":{"expected":2,"actual":1,"inc_sections":1,"matched":false},
  "steps":[maps-write ok, server-write ok, nginx-test ok, nginx-dump false,
           server-delete ok, maps-delete ok, nginx-test ok]}}
```

message 明确「site vhost 的 2 个 server 块中只有 1 个写了固定 include」；`nginx -s reload` 未执行。失败后 `ls /etc/nginx/conf.d/kore-waf-p1-*` → 无残留；`reverted=true`、回滚后 `-t` 通过。

5. 还原 TLS vhost 的 include 行 → `nginx -t` 0 → `nginx -s reload` 0 → 再次 `p1Enable` → **HTTP 200**，`coverage={2,2,1,true}`，与 §4 一致。

这条负例同时验证了 ADR-0068 §3.9 门 3 的第③项与 §3.10 的「还原 + 不 reload + 结构化报错」。

## 9. 问题分级（P0–P2）

### P0（发布阻断）

**无。**

### P1（功能可用性）

**无。**

### P2（不阻断，能力/可观测性）

| 编号 | 事实 | 影响 / 建议 |
| --- | --- | --- |
| P2-1 | `site.bindSSL` 的 TLS 监听硬编码 `listen 443 ssl`（`render.go:66`；`parse.go:144` 注释同口径）；`site.create {port:8443}` + `bindSSL` 得到的是「8443 明文 + 443 TLS」两个 listen，不能直接得到 8443 TLS | 自定义 HTTPS 端口（本卡要求的 8443）必须手工改 listen，产品能力缺失；建议 `site.create`/`bindSSL` 增加受控的 TLS 端口参数，或文档显式声明「TLS 固定 443」 |
| P2-2 | 任何 site 业务方法都会触发 v2 幂等重渲染；对 §3.2 的手工 8443 适配，`site.list` 一次调用即把 vhost 恢复为 `listen 8443;` + `listen 443 ssl;`（diff 实证） | 适配不持久：重渲染后 HTTPS:8443 立即失效（`curl exit 35`，端口回到明文 200），HTTPS:443 仍 200。Workaround 必须带过期条件；建议 P2-1 修复前不要把改 listen 当成部署手段 |
| P2-3 | 手工 `kored serve`（非安装脚本）不注入 `KORE_FILE_WRITE_ALLOW_DIRS` 时，`site.bindSSL` 返回 400 `E_INVALID`「ssl_certificate 证书目录白名单为空（内核须按实际 data/ssl 注入，fail-closed）」 | 正式安装会写 unit（`scripts/install.sh:153`），但错误文案未点名环境变量，开发/手工实例排障成本高；建议 hint 直接给出 `KORE_FILE_WRITE_ALLOW_DIRS=<cert dir>` |
| P2-4 | P1 未启用 / 已关闭时，`p1Status` 仍报 `coverage={expected:2,actual:2,matched:true}`（因为统计的是 site vhost 的 include 行），同时 `pair=none, enabled=false` | 字段可读性：`coverage.matched=true` 易被误读为「防护已覆盖」；建议 disabled 时把 coverage 标为 `n/a` 或加 `applies_to_enabled` 语义说明 |

## 10. 诚实边界（本报告不覆盖什么）

1. **版本绑定**：只对 kore HEAD `b8608c1`、`site 0.10.1 @aa594e…`、`waf 0.8.2 @531bbc…` 负责；任务期间仓库存在其它 agent 的未提交/未跟踪文件，与本报告无关。
2. **HTTPS:8443 是「产品渲染 + 2 行适配」**：`site 0.10.1` 的 TLS 监听固定 443；§3.2 的产品原样渲染与改后内容都贴出，8443 的 TLS 断言只对改后的容器有效。SNI 对照的 `default-sni.test` 默认站是测试夹具。
3. **单容器、root 直跑**：debian:12 单容器；kored 以 root 直接执行 root_actions；无 systemd / cgroup 委派 / SELinux / AppArmor；systemd unit 注入路径未在本容器验证。
4. **多 IP 是 loopback 别名**：127.0.0.2 / 127.0.0.3 是同一 netns 的源地址别名，RTT ≈ 0；只证明 nginx 按 `$binary_remote_addr` 分桶，不等价于真实跨主机/代理场景（例如反代后全部客户端共享代理 IP 的经典问题未覆盖）。
5. **CC 是单轮分布不是长稳压测**：每轮 10 请求、轮前 3s 排空；未测并发连接、突发更大 burst、IPv6、`limit_req_status` 429 分支。
6. **444 的观测口径**：curl 看到 `http_code=000` + exit 52；表里同时给两者，避免把「连接被关闭」误读为「没请求」。
7. **只测 nginx 片段链路**：未接 nft / ModSecurity / Coraza；WAF 的 L3/L4 数据面不在本卡。
8. **未跑 `make check`**：本报告是运行态 E2E，不是代码质量门禁报告；仓库 HEAD 与工作树未因本任务改变（除本文件）。
9. **负例只做一种**：TLS vhost 缺 include 的覆盖度 2/1；未做「重复 map → E_CONFLICT」「坏配置 → E_UPSTREAM」「reload 失败」等其它门（已由 `waf-l7-p1-e2e.md` §10.3 在 HTTP 站点上覆盖，本轮不重复）。
10. **手工改动都在容器内**：证书、vhost 适配、SNI 夹具、负例删 include 均为容器内操作；容器销毁后无残留。

## 11. 清理与 G-29 声明

- 关闭链路：`p1Disable` → **200**（两文件删除、`pair=none`、`-t` 0）；`l7.disable` → **200**（`kore-waf-cc.conf` 删除、`-t` 0、reload 0）；`/etc/nginx/conf.d/kore-waf-*` 无残留。
- `docker rm -f kore-waf-tls-e2e` → exit 0；`docker ps -a` 无 `kore-waf*` 容器。
- 宿主临时目录 `/tmp/kore-waf-tls-e2e` 与探针文件已删除。
- **本轮是否改动主实例运行态配置：否。** 未写 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored`；宿主 8787 仍监听并返回 **401**；宿主无 18995 监听；`.kore-local.yaml` sha256 `9d5de744fb685f4f569b6819b4c3e122e98f99e591db09fb68afda4ba43bd56e`、mtime `2026-11-25 20:15:44 +08`（早于本任务）；HEAD 仍 `b8608c1`。
- 容器无 `-p` 端口映射；所有请求都在容器内发起。

## 12. 提交

仅提交本文件（精确路径，不 push、不 amend、不 `git add .`）：

```text
git commit -m "[agent:waf-tls-e2e] docs(verify): task-75 WAF P1 TLS 多 IP 真机 E2E" \
  -- .agents/verify/waf-l7-p1-tls-multiip.md
```

提交 sha 见本轮回报与 `git log -- .agents/verify/waf-l7-p1-tls-multiip.md`。

---

**一句话结论**：真容器/真 nginx/真 TLS 下，`site 0.10.1` 的固定 include 在 TLS server 内位置正确、`p1Enable` 覆盖度 2/2，HTTP/HTTPS 两协议的 sqlmap→403、正常→200、扫描→444 全部成立；CC `rate=2 burst=1` 按 `$binary_remote_addr` 让超速 IP 503×8、另一 IP 200×10；TLS 握手与 SNI 以证书主体为证；TLS vhost 缺 include 真返回 `E_UNSUPPORTED` 且回滚零残留、还原后重新启用 200。P0=0、P1=0，P2 四条（TLS 端口硬编码 443、重渲染覆盖手工适配、dev 启动需注入证书白名单、disabled 时 coverage 语义易误读），不阻断本卡。
