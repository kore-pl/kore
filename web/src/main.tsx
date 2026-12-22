// SolidJS 应用入口：只做挂载与全局样式引入。
// 样式顺序：main.css 令牌与共享组件 → theme.css 深浅色覆盖 → onboarding.css → shell.css 主壳布局。
import { render } from '@solidjs/web'
import App from './App'
import './styles/main.css'
import './styles/theme.css'
import './styles/onboarding.css'
import './styles/shell.css'

const root = document.getElementById('app')
if (root) {
  render(() => <App />, root)
}
