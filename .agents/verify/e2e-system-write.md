# R20 真机 E2E：系统管理写方法（防火墙一键开关 / 日志清理）

日期：2026-11-24 18:02–18:12（Asia/Shanghai）｜Owner：`r20-e2e-system`（🔵 美团味）｜隔离端口：**18882**｜HEAD：`bc9b237f0a71aa079889de213177f43a2085b8ae`

> ▎[🔵 美团味] 做难而正确的事，过程透明、结果说话。空口「方法可调」= 3.25。本轮全部命令 + 退出码 + JSON 原文照录，非 root 降级态如实标注，不伪造真开关成功，不拿自测冒充真机。

## 0. 结论先行

第 11 轮接入的系统管理写方法在**隔离实例真链路**上逐条可调：

- **防火墙**：`firewall.status` 非 root 降级态正确（`available=false` + `E_NEED_ROOT` + hint）；`enable/disable` 的 `dry_run=true` 两步预览真实返回 argv 且**不执行**；`dry_run=false` 在非 root 下显式 403 `E_NEED_ROOT`（不是 401 误判登录失效）。r19-firewall 的 dry_run 两步**成立**。真开关需 root，本机 `uid=1000` + `no_new_privs`（sudo 被拦）**不可测**，如实标注为环境阻塞，未触碰宿主防火墙。
- **日志**：`sources → usage → retention.get/set 往返 → clean dry_run → confirm 真清（移回收区、非 rm）→ clean.restore 撤销 → 文件原位恢复` 全链路真跑通。r19-logclean 的「清理移回收区非 rm + 可撤销」**真链路成立**。
- **安全门实测**：无 `X-Kore-CSRF` 头写请求 401；`clean dry_run=false` 缺 `confirm=true` 400 拒绝、文件未动；restore 幂等。
- **无 FAIL**。判定分布：PASS ×11 / 降级态正确 ×2 / 环境阻塞 ×1（真开关 root 场景）。

## 1. 隔离实例与 G-29 声明（主实例 8787 严格只读）

```text
$ cd /home/pt/Work/GolandProjects/kore && git rev-parse HEAD
输出: bc9b237f0a71aa079889de213177f43a2085b8ae
$ git archive HEAD | tar -x -C /tmp/kore-r20-syswrite/src
$ cd /tmp/kore-r20-syswrite/src && make web-dist &&
    CGO_ENABLED=0 GOAMD64=v1 GOWORK=off go build -trimpath -buildvcs=false \
      -ldflags '-s -w' -o /tmp/kore-r20-syswrite/bin/kored ./cmd/kored
退出码: 0；隔离二进制 11190434 bytes，sha256=5e6012c54b802847f7d9d2759eac32d255e2d84e7ac39286881ef035aabd4763

$ /tmp/kore-r20-syswrite/bin/kored admin-password --set --stdin \
    --config /tmp/kore-r20-syswrite/config/config.yaml      # 口令走 0600 临时文件 *** 占位
输出: 已将口令哈希写入 0600 配置
$ KORE_LOGS_SOURCES='[{"name":"e2e","path":"/tmp/kore-r20-syswrite/data/logs-src/e2e.log","type":"file"}]' \
    /tmp/kore-r20-syswrite/bin/kored serve --config /tmp/kore-r20-syswrite/config/config.yaml
输出: {"msg":"kore ready","pid":2199493,"version":"0.1.1","addr":"127.0.0.1:18882",
       "socket":"/tmp/kore-r20-syswrite/run/kore.sock"}
   WARN kored 非 root：插件降权未生效（uid 1000）
$ curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:18882/-/healthz → 200
```

配置 / state / run / log / 测试数据全部落 `/tmp/kore-r20-syswrite/`；插件通过 store install API 只装进隔离 state；dist sha 与索引逐项核对一致（`logs@0.5.4` index=dist=`34301a77…`、`firewall@0.2.6` index=dist=`f034229f…`）。

**本轮是否改动过主实例的运行态配置：否。** 未碰 `.kore-local.yaml`、`.kore-local-state/`、`.kore-local-run/`、`bin/kored`，未重启 8787。收尾复核：

```text
$ curl 8787/-/healthz → 200
$ pgrep -af 'kored.*serve'
输出: 2128919 /home/pt/Work/GolandProjects/kore/bin/kored serve --config /home/pt/Work/GolandProjects/kore/.kore-local.yaml（主实例，PID 未变）
       ... 18882 /tmp/kore-r20-syswrite/bin/kored serve ...（本轮隔离实例）
$ stat -c '%y %s' bin/kored
输出: 2026-11-24 17:41:45.358780824 +0800 11190434（mtime/大小未变）
$ grep -n index_dir .kore-local.yaml
输出: 12:  index_dir: "/home/pt/Work/GolandProjects/kore-plugins/index"（主配置字面正确，未改）
```

