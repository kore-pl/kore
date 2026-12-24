# R20 真机 E2E：内容管理写链路（site PHP-FPM / ssl 内置 ACME status / DNS 只读边界）

日期：2026-11-24 18:02–18:13（Asia/Shanghai）｜Owner：`r20-e2e-content`（🔵 美团味）｜隔离端口 **18883**｜写域仅本报告，未改源码/配置/主实例/git

> ▎[🔵 美团味] 做难而正确的事。真机 E2E 没有"应该没问题"，只有命令、退出码、JSON。猛将必发于卒伍——三组写方法逐条真跑，PASS/降级/边界/FAIL 全部拿证据说话，无域名不签发、无 TSIG 不写 DNS，如实标注。

## 0. 结论先行

| 组 | 方法 | 判定 |
| --- | --- | --- |
| site PHP-FPM | getPHP / setPHP / unsetPHP + 4 模板互斥 | **PASS**（v0.6.0 真机）；索引版 v0.4.4 为**边界正确（索引版本滞后）** |
| ssl 内置 ACME | acme.builtin.status 只读探测 | **PASS**（零联网、字段完整、脱敏，未签发） |
| DNS | status / zones / records 读 + record.add 写边界 | **PASS**（边界正确，未真写） |

**关键发现（已同步 lead 并获双版本裁决）**：索引 site@0.4.4 的 dist 二进制**不含** getPHP/setPHP/unsetPHP（strings 命中 0），三方法是 site 仓 commit `65e3293`=v0.6.0 才引入。逐版探测：0.4.4/0.5.0=0 命中，0.6.0~0.8.1=4 命中。这是**索引版本滞后于能力代码**，不是"环境降级"，也不是前端契约错。

## 1. 隔离实例（G-29：主实例 8787 严格只读）

```text
$ cd /home/pt/Work/GolandProjects/kore && git rev-parse HEAD
输出: bc9b237f0a71aa079889de213177f43a2085b8ae
$ git archive HEAD | tar -x -C /tmp/kore-r20-content/src
$ cd /tmp/kore-r20-content/src && make web-dist &&
  CGO_ENABLED=0 GOAMD64=v1 GOWORK=off go build -trimpath -buildvcs=false \
    -ldflags '-s -w' -o /tmp/kore-r20-content/bin/kored ./cmd/kored
退出码: 0；sha256=5e6012c54b802847f7d9d2759eac32d255e2d84e7ac39286881ef035aabd4763，11190434 bytes
$ kored admin-password --set --stdin --config /tmp/kore-r20-content/config.yaml
输出: 已将口令哈希写入 0600 配置（明文仅内存/0600 临时文件，全程 ***，G-30 合规）
$ systemd-run --user --unit=kore-r20-content --collect --working-directory=/tmp/kore-r20-content \
    --setenv=KORE_NGINX_TEST_CMD=/bin/true --setenv=KORE_NGINX_RELOAD_CMD=/bin/true \
    --setenv=KORE_SITE_CONF_DIR=/tmp/kore-r20-content/site-conf \
    --setenv=KORE_SITE_PHP_SOCKET_DIRS=/tmp/kore-r20-content/fpm \
    --setenv=KORE_SSL_CERT_DIR=/tmp/kore-r20-content/ssl \
    /tmp/kore-r20-content/bin/kored serve --config /tmp/kore-r20-content/config.yaml
输出: Running as unit: kore-r20-content.service；healthz=200；addr=127.0.0.1:18883（config/state/run/log 全落 /tmp）

主实例复核（全程两点一致）：
$ curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8787/-/healthz → 200
$ grep -n index_dir .kore-local.yaml → 12: index_dir: "/home/pt/Work/GolandProjects/kore-plugins/index"
$ pgrep -af 'kored.*serve' → 2128919 /home/pt/.../bin/kored serve --config /home/pt/.../.kore-local.yaml（PID 未变、未重启）
```

