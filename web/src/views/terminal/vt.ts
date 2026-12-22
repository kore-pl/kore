// VT/ANSI 子集渲染引擎：从旧 web/terminal.js 的 Term 原型迁移为 TypeScript 类。
// 为什么不是 xterm.js：旧版为零构建原生前端，引入 xterm.js 要新增 vendor 资产与多付
// 70–90 KiB gzip；这里按同一份终端协议契约实现等价子集，保持零依赖。
// 覆盖：CR/LF/BS/HT · CSI A B C D E F G H f d J K L M P S T X @ ` · SGR 0/1/3/4/7/22/23/24/27/
// 30-37/38;5;n/38;2;r;g;b/39/40-47/48;5;n/49/90-97/100-107 · DECSTBM(r) · 备用屏（?1049/?47/?1047）
// · 光标显隐(?25) · 保存/恢复光标（s/u · ESC 7/8）· DECAWM(?7) · OSC 丢弃（标题/超链接）。
// 不做：鼠标报告、字符集切换、图片协议——忽略而非报错。
// 屏幕模型：固定 rows×cols 网格 + 独立滚动历史；历史行滚出即不可变（签名缓存），重绘只碰变动行。

/** 回看缓冲上限（行）：够翻一次 ls -lR 或一次编译日志。 */
export const HIST_MAX = 2000

interface Attr {
  f: string
  b: string
  a: string
}

interface Cell {
  c: string
  f: string
  b: string
  a: string
}

type Line = (Cell | null)[]

interface SavedCursor {
  row: number
  col: number
  attr: Attr
}

interface AltScreen {
  grid: Line[]
  row: number
  col: number
  top: number
  bottom: number
}

// 16 基础色映射到主壳令牌：深浅主题随 data-kore-effective 自动切换。
const FG16: Record<number, string> = {
  30: 'var(--kore-text-3)',
  31: 'var(--kore-danger)',
  32: 'var(--kore-success)',
  33: 'var(--kore-warning)',
  34: 'var(--kore-info)',
  35: 'var(--kore-term-magenta)',
  36: 'var(--kore-term-cyan)',
  37: 'var(--kore-text-1)',
  90: 'var(--kore-text-3)',
  91: 'var(--kore-danger)',
  92: 'var(--kore-success)',
  93: 'var(--kore-warning)',
  94: 'var(--kore-info)',
  95: 'var(--kore-term-magenta)',
  96: 'var(--kore-term-cyan)',
  97: 'var(--kore-text-1)',
  40: 'var(--kore-bg-2)',
  41: 'var(--kore-danger)',
  42: 'var(--kore-success)',
  43: 'var(--kore-warning)',
  44: 'var(--kore-info)',
  45: 'var(--kore-term-magenta)',
  46: 'var(--kore-term-cyan)',
  47: 'var(--kore-text-2)',
  100: 'var(--kore-bg-2)',
  101: 'var(--kore-danger)',
  102: 'var(--kore-success)',
  103: 'var(--kore-warning)',
  104: 'var(--kore-info)',
  105: 'var(--kore-term-magenta)',
  106: 'var(--kore-term-cyan)',
  107: 'var(--kore-text-1)',
}

// xterm-256 色立方体的 6 档亮度（业界同源公式）。
const CUBE = [0, 95, 135, 175, 215, 255]

function rgb(r: number, g: number, b: number): string {
  function h(v: number): string {
    v = Math.max(0, Math.min(255, Number(v) || 0))
    return (v < 16 ? '0' : '') + v.toString(16)
  }
  return '#' + h(r) + h(g) + h(b)
}

/** 256 色调色板：<16 走 CSS 令牌，其余按标准立方体 / 灰阶算 hex。 */
function c256(n: number): string | number {
  n = Number(n) || 0
  if (n < 16) return n
  if (n < 232) {
    const i = n - 16
    return rgb(CUBE[Math.floor(i / 36) % 6], CUBE[Math.floor(i / 6) % 6], CUBE[i % 6])
  }
  const g = 8 + (n - 232) * 10
  return rgb(g, g, g)
}

