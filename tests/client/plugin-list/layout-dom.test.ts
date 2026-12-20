/**
 * 侧边栏 DOM 落地：识别、改序、收起、还原。
 *
 * 这是唯一直接碰宿主 DOM 的一层，也是最容易被宿主换代打穿的一层。用例按宿主的**结构**搭现场
 * （`nav` → 行容器 → `button[aria-label]` 包着 glyph / 标题 / 尾部槽，行里可能还有第二个 unpin 按钮），
 * 钉住四件验收事实：排序真的写到行上（验收 3）、折叠整行隐藏、还原按原值还回去、
 * 宿主的「更多」行固定到最后且不被误伤、卸载后 DOM 能回到宿主本来的样子（不留内联残骸）。
 *
 * 现场用 `document.createElement` 逐层搭而不是写 HTML 字符串：宿主把尾部槽**嵌在主按钮里**，
 * 浏览器解析器会把这种嵌套换掉，用例要的是「结构像」，不是「HTML 合法」。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import {
  applySidebarLayout,
  bindSidebarSorting,
  disposeSidebarLayout,
  sidebarPanelRows,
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

/** 按宿主结构搭一个侧边栏；`rowDisplay` 用来预置行内 `display`，验证还原是还原成「原值」而不是「空」。 */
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
    row.append(main, unpin)
    nav.append(row)
    rows.set(panel.label, { row, main, glyph, title, trailing, unpin })
  }
  document.body.append(nav)
  return { nav, rows }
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

  it('折叠：整行收进「更多」——行不占位，行内零件原样不动', () => {
    const { rows } = sidebar([{ label: '会话回收站' }, { label: '搜索' }])
    const trash = rows.get('会话回收站')

    applySidebarLayout(document, PANELS, { ...EXPANDED, collapsed: ['trash'] })

    expect(trash?.row.hasAttribute('data-dsh-session-toolkit-collapsed')).toBe(true)
    expect(trash?.row.style.display).toBe('none')
    expect(trash?.title.style.display).toBe('')
    expect(trash?.trailing.style.display).toBe('')
    expect(trash?.unpin.style.display).toBe('')
    expect(trash?.main.getAttribute('aria-label')).toBe('会话回收站')
    expect(rows.get('搜索')?.row.hasAttribute('data-dsh-session-toolkit-collapsed')).toBe(false)
    expect(rows.get('搜索')?.row.style.display).toBe('')
  })

  it('还原：还原本来的内联 display，本来没有内联值的就把属性删干净', () => {
    const { rows } = sidebar([{ label: '会话回收站', rowDisplay: 'flex' }, { label: '搜索' }])

    applySidebarLayout(document, PANELS, { ...EXPANDED, collapsed: ['trash', 'search'] })
    applySidebarLayout(document, PANELS, EXPANDED)

    expect(rows.get('会话回收站')?.row.style.display).toBe('flex')
    expect(rows.get('搜索')?.row.style.getPropertyValue('display')).toBe('')
    expect(rows.get('会话回收站')?.row.hasAttribute('data-dsh-session-toolkit-collapsed')).toBe(false)
  })

  it('宿主的「更多」行固定到最后：不改 display、不加折叠标记，卸载还原 order', () => {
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

  it('幂等：宿主重渲染后再调一次不叠样式；dispose 把 order、display、标记全还原', () => {
    const { rows } = sidebar([{ label: '会话回收站', rowDisplay: 'block' }, { label: '搜索' }])
    const layout: SidebarLayout = { order: ['search', 'trash'], collapsed: ['trash'] }

    applySidebarLayout(document, PANELS, layout)
    applySidebarLayout(document, PANELS, layout)
    const trash = rows.get('会话回收站')
    expect(trash?.row.style.order).toBe('1')
    expect(trash?.row.style.cssText).not.toMatch(/order: 1;.*order: 1/)

    disposeSidebarLayout(document)

    expect(trash?.row.style.order).toBe('')
    expect(trash?.row.style.display).toBe('block')
    expect(trash?.title.style.display).toBe('')
    expect(trash?.row.hasAttribute('data-dsh-session-toolkit-collapsed')).toBe(false)
  })

  it('原地排序：每行尾组里补一枚手柄，落点换算成可见下标回调；折叠行不补', () => {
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

    applySidebarLayout(document, PANELS, { ...EXPANDED, collapsed: ['search'] })
    expect(rows.get('搜索')?.row.querySelector('[data-dsh-session-toolkit-drag-handle]')).toBeNull()

    // 把「会话回收站」拖到「设置」下半：可见下标 0 → 2
    applySidebarLayout(document, PANELS, EXPANDED)
    const settings = rows.get('设置')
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
    trash?.row.setAttribute('data-dsh-session-toolkit-dragging', '1')
    const drop = new Event('drop', { bubbles: true })
    Object.defineProperty(drop, 'clientY', { value: 55 })
    Object.defineProperty(drop, 'dataTransfer', { value: { dropEffect: 'move' } })
    settings?.row.dispatchEvent(drop)

    expect(moves).toEqual([[0, 2]])
    bindSidebarSorting(null)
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

  it('悬停按钮：每行补上移 / 下移，首行上移与末行下移置灰，点击换邻位', () => {
    const { rows } = sidebar([{ label: '会话回收站' }, { label: '搜索' }, { label: '设置' }])
    const moves: [number, number][] = []
    bindSidebarSorting((from, to) => {
      moves.push([from, to])
    }, null)
    applySidebarLayout(document, PANELS, EXPANDED)
    const pick = (label: string, key: string): HTMLButtonElement | null =>
      rows.get(label)?.row.querySelector<HTMLButtonElement>(`[data-dsh-session-toolkit-move="${key}"]`) ?? null

    expect(pick('会话回收站', 'up')?.disabled).toBe(true)
    expect(pick('会话回收站', 'down')?.disabled).toBe(false)
    expect(pick('搜索', 'up')?.disabled).toBe(false)
    expect(pick('设置', 'down')?.disabled).toBe(true)
    expect(pick('会话回收站', 'up')?.getAttribute('aria-label')).toBe('上移')

    pick('会话回收站', 'down')?.click()
    expect(moves).toEqual([[0, 1]])
    bindSidebarSorting(null)
  })

  it('悬停样式只注入一次：样式表钉在 head 里，重画不重复', () => {
    sidebar([{ label: '会话回收站' }])
    applySidebarLayout(document, PANELS, EXPANDED)
    applySidebarLayout(document, PANELS, EXPANDED)

    const styles = document.head.querySelectorAll('style[data-dsh-session-toolkit-style]')
    expect(styles).toHaveLength(1)
    expect(styles[0]?.textContent).toContain(':hover [data-dsh-session-toolkit-move-group]')
  })

  it('折叠按钮：行尾组里第三颗钮按可见下标回调折叠；折叠行整行隐藏', () => {
    const { rows } = sidebar([{ label: '会话回收站' }, { label: '搜索' }])
    const toggles: string[] = []
    bindSidebarSorting(null, (id) => {
      toggles.push(id)
    })
    applySidebarLayout(document, PANELS, EXPANDED)
    const collapse = rows.get('搜索')?.row.querySelector<HTMLButtonElement>(
      '[data-dsh-session-toolkit-move="collapse"]',
    ) ?? null
    expect(collapse).not.toBeNull()
    collapse?.click()
    expect(toggles).toEqual(['search'])
    bindSidebarSorting(null, null)
  })

  it('不再自建「更多」分组：折叠行只是隐藏，还原入口归宿主「更多」菜单', () => {
    const { rows, nav } = sidebar([{ label: '会话回收站' }, { label: '搜索' }])
    applySidebarLayout(document, PANELS, { ...EXPANDED, collapsed: ['search'] })
    expect(nav.querySelector('[data-dsh-session-toolkit-more-group]')).toBeNull()
    expect(nav.querySelector('[data-dsh-session-toolkit-restore]')).toBeNull()
    expect(rows.get('搜索')?.row.style.display).toBe('none')
  })
})
