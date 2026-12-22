// 按实体选择备份对象（backup.targets）：站点 / 数据库分组勾选，勾了就不用背路径与库名。
// 契约见 ../kore-plugin-backup/internal/backupop/entities.go：
//   entities[{kind,id,label,detail,available,reason,site_root,engine}]、sites、databases、
//   site_source / database_source:{plugin,status,count,reason}、detected_at、hint。
// 纪律：来源读不到时如实显示原因与下一步，不假装「没有实体」。
import { For, Show } from 'solid-js'
import type { EntityState } from './data'
import { Note } from './shared'
import type { TargetEntity } from './types'

/** 实体类型的中文标签（kind 来自插件）。 */
export const ENTITY_LABELS: Record<string, string> = { site: '站点', database: '数据库' }

/** 来源状态 → 人话。 */
export function sourceText(status?: string): string {
  if (status === 'ok') return '已读取'
  if (status === 'failed') return '读取失败'
  return '未配置'
}

/** 实体 id → 勾选键（kind + id，与 helpers.entKey 同口径）。 */
function key(entity: TargetEntity): string {
  return `${entity.kind}\u0000${entity.id}`
}

export interface EntityPickerProps {
  state: EntityState
  picked: Record<string, boolean>
  onToggle: (entity: TargetEntity) => void
  onRefresh: () => void
}

/** 实体勾选区：来源概览 + 分组 chip + 不可用原因。 */
export default function EntityPicker(props: EntityPickerProps) {
  const list = () => props.state.data?.entities ?? []
  const group = (kind: string) => list().filter((entity) => entity.kind === kind)
  const count = (kind: string) => group(kind).length
  const siteSource = () => props.state.data?.site_source
  const dbSource = () => props.state.data?.database_source

  return (
    <Show when={props.state.state !== 'off'}>
      <div class="bkv-entity">
        <Show when={props.state.state === 'loading'}>
          <p class="bkv-muted">正在读取站点与数据库清单…</p>
        </Show>

        <Show when={props.state.state === 'fail'}>
          <Note tone="fail">
            站点与数据库清单没读出来（{(props.state.error as Error | undefined)?.message || '接口不可用'}）。
            怎么办：直接用下面的路径与库名创建备份，或点「重新检测」再试。
          </Note>
          <button type="button" class="btn btn-ghost bkv-small-btn" onClick={() => props.onRefresh()}>
            重新检测
          </button>
        </Show>

        <Show when={props.state.state === 'ok'}>
          <div class="bkv-entity-head">
            <span class="bkv-muted">
              站点 {count('site')} 个（{sourceText(siteSource()?.status)}）· 数据库 {count('database')} 个（
              {sourceText(dbSource()?.status)}）
            </span>
            <button type="button" class="btn btn-ghost bkv-small-btn" onClick={() => props.onRefresh()}>
              重新检测
            </button>
          </div>

          <For each={[siteSource(), dbSource()]}>
            {(source) => (
              <Show when={source && source.status !== 'ok' && source.reason}>
                <p class={['bkv-source-reason', { 'is-fail': source?.status === 'failed' }]}>{source?.reason}</p>
              </Show>
            )}
          </For>

          <Show when={list().length === 0}>
            <Note>
              还没有可勾选的站点或数据库。怎么办：先到「网站」页建站点、或在「数据库」页连上数据库，再点「重新检测」；
              也可以直接手填下面的路径与库名。
            </Note>
          </Show>

          <For each={['site', 'database']}>
            {(kind) => (
              <Show when={group(kind).length > 0}>
                <div class="bkv-entity-group">
                  <p class="bkv-entity-title">{ENTITY_LABELS[kind] ?? kind}</p>
                  <div class="bkv-chip-row" role="group" aria-label={`${ENTITY_LABELS[kind] ?? kind}列表`}>
                    <For each={group(kind)}>
                      {(entity) => {
                        const picked = () => !!props.picked[key(entity)]
                        return (
                          <span class={['bkv-ent-chip', { 'is-off': !entity.available }]}>
                            <span class="bkv-ent-kind">{ENTITY_LABELS[entity.kind] ?? entity.kind}</span>
                            <span class="bkv-ent-label" title={entity.detail ?? ''}>
                              {entity.label || entity.id}
                            </span>
                            <Show when={entity.engine}>
                              <span class="bkv-ent-note">{entity.engine === 'postgres' ? 'PG' : 'MySQL'}</span>
                            </Show>
                            <Show
                              when={entity.available}
                              fallback={
                                <span class="bkv-ent-note" title={entity.reason ?? '当前不可备份'}>
                                  不可用
                                </span>
                              }
                            >
                              <button
                                type="button"
                                class={['bkv-chip-btn', { 'is-on': picked() }]}
                                aria-pressed={picked() ? 'true' : 'false'}
                                title={entity.detail ?? ''}
                                onClick={() => props.onToggle(entity)}
                              >
                                {picked() ? '已勾选' : '勾选'}
                              </button>
                            </Show>
                          </span>
                        )
                      }}
                    </For>
                  </div>
                </div>
              </Show>
            )}
          </For>
        </Show>
      </div>
    </Show>
  )
}
