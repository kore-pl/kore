// 文件管理的全部弹层：新建、删除、压缩、解压、权限、移动、批量移动、属性、
// 彻底删除与覆盖恢复确认。上传 / 复制到另有文件（UploadDialog / CopyDialog）。
// 每个弹层从控制器当前 dialog 状态取载荷，不通过 props 传快照，避免状态切换后读到旧值。
import { For, Show, createSignal, onSettled } from 'solid-js'
import { ConfirmDialog, Loading, Modal, Field } from '../../components'
import { toApiError } from '../../api/client'
import { formatTime } from '../../utils/format'
import {
  displayPath,
  errorText,
  formatSize,
  hintFor,
  tr,
} from './api'
import { FormDialog, dialogOf } from './DialogShell'
import CopyDialog from './CopyDialog'
import UploadDialog from './UploadDialog'
import type { FileStatResult } from './types'
import type { FilesController } from './useFiles'

function errWithHint(action: string, err: unknown): string {
  const hint = hintFor(action, err)
  return hint ? `${errorText(err)} ${hint}` : errorText(err)
}

// ===== 新建目录 / 文件 =====

function NewEntryDialog(props: { c: FilesController }) {
  const isDir = () => dialogOf(props.c, 'new')?.isDir ?? true
  const [name, setName] = createSignal('')
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal('')

  async function submit(): Promise<void> {
    if (busy()) return
    setBusy(true)
    setError('')
    try {
      await props.c.createEntry(name().trim(), isDir())
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }

  return (
    <FormDialog
      title={isDir() ? tr('files.newFolder', '新建目录') : tr('files.newFile', '新建文件')}
      okText={tr('files.action.create', '创建')}
      busy={busy()}
      error={error()}
      onOk={() => void submit()}
      onCancel={() => props.c.closeDialog()}
    >
      <p class="field-hint">
        {isDir()
          ? tr('files.new.dirHint', '目录权限默认 0755；创建后点选可改权限或压缩。')
          : tr('files.new.fileHint', '新文件是空文件，创建后点选它再「编辑」写入内容。')}
      </p>
      <Field
        label={tr('files.new.name', '名称')}
        help={tr('files.new.relative', '相对当前路径 {path}；不能包含 / 或 \\。', {
          path: displayPath(props.c.path()),
        })}
      >
        {(control) => (
          <input
            id={control.id}
            aria-describedby={control['aria-describedby']}
            class="field-input"
            type="text"
            autofocus
            autocomplete="off"
            autocapitalize="off"
            autocorrect="off"
            spellcheck="false"
            value={name()}
            onInput={(event) => setName(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                void submit()
              }
            }}
          />
        )}
      </Field>
    </FormDialog>
  )
}

// ===== 删除（进回收站）=====

