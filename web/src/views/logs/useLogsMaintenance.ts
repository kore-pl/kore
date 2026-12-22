// 日志维护控制器：保留策略、清理预览 / 确认 / 撤销、一键维护。
// 契约（实读 kore-plugin-logs/methods.go + internal/logic/retention.go、maintain.go）：
//   retention.get {} -> {defaults, policies, note}
//   retention.set {source, max_age_days?, max_size_mb?, max_files?, rotate_size_mb?}（0=不限制）
//   clean {source, dry_run?, confirm?}（dry_run 默认 true；真清理须 confirm=true，文件移入回收区）
//   clean.restore {source} -> {restored[], skipped[], note}
//   maintain {} -> {auto,dry_run,sources[],rotated,cleaned,policy,quarantine_dir,note}
import { createSignal } from 'solid-js'
import { logsApi, plainError } from './api'
import type { CleanResult, MaintainResult, RetentionGetResult, SourceStatus } from './api'

/** 维护控制器依赖的最小上下文（由 useLogs 提供，避免两处各存一份来源状态）。 */
export interface MaintenanceDeps {
  selected: () => string
  sources: () => SourceStatus[]
  notify: (message: string) => void
  fail: (message: string) => void
  refreshAll: () => Promise<void>
}

/** 保留策略表单的原始输入（字符串，提交时统一校验）。 */
export interface RetentionFormValues {
  source: string
  max_age_days: string
  max_size_mb: string
  max_files: string
  rotate_size_mb: string
}

