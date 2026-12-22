// 日志维护抽屉：一键维护、清理预览 → 确认 → 撤销、保留策略表单。
// 全部写操作都展示「先预览、再确认、可撤销」的路径，失败原文保留并给下一步。
import { For, Show, createEffect, createSignal } from 'solid-js'
import { Drawer } from '../../components'
import { fmtInt, fmtSize, tt } from './api'
import type { RetentionGetResult } from './api'
import type { LogsController } from './useLogs'

export default function MaintenanceDrawer(props: { c: LogsController }) {
  const c = props.c
  const [source, setSource] = createSignal('')
  const [age, setAge] = createSignal('0')
  const [size, setSize] = createSignal('0')
  const [files, setFiles] = createSignal('0')
  const [rotate, setRotate] = createSignal('0')

  const applyPolicy = (name: string, data: RetentionGetResult) => {
    const policy = data.policies[name] ?? data.defaults
    setAge(String(policy.max_age_days ?? 0))
    setSize(String(policy.max_size_mb ?? 0))
    setFiles(String(policy.max_files ?? 0))
    setRotate(String(policy.rotate_size_mb ?? 0))
  }

  // 打开保留策略时预填「当前来源」的策略（预设优先，用户只需改要改的那项）。
  createEffect(
    () => c.retention(),
    (data) => {
      if (!data) return
      const chosen = c.selected() || c.sources()[0]?.name || ''
      setSource(chosen)
      applyPolicy(chosen, data)
    },
  )

  const candidates = () => c.cleanPreview()?.result.candidates ?? []

  return (
    <Drawer
      open={c.maintenanceOpen()}
      title={tt('maint.title', '日志维护')}
      size="lg"
      onClose={() => c.setMaintenanceOpen(false)}
    >
      <section class="logs-maint-section" aria-labelledby="logs-maint-auto">
        <h3 class="logs-maint-title" id="logs-maint-auto">
          {tt('maint.autoTitle', '一键维护')}
        </h3>
        <p class="logs-maint-help">
          {tt(
            'maint.autoHelp',
            '按保留策略先切割、再清理全部日志来源；非破坏性，过期文件进回收区可撤销。内核调度器每天自动执行，这里可立即执行一次。',
          )}
        </p>
        <div class="logs-maint-actions">
          <button
            type="button"
            class="btn btn-primary"
            disabled={c.maintainBusy()}
            onClick={() => void c.runMaintain()}
          >
            {c.maintainBusy() ? tt('maint.running', '维护中…') : tt('maint.run', '立即维护')}
          </button>
        </div>
        <Show when={c.maintainResult()}>
          {(result) => (
            <div class="logs-maint-result" role="status">
              <p>
                {tt('maint.resultLine', '切割 {rotated} 个文件 · 清理 {cleaned} 个过期轮转文件', {
                  rotated: fmtInt(result().rotated),
                  cleaned: fmtInt(result().cleaned),
                })}
                {result().quarantine_dir
                  // 重复调用 result() 不会被收窄：用 ?? '' 保住占位符的 string 类型。
                  ? tt('maint.quarantine', ' · 回收区：{dir}', { dir: result().quarantine_dir ?? '' })
                  : ''}
              </p>
              <ul class="logs-maint-list">
                <For each={result().sources}>
                  {(action) => (
                    <li>
                      {action.skipped
                        ? tt('maint.actionSkipped', '{source}：跳过（{reason}）', {
                            source: action.source,
                            reason: action.skipped,
                          })
                        : action.rotated_to
                          ? tt('maint.actionRotated', '{source}：已切割（{by}）', {
                              source: action.source,
                              by:
                                action.rotated_by === 'size'
                                  ? tt('maint.bySize', '按大小')
                                  : tt('maint.byDay', '按天'),
                            })
                          : action.trimmed?.length
                            ? tt('maint.actionTrimmed', '{source}：清理 {count} 个', {
                                source: action.source,
                                count: action.trimmed.length,
                              })
                            : tt('maint.actionNone', '{source}：无需处理', { source: action.source })}
                    </li>
                  )}
                </For>
              </ul>
              <Show when={result().note}>
                <p class="logs-maint-note">{result().note}</p>
              </Show>
            </div>
          )}
        </Show>
      </section>

      <section class="logs-maint-section" aria-labelledby="logs-maint-clean">
        <h3 class="logs-maint-title" id="logs-maint-clean">
          {tt('maint.cleanTitle', '清理旧日志')}
        </h3>
        <p class="logs-maint-help">
          {tt(
            'maint.cleanHelp',
            '只处理旧的轮转日志，正在写入的日志文件不会被清；先预览、确认后文件进回收区，可随时撤销。',
          )}
        </p>
        <div class="logs-maint-actions">
          <button
            type="button"
            class="btn"
            disabled={c.cleanBusy() || !c.selected()}
            onClick={() => void c.previewClean()}
          >
            {c.cleanBusy() ? tt('maint.cleanBusy', '处理中…') : tt('maint.cleanPreview', '预览可清理文件')}
          </button>
          <button
            type="button"
            class="btn btn-ghost"
            disabled={c.restoreBusy() || !c.selected()}
            onClick={() => void c.restore()}
          >
            {c.restoreBusy() ? tt('maint.restoring', '恢复中…') : tt('maint.restore', '撤销上次清理')}
          </button>
          <Show when={!c.selected()}>
            <span class="logs-maint-note">
              {tt('maint.pickSource', '先在左侧选择一个日志来源。')}
            </span>
          </Show>
        </div>

        <Show when={c.cleanPreview()}>
          {(preview) => (
            <div class="logs-maint-result">
              <p class="logs-maint-result-title">
                {tt('maint.previewTitle', '待清理预览 · {source}：{count} 个文件，共 {size}', {
                  source: preview().source,
                  count: candidates().length,
                  size: fmtSize(preview().result.total_bytes),
                })}
              </p>
              <Show
                when={candidates().length > 0}
                fallback={
                  <p class="logs-maint-note">
                    {tt('maint.previewEmpty', '当前没有需要清理的旧日志（未超过保留策略）。')}
                  </p>
                }
              >
                <ul class="logs-maint-list">
                  <For each={candidates().slice(0, 50)}>
                    {(item) => (
                      <li class="mono">
                        {String(item.file ?? '').split('/').pop()} · {fmtSize(item.size_bytes)} ·{' '}
                        {item.reason || tt('maint.overPolicy', '超过保留策略')}
                      </li>
                    )}
                  </For>
                </ul>
                <Show when={candidates().length > 50}>
                  <p class="logs-maint-note">
                    {tt('maint.moreHidden', '……其余 {n} 个未列出', { n: candidates().length - 50 })}
                  </p>
                </Show>
                <div class="logs-maint-actions">
                  <button
                    type="button"
                    class="btn"
                    disabled={c.cleanBusy()}
                    onClick={() => void c.confirmClean()}
                  >
                    {c.cleanBusy()
                      ? tt('maint.cleanBusy', '处理中…')
                      : tt('maint.cleanConfirm', '确认清理 {n} 个', { n: candidates().length })}
                  </button>
                  <button type="button" class="btn btn-ghost" onClick={() => c.dismissClean()}>
                    {tt('maint.cancel', '取消')}
                  </button>
                </div>
              </Show>
              <Show when={preview().result.note}>
                <p class="logs-maint-note">{preview().result.note}</p>
              </Show>
            </div>
          )}
        </Show>
      </section>

      <section class="logs-maint-section" aria-labelledby="logs-maint-retention">
        <h3 class="logs-maint-title" id="logs-maint-retention">
          {tt('maint.retentionTitle', '保留策略')}
        </h3>
        <p class="logs-maint-help">
          {tt('maint.retentionHelp', '超过策略的轮转文件会被清理回收；0 表示不限制。保存后立即生效，无需重启。')}
        </p>
        <div class="logs-maint-actions">
          <button
            type="button"
            class="btn"
            disabled={c.retentionBusy()}
            onClick={() => (c.retentionOpen() ? c.setRetentionOpen(false) : void c.openRetention())}
          >
            {c.retentionOpen()
              ? tt('maint.retentionCollapse', '收起策略表单')
              : c.retentionBusy()
                ? tt('maint.retentionLoading', '读取中…')
                : tt('maint.retentionOpen', '编辑保留策略')}
          </button>
        </div>

        <Show when={c.retentionOpen() && c.retention()}>
          {(data) => (
            <div class="logs-maint-result">
              <div class="logs-ret-row">
                <label class="logs-ret-field">
                  <span>{tt('maint.source', '日志来源')}</span>
                  <select
                    value={source()}
                    onChange={(event) => {
                      const next = event.currentTarget.value
                      setSource(next)
                      applyPolicy(next, data())
                    }}
                  >
                    <For each={c.sources()}>
                      {(item) => <option value={item.name}>{item.name}</option>}
                    </For>
                  </select>
                  <small>{tt('maint.sourceHelp', '策略只对该来源生效')}</small>
                </label>
                <label class="logs-ret-field">
                  <span>{tt('maint.age', '保留天数')}</span>
                  <input
                    type="number"
                    min="0"
                    max="3650"
                    step="1"
                    value={age()}
                    onInput={(event) => setAge(event.currentTarget.value)}
                  />
                  <small>{tt('maint.ageHelp', '0=不限制；默认 30 天')}</small>
                </label>
                <label class="logs-ret-field">
                  <span>{tt('maint.size', '体积上限（MB）')}</span>
                  <input
                    type="number"
                    min="0"
                    max="1048576"
                    step="1"
                    value={size()}
                    onInput={(event) => setSize(event.currentTarget.value)}
                  />
                  <small>{tt('maint.sizeHelp', '0=不限制；默认 1024 MB')}</small>
                </label>
                <label class="logs-ret-field">
                  <span>{tt('maint.files', '保留份数')}</span>
                  <input
                    type="number"
                    min="0"
                    max="10000"
                    step="1"
                    value={files()}
                    onInput={(event) => setFiles(event.currentTarget.value)}
                  />
                  <small>{tt('maint.filesHelp', '0=不限制；默认 30 份')}</small>
                </label>
                <label class="logs-ret-field">
                  <span>{tt('maint.rotate', '切割阈值（MB）')}</span>
                  <input
                    type="number"
                    min="0"
                    max="1048576"
                    step="1"
                    value={rotate()}
                    onInput={(event) => setRotate(event.currentTarget.value)}
                  />
                  <small>{tt('maint.rotateHelp', '超过即切一份；默认 100 MB，0=用默认')}</small>
                </label>
              </div>
              <div class="logs-maint-actions">
                <button
                  type="button"
                  class="btn btn-primary"
                  disabled={c.retentionBusy() || !source()}
                  onClick={() =>
                    void c.saveRetention({
                      source: source(),
                      max_age_days: age(),
                      max_size_mb: size(),
                      max_files: files(),
                      rotate_size_mb: rotate(),
                    })
                  }
                >
                  {c.retentionBusy() ? tt('maint.saving', '保存中…') : tt('maint.save', '保存并生效')}
                </button>
                <button type="button" class="btn btn-ghost" onClick={() => c.setRetentionOpen(false)}>
                  {tt('maint.collapse', '收起')}
                </button>
              </div>
              <Show when={data().note}>
                <p class="logs-maint-note">{data().note}</p>
              </Show>
            </div>
          )}
        </Show>
      </section>
    </Drawer>
  )
}
