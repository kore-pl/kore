# compat-matrix-smoke-r2 · G06 Linux 矩阵第二步（六发行版容器冒烟 + arm64 仿真）

- 任务卡：task-20（独立实测 agent：`compat-r2`）
- 时间：2026-11-30 18:15–18:25 +08:00
- 仓库：`kore`（branch `main`）
- 被测二进制：`bin/kored-linux-amd64` / `bin/kored-linux-arm64`（mtime `2026-11-30 17:47:55`；测试前后 sha256 一致）
- 测量窗口 HEAD：`8920c9d`（18:07）→ `ec1dbac`（18:21）→ `caf6a9c`（18:23，并发提交推进）；结果绑定二进制 sha256，与 HEAD 无关
- 宿主：`Linux 7.0.0-44-generic x86_64`；Docker Engine `29.7.2`，overlayfs，cgroup v2
- 口径：只认实测退出码 / HTTP 状态码；拉不到镜像记 BLOCKED；arm64 一律标注「非真机」

## 0. 结论先行

| 发行版 | 镜像 manifest digest | `kored version` | `serve` + `GET /-/healthz` | 判定 | 根因 / 备注 |
| --- | --- | --- | --- | --- | --- |
| ubuntu:22.04 | `ubuntu@sha256:b000e69a50ff940390233025e7a337fb8469b509e2334fa4d018ac30f3e18cdb` | exit 0，`kored 0.1.13` | 200，200 ms（2 次探测） | **PASS** | — |
| ubuntu:20.04 | `ubuntu@sha256:8feb4d8ca5354def3d8fce243717141ce31e2c428701f6682bd2fafe15388214` | exit 0，`kored 0.1.13` | 200，199 ms（2 次探测） | **PASS** | — |
| debian:11 | `debian@sha256:6f519a81440354a85eb592c5f32109ab80605f6b892455983a6f618bf87fabe9` | exit 0，`kored 0.1.13` | 200，200 ms（2 次探测） | **PASS** | — |
| almalinux:8 | `almalinux@sha256:768bedc30fe0a536adb0a65d2eddb7caad364e514fbddd0ae9e026975f590342` | exit 0，`kored 0.1.13` | 200，209 ms（2 次探测） | **PASS** | — |
| fedora:41 | `fedora@sha256:f1a3fab47bcb3c3ddf3135d5ee7ba8b7b25f2e809a47440936212a3a50957f3d` | exit 0，`kored 0.1.13` | 200，210 ms（2 次探测） | **PASS** | — |
| opensuse/leap:15.6 | `opensuse/leap@sha256:79be7751205ea84559990fb76b1bec71e38d6fad41c70a4f6c921b803b58f421` | exit 0，`kored 0.1.13` | 200，209 ms（2 次探测） | **PASS** | — |
| debian:12（arm64，QEMU 仿真） | index `debian@sha256:1d04200c2ece1d4d75a2a6f8e11ebce7d86a2ae28b34bb2c9cbb3ee9f4953e75`；arm64 manifest `sha256:4184f9eb21de4caff3f5437c44cabdd00732da98610ea65135159cba2d9d31dc` | exit 0，`kored 0.1.13` | 200，1410 ms（6 次探测） | **PASS（非真机）** | qemu-aarch64 用户态仿真，性能数字不代表真机 |

- `version`：**6/6 PASS**（六发行版全部 exit 0 且为 `0.1.13`）；arm64 仿真 **PASS**。
- `serve` + `healthz`：**6/6 PASS，0 FAIL，0 BLOCKED**（六镜像均拉取成功）。
- 六镜像 root 默认均自带 `groupadd`（`/usr/sbin/groupadd`），**未触发** R1 alpine 的 `exit 6`，因此没有执行任何 `apt/dnf/zypper install shadow` 补测。
- arm64：`bin/kored-linux-arm64` 在 debian:12 arm64 下 `version` exit 0，`serve` + `healthz` 200；**QEMU 用户态仿真，非真机**。

