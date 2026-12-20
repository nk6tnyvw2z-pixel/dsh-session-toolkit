# npm 包名为什么带 scope，而运行时身份与数据键不变

Status: accepted

1.0.0 把 npm 包名去成无 scope 的 `dsh-session-toolkit`，但公共 npm 上该名字已被其他账号占用，无法发布；现在把 npm 包名改为 `@jamesguooo/dsh-session-toolkit`（1.1.0）。改为 scoped 只改分发身份：包名、`cordis.patch.yml` 的 `name`、模块描述符与清册里的包名跟随；Cordis 行 `id`、`name` 导出、`PLUGIN_ID` / `PLUGIN_KEY_PREFIX`、面板与槽位 id、API 前缀 `/dsh-session-toolkit-api`、locale 命名空间和存储域全部保持原值。

## 背景

- npm 公共命名空间不按插件来源隔离，无 scope 的 `dsh-session-toolkit` 已属于别的发布者；本包要发布必须换名，最自然的是回到带 owner scope 的包名。
- 运行时身份是用户已有配置、侧栏排序和本地数据的寻址键：`cordis.patch.yml` 的 `id` 仍按 ADR-0045 带插件前缀；面板 id（如 `dsh-session-toolkit.recycle-bin`）、设置卡 key、API 前缀、locale 命名空间与 `nk6tnyvw2z_pixel_*` 存储域都被 profile 和偏好引用。
- 宿主不要求插件的 `name` 导出等于 npm 包名：同作者已安装的 `@jamesguooo/dsh-raccoon-connect` 就是 scoped 包名、`name` 为稳定行 id `llm-raccoon`；客户端模块 loader id 才由构建从 `package.json` 读取并等于包名。

## 决定

1. **分发身份带 scope**：`package.json` 的 `name` 为 `@jamesguooo/dsh-session-toolkit`；`cordis.patch.yml` 的行 `name`、模块描述符的 `package`、`manager.json` 的 `name` / `npm` / `install`、README 的安装命令与徽章跟随。
2. **运行时身份稳定**：`src/index.ts` 的 `name`、`src/client/index.tsx` 的 `PLUGIN_ID` / `PLUGIN_KEY_PREFIX`、`src/shared/wire.ts` 的 API 前缀、`src/client/core/copy.ts` 的 locale 命名空间、槽位与面板 id、`data-dsh-session-toolkit*` 属性与存储域不改。
3. **客户端入口名跟包名**：`export const name = `${package.json name}/client``；客户端 bundle 的 `__ModuleLoader__.load` id 由 `tsdown.config.ts` 读取 `package.json` 生成（自然变成 scoped 全名）。
4. **自证门分开钉两件事**：`tests/skeleton.test.ts` 分别钉包名驱动的客户端入口与稳定的运行时 key；`cordis.patch.yml` 的 `id` 仍由 ADR-0045 的门钉住。

## 边界

- 不改存储域、不改 API 前缀、不改任何数据格式或布局模型字段。
- 1.0.0 用户升级时要把 profile 里安装的包名换成 scoped 包；因为面板 id 与存储域未改，侧栏顺序与回收站数据保留。
- 发布资产文件名按包名生成（`jamesguooo-dsh-session-toolkit-<版本>.tgz`）；稳定别名 `dsh-session-toolkit.tgz` 保留。

## 被否方案

- **继续用无 scope 的 `dsh-session-toolkit`**：npm 上已属他人，发布不可行。
- **把 `PLUGIN_ID`、API 前缀、locale 命名空间和存储域全部改成包名全写**：会切断既有 profile 的配置寻址与侧栏排序，并迫使做数据迁移；宿主不要求这种同一性。
- **改 profile 里旧配置的 key 做迁移**：profile 由宿主管理，旧包本身也无法发布；代价大于收益。

## 后果

- 文档门与 `tests/skeleton.test.ts` 不再断言 `plugin.name === manifest.name`；改为钉稳定的 Cordis 行 id 与客户端入口名跟包名。
- `docs/development.md` 的 Release 版本资产名改为 scoped 生成的 `jamesguooo-dsh-session-toolkit-<版本>.tgz`（稳定别名不变）。
- 升级注意写进 `CHANGELOG.md` 的 1.1.0 条目。

锚点：`package.json`；`cordis.patch.yml`；`manager.json`；`tests/skeleton.test.ts`；`src/client/index.tsx`；`src/client/core/plugin.ts`；`tsdown.config.ts`；`README.md`；`CHANGELOG.md`；ADR-0045（行 id 前缀）；ADR-0098（当前侧栏折叠与「更多」行为）
