/**
 * 侧边栏布局的读写与状态机——设置持久化的**唯一**集中点（用户要求「配置读写代码集中在独立模块」）。
 *
 * 分工：本模块只认「通道 + 面板清单 + 落地回调」，不认 DOM 也不认 React；`layout-dom.ts` 负责落地，
 * `layout-dom.ts` 的行内动作与 `collapsed-menu.tsx` 的「更多」菜单项负责呈现，`install.ts` 把三者接起来。换通道（或换一条测试假件）
 * 只改这一处，这也是「配置读写集中、便于测试」的落点。
 *
 * 写盘策略：**先乐观上屏、再落库**——拖动与收起之后界面立刻是新样子（验收 3/4/5/6），写失败只挂
 * 一条提示，不回滚用户刚做的操作（回滚会让界面在「已生效」与「没保存」之间闪一下，更糟）。
 * 读失败与「从没存过设置」都退回宿主现状：偏好是增强，不能挡住侧边栏。
 *
 * 失败的两种来源要分开：读失败 = 重试有意义（`phase: 'failed'`）；写失败 = 界面已经是新布局，
 * 只提示「重启后会回退」（`failureKind: 'write'`）。混成一种会让「读失败」的机会被写成「保存失败」。
 */

import type { SidebarPrefsWire } from '../../shared/wire.js'
import type { RemoteOutcome, SessionToolkitRemote } from '../core/remote.js'
import { createStore, type ClientStore } from '../core/value-store.js'
import {
  EMPTY_SIDEBAR_LAYOUT,
  type SidebarLayout,
  type SidebarPanelRef,
  moveVisibleSidebarPanel,
  normalizeSidebarLayout,
  samePanelList,
  toggleSidebarCollapsed,
} from './layout-model.js'

/** 只两件通道方法：设置卡与安装点都不该拿到整套 remote。 */
export type SidebarLayoutChannel = Pick<SessionToolkitRemote, 'sidebarPrefs' | 'saveSidebarPrefs'>

export interface SidebarLayoutDeps extends SidebarLayoutChannel {
  /** 当前侧边栏入口（每次现读：宿主的清单会随插件装卸变化）。 */
  readonly panels: () => readonly SidebarPanelRef[]
  /** 把规范化后的布局落到界面；`install.ts` 传 DOM 实现，测试传记录器。 */
  readonly apply: (panels: readonly SidebarPanelRef[], layout: SidebarLayout) => void
}

export type SidebarLayoutPhase = 'idle' | 'loading' | 'ready' | 'failed'

/** 默认值：没存过、也读不到时的布局（等价于「按宿主现状」）。 */
export interface SidebarLayoutState {
  readonly phase: SidebarLayoutPhase
  readonly panels: readonly SidebarPanelRef[]
  readonly layout: SidebarLayout
  /** 最近一次失败的原文（不吞、不改写）；成功即清空。 */
  readonly failure: string | null
  /** 失败来自读（可重试）还是写（已上屏、重启回退）；没有失败是 `null`。 */
  readonly failureKind: 'read' | 'write' | null
}

export interface SidebarLayoutController {
  readonly store: ClientStore<SidebarLayoutState>
  /** 读一次设置并落地（启动时调用；失败只标记，不抛）。 */
  load(): void
  /** 宿主清单或 DOM 变了：重新配对并落地（不读盘、不写盘）。 */
  resync(): void
  /** 拖动 / 箭头：把主列表里第 `from` 个可见入口移到第 `to` 个（折叠项不参与）并立即写盘。 */
  move(from: number, to: number): void
  /** 收起或展开一个入口（按 id）并立即写盘。 */
  toggle(id: string): void
  /** 清掉两格设置，回到宿主当前排布。 */
  reset(): void
}

