# compat-matrix-smoke-r3 · G06 矩阵 0.1.14 全量重跑（10 发行版 + arm64 仿真）

- 任务来源：lead 追加轮（R1 4 发行版 + R2 6 发行版，合计 10 发行版矩阵在 0.1.14 上重跑）
- 时间：2026-11-30 19:29–19:36 +08:00
- 仓库：`kore`（branch `main`）
- 版本：内核 **0.1.14**（版本 bump 提交 `cdf41b4`；构建时 HEAD `92b6db1`，含 bump 后 4 个 docs 提交）
- 被测二进制：本轮按 G-16 命令重新构建的 `bin/kored-linux-amd64` / `bin/kored-linux-arm64`（sha256 见 §1）
- 宿主：`Linux 7.0.0-44-generic x86_64`；Docker Engine `29.7.2`，overlayfs，cgroup v2
- 口径：只认实测退出码 / HTTP 状态码；拉不到镜像记 BLOCKED；arm64 一律标注「非真机」；不改 R1/R2 报告

## 0. 结论先行

| # | 发行版 | 镜像 digest（index） | `kored version` | `serve` + `GET /-/healthz` | 判定 |
| --- | --- | --- | --- | --- | --- |
| 1 | alpine:3.19 | `alpine@sha256:6baf43584bcb78f2e5847d1de515f23499913ac9f12bdf834811a3145eb11ca1` | exit 0，`kored 0.1.14` | 默认镜像 **exit 6**；`apk add --no-cache shadow` 后 **200**，199 ms（2 次） | **PASS（补前置后）\*** |
| 2 | debian:12 | `debian@sha256:1d04200c2ece1d4d75a2a6f8e11ebce7d86a2ae28b34bb2c9cbb3ee9f4953e75` | exit 0，`kored 0.1.14` | 200，210 ms（2 次） | **PASS** |
| 3 | ubuntu:24.04 | `ubuntu@sha256:562111b88caa79c71391c0c4d3c2114a7d5c35915c20561fd893cb1e07929e6b` | exit 0，`kored 0.1.14` | 200，199 ms（2 次） | **PASS** |
| 4 | rockylinux:9 | `rockylinux@sha256:03303863808e9cd79f0c58c833db3e5f9cde9f2abe16804a267b05dc54af86e4` | exit 0，`kored 0.1.14` | 200，210 ms（2 次） | **PASS** |
| 5 | ubuntu:22.04 | `ubuntu@sha256:b000e69a50ff940390233025e7a337fb8469b509e2334fa4d018ac30f3e18cdb` | exit 0，`kored 0.1.14` | 200，199 ms（2 次） | **PASS** |
| 6 | ubuntu:20.04 | `ubuntu@sha256:8feb4d8ca5354def3d8fce243717141ce31e2c428701f6682bd2fafe15388214` | exit 0，`kored 0.1.14` | 200，209 ms（2 次） | **PASS** |
| 7 | debian:11 | `debian@sha256:6f519a81440354a85eb592c5f32109ab80605f6b892455983a6f618bf87fabe9` | exit 0，`kored 0.1.14` | 200，209 ms（2 次） | **PASS** |
| 8 | almalinux:8 | `almalinux@sha256:768bedc30fe0a536adb0a65d2eddb7caad364e514fbddd0ae9e026975f590342` | exit 0，`kored 0.1.14` | 200，209 ms（2 次） | **PASS** |
| 9 | fedora:41 | `fedora@sha256:f1a3fab47bcb3c3ddf3135d5ee7ba8b7b25f2e809a47440936212a3a50957f3d` | exit 0，`kored 0.1.14` | 200，209 ms（2 次） | **PASS** |
| 10 | opensuse/leap:15.6 | `opensuse/leap@sha256:79be7751205ea84559990fb76b1bec71e38d6fad41c70a4f6c921b803b58f421` | exit 0，`kored 0.1.14` | 200，210 ms（2 次） | **PASS** |
| — | debian:12 arm64（QEMU 仿真） | index `sha256:1d04200c2ece…`；arm64 child `sha256:4184f9eb21de…` | exit 0，`kored 0.1.14` | 200，1500 ms（6 次） | **PASS（非真机）** |

\* alpine 默认镜像没有 `shadow-utils`（`groupadd`），root 启动 `serve` 按 R1 已知根因 **exit 6**（原文见 §4）；先 `apk add --no-cache shadow`（`APK_RC=0`，`groupadd` 落到 `/usr/sbin/groupadd`）后同一配置 **healthz 200**。这是**运行前置缺失**，不是 0.1.14 回归。

