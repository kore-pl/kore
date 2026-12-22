// 复制到剪贴板：只在用户点按钮时调用；失败返回 false，由调用方提示手动复制。
export async function copyText(text: string): Promise<boolean> {
  if (!text) return false
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}
