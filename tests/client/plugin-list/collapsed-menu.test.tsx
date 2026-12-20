/**
 * 宿主「更多」菜单的折叠项：按布局顺序列出已折叠面板，点一下走同一个控制器还原并收起菜单。
 */
import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CollapsedPanelsMenu } from '../../../src/client/plugin-list/collapsed-menu.js'
import {
  createLayoutController,
  installLayoutController,
  releaseLayoutController,
} from '../../../src/client/plugin-list/layout-store.js'
import type { SidebarPanelRef } from '../../../src/client/plugin-list/layout-model.js'
import type { RemoteOutcome } from '../../../src/client/core/remote.js'
import type { SidebarPrefsWire } from '../../../src/shared/wire.js'

const PANELS: readonly SidebarPanelRef[] = [
  { id: 'trash', label: '会话回收站' },
  { id: 'search', label: '搜索' },
  { id: 'settings', label: '设置' },
]

function ok(value: SidebarPrefsWire): RemoteOutcome<SidebarPrefsWire> {
  return { ok: true, value }
}

describe('「更多」菜单的折叠项', () => {
  it('列出已折叠面板，点击后还原并收起菜单', async () => {
    const save = vi.fn(async (patch: { order?: readonly string[]; collapsed?: readonly string[] }) =>
      ok({ order: [...(patch.order ?? [])], collapsed: [...(patch.collapsed ?? [])] }))
    const controller = createLayoutController({
      sidebarPrefs: async () =>
        ok({ order: ['trash', 'search', 'settings'], collapsed: ['search', 'settings'] }),
      saveSidebarPrefs: save,
      panels: () => PANELS,
      apply: () => {},
    })
    installLayoutController(controller)
    try {
      await act(async () => {
        controller.load()
        await Promise.resolve()
      })
      const onDismiss = vi.fn()
      render(<CollapsedPanelsMenu onDismiss={onDismiss} />)
      const entries = screen.getAllByRole('button')
      expect(entries.map((entry) => entry.getAttribute('data-dsh-session-toolkit-more-entry'))).toEqual([
        'search',
        'settings',
      ])
      expect(entries[0]).toHaveAccessibleName('还原 搜索')
      const first = entries[0]
      if (first === undefined) throw new Error('missing first collapsed entry')

      await act(async () => {
        fireEvent.click(first)
      })

      expect(save).toHaveBeenCalledWith({
        order: ['trash', 'search', 'settings'],
        collapsed: ['settings'],
      })
      expect(onDismiss).toHaveBeenCalledTimes(1)
      expect(screen.getAllByRole('button')).toHaveLength(1)
    } finally {
      releaseLayoutController(controller)
    }
  })

  it('没有折叠项时不占菜单行；控制器未安装时也不渲染', async () => {
    const controller = createLayoutController({
      sidebarPrefs: async () => ok({ order: [], collapsed: [] }),
      saveSidebarPrefs: async (patch) => ok({ order: [...(patch.order ?? [])], collapsed: [...(patch.collapsed ?? [])] }),
      panels: () => PANELS,
      apply: () => {},
    })
    const { container } = render(<CollapsedPanelsMenu />)
    expect(container).toBeEmptyDOMElement()
    installLayoutController(controller)
    try {
      await act(async () => {
        controller.load()
        await Promise.resolve()
      })
      expect(container).toBeEmptyDOMElement()
    } finally {
      releaseLayoutController(controller)
    }
  })
})
