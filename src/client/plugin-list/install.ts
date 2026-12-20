/**
 * 把侧边栏管理接到宿主上：读面板清单 → 建控制器 → 订阅清单与 DOM → 首次读盘并落地。
 *
 * 三条唤醒路径缺一不可（任何一条断了都会出现「改了但没生效」）：
 *  1. `ctx.slots.subscribe('sidebar.panellist')`——插件装卸 / 顺序元数据变化时宿主会叫；
 *  2. MutationObserver——React 重渲染会把我们的内联 `order` / `display` 冲掉，DOM 一变就重新落地；
 *  3. 用户操作（拖动 / 收起 / 恢复默认）——走控制器自己的写盘路径。
 *
 * 观察面只留 childList 与 `aria-label`：我们自己的样式属性不会触发回调，
 * 否则就是「改样式 → 观察者 → 再改样式」的自激环。回调按帧合并（流式输出时 DOM 每帧都在动）。
 */

import { applySidebarLayout, bindSidebarSorting, disposeSidebarLayout } from './layout-dom.js'
import type { ClientContextLike } from '../core/context.js'
import { zhTranslate } from '../core/copy.js'
import type { SidebarPanelRef } from './layout-model.js'
import {
  createLayoutController,
  installLayoutController,
  releaseLayoutController,
  type SidebarLayoutChannel,
} from './layout-store.js'

/** 宿主侧边栏面板列表的槽位名（与 `src/client/index.tsx` 的 `PANEL_SLOT` 同一个座位）。 */
const PANEL_SLOT = 'sidebar.panellist'

/** 面板清单的读法：宿主 sidebar 插件对同一张表的投影（`id` 是设置键，`label` 是显示名）。 */
function readPanels(client: ClientContextLike): readonly SidebarPanelRef[] {
  const entries = client.slots.entriesOfSlot?.(PANEL_SLOT) ?? []
  const panels: SidebarPanelRef[] = []
  for (const entry of entries) {
    const { id, label } = entry.options
    if (id === undefined || id === '') continue
    const resolved = typeof label === 'function' ? label() : label
    panels.push({ id, label: resolved === undefined || resolved === '' ? id : resolved })
  }
  return panels
}

export type SidebarLayoutInstallDeps = SidebarLayoutChannel

/**
 * 装上侧边栏布局：返回卸载函数（摘观察者 / 退订阅 / 还原被改过的行）。
 * 不抛：观察面是增强，装不上只是少一条唤醒路径，不该把已注册的槽位贡献连带打掉。
 */
export function installSidebarLayout(
  client: ClientContextLike,
  channel: SidebarLayoutInstallDeps,
): () => void {
  const controller = createLayoutController({
    ...channel,
    panels: () => readPanels(client),
    apply: (panels, layout) => {
      applySidebarLayout(document, panels, layout)
    },
  })
  installLayoutController(controller)

  // 侧边栏那一竖排里的原地排序与折叠：手柄由 `applySidebarLayout` 补进，
  // 动作回到控制器（同一条写盘路径）；文案跟当前语言走（zh 前缀的 copy 键，见下）。
  bindSidebarSorting(
    (from, to) => {
      controller.move(from, to)
    },
    (id) => {
      controller.toggle(id)
    },
    {
      handle: zhTranslate('sidebarLayout.dragHandle'),
      hint: zhTranslate('sidebarLayout.dragHint'),
      up: zhTranslate('sidebarLayout.moveUp'),
      down: zhTranslate('sidebarLayout.moveDown'),
      collapse: zhTranslate('sidebarLayout.collapse'),
    },
  )

  let disposed = false
  let pending = false
  const schedule = (): void => {
    if (pending || disposed) return
    pending = true
    const run = (): void => {
      pending = false
      if (!disposed) controller.resync()
    }
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run)
    else queueMicrotask(run)
  }

  const stopSlotWatch = client.slots.subscribe?.(PANEL_SLOT, schedule)
  const observer = typeof MutationObserver === 'undefined' ? null : new MutationObserver(schedule)
  observer?.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['aria-label'],
  })

  // 先按宿主现状铺一遍（此刻还没有设置，等价于「不排序、不收起」），再读盘覆盖。
  controller.resync()
  controller.load()

  return () => {
    disposed = true
    observer?.disconnect()
    stopSlotWatch?.()
    releaseLayoutController(controller)
    bindSidebarSorting(null)
    disposeSidebarLayout(document)
  }
}
