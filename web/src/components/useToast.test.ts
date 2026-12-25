/// <reference types="node" />
// components/useToast.ts 单元测试：队列顺序、无上限语义、tone / duration、手动关闭与自动消失。
// 用可控虚拟时钟替换 setTimeout / clearTimeout，不依赖真实等待。
import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'

interface Scheduled {
  id: number
  at: number
  delay: number
  cb: () => void
  cancelled: boolean
}

let now = 0
let nextTimerId = 0
let timers: Scheduled[] = []

function installClock(): void {
  now = 0
  nextTimerId = 0
  timers = []
  Object.defineProperty(globalThis, 'setTimeout', {
    value: (cb: () => void, delay = 0) => {
      const id = (nextTimerId += 1)
      timers.push({ id, at: now + delay, delay, cb, cancelled: false })
      return id
    },
    configurable: true,
    writable: true,
  })
  Object.defineProperty(globalThis, 'clearTimeout', {
    value: (id: number) => {
      for (const timer of timers) {
        if (timer.id === id) timer.cancelled = true
      }
    },
    configurable: true,
    writable: true,
  })
}

/** 推进虚拟时钟，按到期时间依次触发尚未取消的定时器。 */
function advance(ms: number): void {
  const target = now + ms
  while (true) {
    const due = timers
      .filter((t) => !t.cancelled && t.at <= target)
      .sort((a, b) => a.at - b.at || a.id - b.id)[0]
    if (!due) break
    now = due.at
    due.cancelled = true
    due.cb()
  }
  now = target
}

installClock()
const { useToast, pushToast, dismissToast } = await import('./useToast.ts')
installClock() // 清掉模块加载期间任何框架内部定时器，保证队列断言只看 useToast 自身
const toastApi = useToast()
const toasts = toastApi.toasts

const createdIds: number[] = []

/** 清空上一用例的队列与定时器，避免模块级 signal 串场。 */
function resetToasts(): void {
  for (const id of [...createdIds]) dismissToast(id)
  createdIds.length = 0
  installClock()
}

function push(message: string, options?: { tone?: 'info' | 'success' | 'warning' | 'error'; duration?: number }): number {
  const id = pushToast(message, options)
  createdIds.push(id)
  return id
}

beforeEach(resetToasts)

describe('队列与 id', () => {
  it('初始队列为空，pushToast 返回严格递增的 id 并按推入顺序保存条目', () => {
    assert.deepEqual(toasts(), [])
    const a = push('已保存')
    const b = push('同步中', { tone: 'warning' })
    const c = push('失败', { tone: 'error' })
    assert.ok(a < b && b < c)
    assert.deepEqual(
      toasts().map((item) => ({ id: item.id, message: item.message, tone: item.tone, duration: item.duration })),
      [
        { id: a, message: '已保存', tone: 'info', duration: 4000 },
        { id: b, message: '同步中', tone: 'warning', duration: 4000 },
        { id: c, message: '失败', tone: 'error', duration: 8000 },
      ],
    )
  })

  it('队列不设硬上限，连续推入 12 条全部按序保留，各自注册一个自动消失定时器', () => {
    for (let i = 1; i <= 12; i += 1) push(`通知 ${i}`)
    assert.equal(toasts().length, 12)
    assert.deepEqual(
      toasts().map((item) => item.message),
      Array.from({ length: 12 }, (_, i) => `通知 ${i + 1}`),
    )
    assert.equal(timers.filter((t) => !t.cancelled).length, 12)
  })

  it('dismissToast 只移除指定条目并取消其定时器，重复关闭或不存在的 id 均为无操作', () => {
    const first = push('第一条')
    const second = push('第二条', { tone: 'error' })
    dismissToast(first)
    assert.deepEqual(toasts().map((item) => item.id), [second])
    assert.equal(timers.filter((t) => !t.cancelled).length, 1)
    dismissToast(first)
    dismissToast(999999999)
    assert.deepEqual(toasts().map((item) => item.id), [second])
    // 快进超过第一条的 4000ms，已取消的定时器不应再影响第二条（8000ms）。
    advance(4000)
    assert.deepEqual(toasts().map((item) => item.id), [second])
    advance(4000)
    assert.deepEqual(toasts(), [])
  })
})

describe('tone 与自动消失', () => {
  it('默认 4000ms，error 默认 8000ms，自定义 duration 按传入值调度', () => {
    push('普通')
    push('警告', { tone: 'warning' })
    push('错误', { tone: 'error' })
    push('成功', { tone: 'success' })
    push('自定义', { duration: 1234 })
    assert.deepEqual(
      timers.map((t) => t.delay),
      [4000, 4000, 8000, 4000, 1234],
    )
    assert.equal(timers[0].at, 4000)
    assert.equal(timers[4].at, 1234)
  })

  it('duration 为 0 不注册定时器，消息常驻直到手动关闭', () => {
    const id = push('常驻提示', { duration: 0 })
    assert.equal(timers.length, 0)
    advance(60_000)
    assert.equal(toasts().length, 1)
    dismissToast(id)
    assert.deepEqual(toasts(), [])
  })

  it('虚拟时钟推进后按到期顺序自动移除，未到期条目仍在队列', () => {
    const short = push('短', { duration: 1000 })
    const long = push('长', { duration: 3000 })
    advance(999)
    assert.deepEqual(toasts().map((item) => item.id), [short, long])
    advance(1)
    assert.deepEqual(toasts().map((item) => item.id), [long])
    advance(1999)
    assert.deepEqual(toasts().map((item) => item.id), [long])
    advance(1)
    assert.deepEqual(toasts(), [])
  })

  it('useToast 快捷方法与模块级 pushToast / dismissToast 共享同一队列与 tone 规则', () => {
    const i = toastApi.info('信息')
    const s = toastApi.success('成功', 500)
    const w = toastApi.warning('注意', 0)
    const e = toastApi.error('出错')
    assert.deepEqual(
      toasts().map((item) => [item.tone, item.duration]),
      [
        ['info', 4000],
        ['success', 500],
        ['warning', 0],
        ['error', 8000],
      ],
    )
    toastApi.dismiss(s)
    assert.deepEqual(toasts().map((item) => item.id), [i, w, e])
    assert.equal(toastApi.push === pushToast, true)
    assert.equal(toastApi.dismiss === dismissToast, true)
  })
})
