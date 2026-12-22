# OrbitStart D0 Wallpaper Engine 验证报告

日期：2026-12-21 · 依据方案：[FILE_DESKTOPS.md](FILE_DESKTOPS.md) 第 6.1、7 节

本轮在不改动现有 Studio 0.9.4 主程序、`Cargo.toml` 及 [wallpaper_engine.rs](../src-tauri/src/wallpaper_engine.rs) 的前提下，在隔离的 D0 验证环境（`--d0-lab` / `--d0-we-autotest`）中完成了 **Wallpaper Engine（App ID 431960）** 的四项能力边界梳理、真实 Steam 库扫描、真实视频/场景作品 `-playInWindow` 4 层嵌入实测、内存快照与退出无残留验证。

- **自动化原始证据**：[d0-we-autotest.json](../output/d0-lab/d0-we-autotest.json)
- **原生 D0 回归证据**：[d0-autotest.json](../output/d0-lab/d0-autotest.json)
- **一键重跑 Wallpaper Engine 自动化测试**：`powershell -ExecutionPolicy Bypass -File tools/run-d0-lab.ps1 -WeAutoTest`
- **一键打开交互控制台**：`npm run d0:lab`

---

## 1. 环境与 Steam 库实测结果

| 项目 | 实测值 |
|---|---|
| 操作系统 | `Windows 10 Home China 26H2 Build 26300.9974`（Windows 11 26H2） |
| 运行中引擎 | `C:\Program Files (x86)\Steam\steamapps\common\wallpaper_engine\wallpaper32.exe`（PID **`10332`**，全程存活未被误杀） |
| Steam 根目录 | `c:\program files (x86)\steam`（从注册表 `HKCU\Software\Valve\Steam` 探测） |
| Steam 库（含离线盘） | `C:\Program Files (x86)\Steam`（在线，20 个工坊项 / ACF 记录 20 项）、`D:\SteamLibrary`（在线，0）、`E:\SteamLibrary`（在线，0）、`F:\SteamLibrary`（**离线，优雅跳过**）、`G:\SteamLibrary`（**离线，优雅跳过**） |
| 本机壁纸库总数 | **39 项**（`scene: 32`、`video: 2`、`web: 2`、`unknown: 3`；含 `workshop/content/431960` 与 `defaultprojects`） |
| `getWallpaper` 探测 | `exitCode = 0`，**`stdout = ""`**（确认 GUI 子系统管道重定向限制）；已通过只读解析 `config.json` 的 `selectedwallpapers` 成功拿到 `Monitor0`/`Monitor1` 共 10 条配置记录 |
| 创意工坊链接解析 | 已下载 `3030685386` 直接命中本机 `project.json`；未下载 `9999999999` 正确识别为未下载并支持打开工坊页 + 低频监听就绪 |

---

## 2. 四项 Steam 与壁纸库能力边界

| 能力 | 实现与验证状态 | 说明 |
|---|---|---|
| 1. Steam 身份验证（OpenID） | 已接入环回流程（待人工浏览器点击复核） | [we_library.rs](../src-tauri/src/file_desktop/we_library.rs) 绑定 `127.0.0.1:0`，打开官方 `steamcommunity.com/openid/login` 并用 `curl.exe` 调用 `check_authentication` 核验 `is_valid:true`。绝不收集密码、验证码、API Key 或读取客户端凭据 |
| 2. 订阅读取边界 | **受限，不冒充已同步** | Steam OpenID 仅返回身份（SteamID），不提供私有订阅列表；本机 `appworkshop_431960.acf` 的 20 项只代表本机缓存，已在界面明确标注 |
| 3. 应用内下载边界 | **未开放直连，采用工坊页接续** | 应用内直连下载需要独立授权途径实测；当前支持粘贴链接/ID → 未下载则打开 Steam 创意工坊页面 → 低频轮询本机目录就绪后自动接续 |
| 4. 本机库与播放控制 | **实机通过** | 支持多盘扫描（含离线盘）、缩略图有界读取（≤1.5 MiB）、默认禁止执行 `application` 类型、`web` 类型标注需交互测试 |

---

## 3. 真实视频 & 场景壁纸 4 层嵌入实测

播放窗口统一命名为 **`OrbitStartD0Wallpaper`**，命令行使用官方 `-control openWallpaper -file "<project.json>" -playInWindow OrbitStartD0Wallpaper -width 2560 -height 1392 -x 0 -y 0 -borderless`，由 [we_host.rs](../src-tauri/src/file_desktop/we_host.rs) 与 [host.rs](../src-tauri/src/file_desktop/host.rs) 收敛样式（`WS_POPUP | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE`，清除 `WS_EX_APPWINDOW`）并与透明独立文件桌面联锁。

