// 终端视图的编解码与小工具：base64（插件数据编码的唯一口径）、流式 UTF-8 解码、
// 历史命令去控制符、时间/体积人话化。迁移自旧 web/terminal.js 的同名 helper。

/** 字节 → 标准 base64；分块编码避免 apply 参数超限。 */
export function b64encode(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(bin)
}

/** 标准 base64 → 字节。 */
export function b64decode(text: string): Uint8Array {
  const bin = atob(text || '')
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

/** 文本 → base64（terminal.write 的 data）。 */
export function encodeText(text: string): string {
  return b64encode(new TextEncoder().encode(text))
}

/** 流式解码一段 base64：容忍被截断的多字节 UTF-8。 */
export function decodeStream(decoder: TextDecoder, b64: string): string {
  return decoder.decode(b64decode(b64), { stream: true })
}

/** 历史条目的可读摘要：剥 ANSI / 控制符，回车显示成 ⏎，超长截断。 */
export function historyText(b64: string): string {
  try {
    let s = new TextDecoder('utf-8').decode(b64decode(b64))
    s = s
      .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
      .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
      .replace(/[\r\n]+/g, ' ⏎ ')
      .replace(/\t/g, ' ')
      .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
    s = s.replace(/\s+/g, ' ').trim()
    if (!s) return '（不可见输入）'
    return s.length > 160 ? s.slice(0, 160) + '…' : s
  } catch {
    return '（这条记录解码失败）'
  }
}

/** 历史条目的原始命令：保留多行，去掉行尾换行（用于填入输入框）。 */
export function historyCommand(b64: string): string {
  try {
    const raw = new TextDecoder('utf-8').decode(b64decode(b64))
    return raw.replace(/\r\n?/g, '\n').replace(/\n+$/, '')
  } catch {
    return ''
  }
}

/** RFC3339 时间 → 本地 HH:MM:SS；解析失败原样返回。 */
export function fmtClock(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return String(iso || '—')
  const p = (v: number): string => (v < 10 ? '0' + v : String(v))
  return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds())
}

/** 字节数 → 人话。 */
export function fmtSize(n: number): string {
  n = Number(n) || 0
  if (n < 1024) return n + ' B'
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KiB'
  if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MiB'
  return (n / 1024 / 1024 / 1024).toFixed(2) + ' GiB'
}

/** 数一段文本的行数（至少 1）。 */
export function countLines(text: string): number {
  let n = 0
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) n++
  return n || 1
}
