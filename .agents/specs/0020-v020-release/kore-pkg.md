> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0081 / RELEASE.md §2.1/§5 / RULES.md

# kore v0.2.0 发布打包执行报告（执行者 kore-pkg）

## 1. 结论与关键 sha

| 项 | 值 |
| --- | --- |
| 打包源码树 | `b4ad26e` = `b4ad26ec3d1cb8869355cdc8259d0c323d95bdc9`（`git archive b4ad26e` 干净树，与 tag 同树） |
| annotated tag | `v0.2.0`；`git cat-file -t v0.2.0` = `tag`；`git rev-parse 'v0.2.0^{}'` = `b4ad26ec3d1cb8869355cdc8259d0c323d95bdc9` |
| `bin/kored` sha256 | `fb16b3390fe31b740b37d392053679c985e21c7093dff89913b94d4fb79283fc`（13840546 B，`kored 0.2.0` / 协议 `kore.plugin.v1`） |
| `dist/kore-0.2.0.tar.gz` sha256 | `63d4446fc595c335ae528382a37ccf2785dda2454540723e6f70eb915169f90f` |
| `size_bytes` | `5210458` |
| 确定性 | 两次独立 `make build` + 打包，tar sha 逐字一致（`SHA_MATCH=1`） |
| 宿主产物 | `kore/dist/kore-0.2.0.tar.gz`、`kore/dist/kore-0.2.0.tar.gz.sha256`（仅用于 release 上传，**未 git add**） |

## 2. VM 环境与工具链

- 临时 VM：`kore-pkg020`，Ubuntu 24.04.5 LTS（`/mnt/data/vm/kore-evidence/noble.img` 只读 backing，30 GiB overlay，4 vCPU / 4096 MiB），IP `192.168.122.182`；仅自建此 VM，未碰其它 VM。
- 工具链：`make 4.3`、`gcc 13.3.0`、`git 2.43.0`、`python3 3.12.3`、`go1.26.8 linux/amd64`、`node v24.21.0`、`pnpm 12.26.0`。
- 源码：`git archive --format=tar.gz b4ad26e` 导出（宿主 sha256 `fbef2075be88a8a3d2a5dba69b4341a23a2bdc6fe8ce0a7fa1579e30aaa9111f`，VM 内回读逐字一致），解压到 `/home/kore/src`；29 个兄弟插件仓的 `info.json` 置于 `/home/kore/kore-plugin-*/info.json` 使 `make version-check` 覆盖 29 仓、不触发 SKIP。
- 首次工具链拷贝 `tar -czf /usr/lib/go-1.26` 未解引用 `src/api/lib` 软链，导致 `make build` / `go vet` 报 `package ... is not in std`，已改用 `tar -h` 完整解引用重拷（Go 1.26.8 stdlib 齐备）后全绿；首轮失败日志保留在 `evidence/ubuntu-noble/kore-pkg020/04-vm-checks-attempt1.log`，无源码改动。

## 3. VM 命令与退出码

均在 VM `/home/kore/src`（`PATH=/usr/local/go/bin:/usr/local/node/bin:$PATH`）执行，逐条记录：

| 命令 | 退出码 | 关键输出 |
| --- | ---: | --- |
| `apt-get update -qq && apt-get install -y -qq make gcc git curl ca-certificates python3 xz-utils` | 0 | GNU Make 4.3 / gcc 13.3.0 / git 2.43.0 |
| `go version` | 0 | `go version go1.26.8 linux/amd64` |
| `node --version` / `pnpm --version` | 0 | `v24.21.0` / `12.26.0` |
| `make web-build` | 0 | `pnpm install --frozen-lockfile`（45 包）+ `tsc -b && vite build`；`[OK] Vite 构建完成: web/dist/index.html web/dist/index.js web/dist/index.css` |
| `make build` | 0 | `[OK] 构建完成: ./bin/kored`；`go version -m`：`CGO_ENABLED=0`、`GOAMD64=v1`、`-trimpath=true`、`-buildvcs=false` |
| `make version-check` | 0 | `[ OK ] version-check: 内核 VERSION=0.2.0 覆盖 29 个插件，全部落在 requires_kore 区间内` |
| `go vet ./...` | 0 | 无诊断输出 |
| `pnpm -C web test` | 0 | `tests 100 / suites 21 / pass 100 / fail 0` |
| `./bin/kored version` | 0 | `kored 0.2.0` / `协议 kore.plugin.v1` |
| 打包第 1 次：`make build` → `mkdir kore-0.2.0 && cp bin/kored kore-0.2.0/kored && (cd kore-0.2.0 && sha256sum kored > checksums.txt)` → 归一 tar/gzip → `(cd dist && sha256sum kore-0.2.0.tar.gz > kore-0.2.0.tar.gz.sha256)` → `(cd dist && sha256sum -c kore-0.2.0.tar.gz.sha256)` | 0 / 0 / 0 / 0 / 0 | `SHA_1=63d4446f…f90f`、`SIZE_BYTES_1=5210458`、`kore-0.2.0.tar.gz: OK` |
| 打包第 2 次（先 `rm -rf kore-0.2.0 dist`，全流程重跑） | 0 / 0 / 0 / 0 / 0 | `SHA_2=63d4446f…f90f`、`SIZE_BYTES_2=5210458`、`kore-0.2.0.tar.gz: OK` |
| `SHA_MATCH`（`SHA1 == SHA2`） | 0 | `SHA_MATCH=1` |
| `(cd kore-0.2.0 && sha256sum -c checksums.txt)` | 0 | `kored: OK` |

