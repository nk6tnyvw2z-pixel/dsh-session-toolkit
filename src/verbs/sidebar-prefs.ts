/**
 * 侧边栏布局偏好的两条动词：读（`/sidebar-prefs` GET 语义上的读面）与整份覆盖写。
 *
 * 归位理由：偏好是**本插件自己的状态**，不碰会话回收站、不碰会话，所以落 `verbs/` 而非 `trash/`；
 * 它要写宿主域，所以走 `ports/` 的端口而不是自己开域（域的唯一主人是端口）。
 *
 * 两条读法都不抛「读不到」：读失败 = 没有偏好 = 沿用宿主现状。写失败才是真失败（`io` 动词码）。
 */
import { verbError } from '../errors.js'
import {
  EMPTY_SIDEBAR_PREFS,
  normalizeSidebarPrefs,
  type SidebarPrefs,
  type SidebarPrefsPort,
} from '../ports/sidebar-prefs.js'

/** 两条路由共用的依赖面。端口缺席（老宿主 / 未接域）时读面回空、写面报 `io`。 */
export interface SidebarPrefsDeps {
  readonly sidebarPrefs?: SidebarPrefsPort
}

/** 读偏好。端口缺席、域打不开、记录损坏 → 空偏好（**永不抛**，这是「设置缺失要回退」的落点）。 */
export async function readSidebarPrefs(deps: SidebarPrefsDeps): Promise<SidebarPrefs> {
  if (deps.sidebarPrefs === undefined) return EMPTY_SIDEBAR_PREFS
  const stored = await deps.sidebarPrefs.read()
  return stored === undefined ? EMPTY_SIDEBAR_PREFS : normalizeSidebarPrefs(stored)
}

/** 写面接到的字段：两格都可缺席（`undefined` = 「这次不动这一半」；空数组 = 「明确清空」）。 */
export interface SidebarPrefsPatch {
  readonly order?: readonly string[] | undefined
  readonly collapsed?: readonly string[] | undefined
}

/**
 * 整份覆盖写。请求体里没给的键按**当前落库值**保留（`order` / `collapsed` 可各写一半），
 * 这样前端只动折叠态时不会把顺序冲掉。
 */
export async function writeSidebarPrefs(
  deps: SidebarPrefsDeps,
  patch: SidebarPrefsPatch,
): Promise<SidebarPrefs> {
  const port = deps.sidebarPrefs
  if (port === undefined) {
    throw verbError('io', '这一代宿主没有侧边栏偏好的存储面；布局设置不会保存')
  }
  const touchesOrder = patch.order !== undefined
  const touchesCollapsed = patch.collapsed !== undefined
  if (!touchesOrder && !touchesCollapsed) {
    // 空 patch 不是「写个空的」，是调用方自己没组好：整份覆盖语义下它会清空用户设置。
    throw verbError('io', '请求体需至少带 order 或 collapsed 其中一项')
  }
  const current = await readSidebarPrefs(deps)
  const next = normalizeSidebarPrefs({
    order: touchesOrder ? patch.order : current.order,
    collapsed: touchesCollapsed ? patch.collapsed : current.collapsed,
  })
  try {
    await port.write(next)
  } catch (error) {
    throw verbError('io', `侧边栏布局没有保存：${error instanceof Error ? error.message : String(error)}`, error)
  }
  return next
}