- `version`：**10/10 PASS**，10 个发行版全部 exit 0 且输出 `kored 0.1.14`（期望值命中）；arm64 仿真同样 exit 0 / `0.1.14`。
- `serve` + `healthz`：**10/10 PASS（alpine 需 `shadow` 前置；默认镜像 exit 6 已实测记录）**，0 BLOCKED。
- 镜像：10 个 tag 均在本地缓存（R1/R2 已拉取），digest 与 R1/R2 记录一致；本轮未重新拉取、无拉取失败。
- arm64：`bin/kored-linux-arm64`（0.1.14）在 debian:12 arm64 下 `version` exit 0、`serve` + `healthz` 200；**QEMU 用户态仿真，非真机**，用后已还原宿主 binfmt。

## 1. 0.1.14 构建与二进制证据

### 1.1 构建命令与退出码

版本源：`Makefile` 的 `VERSION ?= 0.1.14` 与 `cmd/kored/main.go` 的 `var version = "0.1.14"`（`-X main.version` 注入）。构建时 HEAD：`92b6db14412f100333bc7024967114861cb81383`（`cdf41b4` 版本 bump 之后，含 4 个 docs 提交）。

```bash
$ VERSION=$(sed -n 's/^VERSION   ?= //p' Makefile)   # → 0.1.14
$ CGO_ENABLED=0 GOOS=linux GOARCH=amd64 GOAMD64=v1 GOFLAGS= \
    go build -trimpath -buildvcs=false \
    -ldflags="-s -w -X main.version=$VERSION" -o ./bin/kored-linux-amd64 ./cmd/kored
# BUILD_AMD64_RC=0
$ CGO_ENABLED=0 GOOS=linux GOARCH=arm64 GOARM64=v8.0 GOFLAGS= \
    go build -trimpath -buildvcs=false \
    -ldflags="-s -w -X main.version=$VERSION" -o ./bin/kored-linux-arm64 ./cmd/kored
# BUILD_ARM64_RC=0
```

命令与 `Makefile` 的 `cross` 目标中两条 Linux 产物 recipe 等价（G-16：`-trimpath -buildvcs=false`、`-s -w`、`GOAMD64=v1` / `GOARM64=v8.0`、`CGO_ENABLED=0`）。

### 1.2 sha256 / 大小 / mtime

| 二进制 | sha256 | 大小 | mtime |
| --- | --- | --- | --- |
| `bin/kored-linux-amd64` | `835ba1846ddd4312c155e21f7b3191eeb597c49f580f070100c706923c784c0b` | `13562018` 字节（12.9 MiB，< G-03 的 25 MiB） | `2026-11-30 19:32:16.870108499 +0800` |
| `bin/kored-linux-arm64` | `c256aa68daa9a9151b1f192b68d3952560d2f5a10136e5ba0499e491a31258e0` | `12714146` 字节（12.1 MiB） | `2026-11-30 19:32:20.972846104 +0800` |

测试前把两个产物复制到 `.tmp/compat-r3/bin/` 作为稳定被测快照（sha 与 `bin/` 完全一致）；矩阵与 arm64 测试全部针对快照执行；测试结束复核 `bin/` 与快照 sha 仍一致后删除快照，**被测字节 = 当前 `bin/` 字节**。

`kored version` 实测（宿主直接运行 amd64 产物）：

```text
$ ./bin/kored-linux-amd64 version
kored 0.1.14
协议 kore.plugin.v1
VERSION_HOST_RC=0
```

### 1.3 静态链接证据

```text
bin/kored-linux-amd64: ELF 64-bit LSB executable, x86-64, version 1 (SYSV), statically linked, Go BuildID=sG_rbqZ-8xbXnImTlwLP/_z3i934Hj6U4jFCDPmee/aH8Y7Zk-lsmyzAJzMxnz/OUI81kDhhBMr_PvxR0lp, BuildID[sha1]=15f4286053e526507d0d5e49d5442f1eabcc22c7, stripped
bin/kored-linux-arm64: ELF 64-bit LSB executable, ARM aarch64, version 1 (SYSV), statically linked, Go BuildID=R7YVYXCmihPo-vhoL18S/ZeImTckhjTZhOJ25Dm4J/Y8ctUrYXpvgrQ4CKjR92/dMosi1OwTSA8oJwSyHLe, BuildID[sha1]=2b5c19f06c71f8020d76b2de6b5b187d9f09d440, stripped

$ ldd bin/kored-linux-amd64; echo "ldd_amd64_exit=$?"
	不是动态可执行文件
ldd_amd64_exit=1

$ ldd bin/kored-linux-arm64; echo "ldd_arm64_exit=$?"
	不是动态可执行文件
ldd_arm64_exit=1
```

### 1.4 `go version -m` 关键构建参数

