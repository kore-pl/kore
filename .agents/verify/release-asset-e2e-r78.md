# 发布资产端到端可安装性实证（task-434 / r78）

> 目标：验证真实用户从官方 Release 下载的**瘦包**（而非源码构建）能端到端可用：下载→校验→解压→隔离启动→登录→面板可用。
> 工作目录 `kore/`（`/home/pt/Work/GolandProjects/kore-pl/kore`），测试时刻 2026-11-30 05:51–05:58 +0800，HEAD `5c62af1`。
> 纪律：全程只读查询 + 隔离下载/运行；凭据 0600、值只在内存用、报告写 `***`；不碰 8787 / `.kore-local-*` / `bin/kored` / 宿主 `/etc`；未 push / tag / 建 Release。

## 第 0 步·重复性核查（只读，必做）— 缺口真实，无等价一手报告

命令与关键输出：

```
$ ls .agents/verify/*.md | wc -l                      → 457   (exit 0)
$ grep -rl 'kore/releases/download/v0\.1\.\|kore-[0-9]\.[0-9]\.[0-9]*\.tar\.gz' .agents/verify/*.md
  → credential-cli-reset-verification.md / kore-012-prep-verification.md / release-r67.md /
    resource-guard-r73.md / site-clean-selfeval.md / site-p1-verification.md / usability-fix-verification.md   (exit 0)
$ grep -rl 'auth/login' .agents/verify/*.md | <交集 tar/下载>  → resource-guard-r73.md   (exit 0)
```

逐项核对差异（均**不等价**，缺口成立）：

| 已有报告 | 覆盖了什么 | 缺什么（本卡补的缺口） |
| --- | --- | --- |
| `release-exec.md` / `release-inject-verify.md` | Release URL 下载 + sha 回读（15/15、5/5 MATCH） | 无解压、无启动、无登录 |
| `release-r67.md` | v0.1.9 资产下载 URL 回读 200 + sha | 无解压运行/登录；且是旧版本 |
| `clean-clone-r77*.md` / `m3-m5-final-clean-clone.md` | 干净 clone 测**源码构建** | 非发布资产 |
| `kore-012-prep-verification.md` | 本地 `dist` tar 结构 + 包内 sha（v0.1.2） | 无官方 Release 下载、无运行/登录；旧版本 |
| `credential-lifecycle.md` / `install-six.md` | 本地 dist / API 装插件起步 | 非下载资产端到端 |
| `resource-guard-r73.md` | 隔离实例 + login（v0.1.11） | 用宿主 `bin/kored` 或重编译，非下载 Release tar |

结论：没有任何报告同时满足「官方 Release URL 下载 kore tar.gz → 校验 sha → 解压 → 运行 kored → 登录 → 面板可用」。执行第 1–5 步。

## 基线（测试前，供收尾对比）

```
$ curl -sS -o /dev/null -w '%{http_code}' http://127.0.0.1:8787/-/healthz   → 200   (exit 0)
$ stat -c '%y' .kore-local.yaml   → 2026-11-25 20:15:44.752489766 +0800    (exit 0)
$ sha256sum bin/kored             → 21c0a5f58a4a9dd03d79f646042e6dd3ef0cdedae9e9f4767a860a79e4e4ea9c
$ stat -c '%s' bin/kored          → 13496482
$ ss -ltnp | grep 18931           → 空（PORT_FREE）                        (exit 0)
```

## 第 1 步·发布资产确认（只读）

```
$ ls -l dist/kore-0.1.11*        → kore-0.1.11.tar.gz 5,123,637 B；kore-0.1.11.tar.gz.sha256 90 B   (exit 0)
$ tar -tzf dist/kore-0.1.11.tar.gz
  → kore-0.1.11/ ; kore-0.1.11/checksums.txt ; kore-0.1.11/kored        (exit 0，瘦包，仅 kored + checksums.txt)
$ stat -c '%s' dist/kore-0.1.11.tar.gz   → 5123637                       (exit 0)
$ sha256sum dist/kore-0.1.11.tar.gz      → e4dfe187c20176de7e697fded263507a28e1ed2b0df43d80d6f7dfdfe39a0f0f
$ cat dist/kore-0.1.11.tar.gz.sha256     → e4dfe187…a0f0f  dist/kore-0.1.11.tar.gz
$ sha256sum -c dist/kore-0.1.11.tar.gz.sha256   → dist/kore-0.1.11.tar.gz: OK   (exit 0)
```

