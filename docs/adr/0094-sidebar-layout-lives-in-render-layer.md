# 侧边栏顺序与收起态为什么自己保管、只在渲染层落地

Status: superseded by 0096

宿主不保存侧边栏入口的顺序与收起态（它自己的未固定集合是内存态，重启即复位），槽位的 `order` 一注册就冻住、面板行的 DOM 也没有可寻址标识。所以这批偏好由本插件在自己的存储域里保管，落地只在渲染层：改序写行内联 `order`、收起藏行里的文字与行内按钮、glyph 留着当入口。

## 背景

用户要的是「拖一下顺序变了、关掉收起再打开还在」。宿主能给的两条路都不通：

- 宿主侧边栏插件自己那份「未固定」集合住在内存里（`panel-pins.ts` 的注释写明 held in memory until plugin reload），重启复位，且它管的是「这行要不要出现在栏里」，不是用户的次序与收起；
- `sidebar.panellist` 的槽位服务只有 `register` / `registerFactory` / `entriesOfSlot` / `subscribe` / `spec` / `isLive`，没有任何运行时改序 API，别人的 `order` 注册后冻结；
- 面板行的 DOM 不带 `data-*`，能被程序读到的只有 `aria-label` / `aria-current`，也没有稳定的 CSS 类名（宿主用的是哈希类名）。

三条加起来决定了：真相只能由本插件持有，落地只能发生在渲染层，识别只能靠可读的 ARIA 而非结构标识。

## 决定

1. **偏好归本插件的存储域**：一份文档两格 `order` / `collapsed`，走宿主 `storageDomain`（`nk6tnyvw2z_pixel_plugin_list_layout`），两半通道是 `/sidebar-prefs`（读）与 `/sidebar-prefs-save`（写）。两格都空时记录被删掉——默认态不占存储，宿主自己那套顺序与展开态因此仍是「未定制」的默认基线。
2. **改序写行内联 `order`**：宿主列表是 `display:flex; flex-direction:column`，行容器是 `.panelEntry`，`order` 立即生效。不搬 DOM 节点（会和 React 的 diff 打架），也不重新注册槽位（注册层的顺序不可变，重注册等于让别家面板抖动）。
3. **识别按 `nav` 内的 `button[aria-label]` 配对**：只用 ARIA 可读标识，不认哈希类名、不认层级深度；行的边界由按钮向上走到 `nav` 的第一个子元素定，因此宿主换 DOM 结构时最坏是「配不上、不生效」，不是「改错行」。多个 `nav` 都扫，同名行只认第一行。
4. **收起 = 只藏内容，不藏入口**：藏主按钮第 2 个及以后的子节点（标题与尾部槽）与行内其它按钮（unpin 那个），第 1 个子节点是 glyph，留着——图标仍在、仍可点进面板。这条不是为了省事，是因为「收起」的用户意图是腾地方，不是撤掉面板。
5. **先上屏、再落库**：排序与收起是本地即时动作，界面先改、随后异步写回；写失败回退到上一次成功值并给重试，读失败保持宿主原样并给重试。启动时先按宿主顺序绘制，读回偏好后立刻改成用户的顺序——顺序与收起态都必须在侧边栏渲染前后一帧内落地。
6. **所有内联改动记原值**：展开或卸载时逐字还原（原本有内联 `display` 的还原成原串，本来没有的删属性），不把我们的样式留成宿主的残骸。

## 边界

- 不碰宿主的 `panel-pins`：两套机制互不写对方的存储，「收起」不会顺带把面板从栏里摘掉。
- 不改槽位注册的 `order`，也不替别家面板重注册——这是宿主的面，越界会让第三方面板顺序抖动。
- 不写 `localStorage` 镜像：本地与宿主会成为两份事实源，冲突时没有仲裁者。首帧那一瞬间的默认顺序是接受的代价。
- 不接管宿主自己的「显示/隐藏面板」语义；这里只有次序与收起。
- 配不上行的偏好不丢：`order` 里不存在的面板 id 在渲染时按宿主原序垫底，等面板回来又排回去。

## 后果

- 布局偏好与回收站的其他数据同住 `storages/`，随宿主一起被备份或清空；没有独立的配置文件。
- 落地依赖两个外部事实：侧边栏列表是 `nav`、面板按钮带 `aria-label`。两者都变了就静默失效（表现为「顺序不生效」），不会报错，也不会改坏别的行。
- 宿主重渲染会冲掉内联样式，因此靠槽位订阅 + DOM 变更观察按帧重放；重放是幂等的，不叠样式。
- 布局偏好是本插件唯一的「用户定制」类存储，与清册、回收站目录互不读取。

## 被否掉的替代

- **复用宿主 `panel-pins`**：它只管「这一行在不在栏里」，且是内存态；改它等于让用户每次重启都要重来，还会把「收起」误实现成「移除入口」。
- **重注册槽位换个 `order`**：注册层的顺序冻结，重注册会让同一槽位里的别家面板跟着抖动；而且要拿到别人的注册项才能重排，等于冒充宿主。
- **`insertBefore` 搬真节点**：React 下一次 diff 会把节点搬回去，且搬动会打断行内按钮的焦点与 hover 态。
- **注入 marker 槽位（`sidebar.panellist.trailing`）来给行打标识**：能拿到行，但要多注册一个槽位、并在宿主列表里插一个空占位；识别只是为了配对，代价不值。
- **`localStorage` 先写一份**：首帧不闪，但立刻多出第二份事实源；宿主侧写入失败时用户会看到「刷新后又变回去」，比一帧闪烁更难解释。
- **给个「保存」按钮**：排序与收起是即时的界面动作，多一步确认等于让用户替我们兜底。
- **改 `engines.dsh` 绕过宿主装载闸**：窗口是复刻对象的一部分，改了就不是同一个插件了。

锚点：`src/client/plugin-list/layout-model.ts`（`normalizeSidebarLayout` / `moveVisibleSidebarPanel` / `toggleSidebarCollapsed`）；`src/client/plugin-list/layout-dom.ts`（`sidebarPanelRows` / `applySidebarLayout` / `disposeSidebarLayout`）；`src/client/plugin-list/layout-store.ts`（`createLayoutController`）；`src/client/plugin-list/install.ts`（`installSidebarLayout`）；`src/ports/sidebar-prefs.ts`（`createHostSidebarPrefs` / `normalizeSidebarPrefs`）；`src/shared/wire.ts`（`ROUTES.sidebarPrefs` / `ROUTES.sidebarPrefsSave`）；`tests/client/plugin-list/layout-dom.test.ts`（落地的 DOM 判据）；`tests/client/plugin-list/layout-store.test.ts`（先上屏再落库与失败回退）
