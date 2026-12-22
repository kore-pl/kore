// 此 key 对应旧模块 web/macros.js。
// 操作宏：把用户跨视图的一组常用操作（如建站点 → 绑 SSL）录成宏，命名保存，一键回放。
// - 录制只拦截主壳视图层的 invoke 请求（recorder.ts），回放复用共享 invoke 契约；
// - 持久化在 localStorage（kore.macros.v1），零后端、零 state 目录写入；
// - G-30：含口令 / 密钥的步骤脱敏落盘，回放时明确跳过而不是发占位符。
import { For, Show, createMemo, createSignal, onSettled } from 'solid-js'
import type { JSX } from '@solidjs/web'
import { invoke, toApiError } from '../../api/client'
import { ConfirmDialog, EmptyState } from '../../components'
import { t } from '../../i18n'
import { beginRecord, currentRecord, discardRecord, isRecording, recordCount, stopRecord } from './recorder'
import {
  HISTORY_MAX,
  loadMacroData,
  saveMacroData,
  stepLabel,
  stamp,
  uid,
} from './storage'
import type { Macro, MacroData, MacroHistory, MacroStep } from './storage'
import './macros.css'

/** 本视图取词：key 用 macros. 前缀；缺项回退中文，绝不显示 key 名。 */
function tt(key: string, fallback: string, params?: Record<string, string | number>): string {
  return t(`macros.${key}`, params, fallback)
}

function errText(err: unknown): string {
  const api = toApiError(err)
  return api.code && !api.message.startsWith(api.code) ? `${api.code}：${api.message}` : api.message
}

type WorkMode = { kind: 'list' } | { kind: 'detail'; macroId: string } | { kind: 'edit'; macroId: string }

interface Status {
  text: string
  tone: 'ok' | 'fail' | 'info'
}

interface PlaybackResult {
  index: number
  label: string
  kind: 'ok' | 'fail' | 'skip'
  detail: string
}

interface Playback {
  macroId: string
  running: boolean
  done: number
  results: PlaybackResult[]
}

/** 步骤清单（详情只读 / 编辑可调顺序与移除）。 */
function StepList(props: {
  steps: MacroStep[]
  editable: boolean
  onMove?: (index: number, delta: number) => void
  onRemove?: (index: number) => void
}): JSX.Element {
  return (
    <Show
      when={props.steps.length > 0}
      fallback={<p class="macros-empty-line">{tt('steps.empty', '这个宏还没有步骤。')}</p>}
    >
      <div class="macros-steps">
        <For each={props.steps}>
          {(step, index) => (
            <div class="macros-step">
              <span class="macros-step-no">{index() + 1}.</span>
              <span class="macros-step-name">{stepLabel(step)}</span>
              <Show when={step.redacted}>
                <span class="macros-step-red">{tt('steps.redacted', '含敏感参数 · 回放时跳过')}</span>
              </Show>
              <Show when={props.editable}>
                <span class="macros-step-ops">
                  <button type="button" class="btn btn-ghost" onClick={() => props.onMove?.(index(), -1)}>
                    {tt('steps.up', '上移')}
                  </button>
                  <button type="button" class="btn btn-ghost" onClick={() => props.onMove?.(index(), 1)}>
                    {tt('steps.down', '下移')}
                  </button>
                  <button type="button" class="btn btn-ghost macros-danger" onClick={() => props.onRemove?.(index())}>
                    {tt('steps.remove', '移除')}
                  </button>
                </span>
              </Show>
            </div>
          )}
        </For>
      </div>
    </Show>
  )
}

/** 单步失败策略选择。 */
function OnFailPicker(props: { macro: Macro; onChange: (value: 'stop' | 'continue') => void }): JSX.Element {
  return (
    <fieldset class="macros-fieldset">
      <legend class="macros-legend">{tt('onFail.label', '单步失败时')}</legend>
      <label class="macros-radio">
        <input
          type="radio"
          name={`onfail-${props.macro.id}`}
          checked={props.macro.onFail === 'stop'}
          onChange={() => props.onChange('stop')}
        />
        <span>{tt('onFail.stop', '停止后续步骤')}</span>
      </label>
      <label class="macros-radio">
        <input
          type="radio"
          name={`onfail-${props.macro.id}`}
          checked={props.macro.onFail === 'continue'}
          onChange={() => props.onChange('continue')}
        />
        <span>{tt('onFail.continue', '继续执行后续步骤')}</span>
      </label>
    </fieldset>
  )
}