```text
bin/kored-linux-amd64: go1.26.8
	build	-buildmode=exe
	build	-compiler=gc
	build	-trimpath=true
	build	CGO_ENABLED=0
	build	GOARCH=amd64
	build	GOOS=linux
	build	GOAMD64=v1

bin/kored-linux-arm64: go1.26.8
	build	-buildmode=exe
	build	-compiler=gc
	build	-trimpath=true
	build	CGO_ENABLED=0
	build	GOARCH=arm64
	build	GOOS=linux
	build	GOARM64=v8.0
```

### 1.5 构建可复现性说明（时间线）

- 19:29 本轮开始时 `bin/` 仍是 0.1.13：amd64 `7d132adf…`、arm64 `8fb04e36…`（`kored version` 输出 0.1.13）。
- 19:32 构建前 `bin/` 已被并发构建为 0.1.14：amd64 `835ba184…`、arm64 `c256aa68…`。
- 本轮按 §1.1 命令在 HEAD `92b6db1` 重建，产物 sha **与构建前完全一致**（`835ba184…` / `c256aa68…`）——同一 HEAD + 同一 flags 可复现，且本次重建没有把产物改成与并发构建不同的字节。

## 2. 测试方法

### 2.1 镜像缓存与 digest

10 个 tag 均在本地缓存（R1 拉取 4 个 + R2 拉取 6 个），本轮只 `docker image inspect` 记录 digest，未重新 `docker pull`：

```bash
for img in alpine:3.19 debian:12 ubuntu:24.04 rockylinux:9 ubuntu:22.04 \
           ubuntu:20.04 debian:11 almalinux:8 fedora:41 opensuse/leap:15.6; do
  docker image inspect "$img" --format '{{index .RepoDigests 0}}'
done
```

digest 见 §0 表格（与 R1/R2 报告一致）。`debian:12` 的 arm64 child manifest：`sha256:4184f9eb21de4caff3f5437c44cabdd00732da98610ea65135159cba2d9d31dc`。

### 2.2 容器内统一脚本

每个发行版一次（`--rm` 不留容器；只读挂载 amd64 快照）：

```bash
docker run --rm -i -v "$PWD/.tmp/compat-r3/bin/kored-linux-amd64:/kored:ro" <image> sh -s <<'EOS'
# 1) version
/kored version; echo "VERSION_RC=$?"
# 2) 最小 config（容器内 /tmp，端口 18899）
mkdir -p /tmp/kore/state /tmp/kore/run /tmp/kore/log /tmp/kore/index
cat > /tmp/kore/config.yaml <<'YAML'
server:
  addr: "127.0.0.1:18899"
auth:
  session_ttl: "12h"
  cookie_secure: "false"
paths:
  state_dir: "/tmp/kore/state"
  run_dir: "/tmp/kore/run"
  log_dir: "/tmp/kore/log"
  index_dir: "/tmp/kore/index"
YAML
# 3) 后台 serve + healthz 轮询（上限 15 s / 75 × 0.2 s；进程提前退出则 break）
#    probe 按镜像自带能力选：curl → wget → bash /dev/tcp
/kored serve --config /tmp/kore/config.yaml >/tmp/kore/serve.log 2>&1 &
pid=$!
start=$(awk '{print $1}' /proc/uptime)
attempts=0; code=000
while [ $attempts -lt 75 ]; do
  attempts=$((attempts+1))
  raw=$(probe_once); code=${raw:-000}
  [ "$code" = "200" ] && break
  kill -0 "$pid" 2>/dev/null || break
  sleep 0.2
done
end=$(awk '{print $1}' /proc/uptime)
# 4) 记录退出码/耗时/存活状态与日志尾行，随后 SIGTERM + wait
kill -TERM "$pid" 2>/dev/null
wait "$pid"; echo "SERVE_RC=$?"
tail -3 /tmp/kore/serve.log
EOS
```

容器内探测函数（与上面同一脚本，置于 `serve` 之前）：

```sh
probe_once() {
  case "$PROBE" in
    curl) curl -s -o /dev/null -w '%{http_code}' --max-time 2 http://127.0.0.1:18899/-/healthz 2>/dev/null ;;
    wget) wget -S -T 2 -O /dev/null http://127.0.0.1:18899/-/healthz 2>&1 \
            | sed -n 's/.*HTTP\/[0-9.]* \([0-9][0-9][0-9]\).*/\1/p' | tail -1 ;;
    bash_tcp) bash -c 'exec 3<>/dev/tcp/127.0.0.1/18899;
              printf "GET /-/healthz HTTP/1.0\r\nHost: 127.0.0.1\r\n\r\n" >&3;
              IFS= read -r l <&3; printf "%s\n" "$l"' 2>/dev/null \
            | sed -n 's/^HTTP\/[0-9.]* \([0-9][0-9][0-9]\).*/\1/p' ;;
    *) echo 000 ;;
  esac
}
```

