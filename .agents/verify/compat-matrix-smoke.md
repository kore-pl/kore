# compat-matrix-smoke · G06 Linux 矩阵第一步（4 发行版容器冒烟）

- 任务卡：task-14（verifier：`compat-matrix`）
- 时间：2026-11-30 16:33–16:40 +08:00
- 仓库：`kore`（branch `main`）
- 被测二进制：`bin/kored-linux-amd64`
- 测量时 HEAD：`aa00365d77737689ff5645c94a64b068e15b1405`（16:33 读取）
- 落盘时 HEAD：`c15cce09236673bdd800d477afa71dfeff70e1e1`（共享工作区被并发提交推进；被测二进制 mtime `2026-11-30 13:28:55` 未变，sha256 未变）
- 宿主：`Linux 7.0.0-44-generic x86_64`，Docker Engine `29.7.2`，cgroup v2，overlayfs
- 口径：只认实测退出码 / HTTP 状态码；拉不到镜像记 BLOCKED，不编结果

## 0. 结论先行

| 发行版 | 镜像 manifest digest | `kored version` | `serve` + `GET /-/healthz` | 判定 |
| --- | --- | --- | --- | --- |
| alpine:3.19 | `sha256:6baf43584bcb78f2e5847d1de515f23499913ac9f12bdf834811a3145eb11ca1` | exit 0，`kored 0.1.13` | **exit 6**，healthz 未 200（000，200 ms 内进程已退出） | **FAIL** |
| debian:12 | `sha256:1d04200c2ece1d4d75a2a6f8e11ebce7d86a2ae28b34bb2c9cbb3ee9f4953e75` | exit 0，`kored 0.1.13` | 200，200 ms（2 次探测） | **PASS** |
| ubuntu:24.04 | `sha256:562111b88caa79c71391c0c4d3c2114a7d5c35915c20561fd893cb1e07929e6b` | exit 0，`kored 0.1.13` | 200，210 ms（2 次探测） | **PASS** |
| rockylinux:9 | `sha256:03303863808e9cd79f0c58c833db3e5f9cde9f2abe16804a267b05dc54af86e4` | exit 0，`kored 0.1.13` | 200，220 ms（2 次探测），body `{"status":"ok"}` | **PASS** |

- version：**4/4 PASS**（全部 exit 0 且为 `0.1.13`）。
- serve + healthz：**3/4 PASS，1 FAIL**（alpine 默认镜像）；**0 BLOCKED**（4 个镜像均拉取成功）。
- alpine FAIL 根因已隔离：root 身份启动时 `EnsureGroup("kore")` 找不到 `groupadd`（shadow-utils）→ `exit 6`；同镜像临时 `apk add --no-cache shadow` 后 healthz 200（§4）。

## 1. 二进制与静态链接证据（原文）

```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore
sha256sum bin/kored-linux-amd64
stat -c '%s %y' bin/kored-linux-amd64
git rev-parse HEAD
file bin/kored-linux-amd64
ldd bin/kored-linux-amd64; echo "ldd exit=$?"
go version -m bin/kored-linux-amd64
```

| 项 | 实测值 |
| --- | --- |
| sha256 | `751207ada37765c19c0e7170ae31d80581f9efcd07c140c1a6baf818ca01b7c8` |
| 大小 / mtime | `13521058` 字节（12.9 MiB，< G-03 的 25 MiB）/ `2026-11-30 13:28:55.359` |
| HEAD（测量时） | `aa00365d77737689ff5645c94a64b068e15b1405` |
| `bin/kored` 对照 | sha256 与之完全一致（同一产物） |

`file` 原文：

```text
bin/kored-linux-amd64: ELF 64-bit LSB executable, x86-64, version 1 (SYSV), statically linked, Go BuildID=nTgoKnTGEaJOxrOYX585/-cYoE1YTrHqQ_nWWVlr7/KARJkq4JPY5NMSry8NIt/ERh6caaKHt5B8u0FOG3o, BuildID[sha1]=d68c285fb8bf268b544c812c6fe97cd7dd4f6d21, stripped
```

