# firewall 0.4.0 / site 0.11.1 索引收录与活文档回写（task-190）

> 元信息: 2026-12-01T19:30+08:00 · 执行者 `fw-site-index` · 写域见 §8 · 报告 ≤90 行
> 环境：工作区 `/home/pt/Work/GolandProjects/kore-pl`；`kore-plugins` 与 `kore` 同树，`KORE_PLUGINS_DIR=../kore-plugins` 默认命中

## 0. 结论先行

firewall 0.4.0 与 site 0.11.1 已收录进索引并重签：tarball **自算 sha256 == 伴生 `.sha256` == 索引条目 sha256**（逐字相等），`size_bytes` 取 **release 实测 stat 字节**。kore-plugins 侧 5 道门禁、kore 侧 3 道门禁 **全部 exit 0**。两仓各一次提交（kore-plugins `85ea7e1`；kore 见 §5），未 push、未 amend、未 `git add .`。

## 1. 三方对照（entry ↔ dist ↔ 伴生 .sha256 ↔ 包内清单）

| 插件 | 版本 | 产物提交 | stat 字节 | 自算 sha256（前 16） | 伴生 `.sha256` | 索引 `size_bytes` | 索引 `sha256` | 包内 `info.json.size_bytes` | Δ |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| firewall | 0.4.0 | `a54b09b` | 2886342 | `88ecf7d534d8864c` | 一致 | 2886342 | 一致 | 2886343 | +1 |
| site | 0.11.1 | `07cb1ca` | 2997041 | `f337f29c82cd6fc6` | 一致 | 2997041 | 一致 | 2997043 | +2 |

全量值（可直接复核）：

```text
firewall-0.4.0.tar.gz  2886342  88ecf7d534d8864c5be936d7cadb678fe5c13c610d638a52d0d727c24fe9d3af
site-0.11.1.tar.gz     2997041  f337f29c82cd6fc6d15f81ed7c470cadc0affd8f346a924f4d6a349ff0b26df1
```

包内 `SHA256SUMS`（解包目录内 `sha256sum -c` 真跑，exit 0）：

| 插件 | 包内条目 | 结果 |
| --- | --- | --- |
| firewall 0.4.0 | `info.json` / `bin/firewall` | OK / OK |
| site 0.11.1 | `info.json` / `bin/site` | OK / OK |

**口径（写清，避免下一个人再猜）**：包内 `SHA256SUMS` 装的是 `info.json` 与 `bin/<id>` 的哈希，**不是 tarball 自身指纹**；tarball 指纹只在伴生 `.sha256` 与索引条目里。
**size 口径**：`index.size_bytes` = release 资产实测 stat 字节（`scripts/validate-index.sh` 明文「`size_bytes` 是自指估算值…权威尺寸以 release 资产实测为准」，且禁止在门禁里加包体比对）；包内声明值由打包器**定点收敛**，与包体差 ≤2 字节即收口（`kore-plugin-{firewall,site}/Makefile:30-33,72-85`），故 +1/+2 是**设计公差**，不是脏数据。上一同形态修正 `74ae8ad [agent:sshg-size-fix]` 亦按实测值订正，本卡沿用。

## 2. kore-plugins 门禁（命令 + 退出码）

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `bash scripts/build-market.sh` | 0 | `[OK] 生成 …/market/plugins.js：24 个插件（3806 字节），六字段齐全、无外链` |
| 2 | `bash scripts/sign-index.sh` | 0 | `[OK] 已用长期密钥签名（公钥常量不变…）` |
| 3 | `bash scripts/validate-index.sh` | 0 | schema 24 条 / 版本单调 24 条 / 预设 47 条引用 / market 逐字节一致 / **ed25519 验签通过** |
| 4 | `bash scripts/build-market.sh --check` | 0 | `[OK] market/plugins.js 与索引逐字节一致（24 个插件）` |
| 5 | `bash scripts/validate-presets.sh` | 0 | `校验通过：8 个预设 / 24 个索引插件 / 0 FAIL / 0 WARN` |

## 3. kore 门禁（命令 + 退出码）

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `make store-check` | 0 | `24 pass, 0 fail, 2 warn`；`DIST 检查: 245 一致 / 0 缺件跳过`（0 条 `DIST_SHA_DIFF`，即本地 dist sha 与索引记录一致） |
| 2 | `make presets-check` | 0 | `8 pass, 20 warn, 0 fail`；判据② 23 仓实跑 PASS 23 / 0；判据① 23 仓 PASS 23 / 0 |
| 3 | `make market-check` | 0 | `[OK] market/plugins.js 与索引逐字节一致（24 个插件）` |
| 附 | `bash scripts/docs-check.sh` | 0 | `5 pass, 1 warn, 0 fail`（既有 WARN 为 6 份文档行数越界，与本卡无关） |

## 4. 索引变更明细（`kore-plugins`）

