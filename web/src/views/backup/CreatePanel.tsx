// 新建备份面板（旧 web/backups.js 的「新建备份」表单 + 进度层 + 结果卡）。
// 契约（kore-plugin-backup）：
//   backup.presets  → { default_preset, presets[], retention_presets[], hint }
//   backup.create   → createParams{ preset?, name, dimensions[], paths[], exclude[],
//                     compression?, db?{database,engine?}, targets?[{kind,id}] } → CreateData
// 产品原则：预设优先（默认预设零点击套用）、自动发现（探测结果可一键填入）、
// 用户改过的值不被下一次探测覆盖。
import { For, Show, createMemo, createSignal, onSettled } from 'solid-js'
import { Field } from '../../components'
import { invokeBackup, CONFIG_TIMEOUT_MS, LONG_TIMEOUT_MS } from './api'
import type { BackupData } from './data'
import DetectPanel from './DetectPanel'
import EntityPicker from './EntityPicker'
import { AutoBadge, Note, SectionLabel } from './shared'
import { formatBytes } from '../../utils/format'
import { entKey, errorText, splitExclude, splitPaths } from './helpers'
import type { ConfigGetResult, CreateData, PresetInfo, TargetEntity } from './types'

/** 长任务阶段文案：真实操作不可测百分比，只用阶段推进，不做伪轮询。 */
const CREATE_PHASES = [
  { at: 1500, text: '正在压缩并写入归档…' },
  { at: 5000, text: '正在计算校验值并落盘…' },
  { at: 12000, text: '数据量较大，仍在打包中，请稍候…' },
]

/** 进度三态（进行中 / 成功 / 失败）。 */
interface ProgressState {
  tone: 'busy' | 'ok' | 'fail'
  phase: string
  hint: string
}

/** 备份对象维度（create 的 dimensions）。 */
type Dimension = 'site' | 'db'

/** 来源徽标文案。 */
const BADGE_TEXT: Record<string, string> = {
  auto: '已自动检测',
  preset: '预设已填',
  manual: '手动填写',
}

export interface CreatePanelProps {
  data: BackupData
  onOpenConfig: () => void
}

