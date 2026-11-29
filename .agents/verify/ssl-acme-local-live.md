# ACME 本地回环 mock CA 真签发验证（task-394）

> 执行者：`acme-live`（本卡执行 worker）｜日期：2026-11-29（Asia/Shanghai）
> 口径：**本地回环 + 隔离临时目录内，临时 mock CA 驱动 kore-plugin-ssl 内置 ACME 协议栈真签出一张 X.509 证书，已验证通过**；**外部真实 CA（Let's Encrypt 等）/ 公网域名 / 主实例 8787 未做、不在本卡范围**（见 §7 边界声明）。
> 写域：唯一提交文件为本报告；`kore-plugin-ssl` 生产代码未改；未 push / 未 tag。

## 1. 基线与写域声明

| 项 | 值 |
| --- | --- |
| 被测插件仓 | `/home/pt/Work/GolandProjects/kore-pl/kore-plugin-ssl`（独立 git 根，HEAD `5598f50`，执行前后 status 干净，未改代码） |
| 报告提交仓 | `/home/pt/Work/GolandProjects/kore-pl/kore`（`git rev-parse --show-toplevel` 实测；HEAD `619b4fa` / branch `main`） |
| Go 工具链 | `go version go1.26.8 linux/amd64` |
| OpenSSL | `OpenSSL 3.5.5 27 Jan 2026` |
| 隔离临时目录 | `kore/.tmp/acme-live-verify-20261129/`（含 driver/ webroot/ certdir/ logs/ gocache/ gomodcache/ driver-bin / ssl-plugin / uds-evidence.json / run.log），已加入 `kore/.git/info/exclude`，**任务结束全删净 + exclude 标记删除** |
| 独立缓存 | 默认 `/home/pt/.cache/go-build` 实测只读（构建报 `read-only file system`）→ 全程用隔离 `GOCACHE`/`GOMODCACHE` 落在临时目录内 |
| mock CA 监听 | `http://127.0.0.1:38987/directory`（固定端口，`net.Listen` 前 `bind` 探测 FREE；仅回环、无外部网络） |
| 插件启动 | 二进制 `ssl-plugin`（`go build` 得到，11,302,422 B）；env `KORE_PLUGIN_SOCK` / `KORE_PLUGIN_ID=ssl` / `KORE_PLUGIN_TOKEN=***`（mock，**非真实凭据**）/ `KORE_SSL_CERT_DIR=<certdir>` |
| 他人 dirty | `kore` 仓执行前后均存在他人 ` M scripts/usability-pending.txt` 与大量 `?? .agents/verify/*` / `?? data/` / `?? dist/` 等；**未改动、未暂存、未提交** |
| 禁区 | 未碰 `8787` / `.kore-local-*` / `.kore-local-state/` / `bin/kored` / 宿主 `/etc` / 外部网络；未改产品代码、backlog、任何版本文件；未 push / tag |
| 合规 | 报告无明文口令 / token / 密钥（G-30）；私钥只落隔离临时目录并随清理删除，未入库 |

### mock CA 的性质（关键）

任务卡预检（task-393）指出 `internal/acme/acmetest` 的 CA 只在单测内（`httptest` + `testing.TB`），不能直接用。本轮据此**复制其 CA / order / challenge 逻辑**到一个临时独立 Go driver（`kore/.tmp/.../driver/main.go`，仅标准库、无 `testing.TB` 依赖）：
- CA 链：根 CA（自签，`Kore Test Root CA`，10y）→ 中间 CA（`Kore Test Intermediate CA`，5y，`MaxPathLen=0`），均为 P-256 ECDSA；
- 叶子证书由中间 CA 签发：`NotBefore=now-1min`、`NotAfter=now+90d`、SAN=`acme.test`、EKU=ServerAuth、串行随机 62bit；
- ACME 协议：`/directory` `/new-nonce` `/new-account` `/new-order` `/order/` `/authz/` `/challenge/` `/finalize/` `/cert/` 全套；JWS ES256 验签、nonce 一次性、JWK/kid 账号查找、keyAuthorization=`token+"."+thumbprint`；
- challenge 直接读 `<webroot>/.well-known/acme-challenge/<token>` 文件比对 keyAuth，匹配即置 authz/challenge 为 `valid`。