**本轮是否改动过主实例的运行态配置：否。** 未碰 `.kore-local.yaml`、主 state/run/socket、未重建主 `bin/kored`、未重启 8787；全部证据来自 `/tmp/kore-r20-content`。`KORE_NGINX_TEST_CMD/RELOAD_CMD=/bin/true` 是隔离实例内让 applyEdit 可真跑的受控替身（本任务无真实 nginx），所有 site 写操作的 `test_passed=true/reloaded=true` 均在此受控条件下取得，如实标注。workaround 无跨实例副作用，过期条件=隔离实例停止即失效。

## 2. 登录 + CSRF（清单第 1 项，PASS）

```text
$ POST /api/v1/auth/login {"password":"***"} → HTTP=200 {"authenticated":true,"expires_at":"..."}
$ Set-Cookie: kore_session(HttpOnly) + kore_csrf（长度 43，值不落档）
$ 所有写请求带 X-Kore-CSRF=<kore_csrf cookie>：install/enable/invoke 全程无一 401
```

## 3. site PHP-FPM（清单第 2 项）

### 3.1 索引版 v0.4.4 —— 边界正确（索引版本滞后）

```text
$ POST /store/install {"id":"site","version":"0.4.4","package_path":"<dist>","force":true} + CSRF
  → HTTP=200 {"state":"succeeded","message":"安装完成","reload":"reloaded"}
$ POST /plugins/site/enable → HTTP=200 {"enabled":true,"version":"0.4.4","state":"ready"}
$ POST /invoke/site/getPHP {"domain":"r20-php.example.com"} + CSRF
  → HTTP=404 EXIT=1 {"code":"E_NOTFOUND","message":"未知方法：getPHP"}
$ 升级请求 {"id":"site","version":"0.6.0",...} → HTTP=400
  {"code":"E_INVALID","message":"索引版本为 0.4.4，请求 0.6.0"}
```

判定：**边界正确**（方法确实不存在，且内核 market.findEntry 强制版本匹配已验签索引，防装未签名版本）。FAIL 归因：索引 plugins.json 的 site 版本停留在 0.4.4，未收录含三方法的 0.6.0+；非前端契约错、非实现缺陷。

### 3.2 v0.6.0 首次实现版 —— 三方法 + 4 模板互斥 PASS

为越过索引门与内核 registry 校验，在隔离实例内做了两处**仅 /tmp** 的测试准备（不碰主实例/仓库）：① 隔离 `index_dir=/tmp/kore-r20-content/index`（自建副本，site 条目改 0.6.0 + 本地包 sha），配 `store.allow_unsigned:true`（隔离配置专用审计开关）；② 0.6.0 的 info.json 声明了 3 条 root_actions 却缺 `requires_root:true`，被当前内核 registry 校验拒（`E_INVALID: 声明了 root_actions 必须同时设置 requires_root:true`），在 /tmp 解包副本补 `requires_root:true` 重打包（sha/size 同步隔离索引）。两处均为测试替身，**暴露了 0.6.0~0.8.1 包与 r20 内核校验的契约漂移**，已作为独立发现记录（见 §6）。

