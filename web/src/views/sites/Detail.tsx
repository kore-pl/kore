// 站点详情（旧 web/sites.js 的 paintDetail + 运行状态区）。
// site.get 的完整摘要 + site.status 的四路独立信号，再挂克隆 / 流量 / 访问保护 / 配置编辑器。
// 子面板各自读自己的数据，局部失败不拖垮整页。
import { Show, createEffect, createMemo, createSignal, onSettled } from 'solid-js'
import type { JSX } from '@solidjs/web'
import type { ApiError } from '../../api/client'
import { toApiError } from '../../api/client'
import { site } from './api'
import { dirStateText, summarize } from './format'
import { tt } from './copy'
import { Chip, Flag, InlineError, Kv, Panel, copyText } from './shared'
import type { SiteGetResult, SiteStatusResult } from './types'
import AccessPanel from './AccessPanel'
import ClonePanel from './ClonePanel'
import Editor from './Editor'
import TrafficPanel from './TrafficPanel'

export interface DetailProps {
  domain: string
  /** 父级在列表里改动同一站点后自增，用于回读详情（不重建组件）。 */
  revision?: number
  onClose: () => void
  /** 任何写操作后刷新列表。 */
  onChanged: () => void
  onStatus: (text: string, tone?: 'muted' | 'ok' | 'error') => void
}

/** 运行状态：配置 / 校验 / 目录 / 加载四路信号。 */
function StatusPanel(props: { domain: string; tick: number }) {
  const [data, setData] = createSignal<SiteStatusResult | null>(null)
  const [error, setError] = createSignal<ApiError | null>(null)
  const [loading, setLoading] = createSignal(false)
  let disposed = false

  async function load() {
    setLoading(true)
    setError(null)
    try {
      const result = await site<SiteStatusResult>('status', { domain: props.domain })
      if (!disposed) setData(result)
    } catch (err) {
      if (!disposed) setError(toApiError(err))
    } finally {
      if (!disposed) setLoading(false)
    }
  }

  onSettled(() => {
    void load()
    return () => {
      disposed = true
    }
  })

  // 配置编辑器写完回读详情时顺带重查一次运行状态（defer 跳过首次挂载）。
  createEffect(
    () => props.tick,
    () => void load(),
    { defer: true },
  )

  const modeText = () => {
    const d = data()
    if (!d) return '—'
    return `${d.nginx_mode || '—'}${d.nginx_reason ? `（${d.nginx_reason}）` : ''}`
  }

  return (
    <Panel
      title={tt('status.title', '运行状态')}
      meta={tt('status.meta', '配置 / 校验 / 目录 / 加载')}
      actions={
        <button type="button" class="btn btn-ghost is-sm" disabled={loading()} onClick={() => void load()}>
          {loading() ? tt('status.checking', '检查中…') : tt('status.recheck', '重新检查')}
        </button>
      }
    >
      <InlineError
        error={error()}
        title={tt('status.errorTitle', '状态检查失败')}
        onRetry={() => void load()}
      />
      <Show when={data()}>
        {(status) => (
          <>
            <table class="rows sites-rows">
              <tbody>
                <tr>
                  <th>{tt('status.conf', '配置片段')}</th>
                  <td>
                    <Flag
                      value={status().conf_exists}
                      yes={tt('status.exists', '存在')}
                      no={tt('status.missing', '缺失')}
                    />
                  </td>
                </tr>
                <tr>
                  <th>{tt('status.test', '配置校验')}</th>
                  <td>
                    <Flag
                      value={status().test_passed}
                      skipped={status().test_skipped}
                      yes={tt('status.testOk', '通过')}
                      no={tt('status.testFail', '失败')}
                      detail={status().test_output}
                    />
                  </td>
                </tr>
                <tr>
                  <th>{tt('status.dir', '站点目录')}</th>
                  <td class="sites-status-cell">
                    <Chip
                      tone={
                        status().site_dir_state === 'present'
                          ? 'ok'
                          : status().site_dir_state === 'absent'
                            ? 'fail'
                            : 'na'
                      }
                      label={dirStateText(status().site_dir_state)}
                    />
                    <Show when={status().site_dir_reason}>
                      <span class="muted" title={status().site_dir_reason}>
                        {`：${summarize(status().site_dir_reason)}`}
                      </span>
                    </Show>
                  </td>
                </tr>
                <tr>
                  <th>{tt('status.loaded', '已加载')}</th>
                  <td>
                    <Flag
                      value={status().loaded}
                      skipped={!status().load_checked}
                      yes={tt('status.loadedYes', '已加载')}
                      no={tt('status.loadedNo', '未加载')}
                    />
                  </td>
                </tr>
                <tr>
                  <th>{tt('status.managed', '托管状态')}</th>
                  <td>
                    {status().managed
                      ? tt('status.managedBy', '由本插件托管')
                      : tt('status.external', '不在插件清单（外部配置）')}
                  </td>
                </tr>
                <tr>
                  <th>{tt('status.channel', '命令通道')}</th>
                  <td>{modeText()}</td>
                </tr>
              </tbody>
            </table>
            <Show when={status().test_output && !status().test_passed}>
              <p class="sites-error-text sites-test-brief" title={status().test_output}>
                {summarize(status().test_output)}
              </p>
            </Show>
          </>
        )}
      </Show>
    </Panel>
  )
}

