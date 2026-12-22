// 防护状态：防护源检测（fail2ban / 仅 sshd 日志）+ 当前封禁与失败统计 + sshd 配置审计。
// 契约：ssh-guard.status（只读，applied 恒 false；protection 字段说明能否自动封禁）。
// 没有自动封禁能力时只读降级：写按钮由父级按 readOnly 禁用，这里给出「缺什么、怎么补」。
import { For, Show } from 'solid-js'
import type { ApiError } from '../../api/client'
import ErrorState from '../../components/ErrorState'
import Loading from '../../components/Loading'
import type { AuditCheck, ProtectionInfo, StatusResult } from './types'
import { Chip, Mono, Notice, Section, Stat } from './ui'

interface StatusPanelProps {
  status: StatusResult | null
  loading: boolean
  error: ApiError | null
  onReload: () => void
}

export function protectionOf(status: StatusResult | null): ProtectionInfo | null {
  return status?.protection ?? null
}

/** 自动封禁是否真的可用：有 fail2ban 且它正在运行。 */
export function canAutoBan(status: StatusResult | null): boolean {
  const p = protectionOf(status)
  return !!p && p.available && p.engine === 'fail2ban' && p.fail2ban_active
}

function engineText(p: ProtectionInfo | null): string {
  if (!p || !p.available) return '未检测到防护源'
  if (p.engine === 'fail2ban') return 'fail2ban' + (p.version ? ` · ${p.version}` : '')
  if (p.engine === 'sshd') return '仅 sshd 日志（无自动封禁）'
  return '未检测到防护源'
}

function fail2banText(p: ProtectionInfo | null): string {
  if (!p) return '—'
  if (!p.fail2ban_installed) return '未安装'
  return p.fail2ban_active ? '已安装 · 运行中' : '已安装 · 未运行'
}

function logSourceText(p: ProtectionInfo | null): string {
  if (!p || !p.log_source || p.log_source === 'none') return '读不到（权限不足）'
  return p.log_source
}

function configSourceText(source: string): string {
  if (source === 'request') return '请求注入'
  if (source === 'host') return '宿主注入'
  return '未提供'
}

function checkTone(check: AuditCheck): 'ok' | 'warn' {
  return check.compliant ? 'ok' : 'warn'
}

export default function StatusPanel(props: StatusPanelProps) {
  const protection = () => props.status?.protection ?? null
  const protect = () => canAutoBan(props.status)
  const missing = () => {
    const p = protection()
    if (!p || !p.fail2ban_installed) return 'fail2ban 未安装'
    if (!p.fail2ban_active) return 'fail2ban 未运行'
    return '提权通道不可用'
  }

  return (
    <div class="sg-status-panel">
      <Show when={props.loading && !props.status}>
        <Loading label="正在读取 SSH 防护状态…" />
      </Show>

      <Show when={props.error}>
        {(err) => (
          <ErrorState
            title="读取 SSH 防护状态失败"
            message={err().message}
            hint={err().hint ?? '请确认 kore 服务在运行；若提示需要管理员权限，请以 root 运行 kored 后重试。'}
            code={err().code}
            onRetry={() => props.onReload()}
            retryText="重新读取"
          />
        )}
      </Show>

      <Show when={!props.error ? props.status : null}>
        {(st) => (
          <Section
            title="防护状态"
            description="只读探测，不修改 sshd 配置。"
            aside={
              <button type="button" class="btn btn-ghost" onClick={() => props.onReload()}>
                刷新
              </button>
            }
          >
            <div class="sg-hero">
              <div class="sg-hero-top">
                <div class="sg-hero-heading">
                  <span class="sg-eyebrow">SSH 登录防护 · {engineText(protection())}</span>
                  <h2 class="sg-hero-title">{protect() ? '自动封禁已启用' : '只读模式'}</h2>
                  <p class="sg-hero-sub">
                    {protect()
                      ? 'fail2ban 正在运行：可以封禁、解封并管理白名单。'
                      : '能看统计，不能封禁：封禁/解封需要 fail2ban 在运行，且 kored 经内核提权通道执行。'}
                  </p>
                </div>
                <div class="sg-hero-badges">
                  <Chip
                    tone={protect() ? 'ok' : 'warn'}
                    label={protect() ? '自动封禁已启用' : '只读模式'}
                    detail={protect() ? 'fail2ban 运行中' : `缺少：${missing()}`}
                  />
                  <Chip tone="na" label={`防护源：${engineText(protection())}`} />
                </div>
              </div>

              <div class="sg-hero-stats">
                <Stat label="防护引擎" value={engineText(protection())} />
                <Stat label="fail2ban" value={fail2banText(protection())} />
                <Stat label="日志来源" value={logSourceText(protection())} />
                <Stat label="当前封禁" value={protection()?.banned_count == null ? '—' : `${protection()?.banned_count} 个`} />
                <Stat label="24 小时失败" value={protection()?.failed_24h == null ? '—' : `${protection()?.failed_24h} 次`} />
                <Stat label="配置来源" value={configSourceText(st().config_source)} hint="审计文本从哪里来" />
              </div>

              <Show when={!protect()}>
                <Notice tone="warn" title="只读模式：能看统计，不能封禁">
                  <p>封禁/解封需要 fail2ban 在运行，并且 kored 经内核提权通道执行 fail2ban-client。</p>
                  <p>当前缺的是「{missing()}」。</p>
                  <Show
                    when={protection()?.fail2ban_installed}
                    fallback={
                      <pre class="sg-cmd">{'sudo apt install fail2ban      # Debian / Ubuntu\nsudo dnf install fail2ban      # RHEL / Fedora'}</pre>
                    }
                  >
                    <pre class="sg-cmd">sudo systemctl enable --now fail2ban</pre>
                  </Show>
                  <Show when={protection()?.hint}>
                    <details class="sg-details">
                      <summary>查看后端原始提示</summary>
                      <p>{protection()?.hint}</p>
                    </details>
                  </Show>
                </Notice>
              </Show>

              <Show when={st().note}>
                <p class="sg-hint">{st().note}</p>
              </Show>

              <Show when={(st().checks ?? []).length > 0}>
                <details class="sg-audit">
                  <summary>
                    sshd 配置审计：{st().issues > 0 ? `${st().issues} 项建议调整` : '全部合规'}（共 {st().total} 项）
                  </summary>
                  <ul class="sg-audit-list">
                    <For each={st().checks}>
                      {(check) => (
                        <li class="sg-audit-item">
                          <div class="sg-audit-head">
                            <Chip tone={checkTone(check)} label={check.compliant ? '合规' : '需调整'} />
                            <Mono>{check.directive}</Mono>
                            <span class="sg-audit-values">
                              {check.current || '（未设置）'} → {check.recommended || '—'}
                            </span>
                          </div>
                          <p class="sg-audit-advice">{check.advice}</p>
                        </li>
                      )}
                    </For>
                  </ul>
                </details>
              </Show>
            </div>
          </Section>
        )}
      </Show>
    </div>
  )
}
