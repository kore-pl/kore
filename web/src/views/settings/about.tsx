// 关于分区：版本、协议、许可、代码仓库与前端实现口径。
// 版本来自共享 systemInfo（GET /api/v1/system/info）；其余是构建期常量，不联网获取。
import { systemInfo } from '../../store/auth'
import { AboutIcon } from './icons'
import { Mono, SettingsRow, SettingsSection, dash } from './shared'

const REPO_URL = 'https://github.com/kore-pl/kore'
const PROTOCOL = 'kore.plugin.v1'

export default function AboutSection() {
  const version = () => (systemInfo() as { version?: string } | null)?.version

  return (
    <SettingsSection
      id="settings-about"
      title="关于"
      subtitle="版本、协议与许可；反馈问题时请带上内核版本号。"
      icon={<AboutIcon />}
    >
      <div class="settings-rows">
        <SettingsRow label="Kore 版本" help="当前运行的内核版本号，随安装包变化。" value={<Mono>{dash(version())}</Mono>} />
        <SettingsRow
          label="插件协议"
          help="内核与插件之间的约定版本；插件声明不兼容时商店会拒绝安装。"
          value={<Mono>{PROTOCOL}</Mono>}
        />
        <SettingsRow label="许可证" help="本项目以 MIT 协议开源：可商用、可修改，保留版权声明即可。" value="MIT（LICENSE）" />
        <SettingsRow
          label="代码仓库"
          help="问题反馈、更新日志与文档都在仓库里；外链只在你点击时才发请求。"
          value={
            <a class="settings-link" href={REPO_URL} target="_blank" rel="noopener noreferrer">
              github.com/kore-pl/kore
            </a>
          }
        />
        <SettingsRow
          label="插件仓库"
          help="一个插件一个仓库，装什么、升级什么由你决定；面板不代管你的数据。"
          value="按需安装，各插件独立仓库"
        />
        <SettingsRow
          label="场景预设"
          help="按用途一次装好一组插件，比逐个挑省事；装完仍可单独启停。"
          value="在软件商店里选择"
        />
        <SettingsRow
          label="前端实现"
          help="不依赖外部 CDN，断网也能打开面板；构建产物随内核二进制一起分发。"
          value="SolidJS 2.0 · Vite · 零外部资源"
        />
      </div>
    </SettingsSection>
  )
}
