// 键盘 → 字节序列：终端语义的按键映射，迁移自旧 web/terminal.js。
// 普通可打印字符不在这里处理（交给 input 事件，IME 合成也走那里）。

/** 基础按键。 */
export const KEYS: Record<string, string> = {
  Enter: '\r',
  Backspace: '\x7f',
  Tab: '\t',
  Escape: '\x1b',
  ArrowUp: '\x1b[A',
  ArrowDown: '\x1b[B',
  ArrowRight: '\x1b[C',
  ArrowLeft: '\x1b[D',
  Home: '\x1b[H',
  End: '\x1b[F',
  Insert: '\x1b[2~',
  Delete: '\x1b[3~',
  PageUp: '\x1b[5~',
  PageDown: '\x1b[6~',
}

/** xterm 传统 F1–F12 序列（F1–F4 走 SS3，F5 起走 CSI 15~…24~）：htop/mc/vim 依赖它们。 */
export const FN: Record<string, string> = {
  F1: '\x1bOP',
  F2: '\x1bOQ',
  F3: '\x1bOR',
  F4: '\x1bOS',
  F5: '\x1b[15~',
  F6: '\x1b[17~',
  F7: '\x1b[18~',
  F8: '\x1b[19~',
  F9: '\x1b[20~',
  F10: '\x1b[21~',
  F11: '\x1b[23~',
  F12: '\x1b[24~',
}

/** Ctrl+方向 / Ctrl+Home|End：按词跳与行首行尾（readline 默认绑定）。 */
export const CTRL_MOD: Record<string, string> = {
  ArrowLeft: '\x1b[1;5D',
  ArrowRight: '\x1b[1;5C',
  ArrowUp: '\x1b[1;5A',
  ArrowDown: '\x1b[1;5B',
  Home: '\x1b[1;5H',
  End: '\x1b[1;5F',
}

/**
 * 把按键事件翻成要发给 PTY 的字节串；返回 null 表示交给 input 事件。
 * 调用方先处理视图级快捷键（Ctrl+Shift+F、Esc 收面板、↑↓ 历史检索）。
 */
export function keyBytes(ev: KeyboardEvent): string | null {
  if (ev.isComposing) return null
  if (ev.shiftKey && ev.key === 'Tab') return '\x1b[Z' // 反向补全
  if (FN[ev.key]) return FN[ev.key] // F1–F12
  if (ev.altKey && !ev.ctrlKey && !ev.metaKey && ev.key.length === 1) return '\x1b' + ev.key // Alt+b/f 按词跳
  if (ev.ctrlKey && !ev.altKey && !ev.metaKey && ev.key === ' ') return '\x00' // Ctrl+Space
  if (ev.ctrlKey && !ev.altKey && !ev.metaKey && CTRL_MOD[ev.key]) return CTRL_MOD[ev.key]
  if (ev.ctrlKey && !ev.altKey && !ev.metaKey && !ev.shiftKey && /^[a-z]$/i.test(ev.key)) {
    return String.fromCharCode(ev.key.toUpperCase().charCodeAt(0) - 64) // Ctrl+A=0x01
  }
  if (ev.ctrlKey && ev.key === '[') return '\x1b'
  if (KEYS[ev.key]) return KEYS[ev.key]
  return null
}
