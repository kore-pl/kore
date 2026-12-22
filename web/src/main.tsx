// SolidJS 应用入口：只做挂载与全局样式引入。
// 样式顺序：main.css 令牌与共享组件 → theme.css 深浅色覆盖 → onboarding.css → shell.css 主壳布局。
import { render } from '@solidjs/web'
import App from './App'
import { ensureLocaleTable, locale } from './i18n'
import './styles/main.css'
import './styles/theme.css'
import './styles/onboarding.css'
import './styles/shell.css'

// 英文表按需加载：若用户上次选择英文，先取回表再渲染，避免首帧中文闪烁。
// 加载失败时 ensureLocaleTable 内部吞掉并回退中文（不阻断启动）。
void ensureLocaleTable(locale()).then(() => {
  const root = document.getElementById('app')
  if (root) {
    render(() => <App />, root)
  }
})
