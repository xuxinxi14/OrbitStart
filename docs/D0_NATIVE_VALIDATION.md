# OrbitStart D0 原生可行性验证报告

日期：2026-12-20 · 依据方案：[FILE_DESKTOPS.md](FILE_DESKTOPS.md) 第 6、7 节

本轮在不改动现有 Studio 0.9.4 主界面、常驻层（`desktop_layer.rs` / `displays.rs`）、SQLite 数据结构及用户数据目录的前提下，搭建并运行了完全隔离的 **D0 原生文件桌面验证环境（`--d0-lab`）**，完成了编译检查、Rust 单元测试与 Windows 实机自动化宿主验证。

- **回退检查点**：`E:\OrbitStart-Checkpoints\D0-Native-20261220\before\`（备份了 `package.json`、`vite.config.ts`、`src-tauri/Cargo.toml`、`src-tauri/src/main.rs`）
- **隔离数据目录**：`E:\OrbitStart\output\d0-lab\`（未读写 `%USERPROFILE%\Desktop` 或 `%APPDATA%\OrbitStart`）
- **自动化原始证据**：[d0-autotest.json](../output/d0-lab/d0-autotest.json)、[d0-events.jsonl](../output/d0-lab/d0-events.jsonl)
- **一键启动交互验证**：`npm run d0:lab`（或在 `E:\OrbitStart` 下运行 `powershell -ExecutionPolicy Bypass -File tools/run-d0-lab.ps1`）
- **一键重跑自动化测试**：`powershell -ExecutionPolicy Bypass -File tools/run-d0-lab.ps1 -AutoTest`

---

## 1. 实测环境与 Shell 层级快照

| 项目 | 实测值 |
|---|---|
| 操作系统 | `Windows 10 Home China 26H2 Build 26300.9974`（注：注册表 `ProductName` 仍沿用 Win10 字段，实际为 Windows 11 26H2 Build 26300.9974） |
| 主显示器 / 工作区 | `\\.\DISPLAY1`，物理范围 `(0, 0) - (2560, 1440)`，工作区 `(0, 0) - (2560, 1392)`（底部任务栏 48 px） |
| Shell 宿主层级 | `GetShellWindow() = 0x101C4`、`Progman = 0x101C4`（visible=true，矩形 `0,0-2560,1440`）→ 直接子窗 `SHELLDLL_DefView = 0x101D6` → `SysListView32 = 0x101DE` |
| `IDesktopWallpaper` | 成功读取主屏 `\\?\DISPLAY#IPS2700#5&2ee6f845&0&UID4352#{e6f07b5f-ee97-4a90-b076-33f57bf4eaa7}`，路径 `C:\Windows\web\wallpaper\Windows\img19.jpg`，方式 `fill`，背景色 `#000000`，Base64 体积 `1,844,767` bytes（约 1.76 MiB） |
| 现场干扰说明 | 自动化测试期间检测到本机已有 `OrbitStart Bubble`（`0x209CC`）进程运行；D0 使用独立 WebView2 目录与独立目录，互不读写 |

---

## 2. 编译与单元测试结果

| 检查项 | 命令 | 结果 |
|---|---|---|
| 前端类型检查与多入口打包 | `npm run build` | 通过，已产出 `dist/file-desktop-d0.html`（0.66 kB）及 `file-desktop-d0-*.js/css` |
| Rust `file_desktop` 单元测试 | `cargo test --manifest-path src-tauri/Cargo.toml file_desktop -- --nocapture` | **4 passed, 0 failed**（`normalize_shell_path_strips_verbatim_prefix`、`shell_hierarchy_probe_finds_desktop_host`、`desktop_wallpaper_probe_does_not_fail_critically`、`shell_data_object_exposes_valid_cf_hdrop_for_srt_png_mp4`） |
| Studio 0.9.4 feature 回归编译 | `cargo check --manifest-path src-tauri/Cargo.toml --features studio` | 通过 |
| D0 Debug 二进制构建 | `cargo build --manifest-path src-tauri/Cargo.toml --bin orbitstart --features custom-protocol` | 通过 |

