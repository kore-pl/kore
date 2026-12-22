// 此 key 对应旧模块 web/snapshot.js。
// 配置快照（时光机）：列出 / 创建 / 对比差异 / 回滚 / 删除本机配置快照。
// 与 backup 插件区分：快照只记「插件版本、启停态、关键路径」的配置元数据，不打包任何用户数据。
// 危险操作（回滚 / 删除）统一走共享 ConfirmDialog，不用 window.confirm。
import { For, Show, createMemo, createSignal, onSettled } from 'solid-js'
import { ConfirmDialog, EmptyState, ErrorState, Loading, useToast } from '../../components'
import { toApiError, type ApiError } from '../../api/client'
import { formatTime } from '../../utils/format'
import {
  createSnapshot,
  deleteSnapshot,
  diffSnapshot,
  listSnapshots,
  rollbackSnapshot,
  type Snapshot,
  type SnapshotDiffItem,
  type SnapshotRollFail,
} from './api'
import './snapshot.css'

const MAX_NAME = 60 // handlers_snapshots.go: 名称按 rune 计最多 60 字
const EMPTY_NAME = '未命名快照'

const KIND_LABEL: Record<string, string> = {
  added: '新增插件',
  removed: '插件已移除',
  version: '版本变化',
  enabled: '启停变化',
}

interface RollResult {
  applied: number
  failed: SnapshotRollFail[]
}

type ConfirmKind = 'rollback' | 'delete'

interface ConfirmTarget {
  kind: ConfirmKind
  snap: Snapshot
}

/** 差异值展示：不存在标「无」；版本加 v 前缀；启停态已是中文原值。 */
function showDiffValue(item: SnapshotDiffItem, field: 'from' | 'to'): string {
  const exists = field === 'from' ? item.from_exists : item.to_exists
  if (!exists) return '无'
  const value = item[field]
  if (value === undefined || value === null || value === '') return '无'
  return item.kind === 'version' ? `v${value}` : String(value)
}

function kindLabel(kind: string): string {
  return KIND_LABEL[kind] ?? (kind || '未知变化')
}

/** 错误一律走 ApiError：保留 code / status / hint，不吞成「未知错误」。 */
function describeError(err: unknown): string {
  const api = toApiError(err)
  if (api.status === 401 || api.status === 403) {
    return `${api.message}（配置快照的写操作需要管理员权限）`
  }
  return api.hint ? `${api.message}（${api.hint}）` : api.message
}

