# 0018 · 两个面板仓 G-33 可用性门禁清零（A1/A2/A3）

> 状态: 已完成（静态门禁清零；Go 测试待 VM 验证）· 里程碑: M5 · 依据 G-33 / ADR-0080 / ADR-0081
> 任务：panel-usability · implementer：panel-usability · 树 `tree-55511702ab6ffe3f`
> 写域：`kore-plugin-panel-web/`、`kore-plugin-panel-desktop/` 的 `info.json`、Go 代码与测试；`kore` 内只写本报告。

## 1. 结论

`bash scripts/usability-check.sh --no-run-tests` 对两个新面板仓的 13 条 FAIL（A1×2 / A2×2 / A3×9）
已全部清零：复跑后不再出现任何 `panel-web` / `panel-desktop` 行，脚本整体 **exit 0 / 0 fail**，
其它插件的既有 WARN 不变。

A1 只完成到「用例存在且被门禁识别」这一层；`go test -run ZeroParam` 与面板仓 `make test`
属 VM 动作，本轮未在宿主执行，列为**未验证**（§5）。

## 2. 逐条原因 → 修法

原因全部来自门禁原始输出，不是猜测：

```text
[FAIL] A1 panel-desktop: 无命中 Test.*ZeroParam 的 in-process 零参数用例
[FAIL] A1 panel-web: 无命中 Test.*ZeroParam 的 in-process 零参数用例
[FAIL] A2 panel-desktop: info.json 缺必填 presets
[FAIL] A2 panel-web: info.json 缺必填 presets
[FAIL] A3 panel-desktop: methods.go 文案不合格（<8字或缺请/应/需/例/如）: 参数格式不正确：一次只能提交一个 JSON 对象
[FAIL] A3 panel-desktop: methods.go 文案不合格（<8字或缺请/应/需/例/如）: 参数格式不正确：桌面偏好只接受 theme / density / default_page / servers，不保存口令或会话 token
[FAIL] A3 panel-desktop: panel.go 文案不合格（<8字或缺请/应/需/例/如）: default_page 必须是桌面支持的页面 id（见 panel-desktop.manifest 的 pages，登录页除外）
[FAIL] A3 panel-desktop: panel.go 文案不合格（<8字或缺请/应/需/例/如）: density 只支持 comfortable / compact
[FAIL] A3 panel-desktop: panel.go 文案不合格（<8字或缺请/应/需/例/如）: servers 的 id 不能重复
[FAIL] A3 panel-desktop: panel.go 文案不合格（<8字或缺请/应/需/例/如）: theme 只支持 dark / light
[FAIL] A3 panel-web: panel.go 文案不合格（<8字或缺请/应/需/例/如）: default_page 必须是契约页面 id 之一（见 panel-web.manifest 的 pages）
[FAIL] A3 panel-web: panel.go 文案不合格（<8字或缺请/应/需/例/如）: density 只支持 comfortable / compact
[FAIL] A3 panel-web: panel.go 文案不合格（<8字或缺请/应/需/例/如）: theme 只支持 dark / light
```

### 2.1 A1 写操作零参数 in-process 真跑（缺测试用例）

**原因**：判据要求插件仓有命中 `func Test\w*ZeroParam` 的 in-process 用例，再由
`GOWORK=off go test -run ZeroParam -count=1 ./...` 真跑；两个面板仓都没有这样的用例。

**修法**：两仓各新增 `usability_test.go`（package main，35 行）：

- `writeMethods = []string{pluginID + ".config.set"}` 是写方法清单，新增写方法必须登记；
- `TestWriteMethodsZeroParam` 经现有 `invoke()` 走 `dispatch()`，零参数调用每个写方法：
  成功时结果必须能解码成 `panelConfig`；失败时**不得是 `E_INVALID`**（与判据一致：
  允许 `E_NEED_ROOT` / 环境不可用 / 需确认这类错误），且 message 不得为空；panic 会让测试直接失败；
- 静态走了代码路径：`config.set` 零参数时 `decodeParams` 返回 nil → 读默认偏好 →
  `validatePanelConfig` 通过（`dashboard` 在两端契约里都是受支持页面）→ 原子写入
  `t.TempDir()`，即真实写操作的 in-process 真跑，不碰宿主文件。

### 2.2 A2 `info.json.presets`

**原因**：`info.json` 没有 `presets` 字段（判据 A2 必填、且必须是数组；
`methods` 含 `*.create` / `*.add` 时还必须非空）。

