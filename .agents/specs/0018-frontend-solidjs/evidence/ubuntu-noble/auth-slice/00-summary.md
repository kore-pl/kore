> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 证据文件，结论以正文为准
# auth-slice · VM 验证摘要（Ubuntu 24.04）

> 采集时间：2026-12-20 23:06–23:32（Asia/Shanghai）· 宿主机：kore-pl 工作区
> 本目录日志由 ssh 会话原样 tee 落盘（含 `set -x` 的命令原文），未手工改写。
> 两轮：01–05 为第一版代码；06–09 为最终代码（aria 属性、类型注解等收尾修改后重新建 VM 复跑）。

## 1. VM 环境

| 项 | 值 |
| --- | --- |
| 域 / 主机名 | `kore-fe-auth`（独立临时 VM，未碰在跑的 `kore-fe-build`） |
| 基础镜像 | `/mnt/data/vm/kore-evidence/noble.img`（qcow2 后备，只读） |
| 磁盘 | `/var/lib/libvirt/images/kore-fe-auth/kore-fe-auth.qcow2`（20G overlay） |
| 系统 | Ubuntu 24.04.5 LTS · kernel 6.8.0-147-generic · 4 vCPU / 4 GiB / 根分区 19G |
| 网络 | libvirt default NAT，第一轮 `192.168.122.176`，第二轮 `192.168.122.235` |
| 访问 | cloud-init seed.iso（NoCloud）+ 临时 ed25519 密钥，仅本次验证使用 |
| Node / pnpm | 从宿主机拷贝同版本：node v24.21.0 + corepack 的 pnpm 12.26.0（`COREPACK_HOME` 用拷贝的 corepack 缓存） |

## 2. 传入的工作树

`rsync -a` 传入 `kore/`，排除 `.git`、`node_modules`、`.verify-gocache*`、`.tmp`、
`.gomodcache-pyext`，以及**运行态/不可读目录** `data/ bin/ logs/ run/ .kore-local*`
（`data/plugin-data`、`data/plugins` 属 root/插件用户，宿主上也不可读，属 G-29 运行态资产）。

## 3. 命令与结果

第一轮（第一版代码）：

| # | 命令 | 退出码 | 日志 |
| --- | --- | --- | --- |
| 01 | `pnpm -C web install --frozen-lockfile` | **0** | `01-pnpm-install.log`（45 包，lockfile 未变） |
| 02 | `pnpm -C web run build`（`tsc -b && vite build`） | **1** | `02-pnpm-build.log` |
| 03 | `pnpm exec tsc -p tsconfig.auth-check.json`（仅本卡三文件） | **0** | `03-tsc-auth-slice.log` |
| 04 | `pnpm -C web run build`（修完本卡错误后复跑） | **1** | `04-full-build.log` |
| 05 | `pnpm -C web exec vite build` + `bash scripts/frontend-check.sh` | **0 / 0** | `05-vite-build-and-frontend-check.log` |

第二轮（最终代码，重新建 VM）：

| # | 命令 | 退出码 | 日志 |
| --- | --- | --- | --- |
| 06 | `pnpm -C web install --frozen-lockfile` | **0** | `06-install-final.log` |
| 07 | `pnpm exec tsc -p tsconfig.auth-check.json`（仅本卡三文件） | **0** | `07-tsc-auth-slice-final.log` |
| 08 | `pnpm -C web run build` | **1** | `08-full-build-final.log` |
| 09 | `pnpm -C web exec vite build` + `bash scripts/frontend-check.sh` | **0 / 0** | `09-vite-and-frontend-final.log` |

## 4. 关键结论

- **本卡三文件类型检查通过**：两轮均 `TSC_AUTH_SLICE_EXIT=0`。
- **全量 `pnpm -C web run build` 未绿**，失败全部来自其它卡的并行在途文件（第二轮点名
  `src/components/{ConfirmDialog,Drawer,EmptyState,Field,FormRow,Modal,Table,Tabs}.tsx`：
  `import { JSX } from 'solid-js'` 在 Solid 2.0 应为 `@solidjs/web`，另有 `Modal/Drawer` children
  重载与 `Tabs` 的 `aria-selected` boolean 类型错误）；**没有一条来自本卡三文件**。
  该快照是共享工作树的瞬时状态，其它卡修复后需重新跑全量。
- **Vite 单独构建成功**（59 modules；第二轮 `index.js` 69.45 kB / gzip 26.53 kB），
  说明本卡代码可正常打包；`scripts/frontend-check.sh` 通过（第二轮首屏 gzip -9 合计
  41095 B ≤ 307200 B），仅体积漂移 WARN（相对旧基线 34105 B，来自并行新增内容，非本卡放宽口径）。
- `make frontend` 未单独跑：它第一步就是 `pnpm -C web run build`，被上面的他人类型错误阻断；
  已用 `vite build` + `frontend-check.sh` 覆盖其后的体积门禁。

## 5. 清理

两台临时 VM 均在验证后 `virsh destroy` + `virsh undefine --remove-all-storage` 并删除磁盘目录；
`kore-fe-build` 未受任何影响（验证前后均为运行态、IP `192.168.122.236` 不变）。
宿主机临时脚本目录已删除。