> 说明：`GET /api/v1/system/info` 本版本响应体不含 `paths.index_dir` 键（实测 `paths: <none>`），故 G-29 ①② 以「主配置 index_dir 字面正确 + 主二进制 mtime/PID 未变 + healthz 200 + 本轮未写主运行态」等价坐实，未依赖该响应字段。与 r19-shots2 同口径。**无 workaround，无过期条件问题。**

## 2. 环境口径（防火墙为何走降级态）

```text
$ whoami → pt ; id → uid=1000(pt) gid=1000(pt) groups=...,27(sudo),...
$ sudo -n true
输出: sudo: The "no new privileges" flag is set, which prevents sudo from running as root.
exit: 非 0（NO_SUDO_NOPASSWD）
```

`no_new_privs` 下无法提权；按任务口径，防火墙 `enable/disable` 的 `dry_run=false` 真执行不可测，**不把隔离环境防火墙关掉/打开**。本轮对宿主防火墙零写入。

## 3. E2E 逐条证据（命令 / HTTP / JSON / 判定）

登录与 CSRF：

```text
$ curl -c jar -H 'Content-Type: application/json' -d '{"password":"***"}' \
    http://127.0.0.1:18882/api/v1/auth/login
HTTP=200  {"authenticated":true,"expires_at":"2026-11-24T22:07:21Z"}
$ curl -b jar -d '{}' .../api/v1/invoke/firewall/status        # 无 X-Kore-CSRF 头
HTTP=401  {"code":"E_UNAUTHORIZED","message":"CSRF 校验失败"}
```

写请求统一带 `-H "X-Kore-CSRF: $(从 kore_csrf cookie 取，43 字符)"`。方法名契约：`POST /api/v1/invoke/<plugin>/<plugin>.<action>`；**method 段必须带插件前缀**（前端 `web/dist/logs.js` 注释原文：调用形态 `POST /api/v1/invoke/<id>/<id>.<action>`）。短名 `retention.set` 会触发内核 `400 E_INVALID「方法 "retention.set" 的域与插件 "logs" 不一致」`——这是调用契约，不是产品缺陷；r19-shots 的 UI 接线用的是全名，正确。

