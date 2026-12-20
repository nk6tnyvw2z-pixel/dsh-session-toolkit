/**
 * 仓根两份无扩展名模块描述符（`dsh-session-toolkit-recycle-bin` / `dsh-session-toolkit-plugin-list`）
 * 的判据：它们只是投影，四个字段各钉回唯一的真源——
 *   `package`     → `package.json` 的 `name`
 *   `displayName` → `src/client/core/copy.ts` 的页名（`recycleBin.title` / `pluginList.title`）
 *   `module`      → 真实存在的功能模块文件
 *   `storage`     → 两个 storage 域常量（ADR-0095）
 * 任何一处漂移都红：描述符不能长出第二份事实，也不能在真源改名后继续写旧名。
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { zhTranslate } from '../src/client/core/copy.js'
import { PLUGIN_LIST_STORAGE_KEY } from '../src/plugin-list.js'
import { RECYCLE_BIN_STORAGE_KEY } from '../src/recycle-bin.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/** 描述符只许有这四个字段：多一个就可能变成没人对账的抄本。 */
interface Descriptor {
  package: string
  displayName: string
  module: string
  storage: string
}

function readDescriptor(file: string): Descriptor {
  const raw = readFileSync(join(ROOT, file), 'utf8')
  // 无扩展名、按 JSON 读：坏掉时直接红，而不是当空对象放过去。
  return JSON.parse(raw) as Descriptor
}

const packageName = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { name: string }).name

const CASES = [
  {
    file: 'dsh-session-toolkit-recycle-bin',
    module: './src/recycle-bin.ts',
    storage: RECYCLE_BIN_STORAGE_KEY,
    title: 'recycleBin.title',
  },
  {
    file: 'dsh-session-toolkit-plugin-list',
    module: './src/plugin-list.ts',
    storage: PLUGIN_LIST_STORAGE_KEY,
    title: 'pluginList.title',
  },
] as const

describe('仓根模块描述符', () => {
  it.each(CASES)('$file 的四个字段与真源一致', (entry) => {
    const descriptor = readDescriptor(entry.file)
    expect(Object.keys(descriptor).sort()).toEqual(['displayName', 'module', 'package', 'storage'])
    expect(descriptor.package).toBe(packageName)
    expect(descriptor.module).toBe(entry.module)
    expect(existsSync(join(ROOT, entry.module))).toBe(true)
    expect(descriptor.storage).toBe(entry.storage)
    expect(descriptor.displayName).toBe(zhTranslate(entry.title))
  })

  it('描述符文件名与包名都不含旧包名', () => {
    for (const entry of CASES) {
      expect(entry.file).not.toContain('dsh-session-delete')
      expect(readDescriptor(entry.file).package).not.toContain('dsh-session-delete')
    }
  })
})