/** 终端屏幕：字符网格 + 滚动历史 + 增量 DOM 重绘。 */
export class Term {
  cols: number
  rows: number
  /** 已渲染的行节点（与 ps 一一对应，增量重绘用）。 */
  pn: HTMLElement[]
  /** 行签名缓存。 */
  ps: string[]
  grid: Line[]
  hsig: string[]
  hist: Line[]
  row: number
  col: number
  top: number
  bottom: number
  attr: Attr
  wrapnext: boolean
  wrap: boolean
  cursor: boolean
  state: number
  buf: string
  saved: SavedCursor | null
  alt: AltScreen | null

  constructor(cols = 80, rows = 24) {
    this.cols = cols
    this.rows = rows
    this.pn = []
    this.ps = []
    this.grid = []
    this.hsig = []
    this.hist = []
    this.row = 0
    this.col = 0
    this.top = 0
    this.bottom = rows - 1
    this.attr = { f: '', b: '', a: '' }
    this.wrapnext = false
    this.wrap = true
    this.cursor = true
    this.state = 0
    this.buf = ''
    this.saved = null
    this.alt = null
    this.resetAll()
  }

  blank(): Line {
    const line: Line = []
    for (let i = 0; i < this.cols; i++) line.push(null)
    return line
  }

  resetAll(): void {
    this.grid = []
    for (let i = 0; i < this.rows; i++) this.grid.push(this.blank())
    this.hsig = []
    this.hist = []
    this.row = 0
    this.col = 0
    this.top = 0
    this.bottom = this.rows - 1
    this.attr = { f: '', b: '', a: '' }
    this.wrapnext = false
    this.wrap = true
    this.cursor = true
    this.state = 0
    this.buf = ''
    this.saved = null
    this.alt = null
    this.pn = []
    this.ps = []
  }

  /** 行签名：内容 + 样式 +（光标行）光标列；历史行算一次即缓存。 */
  sigOf(line: Line, curCol: number): string {
    let s = ''
    let last = -1
    for (let i = 0; i < line.length; i++) if (line[i]) last = i
    for (let i = 0; i <= last; i++) {
      const cell = line[i]
      if (!cell) {
        s += ' '
        continue
      }
      s += cell.c + '\u0001' + cell.f + '\u0001' + cell.b + '\u0001' + cell.a
    }
    return curCol >= 0 ? s + '\u0002' + curCol : s
  }

  /** 一行 → DOM：同样式的连续字符合并进一个 span，光标单独成块。 */
  lineNode(line: Line, curCol: number): HTMLElement {
    const d = document.createElement('div')
    d.className = 'term-line'
    let last = -1
    for (let i = 0; i < line.length; i++) if (line[i]) last = i
    if (curCol > last) last = curCol
    let run = ''
    let st: string | null = null
    let sig = ''
    function flush(): void {
      if (!run) return
      const n = document.createElement('span')
      if (sig) n.setAttribute('style', sig)
      n.textContent = run
      d.appendChild(n)
      run = ''
    }
    for (let i = 0; i <= last; i++) {
      const cell = line[i]
      const f = cell ? cell.f : ''
      const b = cell ? cell.b : ''
      const a = cell ? cell.a : ''
      const next =
        (f ? 'color:' + f + ';' : '') +
        (b ? 'background-color:' + b + ';' : '') +
        (a.indexOf('b') >= 0 ? 'font-weight:700;' : '') +
        (a.indexOf('i') >= 0 ? 'font-style:italic;' : '') +
        (a.indexOf('u') >= 0 ? 'text-decoration:underline;' : '') +
        (a.indexOf('r') >= 0 ? 'filter:invert(1);' : '')
      if (i === curCol) {
        // 光标：块状，压在字符上（vim 里就是那个方块）。
        flush()
        const cur = document.createElement('span')
        cur.className = 'term-cursor'
        cur.textContent = cell && cell.c !== ' ' ? cell.c : ' '
        d.appendChild(cur)
        st = null
        sig = ''
        continue
      }
      if (next !== st) {
        flush()
        st = next
        sig = next
      }
      run += cell ? cell.c : ' '
    }
    flush()
    if (!d.childNodes.length) d.appendChild(document.createTextNode(' '))
    return d
  }

