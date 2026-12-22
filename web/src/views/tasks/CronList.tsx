// 系统 crontab 任务列表：批量选择 / 启停、行内失败标记、最近执行、编辑 / 立即执行 / 日志 / 删除。
// 数据契约：croncore.Entry / ListResult；行内状态来自 cron.run 的本地结果或 cron.runlog 的持久记录。
import { For, Show } from 'solid-js'
import type { JSX } from '@solidjs/web'
import { EmptyState, Loading } from '../../components'
import type { CronEntry, RunRecord } from './api'
import { entryAbnormal, entryRisk, humanCron, humanTime, runVerdict, tt } from './format'

export interface LatestRun {
  record: RunRecord
  scheduled: boolean
}

export interface CronListProps {
  entries: CronEntry[]
  loading: boolean
  locked: boolean
  warning: string
  error: string
  filterAbnormal: boolean
  abnormalCount: number
  selected: number[]
  latestOf: (entry: CronEntry) => LatestRun | null
  onSelect: (index: number, checked: boolean) => void
  onSelectAll: (checked: boolean) => void
  onFilter: () => void
  onBatch: (action: 'enable' | 'disable') => void
  onToggle: (entry: CronEntry) => void
  onEdit: (entry: CronEntry) => void
  onRun: (entry: CronEntry) => void
  onLog: (entry: CronEntry) => void
  onDelete: (entry: CronEntry) => void
  onFix: () => void
  onRefresh: () => void
  onCreate: () => void
  onStore: () => void
}

function TypeBadge(props: { type: string }): JSX.Element {
  const label = () => (props.type === 'http' ? 'http' : 'shell')
  return <span class={`tasks-badge is-${label()}`}>{label()}</span>
}

