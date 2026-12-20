# 折叠项为什么直接住宿主「更多」菜单、「更多」为什么固定最后

Status: accepted

折叠项原先收在本插件自管的「更多」分组里，用户需要先找到那一行再点开清单；现在折叠项直接列进宿主侧边栏自带的「更多」菜单，点一下即还原，并让宿主「更多」行固定排在插件列表最后。这样折叠项住进用户已经熟悉的入口，插件也不再自绘第二套「更多」。

## 背景

ADR-0096 把折叠定义为整行隐藏并收进「更多」，ADR-0097 删掉整理页后把自管「更多」分组挂到导航末尾。宿主侧边栏本身已有一行「更多」菜单，并开放 `sidebar.panellist.actions` 槽位；折叠项再占一个自管分组，等于在同一个位置并列两个「更多」，用户要先开分组再点还原，多一步查找。

## 决定

1. **折叠项直接进宿主「更多」菜单**：插件通过宿主 `sidebar.panellist.actions` 槽位贡献折叠项，`src/client/plugin-list/collapsed-menu.tsx` 的 `CollapsedPanelsMenu` 按布局顺序列出已折叠面板；点击一项即调用布局控制器的还原并收起菜单。
2. **删除自管「更多」分组**：`src/client/plugin-list/layout-dom.ts` 不再创建分组节点、不再维护开合状态；折叠仍是整行 `display:none`，还原回原位，折叠项仍不参与主列表排序（沿用 ADR-0096 的折叠语义）。
3. **宿主「更多」行固定最后**：`applySidebarLayout` 把宿主「更多」按钮（`button[aria-haspopup="menu"]`）所在行设成列表末位顺序，卸载时还原原值。
4. **还原入口只在宿主「更多」**：已折叠项不再另画插件自己的入口；「更多」里的条目本身就是还原按钮。

## 边界

- 侧边栏排序仍走行尾悬停组的手柄与 ↑↓，折叠仍是行尾那颗折叠钮（ADR-0097 的行内动作面不变）。
- 折叠项仍占原排序槽位，还原回到原位置；存储口径与字段不变（ADR-0096 的存储决定沿用）。
- 不改宿主「更多」菜单的内部结构，只通过其公开的 `sidebar.panellist.actions` 槽位投递条目，并只设置宿主行的内联顺序。

## 被否方案

- **保留自管「更多」分组、再加宿主菜单入口**：同一份折叠清单出现两个还原入口，仍要用户在两处找。
- **折叠项做成行内常驻按钮**：折叠行整行不可见，行内按钮点不到。
- **只把宿主「更多」移到前面**：用户要的是折叠项直接进「更多」、并让「更多」固定最后，只改位置不解决多一步查找。

## 后果

- `docs/ui-spec.md` §5.3 按宿主「更多」菜单描述还原入口；`docs/architecture.md` 的布局落地归属补上 `collapsed-menu.tsx` 与宿主槽位。
- `src/client/plugin-list/index.ts` 导出 `CollapsedPanelsMenu`；客户端贡献表新增 `sidebar.panellist.actions` 的一项（卸载时随其它贡献一起摘除）。
- ADR-0096 与 ADR-0097 的“自管更多分组是唯一还原入口”决定被本篇取代；折叠=整行隐藏、折叠项不参与排序、行内排序/折叠交互面仍沿用。

锚点：折叠项与宿主菜单条目 `src/client/plugin-list/collapsed-menu.tsx`（`CollapsedPanelsMenu`）；布局落地与「更多」固定 `src/client/plugin-list/layout-dom.ts`（`applySidebarLayout` / `disposeSidebarLayout` / `bindSidebarSorting` / `sidebarPanelRows`）；还原状态机 `src/client/plugin-list/layout-store.ts`（`installLayoutController` / `restoreSidebarPanel`）；客户端槽位贡献 `src/client/index.tsx`（`PANEL_ACTIONS_SLOT`）；判据住 `tests/client/plugin-list/collapsed-menu.test.tsx` / `tests/client/plugin-list/layout-dom.test.ts` / `tests/client/index.test.tsx`；界面事实源 `docs/ui-spec.md` §5.3；被取代的旧还原入口见 ADR-0096 与 ADR-0097。
