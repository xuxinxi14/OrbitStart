# OrbitStart

<p align="center">
  <img width="220" alt="OrbitStart Logo" src="https://github.com/user-attachments/assets/489ebaf1-20fa-4a70-8b8d-988bbfec3044" />
</p>

<div align="center">

**桌面太乱？那是因为桌面太好用了——所以我给你无限个独立桌面。**

面向 Windows 的本地优先多桌面与任务工作台：集 **Orbit Desktop 无限多桌面**、**macOS 风格 Orbit Dock**、**统一资源中心**、**一键工作区编排**、**桌面待办 & 性能监测 HUD** 与 **全主题实时联动** 于一体。

[![Version](https://img.shields.io/badge/version-1.0.0-2f81f7)](https://github.com/xuxinxi14/OrbitStart/releases/latest)
![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11-0078d4)
![Tauri](https://img.shields.io/badge/Tauri-2.x-24c8db)
![React](https://img.shields.io/badge/React-18-61dafb)
![License](https://img.shields.io/badge/license-MIT-green)

[下载 v1.0.0 正式版](https://github.com/xuxinxi14/OrbitStart/releases/latest) · [查看 v1.0.0 更新内容](#v100-更新内容) · [详细发行说明](docs/RELEASE_NOTES_1.0.0.md) · [本地开发](#本地开发)

</div>

---

## OrbitStart 是什么？

OrbitStart 是一款面向 **Windows 10 / 11** 的**完全本地离线、开源免费**的多桌面与资源工作台。

它不只是应用启动器，也不只是浏览器书签管理器——在 **1.0 正式版** 中，OrbitStart 同时解决了两个日常高频痛点：

1. **桌面越用越乱，却舍不得放弃桌面的顺手**：
   OrbitStart 内置 **Orbit Desktop 多桌面工作空间**，一口气给你多个彼此隔离的真实文件桌面（工作、学习、剪辑、科研、临时草稿……），每张桌面独立文件夹、独立图标布局、独立静态或 **Wallpaper Engine 动态壁纸**，还能保留 Windows 原生经典右键菜单（含所有第三方软件联动）、拖出文件到浏览器/微信上传、拖入桌面文件夹等原生交互。
2. **干同一件事要翻半天程序、文件夹和网页**：
   通过**统一资源中心**（支持扫描 C 盘与 Microsoft Store / MSIX 应用并自动过滤系统杂项）与**图形化工作区**，把应用、网页、文件、脚本和窗口布局编排成一套流程，一键拉起整个专注环境。

<img width="959" height="614" alt="OrbitStart 主界面" src="https://github.com/user-attachments/assets/3871c37a-e099-406a-b8f4-dcdcc9271b17" />

---

## 下载与安装

普通用户可直接从 GitHub Releases 下载 Windows 签名安装包，无需安装 Node.js 或 Rust。

### 安装步骤

1. 打开 [GitHub Releases 最新版页面](https://github.com/xuxinxi14/OrbitStart/releases/latest)。
2. 下载 Windows x64 安装包：

   ```text
   OrbitStart_1.0.0_x64-setup.exe
   ```

3. 运行安装程序按提示完成安装（旧版本用户可直接覆盖安装，所有数据完整保留）。

### 自动更新

OrbitStart 已接入 Tauri 签名自动更新机制（基于 `latest.json` 与 `.sig` 签名校验）。安装正式版本后，可随时前往 **「设置 → 关于 → 检查更新」** 一键升级到最新版。

---

## v1.0.0 核心亮点

### 1. Orbit Desktop：无限个独立文件桌面

- **多套真实文件桌面**：自由新建空白桌面或挂载已有本地文件夹，每张桌面独立存放文件与坐标，互不干扰。
- **原生桌面图标无痕屏蔽**：启动 Orbit Desktop 时自动隐藏原生 Windows 桌面图标（隐藏/切回原生桌面或退出软件时自动恢复），并在 Wallpaper Engine 退出后自动接管壁纸，不穿帮、无静态残影。
- **每桌面独立静态 / 动态壁纸**：支持系统壁纸、本地图片、纯色背景以及 **Wallpaper Engine 动态壁纸**，不同桌面各绑各的壁纸，秒速切换。
- **桌面路径栏、快速迁移 & 整桌迁出 C 盘**：
  - 桌面左上角实时显示当前桌面真实目录，点击即可一键复制路径；
  - 内置**快速迁移窗口**，同屏展示 Windows 原桌面与所有虚拟桌面，支持拖拽与框选批量搬运文件；
  - 支持**整桌位置迁移**，一键将桌面目录迁出 C 盘至 D/E 盘，文件、图标坐标、壁纸与 Dock 配置无损带走。

### 2. 原生 Windows 桌面级操作完整还原

- **Windows 经典 Shell 右键菜单（全量还原第三方联动）**：直接调用 Win32 `IContextMenu / IContextMenu2 / IContextMenu3`，完整还原系统与本机全部第三方软件右键项（如 7-Zip、Notepad++、VS Code、夸克/百度/迅雷网盘、QQ 发送、Defender 扫描、终端、新建文档、属性等），并无缝融合 OrbitStart 多桌面、查看、排序与壁纸管理入口。
- **拖出到外部软件 / 浏览器网站快速上传**：直接从 Orbit Desktop 将文件拖向浏览器上传框、微信/QQ、资源管理器或系统任务栏悬停切窗，自动交接给 Windows OLE 原生拖放。
- **拖入桌面文件夹与肌肉记忆快捷键**：
  - 单选/多选拖到桌面任意文件夹图标上，默认**移动**进该文件夹（拖动时按住 `Ctrl` 切换为**复制**），自动防自身套娃与同名覆盖；
  - 完整接入 Windows 系统文件剪贴板（`CF_HDROP`），`Ctrl+X / C / V` 与资源管理器双向互通；
  - 支持 `Shift+点击` 连选、方向键 `↑ ↓ ← →` 空间导航、键入首字母快选、`F2` 内联重命名、`Enter` 打开、`Alt+Enter` 原生属性弹窗与 `Ctrl+Z` 轻量撤销。

### 3. macOS 风格常用栏（Orbit Dock）

- 支持**全局共享**或**每桌面独立配置**，支持上下左右四向停靠、图标大小与悬停放大倍率调节。
- 支持固定「此电脑」「回收站」、最右端一键展开资源中心卡片抽屉、两项叠放自动建文件夹。
- 支持直接从**资源中心**拖拽、右键或一键固定应用、网页与文件到 Orbit Dock。

### 4. 桌面待办清单 & CPU / 内存 / GPU 监测 HUD

- **桌面待办清单小组件**：支持快速敲回车添加、优先级、置顶、截止日期、标签、子任务与搜索过滤，与主窗口任务清单实时双向同步，支持透明度/字号/配色调节与一键隐藏。
- **性能监测 HUD**：实时监测 CPU、内存与 GPU 占用率，支持逐项开关、字号、布局、文字不透明度与背景透明度调节；背景调至 `0%` 时切换为无边框纯字浮层，极简贴合壁纸。

### 5. 全主题实时联动

内置基础深浅色、Atelier 纸感系列，以及 **Local Galaxy（深空星河）**、**Zentou Wireframe（手绘草图）**、**People's Platform（新粗野主义）**、**Creative Mode（复古海报）**、**Aurora Focus** 等多套主题。

切换主题时不仅主窗口变色，桌面上的 **Orbit Dock、待办清单、性能监测 HUD、路径栏与悬浮球菜单** 全部实时跟随换装，同时完整保留你自定义的透明度。

<p align="center">
  <img width="712" alt="OrbitStart Local Galaxy 主题" src="https://github.com/user-attachments/assets/c1b1466c-b30e-4464-a105-94b0bf63300c" />
</p>

<p align="center">
  <img width="900" alt="OrbitStart Theme Studio" src="https://github.com/user-attachments/assets/e0eeb14e-0080-4fbf-92b2-4927b943cc23" />
</p>

### 6. 原生应用扫描升级（C 盘 & 微软商店全覆盖）

- 通过 Win32 COM 原生枚举 `shell:AppsFolder`，支持直接装在 C 盘以及 ChatGPT 等 **Microsoft Store / MSIX** 应用的自动发现、原生启动与高清图标提取，并补充公共桌面 / OneDrive 桌面与注册表 `App Paths` 扫描。
- 支持 Chrome / Edge 书签批量扫描与拖拽导入；内置**智能默认过滤**，自动识别并默认隐藏“获取帮助、反馈中心、放大镜、讲述人”等纯系统内置杂项。

<p align="center">
  <img width="420" alt="OrbitStart 导入预览" src="https://github.com/user-attachments/assets/ead9c276-3c63-4275-8fda-4524d3928bdf" />
</p>

---

## 更多核心能力

### 统一资源管理、搜索与层级子目录

| 类型 | 示例 |
| --- | --- |
| 应用 | VS Code、Photoshop、Premiere Pro、微信、ChatGPT（MSIX） |
| 文件 | 表格、课件、论文、项目文档 |
| 文件夹 | 项目目录、素材库、实验数据目录 |
| 网站 | GitHub、PubMed、课程平台、在线工具 |
| 脚本 | PowerShell、BAT 等本地自动化脚本 |
| 动作链 | 按顺序执行多个启动步骤 |

- 支持**多层子目录**、拖拽归类、分组/子目录独立快捷键、批量管理、收藏与最近使用统计。
- 统一搜索覆盖名称、路径、网址、别名、标签、分组、子目录与插件结果，支持拼音首字母与匹配权重排序。

<p align="center">
  <img width="493" alt="OrbitStart 搜索与快速启动" src="https://github.com/user-attachments/assets/c43d33ef-4615-45a0-9c67-3749f5720a52" />
</p>

### 图形化工作区编排与窗口布局捕获

一个工作区可以把完成某项任务所需的全部应用、网页、文件夹、脚本和等待步骤编排成一套流程，点一下全部自动拉起并尝试恢复窗口位置与大小。

- 支持图形视图 / 卡片视图 / 列表视图、节点依赖、并行分支、自动布局、缩放平移、节点复制粘贴。
- 支持等待延时、等待进程、等待端口、等待文件与等待网址可访问。
- 支持捕获当前运行窗口的位置、尺寸、最大化与置顶状态。

<img width="957" height="612" alt="OrbitStart 图形化工作区编辑器" src="https://github.com/user-attachments/assets/d257a01b-292d-4279-8802-4878764c2031" />

### 全局快捷键 & 桌面悬浮球

- 默认全局唤醒快捷键为 `Ctrl + Alt + Space`（可在设置中修改），同时支持为分组、子目录、工作区及桌面切换配置独立热键。
- 独立悬浮球支持吸附屏幕边缘、自动半透明/自动隐藏、多显示器适配，并在 Orbit Desktop 模式下提供一键切换桌面、快速迁移与小组件开关菜单。

### Trip 资源笔记 & Obsidian 集成

- **Trip**：为任意资源附加短笔记、启动命令、当前进度或参考资料，支持固定与跨资源检索。
- **Obsidian 集成**：索引本地 Obsidian Vault 的 Markdown 笔记与复选框任务，支持双向写回任务勾选状态、独立置顶 Todo 窗口以及 `obsidian://` 协议直达原文。

<img width="962" height="613" alt="OrbitStart Obsidian 集成" src="https://github.com/user-attachments/assets/c0c85799-7990-4fd1-96a1-eb9126d3d13e" />

### Manifest 驱动插件系统

插件通过 `plugin.json` 声明命令、搜索 Provider、主题、自定义视图及权限，运行在独立 Worker 运行时并记录本地事件日志。内置示例插件包括 `hello-command`、`tips-search`、`obsidian-search` 与 `workspaces`。

---

## 数据安全与隐私

OrbitStart 坚持**完全本地离线优先**，不收集遥测数据，无强制账号登录。

- **主数据目录**：`%APPDATA%\OrbitStart\`
  - `orbit.db`：资源中心、工作区、任务、分组与偏好配置 SQLite 数据库
  - `file_desktops.db`：Orbit Desktop 多桌面独立 SQLite 数据库（与主库隔离，首次正式版打开时通过 SQLite Backup API 自动备份）
  - `plugins\` / `themes\` / `backups\`：本地插件、主题与 JSON 备份目录
- **文件安全机制**：桌面删除默认进入 Windows 回收站；永久删除受一次性确认令牌与身份核验保护；文件传输与文件夹迁移采用原子保护与同名保留机制。

---

## v1.0.0 更新内容

完整发行说明请见 [docs/RELEASE_NOTES_1.0.0.md](docs/RELEASE_NOTES_1.0.0.md)。主要更新摘要：

1. **Orbit Desktop 多桌面工作空间正式落地**：独立文件桌面、每桌独立静态/Wallpaper Engine 动态壁纸、原生桌面图标无痕屏蔽、左上角路径栏一键复制、跨桌面框选快速迁移窗口与整桌目录迁出 C 盘。
2. **原生 Windows 桌面交互还原**：Win32 `IContextMenu/2/3` 经典原生右键菜单（完整保留所有第三方软件联动项）、拖出到浏览器/外部应用上传、拖入桌面文件夹（移动/按 Ctrl 复制）、原生文件剪贴板 `CF_HDROP` 与全套桌面快捷键（`Shift+点击`、方向键、首字母快选、`Alt+Enter`、`Ctrl+Z` 撤销）。
3. **macOS 风格 Orbit Dock**：全局或分桌独立配置、四向停靠、悬停放大、叠放建文件夹、从资源中心一键/拖拽固定。
4. **桌面待办清单 & CPU/内存/GPU 监测 HUD**：支持双向同步、0% 纯字贴合壁纸与丰富自定义。
5. **全主题实时联动 & 对比度修复**：Orbit Desktop 全部组件实时跟随主题切换，修复 People's Platform 对比度与浅色主题悬停异常。
6. **原生应用扫描升级**：通过 `shell:AppsFolder` 覆盖 C 盘与 Microsoft Store / MSIX 应用（如 ChatGPT），并默认智能过滤系统杂项。
7. **前端渲染与交互性能全面优化**：修复滑块拖动卡顿，通过全套版本一致性、插件安全契约、性能测试与 83 项 Rust 单元测试。

---

## 技术架构

| 模块 | 技术栈 |
| --- | --- |
| 桌面框架 | Tauri 2 (Rust) |
| 前端 | React 18 + TypeScript + Vite |
| 本地存储 | SQLite (`rusqlite`, WAL + Backup API) |
| Windows 原生桥接 | `windows` 0.61 (Win32 Shell / COM / OLE / PDH / DWM) |
| 拖拽排序 | `@dnd-kit` + 原生 Win32 OLE `DoDragDrop` |
| 图标与动效 | Lucide React + Motion + 原生 Shell 图标提取 |
| 自动更新 | Tauri Updater (`minisign` 签名校验) |
| 测试 | Rust `cargo test` + Playwright E2E + Custom Harness |
| 安装包 | NSIS & MSI |

### 项目结构

```text
OrbitStart/
├── src/                                  React 前端
│   ├── components/                       工作区、任务、悬浮球与通用组件
│   ├── features/
│   │   ├── catalog/                      资源中心与导入预览
│   │   ├── file-desktop-d0/              Orbit Desktop 桌面视图、Dock、待办、HUD 与右键菜单
│   │   ├── orbit-desktop/                Orbit Desktop 控制面板与壁纸工作室
│   │   └── shelf/                        右侧工作台
│   ├── plugin/                           插件宿主与 Worker 运行时
│   └── theme/                            主题 Token 与样式表
├── src-tauri/                            Rust / Tauri 后端
│   └── src/
│       ├── main.rs                       主命令、数据库、托盘与主题广播
│       ├── windows_apps.rs               shell:AppsFolder 原生 C 盘与商店应用枚举
│       ├── shell_icon.rs                 高清 Win32 / Shell 图标提取
│       └── file_desktop/                 多桌面引擎（store / fs_ops / host / drag_drop / shell_menu / wallpaper / sys_monitor）
├── plugins/                              内置插件与示例插件
├── docs/                                 架构文档与各版本发行说明
├── tests/                                E2E 与自动化测试
└── tools/                                版本校验、签名清单与构建脚本
```

---

## 本地开发

### 环境要求

- Windows 10 / 11
- Node.js 22+ & npm
- Rust (stable) & Visual Studio C++ Build Tools
- Microsoft Edge WebView2

### 常用命令

```bash
# 克隆与安装依赖
git clone https://github.com/xuxinxi14/OrbitStart.git
cd OrbitStart
npm install

# 启动 Tauri 桌面开发模式
npm run tauri:dev

# 仅构建前端（含 TypeScript 检查）
npm run build

# 快速编译 Release 单文件 (src-tauri/target/release/orbitstart.exe)
npm run build:release-exe

# 编译 Windows 安装包 (NSIS / MSI)
npm run tauri:build -- -- --bin orbitstart

# 运行校验与测试
npm run version:check -- --expect-version 1.0.0
npm run test:plugin-security
npm run test:performance
cargo test --manifest-path src-tauri/Cargo.toml --bin orbitstart
```

---

## 参与贡献

欢迎通过以下方式参与 OrbitStart：

- 提交 Bug 报告或功能建议（[GitHub Issues](https://github.com/xuxinxi14/OrbitStart/issues)）
- 贡献新主题或插件（参考 [docs/THEME_DEVELOPMENT.md](docs/THEME_DEVELOPMENT.md) 与 [docs/PLUGIN_DEVELOPMENT.md](docs/PLUGIN_DEVELOPMENT.md)）
- 提交 Pull Request 或点亮 Star ⭐ 支持独立开发

---

## License

OrbitStart 基于 [MIT License](LICENSE) 开源发布。

<div align="center">

**OrbitStart v1.0.0** · Local-first Multi-Desktop & Resource Workspace for Windows

[Releases](https://github.com/xuxinxi14/OrbitStart/releases/latest) · [Issues](https://github.com/xuxinxi14/OrbitStart/issues) · [Source Code](https://github.com/xuxinxi14/OrbitStart)

</div>
