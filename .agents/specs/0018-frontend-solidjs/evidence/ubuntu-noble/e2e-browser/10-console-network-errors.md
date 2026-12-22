> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 证据文件，结论以正文为准
# E2E console / 网络错误明细（原始记录，按视图）

- 起点：2026-12-22T16:16:27.062Z  终点：2026-12-22T16:17:02.912Z
- 判定口径：`pageerror` = 未捕获 JS 异常；`console` = 浏览器 console error（含资源加载失败）；`http` = 响应码 ≥400；`requestfailed` = 请求被中止/网络失败。

## desktop 1440x900

UA: `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/161.0.8219.4 Safari/537.36`

### login  (`/`)
- 截图：`login-desktop-20261223.png` · ready=True · 空态=None · 错误态=None · loading=None
- console: `Failed to load resource: the server responded with a status of 401 (Unauthorized)`
- HTTP≥400: `401 GET http://127.0.0.1:18890/api/v1/system/info`

### dashboard  (`#/dashboard`)
- 截图：`dashboard-desktop-20261223.png` · ready=True · 空态=0 · 错误态=0 · loading=0
- console: `Failed to load resource: the server responded with a status of 404 (Not Found)`
- HTTP≥400: `404 POST http://127.0.0.1:18890/api/v1/invoke/monitor/monitor.system`

### store  (`#/store`)
- 截图：`store-desktop-20261223.png` · ready=True · 空态=0 · 错误态=0 · loading=0
- 无 console / 网络错误

### plugins  (`#/store/plugins`)
- 截图：`plugins-desktop-20261223.png` · ready=True · 空态=1 · 错误态=0 · loading=0
- requestfailed: `GET http://127.0.0.1:18890/api/v1/events :: net::ERR_ABORTED`

### settings  (`#/settings`)
- 截图：`settings-desktop-20261223.png` · ready=True · 空态=0 · 错误态=0 · loading=0
- 无 console / 网络错误

### sites  (`#/sites`)
- 截图：`sites-desktop-20261223.png` · ready=True · 空态=0 · 错误态=0 · loading=0
- 无 console / 网络错误

### files  (`#/files`)
- 截图：`files-desktop-20261223.png` · ready=True · 空态=1 · 错误态=0 · loading=0
- console: `Failed to load resource: the server responded with a status of 404 (Not Found)`
- console: `Failed to load resource: the server responded with a status of 404 (Not Found)`
- HTTP≥400: `404 POST http://127.0.0.1:18890/api/v1/invoke/file/file.list`
- HTTP≥400: `404 POST http://127.0.0.1:18890/api/v1/invoke/file/file.trash.list`

### db  (`#/db`)
- 截图：`db-desktop-20261223.png` · ready=True · 空态=1 · 错误态=0 · loading=0
- 无 console / 网络错误

### monitor  (`#/monitor`)
- 截图：`monitor-desktop-20261223.png` · ready=True · 空态=1 · 错误态=0 · loading=0
- console: `Failed to load resource: the server responded with a status of 404 (Not Found)`
- console: `Failed to load resource: the server responded with a status of 404 (Not Found)`
- HTTP≥400: `404 POST http://127.0.0.1:18890/api/v1/invoke/monitor/monitor.config.get`
- HTTP≥400: `404 POST http://127.0.0.1:18890/api/v1/invoke/monitor/monitor.system`

### terminal  (`#/terminal`)
- 截图：`terminal-desktop-20261223.png` · ready=True · 空态=1 · 错误态=0 · loading=0
- 无 console / 网络错误

### security  (`#/security/network`)
- 截图：`security-desktop-20261223.png` · ready=True · 空态=1 · 错误态=0 · loading=0
- console: `Failed to load resource: the server responded with a status of 404 (Not Found)`
- HTTP≥400: `404 POST http://127.0.0.1:18890/api/v1/invoke/firewall/firewall.status`

## 退出登录
- 回到登录页=True · hash=`#/settings/user-center` · 截图=`logout-desktop-20261223.png`

## mobile 390x844

UA: `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/161.0.8219.4 Safari/537.36`

### login  (`/`)
- 截图：`login-mobile-20261223.png` · ready=True · 空态=None · 错误态=None · loading=None
- console: `Failed to load resource: the server responded with a status of 401 (Unauthorized)`
- HTTP≥400: `401 GET http://127.0.0.1:18890/api/v1/system/info`

### dashboard  (`#/dashboard`)
- 截图：`dashboard-mobile-20261223.png` · ready=True · 空态=0 · 错误态=0 · loading=0
- console: `Failed to load resource: the server responded with a status of 404 (Not Found)`
- HTTP≥400: `404 POST http://127.0.0.1:18890/api/v1/invoke/monitor/monitor.system`

### store  (`#/store`)
- 截图：`store-mobile-20261223.png` · ready=True · 空态=0 · 错误态=0 · loading=0
- 无 console / 网络错误