- `PROBE` 由 `command -v curl / wget / bash` 依次选定；本轮实际使用见 §3 各块 `PROBE=` 行。
- 计时：容器内 `/proc/uptime` 首末差值（10 ms 分辨率），从 `serve` 拉起前到首个 200。
- `SERVE_RC` 是 `SIGTERM` 后 `wait` 的退出码（成功启动后优雅关闭为 0）；失败判定看 `SERVE_RC` 与 `HEALTH_CODE`，不以 `SERVE_RC=0` 单独代表成功。

## 3. 十发行版逐项证据

### 3.1 alpine:3.19 — 默认 serve FAIL（exit 6）

```text
IMAGE_ID=sha256:6baf43584bcb78f2e5847d1de515f23499913ac9f12bdf834811a3145eb11ca1
PRETTY_NAME="Alpine Linux v3.19"
KERNEL=7.0.0-44-generic
kored 0.1.14
协议 kore.plugin.v1
VERSION_RC=0
PROBE=wget
HEALTH_CODE=000
HEALTH_ELAPSED_MS=200
HEALTH_ATTEMPTS=2
SERVE_ALIVE_AT_END=no
SERVE_RC=6
SERVE_LOG_LAST3:
{"time":"2026-11-30T11:33:03.550474551Z","level":"INFO","msg":"状态库已打开","path":"/tmp/kore/state/state.db","schema_version":1}
{"time":"2026-11-30T11:33:03.550484598Z","level":"WARN","msg":"cookie_secure=false：即使经 HTTPS 反向代理访问，会话 cookie 也不带 Secure；仅建议纯本机调试使用","addr":"127.0.0.1:18899"}
{"time":"2026-11-30T11:33:03.55087904Z","level":"ERROR","msg":"创建插件通道共享组失败（root-action 通道不可用）","group":"kore","err":"platform: 插件系统账户不可用: 系统组 kore 不存在，且未找到 groupadd（shadow-utils）"}
DOCKER_RUN_EXIT=0
```

与 R1 根因一致：最小 Alpine 镜像无 `groupadd`（shadow-utils），root 启动 fail-closed。补前置后见 §4。

### 3.2 debian:12 — PASS

```text
IMAGE_ID=sha256:1d04200c2ece1d4d75a2a6f8e11ebce7d86a2ae28b34bb2c9cbb3ee9f4953e75
PRETTY_NAME="Debian GNU/Linux 12 (bookworm)"
KERNEL=7.0.0-44-generic
kored 0.1.14
协议 kore.plugin.v1
VERSION_RC=0
PROBE=bash_tcp
HEALTH_CODE=200
HEALTH_ELAPSED_MS=210
HEALTH_ATTEMPTS=2
SERVE_ALIVE_AT_END=yes
SERVE_RC=0
SERVE_LOG_LAST3:
{"time":"2026-11-30T11:33:04.094815599Z","level":"WARN","msg":"cookie_secure=false：即使经 HTTPS 反向代理访问，会话 cookie 也不带 Secure；仅建议纯本机调试使用","addr":"127.0.0.1:18899"}
{"time":"2026-11-30T11:33:04.10275492Z","level":"INFO","msg":"插件进程降权已启用：插件将以 kore-<id> 运行","kernel_uid":0}
{"time":"2026-11-30T11:33:04.10955572Z","level":"INFO","msg":"kore ready","pid":16,"version":"0.1.14","socket":"/tmp/kore/run/kore.sock","addr":"127.0.0.1:18899"}
DOCKER_RUN_EXIT=0
```

### 3.3 ubuntu:24.04 — PASS

```text
IMAGE_ID=sha256:562111b88caa79c71391c0c4d3c2114a7d5c35915c20561fd893cb1e07929e6b
PRETTY_NAME="Ubuntu 24.04.5 LTS"
KERNEL=7.0.0-44-generic
kored 0.1.14
协议 kore.plugin.v1
VERSION_RC=0
PROBE=bash_tcp
HEALTH_CODE=200
HEALTH_ELAPSED_MS=199
HEALTH_ATTEMPTS=2
SERVE_ALIVE_AT_END=yes
SERVE_RC=0
SERVE_LOG_LAST3:
{"time":"2026-11-30T11:33:04.568765836Z","level":"WARN","msg":"cookie_secure=false：即使经 HTTPS 反向代理访问，会话 cookie 也不带 Secure；仅建议纯本机调试使用","addr":"127.0.0.1:18899"}
{"time":"2026-11-30T11:33:04.576658077Z","level":"INFO","msg":"插件进程降权已启用：插件将以 kore-<id> 运行","kernel_uid":0}
{"time":"2026-11-30T11:33:04.583774942Z","level":"INFO","msg":"kore ready","pid":16,"version":"0.1.14","socket":"/tmp/kore/run/kore.sock","addr":"127.0.0.1:18899"}
DOCKER_RUN_EXIT=0
```

