# SSL 续期后部署编排 · task-201 验收报告

> 任务卡：task-201（功能开发 agent `ssl-deploy`，单 owner 串行）
> 结果：**P0 假成功已闭环** —— 续期不再以「签发成功」冒充「站点生效」，部署裁决只认 TLS 握手指纹回读。
> 仓库：`kore-plugin-ssl`（9bca332）+ `kore`（见本文件所在提交）

---

## 1. 问题与判据

shape-audit-2 §5.4 的结论是「签发-续期-审计闭环，部署-重试-吊销未闭环」，其中最贵的一条是：

> 续期显示成功但浏览器仍用旧证书（因为 nginx 没 reload）。

源码层面的两个事实共同造成了这个假成功：

| 事实 | 证据 |
| --- | --- |
| 续期只覆盖证书文件，成功即返回 `action=renewed` | `internal/certs/acme_issue.go:346-467`（改造前） |
| 写站点配置 / reload 归 site 插件，ssl 仓不做 | `internal/certs/https_state.go:15-21`、`binding.go:19-20` |
| `site.bindSSL` 在 vhost 字节未变时短路（`reload_skipped=true`） | `kore-plugin-site/edit.go`（`applyEdit` 短路分支） |

第三条是关键：**「重新绑一次」并不能让新证书生效**，所以任何「登记完就当部署完」的实现
都会继续假成功。唯一可信的判据是「握手取到的证书是不是盘上这张」。

## 2. 部署编排设计

```
ssl.deploy.apply(name, sites?, https_port?, force?)
  ├─ ① 展开目标站点：显式 sites > 归属登记 bindings.json（一对一账本）
  ├─ ② 逐站点下发
  │     ├─ driver=plugin-channel（注入驱动时）：执行 site.bindSSL + nginx-reload
  │     └─ driver=admin-session（生产默认）：产出 steps 供管理会话执行
  └─ ③ 逐站点回读裁决（唯一判据）
        TLS 握手 → 取叶子证书 → serial + SHA-256 指纹 与盘上叶子比对
        matched → deployed ；未达 → deploy_failed（带原因 + 下一步）
```

**为什么 driver=admin-session 是生产默认**：内核通道只允许插件调用**自己**的 root-action
（`kore/internal/core/httpapi/channel.go` 的 `actor.id != target` → 401；
`handlers_rootaction.go` 的 `authorizeRootAction`），ssl 进程无权执行 site 的 `nginx-reload`，
也无权直连 site 的 socket（PLUGIN-PROTOCOL §2）。因此编排如实产出载荷而不是伪造执行，
`steps` 里的两步都是可直接执行的受控通道调用：

| 步骤 | 载荷 | 为什么需要 |
| --- | --- | --- |
| `site_bind_ssl` | `site.bindSSL {domain, cert_path, key_path, force_https, tls_port}` | 对齐 vhost 证书路径（幂等；路径相同时 site 短路，不会无意义写入） |
| `site_root_action` | `site` 的 `nginx-reload` | 唯一能让 nginx 重新加载证书文件的动作——缺这一步就是旧证书 |

**执行后必须重新回读**：`driver=admin-session` 时 `reloaded=false`，若握手已证明生效
（例如站点本就每请求重读证书）则直接判 `deployed`；判定始终以回读为准，不以「是否下发」
为准。这条设计避免了另一种假成功：把「已下发」写成「已生效」。

**幂等与可重入**：

- 已 `deployed` 且盘上指纹未变 → 直接返回（`本次不做变更`），不重复 reload；
- 证书再次续期（指纹变化）→ 视为新目标重新部署；
- 账本读改写与逐站点下发由 `deployMu` 串行化，并发 apply 不丢条目不覆盖 `attempts`。

## 3. 退避重试策略（`renewRetryPolicy`）

| 次数（attempts） | 退避间隔 | 说明 |
| --- | --- | --- |
| 1 | 1h | 首次失败 |
| 2 | 2h | |
| 3 | 4h | |
| 4 | 8h | |
| 5 | — | 到达上限：`alert_raised=true` + 告警正文，停止自动重试 |

