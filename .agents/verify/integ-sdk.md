# integrity 插件 pluginapi 升级 v0.1.3 → v0.4.0 验收（task-30）

> 状态: PASS · 执行: integ-sdk · 日期: 2026-11-30 · 仓库: `kore-plugin-integrity`（分支 `develop`）· 关联: ADR-0047、G-12/G-14

## 1. 目标与范围

修掉 `TestInfoJSONPluginSDKCheck` 红：插件 `info.json` 已按 ADR-0047 声明 `integrity.verify_file: system:read`，
但仓库仍依赖 `kore/pkg/pluginapi v0.1.3`（旧 `methodActionPattern` 不接受下划线），SDK 自检把合法声明判成 `E_INVALID`。
本次只升依赖版本，**不删 `info.json` 的 `verify_file` 声明、不改测试断言**。写域：`go.mod`、`go.sum`、本文件。

## 2. 版本变化

| 项 | 改前 | 改后 |
| --- | --- | --- |
| `go.mod` require | `github.com/pengtang1024/kore/pkg/pluginapi v0.1.3` | `github.com/pengtang1024/kore/pkg/pluginapi v0.4.0` |
| `go.sum` 条目 | `v0.1.3 h1:PwOZ0RaGs3iup25hIhsb/XGIp9GywOway/q8CjVS9Yw=` + `v0.1.3/go.mod h1:yg6DLNEISL1kqt4tlppm2xICAaTb42zcsX1MKk8SAvU=` | `v0.4.0 h1:uPMqlyVkygR8wFRXRiSRhUTKaOhyrvwzYTiHIzkEZh4=` + `v0.4.0/go.mod h1:yg6DLNEISL1kqt4tlppm2xICAaTb42zcsX1MKk8SAvU=` |
| `info.json` | version 0.6.1，`integrity.verify_file: system:read` | **未改**（声明保留） |

`go mod tidy`（`GOWORK=off`）exit 0，`go.sum` 仅剩 v0.4.0 两条，无残留旧版本校验和。

## 3. 解析命令与 v0.4.0 内容核对

解析入口：`pluginapitest.CheckInfoJSON(t, "info.json")`（`pkg/pluginapi/pluginapitest/infocheck.go:89`），
其 `methodActionPattern` 与内核 `internal/core/registry` 逐字一致（ADR-0047 §7.1）。

```text
$ GOWORK=off go list -m github.com/pengtang1024/kore/pkg/pluginapi
github.com/pengtang1024/kore/pkg/pluginapi v0.4.0

$ grep -n "methodActionPattern = " "$(go env GOMODCACHE)/github.com/pengtang1024/kore/pkg/pluginapi@v0.4.0/pluginapitest/infocheck.go"
56:	methodActionPattern = regexp.MustCompile(`^[a-z][a-zA-Z0-9_]*(\.[a-z][a-zA-Z0-9_]*)*$`)
```

强制 `GOWORK=off` 的意义：本仓 `go.work` 的 `use ../kore/pkg/pluginapi` 会让本地 workspace 覆盖模块版本；
上述命令换成 `GOWORK=off` 后确认解析到的是缓存中的 v0.4.0 zip，而非本地目录。

## 4. 复现（改前原文）

```text
$ GOWORK=off GOCACHE=/tmp/gocache-integ2 GOTMPDIR=/tmp/gotmp-integ2 go test ./... -run TestInfoJSONPluginSDKCheck -count=1

--- FAIL: TestInfoJSONPluginSDKCheck (0.00s)
    infojson_schema_test.go:57: info.json 自检失败：
        info.json: method_capabilities 的键 "integrity.verify_file" 动作段 "verify_file" 非法：应为小写字母开头的点分标识符（如 config.get）
FAIL
FAIL	github.com/pengtang1024/kore-plugin-integrity	0.004s
ok  	github.com/pengtang1024/kore-plugin-integrity/internal/integrity	0.003s [no tests to run]
ok  	github.com/pengtang1024/kore-plugin-integrity/tests/boundary	0.003s [no tests to run]
ok  	github.com/pengtang1024/kore-plugin-integrity/tests/e2e	0.004s [no tests to run]
ok  	github.com/pengtang1024/kore-plugin-integrity/tests/fault	0.004s [no tests to run]
FAIL
[exit code: 1]
```

