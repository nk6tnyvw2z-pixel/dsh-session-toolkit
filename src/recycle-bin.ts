/**
 * 「会话回收站」的 Node 半模块（功能模块，不是插件入口——插件仍只有一个，见 `src/index.ts`）。
 *
 * 这一格拥有会话回收站自己的三件东西：清册（`storages/` 里的 `nk6tnyvw2z_pixel_recycle_bin` 域）、会话回收站台账、
 * 附件端口。它不认「插件列表整理」的任何符号；布局偏好（`src/plugin-list.ts`）也不从这里取任何东西——
 * 两个模块只在入口的装配清单里相遇。
 *
 * 存储键真源是 `trash/storage-manifest.ts` 的 `TRASH_DOMAIN_NAME`；这里只投影成模块公开名，
 * 不另写字面量（域名单件被两个地方各写一遍就会漂）。
 */
import type { Context } from '@deepseek-ai/cordis'
import { createAttachmentsPort, type AttachmentsPort } from './ports/attachments-port.js'
import type { FsPort } from './ports/fs-port.js'
import { createTrashLedger } from './trash/ledger.js'
import { createHostStorageManifest, TRASH_DOMAIN_NAME } from './trash/storage-manifest.js'
import type { ManifestPort } from './trash/manifest.js'
import type { TrashLedger } from './trash/ledger.js'

/** 模块标识：设置页 / 面板行 / 存储档三方对账用。 */
export const RECYCLE_BIN_MODULE_ID = 'recycle-bin'

/** 本模块的存储键（宿主 storage domain 的域名单件）；与列表整理那份 `nk6tnyvw2z_pixel_plugin_list_layout` 互不相同。 */
export const RECYCLE_BIN_STORAGE_KEY = TRASH_DOMAIN_NAME

/** 装配产物：清单、台账与附件端口。分发器按段名选切片时吃这三样。 */
export interface RecycleBinFeature {
  readonly manifest: ManifestPort
  readonly ledger: TrashLedger
  readonly attachments: AttachmentsPort
}

/**
 * 建这一格：清单端口只绑宿主 storage domain（懒开），台账与附件端口都挂在它上面。
 * `fs` / `home` 由入口解析后传进来——数据根与文件端口的唯一来源在入口，不在模块里再解一次。
 */
export function createRecycleBinFeature(ctx: Context, fs: FsPort, home: string): RecycleBinFeature {
  const manifest = createHostStorageManifest(ctx)
  return {
    manifest,
    ledger: createTrashLedger(manifest, fs, home),
    attachments: createAttachmentsPort(ctx),
  }
}
