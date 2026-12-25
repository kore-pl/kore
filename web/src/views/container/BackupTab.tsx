// 备份与空间页签：磁盘占用（diskUsage）+ 备份创建 / 恢复 / 轮转 / 撤销
// + 历史备份列表。写动作统一走 BackupConfirm 二次确认。
import { For, Show } from 'solid-js'
import { EmptyState, ErrorState, Loading } from '../../components'
import { fmtBytes, tt, valueOr } from './api'
import BackupConfirm from './BackupConfirm'
import { baseName } from './useBackup'
import type { BackupKind, BackupSection } from './useBackup'

export default function BackupTab(props: { backup: BackupSection }) {
  const state = () => props.backup.state
  const form = () => props.backup.form

  return (
    <div class="ctr-backup">
      <Show when={state().notice}>
        <div
          class={['ctr-pull-result', state().noticeOk ? 'is-ok' : 'is-fail']}
          role={state().noticeOk ? 'status' : 'alert'}
        >
          <span>{state().notice}</span>
          <button
            type="button"
            class="ctr-notice-close"
            aria-label={tt('common.close', '关闭')}
            onClick={() => props.backup.dismissNotice()}
          >
            ×
          </button>
        </div>
      </Show>
      <Show when={state().resultText}>
        <div class="ctr-backup-result" role="status">
          {state().resultText}
        </div>
      </Show>

      <section class="panel ctr-panel" aria-label={tt('backup.diskTitle', '磁盘占用')}>
        <div class="panel-head">
          <span class="panel-title">{tt('backup.diskTitle', '磁盘占用')}</span>
          <span class="panel-meta">
            <button
              type="button"
              class="btn btn-ghost ctr-mini-btn"
              disabled={state().diskLoading}
              onClick={() => void props.backup.refreshDisk()}
            >
              {state().diskLoading ? tt('common.refreshing', '刷新中…') : tt('common.refresh', '刷新')}
            </button>
          </span>
        </div>
        <div class="ctr-backup-body">
          <Show
            when={state().diskError}
            fallback={
              <Show
                when={state().disk}
                fallback={<Loading label={tt('backup.diskLoading', '正在读取磁盘占用')} minHeight="80px" />}
              >
                {(disk) => (
                  <>
                    <Show when={disk().hint}>
                      <p class="ctr-backup-hint">{disk().hint}</p>
                    </Show>
                    <Show
                      when={disk().entries.length > 0}
                      fallback={
                        <EmptyState
                          compact
                          title={tt('backup.diskEmptyTitle', '暂时没有磁盘占用数据')}
                          description={tt(
                            'backup.diskEmptyDesc',
                            'Docker 尚未返回统计结果，确认引擎运行中后点「刷新」。',
                          )}
                          actionText={tt('common.refresh', '刷新')}
                          onAction={() => void props.backup.refreshDisk()}
                        />
                      }
                    >
                      <div class="ctr-table-wrap">
                        <table class="ctr-table">
                          <thead>
                            <tr>
                              <th scope="col">{tt('backup.col.type', '类别')}</th>
                              <th scope="col">{tt('backup.col.total', '总数')}</th>
                              <th scope="col">{tt('backup.col.active', '使用中')}</th>
                              <th scope="col">{tt('backup.col.size', '占用')}</th>
                              <th scope="col">{tt('backup.col.reclaimable', '可回收')}</th>
                            </tr>
                          </thead>
                          <tbody>
                            <For each={disk().entries}>
                              {(entry) => (
                                <tr>
                                  <td data-label={tt('backup.col.type', '类别')}>{valueOr(entry.type)}</td>
                                  <td data-label={tt('backup.col.total', '总数')} class="ctr-num">
                                    {valueOr(entry.total)}
                                  </td>
                                  <td data-label={tt('backup.col.active', '使用中')} class="ctr-num">
                                    {valueOr(entry.active)}
                                  </td>
                                  <td data-label={tt('backup.col.size', '占用')} class="ctr-num">
                                    {valueOr(entry.size)}
                                  </td>
                                  <td data-label={tt('backup.col.reclaimable', '可回收')} class="ctr-num">
                                    {valueOr(entry.reclaimable)}
                                  </td>
                                </tr>
                              )}
                            </For>
                          </tbody>
                        </table>
                      </div>
                    </Show>
                  </>
                )}
              </Show>
            }
          >
            <ErrorState
              compact
              title={tt('backup.diskErrorTitle', '磁盘占用读取失败')}
              message={state().diskError}
              hint={state().diskHint}
              code={state().diskCode}
              onRetry={() => void props.backup.refreshDisk()}
            />
          </Show>
        </div>
      </section>

      <section class="panel ctr-panel" id="ctr-backup-form" aria-label={tt('backup.createTitle', '创建备份')}>
        <div class="panel-head">
          <span class="panel-title">{tt('backup.createTitle', '创建备份')}</span>
        </div>
        <div class="ctr-backup-body">
          <div class="ctr-backup-form">
            <label class="ctr-field">
              <span>{tt('backup.kindLabel', '备份对象')}</span>
              <select
                value={form().kind}
                aria-label={tt('backup.kindAria', '选择备份对象')}
                onChange={(event) => props.backup.setForm('kind', event.currentTarget.value as BackupKind)}
              >
                <option value="image">{tt('backup.image', '镜像')}</option>
                <option value="volume">{tt('backup.volume', '数据卷')}</option>
              </select>
            </label>
            <label class="ctr-field">
              <span>
                {form().kind === 'image'
                  ? tt('backup.refImageLabel', '镜像名（如 nginx:latest）')
                  : tt('backup.refVolumeLabel', '数据卷名（以字母数字开头）')}
              </span>
              <input
                value={form().ref}
                autocomplete="off"
                placeholder={form().kind === 'image' ? 'nginx:latest' : 'my_data'}
                aria-label={tt('backup.refAria', '备份对象名称')}
                onInput={(event) => props.backup.setForm('ref', event.currentTarget.value)}
              />
            </label>
            <label class="ctr-field">
              <span>
                {tt('backup.helperLabel', '辅助镜像（仅数据卷备份，留空用 alpine:3，需本机已有）')}
              </span>
              <input
                value={form().helperImage}
                autocomplete="off"
                placeholder="alpine:3"
                aria-label={tt('backup.helperAria', '辅助镜像名')}
                onInput={(event) => props.backup.setForm('helperImage', event.currentTarget.value)}
              />
            </label>
            <button
              type="button"
              class="btn btn-primary"
              disabled={state().busy !== '' || form().ref.trim() === ''}
              onClick={() => props.backup.askBackup()}
            >
              {state().busy === 'backup'
                ? tt('backup.creating', '备份中…')
                : tt('backup.create', '创建备份')}
            </button>
          </div>
          <p class="ctr-backup-hint">
            {tt(
              'backup.createHint',
              '备份只保存在 Kore 的备份目录内，不会上传到外部；数据卷备份需要本机已有辅助镜像，插件不会联网拉取。',
            )}
          </p>
        </div>
      </section>

      <section class="panel ctr-panel" aria-label={tt('backup.historyTitle', '历史备份')}>
        <div class="panel-head">
          <span class="panel-title">{tt('backup.historyTitle', '历史备份')}</span>
          <span class="panel-meta">
            <span class="ctr-count">
              {state().loaded && !state().backupsError
                ? tt('backup.count', '共 {n} 份', { n: state().backups.length })
                : ''}
            </span>
            <button
              type="button"
              class="btn btn-ghost ctr-mini-btn"
              disabled={state().loading}
              onClick={() => void props.backup.refreshBackups()}
            >
              {state().loading ? tt('common.refreshing', '刷新中…') : tt('common.refresh', '刷新')}
            </button>
          </span>
        </div>
        <div class="ctr-backup-body">
          <Show
            when={state().backupsError}
            fallback={
              <Show
                when={state().loaded}
                fallback={<Loading label={tt('backup.loading', '正在读取备份列表')} minHeight="80px" />}
              >
                <Show
                  when={state().backups.length > 0}
                  fallback={
                    <EmptyState
                      compact
                      title={tt('backup.emptyTitle', '还没有备份文件')}
                      description={tt(
                        'backup.emptyDesc',
                        '在上方选择镜像或数据卷并点「创建备份」，成功后会列在这里，可随时恢复。',
                      )}
                      actionText={tt('backup.emptyAction', '去创建备份')}
                      onAction={() =>
                        document.getElementById('ctr-backup-form')?.scrollIntoView({ behavior: 'smooth' })
                      }
                    />
                  }
                >
                  <div class="ctr-table-wrap">
                    <table class="ctr-table">
                      <thead>
                        <tr>
                          <th scope="col">{tt('backup.col.kind', '类型')}</th>
                          <th scope="col">{tt('backup.col.file', '文件')}</th>
                          <th scope="col">{tt('backup.col.bytes', '大小')}</th>
                          <th scope="col">{tt('backup.col.created', '时间')}</th>
                          <th scope="col">{tt('col.ops', '操作')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        <For each={state().backups}>
                          {(entry) => (
                            <tr>
                              <td data-label={tt('backup.col.kind', '类型')}>
                                {entry.kind === 'volume'
                                  ? tt('backup.volume', '数据卷')
                                  : tt('backup.image', '镜像')}
                              </td>
                              <td data-label={tt('backup.col.file', '文件')} class="mono">
                                {baseName(entry.file)}
                              </td>
                              <td data-label={tt('backup.col.bytes', '大小')} class="ctr-num">
                                {fmtBytes(entry.bytes)}
                              </td>
                              <td data-label={tt('backup.col.created', '时间')} class="ctr-num">
                                {valueOr(entry.created_at)}
                              </td>
                              <td data-label={tt('col.ops', '操作')}>
                                <div class="ctr-ops">
                                  <button
                                    type="button"
                                    class="btn"
                                    disabled={state().busy !== ''}
                                    onClick={() => props.backup.askRestore(entry, false)}
                                  >
                                    {tt('backup.restore', '恢复')}
                                  </button>
                                  <button
                                    type="button"
                                    class="btn"
                                    disabled={state().busy !== ''}
                                    onClick={() => props.backup.askRestore(entry, true)}
                                  >
                                    {tt('backup.overwrite', '覆盖恢复')}
                                  </button>
                                </div>
                              </td>
                            </tr>
                          )}
                        </For>
                      </tbody>
                    </table>
                  </div>
                </Show>
              </Show>
            }
          >
            <ErrorState
              compact
              title={tt('backup.listErrorTitle', '历史备份读取失败')}
              message={state().backupsError}
              hint={state().backupsHint}
              code={state().backupsCode}
              onRetry={() => void props.backup.refreshBackups()}
            />
          </Show>
        </div>
      </section>

      <section class="panel ctr-panel" aria-label={tt('backup.rotateTitle', '轮转与撤销')}>
        <div class="panel-head">
          <span class="panel-title">{tt('backup.rotateTitle', '轮转与撤销')}</span>
        </div>
        <div class="ctr-backup-body">
          <div class="ctr-backup-form">
            <label class="ctr-field">
              <span>{tt('backup.rotateKindLabel', '轮转对象')}</span>
              <select
                value={form().rotateKind}
                aria-label={tt('backup.rotateKindAria', '选择轮转对象')}
                onChange={(event) =>
                  props.backup.setForm('rotateKind', event.currentTarget.value as '' | BackupKind)
                }
              >
                <option value="">{tt('backup.rotateAll', '镜像与数据卷')}</option>
                <option value="image">{tt('backup.image', '镜像')}</option>
                <option value="volume">{tt('backup.volume', '数据卷')}</option>
              </select>
            </label>
            <label class="ctr-field">
              <span>{tt('backup.keepLabel', '每类保留最新份数（1～200）')}</span>
              <input
                type="number"
                min="1"
                max="200"
                value={String(form().keep)}
                aria-label={tt('backup.keepAria', '保留份数')}
                onInput={(event) => props.backup.setForm('keep', Number(event.currentTarget.value))}
              />
            </label>
            <button
              type="button"
              class="btn"
              disabled={state().busy !== ''}
              onClick={() => props.backup.askRotate()}
            >
              {state().busy === 'rotate'
                ? tt('backup.rotating', '轮转中…')
                : tt('backup.rotate', '轮转旧备份')}
            </button>
          </div>
          <p class="ctr-backup-hint">
            {tt(
              'backup.rotateHint',
              '轮转会把超出保留份数的旧备份移入隔离区而不是直接删除；可按批次撤销移回。',
            )}
          </p>

          <Show when={state().rotations.length > 0}>
            <div class="ctr-backup-rotations">
              <p class="ctr-backup-hint">{tt('backup.rotationList', '最近轮转批次：')}</p>
              <For each={state().rotations}>
                {(item) => (
                  <div class="ctr-backup-rotation">
                    <span class="mono">{item.id}</span>
                    <span class="ctr-backup-hint">
                      {tt('backup.rotationMeta', '{kind} · 移入 {n} 份', {
                        kind: item.kind === 'volume' ? tt('backup.volume', '数据卷') : tt('backup.image', '镜像'),
                        n: item.moved,
                      })}
                    </span>
                    <button
                      type="button"
                      class="btn ctr-mini-btn"
                      disabled={state().busy !== ''}
                      onClick={() => props.backup.askUndo(item.id)}
                    >
                      {state().busy === 'undo'
                        ? tt('backup.undoing', '撤销中…')
                        : tt('backup.undo', '撤销')}
                    </button>
                  </div>
                )}
              </For>
            </div>
          </Show>
        </div>
      </section>

      <BackupConfirm c={props.backup} />
    </div>
  )
}