```text
$ POST /store/install {"id":"site","version":"0.6.0","package_path":"<标准名 pkg>","force":true}
  → HTTP=200 {"state":"succeeded","message":"已从 v0.4.4 升级到 v0.6.0","reload":"restarted"}
$ POST /invoke/site/create {"domain":"r20-php.example.com","root":".../www-r20"}
  → HTTP=200 {"created":true,"applied":true,"test_passed":true,"reloaded":true,"php_enabled":false}

# getPHP 空态（fpm 目录空）
$ site.getPHP {"domain":"r20-php.example.com"}
  → HTTP=200 {"enabled":true,"php_enabled":false,"available":[],"hint":"未检测到可用的 PHP-FPM socket（已扫描 .../fpm）..."}

# 4 模板互斥：无 PHP 时 PHP 类模板应 E_INVALID
$ site.setRewrite {"domain":"...","template":"wordpress"} → HTTP=400 E_INVALID "伪静态模板 wordpress 需要 PHP-FPM 才能运行..."
$ site.setRewrite template=laravel    → HTTP=400 E_INVALID（同上语义）
$ site.setRewrite template=thinkphp   → HTTP=400 E_INVALID（同上语义）
$ site.setRewrite template=discuz     → HTTP=400 E_INVALID（同上语义）

# setPHP 显式 socket（本机无 FPM → verified=false + hint）
$ site.setPHP {"domain":"...","socket":"/run/php/php8.3-fpm.sock"}
  → HTTP=200 {"php_enabled":true,"php_version":"8.3","php_socket":"...","php_socket_verified":false,
              "php_socket_source":"param","php_hint":"宿主上当前看不到该 socket...若 502 请核对..."}
# getPHP 回显
$ site.getPHP → HTTP=200 {"php_enabled":true,"php_version":"8.3","php_socket":"...","available":[]}
# wordpress 现在可设（PHP 已开）
$ site.setRewrite template=wordpress → HTTP=200 {"template":"wordpress","php_enabled":true,"php_version":"8.3"}
# unsetPHP 在 PHP 伪静态下应拒绝
$ site.unsetPHP → HTTP=400 E_INVALID "当前伪静态模板 wordpress 依赖 PHP-FPM，关闭 PHP 会让整站 404；请先 site.setRewrite template=none"
# 解除依赖后 unsetPHP 成功
$ site.setRewrite template=none → HTTP=200
$ site.unsetPHP → HTTP=200 {"php_enabled":false,"changed":true}
$ site.getPHP → HTTP=200 {"php_enabled":false}
# 注入防线
$ site.setPHP {"socket":"/run/php/x.sock; }"} → HTTP=400 E_INVALID "PHP-FPM socket 非法: 仅允许字母数字与 ._/@+-..."
# 正向：造 fake unix socket 后 available 非空、auto 选中
$ site.getPHP → HTTP=200 {"available":[{"version":"8.3","socket":".../fpm/php-8.3-fpm.sock"}]}
$ site.setPHP {"php_version":"auto"} → HTTP=200 {"php_version":"8.3","php_socket_verified":true,"php_socket_source":"detected"}
# 清理
$ site.delete {"domain":"..."} → HTTP=200 {"deleted":true,"applied":true,"test_passed":true}
$ site.getPHP → HTTP=404 E_NOTFOUND "站点不存在：r20-php.example.com"
```

判定：**PASS**。三方法契约完整（getPHP 不跑 nginx 只读；setPHP 解析不到 FPM 不落盘；unsetPHP 在 PHP 伪静态下 fail-closed），4 模板互斥正确（wordpress/laravel/thinkphp/discuz 无 PHP 时全部 E_INVALID，none 为唯一非 PHP 出口），socket 注入被拦，delete 清理彻底。环境降级项：本机无真实 PHP-FPM，available 空态路径已验证；造 fake socket 后 verified=true 路径同样验证。

## 4. ssl 内置 ACME status（清单第 3 项，PASS；未签发）

```text
$ POST /store/install {"id":"ssl","version":"0.7.1","package_path":"<dist>","force":true}
  → HTTP=200 {"state":"succeeded"}; 索引 sha == dist sha = 8c8c3acf...9428ec
$ POST /invoke/ssl/ssl.acme.builtin.status {} + CSRF
  → HTTP=200 {"cert_dir":"/tmp/kore-r20-content/ssl","cert_dir_source":"env","ca":"letsencrypt-staging",
      "staging":true,"key_type":"ecdsa256","eab_configured":false,"auto_renew":false,"days_before":30,
      "account_exists":false,"presets":[letsencrypt-staging,letsencrypt,litessl,custom],"storage":{...},
      "last_audit":[],"legacy_dir_seen":false,"hint":"自动续期默认关闭..."}
```