## 1. 二进制与静态链接证据

### 1.1 指纹（sha256 / 大小 / mtime）

```bash
sha256sum bin/kored-linux-amd64 bin/kored-linux-arm64
stat -c '%n %s %y' bin/kored-linux-amd64 bin/kored-linux-arm64
```

| 二进制 | sha256 | 大小 | mtime |
| --- | --- | --- | --- |
| `bin/kored-linux-amd64` | `7c63b70aa1a9481622082b429f18e1d67d70f53c7aece9ff5f4aa11c8b416cb1` | `13525154` 字节（12.9 MiB，< G-03 的 25 MiB） | `2026-11-30 17:47:55.682909992 +0800` |
| `bin/kored-linux-arm64` | `ebdc8f4cc71abbf5043bf6a61b17aa7484e6c18e0926787def68f9e6358478f0` | `12714146` 字节（12.1 MiB） | `2026-11-30 17:47:55.732812707 +0800` |

测试结束（18:24）复核：两个 sha256 与 mtime 均未变化，矩阵结果对应上述两个产物。

### 1.2 `file` 原文

```text
bin/kored-linux-amd64: ELF 64-bit LSB executable, x86-64, version 1 (SYSV), statically linked, Go BuildID=Zwv8nb45c6nm63O7SrmL/YNJoHR_e-lt8Ve0AJ6NC/nLs1mhSrpIl5wNRwQUEe/gWZbxs_v-YvmzC1cEXw5, BuildID[sha1]=bb722aefe4f3177ba990e401577a34dd19ec1b88, stripped
bin/kored-linux-arm64: ELF 64-bit LSB executable, ARM aarch64, version 1 (SYSV), statically linked, Go BuildID=xlIl1wAzwZF390s75nQo/pwTzXwbFUeK2BNjIZO8R/nDxLOhqRiyKXcHY8cJh5/u7n_OQ1EVH6ievjbXwdI, BuildID[sha1]=a7b21907ec313f55665a1d7a91babb2461644e8e, stripped
```

### 1.3 `ldd` 原文（均 exit 1）

```text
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

结论：`statically linked` + `ldd` 拒绝（非动态可执行文件）+ `CGO_ENABLED=0` + `-trimpath` + `GOAMD64=v1` / `GOARM64=v8.0` 齐备，满足 G-16 构建基线；`stripped` 与 `-s -w` 一致。

## 2. 测试方法（命令原文）

### 2.1 镜像拉取

```bash
for img in ubuntu:22.04 ubuntu:20.04 debian:11 almalinux:8 fedora:41 opensuse/leap:15.6; do
  docker pull "$img"; echo "rc=$?"
done
```

| 镜像 | pull rc | 拉取耗时 | `Digest:` 原文 |
| --- | --- | --- | --- |
| ubuntu:22.04 | 0 | 20 s | `sha256:b000e69a50ff940390233025e7a337fb8469b509e2334fa4d018ac30f3e18cdb` |
| ubuntu:20.04 | 0 | 18 s | `sha256:8feb4d8ca5354def3d8fce243717141ce31e2c428701f6682bd2fafe15388214` |
| debian:11 | 0 | 32 s | `sha256:6f519a81440354a85eb592c5f32109ab80605f6b892455983a6f618bf87fabe9` |
| almalinux:8 | 0 | 77 s | `sha256:768bedc30fe0a536adb0a65d2eddb7caad364e514fbddd0ae9e026975f590342` |
| fedora:41 | 0 | 57 s | `sha256:f1a3fab47bcb3c3ddf3135d5ee7ba8b7b25f2e809a47440936212a3a50957f3d` |
| opensuse/leap:15.6 | 0 | 57 s | `sha256:79be7751205ea84559990fb76b1bec71e38d6fad41c70a4f6c921b803b58f421` |

六个 `docker pull` 全部 `rc=0`，无 BLOCKED。

### 2.2 容器内统一脚本

命令模板（每个发行版一次，`--rm` 不留容器；二进制只读挂载）：

```bash
docker run --rm -i -v "$PWD/bin/kored-linux-amd64:/kored:ro" <image> sh -s <<'EOS'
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
# 3) 后台 serve + healthz 轮询（上限 15 s / 75 × 0.2 s）
#    probe 按镜像自带能力选：curl → wget → bash /dev/tcp
/kored serve --config /tmp/kore/config.yaml >/tmp/kore/serve.log 2>&1 &
pid=$!
start=$(awk '{print $1}' /proc/uptime)
attempts=0; code=000
while [ $attempts -lt 75 ]; do
  attempts=$((attempts+1))
  raw=$(probe_once); code=${raw:-000}
  [ "$code" = "200" ] && break
  sleep 0.2
