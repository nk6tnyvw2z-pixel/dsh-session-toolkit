// @vitest-environment jsdom
/**
 * 设置内容（`settings-cards.tsx`）：两张卡的先后与依赖缺席时的降级。
 *
 * 两张卡各自的呈现与动作归 `config-settings.test.tsx` 与 `maintenance-settings.test.tsx`；这里只钉
 * 「可调项」在「维护」之上、替身只带维护依赖时不硬造渲染。
 *
 * 这一块不再是 `plugins.bundle.config` 的占用者：设置面只挂左侧栏，由会话回收站页的齿轮挂载（ADR-0095）。
 */
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { SettingsCards } from '../../../src/client/settings/settings-cards.js'
import type { MaintenanceDeps } from '../../../src/client/settings/use-maintenance.js'
import { createFakeRemote, type FakeRemote } from '../support/fake-remote.js'

/** 只带维护依赖（不含可调项）：可调项那两件缺席，占用者不该替它编一次假渲染。 */
function maintenanceOnly(deps: FakeRemote): MaintenanceDeps {
  const {
    scanOrphans, applyOutcomes, scanAttachmentOrphans, cleanAttachmentOrphans,
    scanProjectionCacheOrphans, cleanProjectionCacheOrphans, filterPreview, progress,
    warmProjectionCache,
  } = deps
  return {
    scanOrphans, applyOutcomes, scanAttachmentOrphans, cleanAttachmentOrphans,
    scanProjectionCacheOrphans, cleanProjectionCacheOrphans, filterPreview, progress,
    warmProjectionCache,
  }
}

const CARD_NAMES = new Set(['config-card', 'maintenance-card'])

function cardOrder(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll('[data-dsh-session-toolkit]'))
    .map((node) => node.getAttribute('data-dsh-session-toolkit') ?? '')
    .filter((name) => CARD_NAMES.has(name))
}

describe('设置内容 · 两张卡的先后与降级', () => {
  it('渲染两张卡，「可调项」在「维护」之上', () => {
    const { container } = render(<SettingsCards deps={createFakeRemote()} />)
    expect(cardOrder(container)).toEqual(['config-card', 'maintenance-card'])
  })

  it('deps 只带维护依赖：只剩「维护」卡，不出现一张空的可调项卡', () => {
    const { container } = render(<SettingsCards deps={maintenanceOnly(createFakeRemote())} />)
    expect(cardOrder(container)).toEqual(['maintenance-card'])
  })
})
