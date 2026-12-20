/**
 * 布局模型：归一、位移、折叠开关。
 *
 * 这里钉的是「设置坏了也不炸」的边界（验收 5 的回退面）：未知 id、重复 id、缺失 id 都只按
 * 宿主现状收敛，不抛错；已规范时返回同一引用，让 `install.ts` 的唤醒路径能靠引用相等短路。
 */
import { describe, expect, it } from 'vitest'
import {
  collapsedSidebarOrder,
  EMPTY_SIDEBAR_LAYOUT,
  moveVisibleSidebarPanel,
  normalizeSidebarLayout,
  samePanelList,
  toggleSidebarCollapsed,
  visibleSidebarOrder,
  type SidebarPanelRef,
} from '../../../src/client/plugin-list/layout-model.js'

const PANELS: readonly SidebarPanelRef[] = [
  { id: 'trash', label: '会话回收站' },
  { id: 'search', label: '搜索' },
  { id: 'settings', label: '设置' },
]

describe('侧边栏布局模型', () => {
  it('没存过设置：空布局归一成宿主顺序、全展开', () => {
    expect(normalizeSidebarLayout(PANELS, EMPTY_SIDEBAR_LAYOUT)).toEqual({
      order: ['trash', 'search', 'settings'],
      collapsed: [],
    })
  })

  it('设置指向已卸载的面板、重复、漏掉新面板：按宿主现状收敛而不抛错', () => {
    const layout = normalizeSidebarLayout(PANELS, {
      order: ['gone', 'settings', 'settings', 'trash'],
      collapsed: ['gone', 'search', 'search'],
    })

    expect(layout.order).toEqual(['settings', 'trash', 'search'])
    expect(layout.collapsed).toEqual(['search'])
  })

  it('已经规范时返回同一引用（唤醒路径靠它短路）', () => {
    const layout = { order: ['search', 'trash', 'settings'], collapsed: ['trash'] } as const
    expect(normalizeSidebarLayout(PANELS, layout)).toBe(layout)
  })

  it('显示名变了算清单变了：配对要重算', () => {
    expect(samePanelList(PANELS, PANELS)).toBe(true)
    expect(samePanelList(PANELS, [{ id: 'trash', label: '会话回收站（3）' }, ...PANELS.slice(1)])).toBe(false)
    expect(samePanelList(PANELS, PANELS.slice(0, 2))).toBe(false)
  })

  it('可见序列与「更多」序列：同一份 order 两边分完，互不重叠', () => {
    const order = ['a', 'b', 'c', 'd']
    expect(visibleSidebarOrder(order, ['b', 'd'])).toEqual(['a', 'c'])
    expect(collapsedSidebarOrder(order, ['b', 'd'])).toEqual(['b', 'd'])
    expect(visibleSidebarOrder(order, [])).toBe(order)
  })

  it('主列表位移：往后挪、往前挪都得到目标可见顺序', () => {
    expect(moveVisibleSidebarPanel(['a', 'b', 'c', 'd'], [], 0, 2)).toEqual(['b', 'c', 'a', 'd'])
    expect(moveVisibleSidebarPanel(['a', 'b', 'c', 'd'], [], 3, 1)).toEqual(['a', 'd', 'b', 'c'])
  })

  it('主列表位移跳过折叠项：折叠项的槽位不动，还原后回原位', () => {
    // 折叠 b 后可见序列是 a/c/d；把 a 拖到最后 → 可见 c/d/a，b 的原槽位仍是 index 1。
    const order = ['a', 'b', 'c', 'd']
    expect(moveVisibleSidebarPanel(order, ['b'], 0, 2)).toEqual(['c', 'b', 'd', 'a'])
    // 把 d 拖到最前 → 可见 d/a/c，b 槽位不动。
    expect(moveVisibleSidebarPanel(order, ['b'], 2, 0)).toEqual(['d', 'b', 'a', 'c'])
  })

  it('主列表位移的无效输入返回原引用：原地、越界都不动', () => {
    const order = ['a', 'b', 'c']
    expect(moveVisibleSidebarPanel(order, [], 1, 1)).toBe(order)
    expect(moveVisibleSidebarPanel(order, [], 0, 3)).toBe(order)
    expect(moveVisibleSidebarPanel(order, [], -1, 0)).toBe(order)
    // 可见下标按可见长度算：两个都折叠时，任何可见下标都越界。
    const allHidden = ['a', 'b']
    expect(moveVisibleSidebarPanel(allHidden, ['a', 'b'], 0, 1)).toBe(allHidden)
  })

  it('折叠开关：收起是加入、再次点击是展开', () => {
    expect(toggleSidebarCollapsed([], 'trash')).toEqual(['trash'])
    expect(toggleSidebarCollapsed(['trash'], 'trash')).toEqual([])
    expect(toggleSidebarCollapsed(['trash'], 'search')).toEqual(['trash', 'search'])
  })
})