### 3.4 rockylinux:9 — PASS

```text
IMAGE_ID=sha256:03303863808e9cd79f0c58c833db3e5f9cde9f2abe16804a267b05dc54af86e4
PRETTY_NAME="Rocky Linux 9.9 (Blue Onyx)"
KERNEL=7.0.0-44-generic
kored 0.1.14
协议 kore.plugin.v1
VERSION_RC=0
PROBE=curl
HEALTH_CODE=200
HEALTH_ELAPSED_MS=210
HEALTH_ATTEMPTS=2
SERVE_ALIVE_AT_END=yes
SERVE_RC=0
SERVE_LOG_LAST3:
{"time":"2026-11-30T11:33:05.08075912Z","level":"WARN","msg":"cookie_secure=false：即使经 HTTPS 反向代理访问，会话 cookie 也不带 Secure；仅建议纯本机调试使用","addr":"127.0.0.1:18899"}
{"time":"2026-11-30T11:33:05.090721598Z","level":"INFO","msg":"插件进程降权已启用：插件将以 kore-<id> 运行","kernel_uid":0}
{"time":"2026-11-30T11:33:05.098153732Z","level":"INFO","msg":"kore ready","pid":15,"version":"0.1.14","socket":"/tmp/kore/run/kore.sock","addr":"127.0.0.1:18899"}
DOCKER_RUN_EXIT=0
```

### 3.5 ubuntu:22.04 — PASS

```text
IMAGE_ID=sha256:b000e69a50ff940390233025e7a337fb8469b509e2334fa4d018ac30f3e18cdb
PRETTY_NAME="Ubuntu 22.04.5 LTS"
KERNEL=7.0.0-44-generic
kored 0.1.14
协议 kore.plugin.v1
VERSION_RC=0
PROBE=bash_tcp
HEALTH_CODE=200
HEALTH_ELAPSED_MS=199
HEALTH_ATTEMPTS=2
SERVE_ALIVE_AT_END=yes
SERVE_RC=0
SERVE_LOG_LAST3:
{"time":"2026-11-30T11:33:05.556984445Z","level":"WARN","msg":"cookie_secure=false：即使经 HTTPS 反向代理访问，会话 cookie 也不带 Secure；仅建议纯本机调试使用","addr":"127.0.0.1:18899"}
{"time":"2026-11-30T11:33:05.563541903Z","level":"INFO","msg":"插件进程降权已启用：插件将以 kore-<id> 运行","kernel_uid":0}
{"time":"2026-11-30T11:33:05.569112401Z","level":"INFO","msg":"kore ready","pid":16,"version":"0.1.14","socket":"/tmp/kore/run/kore.sock","addr":"127.0.0.1:18899"}
DOCKER_RUN_EXIT=0
```

### 3.6 ubuntu:20.04 — PASS

```text
IMAGE_ID=sha256:8feb4d8ca5354def3d8fce243717141ce31e2c428701f6682bd2fafe15388214
PRETTY_NAME="Ubuntu 20.04.6 LTS"
KERNEL=7.0.0-44-generic
kored 0.1.14
协议 kore.plugin.v1
VERSION_RC=0
PROBE=bash_tcp
HEALTH_CODE=200
HEALTH_ELAPSED_MS=209
HEALTH_ATTEMPTS=2
SERVE_ALIVE_AT_END=yes
SERVE_RC=0
SERVE_LOG_LAST3:
{"time":"2026-11-30T11:33:06.058883906Z","level":"WARN","msg":"cookie_secure=false：即使经 HTTPS 反向代理访问，会话 cookie 也不带 Secure；仅建议纯本机调试使用","addr":"127.0.0.1:18899"}
{"time":"2026-11-30T11:33:06.065525566Z","level":"INFO","msg":"插件进程降权已启用：插件将以 kore-<id> 运行","kernel_uid":0}
{"time":"2026-11-30T11:33:06.071928658Z","level":"INFO","msg":"kore ready","pid":17,"version":"0.1.14","socket":"/tmp/kore/run/kore.sock","addr":"127.0.0.1:18899"}
DOCKER_RUN_EXIT=0
```

### 3.7 debian:11 — PASS

