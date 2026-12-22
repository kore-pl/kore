// 备份视图的文案入口：复用 i18n 现有 key，缺失时用中文兜底（不显示 key 名）。
// 本卡不改 web/src/i18n/**；新 key 需 i18n owner 加表后才生效，兜底保证当下可读。
import { t } from '../../i18n'
import type { TranslateParams } from '../../i18n'

/** 取译文；key 缺失时回退到 fallback（中文主表口径）。 */
export function tt(key: string, fallback: string, params?: TranslateParams): string {
  return t(key, params, fallback)
}
