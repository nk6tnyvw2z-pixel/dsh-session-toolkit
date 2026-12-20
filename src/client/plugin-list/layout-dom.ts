/**
 * 把布局偏好落到宿主侧边栏的 DOM 上：认出面板行、排次序，并让宿主的固定状态成为唯一真相。
 *
 * 为什么只能这么改（宿主没给别的口子）：`sidebar.panellist` 的槽位服务**没有运行时改序 API**
 * （`register` / `registerFactory` / `entriesOfSlot` / `subscribe` 而已，`order` 一注册就冻住），
 * 面板行的 DOM 也**不带任何 `data-*` 可寻址标识**（只有 `aria-label` / `aria-current`）。
 * 所以：
 *  - **识别**按 `button[aria-label]` + `closest('nav')` 配对——不依赖哈希类名，宿主换代改名也认得出；
 *  - **改序**写行的 `style.order`：宿主列表是 `display:flex; flex-direction:column`，行容器是 `.panelEntry`，
 *    `order` 立即生效，不需要搬真节点（搬了反而和 React 的 diff 打架）；
 *  - **折叠**走宿主原生的「从侧边栏取消固定」：宿主把行移出主列表、把这个面板列进「更多」菜单；
 *    「更多」里的固定动作会把面板搬回主列表。我们不隐藏节点，而是按保存的折叠集替用户点宿主的
 *    取消固定按钮；用户自己点取消固定或「更多」里的固定后，由 `watchSidebarPinActions` 回传并写盘。
 *    「更多」行钉在列表最后一行（`order` 排到所有面板之后），不再自建分组（ADR-0096 / ADR-0097）。
 *
 * 所有改动都记原值：卸载时逐字还原内联样式，不把我们的残骸留成宿主的包袱。
 *
 * **侧边栏原地排序**（在侧边栏那一竖排里直接排）：宿主行没有可拖的手柄，所以在行尾悬停组的
 * 最前面放一枚自己的 `⠿`（`draggable`）。手柄放组里而不是行左端，是因为行左端压着宿主入口
 * 按钮的热区，绝对定位的手柄盖上去行就点不动了（真机教训）。行自己接 `dragover` / `drop`，
 * 落点画在行上沿或下沿。悬停组（含手柄）是外来节点，React 重渲染会把它冲掉——
 * `applySidebarLayout` 每次都补齐，所以补齐必须幂等（先查后建），监听器也只能挂一次（查不到才建）。
 */

import type { SidebarLayout, SidebarPanelRef } from './layout-model.js'

/** 给旧版本折叠行用的标记；新版本不再隐藏行，仅用于卸载时清理残留。 */
const LEGACY_COLLAPSED_ATTR = 'data-dsh-session-toolkit-collapsed'
const HANDLE_ATTR = 'data-dsh-session-toolkit-drag-handle'
const DRAGGING_ATTR = 'data-dsh-session-toolkit-dragging'
const MOVE_GROUP_ATTR = 'data-dsh-session-toolkit-move-group'
const MANAGED_ROW_ATTR = 'data-dsh-session-toolkit-row'
const STYLE_ATTR = 'data-dsh-session-toolkit-style'
/** 宿主「更多」菜单的触发按钮；菜单内容来自 `sidebar.panellist.actions` 槽位。 */
const MORE_BUTTON_SELECTOR = 'button[aria-haspopup="menu"]'

/** 拖动手柄的文案；`install.ts` 用当前语言的 copy 值 bind 一次。 */
export interface SidebarSortingLabels {
  /** 手柄的可及名。 */
  readonly handle: string
  /** 手柄的悬停提示（怎么用）。 */
  readonly hint: string
}

/** 内置默认是 zh；`bindSidebarSorting` 用 copy 值覆盖。 */
let labels: SidebarSortingLabels = {
  handle: '拖动手柄',
  hint: '按住手柄拖动可以排序',
}

/** 排序动作的落地回调（可见下标）；`install.ts` 接到控制器，卸载时置回 `null`。 */
let moveListener: ((from: number, to: number) => void) | null = null
/** 宿主固定状态变化的回调（面板 id + 目标固定状态）。 */
let pinListener: ((id: string, pinned: boolean) => void) | null = null
/** 我们替用户点宿主「取消固定」按钮时，忽略随之冒泡的那一次点击。 */
let suppressedClicks = 0

