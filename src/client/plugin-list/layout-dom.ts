/**
 * 把布局偏好落到宿主侧边栏的 DOM 上：认出面板行、排次序、收起内容。
 *
 * 为什么只能这么改（宿主没给别的口子）：`sidebar.panellist` 的槽位服务**没有运行时改序 API**
 * （`register` / `registerFactory` / `entriesOfSlot` / `subscribe` 而已，`order` 一注册就冻住），
 * 面板行的 DOM 也**不带任何 `data-*` 可寻址标识**（只有 `aria-label` / `aria-current`）。
 * 所以：
 *  - **识别**按 `button[aria-label]` + `closest('nav')` 配对——不依赖哈希类名，宿主换代改名也认得出；
 *  - **改序**写行的 `style.order`：宿主列表是 `display:flex; flex-direction:column`，行容器是 `.panelEntry`，
 *    `order` 立即生效，不需要搬真节点（搬了反而和 React 的 diff 打架）；
 *  - **折叠**整行隐藏：折叠行在主列表里 `display: none`，不占位；还原入口直接住宿主的「更多」菜单
 *    （本插件注册进 `sidebar.panellist.actions` 槽位，见 `collapsed-menu.tsx`）。本模块只负责把宿主的
 *    「更多」行钉在列表最后一行（`order` 排到所有面板之后），不再自建分组（ADR-0096 / ADR-0097）。
 *
 * 所有改动都记原值：展开或卸载时逐字还原，不把我们的内联样式留成宿主的残骸。
 *
 * **侧边栏原地排序**（在侧边栏那一竖排里直接排）：宿主行没有可拖的手柄，所以在行尾悬停组的
 * 最前面放一枚自己的 `⠿`（`draggable`）。手柄放组里而不是行左端，是因为行左端压着宿主入口
 * 按钮的热区，绝对定位的手柄盖上去行就点不动了（真机教训）。行自己接 `dragover` / `drop`，
 * 落点画在行上沿或下沿。悬停组（含手柄）是外来节点，React 重渲染会把它冲掉——
 * `applySidebarLayout` 每次都补齐，所以补齐必须幂等（先查后建），监听器也只能挂一次（查不到才建）。
 */

import type { SidebarLayout, SidebarPanelRef } from './layout-model.js'

const COLLAPSED_ATTR = 'data-dsh-session-toolkit-collapsed'
const HANDLE_ATTR = 'data-dsh-session-toolkit-drag-handle'
const DRAGGING_ATTR = 'data-dsh-session-toolkit-dragging'

const MOVE_GROUP_ATTR = 'data-dsh-session-toolkit-move-group'
const MOVE_BUTTON_ATTR = 'data-dsh-session-toolkit-move'
const MANAGED_ROW_ATTR = 'data-dsh-session-toolkit-row'
const STYLE_ATTR = 'data-dsh-session-toolkit-style'
/** 宿主「更多」菜单的触发按钮；菜单内容来自 `sidebar.panellist.actions` 槽位。 */
const MORE_BUTTON_SELECTOR = 'button[aria-haspopup="menu"]'

/** 悬停组与行内动作的全部文案；`install.ts` 用当前语言的 copy 值 bind 一次。 */
export interface SidebarSortingLabels {
  /** 手柄的可及名。 */
  readonly handle: string
  /** 手柄的悬停提示（怎么用）。 */
  readonly hint: string
  readonly up: string
  readonly down: string
  /** 折叠动作的可及名与悬停提示。 */
  readonly collapse: string
}

/** 内置默认是 zh；`bindSidebarSorting` 用 copy 值覆盖。 */
let labels: SidebarSortingLabels = {
  handle: '拖动手柄',
  hint: '按住手柄拖动可以排序',
  up: '上移',
  down: '下移',
  collapse: '折叠',
}

/** 排序动作的落地回调（可见下标）；`install.ts` 接到控制器，卸载时置回 `null`。 */
let moveListener: ((from: number, to: number) => void) | null = null
/** 折叠 / 还原动作的落地回调（面板 id）。 */
let toggleListener: ((id: string) => void) | null = null

/** 接上排序 / 折叠动作与文案；卸载时只传 `null` 即摘掉两个监听。 */
export function bindSidebarSorting(
  move: ((from: number, to: number) => void) | null,
  toggle?: ((id: string) => void) | null,
  nextLabels?: Partial<SidebarSortingLabels>,
): void {
  moveListener = move
  toggleListener = toggle ?? null
  if (nextLabels !== undefined) labels = { ...labels, ...nextLabels }
}

/**
 * 悬停才露的行尾组，样式跟宿主「从侧边栏取消固定」那颗钉按钮同一路数：
 * 平时透明且不接指针，行 hover 时淡入。用一张一次性样式表而不是逐个监听，DOM 重建也不会漏挂。
 */
