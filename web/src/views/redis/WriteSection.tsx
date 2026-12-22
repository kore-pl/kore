// 写入区：写入键（redis.set，类型 + 数据形状 + TTL 预设）与服务端配置
// （redis.serverConfig.get/set：只热改 maxmemory / maxmemory-policy / timeout 三个白名单参数）。
// 前端不让人拼 Redis 命令：类型决定 value 形状，元素数与字节上限由后端校验。
import { For, Show } from 'solid-js'
import { Loading } from '../../components'
import { cfgHint, fmtTTL } from './api'
import type { RedisController } from './useRedis'

const SET_TYPES = [
  { value: 'string', label: '字符串 string', hint: '整段文本，写入即 SET（覆盖原值）' },
  { value: 'hash', label: '哈希 hash', hint: '每行「字段=值」，写入 HSET' },
  { value: 'list', label: '列表 list', hint: '每行一个元素，追加到 RPUSH 尾部' },
  { value: 'set', label: '集合 set', hint: '每行一个成员，SADD' },
  { value: 'zset', label: '有序集合 zset', hint: '每行「成员=分值」，分值必须是数字' },
]

const TTL_PRESETS = [
  { value: 0, label: '不设置过期' },
  { value: 3600, label: '1 小时' },
  { value: 86400, label: '1 天' },
  { value: 604800, label: '7 天' },
]

const MAXMEMORY_POLICIES = [
  'volatile-lru',
  'allkeys-lru',
  'volatile-lfu',
  'allkeys-lfu',
  'volatile-random',
  'allkeys-random',
  'volatile-ttl',
  'noeviction',
]