| # | 方法（真实调用路径） | 预期 | 实际 HTTP / JSON（口令/token 已脱敏） | 判定 |
| --- | --- | --- | --- | --- |
| 1 | `POST /api/v1/auth/login` | 登录成功 + 下发 CSRF cookie | 200 `{"authenticated":true,...}`；无 CSRF 头写请求 401 | **PASS** |
| 2 | `POST /api/v1/invoke/firewall/firewall.status` | 读状态；非 root 降级 | 200 `{"backend":"ufw","available":false,"enabled":false,"error":"...You need to be root...","error_code":"E_NEED_ROOT","hint":"需 root 权限：请用 sudo/systemd 启动 kored..."}` | **降级态正确** |
| 3 | `POST /api/v1/invoke/firewall/firewall.enable` `{"dry_run":true}` | argv 预览、不执行 | 200 `{"applied":false,"dry_run":true,"backend":"ufw","command":["/usr/sbin/ufw","enable"]}` | **PASS** |
| 4 | `POST /api/v1/invoke/firewall/firewall.disable` `{"dry_run":true}` | argv 预览、不执行 | 200 `{"applied":false,"dry_run":true,"backend":"ufw","command":["/usr/sbin/ufw","disable"]}` | **PASS** |
| 5 | `POST /api/v1/invoke/firewall/firewall.enable` `{"dry_run":false}` | 非 root 显式 E_NEED_ROOT（非 FAIL、非 401） | 403 `{"code":"E_NEED_ROOT","message":"非 root 且内核 root-action 通道不可用，无法执行 ufw enable","hint":"需 root 权限..."}` | **降级态正确** |
| 6 | root 下真执行 enable→disable→恢复原状 | 真开关可逆、恢复 | 本机 uid1000 + no_new_privs，sudo 被拦，未测；未触碰宿主防火墙 | **环境阻塞** |
| 7 | `POST /api/v1/invoke/logs/logs.sources` | 读到登记的测试来源 | 200 `{"sources":[{"name":"e2e","file":"e2e.log","type":"file","exists":true,"readable":true,"size_bytes":12,...}],"count":1}` | **PASS** |
| 8 | `POST /api/v1/invoke/logs/logs.usage` | 占用统计 + 超策略提示 | 200 `{"sources":[{"source":"e2e","active_bytes":12,"rotated_bytes":28,"total_bytes":40,"files":2,"over_policy":true,"reasons":["最旧文件超过保留天数"],...}],"total_bytes":40,"over_count":1,"note":"...可先 logs.clean 的 dry_run 查看清单"}` | **PASS** |
| 9 | `POST /api/v1/invoke/logs/logs.retention.set` `{"source":"e2e","max_files":1}` + `retention.get` | 读写往返 | set 200 `{"source":"e2e","policy":{"max_files":1,...},"saved":true}`；get 200 `{"defaults":{...max_files:30...},"policies":{"e2e":{"max_files":1,...}}}`（生效值与出厂默认可区分） | **PASS** |
| 10 | `POST /api/v1/invoke/logs/logs.clean` `{"dry_run":true}` | 预览 candidates、不移动 | 200 `{"dry_run":true,"candidates":[{"file":"e2e.log.20260102...","reason":"超过保留天数"},{"file":"e2e.log.20260101...","reason":"超过保留份数、超过保留天数"}],"total_bytes":28,"moved":[],"quarantine_bytes":0,"note":"未移动任何文件..."}`；目录仍 3 文件 | **PASS** |
| 11 | `POST /api/v1/invoke/logs/logs.clean` `{"dry_run":false}` 无 confirm | 安全门拒绝 | 400 `{"code":"E_INVALID","message":"真实清理需要 confirm=true（建议先 dry_run 查看清单）"}`；目录仍 3 文件 | **PASS** |
| 12 | `POST /api/v1/invoke/logs/logs.clean` `{"dry_run":false,"confirm":true}` | 移入回收区、非 rm | 200 `{"dry_run":false,"moved":["e2e.log.20260102...","e2e.log.20260101..."],"quarantine_dir":"/tmp/.../state/plugins/logs/quarantine","quarantine_bytes":28,"note":"已将待清理文件移入回收区（可 logs.clean.restore 恢复）；活跃文件与白名单外路径未触碰"}`；`find` 在回收区找到 2 个 14 字节文件，来源目录只剩活跃 `e2e.log` | **PASS** |
| 13 | `POST /api/v1/invoke/logs/logs.clean.restore` `{"source":"e2e"}` | 撤销、文件回原位 | 200 `{"restored":["e2e.log.20260101...","e2e.log.20260102..."],"skipped":[]}`；来源目录恢复 3 文件（mtime 保持 2026-01-01/02），回收区清空；二次 restore 200 `{"restored":[],"skipped":[]}` 幂等 | **PASS** |
| 14 | `POST /api/v1/invoke/logs/logs.usage` 恢复后复核 | 策略仍生效 | 200 reasons 变为 `["轮转文件数超过保留份数","最旧文件超过保留天数"]`（max_files=1 保留），数据回到 40 字节 | **PASS** |

## 4. 重点验证结论（r19-firewall / r19-logclean）

- **r19-firewall dry_run 两步**：`enable/disable` 的 `dry_run=true` 在真链路返回 `WriteResult.command`（`/usr/sbin/ufw enable|disable`）、`applied=false`、不执行、不进 root-action；`dry_run=false` 非 root 走 `E_NEED_ROOT` 显式失败（403），不会误报 401。**成立。**
- **r19-logclean 清理移回收区非 rm + 可撤销**：真清理后文件物理存在于 `<state>/plugins/logs/quarantine/e2e/`（非删除），`restore` 原样移回且 mtime 保留、二次 restore 幂等。**成立。**
- **安全护栏**：CSRF 双提交（缺头 401）、clean 缺 confirm（400）、活跃文件永不入选（清理后 `e2e.log` 始终在）。三条均为真机实测，不是文档声明。

## 5. FAIL 归因

本轮**无 FAIL**。唯一受限项 #6（root 真开关）归因为**环境阻塞**（uid1000 + `no_new_privs`，非前端契约错、非后端缺陷）；后端在非 root 下的响应符合 ADR-0018 契约。`retention.set` 短名 400 是**我的调用姿势错**（method 必须带插件前缀），前端接线正确，非产品缺陷。

## 6. 合规与清理

- **G-07**：全部结论附命令 + HTTP + JSON 原文。
- **G-12 写域**：仅新增本报告；未改源码 / 配置 / 主实例 / git。
- **G-29**：主实例 8787 零改动（第 1 节证据）。
- **G-30**：报告全程口令 `***`、CSRF token 不落盘（脱敏）；`make secret-check` 结果见下。
- **临时资产**：隔离目录 `/tmp/kore-r20-syswrite`（含二进制 / 配置 / state / run / log / 测试日志 / 口令临时文件 / cookie jar）在收尾时整体删除；隔离进程精确 PID `kill`（不 `pkill -f`）。未遗留任何临时脚本。
