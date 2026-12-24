# kore v0.2.0 联动发版 · 索引同步执行报告（sync-index）

> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0081 / RELEASE.md §0/§1.3/§2/§2.4/§3 / RULES.md
> 写域: `kore-plugins/`（只改本仓，未 push、未打 tag、未碰运行态；私钥未打印、未入库）

## 1. 29 条解析与核对结论

- 用 Python 从 `kore/.agents/specs/0020-v020-release/batch{1..6}.md` 结果表解析出 **29 条**记录：断言恰好 29 条、`id` 无重复、sha256 均为 64 位小写 hex、新版本均高于索引旧版本、新 `requires_kore` 上界均为 `<0.3.0`，全部通过。
- 其中 **27 条**对应 `index/plugins.json` 既有条目（逐条精确更新 `version` / `sha256` / `size_bytes` / `download_url` / `requires_kore`，其余字段与 key 顺序、2 空格缩进保持不变）；**2 条**为本地面板仓 `panel-desktop` / `panel-web`，按 `kore/AGENTS.md`「未进索引 / 未发版」，不加入索引。索引条目数维持 27。
- `size_bytes` 取各批表头标注的**实测包体**（`stat -c%s dist/<id>-<ver>.tar.gz`）：batch1 单列即实测；batch2/3/4 为「info.json / 实测」取第二值；batch5/6 表头为「实测 / info.json 声明」取第一值。宿主现存 dist 逐字核对 **24/27 一致**（sha256 与 size 双匹配）；另 3 条宿主 dist 未回传（`process` / `redis` / `runtime-node`），以 `evidence/ubuntu-noble/batch4/05-vm-build.log` 的 `实际=` 字段核对一致。

## 2. 29 条对照表

