# G-30 明文凭据红线修复 — secret-fix-r25

- owner：`agent:secret-fix-r25`
- 日期：2026-12-01
- 门禁：G-30（明文凭据，`make secret-check` / `bash scripts/secret-check.sh`）

## 1. 根因（已实证，非推测）

`scripts/secret-check.sh` 的 `ENV_RE` 值捕获组：

```regex
(...KORE_MYSQL_PASSWORD|ADMIN_PASSWORD)[[:space:]]*=[[:space:]]*"?([^"[:space:]`]+)
```

值捕获组 `[^"[:space:]`]+` 排除的是**双引号 / 空白 / 反引号**，**未排除单引号**。因此
`KORE_MYSQL_PASSWORD` 的赋值行（值为**单引号包裹**的 `***`，即 `'` + `***` + `'`）会把整串
（**含两个单引号**）当作「值」捕获，交给 `is_allowed` 比对的是「带引号的 `***`」，而白名单里
只有**裸** `***`（不带引号）→ 失配 → FAIL。

> 本报告内所有「触发形态」均按 `<单引号包裹 ...>` 标注书写，不逐字复制该写法——否则本证据文档
> 自身会再次触发 G-30（首版本已实测踩中：6 处 FAIL，见 §5.1 自纠记录）。

**触发文件**：`.agents/verify/dbm-finish-2.md:145`，原文是复现命令块里的一行：

```bash
KORE_MYSQL_PASSWORD=<单引号包裹 ***> \
```

值本来就是占位符 `***`（不是真凭据），但单引号包裹让检测器把它当成「值含引号」而失配。

### 为什么不改检测器（占位白名单不加单引号 `'***'`）

用临时目录做了根因实验（原文件不受影响）：

| 写法 | secret-check 结果 | 判定 |
|---|---|---|
| `KORE_MYSQL_PASSWORD` = 单引号包裹的 `***` | exit 1 FAIL | 捕获组带引号 → 白名单失配 |
| `KORE_MYSQL_PASSWORD=***` | exit 0 | 裸 `***` 命中白名单 |
| `KORE_MYSQL_PASSWORD="$KORE_MYSQL_PASSWORD"` | exit 0 | 白名单覆盖 `$` 前缀 |
| `KORE_MYSQL_PASSWORD` = 单引号包裹的 `hunter2` | exit 1 FAIL | **真凭据仍被抓** |

关键在最后一行：`'hunter2'` 与 `'***'` 走的是**同一条正则捕获路径**——值都被单引号包裹。
若为让 `'***'` 通过而在白名单里加 `'***'`（带引号），等于在「值含单引号」这条捕获缺陷上
打补丁：将来任何人写 `'真实口令'`（带单引号），判定就完全依赖白名单是否枚举到那个具体
真口令——这是对 G-30 的实质性放宽，会漏掉真凭据。因此本修复**优先改文档写法、不动检测器**。

## 2. 修法

`.agents/verify/dbm-finish-2.md:145` 改为等价且保持命令可复现语义的写法：

```diff
-KORE_MYSQL_PASSWORD=<单引号包裹 ***> \
+KORE_MYSQL_PASSWORD="$KORE_MYSQL_PASSWORD" \
```

- 语义不变：命令行里 `KORE_MYSQL_PASSWORD` 这个环境变量名原样保留（上层 `KORE_MYSQL_INSTANCES`
  的 `password_env` 引用的就是它），值改成 `$KORE_MYSQL_PASSWORD` 引用形式，检测器 `is_allowed`
  的 `'$'*` 分支直接放行，且仍是「占位写法」——**未删证据上下文，命令仍可复现**。
- 该文档其它 144 行（`KORE_MYSQL_INSTANCES='[...]'`）命中键名但因含 JSON 结构被识别为其它
  上下文、且未在本次扫描中报 FAIL，不在写域内改动。

## 3. 全仓复查

对 `docs/` 与 `.agents/verify/` 全量扫描同类「`<KEY>='...'` 单引号包裹」写法：

```bash
grep -rnE "(MYSQL_ROOT_PASSWORD|MYSQL_PWD|REDIS_PASSWORD|REDISCLI_AUTH|KORE_MYSQL_PASSWORD|KORE_REDIS_PASSWORD|ADMIN_PASSWORD|admin_password)[[:space:]]*[:=][[:space:]]*'" docs/ .agents/verify/
```

结果仅命中 1 处，即 `dbm-finish-2.md:145`，已修复。双引号 `="..."` 写法 0 处。
其余带 `KORE_MYSQL_PASSWORD` 的出现都是「变量名作说明 / grep 正则模式片段」形态，非赋值凭据
（已被检测器判 WARN 或不在扫描路径），不需改动。

## 4. 正反例自测

检测器自带 `--self-test` 全绿：

```
[PASS] self-test 真实 ADMIN_PASSWORD 赋值 → FAIL（exit=1）
[PASS] self-test 真实 admin_password 赋值 → FAIL（exit=1）
[PASS] self-test grep -E 交替正则模式 → 不 FAIL（exit=0）
[PASS] self-test grep -E 字符类正则模式 → 不 FAIL（exit=0）
[PASS] self-test 无命令上下文的元字符赋值 → FAIL（exit=1）
[PASS] self-test <pattern> 占位 → 不 FAIL（exit=0）
secret-check self-test: 6 pass, 0 fail
```

外加本次根因实验四例（见 §1 表格）：真凭据 `'hunter2'` 仍 FAIL、裸 `***` 与 `$VAR` 形式放行——
证明**判据未被放宽**，真凭据依旧能被抓出。

## 5. 验证与退出码

```bash
bash scripts/secret-check.sh          # exit 0，0 FAIL / 56 处匹配 / 5 WARN（均为 grep 正则模式片段，非凭据）
bash scripts/secret-check.sh --self-test  # exit 0，6 pass / 0 fail
```

主检查已从「1 FAIL」收敛为「0 FAIL」。

### 5.1 自纠记录：证据文档首版本自己踩了同一个坑

首版本报告**逐字复制**了触发写法（单引号包裹 `***`）作为「反例说明」，结果它自己成为 6 处
新 FAIL（`secret-fix-r25.md:16/22/33/36/48/113`），门禁从 0 FAIL 弹回 **6 FAIL**。这不是检测器
判据反复，而是同一条捕获规则在证据文档上再次生效——**引用违规写法本身即违规**。

处置：把报告内所有「触发形态」改为 `<单引号包裹 ...>` 的**标注写法**（不逐字复制），
证据语义不变（仍能看出原写法是单引号包裹），复跑后回到 0 FAIL。教训已沉淀为本目录
后续写证据文档的约束：**引用明文凭据的触发形态时，必须用标注而非原文**。

## 6. 提交

- commit：`6e0f873`（修复 + 本报告首版）、`<自纠 commit 见 git log>`（报告去掉逐字复制写法）
- 写域仅含：`.agents/verify/dbm-finish-2.md`（本次修复）与 `.agents/verify/secret-fix-r25.md`（本报告）；
  `scripts/secret-check.sh` **未改动**。
- 未 push / 未 amend / 未 `git add .`。

## 7. 残余

- 检测器对「单引号包裹的占位值」仍会误报（根因未从检测器层消除）。这是**刻意保留**的
  保守行为：宁可在占位符带引号时误报、要求改用 `***` / `$VAR` 规范写法，也不在捕获层放松
  对真凭据的拦截。文档侧已按 G-30 规范写法收敛，当前 0 FAIL。
- 剩余 5 处 WARN 均为 grep 正则模式片段（键名出现在 `grep -nE '...|...'` 命令里），检测器
  已正确豁免、不阻断，非本次写域，未改动。

## 一句话结论

`KORE_MYSQL_PASSWORD` 的赋值值若用**单引号包裹**，其**单引号**会被值捕获组吞进「值」导致白名单
失配，改用 `KORE_MYSQL_PASSWORD="$KORE_MYSQL_PASSWORD"` 后 secret-check 从 1 FAIL 收敛为 0 FAIL
（exit 0），检测器未放宽、真凭据（单引号包裹的 `hunter2`）仍被抓。
