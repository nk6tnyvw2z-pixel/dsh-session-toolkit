/**
 * 「会话回收站」页面里的设置抽屉：上「可调项」、下「维护」（ADR-0043 决定 4 的排序）。
 *
 * **不再占用 `plugins.bundle.config`**：两个功能的设置入口只注册在侧边栏——会话回收站的设置随它的页面
 * 一起（齿轮打开这一层），「插件列表整理」的设置随它自己的页面。宿主插件详情页因此不再挂任何一张卡。
 * 呈现与状态机仍归各自的卡；这里只是把两张卡按次序摆在一起。
 */
import type { ReactElement } from 'react'
import { ConfigSettings } from './config-settings.js'
import { zhTranslate, type Translate } from '../core/copy.js'
import { MaintenanceSettings } from './maintenance-settings.js'
import type { ConfigDeps } from '../core/remote.js'
import type { MaintenanceDeps } from './use-maintenance.js'

export interface SettingsCardsProps {
  /** 维护依赖 + 可调项两件；只造维护依赖的测试替身会让「可调项」卡整体缺席。 */
  deps: MaintenanceDeps & Partial<ConfigDeps>
  t?: Translate
  /** 宿主 `plugins.bundle.config` 的视图：`summary` 是插件行的一行摘要，两张卡都只属于详情页。 */
  view?: 'summary' | 'page'
}

export function SettingsCards({ deps, t = zhTranslate }: SettingsCardsProps): ReactElement {
  return (
    <>
      <ConfigSettings deps={deps} t={t} />
      <MaintenanceSettings deps={deps} t={t} />
    </>
  )
}