`ldd` 原文（exit 1）：

```text
	不是动态可执行文件
```

`go version -m` 关键行原文：

```text
bin/kored-linux-amd64: go1.26.8
	path	github.com/pengtang1024/kore/cmd/kored
	build	-buildmode=exe
	build	-trimpath=true
	build	CGO_ENABLED=0
	build	GOARCH=amd64
	build	GOOS=linux
	build	GOAMD64=v1
```

结论：`statically linked` + `ldd` 拒绝（非动态可执行文件）+ `CGO_ENABLED=0`/`GOAMD64=v1`/`-trimpath` 齐备，满足 G-16 构建基线；`stripped` 与 `-s -w` 一致。

## 2. 统一测试方法

每个发行版执行同一段容器内脚本（`docker run --rm -i -e KORE_HOME=/tmp/kore-home -v <bin>:/kored:ro <image> sh -s`）：

```bash
# a) version
/kored version; echo "VERSION_RC=$?"

# b) 最小配置（不复制 .kore-local.yaml 的哈希；auth 留空由首启生成一次性凭据，非 TTY 不打印明文）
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

# c) 后台起 serve，轮询 healthz（上限 15 s / 75 × 0.2 s），记录首个 200 的状态码与耗时
/kored serve --config /tmp/kore/config.yaml >/tmp/kore/serve.log 2>&1 &
# probe 工具按镜像自带能力选：curl → bash /dev/tcp → busybox wget -S
# 计时：/proc/uptime 首末差值（10 ms 分辨率），非进程启动时刻
# d) kill 后 wait，记录 serve 退出码与日志
```

容器内 `/etc/os-release` 与宿主内核：

| 发行版 | `PRETTY_NAME` | 容器内 `uname -r` |
| --- | --- | --- |
| alpine:3.19 | `Alpine Linux v3.19` | `7.0.0-44-generic` |
| debian:12 | `Debian GNU/Linux 12 (bookworm)` | `7.0.0-44-generic` |
| ubuntu:24.04 | `Ubuntu 24.04.5 LTS` | `7.0.0-44-generic` |
| rockylinux:9 | `Rocky Linux 9.9 (Blue Onyx)` | `7.0.0-44-generic` |

## 3. 逐发行版证据

### 3.1 alpine:3.19 — FAIL（serve）

- `kored version` → exit **0**

  ```text
  kored 0.1.13
  协议 kore.plugin.v1
  VERSION_RC=0
  ```

- `serve` + healthz → 健康码 **000**，200 ms 后进程已退出；真实退出码 **6**（前台 `timeout 8 /kored serve …` 直取 `SERVE_FOREGROUND_RC=6`，排除 shell 作业回收假象）。
- serve 日志最后一行原文：

  ```json
  {"time":"2026-11-30T08:38:35.325094931Z","level":"ERROR","msg":"创建插件通道共享组失败（root-action 通道不可用）","group":"kore","err":"platform: 插件系统账户不可用: 系统组 kore 不存在，且未找到 groupadd（shadow-utils）"}
  ```

- 降级 WARN 已正常输出（cgroup 委派不可写 / 无 systemd / SELinux disabled / AppArmor 不可用），说明环境探测本身通过；失败点在 root-action 通道的共享组前置。

### 3.2 debian:12 — PASS

```text
VERSION_RC=0
PROBE=bash_tcp
HEALTH_CODE=200
HEALTH_ELAPSED_MS=200
HEALTH_ATTEMPTS=2
SERVE_EXIT_AFTER_KILL=0
{"level":"INFO","msg":"kore ready","pid":19,"version":"0.1.13","socket":"/tmp/kore/run/kore.sock","addr":"127.0.0.1:18899"}
```

