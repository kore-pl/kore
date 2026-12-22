// 相关入口分区：本页之外的设置去哪儿改，以及尚未迁移的部分归谁。
// 路由与 Shell.tsx 的 HUB_DEFS 一一对应；未迁移项只说明归属，不伪装成可用入口。
import { For, Show } from 'solid-js'
import { EntriesIcon } from './icons'
import { Badge, SettingsSection, jumpTo } from './shared'

interface EntryItem {
  label: string
  description: string
  href?: string
  /** 页内跳转目标（不改 hash）。 */
  jump?: string
}

interface EntryGroup {
  title: string
  items: EntryItem[]
}

// 旧设置页的跨页设置入口（同一件事只有一份实现，本页不重复造表单）。
const ENTRY_GROUPS: EntryGroup[] = [
  {
    title: '站点与数据',
    items: [
      {
        label: '网站与域名',
        description: '建站、绑域名、伪静态与运行环境在一次表单里完成。',
        href: '#/sites/sites',
      },
      {
        label: '域名解析',
        description: '把域名指向本机，或给子域加 A / CNAME / TXT 记录。',
        href: '#/security/network?section=dns',
      },
      {
        label: 'HTTPS 证书',
        description: '申请、续期证书并绑定到站点；快到期时会出现在告警里。',
        href: '#/security/ssl?section=ssl',
      },
      {
        label: '备份计划',
        description: '定时备份站点文件与数据库，按任务设定时间与保留份数。',
        href: '#/files/backup',
      },
      {
        label: '磁盘分析',
        description: '盘快满了先看这里，按目录找出最占空间的大头。',
        href: '#/monitor/monitor?section=disk-analysis',
      },
      {
        label: '配置快照',
        description: '改内核配置前留一份快照，改坏了可以回到改之前。',
        href: '#/settings/governance?section=snapshot',
      },
      {
        label: '配置迁移',
        description: '把当前内核配置导出带走，或在另一台机器上导入。',
        href: '#/settings/governance?section=migrate',
      },
      {
        label: '配置漂移',
        description: '有人手改了服务器上的配置文件时，看出和面板里的不一致。',
        href: '#/settings/governance?section=config-drift',
      },
    ],
  },
  {
    title: '告警与通知',
    items: [
      {
        label: '告警中心',
        description: '最近的异常集中在这里；顶栏铃铛也是同一个入口。',
        href: '#/monitor/alert',
      },
      {
        label: '告警规则',
        description: '什么情况算告警、阈值多少、是否提醒，按规则配置。',
        href: '#/monitor/alert?section=alert-rules',
      },
      {
        label: '日志告警',
        description: '盯日志关键字（如 OOM、Failed password）主动提醒。',
        href: '#/monitor/alert?section=log-alerts',
      },
      {
        label: '通知通道',
        description: '把告警发到机器人或回调地址；没配通道时告警只在面板里看。',
        href: '#/settings/settings?section=webhook',
      },
    ],
  },
  {
    title: '账户与系统',
    items: [
      {
        label: '账户中心',
        description: '账户状态、活跃会话与登录记录；安全选项的迁移归属见下方说明。',
        href: '#/settings/user-center',
      },
      {
        label: '系统设置',
        description: '主机的操作系统级配置（sysconfig 插件），与本页的界面设置分开。',
        href: '#/settings/sysconfig',
      },
    ],
  },
  {
    title: '本页',
    items: [
      {
        label: '操作审计',
        description: '上方已提供最近记录与基础筛选；跳到那里查看。',
        jump: 'settings-audit',
      },
    ],
  },
]

const PENDING: { label: string; description: string }[] = [
  {
    label: '安全设置（两步验证 / 登录网络限制 / API 令牌）',
    description:
      '旧实现是 web/security.js（设置页「安全」分区）。新界面预计收口到「账户中心」（由该卡片负责）；在它就绪前，这部分暂不能在新界面配置。',
  },
  {
    label: '凭据库',
    description: '旧实现是 web/credentials.js（设置页「凭据」分区）。尚未迁移到新壳，后续由独立卡片承接。',
  },
  {
    label: '完整审计视图',
    description:
      '旧实现是 web/audit.js（异常聚合、按筛选导出 CSV）。本页只迁移了最近记录与基础筛选，完整视图待独立卡片。',
  },
]

export default function EntriesSection() {
  return (
    <SettingsSection
      id="settings-entries"
      title="相关入口"
      subtitle="同一件事只保留一份实现：这里只负责告诉你去哪改，不重复造表单。"
      icon={<EntriesIcon />}
    >
      <div class="settings-entry-groups">
        <For each={ENTRY_GROUPS}>
          {(group) => (
            <div class="settings-entry-group">
              <h3 class="settings-entry-group-title">{group.title}</h3>
              <ul class="settings-entry-list">
                <For each={group.items}>
                  {(item) => (
                    <li class="settings-entry">
                      <Show
                        when={item.href}
                        fallback={
                          <button
                            type="button"
                            class="settings-entry-link"
                            onClick={() => item.jump && jumpTo(item.jump)}
                          >
                            {item.label}
                          </button>
                        }
                      >
                        <a class="settings-entry-link" href={item.href}>
                          {item.label}
                        </a>
                      </Show>
                      <p class="settings-entry-desc">{item.description}</p>
                    </li>
                  )}
                </For>
              </ul>
            </div>
          )}
        </For>
      </div>

      <div class="settings-pending">
        <h3 class="settings-pending-title">尚未迁移</h3>
        <p class="settings-pending-lede">
          以下能力在旧设置页存在，但不在本卡写域。这里只给出去处与归属，不假装可用。
        </p>
        <ul class="settings-pending-list">
          <For each={PENDING}>
            {(item) => (
              <li class="settings-pending-item">
                <div class="settings-pending-head">
                  <span>{item.label}</span>
                  <Badge tone="warn">待迁移</Badge>
                </div>
                <p>{item.description}</p>
              </li>
            )}
          </For>
        </ul>
      </div>
    </SettingsSection>
  )
}
