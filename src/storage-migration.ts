/**
 * 存储域改名的**一次性**迁移：旧域名（`xrn1997_*`）→ 新域名（`nk6tnyvw2z_pixel_*`）。
 *
 * 为什么需要：域名是 storage facility 的全局键，改了名旧域就被静默忽略——用户升级后侧栏顺序、
 * 折叠态、回收站清册全部"消失"（会话本体还在，靠目录对账能重建，但元数据丢了）。本模块在端口
 * **首次打开新域后、交出句柄前**，若新域为空且旧域有记录，把旧记录原样拷进新域。
 *
 * 为什么在端口的懒开里做、而不是 `apply` 里单独开新域：一个域名在一个 facility 里只能 `open()`
 * 一次。迁移若自己再开一次新域，就会和端口自己的懒开撞 `already-open`（谁先谁后不确定）。
 * 复用端口已经拿到的句柄就没有这个竞态。
 *
 * 三条硬约束：
 * 1. **只在空域上迁**：新域一旦有东西就不再动——避免覆盖用户在新域里的新设置 / 新清册。
 * 2. **失败只 warn**：迁移是可重建的便利，不是启动前置条件。任何异常都不许挡住插件激活。
 * 3. **旧域句柄必关**：旧域读完立刻 `close()`；新域句柄归端口所有，这里只借不关。
 *
 * 域名只吃小写字母数字下划线（宿主 `UNIT_NAME_RE`），所以 scope 里的连字符写成下划线。
 */
import type { Context } from '@deepseek-ai/cordis'

/** 旧域名清单（0.15.1 及更早装机的真实域名）。 */
export const LEGACY_TRASH_DOMAIN = 'xrn1997_recycle_bin'
export const LEGACY_SIDEBAR_PREFS_DOMAIN = 'xrn1997_plugin_list_layout'

/** 本地镜像：宿主 `ctx.storageDomain.open()` 返回的域句柄 / 表。只读旧域、写新域用最小面。 */
export interface MigrationTableLike {
  entries(): IterableIterator<[string, unknown]>
  put(key: string, value: unknown): Promise<void>
}
export interface MigrationDomainLike {
  table(name: string): MigrationTableLike
  close(): Promise<void>
}
interface StorageDomainCtxLike {
  storageDomain: { open(spec: unknown): Promise<MigrationDomainLike> }
}

/** 域声明（形状必须让宿主的 `defineDomain` 接受）：迁移只按域名与表名建句柄，记录用直通 schema 不过滤。 */
interface SpecLike {
  name: string
  version: number
  compatibleVersions?: readonly number[]
  layout: 'per-record'
  invalidRecords: 'backup-and-skip'
  tables: Record<string, { valueSchema: { parse: (value: unknown) => unknown } }>
}
const passthrough = { parse: (value: unknown): unknown => value }

/** 旧清册域：v2 + 兼容 v1，与现网 spec 同形（仅域名不同）。 */
export const legacyTrashSpec: SpecLike = {
  name: LEGACY_TRASH_DOMAIN,
  version: 2,
  compatibleVersions: [1],
  layout: 'per-record',
  invalidRecords: 'backup-and-skip',
  tables: { entries: { valueSchema: passthrough } },
}
/** 旧布局域：v1、单表 `prefs`。 */
export const legacyPrefsSpec: SpecLike = {
  name: LEGACY_SIDEBAR_PREFS_DOMAIN,
  version: 1,
  layout: 'per-record',
  invalidRecords: 'backup-and-skip',
  tables: { prefs: { valueSchema: passthrough } },
}

/** 一条记录的搬运读数，供测试钉。 */
export interface MigrationReport {
  readonly migrated: boolean
  readonly copied: number
}

function warn(message: string, error: unknown): void {
  console.warn(`[dsh-session-toolkit] storage migration: ${message}:`, error instanceof Error ? error.message : String(error))
}

/**
 * 往**已打开的新域句柄**里搬旧数据。新域非空 → 跳过；否则读旧域全部记录，逐条原样写进新域
 * （保留原键，含 chunk / `layout`）。旧域读不出来（没这域 / 被占 / 格式坏）只 warn 返回 0。
 *
 * @param newDomain 端口已经打开的新域句柄；**本函数不关它**（所有权归端口）
 */
export async function migrateLegacyInto(
  ctx: Context,
  newDomain: MigrationDomainLike,
  legacySpec: SpecLike,
  tableName: string,
  label: string,
): Promise<MigrationReport> {
  const host = ctx as unknown as StorageDomainCtxLike
  if (typeof host.storageDomain.open !== 'function') return { migrated: false, copied: 0 }
  let legacy: MigrationDomainLike | undefined
  try {
    // 新域有任意记录就不动：用户可能已经在新域里改过设置 / 新增过清册。
    if ([...newDomain.table(tableName).entries()].length > 0) return { migrated: false, copied: 0 }
    legacy = await host.storageDomain.open(legacySpec)
    const records = [...legacy.table(tableName).entries()]
    if (records.length === 0) return { migrated: false, copied: 0 }
    for (const [key, value] of records) await newDomain.table(tableName).put(key, value)
    console.info(`[dsh-session-toolkit] storage migration: ${label} 迁移 ${records.length} 条旧记录`)
    return { migrated: true, copied: records.length }
  } catch (error) {
    warn(`${label}: 读取或搬运失败（已跳过，不影响启动）`, error)
    return { migrated: false, copied: 0 }
  } finally {
    if (legacy !== undefined) await legacy.close().catch((error: unknown) => warn(`${label}: 关旧域失败`, error))
  }
}

/** 给端口用的「只试一次」闸门：懒开后调一次，之后不再重复扫新域。 */
export function onceMigrator(): () => boolean {
  let done = false
  return () => {
    if (done) return false
    done = true
    return true
  }
}