/** 创建日志维护控制器；dispose() 只作废在途回填，不发任何后台请求。 */
export function createLogsMaintenance(deps: MaintenanceDeps) {
  const [open, setOpen] = createSignal(false)
  const [maintainBusy, setMaintainBusy] = createSignal(false)
  const [maintainResult, setMaintainResult] = createSignal<MaintainResult | null>(null)
  const [cleanPreview, setCleanPreview] = createSignal<{ source: string; result: CleanResult } | null>(null)
  const [cleanBusy, setCleanBusy] = createSignal(false)
  const [restoreBusy, setRestoreBusy] = createSignal(false)
  const [retentionOpen, setRetentionOpen] = createSignal(false)
  const [retentionBusy, setRetentionBusy] = createSignal(false)
  const [retention, setRetention] = createSignal<RetentionGetResult | null>(null)

  let disposed = false

  /** 清理 / 撤销都需要一个明确来源：没有就给出下一步，而不是静默失败。 */
  function requireSource(action: string): string | null {
    const name = deps.selected()
    if (!name) deps.fail(`${action}前请先选择一个日志来源。怎么办：在左侧来源列表点选一个来源。`)
    return name || null
  }

  /** logs.maintain：按策略先切割再清理全部文件来源；非破坏性，结果进回收区可撤销。 */
  async function runMaintain(): Promise<void> {
    if (maintainBusy()) return
    setMaintainBusy(true)
    setMaintainResult(null)
    try {
      const data = await logsApi.maintain()
      if (disposed) return
      setMaintainResult(data)
      const detail: string[] = []
      for (const action of data.sources ?? []) {
        if (action.skipped) detail.push(`${action.source}：跳过（${action.skipped}）`)
        else if (action.rotated_to)
          detail.push(
            `${action.source}：已切割（${action.rotated_by === 'size' ? '按大小' : '按天'}）`,
          )
        else if (action.trimmed?.length) detail.push(`${action.source}：清理 ${action.trimmed.length} 个`)
      }
      await deps.refreshAll()
      // 刷新会清空行内提示（loadTail 重置 notice），所以结果最后写入。
      deps.notify(
        `维护完成：切割 ${data.rotated} 个文件、清理 ${data.cleaned} 个过期轮转文件` +
          (data.cleaned ? '（进回收区，可撤销）' : '') +
          '。' +
          (detail.length ? ` ${detail.join('；')}` : ''),
      )
    } catch (err) {
      if (!disposed) deps.fail('维护失败：' + plainError(err, '维护失败'))
    } finally {
      setMaintainBusy(false)
    }
  }

  /** 第一步：dry_run 预览将清理的轮转文件（活跃文件永不被清）。 */
  async function previewClean(): Promise<void> {
    const name = requireSource('清理')
    if (!name || cleanBusy()) return
    setCleanBusy(true)
    setCleanPreview(null)
    try {
      const data = await logsApi.cleanPreview(name)
      if (disposed) return
      setCleanPreview({ source: name, result: data })
    } catch (err) {
      if (!disposed) deps.fail('清理预览失败：' + plainError(err, '清理预览失败'))
    } finally {
      setCleanBusy(false)
    }
  }

  /** 收起清理预览（不执行任何写操作）。 */
  function dismissClean(): void {
    setCleanPreview(null)
  }

  /** 第二步：内联确认后真执行；后端强制 confirm=true，文件进回收区。 */
  async function confirmClean(): Promise<void> {
    const preview = cleanPreview()
    if (!preview || cleanBusy()) return
    setCleanBusy(true)
    try {
      const data = await logsApi.cleanConfirm(preview.source)
      if (disposed) return
      setCleanPreview(null)
      await deps.refreshAll()
      const moved = (data.moved ?? []).length
      deps.notify(
        `已清理 ${moved} 个旧日志文件` +
          (data.evicted?.length ? `（回收区淘汰 ${data.evicted.length} 个最旧文件）` : '') +
          (data.partial
            ? `；部分文件未处理：${(data.failed ?? []).length} 个（原文件保持原位，可重试）`
            : '') +
          '；文件在回收区，可用「撤销上次清理」恢复。',
      )
    } catch (err) {
      if (!disposed) deps.fail('清理失败：' + plainError(err, '清理失败'))
    } finally {
      setCleanBusy(false)
    }
  }

  /** logs.clean.restore：把上次清理移入回收区的文件移回（同名不覆盖）。 */
  async function restore(): Promise<void> {
    const name = requireSource('撤销清理')
    if (!name || restoreBusy()) return
    setRestoreBusy(true)
    try {
      const data = await logsApi.cleanRestore(name)
      if (disposed) return
      const restored = (data.restored ?? []).length
      let message = restored
        ? `已恢复 ${restored} 个日志文件` +
          (data.skipped?.length ? `，${data.skipped.length} 个同名文件被跳过（未覆盖）` : '')
        : '回收区没有可恢复的文件。'
      if (data.note) message += ` ${data.note}`
      await deps.refreshAll()
      deps.notify(message)
    } catch (err) {
      if (!disposed) deps.fail('撤销失败：' + plainError(err, '撤销失败'))
    } finally {
      setRestoreBusy(false)
    }
  }

  /** logs.retention.get：读默认值 + 按来源覆盖，表单预填（预设优先）。 */
  async function openRetention(): Promise<void> {
    if (retentionBusy()) return
    setRetentionBusy(true)
    try {
      const data = await logsApi.retentionGet()
      if (disposed) return
      setRetention({ ...data, policies: data.policies ?? {} })
      setRetentionOpen(true)
    } catch (err) {
      if (!disposed) deps.fail('保留策略读取失败：' + plainError(err, '保留策略读取失败'))
    } finally {
      setRetentionBusy(false)
    }
  }

  /** logs.retention.set：先做同一套范围校验，再提交；成功即关闭表单并刷新占用。 */
  async function saveRetention(values: RetentionFormValues): Promise<void> {
    if (retentionBusy()) return
    const source = values.source
    if (!source) {
      deps.fail('请先选择日志来源。怎么办：在左侧来源列表点选一个来源后再保存。')
      return
    }
    const num = (raw: string, min: number, max: number, label: string): number | null => {
      const text = raw.trim()
      if (text === '') return null
      const value = Number(text)
      if (!Number.isFinite(value) || value < min || value > max || Math.floor(value) !== value) {
        throw new Error(`${label}需填 ${min} 到 ${max} 的整数（0=不限制）。`)
      }
      return value
    }
    let params
    try {
      params = {
        source,
        max_age_days: num(values.max_age_days, 0, 3650, '保留天数'),
        max_size_mb: num(values.max_size_mb, 0, 1048576, '体积上限'),
        max_files: num(values.max_files, 0, 10000, '保留份数'),
        rotate_size_mb: num(values.rotate_size_mb, 0, 1048576, '切割阈值'),
      }
    } catch (err) {
      deps.fail(`${(err as Error).message} 怎么办：改到允许范围后重试。`)
      return
    }
    setRetentionBusy(true)
    try {
      await logsApi.retentionSet(params)
      if (disposed) return
      await deps.refreshAll()
      setRetentionOpen(false)
      deps.notify(`已保存「${source}」的保留策略，立即生效（无需重启）。`)
    } catch (err) {
      if (!disposed) deps.fail('保留策略保存失败：' + plainError(err, '保留策略保存失败'))
    } finally {
      setRetentionBusy(false)
    }
  }

  function dispose(): void {
    disposed = true
  }

  return {
    maintenanceOpen: open,
    setMaintenanceOpen: setOpen,
    maintainBusy,
    maintainResult,
    cleanPreview,
    cleanBusy,
    restoreBusy,
    retentionOpen,
    setRetentionOpen,
    retentionBusy,
    retention,
    runMaintain,
    previewClean,
    dismissClean,
    confirmClean,
    restore,
    openRetention,
    saveRetention,
    dispose,
  }
}
