# ADR-0077 C5 前置探测：VM 内跑 Go 测试/门禁的可行性

- 探测时间：2026-12-12 13:33–13:40（Asia/Shanghai）
- 角色：`vm-feasibility-probe`（只读 verifier 支援）
- 本轮边界：只读探测；未改任何工作区代码/文档/配置；未跑 go 测试/构建；未创建或启动 VM；未下载镜像；未提交。
- 提权口径：`sudo -n` 因 `NoNewPrivs=1` 被拒，只读的 root 视角命令统一走 `dsh-root`（AGENTS.md §9）。

## 结论先行

**A：VM 内可行。**

一句话理由：lead 给出的前提「`/dev/kvm` 不存在、无 Linux VM」**不成立**——`/dev/kvm` 在 root 命名空间真实存在（字符设备 10:232），`libvirtd` 以 root 运行，探测期间亲眼见到一台 `<domain type='kvm'>`、host-passthrough 的 Ubuntu noble VM 正在运行；cloud image 下载 URL 返回 HTTP 200，virt 工具链与 `default` 网络齐备，宿主 24 核/42 GiB 可用内存/95 GiB 可用磁盘。因此 C5 应按 VM 内验收执行，**不需要**动用 AGENTS.md 的「VM 不可用」例外。

> ⚠️ **给 lead 的前提更正**：`ls -l /dev/kvm` 在 DSH 的 bash 沙箱里返回「No such file or directory」（exit 2），这是沙箱对 `/dev` 的隔离视图，不是机器事实。请据此修正 ADR-0077 / C5 相关论述中的「无 KVM」表述。

---

## 逐项证据（命令 + 退出码 + 关键输出）

### 1. `/dev/kvm` 与 qemu/KVM 能力

| 命令 | 退出码 | 关键输出 |
|---|---|---|
| `ls -l /dev/kvm`（沙箱内） | 2 | `ls: cannot access '/dev/kvm': No such file or directory` |
| `stat /dev/kvm`（沙箱内） | 1 | `stat: cannot statx '/dev/kvm': No such file or directory` |
| `dsh-root ls -l /dev/kvm` | 0 | `crw-rw----+ 1 root kvm 10, 232 Dec 12 13:31 /dev/kvm` |
| `dsh-root stat /dev/kvm` | 0 | `character special file`, `Device Type: a,e8`（=10:232）, `Uid root / Gid kvm(991)`, Birth `2026-12-10 22:55:43` |
| `lsmod \| grep -i kvm` | 0 | `kvm_intel 552960 6` / `kvm 1536000 5 kvm_intel` |
| `getent group kvm` | 0 | `kvm:x:991:libvirt-qemu,pt`（`pt` 在 kvm 组内；当前进程 groups 未刷新出 991） |
| `dsh-root ps ... \| grep libvirtd` | 0 | `root 1904 /usr/sbin/libvirtd --timeout 120` |
| `virsh capabilities` | 0 | x86_64 下同时有 `<domain type='qemu'/>` 与 `<domain type='kvm'/>`；emulator `/usr/bin/qemu-system-x86_64` |
| `virsh domcapabilities` | 0 | `<domain>kvm</domain>`；`host-passthrough supported='yes'`、`host-model supported='yes'` |
| `virsh version` | 0 | libvirt 12.0.0 / QEMU 10.2.1 |

**决定性证据（探测瞬间抓到一台正在运行的 KVM VM）**：

| 命令 | 退出码 | 关键输出 |
|---|---|---|
| `virsh list --all` | 0 | `4  kore-d1-fix  运行`；`- tiny10-live 关闭`；`- win11-live 关闭` |
| `virsh dumpxml kore-d1-fix \| head -3` | 0 | `<domain type='kvm' id='4'>` |
| `virsh dominfo kore-d1-fix` | 0 | `CPU 时间: 110.0s`、`4 vCPU`、`4194304 KiB`、状态 `运行` |
| `virsh dumpxml kore-d1-fix` | 0 | `<cpu mode='host-passthrough' check='none' migratable='on'/>` |
| `virsh domifaddr kore-d1-fix --source lease` | 0 | `vnet3  52:54:00:3a:40:6c  ipv4  192.168.122.152/24` |

即：KVM 不是「理论可用」，而是**当时正在跑一台 Linux KVM guest**（host-passthrough + 4 vCPU + 已取到 NAT IP）。TCG 纯软件模拟（`<domain type='qemu'/>`）虽在 capabilities 中作为后备存在，但**本场景无需退到 TCG**。

**时间线说明**：`kore-d1-fix` 在我探测期间（约 13:35）被它的 owner（另一个并行 agent，名字暗示 D1 修复任务）按批次惯例 `destroy + undefine --remove-all-storage` 清理掉了；再次 `virsh list --all` 只剩两台 Windows VM。这**不是** KVM 失效，而是临时 VM 的正常用完即删。

### 2. 可复用 Linux 磁盘/镜像

