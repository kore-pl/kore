// 系统与网络分区：版本、运行环境、隔离能力、常驻插件、插件降权与运行目录。
// 数据来自共享 auth store 的 systemInfo（GET /api/v1/system/info，字段见 handlers.go
// systemInfo + envprobe.Report + PathsInfo / SupervisorStats / DemotionInfo）。
import { Show, createSignal } from 'solid-js'
import { EmptyState, StatusDot } from '../../components'
import { initSession, systemInfo } from '../../store/auth'
import { SystemIcon } from './icons'
import { AdvancedDetails, InlineStatus, Mono, SettingsRow, SettingsSection, dash } from './shared'

interface PathsView {
  install_dir?: string
  state_dir?: string
  run_dir?: string
  log_dir?: string
  index_dir?: string
  plugin_dir?: string
  config_file?: string
}

interface SupervisorView {
  resident?: number
  restarts?: number
  resident_max?: number
  lazy_slots?: number
  resident_cap?: number
  lazy_slots_cap?: number
}

interface DemotionView {
  enabled?: boolean
  reason?: string
  kernel_uid?: number
}

interface SystemInfoView {
  version?: string
  os?: string
  os_version?: string
  arch?: string
  kernel?: string
  cgroup_mode?: string
  delegation?: boolean
  systemd?: boolean
  selinux?: string
  apparmor?: boolean
  fs_type?: string
  warnings?: string[]
  paths?: PathsView
  supervisor?: SupervisorView
  demotion?: DemotionView
}

// 资源预算（MiB）：展示常量，来源 AGENTS.md G-03 与 ADR-0016；改预算必须同步本表。
const BUDGET: [string, string, string][] = [
  ['主壳空载 VmRSS', '≤ 16 MiB', '8 MiB'],
  ['单常驻插件', '≤ 24 MiB', '12 MiB'],
  ['常驻合计', '≤ 48 MiB', '24 MiB'],
  ['同时常驻插件数', '≤ 3 个', '1–2 个'],
]
const BUDGET_COLS = ['资源项', '硬红线（判未完成）', '目标（争取）'] as const

const yesNo = (value: boolean | undefined): string =>
  value === undefined ? '—' : value ? '可用' : '不可用'

