// 项目扫描面板：根目录（localStorage 记忆）+ 只读扫描结果。
// 契约：projects { root } → { projects[], count, warnings[] }；
// root 必须在插件白名单目录内（后端校验，越界返回 E_INVALID）。
import { For, Show } from 'solid-js'
import { Loading } from '../../components'
import { tt } from './copy'
import type { ProjectColumn, RuntimeTab } from './data'
import { InlineError, Note, Panel } from './shared'
import type { ProjectsController } from './useProjects'
import type { ProjectEntry } from './types'

const COLUMN_LABELS: Record<ProjectColumn, [string, string]> = {
  name: ['col.project', '项目名'],
  path: ['col.path', '路径'],
  deps: ['col.deps', '依赖数'],
  lock: ['col.lock', '锁文件'],
  framework: ['col.framework', '框架'],
  venv: ['col.venv', 'venv'],
}

function columnLabel(column: ProjectColumn): string {
  const entry = COLUMN_LABELS[column]
  return tt(entry[0], entry[1])
}

/** 一列的值：按语义列 id 取字段，不做中文列名判别。 */
function columnValue(tab: RuntimeTab, column: ProjectColumn, project: ProjectEntry): string {
  switch (column) {
    case 'name':
      return project.name || '—'
    case 'path':
      return project.path || '—'
    case 'deps': {
      const value = project[tab.depsKey]
      return value == null ? '—' : String(value)
    }
    case 'lock':
      return project.has_lock ? tt('has', '有') : tt('none', '无')
    case 'framework':
      return project.framework || '—'
    case 'venv':
      return project.has_venv ? tt('has', '有') : tt('none', '无')
    default:
      return '—'
  }
}

function ProjectRow(props: { tab: RuntimeTab; project: ProjectEntry }) {
  return (
    <tr>
      <For each={props.tab.columns}>
        {(column) => (
          <td data-label={columnLabel(column)} class={column === 'path' ? 'rt-path' : undefined}>
            {columnValue(props.tab, column, props.project)}
          </td>
        )}
      </For>
    </tr>
  )
}

/** 项目扫描面板。 */
export default function ProjectsPanel(props: { tab: RuntimeTab; c: ProjectsController }) {
  let rootInput: HTMLInputElement | undefined
  return (
    <Panel
      title={tt('panel.projects', '项目扫描')}
      meta={<span>{tt('panel.projectsMeta', '深度 ≤3 · 条目 ≤200 · 只读清单')}</span>}
    >
      <div class="rt-toolbar">
        <label class="rt-label" for="rt-projects-root">
          {tt('label.root', '根目录')}
        </label>
        <input
          id="rt-projects-root"
          ref={(el) => {
            rootInput = el
          }}
          class="rt-input"
          type="text"
          placeholder="/var/www"
          value={props.c.state.root}
          list="rt-projects-roots"
          onInput={(event) => props.c.setRoot(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void props.c.scan()
          }}
        />
        <datalist id="rt-projects-roots">
          <option value="/var/www" />
          <option value="/opt" />
          <option value="/home" />
        </datalist>
        <button
          type="button"
          class="btn btn-primary rt-row-btn"
          disabled={props.c.state.scanning}
          onClick={() => void props.c.scan()}
        >
          {props.c.state.scanning ? tt('btn.scanning', '扫描中…') : tt('btn.scan', '扫描')}
        </button>
      </div>

      <InlineError
        error={props.c.state.error}
        title={tt('err.projectsFail', '扫描失败')}
        hint={tt(
          'err.projectsHint',
          '根目录必须是 /var/www、/opt、/home 或插件状态目录内的路径；改好后重新点「扫描」。',
        )}
        onRetry={() => void props.c.scan()}
      />

      <Show when={props.c.state.projects === null && !props.c.state.error}>
        <Note>
          {tt('projects.hint', '输入根目录后点「扫描」；只读项目清单，不执行项目脚本。')}{' '}
          <button
            type="button"
            class="rt-link-btn"
            onClick={() => {
              rootInput?.focus()
              rootInput?.scrollIntoView({ block: 'center' })
            }}
          >
            {tt('projects.fillRoot', '填写根目录')}
          </button>
        </Note>
      </Show>

      <Show when={props.c.state.projects}>
        {(projects) => (
          <Show
            when={projects().length > 0}
            fallback={
              <Note>
                {`${tt('projects.foundPrefix', '在 ')}${props.c.state.root}${tt('projects.noneMid', ' 下没有发现 ')}${props.tab.noun}${tt('projects.noneSuffix', ' 项目；可换 /opt 或 /home 再试，项目需在 3 层目录内。')}`}
              </Note>
            }
          >
            <Note>
              {`${tt('projects.found', '共找到 ')}${projects().length}${tt('unit.countSpaced', ' 个 ')}${props.tab.noun}${tt('projects.foundSuffix', ' 项目')}`}
            </Note>
            <div class="rt-scroll">
              <table class="rt-table">
                <thead>
                  <tr>
                    <For each={props.tab.columns}>
                      {(column) => <th scope="col">{columnLabel(column)}</th>}
                    </For>
                  </tr>
                </thead>
                <tbody>
                  <For each={projects()}>
                    {(project) => <ProjectRow tab={props.tab} project={project} />}
                  </For>
                </tbody>
              </table>
            </div>
            <Show when={props.c.state.warnings.length > 0}>
              <Note>
                {`${tt('projects.skipped', '已跳过 ')}${props.c.state.warnings.length}${tt('projects.skippedSuffix', ' 个条目：')}${props.c.state.warnings
                  .slice(0, 3)
                  .join('；')}`}
              </Note>
            </Show>
          </Show>
        )}
      </Show>

      <Show when={props.c.state.scanning}>
        <Loading inline label={tt('status.scanning', '正在扫描')} />
      </Show>
    </Panel>
  )
}
