# 索引仓收口：site 0.12.1 / backup 0.7.1（round23）

- 执行者：agent idx-pure-files（仅编辑 kore-plugins 索引仓 4 文件并提交，无其它动作）
- 工作目录：`/home/pt/Work/GolandProjects/kore-pl/kore-plugins`
- 写域：`index/plugins.json`、`index/versions.lock.json`、`market/plugins.js`（生成）、`index/plugins.json.sig`（重签）；本报告文件。未碰其它条目 / 其它文件，未做 push 或任何网络动作。

## 1. 输入值的一处纠正（有据可查）

下发指令中 site 的 sha256 写成 `756ffb608c85f11980ceee8e1d53d693c10a96c19698c95b8d4`，仅 51 位 hex，不满足索引门禁的 64 位小写 hex 判据（`scripts/validate-index.sh` 第 1 步）。经查项目内权威产物证据 `kore/.agents/verify/site-v0121-round23.md:68,70,76,89`：

```text
756ffb608c85f11980ceee8e1d53d693c10a96c19698c386152a91962c95b8d4  site-0.12.1.tar.gz
```

即下发串在 `...c19698c` 之后漏了 `386152a91962c`。本轮按仓库产物原文补全为 64 位值；其余字段（version / size_bytes / download_url / requires_kore）均按下发值写入。backup sha 与证据 `site-root-r4-evidence/ubuntu-noble/dist-sha256-host.txt:1` 逐字一致（64 位）。

## 2. 实际改动

`index/plugins.json`（仅改 site / backup 两个条目）：

| id | version | sha256 | size_bytes | download_url | requires_kore |
| --- | --- | --- | --- | --- | --- |
| site | 0.11.1 → 0.12.1 | f337f29c… → 756ffb60…（完整 64 位） | 2997041 → 3026257 | v0.11.1/site-0.11.1 → v0.12.1/site-0.12.1（两处） | >=0.1.15 <0.2.0 → >=0.1.20 <0.2.0 |
| backup | 0.7.0 → 0.7.1 | d0d74076… → da7cd0dc… | 3080052 → 3081094 | v0.7.0/backup-0.7.0 → v0.7.1/backup-0.7.1（两处） | 不变（>=0.1.0 <0.2.0） |

`index/versions.lock.json`：仅在 site 数组末尾追加 0.12.1/756ffb60…，在 backup 数组末尾追加 0.7.1/da7cd0dc…，格式与既有记录一致；历史零删除。

## 3. 命令与退出码

```text
$ bash scripts/build-market.sh
[OK] 生成 .../market/plugins.js：27 个插件（4254 字节），六字段齐全、无外链
[OK] 静态市场数据构建完成
EXIT=0

$ bash scripts/sign-index.sh                 # 默认私钥位置，未打印密钥
[OK] 已用长期密钥签名（公钥常量不变，无需 make build / 重启 kored）：.../index/plugins.json → .../index/plugins.json.sig
EXIT=0

$ bash scripts/validate-index.sh             # 默认全量验签，未设 KORE_INDEX_SKIP_SIG
[INFO] 签名校验：开启（ed25519 全量验签）
[OK] schema / 必填字段 / id 唯一 / sha256 格式通过（27 条）
[OK] 版本单调递增 / 同 id@version 唯一 sha 校验通过（基线 27 条）
[OK] 预设引用可解析（占位/已校验 53 条引用）
[OK] market/plugins.js 与索引逐字节一致（27 个插件）
[OK] ed25519 签名验证通过（内置公钥）
[OK] 索引校验全部通过
EXIT=0
```

python3 回读复核（完成判据）：

```text
site   {"version": "0.12.1", "sha256": "756ffb608c85f11980ceee8e1d53d693c10a96c19698c386152a91962c95b8d4", "size_bytes": 3026257, "download_url": ".../v0.12.1/site-0.12.1.tar.gz", "requires_kore": ">=0.1.20 <0.2.0"}
site   lock last = {'version': '0.12.1', 'sha256': '756ffb60…'}
backup {"version": "0.7.1", "sha256": "da7cd0dc71e55370c2d7ed42737252622451181ee5e8f58cb8ef7ecdb8cc8669", "size_bytes": 3081094, "download_url": ".../v0.7.1/backup-0.7.1.tar.gz", "requires_kore": ">=0.1.0 <0.2.0"}
backup lock last = {'version': '0.7.1', 'sha256': 'da7cd0dc…'}
plugin count = 27
```

## 4. 提交（本轮最后一步，提交后不推送 / 不做任何网络动作）

```text
git commit -m "[agent:index-closeout] chore(index): 收录 site 0.12.1 与 backup 0.7.1 并重签（ADR-0079）" -- index/plugins.json index/versions.lock.json market/plugins.js index/plugins.json.sig
```

提交前 `git status --short` 四个目标文件均为 M，暂存区为空；提交为精确路径一步到位（不带 add，不 `git add .`），不夹带他人改动。提交后立刻结束，未执行 push / 网络动作。