| 仓库(id) | 批次 | 旧版本 → 新版本 | size_bytes(实测) | dist sha256 | requires_kore(索引新值) | commit sha | tag | 核对 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| app-deploy | b1 | 0.4.3 → 0.4.4 | 1709244 | `ab216036e5e9b63c4c20c5300f6a7a539bc03ce717dfbde4a584fa1a2ab938ce` | >=0.1.0 <0.3.0 | `4ec3110edb535d27a5b176b609e58a17dff9e930` | `v0.4.4` | dist实测一致 |
| backup | b1 | 0.7.1 → 0.7.2 | 3081089 | `39429f651d9602e3e850bd563aa79867a672eb99bcdb4a677fa70c2fde753a0b` | >=0.1.0 <0.3.0 | `29396c1d913e2a15129ebc2cb2eba3a3d2f58f58` | `v0.7.2` | dist实测一致 |
| container | b1 | 0.6.7 → 0.6.8 | 2995565 | `b687593abc7651c7890d9394074488e447528404e8601f42b2a37d2742934d9e` | >=0.1.0 <0.3.0 | `f4da4cdf132e35aabea7d9b271bfbef30153662a` | `v0.6.8` | dist实测一致 |
| cron | b1 | 0.9.1 → 0.9.2 | 1592409 | `8ed225a4690eb7c327b80732adca61ccc99840e14dc42274f355730e19d5ba47` | >=0.1.0 <0.3.0 | `b5891cfa4063615421377105d51a369b8ddf66c2` | `v0.9.2` | dist实测一致 |
| db-mysql | b1 | 0.10.0 → 0.10.1 | 2972395 | `f7b372ac49f86c7098567cfd1db2d87318c17ad9bea98cf946d0857882570cd3` | >=0.1.0 <0.3.0 | `d52671f31f85141cd990f2adef8d886f712c393b` | `v0.10.1` | dist实测一致 |
| db-postgres | b2 | 0.11.0 → 0.11.1 | 3060823 | `c7d9ef9c54a5e928728fa9b6a12a308e60658695daf1d26f053f2c1f982ade1a` | >=0.1.0 <0.3.0 | `b6cf5b83bbd37bca5dfde063abd6ac1789401e04` | `v0.11.1` | dist实测一致 |
| discover | b2 | 0.3.2 → 0.3.3 | 1533973 | `2f3529b350f300214aa60f171f9de0f26a8f72d725b26f87dfc50ac6aebba629` | >=0.1.0 <0.3.0 | `c9870a4993da91d3ca9d621ddcbd0d806b72e74c` | `v0.3.3` | dist实测一致 |
| dns | b2 | 0.6.1 → 0.6.2 | 3028628 | `a5cb2e10fbfce75a6e97750928da2fc92700c6b9a3b13e514af7c1ad31db3fbc` | >=0.1.0 <0.3.0 | `68dc06be589abd0f599c1183ec58f0933cd48046` | `v0.6.2` | dist实测一致 |
| echo | b2 | 0.1.7 → 0.1.8 | 1354563 | `d7b7ffe774f3be662c750227f98b579a398ab2293173527e4d83ea2128e64e81` | >=0.1.0 <0.3.0 | `31a03398a7ae0a20c62cb5cecd02476e53782475` | `v0.1.8` | dist实测一致 |
| file | b2 | 0.3.7 → 0.3.8 | 1698221 | `dbcd2a2c678e6bb6fb0f976b0fb4e729cd86c59dabaad136ac9008833d09d297` | >=0.1.0 <0.3.0 | `48bcef6c1424cd651e172c27c06ed203e26044a1` | `v0.3.8` | dist实测一致 |
| firewall | b3 | 0.5.0 → 0.5.1 | 2936350 | `3481d12b092ac581e6844042ee716c2d037efd5fd37d63bfca7fd87a6726aa63` | >=0.1.0 <0.3.0 | `c0dcbc0088078d7019c3b060b77238a50ab9ac6c` | `v0.5.1` | dist实测一致 |
| integrity | b3 | 0.6.1 → 0.6.2 | 1476185 | `ca1c713d75a6b1a223a1d3bba4b7aaa9b06b90b59d1fa8dc4d000f925ab65075` | >=0.1.0 <0.3.0 | `c140d02d4774e727a3d2b154646b6f0743e28542` | `v0.6.2` | dist实测一致 |
| logs | b3 | 0.5.5 → 0.5.6 | 1609840 | `78379eea509ae552b46912b5542720fb240fb8338d15605a2919bc6633de3820` | >=0.1.0 <0.3.0 | `b75c0e6063c01d6dea05ee5f752d3398162385b0` | `v0.5.6` | dist实测一致 |
| monitor | b3 | 0.7.0 → 0.7.1 | 2860905 | `7bf9facbe7e5fba70509a51958c2aaaeff61a24f24400aecfd1b617bd94eca57` | >=0.1.0 <0.3.0 | `5fd94f9aa2dea11dc028675a3dfcb6b93fb90c00` | `v0.7.1` | dist实测一致 |
| network | b3 | 0.2.1 → 0.2.2 | 2963439 | `1720d39177e8b96f713a5c42803479d0c7a4d02f4dcdd90d978e6d8a1fc1e85d` | >=0.1.0 <0.3.0 | `7931ccfa236a7f276a2745a55c01358d4e795068` | `v0.2.2` | dist实测一致 |
| panel-desktop | b4 | 0.1.0 → 0.1.1 | 1483213 | `ad9e06171d83c39d908d120811ddcec2e2f8e6b28db85e29ead135b2007fde67` | >=0.1.20 <0.3.0 | `ad9977ca3b0997bcc5c33d53a87d194f1f15ab71` | `v0.1.1` | 未进索引（本地面板仓） |
| panel-web | b4 | 0.1.0 → 0.1.1 | 2210878 | `c9f7ee7f938f1a3a78eab876cbfcd9a4d20bc26cc00dc8271d01f2755697c220` | >=0.1.20 <0.3.0 | `c26827204dabbae35eaf145775a3b49e4f76766c` | `v0.1.1` | 未进索引（本地面板仓） |
| process | b4 | 0.3.1 → 0.3.2 | 1468452 | `4f72fd2d4c62b72e3e44074f68abaf13412b4a2f0a2e36927925972b9d0ad3cc` | >=0.1.0 <0.3.0 | `1ce7c995427fef3a85a8e6ee8003c9eb25efa44e` | `v0.3.2` | VM证据日志核对 |
| redis | b4 | 0.8.0 → 0.8.1 | 2957331 | `9dbb797b59670c241df4b52ff6627bcd01d9cf0a469d4f160d73a33700ee560d` | >=0.1.0 <0.3.0 | `00e11f300ef7f69b7dd2ab048050fbd9e22d7a02` | `v0.8.1` | VM证据日志核对 |
| runtime-node | b4 | 0.4.2 → 0.4.3 | 1574101 | `ef0f69cbe83d1c4ae91d5f9b9e6951de8af23992a2d1aac76d7368733778ce04` | >=0.1.0 <0.3.0 | `5e281e670aadee634b572ce6b30e8e9bc3c96736` | `v0.4.3` | VM证据日志核对 |
| runtime-php | b5 | 0.4.0 → 0.4.1 | 1577007 | `0b9d185ab40caec72f50ac37e0ccaa7bfd748be02fea4590fef30ce88f7da600` | >=0.1.0 <0.3.0 | `719e58734340e68cb027c25b8227922083d4e8c5` | `v0.4.1` | dist实测一致 |
| runtime-python | b5 | 0.5.1 → 0.5.2 | 1606393 | `934bec908c49dcebd10ddca33b5a98fe3ecd1f3b01c735e788e98024ae5b0326` | >=0.1.0 <0.3.0 | `82398a431f62e4656c493ab1f8da1cd09308fcdf` | `v0.5.2` | dist实测一致 |
| service | b5 | 0.2.2 → 0.2.3 | 2833303 | `e085a42803cd5a0772906de3b94577f7998f5333674e191aeab0a05554142962` | >=0.1.15 <0.3.0 | `4b2004186ea3c35df2abd25c6fc37f6243e7f131` | `v0.2.3` | dist实测一致 |
| site | b5 | 0.12.1 → 0.12.2 | 3026261 | `d4fa835dbaf08c5ad4a42fa06e69524cfb5c1cacdb6c4fe706b7f2d628665ad8` | >=0.1.20 <0.3.0 | `c3e8288ac9be488203e3c8ae32ddf1957e9fbb2b` | `v0.12.2` | dist实测一致 |
| ssh-guard | b5 | 0.7.0 → 0.7.1 | 2902029 | `10636bb4836e433d7330e0a311bd15a6b4b2a73d361f0cfc973fa39b9a59a693` | >=0.1.12 <0.3.0 | `6bf5593bd5914fe6e7f3c8b5b21fbcbc5d349744` | `v0.7.1` | dist实测一致 |
| ssl | b6 | 0.9.0 → 0.9.1 | 3273595 | `5bf723e4b8e30582a5a0f786418358c4199786c10645d3cfdd3b729421871ac3` | >=0.1.0 <0.3.0 | `3603f043d5c1bf6150d12fa0b46f197db04b271e` | `v0.9.1` | dist实测一致 |
| sysconfig | b6 | 0.3.1 → 0.3.2 | 2911561 | `1e1103a1961804fa9a9e2cd69c57d773f48f7628419835d4eff3aafa85b70aea` | >=0.1.15 <0.3.0 | `721e883c8527885715e1eec55c3e0862cc73efa0` | `v0.3.2` | dist实测一致 |
| terminal | b6 | 0.2.3 → 0.2.4 | 1563318 | `56621860064fe016abe977968c5d7535d518b4bbc298bb85f8b75bbc29553fd0` | >=0.1.0 <0.3.0 | `672be69eca9f5759e2af57e34221ffce8c256ecf` | `v0.2.4` | dist实测一致 |
| waf | b6 | 0.9.0 → 0.9.1 | 3041918 | `60cc75616f88f3a85f060b74c4357f8b1279ff9b36a5a005bc141fc47f2c3e7f` | >=0.1.15 <0.3.0 | `2963e9758419bbeffb32f014f34d41e4d9e151c1` | `v0.9.1` | dist实测一致 |