驱动侧 UDS 帧协议 `[4字节大端长度][JSON]` 亦用标准库内联实现（`kore.hello` 握手 + 方法调用），**未 import `kore/internal/*`、未 import 任何插件仓库**。

## 2. 七步执行：命令 + 退出码 + 关键输出

### 步骤 1 — 建隔离临时目录 + exclude 标记

```bash
TMPROOT=kore/.tmp/acme-live-verify-20261129
mkdir -p $TMPROOT/{driver,webroot,certdir,logs}
# 在 kore/.git/info/exclude 追加：
#   # acme-live-verify temp workspace
#   /.tmp/acme-live-verify-20261129/
```
退出码：0。目录与标记已建（§6 清理时删除）。

### 步骤 2 — 编译插件二进制 + 写 mock CA driver

插件二进制（用隔离缓存）：
```bash
cd kore-plugin-ssl
GOCACHE=$TMPROOT/gocache GOMODCACHE=$TMPROOT/gomodcache \
  go build -o $TMPROOT/ssl-plugin .
```
退出码：**0**；产物 `ssl-plugin` 11,302,422 B。

driver（全标准库、自包含 UDS + mock CA）：
```bash
cd $TMPROOT/driver && go mod init acme-live-driver
GOCACHE=$TMPROOT/gocache GOMODCACHE=$TMPROOT/gomodcache GOFLAGS=-mod=mod \
  go build -o $TMPROOT/driver-bin .
```
退出码：**0**；产物 `driver-bin` 9,291,380 B。`BUILD_EXIT=0`。

### 步骤 3 — 回环端口探测 + 启动 harness（mock CA + UDS + 插件 + hello 握手）

```bash
# 端口探测（python bind 测试 38987）
python3 -c "import socket; s=socket.socket(); s.bind(('127.0.0.1',38987)); print('FREE')"
# 运行 harness
CA_PORT=38987 TMPROOT=$TMPROOT PLUGIN_BIN=$TMPROOT/ssl-plugin \
  GOCACHE=$TMPROOT/gocache $TMPROOT/driver-bin 2>&1 | tee $TMPROOT/run.log
echo "RUN_EXIT=${PIPESTATUS[0]}"
```
端口探测：`38987 FREE`，退出码 0。harness 退出码：**`RUN_EXIT=0`**。关键输出：

```
EVID CA listening on http://127.0.0.1:38987/directory
EVID handshake method=kore.hello id=684587fe9874f8330cb9a384188d6bec
EVID plugin exit=<nil>
EVID wrote uds-evidence.json
```

`DirectoryURL=http://127.0.0.1:38987/directory` 命中 `internal/acme/directory.go` 的 loopback http 放行分支；`csr.go` 禁 IP/localhost 域名 → 用 `acme.test`；插件路径预检默认指向 `:80` 不可达 → `skip_precheck=true`。

### 步骤 4 — `ssl.acme.auto` 配 `ca=custom` + directory_url + webroot

方法调用（经 UDS，完整 request/response JSON 落 `$TMPROOT/uds-evidence.json`）：
```json
{"method":"ssl.acme.auto","params":{"ca":"custom","directory_url":"http://127.0.0.1:38987/directory","webroot":"<TMPROOT>/webroot","email":"ops@acme.test","key_type":"ecdsa256","confirm":true}}
```
调用退出码：**0**（`err=<nil>`）。关键返回：`"ca":"custom"`、`"directory_url":"http://127.0.0.1:38987/directory"`、`"key_type":"ecdsa256"`、`"hint":"配置已保存；自动续期仍关闭"`。

### 步骤 5 — `ssl.acme.builtin.issue` 真签发

```json
{"method":"ssl.acme.builtin.issue","params":{"domain":"acme.test","webroot":"<TMPROOT>/webroot","email":"ops@acme.test","ca":"custom","directory_url":"http://127.0.0.1:38987/directory","key_type":"ecdsa256","confirm":true,"skip_precheck":true}}
```
调用退出码：**0**（`err=<nil>`）。关键返回（原文）：

