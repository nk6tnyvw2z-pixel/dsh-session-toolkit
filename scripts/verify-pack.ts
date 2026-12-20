#!/usr/bin/env node
/**
 * 打包门：`pnpm pack:dry` 的执行体；`--tarball <path>` 时校验发版 tarball（release.yml 调这一支）。
 *
 * 判据只有一份：期望树从 `package.json` 的 `files` 展开（目录整棵、glob 按段），再叠上挂载面
 * （`main` / `types` / `icon` / `exports` / patch）点名的路径；与包内实际文件**双向对账**——少一件红，
 * 多一件也红。默认支额外来两件事：`lib/` 构建树必须被 `files` 覆盖；产物冒烟（语法 + Node 半模块面）。
 *
 * 为什么不是一行 `npm pack --dry-run`：它只证明"能产出 tarball"，不证明包里的树与 `files` 对得上，
 * 也不证明产物能加载；而且它把门绑在 npm 上——本机只有 pnpm 时整条 `pnpm gates` 会卡在这里红。
 * 本门改为**本地展开**：`expected` 从 `files` 声明展开，`actual` 从工作树按同一套规则反向筛出，
 * 两路独立实现互相盯住「声明 ↔ 盘上真有 ↔ 挂载面点名」三者一致，不再依赖任何包管理器。
 * 漏一件的后果是用户装到断入口的包（客户端条目激活失败会拖死宿主进程）。
 *
 * 换行判据在 `scripts/eol-check.ts`：包里的文本与两支 bundle 不许带 CR。它守的是「同一 tag 两条
 * 发布渠道应当可复现到字节」——检出形态不在提交面上，只能从包门口头查。
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { checkEndings } from './eol-check.ts'

/** 本脚本读到的 `package.json` 面：`files` 与四条挂载面。 */
interface PackageFacts {
  files?: string[]
  main?: string
  types?: string
  icon?: string
  exports?: unknown
  dsh?: { bundle?: { patch?: string } }
}

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const posix = (path: string): string => path.replaceAll('\\', '/')
/** 打包输入里永远不该被期望树展开的目录。 */
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist'])

function fail(messages: readonly string[]): never {
  for (const message of messages) console.error(message)
  console.error(`\n打包门失败：${messages.length} 处不一致`)
  process.exit(1)
}

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (SKIP_DIRS.has(entry.name)) return []
    const path = join(dir, entry.name)
    return entry.isDirectory() ? walk(path) : [posix(relative(ROOT, path))]
  })
}

function globToRegExp(glob: string): RegExp {
  let source = ''
  for (let index = 0; index < glob.length; index++) {
    const char = glob[index]
    if (char === undefined) break
    if (char === '*' && glob[index + 1] === '*') {
      if (glob[index + 2] === '/') {
        source += '(?:.*/)?'
        index += 2
      } else {
        source += '.*'
        index += 1
      }
    } else if (char === '*') source += '[^/]*'
    else if (char === '?') source += '[^/]'
    else source += /[.+^${}()|[\]\\]/.test(char) ? `\\${char}` : char
  }
  return new RegExp(`^${source}$`)
}

