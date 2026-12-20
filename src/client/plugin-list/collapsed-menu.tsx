/**
 * 宿主「更多」菜单里的折叠项：折叠的面板不留在主列表里，而是直接列在宿主 `More` 的菜单中，
 * 点一下即还原（同一个控制器，先上屏再写盘）。
 *
 * 菜单本体归宿主（`sidebar.panellist.actions` 槽位），本组件只贡献菜单行。槽位每份贡献有独立
 * inject 面；这里只吃本插件自己的 `t`，宿主额外派发的字段（`entries` / `onDismiss` 等）按窄镜像
 * 只声明用到的 `onDismiss`。
 */
import { useSyncExternalStore } from 'react'
import { zhTranslate, type Translate } from '../core/copy.js'
import { collapsedSidebarOrder } from './layout-model.js'
import {
  getInstalledSidebarLayoutState,
  restoreSidebarPanel,
  subscribeInstalledSidebarLayoutState,
  type SidebarLayoutState,
} from './layout-store.js'
import '../ui/styles.js'

export interface CollapsedPanelsMenuProps {
  readonly t?: Translate
  /** 宿主的菜单收起回调；还原后紧接着收起菜单。 */
  readonly onDismiss?: () => void
}

function useInstalledLayoutState(): SidebarLayoutState | null {
  return useSyncExternalStore(
    subscribeInstalledSidebarLayoutState,
    getInstalledSidebarLayoutState,
    getInstalledSidebarLayoutState,
  )
}

/** 槽位贡献组件：按布局顺序逐枚列出已折叠面板，点击还原并收起菜单。 */
export function CollapsedPanelsMenu({ t = zhTranslate, onDismiss }: CollapsedPanelsMenuProps) {
  const state = useInstalledLayoutState()
  if (state === null) return null
  const ids = collapsedSidebarOrder(state.layout.order, state.layout.collapsed)
  if (ids.length === 0) return null
  const byId = new Map(state.panels.map((panel) => [panel.id, panel]))
  const panels = ids.flatMap((id) => {
    const panel = byId.get(id)
    return panel === undefined ? [] : [panel]
  })
  if (panels.length === 0) return null
  return (
    <>
      {panels.map((panel) => {
        const label = `${t('sidebarLayout.restore')} ${panel.label}`
        return (
          <button
            key={panel.id}
            type="button"
            className="sd-sidebar-more-entry"
            data-dsh-session-toolkit-more-entry={panel.id}
            aria-label={label}
            title={label}
            onClick={() => {
              restoreSidebarPanel(panel.id)
              onDismiss?.()
            }}
          >
            <span className="sd-sidebar-more-entry-label">{panel.label}</span>
            <span className="sd-sidebar-more-entry-icon" aria-hidden="true">↩</span>
          </button>
        )
      })}
    </>
  )
}