### 3.3 ubuntu:24.04 — PASS

```text
VERSION_RC=0
PROBE=bash_tcp
HEALTH_CODE=200
HEALTH_ELAPSED_MS=210
HEALTH_ATTEMPTS=2
SERVE_EXIT_AFTER_KILL=0
{"level":"INFO","msg":"kore ready","pid":19,"version":"0.1.13","socket":"/tmp/kore/run/kore.sock","addr":"127.0.0.1:18899"}
```

### 3.4 rockylinux:9 — PASS

```text
VERSION_RC=0
PROBE=curl
HEALTH_CODE=200
HEALTH_ELAPSED_MS=220
HEALTH_ATTEMPTS=2
HEALTH_BODY={"status":"ok"}
SERVE_EXIT_AFTER_KILL=0
{"level":"INFO","msg":"kore ready","pid":19,"version":"0.1.13","socket":"/tmp/kore/run/kore.sock","addr":"127.0.0.1:18899"}
```

三个 PASS 发行版的 `SERVE_EXIT_AFTER_KILL=0` 是 `SIGTERM` 优雅关闭的返回值（日志无异常）；alpine 的 6 是启动失败，不是 kill 结果。

## 4. alpine FAIL 根因与补充实验

**代码事实**（只读定位，不改源码）：

- `cmd/kored/serve_runtime.go:98-102`：`platform.SystemIdentity().Current()` 判定 UID==0 时调用 `platform.EnsureGroup("kore")`，失败直接 `return nil, exitEnv`（6）。
- `internal/platform/linux_identity.go:336-338`：`groupadd` 候选路径 `/usr/sbin/groupadd`、`/usr/bin/groupadd`、`/sbin/groupadd` 全不存在时报 `系统组 kore 不存在，且未找到 groupadd（shadow-utils）`。
- alpine:3.19 默认镜像不装 shadow-utils，`/usr/bin/wget` 是 busybox；因此 root 默认运行必然命中该分支。

**文档对照**：`docs/COMPATIBILITY.md` §4 把 Alpine 3.19+ 列入 Tier A 矩阵，§9 期望「无 systemd 的容器/最小 rootfs → 正常启动、降级 WARN、healthz 200」；但仓内文档未把 `shadow-utils`（`groupadd`）写成 Alpine 运行前置。仅 `docs/SECURITY.md:491` 承认「跨发行版 groupadd/usermod 的 busybox 形态未实测」。这是一个**文档声明 vs 实测行为**的偏差，不是静默降级（当前行为是显式 ERROR + exit 6）。

**补充实验（只改容器层，镜像 digest 不变）**：同 `alpine:3.19` 内先 `apk add --no-cache shadow`（`APK_RC=0`，`groupadd` 落在 `/usr/sbin/groupadd`），再跑同一配置：

```text
VERSION_RC=0
HEALTH_CODE=200
HEALTH_ELAPSED_MS=210
HEALTH_ATTEMPTS=2
SERVE_RC=0
{"level":"INFO","msg":"kore ready","pid":19,"version":"0.1.13","socket":"/tmp/kore/run/kore.sock","addr":"127.0.0.1:18899"}
```

结论：失败与静态链接 / musl 无关，是 `groupadd` 前置缺失。建议（交 architect 裁决，verifier 不改代码）：

1. 文档侧：在 `docs/COMPATIBILITY.md` §3/§4 或安装文档写明 Alpine 需 `apk add shadow`；或
2. 代码侧：root + 无 `groupadd` 时按 G-16「能力缺失必须走降级矩阵」降级为「root-action 通道不可用」WARN 并继续启动（当前是 exit 6 硬失败）。

## 5. 清理

```bash
docker ps -a --filter 'name=kore-smoke' -q | wc -l
# → 0
```

全部容器使用 `docker run --rm`，另以 `--name kore-smoke-*` 便于显式核对；结束时 0 残留。4 个镜像保留在本地（拉取产物，非容器残留），后续复测应以 §0 的 manifest digest 为准。

