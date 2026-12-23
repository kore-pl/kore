> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 证据文件，结论以正文为准
# 插件安装摘要（隔离实例，VM 内 /tmp/kore-e2e）

安装方式：`kored install --package <dist/*.tar.gz> --sha256 <sha256sum> --config /tmp/kore-e2e/config.yaml --index-dir <snapshot>/kore-plugins/index`
（服务未启动时执行；全部来自快照内的本地 dist，不联网下载。）

| 插件 | 版本 | 安装退出码 | 关键输出 |
| --- | --- | ---: | --- |
| site | 0.12.1 | 0 | `installed site 0.12.1` |
| file | 0.3.7 | 0 | `installed file 0.3.7` |
| backup | 0.7.1 | 0 | `installed backup 0.7.1` |
| db-mysql | 0.10.0 | 0 | `installed db-mysql 0.10.0` |
| db-postgres | 0.11.0 | **2** | `安装失败: installer: 插件版本冲突: 插件 db-postgres 与已装的 db-mysql 冲突（db-postgres 的 conflicts 声明了 db-mysql），请先卸载 db-mysql 再安装` |
| logs | 0.5.5 | 0 | `installed logs 0.5.5` |
| process | 0.3.1 | 0 | `installed process 0.3.1` |
| service | 0.2.2 | 0 | `installed service 0.2.2` |
| monitor | 0.7.0 | 0 | `installed monitor 0.7.0` |

db-postgres 未测：它与 db-mysql 声明互斥（同一实例只能装一个），本轮选了 db-mysql。
安装后经 `POST /api/v1/plugins/{id}/enable` 启用（8/8 HTTP 200）；运行态见 05-installed-plugins.txt。
