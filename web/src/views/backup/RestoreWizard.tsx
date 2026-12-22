// 恢复向导（旧 web/backups.js 的三段式：plan_only 识别 → 两级确认 → 执行并回读）。
// 契约（kore-plugin-backup/internal/backupop/restore_db.go）：
//   plan_only=true → RestorePlan{ id,name,dimensions,entities,file_entries,top_level,
//     databases[{source,target,engine,archive_path,exists,tables,key_tables}],
//     sites[{domain,root,archive_path}], warnings[], hint?, has_legacy_sql, duration_ms }
//   执行 → RestoreData{ restored_entries,target_dir,failed[],databases[],sites[],
//     snapshot?, rolled_back, rollback_reason?, steps[], hint? }
// 纪律：
//   1) 第一步必定先 plan_only，绝不猜这个包能恢复什么；
//   2) 还库 / 还站点必须两级确认：短语 RESTORE <id> + 目标已存在时勾「我确认覆盖」；
//   3) 纯文件恢复目标必须是空目录（后端拒绝非空），界面上先说清楚。
import { For, Show, createSignal, onSettled } from 'solid-js'
import { Field, Loading, Modal } from '../../components'
import { invokeBackup, LONG_TIMEOUT_MS, PLAN_TIMEOUT_MS } from './api'
import type { BackupData } from './data'
import { Chip, Mono, Note } from './shared'
import { errorText } from './helpers'
import { formatBytes } from '../../utils/format'
import { tt } from './copy'
import type {
  BackupInfo,
  RestoreData,
  RestoreDatabase,
  RestorePlan,
  RestoreSite,
} from './types'

type WizardStep = 'plan' | 'confirm' | 'done'