/** 历史记录列表（全局最近 8 条或单个宏最近 8 条）。 */
function HistoryBlock(props: { rows: MacroHistory[]; title?: string }): JSX.Element {
  return (
    <Show when={props.rows.length > 0}>
      <div class="macros-history">
        <div class="macros-meta">{props.title ?? tt('history.title', '最近执行历史')}</div>
        <For each={props.rows.slice(0, 8)}>
          {(row) => (
            <div class="macros-history-item">
              {stamp(row.at)} · {row.macroName} · {row.success ? tt('history.ok', '成功') : tt('history.fail', '失败')}{' '}
              {row.ok}/{row.total}
              {row.aborted ? tt('history.aborted', '（中途停止）') : ''}
            </div>
          )}
        </For>
      </div>
    </Show>
  )
}

export default function MacrosView(): JSX.Element {
  const [data, setData] = createSignal<MacroData>(loadMacroData())
  const [mode, setMode] = createSignal<WorkMode>({ kind: 'list' })
  const [nameDraft, setNameDraft] = createSignal('')
  const [renameDraft, setRenameDraft] = createSignal('')
  const [status, setStatus] = createSignal<Status | null>(null)
  const [playback, setPlayback] = createSignal<Playback | null>(null)
  const [pendingDelete, setPendingDelete] = createSignal<Macro | null>(null)

  let alive = true

  onSettled(() => () => {
    alive = false
  })

  const macroById = (id: string): Macro | undefined => data().macros.find((macro) => macro.id === id)
  const detailMacro = createMemo(() => {
    const m = mode()
    return m.kind === 'detail' ? (macroById(m.macroId) ?? null) : null
  })
  const editMacro = createMemo(() => {
    const m = mode()
    return m.kind === 'edit' ? (macroById(m.macroId) ?? null) : null
  })

  /** 复制一层后修改并落盘：返回是否写入成功；失败时如实提示，不假装成功。 */
  function update(mutator: (draft: MacroData) => void): boolean {
    const current = data()
    const draft: MacroData = {
      version: 1,
      macros: current.macros.map((macro) => ({
        ...macro,
        steps: macro.steps.map((step) => ({ ...step })),
        lastRun: macro.lastRun ? { ...macro.lastRun } : null,
      })),
      history: current.history.slice(),
    }
    mutator(draft)
    setData(draft)
    const saved = saveMacroData(draft)
    if (!saved) {
      setStatus({ text: tt('storage.failed', '保存失败：浏览器存储不可用，请检查是否开启了隐私模式。'), tone: 'fail' })
    }
    return saved
  }

  function editMacroById(id: string, fn: (macro: Macro) => void): boolean {
    return update((draft) => {
      const macro = draft.macros.find((item) => item.id === id)
      if (macro) fn(macro)
    })
  }

  function showList(): void {
    setMode({ kind: 'list' })
  }

  function showDetail(id: string): void {
    setPlayback(null)
    setMode({ kind: 'detail', macroId: id })
  }

  function showEdit(macro: Macro): void {
    setRenameDraft(macro.name)
    setMode({ kind: 'edit', macroId: macro.id })
  }

  function begin(): void {
    beginRecord()
    setStatus({
      text: tt('record.started', '录制已开始。去其他页面正常操作，完成后回到这里点「停止并保存」。'),
      tone: 'ok',
    })
  }

  function saveRecording(): void {
    const name = nameDraft().trim()
    if (!name) {
      setStatus({ text: tt('record.needName', '请先给宏起个名字再保存。'), tone: 'fail' })
      return
    }
    const steps = stopRecord()
    if (steps.length === 0) {
      setStatus({ text: tt('record.noSteps', '没有捕获到任何操作，请先在别的页面做一些操作再回来。'), tone: 'fail' })
      showList()
      return
    }
    const now = new Date().toISOString()
    const saved = update((draft) => {
      draft.macros.unshift({
        id: uid('m'),
        name,
        createdAt: now,
        updatedAt: now,
        onFail: 'stop',
        steps,
        lastRun: null,
      })
    })
    setNameDraft('')
    if (saved) setStatus({ text: tt('record.saved', '已保存宏「{name}」，共 {n} 步。', { name, n: steps.length }), tone: 'ok' })
    showList()
  }

  function discard(): void {
    discardRecord()
    setStatus({ text: tt('record.discarded', '已放弃本次录制。'), tone: 'info' })
    showList()
  }

  function removeMacro(macro: Macro): void {
    const saved = update((draft) => {
      draft.macros = draft.macros.filter((item) => item.id !== macro.id)
    })
    const current = mode()
    if ((current.kind === 'detail' || current.kind === 'edit') && current.macroId === macro.id) showList()
    if (saved) setStatus({ text: tt('delete.done', '已删除宏「{name}」。', { name: macro.name }), tone: 'ok' })
  }

  function rename(macro: Macro): void {
    const name = renameDraft().trim()
    if (!name) {
      setStatus({ text: tt('edit.nameEmpty', '名称不能为空。'), tone: 'fail' })
      return
    }
    const saved = editMacroById(macro.id, (item) => {
      item.name = name
      item.updatedAt = new Date().toISOString()
    })
    if (saved) setStatus({ text: tt('edit.renamed', '已重命名为「{name}」。', { name }), tone: 'ok' })
  }

  function moveStep(id: string, index: number, delta: number): void {
    editMacroById(id, (macro) => {
      const target = index + delta
      if (target < 0 || target >= macro.steps.length) return
      const tmp = macro.steps[index]
      macro.steps[index] = macro.steps[target]
      macro.steps[target] = tmp
      macro.updatedAt = new Date().toISOString()
    })
  }

  function removeStep(id: string, index: number): void {
    editMacroById(id, (macro) => {
      macro.steps.splice(index, 1)
      macro.updatedAt = new Date().toISOString()
    })
  }

  function setOnFail(id: string, value: 'stop' | 'continue'): void {
    editMacroById(id, (macro) => {
      macro.onFail = value
      macro.updatedAt = new Date().toISOString()
    })
  }

  async function execute(macro: Macro): Promise<void> {
    if (playback()?.running) return
    if (isRecording()) {
      setStatus({ text: tt('run.recording', '录制中不能回放：先停止录制。'), tone: 'fail' })
      return
    }
    const total = macro.steps.length
    const results: PlaybackResult[] = []
    let ok = 0
    let fail = 0
    let aborted = false
    setPlayback({ macroId: macro.id, running: true, done: 0, results: [] })

    for (let i = 0; i < total; i++) {
      if (!alive) {
        aborted = true
        break
      }
      const step = macro.steps[i]
      if (step.redacted) {
        // G-30：含敏感参数的步骤绝不自动回放（占位符不是真值），明确跳过。
        results.push({
          index: i,
          label: stepLabel(step),
          kind: 'skip',
          detail: tt('run.skipped', '此步骤含口令 / 密钥，已脱敏不记录，请到原页面手动执行。'),
        })
        setPlayback((prev) => (prev ? { ...prev, done: i + 1, results: [...results] } : prev))
        continue
      }
      setStatus({
        text: tt('run.doing', '正在执行第 {i}/{n} 步：{label}', { i: i + 1, n: total, label: stepLabel(step) }),
        tone: 'info',
      })
      try {
        await invoke(step.plugin, step.method, step.params)
        ok++
        results.push({ index: i, label: stepLabel(step), kind: 'ok', detail: '' })
      } catch (err) {
        fail++
        results.push({ index: i, label: stepLabel(step), kind: 'fail', detail: errText(err) })
        if (macro.onFail === 'stop') aborted = true
      }
      if (!alive) {
        aborted = true
        break
      }
      setPlayback((prev) => (prev ? { ...prev, done: i + 1, results: [...results] } : prev))
      if (aborted) break
    }

    if (!alive) return
    const success = fail === 0 && !aborted
    const now = new Date().toISOString()
    setStatus({
      text: tt('run.finished', '回放结束：成功 {ok} 步 / 失败 {fail} 步{aborted}。', {
        ok,
        fail,
        aborted: aborted ? tt('run.aborted', '（中途停止）') : '',
      }),
      tone: success ? 'ok' : 'fail',
    })
    update((draft) => {
      const target = draft.macros.find((item) => item.id === macro.id)
      if (target) target.lastRun = { at: now, success, total, ok, fail }
      draft.history.unshift({
        id: uid('h'),
        macroId: macro.id,
        macroName: macro.name,
        at: now,
        success,
        total,
        ok,
        fail,
        aborted,
        results: results.map((item) => ({
          plugin: macro.steps[item.index]?.plugin ?? '',
          method: macro.steps[item.index]?.method ?? '',
          ok: item.kind === 'ok',
          skipped: item.kind === 'skip',
          error: item.detail,
        })),
      })
      if (draft.history.length > HISTORY_MAX) draft.history.length = HISTORY_MAX
    })
    setPlayback((prev) => (prev ? { ...prev, running: false } : prev))
  }

  const session = () => currentRecord()
  const busyPlayback = () => playback()?.running === true
  const badgeOf = (macro: Macro): { cls: string; text: string } => {
    if (!macro.lastRun) return { cls: 'is-none', text: tt('badge.never', '未执行') }
    return macro.lastRun.success
      ? { cls: 'is-ok', text: tt('badge.ok', '上次成功') }
      : { cls: 'is-fail', text: tt('badge.fail', '上次失败') }
  }

  return (
    <section class="macros-view">
      <header class="macros-head">
        <div class="macros-head-text">
          <h1 class="macros-title">{tt('title', '操作宏')}</h1>
          <p class="macros-sub">
            {tt(
              'subtitle',
              '把常用的一串操作录下来，命名保存，以后一键回放。点「开始录制」后像平时一样去建站点、绑证书，操作会被自动记下来。',
            )}
          </p>
        </div>
        <span class="macros-total">{tt('total', '{n} 个宏', { n: data().macros.length })}</span>
      </header>

      <div class={{ 'macros-record': true, 'is-on': !!session() }}>
        <Show
          when={session()}
          fallback={
            <>
              <span class="macros-rec-text">{tt('record.prompt', '录一串新操作：')}</span>
              <button type="button" class="btn btn-primary" data-action="macros-record" onClick={begin}>
                {tt('record.start', '开始录制')}
              </button>
            </>
          }
        >
          <span class="macros-rec-dot" aria-hidden="true" />
          <span class="macros-rec-text">
            {tt(
              'record.active',
              '正在录制（已捕获 {n} 步）。现在切到其他页面正常操作；含口令 / 密钥的步骤会自动跳过不记录。',
              { n: recordCount() },
            )}
          </span>
          <input
            class="field-input macros-name-input"
            type="text"
            value={nameDraft()}
            placeholder={tt('record.namePlaceholder', '给这串操作起个名字，如：建站并绑证书')}
            aria-label={tt('record.nameAria', '宏名称')}
            onInput={(event) => setNameDraft(event.currentTarget.value)}
          />
          <button type="button" class="btn btn-primary" onClick={saveRecording}>
            {tt('record.stopSave', '停止并保存')}
          </button>
          <button type="button" class="btn btn-ghost" onClick={discard}>
            {tt('record.discard', '放弃')}
          </button>
        </Show>
      </div>

      <Show when={status()}>
        {(current) => (
          <div class={`macros-status is-${current().tone}`} role="status">
            {current().text}
          </div>
        )}
      </Show>

      <Show when={mode().kind === 'list'}>
        <Show
          when={data().macros.length > 0}
          fallback={
            <EmptyState
              title={tt('empty.title', '还没有操作宏')}
              description={tt(
                'empty.desc',
                '点「开始录制」，然后像平时一样去建站点、绑证书……操作会被自动记下来，回来命名保存，下次一键回放。',
              )}
              actionText={tt('empty.action', '录第一条宏')}
              onAction={begin}
            />
          }
        >
          <div class="macros-list">
            <For each={data().macros}>
              {(macro) => {
                const badge = badgeOf(macro)
                return (
                  <article class="macros-card">
                    <div class="macros-card-head">
                      <h2 class="macros-name">{macro.name}</h2>
                      <span class="macros-meta">
                        {tt('card.meta', '{n} 步 · 最近执行 {at}', { n: macro.steps.length, at: stamp(macro.lastRun?.at) })}
                      </span>
                      <span class={`macros-badge ${badge.cls}`}>{badge.text}</span>
                    </div>
                    <div class="macros-actions">
                      <button type="button" class="btn btn-primary" data-action="macros-run" onClick={() => showDetail(macro.id)}>
                        {tt('card.run', '执行')}
                      </button>
                      <button type="button" class="btn" data-action="macros-edit" onClick={() => showEdit(macro)}>
                        {tt('card.edit', '编辑')}
                      </button>
                      <button
                        type="button"
                        class="btn btn-ghost macros-danger"
                        data-action="macros-delete"
                        onClick={() => setPendingDelete(macro)}
                      >
                        {tt('card.delete', '删除')}
                      </button>
                    </div>
                  </article>
                )
              }}
            </For>
            <HistoryBlock rows={data().history} />
          </div>
        </Show>
      </Show>

      <Show when={mode().kind === 'detail'}>
        <Show when={detailMacro()}>
          {(macro) => (
            <article class="macros-card macros-work-card">
              <div class="macros-card-head">
                <h2 class="macros-name">{macro().name}</h2>
                <span class="macros-meta">{tt('detail.steps', '{n} 步', { n: macro().steps.length })}</span>
                <button type="button" class="btn btn-ghost" onClick={showList}>
                  {tt('detail.back', '返回列表')}
                </button>
              </div>
              <p class="macros-meta">{tt('detail.order', '将按以下顺序执行：')}</p>
              <StepList steps={macro().steps} editable={false} />
              <OnFailPicker macro={macro()} onChange={(value) => setOnFail(macro().id, value)} />
              <div class="macros-actions">
                <button
                  type="button"
                  class="btn btn-primary"
                  data-action="macros-execute"
                  disabled={isRecording() || busyPlayback() || macro().steps.length === 0}
                  onClick={() => void execute(macro())}
                >
                  {busyPlayback() ? tt('detail.running', '回放中…') : tt('detail.execute', '一键回放')}
                </button>
                <Show when={isRecording()}>
                  <span class="macros-hint">{tt('run.recording', '录制中不能回放：先停止录制。')}</span>
                </Show>
              </div>
              <Show when={playback()?.macroId === macro().id}>
                <div
                  class="macros-progress"
                  role="progressbar"
                  aria-label={tt('detail.progress', '回放进度')}
                  aria-valuemin={0}
                  aria-valuemax={macro().steps.length}
                  aria-valuenow={playback()?.done ?? 0}
                >
                  <div
                    class="macros-progress-fill"
                    style={{ width: `${macro().steps.length ? ((playback()?.done ?? 0) / macro().steps.length) * 100 : 0}%` }}
                  />
                </div>
                <div class="macros-results">
                  <For each={playback()?.results ?? []}>
                    {(item) => (
                      <div class={`macros-result is-${item.kind}`}>
                        <span class={`macros-badge ${item.kind === 'ok' ? 'is-ok' : item.kind === 'skip' ? 'is-none' : 'is-fail'}`}>
                          {item.kind === 'ok' ? tt('result.ok', '成功') : item.kind === 'skip' ? tt('result.skip', '跳过') : tt('result.fail', '失败')}
                        </span>
                        <div class="macros-result-body">
                          <div>
                            {item.index + 1}. {item.label}
                          </div>
                          <Show when={item.detail}>
                            <div class="macros-meta">{item.detail}</div>
                          </Show>
                        </div>
                      </div>
                    )}
                  </For>
                </div>
              </Show>
              <HistoryBlock
                rows={data().history.filter((row) => row.macroId === macro().id)}
                title={tt('detail.history', '这个宏的执行历史')}
              />
            </article>
          )}
        </Show>
      </Show>

      <Show when={mode().kind === 'edit'}>
        <Show when={editMacro()}>
          {(macro) => (
            <article class="macros-card macros-work-card">
              <div class="macros-card-head">
                <h2 class="macros-name">{tt('edit.title', '编辑宏')}</h2>
                <button type="button" class="btn btn-ghost" onClick={showList}>
                  {tt('edit.cancel', '取消')}
                </button>
              </div>
              <div class="macros-field">
                <label class="macros-label" for="macros-rename">
                  {tt('edit.name', '名称')}
                </label>
                <input
                  id="macros-rename"
                  class="field-input"
                  type="text"
                  value={renameDraft()}
                  onInput={(event) => setRenameDraft(event.currentTarget.value)}
                />
                <button type="button" class="btn" onClick={() => rename(macro())}>
                  {tt('edit.saveName', '保存名称')}
                </button>
              </div>
              <p class="macros-meta">{tt('edit.reorder', '调整步骤顺序或移除步骤：')}</p>
              <StepList
                steps={macro().steps}
                editable
                onMove={(index, delta) => moveStep(macro().id, index, delta)}
                onRemove={(index) => removeStep(macro().id, index)}
              />
              <OnFailPicker macro={macro()} onChange={(value) => setOnFail(macro().id, value)} />
              <div class="macros-actions">
                <button type="button" class="btn btn-primary" onClick={showList}>
                  {tt('edit.done', '完成')}
                </button>
              </div>
            </article>
          )}
        </Show>
      </Show>

      <ConfirmDialog
        open={pendingDelete() !== null}
        title={tt('delete.title', '删除操作宏')}
        message={tt('delete.message', '确定删除宏「{name}」？删除后无法恢复。', { name: pendingDelete()?.name ?? '' })}
        confirmText={tt('delete.confirm', '确认删除')}
        tone="danger"
        onConfirm={() => {
          const macro = pendingDelete()
          setPendingDelete(null)
          if (macro) removeMacro(macro)
        }}
        onCancel={() => setPendingDelete(null)}
      />
    </section>
  )
}