export default function SnapshotView() {
  const toast = useToast()

  const [snapshots, setSnapshots] = createSignal<Snapshot[]>([])
  const [loading, setLoading] = createSignal(true)
  const [loadError, setLoadError] = createSignal<ApiError | null>(null)

  const [name, setName] = createSignal('')
  const [creating, setCreating] = createSignal(false)
  const [createError, setCreateError] = createSignal('')
  let nameInput: HTMLInputElement | undefined

  const [diffFor, setDiffFor] = createSignal<Snapshot | null>(null)
  const [diffLoading, setDiffLoading] = createSignal(false)
  const [diffError, setDiffError] = createSignal<ApiError | null>(null)
  const [changes, setChanges] = createSignal<SnapshotDiffItem[]>([])

  const [confirm, setConfirm] = createSignal<ConfirmTarget | null>(null)
  const [confirmBusy, setConfirmBusy] = createSignal(false)
  const [confirmError, setConfirmError] = createSignal('')
  const [rollResult, setRollResult] = createSignal<RollResult | null>(null)

  let disposed = false
  let listSeq = 0
  let listController: AbortController | undefined
  let diffController: AbortController | undefined

  const latestAt = createMemo(() => {
    const first = snapshots()[0]
    return first ? formatTime(first.created_at, { dateOnly: true }) : '—'
  })
  const totalPlugins = createMemo(() =>
    snapshots().reduce((sum, snap) => sum + (snap.plugins?.length ?? 0), 0),
  )

  // ---------- 列表 ----------
  async function loadList() {
    const mySeq = ++listSeq
    listController?.abort()
    const controller = new AbortController()
    listController = controller
    setLoading(true)
    setLoadError(null)
    try {
      const body = await listSnapshots(controller.signal)
      if (disposed || mySeq !== listSeq) return
      setSnapshots(Array.isArray(body.snapshots) ? body.snapshots : [])
    } catch (err) {
      if (disposed || mySeq !== listSeq) return
      const apiError = toApiError(err)
      if (apiError.code === 'E_ABORTED') return
      setLoadError(apiError)
    } finally {
      if (!disposed && mySeq === listSeq) setLoading(false)
    }
  }

  // ---------- 创建 ----------
  async function submitCreate(event?: SubmitEvent) {
    event?.preventDefault()
    if (creating()) return
    const trimmed = name().trim()
    if (!trimmed) {
      setCreateError('请先填快照名称，例如「装 WordPress 前」')
      nameInput?.focus()
      return
    }
    if ([...trimmed].length > MAX_NAME) {
      setCreateError(`名称过长（最多 ${MAX_NAME} 字）`)
      return
    }
    setCreating(true)
    setCreateError('')
    try {
      const snap = await createSnapshot(trimmed)
      if (disposed) return
      setName('')
      toast.success(`已创建快照「${snap.name || EMPTY_NAME}」，记录 ${snap.plugins?.length ?? 0} 个插件`)
      await loadList()
    } catch (err) {
      if (disposed) return
      setCreateError(`创建失败：${describeError(err)}`)
    } finally {
      if (!disposed) setCreating(false)
    }
  }

  // ---------- 差异 ----------
  async function openDiff(snap: Snapshot) {
    diffController?.abort()
    const controller = new AbortController()
    diffController = controller
    setDiffFor(snap)
    setDiffLoading(true)
    setDiffError(null)
    setChanges([])
    try {
      const body = await diffSnapshot(snap.id, controller.signal)
      if (disposed || controller.signal.aborted || diffFor()?.id !== snap.id) return
      setChanges(Array.isArray(body.changes) ? body.changes : [])
    } catch (err) {
      if (disposed || controller.signal.aborted || diffFor()?.id !== snap.id) return
      const apiError = toApiError(err)
      if (apiError.code === 'E_ABORTED') return
      setDiffError(apiError)
    } finally {
      if (!disposed && diffFor()?.id === snap.id) setDiffLoading(false)
    }
  }

  function closeDiff() {
    diffController?.abort()
    setDiffFor(null)
    setChanges([])
    setDiffError(null)
    setDiffLoading(false)
  }

  // ---------- 二次确认动作 ----------
  function askRollback(snap: Snapshot) {
    setConfirmError('')
    setRollResult(null)
    setConfirm({ kind: 'rollback', snap })
  }

  function askDelete(snap: Snapshot) {
    setConfirmError('')
    setConfirm({ kind: 'delete', snap })
  }

  async function runConfirm() {
    const target = confirm()
    if (!target || confirmBusy()) return
    setConfirmBusy(true)
    setConfirmError('')
    try {
      if (target.kind === 'rollback') {
        const body = await rollbackSnapshot(target.snap.id)
        if (disposed) return
        const applied = Array.isArray(body.applied) ? body.applied.length : 0
        const failed = Array.isArray(body.failed) ? body.failed : []
        setRollResult({ applied, failed })
        setConfirm(null)
        toast.success(`回滚完成：改动 ${applied} 项${failed.length ? `，跳过 / 失败 ${failed.length} 项` : ''}`)
        if (diffFor()?.id === target.snap.id) await openDiff(target.snap)
      } else {
        await deleteSnapshot(target.snap.id)
        if (disposed) return
        setSnapshots((list) => list.filter((item) => item.id !== target.snap.id))
        if (diffFor()?.id === target.snap.id) closeDiff()
        setConfirm(null)
        toast.success('快照已删除')
      }
    } catch (err) {
      if (disposed) return
      setConfirmError(`${target.kind === 'rollback' ? '回滚失败' : '删除失败'}：${describeError(err)}`)
    } finally {
      if (!disposed) setConfirmBusy(false)
    }
  }

  onSettled(() => {
    void loadList()
    return () => {
      disposed = true
      listController?.abort()
      diffController?.abort()
    }
  })

  return (
    <div class="snap-view">
      <header class="snap-hero">
        <div class="snap-hero-copy">
          <p class="snap-eyebrow">配置治理 · 快照</p>
          <h1 class="snap-title">配置快照</h1>
          <p class="snap-lede">
            给当前系统配置拍一张「照片」：装了哪些插件、什么版本、启停态与关键路径。改坏了可以对比差异、一键回到拍照时的启停状态。
          </p>
        </div>
        <dl class="snap-pulse" aria-label="快照概览">
          <div class="snap-pulse-item">
            <dt>快照</dt>
            <dd>{snapshots().length}</dd>
          </div>
          <div class="snap-pulse-item">
            <dt>最近一次</dt>
            <dd>{latestAt()}</dd>
          </div>
          <div class="snap-pulse-item">
            <dt>记录插件</dt>
            <dd>{totalPlugins()}</dd>
          </div>
        </dl>
      </header>

      <aside class="snap-note" aria-label="说明">
        <p class="snap-note-title">和「备份」不一样</p>
        <p class="snap-note-text">
          备份（文件 → 备份）打包的是网站文件与数据库；快照只记配置，不备份数据、不替换插件包。快照保存在 Kore 自己的状态目录里，不往安装目录外写任何东西。
        </p>
      </aside>

      <section class="panel snap-card" aria-labelledby="snap-create-title">
        <div class="panel-head">
          <span class="panel-title" id="snap-create-title">
            创建快照
          </span>
          <span class="panel-meta">给当前配置留一颗后悔药</span>
        </div>
        <form class="snap-create" onSubmit={(event) => void submitCreate(event)}>
          <label class="snap-sr-only" for="snap-name">
            快照名称
          </label>
          <input
            id="snap-name"
            ref={(el) => (nameInput = el)}
            class="field-input snap-name-input"
            type="text"
            maxlength={MAX_NAME}
            placeholder="例如：装 WordPress 前"
            value={name()}
            onInput={(event) => setName(event.currentTarget.value)}
          />
          <button type="submit" class="btn btn-primary snap-create-btn" disabled={creating()}>
            {creating() ? '正在创建…' : '创建快照'}
          </button>
        </form>
        <Show when={createError()}>
          <p class="snap-inline is-err" role="alert">
            {createError()}
          </p>
        </Show>
      </section>

      <section class="panel snap-card" aria-labelledby="snap-list-title">
        <div class="panel-head">
          <span class="panel-title" id="snap-list-title">
            快照列表
          </span>
          <span class="panel-meta">最新的排在最前</span>
          <button type="button" class="btn btn-ghost" disabled={loading()} onClick={() => void loadList()}>
            刷新
          </button>
        </div>
        <div class="snap-list-body">
          <Show
            when={!loadError()}
            fallback={
              <ErrorState
                compact
                title="快照列表读取失败"
                message={loadError()?.message}
                hint="请确认服务正在运行、当前账号有查看配置的权限，然后重试。"
                code={loadError()?.code}
                onRetry={() => void loadList()}
              />
            }
          >
            <Show when={!loading() || snapshots().length > 0} fallback={<Loading label="正在读取快照列表" />}>
              <Show
                when={snapshots().length > 0}
                fallback={
                  <EmptyState
                    compact
                    title="还没有配置快照"
                    description="上面输入一个名字（例如「装 WordPress 前」），点「创建快照」即可给当前配置留一颗后悔药。"
                    actionText="去填名称"
                    onAction={() => nameInput?.focus()}
                  />
                }
              >
                <ul class="snap-list">
                  <For each={snapshots()}>
                    {(snap) => (
                      <li class="snap-row">
                        <div class="snap-row-main">
                          <p class="snap-row-name">{snap.name || EMPTY_NAME}</p>
                          <p class="snap-row-meta">
                            <span>{formatTime(snap.created_at)}</span>
                            <span aria-hidden="true">·</span>
                            <span>{snap.plugins?.length ?? 0} 个插件</span>
                            <span aria-hidden="true">·</span>
                            <code class="snap-id">{snap.id}</code>
                          </p>
                        </div>
                        <div class="snap-ops">
                          <button type="button" class="btn" onClick={() => void openDiff(snap)}>
                            对比差异
                          </button>
                          <button type="button" class="btn" onClick={() => askRollback(snap)}>
                            回滚到此快照
                          </button>
                          <button type="button" class="btn kore-btn-danger" onClick={() => askDelete(snap)}>
                            删除
                          </button>
                        </div>
                      </li>
                    )}
                  </For>
                </ul>
              </Show>
            </Show>
          </Show>
        </div>
      </section>

      <Show when={diffFor()}>
        {(snap) => (
          <section class="panel snap-card" aria-labelledby="snap-diff-title">
            <div class="panel-head">
              <span class="panel-title" id="snap-diff-title">
                「{snap().name || EMPTY_NAME}」与当前配置的差异
              </span>
              <button type="button" class="btn btn-ghost" onClick={closeDiff}>
                收起
              </button>
            </div>
            <div class="snap-diff-body">
              <p class="snap-help">
                下面是「快照时的配置 → 现在配置」。回滚会把启停态改回快照时的值；版本变化不会自动降级 / 升级，请到软件商店处理。
              </p>
              <Show
                when={!diffError()}
                fallback={
                  <ErrorState
                    compact
                    title="差异读取失败"
                    message={diffError()?.message}
                    hint="请确认该快照仍然存在，或刷新列表后再试。"
                    code={diffError()?.code}
                    onRetry={() => void openDiff(snap())}
                  />
                }
              >
                <Show when={!diffLoading()} fallback={<Loading inline label="正在读取差异" />}>
                  <Show
                    when={changes().length > 0}
                    fallback={<p class="snap-inline is-ok">当前配置与该快照一致，无需回滚。</p>}
                  >
                    <ul class="snap-diff-list">
                      <For each={changes()}>
                        {(item) => (
                          <li class="snap-diff-row">
                            <span class={['snap-kind', `is-${item.kind}`]}>{kindLabel(item.kind)}</span>
                            <code class="snap-plugin-id">{item.plugin_id}</code>
                            <span class="snap-fromto">
                              {showDiffValue(item, 'from')}
                              <span class="snap-arrow" aria-hidden="true">
                                →
                              </span>
                              <span class="snap-sr-only">变为</span>
                              {showDiffValue(item, 'to')}
                            </span>
                            <Show when={item.kind === 'version'}>
                              <span class="snap-tag">不自动回滚</span>
                            </Show>
                          </li>
                        )}
                      </For>
                    </ul>
                  </Show>
                </Show>
              </Show>
            </div>
          </section>
        )}
      </Show>

      <Show when={rollResult()}>
        {(result) => (
          <section class="panel snap-card snap-result" aria-live="polite">
            <div class="panel-head">
              <span class="panel-title">回滚结果</span>
              <button type="button" class="btn btn-ghost" onClick={() => setRollResult(null)}>
                关闭
              </button>
            </div>
            <div class="snap-result-body">
              <p class="snap-inline is-ok">已恢复 {result().applied} 项启停态。</p>
              <Show when={result().failed.length > 0}>
                <p class="snap-inline is-warn">以下 {result().failed.length} 项未完成：</p>
                <ul class="snap-fail-list">
                  <For each={result().failed}>
                    {(fail) => (
                      <li class="snap-fail-row">
                        <code>{fail.plugin_id}</code>
                        <span class="snap-tag">{fail.action}</span>
                        <span class="snap-muted">{fail.error}</span>
                      </li>
                    )}
                  </For>
                </ul>
              </Show>
            </div>
          </section>
        )}
      </Show>

      <ConfirmDialog
        open={!!confirm()}
        title={confirm()?.kind === 'rollback' ? '确认回滚到该快照？' : '确认删除这个快照？'}
        message={
          <Show when={confirm()}>
            {(target) => (
              <>
                <p>
                  {target().kind === 'rollback'
                    ? `目标快照：「${target().snap.name || EMPTY_NAME}」（${formatTime(target().snap.created_at)}）`
                    : `将永久删除快照「${target().snap.name || EMPTY_NAME}」，此操作不可恢复。`}
                </p>
                <Show when={target().kind === 'rollback'}>
                  <p>
                    会把快照里记录的插件启停态恢复到系统（启用未启用的 / 停用已启用的）。不会改动网站文件、数据库或插件包版本；快照里没有的插件不会被自动卸载。
                  </p>
                  <p>操作不可自动撤销，请先在列表里「对比差异」看清将改动哪些插件。</p>
                </Show>
                <Show when={confirmError()}>
                  {(message) => (
                    <p class="snap-confirm-error" role="alert">
                      {message()}
                    </p>
                  )}
                </Show>
              </>
            )}
          </Show>
        }
        tone="danger"
        confirmText={confirm()?.kind === 'rollback' ? '确认回滚' : '确认删除'}
        busy={confirmBusy()}
        onConfirm={() => void runConfirm()}
        onCancel={() => {
          if (confirmBusy()) return
          setConfirm(null)
          setConfirmError('')
        }}
      />
    </div>
  )
}