function DeleteDialog(props: { c: FilesController }) {
  const entries = () => dialogOf(props.c, 'delete')?.entries ?? []
  const [recursive, setRecursive] = createSignal(false)
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal('')
  const [detail, setDetail] = createSignal('')
  const [finished, setFinished] = createSignal(false)
  const hasDir = () => entries().some((entry) => entry.is_dir)
  const names = () => {
    const list = entries().map((entry) => displayPath(entry.path))
    const head = list.slice(0, 8).join('、')
    return list.length > 8 ? `${head} 等 ${list.length} 项` : head
  }

  async function submit(): Promise<void> {
    if (busy() || !entries().length) return
    setBusy(true)
    setError('')
    setDetail('')
    try {
      const result = await props.c.deleteEntries(entries(), recursive())
      if (result.failed > 0) {
        setError(
          tr('files.batch.partial', '批量删除：成功 {ok} 项 / 失败 {fail} 项（失败项未进回收站）', {
            ok: result.succeeded,
            fail: result.failed,
          }),
        )
        setDetail(
          result
            .items.filter((item) => !item.ok)
            .slice(0, 5)
            .map((item) => `${displayPath(item.path)}：${item.error?.message || item.error?.code || '失败'}`)
            .join('；'),
        )
        setBusy(false)
        setFinished(true)
        return
      }
      props.c.closeDialog()
    } catch (err) {
      if (toApiError(err).code === 'E_CONFLICT' && hasDir()) {
        setError(
          `${errorText(err)} ${tr('files.delete.nonEmpty', '目录非空：勾选「递归删除」后重试，或先清空目录。')}`,
        )
      } else {
        setError(errWithHint('delete', err))
      }
      setBusy(false)
    }
  }

  return (
    <Show
      when={entries().length === 1 && !entries()[0].is_dir}
      fallback={
        <FormDialog
          title={tr('files.trash.moveConfirm', '移入回收站确认')}
          okText={tr('files.trash.moveAction', '移入回收站')}
          busy={busy()}
          okDisabled={finished()}
          error={error()}
          onOk={() => void submit()}
          onCancel={() => props.c.closeDialog()}
          intro={
            <p>
              {tr(
                'files.delete.intro',
                '将把：{names} 移入回收站，可在「回收站」里恢复。彻底删除需要到回收站里再操作一次。',
                { names: names() },
              )}
            </p>
          }
        >
          <Show when={hasDir()}>
            <label class="field field-check">
              <input
                type="checkbox"
                class="files-checkbox"
                checked={recursive()}
                onChange={(event) => setRecursive(event.currentTarget.checked)}
              />
              <span>{tr('files.delete.recursive', '递归删除非空目录（连同目录内全部内容）')}</span>
            </label>
            <p class="field-hint">
              {tr('files.delete.recursiveHint', '不勾选时非空目录会返回冲突并跳过；失败项保持原样。')}
            </p>
          </Show>
          <Show when={detail()}>
            <p class="kore-modal-msg" role="alert">
              {detail()}
            </p>
          </Show>
        </FormDialog>
      }
    >
      <ConfirmDialog
        open
        title={tr('files.trash.moveConfirm', '移入回收站确认')}
        message={
          <>
            {tr(
              'files.delete.singleMessage',
              '将把 {path} 移入回收站，可在「回收站」里恢复；彻底删除需要到回收站里再操作一次。',
              { path: displayPath(entries()[0]?.path ?? '') },
            )}
            <Show when={error()}>
              <span class="kore-modal-msg" role="alert">
                {error()}
              </span>
            </Show>
          </>
        }
        confirmText={tr('files.trash.moveAction', '移入回收站')}
        busy={busy()}
        onConfirm={() => void submit()}
        onCancel={() => props.c.closeDialog()}
      />
    </Show>
  )
}

// ===== 压缩 =====