```text
IMAGE_ID=sha256:6f519a81440354a85eb592c5f32109ab80605f6b892455983a6f618bf87fabe9
PRETTY_NAME="Debian GNU/Linux 11 (bullseye)"
KERNEL=7.0.0-44-generic
kored 0.1.14
协议 kore.plugin.v1
VERSION_RC=0
PROBE=bash_tcp
HEALTH_CODE=200
HEALTH_ELAPSED_MS=209
HEALTH_ATTEMPTS=2
SERVE_ALIVE_AT_END=yes
SERVE_RC=0
SERVE_LOG_LAST3:
{"time":"2026-11-30T11:33:06.571242911Z","level":"WARN","msg":"cookie_secure=false：即使经 HTTPS 反向代理访问，会话 cookie 也不带 Secure；仅建议纯本机调试使用","addr":"127.0.0.1:18899"}
{"time":"2026-11-30T11:33:06.578818714Z","level":"INFO","msg":"插件进程降权已启用：插件将以 kore-<id> 运行","kernel_uid":0}
{"time":"2026-11-30T11:33:06.584938697Z","level":"INFO","msg":"kore ready","pid":16,"version":"0.1.14","socket":"/tmp/kore/run/kore.sock","addr":"127.0.0.1:18899"}
DOCKER_RUN_EXIT=0
```

### 3.8 almalinux:8 — PASS

```text
IMAGE_ID=sha256:768bedc30fe0a536adb0a65d2eddb7caad364e514fbddd0ae9e026975f590342
PRETTY_NAME="AlmaLinux 8.10 (Cerulean Leopard)"
KERNEL=7.0.0-44-generic
kored 0.1.14
协议 kore.plugin.v1
VERSION_RC=0
PROBE=curl
HEALTH_CODE=200
HEALTH_ELAPSED_MS=209
HEALTH_ATTEMPTS=2
SERVE_ALIVE_AT_END=yes
SERVE_RC=0
SERVE_LOG_LAST3:
{"time":"2026-11-30T11:33:07.091515655Z","level":"WARN","msg":"cookie_secure=false：即使经 HTTPS 反向代理访问，会话 cookie 也不带 Secure；仅建议纯本机调试使用","addr":"127.0.0.1:18899"}
{"time":"2026-11-30T11:33:07.099725379Z","level":"INFO","msg":"插件进程降权已启用：插件将以 kore-<id> 运行","kernel_uid":0}
{"time":"2026-11-30T11:33:07.106254759Z","level":"INFO","msg":"kore ready","pid":16,"version":"0.1.14","socket":"/tmp/kore/run/kore.sock","addr":"127.0.0.1:18899"}
DOCKER_RUN_EXIT=0
```

### 3.9 fedora:41 — PASS

```text
IMAGE_ID=sha256:f1a3fab47bcb3c3ddf3135d5ee7ba8b7b25f2e809a47440936212a3a50957f3d
PRETTY_NAME="Fedora Linux 41 (Container Image)"
KERNEL=7.0.0-44-generic
kored 0.1.14
协议 kore.plugin.v1
VERSION_RC=0
PROBE=curl
HEALTH_CODE=200
HEALTH_ELAPSED_MS=209
HEALTH_ATTEMPTS=2
SERVE_ALIVE_AT_END=yes
SERVE_RC=0
SERVE_LOG_LAST3:
{"time":"2026-11-30T11:33:07.56913969Z","level":"WARN","msg":"cookie_secure=false：即使经 HTTPS 反向代理访问，会话 cookie 也不带 Secure；仅建议纯本机调试使用","addr":"127.0.0.1:18899"}
{"time":"2026-11-30T11:33:07.576511404Z","level":"INFO","msg":"插件进程降权已启用：插件将以 kore-<id> 运行","kernel_uid":0}
{"time":"2026-11-30T11:33:07.581560799Z","level":"INFO","msg":"kore ready","pid":16,"version":"0.1.14","socket":"/tmp/kore/run/kore.sock","addr":"127.0.0.1:18899"}
DOCKER_RUN_EXIT=0
```

### 3.10 opensuse/leap:15.6 — PASS

```text
IMAGE_ID=sha256:79be7751205ea84559990fb76b1bec71e38d6fad41c70a4f6c921b803b58f421
PRETTY_NAME="openSUSE Leap 15.6"
KERNEL=7.0.0-44-generic
kored 0.1.14
协议 kore.plugin.v1
VERSION_RC=0
PROBE=curl
HEALTH_CODE=200
HEALTH_ELAPSED_MS=210
HEALTH_ATTEMPTS=2
SERVE_ALIVE_AT_END=yes
SERVE_RC=0
SERVE_LOG_LAST3:
{"time":"2026-11-30T11:33:08.073143322Z","level":"WARN","msg":"cookie_secure=false：即使经 HTTPS 反向代理访问，会话 cookie 也不带 Secure；仅建议纯本机调试使用","addr":"127.0.0.1:18899"}
{"time":"2026-11-30T11:33:08.078227212Z","level":"INFO","msg":"插件进程降权已启用：插件将以 kore-<id> 运行","kernel_uid":0}
{"time":"2026-11-30T11:33:08.084686572Z","level":"INFO","msg":"kore ready","pid":16,"version":"0.1.14","socket":"/tmp/kore/run/kore.sock","addr":"127.0.0.1:18899"}
DOCKER_RUN_EXIT=0
```