export default function CronList(props: CronListProps): JSX.Element {
  const visible = () => (props.filterAbnormal ? props.entries.filter((entry) => entryAbnormal(entry, props.latestOf(entry)?.record ?? null)) : props.entries)
  const allSelected = () => props.entries.length > 0 && props.selected.length === props.entries.length

  return (
    <section class="panel tasks-list-panel" aria-label={tt('list.label', '任务列表')}>
      <div class="panel-head">
        <span class="panel-title">{tt('list.title', '任务列表')}</span>
        <span class="panel-meta">
          {props.loading
            ? tt('list.loadingShort', '刷新中…')
            : props.entries.length > 0
            ? tt('list.meta', '共 {n} 条{extra}', {
                n: String(props.entries.length),
                extra: props.abnormalCount ? tt('list.metaBad', ' · {n} 条异常', { n: String(props.abnormalCount) }) : '',
              })
            : ''}
        </span>
        <Show when={props.abnormalCount > 0 || props.filterAbnormal}>
          <button type="button" class="btn btn-ghost" aria-pressed={props.filterAbnormal ? 'true' : 'false'} onClick={props.onFilter}>
            {props.filterAbnormal ? tt('list.showAll', '显示全部') : tt('list.onlyBad', '只看异常')}
            {props.abnormalCount ? `（${props.abnormalCount}）` : ''}
          </button>
        </Show>
        <button type="button" class="btn btn-ghost" onClick={props.onRefresh} disabled={props.loading}>
          {tt('list.refresh', '刷新')}
        </button>
        <button type="button" class="btn btn-primary" onClick={props.onCreate} disabled={props.locked}>
          {tt('list.create', '新建任务')}
        </button>
      </div>

      <div class="tasks-list-host">
        <Show when={props.loading && props.entries.length === 0}>
          <Loading label={tt('list.loading', '正在读取计划任务')} />
        </Show>

        <Show when={props.error}>
          <div class="tasks-callout is-error" role="alert">
            <div class="tasks-callout-title">{tt('list.errorTitle', '计划任务读不出来')}</div>
            <p class="tasks-callout-text">{props.error}</p>
            <p class="tasks-callout-text">
              {tt('list.errorHint', '先点「重试」再读一次；一直失败的话，到「软件商店」确认计划任务插件已安装并启用，或让管理员给 Kore 服务授权。')}
            </p>
            <div class="tasks-callout-ops">
              <button type="button" class="btn" onClick={props.onRefresh}>
                {tt('list.retry', '重试')}
              </button>
              <button type="button" class="btn btn-ghost" onClick={props.onStore}>
                {tt('list.goStore', '去软件商店看看')}
              </button>
            </div>
          </div>
        </Show>

        <Show when={!props.error && props.warning}>
          <div class="tasks-callout is-warn" role="status">
            <div class="tasks-callout-title">{tt('list.warnTitle', '当前环境读不到系统计划任务')}</div>
            <p class="tasks-callout-text">{props.warning}</p>
            <p class="tasks-callout-text">{tt('list.warnHint', '点「重试读取」再试一次；仍不行就按提示授权后重试。')}</p>
            <button type="button" class="btn" onClick={props.onRefresh}>
              {tt('list.retryRead', '重试读取')}
            </button>
          </div>
        </Show>

        <Show when={!props.error && !props.warning && !props.loading && props.entries.length === 0}>
          <EmptyState
            title={tt('list.emptyTitle', '还没有任何定时任务')}
            description={tt('list.emptyDesc', '任务会在固定时间自动执行。点「新建任务」选一个常用预设，检查后保存就建好了——不用先想清楚 cron 语法。')}
            actionText={tt('list.emptyAction', '新建第一个任务')}
            onAction={props.onCreate}
          />
        </Show>

        <Show when={props.entries.length > 0}>
          <div class="tasks-bulk">
            <label class="tasks-check">
              <input
                type="checkbox"
                checked={allSelected()}
                disabled={props.locked}
                onChange={(event) => props.onSelectAll(event.currentTarget.checked)}
              />
              <span>{tt('list.selectAll', '全选')}</span>
            </label>
            <button type="button" class="btn" disabled={props.locked || props.selected.length === 0} onClick={() => props.onBatch('enable')}>
              {tt('list.batchEnable', '批量启用')}
            </button>
            <button type="button" class="btn btn-ghost" disabled={props.locked || props.selected.length === 0} onClick={() => props.onBatch('disable')}>
              {tt('list.batchDisable', '批量停用')}
            </button>
            <span class="muted">
              {props.selected.length
                ? tt('list.selected', '已选 {n} 条', { n: String(props.selected.length) })
                : tt('list.selectedNone', '未选择任务')}
            </span>
            <Show when={props.entries.some((entry) => entryRisk(entry))}>
              <button type="button" class="btn btn-ghost" disabled={props.locked} onClick={props.onFix}>
                {tt('list.fixPaths', '修复任务路径')}
              </button>
            </Show>
          </div>

          <Show
            when={visible().length > 0}
            fallback={
              <EmptyState
                compact
                title={tt('list.calmTitle', '当前没有异常任务')}
                description={tt('list.calmDesc', '所有任务的程序路径可用，本页执行也都成功。')}
                actionText={tt('list.showAll', '显示全部')}
                onAction={props.onFilter}
              />
            }
          >
            <div class="kore-table-wrap">
              <table class="kore-data-table tasks-table">
                <thead>
                  <tr>
                    <th scope="col" class="tasks-col-check">
                      <span class="kore-visually-hidden">{tt('list.colSelect', '选择')}</span>
                    </th>
                    <th scope="col">{tt('list.colIndex', '索引')}</th>
                    <th scope="col">{tt('list.colType', '类型')}</th>
                    <th scope="col">{tt('list.colSchedule', '时间表达式')}</th>
                    <th scope="col">{tt('list.colCommand', '命令')}</th>
                    <th scope="col">{tt('list.colLast', '最近执行')}</th>
                    <th scope="col">{tt('list.colOps', '操作')}</th>
                  </tr>
                </thead>
                <tbody>
                  <For each={visible()}>
                    {(entry) => {
                      const latest = () => props.latestOf(entry)
                      const risk = () => entryRisk(entry)
                      const abnormal = () => entryAbnormal(entry, latest()?.record ?? null)
                      const verdict = () => runVerdict(latest()?.record ?? null)
                      return (
                        <tr class={{ 'is-abnormal': abnormal(), 'is-disabled': entry.enabled === false }}>
                          <td class="tasks-col-check" data-label={tt('list.colSelect', '选择')}>
                            <input
                              type="checkbox"
                              aria-label={tt('list.selectOne', '选择第 {n} 条任务', { n: String(entry.index) })}
                              checked={props.selected.includes(entry.index)}
                              disabled={props.locked}
                              onChange={(event) => props.onSelect(entry.index, event.currentTarget.checked)}
                            />
                          </td>
                          <td data-label={tt('list.colIndex', '索引')} class="tasks-index">
                            {entry.index}
                          </td>
                          <td data-label={tt('list.colType', '类型')}>
                            <div class="tasks-type-cell">
                              <TypeBadge type={entry.type} />
                              <Show when={typeof entry.enabled === 'boolean'}>
                                <span class={`tasks-status is-${entry.enabled ? 'ok' : 'na'}`}>
                                  <span class="tasks-dot" aria-hidden="true" />
                                  {entry.enabled ? tt('list.enabled', '已启用') : tt('list.disabled', '已停用')}
                                </span>
                              </Show>
                            </div>
                          </td>
                          <td data-label={tt('list.colSchedule', '时间表达式')}>
                            <Show when={humanCron(entry.schedule)}>
                              <div class="tasks-schedule-human">{humanCron(entry.schedule)}</div>
                            </Show>
                            <span class="tasks-mono muted">{entry.schedule}</span>
                          </td>
                          <td data-label={tt('list.colCommand', '命令')} class="tasks-command">
                            <div class="tasks-command-body">
                              <span class="tasks-mono tasks-break">{entry.command}</span>
                              <Show when={entry.comment}>
                                <div class="tasks-comment">
                                  {tt('list.comment', '备注：{c}', { c: entry.comment ?? '' })}
                                </div>
                              </Show>
                            </div>
                          </td>
                          <td data-label={tt('list.colLast', '最近执行')}>
                            <div class="tasks-run-cell">
                              <Show when={risk()}>
                                <button
                                  type="button"
                                  class="tasks-risk"
                                  disabled={props.locked}
                                  title={risk()}
                                  aria-label={tt('list.riskAria', '这条任务会失败：{r}', { r: risk() })}
                                  onClick={props.onFix}
                                >
                                  {props.locked ? tt('list.willFail', '会失败') : tt('list.willFailFix', '会失败 · 修复')}
                                </button>
                              </Show>
                              <Show when={latest()}>
                                {(hit) => (
                                  <>
                                    <span class={`tasks-status is-${verdict().tone}`}>
                                      <span class="tasks-dot" aria-hidden="true" />
                                      {verdict().short}
                                    </span>
                                    <span class="tasks-time" title={String(hit().record.at)}>
                                      {humanTime(hit().record.at)}
                                    </span>
                                    <Show when={hit().scheduled}>
                                      <span class="tasks-tag" title={tt('list.scheduledTag', '来自插件记录的真实定时执行，不是本页手动点出来的')}>
                                        {tt('list.scheduled', '定时')}
                                      </span>
                                    </Show>
                                  </>
                                )}
                              </Show>
                              <Show when={!latest() && !risk()}>
                                <span class="muted">—</span>
                                <Show when={entry.wrapped === false}>
                                  <span class="tasks-tag" title={tt('list.noLogTitle', '该任务没套上执行日志包装（命令过长或取不到插件路径），定时执行不会留下退出码记录')}>
                                    {tt('list.noLog', '无逐任务日志')}
                                  </span>
                                </Show>
                              </Show>
                            </div>
                          </td>
                          <td data-label={tt('list.colOps', '操作')} class="tasks-ops">
                            <Show when={typeof entry.enabled === 'boolean'}>
                              <button type="button" class="btn btn-ghost" disabled={props.locked} onClick={() => props.onToggle(entry)}>
                                {entry.enabled ? tt('list.disable', '停用') : tt('list.enable', '启用')}
                              </button>
                            </Show>
                            <button
                              type="button"
                              class="btn"
                              disabled={props.locked || (!!entry.type && entry.type !== 'shell')}
                              title={entry.type && entry.type !== 'shell' ? tt('list.editHttpTitle', 'http 任务由 url / headers / body 生成，改参数请删除后重建') : undefined}
                              onClick={() => props.onEdit(entry)}
                            >
                              {tt('list.edit', '编辑')}
                            </button>
                            <button type="button" class="btn" disabled={props.locked} onClick={() => props.onRun(entry)}>
                              {latest() && verdict().tone === 'fail' ? tt('list.retry', '重试') : tt('list.run', '立即执行')}
                            </button>
                            <Show when={latest()}>
                              <button type="button" class="btn btn-ghost" onClick={() => props.onLog(entry)}>
                                {tt('list.viewLog', '查看日志')}
                              </button>
                            </Show>
                            <button type="button" class="btn btn-ghost tasks-del" disabled={props.locked} onClick={() => props.onDelete(entry)}>
                              {tt('list.delete', '删除')}
                            </button>
                          </td>
                        </tr>
                      )
                    }}
                  </For>
                </tbody>
              </table>
            </div>
          </Show>
        </Show>
      </div>
    </section>
  )
}
