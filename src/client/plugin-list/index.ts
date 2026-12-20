/**
 * 「插件列表整理」的模块出口：外部从这里拿两样东西——`installSidebarLayout`
 *（`src/client/index.tsx` 在探测通过后装一次）与 `CollapsedPanelsMenu`（宿主「更多」菜单的折叠项槽位贡献）。
 *
 * 目录内其余文件（`layout-model` / `layout-dom` / `layout-store` / `install`）按层序只许向下引用，
 * 外部不许直接点进来（`tests/dependency-direction.test.ts` 把守）。
 * 这一格的存储键与通道只走 `sidebarPrefs` / `saveSidebarPrefs` 两条，与「会话回收站」的会话数据无关。
 */
export { installSidebarLayout } from './install.js'
export { CollapsedPanelsMenu } from './collapsed-menu.js'