done
end=$(awk '{print $1}' /proc/uptime)
# 4) 记录执行/杀进程后退出码与日志尾行
kill -TERM "$pid" 2>/dev/null
wait "$pid"; echo "SERVE_RC=$?"
tail -2 /tmp/kore/serve.log
EOS
```

容器内探测函数（与上面同一脚本，置于 `serve` 之前）：

```sh
probe_once() {
  case "$PROBE" in
    curl) curl -s -o /dev/null -w '%{http_code}' --max-time 2 http://127.0.0.1:18899/-/healthz 2>/dev/null ;;
    wget) wget -S -O /dev/null --timeout=2 http://127.0.0.1:18899/-/healthz 2>&1 \
            | sed -n 's/.*HTTP\/[0-9.]* \([0-9][0-9][0-9]\).*/\1/p' | tail -1 ;;
    bash_tcp) bash -c 'exec 3<>/dev/tcp/127.0.0.1/18899;
              printf "GET /-/healthz HTTP/1.0\r\nHost: 127.0.0.1\r\n\r\n" >&3;
              IFS= read -r l <&3; printf "%s\n" "$l"' 2>/dev/null \
            | sed -n 's/^HTTP\/[0-9.]* \([0-9][0-9][0-9]\).*/\1/p' ;;
    *) echo 000 ;;
  esac
}
```

- `PROBE` 由 `command -v curl / wget / bash` 依次选定；`probe_once` 只在容器内回环探测，不依赖外部网络。
- 计时：容器内 `/proc/uptime` 首末差值（10 ms 分辨率），从 `serve` 拉起前到首个 200，非进程启动时刻。
- `SERVE_RC` 是 `SIGTERM` 后 `wait` 的退出码（优雅关闭为 0）；启动成功由 `SERVE_ALIVE_AT_END=yes` + `HEALTH_CODE=200` 判定，不用 `SERVE_RC=0` 代替。
- 探测工具选择：ubuntu:22.04 / ubuntu:20.04 / debian:11 无 curl/wget，用 `bash /dev/tcp`；almalinux:8 / fedora:41 / opensuse/leap:15.6 自带 `/usr/bin/curl`，用 `curl -w '%{http_code}'`。

## 3. 六发行版逐项证据

### 3.1 ubuntu:22.04 — PASS

```text
IMAGE_ID=sha256:b000e69a50ff940390233025e7a337fb8469b509e2334fa4d018ac30f3e18cdb
PRETTY_NAME="Ubuntu 22.04.5 LTS"
KERNEL=7.0.0-44-generic
kored 0.1.13
协议 kore.plugin.v1
VERSION_RC=0
PROBE=bash_tcp
HEALTH_CODE=200
HEALTH_ELAPSED_MS=200
HEALTH_ATTEMPTS=2
SERVE_ALIVE_AT_END=yes
SERVE_RC=0
SERVE_LOG_LAST2:
{"time":"2026-11-30T10:19:53.26430686Z","level":"INFO","msg":"插件进程降权已启用：插件将以 kore-<id> 运行","kernel_uid":0}
{"time":"2026-11-30T10:19:53.269947875Z","level":"INFO","msg":"kore ready","pid":16,"version":"0.1.13","socket":"/tmp/kore/run/kore.sock","addr":"127.0.0.1:18899"}
DOCKER_RUN_EXIT=0
```

### 3.2 ubuntu:20.04 — PASS

```text
IMAGE_ID=sha256:8feb4d8ca5354def3d8fce243717141ce31e2c428701f6682bd2fafe15388214
PRETTY_NAME="Ubuntu 20.04.6 LTS"
KERNEL=7.0.0-44-generic
kored 0.1.13
协议 kore.plugin.v1
VERSION_RC=0
PROBE=bash_tcp
HEALTH_CODE=200
HEALTH_ELAPSED_MS=199
HEALTH_ATTEMPTS=2
SERVE_ALIVE_AT_END=yes
SERVE_RC=0
SERVE_LOG_LAST2:
{"time":"2026-11-30T10:19:53.842972561Z","level":"INFO","msg":"插件进程降权已启用：插件将以 kore-<id> 运行","kernel_uid":0}
{"time":"2026-11-30T10:19:53.848996659Z","level":"INFO","msg":"kore ready","pid":16,"version":"0.1.13","socket":"/tmp/kore/run/kore.sock","addr":"127.0.0.1:18899"}
DOCKER_RUN_EXIT=0
```

### 3.3 debian:11 — PASS

```text
IMAGE_ID=sha256:6f519a81440354a85eb592c5f32109ab80605f6b892455983a6f618bf87fabe9
PRETTY_NAME="Debian GNU/Linux 11 (bullseye)"
KERNEL=7.0.0-44-generic
kored 0.1.13
协议 kore.plugin.v1
VERSION_RC=0
PROBE=bash_tcp
HEALTH_CODE=200
HEALTH_ELAPSED_MS=200
HEALTH_ATTEMPTS=2
SERVE_ALIVE_AT_END=yes
SERVE_RC=0
SERVE_LOG_LAST2:
{"time":"2026-11-30T10:19:54.425216119Z","level":"INFO","msg":"插件进程降权已启用：插件将以 kore-<id> 运行","kernel_uid":0}
{"time":"2026-11-30T10:19:54.431214665Z","level":"INFO","msg":"kore ready","pid":16,"version":"0.1.13","socket":"/tmp/kore/run/kore.sock","addr":"127.0.0.1:18899"}
DOCKER_RUN_EXIT=0
```

### 3.4 almalinux:8 — PASS

```text
IMAGE_ID=sha256:768bedc30fe0a536adb0a65d2eddb7caad364e514fbddd0ae9e026975f590342
PRETTY_NAME="AlmaLinux 8.10 (Cerulean Leopard)"
KERNEL=7.0.0-44-generic
kored 0.1.13
协议 kore.plugin.v1
VERSION_RC=0
PROBE=curl
HEALTH_CODE=200
HEALTH_ELAPSED_MS=209
HEALTH_ATTEMPTS=2
SERVE_ALIVE_AT_END=yes
SERVE_RC=0
SERVE_LOG_LAST2:
{"time":"2026-11-30T10:19:54.965785621Z","level":"INFO","msg":"插件进程降权已启用：插件将以 kore-<id> 运行","kernel_uid":0}
{"time":"2026-11-30T10:19:54.972029647Z","level":"INFO","msg":"kore ready","pid":16,"version":"0.1.13","socket":"/tmp/kore/run/kore.sock","addr":"127.0.0.1:18899"}
DOCKER_RUN_EXIT=0
```

### 3.5 fedora:41 — PASS

```text
IMAGE_ID=sha256:f1a3fab47bcb3c3ddf3135d5ee7ba8b7b25f2e809a47440936212a3a50957f3d
PRETTY_NAME="Fedora Linux 41 (Container Image)"
KERNEL=7.0.0-44-generic
kored 0.1.13
协议 kore.plugin.v1
VERSION_RC=0
PROBE=curl
HEALTH_CODE=200
HEALTH_ELAPSED_MS=210
HEALTH_ATTEMPTS=2
SERVE_ALIVE_AT_END=yes
SERVE_RC=0
SERVE_LOG_LAST2:
{"time":"2026-11-30T10:19:55.423826214Z","level":"INFO","msg":"插件进程降权已启用：插件将以 kore-<id> 运行","kernel_uid":0}
{"time":"2026-11-30T10:19:55.430172536Z","level":"INFO","msg":"kore ready","pid":16,"version":"0.1.13","socket":"/tmp/kore/run/kore.sock","addr":"127.0.0.1:18899"}
DOCKER_RUN_EXIT=0
```

### 3.6 opensuse/leap:15.6 — PASS

```text
IMAGE_ID=sha256:79be7751205ea84559990fb76b1bec71e38d6fad41c70a4f6c921b803b58f421
PRETTY_NAME="openSUSE Leap 15.6"
KERNEL=7.0.0-44-generic
kored 0.1.13
协议 kore.plugin.v1
VERSION_RC=0
PROBE=curl
HEALTH_CODE=200
HEALTH_ELAPSED_MS=209
HEALTH_ATTEMPTS=2
SERVE_ALIVE_AT_END=yes
SERVE_RC=0
SERVE_LOG_LAST2:
{"time":"2026-11-30T10:19:55.931619267Z","level":"INFO","msg":"插件进程降权已启用：插件将以 kore-<id> 运行","kernel_uid":0}
{"time":"2026-11-30T10:19:55.937908781Z","level":"INFO","msg":"kore ready","pid":16,"version":"0.1.13","socket":"/tmp/kore/run/kore.sock","addr":"127.0.0.1:18899"}
DOCKER_RUN_EXIT=0
```

## 4. 运行前置探测：groupadd（为什么本轮没有 exit 6）

在跑矩阵前，对六个镜像逐个做只读前置探测：

```bash
docker run --rm <image> sh -c 'command -v groupadd; command -v useradd; command -v bash; command -v curl; command -v wget'
```

| 镜像 | `groupadd` | `useradd` | `bash` | `curl` / `wget` |
| --- | --- | --- | --- | --- |
| ubuntu:22.04 | `/usr/sbin/groupadd` | `/usr/sbin/useradd` | `/usr/bin/bash` | MISSING / MISSING |
| ubuntu:20.04 | `/usr/sbin/groupadd` | `/usr/sbin/useradd` | `/usr/bin/bash` | MISSING / MISSING |
| debian:11 | `/usr/sbin/groupadd` | `/usr/sbin/useradd` | `/bin/bash` | MISSING / MISSING |
| almalinux:8 | `/usr/sbin/groupadd` | `/usr/sbin/useradd` | `/usr/bin/bash` | `/usr/bin/curl` / MISSING |
| fedora:41 | `/usr/sbin/groupadd` | `/usr/sbin/useradd` | `/usr/bin/bash` | `/usr/bin/curl` / MISSING |
| opensuse/leap:15.6 | `/usr/sbin/groupadd` | `/usr/sbin/useradd` | `/usr/bin/bash` | `/usr/bin/curl` / MISSING |

六个镜像 root 默认均带 `shadow-utils` 的 `groupadd`，`serve` 启动未命中 R1 alpine 的「未找到 groupadd（shadow-utils）」分支，**没有出现 exit 6，也没有执行任何 `apt/dnf/zypper install shadow` 补测**。Alpine 的 `apk add --no-cache shadow` 前置结论仍按 R1（[compat-matrix-smoke.md](./compat-matrix-smoke.md) §4），本轮未重测 alpine。

## 5. arm64（QEMU 用户态仿真，非真机）

### 5.1 初始 binfmt 探测

```bash
ls /proc/sys/fs/binfmt_misc/
# llvm-21-runtime.binfmt  python3.14  register  status
ls /usr/bin/qemu-aarch64* /usr/local/bin/qemu-aarch64*
# 均不存在
```

对照组（未装 arm64 仿真器）：

```bash
docker run --rm --platform linux/arm64 debian:12 uname -m
# exec /usr/bin/uname: exec format error
# exit=255
```

确认「目前 qemu-aarch64 不存在」，arm64 容器不可运行。

### 5.2 安装 binfmt（命令与原文）

```bash
docker run --privileged --rm tonistiigi/binfmt --install arm64
# BINFMT_INSTALL_RC=0（耗时 51 s，含拉取 tonistiigi/binfmt:latest）
```

关键原文：

```text
Digest: sha256:400a4873b838d1b89194d982c45e5fb3cda4593fbfd7e08a02e76b03b21166f0
installing: arm64 OK
{
  "supported": [ "linux/amd64", "linux/amd64/v2", "linux/amd64/v3", "linux/arm64", "linux/386" ],
  "emulators": [ "llvm-21-runtime.binfmt", "python3.14", "qemu-aarch64" ]
}
```

`ls /proc/sys/fs/binfmt_misc/` 出现 `qemu-aarch64`；对照组重跑 `uname -m` 返回 `aarch64`、exit 0。

### 5.3 arm64 二进制实测（debian:12）

```bash
docker run --rm -i --platform linux/arm64 \
  -v "$PWD/bin/kored-linux-arm64:/kored:ro" debian:12 sh -s   # 同一套 version/serve/healthz 脚本
