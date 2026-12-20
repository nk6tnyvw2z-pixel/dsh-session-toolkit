# ADR-0095 — 一个插件包拆成两个功能模块，设置只挂左侧栏

Status: accepted

DSH 用户要的是「会话回收站」与「插件列表整理」两个能各自看见的功能，却只要一个能一次禁用的插件包；两个设置面都从插件详情页搬到左侧栏自己的页面里，两个功能各持一个模块与一套存储键。

## 背景

旧版把回收站面板、整理卡、可调项表单与维护卡塞进同一个模块与同一个设置挂点：插件详情页的 `plugins.bundle.config` 槽位，由 ADR-0043 决定。用户在使用中提出两点：设置入口与功能入口离得太远（要点进插件详情页才有），以及两个功能要能分开看、分开停用，但不能变成两个独立插件（要同步禁用）。

## 决定

1. **一个插件包、两个功能模块**：`src/plugin-list.ts` 的 `createPluginListFeature` 只交 `sidebarPrefs`；`src/recycle-bin.ts` 的 `createRecycleBinFeature` 只交清册 / 账本 / 附件。二者互不 import、不共享存储键，唯一的装配点是组合根。这样禁用或一侧出错都不会让另一侧的入口与设置消失；但用户仍然只装一个包、只禁一次。
2. **两个设置面只挂左侧栏**：回收站页的齿轮打开「可调项 + 维护」两张卡，插件列表整理直接做在侧边栏行内（ADR-0097 撤掉了整理页与整理卡，本条当时写的是「整理页直接放整理卡」）；顶部菜单栏、命令面板、会话右键菜单都不注册这两个入口。旧挂点（`plugins.bundle.config`）撤掉，ADR-0043 的第 4 条随之反转。
3. **中央页有自己的页名**：打开回收站入口的页标题是「会话回收站」；同一页里不重复页名（分段叫「回收站 / 归档」，卡头不写字）。（当初两条中央页各一个页名，ADR-0097 撤掉整理页后只剩这一对座位。）
4. **存储域各一个**：回收站清册住 `nk6tnyvw2z_pixel_recycle_bin`，侧边栏布局住 `nk6tnyvw2z_pixel_plugin_list_layout` 的 `layout` 记录；改布局不碰回收站数据。
5. **仓根两份无扩展名描述符，只做投影**：`dsh-session-toolkit-recycle-bin` 与 `dsh-session-toolkit-plugin-list` 各写一行模块的自述（包名、显示名、装配点、存储域）。它们不是第二份事实源：显示名、装配点与存储域的真源仍是 `locale` 的 `meta`、两个功能模块文件与两个 storage 域常量，`tests/module-descriptors.test.ts` 逐字段把描述符钉回真源，漂移即红。两个文件不进 `files`，不随包发布。

## 边界

- 两个模块共用同一个宿主条目与同一张路由前缀 `/api/dsh-session-toolkit-api`：拆的是模块与存储，不是安装单位。
- 两模块互不 import，也不共享任何功能状态（清册、布局、选择面、撤销条各归一侧）；共用的只有无特征语义的 UI 基础件（按钮与样式注入、指针模态标记）与宿主条目。
- 设置仍走宿主 storage 域与既有的 `/sidebar-prefs` 两段，不引 `localStorage` 镜像、不加保存按钮。
- 回收站页的标题行与齿轮只属于回收站页。

## 后果

- `src/index.ts` 变成两行装配；Node 半的依赖门把 `src/plugin-list.ts` / `src/recycle-bin.ts` 登记成「功能模块」层，只许组合根 import。
- 浏览器半新增插件列表整理目录（布局模型、落地与读写状态机，ADR-0097 后交互面在行内动作），旧侧栏管理目录与旧位置的整理卡撤掉；`src/client/settings/` 只剩设置内容本身，由回收站页挂载。
- 宿主插件详情页不再出现本插件的设置卡；README、`docs/ui-spec.md` §5、`docs/architecture.md` §3–§4 同批改成两个设置面。
- 仓根多出两份无扩展名描述符：给人看模块边界用；它们随仓库走、不随包走，改真源时测试会要求一起改。

## 被否掉的替代

- **两个独立插件包**：用户明确要同步禁用；两个包会让一次禁用变成两次，且共享的路由前缀与宿主条目也要复制一份。
- **设置继续住在插件详情页**：入口离功能太远，且详情页那张卡无法表达「两个功能各自独立」。
- **只留一个模块、靠内部开关分开**：存储键与失败面仍会互相牵连，一侧读失败会连带另一侧的入口表现。
- **改序 / 收起走自定义前缀或 `localStorage`**：绕开宿主 storage 域与既有段名，重启后不保证恢复，也破坏「一条事实一个家」。

锚点：`src/plugin-list.ts`（`createPluginListFeature`）；`src/recycle-bin.ts`（`createRecycleBinFeature`）；`src/client/plugin-list/install.ts`；`src/client/panel/trash-panel.tsx`；`src/ports/sidebar-prefs.ts`（`SIDEBAR_PREFS_DOMAIN_NAME`）；`src/trash/storage-manifest.ts`（`TRASH_DOMAIN_NAME`）；`dsh-session-toolkit-recycle-bin`；`dsh-session-toolkit-plugin-list`；`tests/module-descriptors.test.ts`；`tests/dependency-direction.test.ts`；`docs/ui-spec.md` §5；ADR-0043；ADR-0094。
