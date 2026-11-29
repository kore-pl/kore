# Round 67 · site「连接已检测容器」真机复跑验收

- **总评：PASS**
- 执行者：`site-connect-live`（子 agent）｜任务：`task-386`（rev2）
- 时间：2026-11-29 21:25–21:26（本机）
- 验证对象：`kore` 0.1.9（协议 `kore.plugin.v1`）+ `kore-plugin-site` 0.9.0（`dist/site-0.9.0.tar.gz`，sha256 `781ffe8b99764ee98a802466e4c16a4fe8435138e078fa221835665a3a9850f3`）
- **连接采用真实浏览器点按钮**（headless Chromium + playwright-core），未降级到 API；报告下方给出浏览器步骤与原始结果。

## 0. 隔离环境与硬边界声明

| 项 | 值 |
| --- | --- |
| nginx 容器 | `sitebench-kore-1795958739`（`nginx:alpine`，独立 bridge `sitebench-net-1795958739`，映射 `127.0.0.1:18990:80`） |
| nginx 配置目录 | 工作区 `.tmp/site-connect-live/conf` 以 `:ro` 挂进容器 `/etc/nginx/conf.d` |
| 隔离 kored | `bin/kored serve --config /tmp/ksc1795958739/config.yaml`，HTTP `127.0.0.1:18991`，state/run/log 全落 `/tmp/ksc1795958739/{state,run,log}`（短路径） |
| 隔离插件配置入口 | kored 环境 `KORE_NGINX_MODE=off`（让 site.list 走 off 分支并检出容器，连接按钮才出现）+ `KORE_HOST_CONF_DIR=<工作区 conf>` |
| 域名 / 站点根 | `site.kore.test` / `/var/www/site.kore.test`（容器内，docker cp 注入 `index.html`，标记串 `site-connect-container-ok`） |
| 用前端口状态 | `18990 free=True`、`18991 free=True`；宿主 `8787` 保持 healthz=200，全程未碰 |
| 凭据 | 隔离 admin 口令仅存于 harness 内存与 0600 临时文件，从不进 argv/报告；配置里 `admin_password_hash` 为 pbkdf2-sha256 派生值 |

**G-29 运行态边界声明：本轮未改动主实例的任何运行态配置**（未碰 `.kore-local.yaml`、`.kore-local-state/`、`.kore-local-run/`、`bin/kored`、8787 的主 state.db）；所有配置/状态/日志均在 `/tmp/ksc1795958739` 与工作区 `.tmp/`，用独立 `--config` 起隔离实例；收尾已删除。site 插件仓仅只读参考其 `dist` 包与源码，**未修改任何生产代码**。

生命周期（建容器 → install → serve → 浏览器/API → 三重回读 → 清理 → 回读）全部写在**单次 Python harness 调用**里完成——本机 bash 每次调用是独立沙箱，`/tmp` 与后台进程都不跨 bash 调用持久。

## 1. 六步命令 + 退出码 + 关键输出

### 步骤 1 — 检测（`site.list` 报出已检测容器）

```
$ curl -X POST http://127.0.0.1:18991/api/v1/invoke/site/site.list -d '{}'
[exit 0]
{"nginx_mode":"off","nginx_reason":"nginx_mode=off：已关闭 nginx 校验与重载","sites":[],"count":0,"applied":true,"nginx_install_command":"sudo apt-get update && sudo apt-get install -y nginx","nginx_container":"sitebench-kore-1795958739"}
```

判定：`nginx_mode=off`（预期，初始 off 使连接按钮出现）、`nginx_container='sitebench-kore-1795958739'` 检出成功。✅

### 步骤 2 — 连接（**真实浏览器点按钮**，`config.set` docker 模式）

浏览器驱动（headless Chromium，显式 `executablePath=/home/pt/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell`，node v24.21.0 + playwright-core 1.65.1）：

```
$ node browser.js   # goto :18991 → 登录 → #/sites/sites?section=sites → 点 [data-action="site-connect-container"]
[exit 0]
BROWSER_JSON={"ok":true,
  "steps":["login clicked","onboarding skipped","connect button visible","connect button clicked"],
  "buttonText":"连接已检测容器 · sitebench-kore-1795958739",
  "buttonDisabled":false,
  "statusText":"已切换到容器模式：现在建站会真正校验并 reload nginx",
  "relist":{"nginx_mode":"docker"}}
```

判定：按钮文本为「连接已检测容器 · sitebench-kore-1795958739」、`buttonDisabled=false`、真实 `click()` 成功，UI 状态文字确认为「已切换到容器模式」，点后 `site.list` 回读 `nginx_mode=docker`。**连接走真实浏览器点击，未降级。** ✅

> 按钮点击前需先关掉首次登录的 onboarding 弹层（`.kore-onboard-skip` 会拦截 pointer events）；这是 harness 驱动的必要步骤，与被测功能无关。

### 步骤 3 — 重新检测（`site.list` 确认为 docker）

```
$ curl -X POST http://127.0.0.1:18991/api/v1/invoke/site/site.list -d '{}'
[exit 0]
{"nginx_mode":"docker","sites":[],"count":0,"applied":true,"default_root_base":"/tmp/ksc1795958739/state/plugin-data/site/sites"}
```

判定：`nginx_mode` 由 `off` → `docker`，连接真正生效。✅

### 步骤 4 — 建站真生效（`site.create`，applied=true）