```

```text
PRETTY_NAME="Debian GNU/Linux 12 (bookworm)"
ARCH=aarch64
KERNEL=7.0.0-44-generic
kored 0.1.13
协议 kore.plugin.v1
VERSION_RC=0
PROBE=bash_tcp
HEALTH_CODE=200
HEALTH_ELAPSED_MS=1410
HEALTH_ATTEMPTS=6
SERVE_ALIVE_AT_END=yes
SERVE_RC=0
SERVE_LOG_LAST2:
{"time":"2026-11-30T10:23:03.406766085Z","level":"INFO","msg":"插件进程降权已启用：插件将以 kore-<id> 运行","kernel_uid":0}
{"time":"2026-11-30T10:23:03.472680623Z","level":"INFO","msg":"kore ready","pid":30,"version":"0.1.13","socket":"/tmp/kore/run/kore.sock","addr":"127.0.0.1:18899"}
ARM64_DOCKER_EXIT=0
```

镜像：index digest `debian@sha256:1d04200c2ece1d4d75a2a6f8e11ebce7d86a2ae28b34bb2c9cbb3ee9f4953e75`；`linux/arm64` 平台 manifest `sha256:4184f9eb21de4caff3f5437c44cabdd00732da98610ea65135159cba2d9d31dc`。

**标注：非真机。** 这是 x86_64 宿主上的 qemu-aarch64 用户态指令翻译（容器内 `/proc/cpuinfo` 与内核仍是宿主 x86_64，仅用户态二进制被翻译执行）；`ARCH=aarch64` 来自 qemu 对客户机 `uname` 的模拟，不代表 arm64 硬件；1410 ms 是仿真耗时，不代表真机性能。

### 5.4 宿主 binfmt 还原

```bash
docker run --privileged --rm tonistiigi/binfmt --uninstall arm64
# uninstalling: aarch64 OK
# BINFMT_UNINSTALL_RC=0
```

`/proc/sys/fs/binfmt_misc/` 恢复为测试前的 `llvm-21-runtime.binfmt`、`python3.14` 两项；对照组重跑 `uname -m` 再次 `exec format error`（exit 255），证明宿主 binfmt 状态已还原。

## 6. 清理

- 所有容器均以 `--rm` 运行（含 `tonistiigi/binfmt`）；测试结束 `docker ps -a` 共 23 个容器，全部是其它项目既有的 `live-*` / `common-*`，未动。
- 按镜像过滤复核（均 0）：`ubuntu:22.04` / `ubuntu:20.04` / `debian:11` / `almalinux:8` / `fedora:41` / `opensuse/leap:15.6` / `tonistiigi/binfmt`；`docker ps -a` 镜像名含 `ubuntu|debian|almalinux|fedora|opensuse|binfmt` 的匹配数为 `NONE`。
- 未触碰 8787 主实例、`.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored` 等运行态资产；仓库工作区只新增本报告一个文件。
- 测试准备阶段有一次挂载路径误写（用了父目录而非仓库目录），Docker 自动在 `kore-pl/bin/` 下创建了两层空目录；已用 `dsh-root rmdir` 删除并复核路径不存在，仓库内无残留。
- 六个目标镜像保留（作为证据基座与后续复测缓存），未删除。

## 7. 诚实边界

1. **容器 ≠ 真机**：六个容器共享宿主内核 `7.0.0-44-generic`，不是各发行版自带内核；容器内 PID 1 是 `sh`，**无 systemd**。因此 systemd 集成 / 开机自启 / cgroup v2 硬限额 / SELinux enforcing / AppArmor profile / 真实发行版内核行为**均未验证**，不能拿本报告外推真机。
2. **测试面窄**：只验证 `kored version` 与最小 config 的 `serve` + `GET /-/healthz`；未安装插件、未验证插件降权（root-action）通道、未验证 UI / 商店 / 备份 / 证书等业务路径。
3. **身份**：所有容器内以 root 运行；非 root 用户启动、目录权限与降级路径未测。
4. **arm64 是仿真**：qemu-aarch64 用户态仿真运行在 x86_64 宿主上，不是真机；性能数字（1410 ms）只代表仿真环境；arm64 的 systemd / cgroup / SELinux 等与 amd64 一样未验证。
5. **镜像 digest 口径**：表内为 multi-arch index digest（`docker pull` 的 `Digest:` 同值）；arm64 行另记 `linux/arm64` child manifest digest。tag 可变，证据锁定在本次测量的 digest。
6. **healthz 探测**：容器内 `127.0.0.1:18899` 回环探测，不涉及端口映射、外部网络或防火墙。
7. **Alpine 未重测**：R1 的 alpine FAIL / `apk add shadow` 后 PASS 结论沿用 R1，本轮六镜像与 alpine 无关。
8. **文档未同步**：`docs/COMPATIBILITY.md` §4.1 目前仍写「4/10 已取证」；本任务限定只提交本报告，不改进度文档。R1（4 发行版）+ R2（6 发行版）合计矩阵 10 行均已有至少一个容器冒烟证据（alpine 行需 shadow 前置），文档口径需另起检查点同步（G-06）。

## 8. 复现清单

```bash
# 1) 二进制指纹
sha256sum bin/kored-linux-amd64 bin/kored-linux-arm64
file bin/kored-linux-amd64 bin/kored-linux-arm64

# 2) 六发行版（每个执行 §2.2 脚本；此处以 ubuntu:22.04 为例）
docker run --rm -i -v "$PWD/bin/kored-linux-amd64:/kored:ro" ubuntu:22.04 sh -s

# 3) arm64（非真机）
docker run --privileged --rm tonistiigi/binfmt --install arm64
docker run --rm -i --platform linux/arm64 \
  -v "$PWD/bin/kored-linux-arm64:/kored:ro" debian:12 sh -s
docker run --privileged --rm tonistiigi/binfmt --uninstall arm64

# 4) 残留检查
docker ps -a --format '{{.Image}}' | grep -Ei 'ubuntu|debian|almalinux|fedora|opensuse|binfmt' || echo NONE
```
