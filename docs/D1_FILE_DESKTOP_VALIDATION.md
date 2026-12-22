# OrbitStart D1 文件桌面与每桌面独立壁纸验收报告

- **日期**：2026-12-21
- **环境**：Windows 11 26H2（`CurrentBuild 26300.9974`，主屏 `2560×1440`，工作区 `2560×1392`）
- **原始证据**：
  - [d1-autotest.json](file:///E:/OrbitStart/output/d1-autotest/d1-autotest.json)
  - [d0-autotest.json](file:///E:/OrbitStart/output/d0-lab/d0-autotest.json)
- **影响边界**：主程序 `orbitstart.db`（v12）、`src/App.tsx` 与 Studio 0.9.4 现有界面零改动；D1 使用独立 SQLite 数据库 `file_desktops.db`（WAL + 外键）及独立 WebView2 数据目录 `file-desktop-webview/`，与正在运行的 release 版完全隔离。

## 1　核心交付

### 1.1　每桌面独立壁纸（按用户要求优先完成）
- 每张桌面在 `file_desktops.wallpaper_json` 中独立保存 `DesktopWallpaperConfig`：
  - `system`：跟随当前 Windows 静态壁纸（读取 `IDesktopWallpaper`）
  - `local_image`：独立本地图片（通过原生文件选择器选取，支持填充 / 适应 / 拉伸 / 居中 / 平铺）
  - `wallpaper_engine`：独立 Wallpaper Engine 作品（记录 `project.json`、标题、类型、创意工坊 ID 与预览图回退路径）
  - `solid`：独立纯色背景（预设色板 + 任意取色器）
- **自动联动与防竞态**：切换桌面、修改壁纸、隐藏或恢复显示时统一经过 `sync_active_desktop_wallpaper_async`（带 `wallpaper_switch_gen` 版本号丢弃过期异步加载）：
  - 切到动态壁纸桌面：仅在当前桌面可见时挂载/复用 `OrbitStartD0Wallpaper` 命名播放窗，置入文件层下方、系统 `Progman` 上方；
  - 切离动态壁纸桌面：先将桌面恢复为不透明背景并解除 HWND 关联，再定向 `closeWallpaper -location OrbitStartD0Wallpaper`（绝不退出用户 `wallpaper32.exe` 主进程）；
  - 静态图片与回退预览图通过 `d0_get_wallpaper_image` 按 `imageKey` 按需加载并缓存，不再在每次状态广播里重复传输 MB 级 Base64。

### 1.2　D1 文件桌面核心能力
- **SQLite 事务存储（[store.rs](file:///E:/OrbitStart/src-tauri/src/file_desktop/store.rs)）**：三张表 `file_desktops`、`file_desktop_items`、`file_desktop_prefs`，支持 `StoreMode::D0Lab`（兼容旧 JSON 自动导入）、`StoreMode::D1Production`（默认桌面根目录 `Documents\OrbitStart Desktops` 或便携版 `<data_dir>\OrbitStart Desktops`，严禁挂载真实 `%USERPROFILE%\Desktop` / 磁盘根目录 / 系统及安装目录）和 `StoreMode::CustomDir`。
- **底层原生文件操作（[fs_ops.rs](file:///E:/OrbitStart/src-tauri/src/file_desktop/fs_ops.rs)）**：
  - NTFS 文件身份追踪：`GetFileInformationByHandle` 记录 `(volume_serial, file_index)`，外部改名重扫自动迁移原坐标；
  - Windows 回收站删除：`IFileOperation` + `FOFX_RECYCLEONDELETE | FOF_ALLOWUNDO | FOFX_ADDUNDORECORD`，无法回收时返回二次确认列表，绝不静默硬删；
  - 可取消分块批量复制/移动（256 KiB 分块 + `.orbitpart` 临时文件 + 取消清理 + 重试未完成列表）与重名冲突策略（询问 / 保留两份 / 跳过 / 覆盖）；
  - 安全校验（拒绝非法文件名、保留设备名、真实 Windows 桌面目录）、`GetDiskFreeSpaceExW` 剩余空间读取、剪贴板复制路径、最近下载只读扫描（排除 `.crdownload` / `.part` / `.tmp` / `.opdownload`）。
- **模块化前端（[src/features/file-desktop-d0/](file:///E:/OrbitStart/src/features/file-desktop-d0)）**：
  - [types.ts](file:///E:/OrbitStart/src/features/file-desktop-d0/types.ts)：统一类型、常量与网格工具；
  - [DesktopView.tsx](file:///E:/OrbitStart/src/features/file-desktop-d0/DesktopView.tsx)：独立壁纸渲染、动态 HUD、`F2` 行内重命名、`Delete` 进回收站、`Ctrl+C/V` 跨桌面复制粘贴、`Ctrl+A` 全选、`F5` 刷新、`Ctrl+滚轮` 4 档图标大小、离线目录横幅、重名冲突弹窗、不可回收二次确认弹窗、传输进度条与取消、最近下载导入弹窗；
  - [ControlView.tsx](file:///E:/OrbitStart/src/features/file-desktop-d0/ControlView.tsx)：多桌面管理（新建 / 从已有文件夹打开 / 改名 / 归档与恢复 / 解除关联 / 修改默认根目录）+ 每桌面独立壁纸中心（支持给任意非当前桌面预先绑定壁纸）+ 外观与层级诊断；
  - [QuickPickView.tsx](file:///E:/OrbitStart/src/features/file-desktop-d0/QuickPickView.tsx)：快取搜索、最近放入排序、桌面切换与拖出自动收起。

## 2　验证结果汇总

### 2.1　编译与单元测试
- `npm run build`：PASS（TypeScript 零错误，Vite 5.52s 打包出 `dist/file-desktop-d0.html`）
- `cargo test --manifest-path src-tauri/Cargo.toml file_desktop -- --nocapture`：**23 passed, 0 failed**（0.91s），覆盖 NTFS File-ID、分块复制中途取消与 `.orbitpart` 清理、`IFileOperation` 回收站删除、非法名与真实桌面拦截、20 文件落位重启持久化、离线目录保护、桌面生命周期与非破坏解除关联、多桌面独立壁纸持久化、三种冲突策略等
- `cargo check --manifest-path src-tauri/Cargo.toml --features studio`：PASS（零警告）
- `cargo build --manifest-path src-tauri/Cargo.toml --bin orbitstart --features custom-protocol`：PASS（零警告）

### 2.2　实机自动化验收（`--file-desktop --d1-autotest`）
运行 `powershell -ExecutionPolicy Bypass -File E:\OrbitStart\tools\run-file-desktop.ps1 -SkipBuild -AutoTest`，退出码 `0`：

| 验收项 | 实测结果 | 状态 |
|---|---|---|
| 20 混合文件任意摆放与重启落位 | `count = 20`，`allCoordinatesMatch = true` | PASS |
| 复制、重名检测与三种冲突策略 | `conflictDetected = true`；`skipStatus = "skipped"`；`keepBothDestName = "dup (1).txt"`；`overwriteStatus = "done"`（内容为 `NEW-V2`） | PASS |
| 批量复制中途取消与临时文件清理 | `cancelStatus = "cancelled"`，`leftoverPartFile = false` | PASS |
| 外部改名追踪（NTFS File-ID） | `item_00.txt -> item_00_renamed_ext.txt`，原坐标完整保留 | PASS |
| 重复挂载去重与离线目录保护 | `duplicateMountReused = true`；`offlineDetected = true`；`savedCountPreserved = 1`；`repluggedOnline = true` | PASS |
| 回收站删除 | `recycled = ["recycle_check.txt"]`，`failed = []`，`sourceGone = true` | PASS |
| 桌面生命周期（非破坏） | `displayNameUpdated = true`，`folderPathUnchanged = true`，`archivedCount = 1`，`unlinkPreservedRealFiles = true` | PASS |
| 退出后直接访问目录 | `directExplorerAccessAfterExit = true` | PASS |
| 每桌面独立壁纸（系统 ↔ 本地图片） | `sysDesktopSource = "system"`，`localDesktopSource = "local_image"`，`localImageLoaded = true` | PASS |
| 每桌面独立壁纸（Wallpaper Engine） | 绑定场景作品 `Arknights Lappland & Texas`：切入时 `weActiveOnDesk = true`、`namedWindowCountOnWe = 1`、4 层 Z-Order **`ref 68 < desktop 683 < we 687 < Progman 688`**；切离到静态桌面后 `namedWindowCountAfterLeave = 0`；切回后自动恢复播放（`namedWindowCountOnReturn = 1`）；最终切回系统壁纸后 `residualWindowCountFinal = 0`，且主引擎 PID `10332` 未受影响 | PASS |

### 2.3　D0 回归验收（`--d0-lab --d0-autotest`）
- 退出码 `0`：`BottomLayer -> ShellOwned -> BottomLayer` 异步重建耗时 `126 ms`，`desktopHwndChanged = true`，`uiResponsiveAfterRecreate = true`，`referenceZ 65 < desktopZ 685 < shellHostZ 686`，`TaskbarCreated` 捕获成功，`CF_HDROP` 回读 3 个真实文件路径正常。

## 3　日常启动与操作说明
- 启动 D1 文件桌面：
  ```powershell
  npm run d1:desktop
  ```
  或直接运行：
  ```powershell
  powershell -ExecutionPolicy Bypass -File E:\OrbitStart\tools\run-file-desktop.ps1
  ```
- 保留原 D0 实验入口：`npm run d0:lab`
- 常用快捷键（受系统占用情况影响，管理面板会显示冲突状态）：
  - `Ctrl+Alt+1~5`：切换到桌面 1~5
  - `Ctrl+Alt+N`：新建空白桌面并切换
  - `Ctrl+Alt+Q`：打开/关闭快取面板
  - `Ctrl+Alt+D`：临时置前 / 恢复桌面
  - `Ctrl+Alt+0`：返回 Windows 原桌面（若被其他软件占用，可从托盘或顶部「回原桌面」按钮操作）
  - 桌面内：`F2` 重命名、`Delete` 移到回收站、`Ctrl+C/V` 跨桌面复制粘贴、`Ctrl+A` 全选、`F5` 刷新、`Ctrl+滚轮` 调整图标大小

## 4　后续建议（D2 阶段）
- 如需从 OrbitStart 主界面侧栏直接打开/内嵌文件桌面入口，可在确认 D1 日常手感后再接入 `src/App.tsx` 并按需增加可自定义快捷键冲突重绑与浏览器下载扩展。
- Wallpaper Engine 关闭 `-playInWindow` 后的长驻私有内存波动已在 D0 记录，可在 D4 阶段做 100 次连续切换稳定性压测。
