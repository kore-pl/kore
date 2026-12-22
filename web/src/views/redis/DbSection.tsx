// 逻辑库区：DB0–DB15 选择器（DbSection）与清空当前库（FlushSection）。
// 后端是无状态短连接：「选库」不是会话状态，而是后续每个键空间调用显式携带 db。
// 清库只发 FLUSHDB ASYNC，必须 confirm 开关 + 逐字短语 + audit_note 三者齐全；
// 面板默认折叠（危险操作下沉三级），展开后才出现确认控件。
import { For, Show } from 'solid-js'
import { fmtInt } from './api'
import type { RedisController } from './useRedis'

export function DbSection(props: { c: RedisController }) {
  const s = () => props.c.state
  return (
    <section class="panel redis-db-panel" aria-label="逻辑库">
      <div class="panel-head">
        <span class="panel-title">逻辑库（DB0–DB15）</span>
        <span class="panel-meta">各库键数 · 点选切换</span>
      </div>
      <div class="redis-dbbar-host">
        <div class="redis-dbbar">
          <span class="redis-db-label">逻辑库</span>
          <div class="redis-db-list" role="tablist" aria-label="逻辑库切换">
            <For each={Array.from({ length: 16 }, (_, index) => index)}>
              {(index) => {
                const count = () => {
                  const hit = s().dbs.find((item) => item.index === index)
                  return hit ? hit.keys : null
                }
                return (
                  <button
                    type="button"
                    id={`redis-db-tab-${index}`}
                    class={['redis-db-chip', { 'is-active': index === s().db }]}
                    role="tab"
                    tabindex={index === s().db ? 0 : -1}
                    aria-selected={index === s().db ? 'true' : 'false'}
                    aria-controls="redis-db-panel"
                    aria-label={`DB${index}${count() === null ? '' : ` · ${fmtInt(count())} 个键`}`}
                    title={count() === null ? undefined : `DB${index} · ${fmtInt(count())} 个键`}
                    onClick={() => void props.c.selectDB(index)}
                    onKeyDown={(event) => {
                      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
                      event.preventDefault()
                      const next = event.key === 'ArrowRight' ? (index + 1) % 16 : (index + 15) % 16
                      void props.c.selectDB(next)
                      document.getElementById(`redis-db-tab-${next}`)?.focus()
                    }}
                  >
                    DB{index}
                    <Show when={count() !== null}>
                      <span class="redis-db-count"> · {fmtInt(count())}</span>
                    </Show>
                  </button>
                )
              }}
            </For>
          </div>
          <Show when={s().dbLoading}>
            <span class="muted">正在读取各库键数…</span>
          </Show>
          <Show when={!s().dbLoading && s().dbError}>
            <span class="redis-db-error">读取库信息失败：{s().dbError}</span>
          </Show>
          <Show when={!s().dbLoading && !s().dbError}>
            <span class="redis-db-summary">
              共 {fmtInt(s().dbTotalKeys)} 个键
              {s().dbConfigured > 0 && s().dbConfigured !== 16 ? `（服务端 databases=${s().dbConfigured}）` : ''}
            </span>
          </Show>
        </div>
      </div>
    </section>
  )
}

export function FlushSection(props: { c: RedisController }) {
  const s = () => props.c.state
  const expected = () => `FLUSHDB ${s().db}`
  const dbKeys = () => {
    const hit = s().dbs.find((item) => item.index === s().db)
    return hit ? hit.keys : null
  }
  const flushReady = () =>
    s().flushConfirm && s().flushText.trim() === expected() && s().flushNote.trim().length >= 2 && !s().flushBusy

  return (
    <details class="panel redis-flush-panel">
      <summary class="panel-head redis-flush-summary">
        <span class="panel-title">清空逻辑库（危险）</span>
        <span class="panel-meta">DB{s().db} · 两级确认 + 审计</span>
      </summary>
      <div class="redis-flush">
        <div class="redis-flush-box">
          <p class="redis-flush-warn">
            将清空 DB{s().db}（当前 {dbKeys() === null ? '未知' : fmtInt(dbKeys())} 个键），操作不可恢复。请确认目标库无误后再继续。
          </p>
          <label class="redis-mgr-check">
            <input
              type="checkbox"
              class="redis-check"
              checked={s().flushConfirm}
              onChange={(event) => props.c.setFlushConfirm(event.currentTarget.checked)}
            />
            <span>我已确认要清空这个逻辑库（第一级确认）</span>
          </label>
          <label class="redis-field">
            <span class="redis-label">请逐字输入「{expected()}」（第二级确认）</span>
            <input
              class="redis-input"
              value={s().flushText}
              placeholder={expected()}
              spellcheck={false}
              onInput={(event) => props.c.setFlushText(event.currentTarget.value)}
            />
          </label>
          <label class="redis-field">
            <span class="redis-label">审计说明（为什么清空，会写入操作审计）</span>
            <input
              class="redis-input"
              value={s().flushNote}
              placeholder="例：清理压测残留数据"
              spellcheck={false}
              onInput={(event) => props.c.setFlushNote(event.currentTarget.value)}
            />
          </label>
          <div class="redis-actions">
            <button type="button" class="btn redis-danger" disabled={!flushReady()} onClick={() => void props.c.runDBFlush()}>
              {s().flushBusy ? '清空中…' : `清空 DB${s().db}`}
            </button>
          </div>
          <p class="redis-set-note">
            清库走 FLUSHDB ASYNC（异步释放，不阻塞主线程）；仅清空当前选中的逻辑库，不影响其它库。
          </p>
          <Show when={s().flushError}>
            <div class="redis-notice redis-notice-fail" role="alert">
              清空失败：{s().flushError}
            </div>
          </Show>
          <Show when={s().flushNotice}>
            <div class="redis-notice redis-notice-ok" role="status">
              {s().flushNotice}
            </div>
          </Show>
        </div>
      </div>
    </details>
  )
}
