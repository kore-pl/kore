// 一个未挂载设备卡片：挂载点 + 可选持久化（fstype / 选项），各自持有表单状态。
// 契约：disk.mount {device,mount_point,persist?,fstype?,options?}；
// 持久化写 /etc/fstab，因此勾选持久化时必须二次确认。
import { For, Show, createSignal } from 'solid-js'
import ConfirmDialog from '../../components/ConfirmDialog'
import { formatBytes } from '../../utils/format'
import { gateFor, sysApi } from './api'
import type { Capabilities, DiskCandidate, WriteAvailability } from './types'
import { BlockedNote, Mono, Msg } from './ui'
import { createWrite } from './useWrite'

/** 持久化挂载允许的文件系统（与插件 validFstabFS 对齐）。 */
const FSTYPES = ['ext4', 'xfs', 'btrfs']
/** fstab 允许的挂载选项（与插件 validFstabOptions 对齐）。 */
const OPTION_TOKENS = ['defaults', 'noatime', 'nodiratime', 'ro', 'rw', 'nosuid', 'nodev', 'noexec', '_netdev', 'nofail']

/** 本地校验挂载选项：只做形状提示，最终由插件判定。 */
function validateOptions(raw: string): string {
  const tokens = raw.split(',').map((token) => token.trim()).filter(Boolean)
  if (tokens.length === 0) return '挂载选项不能为空，例如 defaults 或 defaults,noatime。'
  const bad = tokens.filter((token) => !OPTION_TOKENS.includes(token))
  return bad.length > 0 ? `这些挂载选项不受支持：${bad.join('、')}` : ''
}

export default function CandidateCard(props: {
  candidate: DiskCandidate
  caps: Capabilities | null
  /** disk.list 结果自带的写能力投影（capabilities 读不到时的回退真源）。 */
  availability?: WriteAvailability | null
  onDone: () => void
}) {
  const write = createWrite()
  const [mountPoint, setMountPoint] = createSignal('')
  const [persist, setPersist] = createSignal(false)
  const [fstype, setFstype] = createSignal(props.candidate.fstype || FSTYPES[0])
  const [options, setOptions] = createSignal('defaults')
  const [pending, setPending] = createSignal(false)

  const gate = () => gateFor(props.caps, 'sysconfig.disk.mount', props.availability)
  const available = () => gate().available && !write.busy()

  function submit(): void {
    const target = mountPoint().trim()
    if (!target) {
      write.note('请先填写挂载点，如 /mnt/data。')
      return
    }
    if (!target.startsWith('/')) {
      write.note('挂载点必须是绝对路径，如 /mnt/data。')
      return
    }
    if (target === '/') {
      write.note('不能把设备挂到根 / 上（会覆盖系统）。')
      return
    }
    if (target.includes('..')) {
      write.note('挂载点不能包含 ..。')
      return
    }
    if (persist()) {
      const problem = validateOptions(options())
      if (problem) {
        write.note(problem)
        return
      }
      setPending(true)
      return
    }
    void doMount()
  }

  async function doMount(): Promise<void> {
    const target = mountPoint().trim()
    const persistNow = persist()
    await write.run(
      () =>
        sysApi.mount({
          device: props.candidate.device,
          mount_point: target,
          persist: persistNow,
          fstype: persistNow ? fstype() : undefined,
          options: persistNow ? options() : undefined,
        }),
      (receipt) =>
        `已把 ${receipt.observed.device ?? props.candidate.device} 挂到 ${receipt.observed.mount_point ?? target}${
          receipt.observed.persist === 'true' ? '，并已写入开机挂载' : ''
        }，插件已回读校验。`,
      () => props.onDone(),
    )
    setPending(false)
  }

  return (
    <div class="sysconfig-candidate">
      <div class="sysconfig-candidate-head">
        <Mono>{props.candidate.device}</Mono>
        <span class="sysconfig-candidate-meta">
          {formatBytes(props.candidate.size_bytes)} · {props.candidate.fstype || '文件系统未探测'}
        </span>
      </div>
      <label class="field">
        <span class="field-label">挂载点</span>
        <input
          class="field-input"
          type="text"
          autocomplete="off"
          spellcheck={false}
          placeholder="例如 /mnt/data"
          disabled={!available()}
          value={mountPoint()}
          onInput={(event) => setMountPoint(event.currentTarget.value)}
        />
      </label>
      <label class="sysconfig-check">
        <input
          type="checkbox"
          checked={persist()}
          disabled={!available()}
          onChange={(event) => setPersist(event.currentTarget.checked)}
        />
        <span>同时写入 /etc/fstab（开机自动挂载）</span>
      </label>
      <Show when={persist()}>
        <div class="sysconfig-candidate-persist">
          <label class="field">
            <span class="field-label">文件系统</span>
            <select
              class="field-input"
              disabled={!available()}
              value={fstype()}
              onChange={(event) => setFstype(event.currentTarget.value)}
            >
              <For each={FSTYPES}>{(item) => <option value={item}>{item}</option>}</For>
            </select>
          </label>
          <label class="field">
            <span class="field-label">挂载选项</span>
            <input
              class="field-input"
              type="text"
              autocomplete="off"
              spellcheck={false}
              placeholder="defaults 或 defaults,noatime"
              disabled={!available()}
              value={options()}
              onInput={(event) => setOptions(event.currentTarget.value)}
            />
            <span class="field-help">允许：{OPTION_TOKENS.join('、')}</span>
          </label>
        </div>
      </Show>
      <div class="sysconfig-form-ops">
        <button
          type="button"
          class="btn btn-primary"
          disabled={!available()}
          title={gate().available ? undefined : gate().reason}
          onClick={submit}
        >
          {write.busy() ? '挂载中…' : '挂载'}
        </button>
      </div>
      <BlockedNote gate={gate()} action="挂载设备" />
      <Msg text={write.message()} tone={write.tone()} />

      <ConfirmDialog
        open={pending()}
        title="确认写入开机挂载？"
        message={`将把 ${props.candidate.device} 挂到 ${mountPoint().trim()}（${fstype()}，${options()}）并写入 /etc/fstab。`}
        detail="写错文件系统或选项会导致下次开机挂载失败；插件会回读校验，失败会如实报错。"
        tone="danger"
        confirmText="确认挂载并持久化"
        busy={write.busy()}
        onCancel={() => setPending(false)}
        onConfirm={() => void doMount()}
      />
    </div>
  )
}
