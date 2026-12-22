// 完整性概览：基线状态 + 最近一次扫描结论 + 扫描范围 + 一键动作。
// 契约：integrity.status（has_baseline / 体积三件套 / last_check_* / scan_history）。
import { For, Show } from 'solid-js'
import type { ApiError } from '../../api/client'
import EmptyState from '../../components/EmptyState'
import ErrorState from '../../components/ErrorState'
import Loading from '../../components/Loading'
import { fmtBytes, fmtTime, idLabel } from './format'
import type { HistoryRun, StatusResult } from './types'
import { Chip, Count, Mono, Section, Stat } from './ui'

interface OverviewPanelProps {
  status: StatusResult | null
  loading: boolean
  error: ApiError | null
  busy: boolean
  history: HistoryRun[]
  /** 扫描范围（插件真值优先，其次本页记忆与定时任务参数）。 */
  scope: string[]
  onRetry: () => void
  onScan: () => void
  onNewBaseline: () => void
  onExport: () => void
}

export default function OverviewPanel(props: OverviewPanelProps) {
  const latestRun = () => props.history[0] ?? null
  const backendLatest = () => (props.status?.scan_history ?? [])[0] ?? null
  const summary = () => {
    const local = latestRun()
    if (local) return local.summary
    const backend = backendLatest()
    if (!backend) return null
    return {
      added: backend.added,
      modified: backend.modified,
      removed: backend.removed,
      unchanged: backend.unchanged,
      skipped: backend.skipped,
    }
  }
  const highCount = () => {
    const run = latestRun()
    return run ? run.rows.filter((row) => row.high).length : null
  }

  return (
    <Section
      title="完整性概览"
      description="基线记录关键文件的指纹；每次扫描比对新增、修改与删除。"
      aside={
        <button type="button" class="btn btn-ghost" onClick={() => props.onRetry()}>
          刷新
        </button>
      }
    >
      {/* 三元把 when 收窄成 ApiError | null：布尔表达式会让 Show 把 T 推成 true，回调里取不到 message/hint/code。 */}
      <Show when={props.error && !props.status ? props.error : null}>
        {(err) => (
          <ErrorState
            title="读取基线状态失败"
            message={err().message}
            hint={err().hint ?? '请确认 kore 服务在运行，然后重试。'}
            code={err().code}
            onRetry={() => props.onRetry()}
            retryText="重新读取"
          />
        )}
      </Show>

      <Show when={props.loading && !props.status}>
        <Loading label="正在读取基线状态" />
      </Show>

      <Show when={props.status && !props.status.has_baseline}>
        <EmptyState
          title="尚未建立完整性基线"
          description="基线会记录关键文件的指纹（sha256），之后每次扫描都能看出谁新增、谁被改、谁消失了。"
          actionText="建立基线"
          onAction={() => props.onNewBaseline()}
        />
      </Show>

      <Show when={props.status && props.status.has_baseline ? props.status : null}>
        {(st) => (
          <div class="int-overview">
            <div class="int-overview-top">
              <Chip
                tone={st().last_check_ok === false ? 'fail' : st().last_check_ok === true ? 'ok' : 'na'}
                label={
                  st().last_check_ok === false
                    ? '上次扫描有改动'
                    : st().last_check_ok === true
                      ? '上次扫描通过'
                      : '尚未扫描'
                }
              />
              <Chip tone="na" label={`当前基线 ${idLabel(st().latest_id)}`} detail={st().latest_id ?? undefined} />
              <Chip tone="na" label={`共 ${st().baseline_count || 0} 个版本`} />
              <Show when={st().latest_note}>
                <span class="int-note-text">{st().latest_note}</span>
              </Show>
            </div>

            <div class="int-stats">
              <Stat label="建立时间" value={fmtTime(st().created_at)} />
              <Stat label="记录文件" value={`${st().entries || 0} 个`} />
              <Stat label="合计体积" value={fmtBytes(st().total_bytes)} />
              <Stat label="上次扫描" value={st().last_check_at ? fmtTime(st().last_check_at) : '从未'} />
            </div>

            <Show when={summary()}>
              {(sum) => (
                <div class="int-overview-summary">
                  <div class="int-counts">
                    <Count label="新增" value={sum().added || 0} tone="warn" />
                    <Count label="修改" value={sum().modified || 0} tone="warn" />
                    <Count label="删除" value={sum().removed || 0} tone="fail" />
                    <Count label="高危" value={highCount() ?? '—'} tone="fail" />
                    <Count label="未变化" value={sum().unchanged || 0} tone="na" />
                  </div>
                  <p class="int-hint">
                    这次扫描：
                    {fmtTime(latestRun()?.at ?? backendLatest()?.checked_at)}
                    {latestRun()
                      ? latestRun()?.truncated
                        ? '（结果被条目上限截断，结论可能不完整）'
                        : ''
                      : '（计数来自插件记录；逐条明细不在本浏览器，换回来或用「立即扫描」重跑一次就有了）'}
                    ；点「变更追踪」可按时间范围回看。
                  </p>
                </div>
              )}
            </Show>

            <Show when={!summary()}>
              <p class="int-hint">
                {st().last_check_at
                  ? `上次扫描发生在 ${fmtTime(st().last_check_at)}，但本页没有逐条变更记录（换过浏览器或清过存储就会这样）。点「立即扫描」补一次。`
                  : '还没有扫描过：点「立即扫描」比对一次，改动会列在「变更追踪」。'}
              </p>
            </Show>

            <div class="int-scope">
              <span class="int-scope-label">扫描范围</span>
              <Show
                when={props.scope.length > 0}
                fallback={
                  <span class="int-muted">
                    本页还没有记录扫描路径；用「新建基线」重建一次会自动记下，已配置的定时扫描路径也会显示在这里。
                  </span>
                }
              >
                <span class="int-scope-count">{props.scope.length} 个路径</span>
                <div class="int-scope-chips">
                  <For each={props.scope.slice(0, 6)}>
                    {(path) => <Mono class="int-scope-path">{path}</Mono>}
                  </For>
                  <Show when={props.scope.length > 6}>
                    <span class="int-muted">…另有 {props.scope.length - 6} 个</span>
                  </Show>
                </div>
              </Show>
            </div>

            <div class="int-ops">
              {/* aria-busy 在 Solid 的 JSX 类型里只接受 'true' | 'false' 字符串，不接受 boolean。 */}
              <button
                type="button"
                class="btn btn-primary"
                disabled={props.busy}
                aria-busy={props.busy ? 'true' : 'false'}
                onClick={() => props.onScan()}
              >
                {props.busy ? '正在扫描…' : '立即扫描'}
              </button>
              <button type="button" class="btn" onClick={() => props.onNewBaseline()}>
                新建基线
              </button>
              <button type="button" class="btn btn-ghost" onClick={() => props.onExport()}>
                导出变更清单
              </button>
            </div>
          </div>
        )}
      </Show>
    </Section>
  )
}
