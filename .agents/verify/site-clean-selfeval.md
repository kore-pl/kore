# site 干净机器建站 P1 · G-28 双端证据与三问自评

> 元信息：2026-11-29T18:5x+08:00 · 执行者 `site-p1`（implementer）· 方案 `kore/docs/DESIGN-CLEAN-SITE.md`（commit `0e91e75`）§4 P1 · 隔离实例 `127.0.0.1:18960`（config/state/run/log 全在 `kore-pl/.tmp-site-p1/`，跑完删除）· 主实例 8787 零请求零写入
> 交付：`kore-plugin-site` 0.9.0（dist sha `781ffe8b…9850f3`）+ 内核 0.1.9 web 文案/状态 + 索引重签。

## 0. 结论

P1 五条全部落地，并在**真实无 nginx** 的隔离实例上跑通：`site.create` 在 mode=off 时返回
`applied=false, config_saved=true, status="saved_not_applied"` + 白话 message；建站结果卡片显示
「配置已保存 · 未生效」且**没有**「在浏览器打开 / 复制 hosts」CTA；无 nginx 提示条给
「复制安装命令 / 连接已检测容器 / 仅保存配置」三选一（无容器时连接按钮禁用并说明原因）。

## 1. 隔离实例（真实无 nginx，非 8787）

| 项 | 证据 |
| --- | --- |
| 无 nginx | `which nginx` → exit 1（无输出）；`site.list` → `"nginx_mode":"off","nginx_reason":"未检测到 nginx（宿主与容器都没有）"` |
| 无 nginx 容器 | `site.list` 不含 `nginx_container` 字段（探测为空）；提示条「连接已检测容器」按钮渲染为 disabled |
| 隔离端口 | `127.0.0.1:18960`；`curl /-/healthz` → **200**；主实例 8787 未启动/零写入 |
| 隔离目录 | `kore-pl/.tmp-site-p1/{config.yaml,state,run,log,confd,pw}`，跑完整树删除（`ls` → No such file） |
| 插件来源 | 本地 dist `kore-plugin-site/dist/site-0.9.0.tar.gz`（sha256 `781ffe8b99764ee98a802466e4c16a4fe8435138e078fa221835665a3a9850f3`），`kored install --package` → `installed site 0.9.0` exit 0，`POST /plugins/site/enable` → `state":"ready","version":"0.9.0"` |
| 可写 conf.d | `POST /invoke/site/site.config.set` `{"nginx_mode":"off","host_conf_dir":"<P1>/confd"}` → `{"saved":true,"applied":true}`，复现方案 §1.2C「写盘成功但命令被跳过」 |

**真实 API 结果（`POST /invoke/site/site.create {"domain":"api-check.kore.test"}`，节选）**：

```json
{"nginx_mode":"off","applied":false,"config_saved":true,"status":"saved_not_applied",
 "test_skipped":true,"reload_skipped":true,
 "root":"<P1>/state/plugin-data/site/sites/api-check.kore.test",
 "default_root":"<P1>/state/plugin-data/site/sites/api-check.kore.test",
 "message":"配置已保存，但本机没有可用的 nginx，尚未生效：安装并启动 nginx 后重新建站即可生效（也可以在「连接配置」里连接已检测到的 nginx 容器）。"}
```

落盘复核：`<P1>/confd/` 内 3 个 `kore-site-*.conf` 均存在且各含 1 条 `server_name`（配置真的写了）。

## 2. G-28 双端截图（file/identify 实测）

| 场景 | 文件 | 宽高 | sha256 |
| --- | --- | --- | --- |
| PC full-page | `kore/.agents/verify/screenshots/site-clean-desktop-01.png` | **1440×1031**（宽 1440、高 ≥900） | `3e5c5b22a9e5af4004bcd921653ac5e1994fa245df428314dc760652cccfdbc0` |
| 手机 viewport | `kore/.agents/verify/screenshots/site-clean-mobile-01.png` | **390×844** | `e40328d30efa87038a13ad698eb091b44a56f1724407d50feea54d7d2020fa65` |

两张 sha 互异；均为真实浏览器（Playwright 1.65.1 / chromium-1255 headless）在隔离实例真登录态下实拍，
非同图缩放、非设计稿、非接口截图。`read_image` 逐张实读确认可见内容：

- 桌面：标题「配置已保存 · 未生效 · demo.kore.test」+ 白话说明 + vhost 路径；按钮行
  「复制安装命令 / 连接已检测容器（灰）/ 仅保存配置 / 管理这个站点 / 打开连接配置 / 再建一个站点」；
  其下「本机还没有可用的 nginx：配置可以保存，但不会自动生效」提示条含同样三选一与
  `sudo apt-get update && sudo apt-get install -y nginx`；站点列表标「vhost 存在 + 未检测（未配置 nginx）」。
- 手机：同一「配置已保存 · 未生效 · m.kore.test」卡片与三选一提示条在 390×844 视口内完整可见，
  触摸目标为整行按钮，底部导航为真实主壳。

脚本内断言（一次性 Playwright 脚本，已随临时目录删除）：卡片正文含「配置已保存/未生效/复制安装命令/仅保存配置」；
`.site-created-pending [data-action="site-open"]` 数量 **0**；提示条含三选一且「连接已检测容器」为 disabled；
根目录回填值来自后端 `default_root_base`，**不以 `/var/www` 开头**。