/**
 * 接上排序 / 固定动作与文案；卸载时只传 `null` 即摘掉监听。
 * `pin` 是用户操作宿主固定按钮后的落地回调：`pinned=false` 表示面板被取消固定（折叠），
 * `pinned=true` 表示从「更多」菜单里重新固定回来。
 */
export function bindSidebarSorting(
  move: ((from: number, to: number) => void) | null,
  pin?: ((id: string, pinned: boolean) => void) | null,
  nextLabels?: Partial<SidebarSortingLabels>,
): void {
  moveListener = move
  pinListener = pin ?? null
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
/** 最近一次落地的折叠集，用来分辨用户点的是固定还是取消固定。 */
let currentCollapsed: ReadonlySet<string> = new Set()
/** 已经挂过行级监听的行：React 重建 DOM 会换新节点，同一个节点只挂一次。 */
const boundRows = new WeakSet<HTMLElement>()
/** 行 → 面板 id（用户点取消固定时按 id 回传）。 */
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

/** 面板行按内联 `order` 升序；面板列表以最近一次 `applySidebarLayout` 为准。 */
function sortedRows(doc: Document): HTMLElement[] {
  const panels = currentPanels
  const byLabel = new Map<string, HTMLElement>()
  for (const { row, label } of sidebarPanelRows(doc)) {
    if (!byLabel.has(label)) byLabel.set(label, row)
  }
  const ranked: { row: HTMLElement; rank: number }[] = []
  panels.forEach((panel, index) => {
    const row = byLabel.get(panel.label)
    if (row === undefined) return
    const raw = Number.parseInt(row.style.order, 10)
    ranked.push({ row, rank: Number.isNaN(raw) ? panels.length + index : raw })
  })
  ranked.sort((a, b) => a.rank - b.rank)
  return ranked.map((entry) => entry.row)
}

/**
 * 给一行补齐悬停组（幂等）：手柄负责「起拖」；行尾其余位置是宿主自己的点击语义。
 * 折叠 / 固定不在行内另建按钮，统一走宿主的取消固定和「更多」菜单。
 */
function ensureControls(doc: Document, row: HTMLElement): void {
  ensureStyle(doc)
  row.setAttribute(MANAGED_ROW_ATTR, '1')
  if (getComputedStyle(row).position === 'static') row.style.position = 'relative'
  if (row.querySelector(`[${MOVE_GROUP_ATTR}]`) === null) {
    const group = doc.createElement('span')
    group.setAttribute(MOVE_GROUP_ATTR, '1')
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
  updateControls(row)
}

/** 一行里「宿主自己的悬停按钮」占掉的右边缘宽度（有钉按钮就给它让位）。 */
function rightOffset(row: HTMLElement): string {
  const hostActions = [...row.querySelectorAll('button')]
  // 行里除了主按钮（打开面板），还有宿主的悬停动作（取消固定）时才给它让位。
  const hasHostAction = hostActions.length > 1
  return hasHostAction ? '26px' : '6px'
}

function updateControls(row: HTMLElement): void {
  const group = row.querySelector(`[${MOVE_GROUP_ATTR}]`)
  if (!(group instanceof HTMLElement)) return
  group.style.right = rightOffset(row)
}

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

/** 宿主行里除主按钮外的那个按钮，就是「从侧边栏取消固定」（aria-label 含面板名）。 */
function hostUnpinButton(row: HTMLElement, label: string): HTMLButtonElement | null {
  for (const button of row.querySelectorAll<HTMLButtonElement>('button')) {
    const aria = button.getAttribute('aria-label') ?? ''
    if (aria === label) continue
    if (aria.includes(label)) return button
  }
  return null
}

/** 替用户点宿主的取消固定；宿主没给按钮（例如固定面板）就返回 false，交给调用方回退。 */
function unpinWithHost(row: HTMLElement, label: string): boolean {
  const button = hostUnpinButton(row, label)
  if (button === null) return false
  suppressedClicks += 1
  try {
    button.click()
  } finally {
    suppressedClicks -= 1
  }
  return true
}

function panelForRow(row: HTMLElement): SidebarPanelRef | undefined {
  const id = rowIds.get(row)
  if (id !== undefined) {
    const known = currentPanels.find((panel) => panel.id === id)
    if (known !== undefined) return known
  }
  const button = row.querySelector('button[aria-label]')
  if (!(button instanceof HTMLButtonElement)) return undefined
  const label = button.getAttribute('aria-label')
  return currentPanels.find((panel) => panel.label === label)
}

/** 从菜单项的 aria-label 里找最长的面板名匹配；宿主所有语言的固定文案都含面板名。 */
function panelFromMenuLabel(aria: string): SidebarPanelRef | undefined {
  let best: SidebarPanelRef | undefined
  for (const panel of currentPanels) {
    if (panel.label === '' || !aria.includes(panel.label)) continue
    if (best === undefined || panel.label.length > best.label.length) best = panel
  }
  return best
}

/**
 * 监听用户在宿主界面上的固定 / 取消固定，把状态回传给控制器。
 * 宿主「更多」菜单里的固定项是 `role="menuitem"` 且 aria-label 含面板名；
 * 行内取消固定按钮在 nav 行里、不是主按钮、aria-label 也含面板名。
 * 只对与当前折叠集相反的操作回调，避免把浏览菜单等恰好含面板名的按钮误认成固定。
 */
export function watchSidebarPinActions(doc: Document): () => void {
  const onClick = (event: Event): void => {
    if (suppressedClicks > 0 || pinListener === null) return
    const target = event.target
    if (!(target instanceof Element)) return
    const button = target.closest('button')
    if (!(button instanceof HTMLButtonElement)) return
    const aria = button.getAttribute('aria-label') ?? ''
    if (aria === '') return
    if (button.getAttribute('role') === 'menuitem') {
      const panel = panelFromMenuLabel(aria)
      if (panel !== undefined && currentCollapsed.has(panel.id)) pinListener(panel.id, true)
      return
    }
    const nav = button.closest('nav')
    if (nav === null || !(nav instanceof HTMLElement)) return
    const row = rowOf(button, nav)
    const panel = panelForRow(row)
    if (panel === undefined || button.getAttribute('aria-label') === panel.label) return
    if (currentCollapsed.has(panel.id)) return
    if (!aria.includes(panel.label)) return
    pinListener(panel.id, false)
  }
  doc.addEventListener('click', onClick, true)
  return () => doc.removeEventListener('click', onClick, true)
}

/**
 * 按 `panels` + `layout` 重排并让折叠面板进入宿主「更多」。可反复调用（宿主重渲染、语言切换、
 * DOM 被 React 重建之后都要再调一次）；未知面板不动；宿主的「更多」行单独钉到最后，不参与面板配对。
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
  currentCollapsed = new Set(layout.collapsed)
  layout.order.forEach((id, index) => {
    rank.set(id, index)
  })
  const collapsed = currentCollapsed
  for (const panel of panels) {
    const row = byLabel.get(panel.label)
    if (row === undefined) continue
    rowIds.set(row, panel.id)
    setOrder(row, rank.get(panel.id) ?? panels.length)
    if (collapsed.has(panel.id) && unpinWithHost(row, panel.label)) continue
    row.removeAttribute(LEGACY_COLLAPSED_ATTR)
    if (row.style.display === 'none') row.style.removeProperty('display')
    ensureControls(doc, row)
  }
  pinMoreRows(doc, panels.length)
}

/** 卸载 / HMR 换代：把手柄、组、order 与旧版折叠标记还原；宿主的固定状态保持不动。 */
export function disposeSidebarLayout(doc: Document): void {
  for (const { row } of sidebarPanelRows(doc)) {
    row.querySelector(`[${HANDLE_ATTR}]`)?.remove()
    row.querySelector(`[${MOVE_GROUP_ATTR}]`)?.remove()
    row.removeAttribute(MANAGED_ROW_ATTR)
    row.removeAttribute(LEGACY_COLLAPSED_ATTR)
    paintDropLine(row, null)
    row.removeAttribute(DRAGGING_ATTR)
    const previous = orderMemory.get(row)
    orderMemory.delete(row)
    if (previous === undefined || previous === '') row.style.removeProperty('order')
    else row.style.order = previous
  }
  currentPanels = []
  currentCollapsed = new Set()
}