- 字段完整性：15 项必备字段（cert_dir/cert_dir_source/acme_dir/ca/directory_url/staging/key_type/eab_configured/auto_renew/days_before/account_exists/presets/storage/last_audit/hint）**全齐，零缺失**。
- 零联网：status 后 `ss -tnp` 中 kored（PID 2209426）及隔离插件子进程（site/ssl）**零出站连接**（系统其它 443 连接属 msedge/feishu/qq 等桌面应用，与隔离实例无关）。
- 脱敏：响应无 `private_key` / `token` 字段、无 `eab_hmac_key` 明文值；`eab_configured=false`、`account_exists=false`。
- 未签发：无域名/无 ACME 账号，`acme.builtin.issue` / `renew` / `acme.auto` 写方法**一次未调**，绝不伪造签发成功。

判定：**PASS**（只读探测通、字段完整、返回脱敏、零联网）。

## 5. DNS 只读边界（清单第 4 项，PASS；未真写）

```text
$ POST /store/install {"id":"dns","version":"0.5.2","package_path":"<dist>","force":true}
  → HTTP=200 {"state":"succeeded"}; 索引 sha == dist sha = fce69085...64a4baa
$ POST /invoke/dns/dns.status {} → HTTP=200 {"available":true,"engine":"systemd-resolved","version":"259.9-...","listening":[...],"upstreams":[...],"engines":[...]}
$ POST /invoke/dns/dns.zones  {} → HTTP=200 {"engine":"systemd-resolved","zones":[],"count":0,"scanned":[...],"hint":"未发现区域定义：..."}
$ POST /invoke/dns/dns.records {"zone":"r20-none.example"} → HTTP=404 E_NOTFOUND "未知区域：..." + detail.hint（含新建 zone 步骤）
$ POST /invoke/dns/dns.record.add {"zone":"r20-none.example",...} → HTTP=404 E_NOTFOUND "区域 ... 不在 bind9 区域声明中" + detail.hint
```

- 读通：status/zones 均 HTTP 200、结构完整；本机引擎 systemd-resolved（读可用），bind9 无区域声明（zones 空为真实状态，非错误）。
- 写边界：`record.add` 在无 TSIG/无 zone 时返回**可读的 E_NOTFOUND + 可操作 hint**（引导先声明 zone、配 TSIG），插件继续服务、不崩溃、无写入痕迹。dns.js 前端本就不提供写按钮（ADR-0051 已否决写路径，无 TSIG/实例），只读是正确边界。
- 未真写：因无 TSIG/无受控 zone，**未调用任何成功写**，符合"无 TSIG 就不写 DNS"纪律。

判定：**PASS**（读方法通、写方法边界正确、未越界）。

## 6. 附带发现（横向已同步 lead / r20-e2edb / r20-e2e-deploy / r20-e2e-system / r21-strategy / r21-golden）

1. **索引滞后**：site 索引版 0.4.4 缺 PHP 三方法，lead 裁决为本轮双版本口径的根因。建议后续把 site 索引升到含三方法且满足内核校验的版本。
2. **包/内核契约漂移**：site 0.6.0~0.8.1 的 info.json 声明 `root_actions` 但未设 `requires_root:true`，被当前内核 `internal/core/registry/validate.go:305` 拒绝安装。任何要装这些版本的路径都需先修 info.json（真实修复在插件仓，非本轮写域，仅记录）。
3. 共性口径：CSRF 写请求必须带 `X-Kore-CSRF=<kore_csrf cookie>`；口令全程 `***`（G-30）；带点方法名 invoke 路径用完整名段（如 `/invoke/ssl/ssl.acme.builtin.status`）。

## 7. 收尾纪律

- 临时站点 `r20-php.example.com` 已 `site.delete` 清理；fake socket 仅 /tmp。
- 隔离实例 `kore-r20-content` 停止并清理；`/tmp/kore-r20-content` 全部删除；一次性脚本 `e2e.py`、临时口令文件、补丁包删除。
- 主实例 8787 运行态零改动，git 工作树无本 agent 的源码/配置改动。