> 注：sidecar 内路径带 `dist/` 前缀，须在仓库根跑 `-c`（在 `dist/` 内直接跑会 FAILED open or read，属路径问题非 sha 问题，已如实记录）。

包内自洽（解压后）：

```
$ cat kore-0.1.11/checksums.txt   → 21c0a5f58a4a9dd03d79f646042e6dd3ef0cdedae9e9f4767a860a79e4e4ea9c  kored
$ (cd kore-0.1.11 && sha256sum -c checksums.txt)   → kored: OK   (exit 0)
$ sha256sum kore-0.1.11/kored ../bin/kored         → 两行同为 21c0a5f5…e4e4ea9c（与宿主主 bin 一致）
$ ./kore-0.1.11/kored version    → kored 0.1.11 / 协议 kore.plugin.v1   (exit 0)
```

Release URL（只读查询，未下载全部）：

```
$ gh release view v0.1.11 -R kore-pl/kore --json tagName,assets
  → tag=v0.1.11
    kore-0.1.11.tar.gz      5123637  https://github.com/kore-pl/kore/releases/download/v0.1.11/kore-0.1.11.tar.gz
    kore-0.1.11.tar.gz.sha256 90      https://github.com/kore-pl/kore/releases/download/v0.1.11/kore-0.1.11.tar.gz.sha256   (exit 0)
$ curl -sS https://gitee.com/api/v5/repos/pengtang1024/kore/releases/tags/v0.1.11 | <解析 assets>
  → id=1385134 tag=v0.1.11；browser_download_url=https://gitee.com/pengtang1024/kore/releases/download/v0.1.11/kore-0.1.11.tar.gz（另 .sha256）(exit 0)
```

> Gitee owner 是 `pengtang1024`（`kore-pl` 返回 404），如实记录。docs/RELEASE.md 瘦包口径与本包结构一致。

## 第 2 步·下载 + 校验（隔离，GitHub 优先）

```
$ printf '\n# task-434 r78 isolated release-asset test\n.tmp-rel-asset-r78/\n' >> .git/info/exclude   (exit 0)
$ DOWNLOAD_START=$(date '+%F %T.%N %z')         → 2026-11-30 05:51:53.217971030 +0800
$ mkdir -p .tmp-rel-asset-r78                                              (exit 0)
$ curl -fL --retry 2 --max-time 120 \
    'https://github.com/kore-pl/kore/releases/download/v0.1.11/kore-0.1.11.tar.gz' -o kore-0.1.11.tar.gz \
    -w 'http=%{http_code} size=%{size_download} time=%{time_total}'
  → http=200 size=5123637 time=2.457456   (exit 0)
$ curl -fL ... kore-0.1.11.tar.gz.sha256 -o ... -w '%{http_code}'   → http=200   (exit 0)
$ DOWNLOAD_END=$(date)                           → 2026-11-30 05:52:03.544891934 +0800（≈10.3s 含 sidecar）
```

三方 sha 一致：

```
$ sha256sum kore-0.1.11.tar.gz          → e4dfe187c20176de7e697fded263507a28e1ed2b0df43d80d6f7dfdfe39a0f0f
$ sha256sum ../dist/kore-0.1.11.tar.gz  → e4dfe187c20176de7e697fded263507a28e1ed2b0df43d80d6f7dfdfe39a0f0f
$ cat kore-0.1.11.tar.gz.sha256         → e4dfe187c20176de7e697fded263507a28e1ed2b0df43d80d6f7dfdfe39a0f0f
$ cmp kore-0.1.11.tar.gz ../dist/kore-0.1.11.tar.gz   → rc=0（逐字节相同）
$ <把下载件放到 checkroot/dist/ 后> sha256sum -c <sidecar>  → dist/kore-0.1.11.tar.gz: OK   (exit 0)
```

