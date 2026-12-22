// 复制文本：非安全上下文 / 无权限时静默失败（不打断主流程，也不假装成功）。
export function copyText(text: string): void {
  void navigator.clipboard?.writeText(text).catch(() => undefined)
}
