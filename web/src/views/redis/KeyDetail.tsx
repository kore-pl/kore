// 键详情：keyInfo（类型/编码/TTL/内存）+ 分类型结构化值编辑（keySet replace）
// + TTL 预设（keyTtl）+ 键管理（keyRename / move / copy）。
// 契约要点：keyInfo 只接受 instance + key（没有 db 参数）；keyValue/keySet/keyTtl 显式带 db。
import { For, Show } from 'solid-js'
import { EmptyState, ErrorState, Loading } from '../../components'
import { fmtBytes, fmtInt, fmtTTL, hintFor, redisWriteHint } from './api'
import type { RedisController } from './useRedis'

const TTL_PRESETS: { seconds: number; label: string }[] = [
  { seconds: 3600, label: '1 小时' },
  { seconds: 86400, label: '1 天' },
  { seconds: 604800, label: '7 天' },
]

const KEY_MGR_OPS = [
  { value: 'rename' as const, label: '重命名' },
  { value: 'move' as const, label: '迁移到其它库' },
  { value: 'copy' as const, label: '复制' },
]

export default function KeyDetail(props: { c: RedisController }) {
  const s = () => props.c.state
  const edit = () => s().edit

  return (
    <section class="panel redis-detail-panel" aria-label="键详情">
      <div class="panel-head">
        <span class="panel-title">键详情</span>
        <span class="panel-meta redis-detail-meta">{s().activeKey?.key ?? ''}</span>
      </div>

      <Show
        when={s().activeKey}
        fallback={
          <EmptyState
            compact
            title="还没有选择键"
            description="在键列表点一个键，这里会显示类型、TTL、值编辑与重命名 / 迁移 / 复制。"
            actionText="刷新键列表"
            onAction={() => void props.c.loadKeys()}
          />
        }
      >
        {(entry) => (
          <>
            <div class="redis-detail">
              <Show when={s().keyInfoError}>
                <div class="redis-notice redis-notice-fail" role="alert">
                  键详情读取失败：{s().keyInfoError}。怎么办：{hintFor(s().keyInfoError)}
                </div>
              </Show>
              <Show when={!s().keyInfoError && !s().keyInfo}>
                <Loading inline label="正在读取键详情" />
              </Show>
              <Show when={s().keyInfo}>
                {(info) => (
                  <>
                    <div class="redis-detail-kv">
                      <span class="redis-detail-label">类型</span>
                      <span class="redis-detail-value">{info().type || '—'}</span>
                      <span class="redis-detail-label">编码</span>
                      <span class="redis-detail-value">{info().encoding || '（服务端未返回）'}</span>
                      <span class="redis-detail-label">TTL</span>
                      <span class="redis-detail-value">{fmtTTL(info().ttl_s)}</span>
                      <span class="redis-detail-label">内存占用</span>
                      <span class="redis-detail-value">{info().memory_bytes > 0 ? fmtBytes(info().memory_bytes) : '—'}</span>
                    </div>
                    <p class="redis-detail-hint">
                      {info().memory_bytes > 0
                        ? '内存占用含键与值的结构与数据（MEMORY USAGE 采样估算）。'
                        : '服务端未返回内存占用（MEMORY USAGE 需 Redis ≥ 4.0）。'}
                    </p>
                  </>
                )}
              </Show>

              <div class="redis-actions">
                <button
                  type="button"
                  class={s().value ? 'btn btn-ghost' : 'btn btn-primary'}
                  onClick={() => void props.c.loadStructuredValue(entry().key)}
                >
                  {s().value ? '重新读取值' : '读取值'}
                </button>
              </div>

              <div class="redis-actions redis-ttl-ops">
                <span class="redis-detail-label">过期时间</span>
                <For each={TTL_PRESETS}>
                  {(preset) => (
                    <button type="button" class="btn btn-ghost" onClick={() => void props.c.runKeyTTL(preset.seconds)}>
                      {preset.label}
                    </button>
                  )}
                </For>
                <button type="button" class="btn btn-ghost" onClick={() => void props.c.runKeyPersist()}>
                  永久（清除过期）
                </button>
              </div>
              <p class="redis-detail-note">{s().valueAsked ? '' : '读取值可能带来大对象传输，默认不自动执行。'}</p>
            </div>

            {/* ── 分类型值：表格化展示 + 行内编辑 + 整体保存 ── */}
            <div class="redis-value">
              <Show when={s().valueError}>
                <ErrorState
                  compact
                  title="读取值失败"
                  message={s().valueError}
                  hint={hintFor(s().valueError)}
                  onRetry={() => void props.c.loadStructuredValue(entry().key)}
                />
              </Show>
              <Show when={!s().valueError && !s().value}>
                <Loading inline label="正在读取值" />
              </Show>
              <Show when={s().value}>
                {(value) => (
                  <>
                    <div class="redis-val-head">
                      <span class="redis-val-type">{value().type}</span>
                      <span class="redis-val-meta">
                        共 {fmtInt(value().length)} 项 · {value().persistent ? '永不过期' : `TTL ${fmtTTL(value().ttl_s)}`}
                      </span>
                      <Show when={value().truncated}>
                        <span class="db-truncated">集合类最多显示前 100 项</span>
                      </Show>
                    </div>

                    <Show
                      when={edit()}
                      fallback={<div class="muted">该类型暂不支持可视化编辑，仅展示。</div>}
                    >
                      {(model) => (
                        <>
                          <Show
                            when={value().type === 'string'}
                            fallback={
                              <div class="redis-key-host">
                                <table class="redis-table redis-edit-table">
                                  <thead>
                                    <tr>
                                      <th scope="col">
                                        {value().type === 'hash' ? '字段' : value().type === 'zset' ? '成员' : '#'}
                                      </th>
                                      <th scope="col">
                                        {value().type === 'hash' ? '值' : value().type === 'zset' ? '分值' : '值'}
                                      </th>
                                      <th class="redis-edit-ops" scope="col">
                                        操作
                                      </th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    <Show when={model().rows.length === 0}>
                                      <tr>
                                        <td class="panel-empty" colspan={3}>
                                          （空）点「＋ 新增一行」开始编辑
                                        </td>
                                      </tr>
                                    </Show>
                                    <For each={model().rows}>
                                      {(row, index) => (
                                        <tr>
                                          <td data-label={value().type === 'hash' ? '字段' : value().type === 'zset' ? '成员' : '#'}>
                                            <Show
                                              when={value().type === 'hash' || value().type === 'zset'}
                                              fallback={<span class="redis-edit-index">{index() + 1}</span>}
                                            >
                                              <input
                                                class="redis-input redis-edit-input"
                                                value={row.left}
                                                spellcheck={false}
                                                aria-label={`${value().type === 'hash' ? '字段' : '成员'} ${index() + 1}`}
                                                onInput={(event) =>
                                                  props.c.patchEditRow(index(), 'left', event.currentTarget.value)
                                                }
                                              />
                                            </Show>
                                          </td>
                                          <td data-label={value().type === 'zset' ? '分值' : '值'}>
                                            <input
                                              class="redis-input redis-edit-input"
                                              value={value().type === 'list' || value().type === 'set' ? row.left : row.right}
                                              spellcheck={false}
                                              aria-label={`值 ${index() + 1}`}
                                              onInput={(event) =>
                                                props.c.patchEditRow(
                                                  index(),
                                                  value().type === 'list' || value().type === 'set' ? 'left' : 'right',
                                                  event.currentTarget.value,
                                                )
                                              }
                                            />
                                          </td>
                                          <td class="redis-edit-ops" data-label="操作">
                                            <button
                                              type="button"
                                              class="btn btn-ghost redis-edit-del"
                                              onClick={() => props.c.removeEditRow(index())}
                                            >
                                              删除
                                            </button>
                                          </td>
                                        </tr>
                                      )}
                                    </For>
                                  </tbody>
                                </table>
                              </div>
                            }
                          >
                            <label class="redis-field redis-val-string">
                              <span class="redis-label">字符串值</span>
                              <textarea
                                class="redis-input redis-set-text"
                                rows={4}
                                spellcheck={false}
                                value={model().text}
                                onInput={(event) => props.c.patchEditText(event.currentTarget.value)}
                              />
                            </label>
                          </Show>

                          <div class="redis-actions">
                            <Show when={value().type !== 'string'}>
                              <button type="button" class="btn btn-ghost" onClick={() => props.c.addEditRow()}>
                                ＋ 新增一行
                              </button>
                            </Show>
                            <button
                              type="button"
                              class="btn btn-primary"
                              disabled={s().editBusy}
                              onClick={() => void props.c.saveValue()}
                            >
                              {s().editBusy ? '保存中…' : '保存修改'}
                            </button>
                          </div>
                          <p class="redis-set-note">保存会用表格内容整体替换该键（先删后建），不做增量合并。</p>
                        </>
                      )}
                    </Show>

                    <Show when={s().editError}>
                      <div class="redis-notice redis-notice-fail" role="alert">
                        保存失败：{s().editError}。怎么办：{redisWriteHint(s().editError)}
                      </div>
                    </Show>
                    <Show when={s().editNotice}>
                      <div class="redis-notice redis-notice-ok" role="status">
                        {s().editNotice}
                      </div>
                    </Show>
                  </>
                )}
              </Show>
            </div>

            {/* ── 键管理：重命名 / 迁移 / 复制 ── */}
            <div class="redis-key-mgr">
              <div class="redis-mgr">
                <span class="redis-detail-label">键管理 · 重命名 / 迁移 / 复制</span>
                <div class="redis-mgr-src">源键：{entry().key}</div>
                <div class="redis-actions redis-mgr-ops" role="group" aria-label="键管理操作">
                  <For each={KEY_MGR_OPS}>
                    {(op) => (
                      <button
                        type="button"
                        class={s().keyMgrOp === op.value ? 'btn btn-primary' : 'btn btn-ghost'}
                        aria-pressed={s().keyMgrOp === op.value ? 'true' : 'false'}
                        onClick={() => props.c.setKeyMgrOp(op.value)}
                      >
                        {op.label}
                      </button>
                    )}
                  </For>
                </div>

                <div class="redis-mgr-grid">
                  <Show
                    when={s().keyMgrOp === 'move'}
                    fallback={
                      <label class="redis-field">
                        <span class="redis-label">{s().keyMgrOp === 'rename' ? '新键名' : '复制目标键名'}</span>
                        <input
                          class="redis-input"
                          value={s().keyMgrTarget}
                          spellcheck={false}
                          placeholder={s().keyMgrOp === 'rename' ? '例如 kore:demo:renamed' : '例如 kore:demo:copy'}
                          aria-label={s().keyMgrOp === 'rename' ? '新键名' : '复制目标键名'}
                          onInput={(event) => props.c.setKeyMgrTarget(event.currentTarget.value)}
                        />
                      </label>
                    }
                  >
                    <label class="redis-field">
                      <span class="redis-label">目标库编号</span>
                      <input
                        class="redis-input"
                        type="number"
                        min="0"
                        max="1024"
                        value={String(s().keyMgrDB)}
                        aria-label="目标库编号"
                        onInput={(event) => props.c.setKeyMgrDB(Number(event.currentTarget.value))}
                      />
                    </label>
                  </Show>
                  <Show when={s().keyMgrOp === 'copy'}>
                    <label class="redis-field">
                      <span class="redis-label">目标库（留空 = 同库）</span>
                      <input
                        class="redis-input"
                        type="number"
                        min="0"
                        max="1024"
                        value={s().keyMgrCopyDB}
                        placeholder="例如 1"
                        aria-label="复制目标库（留空 = 同库）"
                        onInput={(event) => props.c.setKeyMgrCopyDB(event.currentTarget.value)}
                      />
                    </label>
                  </Show>
                </div>

                <Show when={s().keyMgrOp !== 'move'}>
                  <label class="redis-mgr-check">
                    <input
                      type="checkbox"
                      class="redis-check"
                      checked={s().keyMgrConfirm}
                      onChange={(event) => props.c.setKeyMgrConfirm(event.currentTarget.checked)}
                    />
                    <span>目标键已存在时允许覆盖（不可恢复，需再次确认）</span>
                  </label>
                </Show>

                <button
                  type="button"
                  class="btn btn-primary"
                  disabled={s().keyMgrBusy}
                  onClick={() => void props.c.runKeyManage()}
                >
                  {s().keyMgrBusy ? '处理中…' : '执行'}
                </button>

                <p class="redis-set-note">
                  {s().keyMgrOp === 'move'
                    ? '把键从当前库移到目标库；目标库已有同名键时不会覆盖，只提示未迁移。'
                    : s().keyMgrOp === 'rename'
                      ? '默认不覆盖已有键；重命名是 O(1) 操作。'
                      : '默认不覆盖已有键；复制整个键值，大键可能阻塞主线程，请谨慎。'}
                </p>
                <Show when={s().keyMgrError}>
                  <div class="redis-notice redis-notice-fail" role="alert">
                    操作失败：{s().keyMgrError}。怎么办：{redisWriteHint(s().keyMgrError)}
                  </div>
                </Show>
                <Show when={s().keyMgrNotice}>
                  <div class="redis-notice redis-notice-ok" role="status">
                    {s().keyMgrNotice}
                  </div>
                </Show>
              </div>
            </div>
          </>
        )}
      </Show>
    </section>
  )
}