| 指标 | 视频壁纸（`2985290493` · `【4k/120帧】Reverse: 1999 Vertin`） | 场景壁纸（`3030685386` · `初雪深秋4k`） |
|---|---|---|
| 创建 / 切换耗时 | `131 ms` | **`17 ms`**（复用同一命名窗口 `0x230E7E`） |
| 窗口类名 / HWND / PID | `WPEOverlappedWallpaper` / `0x230E7E` / `10332` | `WPEOverlappedWallpaper` / `0x230E7E` / `10332` |
| 原始 → 修正后 `ToolWindow` | `false` → **`true`**（`AppWindow = false`） | `true` → **`true`**（`AppWindow = false`） |
| 激活前 Z-Order（小在前） | 参考窗 `65` < 文件桌面 `679` < WE `682` < `Progman 683` | 参考窗 `61` < 文件桌面 `679` < WE `683` < `Progman 684` |
| `HWND_TOP` + `set_focus()` 后 Z-Order | 参考窗 `65` < 文件桌面 **`679`** < WE **`682`** < `Progman 683` | 参考窗 `65` < 文件桌面 **`679`** < WE **`683`** < `Progman 684` |
| 尺寸与可见性 | `(0,0)-(2560,1392)`，`visible = true` | `(0,0)-(2560,1392)`，`visible = true` |
| 命名播放窗数量 | **`1`** | **`1`**（切换无残留多窗） |
| `CF_HDROP` 与外部文件拖入 | `cfHdropOk = true`、`dropInCopyOk = true` | `cfHdropOk = true`、`dropInCopyOk = true` |

### 定向关闭与进程安全性
- 定向命令：`"wallpaper32.exe" -control closeWallpaper -location OrbitStartD0Wallpaper`（未发送全局关闭、全局暂停或终止进程）。
- **`closedCleanly = true`**，耗时 **`130 ms`**，**`residualWindowCount = 0`**。
- **`weMainPidPreserved = true`**（`wallpaper32.exe` 主进程 PID 始终为 `10332`）。

### 进程内存快照（MB）

| 采样点 | `wallpaper32.exe` (Priv / WS) | `orbitstart.exe` (Priv / WS) |
|---|---|---|
| 播放前基线 | `63.1 / 42.7` | `29.3 / 78.9` |
| 播放 4K 视频壁纸中 | `126.7 / 112.2`（`+63.6 / +69.5`） | `28.7 / 80.7` |
| 切换到 4K 场景壁纸中 | `123.5 / 121.0`（`+60.4 / +78.3`） | `29.4 / 80.9` |
| 定向关闭 800 ms 后 | **`114.0 / 112.0`**（仍高于基线 `+50.9` Priv） | `29.4 / 81.1` |

> **性能观察（留待 D4 跟进）**：关闭命名窗口 800 ms 后，`wallpaper32.exe` 的私有内存仍保留约 `+50.9 MB`（可能为渲染管线/解码缓存池延迟回收），但 `orbitstart.exe` 自身无内存增长。D4 阶段需补测静置 2 分钟与连续切换 100 次后的长期曲线与显存占用。

---

## 4. 编译、单元测试与原生回归结果

- `npm run build`：通过（`dist/file-desktop-d0.html`、`file-desktop-d0-*.js/css`）
- `cargo test --manifest-path src-tauri/Cargo.toml file_desktop -- --nocapture`：**10 passed, 0 failed**（含新增 VDF 解析、Workshop URL 解析、`project.json` 类型/安全标记解析 3 项测试）
- `cargo check --manifest-path src-tauri/Cargo.toml --features studio`：通过（零警告）
- `cargo build --manifest-path src-tauri/Cargo.toml --bin orbitstart --features custom-protocol`：通过（零警告）
- 原生 D0 回归（`tools/run-d0-lab.ps1 -SkipBuild -AutoTest`）：退出码 `0`（加入 `.transparent(true)` 后，`BottomLayer -> ShellOwned -> BottomLayer` 异步重建耗时 **`175 ms`**，`desktopHwndChanged = true`，`0x270F34 -> 0x1811AA`，`uiResponsiveAfterRecreate = true`，Z-Order 正常）

---

## 5. 结论与待人工肉眼复核项

**自动化可行性结论：通过。** 在 Windows 11 26H2 上，Wallpaper Engine 的 `-playInWindow` 命名播放窗可直接复用其原生渲染引擎并稳定夹在「透明独立文件层」与「`Progman`」之间，视频/场景切换仅需 `17 ms` 且复用单窗口、退出无残留、不影响用户现有 `wallpaper32.exe` 主进程。

建议运行 `npm run d0:lab` 在控制台的「Wallpaper Engine D0 验证」区域人工确认以下 4 项视觉与交互体验：
1. **视频与场景观感**：点击「扫描本机壁纸库」后分别播放视频与场景作品，确认画面铺满、透明文件层无发灰/穿透原桌面图标、鼠标点击图标与框选正常（确认 `rgba(0,0,0,0.004)` 在实机上的视觉透明与命中率）。
2. **动态壁纸下的双向拖放与声音**：确认播放动态壁纸时拖入/拖出文件无闪烁，且音频响应/静音符合预期。
3. **退出与返回原桌面无残留**：点击「停止动态壁纸」或「回原桌面」后确认动态窗彻底消失、原静态壁纸正常恢复。
4. **Steam OpenID 浏览器登录/断开**：点击「用 Steam OpenID 登录」完成一次真实浏览器回跳验证，确认返回 SteamID 后可正常断开。
