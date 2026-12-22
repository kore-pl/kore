// 镜像页签：拉取入口 + 镜像列表（仓库 / 标签 / 大小 / 创建时间 / 删除）。
import { For, Show } from 'solid-js'
import { EmptyState, ErrorState, Loading } from '../../components'
import { tt } from './api'
import type { ImageEntry } from './types'
import type { ImagesSection } from './useImages'

/** 镜像引用优先「仓库:标签」；悬空镜像没有 tag，只能按 id 删除（后端 ref 支持镜像 ID）。 */
function imageRefOf(img: ImageEntry): string {
  if (img.dangling || !img.repository) return img.id || ''
  return img.repository + (img.tag ? `:${img.tag}` : '')
}

export default function ImagesTab(props: { images: ImagesSection }) {
  const state = () => props.images.state
  return (
    <section class="panel ctr-panel" aria-label={tt('images.title', '镜像列表')}>
      <div class="panel-head">
        <span class="panel-title">{tt('images.title', '镜像列表')}</span>
        <span class="panel-meta">
          <span class="ctr-count">
            {state().loaded && !state().error ? tt('images.count', '共 {n} 个镜像', { n: state().images.length }) : ''}
          </span>
          <button
            type="button"
            class="btn btn-ghost ctr-mini-btn"
            disabled={state().loading}
            onClick={() => void props.images.load()}
          >
            {state().loading ? tt('common.refreshing', '刷新中…') : tt('common.refresh', '刷新')}
          </button>
        </span>
      </div>

      <form
        class="ctr-pull"
        onSubmit={(event) => {
          event.preventDefault()
          props.images.askPull(state().pullRef)
        }}
      >
        <label class="ctr-field">
          <span>{tt('images.pullLabel', '镜像名（如 nginx:latest、redis:7；私有仓库写全地址）')}</span>
          <input
            value={state().pullRef}
            placeholder="nginx:latest"
            autocomplete="off"
            aria-label={tt('images.pullAria', '要拉取的镜像名')}
            onInput={(event) => props.images.setPullRef(event.currentTarget.value)}
          />
        </label>
        <button
          type="submit"
          class="btn btn-primary"
          disabled={state().pullBusy || state().pullRef.trim() === ''}
        >
          {state().pullBusy ? tt('images.pulling', '正在拉取…') : tt('images.pull', '拉取镜像')}
        </button>
      </form>

      <Show when={state().pullResult}>
        <div
          class={['ctr-pull-result', state().pullOk ? 'is-ok' : 'is-fail']}
          role={state().pullOk ? 'status' : 'alert'}
        >
          {state().pullResult}
        </div>
      </Show>

      <Show
        when={state().error}
        fallback={
          <Show
            when={state().loaded}
            fallback={<Loading label={tt('images.loading', '正在读取镜像')} minHeight="120px" />}
          >
            <Show
              when={state().images.length}
              fallback={
                <EmptyState
                  title={tt('images.empty.title', '本机还没有镜像')}
                  description={tt(
                    'images.empty.desc',
                    '在上方输入镜像名（如 nginx:latest）点「拉取镜像」，拉取成功后就会出现在这里。',
                  )}
                  actionText={tt('images.empty.action', '刷新镜像列表')}
                  onAction={() => void props.images.load()}
                />
              }
            >
              <div class="ctr-table-wrap">
                <table class="ctr-table">
                  <thead>
                    <tr>
                      <th scope="col">{tt('images.repo', '仓库')}</th>
                      <th scope="col">{tt('images.tag', '标签')}</th>
                      <th scope="col">{tt('images.size', '大小')}</th>
                      <th scope="col">{tt('images.created', '创建时间')}</th>
                      <th scope="col">{tt('col.ops', '操作')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <For each={state().images}>
                      {(img) => (
                        <tr>
                          <td data-label={tt('images.repo', '仓库')} class="mono">
                            {img.dangling ? '<none>' : img.repository || '—'}
                          </td>
                          <td data-label={tt('images.tag', '标签')}>
                            {img.dangling ? '<none>' : img.tag || '—'}
                          </td>
                          <td data-label={tt('images.size', '大小')}>{img.size || '—'}</td>
                          <td data-label={tt('images.created', '创建时间')}>{img.created || '—'}</td>
                          <td data-label={tt('col.ops', '操作')} class="ctr-ops">
                            <button
                              type="button"
                              class="btn btn-ghost ctr-danger"
                              title={tt('images.removeTitle', '删除镜像（需手输镜像名确认，不可撤销）')}
                              onClick={() => props.images.askRmi(imageRefOf(img))}
                            >
                              {tt('images.remove', '删除')}
                            </button>
                            <Show when={img.dangling}>
                              <span class="ctr-dangling">{tt('images.dangling', '悬空镜像')}</span>
                            </Show>
                          </td>
                        </tr>
                      )}
                    </For>
                  </tbody>
                </table>
              </div>
            </Show>
          </Show>
        }
      >
        <ErrorState
          title={tt('images.errorTitle', '镜像列表读取失败')}
          message={state().error}
          hint={state().errorHint}
          code={state().errorCode}
          onRetry={() => void props.images.load()}
        />
      </Show>
    </section>
  )
}