## 4. alpine：补前置后 PASS

同一 `alpine:3.19`，先 `apk add --no-cache shadow`（只改容器层，镜像 digest 不变），再跑同一套 version/serve/healthz：

```text
PRETTY_NAME="Alpine Linux v3.19"
APK_RC=0
/usr/sbin/groupadd
GROUPADD_RC=0
KERNEL=7.0.0-44-generic
kored 0.1.14
协议 kore.plugin.v1
VERSION_RC=0
PROBE=wget
HEALTH_CODE=200
HEALTH_ELAPSED_MS=199
HEALTH_ATTEMPTS=2
SERVE_ALIVE_AT_END=yes
SERVE_RC=0
SERVE_LOG_LAST3:
{"time":"2026-11-30T11:33:24.286264462Z","level":"WARN","msg":"cookie_secure=false：即使经 HTTPS 反向代理访问，会话 cookie 也不带 Secure；仅建议纯本机调试使用","addr":"127.0.0.1:18899"}
{"time":"2026-11-30T11:33:24.28978934Z","level":"INFO","msg":"插件进程降权已启用：插件将以 kore-<id> 运行","kernel_uid":0}
{"time":"2026-11-30T11:33:24.295088305Z","level":"INFO","msg":"kore ready","pid":19,"version":"0.1.14","socket":"/tmp/kore/run/kore.sock","addr":"127.0.0.1:18899"}
```

结论：**补前置后 PASS**。默认 Alpine 最小镜像需 `apk add --no-cache shadow` 才能 root 启动（与 R1 一致，0.1.14 未改变该行为）。

## 5. arm64（QEMU 用户态仿真，非真机）

### 5.1 探测与安装

```text
ls /proc/sys/fs/binfmt_misc/   → llvm-21-runtime.binfmt 、python3.14（无 qemu-aarch64）
docker run --rm --platform linux/arm64 debian:12 uname -m
  → exec /usr/bin/uname: exec format error（CONTROL_BEFORE_RC=255）
docker run --privileged --rm tonistiigi/binfmt --install arm64
  → installing: arm64 OK；BINFMT_INSTALL_RC=0
  → emulators: llvm-21-runtime.binfmt, python3.14, qemu-aarch64
```

### 5.2 arm64 二进制实测（debian:12）

```text
PRETTY_NAME="Debian GNU/Linux 12 (bookworm)"
ARCH=aarch64
KERNEL=7.0.0-44-generic
kored 0.1.14
协议 kore.plugin.v1
VERSION_RC=0
PROBE=bash_tcp
HEALTH_CODE=200
HEALTH_ELAPSED_MS=1500
HEALTH_ATTEMPTS=6
SERVE_ALIVE_AT_END=yes
SERVE_RC=0
SERVE_LOG_LAST3:
{"time":"2026-11-30T11:33:38.014458782Z","level":"WARN","msg":"cookie_secure=false：即使经 HTTPS 反向代理访问，会话 cookie 也不带 Secure；仅建议纯本机调试使用","addr":"127.0.0.1:18899"}
{"time":"2026-11-30T11:33:38.106858333Z","level":"INFO","msg":"插件进程降权已启用：插件将以 kore-<id> 运行","kernel_uid":0}
{"time":"2026-11-30T11:33:38.193178318Z","level":"INFO","msg":"kore ready","pid":37,"version":"0.1.14","socket":"/tmp/kore/run/kore.sock","addr":"127.0.0.1:18899"}
ARM64_DOCKER_EXIT=0
```

镜像：index `debian@sha256:1d04200c2ece1d4d75a2a6f8e11ebce7d86a2ae28b34bb2c9cbb3ee9f4953e75`；arm64 child manifest `sha256:4184f9eb21de4caff3f5437c44cabdd00732da98610ea65135159cba2d9d31dc`。

**标注：非真机。** x86_64 宿主上的 qemu-aarch64 用户态指令翻译；`/proc/cpuinfo` 与内核仍是宿主 x86_64，`ARCH=aarch64` 是 qemu 对客户机 `uname` 的模拟；1500 ms 是仿真耗时，不代表真机性能。

### 5.3 还原

```text
docker run --privileged --rm tonistiigi/binfmt --uninstall arm64
  → uninstalling: aarch64 OK；BINFMT_UNINSTALL_RC=0
ls /proc/sys/fs/binfmt_misc/   → llvm-21-runtime.binfmt 、python3.14（恢复测试前）
docker run --rm --platform linux/arm64 debian:12 uname -m
  → exec /usr/bin/uname: exec format error（CONTROL_AFTER_RC=255）
```

## 6. 清理

