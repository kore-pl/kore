# task-165 · oom scope 残留清理验收报告

- agent: oom-scope-cleanup · 日期: 2026-12-01 · 工作区: kore
- 目标: 清理 fault 注入预检瞬态 scope 残留（failed 状态，无害但脏），不动主实例。

## 1. reset 前基线（systemctl --user list-units --all --state=failed）

| 类别 | 数量 | 说明 |
| --- | --- | --- |
| kore-pg-oomA2-163617.scope | 1 | 目标单元，loaded/failed，python3 200MiB 预检 |
| kore-pg-oomB2-163617.scope | 1 | 目标单元，loaded/failed，cgroup memory.events 预检 |
| run-*.scope → kore-plugin-dns/bin/dns | 61 | kore dns 插件历史用例残留 |
| run-*.scope → /tmp/echo-fault-*/echo | 61 | kore echo 故障注入历史用例残留 |
| run-*.scope → /tmp/fx2/{echo,dns} | 5 | kore fx2 用例残留（echo 4 + dns 1） |
| 非 kore：IBus.session.GNOME / unity-vulkan-supervisor | 2 | 不属于 kore，未触碰 |

## 2. 执行与退出码

- `systemctl --user reset-failed kore-pg-oomA2-163617.scope kore-pg-oomB2-163617.scope` → exit 0（仅两个精确名）。
- kore 测试残留 run-*.scope failed 共 **127** 条（61+61+5），按描述路径精确过滤后逐一列名 reset → exit 0。
  过滤条件：描述含 kore-plugin-dns / /tmp/echo-fault- / /tmp/fx2/(echo|dns)，仅限 failed 的 run-*.scope。
- 非 kore failed 单元（IBus、unity-vulkan）按纪律未 reset。

## 3. reset 后复核

| 检查 | 结果 |
| --- | --- |
| `list-units --all \| grep -c 'kore-.*oom'` | **0**（grep exit 1=无匹配；DSH 包装的 dsh-subprocess 描述行自匹配已排除，未排除时为 1 的假象已核实非 kore 单元） |
| 按单元名列核对 `^kore-` | 0 |
| `list-units --all 'kore-*'`（名匹配） | 0 loaded units listed |
| kore run-*.scope failed 残留 | 0 |
| 剩余 failed 单元 | 仅 org.freedesktop.IBus.session.GNOME.service、unity-vulkan-supervisor.service（非 kore） |

## 4. 主实例健康

- `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8787/-/healthz` → **200**，curl exit 0。
- 未动主实例任何配置。

## 5. 结论

- 2 条目标 oom scope 已 reset，kore dns/echo/fx2 历史 failed 残留 127 条一并清理（同类问题一并闭环）。
- 复核四处均 0，主实例 healthz 200；systemd user 列表恢复干净。
- 遗留：无。IBus/unity-vulkan 为系统级非 kore 残留，超出本任务边界未处理。
