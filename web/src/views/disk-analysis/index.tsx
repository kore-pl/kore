// 此 key 对应旧模块 web/disk-analysis.js。
// 磁盘分析：选择类别 → 只读扫描 → 目录占用环 + 大文件 TopN + 可清理建议（只给跳转，绝不真删）。
//
// 真实契约（逐项核对 Go 处理器，不臆造）：
//   GET /api/v1/system/disk-usage?category=<枚举>   kore/internal/core/httpapi/handlers_disk.go
//   → diskUsageBody { category, root, total_bytes, dirs[], top_files[], advice[], scanned, truncated, note? }
// 旧实现用的是同一路径（web/disk-analysis.js:16），任务卡里写的 /api/v1/system/disk 与源码不符，以源码为准。
// 类别枚举：logs / backups / plugins / sites / temp / system（后端 diskCategoryValid 白名单）。
//
// 生命周期：扫描由用户点击触发（不轮询，G-19）；请求级 AbortController 在切走视图时中止；
// 环形图是静态 SVG（G-32），无定时器、无图表库，卸载即随组件销毁。
import { For, Show, createMemo, createSignal, onSettled } from 'solid-js'
import { apiGet, toApiError } from '../../api/client'
import EmptyState from '../../components/EmptyState'
import ErrorState from '../../components/ErrorState'
import Loading from '../../components/Loading'
import Tabs from '../../components/Tabs'
import { t } from '../../i18n'
import { formatTime } from '../../utils/format'
import DiskRing from './DiskRing'
import { CATEGORIES, DISK_API, fmtSize, labelOf } from './disk'
import type { DiskUsageBody } from './disk'
import './disk-analysis.css'

type Phase = 'idle' | 'scanning' | 'done' | 'error'

const ROUTE_LABEL: Record<string, string> = { logs: '日志页', backup: '备份页', files: '文件管理' }
// 后端 advice.route 是旧壳的视图 id；新 hash 路由里它们分别挂在 monitor / files hub 下。
const ROUTE_HREF: Record<string, string> = { logs: '#/monitor/logs', backup: '#/files/backup', files: '#/files' }

interface ChartHook {
  count: () => number
  dispose: () => void
}