/** 恢复向导：识别 → 确认 → 结果。 */
export default function RestoreWizard(props: {
  data: BackupData
  backup: BackupInfo
  onClose: () => void
}) {
  let disposed = false
  const abort = new AbortController()

  const [step, setStep] = createSignal<WizardStep>('plan')
  const [plan, setPlan] = createSignal<RestorePlan | null>(null)
  const [planError, setPlanError] = createSignal<unknown>(null)
  const [wantFiles, setWantFiles] = createSignal(false)
  const [dbPicked, setDbPicked] = createSignal<Record<string, boolean>>({})
  const [sitePicked, setSitePicked] = createSignal<Record<string, boolean>>({})
  const [targetDir, setTargetDir] = createSignal('')
  const [snapshot, setSnapshot] = createSignal(true)
  const [ackOverwrite, setAckOverwrite] = createSignal(false)
  const [confirmText, setConfirmText] = createSignal('')
  const [busy, setBusy] = createSignal(false)
  const [result, setResult] = createSignal<RestoreData | null>(null)
  const [message, setMessage] = createSignal<{ text: string; tone: 'info' | 'ok' | 'fail' }>({
    text: '',
    tone: 'info',
  })

  const backupId = () => plan()?.id || props.backup.id
  const confirmPhrase = () => `RESTORE ${backupId()}`
  const databases = () => plan()?.databases ?? []
  const sites = () => plan()?.sites ?? []
  const pickedDbs = () => databases().filter((db) => dbPicked()[db.source])
  const pickedSites = () => sites().filter((site) => sitePicked()[site.domain])
  const destructive = () => pickedDbs().length > 0 || pickedSites().length > 0
  const needAck = () =>
    pickedDbs().some((db) => db.exists) || pickedSites().length > 0

  function setNote(text: string, tone: 'info' | 'ok' | 'fail' = 'info'): void {
    setMessage({ text, tone })
  }

  async function loadPlan(): Promise<void> {
    setStep('plan')
    setPlan(null)
    setPlanError(null)
    try {
      const data = await invokeBackup<RestorePlan>(
        'restore',
        { id: props.backup.id, plan_only: true },
        { timeoutMs: PLAN_TIMEOUT_MS, signal: abort.signal },
      )
      if (disposed) return
      setPlan(data)
      const hasDb = (data.databases ?? []).length > 0
      const hasSite = (data.sites ?? []).length > 0
      setWantFiles(!hasDb && !hasSite)
      const dbMap: Record<string, boolean> = {}
      for (const db of data.databases ?? []) dbMap[db.source] = true
      setDbPicked(dbMap)
      const siteMap: Record<string, boolean> = {}
      for (const site of data.sites ?? []) siteMap[site.domain] = true
      setSitePicked(siteMap)
    } catch (err) {
      if (!disposed) setPlanError(err)
    }
  }

  function gotoConfirm(): void {
    if (!plan()) return
    if (!pickedDbs().length && !pickedSites().length && !wantFiles()) {
      setNote('请至少勾选一个数据库或站点（或勾选「恢复文件」）。', 'fail')
      return
    }
    if (wantFiles() && !targetDir().trim()) {
      setNote('文件恢复需要填目标目录。', 'fail')
      return
    }
    setNote('')
    setStep('confirm')
  }

  async function execute(): Promise<void> {
    if (busy() || !plan()) return
    const typed = confirmText().trim()
    if (destructive() && typed !== confirmPhrase()) {
      setNote(`确认短语不对：请精确输入 ${confirmPhrase()}`, 'fail')
      return
    }
    if (destructive() && needAck() && !ackOverwrite()) {
      setNote('目标已存在或有站点将被覆盖：请先勾选「我确认覆盖上面列出的目标」。', 'fail')
      return
    }
    const params: Record<string, unknown> = { id: backupId() }
    const dimensions: string[] = []
    if (wantFiles()) {
      dimensions.push('files')
      params.target_dir = targetDir().trim()
    }
    if (pickedDbs().length) {
      dimensions.push('database')
      params.databases = pickedDbs().map((db) => ({ source: db.source }))
    }
    if (pickedSites().length) {
      dimensions.push('site')
      params.sites = pickedSites().map((site) => site.domain)
    }
    if (destructive()) {
      params.confirm = typed
      params.acknowledge_overwrite = ackOverwrite()
      params.snapshot = snapshot()
    }
    params.dimensions = dimensions.length ? dimensions : ['files']

    setBusy(true)
    setNote('正在恢复，请不要关闭页面…')
    props.data.setStatus(`正在恢复 ${backupId()}…`)
    try {
      const data = await invokeBackup<RestoreData>('restore', params, {
        timeoutMs: LONG_TIMEOUT_MS,
        signal: abort.signal,
      })
      if (disposed) return
      setResult(data)
      setStep('done')
      const okCount = (data.databases ?? []).filter((db) => db.ok).length
      const bad =
        (data.databases ?? []).length -
        okCount +
        (data.sites ?? []).filter((site) => !site.ok).length
      props.data.setStatus(
        `恢复完成：还库 ${okCount} 个${bad ? `，${bad} 项未通过` : ''}`,
        bad ? 'fail' : 'ok',
      )
      void props.data.loadList(true)
      void props.data.loadStats()
      void props.data.loadJobs(true)
    } catch (err) {
      if (disposed) return
      setNote(`恢复失败：${errorText(err)}`, 'fail')
      props.data.setStatus(`恢复失败：${errorText(err)}`, 'fail')
    } finally {
      if (!disposed) setBusy(false)
    }
  }

  onSettled(() => {
    void loadPlan()
    return () => {
      disposed = true
      abort.abort()
    }
  })

  return (
    <Modal
      open
      size="lg"
      title={`恢复向导 · ${props.backup.name || props.backup.id}`}
      onClose={() => {
        if (!busy()) props.onClose()
      }}
      closeOnMask={false}
      closeOnEsc={!busy()}
    >
      <p class="bkv-wizard-step">
        {step() === 'plan'
          ? '第 1 步：确认恢复内容'
          : step() === 'confirm'
            ? '第 2 步：确认覆盖范围'
            : '第 3 步：回读结果'}
      </p>

      <Show when={planError()}>
        <Note tone="fail">
          识别失败：{errorText(planError())}。怎么办：先点列表里的「校验」确认包完好，再重新打开恢复向导。
        </Note>
        <div class="bkv-ops">
          <button type="button" class="btn btn-ghost" onClick={() => props.onClose()}>
            关闭
          </button>
          <button type="button" class="btn" onClick={() => void loadPlan()}>
            重新识别
          </button>
        </div>
      </Show>

      <Show when={!planError() && !plan()}>
        <Loading label="正在读取备份内容（只读，不会写任何东西）" />
      </Show>

      <Show when={plan()}>
        {(planValue) => (
          <>
            <Show when={step() === 'plan'}>
              <div class="bkv-wizard-body">
                <dl class="bkv-kv">
                  <dt>备份 id</dt>
                  <dd>
                    <Mono>{planValue().id || props.backup.id}</Mono>
                  </dd>
                  <dt>文件条目</dt>
                  <dd>{planValue().file_entries}</dd>
                  <dt>维度</dt>
                  <dd>{(planValue().dimensions ?? []).length ? (planValue().dimensions ?? []).join(' / ') : '未记录'}</dd>
                </dl>

                <Show when={databases().length > 0}>
                  <p class="bkv-wizard-h">备份里有 {databases().length} 个数据库</p>
                  <div class="bkv-wizard-list">
                    <For each={databases()}>
                      {(db) => <DatabasePick db={db} checked={!!dbPicked()[db.source]} onChange={(on) => setDbPicked((prev) => ({ ...prev, [db.source]: on }))} />}
                    </For>
                  </div>
                </Show>

                <Show when={sites().length > 0}>
                  <p class="bkv-wizard-h">备份里有 {sites().length} 个站点</p>
                  <div class="bkv-wizard-list">
                    <For each={sites()}>
                      {(site) => <SitePick site={site} checked={!!sitePicked()[site.domain]} onChange={(on) => setSitePicked((prev) => ({ ...prev, [site.domain]: on }))} />}
                    </For>
                  </div>
                </Show>

                <Show when={databases().length === 0 && sites().length === 0}>
                  <p class="bkv-wizard-h">这是文件备份</p>
                  <p class="field-hint">选择要解到的目标目录；目标必须不存在或为空目录（后端不会覆盖已有文件）。</p>
                  <Field label="目标目录" help="例：/var/www/restore-20261201（必须在允许的根路径之下）。">
                    {(control) => (
                      <input
                        {...control}
                        class="field-input"
                        type="text"
                        autocomplete="off"
                        placeholder="例：/var/www/restore-20261201"
                        value={targetDir()}
                        onInput={(event) => setTargetDir(event.currentTarget.value)}
                      />
                    )}
                  </Field>
                </Show>

                <For each={planValue().warnings ?? []}>{(warning) => <p class="field-hint">提示：{warning}</p>}</For>
                <Show when={planValue().hint}>
                  <Note tone="fail">{planValue().hint}</Note>
                </Show>

                <Show when={message().text}>
                  <Note tone={message().tone}>{message().text}</Note>
                </Show>

                <div class="bkv-ops">
                  <button type="button" class="btn btn-ghost" onClick={() => props.onClose()}>
                    {tt('common.cancel', '取消')}
                  </button>
                  <button type="button" class="btn btn-primary" onClick={gotoConfirm}>
                    下一步：确认覆盖范围
                  </button>
                </div>
              </div>
            </Show>

            <Show when={step() === 'confirm'}>
              <div class="bkv-wizard-body">
                <p class="bkv-wizard-h">这次恢复将做什么</p>
                <ul class="bkv-wizard-steps">
                  <Show when={wantFiles()}>
                    <li>把文件条目解到 {targetDir() || '（未填）'}</li>
                  </Show>
                  <For each={pickedDbs()}>
                    {(db) => (
                      <li>
                        库 {db.source}：{db.exists ? '覆盖现有库' : '新建库'}（备份侧 {db.tables || 0} 张表）
                      </li>
                    )}
                  </For>
                  <For each={pickedSites()}>
                    {(site) => (
                      <li>
                        站点 {site.domain}：恢复文件并重建配置到 {site.root || '（缺根目录）'}
                      </li>
                    )}
                  </For>
                </ul>

                <Show when={destructive()}>
                  <p class="bkv-warn">
                    这是破坏性操作：目标库 / 站点会被备份内容覆盖。恢复前插件会自动把当前库导出成一份快照（可在列表里用「恢复」回滚）；
                    快照失败时插件会中止还库，不会在没有回滚手段时覆盖数据。
                  </p>
                  <label class="bkv-wizard-item">
                    <input type="checkbox" checked={snapshot()} onChange={(event) => setSnapshot(event.currentTarget.checked)} />
                    <span>恢复前先做当前库快照（强烈建议保持勾选）</span>
                  </label>
                  <Show when={needAck()}>
                    <label class="bkv-wizard-item">
                      <input type="checkbox" checked={ackOverwrite()} onChange={(event) => setAckOverwrite(event.currentTarget.checked)} />
                      <span>我确认覆盖上面列出的目标</span>
                    </label>
                  </Show>
                  <Field
                    label="请输入确认短语（区分大小写）"
                    help={`确认短语是 RESTORE 加一个空格加备份 id：${confirmPhrase()}`}
                    required
                  >
                    {(control) => (
                      <input
                        {...control}
                        class="field-input"
                        type="text"
                        autocomplete="off"
                        placeholder={confirmPhrase()}
                        value={confirmText()}
                        onInput={(event) => setConfirmText(event.currentTarget.value)}
                      />
                    )}
                  </Field>
                </Show>

                <Show when={!destructive()}>
                  <p class="field-hint">纯文件恢复不会覆盖已有文件：目标目录必须不存在或为空。</p>
                </Show>

                <Show when={message().text}>
                  <Note tone={message().tone}>{message().text}</Note>
                </Show>

                <div class="bkv-ops">
                  <button type="button" class="btn btn-ghost" onClick={() => setStep('plan')}>
                    上一步
                  </button>
                  <button type="button" class="btn btn-primary" disabled={busy()} onClick={() => void execute()}>
                    {busy() ? '正在恢复…' : '执行恢复'}
                  </button>
                </div>
              </div>
            </Show>

            <Show when={step() === 'done'}>
              <RestoreResult result={result()} onClose={() => props.onClose()} />
            </Show>
          </>
        )}
      </Show>
    </Modal>
  )
}