## 3. 产品定位三问（G-28 自评）

1. **本页解决什么用户问题**：干净机器上「点了一键建站却没有任何服务在听」的静默失败。现在用户一眼看到
   「配置已保存 · 未生效」，并且有可执行的下一步（装 nginx / 连已有容器 / 只留配置），不用猜「是不是坏了」。
2. **与宝塔 / 1Panel 的差距**：它们靠产品代装整套 LEMP（镜像自带或商店代装），所以天然「建完即可访问」；
   kore 明确不代装 web server（裁决 37 / VISION §5.2#4），本期只做到 **K0 诚实失败 + K1 引导闭环**。
   差距不在「能不能建站」，而在「谁来提供 nginx」——这属于产品取舍，本次不越界（P2A/P2B/K2 未做）。
3. **可用还是占位**：**可用**。真实无 nginx 实例上「建站 → 如实未生效 → 三选一引导」全链路真实跑通；
   「连接已检测容器」在本次环境无容器，只验证了禁用态与 `config.set` 后端契约（单测覆盖），
   容器真机连接属设计 P1 验收第 2 条、本环境无容器**未真机复跑**，如实标注不冒充。

## 4. 门禁证据（命令 + 退出码）

| 命令 | 退出码 / 关键输出 |
| --- | --- |
| `cd kore-plugin-site && make check` | **0**：gofmt clean · go vet · `go test -timeout 200s ./...` 全 ok · `go test -race ./tests/boundary/...` ok |
| `cd kore-plugin-site && make dist` | **0**：`dist/site-0.9.0.tar.gz` sha256 `781ffe8b…9850f3`，实际 2959443 B，`size_bytes` 收敛 2959445（Δ2 内） |
| `bash kore-plugins/scripts/build-market.sh` | **0**：24 插件、六字段齐全、无外链 |
| `bash kore-plugins/scripts/sign-index.sh` | **0**：长期 ed25519 密钥重签 `index/plugins.json.sig` |
| `bash kore-plugins/scripts/validate-index.sh` | **0**：schema/必填/24 条 sha、版本单调、47 条预设引用、market 逐字节一致、签名验证全过 |
| `cd kore && make version-check` | **0**：`内核 VERSION=0.1.9 覆盖 24 个插件，全部落在 requires_kore 区间内` |
| `cd kore && make frontend` | **0**：首屏 gzip **91092 B / 307200 B**（≤300 KiB），i18n 增量 2941/3072 B |
| `node --check web/sites.js` / `web/site-edit.js` | **0 / 0** |
| `cd kore && make check` | **0**（21/21 段全部通过；仅 WARN 不阻断：docs 行数、他仓 README_VERSION_DRIFT、G-33 usability 存量） |
| `kored 0.1.9` 内核 dist | `dist/kore-0.1.9.tar.gz` sha256 `d0246573cb57a06469a5b25bb10dbfb9337554d89067d6060df2acec6c4641e1`（包内 `kored 0.1.9` + `checksums.txt`） |

## 5. G-29 运行态边界

- 未启动/未重启 8787 主实例，未读写 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored`。
- 隔离实例独立 `--config`，state/run/log/confd 全在 `kore-pl/.tmp-site-p1/`；验证完 `job_kill` 停进程并整树删除。
- 只 commit，不 push / 不打 tag / 不建 Release；未联网业务（Go 依赖下载属构建依赖，未访问业务接口）。

## 6. 提交与临时资产

| 仓 | commit | 说明 |
| --- | --- | --- |
| `kore-plugin-site` | `3f6f1f1` | `[agent:site-p1] fix(site): mode=off 不静默成功 + 默认根/冲突路径/受控写目录同源（0.9.0）` |
| `kore-plugins` | `63035a3` | `[agent:site-p1] chore(index): 同步 site 0.9.0（sha/size/账本/预设/市场重签）` |
| `kore` | `8930fa8` | `[agent:site-p1] fix(web): 建站未生效不冒充成功 + 无 nginx 三选一引导（0.1.9）` |

隔离实例（`.tmp-site-p1/`）、Playwright 一次性脚本、Go 构建缓存（`.gocache-site-p1/`、
`.gomodcache-site-p1/`）与内核 dist 暂存目录已全部删除；`dist/kore-0.1.9.tar.gz` + `.sha256` 作为交付物保留。
site 仓他人未提交改动（`apply.go` staged blob `11f8d3f`、`rollback.go` 删除+未跟踪重建、`zeroparam_test.go`）
在提交前后逐字保留（临时索引提交，未 `git add`/`reset`/`stash` 他们的内容）。

## 7. 已知边界（不冒充）

- 本次环境无运行中的 nginx 容器，「一键连接已检测容器」只验证 UI 禁用态与后端 `config.set` 契约；
  设计 §4 P1 第 2 条（有容器 → 连接 → `applied=true`、Host 回 200）**未在本轮真机复跑**。
- mode=off 下 `applied=false` 是**如实状态**而非错误：配置确实已保存（`config_saved=true`），
  装好 nginx 后重新建站即可生效；不自动代装 nginx（裁决 37 / ADR-0023）。