const HOVER_CSS = [
  `[${MANAGED_ROW_ATTR}] [${MOVE_GROUP_ATTR}] { opacity: 0; transition: opacity .12s ease; }`,
  `[${MANAGED_ROW_ATTR}]:hover [${MOVE_GROUP_ATTR}], [${MANAGED_ROW_ATTR}]:focus-within [${MOVE_GROUP_ATTR}] { opacity: 1; }`,
  `[${MOVE_GROUP_ATTR}] { position: absolute; top: 50%; transform: translateY(-50%); display: inline-flex; align-items: center; gap: 2px; z-index: 2; }`,
  `[${MOVE_BUTTON_ATTR}] { display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; padding: 0; border: 0; border-radius: 4px; background: transparent; color: inherit; font-size: 11px; line-height: 1; cursor: pointer; }`,
  `[${MOVE_BUTTON_ATTR}]:hover { background: rgba(127, 127, 127, .18); }`,
  `[${MOVE_BUTTON_ATTR}]:disabled { opacity: .3; cursor: default; background: transparent; }`,
  `[${HANDLE_ATTR}] { display: inline-flex; align-items: center; justify-content: center; width: 14px; height: 20px; padding: 0; border: 0; border-radius: 4px; background: transparent; color: inherit; font-size: 12px; line-height: 1; cursor: grab; user-select: none; }`,
].join('\n')

function ensureStyle(doc: Document): void {
  if (doc.head.querySelector(`style[${STYLE_ATTR}]`) !== null) return
  const style = doc.createElement('style')
  style.setAttribute(STYLE_ATTR, '1')
  style.textContent = HOVER_CSS
  doc.head.appendChild(style)
}
/** 最近一次落地的面板清单（排序下标按它算，避免把监听器闭包钉死在旧清单上）。 */
let currentPanels: readonly SidebarPanelRef[] = []
/** 已经挂过行级监听的行：React 重建 DOM 会换新节点，同一个节点只挂一次。 */
const boundRows = new WeakSet<HTMLElement>()
/** 行 → 面板 id（折叠回调要的是 id，不是可见下标）。 */
const rowIds = new WeakMap<HTMLElement, string>()

/** 拖动中的落点提示：上沿 / 下沿各一条 2px 线。 */
function paintDropLine(row: HTMLElement, after: boolean | null): void {
  const color = 'var(--dsw-alias-brand-primary, #4f8cff)'
  if (after === null) {
    row.style.removeProperty('box-shadow')
    return
  }
  row.style.boxShadow = after ? `inset 0 -2px 0 0 ${color}` : `inset 0 2px 0 0 ${color}`
}

function clearDropMarks(doc: Document): void {
  for (const { row } of sidebarPanelRows(doc)) {
    paintDropLine(row, null)
    row.removeAttribute(DRAGGING_ATTR)
  }
}

/** 可见面板行，按内联 `order` 升序；折叠行不参与排序。 */
function sortedRows(doc: Document): HTMLElement[] {
  const panels = currentPanels
  const byLabel = new Map<string, HTMLElement>()
  for (const { row, label } of sidebarPanelRows(doc)) {
    if (!byLabel.has(label)) byLabel.set(label, row)
  }
  const ranked: { row: HTMLElement; rank: number }[] = []
  panels.forEach((panel, index) => {
    const row = byLabel.get(panel.label)
    if (row === undefined || row.hasAttribute(COLLAPSED_ATTR)) return
    const raw = Number.parseInt(row.style.order, 10)
    ranked.push({ row, rank: Number.isNaN(raw) ? panels.length + index : raw })
  })
  ranked.sort((a, b) => a.rank - b.rank)
  return ranked.map((entry) => entry.row)
}

/**
 * 给一行补齐悬停组（幂等）：手柄负责「起拖」，两颗箭头换邻位，折叠把整行收走；
 * 组外其余位置仍是宿主的点击语义。
 */
