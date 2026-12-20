/**
 * 「插件列表整理」的 Node 半模块（功能模块，不是插件入口——插件仍只有一个，见 `src/index.ts`）。
 *
 * 这一格**只拥有三样东西**：自己的存储域（`nk6tnyvw2z_pixel_plugin_list_layout`）、自己的偏好端口实例、
 * 以及对外那段「读一份 / 整份覆盖写」的依赖面。它不碰会话、不碰会话回收站、不碰清册；
 * 会话回收站那一格（`src/recycle-bin.ts`）也反过来不认这里的任何符号——两个模块的装配在入口处才相遇。
 *
 * 存储键的唯一真源是 `ports/sidebar-prefs.ts` 的 `SIDEBAR_PREFS_DOMAIN_NAME`（宿主对同名域直接抛错，
 * 名字必须带插件专属前缀）；这里只把它投影成模块自己的公开名，不另写字面量。
 */
import type { Context } from '@deepseek-ai/cordis'
import {
  createHostSidebarPrefs,
  SIDEBAR_PREFS_DOMAIN_NAME,
  SIDEBAR_PREFS_RECORD_KEY,
  type SidebarPrefsPort,
} from './ports/sidebar-prefs.js'

/** 模块标识：设置页 / 面板行 / 存储档三方对账用，与包名 `dsh-session-toolkit` 分开。 */
export const PLUGIN_LIST_MODULE_ID = 'plugin-list'

/** 本模块的存储键（宿主 storage domain 的域名单件）；与会话回收站那份 `nk6tnyvw2z_pixel_recycle_bin` 互不相同。 */
export const PLUGIN_LIST_STORAGE_KEY = SIDEBAR_PREFS_DOMAIN_NAME

/** 域里那一条记录的键（整份偏好是一件文档，不按面板拆行）。 */
export const PLUGIN_LIST_RECORD_KEY = SIDEBAR_PREFS_RECORD_KEY

/** 装配产物：只有一枚端口。路由表按段名选切片（`src/api/dispatch.ts` 的 `sidebar` 切片）。 */
export interface PluginListFeature {
  readonly sidebarPrefs: SidebarPrefsPort
}

/**
 * 建这一格：域懒开、读永不抛（缺 / 坏 / 打不开都回落到「没有偏好」）。
 * 端口缺席不在这里表达——端口总是造得出来，写不动是运行期 `io`（见 `verbs/sidebar-prefs.ts`）。
 */
export function createPluginListFeature(ctx: Context): PluginListFeature {
  return { sidebarPrefs: createHostSidebarPrefs(ctx) }
}