| 命令 | 退出码 | 关键输出 |
|---|---|---|
| `dsh-root find /mnt/data/vm ... -name '*.qcow2' -o -name '*.img'`（13:33） | 0 | `/mnt/data/vm/kore-d1-fix/noble.img` 621,284,352 B；`kore-d1-fix.qcow2` 2,137,456,640 B；`seed.iso` 374,784 B；`win11-live.qcow2` 68,730,224,640 B |
| `dsh-root ls -la /mnt/data/vm/kore-evidence/` | 2 | `No such file or directory` —— 目录**不存在**（不是「空」） |
| 同一 find（13:35，清理后） | 0 | 仅剩 `/mnt/data/vm/win11-live.qcow2`；Linux 镜像与 `kore-d1-fix/` 目录均已消失 |
| `dsh-root ls -la /var/lib/libvirt/images/` | 0 | 与 `/mnt/data/vm` 同内容（symlink/bind 视角），无 Linux 镜像 |
| `find ~/.cache -name '*.qcow2' -o -name '*.img'` | 0 | 无 |
| `find /tmp -name '*.qcow2' -o -name '*.img'` | 0 | 无 |

结论：**当前无现成可复用的 Linux 镜像**（`noble.img` 刚被并行 agent 清理），`kore-evidence` 目录也不存在。但这不构成阻塞——见 §3 网络可用。注意 `0009` 批次当时的 `/dev/kvm` 可用记录与现在一致；变的只是临时镜像已被清理。

### 3. 无 KVM 时的可行性 / 联网下载（HEAD only，未下载）

| 命令 | 退出码 | 关键输出 |
|---|---|---|
| `curl -I -m 8 -sS -o /dev/null -w ... https://cloud-images.ubuntu.com/noble/current/noble-server-cloudimg-amd64.img` | 0 | `http_code=200  time=0.926s` |
| `curl -I -m 8 ... https://download.rockylinux.org/pub/rocky/9/images/x86_64/Rocky-9-GenericCloud-Base.latest.x86_64.qcow2` | 0 | `http_code=200  time=0.773s` |
| `command -v virsh virt-install qemu-img cloud-localds qemu-system-x86_64` | 0 | 全部命中 `/usr/bin/*` |
| `virsh net-info default` | 0 | `活跃: 是`、`桥接: virbr0`、`持久: 是` |
| `df -h /mnt/data` / `free -h` / `nproc` | 0 | 可用 95 GiB；内存 61 Gi（available 42 Gi）；24 核 |

- 联网拉镜像**可行**（两个源都是 200，亚秒级响应）；本轮**未实际下载**。
- 容量对 4 vCPU/4 GiB 的 VM 绰绰有余。
- TCG 评估：capabilities 明确支持 `qemu` domain，即使将来 KVM 缺失也能退到纯软件模拟；但 TCG 跑整套 go test -race 会显著变慢，只适合短时冒烟。当前 KVM 可用，**无需走 TCG**。

### 4. 两台 Windows VM 的 Go 工具链

| 命令 | 退出码 | 关键输出 |
|---|---|---|
| `virsh dominfo tiny10-live` / `dominfo win11-live` | 0 | 均 `关闭`；`<domain type='kvm'>`、`pc-q35-10.2` |
| `virsh dumpxml tiny10-live` | 0 | 4 vCPU / 5242880 KiB；盘 `/var/lib/libvirt/tiny-images/win10-tiny.qcow2` |
| `virsh dumpxml win11-live` | 0 | 6 vCPU / 12582912 KiB；盘 `/var/lib/libvirt/images/win11-live.qcow2` |

**Go 工具链：未知。** 未启动 VM，仅凭 domain 定义与磁盘元数据无法判断 Windows guest 内是否装了 Go；本轮不做侵入式检查。

### 5. 宿主 Go 工具链（只读，供 C5 方案选型）

| 命令 | 退出码 | 关键输出 |
|---|---|---|
| `go version` | 0 | `go version go1.26.8 linux/amd64` |
| `go env GOROOT` | 0 | `/usr/lib/go-1.26`（`/usr/local/go` 不存在） |
| `grep -m1 '^go ' kore/go.mod` | 0 | `go 1.26` |

即 VM 内要跑 go test 需要 Go ≥1.26；Ubuntu 24.04 apt 默认的 1.22 不够，须装官方 1.26.x 或从宿主拷贝 toolchain。

---

## 给 C5 的可执行建议（方案 A）

### VM 选型与镜像来源
- **类型**：Linux（Ubuntu 24.04 noble），`--virt-type kvm` / domain `type='kvm'`，`--cpu host-passthrough`（与刚清理的 `kore-d1-fix` 完全同款，已验证可行）。
- **镜像源**：`https://cloud-images.ubuntu.com/noble/current/noble-server-cloudimg-amd64.img`（HEAD 200）。备选 Rocky 9（HEAD 200），但 kore 的 dnf 通道已在 0009 验过，C5  alpine 用 Ubuntu 更省事。
- **命名**：用独立名字如 `kore-c5`，**不要**复用/触碰 `kore-d1-fix`、`tiny10-live`、`win11-live`（并行 agent 可能仍在使用，尤其那两台 Windows VM）。