function ensureControls(doc: Document, row: HTMLElement): void {
  ensureStyle(doc)
  row.setAttribute(MANAGED_ROW_ATTR, '1')
  if (getComputedStyle(row).position === 'static') row.style.position = 'relative'
  if (row.querySelector(`[${MOVE_GROUP_ATTR}]`) === null) {
    const group = doc.createElement('span')
    group.setAttribute(MOVE_GROUP_ATTR, '1')
    // 手柄放组里第一格：行左端压着宿主入口按钮的热区，绝对定位的手柄盖上去行就点不动了（真机教训）。
    const handle = doc.createElement('span')
    handle.setAttribute(HANDLE_ATTR, '1')
    handle.setAttribute('role', 'button')
    handle.setAttribute('aria-label', labels.handle)
    handle.setAttribute('title', labels.hint)
    handle.setAttribute('draggable', 'true')
    handle.textContent = '⠿'
    handle.addEventListener('dragstart', (event) => {
      event.stopPropagation()
      row.setAttribute(DRAGGING_ATTR, '1')
      const transfer = event.dataTransfer
      try {
        if (transfer !== null) {
          transfer.setData('text/plain', 'sidebar-panel')
          transfer.effectAllowed = 'move'
        }
      } catch {
        // 只读 dataTransfer 的宿主：落点按 DOM 现算，不依赖这里写入的数据。
      }
    })
    handle.addEventListener('dragend', () => {
      clearDropMarks(doc)
    })
    group.appendChild(handle)
    for (const [key, text] of [
      ['up', '↑'],
      ['down', '↓'],
      ['collapse', '▾'],
    ] as const) {
      const button = doc.createElement('button')
      button.type = 'button'
      button.setAttribute(MOVE_BUTTON_ATTR, key)
      button.setAttribute('aria-label', key === 'collapse' ? labels.collapse : key === 'up' ? labels.up : labels.down)
      if (key === 'collapse') button.setAttribute('title', labels.collapse)
      button.textContent = text
      button.addEventListener('click', (event) => {
        event.preventDefault()
        event.stopPropagation()
        if (key === 'collapse') {
          const id = rowIds.get(row)
          if (id !== undefined && toggleListener !== null) toggleListener(id)
          return
        }
        if (moveListener === null) return
        const rows = sortedRows(doc)
        const index = rows.indexOf(row)
        if (index < 0) return
        const to = key === 'up' ? index - 1 : index + 1
        if (to < 0 || to >= rows.length) return
        moveListener(index, to)
      })
      group.appendChild(button)
    }
    row.appendChild(group)
  }
  if (!boundRows.has(row)) {
    boundRows.add(row)
    row.addEventListener('dragover', (event) => {
      if (moveListener === null) return
      event.preventDefault()
      const transfer = event.dataTransfer
      if (transfer !== null) transfer.dropEffect = 'move'
      const box = row.getBoundingClientRect()
      paintDropLine(row, event.clientY > box.top + box.height / 2)
    })
    row.addEventListener('dragleave', () => {
      if (!row.hasAttribute(DRAGGING_ATTR)) paintDropLine(row, null)
    })
    row.addEventListener('drop', (event) => {
      if (moveListener === null) return
      event.preventDefault()
      const rows = sortedRows(doc)
      const target = rows.indexOf(row)
      const source = rows.findIndex((candidate) => candidate.hasAttribute(DRAGGING_ATTR))
      const box = row.getBoundingClientRect()
      const after = event.clientY > box.top + box.height / 2
      clearDropMarks(doc)
      if (target < 0 || source < 0) return
      let to = target + (after ? 1 : 0)
      if (source < to) to -= 1
      if (to === source) return
      moveListener(source, to)
    })
  }
  updateControls(doc, row)
}

/** 一行里「宿主自己的悬停按钮」占掉的右边缘宽度（有钉按钮就给它让位）。 */
function rightOffset(row: HTMLElement): string {
  const hostActions = [...row.querySelectorAll('button')].filter(
    (button) => !button.hasAttribute(MOVE_BUTTON_ATTR),
  )
  // 行里除了主按钮（打开面板），还有宿主的悬停动作（取消固定）时才给它让位。
  const hasHostAction = hostActions.length > 1
  return hasHostAction ? '26px' : '6px'
}

/** 按当前可见顺序刷新这一行的上移 / 下移按钮：首行的上移、末行的下移置灰。 */
function updateControls(doc: Document, row: HTMLElement): void {
  const group = row.querySelector(`[${MOVE_GROUP_ATTR}]`)
  if (!(group instanceof HTMLElement)) return
  const rows = sortedRows(doc)
  const index = rows.indexOf(row)
  group.style.right = rightOffset(row)
  for (const button of group.querySelectorAll<HTMLButtonElement>(`[${MOVE_BUTTON_ATTR}]`)) {
    const key = button.getAttribute(MOVE_BUTTON_ATTR)
    if (key === 'collapse') continue
    const up = key === 'up'
    button.disabled = index < 0 || (up ? index === 0 : index === rows.length - 1)
  }
}

/** 被隐藏的行 → 隐藏前的内联 `display`（卸载 / 还原时按原值还回去）。 */
const hiddenDisplay = new WeakMap<HTMLElement, string>()
/** 每行被我们改过的内联 `order` 原值。 */
const orderMemory = new WeakMap<HTMLElement, string>()

/** 行容器：从按钮往上走到 `nav` 的直接子元素。 */
function rowOf(button: HTMLElement, nav: HTMLElement): HTMLElement {
  let node = button
  while (node.parentElement !== null && node.parentElement !== nav) node = node.parentElement
  return node
}