## 3. 索引 / 账本 / 预设 / 市场页 / 签名复核

| 命令（在 `kore-plugins/` 下） | 退出码 | 关键输出 |
| --- | --- | --- |
| `bash scripts/build-market.sh` | 0 | `[OK] 生成 market/plugins.js：27 个插件（4254 字节），六字段齐全、无外链` |
| `bash scripts/sign-index.sh`（默认 `~/.config/kore/signing/index-signing.seed`，未传 `--generate`） | 0 | `[OK] 已用长期密钥签名（公钥常量不变，无需 make build / 重启 kored）` |
| `bash scripts/validate-index.sh`（正例） | 0 | schema 27 条 / 版本账本 27 条 / 预设引用 53 条 / market 逐字节一致 / ed25519 验签通过 |
| 篡改反例 A：仅改 `index/plugins.json` 中 `echo` 的 `sha256` 末位（不重签、不动 `.sig`） | 1 | `[FAIL] 索引 echo@0.1.8 sha=... 与基线最新 ... 不一致`（版本账本检出） |
| 篡改反例 B：仅改 `index/plugins.json` 中 `echo` 的 `size_bytes`（`1354563→1354564`，不改 `.sig`） | 1 | `[FAIL] ed25519 签名验证失败（索引被篡改或签名不匹配）`（验签检出） |
| 还原索引后 `bash scripts/validate-index.sh`（正例复跑） | 0 | `[OK] 索引校验全部通过`；`index/plugins.json` sha256 `389148877afdc835c502f512f4f1dee4a45fb0e42b94bd0cb15fb49d6d36907c` 与签名前一致 |

