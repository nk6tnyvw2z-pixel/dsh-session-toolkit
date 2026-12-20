/**
 * 市场条目 `manager.json` 的双向固定：它是上架字段的单一事实源，但自身不许长出第二份事实——
 * 每个字段都钉回唯一的真源：
 *   `name` / `version` / `author` / `repository` / `license` / `engines.dsh` / `icon` → `package.json`
 *   `description.zh` / `description.en` → `locale/zh.json` / `locale/en.json` 的 `meta.description`
 *   `screenshots` → `screenshots.json`（并与盘上文件对账）
 * 任一侧改名都必须同时改本体，否则这里红。
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const readJson = (file: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(ROOT, file), 'utf8')) as Record<string, unknown>

interface ManifestShape {
  name: string
  version: string
  author: string
  license: string
  repository: { url: string }
  engines: { dsh: string }
  icon: string
}

const pkg = readJson('package.json') as unknown as ManifestShape
const manager = readJson('manager.json')
const zh = (readJson('locale/zh.json')['meta'] as { description: string }).description
const en = (readJson('locale/en.json')['meta'] as { description: string }).description
const listedScreenshots = JSON.parse(readFileSync(join(ROOT, 'screenshots.json'), 'utf8')) as string[]

const MANAGER_KEYS = [
  'capabilities',
  'capabilityRedLines',
  'category',
  'description',
  'icon',
  'install',
  'license',
  'name',
  'npm',
  'owner',
  'page',
  'screenshots',
  'url',
  'version',
  'versionDsh',
].sort()

/** package 的 repository 是 `{type,url}`，manager 这侧只留纯 URL——按去掉 `git+` 与 `.git` 归一后对账。 */
const repoUrl = pkg.repository.url.replace(/^git\+/, '').replace(/\.git$/, '')

describe('市场条目单一事实源', () => {
  it('manager.json 的字段集合固定，不许长出没人对账的抄本', () => {
    expect(Object.keys(manager).sort()).toEqual(MANAGER_KEYS)
  })

  it('身份与仓库字段双向钉住 package.json', () => {
    expect(manager['name']).toBe(pkg.name)
    expect(manager['version']).toBe(pkg.version)
    expect(manager['owner']).toBe(pkg.author)
    expect(manager['license']).toBe(pkg.license)
    expect(manager['url']).toBe(repoUrl)
    expect(manager['page']).toBe(`${repoUrl}#readme`)
    expect(manager['versionDsh']).toBe(pkg.engines.dsh)
    expect(manager['icon']).toBe(pkg.icon.replace(/^\.\//, ''))
    // 反向：真源任一处漂移都被抓住（正向已枚举，这里再用一次确保没有漏网的字段）。
    expect(pkg.name).toBe(manager['name'])
    expect(pkg.author).toBe(manager['owner'])
  })

  it('中英简介钉住 locale meta，不许在 manager 里另写一份', () => {
    const description = manager['description'] as { zh: string; en: string }
    expect(Object.keys(description).sort()).toEqual(['en', 'zh'])
    expect(description.zh).toBe(zh)
    expect(description.en).toBe(en)
  })

  it('截图清单与 screenshots.json 及盘上文件三方一致', () => {
    expect(manager['screenshots']).toEqual(listedScreenshots)
    for (const path of listedScreenshots) expect(existsSync(join(ROOT, path))).toBe(true)
  })

  it('安装命令用包名（不是旧包名），安装串与真源一致', () => {
    expect(manager['install']).toBe(`dsh plugin --profile web add ${pkg.name}`)
    expect(manager['npm']).toBe(pkg.name)
  })
})