/**
 * 当前文档里能认出的面板行：`aria-label` 是宿主给按钮的唯一可读标识（宿主的「更多」行也会命中，
 * 配对时自然落空）。
 * 只在 `nav` 里找：侧边栏列表就是 `<nav>`，这样不会去扫正文里成百上千个按钮（流式输出时每帧都会调）。
 */
export function sidebarPanelRows(doc: Document): readonly { readonly row: HTMLElement; readonly label: string }[] {
  const rows: { row: HTMLElement; label: string }[] = []
  const seen = new Set<HTMLElement>()
  for (const nav of doc.querySelectorAll('nav')) {
    if (!(nav instanceof HTMLElement)) continue
    for (const element of nav.querySelectorAll('button')) {
      if (!(element instanceof HTMLElement)) continue
      const label = element.getAttribute('aria-label')
      if (label === null || label === '') continue
      const row = rowOf(element, nav)
      if (seen.has(row)) continue
      seen.add(row)
      rows.push({ row, label })
    }
  }
  return rows
}

function hide(row: HTMLElement): void {
  row.setAttribute(COLLAPSED_ATTR, '1')
  if (!hiddenDisplay.has(row)) hiddenDisplay.set(row, row.style.display)
  row.style.display = 'none'
  // 折叠行连悬停组一起摘：整行都不可见，组留着只会被误碰（展开时 `applySidebarLayout` 会补回来）。
  row.querySelector(`[${MOVE_GROUP_ATTR}]`)?.remove()
}

function reveal(row: HTMLElement): void {
  row.removeAttribute(COLLAPSED_ATTR)
  const previous = hiddenDisplay.get(row)
  hiddenDisplay.delete(row)
  if (previous === undefined || previous === '') row.style.removeProperty('display')
  else row.style.display = previous
}

function setOrder(row: HTMLElement, order: number): void {
  if (!orderMemory.has(row)) orderMemory.set(row, row.style.order)
  row.style.order = String(order)
}

/**
 * 把宿主「更多」行钉在列表最后一行：宿主把「更多」按钮直接放在面板列表的 `nav` 里，
 * 我们给它的行容器写 `order = 面板数`，排到所有面板之后。行容器按 `rowOf(button, nav)` 算，
 * 不管菜单锚点外面包着什么，跟着宿主的真实结构走。
 */
function pinMoreRows(doc: Document, order: number): void {
  for (const nav of doc.querySelectorAll('nav')) {
    if (!(nav instanceof HTMLElement)) continue
    for (const button of nav.querySelectorAll(MORE_BUTTON_SELECTOR)) {
      if (!(button instanceof HTMLElement)) continue
      setOrder(rowOf(button, nav), order)
    }
  }
}

/**
 * 按 `panels` + `layout` 重排并收起。可反复调用（宿主重渲染、语言切换、DOM 被 React 重建之后都要再调一次）；
 * 未知面板不动；宿主的「更多」行单独钉到最后，不参与面板配对。
 */
export function applySidebarLayout(
  doc: Document,
  panels: readonly SidebarPanelRef[],
  layout: SidebarLayout,
): void {
  const byLabel = new Map<string, HTMLElement>()
  for (const { row, label } of sidebarPanelRows(doc)) {
    if (!byLabel.has(label)) byLabel.set(label, row)
  }
  const rank = new Map<string, number>()
  currentPanels = panels
  layout.order.forEach((id, index) => {
    rank.set(id, index)
  })
  const collapsed = new Set(layout.collapsed)
  for (const panel of panels) {
    const row = byLabel.get(panel.label)
    if (row === undefined) continue
    rowIds.set(row, panel.id)
    setOrder(row, rank.get(panel.id) ?? panels.length)
    if (collapsed.has(panel.id)) {
      hide(row)
      continue
    }
    reveal(row)
    ensureControls(doc, row)
  }
  pinMoreRows(doc, panels.length)
}

/** 卸载 / HMR 换代：把 `order`、`display`、折叠标记全部还原。 */
export function disposeSidebarLayout(doc: Document): void {
  for (const { row } of sidebarPanelRows(doc)) {
    row.querySelector(`[${HANDLE_ATTR}]`)?.remove()
    row.querySelector(`[${MOVE_GROUP_ATTR}]`)?.remove()
    row.removeAttribute(MANAGED_ROW_ATTR)
    paintDropLine(row, null)
    row.removeAttribute(DRAGGING_ATTR)
    reveal(row)
    const previous = orderMemory.get(row)
    orderMemory.delete(row)
    if (previous === undefined || previous === '') row.style.removeProperty('order')
    else row.style.order = previous
  }
}