function CompressDialog(props: { c: FilesController }) {
  const state = () => dialogOf(props.c, 'compress')
  const entries = () => state()?.entries ?? []
  const [name, setName] = createSignal(() => state()?.suggestedName ?? '')
  const [format, setFormat] = createSignal('zip')
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal('')

  async function submit(): Promise<void> {
    if (busy()) return
    setBusy(true)
    setError('')
    try {
      await props.c.compressEntries(entries(), name(), format())
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }

  return (
    <FormDialog
      title={tr('files.compress.title', '压缩 {n} 项', { n: entries().length })}
      okText={tr('files.compress.ok', '开始压缩')}
      busy={busy()}
      error={error()}
      onOk={() => void submit()}
      onCancel={() => props.c.closeDialog()}
      intro={
        <p>
          {tr('files.compress.intro', '将打包：{names}', {
            names: entries().map((entry) => entry.name).join('、'),
          })}
        </p>
      }
    >
      <Field label={tr('files.compress.name', '归档文件名（相对当前目录）')}>
        {(control) => (
          <input
            id={control.id}
            class="field-input"
            type="text"
            autofocus
            autocomplete="off"
            value={name()}
            onInput={(event) => setName(event.currentTarget.value)}
          />
        )}
      </Field>
      <Field label={tr('files.compress.format', '格式')}>
        {(control) => (
          <select
            id={control.id}
            class="field-input"
            value={format()}
            onChange={(event) => setFormat(event.currentTarget.value)}
          >
            <option value="zip">zip</option>
            <option value="tar.gz">tar.gz</option>
          </select>
        )}
      </Field>
    </FormDialog>
  )
}

// ===== 解压 =====

function ExtractDialog(props: { c: FilesController }) {
  const state = () => dialogOf(props.c, 'extract')
  const entry = () => state()?.entry ?? null
  const [dest, setDest] = createSignal(() => state()?.defaultDest ?? '')
  const [overwrite, setOverwrite] = createSignal(false)
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal('')

  async function submit(): Promise<void> {
    const source = entry()
    if (!source || busy()) return
    if (!dest().trim()) {
      setError(tr('files.extract.destRequired', '目标目录不能为空'))
      return
    }
    setBusy(true)
    setError('')
    try {
      await props.c.extractEntry(source, dest().trim(), overwrite())
    } catch (err) {
      setError(errWithHint('extract', err))
      setBusy(false)
    }
  }

  return (
    <FormDialog
      title={tr('files.extract.title', '解压 {name}', { name: entry()?.name ?? '' })}
      okText={tr('files.extract.ok', '开始解压')}
      busy={busy()}
      error={error()}
      onOk={() => void submit()}
      onCancel={() => props.c.closeDialog()}
      intro={<p>{tr('files.extract.intro', '归档：{path}', { path: displayPath(entry()?.path ?? '') })}</p>}
    >
      <Field
        label={tr('files.extract.dest', '目标目录（相对根目录）')}
        help={tr('files.extract.destHint', '默认同目录下同名文件夹；不存在会自动创建')}
      >
        {(control) => (
          <input
            id={control.id}
            aria-describedby={control['aria-describedby']}
            class="field-input"
            type="text"
            autofocus
            autocomplete="off"
            value={dest()}
            onInput={(event) => setDest(event.currentTarget.value)}
          />
        )}
      </Field>
      <label class="field field-check">
        <input
          type="checkbox"
          class="files-checkbox"
          checked={overwrite()}
          onChange={(event) => setOverwrite(event.currentTarget.checked)}
        />
        <span>{tr('files.extract.overwrite', '覆盖已存在的同名文件')}</span>
      </label>
    </FormDialog>
  )
}

// ===== 权限 =====

function ChmodDialog(props: { c: FilesController }) {
  const state = () => dialogOf(props.c, 'chmod')
  const entry = () => state()?.entry ?? null
  const [mode, setMode] = createSignal(() => state()?.defaultMode ?? '0755')
  const [recursive, setRecursive] = createSignal(false)
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal('')

  async function submit(): Promise<void> {
    const target = entry()
    if (!target || busy()) return
    if (!/^(0o)?[0-7]{3,4}$/i.test(mode().trim())) {
      setError(tr('files.chmod.invalid', 'mode 必须是 0 到 0777 的八进制权限，例如 0755'))
      return
    }
    setBusy(true)
    setError('')
    try {
      await props.c.chmodEntry(target, mode().trim(), recursive())
    } catch (err) {
      setError(errWithHint('chmod', err))
      setBusy(false)
    }
  }

  return (
    <FormDialog
      title={tr('files.chmod.title', '修改权限 · {name}', { name: entry()?.name ?? '' })}
      okText={tr('files.chmod.ok', '应用权限')}
      busy={busy()}
      error={error()}
      onOk={() => void submit()}
      onCancel={() => props.c.closeDialog()}
      intro={<p>{tr('files.chmod.intro', '路径：{path}', { path: displayPath(entry()?.path ?? '') })}</p>}
    >
      <Field label={tr('files.chmod.mode', '八进制权限（如 0755）')}>
        {(control) => (
          <input
            id={control.id}
            class="field-input"
            type="text"
            autofocus
            autocomplete="off"
            value={mode()}
            onInput={(event) => setMode(event.currentTarget.value)}
          />
        )}
      </Field>
      <Show when={entry()?.is_dir}>
        <label class="field field-check">
          <input
            type="checkbox"
            class="files-checkbox"
            checked={recursive()}
            onChange={(event) => setRecursive(event.currentTarget.checked)}
          />
          <span>{tr('files.chmod.recursive', '递归应用到目录内所有条目')}</span>
        </label>
        <p class="field-hint">
          {tr('files.chmod.recursiveHint', '递归前会整树校验；目录缺少执行位会被拒绝。')}
        </p>
      </Show>
    </FormDialog>
  )
}

// ===== 移动 =====

function MoveDialog(props: { c: FilesController }) {
  const state = () => dialogOf(props.c, 'move')
  const entry = () => state()?.entry ?? null
  const [dst, setDst] = createSignal(() => state()?.defaultDst ?? '')
  const [overwrite, setOverwrite] = createSignal(false)
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal('')

  async function submit(): Promise<void> {
    const source = entry()
    if (!source || busy()) return
    if (!dst().trim()) {
      setError(tr('files.move.dstRequired', '目标路径不能为空'))
      return
    }
    if (dst().trim() === source.path) {
      setError(tr('files.move.samePath', '目标与原路径相同：改个名字或换一个目录。'))
      return
    }
    setBusy(true)
    setError('')
    try {
      await props.c.moveEntry(source, dst().trim(), overwrite())
    } catch (err) {
      setError(errWithHint('move', err))
      setBusy(false)
    }
  }

  return (
    <FormDialog
      title={tr('files.move.title', '移动 / 重命名 · {name}', { name: entry()?.name ?? '' })}
      okText={tr('files.move.ok', '移动')}
      busy={busy()}
      error={error()}
      onOk={() => void submit()}
      onCancel={() => props.c.closeDialog()}
      intro={
        <p>
          {tr('files.move.intro', '当前路径：{path}（目标父目录必须已存在）', {
            path: displayPath(entry()?.path ?? ''),
          })}
        </p>
      }
    >
      <Field label={tr('files.move.dst', '目标路径（相对根目录）')}>
        {(control) => (
          <input
            id={control.id}
            class="field-input"
            type="text"
            autofocus
            autocomplete="off"
            value={dst()}
            onInput={(event) => setDst(event.currentTarget.value)}
          />
        )}
      </Field>
      <label class="field field-check">
        <input
          type="checkbox"
          class="files-checkbox"
          checked={overwrite()}
          onChange={(event) => setOverwrite(event.currentTarget.checked)}
        />
        <span>{tr('files.move.overwrite', '覆盖同名目标')}</span>
      </label>
    </FormDialog>
  )
}

// ===== 批量移动 =====

function BatchMoveDialog(props: { c: FilesController }) {
  const entries = () => dialogOf(props.c, 'batch-move')?.entries ?? []
  const [target, setTarget] = createSignal('')
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal('')
  // 部分失败后保留弹层并禁用「移动」，避免对同一批条目重复提交（与删除弹层同口径）。
  const [finished, setFinished] = createSignal(false)

  async function submit(): Promise<void> {
    if (busy() || !entries().length) return
    setBusy(true)
    setError('')
    try {
      const result = await props.c.moveEntries(entries(), target().trim())
      if (result.failed > 0) {
        setError(
          tr('files.batch.movePartial', '批量移动：成功 {ok} 项 / 失败 {fail} 项', {
            ok: result.succeeded,
            fail: result.failed,
          }),
        )
        setBusy(false)
        setFinished(true)
        return
      }
      props.c.closeDialog()
    } catch (err) {
      setError(errWithHint('batch', err))
      setBusy(false)
    }
  }

  return (
    <FormDialog
      title={tr('files.batch.moveTo.title', '批量移动到')}
      okText={tr('files.batch.moveOk', '移动')}
      busy={busy()}
      okDisabled={finished()}
      error={error()}
      onOk={() => void submit()}
      onCancel={() => props.c.closeDialog()}
      intro={
        <p>
          {tr('files.batch.moveIntro', '共 {n} 项；目标目录必须已存在，同名项会失败并逐条列出。', {
            n: entries().length,
          })}
        </p>
      }
    >
      <Field label={tr('files.batch.moveTo.label', '目标目录（相对根目录，如 docs；不能为空）')}>
        {(control) => (
          <input
            id={control.id}
            class="field-input"
            type="text"
            autofocus
            autocomplete="off"
            value={target()}
            onInput={(event) => setTarget(event.currentTarget.value)}
          />
        )}
      </Field>
    </FormDialog>
  )
}

// ===== 属性（只读）=====

function InfoDialog(props: { c: FilesController }) {
  const entry = () => dialogOf(props.c, 'info')?.entry ?? null
  const [data, setData] = createSignal<FileStatResult | null>(null)
  const [loading, setLoading] = createSignal(true)
  const [error, setError] = createSignal('')

  onSettled(() => {
    let alive = true
    setLoading(true)
    props.c
      .statEntry(entry())
      .then((result) => {
        if (!alive) return
        setData(result)
      })
      .catch((err: unknown) => {
        if (!alive) return
        setError(errorText(err))
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  })

  const rows = () => {
    const item = data()
    if (!item) return []
    return [
      [tr('files.info.path', '路径'), displayPath(item.path)],
      [
        tr('files.info.type', '类型'),
        item.is_dir
          ? tr('files.kind.dir', '目录')
          : item.is_symlink
            ? tr('files.kind.link', '链接')
            : tr('files.kind.file', '文件'),
      ],
      [tr('files.col.size', '大小'), formatSize(item.size)],
      [tr('files.col.mode', '权限'), item.mode || '—'],
      [tr('files.info.owner', '所有者'), `${item.owner.uid}:${item.owner.gid}`],
      [tr('files.col.modified', '修改时间'), formatTime(item.mod_time)],
    ]
  }

  return (
    <Modal
      open
      title={tr('files.info.title', '文件属性')}
      size="md"
      onClose={() => props.c.closeDialog()}
      footer={
        <button type="button" class="btn btn-primary" onClick={() => props.c.closeDialog()}>
          {tr('files.action.close', '关闭')}
        </button>
      }
    >
      <Show when={!loading()} fallback={<Loading inline label={tr('files.info.loading', '正在读取属性：{path}…', { path: displayPath(entry()?.path ?? '') })} />}>
        <Show
          when={!error()}
          fallback={<p class="kore-modal-msg" role="alert">{`${tr('files.info.fail', '读取属性失败：')}${error()}`}</p>}
        >
          <table class="files-info-table">
            <tbody>
              <For each={rows()}>
                {(row) => (
                  <tr>
                    <th scope="row">{row[0]}</th>
                    <td>{row[1]}</td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </Show>
      </Show>
    </Modal>
  )
}

// ===== 彻底删除（不可恢复，二次确认）=====

function PurgeDialog(props: { c: FilesController }) {
  const state = () => dialogOf(props.c, 'purge')
  const [ack, setAck] = createSignal(false)
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal('')

  async function submit(): Promise<void> {
    const current = state()
    if (!current || !ack() || busy()) return
    setBusy(true)
    setError('')
    const result = await props.c.purgeTrash(current.ids, current.all)
    if (result.failed.length > 0) {
      setError(
        `${tr('files.purge.failDetail', '失败明细：')}${result.failed.slice(0, 3).join('；')}`,
      )
      setBusy(false)
      return
    }
    props.c.closeDialog()
  }

  return (
    <FormDialog
      title={tr('files.purge.title', '彻底删除确认（不可恢复）')}
      okText={tr('files.purge.confirm', '彻底删除')}
      tone="danger"
      busy={busy()}
      okDisabled={!ack()}
      error={error()}
      onOk={() => void submit()}
      onCancel={() => props.c.closeDialog()}
      intro={
        <p>
          {state()?.all
            ? tr('files.purge.all', '将永久删除回收站里的全部 {n} 项。', { n: state()?.count ?? 0 })
            : tr('files.purge.selected', '将永久删除选中的 {n} 项。', { n: state()?.count ?? 0 })}
          {tr('files.purge.warn', '彻底删除后无法恢复，也无法从本页找回。')}
        </p>
      }
    >
      <label class="field field-check">
        <input
          type="checkbox"
          class="files-checkbox"
          checked={ack()}
          onChange={(event) => setAck(event.currentTarget.checked)}
        />
        <span>{tr('files.purge.ack', '我已知晓：彻底删除后无法恢复')}</span>
      </label>
    </FormDialog>
  )
}

// ===== 覆盖恢复确认 =====

function RestoreConflictDialog(props: { c: FilesController }) {
  const state = () => dialogOf(props.c, 'restore-conflict')
  const [busy, setBusy] = createSignal(false)

  async function submit(): Promise<void> {
    if (busy()) return
    setBusy(true)
    await props.c.confirmRestoreOverwrite(state()?.ids ?? [])
  }

  return (
    <FormDialog
      title={tr('files.trash.overwriteConfirm', '覆盖恢复确认')}
      okText={tr('files.trash.overwriteOk', '覆盖恢复')}
      busy={busy()}
      onOk={() => void submit()}
      onCancel={() => props.c.closeDialog()}
      intro={
        <p>
          {tr(
            'files.trash.overwriteText',
            '{n} 项的原路径已被占用。可以先在原目录把同名项改名或移走，再回来恢复；也可以直接覆盖恢复（文件替换文件、空目录替换空目录）。',
            { n: state()?.ids.length ?? 0 },
          )}
        </p>
      }
    >
      <Show when={state()?.failed.length}>
        <p class="kore-modal-msg">
          {tr('files.trash.otherFailed', '另有 {n} 项恢复失败：', { n: state()?.failed.length ?? 0 })}
          {state()?.failed.slice(0, 3).join('；')}
        </p>
      </Show>
    </FormDialog>
  )
}

// ===== 统一分发 =====

export default function Dialogs(props: { c: FilesController }) {
  const kind = () => props.c.dialog()?.kind
  return (
    <>
      <Show when={kind() === 'new'}>
        <NewEntryDialog c={props.c} />
      </Show>
      <Show when={kind() === 'delete'}>
        <DeleteDialog c={props.c} />
      </Show>
      <Show when={kind() === 'compress'}>
        <CompressDialog c={props.c} />
      </Show>
      <Show when={kind() === 'extract'}>
        <ExtractDialog c={props.c} />
      </Show>
      <Show when={kind() === 'chmod'}>
        <ChmodDialog c={props.c} />
      </Show>
      <Show when={kind() === 'move'}>
        <MoveDialog c={props.c} />
      </Show>
      <Show when={kind() === 'batch-move'}>
        <BatchMoveDialog c={props.c} />
      </Show>
      <Show when={kind() === 'info'}>
        <InfoDialog c={props.c} />
      </Show>
      <Show when={kind() === 'purge'}>
        <PurgeDialog c={props.c} />
      </Show>
      <Show when={kind() === 'restore-conflict'}>
        <RestoreConflictDialog c={props.c} />
      </Show>
      <Show when={kind() === 'upload'}>
        <UploadDialog c={props.c} />
      </Show>
      <Show when={kind() === 'copy'}>
        <CopyDialog c={props.c} />
      </Show>
    </>
  )
}