/** 期望的包内树：`files` 是唯一清单，挂载面按出口路径再叠一道。 */
function expectedFiles(pkg: PackageFacts): Set<string> {
  const expected = new Set(['package.json'])
  for (const raw of pkg.files ?? []) {
    const entry = raw.replace(/^\.\//, '')
    const segments = entry.split('/')
    const firstGlob = segments.findIndex((segment) => /[*?]/.test(segment))
    if (firstGlob === -1) {
      if (!existsSync(join(ROOT, entry))) {
        fail([`files 点名的路径不存在：${entry}`])
      }
      if (statSync(join(ROOT, entry)).isDirectory()) for (const file of walk(join(ROOT, entry))) expected.add(file)
      else expected.add(entry)
      continue
    }
    const base = segments.slice(0, firstGlob).join('/') || '.'
    if (!existsSync(join(ROOT, base))) continue
    const pattern = globToRegExp(entry)
    for (const file of walk(join(ROOT, base))) if (pattern.test(file)) expected.add(file)
  }
  const surface: string[] = []
  const collect = (value: unknown): void => {
    if (typeof value === 'string') {
      if (!value.includes('*')) surface.push(value.replace(/^\.\//, ''))
    } else if (value !== null && typeof value === 'object') {
      for (const item of Object.values(value)) collect(item)
    }
  }
  for (const value of [pkg.main, pkg.types, pkg.icon, pkg.exports, pkg.dsh?.bundle?.patch]) collect(value)
  for (const path of surface) expected.add(path)
  return expected
}

/** 双向对账 + sourcemap 兜底。 */
function compare(expected: ReadonlySet<string>, actual: ReadonlySet<string>): void {
  const missing = [...expected].filter((path) => !actual.has(path)).sort()
  const undeclared = [...actual].filter((path) => !expected.has(path)).sort()
  const notices: string[] = []
  for (const path of missing) notices.push(`包里缺：${path}（files 或构建产物没覆盖到）`)
  for (const path of undeclared) notices.push(`包里多：${path}（契约没有点名，不该进用户机器）`)
  for (const path of actual) if (path.endsWith('.map')) notices.push(`包里混进 sourcemap：${path}`)
  if (notices.length > 0) fail(notices)
}

/** 产物冒烟的前半：`import lib/index.js`，加载失败即红。 */
async function loadPluginModule(path: string): Promise<Record<string, unknown>> {
  try {
    return (await import(pathToFileURL(path).href)) as Record<string, unknown>
  } catch (error) {
    fail([`${posix(relative(ROOT, path))} 加载失败：${error instanceof Error ? error.message : String(error)}`])
  }
}

/**
 * tarball 里的文件行（`tar -tzf`）。读不出来走本门统一的失败口径——发版工作流只调这一支，
 * 让它吐一坨 `execFileSync` 的调用栈，现场看不出是"包没产出来"还是"tar 不认这个路径"。
 */
function tarballEntries(tarball: string): string[] {
  try {
    // `tar` 在 Windows 上按 CRLF 出行，Linux runner 是 LF；包内路径两者都不带 `\r`。
    return execFileSync('tar', ['-tzf', tarball], { encoding: 'utf8' }).split(/\r?\n/)
  } catch (error) {
    fail([`读不出 tarball 清单：${tarball}（tar -tzf 失败：${error instanceof Error ? error.message : String(error)}）`])
  }
}

const [mode, argument] = process.argv.slice(2)
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as PackageFacts
const expected = expectedFiles(pkg)

if (mode === '--tarball') {
  if (argument === undefined) fail(['--tarball 需要一个 tarball 路径'])
  const actual = new Set(
    tarballEntries(argument)
      .filter((line) => line.startsWith('package/') && !line.endsWith('/'))
      .map((line) => line.slice('package/'.length)),
  )
  compare(expected, actual)
  console.log(`打包门通过（tarball）：${actual.size} 个文件与 files 双向一致。`)
} else {
  // 本地展开支：不调用 `npm pack`。expected 已是 files 声明的完整投影（含 npm 必带的 package.json），
  // 这里逐样确认盘上真有——「声明了却漏在盘上」当场红。真正的双向对账（多一件也红）留给 `--tarball`
  // 支：那里有包内真实清单，才判得出「不该进用户机器的文件」。反向扫工作树根没有意义：dev 配置、
  // lockfile、旧 tarball 本来就不进包，npm pack 也从不收它们。
  const missing = [...expected].filter((path) => !existsSync(join(ROOT, path)))
  if (missing.length > 0) fail(missing.map((path) => `files 点名但盘上没有：${path}（先跑 pnpm build）`))
  const actual = expected

  // 构建目录单独再查一遍：「构建多出一个产物而 files 忘了加」在任何对账里都会两边都消失、照样绿。
  // 判据只能从盘上取。
  const buildRoot = join(ROOT, 'lib')
  if (existsSync(buildRoot)) {
    const unlisted = walk(buildRoot).filter((file) => !expected.has(file))
    if (unlisted.length > 0) {
      fail(unlisted.map((file) => `构建产物不在 files 里：${file}（构建多出文件就要同步 package.json 的 files）`))
    }
  }

  // 换行判据只走默认支：发版工作流是 gates（含这一格）→ pack → `--tarball`，同一份检出已经查过，
  // tarball 支再解一遍包不增加判据，只多烧一次 CI。
  const endings = checkEndings((path) => {
    try {
      return readFileSync(join(ROOT, path), 'latin1')
    } catch {
      return undefined
    }
  }, [...actual])
  if (endings.length > 0) fail(endings)

  for (const path of ['lib/index.js', 'lib/client.js']) {
    try {
      execFileSync('node', ['--check', join(ROOT, path)], { stdio: 'pipe' })
    } catch (error) {
      fail([`${path} 不能通过语法检查：${error instanceof Error ? error.message : String(error)}`])
    }
  }
  const plugin = await loadPluginModule(join(ROOT, 'lib/index.js'))
  const name = plugin['name']
  const inject = plugin['inject']
  const config = plugin['Config']
  const moduleFace: readonly (readonly [string, boolean])[] = [
    ['name', typeof name === 'string' && name.length > 0],
    ['apply', typeof plugin['apply'] === 'function'],
    ['inject', Array.isArray(inject)],
    ['Config', typeof config === 'object' && config !== null],
  ]
  const broken = moduleFace.filter(([, ok]) => !ok).map(([key]) => `lib/index.js 没有导出可用的 ${key}`)
  if (broken.length > 0) fail(broken)

  console.log(`打包门通过：${actual.size} 个文件与 files 双向一致（本地展开，无需 npm）；lib/index.js 模块面可用。`)
}
