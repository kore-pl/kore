// 键浏览：匹配模式 / 类型过滤 / 每页条数 → 服务端分页表格 → 批量删除。
// redis.keyScan 显式带 db，返回一页 + 该库 DBSIZE 总数；不在客户端二次截断。
// 行点击打开键详情；复选框只选中不打开（stopPropagation）。
import { For, Show } from 'solid-js'
import { ConfirmDialog, EmptyState, ErrorState, Loading } from '../../components'
import { fmtInt, fmtTTL } from './api'
import type { RedisController } from './useRedis'

const TYPE_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: '全部类型' },
  { value: 'string', label: 'string' },
  { value: 'hash', label: 'hash' },
  { value: 'list', label: 'list' },
  { value: 'set', label: 'set' },
  { value: 'zset', label: 'zset' },
  { value: 'stream', label: 'stream' },
]

export default function KeysSection(props: { c: RedisController }) {
  const s = () => props.c.state
  const checkedCount = () => props.c.checkedKeys().length
  const allChecked = () => s().keys.length > 0 && s().keys.every((entry) => s().checked[entry.key])
  const nextDisabled = () => !s().hasMore && s().keys.length < s().pageSize

  function runSearch(): void {
    void props.c.runSearch()
  }

  return (
    <section class="panel redis-keys-panel" aria-label="键浏览">
      <div class="panel-head">
        <span class="panel-title">键浏览</span>
        <span class="panel-meta">
          <Show when={s().keysLoaded}>
            <span class="muted">已加载 {fmtInt(s().keys.length)} 个</span>
          </Show>
          <Show when={s().truncated}>
            <span class="redis-truncated">（结果被截断）</span>
          </Show>
          <button type="button" class="btn redis-danger" disabled={checkedCount() === 0} onClick={() => props.c.askDelete()}>
            {checkedCount() ? `删除选中（${checkedCount()}）` : '删除选中'}
          </button>
        </span>
      </div>

      <div class="redis-toolbar">
        <label class="redis-field">
          <span class="redis-label">匹配模式</span>
          <input
            class="redis-input"
            value={s().pattern}
            spellcheck={false}
            aria-label="键匹配模式"
            placeholder="*"
            onInput={(event) => props.c.setPattern(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') runSearch()
            }}
          />
        </label>
        <label class="redis-field redis-type">
          <span class="redis-label">类型</span>
          <select
            class="redis-input redis-type-input"
            aria-label="按类型过滤"
            value={s().keyTypeFilter}
            onChange={(event) => props.c.setTypeFilter(event.currentTarget.value)}
          >
            <For each={TYPE_OPTIONS}>{(item) => <option value={item.value}>{item.label}</option>}</For>
          </select>
        </label>
        <label class="redis-field redis-limit">
          <span class="redis-label">每页</span>
          <input
            class="redis-input redis-limit-input"
            type="number"
            min="1"
            max="200"
            aria-label="每页条数"
            value={String(s().pageSize)}
            onInput={(event) => props.c.setPageSize(Number(event.currentTarget.value))}
            onKeyDown={(event) => {
              if (event.key === 'Enter') runSearch()
            }}
          />
        </label>
        <button type="button" class="btn btn-primary" onClick={runSearch}>
          查询
        </button>
      </div>

      <div class="redis-keys">
        <Show when={s().keysError}>
          <ErrorState
            compact
            title="扫描键失败"
            message={s().keysError}
            hint="检查匹配模式是否合法、Redis 是否仍可连接，然后重试；必要时缩小模式范围。"
            onRetry={() => void props.c.loadKeys()}
          />
        </Show>
        <Show when={!s().keysError && !s().keysLoaded}>
          <Loading inline label="正在扫描键" />
        </Show>
        <Show when={!s().keysError && s().keysLoaded && s().keys.length === 0}>
          <EmptyState
            title={!s().pattern || s().pattern === '*' ? '这个库是空的' : '没有匹配的键'}
            description={
              !s().pattern || s().pattern === '*'
                ? '当前 DB 里一个键也没有；写入数据后这里会自动出现。'
                : `当前匹配「${s().pattern}」没有命中；换个通配符，或清空匹配看全部键。`
            }
            actionText="重新读取键列表"
            onAction={() => void props.c.loadKeys()}
          />
        </Show>
        <Show when={!s().keysError && s().keys.length > 0}>
          <div class="redis-key-host">
            <table class="redis-table">
              <caption class="kore-visually-hidden">当前逻辑库的键列表</caption>
              <thead>
                <tr>
                  <th class="redis-check-cell" scope="col">
                    <label class="redis-check-hit">
                      <input
                        type="checkbox"
                        class="redis-check"
                        aria-label="全选当前页键"
                        checked={allChecked()}
                        onChange={(event) => props.c.toggleCheckAll(event.currentTarget.checked)}
                      />
                    </label>
                  </th>
                  <th scope="col">键名</th>
                  <th scope="col">类型</th>
                  <th scope="col">TTL</th>
                </tr>
              </thead>
              <tbody>
                <For each={s().keys}>
                  {(entry) => {
                    const active = () => s().activeKey?.key === entry.key
                    const checked = () => !!s().checked[entry.key]
                    return (
                      <tr
                        class={['redis-row', { 'is-active': active(), 'is-selected': checked() }]}
                        tabindex={0}
                        aria-current={active() ? 'true' : undefined}
                        onClick={() => void props.c.loadKeyDetail(entry)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault()
                            void props.c.loadKeyDetail(entry)
                          }
                        }}
                      >
                        <td class="redis-check-cell">
                          <label class="redis-check-hit" onClick={(event) => event.stopPropagation()}>
                            <input
                              type="checkbox"
                              class="redis-check"
                              aria-label={`选择键 ${entry.key}`}
                              checked={checked()}
                              onChange={(event) => props.c.toggleChecked(entry.key, event.currentTarget.checked)}
                            />
                          </label>
                        </td>
                        <td class="redis-key" data-label="键名">
                          {entry.key}
                        </td>
                        <td class="redis-type" data-label="类型">
                          {entry.type || '—'}
                        </td>
                        <td class="redis-ttl" data-label="TTL">
                          {fmtTTL(entry.ttl_s)}
                        </td>
                      </tr>
                    )
                  }}
                </For>
              </tbody>
            </table>
          </div>
        </Show>
      </div>

      <Show when={s().keysLoaded && !s().keysError}>
        <div class="redis-keys-more">
          <div class="db-auto-actions redis-key-more">
            <span class="muted">
              第 {s().page} 页 · DB{s().db} 共 {fmtInt(s().totalInDB)} 个键
              {s().keyTypeFilter ? `（已按类型过滤：${s().keyTypeFilter}）` : ''}
            </span>
            <button type="button" class="btn btn-ghost" disabled={s().page <= 1} onClick={() => void props.c.prevPage()}>
              上一页
            </button>
            <button type="button" class="btn btn-ghost" disabled={nextDisabled()} onClick={() => void props.c.nextPage()}>
              下一页
            </button>
            <Show when={s().truncated}>
              <span class="muted">（本次扫描已达上限，可缩小匹配模式）</span>
            </Show>
          </div>
        </div>
      </Show>

      <ConfirmDialog
        open={s().deleteOpen}
        title="删除键"
        tone="danger"
        confirmText="确认删除"
        busy={s().deleteBusy}
        message={
          <>
            <p>
              将删除以下 <strong>{s().deleteKeys.length}</strong> 个键，操作不可恢复：
            </p>
            <ul class="redis-confirm-list">
              <For each={s().deleteKeys}>{(key) => <li>{key}</li>}</For>
            </ul>
            <Show when={s().deleteError}>
              <p class="redis-notice redis-notice-fail" role="alert">
                删除失败：{s().deleteError}
              </p>
            </Show>
          </>
        }
        onConfirm={() => void props.c.confirmDelete()}
        onCancel={() => props.c.cancelDelete()}
      />
    </section>
  )
}
