/**
 * 存储域改名的一次性迁移判据（`src/storage-migration.ts`）：
 * 只在新域为空、旧域有记录时原样搬运；新域非空不动；读旧域失败只 warn 不抛；旧句柄必关、新句柄不关。
 */
import type { Context } from '@deepseek-ai/cordis'
import { describe, expect, it, vi } from 'vitest'
import {
  legacyPrefsSpec,
  legacyTrashSpec,
  LEGACY_SIDEBAR_PREFS_DOMAIN,
  LEGACY_TRASH_DOMAIN,
  migrateLegacyInto,
  onceMigrator,
  type MigrationDomainLike,
  type MigrationTableLike,
} from '../src/storage-migration.js'

function tableWith(rows: Map<string, unknown>): MigrationTableLike {
  return {
    entries: () => [...rows.entries()][Symbol.iterator](),
    put: async (key, value) => { rows.set(key, value) },
  }
}

function domainWith(table: MigrationTableLike, onClose?: () => void): MigrationDomainLike {
  return {
    table: () => table,
    close: async () => { onClose?.() },
  }
}

/** 宿主 ctx 窄镜像：`open` 按 spec.name 返回旧域或新域句柄，并记录开关。 */
function fakeCtx(legacyDomain: MigrationDomainLike, opened: string[], closed: string[]): Context {
  return {
    storageDomain: {
      open: async (spec: unknown) => {
        const name = (spec as { name: string }).name
        opened.push(name)
        const handle = name.startsWith('xrn1997_') ? legacyDomain : domainWith(tableWith(new Map()))
        // 只有旧域句柄要记账关闭；新域句柄由端口持有，这里包一层计数以证实迁移没有关它。
        return {
          table: (t: string) => handle.table(t),
          close: async () => { closed.push(name); await handle.close() },
        }
      },
    },
  } as unknown as Context
}

/** 新域句柄单独可观测关闭。 */
function newDomain(rows: Map<string, unknown>, onClose: () => void): MigrationDomainLike {
  return domainWith(tableWith(rows), onClose)
}

describe('存储域改名迁移', () => {
  it('旧域名常量与 spec 对齐：小写字母数字下划线过 UNIT_NAME_RE，表名正确', () => {
    expect(LEGACY_TRASH_DOMAIN).toBe('xrn1997_recycle_bin')
    expect(LEGACY_SIDEBAR_PREFS_DOMAIN).toBe('xrn1997_plugin_list_layout')
    expect(legacyTrashSpec.name).toBe(LEGACY_TRASH_DOMAIN)
    expect(legacyTrashSpec.version).toBe(2)
    expect(legacyTrashSpec.compatibleVersions).toEqual([1])
    expect(Object.keys(legacyTrashSpec.tables)).toEqual(['entries'])
    expect(legacyPrefsSpec.name).toBe(LEGACY_SIDEBAR_PREFS_DOMAIN)
    expect(legacyPrefsSpec.version).toBe(1)
    expect(Object.keys(legacyPrefsSpec.tables)).toEqual(['prefs'])
  })

  it('新域为空、旧域有记录 → 原样搬运（保留键与值），并关掉旧域句柄', async () => {
    const legacyRows = new Map<string, unknown>([
      ['layout', { order: ['a', 'b'], collapsed: ['c'] }],
      ['chunk-1', { entries: [{ id: 'x' }] }],
    ])
    const legacy = domainWith(tableWith(legacyRows))
    const newRows = new Map<string, unknown>()
    const target = newDomain(newRows, vi.fn())
    const opened: string[] = []
    const closed: string[] = []
    // 不关心 return 的新域，直接把 target 当作端口已开的句柄传入。
    const report = await migrateLegacyInto(fakeCtx(legacy, opened, closed), target, legacyPrefsSpec, 'prefs', '测试域')
    expect(report).toEqual({ migrated: true, copied: 2 })
    expect(newRows).toEqual(legacyRows)
    expect(closed).toEqual([LEGACY_SIDEBAR_PREFS_DOMAIN])
  })

  it('新域非空 → 跳过，不读旧域、不写任何记录', async () => {
    const legacy = domainWith(tableWith(new Map([['old', 1]])))
    const newRows = new Map<string, unknown>([['layout', { order: [], collapsed: [] }]])
    const opened: string[] = []
    const closed: string[] = []
    const report = await migrateLegacyInto(
      fakeCtx(legacy, opened, closed),
      newDomain(newRows, vi.fn()),
      legacyPrefsSpec,
      'prefs',
      '测试域',
    )
    expect(report).toEqual({ migrated: false, copied: 0 })
    expect(newRows).toEqual(new Map([['layout', { order: [], collapsed: [] }]]))
    expect(opened).toEqual([]) // 新域非空就早退，连旧域都不开
    expect(closed).toEqual([])
  })

  it('旧域为空 → 不写新域，但旧句柄照关', async () => {
    const legacy = domainWith(tableWith(new Map()))
    const newRows = new Map<string, unknown>()
    const opened: string[] = []
    const closed: string[] = []
    const report = await migrateLegacyInto(
      fakeCtx(legacy, opened, closed),
      newDomain(newRows, vi.fn()),
      legacyTrashSpec,
      'entries',
      '测试域',
    )
    expect(report).toEqual({ migrated: false, copied: 0 })
    expect(newRows.size).toBe(0)
    expect(closed).toEqual([LEGACY_TRASH_DOMAIN])
  })

  it('旧域 open 被拒 → 只 warn 不抛，新域保持原样', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const opened: string[] = []
    const ctx = {
      storageDomain: {
        open: async (spec: unknown) => {
          const name = (spec as { name: string }).name
          opened.push(name)
          if (name.startsWith('xrn1997_')) throw new Error('already-open')
          return domainWith(tableWith(new Map()))
        },
      },
    } as unknown as Context
    const newRows = new Map<string, unknown>()
    const report = await migrateLegacyInto(ctx, newDomain(newRows, vi.fn()), legacyTrashSpec, 'entries', '测试域')
    expect(report).toEqual({ migrated: false, copied: 0 })
    expect(newRows.size).toBe(0)
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  it('onceMigrator 只放一次行：首次 true，之后 false', () => {
    const gate = onceMigrator()
    expect(gate()).toBe(true)
    expect(gate()).toBe(false)
    expect(gate()).toBe(false)
  })
})
