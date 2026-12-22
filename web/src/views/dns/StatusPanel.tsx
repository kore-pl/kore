// 解析状态：本机 DNS 服务探测（只读）。现状 + 引擎明细 + 无服务时的安装指引。
import { For, Show } from 'solid-js'
import type { ApiError } from '../../api/client'
import ErrorState from '../../components/ErrorState'
import Loading from '../../components/Loading'
import { engineLabel, listeningText } from './api'
import type { StatusResult } from './types'
import { Callout, Chip, CommandBlock, KvGrid, Panel } from './ui'

export interface StatusPanelProps {
  status: StatusResult | null
  error: ApiError | null
  loading: boolean
  onRetry: () => void
}

export default function StatusPanel(props: StatusPanelProps) {
  const engines = () => props.status?.engines ?? []

  return (
    <Panel
      title="解析状态"
      meta={<span>只读探测 · 不启停任何服务</span>}
      actions={
        <button type="button" class="btn btn-ghost" onClick={() => props.onRetry()} disabled={props.loading}>
          {props.loading ? '正在探测…' : '重新探测'}
        </button>
      }
    >
      <Show when={props.error}>
        {(err) => (
          <ErrorState
            title="读取 DNS 状态失败"
            message={err().message}
            hint={err().hint ?? '请确认 kore 服务在运行、DNS 插件已启用，然后重试。'}
            code={err().code}
            onRetry={() => props.onRetry()}
          />
        )}
      </Show>

      <Show when={props.loading && !props.status && !props.error}>
        <Loading label="正在探测本机 DNS 服务" />
      </Show>

      <Show when={!props.status && !props.loading && !props.error}>
        <Callout tone="warn" title="还没有探测结果">
          <p>本机 DNS 状态暂时读不到。点「重新探测」再试一次。</p>
          <button type="button" class="btn" onClick={() => props.onRetry()}>
            重新探测
          </button>
        </Callout>
      </Show>

      <Show when={props.status}>
        {(status) => (
          <>
            <div class="dns-status-top">
              <Chip tone={status().available ? 'ok' : 'warn'}>
                {status().available ? '已检测到 DNS 服务' : '未检测到 DNS 服务'}
              </Chip>
              <Show when={status().available}>
                <Chip tone="na">主引擎：{engineLabel(status().engine)}</Chip>
              </Show>
              <Show when={status().error_code}>
                <Chip tone="warn">{status().error_code}</Chip>
              </Show>
            </div>

            <div class="dns-grid">
              <div class="dns-cell">
                <span class="dns-cell-label">主引擎</span>
                <span class="dns-cell-value">
                  {status().available
                    ? `${engineLabel(status().engine)}${status().version ? ` · ${status().version}` : ''}`
                    : '未检测到'}
                </span>
              </div>
              <div class="dns-cell">
                <span class="dns-cell-label">监听地址</span>
                <span class="dns-cell-value">{listeningText(status().listening)}</span>
              </div>
              <div class="dns-cell">
                <span class="dns-cell-label">上游 DNS</span>
                <span class="dns-cell-value">
                  {status().upstreams?.length ? status().upstreams?.join('、') : '未配置（跟随系统）'}
                </span>
              </div>
              <div class="dns-cell">
                <span class="dns-cell-label">系统解析器</span>
                <span class="dns-cell-value">
                  {status().resolv_nameservers?.length ? status().resolv_nameservers?.join('、') : '—'}
                </span>
              </div>
              <div class="dns-cell">
                <span class="dns-cell-label">探测时间</span>
                <span class="dns-cell-value">{status().checked_at || '—'}</span>
              </div>
              <div class="dns-cell">
                <span class="dns-cell-label">候选项</span>
                <span class="dns-cell-value">{engines().length} 个引擎</span>
              </div>
            </div>

            <Show when={!status().available}>
              <Callout tone="warn" title="本机没有可用的 DNS 服务（不影响你查询外部域名）">
                <p>
                  Kore 面板不内置 DNS 服务：装了本插件也只是「读现有服务 + 真实查询」。要托管区域或本机解析，
                  装上下面任一服务后刷新本页；只想查域名的话，「即时查询」现在就能用。
                </p>
                <CommandBlock
                  commands={['sudo apt install bind9      # Debian / Ubuntu', 'sudo dnf install bind      # RHEL / Fedora / CentOS']}
                />
                <Show when={status().hint}>
                  <p class="dns-hint">{status().hint}</p>
                </Show>
              </Callout>
            </Show>

            <details class="dns-details">
              <summary>查看探测明细（{engines().length} 个引擎）</summary>
              <For each={engines()}>
                {(engine) => (
                  <div class="dns-engine-row">
                    <Chip tone={engine.detected ? (engine.primary ? 'ok' : 'na') : 'warn'}>
                      {engineLabel(engine.engine)}
                      {engine.primary ? ' · 主引擎' : ''}
                      {engine.detected ? '' : ' · 未检测到'}
                    </Chip>
                    <span class="dns-cell-label">
                      {engine.running ? '运行中' : '未运行'}
                      {engine.version ? ` · ${engine.version}` : ''}
                      {engine.upstreams?.length ? ` · 上游 ${engine.upstreams.join('、')}` : ''}
                      {engine.unit ? ` · 单元 ${engine.unit}` : ''}
                      {engine.note ? ` · ${engine.note}` : ''}
                      {engine.error ? ` · ${engine.error}` : ''}
                    </span>
                  </div>
                )}
              </For>
            </details>

            <KvGrid
              rows={[
                { label: '引擎总数', value: String(engines().length) },
                { label: '已检测到', value: String(engines().filter((item) => item.detected).length) },
                { label: '运行中', value: String(engines().filter((item) => item.running).length) },
              ]}
            />
          </>
        )}
      </Show>
    </Panel>
  )
}
