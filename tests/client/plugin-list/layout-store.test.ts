/**
 * 布局状态机：读一次设置、先上屏再落库、两种失败分开。
 *
 * 通道用假件（同一个控制器只认 `sidebarPrefs` / `saveSidebarPrefs` 两格），DOM 落地用记录器——
 * 这样「操作后界面立刻是新样子」与「写盘失败只提示不回滚」都能在没有浏览器的情况下钉住。
 */
import { describe, expect, it, vi } from 'vitest'
import type { RemoteOutcome } from '../../../src/client/core/remote.js'
import {
  createLayoutController,
  type SidebarLayoutDeps,
} from '../../../src/client/plugin-list/layout-store.js'
import type { SidebarLayout, SidebarPanelRef } from '../../../src/client/plugin-list/layout-model.js'
import type { SidebarPrefsWire } from '../../../src/shared/wire.js'

const PANELS: readonly SidebarPanelRef[] = [
  { id: 'trash', label: '会话回收站' },
  { id: 'search', label: '搜索' },
  { id: 'settings', label: '设置' },
]

function ok(value: SidebarPrefsWire): RemoteOutcome<SidebarPrefsWire> {
  return { ok: true, value }
}

function failure(message: string): RemoteOutcome<SidebarPrefsWire> {
  return { ok: false, failure: { code: 'client/unknown', message } }
}

interface Recorder {
  readonly deps: SidebarLayoutDeps
  readonly applied: { panels: readonly SidebarPanelRef[]; layout: SidebarLayout }[]
  readonly save: ReturnType<typeof vi.fn>
}

function recorder(over: Partial<SidebarLayoutDeps> = {}): Recorder {
  const applied: Recorder['applied'] = []
  const save = vi.fn(async (patch: { order?: readonly string[]; collapsed?: readonly string[] }) =>
    ok({ order: [...(patch.order ?? [])], collapsed: [...(patch.collapsed ?? [])] }))
  const deps: SidebarLayoutDeps = {
    sidebarPrefs: async () => ok({ order: [], collapsed: [] }),
    saveSidebarPrefs: save,
    panels: () => PANELS,
    apply: (panels, layout) => {
      applied.push({ panels, layout })
    },
    ...over,
  }
  return { deps, applied, save }
}

const flush = async (): Promise<void> => {
  for (let round = 0; round < 4; round += 1) await Promise.resolve()
}