/** 站点详情。 */
export default function Detail(props: DetailProps) {
  const [data, setData] = createSignal<SiteGetResult | null>(null)
  const [error, setError] = createSignal<ApiError | null>(null)
  const [loading, setLoading] = createSignal(true)
  const [statusTick, setStatusTick] = createSignal(0)
  let disposed = false

  async function load() {
    setLoading(true)
    setError(null)
    try {
      const result = await site<SiteGetResult>('get', { domain: props.domain })
      if (!disposed) setData(result)
    } catch (err) {
      if (!disposed) setError(toApiError(err))
    } finally {
      if (!disposed) setLoading(false)
    }
  }

  onSettled(() => {
    void load()
    return () => {
      disposed = true
    }
  })

  // revision 变化 = 列表侧对同一站点做了写操作：回读一次（defer 跳过首次挂载）。
  createEffect(
    () => props.revision,
    () => void load(),
    { defer: true },
  )

  /** 写操作成功后：回读详情 + 刷新列表。 */
  function afterWrite(message?: string) {
    if (message) props.onStatus(message, 'ok')
    setStatusTick((n) => n + 1)
    void load()
    props.onChanged()
  }

  const visitUrl = () => `${data()?.ssl?.force_https ? 'https' : 'http'}://${props.domain}`

  // 概览键值对放 memo：Show 的函数子体不是追踪作用域，直接在数组字面量里读
  // detail() 会在数据刷新后冻结在首帧。
  const summaryPairs = createMemo<[string, JSX.Element | string | number | undefined | null][]>(() => {
    const d = data()
    if (!d) return []
    return [
      [
        tt('detail.enabled', '启用状态'),
        d.enabled ? (
          <Chip tone="ok" label={tt('detail.enabledYes', '已启用')} />
        ) : (
          <Chip tone="na" label={tt('detail.enabledNo', '已停用（配置保留）')} />
        ),
      ],
      [
        tt('detail.visit', '访问地址'),
        <span class="sites-visit">
          <span class="mono">{visitUrl()}</span>
          <button
            type="button"
            class="btn btn-ghost is-sm"
            onClick={() => window.open(`${visitUrl()}/`, '_blank', 'noopener')}
          >
            {tt('detail.open', '打开')}
          </button>
          <button type="button" class="btn btn-ghost is-sm" onClick={() => void copyVisit()}>
            {tt('detail.copy', '复制')}
          </button>
        </span>,
      ],
      [tt('detail.root', '站点根目录'), <span class="mono">{d.root || '—'}</span>],
      [tt('detail.port', '监听端口'), d.port || '—'],
      [tt('detail.index', '默认文档'), (d.index || []).join(' ') || '—'],
      [
        'SSL',
        <span class="sites-status-cell">
          <Show
            when={d.ssl?.bound}
            fallback={<Chip tone="na" label={tt('detail.sslNone', '未绑定')} />}
          >
            <Chip tone="ok" label={tt('detail.sslBound', '已绑定')} />
            <span class="muted">
              {d.ssl?.force_https
                ? tt('detail.forceHttps', '强制 HTTPS')
                : tt('detail.bothHttp', 'HTTP/HTTPS 并存')}
            </span>
          </Show>
        </span>,
      ],
      [
        tt('detail.rewrite', '伪静态'),
        <span>
          {d.rewrite?.template || 'none'}
          <Show when={['wordpress', 'laravel', 'thinkphp', 'discuz'].includes(d.rewrite?.template ?? '')}>
            <span class="muted">
              {d.php?.enabled
                ? ` · PHP ${d.php?.version || 'auto'} ${tt('detail.phpOn', '已启用')}`
                : ` · ${tt('detail.phpOff', '未启用 PHP（页面会 404，请在下方 PHP-FPM 面板配置）')}`}
            </span>
          </Show>
        </span>,
      ],
      [
        tt('detail.proxy', '反向代理'),
        d.proxy?.enabled ? (
          <span class="mono">
            {d.proxy?.upstream}
            {d.proxy?.ws ? ' · WebSocket' : ''}
          </span>
        ) : (
          tt('detail.proxyNone', '未启用')
        ),
      ],
      [
        tt('detail.redirects', '重定向'),
        tt('detail.redirectCount', '{count} 条', { count: String((d.redirects || []).length) }),
      ],
      [tt('detail.vhost', 'vhost 路径'), <span class="mono">{d.vhost_path || '—'}</span>],
      [tt('detail.managed', '在插件清单内'), d.managed ? '是' : '否'],
      [
        tt('detail.dir', '站点目录'),
        d.site_dir_exists ? tt('detail.dirExists', '存在') : tt('detail.dirMissing', '缺失或未创建'),
      ],
      ...(d.site_dir_state && d.site_dir_state !== 'present'
        ? ([
            [
              tt('detail.dirState', '目录判定'),
              `${dirStateText(d.site_dir_state)}${
                d.site_dir_reason ? `（${d.site_dir_reason}）` : ''
              }`,
            ],
          ] as [string, string][])
        : []),
    ]
  })


  async function copyVisit() {
    const ok = await copyText(visitUrl())
    props.onStatus(
      ok
        ? tt('detail.urlCopied', '访问地址已复制：{url}', { url: visitUrl() })
        : tt('detail.copyFail', '浏览器不允许自动复制：请手动选中地址 {url} 复制', { url: visitUrl() }),
      ok ? 'ok' : 'error',
    )
  }

  return (
    <section class="sites-detail" aria-label={tt('detail.aria', '站点详情')}>
      <header class="sites-detail-head">
        <div>
          <h3 class="sites-detail-title">
            {tt('detail.title', '站点详情')} · <span class="mono">{props.domain}</span>
          </h3>
          <p class="sites-detail-sub">
            {data()?.enabled
              ? tt('detail.running', '运行中')
              : tt('detail.stopped', '已停用（配置保留）')}
          </p>
        </div>
        <button type="button" class="btn btn-ghost" onClick={() => props.onClose()}>
          {tt('detail.collapse', '收起')}
        </button>
      </header>

      <InlineError
        error={error()}
        title={tt('detail.errorTitle', '详情读取失败')}
        onRetry={() => void load()}
      />
      <Show when={loading() && !data()}>
        <p class="muted" role="status">
          {tt('detail.loading', '正在读取站点配置…')}
        </p>
      </Show>

      <Show when={data()}>
        {(detail) => (
          <>
            <Panel title={tt('detail.summary', '概览')} meta={tt('detail.summaryMeta', 'site.get')}>
              <Kv pairs={summaryPairs()} />
            </Panel>

            <StatusPanel domain={props.domain} tick={statusTick()} />
            <ClonePanel
              domain={props.domain}
              root={detail().root}
              onCloned={() => afterWrite()}
              onStatus={props.onStatus}
            />
            <TrafficPanel domain={props.domain} />
            <AccessPanel domain={props.domain} onStatus={props.onStatus} />
            <Editor data={detail()} onSaved={afterWrite} />
          </>
        )}
      </Show>
    </section>
  )
}
