// 规则导入 / 导出 / 差异比对：导出 kore 管理段；导入增量合并（先校验后确认）；同步只报不改。
// 契约：firewall.rulesExport / rulesImport（dry_run 看冲突，确认时带 confirm）/ rulesSync。
import { For, Show, createSignal } from 'solid-js'
import Table from '../../components/Table'
import type { TableColumn } from '../../components/Table'
import { useToast } from '../../components/useToast'
import { firewallApi } from './api'
import type { ExportResult, ImportConflict, ImportResult, SyncDiff, SyncResult } from './types'
import { Chip, Mono, Notice, Section, Stat } from './ui'
import { errorLine } from './StatusPanel'

export default function TransferPanel(props: { onImported: () => void }) {
  const toast = useToast()
  const [bundle, setBundle] = createSignal('')
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal('')
  const [exported, setExported] = createSignal<ExportResult | null>(null)
  const [imported, setImported] = createSignal<ImportResult | null>(null)
  const [sync, setSync] = createSignal<SyncResult | null>(null)
  const [syncBusy, setSyncBusy] = createSignal(false)

  async function doExport(format: 'json' | 'text') {
    if (busy()) return
    setBusy(true)
    setError('')
    try {
      const result = await firewallApi.rulesExport(format)
      setExported(result)
      setBundle(format === 'text' ? result.text || '' : result.json || '')
      toast.success(`已导出 ${result.stats?.total ?? 0} 条规则（${format}）`)
    } catch (err) {
      setError(errorLine(err))
    } finally {
      setBusy(false)
    }
  }

  async function doImport(dryRun: boolean) {
    if (busy()) return
    const text = bundle().trim()
    if (!text) {
      setError('请先把导出的 JSON 粘贴到下面的文本框')
      return
    }
    setBusy(true)
    setError('')
    try {
      const result = await firewallApi.rulesImport(text, dryRun)
      setImported(result)
      if (result.applied) {
        toast.success(`已导入 ${result.imported} 条规则`)
        props.onImported()
      }
    } catch (err) {
      setError(errorLine(err))
    } finally {
      setBusy(false)
    }
  }

  async function doSync() {
    if (syncBusy()) return
    setSyncBusy(true)
    setError('')
    try {
      setSync(await firewallApi.rulesSync())
    } catch (err) {
      setError(errorLine(err))
    } finally {
      setSyncBusy(false)
    }
  }

  const conflictColumns: TableColumn<ImportConflict>[] = [
    { key: 'kind', label: '类型' },
    { key: 'item', label: '条目', class: 'fw-col-mono', render: (item) => <Mono>{item.item || '—'}</Mono> },
    { key: 'reason', label: '原因' },
  ]

  const diffColumns: TableColumn<SyncDiff>[] = [
    { key: 'kind', label: '类型' },
    { key: 'segment', label: '段' },
    { key: 'item', label: '条目', class: 'fw-col-mono', render: (item) => <Mono>{item.item || '—'}</Mono> },
    { key: 'declared', label: '期望值', render: (item) => item.declared || '—' },
    { key: 'actual', label: '实际值', render: (item) => item.actual || '—' },
    { key: 'detail', label: '说明', render: (item) => item.detail || '—' },
  ]

  return (
    <div class="fw-transfer-panel">
      <Section
        title="导出"
        description="把 kore 管理的规则段（端口规则、IP 名单、端口转发）打包成 JSON，便于备份或迁移。"
      >
        <div class="fw-form-ops">
          <button type="button" class="btn btn-primary" disabled={busy()} onClick={() => void doExport('json')}>
            导出 JSON
          </button>
          <button type="button" class="btn btn-ghost" disabled={busy()} onClick={() => void doExport('text')}>
            导出文本
          </button>
        </div>
        <Show when={exported()}>
          {(result) => (
            <>
              <div class="fw-stats">
                <Stat label="总计" value={String(result().stats?.total ?? 0)} />
                <Stat label="端口规则" value={String(result().stats?.port_rules ?? 0)} />
                <Stat label="IP 规则" value={String(result().stats?.ip_rules ?? 0)} />
                <Stat label="端口转发" value={String(result().stats?.forward_rules ?? 0)} />
              </div>
              <p class="fw-hint">导出只包含 kore 管理的规则段（kore: 注释），不含宿主自有规则。</p>
              <For each={result().notes ?? []}>{(note) => <p class="fw-hint">{note}</p>}</For>
            </>
          )}
        </Show>
      </Section>

      <Section title="导入" description="增量合并：只新增缺失项、不覆盖已有规则；冲突会逐条列出。">
        <label class="field">
          <span class="field-label">规则包（JSON）</span>
          <textarea
            class="field-input fw-bundle"
            rows={7}
            placeholder="导出后 JSON 会填到这里；从别的机器迁移时把对方的 JSON 粘贴进来，再点「校验导入」"
            value={bundle()}
            onInput={(event) => setBundle(event.currentTarget.value)}
          />
        </label>
        <div class="fw-form-ops">
          <button type="button" class="btn btn-ghost" disabled={busy()} onClick={() => void doImport(true)}>
            校验导入（不改）
          </button>
          <button type="button" class="btn fw-danger-outline" disabled={busy()} onClick={() => void doImport(false)}>
            确认导入
          </button>
        </div>
        <Show when={imported()}>
          {(result) => (
            <>
              <div class="fw-test-summary">
                <div class="fw-test-verdict">
                  <Chip
                    tone={result().dry_run ? 'na' : result().applied ? 'ok' : 'warn'}
                    label={result().dry_run ? '仅校验' : result().applied ? '已写入' : '无变更'}
                  />
                  <span class="fw-test-verdict-note">{result().dry_run ? '导入校验（未执行）' : '导入结果'}</span>
                </div>
                <div class="fw-test-stats">
                  <Stat label="待导入 / 已导入" value={String(result().imported ?? 0)} />
                  <Stat label="已跳过（已存在）" value={String(result().skipped ?? 0)} />
                  <Stat label="冲突" value={String((result().conflicts ?? []).length)} />
                </div>
              </div>
              <Show when={(result().conflicts ?? []).length > 0}>
                <Table columns={conflictColumns} rows={result().conflicts} class="fw-transfer-table" caption="导入冲突" />
              </Show>
              <For each={result().notes ?? []}>{(note) => <p class="fw-hint">{note}</p>}</For>
            </>
          )}
        </Show>
      </Section>

      <Section title="差异比对" description="把 kore 记录的规则与宿主实际规则做差异比对；差异只报告、不自动修改。">
        <div class="fw-form-ops">
          <button type="button" class="btn btn-ghost" disabled={syncBusy()} onClick={() => void doSync()}>
            {syncBusy() ? '比对中…' : '比对差异'}
          </button>
        </div>
        <Show
          when={sync()}
          fallback={
            <p class="fw-callout-text">
              差异比对用于发现「界面有、宿主没有」的分叉；结果只读，不会改线上规则。
            </p>
          }
        >
          {(result) => (
            <>
              <div class="fw-test-summary">
                <div class="fw-test-verdict">
                  <Chip
                    tone={result().consistent ? 'ok' : 'warn'}
                    label={result().consistent ? '一致' : `${(result().diffs ?? []).length} 处差异`}
                  />
                  <span class="fw-test-verdict-note">差异比对结果</span>
                </div>
                <div class="fw-test-stats">
                  <Stat label="缺失（kore 有、宿主无）" value={String(result().counts?.missing ?? 0)} />
                  <Stat label="孤儿（宿主有、kore 无）" value={String(result().counts?.orphan ?? 0)} />
                  <Stat label="漂移（两边不一致）" value={String(result().counts?.drift ?? 0)} />
                </div>
              </div>
              <Show when={(result().diffs ?? []).length > 0}>
                <Table columns={diffColumns} rows={result().diffs} class="fw-transfer-table" caption="差异清单" />
              </Show>
              <For each={result().notes ?? []}>{(note) => <p class="fw-hint">{note}</p>}</For>
              <p class="fw-hint">本面板只读：不会修改宿主规则。要修复差异请手工调整对应规则。</p>
            </>
          )}
        </Show>
      </Section>

      <Show when={error()}>
        <Notice tone="fail" title="操作失败">
          {error()}
        </Notice>
      </Show>
    </div>
  )
}