## 6. 诚实边界（未测 / 不可外推）

1. **未测的 6 个矩阵行**：Ubuntu 20.04 LTS、Ubuntu 22.04 LTS、Debian 11、RHEL/Alma 8.x、Fedora 38+、openSUSE Leap 15.5+。RHEL 9 / Alma 9 仅用 Rocky 9 代表，未逐发行版复跑；Debian 行只测了 12。矩阵表其余行仍为 `M1 待验`，本报告不改变其状态。
2. **arm64 未测**：仓库有 `bin/kored-linux-arm64`，但本机无 arm64 runner / qemu 矩阵，未执行。
3. **容器 ≠ 真机**：4 个容器共享宿主内核 `7.0.0-44-generic`；容器内 `systemd=false`、`cgroup delegation=false`、SELinux/AppArmor 是容器视角。因此 **systemd 集成、开机自启、cgroup 硬限额、真机 SELinux enforcing、真机文件系统（ext4/xfs/btrfs）** 均未验证；`fs=unknown(0x794c7630)` 是 overlayfs 下的探测结果。
4. **healthz 探测工具差异**：alpine 用 busybox `wget -S`；debian/ubuntu 无 curl/wget，用 bash `/dev/tcp` 手写 HTTP/1.0（只取状态行，不取 body）；rocky 自带 curl（取到 body `{"status":"ok"}`）。三种方式对状态码语义一致，但 header 解析与连接行为不完全等价。
5. **耗时口径**：`HEALTH_ELAPSED_MS` 是「首次探测开始 → 首个 200」的墙钟，含首轮连接失败（attempts=2，约 200 ms），不是 kored 进程启动耗时；`/proc/uptime` 分辨率 10 ms。
6. **镜像 tag 可漂移**：digest 为 2026-11-30 拉取时的 manifest digest；只按 tag 复测可能得到不同镜像。
7. **仅 amd64 二进制**：Windows / macOS（Tier B）与 `GOARM64=v8.0` 产物不在本卡范围。
8. **UDS healthz 未测**：按任务卡走 TCP `127.0.0.1:18899`；`curl --unix-socket … /-/healthz`（COMPATIBILITY §9 M1 口径）未覆盖。
9. **首启凭据**：容器内 `state_dir` 会生成一次性 `initial-admin-credential`（0600，非 TTY 不打印明文），仅存在于容器内，未落入本报告（G-30）。
10. **alpine 判定依赖默认 root 运行**：以非 root 运行会跳过 root-action 通道，可能得到不同结果；本报告的 FAIL 只对「默认镜像 + 默认 root」成立，补充实验证明装 shadow 后 PASS。

## 7. G-29 运行态声明

- 未改动 `.kore-local.yaml`、`.kore-local-state/`、`.kore-local-run/`、`bin/kored`；未重启、未访问 8787 主实例。
- 所有 state / run / log / index 均写在**容器内** `/tmp/kore/`，二进制以 `:ro` 挂载；`KORE_HOME=/tmp/kore-home` 仅作用于容器。
- 本轮**未改动主实例的运行态配置**。
- 仓库侧只新增本报告一个文件，未改源码。

## 8. 复现脚本骨架

```bash
BIN=/home/pt/Work/GolandProjects/kore-pl/kore/bin/kored-linux-amd64
for img in alpine:3.19 debian:12 ubuntu:24.04 rockylinux:9; do
  docker run --rm -i --name "kore-smoke-${img%%:*}" \
    -e KORE_HOME=/tmp/kore-home -v "$BIN:/kored:ro" "$img" sh -s
done
```

容器内步骤见 §2；每个发行版独立记录 `VERSION_RC`、`SERVE` 退出码、`HEALTH_CODE`、`HEALTH_ELAPSED_MS`、`docker inspect` 的 `RepoDigests`。