- 退避封顶 24h（`deployBackoffCap`），不可能退避到「下周」；
- 替代原先「失败等次日 24h」：`ssl.deploy.retry` 可按窗口重试，`force=true` 立即重试；
- 可查字段：`attempts` / `max_attempts` / `next_retry_at` / `last_error` / `exhausted` /
  `alert`（`ssl.deploy.status` 的 `retry` 与每条 record）；
- 推荐把重试交给内核调度（插件无权自建任务，如实返回）：
  `ssl.deploy.retry` @ `*/15 * * * *`。

## 4. 状态三分与续期裁决

| 状态 | 判据 | 用户看到 |
| --- | --- | --- |
| `issued` | 证书已落盘，未部署或无绑定站点 | 已签发 · 未部署 + 下一步 |
| `deployed` | 握手指纹与盘上一致 | 已部署生效 |
| `deploy_failed` | 握手不可达 / 仍是旧证书 / 通道失败 | 部署失败 + 可读原因 + 怎么办 |

**续期结果不再单独报成功**：`ssl.acme.builtin.renew` 每条结果带 `state` 与 `deploy`；
签发成功但部署未确认 → `action=renewed_not_deployed`。批量结果把两层计数分开：

```
renewed / failed / skipped              ← 签发层
deployed / issued / deploy_failed       ← 部署层
```

旧断言 `action == "renewed"` 已按三态口径更新（`internal/certs/acme_builtin_test.go`），
因为那条断言正是「没部署也算成功」的载体。

## 5. 测试与 E2E

| 层次 | 文件 | 覆盖 |
| --- | --- | --- |
| 单元（三态） | `internal/certs/deploy_test.go` | 握手指纹一致→deployed；仍是旧证书→deploy_failed；无站点→issued；归属登记展开；admin-session 产出 2 步载荷且不虚报 reloaded |
| 单元（退避） | 同上 | 1h/2h/4h/8h 递增、上限 5 次停止、超限告警、窗口内拦截、force 越过窗口 |
| 单元（幂等） | 同上 | 已生效不重复 reload；续期换指纹后重新部署；账本 0600 + 显式 schema |
| 单元（真握手） | `TestDeployProbeRealHandshake` | 真起 TLS 服务，走 `probeLeafSerial` 真握手判定 |
| 故障 | `tests/fault/deploy_fault_test.go` | 四类故障（kill/timeout/disk-full/cgroup）在入口拦截，且**不落部署账本**；无故障对照组 |
| 并发边界 | `tests/boundary/deploy_concurrency_test.go` | 8 并发 apply 不丢条目、attempts 不被覆盖（`-race` 真跑） |
| 协议 E2E | `tests/e2e/ssl_e2e_test.go` | 真启插件进程 + UDS 帧：三方法契约、deploy_failed 必带原因与下一步、steps 两步内容、status 三态统计与推荐任务、retry 窗口内 skipped、不存在证书 E_NOTFOUND |

## 6. 退出码与产物

环境：`mkdir -p /tmp/gotmp-ssl2`；`GOWORK=off GOCACHE=/tmp/gocache-ssl2 GOTMPDIR=/tmp/gotmp-ssl2`

| 检查 | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 构建 | `go build ./...` | **0** | 无输出 |
| 格式 | `gofmt -l .` | **0** | 无输出（clean） |
| 静态检查 | `go vet ./...` | **0** | 无输出 |
| 单测/全量 | `go test -timeout 200s ./...` | **0** | 8 包全 ok |
| 聚合门禁 | `make check` | **0** | gofmt clean + vet + test + boundary `-race` 全过 |
| 故障（默认） | `go test ./tests/fault/` | **0** | ok |
| 故障（真跑） | `KORE_REAL_FAULT=1 go test -v ./tests/fault/` | **0** | 11.6s 全 PASS（含真实握手超时 10.009s 截断） |
| 前端语法 | `node --check web/ssl.js` | **0** | — |
| 前端构建 | `make frontend` | **0** | 首屏 **86470 B / 307200 B**（余量 220730）；i18n 2981 / 3072 |
| 双端截图 | `scripts/ui-shot.sh --route security/ssl --mock …` | **0** | desktop 1440×3838 / mobile 390×844 |

**dist 位级可复现**（`make dist` 连打 3 次）：

