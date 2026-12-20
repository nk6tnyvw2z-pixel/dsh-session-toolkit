/**
 * 侧边栏布局偏好（顺序 + 折叠态）的持久化端口。
 *
 * **为什么不落 JSON 文件**：`FsPort` 没有 `writeFile`（它只做移入会话回收站 / 恢复需要的读写），
 * 为一个偏好去扩文件端口等于给「端口面」开一个新的写能力；而宿主自己的 `storageDomain` 就是
 * 给插件放持久状态的官方通道（本仓的清册已经在用）。所以这里走域，不走盘。
 *
 * **为什么不是 `panel-pins` 那种内存快照**：宿主那份 `createPanelPins` 的注释写明是
 * "held in memory until plugin reload"——它自己也不持久化，重启即复位。本端口补的正是这半。
 *
 * 红线：
 * - 读写**永不抛**：设置项缺失 / 损坏 / 域打不开都只是「没有偏好」，回落到宿主当前顺序与全展开。
 * - 写**只碰本插件自己的域**，绝不改别人的注册顺序（宿主对 `order` 注册后不可变）。
 */
import type { Context } from '@deepseek-ai/cordis'
import { legacyPrefsSpec, migrateLegacyInto, onceMigrator } from '../storage-migration.js'

/* ------------------------------------------------------------------ *
 * 偏好形状：两半共用的那一个事实
 * ------------------------------------------------------------------ */

/** 偏好的落库形状。`order` / `collapsed` 都只装**侧边栏面板 id**（注册时带的 `id`，不是显示名）。 */
export interface SidebarPrefs {
  /** 面板 id → 次序权重；未列出的面板按宿主原序排在后面。 */
  readonly order: readonly string[]
  /** 折叠的面板 id：折叠 = 该行整行移出宿主主列表、收进「更多」分组（ADR-0096）。 */
  readonly collapsed: readonly string[]
}

/** 域名的字面量。宿主对重名直接抛错，所以带插件专属前缀。 */
export const SIDEBAR_PREFS_DOMAIN_NAME = 'nk6tnyvw2z_pixel_plugin_list_layout'

/** 单条记录的键：整份偏好是一件文档，不按面板拆行（拆行就没有「一次原子落库」可言了）。 */
export const SIDEBAR_PREFS_RECORD_KEY = 'layout'

/** 空偏好 = 「用户没设过」，各处一律把它读成「沿用宿主当前顺序 + 全展开」。 */
export const EMPTY_SIDEBAR_PREFS: SidebarPrefs = { order: [], collapsed: [] }

/* ------------------------------------------------------------------ *
 * 域的声明：宿主 `defineDomain` 的本地窄镜像
 * ------------------------------------------------------------------ */

const UNIT_NAME_RE = /^[a-z][a-z0-9_]*$/

interface DomainSpecLike {
  name: string
  version: number
  compatibleVersions?: readonly number[]
  layout?: 'single' | 'per-record'
  invalidRecords?: 'backup-and-skip'
  tables: Record<string, { valueSchema: { parse: (value: unknown) => unknown } }>
}

function domainTable<T>(schema: T): { valueSchema: T } {
  return { valueSchema: schema }
}

/** 官方 `defineDomain` 逐项校验后**原样返回** spec；这里只镜像它会拒绝的那几条，别的行为不动。 */
function defineDomain<T extends DomainSpecLike>(spec: T): T {
  if (!UNIT_NAME_RE.test(spec.name)) throw new Error(`domain name '${spec.name}' must match ${UNIT_NAME_RE}`)
  if (!Number.isInteger(spec.version) || spec.version < 0) {
    throw new Error(`domain '${spec.name}' version must be a non-negative integer, got ${spec.version}`)
  }
  for (const version of spec.compatibleVersions ?? []) {
    if (!Number.isInteger(version) || version < 0 || version >= spec.version) {
      throw new Error(`domain '${spec.name}' compatibleVersions must be non-negative integers below ${spec.version}, got ${version}`)
    }
  }
  for (const table of Object.keys(spec.tables)) {
    if (!UNIT_NAME_RE.test(table)) throw new Error(`domain '${spec.name}' table name '${table}' must match ${UNIT_NAME_RE}`)
  }
  return spec
}

/** 一条偏好记录的校验器：只认字符串数组，别的形状一律判坏（坏记录被域层跳过，不会让整域打不开）。 */
const sidebarPrefsSchema = {
  parse(raw: unknown): SidebarPrefs {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      throw new TypeError('sidebar prefs record must be a plain object')
    }
    return normalizeSidebarPrefs(raw)
  },
}