## 5. 改后验证（命令 + 退出码）

```text
$ GOWORK=off GOCACHE=/tmp/gocache-integ2 GOTMPDIR=/tmp/gotmp-integ2 go test . -run 'TestInfoJSONPluginSDKCheck|TestInfoJSONRootActionsSchema' -count=1 -v
=== RUN   TestInfoJSONRootActionsSchema
    infojson_schema_test.go:34: 本仓未声明 root_actions，跳过 schema 校验
--- PASS: TestInfoJSONRootActionsSchema (0.00s)
=== RUN   TestInfoJSONPluginSDKCheck
--- PASS: TestInfoJSONPluginSDKCheck (0.00s)
PASS
ok  	github.com/pengtang1024/kore-plugin-integrity	0.006s
[exit code: 0]
```

```text
$ GOWORK=off GOCACHE=/tmp/gocache-integ2 GOTMPDIR=/tmp/gotmp-integ2 go test -count=1 ./...
ok  	github.com/pengtang1024/kore-plugin-integrity	0.148s
ok  	github.com/pengtang1024/kore-plugin-integrity/internal/integrity	1.383s
ok  	github.com/pengtang1024/kore-plugin-integrity/tests/boundary	0.193s
ok  	github.com/pengtang1024/kore-plugin-integrity/tests/e2e	2.632s
ok  	github.com/pengtang1024/kore-plugin-integrity/tests/fault	0.654s
[exit code: 0]
```

```text
$ git status --short   # 仅 go.mod / go.sum 变更；其余包无回归
 M go.mod
 M go.sum

$ gofmt -l .
（无输出）
[exit code: 0]

$ GOWORK=off go vet ./...
（无输出）
[exit code: 0]
```

补充：以默认 workspace 模式（`GOWORK` 未关闭，使用 `../kore/pkg/pluginapi`）跑 `go test -count=1 ./...` 同样
5 个包全 `ok`、exit 0，日常开发路径未被本次 bump 破坏。

## 6. 提交

| 仓库 | commit | 提交内容 | 状态 |
| --- | --- | --- | --- |
| `kore-plugin-integrity` | `22ec2310ae5657e50ec294c89255003993ef9445` | `[agent:integ-sdk] chore(deps): pluginapi 升到 v0.4.0 修复 info.json SDK 自检`（仅 `go.mod`、`go.sum`，DCO 签署） | 本地提交，未 push |
| `kore` | 见本文件所在提交 | `[agent:integ-sdk] docs(agents): 补 integrity pluginapi v0.4.0 升级验收`（仅本文件） | 本地提交，未 push |

## 7. 残余风险

1. **未跑真实 `kored` 装载链路**：本卡只验证插件仓 SDK 自检与全量测试；SDK 自检通过 ≠ 内核装载通过。
   缓解依据：v0.4.0 `infocheck.go:56` 与内核 `validate.go` 的 `methodActionPattern` 逐字一致（ADR-0047 §7.1，
   第 3 节已贴原文），且内核侧 ADR-0047 §7.3 已留 `registry.Parse` 实跑证据。
2. **声明面不回退**：`integrity.verify_file: system:read` 保留；若内核字符集日后收紧（ADR-0047 §5 复审条件），
   该声明会再次让清单 fail-closed（E_INVALID），必须按 ADR 重新裁决，不能删声明凑绿。
3. **workspace 与模块版本双轨**：仓库 `go.work` 仍 `use ../kore/pkg/pluginapi`，本地联调走目录而非 v0.4.0；
   版本一致性依赖发布时 `GOWORK=off` 构建。跨仓 `replace` 未提交（符合 G-17/本仓 AGENTS）。
4. **其他插件仓仍是旧 SDK**：本次只动 `kore-plugin-integrity`；同类下划线方法声明在其他仓若存在，需各自升级。
5. **未 push**：按任务要求只做本地提交；`develop` 与远端差异由 lead 统一推送。
6. `go.sum` 已无 v0.1.3 条目：若临时回退版本，需重新 `go mod tidy` 拉取并校验旧版本。
