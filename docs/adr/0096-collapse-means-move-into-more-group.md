# 折叠为什么是移入「更多」而不是只藏入口文字

Status: superseded by 0100

第一版把收起做成「只藏行里的文字与行内按钮、入口图标仍在行里」，用户要的是相反的东西：折叠 = 这一行**整行从主列表消失**、归到「更多」分组里，从那里还原回原位。所以折叠改成整行隐藏 + 更多分组收纳，并且折叠项与排序槽位解耦——折叠项不参与主列表的位移，还原后仍在原来的位置。（「更多」分组先住在整理页、后随 ADR-0097 搬到宿主面板列表末尾；本篇的折叠语义不随搬家翻案。）

## 背景

第一版的判据来自宿主面板行里能拿到什么：行只有 `aria-label` / `aria-current`，没有可寻址的 `data-*`，能安全改的只有行内联样式。当时把「收起」理解成「藏内容、留入口」，理由是不想让人丢掉点回某个插件的那一次点击；glyph 留着也是因为它就是入口。

真用起来这个口径不成立：用户看侧栏那排图标时，收起态与展开态在视觉上几乎没差别（名字本来就只在悬停或宽栏时出现），「收起」没有收起的观感；而「这个插件暂时不想看」更像是把它从一排里挪走、需要时再拿回来。于是改为：主列表只放展开项，「更多」分组收折叠项——这一组默认收起，点开后才逐条列出。

## 决定

1. **折叠 = 整行隐藏，不是藏文字**：`src/client/plugin-list/layout-dom.ts` 的 `hide` 记下行的原 `display` 再设 `display: none` 并加 `data-dsh-session-toolkit-collapsed`，`reveal` 还原原值。行本身留在 DOM 里，所以还原不需要重建宿主那一行。折叠态体现为「这行不在主列表、在更多分组」。
2. **折叠项不参与主列表排序**：`order` 与 `collapsed` 各占布局记录一格，两者互不覆盖。`src/client/plugin-list/layout-model.ts` 的 `moveVisibleSidebarPanel` 只在**可见项**之间换位，把新的可见序列填回原先被可见项占的槽位——折叠项占的槽位原地不动，所以还原后回到原位置（用户原话：「还原后回到原位置」）。
3. **三个动作同一行、同一份即时生效路径**：拖动手柄（只有手柄可拖，行内其他区域点击不触发拖拽）→ 名字 → 上移 → 下移 → 折叠。拖动中以插入线标落点（按指针在目标行的上半或下半决定插在它前面还是后面）；首个的上移、末个的下移置灰。三种动作都走 `src/client/plugin-list/layout-store.ts` 的控制器：先改屏幕、再写盘，没有保存按钮。
4. **「更多」分组默认收起**：头部按钮带折叠计数，展开后每项给名字与「还原」按钮。这一组不参与排序，也不进主列表的位移计算。（组先固定在整理页主列表上方，ADR-0097 撤掉整理页后挂到宿主面板列表末尾。）
6. **存储口径不动**：顺序与折叠集合仍住同一份布局记录（`nk6tnyvw2z_pixel_plugin_list_layout` 的 `layout`），不新增键、不拆存储域（ADR-0095 的模块边界与存储域划分不受影响）。

## 边界

- 折叠的落地面只在宿主侧边栏的行内联 `order` / `display`，不搬 DOM 节点、不调用宿主任何未公开 API。
- 「更多」分组不是宿主的 `panel-pins`：它是本插件自管的收纳区（现挂宿主面板列表末尾，ADR-0097），不改变宿主那排入口的可见性规则之外的东西。
- 折叠不影响插件自身加载：客户端条目照常激活，只是对应那一行被隐藏；回收站面板等中央页仍可从其他入口（侧栏之外）打开。

## 被否方案

- **保留第一版的「只藏内容」**：视觉上收与不收几乎无差别，且无法满足「从主列表移除」的验收口径。
- **折叠时把行从侧栏 DOM 里移走**：宿主行由它自己渲染，搬节点会破坏它的 React 树；且还原要靠重渲染，做不到「立即上屏」。
- **折叠项也参与排序、还原后按当前可见序垫底**：用户明确要「还原后回到原位置」，折叠项必须占住槽位。
- **用 `panel-pins` 的未固定集合实现折叠**：那是宿主的内存态，重启复位，且语义是「这行要不要出现在栏里」；与本插件的持久化折叠不是一件事。

## 后果

- ADR-0094 的「收起 = 只藏内容、入口图标仍在」这条决定被本篇取代；它其余部分（偏好由本插件保管、只在渲染层落地、不依赖宿主改序 API）仍成立。
- `docs/ui-spec.md` §5.3 按本篇重写；`docs/architecture.md` 的侧边栏布局所属行同步改成「整行隐藏 / 更多分组」。

锚点：纯模型 `src/client/plugin-list/layout-model.ts` 的 `moveVisibleSidebarPanel` / `visibleSidebarOrder` / `collapsedSidebarOrder`；落地 `src/client/plugin-list/layout-dom.ts` 的 `applySidebarLayout` / `disposeSidebarLayout` / `pinMoreRows` / `sidebarPanelRows`；读写状态机 `src/client/plugin-list/layout-store.ts` 的 `createLayoutController`；判据住 `tests/client/plugin-list/layout-model.test.ts` / `tests/client/plugin-list/layout-store.test.ts` / `tests/client/plugin-list/layout-dom.test.ts`；界面现状住 `docs/ui-spec.md` §5.3；被取代的上一篇是 ADR-0094。