打包命令与 `dist-legacy/kore-0.1.20.tar.gz` 结构一致，仅将 `tar -czf` 换为项目既有的确定性归一参数（与 v0.1.20 发版同一 recipe）：

```bash
chmod 755 kore-0.2.0 kore-0.2.0/kored && chmod 644 kore-0.2.0/checksums.txt
mkdir -p dist
tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner --mode='u=rwX,go=rX' -cf - kore-0.2.0 | gzip -9n > dist/kore-0.2.0.tar.gz
( cd dist && sha256sum kore-0.2.0.tar.gz > kore-0.2.0.tar.gz.sha256 )
```

未归一的首轮打包日志保留在 `evidence/ubuntu-noble/kore-pkg020/05-vm-package-attempt1.log`（sidecar 路径与 `SHA_MATCH` 变量取值问题，很快修正；二进制 sha 与归一后一致）。

## 4. 包结构与确定性核对

`tar -tvzf dist/kore-0.2.0.tar.gz` 三次条目与 `dist-legacy/kore-0.1.20.tar.gz` 形态一致（3 条目、0/0、1970-01-01 00:00、gzip mtime=0）：

```text
drwxr-xr-x 0/0               0 1970-01-01 00:00 kore-0.2.0/
-rw-r--r-- 0/0              72 1970-01-01 00:00 kore-0.2.0/checksums.txt
-rwxr-xr-x 0/0        13840546 1970-01-01 00:00 kore-0.2.0/kored
```

`checksums.txt` 内容：`fb16b3390fe31b740b37d392053679c985e21c7093dff89913b94d4fb79283fc  kored`。

宿主回拷后复核：`(cd kore/dist && sha256sum -c kore-0.2.0.tar.gz.sha256)` → `kore-0.2.0.tar.gz: OK`（exit 0）；`stat -c%s` = `5210458`；`git status --short dist/` 显示两文件为 untracked，未 `git add`。

## 5. tag 复核与 VM 清理

```bash
git tag -a v0.2.0 b4ad26ec3d1cb8869355cdc8259d0c323d95bdc9 -m "kore v0.2.0"   # exit 0
git cat-file -t v0.2.0                       # tag
git rev-parse 'v0.2.0^{}'                    # b4ad26ec3d1cb8869355cdc8259d0c323d95bdc9
git for-each-ref refs/tags/v0.2.0 --format='%(refname:short) %(objecttype) %(*objectname)'
# v0.2.0 tag b4ad26ec3d1cb8869355cdc8259d0c323d95bdc9
```

VM 清理：`virsh destroy kore-pkg020` exit 0、`virsh undefine kore-pkg020 --remove-all-storage` exit 0（含 hda/hdb 卷删除）；`virsh list --all` 仅余 `tiny10-live` / `win11-live`（均关闭），`/mnt/data/vm/kore-pkg020.qcow2` 不存在。未提交、未 push、未改源码、未碰运行态。

## 6. 未验证项

- 未 push tag、未建 GitHub/Gitea release（按写域由 lead 统一发布）；远端 tag 与 release 资产 sha 未验。
- 未跑 `make check` 全量门禁与交叉编译五目标（任务只要求 5 条命令；已在 VM 跑 `make version-check`、`go vet ./...`、`pnpm -C web test`）。
- 宿主 8787 健康检查本轮为 `HTTP=000`：`kore.service` 自 2026-12-18 14:40 起即 `inactive (dead)`，与本轮无关，未做任何改动或重启。
- 包内 `kored` 未做安装期真实部署 / 启动烟测（按写域不碰运行态）。

证据目录：`evidence/ubuntu-noble/kore-pkg020/`（00-qcow / 00-virt-install / 01-vm-ip / 01-ssh / 02-scp-toolchain / 02-vm-toolchain / 03-vm-extract / 04-vm-checks[-attempt1] / 05-vm-package[-attempt1] / 06-vm-cleanup）。