const sidebarPrefsDomainSpec = defineDomain({
  name: SIDEBAR_PREFS_DOMAIN_NAME,
  // v1 起就是 `{ order, collapsed }` 一件文档；没有前代形状要兼容。
  version: 1,
  layout: 'per-record',
  // 坏一条就跳一条：偏好是可重建的，不该让一件坏文档把整个域开不起来（与清册同一取舍）。
  invalidRecords: 'backup-and-skip',
  tables: { prefs: domainTable(sidebarPrefsSchema) },
})

/* ------------------------------------------------------------------ *
 * 形状归一：坏输入 → 空偏好，不抛
 * ------------------------------------------------------------------ */

/** 只留非空字符串并去重；顺序按首次出现。 */
function idList(raw: unknown): readonly string[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  for (const item of raw) {
    if (typeof item === 'string' && item !== '') seen.add(item)
  }
  return [...seen]
}

/** 任意输入 → 合法偏好。缺失 / 损坏 / 多余键都收敛成 {@link EMPTY_SIDEBAR_PREFS} 的形状。 */
export function normalizeSidebarPrefs(raw: unknown): SidebarPrefs {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return EMPTY_SIDEBAR_PREFS
  const value = raw as { order?: unknown; collapsed?: unknown }
  return { order: idList(value.order), collapsed: idList(value.collapsed) }
}

/** 偏好是不是「空」：两端据此判断是否可以整条删掉而不是写一件空文档。 */
export function isEmptySidebarPrefs(prefs: SidebarPrefs): boolean {
  return prefs.order.length === 0 && prefs.collapsed.length === 0
}

/* ------------------------------------------------------------------ *
 * 端口面
 * ------------------------------------------------------------------ */

export interface SidebarPrefsPort {
  /** 读当前偏好。域打不开 / 没写过 → `undefined`（调用方回落到 `EMPTY_SIDEBAR_PREFS`），**不抛**。 */
  read(): Promise<SidebarPrefs | undefined>
  /** 整份覆盖写。空偏好 → 删记录（不写空文档）。写失败抛 `io` 动词错，由调用方折成信封。 */
  write(prefs: SidebarPrefs): Promise<void>
}

/** 宿主域句柄的最小面（asar `dsh-storage-domain/lib/index.js` 的 `DomainImpl` / `KvTableImpl`）。 */
interface DomainTableLike {
  entries(): IterableIterator<[string, unknown]>
  put(key: string, value: SidebarPrefs): Promise<void>
  delete(key: string): Promise<boolean>
}
interface DomainLike {
  table(name: string): DomainTableLike
  close(): Promise<void>
}
interface StorageDomainCtxLike {
  storageDomain: { open(spec: unknown): Promise<DomainLike> }
  effect(execute: () => () => unknown, label?: string): unknown
}

/**
 * 真实绑定：宿主 `storageDomain` → {@link SidebarPrefsPort}。
 *
 * 域**懒开**且成功句柄只开一次（`apply` 是同步的、`open()` 是异步的），并挂一条 effect 在卸载时关掉
 * ——句柄归调用方所有，不关会让下一份同名域撞 `already-open`。
 * **失败不缓存**：`open()` 被拒可能是瞬态的，缓存 rejected promise 等于「这次开完就永远读不到」。
 */
export function createHostSidebarPrefs(ctx: Context): SidebarPrefsPort {
  const host = ctx as unknown as StorageDomainCtxLike
  let domain: DomainLike | undefined
  let opening: Promise<DomainLike> | undefined
  // 域名改名的一次性迁移：复用端口自己的新域句柄，避免 already-open（见 storage-migration.ts）。
  const tryMigrate = onceMigrator()
  if (typeof host.effect === 'function') {
    host.effect(() => async () => {
      const handle = (opening !== undefined ? await opening.catch(() => undefined) : undefined) ?? domain
      await handle?.close()
    }, 'session-toolkit.sidebar-prefs')
  }
  const table = async (): Promise<DomainTableLike> => {
    if (domain === undefined) {
      opening ??= host.storageDomain.open(sidebarPrefsDomainSpec)
      try {
        domain = await opening
        if (tryMigrate()) {
          await migrateLegacyInto(ctx, domain, legacyPrefsSpec, 'prefs', '侧栏布局')
        }
      } finally {
        opening = undefined
      }
    }
    return domain.table('prefs')
  }
  return {
    read: async () => {
      try {
        for (const [key, value] of (await table()).entries()) {
          if (key === SIDEBAR_PREFS_RECORD_KEY) return normalizeSidebarPrefs(value)
        }
        return undefined
      } catch {
        // 域缺席（老宿主）/ 打开被拒 / 记录被域层跳过：三种都只是「没有偏好」。
        return undefined
      }
    },
    write: async (prefs) => {
      const handle = await table()
      if (isEmptySidebarPrefs(prefs)) {
        await handle.delete(SIDEBAR_PREFS_RECORD_KEY)
        return
      }
      await handle.put(SIDEBAR_PREFS_RECORD_KEY, normalizeSidebarPrefs(prefs))
    },
  }
}