---

## 3. 宿主模式实测对比（`BottomLayer` vs `ShellOwned` vs `TempOverlay`）

| 指标 | `BottomLayer`（独立底层 + `WM_WINDOWPOSCHANGING`） | `ShellOwned`（`GWLP_HWNDPARENT = Progman`） | `TempOverlay`（临时置前） |
|---|---|---|---|
| `WS_EX_TOOLWINDOW` / `WS_EX_APPWINDOW` | `true` / `false` | `true` / `false` | 仅应急使用，未纳入任务栏 |
| 激活前 Z-Order（值越小越靠前） | 参考窗 `z=58` · 文件桌面 `z=652` · `Progman z=653` | 参考窗 `z=54` · 文件桌面 `z=652` · `Progman z=653` | 按需置前 `HWND_TOP` |
| 尝试 `SetWindowPos(HWND_TOP)` + `set_focus()` 后 Z-Order | 参考窗 `z=58` · 文件桌面 **`z=652`** · `Progman z=653` | 参考窗 `z=58` · 文件桌面 **`z=650`** · `Progman z=653` | 预期覆盖普通窗 |
| 普通窗口是否保持在文件桌面之上 | **`true`**（前后均成立） | **`true`**（前后均成立） | — |
| 文件桌面是否保持在 `Progman` 之上 | **`true`** | **`true`** | — |
| 是否侵占任务栏工作区 | 否（`0,0-2560,1392` 精准贴合 `workAreaRect`） | 否（`0,0-2560,1392`） | 按工作区展开 |
| `Owner` | `null` | `0x101C4` (`Progman`) | `null` |
| `foregroundHwnd` 变化 | `set_focus()` 后短暂拿到键盘焦点 `0x1B1142`（便于未来 `F2`/`Delete`/`Ctrl+C/V`），视觉 Z 序仍压在底层 | 同上 | 主动前台 |

**阶段结论**：
- 在 Windows 11 26H2 Build 26300 上，`BottomLayer` 与 `ShellOwned` 都能做到：**普通应用窗口始终盖住文件桌面、文件桌面始终覆盖 `Progman/DefView` 原桌面图标、不进入任务栏/Alt+Tab、不侵占任务栏**。
- `BottomLayer` 更简洁且在激活测试后 Z 序零漂移（始终紧贴 `Progman` 上一层 `652` vs `653`），也避免在 Explorer 重启期间强依赖外部进程句柄；但 `ShellOwned` 在真实 **`Win+D` 显示桌面** 手势下的表现仍需人工实机对比，因此在 D0 控制台保留双模式实时切换供实测拍板。
- 关键架构发现：`IDesktopWallpaper` 单张 1080p/2K JPG 经 Base64 编码后约 `1.76 MiB`，D1 阶段应改为自定义本地资源协议或受限缓存，避免多屏/多桌面切换时走大 IPC 字符串。

---

## 4. 双向拖放、切换、隐藏恢复与快捷键实测

