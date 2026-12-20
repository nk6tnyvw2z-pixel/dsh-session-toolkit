/**
 * 侧边栏布局的词汇与纯判据：面板参照、顺序归一、拖动位移、收起开关。
 *
 * 这里不碰 DOM 也不碰通道——渲染层（`layout-dom.ts`）与设置卡（`layout-card.tsx`）共用同一份判据，
 * 所以「顺序」只有一种读法：**已存 id 序列 ∩ 现存面板**，缺的面板按宿主现状补在末尾。
 * 两个后果都是想要的：新装的插件不会因为「没进已排序区」而消失，卸载插件残留的 id 也不会占位。
 */

/** 一个侧边栏入口：`id` 是设置键（宿主 `sidebar.panellist` 的槽位 id），`label` 是宿主显示名。 */
export interface SidebarPanelRef {
  readonly id: string
  readonly label: string
}

/** 落库的两格设置：`order` 的顺序即次序，`collapsed` 是收起集。 */
export interface SidebarLayout {
  readonly order: readonly string[]
  readonly collapsed: readonly string[]
}

export const EMPTY_SIDEBAR_LAYOUT: SidebarLayout = { order: [], collapsed: [] }

/** 去重但保留首次出现的位置：损坏设置里重复的 id 不该在界面上长出两行。 */
function dedupe(ids: readonly string[]): readonly string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const id of ids) {
    if (seen.has(id)) continue
    seen.add(id)
    out.push(id)
  }
  return out
}

function sameStrings(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index])
}

/**
 * 把落库偏好夹回现存面板：不认识的 id 丢弃、缺的面板补在末尾、重复的 id 只留第一次。
 * 返回的引用在「输入已经规范」时保持不变——渲染层靠同一引用判「没变化」，不要每次造新对象。
 */
export function normalizeSidebarLayout(
  panels: readonly SidebarPanelRef[],
  layout: SidebarLayout,
): SidebarLayout {
  const hosting = panels.map((panel) => panel.id)
  const known = new Set(hosting)
  const order = dedupe(layout.order.filter((id) => known.has(id)))
  const placed = new Set(order)
  const nextOrder = [...order, ...hosting.filter((id) => !placed.has(id))]
  const collapsed = dedupe(layout.collapsed.filter((id) => known.has(id)))
  return sameStrings(nextOrder, layout.order) && sameStrings(collapsed, layout.collapsed)
    ? layout
    : { order: nextOrder, collapsed }
}

/** 面板清单是否同一份（`id` 与显示名都算：语言切换会改显示名，行就得重配）。 */
export function samePanelList(
  a: readonly SidebarPanelRef[],
  b: readonly SidebarPanelRef[],
): boolean {
  if (a.length !== b.length) return false
  return a.every((panel, index) => {
    const other = b[index]
    return other !== undefined && panel.id === other.id && panel.label === other.label
  })
}

/** 主列表的可见次序：折叠项被抽走，其余保持已存次序。 */
export function visibleSidebarOrder(
  order: readonly string[],
  collapsed: readonly string[],
): readonly string[] {
  if (collapsed.length === 0) return order
  const hidden = new Set(collapsed)
  return order.filter((id) => !hidden.has(id))
}

/** 「更多」分组里的次序：同一份 `order` 过滤出来的折叠项，还原后仍按原位插回。 */
export function collapsedSidebarOrder(
  order: readonly string[],
  collapsed: readonly string[],
): readonly string[] {
  const hidden = new Set(collapsed)
  return order.filter((id) => hidden.has(id))
}

/**
 * 主列表内位移：`from` / `to` 是**可见下标**（折叠项不进主列表，也不参与交换）。
 *
 * 折叠项在 `order` 里占的槽位不动——新可见序列只填回这些槽位，所以「还原后回到原位置」不需要
 * 再存一份位置：槽位本身就是位置。越界或原地不动返回原引用，调用方据此跳过写盘。
 */
export function moveVisibleSidebarPanel(
  order: readonly string[],
  collapsed: readonly string[],
  from: number,
  to: number,
): readonly string[] {
  const visible = visibleSidebarOrder(order, collapsed)
  if (from === to) return order
  if (!Number.isInteger(from) || !Number.isInteger(to)) return order
  if (from < 0 || to < 0 || from >= visible.length || to >= visible.length) return order
  const nextVisible = [...visible]
  const [moved] = nextVisible.splice(from, 1)
  if (moved === undefined) return order
  nextVisible.splice(to, 0, moved)
  if (nextVisible.every((id, index) => id === visible[index])) return order
  const hidden = new Set(collapsed)
  let cursor = 0
  const next = order.map((id) => {
    if (hidden.has(id)) return id
    const value = nextVisible[cursor]
    cursor += 1
    return value ?? id
  })
  return next
}

/** 收起态开关：同一 id 只在数组里出现一次。 */
export function toggleSidebarCollapsed(
  collapsed: readonly string[],
  id: string,
): readonly string[] {
  return collapsed.includes(id)
    ? collapsed.filter((value) => value !== id)
    : [...collapsed, id]
}
