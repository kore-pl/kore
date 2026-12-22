// 此 key 对应旧模块 web/redis.js。
// Redis 管理：连接实例与自动探测、逻辑库切换、键浏览 / 详情 / 读写 / TTL / 重命名迁移复制、
// 内存与统计、慢查询、服务端配置、持久化操作，以及带强确认的清库。
// 契约：redis.* 方法面见 kore-plugin-redis/info.json；本视图只经 ../../api/client 调接口。
// 插件未安装 / 未启用时只给可操作空态，不发起 invoke。
import { Match, Show, Switch, onSettled } from 'solid-js'
import { EmptyState, ErrorState, Loading } from '../../components'
import ConnectionSection from './ConnectionSection'
import ConnectionConfig from './ConnectionConfig'
import { DbSection, FlushSection } from './DbSection'
import KeyDetail from './KeyDetail'
import KeysSection from './KeysSection'
import OpsSection from './OpsSection'
import WriteSection from './WriteSection'
import { createRedis } from './useRedis'
import './redis.css'

export default function RedisView() {
  const c = createRedis()

  onSettled(() => {
    void c.init()
    // 卸载清理：作废在途响应、清掉 BGSAVE 的单次回读定时器。
    return () => c.dispose()
  })

  return (
    <div class="redis-view">
      <header class="redis-head">
        <div class="redis-head-text">
          <h1 class="redis-title">Redis</h1>
          <p class="redis-sub">连接一个已有的 Redis 服务：查看连接与内存、浏览键、读取值、批量删除。</p>
        </div>
        <div class="redis-head-actions">
          <button
            type="button"
            class="btn btn-ghost"
            onClick={() => void c.reloadInstances()}
          >
           刷新
          </button>
          <button
            type="button"
            class="btn"
            disabled={c.state.plugin !== 'ready'}
            onClick={() => c.openConfig(false)}
          >
            设置
          </button>
        </div>
      </header>

      <Show when={c.state.notice}>
        {(notice) => (
          <div class="redis-notice-host">
            <div
              class={['redis-notice', notice().tone === 'ok' ? 'redis-notice-ok' : 'redis-notice-fail']}
              role={notice().tone === 'ok' ? 'status' : 'alert'}
            >
              <span>{notice().text}</span>
              <button type="button" class="btn btn-ghost redis-notice-close" aria-label="关闭提示" onClick={() => c.clearNotice()}>
                ×
              </button>
            </div>
          </div>
        )}
      </Show>

      <Switch>
        <Match when={c.state.plugin === 'checking'}>
          <Loading label="正在检查 Redis 插件" />
        </Match>
        <Match when={c.state.plugin === 'missing'}>
          <EmptyState
            title="还没安装 Redis 管理插件"
            description="安装后即可连接 Redis、浏览键、读写值、查看慢查询与内存指标。"
            actionText="去商店安装"
            href="#/store/store"
          />
        </Match>
        <Match when={c.state.plugin === 'disabled'}>
          <EmptyState
            title="Redis 管理插件已安装但未启用"
            description="在「软件商店 → 插件管理」里启用它，再回到本页即可使用。"
            actionText="去插件管理"
            href="#/store/plugins"
          />
        </Match>
        <Match when={c.state.plugin === 'error'}>
          <ErrorState
            title="读取插件状态失败"
            message={c.state.pluginError}
            hint="确认 kore 服务在运行后重试；如果一直失败，请到插件管理里查看 Redis 插件状态。"
            onRetry={() => void c.init()}
          />
        </Match>
        <Match when={c.state.plugin === 'ready'}>
          <ConnectionSection c={c} />
          <Show when={c.state.selected}>
            <DbSection c={c} />
            <div
              id="redis-db-panel"
              role="tabpanel"
              aria-labelledby={`redis-db-tab-${c.state.db}`}
              class="redis-db-content"
            >
              <div class="redis-columns">
                <KeysSection c={c} />
                <KeyDetail c={c} />
              </div>
              <OpsSection c={c} />
              <WriteSection c={c} />
              <FlushSection c={c} />
            </div>
          </Show>
        </Match>
      </Switch>

      <Show when={c.state.connOpen}>
        <ConnectionConfig c={c} />
      </Show>
    </div>
  )
}