  /** 增量重绘：先按长度裁头（历史满时滚出 1 行），再做公共前缀/后缀对齐，只替换变动行。 */
  paint(pre: HTMLElement): void {
    const lines = this.hist.concat(this.grid)
    const sigs: string[] = []
    const curAbs = this.hist.length + this.row
    for (let i = 0; i < this.hist.length; i++) sigs.push(this.hsig[i])
    for (let i = 0; i < this.grid.length; i++) {
      sigs.push(this.sigOf(this.grid[i], this.hist.length + i === curAbs && this.cursor ? this.col : -1))
    }
    while (this.pn.length > sigs.length) {
      const gone = this.pn.shift()
      if (gone) pre.removeChild(gone)
      this.ps.shift()
    }
    if (!this.ps.length) {
      // 全量重建前先清旧行：resize()/新 Term 会清空 pn，只靠 append 会把旧行留在屏幕里。
      while (pre.firstChild) pre.removeChild(pre.firstChild)
      for (let i = 0; i < sigs.length; i++) {
        const node = this.lineNode(lines[i], i === curAbs && this.cursor ? this.col : -1)
        pre.appendChild(node)
        this.pn.push(node)
        this.ps.push(sigs[i])
      }
      return
    }
    let head = 0
    let tail = 0
    const n = Math.min(this.ps.length, sigs.length)
    while (head < n && this.ps[head] === sigs[head]) head++
    while (tail < n - head && this.ps[this.ps.length - 1 - tail] === sigs[sigs.length - 1 - tail]) tail++
    const mid = this.ps.length - tail
    const ref = this.pn[mid] || null
    for (let i = head; i < mid; i++) {
      const node = this.pn[i]
      if (node) pre.removeChild(node)
    }
    const fresh: HTMLElement[] = []
    for (let i = head; i < sigs.length - tail; i++) {
      const nd = this.lineNode(lines[i], i === curAbs && this.cursor ? this.col : -1)
      pre.insertBefore(nd, ref)
      fresh.push(nd)
    }
    this.pn = this.pn.slice(0, head).concat(fresh, this.pn.slice(mid))
    this.ps = this.ps.slice(0, head).concat(sigs.slice(head, sigs.length - tail), this.ps.slice(mid))
  }

  /** 复制用：历史 + 屏幕，行尾空白裁掉。 */
  text(): string {
    const out: string[] = []
    const arr = this.hist.concat(this.grid)
    for (const line of arr) {
      let s = ''
      for (let j = 0; j < line.length; j++) s += line[j] ? line[j]!.c : ' '
      out.push(s.replace(/\s+$/, ''))
    }
    while (out.length && !out[out.length - 1]) out.pop()
    return out.join('\n')
  }

  put(ch: string): void {
    if (this.wrapnext) {
      this.wrapnext = false
      if (this.wrap) {
        this.col = 0
        this.lineFeed()
      }
    }
    this.grid[this.row][this.col] = { c: ch, f: this.attr.f, b: this.attr.b, a: this.attr.a }
    if (this.col >= this.cols - 1) this.wrapnext = true
    else this.col++
  }

  lineFeed(): void {
    if (this.row === this.bottom) this.scrollUp(1)
    else if (this.row < this.rows - 1) this.row++
  }

  scrollUp(n: number): void {
    n = Math.max(1, n | 0)
    while (n--) {
      const line = this.grid[this.top]
      // 全屏上滚才进历史（备用屏不进）。
      if (this.top === 0 && this.bottom === this.rows - 1 && !this.alt) {
        this.hist.push(line)
        this.hsig.push(this.sigOf(line, -1))
        if (this.hist.length > HIST_MAX) {
          this.hist.shift()
          this.hsig.shift()
        }
      }
      this.grid.splice(this.top, 1)
      this.grid.splice(this.bottom, 0, this.blank())
    }
  }

  scrollDown(n: number): void {
    n = Math.max(1, n | 0)
    while (n--) {
      this.grid.splice(this.bottom, 1)
      this.grid.splice(this.top, 0, this.blank())
    }
  }

  clear(all: boolean): void {
    for (let i = 0; i < this.rows; i++) this.grid[i] = this.blank()
    this.row = this.top
    this.col = 0
    this.wrapnext = false
    if (all) {
      this.hist = []
      this.hsig = []
    }
  }