- `index/versions.lock.json`：每个 id 的 `versions` 数组仅追加 `{version, sha256}` 新条目（27 条，108 行新增），历史条目与旧 sha 未删未改。
- `presets/*.json`：按 id 精确替换 53 条插件引用的 `version`，未改其它字段、未换插件；`validate-index.sh` 校验全部 53 条引用可在 `index/plugins.json` 解析。
- 签名文件 `index/plugins.json.sig` sha256 `6046e920dffdb119ccec2b5274d580ee6ea72d668a0842faef2e112ff5e37e57`。

## 4. 提交

- `git commit -s -m "[agent:sync-index] chore(index): 收录 29 个 v0.2.0 兼容插件版本并重签市场页" -- <精确路径列表>` exit 0
- commit sha：`86043f510e54734e391e708b3f8cde7c3ec9d5f3`
- 提交文件（11）：`index/plugins.json`、`index/plugins.json.sig`、`index/versions.lock.json`、`market/plugins.js`、`presets/` 下 7 份有版本变化的预设（`db-only` / `dev` / `full` / `gateway` / `security` / `web-lite` / `web-pro`；`minimal.json` 无插件引用，回写字节未变、无 diff）。
- 未 push、未打 tag、未 force/amend/reset、未 `git add .`；工作区既有的未跟踪 `.tmp-validate-out.txt` 与 `dist/` 未触碰。

## 5. 未验证项与备注

1. 远端 push、GitHub/Gitea release、29 仓 annotated tag 的三端推送由 lead 统一执行；本任务不做 push。
2. 未跑 `kore` 仓的 `make check` / `make presets-check` / `make market-check`（属跨仓门禁，且按项目规范验证应在 VM 内执行）。
3. 未碰运行态（8787 主实例、`.kore-local*`、`bin/kored`），因此「release tag = 索引 = `/api/v1/store/plugins` 三方版本一致」未在本轮验证。
4. 3 个索引插件（`process` / `redis` / `runtime-node`）宿主无新 dist 包，sha/size 取自 batch4/5 结果表并与 `evidence/ubuntu-noble/batch4/05-vm-build.log` 实测值核对；2 个本地面板仓同样无宿主 dist，不进索引。
5. 4 个插件（`db-mysql` / `db-postgres` / `redis` / `network`）的索引 `requires_kore` 下界为 `>=0.1.0`，插件仓 `info.json` 为 `>=0.1.15`（既存漂移）；按本次「其余字段不动、只抬上界 `<0.3.0`」口径未改下界，留待 lead 裁决是否另行对齐。
6. 批次 3/6 的 `firewall` / `logs` / `waf` 测试环境异常（VM `ulimit -v` SIGSEGV、journal 首启 flake、userns 权限互斥）已在对应 batch 报告如实记录，与本轮索引同步无关。
