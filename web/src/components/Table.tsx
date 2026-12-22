// 通用表格壳：列定义 + 行数据 + 空态 + 可选行点击；移动端横向滚动，不撑破页面。
// 只收敛重复结构，不替代各视图自己的业务表格样式；复杂单元格用列的 render 返回 JSX。
import { For, Show } from 'solid-js'
import type { JSX } from '@solidjs/web'
import { t } from '../i18n'

export interface TableColumn<T> {
  /** 取值字段名（无 render 时按此字段取 row[key]）。 */
  key: string
  label: string
  class?: string
  align?: 'left' | 'center' | 'right'
  /** 自定义单元格；给了就忽略 key 取值。 */
  render?: (row: T, index: number) => JSX.Element
}

export interface TableProps<T> {
  columns: TableColumn<T>[]
  rows: T[]
  caption?: string
  /** 空态内容，默认「暂无数据」。 */
  empty?: JSX.Element
  class?: string
  onRowClick?: (row: T, index: number) => void
}

function readCell<T>(row: T, key: string): unknown {
  return (row as Record<string, unknown>)[key]
}

export default function Table<T>(props: TableProps<T>) {
  return (
    <div class={['kore-table-wrap', props.class ?? '']}>
      <table class="kore-data-table">
        <Show when={props.caption}>
          <caption class="kore-table-caption">{props.caption}</caption>
        </Show>
        <thead>
          <tr>
            <For each={props.columns}>
              {(column) => (
                <th scope="col" class={[column.class ?? '', column.align ? `is-${column.align}` : '']}>
                  {column.label}
                </th>
              )}
            </For>
          </tr>
        </thead>
        <tbody>
          <Show when={props.rows.length === 0}>
            <tr>
              <td class="kore-table-empty" colspan={props.columns.length}>
                {props.empty ?? <span class="kore-table-empty-text">{t('common.empty')}</span>}
              </td>
            </tr>
          </Show>
          <For each={props.rows}>
            {(row, index) => (
              <tr
                class={{ 'is-clickable': !!props.onRowClick }}
                tabindex={props.onRowClick ? 0 : undefined}
                onClick={() => props.onRowClick?.(row, index())}
                onKeyDown={(event) => {
                  if (!props.onRowClick) return
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    props.onRowClick(row, index())
                  }
                }}
              >
                <For each={props.columns}>
                  {(column) => (
                    <td class={[column.class ?? '', column.align ? `is-${column.align}` : '']}>
                      {column.render
                        ? column.render(row, index())
                        : String(readCell(row, column.key) ?? '')}
                    </td>
                  )}
                </For>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    </div>
  )
}