  sgr(parts: string[]): void {
    let a = this.attr
    if (!parts.length) {
      this.attr = { f: '', b: '', a: '' }
      return
    }
    for (let i = 0; i < parts.length; i++) {
      const n = Number(parts[i] === '' ? 0 : parts[i])
      if (n === 0) {
        a = this.attr = { f: '', b: '', a: '' }
        continue
      }
      if (n === 1) {
        if (a.a.indexOf('b') < 0) a.a += 'b'
        continue
      }
      if (n === 3) {
        if (a.a.indexOf('i') < 0) a.a += 'i'
        continue
      }
      if (n === 4) {
        a.a += 'u'
        continue
      }
      if (n === 7) {
        a.a += 'r'
        continue
      }
      if (n === 22) {
        a.a = a.a.replace(/b/g, '')
        continue
      }
      if (n === 23) {
        a.a = a.a.replace(/i/g, '')
        continue
      }
      if (n === 24) {
        a.a = a.a.replace(/u/g, '')
        continue
      }
      if (n === 27) {
        a.a = a.a.replace(/r/g, '')
        continue
      }
      if (n === 39) {
        a.f = ''
        continue
      }
      if (n === 49) {
        a.b = ''
        continue
      }
      if (n === 38 || n === 48) {
        // 扩展色：38;5;n / 38;2;r;g;b
        const key = n === 38 ? 'f' : 'b'
        if (Number(parts[i + 1]) === 5) {
          a[key] = String(c256(Number(parts[i + 2])))
          i += 2
        } else if (Number(parts[i + 1]) === 2) {
          a[key] = rgb(Number(parts[i + 2]), Number(parts[i + 3]), Number(parts[i + 4]))
          i += 4
        }
        continue
      }
      if (FG16[n] !== undefined) {
        if (n >= 40 && n < 50) a.b = FG16[n]
        else if (n >= 100) a.b = FG16[n]
        else a.f = FG16[n]
      }
    }
  }