export default function WriteSection(props: { c: RedisController }) {
  const s = () => props.c.state
  const typeMeta = () => SET_TYPES.find((item) => item.value === s().setType) ?? SET_TYPES[0]
  const placeholder = () => {
    if (s().setType === 'string') return '任意文本'
    if (s().setType === 'hash') return 'name=alice\nage=30'
    if (s().setType === 'zset') return 'alice=1\nbob=2'
    return '每行一个元素'
  }

  return (
    <>
      <section class="panel redis-write-panel" aria-label="写入键">
        <div class="panel-head">
          <span class="panel-title">写入键</span>
          <span class="panel-meta">SET / HSET / RPUSH / SADD / ZADD</span>
        </div>
        <div class="redis-set-form">
          <div class="redis-set-grid">
            <label class="redis-field">
              <span class="redis-label">键名</span>
              <input
                class="redis-input"
                value={s().setKey}
                spellcheck={false}
                placeholder="例如 kore:demo:cache"
                aria-label="新键名"
                onInput={(event) => props.c.setSetKey(event.currentTarget.value)}
              />
            </label>
            <label class="redis-field">
              <span class="redis-label">类型</span>
              <select
                class="redis-input"
                aria-label="写入类型"
                value={s().setType}
                onChange={(event) => props.c.setSetType(event.currentTarget.value)}
              >
                <For each={SET_TYPES}>{(item) => <option value={item.value}>{item.label}</option>}</For>
              </select>
            </label>
            <label class="redis-field">
              <span class="redis-label">过期时间</span>
              <select
                class="redis-input"
                aria-label="过期时间"
                value={String(s().setTTL)}
                onChange={(event) => props.c.setSetTTL(Number(event.currentTarget.value))}
              >
                <For each={TTL_PRESETS}>{(item) => <option value={String(item.value)}>{item.label}</option>}</For>
              </select>
            </label>
          </div>
          <label class="redis-field redis-set-value">
            <span class="redis-label">值 · {typeMeta().hint}</span>
            <textarea
              class="redis-input redis-set-text"
              rows={4}
              spellcheck={false}
              placeholder={placeholder()}
              value={s().setText}
              onInput={(event) => props.c.setSetText(event.currentTarget.value)}
            />
          </label>
          <div class="redis-actions">
            <button type="button" class="btn btn-primary" disabled={s().setBusy} onClick={() => void props.c.runSet()}>
              {s().setBusy ? '写入中…' : '写入'}
            </button>
          </div>
          <p class="redis-set-note">
            写入会覆盖同键的旧值（字符串 SET / 集合增量写）；一次写入的元素数与单值字节由后端上限约束。
            {s().setTTL > 0 ? ` 写入后设置过期：${fmtTTL(s().setTTL)}。` : ''}
          </p>
          <Show when={s().setError}>
            <div class="redis-notice redis-notice-fail" role="alert">
              写入失败：{s().setError}
            </div>
          </Show>
          <Show when={s().setNotice}>
            <div class="redis-notice redis-notice-ok" role="status">
              {s().setNotice}
            </div>
          </Show>
        </div>
      </section>

      <section class="panel redis-cfg-panel" aria-label="服务端配置">
        <div class="panel-head">
          <span class="panel-title">服务端配置</span>
          <span class="panel-meta">maxmemory / maxmemory-policy / timeout</span>
        </div>
        <div class="redis-cfg">
          <Show when={s().cfgError}>
            <div class="redis-notice redis-notice-fail" role="alert">
              服务端配置读取失败：{s().cfgError}。怎么办：{cfgHint(s().cfgError)}
            </div>
          </Show>
          <Show when={!s().cfgError && !s().cfg}>
            <Loading inline label="正在读取服务端配置" />
          </Show>
          <Show when={s().cfgDraft}>
            {(draft) => (
              <>
                <div class="redis-cfg-grid">
                  <label class="redis-field">
                    <span class="redis-label">最大内存 maxmemory</span>
                    <input
                      class="redis-input"
                      value={draft().maxmemory}
                      placeholder="例如 256mb 或 268435456；0 = 不限制"
                      aria-label="最大内存 maxmemory"
                      onInput={(event) => props.c.patchCfgDraft('maxmemory', event.currentTarget.value)}
                    />
                    <span class="redis-set-note">写入后立即生效（CONFIG SET maxmemory）</span>
                  </label>
                  <label class="redis-field">
                    <span class="redis-label">淘汰策略 maxmemory-policy</span>
                    <select
                      class="redis-input"
                      value={draft().maxmemory_policy}
                      aria-label="淘汰策略 maxmemory-policy"
                      onChange={(event) => props.c.patchCfgDraft('maxmemory_policy', event.currentTarget.value)}
                    >
                      <For each={MAXMEMORY_POLICIES}>{(name) => <option value={name}>{name}</option>}</For>
                    </select>
                    <span class="redis-set-note">内存达到上限时按该策略淘汰键</span>
                  </label>
                  <label class="redis-field">
                    <span class="redis-label">空闲超时 timeout</span>
                    <input
                      class="redis-input"
                      value={draft().timeout}
                      placeholder="空闲连接超时秒数；0 = 不断开"
                      aria-label="空闲超时 timeout"
                      onInput={(event) => props.c.patchCfgDraft('timeout', event.currentTarget.value)}
                    />
                    <span class="redis-set-note">客户端空闲多少秒后断开；0 = 不断开</span>
                  </label>
                </div>
                <div class="redis-actions">
                  <button
                    type="button"
                    class="btn btn-primary"
                    disabled={s().cfgBusy}
                    onClick={() => void props.c.saveServerConfig()}
                  >
                    {s().cfgBusy ? '保存中…' : '保存配置'}
                  </button>
                </div>
                <Show when={s().cfgNotice}>
                  <div class="redis-notice redis-notice-ok" role="status">
                    {s().cfgNotice}
                  </div>
                </Show>
                <p class="redis-set-note">
                  只热改三个白名单参数；其它参数请改 redis.conf 并重启。maxmemory 需带单位或字节数，策略见下拉，timeout 为秒。
                </p>
              </>
            )}
          </Show>
        </div>
      </section>
    </>
  )
}