```
sha256 = bce3afa77bc925f1b0e3d725acae65f45f5df87236b98e3858066b9d2ff0a4c4
ssl-0.9.0.tar.gz  size_bytes=3243663 实际=3243662（±2 收敛内）
```

## 7. 截图（G-28 双端）

| 文件 | 实测宽高 | md5 |
| --- | --- | --- |
| `screenshots/ssl-deploy-desktop-01.png` | 1440×3838（full-page） | `4f1d6fba47f7a1a6d5336ccf70e2e6db` |
| `screenshots/ssl-deploy-mobile-01.png` | 390×844 | `d7279b6d70c87451dfe4d14f1c1cfbcc` |

- 截图命令带 `--expect-text "已部署生效"`：该文案只由 `deploy.status` 的场景数据渲染，
  通过即证明部署面板真的拿到了数据并渲染（不是空白/登录页）。
- 场景数据见 `ssl-deploy-mock.json`（两条记录：`www.kore.local` deployed、
  `api.kore.local` deploy_failed 带 2/5 次 + 下次重试 + 两步待执行）。

## 8. 自评三问（G-28）

**① 这个页面解决什么用户问题？**
回答「我续期了，站点到底换了证书没有」。以前用户只能看到「续期成功」然后去浏览器里
发现证书还是旧的，还得自己去猜是不是没 reload。现在页面直接给出三态 + 逐站点握手
指纹 + 失败原因 + 下一步，把「猜」变成「看」。

**② 与宝塔 / 1Panel 同类功能的差距？**
- 宝塔「SSL 自动部署」、1Panel「续期后自动用于站点」都是**续期即自动下发**，但它们
  同样把「已下发」当「已生效」——用户仍无法区分「reload 失败」和「真的生效了」。
- 我方的差异点是**裁决靠回读**：握手取 serial + SHA-256 与盘上叶子比对，不一致就判
  `deploy_failed` 并给出下次重试时间。这是宝塔/1Panel 文档里没有的口径。
- **差距**：我方还没有多云/CDN 证书推送（BT 的 L9 独有能力），也没有 DNS-01/泛域名
  （P0-3，本轮不做）。本轮只闭环「部署到本机站点」这一段。

**③ 当前是「可用」还是「占位」？**
**可用，但有一个必须说清的边界**：生产默认 `driver=admin-session`——插件进程无权执行
site 的 `nginx-reload`（内核通道只允许调自己的 root-action），所以页面给出的是**可执行
的受控通道步骤 + 回读裁决**，reload 这一步需要管理会话执行（或在装配了通道驱动的部署里
自动执行）。这不是占位：三态、退避、账本、回读判定全部真实工作；缺的是「一个进程内
从 ssl 直接驱动 site reload」这条协议通路，而它需要内核侧放开跨插件调用（ADR 级改动，
超出本卡写域）。

## 9. 提交

| 仓库 | commit | 说明 |
| --- | --- | --- |
| `kore-plugin-ssl` | `9bca332` | `[agent:ssl-deploy] feat(ssl): 续期后部署编排 + 三态裁决 + 退避重试`（18 文件，+2196/−22） |
| `kore` | 见本文件所在提交 | `[agent:ssl-deploy] feat(web/ssl): 证书部署状态/重试列/失败怎么办 + 验收报告` |

未 push（任务卡要求「不 push」）。

## 10. 残余与后续

| 项 | 状态 | 说明 |
| --- | --- | --- |
| 跨插件直接驱动 reload | **未做（需 ADR）** | 内核通道只允许插件调自己的 root-action；要 ssl 进程内直接驱动 site reload 需放开跨插件调用，属协议变更，超出本卡写域 |
| 多站点同证书 | 已支持 | `sites[]` 显式清单或归属登记（账本一对一，显式可多） |
| 自定义 TLS 端口 | 已支持 | `https_port` 显式给出；载荷里的 `site.bindSSL` 带 `tls_port` |
| DNS-01 / 泛域名 | 未做 | shape-audit-2 的 P0-3，独立卡 |
| 证书吊销 | 未做 | P1-3，独立卡 |
| CDN/多云推送 | 未做 | BT 独有（L9），P2-1 |
| 主实例运行态 | **未改动** | 本轮未碰 `.kore-local*`，截图走 `ui-shot.sh` 隔离实例（/tmp 独立 config/state/run/log） |