```
$ curl -X POST http://127.0.0.1:18991/api/v1/invoke/site/site.create -d '{"domain": "site.kore.test", "root": "/var/www/site.kore.test"}'
[exit 0]
{"nginx_mode":"docker","domain":"site.kore.test",
 "vhost_path":"/home/pt/Work/GolandProjects/kore-pl/kore/.tmp/site-connect-live/conf/kore-site-site.kore.test.conf",
 "root":"/var/www/site.kore.test","test_passed":true,"reloaded":true,
 "applied":true,"config_saved":true,"status":"applied","created":true,
 "test_skipped":false,"reload_skipped":false,"php_enabled":false}
```

判定：`applied=true`、`status=applied`（**非** `saved_not_applied`）、`test_passed=true`、`reloaded=true`、`test_skipped=false`、`reload_skipped=false`。✅

### 步骤 5 — 三重回读

**① `docker exec nginx -T` 含 `server_name`：**

```
$ docker exec sitebench-kore-1795958739 nginx -T
[exit 0]
# configuration file /etc/nginx/nginx.conf:
…
    server_name site.kore.test;
…
```

**② `curl` HTTP 200（带 Host 头走隔离端口）：**

```
$ curl -s -o /dev/null -w '%{http_code}' -H 'Host: site.kore.test' http://127.0.0.1:18990/
[exit 0] HTTP 200
<!doctype html><html><head><title>site-connect-live</title></head><body>site-connect-container-ok</body></html>
```

**③ `site.list` 回读 `Reloaded=true`：**

```
$ curl -X POST http://127.0.0.1:18991/api/v1/invoke/site/site.list -d '{}'
[exit 0]
{"nginx_mode":"docker","sites":[{"domain":"site.kore.test",
  "vhost_path":"…/.tmp/site-connect-live/conf/kore-site-site.kore.test.conf",
  "enabled":true,"exists":true,"test_ok":true,"reloaded":true,
  "test_skipped":false,"reload_skipped":false,
  "outside_install":true,"outside_install_hint":"站点根在安装目录之外（零侵入边界外）：可用 site.move 迁入安装目录；当前版本不自动搬迁。"}],"count":1,"applied":true}
```

判定：`dump_has_server_name=True`、`http200=True`（body 含标记串）、`reloaded=True`（且 `test_ok=true`）。三重回读全绿。✅

> `outside_install=true` 是隔离环境把站点根放容器 `/var/www` 的预期提示，不影响 applied/reload 判定。

### 步骤 6 — 清理 + 回读

```
$ (kored serve 进程 terminated)                       → rc=0
$ docker rm -f sitebench-kore-1795958739               → [exit 0] sitebench-kore-1795958739
$ docker network rm sitebench-net-1795958739           → [exit 0] sitebench-net-1795958739

$ docker inspect sitebench-kore-1795958739             → rc=1  error: no such object: sitebench-kore-1795958739
$ docker network inspect sitebench-net-1795958739      → rc=1  Error response from daemon: network sitebench-net-1795958739 not found
$ docker ps -a --filter name=sitebench- --format '{{.Names}}'  → (空)
$ ss -ltnp | grep -E ':18990|:18991'                   → (空，端口 FREE)
$ curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8787/-/healthz → 200
$ bin/kored version                                    → kored 0.1.9 / 协议 kore.plugin.v1
$ ls -d /tmp/ksc*                                      → (空，隔离临时目录已删)
```

判定：容器 gone、网络 gone、端口 FREE、8787 healthz=200、kored 0.1.9 主实例未受影响、临时资产删净。✅

## 2. 首轮失败与修复（诊断留痕，非最终结果）

第一次完整尝试暴露两个 harness 侧问题，**均已修复后重跑通过**：

1. 浏览器点击被首次登录的 onboarding 弹层（`.kore-onboard-backdrop`）拦截：`locator.click: Timeout 30000ms exceeded … <div role="dialog" class="kore-onboard-panel"> … intercepts pointer events`。修复：点击前先 `.kore-onboard-skip` 关闭弹层。
2. 备用 API 直调用错了方法名 `config.set`，返回 `{"code":"E_INVALID","message":"方法 \"config.set\" 的域与插件 \"site\" 不一致"}`（[handlers_invoke.go](<../../internal/core/httpapi/handlers_invoke.go>:82) 要求 `<plugin>.<method>`；[info.json](<../../../kore-plugin-site/info.json>) 声明的是 `site.config.set`）。修复为 `site.config.set`（本轮最终未走到降级路径，浏览器点击已成功）。

两处都是 harness/环境问题，**不是被测产品缺陷**；修复后同一隔离链路一次通过。

## 3. 门禁

- `make secret-check`：exit 0，无 FAIL（本报告无明文口令，仅 `***` 类占位口径；口令只存 harness 内存/0600 临时文件，已删）。
- `git diff --check`：无输出（exit 0）。
- 提交：精确 `git add .agents/verify/site-connect-container-live.md` + `git commit -s`，仅提交本报告，不 push；工作区中他人 dirty 文件（`scripts/usability-pending.txt`、多个 `.agents/verify/*.md`、`.gocache-*/`、`data/`、`dist/` 等）保持原样未触碰。

## 4. 诚实边界与未执行项

- **适用范围**：本报告仅证明「连接已检测容器」路径在本机隔离环境（`nginx:alpine` 容器 + 隔离 `kored` 0.1.9 实例）真跑通，**不代表所有发行版 / 所有 nginx 容器形态都通，不作「全面超越竞品」断言**。
- **未执行项**：任务卡步骤 6 的**可选对照（停掉容器后再 `site.list` 观察检测结果）本轮未执行**；此处如实标注，不夸大结论。
