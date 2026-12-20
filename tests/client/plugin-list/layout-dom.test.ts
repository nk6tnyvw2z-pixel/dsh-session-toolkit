/**
 * 侧边栏 DOM 落地：识别、改序、通过宿主固定/取消固定实现折叠与还原。
 *
 * 宿主 DOM 的结构按真机搭：`nav` → 行容器 → 主按钮 `button[aria-label]` + 第二个取消固定按钮；
 * 取消固定按钮点了会把行从 nav 移走（模拟宿主），「更多」菜单里的固定项是 `role="menuitem"` 且
 * aria-label 含面板名。验收事实：排序写行 `order`、折叠点宿主 unpin 让行离开主列表、
 * 用户点 unpin / 固定会回调控制器、更多行固定最后、卸载不留残骸。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import {
  applySidebarLayout,
  bindSidebarSorting,
  disposeSidebarLayout,
  sidebarPanelRows,
  watchSidebarPinActions,
} from '../../../src/client/plugin-list/layout-dom.js'
import type { SidebarLayout, SidebarPanelRef } from '../../../src/client/plugin-list/layout-model.js'

/** 一行面板在夹具里的可寻址零件。 */
interface Row {
  readonly row: HTMLElement
  readonly main: HTMLButtonElement
  readonly glyph: HTMLElement
  readonly title: HTMLElement
  readonly trailing: HTMLElement
  readonly unpin: HTMLButtonElement
}

/** 按宿主结构搭一个侧边栏；取消固定按钮真实地把行移出 nav。 */
function sidebar(panels: readonly { label: string; rowDisplay?: string }[]): { nav: HTMLElement; rows: Map<string, Row> } {
  const nav = document.createElement('nav')
  nav.setAttribute('aria-label', '面板')
  const rows = new Map<string, Row>()
  for (const panel of panels) {
    const row = document.createElement('div')
    const main = document.createElement('button')
    main.setAttribute('aria-label', panel.label)
    const glyph = document.createElement('span')
    const title = document.createElement('span')
    title.textContent = panel.label
    if (panel.rowDisplay !== undefined) row.style.display = panel.rowDisplay
    const trailing = document.createElement('span')
    main.append(glyph, title, trailing)
    const unpin = document.createElement('button')
    unpin.setAttribute('aria-label', `取消固定 ${panel.label}`)
    unpin.addEventListener('click', () => {
      row.remove()
    })
    row.append(main, unpin)
    nav.append(row)
    rows.set(panel.label, { row, main, glyph, title, trailing, unpin })
  }
  document.body.append(nav)
  return { nav, rows }
}

/** 模拟宿主「更多」菜单里的一颗固定项。 */
function morePin(label: string): HTMLButtonElement {
  const menu = document.createElement('div')
  const item = document.createElement('button')
  item.setAttribute('role', 'menuitem')
  item.setAttribute('aria-label', `将${label}固定到侧边栏`)
  menu.append(item)
  document.body.append(menu)
  return item
}

/** 与偏好里的 id 对上的面板清单。 */
const PANELS: readonly SidebarPanelRef[] = [
  { id: 'trash', label: '会话回收站' },
  { id: 'search', label: '搜索' },
  { id: 'settings', label: '设置' },
]

const EXPANDED: SidebarLayout = { order: ['trash', 'search', 'settings'], collapsed: [] }

beforeEach(() => {
  document.body.innerHTML = ''
  document.head.innerHTML = ''
  bindSidebarSorting(null)
})

