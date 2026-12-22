// 完整性视图的三个弹层：建立 / 重建基线、恢复基线版本、单条变更的恢复指引。
// 全部走共享 Modal；危险或不可逆动作有二次确认，弹层里不隐藏主操作。
import { For, Show, createEffect, createSignal } from 'solid-js'
import { toApiError } from '../../api/client'
import Modal from '../../components/Modal'
import { integrityApi } from './api'
import { baseName, fmtBytes, fmtTime, splitPaths } from './format'
import type { BaselineListItem, BaselineResult, ChangeRow, RestoreResult, VerifyFileResult } from './types'
import { Chip, KeyValue, Mono } from './ui'

const ROOTS_TEXT = '/etc、/usr/bin、/usr/sbin、/opt、/var/www 与插件数据目录'
const DEFAULT_EXCLUDE = '*.log, *.tmp, */cache/*'

const PRESETS = [
  { path: '/etc', name: '系统配置', note: '服务配置与启动参数' },
  { path: '/usr/bin', name: '系统命令', note: '可执行文件被换即后门' },
  { path: '/var/www', name: '站点文件', note: '网站根目录（未部署站点时为空）' },
  { path: '/opt', name: '应用目录', note: '自装应用的安装目录' },
]

// ===== 建立 / 重建基线 =====
export function BaselineDialog(props: {
  open: boolean
  rebuild: boolean
  currentRoots: string[]
  onClose: () => void
  onCreated: (result: BaselineResult, roots: string[]) => void
}) {
  const [chosen, setChosen] = createSignal<string[]>([])
  const [custom, setCustom] = createSignal('')
  const [exclude, setExclude] = createSignal(DEFAULT_EXCLUDE)
  const [error, setError] = createSignal('')
  const [submitting, setSubmitting] = createSignal(false)

  createEffect(
    () => props.open,
    (open) => {
      if (!open) return
      setChosen([...props.currentRoots])
      setCustom('')
      setExclude(DEFAULT_EXCLUDE)
      setError('')
      setSubmitting(false)
    },
  )

  function toggle(path: string) {
    setChosen((list) => (list.includes(path) ? list.filter((item) => item !== path) : [...list, path]))
  }

  async function submit() {
    if (submitting()) return
    const roots = [...chosen()]
    for (const path of splitPaths(custom())) if (!roots.includes(path)) roots.push(path)
    if (roots.length === 0) {
      setError('请至少选择一个路径（点上面的预设，或填写自定义绝对路径）。')
      return
    }
    setSubmitting(true)
    setError('')
    try {
      const result = await integrityApi.baseline({ paths: roots, exclude: splitPaths(exclude()) })
      props.onCreated(result, roots)
      props.onClose()
    } catch (err) {
      const apiError = toApiError(err)
      setError(
        `建立失败：${apiError.message}${apiError.hint ? `（${apiError.hint}）` : ''}。只能扫描 ${ROOTS_TEXT}；路径须为已存在的绝对路径，请换一个再试。`,
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      open={props.open}
      title={props.rebuild ? '重建基线' : '建立基线'}
      size="lg"
      closeOnMask={!submitting()}
      closeOnEsc={!submitting()}
      onClose={() => {
        if (!submitting()) props.onClose()
      }}
      footer={
        <>
          <button type="button" class="btn" disabled={submitting()} onClick={() => props.onClose()}>
            取消
          </button>
          <button type="button" class="btn btn-primary" disabled={submitting()} onClick={() => void submit()}>
            {submitting() ? '正在建立…' : props.rebuild ? '重建基线' : '建立基线'}
          </button>
        </>
      }
    >
      <p class="int-dialog-hint">
        选择要保护的关键路径（可多选）：基线会记录这些文件的 sha256 指纹；重建会用当前文件覆盖当前基线，旧版本仍留在「基线版本」里。
      </p>
      <div class="int-presets">
        {/* aria-pressed 在 Solid 的 JSX 类型里只接受 'true' | 'false' 字符串，不接受 boolean。 */}
        <For each={PRESETS}>
          {(preset) => (
            <button
              type="button"
              class={['int-preset', { 'is-on': chosen().includes(preset.path) }]}
              aria-pressed={chosen().includes(preset.path) ? 'true' : 'false'}
              onClick={() => toggle(preset.path)}
            >
              <span class="int-preset-name">{preset.name}</span>
              <code class="int-preset-path">{preset.path}</code>
              <span class="int-preset-note">{preset.note}</span>
            </button>
          )}
        </For>
      </div>
      <label class="int-field">
        <span class="int-label">自定义路径（多个用逗号或空格分隔）</span>
        <input
          class="int-input"
          type="text"
          placeholder="/srv/app /data"
          value={custom()}
          onInput={(event) => setCustom(event.currentTarget.value)}
        />
      </label>
      <label class="int-field">
        <span class="int-label">排除规则（glob，多个用逗号分隔）</span>
        <input
          class="int-input"
          type="text"
          value={exclude()}
          onInput={(event) => setExclude(event.currentTarget.value)}
        />
      </label>
      <p class="int-form-msg" aria-live="polite">
        {error()}
      </p>
    </Modal>
  )
}

// ===== 恢复基线版本 =====
export function RestoreDialog(props: {
  item: BaselineListItem | null
  onClose: () => void
  onRestored: (result: RestoreResult) => void
}) {
  const [error, setError] = createSignal('')
  const [submitting, setSubmitting] = createSignal(false)

  createEffect(
    () => props.item?.id,
    () => {
      setError('')
      setSubmitting(false)
    },
  )

  async function submit() {
    const item = props.item
    if (!item || submitting()) return
    setSubmitting(true)
    setError('')
    try {
      const result = await integrityApi.restore(item.id)
      props.onRestored(result)
      props.onClose()
    } catch (err) {
      const apiError = toApiError(err)
      setError(`恢复失败：${apiError.message}${apiError.hint ? `（${apiError.hint}）` : ''}。请刷新「基线版本」后重试。`)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      open={!!props.item}
      title="恢复到这个基线版本？"
      closeOnMask={!submitting()}
      closeOnEsc={!submitting()}
      onClose={() => {
        if (!submitting()) props.onClose()
      }}
      footer={
        <>
          <button type="button" class="btn" disabled={submitting()} onClick={() => props.onClose()}>
            取消
          </button>
          <button type="button" class="btn btn-primary" disabled={submitting()} onClick={() => void submit()}>
            {submitting() ? '正在恢复…' : '确认恢复'}
          </button>
        </>
      }
    >
      <p class="int-dialog-hint">
        恢复的是「基线记录」，不是文件内容：会用这个版本的指纹替换当前基线，并把当前基线备份 + 归档成历史版本（随时能再切回来）。
      </p>
      <p class="int-dialog-hint">恢复后插件会自动复核当前文件与目标基线的差异，复核结果显示在通知里。</p>
      <Show when={props.item}>
        {(item) => (
          <KeyValue
            items={[
              ['要恢复到的版本', item().id],
              ['该版本建立时间', fmtTime(item().created_at)],
              ['该版本记录文件', `${item().entries || 0} 个（${fmtBytes(item().total_bytes)}）`],
              ...(item().roots && item().roots!.length > 0
                ? ([['该版本扫描范围', (item().roots ?? []).join('、')]] as Array<[string, string]>)
                : []),
            ]}
          />
        )}
      </Show>
      <p class="int-form-msg" aria-live="polite">
        {error()}
      </p>
    </Modal>
  )
}

// ===== 单条变更：恢复指引 + 当场校验 =====
export function RecoverDialog(props: { row: ChangeRow | null; onClose: () => void }) {
  const [verifyBusy, setVerifyBusy] = createSignal(false)
  const [verifyResult, setVerifyResult] = createSignal<VerifyFileResult | null>(null)
  const [verifyError, setVerifyError] = createSignal('')
  const [copyLabel, setCopyLabel] = createSignal('复制路径')

  createEffect(
    () => props.row?.path,
    () => {
      setVerifyResult(null)
      setVerifyError('')
      setVerifyBusy(false)
      setCopyLabel('复制路径')
    },
  )

  async function verifyRecovered() {
    const row = props.row
    if (!row || !row.oldSha || verifyBusy()) return
    setVerifyBusy(true)
    setVerifyResult(null)
    setVerifyError('')
    try {
      setVerifyResult(await integrityApi.verifyFile(row.path, row.oldSha))
    } catch (err) {
      const apiError = toApiError(err)
      setVerifyError(
        `${apiError.message}${apiError.hint ? `（${apiError.hint}）` : ''}。文件可能已被删除或路径不可读，请先用备份恢复文件再校验。`,
      )
    } finally {
      setVerifyBusy(false)
    }
  }

  async function copyPath() {
    const row = props.row
    if (!row) return
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable')
      await navigator.clipboard.writeText(row.path)
      setCopyLabel('已复制')
    } catch {
      setCopyLabel('复制失败，请手动选中路径')
    }
  }

  return (
    <Modal
      open={!!props.row}
      title={`恢复「${baseName(props.row?.path)}」`}
      size="lg"
      onClose={() => props.onClose()}
      footer={
        <>
          <button type="button" class="btn" onClick={() => void copyPath()}>
            {copyLabel()}
          </button>
          <a class="btn btn-ghost" href="#/files/backup">
            去备份页
          </a>
          <Show when={props.row?.oldSha}>
            <button type="button" class="btn btn-primary" disabled={verifyBusy()} onClick={() => void verifyRecovered()}>
              {verifyBusy() ? '正在计算 sha256…' : '校验是否已恢复'}
            </button>
          </Show>
          <button type="button" class="btn btn-ghost" onClick={() => props.onClose()}>
            关闭
          </button>
        </>
      }
    >
      <p class="int-dialog-hint">
        完整性插件只做检测、不保存文件内容，无法自己把文件回滚——恢复要借助备份功能或你自己的备份。
      </p>
      <Show when={props.row}>
        {(row) => (
          <>
            <KeyValue
              items={[
                ['文件路径', row().path],
                ['变更类型', row().type],
                ['旧指纹 sha256', row().oldSha || '（后端只回路径，未提供旧指纹）'],
                ['当前指纹 sha256', row().newSha || '（文件已不存在）'],
              ]}
            />
            <ol class="int-steps">
              <li>
                {row().type === 'added'
                  ? '先确认这个新文件是不是你自己或某个服务刚写下的（看上面的路径与时间）。'
                  : '用备份功能（备份页的「恢复」）或你自己的备份，把这个文件恢复成基线里的版本。'}
              </li>
              <li>
                {row().oldSha
                  ? '恢复后点「校验是否已恢复」：它会用旧指纹比对当前文件，一致才算真的恢复好。'
                  : '旧指纹没有留在这里，恢复后请用「单文件校验」核对文件内容。'}
              </li>
              <li>确认无误后再点「接受」，或点概览「新建基线」把当前状态写进基线。</li>
            </ol>
          </>
        )}
      </Show>

      <Show when={verifyError()}>
        <p class="int-form-msg is-fail" aria-live="polite">
          {verifyError()}
        </p>
      </Show>

      <Show when={verifyResult()}>
        {(res) => (
          <div class="int-verify-out">
            <div class={['int-verdict', res().match ? 'is-ok' : 'is-fail']}>
              <span class="int-verdict-dot" aria-hidden="true" />
              <span class="int-verdict-text">
                {res().match ? '已恢复：当前文件与基线指纹一致' : '还没恢复：当前文件与基线指纹不一致'}
              </span>
            </div>
            <pre class="int-pre">
              {`当前 sha256：${res().actual_sha256 || '—'}\n基线 sha256：${res().expected_sha256 || '—'}`}
            </pre>
          </div>
        )}
      </Show>

      <Show when={props.row}>
        {(row) => (
          <p class="int-hint">
            变更时间：{fmtTime(row().at)} · 风险：{row().riskLabel}
            <Show when={row().oldMode !== row().newMode}>
              {' '}
              · 权限：<Mono>{`${row().oldMode || '—'} → ${row().newMode || '—'}`}</Mono>
            </Show>
          </p>
        )}
      </Show>
      <Show when={props.row && (props.row.high || props.row.severity === 'critical')}>
        <Chip tone="fail" label={props.row?.risk === 'system' ? '系统关键目录' : '高危目录'} />
      </Show>
    </Modal>
  )
}
