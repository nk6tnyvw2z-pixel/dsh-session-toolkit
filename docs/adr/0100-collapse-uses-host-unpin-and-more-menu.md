# 折叠为什么交给宿主取消固定与「更多」菜单

Status: accepted

上一版折叠在本插件自己的折叠钮与宿主「更多」槽位里各做了一份：行内还留着上移 / 下移与折叠按钮，折叠态用 `display:none` 隐藏整行，还原项由本插件向宿主菜单投递。用户现在要求去掉行内的上移 / 下移与折叠按钮，折叠与还原直接走宿主导航自己的取消固定与「更多」菜单原生动作，本插件只负责排序和持久化。

## 决定

1. **行内只留拖动手柄与宿主取消固定**：删除上移 / 下移按钮、折叠按钮及其文案键；行尾悬停组只浮出 `⠿` 拖动手柄与宿主自己的取消固定按钮，不改宿主按钮的点击或 aria。
2. **折叠 = 宿主取消固定**：点击宿主取消固定按钮，宿主把该面板行从主列表移出并把条目放进「更多」；在「更多」里点宿主的固定按钮即还原。本插件不注册 `sidebar.panellist.actions`，不画自己的「更多」分组或菜单条目，不再维护 `display:none` 折叠与自管开合状态。
3. **持久化集合仍是本插件的**：布局记录 `layout` 里的 `collapsed` 继续由 `nk6tnyvw2z_pixel_plugin_list_layout` 存储域保存。宿主 `panel-pins` 的未固定集合只在内存里，插件装配时按已保存的 `collapsed` 调用宿主原生取消固定 / 固定把界面恢复成同一状态；每次用户点击宿主固定或取消固定都立刻写盘。
4. **排序语义不变**：拖动手柄只重排可见项，折叠项仍占原排序槽位、还原后回原位置；宿主「更多」行继续由 `pinMoreRows` 固定在插件列表最后。
5. **回退**：设置缺失、损坏或对应面板已不存在时，折叠集归一化为空并按宿主当前顺序渲染，不调用不存在的宿主按钮，不让侧栏加载失败。

## 边界

- 不再使用 `sidebar.panellist.actions` 槽位；客户端贡献数随之减少，原来的 `collapsed-menu.tsx` 与 `CollapsedPanelsMenu` 删除。
- 宿主按钮通过 `aria-label` 前缀「取消固定」「固定」与 `aria-haspopup="menu"` 识别；宿主没有这些按钮时只做排序，不报错。
- 不 migrate 宿主 `panel-pins` 存储，不把折叠状态写进宿主 profile；宿主自己的偏好仍是内存态。

## 被否方案

- 保留自管折叠钮并继续用 `display:none`：与用户要求的宿主原生取消固定 / 「更多」两处入口重复。
- 只删上移 / 下移，保留自管的折叠与菜单条目：折叠仍有两套入口，交互不一致。
- 把排序也交给宿主：宿主没有排序 API，且现有的持久化顺序与拖动方案已经满足需求。

## 后果

- `docs/ui-spec.md` §5.3、`README.md`、`docs/architecture.md`、`CONTEXT.md`、ADR-0096/0097/0098 的现行描述与索引改为本篇口径。
- `src/client/plugin-list/layout-dom.ts` 的 `bindSidebarSorting` 只处理拖动与识别宿主取消固定/固定按钮；`layout-store.ts` 继续负责排序与折叠集写盘。
- 判据住 `tests/client/plugin-list/layout-dom.test.ts`、`tests/client/plugin-list/layout-store.test.ts` 与 `tests/client/index.test.tsx`。

锚点：布局落地与「更多」固定 `src/client/plugin-list/layout-dom.ts`（`applySidebarLayout` / `disposeSidebarLayout` / `bindSidebarSorting` / `pinMoreRows` / `sidebarPanelRows`）；读写状态机 `src/client/plugin-list/layout-store.ts`（`createLayoutController`）；模型 `src/client/plugin-list/layout-model.ts`（`normalizeSidebarLayout` / `moveVisibleSidebarPanel`）；装入口 `src/client/plugin-list/install.ts`（`installSidebarLayout`）；判据住 `tests/client/plugin-list/layout-dom.test.ts` / `tests/client/plugin-list/layout-store.test.ts` / `tests/client/index.test.tsx`；界面现状住 `docs/ui-spec.md` §5.3。