```json
{"domain":"acme.test","domains":["acme.test"],"ca":"custom","directory_url":"http://127.0.0.1:38987/directory",
 "cert_path":"<TMPROOT>/certdir/acme.test.crt","key_path":"<TMPROOT>/certdir/acme.test.key",
 "chain_path":"<TMPROOT>/certdir/acme.test.chain.pem","not_after":"2027-02-27T14:48:55Z",
 "days_left":90,"chain_length":2,"order_url":"http://127.0.0.1:38987/order/5",
 "hint":"证书已落盘；到站点页用 ssl.bind.set 登记归属，再用 site.bindSSL 绑定（本仓不写站点配置）"}
```

内置 ACME 协议栈真实走了：账号注册（JWK-first → 创建）→ new-order → HTTP-01 challenge（写 token 文件 → CA 读文件比对 keyAuth → valid）→ CSR → finalize → 下载 leaf+inter 链 → 落盘 + 审计。**非伪造、非预置证书**。

### 步骤 6 — `ssl.acme.builtin.status` + `ssl.list` 读回

两方法均 `err=<nil>`（退出码 0）。关键返回见 §3 第 ⑤⑥ 项。

### 步骤 7 — 加分项：`confirm=false` 负向路径

```json
{"method":"ssl.acme.builtin.issue","params":{"domain":"negative.acme.test",...,"confirm":false,"skip_precheck":true}}
```
返回：`err=&{E_INVALID ACME 签发会联网向 CA 申请证书，必须显式确认}`（退出码 0，业务错误符合预期）。落盘核查：`find <certdir> -name '*negative*'` → **0 个**（守卫在写盘前生效，未产生任何文件）。

## 3. 六项回读：PASS / FAIL

| # | 回读项 | 命令 / 依据 | 结果 |
| --- | --- | --- | --- |
| ① | 签发结果 JSON 含 cert_path/key_path/chain_path/not_after/chain_length | `ssl.acme.builtin.issue` 返回原文（§5） | **PASS**：三路径齐全；`not_after=2027-02-27T14:48:55Z`；`days_left=90`；`chain_length=2` |
| ② | 证书/私钥/链文件真实落盘、权限正确 | `ls -l certdir/acme.test.{crt,key,chain.pem} certdir/acme/audit.jsonl` | **PASS**：`.crt` 615 B / 0644、`.key` 241 B / **0600**、`.chain.pem` 607 B / 0644、`audit.jsonl` 266 B / 0600 |
| ③ | openssl 解析 leaf：域名 acme.test、90 天、签发者链 | `openssl x509 -in acme.test.crt -noout -subject -issuer -dates -ext subjectAltName` + `-text` | **PASS**：`subject=CN=acme.test`；`SAN=DNS:acme.test`；`issuer=CN=Kore Test Intermediate CA`；`notBefore=2026-11-29 14:47:55 GMT` / `notAfter=2027-02-27 14:48:55 GMT`，跨度 **90 天**；ECDSA P-256 / ecdsa-with-SHA256 / EKU=ServerAuth |
| ④ | 链长为 2（leaf + intermediate） | `grep -c 'BEGIN CERTIFICATE'` on `.crt` 与 `.chain.pem`；`cat .crt .chain.pem \| grep -c` | **PASS**：leaf 文件 1 块、chain 文件 1 块（中间 CA）、合计 **2**；`openssl verify -partial_chain -CAfile acme.test.chain.pem acme.test.crt` → `...: OK`（退出码 0）；中间 CA `issuer=CN=Kore Test Root CA`（链根正确） |
| ⑤ | `ssl.list` 通过 UDS 看见该证书 | `ssl.list` 返回原文 | **PASS**：`count=1`，`domain=acme.test`，`issuer=Kore Test Intermediate CA`，`source=acme`，`key_type=ecdsa` / `key_bits=256`，`chain_length=2`，`days_left=90`，`self_signed=false`，`expired=false` |
| ⑥ | 审计记录存在且无明文凭据 | `ssl.acme.builtin.status`.`last_audit` + `cat certdir/acme/audit.jsonl` | **PASS**：两条记录 `action=config` / `action=issue`，`result=ok`，`ca=custom`，`domain=acme.test`，`directory=<回环URL>`；无口令/token/密钥 |