- `index/plugins.json`：`site` 0.10.2→**0.11.1**（size 2973597→2997041、sha `5a8e3aa9…`→`f337f29c…`、url→`…/v0.11.1/site-0.11.1.tar.gz`）；`firewall` 0.3.2→**0.4.0**（size 2883884→2886342、sha `04590061…`→`88ecf7d5…`、url→`…/v0.4.0/firewall-0.4.0.tar.gz`）；其余字段（name/depth_level/lifecycle/requires_kore/depends_on/conflicts/scenario_tags）按现有条目形状原样保留。
- `index/versions.lock.json`：两 id 各**追加** 1 条（只追加不删历史）。
- `presets/`：`full.json`（site+firewall）、`gateway.json`（site+firewall）、`security.json`（firewall）、`web-lite.json` / `web-pro.json`（site）共 5 文件 7 处引用同步。
- `market/plugins.js`：重建（24 插件 / 3806 字节）。
- `index/plugins.json.sig`：重签（长期 ed25519 私钥，公钥常量不变，无需重启 kored）。

## 5. commit sha

| 仓库 | commit | 说明 |
| --- | --- | --- |
| `kore-plugins` | `85ea7e140b6a92b7214e7c730b75af781dd1b377` | `[agent:fw-site-index] chore(index): 收录 firewall 0.4.0 + site 0.11.1 并重签（task-190）`，9 文件 = §4 全部，无越域 |
| `kore` | 本文件所在提交 | `[agent:fw-site-index] docs(parity): 回写 firewall 0.4.0 / site 0.11.1 版本与能力（task-190）`；自引用限制（无法在文件内写自身 sha），复核：`git -C kore log -1 --format='%H %s'` |

## 6. 活文档回写

| 文件:行 | 改动 |
| --- | --- |
| `docs/PARITY-GAP.md:25` | 站点管理 → site 0.11.1，动词数 23→**26**（28 方法 − `config.get/set`，与旧口径 25−2=23 同算法） |
| `docs/PARITY-GAP.md:26` | 域名与伪静态 → site 0.11.1 + `site.rewrite.get/set/remove` 与 **vhost 内联受管块**（`.inc`+`include` 方案已删除） |
| `docs/PARITY-GAP.md:27` | 反向代理 → site 0.11.1 |
| `docs/PARITY-GAP.md:38` | 防火墙/端口 → firewall 0.4.0 + IPv6 `allow6`/`deny6` + `ip6 saddr`，root_actions 13→19，证据链到 `.agents/verify/fw-ipv6.md` |
| `docs/FEATURE-PARITY.md:40` | firewall 0.4.0 IPv6 已交付；**删掉旧断言「IPv6 名单不做（走 ufw 替代）」**（已与产物矛盾）；真 nft 下发仍需 root 复验 |
| `docs/PLUGIN-CATALOG.md:21` | site 对标列加「伪静态（vhost 内联受管块）」+ 当前 0.11.1 的 3 个 rewrite 动词 |
| `docs/PLUGIN-CATALOG.md:49` | firewall 对标列加「IPv4/IPv6 名单」+ 当前 0.4.0 root_actions 19 |

`PLUGIN-CATALOG.md` 无「当前版本」列，§13 是「首个可发布版本」（site v0.2.0 / firewall v0.3.0）历史快照，**未改**——改它才是失真。

## 7. 残余与风险

1. **写域外漂移（WARN，不阻断）**：`kore-plugin-site/CONTRIBUTING.md:29` 与 `:47` 仍写 `dist/site-0.10.2.tar.gz`，`make store-check` 报 `DOC_VERSION_DRIFT site info=0.11.1 doc=0.10.2` ×2。属 task-193「文档版本对齐」漏项，本卡写域不含该仓，建议下卡补。
2. **真 nft 下发未验证**（本机非 root）：IPv6 集合/链规则的物理语义沿用 `fw-ipv6.md` §6.1，需 root 机 `nft list table inet kore_fw` 复验。
3. **历史数值漂移（未改）**：`PLUGIN-CATALOG.md:21` site 预估 RSS 10 MiB 与 `info.json.resources.memory_mb=8` 不一致；改它会牵动 §6「16 MiB」配额推导，超出本卡「版本与描述」范围，仅披露。presets 计算按 `info.json` 的 8 MiB。
4. **包内 size 公差**：`info.json.size_bytes` 与实际差 +1/+2（打包器 ≤2 字节收口），非缺陷，见 §1 口径。
5. **未 push**：按卡要求只提交不推送。
6. **未 amend**：kore 工作树存在他人改动（`web/migrate-db.js` M、多个 untracked `.agents/verify/*.md`），本卡提交按精确路径 + 提交后 `show --stat` 核对，未夹带。

## 8. 写域自证

本卡改动仅：`kore-plugins/{index/plugins.json,index/plugins.json.sig,index/versions.lock.json,market/plugins.js,presets/*.json}`、`kore/docs/{PARITY-GAP,FEATURE-PARITY,PLUGIN-CATALOG}.md`、`kore/.agents/verify/fw-site-index.md`。复核：`git -C kore-plugins show --stat 85ea7e1` + `git -C kore show --stat HEAD`。