**三方 SHA 一致：PASS**（下载件 == 本地 dist == checksums sidecar == `e4dfe187…a0f0f`）。checkroot 已删。

## 第 3 步·解压 + 首启（G-29 隔离，绝不碰 8787）

隔离布局：`.tmp-rel-asset-r78/{kore-0.1.11/,iso/{config,state,run,log,index}/}`；独立配置 `iso/config/config.yaml`（0600）：

```
server.addr="127.0.0.1:18931"
auth.session_ttl="12h"; auth.cookie_secure="auto"
paths.state_dir/run_dir/log_dir/index_dir 全指向 .tmp-rel-asset-r78/iso/{state,run,log,index}
$ grep -c '8787\|kore-local\|/etc' iso/config/config.yaml  → 0   (exit 0：无宿主路径)
```

```
$ ss -ltnp | grep 18931   → 空（PORT_FREE）                              (exit 0)
$ nohup setsid <iso>/kore-0.1.11/kored serve --config <iso>/config/config.yaml \
    > iso/log/serve-e2e.log 2>&1 </dev/null &                            (非 TTY)
$ healthz 轮询（最多 40×0.5s） → HTTP=200，polls=2                        (curl exit 0)
$ ss -ltnp | grep 18931   → LISTEN 127.0.0.1:18931 users:(("kored",pid=7,fd=7))
$ stat -c 'mode=%a size=%s' <state>/initial-admin-credential → mode=600 size=51；lines=2（只打印路径/属性，不打印内容）
  serve 日志首启仅打印："初始管理员凭据已生成…（权限 0600）"+ 凭据路径，无明文（G-30）
  serve 日志后续：环境探测 / WARN cgroup/SELinux 降级 / state.db schema_version=1 / kore ready version=0.1.11
$ curl -sS -o /dev/null -w '%{http_code}' http://127.0.0.1:18931/api/v1/system/info  → 401（未授权）(exit 0)
```

> 沙箱说明：本环境 bash 每次调用在 `bwrap --die-with-parent --unshare-pid` 下跑，后台进程随调用结束被杀。故首启→healthz→401→读凭据→登录→面板→停进程全部放在**同一 bash 调用**内完成（首次分调用尝试时进程已死/healthz=000，已如实记录并改为单调用）。

## 第 4 步·登录 + 面板可用

凭据值在 Python 中读入内存生成请求体文件（值不进 argv、不进报告）：

```
$ POST /api/v1/auth/login  {"username":"admin","password":"***"}
  → HTTP 200；body={"authenticated":true,"expires_at":"..."}           (curl exit 0)
  Set-Cookie 出现 kore_csrf（双提交 cookie）
  登录响应头无 X-Kore-Password-Hint → 本实例 must_change_password 未触发提示
$ 首登改密闸门核对（源码事实）：ADR-0055 + internal/core/httpapi/middleware.go:65 与 handlers_password.go:23
  → must_change_password 是**非阻断**提示（X-Kore-Password-Hint: 1，可关闭），
    用户口径 2026-11-25「首次登录请先设置新口令不能是必选项」。登录 200 即已可访问全部功能，闸门不拦截。
  仍实测改密闭环（验证闸门可选链路可用）：
  $ POST /api/v1/auth/password {"username":"admin","current_password":"***","new_password":"***"}
    头 X-Kore-CSRF=<cookie>  → HTTP 200；body={"authenticated":false,...}（旧会话按设计吊销）(curl exit 0)
    initial-admin-credential → DELETED（改密后凭据文件自动删除，符合口径）
  $ 用新口令重新 POST /api/v1/auth/login → HTTP 200（relogin）              (curl exit 0)
  $ GET /api/v1/auth/session（带新会话）→ 200 {"authenticated":true,...}    (curl exit 0)
  $ GET /api/v1/system/info（带新会话）→ 200                                (curl exit 0)
$ 面板首屏与关键静态资源（未登录白名单，curl 直取）：
  GET /                → 200
  GET /assets/index.html → 200
  GET /assets/app.js     → 200
  GET /assets/style.css  → 200
  （均 curl -o /dev/null -w '%{http_code}'，exit 0。用 curl 而非浏览器，tool 路径：本会话 bash 内 curl。）
```

