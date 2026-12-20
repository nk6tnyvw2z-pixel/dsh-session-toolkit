# 插件列表整理为什么没有中央页、为什么收进行内动作

Status: superseded by 0098

插件列表整理最初带一张中央页（`main` 槽位里的整理面板）与页内的「整理卡」，排序与折叠都在那张卡上操作；现在这两张都删掉了，排序与折叠直接做在宿主侧边栏每一行的行尾悬停组里，折叠项的还原入口挂在本插件自管的「更多」分组上。理由是这张中央页多付一次跳转、又与行内动作重复——同一个动作有两个家，用户要在两处找同一个开关。

## 背景

中央页与整理卡是按「设置只挂左侧栏」（ADR-0095）一并落地的：卡住在 `main` 槽位的面板里，先读布局、画主列表与「更多」分组，再交读写状态机（ADR-0094）。真机用起来暴露两件事：

1. **手柄压热区**：第一版把拖动手柄绝对定位在行左端，正好盖住宿主入口按钮前 14px 的热区，行点不动（真机教训，见 `layout-dom.ts` 头注）。
2. **两个家**：排序与折叠在行内动作与中央页各有一份入口；中央页还要用户先跳过去才能操作，而动作本身在行上就能做。

## 决定

1. **行内动作是唯一交互面**：排序走行尾悬停组里的手柄拖拽与 ↑↓ 按钮，折叠走同一组里的折叠按钮；折叠项的还原入口是挂在本插件 nav 末尾的「更多」分组（ADR-0096 的「更多」分组从整理页搬到这里，仍是默认收起、点开逐条还原）。
2. **中央页与整理卡删除**：`main` 槽位里本插件只留回收站一对座位；`panel.tsx`、`sidebar-layout-card.tsx` 及其测试删除。数据层（布局模型、读写状态机、wire 段名、Node 半落库）不动——撤的是 UI，不是偏好本身。
3. **文案键随之收敛**：只删卡与页专用的键（提示、加载/空/失败/保存/重置等），行内动作的键保留。

## 边界

- 折叠的语义（整行隐藏、折叠项不参与排序、还原回原位）不变，本篇只搬交互位置（ADR-0096 不翻）。
- 「设置只挂左侧栏、不占插件详情页」的裁决不变（ADR-0095）；本篇撤的是 `main` 槽位里多出来的第二张页。
- 偏好存储与「一条事实一个家」不受影响：布局记录仍住同一份存储域。

## 被否方案

- **保留中央页、只修手柄位置**：两个家的问题不解决，用户仍要在两处找同一开关；卡还要为读失败、写失败各画一个状态，维护面翻倍。
- **折叠入口也做成行内常驻按钮**：折叠行整行 `display: none`，行不在 DOM 视野里就没有 hover，行内常驻还原按钮永远点不到——还原必须住在行外（「更多」分组）。
- **把还原入口交给宿主的某个已有面板**：宿主没有任何挂折叠清单的公开面；自管「更多」分组与 ADR-0096 的落地面一致。

## 后果

- `docs/ui-spec.md` §5 的整理页章节按行内动作重写；`docs/architecture.md` §4 删中央页行、`layout-dom` 行补「更多」分组归属。
- `src/client/plugin-list/index.ts` 只导出 `installSidebarLayout`；`layout-store.ts` 去掉设置卡取控制器的口子。
- 「更多」分组由 `layout-dom.ts` 直接挂 nav（`order` 排最后），是折叠项的唯一还原入口。

锚点：行内动作与宿主「更多」菜单条目 `src/client/plugin-list/layout-dom.ts`（`bindSidebarSorting` / `pinMoreRows` / `sidebarPanelRows` / `applySidebarLayout` / `disposeSidebarLayout`）；折叠项呈现 `src/client/plugin-list/collapsed-menu.tsx`（`CollapsedPanelsMenu`）；装入口 `src/client/plugin-list/install.ts`（`installSidebarLayout`）；读写状态机 `src/client/plugin-list/layout-store.ts`（`createLayoutController`）；判据住 `tests/client/plugin-list/layout-dom.test.ts` / `tests/client/index.test.tsx`（不再占 `main` 座位）；被取代的旧还原入口见 ADR-0098；被取代的 UI 面住在 ADR-0095 的设置入口裁决内。