| 验证项 | 实测结果 | 备注 |
|---|---|---|
| 原生拖出 `CF_HDROP` 构造与回读 | **通过** | 使用 `SHParseDisplayName` + `ILFindLastID` + `SHCreateDataObject`（先剥离 `\\?\` 逐字前缀）为 `字幕样例.srt`、`封面样例.png`、`视频样例.mp4` 生成标准 Shell `IDataObject`，经 `GetData(CF_HDROP)` + `DragQueryFileW` 逐项回读完全一致 |
| 外部文件拖入（复制与重名防覆盖） | **通过** | 隔离临时文件首次写入 `orbitstart-d0-drop-src-5364.txt`，二次拖入自动重命名为 `orbitstart-d0-drop-src-5364 (1).txt`，无静默覆盖；测试后已清理 |
| 桌面切换与真实 Shell 图标加载 | **通过** | `desktop-a`（4 个文件，4 个真实 Shell 图标全部加载）→ `desktop-b`（3 个文件）→ 返回 `desktop-a`（4 个文件） |
| 隐藏与恢复（等价 `Ctrl+Alt+0`） | **通过** | 隐藏后 `isVisible = false`；恢复后 `isVisible = true` 且 `z=652`（普通窗 `56` > 文件桌面 `652` > `Progman 653`） |
| 模拟 `TaskbarCreated`（Explorer 重启通知） | **通过** | 未终止真实 `explorer.exe`；向 `d0-desktop` 投递 `TaskbarCreated` 后成功捕获 `explorer_restarted` 事件，窗口保持 `z=652`、`normalAboveDesktop = true`、`desktopAboveShell = true` |
| 全局快捷键注册 | **4 / 5 通过，1 冲突** | `Ctrl+Alt+1` ✓、`Ctrl+Alt+2` ✓、`Ctrl+Alt+D` ✓、`Ctrl+Alt+Q` ✓；**`Ctrl+Alt+0` 失败**：`HotKey already registered (id: 589829)`（本机已有程序占用了该组合，直接印证方案中“检测冲突、保留旧组合、提示替代键”与托盘逃生入口的必要性） |

---

## 5. 待人工交互复核项（启动 `npm run d0:lab` 完成）

以下涉及真实 OS 手势、外部软件 drop target 与真实进程重启，无法且不应由无人值守脚本代替：

1. **真实 `Win+D` 手势对比**：分别在 `BottomLayer` 与 `ShellOwned` 模式下按 `Win+D`，记录文件桌面是随普通窗一起最小化还是像原生桌面一样留驻（据此决定 D1 默认宿主模式）。
2. **真实 `Alt+Tab` 与任务栏**：确认 `Alt+Tab` 切换器与任务栏均不出现 `d0-desktop`。
3. **向外部软件实拖 `.srt` / `.png` / `.mp4`**：
   - 从文件桌面打开「直接拖出:开」（或拖越上方窗口边界），拖入资源管理器、微信/聊天软件、剪映/Premiere 时间线，核验文件接收、拖影与光标反馈。
   - 按 `Ctrl+Alt+Q` 打开快取面板，向外拖动字幕/图片，确认 `OrbitDropSource` 拖出面板边界后自动隐藏面板露出底部软件。
4. **从资源管理器反向拖入**：验证普通文件默认复制、目录/`.exe` 默认引用、`Shift` 移动、`Alt` 引用、虚线落点轮廓与同桌面内拖动不触发重复拷贝。
5. **真实重启 `explorer.exe`**：在任务管理器重启 Windows 资源管理器，确认 `d0-desktop` 能捕获真实 `TaskbarCreated` 并自愈位置、Owner（`ShellOwned` 下）与 Z-Order。
6. **冲突键位决策**：由于本机 `Ctrl+Alt+0` 已被占用，建议确认 D1 默认「返回 Windows 原桌面」候选键位（或支持自动回退备选键 + 托盘入口）。
7. **多屏与混合 DPI / 锁屏**：当前测试机为单屏 `2560×1440`，多屏与 DPI 热切换留待有副屏环境补充验证。

---

## 6. 首轮人工实测反馈与第二轮修复（2026-12-20）

### 6.1 用户实测记录（来自 [d0-events.jsonl](../output/d0-lab/d0-events.jsonl)）
- **双向拖放全部通过**：用户实测 `dragOutExplorer = pass`、`dragOutEditor = pass`（实测 `drag_out outcome=dropped effect=copy hr=0x00040100`）、`dragInFiles = pass`（实测 `drag_in copied=1`）。
- **`Win+D` 关键结论**：在 **独立底层桌面（`BottomLayer`）** 下 `Win+D` 正常切换；切换到 **挂载到系统桌面（`ShellOwned`，绑定 `Owner = Progman`）** 后 `Win+D` 失效，且仅把 `GWLP_HWNDPARENT` 清零无法在同一个 HWND 上恢复系统桌面层的 `Win+D` 状态。
- **`Alt+Tab` 与任务栏样式**：用户截图反馈底部任务栏与切换器体验；已进一步收紧 `d0-desktop` 样式（`WS_POPUP`、清除 `WS_CAPTION | WS_THICKFRAME | WS_MINIMIZEBOX | WS_MAXIMIZEBOX | WS_SYSMENU`、置位 `WS_EX_TOOLWINDOW` 并清除 `WS_EX_APPWINDOW`）。注：控制台窗口本身为普通窗口，出现在任务栏属正常。

### 6.2 本轮已落地的修复与增强
1. **脱离「挂载到系统桌面」自动重建干净窗口**：离开 `ShellOwned` 切回 `BottomLayer` / `TempOverlay` 时，先摘除旧窗口 subclass 并隐藏，再创建新标签 `d0-desktop-*` 的纯净 HWND（从未绑定 `GWLP_HWNDPARENT`），最后销毁旧窗口。权限文件 [d0-lab.json](../src-tauri/capabilities/d0-lab.json) 已扩展支持 `d0-desktop-*`。
2. **可配置自动隐藏 Windows 任务栏 + 顶部控制条**：新增 [taskbar_ctrl.rs](../src-tauri/src/file_desktop/taskbar_ctrl.rs) 复用 `--orbit-taskbar-guard` 守护进程协议（不改动 [taskbar.rs](../src-tauri/src/taskbar.rs)）。使用文件桌面时默认开启自动隐藏任务栏（`settings.json` 可随时关闭，隐藏桌面/退出程序时自动恢复，托盘与控制台均提供「立即恢复任务栏」按钮，且 `--d0-autotest` 期间严格不触碰真实任务栏）；同时监听 `WM_SETTINGCHANGE(SPI_SETWORKAREA)` 并延时同步工作区，消除底部露缝。顶部控制胶囊也支持开关「顶部控制条自动隐藏」。
3. **隐藏网格对齐 vs 自由摆放双模式**：在 [store.rs](../src-tauri/src/file_desktop/store.rs) 增加 `settings.json`（默认 `layoutMode: "grid"`）、最近空闲网格防重叠吸附（`snap_to_nearest_free_cell`）及一键「按网格整理」。隐藏网格模式下静态不画网格线，仅在拖动图标或外部文件悬停时显示虚线落点预览并防止重叠。
4. **全界面直白中文标签与说明**：控制台、HUD 与右键菜单将 `BottomLayer` / `ShellOwned` / `TempOverlay` 分别标为「独立底层桌面（推荐）」「挂载到系统桌面（实验）」「临时置前全屏（应急）」，并在宿主模式下方直接给出通俗对比说明。

### 6.3 第二轮编译、单测与自动化复测
- `npm run build`：通过
- `cargo test --manifest-path src-tauri/Cargo.toml file_desktop -- --nocapture`：**6 passed, 0 failed**（新增 `grid_snap_avoids_overlapping_cells`、`settings_roundtrip_and_default_values`）
- `cargo check --manifest-path src-tauri/Cargo.toml --features studio`：通过（零警告）
- `cargo build --manifest-path src-tauri/Cargo.toml --bin orbitstart --features custom-protocol`：通过（零警告）
- `tools/run-d0-lab.ps1 -SkipBuild -AutoTest`：退出码 `0`
  - `bottomLayerAfterRecreate.desktopHwndChanged = true`：`0x4710CE`（`d0-desktop`）→ **`0x160FDE`**（`d0-desktop-1`），`ownerHwnd = null`、`desktopZ = 670`、`shellHostZ = 671`、`referenceZ = 60`、`normalAboveDesktop = true`、`desktopAboveShell = true`、`isToolWindow = true`、`hasAppWindow = false`
  - `taskbarStatusDuringAutotest = { state: "idle", autoHideActive: false, error: null }`（未误触真实任务栏）
  - 重建后的新窗口上 `TaskbarCreated` 捕获与恢复、隐藏/恢复、`CF_HDROP` 三文件回读与外部文件复制/重名保护全部通过
  - 注：`desktop-a` 当前共 5 个文件（含用户首轮人工拖入的 1 个真实文件），5 个 Shell 图标均加载成功
  - 待用户运行 `npm run d0:lab` 后再复核：切回「独立底层桌面」后 `Win+D` 恢复、任务栏自动隐藏/恢复体验、隐藏网格拖拽预览与「自由摆放」切换。

---

## 7. 第三轮修复：异步重建消除卡死 & 新增 4 档图标大小（2026-12-21）

### 7.1 卡死根因（来自用户现场日志 [d0-events.jsonl](../output/d0-lab/d0-events.jsonl)）
- 上一轮 `d0_set_host_mode` 为同步 Tauri 命令，在主 UI 线程（WebView2 IPC 回调栈）内先隐藏了旧桌面，又同步调用 `WebviewWindowBuilder::build()`，触发 WebView2 初始化重入死锁，导致控制台无响应、旧桌面消失且 `desktop_recreated` 从未落盘。

### 7.2 本轮改动
1. **彻底消除 UI 线程建窗死锁**：
   - [host.rs](../src-tauri/src/file_desktop/host.rs)：将 `thread_local! static HOOKS` 改为 `OnceLock<Mutex<HashMap<isize, HookEntry>>>`，短锁读写，绝不持锁回调。
   - [lab.rs](../src-tauri/src/file_desktop/lab.rs)：新增 `run_on_ui_async` 与 `mode_switching` 防重入守卫；`d0_set_host_mode` 与 `d0_toggle_quickpick` 均改为 `async fn`，建窗与旧窗 `destroy()` 放在 `spawn_blocking` 后台线程执行，且仅在新窗口 `host::install` 成功后才卸载并隐藏旧窗口；热键与托盘中的建窗操作同步改为异步派发。
2. **新增 4 档图标大小设置（`小 / 中 / 大 / 超大`）**：
   - [store.rs](../src-tauri/src/file_desktop/store.rs)：增加 `IconSize`（默认 `medium`），各档联动网格格距（`88×88` / `108×112` / `128×132` / `148×154`）；在隐藏网格模式下改图标大小会自动对两张测试桌面执行无重叠重排。同时新增基于 `IShellItemImageFactory::GetImage(96×96)` 的高清图标/缩略图读取（失败自动回退 `shell_icon::load`）。
   - [main.tsx](../src/features/file-desktop-d0/main.tsx) / [d0.css](../src/features/file-desktop-d0/d0.css)：图标卡片、图片框、字号、框选与网格虚线预览统一绑定 CSS 变量；控制台、右键菜单与快取面板同步适配，并支持在桌面按住 **`Ctrl + 滚轮`** 逐档缩放；切换宿主模式期间禁用对应按钮防止连点。

### 7.3 第三轮编译、单测与自动化复测
- `npm run build`：通过
- `cargo test --manifest-path src-tauri/Cargo.toml file_desktop -- --nocapture`：**7 passed, 0 failed**（含新增 `high_res_icon_loader_returns_valid_png_data_url` 及更新后的 `settings_roundtrip_and_default_values`）
- `cargo check --manifest-path src-tauri/Cargo.toml --features studio`：通过（零警告）
- `cargo build --manifest-path src-tauri/Cargo.toml --bin orbitstart --features custom-protocol`：通过（零警告）
- `tools/run-d0-lab.ps1 -SkipBuild -AutoTest`：退出码 `0`
  - 真实异步重建路径 `BottomLayer -> ShellOwned -> BottomLayer`：**耗时 `178 ms`**，`desktopHwndChanged = true`（`0x1011AA` → **`0x11102A`**，标签 `d0-desktop-1`），**`uiResponsiveAfterRecreate = true`**，`ownerHwnd = null`、`desktopZ = 677`、`shellHostZ = 678`、`referenceZ = 61`、`normalAboveDesktop = true`、`desktopAboveShell = true`、`isToolWindow = true`、`hasAppWindow = false`
  - `iconSizeSwitchCheck`：`{ original: "medium", largeOk: true, xlargeOk: true, restoredOk: true }`
  - `taskbarStatusDuringAutotest`：`{ state: "idle", autoHideActive: false, error: null }`（未触碰真实任务栏）
  - `desktopAIconsLoaded = 5`、`cfHdropReadback.ok = true`、`dropInCopyAndDuplicate` 与模拟 `TaskbarCreated` 均通过。