describe('侧边栏 DOM 落地', () => {
  it('识别：只认 nav 里带 aria-label 的按钮，正文按钮与无标签按钮都不算', () => {
    const { rows } = sidebar([{ label: '会话回收站' }, { label: '搜索' }])
    const stray = document.createElement('button')
    stray.setAttribute('aria-label', '正文里的按钮')
    const unlabeled = document.createElement('button')
    rows.get('会话回收站')?.row.append(unlabeled)
    document.body.append(stray)

    expect(sidebarPanelRows(document).map(entry => entry.label)).toEqual(['会话回收站', '搜索'])
  })

  it('识别：多个 nav 都扫，同名行只认第一行（`More` 那种行也会被列出，配对时自然落空）', () => {
    sidebar([{ label: '会话回收站' }])
    const other = document.createElement('nav')
    const duplicate = document.createElement('button')
    duplicate.setAttribute('aria-label', '会话回收站')
    other.append(duplicate)
    document.body.append(other)

    const found = sidebarPanelRows(document)
    expect(found).toHaveLength(2)
    expect(found[0]?.row).not.toBe(found[1]?.row)
  })

  it('排序：布局顺序写成行的 order 索引，不在布局里的面板排到清单末尾', () => {
    const { rows } = sidebar([{ label: '会话回收站' }, { label: '搜索' }, { label: '设置' }])

    applySidebarLayout(document, PANELS, { order: ['search', 'trash'], collapsed: [] })

    expect(rows.get('搜索')?.row.style.order).toBe('0')
    expect(rows.get('会话回收站')?.row.style.order).toBe('1')
    expect(rows.get('设置')?.row.style.order).toBe('3')
  })

  it('折叠：替用户点宿主取消固定，行离开主列表；不隐藏节点、不加旧折叠标记', () => {
    const { rows } = sidebar([{ label: '会话回收站' }, { label: '搜索' }])
    const trash = rows.get('会话回收站')

    applySidebarLayout(document, PANELS, { ...EXPANDED, collapsed: ['trash'] })

    expect(trash?.row.isConnected).toBe(false)
    expect(trash?.row.style.display).toBe('')
    expect(trash?.row.hasAttribute('data-dsh-session-toolkit-collapsed')).toBe(false)
    expect(rows.get('搜索')?.row.isConnected).toBe(true)
    expect(rows.get('搜索')?.row.style.display).toBe('')
  })

  it('还原：用户点宿主「更多」里的固定项，回调 pinned=true，面板 id 正确', () => {
    sidebar([{ label: '搜索' }])
    const pins: [string, boolean][] = []
    bindSidebarSorting(null, (id, pinned) => pins.push([id, pinned]))
    applySidebarLayout(document, PANELS, { ...EXPANDED, collapsed: ['search'] })
    const stop = watchSidebarPinActions(document)

    morePin('搜索').click()
    stop()
    expect(pins).toEqual([['search', true]])
  })

  it('折叠回调：用户点行内取消固定，回调 pinned=false；控制器自己点的不会回传', () => {
    const { rows } = sidebar([{ label: '会话回收站' }, { label: '搜索' }])
    const pins: [string, boolean][] = []
    bindSidebarSorting(null, (id, pinned) => pins.push([id, pinned]))
    const stop = watchSidebarPinActions(document)
    applySidebarLayout(document, PANELS, EXPANDED)

    rows.get('搜索')?.unpin.click()
    expect(pins).toEqual([['search', false]])
    expect(rows.get('搜索')?.row.isConnected).toBe(false)

    pins.length = 0
    applySidebarLayout(document, PANELS, { ...EXPANDED, collapsed: ['search'] })
    expect(rows.get('搜索')?.row.isConnected).toBe(false)
    expect(pins).toEqual([])
    stop()
  })

  it('旧版折叠残留：重新落地时去掉旧标记与遗留的 display:none', () => {
    const { rows } = sidebar([{ label: '搜索' }])
    const search = rows.get('搜索')
    if (search !== undefined) {
      search.row.setAttribute('data-dsh-session-toolkit-collapsed', '1')
      search.row.style.display = 'none'
    }
    applySidebarLayout(document, PANELS, EXPANDED)
    expect(search?.row.hasAttribute('data-dsh-session-toolkit-collapsed')).toBe(false)
    expect(search?.row.style.display).toBe('')
  })

  it('宿主的「更多」行固定到最后：不改 display、不加标记，卸载还原 order', () => {
    const { rows } = sidebar([{ label: '会话回收站' }, { label: 'More' }])
    const more = rows.get('More')
    more?.main.setAttribute('aria-haspopup', 'menu')

    applySidebarLayout(document, PANELS, { ...EXPANDED, collapsed: ['trash', 'more'] })

    expect(more?.row.style.order).toBe(String(PANELS.length))
    expect(more?.row.style.display).toBe('')
    expect(more?.row.hasAttribute('data-dsh-session-toolkit-collapsed')).toBe(false)
    expect(rows.get('会话回收站')?.row.style.order).toBe('0')

    disposeSidebarLayout(document)
    expect(more?.row.style.order).toBe('')
  })

  it('幂等：宿主重渲染后再调一次不叠手柄；dispose 把 order 与标记还原', () => {
    const { rows } = sidebar([{ label: '会话回收站', rowDisplay: 'block' }, { label: '搜索' }])
    const layout: SidebarLayout = { order: ['search', 'trash'], collapsed: [] }

    applySidebarLayout(document, PANELS, layout)
    applySidebarLayout(document, PANELS, layout)
    const trash = rows.get('会话回收站')
    expect(trash?.row.querySelectorAll('[data-dsh-session-toolkit-move-group]')).toHaveLength(1)
    expect(trash?.row.style.order).toBe('1')

    disposeSidebarLayout(document)

    expect(trash?.row.style.order).toBe('')
    expect(trash?.row.style.display).toBe('block')
    expect(trash?.row.hasAttribute('data-dsh-session-toolkit-row')).toBe(false)
  })

  it('原地排序：每行尾组里补一枚手柄，落点换算成可见下标回调', () => {
    const { rows } = sidebar([{ label: '会话回收站' }, { label: '搜索' }, { label: '设置' }])
    const moves: [number, number][] = []
    bindSidebarSorting((from, to) => {
      moves.push([from, to])
    }, null)

    applySidebarLayout(document, PANELS, EXPANDED)
    const trash = rows.get('会话回收站')
    const handle = trash?.row.querySelector('[data-dsh-session-toolkit-drag-handle]')
    expect(handle).not.toBeNull()
    expect(handle?.getAttribute('draggable')).toBe('true')
    expect(handle?.parentElement?.hasAttribute('data-dsh-session-toolkit-move-group')).toBe(true)
    expect(trash?.row.firstChild).not.toBe(handle)
    expect(trash?.row.querySelector('[data-dsh-session-toolkit-move]')).toBeNull()

    applySidebarLayout(document, PANELS, { ...EXPANDED, collapsed: ['search'] })
    expect(rows.get('搜索')?.row.isConnected).toBe(false)

    // 宿主重新渲染出三行后，把「会话回收站」拖到「设置」下半：可见下标 0 → 2
    document.body.innerHTML = ''
    const fresh = sidebar([{ label: '会话回收站' }, { label: '搜索' }, { label: '设置' }])
    const trashRow = fresh.rows.get('会话回收站')?.row
    applySidebarLayout(document, PANELS, EXPANDED)
    const settings = fresh.rows.get('设置')
    if (settings !== undefined) {
      settings.row.getBoundingClientRect = () => ({
        top: 40,
        bottom: 60,
        height: 20,
        left: 0,
        right: 100,
        width: 100,
        x: 0,
        y: 40,
        toJSON: () => ({}),
      })
    }
    trashRow?.setAttribute('data-dsh-session-toolkit-dragging', '1')
    const drop = new Event('drop', { bubbles: true })
    Object.defineProperty(drop, 'clientY', { value: 55 })
    Object.defineProperty(drop, 'dataTransfer', { value: { dropEffect: 'move' } })
    settings?.row.dispatchEvent(drop)

    expect(moves).toEqual([[0, 2]])
  })

  it('卸载：手柄摘掉，拖动标记与落点线一起还原', () => {
    const { rows } = sidebar([{ label: '会话回收站' }])
    applySidebarLayout(document, PANELS, EXPANDED)
    const trash = rows.get('会话回收站')
    trash?.row.setAttribute('data-dsh-session-toolkit-dragging', '1')

    disposeSidebarLayout(document)

    expect(trash?.row.querySelector('[data-dsh-session-toolkit-drag-handle]')).toBeNull()
    expect(trash?.row.querySelector('[data-dsh-session-toolkit-move-group]')).toBeNull()
    expect(trash?.row.hasAttribute('data-dsh-session-toolkit-row')).toBe(false)
    expect(trash?.row.hasAttribute('data-dsh-session-toolkit-dragging')).toBe(false)
    expect(trash?.row.style.boxShadow).toBe('')
  })

  it('悬停样式只注入一次：样式表钉在 head 里，重画不重复', () => {
    sidebar([{ label: '会话回收站' }])
    applySidebarLayout(document, PANELS, EXPANDED)
    applySidebarLayout(document, PANELS, EXPANDED)

    const styles = document.head.querySelectorAll('style[data-dsh-session-toolkit-style]')
    expect(styles).toHaveLength(1)
    expect(styles[0]?.textContent).toContain(':hover [data-dsh-session-toolkit-move-group]')
  })

  it('不再有上移/下移/折叠按钮，也不自建「更多」分组', () => {
    const { nav } = sidebar([{ label: '会话回收站' }, { label: '搜索' }])
    applySidebarLayout(document, PANELS, { ...EXPANDED, collapsed: ['search'] })
    expect(nav.querySelector('[data-dsh-session-toolkit-move]')).toBeNull()
    expect(nav.querySelector('[data-dsh-session-toolkit-more-group]')).toBeNull()
    expect(nav.querySelector('[data-dsh-session-toolkit-restore]')).toBeNull()
  })
})