describe('侧边栏布局状态机', () => {
  it('读到设置就地归一后落地：卸载面板残留的 id 丢掉，新面板补在末尾', async () => {
    const r = recorder({
      sidebarPrefs: async () => ok({ order: ['settings', 'gone'], collapsed: ['search'] }),
    })
    const controller = createLayoutController(r.deps)
    controller.load()
    await flush()

    expect(r.applied.at(-1)?.layout).toEqual({
      order: ['settings', 'trash', 'search'],
      collapsed: ['search'],
    })
    expect(controller.store.get().phase).toBe('ready')
    expect(controller.store.get().failure).toBeNull()
  })

  it('读不出来按宿主现状铺一遍，并留一条可重试的提示（不挡侧边栏）', async () => {
    const r = recorder({ sidebarPrefs: async () => failure('磁盘读不了') })
    const controller = createLayoutController(r.deps)
    controller.load()
    await flush()

    expect(r.applied.at(-1)?.layout).toEqual({
      order: ['trash', 'search', 'settings'],
      collapsed: [],
    })
    const state = controller.store.get()
    expect(state.phase).toBe('failed')
    expect(state.failureKind).toBe('read')
    expect(state.failure).toBe('磁盘读不了')
  })

  it('拖动：先上屏再写盘，写入的是新顺序且带上原收起集', async () => {
    const r = recorder({ sidebarPrefs: async () => ok({ order: [], collapsed: ['trash'] }) })
    const controller = createLayoutController(r.deps)
    controller.load()
    await flush()

    // 可见序列是 [search, settings]：把第 2 个（settings）拖到最前。
    controller.move(1, 0)
    await flush()

    expect(r.applied.at(-1)?.layout.order).toEqual(['trash', 'settings', 'search'])
    expect(r.save).toHaveBeenCalledTimes(1)
    expect(r.save).toHaveBeenCalledWith({
      order: ['trash', 'settings', 'search'],
      collapsed: ['trash'],
    })
    expect(controller.store.get().phase).toBe('ready')
  })

  it('折叠项不参与主列表位移：它的槽位不动，上移只看可见邻居', async () => {
    const r = recorder({
      sidebarPrefs: async () => ok({ order: [], collapsed: ['search'] }),
      panels: () => [
        { id: 'trash', label: '会话回收站' },
        { id: 'search', label: '搜索' },
        { id: 'settings', label: '设置' },
      ],
    })
    const controller = createLayoutController(r.deps)
    controller.load()
    await flush()

    // 可见 [trash, settings]；settings 上移一格 → 与 trash 交换，search 仍占 index 1。
    controller.move(1, 0)
    await flush()

    expect(r.save).toHaveBeenLastCalledWith({ order: ['settings', 'search', 'trash'], collapsed: ['search'] })
  })

  it('原地拖动不写盘', async () => {
    const r = recorder()
    const controller = createLayoutController(r.deps)
    controller.load()
    await flush()

    controller.move(1, 1)
    await flush()

    expect(r.save).not.toHaveBeenCalled()
  })

  it('写盘失败：界面保持新布局，只挂「重启回退」的提示', async () => {
    const r = recorder({
      saveSidebarPrefs: async () => failure('通道断了'),
    })
    const controller = createLayoutController(r.deps)
    controller.load()
    await flush()

    controller.setCollapsed('search', true)
    await flush()

    const state = controller.store.get()
    expect(state.layout.collapsed).toEqual(['search'])
    expect(state.phase).toBe('ready')
    expect(state.failureKind).toBe('write')
    expect(state.failure).toBe('通道断了')
    expect(r.applied.at(-1)?.layout.collapsed).toEqual(['search'])
  })

  it('收起 / 展开都立即写盘，目标状态没变时不重复写', async () => {
    const r = recorder()
    const controller = createLayoutController(r.deps)
    controller.load()
    await flush()

    controller.setCollapsed('trash', true)
    await flush()
    expect(r.save).toHaveBeenLastCalledWith({ order: ['trash', 'search', 'settings'], collapsed: ['trash'] })

    controller.setCollapsed('trash', true)
    await flush()
    expect(r.save).toHaveBeenCalledTimes(1)

    controller.setCollapsed('trash', false)
    await flush()
    expect(r.save).toHaveBeenLastCalledWith({ order: ['trash', 'search', 'settings'], collapsed: [] })
  })

  it('恢复默认：两格清空并按宿主顺序落地', async () => {
    const r = recorder({ sidebarPrefs: async () => ok({ order: ['settings'], collapsed: ['trash'] }) })
    const controller = createLayoutController(r.deps)
    controller.load()
    await flush()

    controller.reset()
    await flush()

    expect(r.save).toHaveBeenLastCalledWith({
      order: ['trash', 'search', 'settings'],
      collapsed: [],
    })
    expect(r.applied.at(-1)?.layout).toEqual({
      order: ['trash', 'search', 'settings'],
      collapsed: [],
    })
  })

  it('resync 用当前布局重配新清单，不读写设置', async () => {
    const r = recorder()
    const controller = createLayoutController(r.deps)
    controller.load()
    await flush()

    const before = r.applied.length
    controller.resync()
    await flush()

    expect(r.applied).toHaveLength(before + 1)
    expect(r.save).not.toHaveBeenCalled()
  })

  // 冷启动时 `sidebar.panellist` 往往还没注册完：那一刻拿空清单去归一，已存 id 会被当成
  // 「不认识的面板」全部丢掉，之后清单到位也救不回来——用户看到的正是「重启后变回变动之前」。
  it('清单还没注册时读到设置：暂不丢弃，清单到位后按已存顺序落地', async () => {
    let panels: readonly SidebarPanelRef[] = []
    const r = recorder({
      panels: () => panels,
      sidebarPrefs: async () => ok({ order: ['settings', 'trash', 'search'], collapsed: ['search'] }),
    })
    const controller = createLayoutController(r.deps)
    controller.load()
    await flush()

    // 清单为空：没有任何行可落地，但设置必须原样留在控制器里。
    expect(controller.store.get().phase).toBe('ready')
    expect(r.save).not.toHaveBeenCalled()

    panels = PANELS
    controller.resync()
    await flush()

    expect(r.applied.at(-1)?.layout).toEqual({
      order: ['settings', 'trash', 'search'],
      collapsed: ['search'],
    })
    expect(r.save).not.toHaveBeenCalled()
  })

  it('清单部分到位也不丢：已存顺序只滤掉此刻真的缺席的 id', async () => {
    let panels: readonly SidebarPanelRef[] = [{ id: 'trash', label: '会话回收站' }]
    const r = recorder({
      panels: () => panels,
      sidebarPrefs: async () => ok({ order: ['settings', 'trash', 'search'], collapsed: [] }),
    })
    const controller = createLayoutController(r.deps)
    controller.load()
    await flush()

    panels = PANELS
    controller.resync()
    await flush()

    expect(r.applied.at(-1)?.layout.order).toEqual(['settings', 'trash', 'search'])
  })

  it('拖动读的是最近一次落地的偏好，不是被清单裁剪过的投影', async () => {
    let panels: readonly SidebarPanelRef[] = []
    const r = recorder({
      panels: () => panels,
      sidebarPrefs: async () => ok({ order: ['search', 'trash', 'settings'], collapsed: [] }),
    })
    const controller = createLayoutController(r.deps)
    controller.load()
    await flush()

    panels = PANELS
    controller.resync()
    await flush()
    // 可见序列 [search, trash, settings]：把 settings 上移一格 → [search, settings, trash]
    controller.move(2, 1)
    await flush()

    expect(r.save.mock.calls[0]?.[0]).toEqual({ order: ['search', 'settings', 'trash'], collapsed: [] })
  })
})
