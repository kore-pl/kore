// 本视图的 i18n 取词：key 统一前缀 runtimes.。
// i18n 表由 i18n 负责人维护，本视图不擅自改 web/src/i18n/**；缺 key 时回退到中文兜底，
// 绝不把 key 名显示给用户。英文表补齐后自动生效。
import { t } from '../../i18n'
import type { TranslateParams } from '../../i18n'

export function tt(key: string, fallback: string, params?: TranslateParams): string {
  return t(`runtimes.${key}`, params, fallback)
}