/** 计划里的一条库：勾选 + 「将覆盖什么」。 */
function DatabasePick(props: { db: RestoreDatabase; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label class="bkv-wizard-item">
      <input type="checkbox" checked={props.checked} onChange={(event) => props.onChange(event.currentTarget.checked)} />
      <span>
        {props.db.source}（{props.db.engine === 'postgres' ? 'PostgreSQL' : 'MySQL'}）
        {typeof props.db.tables === 'number' && props.db.tables > 0 ? ` · ${props.db.tables} 张表` : ''}
      </span>
      <Chip tone={props.db.exists ? 'warn' : 'ok'} text={props.db.exists ? '目标库已存在，将覆盖' : '目标库不存在，将新建'} />
    </label>
  )
}

/** 计划里的一个站点：勾选 + 缺根目录提醒。 */
function SitePick(props: { site: RestoreSite; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label class="bkv-wizard-item">
      <input type="checkbox" checked={props.checked} onChange={(event) => props.onChange(event.currentTarget.checked)} />
      <span>{props.site.domain}{props.site.root ? `（${props.site.root}）` : ''}</span>
      <Show when={!props.site.root}>
        <Chip tone="warn" text="缺根目录，无法恢复" />
      </Show>
    </label>
  )
}

/** 恢复结果：汇总 + 逐库 / 逐站点回读 + 执行步骤。 */
function RestoreResult(props: { result: RestoreData | null; onClose: () => void }) {
  const data = () => props.result
  const badCount = () =>
    (data()?.databases ?? []).filter((item) => !item.ok).length +
    (data()?.sites ?? []).filter((item) => !item.ok).length

  return (
    <Show when={data()}>
      {(value) => (
        <div class="bkv-wizard-body">
          <div class="bkv-wizard-summary">
            <Chip
              tone={badCount() === 0 ? 'ok' : 'fail'}
              text={badCount() === 0 ? '恢复完成 · 回读通过' : `恢复未完全通过 · ${badCount()} 项`}
            />
            <Show when={value().rolled_back}>
              <Chip tone="warn" text="已用快照回滚" />
            </Show>
          </div>

          <dl class="bkv-kv">
            <dt>恢复条目</dt>
            <dd>{value().restored_entries}</dd>
            <dt>目标目录</dt>
            <dd>{value().target_dir || '（未指定）'}</dd>
            <dt>耗时</dt>
            <dd>{value().duration_ms} ms</dd>
          </dl>

          <Show when={(value().failed ?? []).length > 0}>
            <p class="bkv-note is-fail">未命中的过滤路径：{(value().failed ?? []).join('、')}</p>
          </Show>

          <Show when={value().snapshot && value().snapshot?.id}>
            <p class="field-hint">
              已做恢复前快照：{value().snapshot?.id}（库 {(value().snapshot?.databases ?? []).join('、') || '无'}，
              {formatBytes(value().snapshot?.size_bytes)}）。需要回滚时在列表里对这份快照点「恢复」。
            </p>
          </Show>
          <Show when={value().rollback_reason}>
            <p class="bkv-warn">{value().rollback_reason}</p>
          </Show>

          <For each={value().databases ?? []}>
            {(item) => (
              <div class="bkv-wizard-block">
                <p class="bkv-wizard-h">
                  库 {item.database}（{item.engine === 'postgres' ? 'PostgreSQL' : 'MySQL'}）
                  <Chip tone={item.ok ? 'ok' : 'fail'} text={item.ok ? '回读通过' : '未通过'} />
                </p>
                <dl class="bkv-kv">
                  <dt>表数（恢复前 → 恢复后 / 备份）</dt>
                  <dd>
                    {item.tables_before} → {item.tables_after} / {item.expected_tables}
                  </dd>
                  <dt>行数比对</dt>
                  <dd>{item.rows_verified ? '已完成' : '备份未记录（无法比对）'}</dd>
                  <dt>结论</dt>
                  <dd>{item.detail || '—'}</dd>
                </dl>
                <Show when={item.error}>
                  <p class="bkv-note is-fail">{item.error}</p>
                </Show>
                <Show when={(item.key_tables ?? []).length > 0}>
                  <div class="bkv-table-scroll">
                    <table class="bkv-table bkv-wizard-table">
                      <thead>
                        <tr>
                          <th scope="col">表</th>
                          <th scope="col">备份行数</th>
                          <th scope="col">恢复后行数</th>
                          <th scope="col">结果</th>
                        </tr>
                      </thead>
                      <tbody>
                        <For each={item.key_tables ?? []}>
                          {(row) => (
                            <tr>
                              <td>{row.table}</td>
                              <td>{row.expected}</td>
                              <td>{row.actual}</td>
                              <td>
                                <Chip tone={row.ok ? 'ok' : 'fail'} text={row.ok ? '一致' : '不一致'} />
                              </td>
                            </tr>
                          )}
                        </For>
                      </tbody>
                    </table>
                  </div>
                </Show>
              </div>
            )}
          </For>

          <For each={value().sites ?? []}>
            {(item) => (
              <div class="bkv-wizard-block">
                <p class="bkv-wizard-h">
                  站点 {item.domain}
                  <Chip tone={item.ok ? 'ok' : 'fail'} text={item.ok ? '可用' : '未通过'} />
                </p>
                <dl class="bkv-kv">
                  <dt>恢复文件条目</dt>
                  <dd>{item.files_restored}</dd>
                  <dt>配置已重建</dt>
                  <dd>{item.config_synced ? '是（经 site 受控通道）' : '否'}</dd>
                  <dt>HTTP 状态</dt>
                  <dd>{item.http_status || '未探测到响应'}</dd>
                  <dt>结论</dt>
                  <dd>{item.detail || '—'}</dd>
                </dl>
                <Show when={item.error}>
                  <p class="bkv-note is-fail">{item.error}</p>
                </Show>
              </div>
            )}
          </For>

          <Show when={(value().steps ?? []).length > 0}>
            <p class="bkv-wizard-h">执行步骤</p>
            <ul class="bkv-wizard-steps">
              <For each={value().steps ?? []}>
                {(step) => (
                  <li>
                    {step.label || step.name}：{step.detail || ''}
                    {step.duration_ms ? `（${step.duration_ms}ms）` : ''}
                    <Chip tone={step.ok ? 'ok' : 'fail'} text={step.ok ? '成功' : '失败'} />
                  </li>
                )}
              </For>
            </ul>
          </Show>

          <Show when={value().hint}>
            <Note tone="fail">{value().hint}</Note>
          </Show>

          <div class="bkv-ops">
            <button type="button" class="btn btn-ghost" onClick={() => props.onClose()}>
              {tt('common.close', '关闭')}
            </button>
          </div>
        </div>
      )}
    </Show>
  )
}
