# 0018 主壳 SolidJS 重构 · 前端纯逻辑单元测试（第一批）

> 状态: 已完成 · 里程碑: M5 · 依据 [ADR-0080](../../../docs/DECISIONS/0080-main-web-framework-solidjs.md) 阶段 1 · 基线 `82130b9`
> agent: web-tests（implementer）· 日期: 2026-12-23 · 写域: `web/package.json`、`web/src` 下新增 `*.test.ts`、本报告
> 纪律: 未 commit / push；未改既有业务文件；未新增任何依赖。

## 1. 结论

- `pnpm -C web test`（VM 内）**exit 0**：`tests 61 / suites 13 / pass 61 / fail 0 / skipped 0`，130 ms。
- `pnpm -C web run build`（`tsc -b && vite build`，VM 内）**exit 0**：测试文件参与 tsc 类型检查、不被 Vite 打进产物。
- 零新增依赖：Node 24 内置 `node:test` + 原生 TypeScript 类型剥离，未加 vitest / jsdom / tsx。

## 2. 方案选择

| 方案 | 结论 | 依据 |
| --- | --- | --- |
| **`node --test` + 原生类型剥离（采纳）** | 零依赖、零 lockfile 变化；纯逻辑模块不需要 DOM | Node 24.21 默认开启类型剥离，`--experimental-strip-types` 仍被接受且无告警 |
| vitest | 否决 | 需要新增 devDependency（体积 + lockfile 变更），本批三个模块无 DOM / 无组件，`node:test` 足够 |
| tsx / ts-node | 否决 | 同样是新增依赖，只为跑测试不值得 |
| `.test.mjs` 导入编译产物 | 否决 | 要么另加 tsc 产物目录，要么测的不是源文件；不如直接在源码上跑 |

`web/package.json` 新增：

```json
"test": "node --test --experimental-strip-types \"src/**/*.test.ts\""
```

两个落地细节（都不改共享配置、不引依赖）：

1. **Node 类型**：`tsconfig.app.json` 的 `types` 只有 `vite/client`，`node:test` / `node:module` 无法解析。每个测试文件首行加 `/// <reference types="node" />`（`@types/node` 已在 devDependencies），不动共享 tsconfig。
2. **无扩展名相对 import**：Node ESM 要求显式扩展名，而 `web/src` 源码按 Vite/TS 约定写 `./zh-CN`。只在 `i18n/index.test.ts` 进程内用 `module.registerHooks` 注册解析钩子把相对无扩展名补 `.ts`；不改业务源码、不加 loader 文件。

## 3. 测试清单（61 例）

| 文件 | 被测模块 | 用例数 | 覆盖语义 |
| --- | --- | --- | --- |
| `web/src/api/client.test.ts` | `api/client.ts` | **24** | CSRF 只写方法带（GET 不带；POST/DELETE 带；缺 cookie 先 `/-/healthz` 引导；login/logout 免 CSRF；引导后仍缺 → `E_CSRF_MISSING` 且不发主请求）；错误归一化（JSON 错误体 code/message/detail/hint 原样保留、detail 字符串里的 hint/requires_restart、非 JSON 错误体 `HTTP_<status>` + 片段、空体按状态码兜底）；401 触发 `onUnauthorized`（skipAuthNotify 与认证尝试路径不触发、注销后不再回调）；超时 abort → `E_TIMEOUT`、调用方取消 → `E_ABORTED`、网络错误 → `E_NETWORK`；`parseRetryAfter`（缺失/空/非法 → null、delta-seconds、HTTP-date 向上取整与过去夹 0）；`invoke` 路径拼接与 URL 编码、Accept 默认头、无 body POST、204 空响应 |
| `web/src/i18n/index.test.ts` | `i18n/index.ts` | **17** | `interpolate` 占位符替换 / 缺参数保留 / 参数值不二次展开 / 同名全部替换；`t()` 命中主表、未知 key 返回空串（绝不返回键名）、空 key 与 fallback、插值、英文表未加载时同步回退中文、英文加载后生效且英文缺项回退中文（`common.required`）；`setLocale` 写 signal / localStorage / `<html lang>`、非法值归一化、`normalizeLocale`、localStorage 写入失败仍生效 |
| `web/src/utils/format.test.ts` | `utils/format.ts` | **20** | `formatBytes`（空值 → 「—」、0 与负数是真实数据、1024 进制、尾随 0、PiB 封顶、decimals）；`formatPercent`（空值、0/-0、负数、超大数、小数位）；`formatTime`（空值 / 非法日期 → 「—」、Date、秒 vs 毫秒时间戳、RFC3339、dateOnly/timeOnly/seconds:false、0 时间戳）；`formatDuration`（空值、0、负数夹 0、毫秒/秒/分/小时/天的切换边界、超大时长） |

断言全部用 `node:test` 的 `describe` / `it` + `node:assert/strict`，测真实语义而非覆盖率数字。

## 4. VM 证据（必须项）

- **VM**：自建临时 `kore-wt1`，Ubuntu 24.04.5 LTS（`6.8.0-147-generic`），4 vCPU / 4 GiB，noble cloud image 临时 overlay，验证完销毁；本轮未触碰任何在跑 VM（验证期间无运行中 VM）。
- **工具链**：Node `v24.21.0`、pnpm `12.26.0`、npm `11.19.0`（VM 内安装，与宿主一致）。
- **工作树传输**：tar over ssh，排除 `.git`、`.tmp`、`data`、`bin`、`logs`、`dist-legacy`、`web/dist`、`web/node_modules`、`web/.cache`、`.verify-gocache*`；`node_modules` 由 VM 内 `pnpm install --frozen-lockfile` 重建。
- **命令与退出码**：

| 命令（VM 内） | 退出码 | 关键输出 |
| --- | --- | --- |
| `pnpm -C web install --frozen-lockfile` | **0** | 45 packages，lockfile 未变 |
| `pnpm -C web test` | **0** | `tests 61 / suites 13 / pass 61 / fail 0 / skipped 0` |
| `pnpm -C web run build` | **0** | `tsc -b && vite build`，`built in 427ms`，主 chunk gzip 53.74 kB |

- **证据文件**：`.agents/specs/0018-frontend-solidjs/evidence/ubuntu-noble/web-tests/`（`vm-env.log` / `pnpm-install.log` / `pnpm-test.log` / `pnpm-build.log` / `vm-cleanup.log`）。注意 `*.log` 被 `kore/.gitignore` 忽略，若要入库需 `git add -f`。

## 5. 未验证项

- **localStorage 已有值时的模块初始化路径**：同一进程只有一个 ESM 实例，本批只覆盖「空存储 → 默认中文」与 `setLocale` 写入；「刷新后读回英文」未用子进程实例覆盖。
- **英文表懒加载失败路径**（dynamic import 失败 → 保持中文）未覆盖。
- **真实浏览器 / 真实网络层**未测：本批是纯逻辑 + 内存 stub（fetch / document.cookie / localStorage），不是 E2E。
- `onPasswordHint` 回调未测（本轮清单未要求）。
- 未 commit / push（按任务纪律，由 lead 决定入库）。