  csi(params: string, final: string): void {
    const raw = String(params || '')
    const priv = /^[?>!]/.test(raw) ? raw.charAt(0) : ''
    const body = raw.replace(/^[?>!]/, '')
    const parts = body === '' ? [] : body.split(';')
    const num = (k: number, dft: number): number => {
      const v = Number(parts[k])
      return Number.isNaN(v) || v === 0 ? dft : v
    }
    if (final === 'm') {
      this.sgr(parts)
      return
    }
    if (final === 'h' || final === 'l') {
      // 模式设置：只认与本引擎相关的几个。
      const on = final === 'h'
      for (let i = 0; i < parts.length; i++) {
        const mode = Number(parts[i])
        if (priv !== '?') {
          if (mode === 7) this.wrap = on
          continue
        }
        if (mode === 25) this.cursor = on
        else if (mode === 7) this.wrap = on
        else if (mode === 1049 || mode === 1047 || mode === 47) {
          // 备用屏：vim/htop 的全屏画布。
          if (on && !this.alt) {
            this.alt = { grid: this.grid, row: this.row, col: this.col, top: this.top, bottom: this.bottom }
            this.grid = []
            for (let k = 0; k < this.rows; k++) this.grid.push(this.blank())
            this.row = 0
            this.col = 0
            this.top = 0
            this.bottom = this.rows - 1
          } else if (!on && this.alt) {
            this.grid = this.alt.grid
            this.row = this.alt.row
            this.col = this.alt.col
            this.top = this.alt.top
            this.bottom = this.alt.bottom
            this.alt = null
          }
        } else if (mode === 1048) {
          if (on) this.saveCursor()
          else this.restoreCursor()
        }
      }
      return
    }
    if (final === 'J') {
      const jm = Number(parts[0] || 0)
      if (jm === 2 || jm === 3) {
        this.clear(jm === 3)
        return
      }
      if (jm === 0) {
        // 清到屏幕末尾
        const cl = this.grid[this.row]
        for (let x = this.col; x < this.cols; x++) cl[x] = null
        for (let r2 = this.row + 1; r2 < this.rows; r2++) this.grid[r2] = this.blank()
        return
      }
      for (let r3 = 0; r3 < this.row; r3++) this.grid[r3] = this.blank()
      const cl3 = this.grid[this.row]
      for (let x3 = 0; x3 <= this.col && x3 < this.cols; x3++) cl3[x3] = null
      return
    }
    if (final === 'K') {
      const km = Number(parts[0] || 0)
      const ln = this.grid[this.row]
      if (km === 2) {
        for (let y = 0; y < this.cols; y++) ln[y] = null
      } else if (km === 1) {
        for (let y = 0; y <= this.col && y < this.cols; y++) ln[y] = null
      } else {
        for (let y = this.col; y < this.cols; y++) ln[y] = null
      }
      return
    }
    if (final === 'H' || final === 'f') {
      // 绝对定位（vim 的命门）
      this.row = Math.max(0, Math.min(this.rows - 1, num(0, 1) - 1))
      this.col = Math.max(0, Math.min(this.cols - 1, num(1, 1) - 1))
      this.wrapnext = false
      return
    }
    if (final === 'A') {
      this.row = Math.max(this.top, this.row - num(0, 1))
      this.wrapnext = false
      return
    }
    if (final === 'B' || final === 'e') {
      this.row = Math.min(this.bottom, this.row + num(0, 1))
      this.wrapnext = false
      return
    }
    if (final === 'C' || final === 'a') {
      this.col = Math.min(this.cols - 1, this.col + num(0, 1))
      this.wrapnext = false
      return
    }
    if (final === 'D') {
      this.col = Math.max(0, this.col - num(0, 1))
      this.wrapnext = false
      return
    }
    if (final === 'E') {
      this.row = Math.min(this.bottom, this.row + num(0, 1))
      this.col = 0
      return
    }
    if (final === 'F') {
      this.row = Math.max(this.top, this.row - num(0, 1))
      this.col = 0
      return
    }
    if (final === 'G' || final === '`') {
      this.col = Math.max(0, Math.min(this.cols - 1, num(0, 1) - 1))
      return
    }
    if (final === 'd') {
      this.row = Math.max(0, Math.min(this.rows - 1, num(0, 1) - 1))
      return
    }
    if (final === 'L') {
      this.insertLines(num(0, 1))
      return
    }
    if (final === 'M') {
      this.deleteLines(num(0, 1))
      return
    }
    if (final === 'P') {
      this.deleteChars(num(0, 1))
      return
    }
    if (final === '@') {
      this.insertChars(num(0, 1))
      return
    }
    if (final === 'S') {
      this.scrollUp(num(0, 1))
      return
    }
    if (final === 'T') {
      this.scrollDown(num(0, 1))
      return
    }
    if (final === 'X') {
      const lnx = this.grid[this.row]
      const n2 = num(0, 1)
      for (let q = this.col; q < this.col + n2 && q < this.cols; q++) lnx[q] = null
      return
    }
    if (final === 'r') {
      // 滚动区域
      const t = Math.max(1, Math.min(this.rows, num(0, 1)))
      const b2 = Math.max(1, Math.min(this.rows, num(1, this.rows)))
      if (b2 > t) {
        this.top = t - 1
        this.bottom = b2 - 1
        this.row = this.top
        this.col = 0
      }
      return
    }
    if (final === 's') {
      this.saveCursor()
      return
    }
    if (final === 'u') {
      this.restoreCursor()
      return
    }
    // 其余（设备查询/窗口大小/鼠标模式/键盘模式）：忽略，不回包（不回包比回错包安全）。
  }

  insertLines(n: number): void {
    for (let i = 0; i < n; i++) {
      if (this.row <= this.bottom) {
        this.grid.splice(this.bottom, 1)
        this.grid.splice(this.row, 0, this.blank())
      }
    }
  }

  deleteLines(n: number): void {
    for (let i = 0; i < n; i++) {
      this.grid.splice(this.row, 1)
      this.grid.splice(this.bottom, 0, this.blank())
    }
  }

  insertChars(n: number): void {
    const ln = this.grid[this.row]
    for (let i = 0; i < n; i++) {
      ln.splice(this.col, 0, null)
      ln.length = this.cols
    }
  }

  deleteChars(n: number): void {
    const ln = this.grid[this.row]
    for (let i = 0; i < n; i++) {
      ln.splice(this.col, 1)
      ln.push(null)
    }
  }