export default function DiskAnalysisView() {
  const [category, setCategory] = createSignal('logs')
  const [phase, setPhase] = createSignal<Phase>('idle')
  const [data, setData] = createSignal<DiskUsageBody | null>(null)
  const [error, setError] = createSignal<{ code: string; message: string; hint?: string } | null>(null)

  let generation = 0
  let disposed = false
  let controller: AbortController | null = null

  const scanning = () => phase() === 'scanning'
  const dirs = createMemo(() => data()?.dirs ?? [])

  async function scan(): Promise<void> {
    if (scanning()) return
    const gen = ++generation
    controller?.abort()
    const ctrl = new AbortController()
    controller = ctrl
    setPhase('scanning')
    setError(null)
    try {
      const body = await apiGet<DiskUsageBody>(
        `${DISK_API}?category=${encodeURIComponent(category())}`,
        { signal: ctrl.signal, timeoutMs: 10_000 },
      )
      if (disposed || gen !== generation) return
      setData(body)
      setPhase('done')
    } catch (err) {
      if (disposed || gen !== generation) return
      const apiError = toApiError(err)
      if (apiError.code === 'E_ABORTED') return
      setError({ code: apiError.code, message: apiError.message, hint: apiError.hint })
      setPhase('error')
    }
  }

  function pickCategory(key: string): void {
    if (category() === key) return
    // 换类别即放弃在途扫描：作废代号并中止请求，避免旧类别结果回填到新标签页。
    generation++
    controller?.abort()
    setCategory(key)
    setData(null)
    setError(null)
    setPhase('idle')
  }

  onSettled(() => {
    const hook: ChartHook = {
      count: () => (dirs().length > 0 ? 1 : 0),
      dispose: () => setData(null),
    }
    ;(window as unknown as Record<string, unknown>).__koreDiskAnalysisChart = hook
    return () => {
      disposed = true
      generation++
      controller?.abort()
      delete (window as unknown as Record<string, unknown>).__koreDiskAnalysisChart
    }
  })

  return (
    <div class="kore-disk">
      <header class="kore-disk-head">
        <div class="kore-disk-head-text">
          <h1 class="kore-disk-title">磁盘分析</h1>
          <p class="kore-disk-sub">看看哪个目录在吃磁盘、能清什么。扫描只读，不会修改或删除任何文件。</p>
        </div>
        <button type="button" class="btn btn-primary kore-disk-run" onClick={() => void scan()} disabled={scanning()}>
          {scanning() ? '正在扫描…' : '开始扫描'}
        </button>
      </header>

      <Tabs
        tabs={CATEGORIES.map((c) => ({ id: c.key, label: c.label }))}
        active={category()}
        onChange={pickCategory}
        ariaLabel="要分析的目录类别"
        class="kore-disk-tabs"
      />

      <p class="kore-disk-hint" role="note">
        扫描「{labelOf(category())}」目录：只读取目录与文件大小，不打开、不修改内容；数据量大时可能只返回先找到的部分。
      </p>

      <Show when={scanning()}>
        <div class="kore-disk-progress" role="status" aria-live="polite" aria-busy="true">
          <Loading inline label={`正在扫描「${labelOf(category())}」`} />
          <span class="kore-disk-progress-track" aria-hidden="true">
            <span class="kore-disk-progress-bar" />
          </span>
        </div>
      </Show>

      <Show when={phase() === 'error' && error()}>
        {(err) => (
          <ErrorState
            title="扫描失败"
            message={err().message}
            hint={err().hint ?? '这是只读扫描失败，你的文件没有被改动。可换个类别再试，或稍后重试。'}
            code={err().code}
            onRetry={() => void scan()}
          />
        )}
      </Show>

      <Show when={phase() === 'idle'}>
        <EmptyState
          icon={
            <svg viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5">
              <ellipse cx="16" cy="9" rx="10" ry="4" />
              <path d="M6 9v14c0 2.2 4.5 4 10 4s10-1.8 10-4V9" />
              <path d="M6 16c0 2.2 4.5 4 10 4s10-1.8 10-4" />
            </svg>
          }
          title="还没扫描"
          description="选择上方类别后点「开始扫描」，看看是哪些文件占了空间。扫描是只读的，不会改动任何东西。"
          actionText="开始扫描"
          onAction={() => void scan()}
        />
      </Show>

      <Show when={phase() === 'done' && data()}>
        {(body) => (
          <div class="kore-disk-result" aria-live="polite">
            <Show when={body().note}>
              <div class="kore-disk-banner is-hint">{body().note}</div>
            </Show>
            <p class="kore-disk-summary">
              已扫描 {body().scanned} 个文件 · 共 {fmtSize(body().total_bytes)}
              {body().root ? ` · 目录 ${body().root}` : ''}
              {body().truncated ? ' · 部分结果' : ''}
            </p>

            <div class="kore-disk-grid">
              <section class="panel kore-disk-card" aria-label="目录占用">
                <h2 class="kore-disk-card-title">目录占用 · {labelOf(category())}</h2>
                <Show
                  when={dirs().length > 0}
                  fallback={<p class="kore-disk-muted">{body().note ?? '这个目录暂时没有占用数据。'}</p>}
                >
                  <DiskRing dirs={dirs()} />
                  <p class="kore-disk-muted">环上每段是一个顶层目录；悬停、Tab 聚焦或手机点按可读出精确大小与占比。</p>
                </Show>
              </section>

              <div class="kore-disk-right">
                <section class="panel kore-disk-card" aria-label="大文件">
                  <h2 class="kore-disk-card-title">大文件 Top {body().top_files.length}</h2>
                  <Show
                    when={body().top_files.length > 0}
                    fallback={<p class="kore-disk-muted">这个目录里没有找到普通文件。</p>}
                  >
                    <ul class="kore-disk-files">
                      <For each={body().top_files}>
                        {(file) => (
                          <li class="kore-disk-file">
                            <div class="kore-disk-file-main">
                              <span class="kore-disk-file-name">{file.path.split('/').pop()}</span>
                              <span class="kore-disk-file-path">{file.path}</span>
                            </div>
                            <span class="kore-disk-file-time">{formatTime(file.mod_time)}</span>
                            <span class="kore-disk-file-size">{fmtSize(file.bytes)}</span>
                          </li>
                        )}
                      </For>
                    </ul>
                  </Show>
                </section>

                <section class="panel kore-disk-card" aria-label="清理建议">
                  <h2 class="kore-disk-card-title">可安全清理什么</h2>
                  <Show
                    when={body().advice.length > 0}
                    fallback={<p class="kore-disk-muted">当前类别没有可给出的清理建议。</p>}
                  >
                    <ul class="kore-disk-advice-list">
                      <For each={body().advice}>
                        {(advice) => (
                        <li class="kore-disk-advice">
                          <div class="kore-disk-advice-main">
                            <span class="kore-disk-advice-title">
                              {advice.title}
                              {advice.bytes > 0 ? ` · 约 ${fmtSize(advice.bytes)}` : ''}
                            </span>
                            <span class="kore-disk-advice-reason">{advice.reason}</span>
                          </div>
                          <Show
                            when={advice.route}
                            fallback={<span class="kore-disk-muted">需人工确认</span>}
                          >
                            <a
                              class="btn btn-ghost kore-disk-go"
                              href={ROUTE_HREF[advice.route] ?? '#/dashboard'}
                              aria-label={`跳转到${ROUTE_LABEL[advice.route] ?? advice.route}处理`}
                            >
                              去{ROUTE_LABEL[advice.route] ?? '处理'}
                            </a>
                          </Show>
                        </li>
                        )}
                      </For>
                    </ul>
                  </Show>
                </section>
              </div>
            </div>
          </div>
        )}
      </Show>

      <p class="kore-disk-foot">
        数据来自内核只读端点 <code class="mono">{DISK_API}</code>；清理动作只给跳转，本页不删除任何文件。
        {t('nav.monitor', undefined, '监控')} · 磁盘分析
      </p>
    </div>
  )
}