export function createLayoutController(deps: SidebarLayoutDeps): SidebarLayoutController {
  const store = createStore<SidebarLayoutState>({
    phase: 'idle',
    panels: [],
    layout: EMPTY_SIDEBAR_LAYOUT,
    failure: null,
    failureKind: null,
  })

  /**
   * 已读到的原始偏好：**不预先套面板清单**。
   *
   * 冷启动时 `sidebar.panellist` 常常还没注册完，此刻拿空清单去归一等于把已存 id 全当「不认识」扔掉，
   * 之后 `resync` 只剩宿主默认顺序——用户看到的正是「重启后变回变动之前」。所以偏好按原样留着，
   * 每次落地时才对着**当时的**清单归一。
   */
  let saved: SidebarLayout = EMPTY_SIDEBAR_LAYOUT

  const show = (panels: readonly SidebarPanelRef[], layout: SidebarLayout): void => {
    store.set({ phase: 'ready', panels, layout, failure: null, failureKind: null })
    deps.apply(panels, layout)
  }

  /** 按当前清单把 `saved` 归一后落地。 */
  const showSaved = (): void => {
    const panels = deps.panels()
    show(panels, normalizeSidebarLayout(panels, saved))
  }

  /** 先上屏再写盘；写失败只在状态里留提示。 */
  const commit = (next: SidebarLayout): void => {
    const panels = deps.panels()
    const layout = normalizeSidebarLayout(panels, next)
    saved = layout
    show(panels, layout)
    void deps
      .saveSidebarPrefs({ order: [...layout.order], collapsed: [...layout.collapsed] })
      .then((outcome: RemoteOutcome<SidebarPrefsWire>) => {
        if (outcome.ok) return
        store.update((state) => ({ ...state, failure: outcome.failure.message, failureKind: 'write' }))
      })
  }

  return {
    store,
    load(): void {
      store.update((state) => ({ ...state, phase: 'loading', failure: null, failureKind: null }))
      void deps.sidebarPrefs().then((outcome: RemoteOutcome<SidebarPrefsWire>) => {
        if (!outcome.ok) {
          // 读不出来 = 没有已存设置：按宿主现状铺一遍，并留一条可重试的提示。
          saved = EMPTY_SIDEBAR_LAYOUT
          showSaved()
          store.update((state) => ({
            ...state,
            phase: 'failed',
            failure: outcome.failure.message,
            failureKind: 'read',
          }))
          return
        }
        saved = outcome.value
        showSaved()
      })
    },
    resync(): void {
      // 一律对着 `saved` 重算：清单没变时归一结果就是原来那个引用，代价只有一次数组比较。
      // 不能直接复用 `store.get().layout`——那份可能是「清单还没注册时」归一出来的空壳。
      const panels = deps.panels()
      const current = store.get()
      const layout = normalizeSidebarLayout(panels, saved)
      if (samePanelList(current.panels, panels) && layout === current.layout) {
        deps.apply(panels, layout)
        return
      }
      // 保持 `phase` 不动：这条路径在启动时每帧都会跑，改 `phase` 会让设置卡在「读盘中」与「就绪」之间闪。
      store.update((state) => ({ ...state, panels, layout }))
      deps.apply(panels, layout)
    },
    move(from: number, to: number): void {
      const panels = deps.panels()
      const layout = normalizeSidebarLayout(panels, saved)
      const order = moveVisibleSidebarPanel(layout.order, layout.collapsed, from, to)
      if (order === layout.order) return
      commit({ order, collapsed: layout.collapsed })
    },
    toggle(id: string): void {
      const panels = deps.panels()
      const layout = normalizeSidebarLayout(panels, saved)
      commit({ order: layout.order, collapsed: toggleSidebarCollapsed(layout.collapsed, id) })
    },
    reset(): void {
      commit(EMPTY_SIDEBAR_LAYOUT)
    },
  }
}

/**
 * 安装点要看到**同一个**控制器：宿主各槽位是独立的 React 树，跨槽位共享只能靠实例
 * （与 `scene.ts` 同一条理由）。卸载时清空，避免 HMR 换代后动作落到死实例。
 */
let installed: SidebarLayoutController | null = null
let installedState: SidebarLayoutState | null = null
let stopInstalledStore: (() => void) | null = null
const installedListeners = new Set<() => void>()

function notifyInstalled(): void {
  for (const listener of [...installedListeners]) listener()
}

export function installLayoutController(controller: SidebarLayoutController): void {
  if (installed === controller) return
  stopInstalledStore?.()
  installed = controller
  installedState = controller.store.get()
  stopInstalledStore = controller.store.subscribe(() => {
    installedState = controller.store.get()
    notifyInstalled()
  })
  notifyInstalled()
}

export function releaseLayoutController(controller: SidebarLayoutController): void {
  if (installed !== controller) return
  stopInstalledStore?.()
  stopInstalledStore = null
  installed = null
  installedState = null
  notifyInstalled()
}

/** 宿主「更多」菜单那一格的快照：未安装时为 `null`，安装期间跟随控制器 store。 */
export function getInstalledSidebarLayoutState(): SidebarLayoutState | null {
  return installedState
}

export function subscribeInstalledSidebarLayoutState(listener: () => void): () => void {
  installedListeners.add(listener)
  return () => {
    installedListeners.delete(listener)
  }
}

/** 「更多」菜单项点一下还原：动作回到同一个控制器（同一条先上屏再写盘路径）。 */
export function restoreSidebarPanel(id: string): void {
  installed?.toggle(id)
}
