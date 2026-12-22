# OrbitStart 阶段交接
- G0–G7 已完成开发，V1 已执行，部分覆盖。G4、G5 已隔离浏览器预览。当前开发版 0.9.3，main 基线 5cea025c21f19d436e8503ff6c2a443dea84a3d5（0.9.2）。 G0 源码检查点 E:/OrbitStart-Checkpoints/G0-20261217-2330/，见 RESTORE.md。不能作为旧版性能基线。
- G1 副本 E:/OrbitStart-Checkpoints/G1-20261217-2336/。批量操作和版本冲突保护已编译，跨页选择、追加与回滚待 V1。 G2 副本 E:/OrbitStart-Checkpoints/G2-20261217-2341/。复用 Tip 计数和按需监听桌面数据，IPC、CPU、内存收益待 V2。
- G3 副本 E:/OrbitStart-Checkpoints/G3-20261217-2350/。按原路径恢复本交接及 src/features/desktop/ 下 Desktop.tsx、Widgets.tsx、layout.ts、LayoutShare.tsx、desktop.css，撤出新增 alignment.ts，保留后续修改。 G3 吸附阈值 6 CSS px，Alt 绕过，方向键微调 1 px，Shift 10 px。分享不含工作区绑定。多 DPI、重叠与旧版导入待验证。
| 构图 | G5 外观 | 主要开销 |
|---|---|---|
| 居中留白 | 粗体星期、悬浮启动栏 | 分钟更新、短入场 |
| 顶部手写 | 叠字、镜像柱、倒影 | 插画、短花瓣动画、媒体会话及授权频谱 |
| 右侧工作台 | 自动右栏、首次手动移动或锁定转为自由定位 | 秒钟、磨砂、任务和工作区数据 |
| 左侧纵列 | 撞色月历、双指标、细线 | 插画、系统采样及授权频谱 |
- G4 副本 E:/OrbitStart-Checkpoints/G4-20261217-2359/。回退时按相对路径恢复本交接、src/App.tsx、src/theme/standard.css、src/features/desktop/ 下的 Desktop.tsx、layout.ts、layer.tsx、desktop.css，撤出新增 tools/g4-preview.mjs，保留后来修改。
- G4 ABB 副本 E:/OrbitStart-Checkpoints/G4-ABB-20261218-0044/。按原路径恢复 src/App.tsx、src/features/catalog/ResourceList.tsx、src/features/desktop/desktop.css、src/theme/standard.css 和本交接。保留后续修改。
- 根目录 node tools/g4-preview.mjs 后访问 http://127.0.0.1:1424/?view=desktop 或 ?view=dashboard。新增 output/playwright/g4-abb-{desktop.png,dashboard.png,motion.webm}。
- 已选粗体、透明栏、单列。桌面修订副本 E:/OrbitStart-Checkpoints/G4-Desktop-20261218-0105/，按相对路径恢复本交接、src/App.tsx 及 src/features/desktop 下的 Desktop.tsx、Widgets.tsx、LayoutLibrary.tsx、layer.tsx、desktop.css，撤出新增 starlight.svg。
- G5 副本 E:/OrbitStart-Checkpoints/G5-20261218-0141/。按相对路径恢复本交接及 src/features/desktop 下的 Desktop.tsx、Widgets.tsx、desktop.css、layer.tsx、layout.ts、LayoutLibrary.tsx、LayoutShare.tsx、Spectrum.tsx、StatusBar.tsx。撤出新增 AppearancePanel.tsx、sakura.webp、neon.webp，保留后续修改。
- 悬浮球 → 编辑布局 → 外观 → 恢复预设。保留用户壁纸、数据来源与绑定，可撤销。两张插画仅在主窗无本地壁纸时按需显示。原生层保留 Windows 壁纸。
- G5 tsc --noEmit 通过。新增 output/playwright/G5/ 截图和录屏，音乐、频谱、指标、任务、工作区为演示数据。隔离预览另存、刷新、恢复和撤销。常驻层、多屏、系统音频、资源开销待验证，后续阶段等待授权。
- G5 DIY 副本 E:/OrbitStart-Checkpoints/G5-DIY-20261218-0221/。按原路径恢复本交接、src/App.tsx 和 src/features/desktop 下的 Desktop.tsx、Widgets.tsx、AppearancePanel.tsx、desktop.css，撤出新增 DesktopOrb.tsx、WidgetPicker.tsx、studio.css，保留后来修改。新增 output/playwright/DIY/，隔离预览四套各 10 组件、两种尺寸、拖动锁定、撤销、刷新和 LRC 关联。自定义尺寸及内容变化后仍需检查遮挡。
- G5 避让区副本 E:/OrbitStart-Checkpoints/G5-Zones-20261218-0240/。按相对路径恢复本交接及 src/features/desktop 下的 Desktop.tsx、layout.ts、WidgetPicker.tsx、studio.css，撤出新增 AvoidZones.tsx，保留后续修改。编辑布局 → 布局 → 框选避让区。tsc 与隔离预览通过，新增 output/playwright/Zones/、Avoid/。仅新增组件避让，手动摆放、固定系统栏及后续尺寸变化不自动重排。
- G5 智能重排副本 E:/OrbitStart-Checkpoints/G5-Reflow-20261218-024929/。按相对路径恢复本交接和 src/features/desktop 下的 Desktop.tsx、studio.css，撤出新增 reflow.ts，保留后来修改。tsc 通过。新增 output/playwright/Reflow/。隔离预览 1600×900 左侧纵列锁时钟，避让区从 x=865 开始时 10 项原尺寸，从 x=802 开始仅频谱缩至 85%。取消、空间不足不写入，内容变化后需复查。
- G5 自适应重排副本 E:/OrbitStart-Checkpoints/G5-Responsive-20261218-030150/。按原路径恢复本交接及 src/features/desktop 下的 Desktop.tsx、Widgets.tsx、reflow.ts、desktop.css、layout.ts，保留后续改动。新增 output/playwright/Responsive/。tsc 和三套布局 10 组件四档分辨率隔离预览通过。确认重排后跟随内容，移动或锁定转为自由摆放。极小空间、原生多屏与开销待验证。
- G6 副本 E:/OrbitStart-Checkpoints/G6-20261218-123343/。按原路径恢复本交接、src/App.tsx、src/styles.css、src/features/tasks 下 TaskList.tsx 和 tasks.css、src/features/desktop 下 Desktop.tsx、Widgets.tsx、layer.tsx 和 desktop.css、src-tauri/src/desktop_layer.rs，保留后续修改，无新增文件。tsc 与 cargo check 通过。搜索或桌面点工作区名称 → 关联任务 → 启动 → 结束工作。下次置顶仅存本机任务 ID，失败重试限当前运行器。真实启动、脚本确认、桌面跳转和恢复待单独授权验证。
- G7 副本 E:/OrbitStart-Checkpoints/G7-20261218-125330/。按原路径恢复本交接、src/{App.tsx,styles.css,features/tasks/TaskList.tsx}、src-tauri/Cargo.toml 及其 src/{main,portable,appbar,displays,desktop_layer,taskbar,wallpaper_engine}.rs，保留后续改动。新增 src-tauri/{tauri.preview.conf.json,windows/preview-hooks.nsh}、output/{g7-web,G7} 和独立构建目录 E:/OrbitStart-PreviewBuild/G7-20261218-125330/。tsc、cargo check、NSIS x64 通过。结束工作 → 主窗继续，隐藏释放占位，托盘可停常驻或恢复任务栏。体验包 output/G7/OrbitStartPreview-0.9.3-x64-setup.exe 独立数据、未签名、未安装。V1 范围见下。
- V1 2026-12-18 仅验收，未改产品。新增 output/playwright/V1/OrbitStart-V1.html、截图、组件边界和启动日志。本交接副本与临时数据在 E:/OrbitStart-PreviewBuild/V1-20261218-131343/。原包在独立 Win32 桌面、两套数据实装验证后已卸载，旧版文件哈希、进程与安装路径不变。首要问题是精确搜索工作区后 Enter 误启动资源。未测升级回退、多屏 DPI、音频、系统任务栏、热键和壁纸联动等，详见报告。Studio 已修精确回车，未进入 V2。
- Studio 0.9.3 单独体验包和离线导览在 output/Studio/，未签名。工作台 → 组合资源，一键开工，或我的桌面 → 编辑布局 → 专注写作。卡片/列表、首次引导、任务接续、启动纠错和桌面组合已调整。NSIS x64 构建与隔离安装通过，证据在 output/playwright/Studio/。回退参照 E:/OrbitStart-PreviewBuild/Studio-20261218-170432/changes.json，核对 After 后按相对路径恢复 before/，Before 为空的文件只撤去本次新增，保留后续修改。未测真实办公应用、多屏、常驻系统集成和长时性能。 Studio 0.9.4 复测和安装包见 output/Studio-0.9.4/，隔离应用标识实测，未覆盖用户安装。回退清单 E:/OrbitStart-PreviewBuild/Review-20261219-0020/changes.json 和 before/。新方案 docs/FILE_DESKTOPS.md 仅设计，D0 尚未执行。
