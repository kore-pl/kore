/// <reference types="node" />
// utils/format.ts 单元测试：空值 / 边界（0、负数、超大数、非法日期）。
// 运行：pnpm -C web test（node --test + 原生类型剥离，零新增依赖）。
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { formatBytes, formatDuration, formatPercent, formatTime } from './format.ts'

describe('formatBytes', () => {
  it('空值一律返回「—」，不用 0 冒充数据', () => {
    assert.equal(formatBytes(undefined), '—')
    assert.equal(formatBytes(null), '—')
    assert.equal(formatBytes(Number.NaN), '—')
    assert.equal(formatBytes(Number.POSITIVE_INFINITY), '—')
    assert.equal(formatBytes(Number.NEGATIVE_INFINITY), '—')
  })

  it('0 是真实数据，显示 0 B 而不是「—」', () => {
    assert.equal(formatBytes(0), '0 B')
  })

  it('字节单位不带小数，其余单位按 1024 进制并去掉尾随 0', () => {
    assert.equal(formatBytes(512), '512 B')
    assert.equal(formatBytes(1023), '1023 B')
    assert.equal(formatBytes(1024), '1 KiB')
    assert.equal(formatBytes(1536), '1.5 KiB')
    assert.equal(formatBytes(1024 * 1024), '1 MiB')
    assert.equal(formatBytes(1024 * 1024 * 1024), '1 GiB')
  })

  it('负数保留符号', () => {
    assert.equal(formatBytes(-512), '-512 B')
    assert.equal(formatBytes(-1536), '-1.5 KiB')
  })

  it('超大数进到最大单位 PiB 且不溢出', () => {
    const pib = 1024 ** 5
    assert.equal(formatBytes(pib), '1 PiB')
    assert.equal(formatBytes(pib * 2048), '2048 PiB')
    // 2^53-1 ≈ 8 PiB（最大单位封顶，不继续进位）
    assert.equal(formatBytes(Number.MAX_SAFE_INTEGER), '8 PiB')
  })

  it('decimals 控制小数位', () => {
    assert.equal(formatBytes(1536, 0), '2 KiB')
    assert.equal(formatBytes(1536, 2), '1.5 KiB')
    assert.equal(formatBytes(1234, 2), '1.21 KiB')
  })
})

describe('formatPercent', () => {
  it('空值返回「—」', () => {
    assert.equal(formatPercent(undefined), '—')
    assert.equal(formatPercent(null), '—')
    assert.equal(formatPercent(Number.NaN), '—')
  })

  it('0 与负数照常格式化', () => {
    assert.equal(formatPercent(0), '0%')
    assert.equal(formatPercent(-0), '0%')
    assert.equal(formatPercent(-12.345), '-12.3%')
  })

  it('默认 1 位小数并去掉尾随 0', () => {
    assert.equal(formatPercent(12.345), '12.3%')
    assert.equal(formatPercent(12), '12%')
    assert.equal(formatPercent(100), '100%')
  })

  it('超大数与自定义小数位', () => {
    assert.equal(formatPercent(123456.789), '123456.8%')
    assert.equal(formatPercent(12.345, 2), '12.35%')
    assert.equal(formatPercent(12.345, 0), '12%')
  })
})

describe('formatTime', () => {
  it('空值 / 非法日期返回「—」', () => {
    assert.equal(formatTime(undefined), '—')
    assert.equal(formatTime(null), '—')
    assert.equal(formatTime(''), '—')
    assert.equal(formatTime('not-a-date'), '—')
    assert.equal(formatTime(Number.NaN), '—')
    assert.equal(formatTime(Number.POSITIVE_INFINITY), '—')
    assert.equal(formatTime(new Date('invalid')), '—')
  })

  it('Date 按本地时间格式化', () => {
    assert.equal(formatTime(new Date(2026, 11, 20, 22, 54, 13)), '2026-12-20 22:54:13')
  })

  it('数字时间戳：< 1e12 视为秒，否则毫秒', () => {
    const date = new Date(2026, 0, 2, 3, 4, 5)
    const ms = date.getTime()
    assert.equal(formatTime(ms), '2026-01-02 03:04:05')
    assert.equal(formatTime(Math.floor(ms / 1000)), '2026-01-02 03:04:05')
    assert.ok(ms >= 1e12)
  })

  it('RFC3339 字符串可解析', () => {
    const local = new Date(2026, 5, 1, 12, 30, 45)
    // 用本地时间生成 RFC3339，避免测试依赖 VM 时区。
    const offsetMinutes = -local.getTimezoneOffset()
    const sign = offsetMinutes >= 0 ? '+' : '-'
    const abs = Math.abs(offsetMinutes)
    const rfc = `2026-06-01T12:30:45${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`
    assert.equal(formatTime(rfc), '2026-06-01 12:30:45')
  })

  it('dateOnly / timeOnly / seconds:false', () => {
    const date = new Date(2026, 11, 20, 22, 54, 13)
    assert.equal(formatTime(date, { dateOnly: true }), '2026-12-20')
    assert.equal(formatTime(date, { timeOnly: true }), '22:54:13')
    assert.equal(formatTime(date, { seconds: false }), '2026-12-20 22:54')
    assert.equal(formatTime(date, { timeOnly: true, seconds: false }), '22:54')
  })

  it('0 时间戳按秒解释为 1970（不是空值）', () => {
    assert.notEqual(formatTime(0), '—')
    assert.match(formatTime(0), /^1970-01-01 /)
  })
})

describe('formatDuration', () => {
  it('空值返回「—」', () => {
    assert.equal(formatDuration(undefined), '—')
    assert.equal(formatDuration(null), '—')
    assert.equal(formatDuration(Number.NaN), '—')
  })

  it('0 与负数：0 显示 0 毫秒，负数夹到 0', () => {
    assert.equal(formatDuration(0), '0 毫秒')
    assert.equal(formatDuration(-500), '0 毫秒')
  })

  it('各量级切换边界', () => {
    assert.equal(formatDuration(999), '999 毫秒')
    assert.equal(formatDuration(1000), '1 秒')
    assert.equal(formatDuration(1500), '1.5 秒')
    assert.equal(formatDuration(59_900), '59.9 秒')
    assert.equal(formatDuration(60_000), '1 分')
    assert.equal(formatDuration(90_000), '1 分 30 秒')
    assert.equal(formatDuration(3_600_000), '1 小时')
    assert.equal(formatDuration(5_400_000), '1 小时 30 分')
    assert.equal(formatDuration(86_400_000), '1 天')
    assert.equal(formatDuration(90_000_000), '1 天 1 小时')
  })

  it('超大时长不回绕', () => {
    assert.equal(formatDuration(365 * 86_400_000), '365 天')
  })
})
