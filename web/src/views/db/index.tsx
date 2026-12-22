// 此 key 对应旧模块 web/db.js（连接 / 实例管理、库与表浏览、SQL 查询）+
// web/db-mysql.js / web/db-postgres.js（写语句面板）+ web/db-l2.js（库与用户管理、备份）。
// 迁移到 SolidJS：视图只经 ../../api/client 调插件方法，契约逐项对照插件 Go 源码。
import { Show, onSettled } from 'solid-js'
import { EmptyState } from '../../components'
import { tt } from './api'
import AutoBanner from './AutoBanner'
import ConnectionConfig from './ConnectionConfig'
import DatabasesPanel from './DatabasesPanel'
import ExecPanel from './ExecPanel'
import { InstancesPanel, StatusPanel } from './InstancesPanel'
import SlowQueryPanel from './SlowQueryPanel'
import SqlConsole from './SqlConsole'
import TableStructurePanel from './TableStructurePanel'
import UsersPanel from './UsersPanel'
import { createDbController } from './useDb'
import './db.css'

/** 数据库视图（默认导出，registry.tsx 懒加载）。 */
export default function DbView() {
  const c = createDbController()

  onSettled(() => {
    // 先确认插件是否可用，再发起 invoke：未安装 / 未启用时只显示空态，不打无意义的请求。
    void c.loadPlugins().then(() => {
      c.console.reset()
      c.loadInstances(false)
      if (c.dbType() === 'mysql' && c.availability() === 'ready') c.detect()
    })
    // 卸载清理：让所有在途响应失效（本视图不建定时器 / 不轮询）。
    return () => c.dispose()
  })

  return (
    <section class="dbv-page">
      <header class="view-head dbv-head">
        <div class="dbv-head-main">
          <h2 class="view-title">{tt('title', '数据库')}</h2>
          <p class="view-sub">
            {tt(
              'subtitle',
              'MySQL / MariaDB 与 PostgreSQL 的连接、库表浏览、只读 SQL 控制台、表结构与慢查询；本机数据库可自动检测并一键连接。',
            )}
          </p>
        </div>
        <div class="dbv-head-actions">
          <div class="dbv-type-switch" role="group" aria-label={tt('label.connectionType', '连接类型')}>
            {/* aria-pressed 的 JSX 类型只接受 'true'/'false' 字符串，不能直接传 boolean。 */}
            <button
              type="button"
              class="btn"
              aria-pressed={c.dbType() === 'mysql' ? 'true' : 'false'}
              onClick={() => c.switchType('mysql')}
            >
              MySQL
            </button>
            {/* 同上：aria-pressed 只接受 'true'/'false' 字符串。 */}
            <button
              type="button"
              class="btn"
              aria-pressed={c.dbType() === 'postgres' ? 'true' : 'false'}
              onClick={() => c.switchType('postgres')}
            >
              PostgreSQL
            </button>
          </div>
        </div>
      </header>

      <Show when={c.notice()}>
        {(notice) => (
          <div class={['dbv-page-notice', `is-${notice().tone}`]} role="status">
            <span>{notice().text}</span>
            <button type="button" class="btn btn-ghost dbv-mini-btn" onClick={() => c.dismissNotice()}>
              {tt('common.close', '关闭')}
            </button>
          </div>
        )}
      </Show>

      <Show
        when={c.availability() === 'missing' || c.availability() === 'disabled'}
        fallback={
          <>
            <AutoBanner c={c} />
            <div class="dbv-top">
              <InstancesPanel c={c} />
              <StatusPanel c={c} />
            </div>
            <div class="dbv-layout">
              <DatabasesPanel c={c} />
              <SqlConsole c={c} />
            </div>
            <TableStructurePanel c={c} />
            <SlowQueryPanel c={c} />
            <Show when={c.selected()}>
              <ExecPanel c={c} />
              <UsersPanel c={c} />
            </Show>
          </>
        }
      >
        <EmptyState
          title={
            c.availability() === 'disabled'
              ? tt('plugin.disabledTitle', '数据库连接插件未启用')
              : c.dbType() === 'postgres'
                ? tt('plugin.missingPg', 'PostgreSQL 连接插件尚未安装')
                : tt('plugin.missingMy', 'MySQL 连接插件尚未安装')
          }
          description={
            c.availability() === 'disabled'
              ? tt('plugin.disabled', '插件已安装但未启用：到「商店 → 插件管理」启用后刷新本页。')
              : tt('plugin.missingHint', '到软件商店安装数据库连接插件；装好并启用后本页会自动出现连接管理。')
          }
          actionText={
            c.availability() === 'disabled'
              ? tt('plugin.goEnable', '去插件管理启用')
              : tt('plugin.goStore', '去商店安装')
          }
          href={c.availability() === 'disabled' ? '#/store/plugins' : '#/store'}
        />
      </Show>

      <Show when={c.configOpen()}>
        <ConnectionConfig
          type={c.dbType()}
          prefill={c.configPrefill()}
          autoKeys={c.configAutoKeys()}
          onClose={() => c.closeConfig()}
          onSaved={() => c.onConfigSaved()}
        />
      </Show>
    </section>
  )
}
