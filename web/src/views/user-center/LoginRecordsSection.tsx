// 最近登录记录：审计流派生的成功 / 失败记录，最显眼的是异常标记。
// 审计只存脱敏网段（192.168.1.x），界面统一写「网段」而不是「IP」。
import { For, Show } from 'solid-js'
import { EmptyState } from '../../components'
import { t } from '../../i18n'
import type { LoginRecord } from './api'
import { flagInfo, fmtTime, recordSummary, resultInfo, uaSummary } from './meta'

export interface LoginRecordsSectionProps {
  records: LoginRecord[]
  error: string
  /** 后端恒为 true：来源是脱敏网段。 */
  ipMasked: boolean
  onReload: () => void
  onOpenAudit: () => void
}

export default function LoginRecordsSection(props: LoginRecordsSectionProps) {
  return (
    <section class="uc-section panel" id="uc-login-records" aria-labelledby="uc-records-title">
      <div class="uc-section-head">
        <div class="uc-section-heading">
          <h2 class="uc-section-title" id="uc-records-title">
            最近登录记录
          </h2>
          <p class="uc-section-desc">
            最近 30 天的登录成功与失败（最多 50 条）。来源是
            {props.ipMasked ? '脱敏网段（最后一截用 x 代替），不显示完整 IP' : '登录来源地址'}。
          </p>
        </div>
        <div class="uc-section-ops">
          <button type="button" class="btn btn-ghost" onClick={() => props.onReload()}>
            刷新
          </button>
          <button type="button" class="btn btn-ghost" onClick={() => props.onOpenAudit()}>
            看完整操作审计
          </button>
        </div>
      </div>

      <Show when={props.error}>
        <div class="uc-inline is-err" role="alert">
          <span>{props.error}</span>
          <button type="button" class="btn btn-ghost uc-inline-btn" onClick={() => props.onReload()}>
            {t('common.retry')}
          </button>
        </div>
      </Show>

      <Show when={!props.error}>
        <Show
          when={props.records.length > 0}
          fallback={
            <EmptyState
              compact
              title="最近 30 天没有登录记录"
              description="登录一次后这里会出现时间、来源网段和结果。"
              actionText="去看完整操作审计"
              onAction={() => props.onOpenAudit()}
            />
          }
        >
          <div class="uc-table-wrap">
            <table class="uc-table">
              <caption class="uc-sr-only">最近 30 天的登录成功与失败记录</caption>
              <thead>
                <tr>
                  <th scope="col">时间</th>
                  <th scope="col">来源网段</th>
                  <th scope="col">结果</th>
                  <th scope="col">原因</th>
                  <th scope="col">设备</th>
                  <th scope="col">异常</th>
                </tr>
              </thead>
              <tbody>
                <For each={props.records}>
                  {(record) => {
                    const result = resultInfo(record.result)
                    return (
                      <tr>
                        <td data-label="时间" class="uc-num" title={recordSummary(record)}>
                          {fmtTime(record.at)}
                        </td>
                        <td data-label="来源网段" class="uc-num">
                          {record.ip || '本机通道'}
                        </td>
                        <td data-label="结果">
                          <span class={`uc-result is-${result.tone}`}>{result.label}</span>
                        </td>
                        <td data-label="原因" class="uc-ua">
                          {record.reason || '—'}
                        </td>
                        <td data-label="设备" class="uc-ua">
                          {uaSummary(record.userAgent)}
                        </td>
                        <td data-label="异常" class="uc-ua">
                          <Show when={record.flags && record.flags.length > 0} fallback={<span class="uc-muted">—</span>}>
                            <For each={record.flags}>
                              {(flag) => {
                                const info = flagInfo(flag)
                                return (
                                  <span class={`uc-flag is-${info.tone}`} title={info.hint}>
                                    {info.label}
                                  </span>
                                )
                              }}
                            </For>
                          </Show>
                        </td>
                      </tr>
                    )
                  }}
                </For>
              </tbody>
            </table>
          </div>
          <p class="uc-hint">
            异常标记只是提醒：<span class="uc-flag is-warn">首次该网段登录</span> 表示 30 天内该网段第一次成功登录；
            <span class="uc-flag is-bad">同网段多次失败</span> 表示有人在试口令，建议开启登录网络限制并换更强的口令。
          </p>
        </Show>
      </Show>
    </section>
  )
}