- 所有容器均 `--rm`（10 发行版 + alpine 补测 + arm64 + binfmt 安装/卸载）；测试后按镜像过滤 `alpine:3.19` / `debian:12` / `ubuntu:24.04` / `rockylinux:9` / `ubuntu:22.04` / `ubuntu:20.04` / `debian:11` / `almalinux:8` / `fedora:41` / `opensuse/leap:15.6` / `tonistiigi/binfmt` 均为 **0**；`docker ps -a` 共 23 个容器，全部是其它项目既有 `live-*` / `common-*`，未动。
- 宿主 binfmt 已还原（见 §5.3）；测试用临时快照 `.tmp/compat-r3/` 在 sha 复核一致后删除；`bin/` 两个 0.1.14 产物保留（sha 仍为 `835ba184…` / `c256aa68…`）。
- 未触碰 8787 主实例、`.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored` 等运行态资产；未 push。
- 10 个镜像保留（缓存与后续复测），未删除。

## 7. 诚实边界

1. **容器 ≠ 真机**：10 个容器共享宿主内核 `7.0.0-44-generic`，不是各发行版自带内核；容器内 PID 1 是 `sh`、无 systemd。systemd 集成 / 开机自启 / cgroup v2 硬限额 / SELinux enforcing / AppArmor profile / 真实发行版内核行为**均未验证**。
2. **测试面窄**：只验证 `kored version` 与最小 config 的 `serve` + `GET /-/healthz`；未安装插件、未验证插件降权（root-action）通道、未验证 UI / 商店 / 备份 / 证书等业务路径。
3. **身份**：所有容器内以 root 运行；非 root 用户启动、目录权限与降级路径未测。
4. **arm64 是仿真**：qemu-aarch64 用户态仿真运行在 x86_64 宿主上，不是真机；1500 ms 只代表仿真环境；arm64 的 systemd / cgroup / SELinux 等同样未验证。
5. **alpine 是前置缺失**：默认最小镜像缺 `groupadd`，按 R1 已知前置补 `shadow` 后 PASS；本报告不把「补前置后 PASS」等同于默认镜像开箱即用。
6. **镜像 digest**：本轮未重新 `docker pull`，digest 为本地缓存 tag 当前指向（与 R1/R2 一致）；tag 可变，证据锁定在本次 digest。
7. **构建范围**：本轮只重建/验证 linux amd64 + linux arm64 两个产物（G-16 flags 齐备）；未跑 `make cross-build` 五目标全仓门禁——那不属于本矩阵任务。
8. **文档未同步**：`docs/COMPATIBILITY.md` §4.1 仍写「4/10 已取证」，本轮按要求只提交本报告，不改进度文档；R1+R2+R3 已覆盖矩阵 10 行（alpine 需 `shadow` 前置），文档同步需另起检查点（G-06）。

## 8. 复现清单

```bash
# 1) 构建 0.1.14 两产物（构建时 HEAD 92b6db1）
VERSION=$(sed -n 's/^VERSION   ?= //p' Makefile)
CGO_ENABLED=0 GOOS=linux GOARCH=amd64 GOAMD64=v1 GOFLAGS= \
  go build -trimpath -buildvcs=false -ldflags="-s -w -X main.version=$VERSION" \
  -o ./bin/kored-linux-amd64 ./cmd/kored
CGO_ENABLED=0 GOOS=linux GOARCH=arm64 GOARM64=v8.0 GOFLAGS= \
  go build -trimpath -buildvcs=false -ldflags="-s -w -X main.version=$VERSION" \
  -o ./bin/kored-linux-arm64 ./cmd/kored

# 2) 十发行版（每个执行 §2.2 脚本）
docker run --rm -i -v "$PWD/bin/kored-linux-amd64:/kored:ro" ubuntu:24.04 sh -s
# alpine 默认会 exit 6；补前置后再跑（把 §2.2 脚本从 stdin 喂入）：
docker run --rm -i -v "$PWD/bin/kored-linux-amd64:/kored:ro" alpine:3.19 sh -c \
  'apk add --no-cache shadow && exec sh -s' <<'EOS'
# ... §2.2 的 version/config/serve/healthz 脚本 ...
EOS

# 3) arm64（非真机）
docker run --privileged --rm tonistiigi/binfmt --install arm64
docker run --rm -i --platform linux/arm64 \
  -v "$PWD/bin/kored-linux-arm64:/kored:ro" debian:12 sh -s
docker run --privileged --rm tonistiigi/binfmt --uninstall arm64

# 4) 残留检查
docker ps -a --format '{{.Image}}' | grep -Ei 'alpine|debian|ubuntu|rockylinux|almalinux|fedora|opensuse|binfmt' || echo NONE
ls /proc/sys/fs/binfmt_misc/
```