**墙钟（诚实口径）**：下载本体 `curl time_total=2.457s`（含 sidecar 的下载窗口 05:51:53→05:52:03 ≈10.3s）；隔离实例 `serve` 启动→healthz 200 ≈1s（polls=2）；启动→首次 login <2s。按记录的 DOWNLOAD_START 到首次 login 的原始戳算得 **293.4s**，该值包含了我在下载与合并执行之间的**若干次只读研判/工具调用的间隔**，不是纯用户路径耗时，故仅作上界记录；纯「下载→可登录」用户路径约 **12–13s**。

## 第 5 步·诚实边界

- **下载资产可安装 ≠ 生产部署成功**：本次只证明瘦包在隔离实例能启动并完成登录/面板首屏；未验证 systemd 常驻、插件安装、域名/TLS、备份、升级、资源限额（本机 cgroup 委派不可写，已 WARN 降级）。
- **本机隔离不代表所有发行版**：只在当前 Linux x86_64（kernel 7.0.0、cgroup v2、SELinux disabled）跑通；Tier A 跨 RHEL8→Alpine 与 Tier B Win/macOS 未在本轮覆盖。
- **瘦包无索引仓/插件包属预期**：`kore-<ver>.tar.gz` 只含 `kored` + `checksums.txt`，商店空是 QUICKSTART 明载的预期形态，不误判为缺陷。
- **不写超越竞品断言**：本轮不与宝塔/1Panel 做优劣对比，不给「领先/超越」类结论。
- 首登改密为非阻断提示（ADR-0055），非「强制改密闸门」；如实记录，不夸大为安全强制项。

## 清理 + 回读（收尾）

```
$ kill <kored pid>   → rc=0；ss 18931 → PORT_RELEASED_AFTER_KILL         (exit 0)
$ curl -sS ... 8787/-/healthz → 200（主实例未受影响）                    (exit 0)
$ stat -c '%y' .kore-local.yaml → 2026-11-25 20:15:44.752489766 +0800（未变）
$ sha256sum bin/kored → 21c0a5f58a4a9dd03d79f646042e6dd3ef0cdedae9e9f4767a860a79e4e4ea9c（未变）
$ rm -rf .tmp-rel-asset-r78；删除 .git/info/exclude 中两行 r78 标记 → rc=0
```

清理后回读（最终，实测）：

```
$ [ -e .tmp-rel-asset-r78 ] && echo STILL_EXISTS || echo REMOVED   → REMOVED
$ grep -c 'r78\|tmp-rel-asset-r78' .git/info/exclude               → 0（零残留标记）
$ ss -ltnp | grep 18931                                            → 空（PORT_FREE）；真实 kored 进程数 0
$ curl -sS ... 8787/-/healthz                                      → http=200
$ stat -c '%y' .kore-local.yaml   → 2026-11-25 20:15:44.752489766 +0800（未变）
$ sha256sum bin/kored             → 21c0a5f58a4a9dd03d79f646042e6dd3ef0cdedae9e9f4767a860a79e4e4ea9c（未变）
$ git status --short -- .agents/verify/release-asset-e2e-r78.md    → ??（本轮唯一交付文件，独占写域）
```

> 删除前先 `realpath .tmp-rel-asset-r78` 校验绝对路径 == `/home/pt/Work/GolandProjects/kore-pl/kore/.tmp-rel-asset-r78`（SAFE_TARGET），确认后为真删。exclude 只删本轮新增的两行，未触碰他人条目。

## 总评

**PASS**。官方 GitHub Release 下载的 v0.1.11 瘦包，三方 sha 一致、包内自洽、隔离实例端到端可用（healthz 200 / 未授权 401 / 登录 200 / 面板与静态资源 200 / 可选改密闭环 200）。无 SHA 不一致、无登录失败、无清理遗漏。仅 commit 报告文件，未 push/tag/建 Release。无 UI 改动，不触发 G-28。