  saveCursor(): void {
    this.saved = { row: this.row, col: this.col, attr: { f: this.attr.f, b: this.attr.b, a: this.attr.a } }
  }

  restoreCursor(): void {
    if (!this.saved) return
    this.row = Math.min(this.rows - 1, this.saved.row)
    this.col = Math.min(this.cols - 1, this.saved.col)
    this.attr = { f: this.saved.attr.f, b: this.saved.attr.b, a: this.saved.attr.a }
  }

  control(c: number, ch: string): void {
    if (c === 0x0d) {
      // CR：回行首
      this.col = 0
      this.wrapnext = false
      return
    }
    if (c === 0x0a || c === 0x0b || c === 0x0c) {
      this.lineFeed()
      if (c === 0x0c) this.col = 0
      return
    }
    if (c === 0x08) {
      // BS：退格（覆盖由后续 put 完成）
      if (this.col > 0) this.col--
      this.wrapnext = false
      return
    }
    if (c === 0x09) {
      const n = 8 - (this.col % 8)
      for (let i = 0; i < n; i++) this.put(' ')
      return
    }
    if (c < 0x20 || c === 0x7f) return // 其余控制符 / BEL：忽略
    this.put(ch)
  }

  ch(ch: string): void {
    const c = ch.charCodeAt(0)
    switch (this.state) {
      case 0:
        if (c === 0x1b) {
          this.state = 1
          return
        }
        this.control(c, ch)
        return
      case 1: // ESC 后一字节
        if (ch === '[') {
          this.state = 2
          this.buf = ''
          return
        }
        if (ch === ']') {
          this.state = 3
          return
        }
        if (ch === '7') {
          this.state = 0
          this.saveCursor()
          return
        }
        if (ch === '8') {
          this.state = 0
          this.restoreCursor()
          return
        }
        if (ch === '(' || ch === ')' || ch === '*' || ch === '+' || ch === '#' || ch === '%') {
          this.state = 5
          return
        }
        this.state = 0
        return // 其余单字节 ESC 序列（= > M E D c）：忽略
      case 2: // CSI
        if (c >= 0x40 && c <= 0x7e) {
          const p = this.buf
          this.state = 0
          this.csi(p, ch)
        } else this.buf += ch
        return
      case 3: // OSC（标题/超链接）：吃到 BEL 或 ST 为止
        if (c === 0x07) this.state = 0
        else if (c === 0x1b) this.state = 4
        return
      case 4:
        this.state = ch === '\\' ? 0 : 3
        return
      default:
        this.state = 0 // ESC ( B 这类字符集选择：吞掉参数字节
        return
    }
  }

  feed(text: string): void {
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i)
      if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
        // 代理对合成一个码点
        const lo = text.charCodeAt(i + 1)
        if (lo >= 0xdc00 && lo <= 0xdfff) {
          this.ch(text.substr(i, 2))
          i++
          continue
        }
      }
      this.ch(text.charAt(i))
    }
  }

  /** 只改网格尺寸，历史保留（不重排，避免折行错位）。 */
  resize(cols: number, rows: number): void {
    cols = Math.max(20, cols | 0)
    rows = Math.max(6, rows | 0)
    if (cols === this.cols && rows === this.rows) return
    for (let i = 0; i < this.grid.length; i++) {
      const ln = this.grid[i]
      if (cols > ln.length) {
        while (ln.length < cols) ln.push(null)
      } else ln.length = cols
    }
    while (this.grid.length < rows) this.grid.push(this.blank())
    // 变矮时被挤出的顶部行推进滚动历史（备用屏不进）。
    let dropped = 0
    while (this.grid.length > rows) {
      const gone = this.grid.shift()
      if (!this.alt && gone) {
        this.hist.push(gone)
        this.hsig.push(this.sigOf(gone, -1))
        if (this.hist.length > HIST_MAX) {
          this.hist.shift()
          this.hsig.shift()
        }
      }
      dropped++
    }
    this.cols = cols
    this.rows = rows
    this.top = 0
    this.bottom = rows - 1
    if (dropped) this.row = Math.max(0, this.row - dropped)
    this.row = Math.min(this.row, rows - 1)
    this.col = Math.min(this.col, cols - 1)
    this.pn = []
    this.ps = []
  }
}
