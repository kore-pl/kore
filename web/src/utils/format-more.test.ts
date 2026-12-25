/// <reference types="node" />
// utils/format.ts 边界特例补测（不重复 format.test.ts 已有 20 例）：
// 无穷大、秒/毫秒分界、选项优先级、四舍五入跨档与负数极值。
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { formatBytes, formatDuration, formatPercent, formatTime } from './format.ts'

describe('format 模块边界特例', () => {
  it('formatPercent / formatDuration 对正负无穷大同样返回「—」', () => {
    assert.equal(formatPercent(Number.POSITIVE_INFINITY), '—')
    assert.equal(formatPercent(Number.NEGATIVE_INFINITY), '—')
    assert.equal(formatDuration(Number.POSITIVE_INFINITY), '—')
    assert.equal(formatDuration(Number.NEGATIVE_INFINITY), '—')
  })

  it('formatBytes 的 -0 视作真实 0，负数超大值同样在 PiB 封顶并保留符号', () => {
    assert.equal(formatBytes(-0), '0 B')
    assert.equal(formatBytes(-Number.MAX_SAFE_INTEGER), '-8 PiB')
  })

  it('formatTime 以 1e12 为秒/毫秒分界，与同刻 Date 输出一致', () => {
    const seconds = 999_999_999_999
    const millis = 1_000_000_000_000
    assert.equal(formatTime(seconds), formatTime(new Date(seconds * 1000)))
    assert.equal(formatTime(millis), formatTime(new Date(millis)))
    assert.notEqual(formatTime(seconds), formatTime(new Date(seconds)))
  })

  it('formatTime 同时给 dateOnly 与 timeOnly 时 dateOnly 优先，seconds:false 不影响 dateOnly', () => {
    const date = new Date(2026, 11, 20, 22, 54, 13)
    assert.equal(formatTime(date, { dateOnly: true, timeOnly: true }), '2026-12-20')
    assert.equal(formatTime(date, { dateOnly: true, seconds: false }), '2026-12-20')
    assert.equal(formatTime(date, { timeOnly: true, seconds: false }), '22:54')
  })

  it('formatTime 负数也是真实时间：数值按秒解释，Date 按毫秒解释', () => {
    const date = new Date(-86_400_000)
    assert.notEqual(formatTime(date), '—')
    assert.equal(
      formatTime(date, { dateOnly: true }),
      `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`,
    )
    // 负数仍走「< 1e12 视为秒」分支，故与同刻 Date(秒*1000) 输出一致。
    assert.equal(formatTime(-86_400), formatTime(new Date(-86_400 * 1000)))
    assert.notEqual(formatTime(date.getTime()), formatTime(date))
  })

  it('formatDuration 四舍五入跨档：999.6ms 进到 1 秒，59999.6ms 进到 1 分', () => {
    assert.equal(formatDuration(999.6), '1 秒')
    assert.equal(formatDuration(59_999.6), '1 分')
  })
})
