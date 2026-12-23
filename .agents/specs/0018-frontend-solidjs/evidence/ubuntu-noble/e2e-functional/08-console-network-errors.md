> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 证据文件，结论以正文为准
# console / 网络错误明细（最终整轮，6 个场景 × 桌面+手机 context）

原始数据：07-e2e-results.json 的 `errors` / `httpErrors` 字段。

| 类别 | 数量 | 判定 |
| --- | ---: | --- |
| `pageerror`（未捕获 JS 异常） | **0** | PASS |
| HTTP 401 `GET /api/v1/system/info` | 每 context 1 条 | 登录页未登录时的系统信息探测，预期（与上一轮 e2e-browser 相同） |
| HTTP 404 `POST /api/v1/invoke/discover/discover.services` | 2 条（db 场景两端各 1） | `discover` 插件未装：数据库页自动检测降级为「自动检测不可用 · 原因：插件 discover 未安装」，页面提示手动配置，不是前端缺陷 |
| 静态资源 404 | **0** | index.js / index.css / 懒加载 chunk 全部可取 |
| `requestfailed` | 0 | 无中止/失败请求 |

> 判定口径：console error 是 Chromium 对 401/404 响应的统一日志，不是 JS 异常；真正的缺陷判据是 `pageerror`（全空）与静态资源 404（全无）。
> 第一次建站时另有一条 500：站点目录创建因隔离目录属主权限被拒（`/tmp/kore-e2e` 属 root:root 755，插件以 kore-site/kore-file 运行）；按安装目录规范把 `/tmp/kore-e2e`、`/tmp/kore-e2e/sites` 改为 group `kore` + 775 后复测成功（`2 步全部完成`）。属测试环境布局问题，不是产品缺陷。