### 起停骨架（照 0009 §4，仅骨架，本轮未执行）
```bash
# 全部经 dsh-root（root 视角），或由 root 在 /mnt/data/vm 下操作
mkdir -p /mnt/data/vm/kore-evidence
curl -fL -o /mnt/data/vm/kore-evidence/noble.img \
  https://cloud-images.ubuntu.com/noble/current/noble-server-cloudimg-amd64.img
qemu-img info /mnt/data/vm/kore-evidence/noble.img     # 校验

ssh-keygen -t ed25519 -N '' -f /tmp/kore-vm/id_ed25519
cloud-localds /mnt/data/vm/kore-evidence/seed.iso user-data meta-data  # kore 用户 + 公钥 + sudo NOPASSWD
qemu-img create -f qcow2 -F qcow2 \
  -b /mnt/data/vm/kore-evidence/noble.img /mnt/data/vm/kore-evidence/kore-c5.qcow2 20G

virt-install --name kore-c5 --memory 4096 --vcpus 4 --cpu host-passthrough \
  --disk /mnt/data/vm/kore-evidence/kore-c5.qcow2,format=qcow2 \
  --disk /mnt/data/vm/kore-evidence/seed.iso,device=cdrom \
  --import --osinfo detect=on,require=off --network network=default --noautoconsole

virsh domifaddr kore-c5 --source lease    # 取 192.168.122.x
ssh -o StrictHostKeyChecking=no -i /tmp/kore-vm/id_ed25519 kore@<ip>

# 收尾：virsh destroy kore-c5 && virsh undefine kore-c5 --remove-all-storage
```

### Go 工具链如何进 VM（按验收内容二选一）
1. **要跑 go test / vet / race / 交叉编译（C5 的核心）→ VM 内装 Go**：
   - 首选从宿主拷贝已验证的 toolchain（离线、版本精确匹配 go1.26.8）：宿主侧 `tar -C / -czf /tmp/go-1.26.tgz usr/lib/go-1.26` → `scp` 进 VM → VM 内 `sudo tar -C / -xzf go-1.26.tgz` → `export PATH=/usr/lib/go-1.26/bin:$PATH`。
   - 或在 VM 内联网装官方 `go1.26.8.linux-amd64.tar.gz`（VM 经 `default` NAT 可出网；本轮未验证 VM 内出网，仅验证宿主到镜像源可达）。
   - 校验：`go version` 应为 go1.26.x，满足 `kore/go.mod` 的 `go 1.26`。
   - 然后**在 VM 内**执行门禁（遵循 go-testing 约定）：`gofmt -l .`、`go vet ./...`、`go test -race -count=1 -timeout 200s ./...`；证据落 `.agents/specs/<批次>/evidence/ubuntu/`。
2. **只做 HTTP/root-action 端到端（kored + 插件包）→ 宿主构建静态产物 + scp**：
   - 照 0009 §3：`CGO_ENABLED=0 GOWORK=off GOAMD64=v1 go build -trimpath -buildvcs=false -ldflags="-s -w -X main.version=..." -o /tmp/kore-vm/kored ./cmd/kored`；插件 `make dist` + `sha256sum`。
   - scp 进 VM 后按 0009 §5 跑登录/CSRF/root-action/审计/账本三记录。
   - 注意：这**不含 go test**，不能替代 §1 的测试门禁；两条通常都要做。

### 例外条款与免责声明
- 本探测结论为 A，**无需**走 AGENTS.md「VM 不可用」例外；C5 不应以「本机跑 go test」为由跳过 VM。
- 唯一允许在宿主做的是**准备性只读/构建动作**（`go version` 探测、`go build` 静态产物、scp），这与 0009 §3「宿主侧构建，只写工作区/临时目录、不装包、不跑测试」一致；若 C5 中出现任何在宿主执行 go test/vet/race 的情况，必须在证据文件写明「VM 内 KVM 可用（/dev/kvm 10:232、kore-d1-fix 曾以 kvm domain 运行），本次宿主执行属额外/临时措施，非 VM 不可用」——照实写，不要误写成 VM 不可用。

### 并行风险
- 探测中发现另一 agent 正在用 libvirt 起/删临时 VM（13:31 建 `kore-d1-fix`，13:35 删）。C5 起 VM 时使用独立名称与独立证据目录，避免与并行 agent 的 `undefine --remove-all-storage` 互相踩踏；不要碰 `tiny10-live`/`win11-live`（Windows，均关闭，Go 工具链未知）。

---

## 本轮未做的事（供审计）
- 未创建/启动/销毁任何 VM；未下载任何镜像（仅 HEAD）；未跑 go test/build/vet/gofmt；未改工作区任何代码/文档/配置（本报告写入域仅 `.agents/verify/alert-storm-vm-feasibility.md`）；未 git add/commit/push。