**修法**：两仓 `info.json` 的 `scenario_tags` 之后加 `"presets": []`。两个面板都没有
create 类方法，空数组是「无场景预设」的明确声明；不编造指向 `config.get` 之类读方法的假预设
（`info.json.presets` 目前只是可用性门禁元数据，协议文档明确它不是协议字段、运行期无消费者）。

### 2.3 A3 `invalid` 文案 ≥8 字且含「请/应/需/例/如」

**原因**：9 条 `invalid("...")` 字面量不含五个礼貌词之一。逐条改为「保留原信息 + 给出怎么办」：

| 仓 / 文件 | 原文案 | 新文案 |
| --- | --- | --- |
| panel-web `panel.go` | `theme 只支持 dark / light` | `theme 只支持 dark / light，请改用其中之一` |
| panel-web `panel.go` | `density 只支持 comfortable / compact` | `density 只支持 comfortable / compact，请改用其中之一` |
| panel-web `panel.go` | `default_page 必须是契约页面 id 之一（见 panel-web.manifest 的 pages）` | `default_page 必须是契约页面 id 之一（见 panel-web.manifest 的 pages），请从中选择一个` |
| panel-desktop `panel.go` | `theme 只支持 dark / light` | `theme 只支持 dark / light，请改用其中之一` |
| panel-desktop `panel.go` | `density 只支持 comfortable / compact` | `density 只支持 comfortable / compact，请改用其中之一` |
| panel-desktop `panel.go` | `default_page 必须是桌面支持的页面 id（见 panel-desktop.manifest 的 pages，登录页除外）` | `…（同上），请从中选择一个` |
| panel-desktop `panel.go` | `servers 的 id 不能重复` | `servers 的 id 不能重复，请为每台服务器换一个不同的 id` |
| panel-desktop `methods.go` | `参数格式不正确：一次只能提交一个 JSON 对象` | `参数格式不正确：一次只能提交一个 JSON 对象，请合并后用一次调用提交` |
| panel-desktop `methods.go` | `参数格式不正确：桌面偏好只接受 theme / density / default_page / servers，不保存口令或会话 token` | `…，请勿提交口令或会话 token` |

`invalid(fmt.Sprintf(...))` 的变量入参仍计入门禁的 `unverified`（人工 WARN 面），本轮不改。

## 3. 复跑输出

命令与结果（宿主静态检查，允许）：

```text
$ cd kore && bash scripts/usability-check.sh --no-run-tests
exit=0
usability-check: 0 pass, 280 warn, 0 fail, 282 unverified（29 插件 / 10 一级菜单 / 45 视图）
```

过滤两个面板仓（`grep -E "panel-(web|desktop)" -A2`）**无任何输出**：A1 / A2 / A3 / A4 均已无条目。
280 条 WARN 全部来自 `scripts/usability-pending.txt` 里其它插件的既有登记（如 `A2 backup`、
`A3 process`），本轮未变、未新增。改前为 13 条 `[FAIL]`（A1×2 / A2×2 / A3×9）。

## 4. 提交

| 仓库 | 提交 | 内容 |
| --- | --- | --- |
| `kore-plugin-panel-web` | `444ca61` | `[agent:panel-usability] fix(usability): 补齐 A1 零参数用例、A2 presets 与 A3 文案`（3 文件 +39/−3） |
| `kore-plugin-panel-desktop` | `ec2a08c` | 同上（4 文件 +42/−6） |

两仓都只做本地提交：未推远端、未建 tag、未改运行态、未装宿主包。本报告未提交，留在 `kore` 工作区。

## 5. 未验证项（必须补）

按项目规范（根 `AGENTS.md`：测试与验证默认在 VM 内执行），以下 Go 验证**本轮未跑**：

1. 两仓 `GOWORK=off go test -run ZeroParam -count=1 ./...`（A1 判据的真跑部分，也是完整
   `usability-check.sh` 不带 `--no-run-tests` 时会执行的那一段）；
2. 两仓 `make test`（含 `info.json` 相关断言、`go vet`）；
3. 完整 `bash scripts/usability-check.sh`（不带 `--no-run-tests`）的最终 exit 0。

需要 VM 的一次统一下发。若 A1 用例在 VM 里失败，最可能的点已提前核对过：`dashboard` 在
桌面 `unsupported.json.supportedPageIds` 与 Web 契约里都存在，零参数 `config.set` 不应返回
`E_INVALID`；其余靠 `make test` 的编译与断言兜底。