export default function SystemSection() {
  const [refreshing, setRefreshing] = createSignal(false)
  const [refreshMessage, setRefreshMessage] = createSignal('')

  // store 里是 SystemInfo 的窄类型；这里按 Go 的真实字段读取扩展部分，不伪造缺省值。
  const info = (): SystemInfoView | null => systemInfo() as SystemInfoView | null
  const supervisor = () => info()?.supervisor ?? {}
  const demotion = () => info()?.demotion ?? {}
  const paths = () => info()?.paths ?? {}

  async function refresh() {
    if (refreshing()) return
    setRefreshing(true)
    setRefreshMessage('')
    try {
      const state = await initSession(true)
      if (state === 'error') setRefreshMessage('读取失败：服务没有返回系统信息，请确认 kore 服务正在运行后重试。')
    } finally {
      setRefreshing(false)
    }
  }

  return (
    <SettingsSection
      id="settings-system"
      title="系统与网络"
      subtitle="当前内核版本、运行环境、隔离能力与常驻插件；排障时先看这里。"
      icon={<SystemIcon />}
      actions={
        <button type="button" class="btn btn-ghost" disabled={refreshing()} onClick={() => void refresh()}>
          {refreshing() ? '读取中…' : '刷新'}
        </button>
      }
    >
      <Show
        when={info()}
        fallback={
          <EmptyState
            compact
            title="还没有读取到内核信息"
            description="这些设置来自内核的系统信息接口；未登录或网络抖动时会读不到，重试一次通常就能恢复。"
            actionText="重新读取"
            onAction={() => void refresh()}
          />
        }
      >
        {(current) => (
          <div class="settings-rows">
            <SettingsRow
              label="内核版本"
              help="升级后这里会跟着变；反馈问题时请把它一起贴上。"
              value={<Mono>{dash(current().version)}</Mono>}
            />
            <SettingsRow
              label="运行环境"
              help="启动时探测一次，不随运行变化；跨平台安装时先看这一行。"
              value={
                <Mono>
                  {dash(current().os)} {dash(current().os_version)} · {dash(current().arch)} · 内核 {dash(current().kernel)}
                </Mono>
              }
            />
            <SettingsRow
              label="隔离能力"
              help="cgroup 与 systemd 决定插件限额能不能真正生效；不满足时对应能力会降级而不是静默失效。"
              value={
                <span class="settings-env-line">
                  <span>cgroup {dash(current().cgroup_mode)}</span>
                  <span>systemd {yesNo(current().systemd)}</span>
                  <span>SELinux {dash(current().selinux)}</span>
                  <span>AppArmor {yesNo(current().apparmor)}</span>
                </span>
              }
            />
            <SettingsRow
              label="常驻插件与重启"
              help="常驻越多占内存越多；重启计数持续增长说明有插件在反复崩，需要看日志。"
              value={
                <Mono>
                  常驻 {dash(supervisor().resident)} · 上限 {dash(supervisor().resident_max ?? supervisor().resident_cap)} ·
                  重启 {dash(supervisor().restarts)}
                </Mono>
              }
            />
            <SettingsRow
              label="插件降权"
              help="生效时插件以自己的低权限用户运行，出问题也碰不到系统文件；未生效会写明原因。"
              value={
                <StatusDot
                  tone={demotion().enabled ? 'ok' : 'warn'}
                  label={demotion().enabled ? '已生效' : '未生效'}
                  detail={demotion().reason}
                />
              }
            />
            <Show when={demotion().reason && !demotion().enabled}>
              <InlineStatus tone="warn">{demotion().reason}</InlineStatus>
            </Show>

            <AdvancedDetails count={5}>
              <SettingsRow
                label="运行目录"
                help="排障时看这里：状态、日志与运行目录都是绝对路径，不用再猜进程工作目录。"
                value={
                  <span class="settings-path-list">
                    <span>数据 <Mono>{dash(paths().state_dir)}</Mono></span>
                    <span>日志 <Mono>{dash(paths().log_dir)}</Mono></span>
                    <span>运行 <Mono>{dash(paths().run_dir)}</Mono></span>
                  </span>
                }
              />
              <SettingsRow
                label="插件目录与索引目录"
                help="商店里看到的插件版本来自索引目录；插件二进制解包在插件目录。"
                value={
                  <span class="settings-path-list">
                    <span>插件 <Mono>{dash(paths().plugin_dir)}</Mono></span>
                    <span>索引 <Mono>{dash(paths().index_dir)}</Mono></span>
                  </span>
                }
              />
              <SettingsRow
                label="配置文件"
                help="所有运行参数的真源；改完需要重启内核才生效。"
                value={<Mono>{dash(paths().config_file)}</Mono>}
              />
              <SettingsRow
                label="资源预算"
                help="硬红线是判「未完成」的线，目标是争取值；超红线才算问题，红线与目标之间只记趋势。"
              >
                <div class="settings-table-wrap">
                  <table class="settings-table">
                    <thead>
                      <tr>
                        {BUDGET_COLS.map((col) => (
                          <th scope="col">{col}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {BUDGET.map((row) => (
                        <tr>
                          <th scope="row">{row[0]}</th>
                          <td data-label={BUDGET_COLS[1]}>{row[1]}</td>
                          <td data-label={BUDGET_COLS[2]}>{row[2]}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p class="settings-foot-note">依据 ADR-0016；除安全事故或用户明确要求外不再调整。</p>
              </SettingsRow>
              <Show when={(current().warnings ?? []).length > 0}>
                <SettingsRow label="环境提示" help="软要求缺失项，不阻断启动，但相关能力可能降级。">
                  <ul class="settings-warn-list">
                    {(current().warnings ?? []).map((warning) => (
                      <li>{warning}</li>
                    ))}
                  </ul>
                </SettingsRow>
              </Show>
            </AdvancedDetails>

            <Show when={refreshMessage()}>
              <InlineStatus tone="err">{refreshMessage()}</InlineStatus>
            </Show>
          </div>
        )}
      </Show>
    </SettingsSection>
  )
}