/** 新建备份：预设 / 路径 / 实体 / 维度 / 压缩 + 提交进度 + 结果。 */
export default function CreatePanel(props: CreatePanelProps) {
  let disposed = false
  const abort = new AbortController()
  let phaseTimers: number[] = []

  const [presetId, setPresetId] = createSignal('')
  const [presetPicked, setPresetPicked] = createSignal(false)
  const [name, setName] = createSignal('')
  const [nameTouched, setNameTouched] = createSignal(false)
  const [exclude, setExclude] = createSignal('')
  const [excludeEdited, setExcludeEdited] = createSignal(false)
  const [compression, setCompression] = createSignal('')
  const [manualPaths, setManualPaths] = createSignal('')
  const [pathsTouched, setPathsTouched] = createSignal(false)
  const [dims, setDims] = createSignal<Record<Dimension, boolean>>({ site: true, db: true })
  const [dimsTouched, setDimsTouched] = createSignal(false)
  const [database, setDatabase] = createSignal('')
  const [picked, setPicked] = createSignal<Record<string, boolean>>({})
  const [busy, setBusy] = createSignal(false)
  const [progress, setProgress] = createSignal<ProgressState | null>(null)
  const [result, setResult] = createSignal<CreateData | null>(null)
  const [formError, setFormError] = createSignal('')

  const presets = () => props.data.presets()?.presets ?? []
  const presetList = createMemo(() => presets())
  const findPreset = (id: string): PresetInfo | null =>
    presetList().find((preset) => preset.id === id) ?? null
  const activePreset = createMemo<PresetInfo | null>(() => {
    const explicit = findPreset(presetId())
    if (explicit) return explicit
    const fallback = findPreset(props.data.presets()?.default_preset ?? '')
    return fallback ?? presetList()[0] ?? null
  })

  const presetDims = (): Record<Dimension, boolean> => {
    const list = activePreset()?.expanded.dimensions ?? []
    if (!list.length) return { site: true, db: true }
    return { site: list.indexOf('site') >= 0, db: list.indexOf('db') >= 0 }
  }
  const baseDims = () => (dimsTouched() ? dims() : presetDims())
  const pickedEntities = createMemo(() =>
    (props.data.entities().data?.entities ?? []).filter(
      (entity) => entity.available && picked()[entKey(entity)],
    ),
  )
  const effectiveDims = createMemo<Dimension[]>(() => {
    const base = baseDims()
    const set = new Set<Dimension>()
    if (base.site) set.add('site')
    if (base.db) set.add('db')
    for (const entity of pickedEntities()) {
      if (entity.kind === 'site') set.add('site')
      if (entity.kind === 'database') set.add('db')
    }
    return (['site', 'db'] as Dimension[]).filter((dim) => set.has(dim))
  })
  const pickedDatabase = () => pickedEntities().find((entity) => entity.kind === 'database')
  const databaseValue = () => pickedDatabase()?.id || database()

  const presetPaths = () => (activePreset()?.expanded.paths ?? []).join('\n')
  const detectedPaths = () => props.data.detect().data?.suggested_paths ?? []
  const effectivePaths = createMemo(() => {
    if (pathsTouched()) return manualPaths()
    if (presetPicked()) return presetPaths()
    const detected = detectedPaths()
    if (detected.length) return detected.join('\n')
    return presetPaths()
  })
  const pathList = () => splitPaths(effectivePaths())
  const pathsBadge = () => {
    // 与旧视图同口径：按输入框的实际内容判断来源，而不是按「谁最后写过」。
    const value = effectivePaths().trim()
    if (!value) return ''
    if (detectedPaths().length && value === detectedPaths().join('\n').trim()) return BADGE_TEXT.auto
    if (presetPaths().trim() && value === presetPaths().trim()) return BADGE_TEXT.preset
    return BADGE_TEXT.manual
  }

  const effectiveName = () =>
    nameTouched() ? name() : activePreset()?.expanded.name || activePreset()?.id || ''
  const effectiveExclude = () =>
    excludeEdited() ? exclude() : (activePreset()?.expanded.exclude ?? []).join(', ')
  const effectiveCompression = () => compression() || activePreset()?.expanded.compression || 'gzip'
  const presetMsg = () => {
    const preset = activePreset()
    if (!preset) return { text: '没有可用预设：在下面手动填写参数也能创建备份。', tone: 'info' as const }
    if (preset.expanded.requires_database) {
      return { text: `${preset.description}。还需填写数据库名。`, tone: 'info' as const }
    }
    const noPaths =
      (preset.expanded.dimensions ?? []).indexOf('site') >= 0 && !(preset.expanded.paths ?? []).length
    if (noPaths) {
      return {
        text: `${preset.description}。本预设要备份的目录在本机没找到，请在下方「备份源路径」手动填写实际路径（可到「备份设置 → 允许的根路径」加入目录）。`,
        tone: 'fail' as const,
      }
    }
    return { text: `${preset.description}。参数已自动填好，仍可自行修改。`, tone: 'ok' as const }
  }

  function selectPreset(preset: PresetInfo): void {
    setPresetId(preset.id)
    setPresetPicked(true)
    setName('')
    setNameTouched(false)
    setExclude('')
    setExcludeEdited(false)
    setCompression('')
    setManualPaths('')
    setPathsTouched(false)
    setDimsTouched(false)
    setDatabase('')
  }

  function toggleDim(dim: Dimension, checked: boolean): void {
    // 第一次动手前先把「预设展开值」快照进本地，否则只改一项会把另一项重置成初始值。
    const base = dimsTouched() ? dims() : presetDims()
    setDims({ ...base, [dim]: checked })
    setDimsTouched(true)
  }

  function togglePath(path: string): void {
    const list = splitPaths(effectivePaths())
    const at = list.indexOf(path)
    if (at >= 0) list.splice(at, 1)
    else list.push(path)
    setManualPaths(list.join('\n'))
    setPathsTouched(true)
  }

  function refreshDetect(force = false): void {
    if (force) {
      setPathsTouched(false)
      setPresetPicked(false)
      setManualPaths('')
    }
    void props.data.loadDetect(force)
  }

  async function addAllowRoot(path: string): Promise<void> {
    try {
      const config = await invokeBackup<ConfigGetResult>('config.get', {}, {
        timeoutMs: CONFIG_TIMEOUT_MS,
        signal: abort.signal,
      })
      if (disposed) return
      const values: Record<string, unknown> = { ...(config.values ?? {}) }
      const current = Array.isArray(values.allow_roots) ? (values.allow_roots as unknown[]) : []
      const roots = current.map((item) => String(item))
      if (roots.indexOf(path) < 0) roots.push(path)
      values.allow_roots = roots
      await invokeBackup('config.set', { values }, { timeoutMs: CONFIG_TIMEOUT_MS, signal: abort.signal })
      if (disposed) return
      props.data.setStatus(`已把 ${path} 加入允许的根路径，正在重新检测…`, 'ok')
      refreshDetect(true)
    } catch (err) {
      if (disposed) return
      props.data.setStatus(
        `加入允许根路径失败：${errorText(err)}。怎么办：点右上角「备份设置」→「允许的根路径」手动加上这个目录，再点「重新检测」。`,
        'fail',
      )
    }
  }

  function toggleEntity(entity: TargetEntity): void {
    const key = entKey(entity)
    setPicked((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  function stopPhases(): void {
    for (const id of phaseTimers) window.clearTimeout(id)
    phaseTimers = []
  }

  function startPhases(backupName: string): void {
    stopPhases()
    setProgress({ tone: 'busy', phase: `正在准备备份「${backupName}」…`, hint: '' })
    for (const phase of CREATE_PHASES) {
      phaseTimers.push(
        window.setTimeout(() => {
          if (!disposed) setProgress({ tone: 'busy', phase: phase.text, hint: '' })
        }, phase.at),
      )
    }
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault()
    if (busy()) return
    const backupName = effectiveName().trim()
    const dimensions = effectiveDims()
    const paths = pathList()
    const targets = pickedEntities().map((entity) => ({ kind: entity.kind, id: entity.id }))
    setFormError('')
    if (!backupName) {
      setFormError('请填写备份名称。')
      return
    }
    if (!dimensions.length) {
      setFormError('请至少选择一个备份对象（站点目录 / 数据库）。')
      return
    }
    if (dimensions.indexOf('site') >= 0 && !paths.length) {
      setFormError('选择了站点目录时请至少填写一个路径（每行一个）。')
      return
    }
    if (dimensions.indexOf('db') >= 0 && !databaseValue().trim()) {
      setFormError('选择了数据库备份时请勾选一个数据库，或填写数据库名。')
      return
    }

    const params: Record<string, unknown> = {
      name: backupName,
      dimensions,
      // 后端拒绝「dimensions 不含 site 却带 paths」：只在该维度生效时传路径。
      paths: dimensions.indexOf('site') >= 0 ? paths : [],
      exclude: splitExclude(effectiveExclude()),
      compression: effectiveCompression(),
    }
    if (targets.length) params.targets = targets
    const preset = activePreset()
    if (preset && presetPicked()) {
      // 用户把 db 预设的库维度改掉时视为自定义覆盖，不再传 preset，避免后端按预设强校验。
      const keepPreset = !preset.expanded.requires_database || dimensions.indexOf('db') >= 0
      if (keepPreset) params.preset = preset.id
    }
    if (dimensions.indexOf('db') >= 0) {
      const db: Record<string, string> = { database: databaseValue().trim() }
      const engine = pickedDatabase()?.engine
      if (engine) db.engine = engine
      params.db = db
    }

    setBusy(true)
    startPhases(backupName)
    props.data.setStatus(
      `正在打包 ${backupName}（${dimensions.join(' + ')}，${effectiveCompression()}）…`,
    )
    try {
      const data = await invokeBackup<CreateData>('create', params, {
        timeoutMs: LONG_TIMEOUT_MS,
        signal: abort.signal,
      })
      if (disposed) return
      stopPhases()
      setProgress({
        tone: 'ok',
        phase: `备份完成 · ${formatBytes(data.size_bytes)} · ${data.entries} 条目`,
        hint: `校验值 ${String(data.sha256 ?? '').slice(0, 12)}`,
      })
      setResult(data)
      props.data.setStatus(
        `备份已创建：${data.id} · ${formatBytes(data.size_bytes)} · ${data.entries} 条目 · sha ${String(data.sha256 ?? '').slice(0, 12)} · ${data.duration_ms}ms`,
        'ok',
      )
      // 成功后回到「自动检测」的值：下一次备份不用重新填（产品原则②）。
      setManualPaths('')
      setPathsTouched(false)
      setPresetPicked(false)
      void props.data.loadList(true)
      void props.data.loadStats()
      void props.data.loadJobs(true)
    } catch (err) {
      if (disposed) return
      stopPhases()
      setProgress({
        tone: 'fail',
        phase: '备份失败',
        hint: `${errorText(err)}。怎么办：请确认路径在允许的目录内、磁盘空间充足，再到「备份设置」核对备份目录权限后重试。`,
      })
      props.data.setStatus(`创建失败：${errorText(err)}`, 'fail')
      void props.data.loadJobs(true)
    } finally {
      if (!disposed) setBusy(false)
    }
  }

  onSettled(() => {
    return () => {
      disposed = true
      stopPhases()
      abort.abort()
    }
  })

  return (
    <section class="panel bkv-panel" aria-labelledby="bkv-create-title">
      <header class="panel-head">
        <h2 class="panel-title" id="bkv-create-title">
          新建备份
        </h2>
        <div class="panel-meta">选预设一键填好，或手动填写</div>
      </header>

      <form class="bkv-form" onSubmit={(event) => void submit(event)}>
        <div class="bkv-preset-box">
          <SectionLabel text="从预设开始（可选）" hint="选一个预设会自动填好下面的参数；想要别的范围，直接改就行。" />
          <Show when={props.data.presetsError()}>
            <Note tone="fail">
              预设没能读出来（{errorText(props.data.presetsError())}）。怎么办：点「重试」重新读取，或跳过预设在下方手动填写备份参数。
            </Note>
            <button type="button" class="btn btn-ghost bkv-small-btn" onClick={() => void props.data.loadPresets()}>
              重新读取预设
            </button>
          </Show>
          <Show when={!props.data.presetsError() && !props.data.presets()}>
            <p class="bkv-muted">正在读取备份预设…</p>
          </Show>
          <Show when={!props.data.presetsError() && presetList().length > 0}>
            <div class="bkv-preset-row" role="group" aria-label="备份预设">
              <For each={presetList()}>
                {(preset) => (
                  <button
                    type="button"
                    class={['btn btn-ghost bkv-preset', { 'is-active': activePreset()?.id === preset.id }]}
                    aria-pressed={activePreset()?.id === preset.id ? 'true' : 'false'}
                    title={preset.description}
                    onClick={() => selectPreset(preset)}
                  >
                    {preset.label || preset.id}
                  </button>
                )}
              </For>
            </div>
          </Show>
          <Show when={!props.data.presetsError() && presetList().length === 0 && props.data.presets()}>
            <p class="bkv-muted">当前没有可用的备份预设。怎么办：在下面手动填写参数也能正常创建备份。</p>
          </Show>
          <Show when={props.data.presets()}>
            <p class={['bkv-preset-msg', `is-${presetMsg().tone}`]}>{presetMsg().text}</p>
          </Show>
        </div>

        <div class="bkv-grid">
          <Field label="名称" required help="备份列表里显示的名字，例：site-20261222">
            {(control) => (
              <input
                {...control}
                class="field-input"
                type="text"
                autocomplete="off"
                placeholder="site-20261222"
                value={effectiveName()}
                onInput={(event) => {
                  setName(event.currentTarget.value)
                  setNameTouched(true)
                }}
              />
            )}
          </Field>

          <Field label="压缩">
            {(control) => (
              <select
                {...control}
                class="field-input"
                value={effectiveCompression()}
                onChange={(event) => setCompression(event.currentTarget.value)}
              >
                <option value="gzip">gzip 压缩</option>
                <option value="none">不压缩（tar）</option>
              </select>
            )}
          </Field>

          <div class="field bkv-span2">
            <div class="bkv-label-row">
              <label class="field-label" for="bkv-create-paths">
                备份源路径（每行一个）
              </label>
              <AutoBadge text={pathsBadge()} />
            </div>
            <textarea
              id="bkv-create-paths"
              class="field-input bkv-textarea"
              rows={4}
              placeholder="点「重新检测」自动填入；也可以直接手填绝对路径，每行一个"
              value={effectivePaths()}
              onInput={(event) => {
                setManualPaths(event.currentTarget.value)
                setPathsTouched(true)
              }}
            />
            <DetectPanel
              detect={props.data.detect()}
              paths={pathList()}
              onTogglePath={togglePath}
              onAddAllowRoot={(path) => void addAllowRoot(path)}
              onRefresh={() => refreshDetect(true)}
              onOpenConfig={props.onOpenConfig}
            />
            <Show when={effectiveDims().indexOf('site') < 0}>
              <p class="field-hint">未勾选「站点目录」：这里的路径不会参与本次备份（只备份数据库）。</p>
            </Show>
          </div>

          <div class="field bkv-span2">
            <div class="bkv-label-row">
              <span class="field-label">按站点 / 数据库选择（可选）</span>
              <Show when={pickedEntities().length > 0}>
                <span class="auto-badge">已选 {pickedEntities().length} 个对象</span>
              </Show>
            </div>
            <EntityPicker
              state={props.data.entities()}
              picked={picked()}
              onToggle={toggleEntity}
              onRefresh={() => void props.data.loadEntities(true)}
            />
            <Show when={pickedEntities().length > 0}>
              <p class="bkv-entity-summary">
                已勾选{' '}
                {[
                  pickedEntities().filter((entity) => entity.kind === 'site').length
                    ? `${pickedEntities().filter((entity) => entity.kind === 'site').length} 个站点`
                    : '',
                  pickedEntities().filter((entity) => entity.kind === 'database').length
                    ? `${pickedEntities().filter((entity) => entity.kind === 'database').length} 个数据库`
                    : '',
                ]
                  .filter(Boolean)
                  .join(' + ')}
                ：创建时按所选对象展开备份范围。
              </p>
            </Show>
          </div>

          <Field label="排除 glob（可选）" help="逗号或换行分隔，例：*.log, node_modules">
            {(control) => (
              <input
                {...control}
                class="field-input"
                type="text"
                autocomplete="off"
                placeholder="*.log, node_modules"
                value={effectiveExclude()}
                onInput={(event) => {
                  setExclude(event.currentTarget.value)
                  setExcludeEdited(true)
                }}
              />
            )}
          </Field>

          <fieldset class="bkv-fieldset">
            <legend class="field-label">备份对象</legend>
            <div class="bkv-checks">
              <label class="bkv-check">
                <input
                  type="checkbox"
                  checked={effectiveDims().indexOf('site') >= 0}
                  disabled={pickedEntities().some((entity) => entity.kind === 'site')}
                  title={
                    pickedEntities().some((entity) => entity.kind === 'site')
                      ? '已勾选站点：先在「按站点 / 数据库选择」里取消勾选'
                      : ''
                  }
                  onChange={(event) => toggleDim('site', event.currentTarget.checked)}
                />
                <span>站点目录</span>
              </label>
              <label class="bkv-check">
                <input
                  type="checkbox"
                  checked={effectiveDims().indexOf('db') >= 0}
                  disabled={pickedEntities().some((entity) => entity.kind === 'database')}
                  title={
                    pickedEntities().some((entity) => entity.kind === 'database')
                      ? '已勾选数据库：先在「按站点 / 数据库选择」里取消勾选'
                      : ''
                  }
                  onChange={(event) => toggleDim('db', event.currentTarget.checked)}
                />
                <span>MySQL 数据库</span>
              </label>
            </div>
          </fieldset>

          <Show when={effectiveDims().indexOf('db') >= 0}>
            <Field
              label="数据库名（数据库备份时必填）"
              help={
                pickedDatabase()
                  ? '已按勾选的数据库填入；取消勾选后可手动修改。'
                  : '例：wordpress。连接信息在「备份设置」里配置。'
              }
            >
              {(control) => (
                <input
                  {...control}
                  class="field-input"
                  type="text"
                  autocomplete="off"
                  placeholder="例：wordpress"
                  value={databaseValue()}
                  disabled={!!pickedDatabase()}
                  onInput={(event) => setDatabase(event.currentTarget.value)}
                />
              )}
            </Field>
          </Show>
        </div>

        <Show when={formError()}>
          <Note tone="fail">{formError()}</Note>
        </Show>

        <div class="bkv-form-ops">
          <button type="submit" class="btn btn-primary bkv-submit" disabled={busy()}>
            {busy() ? '正在备份…' : '创建备份'}
          </button>
          <p class="field-hint">
            路径必须在「备份设置」里的允许根路径之下；点右上角「备份设置」可改备份目录与白名单。符号链接按链接记录。
          </p>
        </div>
      </form>

      <Show when={progress()}>
        {(progressValue) => (
          <div
            class={['bkv-progress', `is-${progressValue().tone}`]}
            role="status"
            aria-live="polite"
          >
            <span class="bkv-progress-phase">{progressValue().phase}</span>
            <span class="bkv-progress-text">
              {progressValue().tone === 'ok' ? '成功' : progressValue().tone === 'fail' ? '失败' : '进行中'}
            </span>
            <div class="bkv-progress-track" aria-hidden="true">
              <span
                class="bkv-progress-fill"
                style={{ width: progressValue().tone === 'busy' ? '35%' : '100%' }}
              />
            </div>
            <Show when={progressValue().hint}>
              <span class="bkv-progress-hint">{progressValue().hint}</span>
            </Show>
          </div>
        )}
      </Show>

      <Show when={result()}>
        {(value) => (
          <div class="bkv-result">
            <p class="bkv-result-title">创建结果 · {value().id}</p>
            <dl class="bkv-kv">
              <dt>大小</dt>
              <dd>
                {formatBytes(value().size_bytes)}（{value().size_bytes} B）
              </dd>
              <dt>条目</dt>
              <dd>{value().entries}</dd>
              <dt>sha256</dt>
              <dd class="bkv-break">{value().sha256}</dd>
              <dt>耗时</dt>
              <dd>{value().duration_ms} ms</dd>
            </dl>
            <Show when={(value().skipped ?? []).length > 0}>
              <p class="field-hint">跳过：{(value().skipped ?? []).join('、')}</p>
            </Show>
            <Show when={(value().warnings ?? []).length > 0}>
              <p class="field-hint">警告：{(value().warnings ?? []).join('、')}</p>
            </Show>
          </div>
        )}
      </Show>
    </section>
  )
}