**六项全部 PASS（6/6）。** 额外交叉核对：`openssl x509 -serial -fingerprint -sha256` 得 `serial=33630FEAF3D28A8B`、指纹 `61:7E:5B:D9:...:B3:B2`，与 `ssl.list` 的 `serial=33630feaf3d28a8b`、`fingerprint_sha256=617e5bd9...b3b2` **逐字节一致**——证明 `ssl.list` 读的就是这张真签出的证书。

## 4. 用户可见性（加分项：签完在哪看）

借鉴 task-393 的前端结论：`kore/web/ssl.js:734-744` 的 `load→paintCerts` 负责渲染证书列表；`submitBuiltinIssue`（`ssl.js:599-624`）成功后自动刷新列表。因此走 UI 的「SSL/站点 → 证书列表」即可看到 `acme.test`（`source=acme`、`days_left=90`、签发者 `Kore Test Intermediate CA`）。本次刻意**不碰** `8787` 主实例、不启 UI，仅以 `ssl.list` 的 UDS 返回等价证明「列表可见性」这一环；未走 `ssl.import`（本轮未找到安全的导入契约，不强行调用）。

## 5. 清理与回读（任务结束）

临时资产全部删除，exclude 标记删除，回读确认为空：

```bash
TMPROOT=kore/.tmp/acme-live-verify-20261129
rm -rf "$TMPROOT"
# 删除 kore/.git/info/exclude 中两行标记
```
回读结果：
```bash
test ! -e kore/.tmp/acme-live-verify-20261129 && echo CLEAN
grep -c 'acme-live-verify' kore/.git/info/exclude   # → 0
```
退出码 0；`CLEAN` 输出、exclude 计数 `0`（详见 §6 清理回读记录）。

## 6. 清理回读记录（执行实测）

先校验删除目标绝对路径确为 `kore/.tmp/acme-live-verify-20261129`（`readlink -f` → 路径一致 `TARGET_OK`），再删除。过程：

```bash
# 首次 rm -rf 因 Go module cache 文件只读（0444）部分失败：
#   rm: 无法删除 '.../gomodcache/.../frame.go': 权限不够  （exit 1，残留 19 个文件）
chmod -R u+w "$TMPROOT" && rm -rf "$TMPROOT"
```
第二次 `RM_EXIT=0`。回读实测：

- `test ! -e kore/.tmp/acme-live-verify-20261129 && echo CLEAN` → 退出码 0，输出 **`CLEAN`**
- `grep -c 'acme-live-verify' kore/.git/info/exclude` → 输出 **`0`**（两行标记已删除）
- 隔离 GOCACHE / GOMODCACHE / driver-bin / ssl-plugin / uds-evidence.json / run.log 全部随目录删除，无残留
- `git status --short -- .agents/verify/ssl-acme-local-live.md` → 仅本文件（提交前）

## 7. 诚实边界声明

- 本验证的 CA 是**临时 mock CA（本轮代码生成、仅监听 127.0.0.1、随清理销毁）**，签出的证书**不被任何浏览器/系统信任**，仅用于证明 kore-plugin-ssl 内置 ACME 协议栈能真实走完 HTTP-01 签发闭环并落盘。
- **未做**：外部真实 CA（Let's Encrypt / Sectigo 等）签发、公网域名可达性、EAB 流程、续期定时、主实例 8787 / `.kore-local-*` / 站点绑定 / UI 截图。
- 未改任何产品代码、版本、backlog；未 push / tag；未触碰他人未提交改动。
- 所有失败尝试均如实记录：首次 `openssl verify`（无根锚点）报 `unable to get issuer certificate`，改用 `-partial_chain` 以中间 CA 为信任锚后通过（exit 0）；默认 `GOCACHE` 只读导致首次构建失败，改用隔离缓存后通过。
