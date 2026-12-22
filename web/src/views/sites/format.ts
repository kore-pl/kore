// 网站视图的纯函数与固定枚举（无状态、可直接单测）。
// 伪静态模板与 PHP 模板的枚举与后端同源：
// - 模板：kore-plugin-site/rewrite.go rewriteTemplateNames；
// - PHP 模板：kore-plugin-site/php.go isPHPRewriteTemplate（这四个模板必须配 PHP-FPM）。

/** 固定伪静态模板（后端只接受这一组）。 */
export const REWRITE_TEMPLATES = ['none', 'wordpress', 'laravel', 'thinkphp', 'discuz', 'nextjs'] as const

/** 依赖 PHP-FPM 的伪静态模板。 */
export const PHP_TEMPLATES = ['wordpress', 'laravel', 'thinkphp', 'discuz'] as const

/** 该伪静态模板是否依赖 PHP-FPM。 */
export function isPhpTemplate(name: string | undefined): boolean {
  return (PHP_TEMPLATES as readonly string[]).includes(String(name ?? ''))
}

/** 站点目录三态白话（unknown 是「查不到」，不等于不存在）。 */
export function dirStateText(state: string | undefined): string {
  if (state === 'present') return '存在'
  if (state === 'absent') return '不存在'
  if (state === 'unknown') return '未知（查不到，不等于不存在）'
  return '—'
}

/** 字节数转可读单位（GiB / MiB / KiB / B）。 */
export function fmtBytes(value: number | undefined): string {
  const n = Number(value) || 0
  if (n < 1024) return `${n} B`
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KiB`
  if (n < 1073741824) return `${(n / 1048576).toFixed(1)} MiB`
  return `${(n / 1073741824).toFixed(2)} GiB`
}

/** 多行输出压成一行摘要（保留原文到 title）。 */
export function summarize(text: string | undefined, max = 90): string {
  const line = String(text ?? '').split('\n')[0].trim()
  return line.length > max ? `${line.slice(0, max)}…` : line
}

/** 建议克隆域名：src.example.com → src-clone.example.com。 */
export function suggestCloneDomain(domain: string): string {
  const parts = String(domain ?? '').split('.')
  if (!parts.length) return ''
  parts[0] = `${parts[0].replace(/-clone\d*$/, '')}-clone`
  return parts.join('.')
}

/** 自动推断的站点根：<父目录>/<域名>（父目录由后端 default_root_base 给）。 */
export function autoRoot(base: string, domain: string): string {
  return base && domain ? `${base.replace(/\/+$/, '')}/${domain}` : ''
}

/** 证书文件名去掉 .crt / .pem 后缀，用于拼同名私钥。 */
export function certBase(file: string | undefined): string {
  return String(file ?? '').replace(/\.(crt|pem)$/i, '')
}

/** 域名合法性（与后端 domainRE 同口径：小写字母数字与连字符，至少两个标签）。 */
export const DOMAIN_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/

/** L2 写结果的一句话披露：只报插件真实返回的字段。 */
export function applyInfo(r: {
  changed?: boolean
  test_skipped?: boolean
  test_passed?: boolean
  reload_skipped?: boolean
  reloaded?: boolean
  backup_path?: string
}): string {
  const parts: string[] = []
  if (r.changed !== undefined) parts.push(r.changed ? '已写盘' : '未变更（短路）')
  if (r.test_skipped) parts.push('nginx -t 未检测')
  else if (r.test_passed !== undefined) parts.push(r.test_passed ? 'nginx -t 通过' : 'nginx -t 失败')
  if (r.reload_skipped) parts.push('reload 未执行')
  else if (r.reloaded !== undefined) parts.push(r.reloaded ? '已 reload' : '未 reload')
  if (r.backup_path) parts.push('已备份')
  return parts.length ? `（${parts.join(' · ')}）` : ''
}
