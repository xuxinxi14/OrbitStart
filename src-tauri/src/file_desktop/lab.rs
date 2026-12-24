use super::fs_ops::{self, ConflictEntry, ConflictPolicy, RecentDownloadEntry, TransferMode};
use super::store::{
    DeleteItemsReport, DesktopFolderMigrationReport, DesktopItemView, DesktopMeta, DockEntry,
    IconPosition, LabEventLog, LabSettings, LabStore, LayoutMode, MigrationBatchReport,
    MigrationDesktopPane, PartialSettings, StoreMode, DESKTOP_A_ID, DESKTOP_B_ID,
};
#[cfg(windows)]
use super::{
    drag_drop::{self, DragOutResult},
    host::{self, HostMode, ShellHierarchySnapshot, ZOrderReport},
    taskbar_ctrl::{D0TaskbarController, TaskbarRuntimeStatus},
    wallpaper::{
        self, ActiveWallpaperView, DesktopWallpaperConfig, SystemWallpaperInfo,
        WallpaperImagePayload,
    },
    we_host::{self, ProcessMemorySample, WeCloseReport, WeOpenReport},
    we_library::{
        self, GetWallpaperProbe, LocalLibrarySnapshot, PendingWorkshopItem, SteamAuthState,
        SteamDiscovery,
    },
};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::Duration;
use tauri::{
    menu::MenuBuilder,
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, DragDropEvent, Emitter, Manager, State, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};
#[cfg(desktop)]
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

const CONTROL_LABEL: &str = "d0-control";
const DESKTOP_LABEL: &str = "d0-desktop";
const QUICKPICK_LABEL: &str = "d0-quickpick";

fn is_desktop_label(label: &str) -> bool {
    label == DESKTOP_LABEL || label.starts_with("d0-desktop-")
}

struct ModeSwitchGuard(Arc<AtomicBool>);
impl Drop for ModeSwitchGuard {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

async fn run_on_ui_async<T, F>(app: &AppHandle, f: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> T + Send + 'static,
{
    let (tx, rx) = mpsc::sync_channel(1);
    app.run_on_main_thread(move || {
        let _ = tx.send(f());
    })
    .map_err(|e| format!("无法调度到主 UI 线程: {e}"))?;
    tauri::async_runtime::spawn_blocking(move || {
        rx.recv_timeout(Duration::from_secs(6))
            .map_err(|_| "主 UI 线程执行超时或已退出".to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HotkeyStatus {
    pub combo: String,
    pub action: String,
    pub registered: bool,
    pub error: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DragOverPayload {
    pub active: bool,
    pub x: f64,
    pub y: f64,
    pub count: usize,
    pub mode_label: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DropConflictPayload {
    pub desktop_id: String,
    pub paths: Vec<String>,
    pub conflicts: Vec<ConflictEntry>,
    pub drop_x: f64,
    pub drop_y: f64,
    pub mode: TransferMode,
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WeActiveState {
    pub active: bool,
    pub title: String,
    pub kind: String,
    pub project_json: String,
    pub hwnd: Option<String>,
    pub window_class: Option<String>,
    pub pid: Option<u32>,
    #[serde(skip_serializing)]
    pub hwnd_raw: Option<isize>,
    pub error: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WeStackReport {
    #[cfg(windows)]
    pub z_order: ZOrderReport,
    #[cfg(windows)]
    pub processes: Vec<ProcessMemorySample>,
    pub named_window_count: usize,
}

const HOTKEY_SPECS: [(&str, &str); 9] = [
    ("Ctrl+Alt+1", "切换到桌面 1"),
    ("Ctrl+Alt+2", "切换到桌面 2"),
    ("Ctrl+Alt+3", "切换到桌面 3"),
    ("Ctrl+Alt+4", "切换到桌面 4"),
    ("Ctrl+Alt+5", "切换到桌面 5"),
    ("Ctrl+Alt+N", "新建空白桌面"),
    ("Ctrl+Alt+0", "隐藏回 Windows 原桌面"),
    ("Ctrl+Alt+D", "临时置前 / 恢复桌面"),
    ("Ctrl+Alt+Q", "打开 / 关闭快取面板"),
];

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LabStatePayload {
    pub run_mode: String,
    pub root_dir: String,
    pub desktops_root_dir: String,
    pub desktops_root_free_bytes: Option<u64>,
    pub active_desktop_id: String,
    pub desktop_label: String,
    pub desktop_running: bool,
    pub embedded_mode: bool,
    pub desktop_visible: bool,
    pub quickpick_visible: bool,
    pub host_mode: String,
    pub owner_hwnd: Option<String>,
    pub desktop_offline: bool,
    pub desktop_offline_reason: Option<String>,
    pub saved_item_count: usize,
    pub recovery_backups: Vec<String>,
    pub desktops: Vec<DesktopMeta>,
    pub archived_desktops: Vec<DesktopMeta>,
    pub items: Vec<DesktopItemView>,
    pub settings: LabSettings,
    #[cfg(windows)]
    pub taskbar_status: TaskbarRuntimeStatus,
    #[cfg(windows)]
    pub wallpaper: SystemWallpaperInfo,
    #[cfg(windows)]
    pub active_wallpaper: ActiveWallpaperView,
    #[cfg(windows)]
    pub shell_hierarchy: ShellHierarchySnapshot,
    pub we_active: WeActiveState,
    #[cfg(windows)]
    pub we_discovery: Option<SteamDiscovery>,
    #[cfg(windows)]
    pub we_steam_auth: SteamAuthState,
    #[cfg(windows)]
    pub we_pending_workshop: Vec<PendingWorkshopItem>,
    pub hotkeys: Vec<HotkeyStatus>,
    pub manual_checks: HashMap<String, String>,
    pub events: Vec<LabEventLog>,
    pub dock_scope_key: String,
    pub dock_entries: Vec<DockEntry>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DockCatalogGroup {
    pub id: String,
    pub title: String,
    pub icon: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DockCatalogItem {
    pub id: String,
    pub title: String,
    pub subtitle: String,
    pub kind: String,
    pub group_id: String,
    pub target: String,
    pub icon: String,
    pub favorite: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DockCatalogSnapshot {
    pub groups: Vec<DockCatalogGroup>,
    pub items: Vec<DockCatalogItem>,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DockScreenRect {
    pub left: f64,
    pub top: f64,
    pub right: f64,
    pub bottom: f64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DockMutateResult {
    pub added: Vec<String>,
    pub skipped: Vec<String>,
    pub scope_key: String,
    pub state: LabStatePayload,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DockDropAtCursorResult {
    pub hit: bool,
    pub added: bool,
    pub already_in_dock: bool,
    pub title: Option<String>,
    pub scope_key: Option<String>,
}

struct LabRuntimeInner {
    active_desktop_id: String,
    desktop_label: String,
    desktop_generation: u64,
    embedded_mode: bool,
    desktop_running: bool,
    autotest: bool,
    desktop_visible: bool,
    quickpick_visible: bool,
    #[cfg(windows)]
    host_mode: HostMode,
    #[cfg(windows)]
    last_non_overlay_mode: HostMode,
    owner_hwnd: Option<String>,
    settings: LabSettings,
    hotkeys: Vec<HotkeyStatus>,
    #[cfg(desktop)]
    embedded_registered_shortcuts: Vec<Shortcut>,
    manual_checks: HashMap<String, String>,
    pending_drag_count: usize,
    dock_screen_rect: Option<DockScreenRect>,
    #[cfg(windows)]
    wallpaper: SystemWallpaperInfo,
    #[cfg(windows)]
    shell_hierarchy: ShellHierarchySnapshot,
    we_active: WeActiveState,
    #[cfg(windows)]
    we_discovery: Option<SteamDiscovery>,
    #[cfg(windows)]
    we_steam_auth: SteamAuthState,
    #[cfg(windows)]
    we_pending_workshop: Vec<PendingWorkshopItem>,
    we_extra_dirs: Vec<String>,
}

pub struct LabRuntime {
    pub store: Arc<LabStore>,
    #[cfg(windows)]
    pub taskbar: D0TaskbarController,
    mode_switching: Arc<AtomicBool>,
    wallpaper_switch_gen: Arc<AtomicU64>,
    we_watchdog_gen: Arc<AtomicU64>,
    active_transfers: Mutex<HashMap<String, Arc<AtomicBool>>>,
    inner: Mutex<LabRuntimeInner>,
}

impl LabRuntime {
    fn snapshot(&self) -> Result<LabStatePayload, String> {
        let desktops = self.store.desktops();
        let archived_desktops = self.store.archived_desktops();
        let desktops_root = self.store.desktops_root_dir();
        let desktops_root_free_bytes = fs_ops::free_disk_space_bytes(&desktops_root);

        let (
            active_id,
            desktop_label,
            desktop_running,
            embedded_mode,
            desktop_visible,
            quickpick_visible,
            host_mode,
            owner_hwnd,
            settings,
            sys_wp,
            shell_hierarchy,
            we_active,
            we_discovery,
            we_steam_auth,
            we_pending_workshop,
            hotkeys,
            manual_checks,
        ) = {
            let guard = self.inner.lock().map_err(|e| e.to_string())?;
            (
                guard.active_desktop_id.clone(),
                guard.desktop_label.clone(),
                guard.desktop_running,
                guard.embedded_mode,
                guard.desktop_visible,
                guard.quickpick_visible,
                guard.host_mode.label().to_string(),
                guard.owner_hwnd.clone(),
                guard.settings.clone(),
                guard.wallpaper.clone(),
                guard.shell_hierarchy.clone(),
                guard.we_active.clone(),
                guard.we_discovery.clone(),
                guard.we_steam_auth.clone(),
                guard.we_pending_workshop.clone(),
                guard.hotkeys.clone(),
                guard.manual_checks.clone(),
            )
        };

        let effective_active_id = if desktops.iter().any(|d| d.id == active_id) {
            active_id
        } else {
            desktops.first().map(|d| d.id.clone()).unwrap_or_default()
        };

        let (
            desktop_offline,
            desktop_offline_reason,
            saved_item_count,
            recovery_backups,
            items,
            active_wp_cfg,
        ) = if effective_active_id.is_empty() {
            (
                false,
                None,
                0,
                Vec::new(),
                Vec::new(),
                DesktopWallpaperConfig::default(),
            )
        } else {
            let scan = self
                .store
                .scan_desktop(&effective_active_id)
                .unwrap_or_else(|e| super::store::DesktopScanResult {
                    offline: true,
                    offline_reason: Some(e),
                    saved_item_count: 0,
                    tracked_renames: Vec::new(),
                    recovery_backups: Vec::new(),
                    items: Vec::new(),
                });
            let cfg = self
                .store
                .get_desktop_wallpaper(&effective_active_id)
                .unwrap_or_default();
            (
                scan.offline,
                scan.offline_reason,
                scan.saved_item_count,
                scan.recovery_backups,
                scan.items,
                cfg,
            )
        };

        let active_wallpaper = wallpaper::resolve_active_wallpaper_meta(&active_wp_cfg, &sys_wp);
        let dock_scope_key =
            super::store::dock_scope_key(settings.dock.scope, &effective_active_id);
        let dock_entries = self.store.load_dock_entries(&dock_scope_key);

        Ok(LabStatePayload {
            run_mode: self.store.mode_name().to_string(),
            root_dir: self.store.root().to_string_lossy().to_string(),
            desktops_root_dir: desktops_root.to_string_lossy().to_string(),
            desktops_root_free_bytes,
            active_desktop_id: effective_active_id,
            desktop_label,
            desktop_running,
            embedded_mode,
            desktop_visible,
            quickpick_visible,
            host_mode,
            owner_hwnd,
            desktop_offline,
            desktop_offline_reason,
            saved_item_count,
            recovery_backups,
            desktops,
            archived_desktops,
            items,
            settings,
            #[cfg(windows)]
            taskbar_status: self.taskbar.status(),
            #[cfg(windows)]
            wallpaper: sys_wp.without_data_url(),
            #[cfg(windows)]
            active_wallpaper,
            #[cfg(windows)]
            shell_hierarchy,
            we_active,
            #[cfg(windows)]
            we_discovery,
            #[cfg(windows)]
            we_steam_auth,
            #[cfg(windows)]
            we_pending_workshop,
            hotkeys,
            manual_checks,
            events: self.store.recent_events(),
            dock_scope_key,
            dock_entries,
        })
    }
}

fn current_desktop_label(app: &AppHandle) -> Option<String> {
    app.try_state::<Arc<LabRuntime>>()
        .and_then(|rt| rt.inner.lock().ok().map(|g| g.desktop_label.clone()))
}

fn current_desktop_window(app: &AppHandle) -> Option<WebviewWindow> {
    let label = current_desktop_label(app)?;
    app.get_webview_window(&label)
}

fn emit_state(app: &AppHandle) {
    if let Some(rt) = app.try_state::<Arc<LabRuntime>>() {
        if let Ok(payload) = rt.snapshot() {
            let _ = app.emit("d0://state-changed", payload);
        }
    }
}

fn emit_toast(app: &AppHandle, message: impl Into<String>) {
    let msg = message.into();
    if let Some(label) = current_desktop_label(app) {
        if app.get_webview_window(&label).is_some() {
            let _ = app.emit_to(label, "d0://toast", msg.clone());
        }
    }
    if app.get_webview_window(CONTROL_LABEL).is_some() {
        let _ = app.emit_to(CONTROL_LABEL, "d0://toast", msg.clone());
    }
    if app
        .try_state::<Arc<LabRuntime>>()
        .is_some_and(|rt| rt.inner.lock().ok().is_some_and(|g| g.embedded_mode))
    {
        let _ = app.emit_to("main", "d0://toast", msg);
    }
}

#[cfg(windows)]
fn schedule_work_area_sync(app: AppHandle) {
    std::thread::spawn(move || {
        for delay in [180u64, 420u64] {
            std::thread::sleep(Duration::from_millis(delay));
            let app_inner = app.clone();
            let _ = app.run_on_main_thread(move || {
                let Some(rt) = app_inner.try_state::<Arc<LabRuntime>>() else {
                    return;
                };
                let (visible, mode, label) = match rt.inner.lock() {
                    Ok(g) => (g.desktop_visible, g.host_mode, g.desktop_label.clone()),
                    Err(_) => return,
                };
                if visible {
                    if let Some(win) = app_inner.get_webview_window(&label) {
                        host::sync_work_area(&win, mode);
                    }
                }
            });
        }
    });
}

#[cfg(windows)]
fn sync_taskbar_policy(app: &AppHandle) {
    let Some(rt) = app.try_state::<Arc<LabRuntime>>() else {
        return;
    };
    let (autotest, running, visible, want_hide) = match rt.inner.lock() {
        Ok(g) => (
            g.autotest,
            g.desktop_running,
            g.desktop_visible,
            g.settings.auto_hide_taskbar,
        ),
        Err(_) => return,
    };
    if autotest {
        return;
    }

    if running && visible && want_hide {
        let app_cb = app.clone();
        let store_cb = rt.store.clone();
        if let Err(err) = rt.taskbar.enable(move |status| {
            store_cb.append_event(
                "taskbar",
                format!(
                    "state={} active={} err={}",
                    status.state,
                    status.auto_hide_active,
                    status.error.as_deref().unwrap_or("none")
                ),
            );
            emit_state(&app_cb);
            schedule_work_area_sync(app_cb.clone());
        }) {
            rt.store.append_event("taskbar_error", err);
        }
        emit_state(app);
    } else {
        let status = rt.taskbar.disable();
        rt.store.append_event(
            "taskbar",
            format!(
                "恢复/释放 state={} active={}",
                status.state, status.auto_hide_active
            ),
        );
        emit_state(app);
        schedule_work_area_sync(app.clone());
    }
}

fn build_desktop_window(
    app: &AppHandle,
    webview_dir: Option<PathBuf>,
    label: &str,
) -> Result<WebviewWindow, String> {
    let mut builder = WebviewWindowBuilder::new(
        app,
        label,
        WebviewUrl::App("file-desktop-d0.html?role=desktop".into()),
    )
    .title("")
    .inner_size(1.0, 1.0)
    .decorations(false)
    .transparent(true)
    .shadow(false)
    .skip_taskbar(true)
    .resizable(false)
    .visible(false);
    if let Some(dir) = webview_dir {
        builder = builder.data_directory(dir);
    }
    builder
        .build()
        .map_err(|e| format!("创建文件桌面窗口 {label} 失败: {e}"))
}

fn build_runtime(store: Arc<LabStore>, embedded_mode: bool, autotest: bool) -> Arc<LabRuntime> {
    let initial_settings = store.load_settings();
    let initial_extra_dirs = store.load_we_extra_dirs();
    let desktops = store.desktops();
    let saved_active = store.load_active_desktop_id();
    let initial_active = saved_active
        .filter(|id| desktops.iter().any(|d| &d.id == id))
        .or_else(|| desktops.first().map(|d| d.id.clone()))
        .unwrap_or_default();

    #[cfg(windows)]
    let initial_host_mode = match store.load_host_mode_pref().as_deref() {
        Some("shellOwned") => HostMode::ShellOwned,
        _ => HostMode::BottomLayer,
    };
    #[cfg(windows)]
    let initial_wallpaper = wallpaper::read_system_wallpaper();
    #[cfg(windows)]
    let initial_shell = host::probe_shell_hierarchy();

    Arc::new(LabRuntime {
        store,
        #[cfg(windows)]
        taskbar: D0TaskbarController::default(),
        mode_switching: Arc::new(AtomicBool::new(false)),
        wallpaper_switch_gen: Arc::new(AtomicU64::new(0)),
        we_watchdog_gen: Arc::new(AtomicU64::new(0)),
        active_transfers: Mutex::new(HashMap::new()),
        inner: Mutex::new(LabRuntimeInner {
            active_desktop_id: initial_active,
            desktop_label: DESKTOP_LABEL.to_string(),
            desktop_generation: 0,
            embedded_mode,
            desktop_running: !embedded_mode,
            autotest,
            desktop_visible: !embedded_mode,
            quickpick_visible: false,
            #[cfg(windows)]
            host_mode: initial_host_mode,
            #[cfg(windows)]
            last_non_overlay_mode: initial_host_mode,
            owner_hwnd: None,
            settings: initial_settings,
            hotkeys: Vec::new(),
            #[cfg(desktop)]
            embedded_registered_shortcuts: Vec::new(),
            manual_checks: HashMap::new(),
            pending_drag_count: 0,
            dock_screen_rect: None,
            #[cfg(windows)]
            wallpaper: initial_wallpaper,
            #[cfg(windows)]
            shell_hierarchy: initial_shell,
            we_active: WeActiveState::default(),
            #[cfg(windows)]
            we_discovery: None,
            #[cfg(windows)]
            we_steam_auth: SteamAuthState::default(),
            #[cfg(windows)]
            we_pending_workshop: Vec::new(),
            we_extra_dirs: initial_extra_dirs,
        }),
    })
}

pub(crate) fn init_embedded_runtime(app: &AppHandle) -> Result<(), String> {
    let store = Arc::new(LabStore::open_with_mode(StoreMode::D1Production)?);
    let runtime = build_runtime(store, true, false);
    app.manage(runtime);
    Ok(())
}

pub(crate) fn is_desktop_running(app: &AppHandle) -> bool {
    app.try_state::<Arc<LabRuntime>>()
        .and_then(|rt| rt.inner.lock().ok().map(|g| g.desktop_running))
        .unwrap_or(false)
}

#[cfg(desktop)]
fn register_embedded_hotkeys(app: &AppHandle) {
    let Some(rt) = app.try_state::<Arc<LabRuntime>>() else {
        return;
    };
    let already_mine = rt
        .inner
        .lock()
        .map(|g| g.embedded_registered_shortcuts.clone())
        .unwrap_or_default();
    let mut registered_now = already_mine;
    let mut statuses = Vec::new();
    for (combo, action) in HOTKEY_SPECS {
        let status = match combo.to_lowercase().parse::<Shortcut>() {
            Ok(sh) => {
                if registered_now.contains(&sh) {
                    HotkeyStatus {
                        combo: combo.to_string(),
                        action: action.to_string(),
                        registered: true,
                        error: None,
                    }
                } else if app.global_shortcut().is_registered(sh) {
                    HotkeyStatus {
                        combo: combo.to_string(),
                        action: action.to_string(),
                        registered: false,
                        error: Some("已被 OrbitStart 或其他程序占用，未抢占原绑定".to_string()),
                    }
                } else {
                    match app.global_shortcut().register(sh) {
                        Ok(()) => {
                            registered_now.push(sh);
                            HotkeyStatus {
                                combo: combo.to_string(),
                                action: action.to_string(),
                                registered: true,
                                error: None,
                            }
                        }
                        Err(err) => HotkeyStatus {
                            combo: combo.to_string(),
                            action: action.to_string(),
                            registered: false,
                            error: Some(err.to_string()),
                        },
                    }
                }
            }
            Err(err) => HotkeyStatus {
                combo: combo.to_string(),
                action: action.to_string(),
                registered: false,
                error: Some(err.to_string()),
            },
        };
        statuses.push(status);
    }
    if let Ok(mut g) = rt.inner.lock() {
        g.embedded_registered_shortcuts = registered_now;
        g.hotkeys = statuses;
    };
}

#[cfg(desktop)]
fn unregister_embedded_hotkeys(app: &AppHandle) {
    let Some(rt) = app.try_state::<Arc<LabRuntime>>() else {
        return;
    };
    let to_release = rt
        .inner
        .lock()
        .map(|mut g| {
            g.hotkeys.clear();
            std::mem::take(&mut g.embedded_registered_shortcuts)
        })
        .unwrap_or_default();
    for sh in to_release {
        let _ = app.global_shortcut().unregister(sh);
    }
}

#[cfg(desktop)]
pub(crate) fn try_handle_embedded_shortcut(app: &AppHandle, shortcut: &Shortcut) -> bool {
    let Some(rt) = app.try_state::<Arc<LabRuntime>>() else {
        return false;
    };
    let (running, owns_shortcut) = match rt.inner.lock() {
        Ok(g) => (
            g.desktop_running,
            g.embedded_registered_shortcuts.contains(shortcut),
        ),
        Err(_) => return false,
    };
    if !running || !owns_shortcut {
        return false;
    }
    for (combo, _) in HOTKEY_SPECS {
        if combo.to_lowercase().parse::<Shortcut>().ok().as_ref() == Some(shortcut) {
            handle_hotkey(app, combo);
            return true;
        }
    }
    false
}

pub(crate) async fn start_orbit_desktop_async(app: AppHandle) -> Result<LabStatePayload, String> {
    let rt = app
        .try_state::<Arc<LabRuntime>>()
        .ok_or("文件桌面运行时未初始化")?
        .inner()
        .clone();

    let embedded_mode = rt.inner.lock().map_err(|e| e.to_string())?.embedded_mode;
    if embedded_mode && crate::cached_settings(&app).is_ok_and(|s| s.safe_mode) {
        return Err("安全模式下已停用 Orbit Desktop，请先在设置中关闭安全模式".to_string());
    }

    // Mutually exclude legacy Studio desktop widget layer (embedded mode only; standalone does not manage DisplayState).
    if embedded_mode {
        let _ = crate::displays::stop(&app);
    }

    #[cfg(windows)]
    {
        if current_desktop_window(&app).is_none() {
            let (host_mode, label, webview_dir) = {
                let g = rt.inner.lock().map_err(|e| e.to_string())?;
                (
                    g.host_mode,
                    g.desktop_label.clone(),
                    if g.embedded_mode {
                        None
                    } else {
                        Some(rt.store.webview_data_dir())
                    },
                )
            };
            let app_build = app.clone();
            let label_build = label.clone();
            let desktop = tauri::async_runtime::spawn_blocking(move || {
                build_desktop_window(&app_build, webview_dir, &label_build)
            })
            .await
            .map_err(|e| e.to_string())??;

            let app_ui = app.clone();
            let rt_ui = rt.clone();
            let desktop_ui = desktop.clone();
            let report = run_on_ui_async(&app, move || {
                install_desktop_host(&app_ui, &rt_ui, &desktop_ui, host_mode)
            })
            .await??;

            {
                let mut g = rt.inner.lock().map_err(|e| e.to_string())?;
                g.desktop_running = true;
                g.desktop_visible = true;
                g.owner_hwnd = report.owner_hwnd;
                g.shell_hierarchy = host::probe_shell_hierarchy();
            }
            rt.store.append_event(
                "orbit_desktop_start",
                format!("label={label} {}", report.note),
            );
        } else {
            {
                let mut g = rt.inner.lock().map_err(|e| e.to_string())?;
                g.desktop_running = true;
            }
            set_desktop_visible_async(app.clone(), true).await?;
        }

        #[cfg(desktop)]
        if embedded_mode {
            register_embedded_hotkeys(&app);
        }

        sync_taskbar_policy(&app);
        host::set_native_desktop_icons_suppressed(true);
        emit_state(&app);
        sync_active_desktop_wallpaper_async(app.clone()).await;
        emit_toast(
            &app,
            "Orbit Desktop 已启动（点击右上角悬浮球可切换桌面或返回原桌面）",
        );
    }

    rt.snapshot()
}

pub(crate) async fn stop_orbit_desktop_async(app: AppHandle) -> Result<LabStatePayload, String> {
    let rt = app
        .try_state::<Arc<LabRuntime>>()
        .ok_or("文件桌面运行时未初始化")?
        .inner()
        .clone();

    let (embedded_mode, prev_label, next_gen) = {
        let mut g = rt.inner.lock().map_err(|e| e.to_string())?;
        g.desktop_running = false;
        g.desktop_visible = false;
        g.quickpick_visible = false;
        g.owner_hwnd = None;
        let ng = g.desktop_generation + 1;
        let prev = g.desktop_label.clone();
        g.desktop_generation = ng;
        g.desktop_label = format!("d0-desktop-{ng}");
        (g.embedded_mode, prev, ng)
    };

    #[cfg(windows)]
    {
        let _ = close_we_window_cleanly(&app, &rt).await;
        let _ = rt.taskbar.disable();
        host::set_native_desktop_icons_suppressed(false);
    }

    #[cfg(desktop)]
    if embedded_mode {
        unregister_embedded_hotkeys(&app);
    }

    let mut windows_to_destroy: Vec<WebviewWindow> = Vec::new();
    if let Some(desk) = app.get_webview_window(&prev_label) {
        windows_to_destroy.push(desk);
    }
    for (label, win) in app.webview_windows() {
        if is_desktop_label(&label) && label != prev_label {
            windows_to_destroy.push(win);
        }
    }
    if let Some(qp) = app.get_webview_window(QUICKPICK_LABEL) {
        windows_to_destroy.push(qp);
    }

    if !windows_to_destroy.is_empty() {
        #[cfg(windows)]
        {
            let wins_ui = windows_to_destroy.clone();
            let _ = run_on_ui_async(&app, move || {
                for w in wins_ui {
                    host::uninstall(&w);
                    let _ = w.hide();
                }
            })
            .await;
        }
        let _ = tauri::async_runtime::spawn_blocking(move || {
            for w in windows_to_destroy {
                let _ = w.destroy();
            }
        })
        .await;
    }

    rt.store.append_event(
        "orbit_desktop_stop",
        format!("已停止 Orbit Desktop（下一次启动标签 d0-desktop-{next_gen}）"),
    );
    emit_state(&app);
    #[cfg(windows)]
    schedule_work_area_sync(app.clone());
    emit_toast(&app, "已停止 Orbit Desktop 并恢复系统状态");
    rt.snapshot()
}

pub(crate) fn stop_orbit_desktop_spawn(app: &AppHandle) {
    if !is_desktop_running(app) {
        return;
    }
    let app_c = app.clone();
    tauri::async_runtime::spawn(async move {
        let _ = stop_orbit_desktop_async(app_c).await;
    });
}

pub(crate) fn emergency_restore_taskbar(app: &AppHandle) {
    #[cfg(windows)]
    if let Some(rt) = app.try_state::<Arc<LabRuntime>>() {
        let _ = rt.taskbar.disable();
        if let Ok(mut g) = rt.inner.lock() {
            g.settings.auto_hide_taskbar = false;
            let _ = rt.store.save_settings(&g.settings);
        }
        rt.store
            .append_event("taskbar", "从托盘紧急恢复 Windows 任务栏并关闭自动隐藏");
        schedule_work_area_sync(app.clone());
        emit_state(app);
    }
}

pub(crate) fn handle_window_event(window: &tauri::Window, event: &WindowEvent) {
    let app = window.app_handle();
    if window.label() == QUICKPICK_LABEL && matches!(event, WindowEvent::CloseRequested { .. }) {
        if let WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            let _ = window.hide();
            if let Some(rt) = app.try_state::<Arc<LabRuntime>>() {
                if let Ok(mut g) = rt.inner.lock() {
                    g.quickpick_visible = false;
                }
            }
            emit_state(app);
        }
        return;
    }
    if is_desktop_label(window.label()) {
        if let WindowEvent::DragDrop(ev) = event {
            let Some(rt) = app.try_state::<Arc<LabRuntime>>() else {
                return;
            };
            #[cfg(windows)]
            let scale = window.scale_factor().unwrap_or(1.0);
            #[cfg(windows)]
            let mods = drag_drop::read_drop_modifiers();
            #[cfg(windows)]
            let mode_label = if mods.alt {
                "Alt 仅引用"
            } else if mods.shift {
                "Shift 移动"
            } else {
                "复制到当前桌面"
            };
            let target_label = window.label().to_string();

            match ev {
                DragDropEvent::Enter { paths, position } => {
                    if let Ok(mut g) = rt.inner.lock() {
                        g.pending_drag_count = paths.len();
                    }
                    #[cfg(windows)]
                    let _ = app.emit_to(
                        &target_label,
                        "d0://drag-over",
                        DragOverPayload {
                            active: true,
                            x: position.x / scale,
                            y: position.y / scale,
                            count: paths.len(),
                            mode_label: mode_label.to_string(),
                        },
                    );
                }
                DragDropEvent::Over { position } => {
                    let count = rt.inner.lock().map(|g| g.pending_drag_count).unwrap_or(1);
                    #[cfg(windows)]
                    let _ = app.emit_to(
                        &target_label,
                        "d0://drag-over",
                        DragOverPayload {
                            active: true,
                            x: position.x / scale,
                            y: position.y / scale,
                            count,
                            mode_label: mode_label.to_string(),
                        },
                    );
                }
                DragDropEvent::Leave => {
                    let _ = app.emit_to(
                        &target_label,
                        "d0://drag-over",
                        DragOverPayload {
                            active: false,
                            x: 0.0,
                            y: 0.0,
                            count: 0,
                            mode_label: String::new(),
                        },
                    );
                }
                DragDropEvent::Drop { paths, position } => {
                    let _ = app.emit_to(
                        &target_label,
                        "d0://drag-over",
                        DragOverPayload {
                            active: false,
                            x: 0.0,
                            y: 0.0,
                            count: 0,
                            mode_label: String::new(),
                        },
                    );
                    #[cfg(windows)]
                    if drag_drop::INTERNAL_DRAG_ACTIVE.load(Ordering::SeqCst) {
                        rt.store
                            .append_event("drag_in_suppressed", "忽略内部 DoDragDrop 回落事件");
                        return;
                    }
                    let desktop_id = match rt.inner.lock() {
                        Ok(g) => g.active_desktop_id.clone(),
                        Err(_) => return,
                    };
                    if desktop_id.is_empty() {
                        return;
                    }
                    #[cfg(windows)]
                    let (dx, dy, transfer_mode) = (
                        position.x / scale,
                        position.y / scale,
                        if mods.alt {
                            TransferMode::Reference
                        } else if mods.shift {
                            TransferMode::Move
                        } else {
                            TransferMode::Copy
                        },
                    );
                    #[cfg(not(windows))]
                    let (dx, dy, transfer_mode) = (position.x, position.y, TransferMode::Copy);

                    if transfer_mode != TransferMode::Reference {
                        if let Ok(conflicts) = rt.store.detect_conflicts(&desktop_id, paths) {
                            if !conflicts.is_empty() {
                                let payload = DropConflictPayload {
                                    desktop_id,
                                    paths: paths
                                        .iter()
                                        .map(|p| p.to_string_lossy().to_string())
                                        .collect(),
                                    conflicts,
                                    drop_x: dx,
                                    drop_y: dy,
                                    mode: transfer_mode,
                                };
                                let _ = app.emit_to(&target_label, "d0://drop-conflict", payload);
                                return;
                            }
                        }
                    }
                    let _ = start_transfer_job(
                        app.clone(),
                        desktop_id,
                        paths.clone(),
                        dx,
                        dy,
                        transfer_mode,
                        ConflictPolicy::KeepBoth,
                        0,
                    );
                }
                _ => {}
            }
        }
    }
}

#[cfg(windows)]
fn install_desktop_host(
    app: &AppHandle,
    rt: &Arc<LabRuntime>,
    desktop: &WebviewWindow,
    mode: HostMode,
) -> Result<host::HostModeReport, String> {
    let app_ev = app.clone();
    let store_ev = rt.store.clone();
    let rt_ev = rt.clone();
    host::install(
        desktop,
        mode,
        Arc::new(move |ev| {
            store_ev.append_event(&ev.kind, &ev.detail);
            if ev.kind == "taskbar_created" {
                let visible = rt_ev
                    .inner
                    .lock()
                    .ok()
                    .is_some_and(|g| g.desktop_running && g.desktop_visible);
                if visible {
                    host::set_native_desktop_icons_suppressed(true);
                }
            }
            if let Some(after) = ev.shell_after {
                if let Ok(mut g) = rt_ev.inner.lock() {
                    g.shell_hierarchy = after;
                }
                emit_state(&app_ev);
            }
        }),
    )
}

#[cfg(windows)]
fn spawn_we_liveness_watchdog(app: AppHandle, rt: Arc<LabRuntime>, we_hwnd_raw: isize) {
    if we_hwnd_raw == 0 {
        return;
    }
    let my_gen = rt.we_watchdog_gen.fetch_add(1, Ordering::SeqCst) + 1;
    std::thread::spawn(move || {
        loop {
            std::thread::sleep(Duration::from_millis(500));
            if rt.we_watchdog_gen.load(Ordering::SeqCst) != my_gen {
                break;
            }
            let still_tracking = rt.inner.lock().ok().is_some_and(|g| {
                g.desktop_running
                    && g.desktop_visible
                    && g.we_active.active
                    && g.we_active.hwnd_raw == Some(we_hwnd_raw)
            });
            if !still_tracking {
                break;
            }
            if we_host::is_we_play_window_alive(we_hwnd_raw) {
                continue;
            }
            if rt.we_watchdog_gen.load(Ordering::SeqCst) != my_gen {
                break;
            }
            // Wallpaper Engine exited or closed its playback window externally:
            // immediately exit transparent passthrough so native desktop never leaks through,
            // keep native Windows desktop icons shielded, and refresh static fallback wallpaper.
            let fresh_sys_wp = wallpaper::read_system_wallpaper();
            let mut cleared = false;
            if let Ok(mut g) = rt.inner.lock() {
                if g.we_active.active && g.we_active.hwnd_raw == Some(we_hwnd_raw) {
                    g.we_active = WeActiveState::default();
                    g.wallpaper = fresh_sys_wp;
                    cleared = true;
                }
            }
            if cleared {
                host::set_native_desktop_icons_suppressed(true);
                if let Some(desktop) = current_desktop_window(&app) {
                    let _ = app.run_on_main_thread(move || {
                        host::set_linked_wallpaper(&desktop, None);
                    });
                }
                rt.store.append_event(
                    "we_external_exit",
                    "检测到 Wallpaper Engine 已退出，已自动切回静态背景并屏蔽原桌面图标",
                );
                emit_state(&app);
                emit_toast(&app, "Wallpaper Engine 已退出，已自动切换为静态壁纸");
            }
            break;
        }
    });
}

#[cfg(windows)]
async fn close_we_window_cleanly(app: &AppHandle, rt: &Arc<LabRuntime>) -> WeCloseReport {
    rt.we_watchdog_gen.fetch_add(1, Ordering::SeqCst);
    if let Ok(mut g) = rt.inner.lock() {
        g.we_active = WeActiveState::default();
    }
    emit_state(app);

    if let Some(desktop) = current_desktop_window(app) {
        let _ = run_on_ui_async(app, move || {
            host::set_linked_wallpaper(&desktop, None);
        })
        .await;
    }

    match we_library::detect_running_we_exe() {
        Some((_, exe)) => {
            tauri::async_runtime::spawn_blocking(move || we_host::close_named_window(&exe))
                .await
                .unwrap_or_else(|_e| WeCloseReport {
                    command_line: String::new(),
                    closed_cleanly: false,
                    residual_window: we_host::find_we_play_window(we_host::ORBIT_WE_WINDOW_NAME),
                    elapsed_ms: 0,
                })
        }
        None => WeCloseReport {
            command_line: String::new(),
            closed_cleanly: we_host::find_we_play_window(we_host::ORBIT_WE_WINDOW_NAME).is_none(),
            residual_window: we_host::find_we_play_window(we_host::ORBIT_WE_WINDOW_NAME),
            elapsed_ms: 0,
        },
    }
}

/// Synchronizes the visible desktop wallpaper layer with the active desktop's saved config.
/// Uses `wallpaper_switch_gen` to discard stale async WE launches during rapid desktop switching.
#[cfg(windows)]
async fn sync_active_desktop_wallpaper_async(app: AppHandle) {
    let Some(rt) = app
        .try_state::<Arc<LabRuntime>>()
        .map(|s| s.inner().clone())
    else {
        return;
    };
    let my_gen = rt.wallpaper_switch_gen.fetch_add(1, Ordering::SeqCst) + 1;

    let (desktop_running, desktop_visible, active_id, current_we) = match rt.inner.lock() {
        Ok(g) => (
            g.desktop_running,
            g.desktop_visible,
            g.active_desktop_id.clone(),
            g.we_active.clone(),
        ),
        Err(_) => return,
    };

    if !desktop_running || !desktop_visible || active_id.is_empty() {
        if current_we.active
            || we_host::find_we_play_window(we_host::ORBIT_WE_WINDOW_NAME).is_some()
        {
            let report = close_we_window_cleanly(&app, &rt).await;
            rt.store.append_event(
                "we_stop",
                format!(
                    "hidden/empty closed_cleanly={} ms={}",
                    report.closed_cleanly, report.elapsed_ms
                ),
            );
        } else if let Some(desktop) = current_desktop_window(&app) {
            let _ = run_on_ui_async(&app, move || {
                host::set_linked_wallpaper(&desktop, None);
            })
            .await;
        }
        emit_state(&app);
        return;
    }

    let wp_cfg = rt
        .store
        .get_desktop_wallpaper(&active_id)
        .unwrap_or_default();
    if wp_cfg.source != "wallpaper_engine" {
        if current_we.active
            || we_host::find_we_play_window(we_host::ORBIT_WE_WINDOW_NAME).is_some()
        {
            let report = close_we_window_cleanly(&app, &rt).await;
            rt.store.append_event(
                "we_stop",
                format!(
                    "切换至静态桌面({}), closed_cleanly={} ms={}",
                    wp_cfg.summary(),
                    report.closed_cleanly,
                    report.elapsed_ms
                ),
            );
        } else {
            if let Ok(mut g) = rt.inner.lock() {
                g.we_active = WeActiveState::default();
            }
            if let Some(desktop) = current_desktop_window(&app) {
                let _ = run_on_ui_async(&app, move || {
                    host::set_linked_wallpaper(&desktop, None);
                })
                .await;
            }
            emit_state(&app);
        }
        return;
    }

    let Some(project_json) = wp_cfg
        .we_project_json
        .clone()
        .filter(|p| !p.trim().is_empty())
    else {
        let _ = close_we_window_cleanly(&app, &rt).await;
        if let Ok(mut g) = rt.inner.lock() {
            g.we_active.error = Some("当前桌面未绑定有效的 Wallpaper Engine 作品".to_string());
        }
        emit_state(&app);
        return;
    };

    let title = wp_cfg
        .we_title
        .clone()
        .unwrap_or_else(|| "动态壁纸".to_string());
    let kind = wp_cfg
        .we_kind
        .clone()
        .unwrap_or_else(|| "scene".to_string());

    // Zero-flicker reuse if the exact same project is already playing in our named window.
    if current_we.active
        && current_we.project_json.eq_ignore_ascii_case(&project_json)
        && we_host::find_we_play_window(we_host::ORBIT_WE_WINDOW_NAME).is_some()
    {
        if let (Some(desktop), Some(raw)) = (current_desktop_window(&app), current_we.hwnd_raw) {
            let _ = run_on_ui_async(&app, move || {
                host::set_linked_wallpaper(
                    &desktop,
                    Some(windows::Win32::Foundation::HWND(raw as _)),
                );
            })
            .await;
        }
        emit_state(&app);
        return;
    }

    // Check WE availability and project file without blocking desktop switch.
    if !std::path::Path::new(&project_json).is_file() {
        let _ = close_we_window_cleanly(&app, &rt).await;
        if let Ok(mut g) = rt.inner.lock() {
            g.we_active.error = Some(format!(
                "动态壁纸文件不可用（可能磁盘离线）: {project_json}"
            ));
        }
        emit_state(&app);
        return;
    }
    let Some((_pid, exe)) = we_library::detect_running_we_exe() else {
        let _ = close_we_window_cleanly(&app, &rt).await;
        if let Ok(mut g) = rt.inner.lock() {
            g.we_active.error =
                Some("未检测到运行中的 Wallpaper Engine，已回退到静态预览".to_string());
        }
        emit_state(&app);
        return;
    };

    // Temporarily render opaque fallback while WE spawns/loads.
    if let Ok(mut g) = rt.inner.lock() {
        g.we_active.active = false;
        g.we_active.error = None;
    }
    emit_state(&app);

    let Some(desktop) = current_desktop_window(&app) else {
        return;
    };
    let wa = host::primary_work_area();
    let project_spawn = project_json.clone();
    let exe_spawn = exe.clone();
    let open_res = tauri::async_runtime::spawn_blocking(move || {
        we_host::open_in_window_spawn(&exe_spawn, &project_spawn, wa)
    })
    .await
    .map_err(|e| e.to_string())
    .and_then(|r| r);

    // Discard stale result if user already switched desktops or hid desktop.
    let still_visible = rt.inner.lock().map(|g| g.desktop_visible).unwrap_or(false);
    if rt.wallpaper_switch_gen.load(Ordering::SeqCst) != my_gen || !still_visible {
        if !still_visible {
            let _ = tauri::async_runtime::spawn_blocking(move || we_host::close_named_window(&exe))
                .await;
        }
        return;
    }

    match open_res {
        Ok((mut open_report, clean_project)) => {
            let we_raw = open_report.window.hwnd_raw;
            let desktop_ui = desktop.clone();
            let styled = run_on_ui_async(&app, move || {
                let desk_hwnd = desktop_ui.hwnd().ok()?;
                let we_hwnd = windows::Win32::Foundation::HWND(we_raw as _);
                let updated = we_host::apply_embedded_style_and_position(we_hwnd, desk_hwnd, wa);
                host::set_linked_wallpaper(&desktop_ui, Some(we_hwnd));
                updated
            })
            .await
            .ok()
            .flatten();
            if let Some(updated) = styled {
                open_report.window = updated;
            }
            if let Ok(mut g) = rt.inner.lock() {
                g.we_active = WeActiveState {
                    active: true,
                    title: title.clone(),
                    kind: kind.clone(),
                    project_json: clean_project,
                    hwnd: Some(open_report.window.hwnd.clone()),
                    window_class: Some(open_report.window.class_name.clone()),
                    pid: Some(open_report.window.pid),
                    hwnd_raw: Some(open_report.window.hwnd_raw),
                    error: None,
                };
            }
            rt.store.append_event(
                "we_apply",
                format!(
                    "desktop={active_id} title={title} kind={kind} hwnd={} ms={}",
                    open_report.window.hwnd, open_report.elapsed_ms
                ),
            );
            spawn_we_liveness_watchdog(app.clone(), rt.clone(), open_report.window.hwnd_raw);
            emit_state(&app);
        }
        Err(err) => {
            if let Ok(mut g) = rt.inner.lock() {
                g.we_active = WeActiveState {
                    active: false,
                    error: Some(err.clone()),
                    ..Default::default()
                };
            }
            rt.store
                .append_event("we_apply_error", format!("{active_id}: {err}"));
            emit_state(&app);
        }
    }
}

async fn switch_desktop_async(
    app: AppHandle,
    desktop_id: String,
) -> Result<LabStatePayload, String> {
    let rt = app
        .try_state::<Arc<LabRuntime>>()
        .ok_or("文件桌面运行时未初始化")?
        .inner()
        .clone();
    let meta = rt.store.get_desktop_meta(&desktop_id)?;
    let (prev_desktop_id, changed) = {
        let mut guard = rt.inner.lock().map_err(|e| e.to_string())?;
        let prev = guard.active_desktop_id.clone();
        let was_same = prev == desktop_id;
        guard.active_desktop_id = desktop_id.clone();
        // Reset active WE flag when switching to a non-WE desktop to prevent flashing native desktop.
        if wp_is_different_from_active(&meta.wallpaper, &guard.we_active) {
            guard.we_active.active = false;
        }
        (prev, !was_same)
    };
    if changed {
        rt.store
            .invalidate_pending_deletes_for_desktop(&prev_desktop_id);
        rt.store.save_active_desktop_id(&desktop_id);
        rt.store.append_event(
            "switch_desktop",
            format!(
                "切换至 {} ({}) · 壁纸={}",
                desktop_id, meta.name, meta.wallpaper_summary
            ),
        );
    } else {
        rt.store.save_active_desktop_id(&desktop_id);
    }
    let payload = rt.snapshot()?;
    let _ = app.emit("d0://state-changed", &payload);
    emit_toast(&app, format!("已切换到「{}」", meta.name));

    #[cfg(windows)]
    sync_active_desktop_wallpaper_async(app.clone()).await;

    rt.snapshot()
}

fn wp_is_different_from_active(cfg: &DesktopWallpaperConfig, we_active: &WeActiveState) -> bool {
    if !we_active.active {
        return false;
    }
    if cfg.source != "wallpaper_engine" {
        return true;
    }
    match cfg.we_project_json.as_deref() {
        Some(pj) => !pj.eq_ignore_ascii_case(&we_active.project_json),
        None => true,
    }
}

async fn set_desktop_visible_async(
    app: AppHandle,
    visible: bool,
) -> Result<LabStatePayload, String> {
    let rt = app
        .try_state::<Arc<LabRuntime>>()
        .ok_or("文件桌面运行时未初始化")?
        .inner()
        .clone();
    let (running, mode) = {
        let g = rt.inner.lock().map_err(|e| e.to_string())?;
        (g.desktop_running, g.host_mode)
    };
    if visible && !running {
        return Box::pin(start_orbit_desktop_async(app)).await;
    }
    let Some(desktop) = current_desktop_window(&app) else {
        if !visible {
            if let Ok(mut g) = rt.inner.lock() {
                g.desktop_visible = false;
                g.quickpick_visible = false;
            }
            emit_state(&app);
            return rt.snapshot();
        }
        return Err("文件桌面窗口不可用".to_string());
    };
    #[cfg(windows)]
    {
        if visible {
            let desktop_ui = desktop.clone();
            let report =
                run_on_ui_async(&app, move || host::show_desktop_in_mode(&desktop_ui, mode))
                    .await??;
            {
                let mut guard = rt.inner.lock().map_err(|e| e.to_string())?;
                guard.desktop_visible = true;
                guard.owner_hwnd = report.owner_hwnd;
            }
            rt.store
                .append_event("desktop_show", format!("恢复显示 ({})", report.note));
            host::set_native_desktop_icons_suppressed(true);
            emit_state(&app);
            sync_taskbar_policy(&app);
            sync_active_desktop_wallpaper_async(app.clone()).await;
        } else {
            rt.we_watchdog_gen.fetch_add(1, Ordering::SeqCst);
            {
                let mut guard = rt.inner.lock().map_err(|e| e.to_string())?;
                guard.desktop_visible = false;
                guard.quickpick_visible = false;
                guard.we_active = WeActiveState::default();
            }
            host::set_native_desktop_icons_suppressed(false);
            emit_state(&app);
            let qp_opt = app.get_webview_window(QUICKPICK_LABEL);
            let desktop_ui = desktop.clone();
            let _ = run_on_ui_async(&app, move || {
                host::set_linked_wallpaper(&desktop_ui, None);
                host::hide_desktop(&desktop_ui);
                if let Some(qp) = qp_opt {
                    let _ = qp.hide();
                }
            })
            .await;
            let _ = close_we_window_cleanly(&app, &rt).await;
            rt.store.append_event(
                "desktop_hide",
                "隐藏文件桌面，返回 Windows 原桌面（已清理动态壁纸播放窗）",
            );
            sync_taskbar_policy(&app);
        }
    }
    rt.snapshot()
}

#[cfg(windows)]
async fn set_host_mode_async(
    app: AppHandle,
    mode: HostMode,
) -> Result<host::HostModeReport, String> {
    let rt = app
        .try_state::<Arc<LabRuntime>>()
        .ok_or("文件桌面运行时未初始化")?
        .inner()
        .clone();

    if rt
        .mode_switching
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err("正在切换宿主模式，请稍候".to_string());
    }
    let _switch_guard = ModeSwitchGuard(rt.mode_switching.clone());

    let (running, embedded_mode, prev_mode, prev_owner, prev_label, next_gen) = {
        let guard = rt.inner.lock().map_err(|e| e.to_string())?;
        (
            guard.desktop_running,
            guard.embedded_mode,
            guard.host_mode,
            guard.owner_hwnd.clone(),
            guard.desktop_label.clone(),
            guard.desktop_generation + 1,
        )
    };

    if !running || app.get_webview_window(&prev_label).is_none() {
        {
            let mut guard = rt.inner.lock().map_err(|e| e.to_string())?;
            guard.host_mode = mode;
            if mode != HostMode::TempOverlay {
                guard.last_non_overlay_mode = mode;
            }
            guard.owner_hwnd = None;
        }
        rt.store.save_host_mode_pref(mode.label());
        rt.store.append_event(
            "host_mode_pref",
            format!("已保存启动前宿主模式偏好: {}", mode.label()),
        );
        emit_state(&app);
        return Ok(host::HostModeReport {
            mode,
            owner_hwnd: None,
            work_area: host::primary_work_area().into(),
            note: "已保存宿主模式偏好，将在启动 Orbit Desktop 时生效".to_string(),
        });
    }

    let needs_recreate =
        (prev_mode == HostMode::ShellOwned || prev_owner.is_some()) && mode != HostMode::ShellOwned;

    let report = if needs_recreate {
        let new_label = format!("d0-desktop-{next_gen}");
        let app_build = app.clone();
        let webview_dir = if embedded_mode {
            None
        } else {
            Some(rt.store.webview_data_dir())
        };
        let label_build = new_label.clone();
        let new_win = tauri::async_runtime::spawn_blocking(move || {
            build_desktop_window(&app_build, webview_dir, &label_build)
        })
        .await
        .map_err(|e| e.to_string())??;

        let old_win = app.get_webview_window(&prev_label);
        let app_ui = app.clone();
        let rt_ui = rt.clone();
        let new_win_ui = new_win.clone();
        let old_win_ui = old_win.clone();
        let install_res = run_on_ui_async(&app, move || -> Result<host::HostModeReport, String> {
            let report = install_desktop_host(&app_ui, &rt_ui, &new_win_ui, mode)?;
            if let Ok(g) = rt_ui.inner.lock() {
                if g.we_active.active {
                    if let Some(raw) = g.we_active.hwnd_raw {
                        host::set_linked_wallpaper(
                            &new_win_ui,
                            Some(windows::Win32::Foundation::HWND(raw as _)),
                        );
                    }
                }
            }
            if let Some(ref old) = old_win_ui {
                host::uninstall(old);
                host::hide_desktop(old);
            }
            Ok(report)
        })
        .await?;

        let report = match install_res {
            Ok(report) => report,
            Err(err) => {
                let _ = tauri::async_runtime::spawn_blocking(move || {
                    let _ = new_win.destroy();
                })
                .await;
                return Err(err);
            }
        };

        {
            let mut guard = rt.inner.lock().map_err(|e| e.to_string())?;
            guard.desktop_generation = next_gen;
            guard.desktop_label = new_label.clone();
            guard.host_mode = mode;
            if mode != HostMode::TempOverlay {
                guard.last_non_overlay_mode = mode;
            }
            guard.desktop_visible = true;
            guard.owner_hwnd = report.owner_hwnd.clone();
            guard.shell_hierarchy = host::probe_shell_hierarchy();
        }
        rt.store.save_host_mode_pref(mode.label());
        rt.store.append_event(
            "desktop_recreated",
            format!("已异步重建干净窗口 {new_label} 以恢复 Win+D 层级状态（旧窗口 {prev_label} 已销毁）"),
        );

        if let Some(old) = old_win {
            let _ = tauri::async_runtime::spawn_blocking(move || {
                let _ = old.destroy();
            })
            .await;
        }
        report
    } else {
        let desktop = app
            .get_webview_window(&prev_label)
            .ok_or("文件桌面窗口不可用")?;
        let report = run_on_ui_async(&app, move || host::apply_mode(&desktop, mode)).await??;
        {
            let mut guard = rt.inner.lock().map_err(|e| e.to_string())?;
            guard.host_mode = mode;
            if mode != HostMode::TempOverlay {
                guard.last_non_overlay_mode = mode;
            }
            guard.desktop_visible = true;
            guard.owner_hwnd = report.owner_hwnd.clone();
            guard.shell_hierarchy = host::probe_shell_hierarchy();
        }
        rt.store.save_host_mode_pref(mode.label());
        report
    };

    rt.store
        .append_event("host_mode", format!("{} -> {}", mode.label(), report.note));
    sync_taskbar_policy(&app);
    emit_state(&app);
    let label = match mode {
        HostMode::BottomLayer => "独立底层桌面（推荐）",
        HostMode::ShellOwned => "挂载到系统桌面（实验）",
        HostMode::TempOverlay => "临时置前全屏（应急）",
    };
    emit_toast(&app, format!("已切换: {label}"));
    Ok(report)
}

async fn ensure_quickpick_window_async(app: &AppHandle) -> Result<WebviewWindow, String> {
    if let Some(win) = app.get_webview_window(QUICKPICK_LABEL) {
        return Ok(win);
    }
    let rt = app
        .try_state::<Arc<LabRuntime>>()
        .ok_or("文件桌面运行时未初始化")?;
    let app_build = app.clone();
    let webview_dir = if rt.inner.lock().ok().is_some_and(|g| g.embedded_mode) {
        None
    } else {
        Some(rt.store.webview_data_dir())
    };
    tauri::async_runtime::spawn_blocking(move || {
        let mut builder = WebviewWindowBuilder::new(
            &app_build,
            QUICKPICK_LABEL,
            WebviewUrl::App("file-desktop-d0.html?role=quickpick".into()),
        )
        .title("OrbitStart 快取")
        .inner_size(640.0, 420.0)
        .center()
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(true)
        .visible(false);
        if let Some(dir) = webview_dir {
            builder = builder.data_directory(dir);
        }
        builder
            .build()
            .map_err(|e| format!("创建快取窗口失败: {e}"))
    })
    .await
    .map_err(|e| e.to_string())?
}

async fn toggle_quickpick_async(app: AppHandle, show: Option<bool>) -> Result<bool, String> {
    let rt = app
        .try_state::<Arc<LabRuntime>>()
        .ok_or("文件桌面运行时未初始化")?
        .inner()
        .clone();
    let current = rt
        .inner
        .lock()
        .map_err(|e| e.to_string())?
        .quickpick_visible;
    let next = show.unwrap_or(!current);
    if next {
        let win = ensure_quickpick_window_async(&app).await?;
        let _ = run_on_ui_async(&app, move || {
            let _ = win.center();
            let _ = win.show();
            let _ = win.set_focus();
        })
        .await;
    } else if let Some(win) = app.get_webview_window(QUICKPICK_LABEL) {
        let _ = run_on_ui_async(&app, move || {
            let _ = win.hide();
        })
        .await;
    }
    rt.inner
        .lock()
        .map_err(|e| e.to_string())?
        .quickpick_visible = next;
    rt.store
        .append_event("quickpick", format!("visible={next}"));
    emit_state(&app);
    Ok(next)
}

fn toggle_show_or_overlay(app: &AppHandle) {
    let Some(rt) = app.try_state::<Arc<LabRuntime>>() else {
        return;
    };
    #[cfg(windows)]
    {
        let (visible, mode, fallback_mode) = match rt.inner.lock() {
            Ok(g) => (g.desktop_visible, g.host_mode, g.last_non_overlay_mode),
            Err(_) => return,
        };
        let app_c = app.clone();
        tauri::async_runtime::spawn(async move {
            if !visible {
                let _ = set_desktop_visible_async(app_c, true).await;
            } else if mode == HostMode::TempOverlay {
                let _ = set_host_mode_async(app_c, fallback_mode).await;
            } else {
                let _ = set_host_mode_async(app_c, HostMode::TempOverlay).await;
            }
        });
    }
}

fn reveal_in_explorer(path: &std::path::Path) -> Result<(), String> {
    #[cfg(windows)]
    {
        let clean = fs_ops::strip_verbatim_prefix(path);
        std::process::Command::new("explorer.exe")
            .arg(clean)
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("打开资源管理器失败: {e}"))
    }
    #[cfg(not(windows))]
    {
        let _ = path;
        Err("仅支持 Windows".to_string())
    }
}

fn reveal_item_select_in_explorer(path: &std::path::Path) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let clean = fs_ops::strip_verbatim_prefix(path);
        if !clean.exists() {
            return Err(format!("路径不存在: {}", clean.display()));
        }
        std::process::Command::new("explorer.exe")
            .raw_arg(format!("/select,\"{}\"", clean.display()))
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("打开资源管理器并定位失败: {e}"))
    }
    #[cfg(not(windows))]
    {
        let _ = path;
        Err("仅支持 Windows".to_string())
    }
}

fn open_with_shell(path: &std::path::Path) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let clean = fs_ops::strip_verbatim_prefix(path);
        std::process::Command::new("cmd.exe")
            .args(["/C", "start", "", &clean.to_string_lossy()])
            .creation_flags(0x0800_0000)
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("打开文件失败: {e}"))
    }
    #[cfg(not(windows))]
    {
        let _ = path;
        Err("仅支持 Windows".to_string())
    }
}

pub(crate) fn shutdown_all(app: &AppHandle) {
    #[cfg(desktop)]
    {
        let embedded = app
            .try_state::<Arc<LabRuntime>>()
            .is_some_and(|rt| rt.inner.lock().ok().is_some_and(|g| g.embedded_mode));
        if embedded {
            unregister_embedded_hotkeys(app);
        }
    }
    #[cfg(windows)]
    {
        if let Some(rt) = app.try_state::<Arc<LabRuntime>>() {
            if let Ok(map) = rt.active_transfers.lock() {
                for flag in map.values() {
                    flag.store(true, Ordering::Relaxed);
                }
            }
            let had_we = rt.inner.lock().ok().is_some_and(|g| g.we_active.active);
            if had_we || we_host::find_we_play_window(we_host::ORBIT_WE_WINDOW_NAME).is_some() {
                if let Some((_, exe)) = we_library::detect_running_we_exe() {
                    let _ = we_host::close_named_window(&exe);
                }
            }
            rt.taskbar.shutdown();
        }
        host::set_native_desktop_icons_suppressed(false);
        host::shutdown();
    }
}

fn start_transfer_job(
    app: AppHandle,
    desktop_id: String,
    paths: Vec<PathBuf>,
    drop_x: f64,
    drop_y: f64,
    mode: TransferMode,
    conflict_policy: ConflictPolicy,
    chunk_delay_ms: u64,
) -> String {
    let job_id = format!("tx-{}", fs_ops::now_ms());
    let cancel_flag = Arc::new(AtomicBool::new(false));
    if let Some(rt) = app.try_state::<Arc<LabRuntime>>() {
        if let Ok(mut map) = rt.active_transfers.lock() {
            map.insert(job_id.clone(), cancel_flag.clone());
        }
    }

    let ret_job_id = job_id.clone();
    std::thread::spawn(move || {
        let Some(rt) = app
            .try_state::<Arc<LabRuntime>>()
            .map(|s| s.inner().clone())
        else {
            return;
        };
        let app_ev = app.clone();
        let res = rt.store.apply_transfer_batch(
            &job_id,
            &desktop_id,
            &paths,
            drop_x,
            drop_y,
            mode,
            conflict_policy,
            &cancel_flag,
            chunk_delay_ms,
            |progress| {
                let _ = app_ev.emit("d0://transfer-progress", progress);
            },
        );
        if let Ok(mut map) = rt.active_transfers.lock() {
            map.remove(&job_id);
        }
        match res {
            Ok(progress) => {
                let done = progress.items.iter().filter(|i| i.status == "done").count();
                let skipped = progress
                    .items
                    .iter()
                    .filter(|i| i.status == "skipped")
                    .count();
                let errs = progress
                    .items
                    .iter()
                    .filter(|i| i.status == "error")
                    .count();
                rt.store.append_event(
                    "transfer_job",
                    format!(
                        "job={job_id} status={} done={done} skipped={skipped} err={errs}",
                        progress.status
                    ),
                );
                let msg = match progress.status.as_str() {
                    "cancelled" => format!("已取消传输（完成 {done} 项）"),
                    "failed" => format!("传输完成（成功 {done} · 跳过 {skipped} · 失败 {errs}）"),
                    _ => format!("已处理 {done} 项（跳过 {skipped}）"),
                };
                emit_toast(&app, msg);
            }
            Err(err) => {
                rt.store.append_event("transfer_error", err.clone());
                emit_toast(&app, format!("传输失败: {err}"));
            }
        }
        emit_state(&app);
    });
    ret_job_id
}

#[cfg(windows)]
async fn we_apply_wallpaper_async(
    app: AppHandle,
    project_json: String,
    title: String,
    kind: String,
    desktop_id: Option<String>,
    workshop_id: Option<String>,
    preview_path: Option<String>,
) -> Result<WeOpenReport, String> {
    let rt = app
        .try_state::<Arc<LabRuntime>>()
        .ok_or("文件桌面运行时未初始化")?
        .inner()
        .clone();
    let (running, visible, active_id) = {
        let g = rt.inner.lock().map_err(|e| e.to_string())?;
        (
            g.desktop_running,
            g.desktop_visible,
            g.active_desktop_id.clone(),
        )
    };
    let target_desktop_id = desktop_id.unwrap_or_else(|| active_id.clone());

    let clean_pj_for_cfg = fs_ops::strip_verbatim_prefix(std::path::Path::new(&project_json))
        .to_string_lossy()
        .to_string();
    let resolved_preview = preview_path.or_else(|| {
        wallpaper::resolve_we_preview_path(std::path::Path::new(&clean_pj_for_cfg))
            .map(|p| p.to_string_lossy().to_string())
    });

    // Persist per-desktop wallpaper binding FIRST.
    let target_meta = rt.store.set_desktop_wallpaper(
        &target_desktop_id,
        DesktopWallpaperConfig {
            source: "wallpaper_engine".to_string(),
            local_path: None,
            position: "fill".to_string(),
            background_color: "#0F172A".to_string(),
            we_project_json: Some(clean_pj_for_cfg.clone()),
            we_title: Some(title.clone()),
            we_kind: Some(kind.clone()),
            we_workshop_id: workshop_id,
            we_preview_path: resolved_preview,
        },
    )?;

    if !running
        || !visible
        || target_desktop_id != active_id
        || current_desktop_window(&app).is_none()
    {
        emit_state(&app);
        emit_toast(
            &app,
            if !running || !visible {
                format!(
                    "已为「{}」绑定动态壁纸「{title}」，启动 Orbit Desktop 后自动播放",
                    target_meta.name
                )
            } else {
                format!(
                    "已为「{}」绑定动态壁纸「{title}」，切换过去时自动播放",
                    target_meta.name
                )
            },
        );
        return Ok(WeOpenReport {
            window: we_host::WeWindowMatch {
                hwnd_raw: 0,
                hwnd: if !running || !visible {
                    "bound-stopped".to_string()
                } else {
                    "bound-inactive".to_string()
                },
                pid: 0,
                class_name: String::new(),
                title,
                visible: false,
                is_tool_window: true,
                has_app_window: false,
            },
            original_class: String::new(),
            original_title: String::new(),
            original_tool_window: true,
            original_app_window: false,
            command_line: String::new(),
            elapsed_ms: 0,
        });
    }

    let Some((_pid, exe)) = we_library::detect_running_we_exe() else {
        emit_state(&app);
        return Err("已保存桌面绑定，但未检测到运行中的 Wallpaper Engine".to_string());
    };
    let desktop = current_desktop_window(&app).ok_or("文件桌面窗口不可用")?;
    let wa = host::primary_work_area();

    let project_for_spawn = clean_pj_for_cfg.clone();
    let exe_for_spawn = exe.clone();
    let (mut open_report, clean_project) = tauri::async_runtime::spawn_blocking(move || {
        we_host::open_in_window_spawn(&exe_for_spawn, &project_for_spawn, wa)
    })
    .await
    .map_err(|e| e.to_string())??;

    let we_raw = open_report.window.hwnd_raw;
    let desktop_ui = desktop.clone();
    let styled = run_on_ui_async(&app, move || {
        let desk_hwnd = desktop_ui.hwnd().ok()?;
        let we_hwnd = windows::Win32::Foundation::HWND(we_raw as _);
        let updated = we_host::apply_embedded_style_and_position(we_hwnd, desk_hwnd, wa);
        host::set_linked_wallpaper(&desktop_ui, Some(we_hwnd));
        updated
    })
    .await?;
    if let Some(updated) = styled {
        open_report.window = updated;
    }

    {
        let mut g = rt.inner.lock().map_err(|e| e.to_string())?;
        g.desktop_visible = true;
        g.we_active = WeActiveState {
            active: true,
            title: title.clone(),
            kind: kind.clone(),
            project_json: clean_project,
            hwnd: Some(open_report.window.hwnd.clone()),
            window_class: Some(open_report.window.class_name.clone()),
            pid: Some(open_report.window.pid),
            hwnd_raw: Some(open_report.window.hwnd_raw),
            error: None,
        };
    }
    rt.store.append_event(
        "we_apply",
        format!(
            "desktop={target_desktop_id} title={title} kind={kind} hwnd={} ms={}",
            open_report.window.hwnd, open_report.elapsed_ms
        ),
    );
    spawn_we_liveness_watchdog(app.clone(), rt.clone(), open_report.window.hwnd_raw);
    emit_state(&app);
    emit_toast(
        &app,
        format!("已为「{}」挂载动态壁纸: {title}", target_meta.name),
    );
    Ok(open_report)
}

#[cfg(windows)]
async fn we_stop_wallpaper_async(
    app: AppHandle,
    clear_binding: bool,
) -> Result<WeCloseReport, String> {
    let rt = app
        .try_state::<Arc<LabRuntime>>()
        .ok_or("文件桌面运行时未初始化")?
        .inner()
        .clone();

    if clear_binding {
        let active_id = rt
            .inner
            .lock()
            .map_err(|e| e.to_string())?
            .active_desktop_id
            .clone();
        if !active_id.is_empty() {
            let _ = rt
                .store
                .set_desktop_wallpaper(&active_id, DesktopWallpaperConfig::default());
        }
    }

    let report = close_we_window_cleanly(&app, &rt).await;
    rt.store.append_event(
        "we_stop",
        format!(
            "closed_cleanly={} residual={} ms={} clear_binding={clear_binding}",
            report.closed_cleanly,
            report.residual_window.is_some(),
            report.elapsed_ms
        ),
    );
    emit_state(&app);
    emit_toast(&app, "已停止动态壁纸并恢复静态背景");
    Ok(report)
}

// ==================== WALLPAPER & WE COMMANDS ====================

#[cfg(windows)]
#[tauri::command]
pub(crate) async fn d0_get_wallpaper_image(
    rt: State<'_, Arc<LabRuntime>>,
    desktop_id: Option<String>,
) -> Result<WallpaperImagePayload, String> {
    let (active_id, sys_wp) = {
        let g = rt.inner.lock().map_err(|e| e.to_string())?;
        (g.active_desktop_id.clone(), g.wallpaper.clone())
    };
    let target_id = desktop_id.unwrap_or(active_id);
    let cfg = if target_id.is_empty() {
        DesktopWallpaperConfig::default()
    } else {
        rt.store
            .get_desktop_wallpaper(&target_id)
            .unwrap_or_default()
    };
    let payload = tauri::async_runtime::spawn_blocking(move || {
        wallpaper::load_wallpaper_image_data(&cfg, &sys_wp)
    })
    .await
    .map_err(|e| e.to_string())?;
    Ok(payload)
}

#[cfg(windows)]
#[tauri::command]
pub(crate) async fn d0_set_desktop_wallpaper(
    app: AppHandle,
    rt: State<'_, Arc<LabRuntime>>,
    desktop_id: String,
    config: DesktopWallpaperConfig,
) -> Result<DesktopMeta, String> {
    let meta = rt.store.set_desktop_wallpaper(&desktop_id, config)?;
    let is_active = rt
        .inner
        .lock()
        .map_err(|e| e.to_string())?
        .active_desktop_id
        == desktop_id;
    emit_state(&app);
    if is_active {
        sync_active_desktop_wallpaper_async(app.clone()).await;
    }
    emit_toast(
        &app,
        format!("已更新「{}」壁纸：{}", meta.name, meta.wallpaper_summary),
    );
    Ok(meta)
}

#[cfg(windows)]
#[tauri::command]
pub(crate) async fn d0_pick_local_wallpaper_image(
    app: AppHandle,
) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let picked = tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_title("选择本地壁纸图片")
            .add_filter("图片文件", &["jpg", "jpeg", "png", "webp", "bmp", "gif"])
            .blocking_pick_file()
            .map(|p| p.to_string())
    })
    .await
    .map_err(|e| e.to_string())?;
    Ok(picked)
}

#[cfg(windows)]
#[tauri::command]
pub(crate) async fn d0_refresh_system_wallpaper(
    app: AppHandle,
    rt: State<'_, Arc<LabRuntime>>,
) -> Result<SystemWallpaperInfo, String> {
    let wp = tauri::async_runtime::spawn_blocking(wallpaper::read_system_wallpaper)
        .await
        .map_err(|e| e.to_string())?;
    let lite = wp.without_data_url();
    if let Ok(mut g) = rt.inner.lock() {
        g.wallpaper = wp;
    }
    emit_state(&app);
    Ok(lite)
}

#[cfg(windows)]
#[tauri::command]
pub(crate) async fn d0_we_scan_library(
    app: AppHandle,
    rt: State<'_, Arc<LabRuntime>>,
    extra_dirs: Option<Vec<String>>,
) -> Result<LocalLibrarySnapshot, String> {
    let dirs = if let Some(d) = extra_dirs {
        rt.store.save_we_extra_dirs(&d);
        if let Ok(mut g) = rt.inner.lock() {
            g.we_extra_dirs = d.clone();
        }
        d
    } else {
        rt.inner
            .lock()
            .map(|g| g.we_extra_dirs.clone())
            .unwrap_or_default()
    };
    let snap =
        tauri::async_runtime::spawn_blocking(move || we_library::scan_local_library(&dirs, true))
            .await
            .map_err(|e| e.to_string())?;
    if let Ok(mut g) = rt.inner.lock() {
        g.we_discovery = Some(snap.discovery.clone());
    }
    rt.store.append_event(
        "we_scan",
        format!(
            "扫描完成: 共 {} 项，acf 记录 {} 项",
            snap.items.len(),
            snap.discovery.local_installed_manifest_count
        ),
    );
    emit_state(&app);
    Ok(snap)
}

#[cfg(windows)]
#[tauri::command]
pub(crate) async fn d0_we_apply_wallpaper(
    app: AppHandle,
    project_json: String,
    title: String,
    kind: String,
    desktop_id: Option<String>,
    workshop_id: Option<String>,
    preview_path: Option<String>,
) -> Result<WeOpenReport, String> {
    we_apply_wallpaper_async(
        app,
        project_json,
        title,
        kind,
        desktop_id,
        workshop_id,
        preview_path,
    )
    .await
}

#[cfg(windows)]
#[tauri::command]
pub(crate) async fn d0_we_stop_wallpaper(
    app: AppHandle,
    clear_binding: Option<bool>,
) -> Result<WeCloseReport, String> {
    we_stop_wallpaper_async(app, clear_binding.unwrap_or(true)).await
}

#[cfg(windows)]
#[tauri::command]
pub(crate) async fn d0_we_inspect_stack(app: AppHandle) -> Result<WeStackReport, String> {
    let desktop = current_desktop_window(&app).ok_or("文件桌面窗口不可用")?;
    let desktop_hwnd = desktop.hwnd().map_err(|e| e.to_string())?;
    let ref_hwnd = app
        .get_webview_window(CONTROL_LABEL)
        .or_else(|| app.get_webview_window("main"))
        .and_then(|w| w.hwnd().ok());
    let z_order = host::inspect_z_order(desktop_hwnd, ref_hwnd);
    let named_window_count = we_host::list_all_named_windows(we_host::ORBIT_WE_WINDOW_NAME).len();
    let processes = tauri::async_runtime::spawn_blocking(we_host::sample_we_and_orbit_processes)
        .await
        .map_err(|e| e.to_string())?;
    Ok(WeStackReport {
        z_order,
        processes,
        named_window_count,
    })
}

#[cfg(windows)]
#[tauri::command]
pub(crate) async fn d0_we_probe_get_wallpaper(
    rt: State<'_, Arc<LabRuntime>>,
) -> Result<GetWallpaperProbe, String> {
    let dirs = rt
        .inner
        .lock()
        .map(|g| g.we_extra_dirs.clone())
        .unwrap_or_default();
    let probe = tauri::async_runtime::spawn_blocking(move || {
        let discovery = we_library::discover_steam_libraries(&dirs);
        let we_dir = discovery.we_dir.as_deref().map(std::path::Path::new);
        we_library::probe_active_wallpaper(we_dir, discovery.running_we_exe.as_deref())
    })
    .await
    .map_err(|e| e.to_string())?;
    rt.store.append_event("we_probe", probe.note.clone());
    Ok(probe)
}

#[cfg(windows)]
#[tauri::command]
pub(crate) async fn d0_we_open_workshop_url(
    app: AppHandle,
    rt: State<'_, Arc<LabRuntime>>,
    input: String,
) -> Result<PendingWorkshopItem, String> {
    let Some(workshop_id) = we_library::parse_workshop_id(&input) else {
        return Err("无法识别创意工坊作品 ID，请粘贴 Steam 创意工坊链接或数字 ID".to_string());
    };
    let dirs = rt
        .inner
        .lock()
        .map(|g| g.we_extra_dirs.clone())
        .unwrap_or_default();
    let local_hit = we_library::find_local_workshop_project(&dirs, &workshop_id);
    let workshop_url =
        format!("https://steamcommunity.com/sharedfiles/filedetails/?id={workshop_id}");
    let steam_uri = format!("steam://url/CommunityFilePage/{workshop_id}");

    let item = if let Some(pj) = local_hit {
        PendingWorkshopItem {
            workshop_id: workshop_id.clone(),
            status: "ready".to_string(),
            workshop_url,
            steam_uri,
            project_json: Some(pj.to_string_lossy().to_string()),
            note: "本机已存在该作品文件，可直接应用到任意桌面".to_string(),
        }
    } else {
        let _ = we_library::open_workshop_page(&workshop_id);
        let app_poll = app.clone();
        let rt_poll = rt.inner().clone();
        let wid_poll = workshop_id.clone();
        let dirs_poll = dirs.clone();
        std::thread::spawn(move || {
            for _ in 0..36 {
                std::thread::sleep(Duration::from_secs(5));
                if let Some(pj) = we_library::find_local_workshop_project(&dirs_poll, &wid_poll) {
                    if let Ok(mut g) = rt_poll.inner.lock() {
                        if let Some(slot) = g
                            .we_pending_workshop
                            .iter_mut()
                            .find(|it| it.workshop_id == wid_poll)
                        {
                            slot.status = "ready".to_string();
                            slot.project_json = Some(pj.to_string_lossy().to_string());
                            slot.note = "已检测到本机下载就绪，可接续绑定".to_string();
                        }
                    }
                    rt_poll.store.append_event(
                        "we_workshop_ready",
                        format!("创意工坊作品 {wid_poll} 已下载就绪"),
                    );
                    emit_state(&app_poll);
                    break;
                }
            }
        });
        PendingWorkshopItem {
            workshop_id: workshop_id.clone(),
            status: "waiting_download".to_string(),
            workshop_url,
            steam_uri,
            project_json: None,
            note: "本机尚未下载，已打开 Steam 创意工坊页面并开始低频监听下载就绪".to_string(),
        }
    };

    if let Ok(mut g) = rt.inner.lock() {
        g.we_pending_workshop
            .retain(|p| p.workshop_id != workshop_id);
        g.we_pending_workshop.insert(0, item.clone());
    }
    rt.store
        .append_event("we_workshop", format!("{workshop_id} -> {}", item.status));
    emit_state(&app);
    Ok(item)
}

#[cfg(windows)]
#[tauri::command]
pub(crate) async fn d0_we_start_steam_openid(
    app: AppHandle,
    rt: State<'_, Arc<LabRuntime>>,
) -> Result<SteamAuthState, String> {
    let result = tauri::async_runtime::spawn_blocking(we_library::start_steam_openid_login)
        .await
        .map_err(|e| e.to_string())??;
    if let Ok(mut g) = rt.inner.lock() {
        g.we_steam_auth = result.clone();
    }
    rt.store
        .append_event("we_steam_auth", result.status_text.clone());
    emit_state(&app);
    Ok(result)
}

#[cfg(windows)]
#[tauri::command]
pub(crate) fn d0_we_disconnect_steam(
    app: AppHandle,
    rt: State<'_, Arc<LabRuntime>>,
) -> Result<SteamAuthState, String> {
    let next = SteamAuthState::default();
    if let Ok(mut g) = rt.inner.lock() {
        g.we_steam_auth = next.clone();
    }
    rt.store
        .append_event("we_steam_auth", "已断开 Steam OpenID 会话");
    emit_state(&app);
    Ok(next)
}

// ==================== DESKTOP LIFECYCLE & FILE COMMANDS ====================

#[tauri::command]
pub(crate) fn d0_get_state(rt: State<'_, Arc<LabRuntime>>) -> Result<LabStatePayload, String> {
    rt.snapshot()
}

#[tauri::command]
pub(crate) fn d0_dock_save_entries(
    app: AppHandle,
    rt: State<'_, Arc<LabRuntime>>,
    scope_key: String,
    entries: Vec<DockEntry>,
) -> Result<LabStatePayload, String> {
    let saved = rt.store.save_dock_entries(&scope_key, entries)?;
    rt.store.append_event(
        "dock_save",
        format!("scope={scope_key} count={}", saved.len()),
    );
    let payload = rt.snapshot()?;
    let _ = app.emit("d0://state-changed", &payload);
    Ok(payload)
}

#[tauri::command]
pub(crate) async fn d0_dock_catalog_list() -> Result<DockCatalogSnapshot, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let conn = crate::open_db()?;
        let groups = crate::all_groups(&conn)?
            .into_iter()
            .map(|g| DockCatalogGroup {
                id: g.id,
                title: g.title,
                icon: g.icon,
            })
            .collect();
        let items = crate::catalog_items(&conn, true)?
            .into_iter()
            .map(|it| DockCatalogItem {
                id: it.id,
                title: it.title,
                subtitle: it.subtitle,
                kind: it.kind,
                group_id: it.group,
                target: it.target,
                icon: it.icon,
                favorite: it.favorite,
            })
            .collect();
        Ok(DockCatalogSnapshot { groups, items })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) async fn d0_dock_catalog_icons(ids: Vec<String>) -> Result<Vec<Option<String>>, String> {
    use rusqlite::OptionalExtension;
    if ids.len() > 32 {
        return Err("每批最多读取 32 个图标".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let conn = crate::open_db()?;
        let mut stmt = conn
            .prepare("SELECT icon FROM items WHERE id=?1 AND substr(icon,1,11)='data:image/'")
            .map_err(|e| e.to_string())?;
        let mut result = Vec::with_capacity(ids.len());
        let mut bytes = 0usize;
        for id in ids {
            let icon: Option<String> = stmt
                .query_row([id], |row| row.get(0))
                .optional()
                .map_err(|e| e.to_string())?;
            bytes += icon.as_ref().map_or(0, String::len);
            result.push(icon);
            if bytes >= 1024 * 1024 {
                break;
            }
        }
        Ok(result)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) async fn d0_dock_launch_item(
    app: AppHandle,
    resource_id: String,
    fallback_target: Option<String>,
) -> Result<String, String> {
    let app_run = app.clone();
    let msg = tauri::async_runtime::spawn_blocking(move || {
        match crate::launch_item(app_run, resource_id) {
            Ok(ok_msg) => Ok(ok_msg),
            Err(err) => {
                if err == "Item not found" {
                    if let Some(target) = fallback_target.filter(|s| !s.trim().is_empty()) {
                        crate::launch_target(target.clone())?;
                        return Ok(format!("已启动：{target}"));
                    }
                }
                Err(err)
            }
        }
    })
    .await
    .map_err(|e| e.to_string())??;
    emit_toast(&app, msg.clone());
    Ok(msg)
}

#[tauri::command]
pub(crate) fn d0_dock_open_system_folder(target: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        let shell_arg = match target.as_str() {
            "thisPc" => "shell:MyComputerFolder",
            "recycleBin" => "shell:RecycleBinFolder",
            _ => return Err("未知的系统入口".to_string()),
        };
        std::process::Command::new("explorer.exe")
            .arg(shell_arg)
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("打开系统目录失败: {e}"))
    }
    #[cfg(not(windows))]
    {
        let _ = target;
        Err("仅支持 Windows".to_string())
    }
}

fn resolve_active_dock_scope(rt: &LabRuntime, explicit: Option<String>) -> Result<String, String> {
    if let Some(k) = explicit.filter(|s| !s.trim().is_empty()) {
        return Ok(k);
    }
    let guard = rt.inner.lock().map_err(|e| e.to_string())?;
    let scope = guard.settings.dock.scope;
    let active_id = if !guard.active_desktop_id.is_empty() {
        guard.active_desktop_id.clone()
    } else {
        rt.store
            .desktops()
            .first()
            .map(|d| d.id.clone())
            .unwrap_or_default()
    };
    Ok(super::store::dock_scope_key(scope, &active_id))
}

fn collect_dock_resource_ids(entries: &[DockEntry]) -> std::collections::HashSet<String> {
    let mut ids = std::collections::HashSet::new();
    for entry in entries {
        match entry {
            DockEntry::Item { item } => {
                ids.insert(item.resource_id.clone());
            }
            DockEntry::Folder { items, .. } => {
                for it in items {
                    ids.insert(it.resource_id.clone());
                }
            }
        }
    }
    ids
}

#[tauri::command]
pub(crate) async fn d0_dock_add_resources(
    app: AppHandle,
    rt: State<'_, Arc<LabRuntime>>,
    resource_ids: Vec<String>,
    scope_key: Option<String>,
) -> Result<DockMutateResult, String> {
    let resolved_scope = resolve_active_dock_scope(&rt, scope_key)?;
    let requested: Vec<String> = resource_ids
        .into_iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    if requested.is_empty() {
        let state = rt.snapshot()?;
        return Ok(DockMutateResult {
            added: Vec::new(),
            skipped: Vec::new(),
            scope_key: resolved_scope,
            state,
        });
    }

    let catalog_items = tauri::async_runtime::spawn_blocking(move || {
        let conn = crate::open_db()?;
        crate::catalog_items(&conn, true)
    })
    .await
    .map_err(|e| e.to_string())??;

    let by_id: HashMap<String, _> = catalog_items
        .into_iter()
        .map(|it| (it.id.clone(), it))
        .collect();

    let mut entries = rt.store.load_dock_entries(&resolved_scope);
    let mut existing = collect_dock_resource_ids(&entries);
    let now = fs_ops::now_ms();
    let mut added = Vec::new();
    let mut skipped = Vec::new();

    for (idx, rid) in requested.iter().enumerate() {
        if existing.contains(rid) {
            skipped.push(rid.clone());
            continue;
        }
        let Some(cat) = by_id.get(rid) else {
            skipped.push(rid.clone());
            continue;
        };
        existing.insert(rid.clone());
        added.push(cat.title.clone());
        entries.push(DockEntry::Item {
            item: super::store::DockResourceItem {
                id: format!("di-{rid}-{now}-{idx}"),
                resource_id: cat.id.clone(),
                title: cat.title.clone(),
                kind: cat.kind.clone(),
                icon: cat.icon.clone(),
                target: cat.target.clone(),
            },
        });
    }

    if !added.is_empty() {
        rt.store.save_dock_entries(&resolved_scope, entries)?;
        rt.store.append_event(
            "dock_add_from_catalog",
            format!("scope={resolved_scope} added={}", added.len()),
        );
    }

    let state = rt.snapshot()?;
    let _ = app.emit("d0://state-changed", &state);
    Ok(DockMutateResult {
        added,
        skipped,
        scope_key: resolved_scope,
        state,
    })
}

#[tauri::command]
pub(crate) fn d0_dock_remove_resource(
    app: AppHandle,
    rt: State<'_, Arc<LabRuntime>>,
    resource_id: String,
    scope_key: Option<String>,
) -> Result<LabStatePayload, String> {
    let resolved_scope = resolve_active_dock_scope(&rt, scope_key)?;
    let rid = resource_id.trim();
    let entries = rt.store.load_dock_entries(&resolved_scope);
    let next: Vec<DockEntry> = entries
        .into_iter()
        .filter_map(|entry| match entry {
            DockEntry::Item { item } => {
                if item.resource_id == rid {
                    None
                } else {
                    Some(DockEntry::Item { item })
                }
            }
            DockEntry::Folder { id, name, items } => {
                let kept: Vec<_> = items
                    .into_iter()
                    .filter(|it| it.resource_id != rid)
                    .collect();
                Some(DockEntry::Folder {
                    id,
                    name,
                    items: kept,
                })
            }
        })
        .collect();
    rt.store.save_dock_entries(&resolved_scope, next)?;
    rt.store.append_event(
        "dock_remove_resource",
        format!("scope={resolved_scope} resource={rid}"),
    );
    let payload = rt.snapshot()?;
    let _ = app.emit("d0://state-changed", &payload);
    Ok(payload)
}

#[tauri::command]
pub(crate) fn d0_dock_report_rect(
    window: WebviewWindow,
    rt: State<'_, Arc<LabRuntime>>,
    rect: Option<DockScreenRect>,
) -> Result<(), String> {
    let physical = match rect {
        Some(r) => {
            let scale = window.scale_factor().unwrap_or(1.0);
            let pos = window.outer_position().map_err(|e| e.to_string())?;
            Some(DockScreenRect {
                left: pos.x as f64 + r.left * scale,
                top: pos.y as f64 + r.top * scale,
                right: pos.x as f64 + r.right * scale,
                bottom: pos.y as f64 + r.bottom * scale,
            })
        }
        None => None,
    };
    let mut guard = rt.inner.lock().map_err(|e| e.to_string())?;
    guard.dock_screen_rect = physical;
    Ok(())
}

#[tauri::command]
pub(crate) async fn d0_dock_drop_resource_at_cursor(
    app: AppHandle,
    rt: State<'_, Arc<LabRuntime>>,
    resource_id: String,
) -> Result<DockDropAtCursorResult, String> {
    #[cfg(not(windows))]
    {
        let _ = (app, rt, resource_id);
        return Ok(DockDropAtCursorResult {
            hit: false,
            added: false,
            already_in_dock: false,
            title: None,
            scope_key: None,
        });
    }
    #[cfg(windows)]
    {
        use windows::Win32::Foundation::POINT;
        use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;

        let (visible, enabled, rect) = {
            let guard = rt.inner.lock().map_err(|e| e.to_string())?;
            (
                guard.desktop_running && guard.desktop_visible,
                guard.settings.dock.enabled,
                guard.dock_screen_rect,
            )
        };
        let Some(r) = rect.filter(|_| visible && enabled) else {
            return Ok(DockDropAtCursorResult {
                hit: false,
                added: false,
                already_in_dock: false,
                title: None,
                scope_key: None,
            });
        };

        let mut pt = POINT::default();
        if unsafe { GetCursorPos(&mut pt) }.is_err() {
            return Ok(DockDropAtCursorResult {
                hit: false,
                added: false,
                already_in_dock: false,
                title: None,
                scope_key: None,
            });
        }
        let pad = 32.0;
        let cx = pt.x as f64;
        let cy = pt.y as f64;
        let hit =
            cx >= r.left - pad && cx <= r.right + pad && cy >= r.top - pad && cy <= r.bottom + pad;
        if !hit {
            return Ok(DockDropAtCursorResult {
                hit: false,
                added: false,
                already_in_dock: false,
                title: None,
                scope_key: None,
            });
        }

        let res = d0_dock_add_resources(app, rt, vec![resource_id], None).await?;
        let added = !res.added.is_empty();
        Ok(DockDropAtCursorResult {
            hit: true,
            added,
            already_in_dock: !added && !res.skipped.is_empty(),
            title: res.added.first().cloned(),
            scope_key: Some(res.scope_key),
        })
    }
}

#[tauri::command]
pub(crate) async fn d0_system_monitor_sample(
) -> Result<super::sys_monitor::SystemMonitorSample, String> {
    tauri::async_runtime::spawn_blocking(super::sys_monitor::collect_sample)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) async fn d0_start_orbit_desktop(app: AppHandle) -> Result<LabStatePayload, String> {
    start_orbit_desktop_async(app).await
}

#[tauri::command]
pub(crate) async fn d0_stop_orbit_desktop(app: AppHandle) -> Result<LabStatePayload, String> {
    stop_orbit_desktop_async(app).await
}

#[tauri::command]
pub(crate) async fn d0_switch_desktop(
    app: AppHandle,
    desktop_id: String,
) -> Result<LabStatePayload, String> {
    switch_desktop_async(app, desktop_id).await
}

#[tauri::command]
pub(crate) async fn d0_set_desktop_visible(
    app: AppHandle,
    visible: bool,
) -> Result<LabStatePayload, String> {
    set_desktop_visible_async(app, visible).await
}

#[tauri::command]
pub(crate) async fn d0_create_desktop(
    app: AppHandle,
    rt: State<'_, Arc<LabRuntime>>,
    name: Option<String>,
    switch_to: Option<bool>,
) -> Result<DesktopMeta, String> {
    let meta = rt.store.create_blank_desktop(name.as_deref())?;
    if switch_to.unwrap_or(true) {
        let _ = switch_desktop_async(app.clone(), meta.id.clone()).await?;
    } else {
        emit_state(&app);
    }
    Ok(meta)
}

#[tauri::command]
pub(crate) async fn d0_mount_folder_desktop(
    app: AppHandle,
    rt: State<'_, Arc<LabRuntime>>,
    folder: String,
    name: Option<String>,
    switch_to: Option<bool>,
) -> Result<DesktopMeta, String> {
    let (meta, reused) = rt
        .store
        .mount_existing_folder(std::path::Path::new(&folder), name.as_deref())?;
    if switch_to.unwrap_or(true) {
        let _ = switch_desktop_async(app.clone(), meta.id.clone()).await?;
    } else {
        emit_state(&app);
    }
    if reused {
        emit_toast(
            &app,
            format!("已复用原有桌面「{}」（防止重复映射）", meta.name),
        );
    }
    Ok(meta)
}

#[tauri::command]
pub(crate) async fn d0_pick_folder_dialog(
    app: AppHandle,
    title: Option<String>,
) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let dlg_title = title.unwrap_or_else(|| "选择要作为桌面打开的文件夹".to_string());
    let picked = tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_title(&dlg_title)
            .blocking_pick_folder()
            .map(|p| p.to_string())
    })
    .await
    .map_err(|e| e.to_string())?;
    Ok(picked)
}

#[tauri::command]
pub(crate) fn d0_rename_desktop(
    app: AppHandle,
    rt: State<'_, Arc<LabRuntime>>,
    desktop_id: String,
    new_name: String,
) -> Result<DesktopMeta, String> {
    let meta = rt.store.rename_desktop(&desktop_id, &new_name)?;
    emit_state(&app);
    Ok(meta)
}

#[tauri::command]
pub(crate) async fn d0_archive_desktop(
    app: AppHandle,
    rt: State<'_, Arc<LabRuntime>>,
    desktop_id: String,
) -> Result<(), String> {
    rt.store.archive_desktop(&desktop_id)?;
    let was_active = rt
        .inner
        .lock()
        .map_err(|e| e.to_string())?
        .active_desktop_id
        == desktop_id;
    if was_active {
        let next_id = rt
            .store
            .desktops()
            .first()
            .map(|d| d.id.clone())
            .unwrap_or_default();
        if let Ok(mut g) = rt.inner.lock() {
            g.active_desktop_id = next_id.clone();
            g.we_active.active = false;
        }
        rt.store.save_active_desktop_id(&next_id);
        #[cfg(windows)]
        sync_active_desktop_wallpaper_async(app.clone()).await;
    }
    emit_state(&app);
    emit_toast(&app, "已收起该桌面（文件夹与布局已完整保留）");
    Ok(())
}

#[tauri::command]
pub(crate) async fn d0_restore_desktop(
    app: AppHandle,
    rt: State<'_, Arc<LabRuntime>>,
    desktop_id: String,
    switch_to: Option<bool>,
) -> Result<DesktopMeta, String> {
    let meta = rt.store.restore_desktop(&desktop_id)?;
    if switch_to.unwrap_or(false) {
        let _ = switch_desktop_async(app.clone(), meta.id.clone()).await?;
    } else {
        emit_state(&app);
    }
    Ok(meta)
}

#[tauri::command]
pub(crate) async fn d0_unlink_desktop(
    app: AppHandle,
    rt: State<'_, Arc<LabRuntime>>,
    desktop_id: String,
) -> Result<(), String> {
    rt.store.unlink_desktop(&desktop_id)?;
    let was_active = rt
        .inner
        .lock()
        .map_err(|e| e.to_string())?
        .active_desktop_id
        == desktop_id;
    if was_active {
        let next_id = rt
            .store
            .desktops()
            .first()
            .map(|d| d.id.clone())
            .unwrap_or_default();
        if let Ok(mut g) = rt.inner.lock() {
            g.active_desktop_id = next_id.clone();
            g.we_active.active = false;
        }
        rt.store.save_active_desktop_id(&next_id);
        #[cfg(windows)]
        sync_active_desktop_wallpaper_async(app.clone()).await;
    }
    emit_state(&app);
    emit_toast(&app, "已解除关联（真实文件夹与文件完整保留）");
    Ok(())
}

#[tauri::command]
pub(crate) fn d0_relocate_desktop_folder(
    app: AppHandle,
    rt: State<'_, Arc<LabRuntime>>,
    desktop_id: String,
    new_folder: String,
) -> Result<DesktopMeta, String> {
    let meta = rt
        .store
        .relocate_desktop_folder(&desktop_id, std::path::Path::new(&new_folder))?;
    emit_state(&app);
    emit_toast(&app, format!("已重新定位「{}」目录", meta.name));
    Ok(meta)
}

#[tauri::command]
pub(crate) async fn d0_migrate_desktop_folder(
    app: AppHandle,
    rt: State<'_, Arc<LabRuntime>>,
    desktop_id: String,
    new_folder: String,
) -> Result<DesktopFolderMigrationReport, String> {
    let store = rt.store.clone();
    let target = PathBuf::from(&new_folder);
    let report = tauri::async_runtime::spawn_blocking(move || {
        store.migrate_desktop_folder(&desktop_id, &target)
    })
    .await
    .map_err(|e| e.to_string())??;
    emit_state(&app);
    if let Some(ref warn) = report.warning {
        emit_toast(&app, warn.clone());
    } else {
        emit_toast(
            &app,
            format!(
                "已将「{}」及 {} 项资源迁移至 {}",
                report.desktop.name, report.moved_entries, report.new_folder
            ),
        );
    }
    Ok(report)
}

#[tauri::command]
pub(crate) async fn d0_migration_snapshot(
    rt: State<'_, Arc<LabRuntime>>,
) -> Result<Vec<MigrationDesktopPane>, String> {
    let store = rt.store.clone();
    let active_id = rt
        .inner
        .lock()
        .map_err(|e| e.to_string())?
        .active_desktop_id
        .clone();
    tauri::async_runtime::spawn_blocking(move || store.list_migration_panes(&active_id))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) async fn d0_migrate_resources(
    app: AppHandle,
    rt: State<'_, Arc<LabRuntime>>,
    source_desktop_id: String,
    target_desktop_id: String,
    item_ids: Vec<String>,
    item_paths: Vec<String>,
    mode: TransferMode,
    conflict_policy: ConflictPolicy,
) -> Result<MigrationBatchReport, String> {
    let store = rt.store.clone();
    let report = tauri::async_runtime::spawn_blocking(move || {
        store.migrate_resources_between_desktops(
            &source_desktop_id,
            &target_desktop_id,
            &item_ids,
            &item_paths,
            mode,
            conflict_policy,
        )
    })
    .await
    .map_err(|e| e.to_string())??;
    emit_state(&app);
    let done_count = report.moved + report.copied;
    if done_count > 0 {
        let verb = if report.moved > 0 && report.copied == 0 {
            "迁移"
        } else if report.copied > 0 && report.moved == 0 {
            "复制"
        } else {
            "处理"
        };
        emit_toast(&app, format!("已{verb} {done_count} 项资源"));
    }
    Ok(report)
}

#[tauri::command]
pub(crate) fn d0_set_desktops_root(
    app: AppHandle,
    rt: State<'_, Arc<LabRuntime>>,
    new_root: String,
) -> Result<LabSettings, String> {
    let settings = rt
        .store
        .set_desktops_root(std::path::Path::new(&new_root))?;
    if let Ok(mut g) = rt.inner.lock() {
        g.settings = settings.clone();
    }
    emit_state(&app);
    emit_toast(&app, "已更新新建桌面的默认根目录");
    Ok(settings)
}

#[tauri::command]
pub(crate) fn d0_rename_item(
    app: AppHandle,
    rt: State<'_, Arc<LabRuntime>>,
    desktop_id: String,
    item_id: String,
    new_name: String,
) -> Result<String, String> {
    let updated_id = rt.store.rename_item(&desktop_id, &item_id, &new_name)?;
    emit_state(&app);
    Ok(updated_id)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardFilesPayload {
    pub paths: Vec<String>,
    pub is_cut: bool,
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) fn d0_create_new_entry(
    app: AppHandle,
    rt: State<'_, Arc<LabRuntime>>,
    desktop_id: String,
    kind: String,
    x: Option<f64>,
    y: Option<f64>,
    viewport_w: Option<f64>,
    viewport_h: Option<f64>,
) -> Result<super::store::CreatedDesktopEntry, String> {
    let created = rt.store.create_new_entry(
        &desktop_id,
        &kind,
        x,
        y,
        viewport_w.unwrap_or(1920.0),
        viewport_h.unwrap_or(1080.0),
    )?;
    emit_state(&app);
    Ok(created)
}

#[tauri::command]
pub(crate) fn d0_sort_icons(
    app: AppHandle,
    rt: State<'_, Arc<LabRuntime>>,
    desktop_id: String,
    sort_by: String,
    ascending: Option<bool>,
    viewport_w: Option<f64>,
    viewport_h: Option<f64>,
) -> Result<LabStatePayload, String> {
    let asc = ascending.unwrap_or(true);
    rt.store.sort_desktop_items(
        &desktop_id,
        &sort_by,
        asc,
        viewport_w.unwrap_or(1920.0),
        viewport_h.unwrap_or(1080.0),
    )?;
    let payload = rt.snapshot()?;
    let _ = app.emit("d0://state-changed", &payload);
    let label = match sort_by.as_str() {
        "size" => "大小",
        "type" => "项目类型",
        "modified" => "修改日期",
        _ => "名称",
    };
    emit_toast(
        &app,
        format!("已按{label}{}排列", if asc { "升序" } else { "降序" }),
    );
    Ok(payload)
}

#[tauri::command]
pub(crate) fn d0_clipboard_set_files(
    app: AppHandle,
    paths: Vec<String>,
    is_cut: bool,
) -> Result<usize, String> {
    let pbufs: Vec<PathBuf> = paths
        .into_iter()
        .map(PathBuf::from)
        .filter(|p| p.exists())
        .collect();
    if pbufs.is_empty() {
        return Err("没有可写入剪贴板的有效文件".to_string());
    }
    let count = pbufs.len();
    fs_ops::copy_files_to_clipboard(&pbufs, is_cut)?;
    emit_toast(
        &app,
        if is_cut {
            format!("已剪切 {count} 个项目（可粘贴到任意桌面或资源管理器）")
        } else {
            format!("已复制 {count} 个项目（可粘贴到任意桌面或资源管理器）")
        },
    );
    Ok(count)
}

#[tauri::command]
pub(crate) fn d0_clipboard_get_files() -> Result<ClipboardFilesPayload, String> {
    let (paths, is_cut) = fs_ops::read_files_from_clipboard()?;
    Ok(ClipboardFilesPayload {
        paths: paths
            .into_iter()
            .map(|p| p.to_string_lossy().to_string())
            .collect(),
        is_cut,
    })
}

#[tauri::command]
pub(crate) fn d0_copy_text(
    app: AppHandle,
    text: String,
    toast_msg: Option<String>,
) -> Result<(), String> {
    fs_ops::copy_text_to_clipboard(&text)?;
    if let Some(msg) = toast_msg.filter(|m| !m.trim().is_empty()) {
        emit_toast(&app, msg);
    }
    Ok(())
}

#[tauri::command]
pub(crate) fn d0_open_with_dialog(path: String) -> Result<(), String> {
    fs_ops::open_with_dialog(std::path::Path::new(&path))
}

#[tauri::command]
pub(crate) fn d0_show_item_properties(app: AppHandle, path: String) -> Result<(), String> {
    let p = PathBuf::from(&path);
    if !p.exists() {
        return Err(format!("路径不存在: {path}"));
    }
    // Run on main UI thread so the modeless Windows Properties dialog stays alive cleanly.
    app.run_on_main_thread(move || {
        let _ = fs_ops::show_item_properties(&p);
    })
    .map_err(|e| format!("打开属性窗口失败: {e}"))
}

#[tauri::command]
pub(crate) fn d0_open_in_terminal(path: String) -> Result<(), String> {
    fs_ops::open_in_terminal(std::path::Path::new(&path))
}

#[tauri::command]
pub(crate) async fn d0_move_items_into_folder(
    app: AppHandle,
    rt: State<'_, Arc<LabRuntime>>,
    desktop_id: String,
    target_folder_id: String,
    item_ids: Vec<String>,
    copy_mode: Option<bool>,
) -> Result<super::store::MoveIntoFolderReport, String> {
    let store = rt.store.clone();
    let is_copy = copy_mode.unwrap_or(false);
    let report = tauri::async_runtime::spawn_blocking(move || {
        store.move_items_into_folder(&desktop_id, &target_folder_id, &item_ids, is_copy)
    })
    .await
    .map_err(|e| e.to_string())??;
    emit_state(&app);
    let done = report.moved + report.copied;
    if done > 0 {
        emit_toast(
            &app,
            format!(
                "已{} {done} 个项目到「{}」",
                if is_copy { "复制" } else { "移动" },
                report.target_name
            ),
        );
    } else if let Some(first_err) = report.errors.first() {
        emit_toast(&app, format!("拖入文件夹失败: {first_err}"));
    }
    Ok(report)
}

#[cfg(windows)]
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) async fn d0_show_native_context_menu(
    app: AppHandle,
    rt: State<'_, Arc<LabRuntime>>,
    desktop_id: String,
    item_paths: Vec<String>,
    canvas_x: Option<f64>,
    canvas_y: Option<f64>,
    viewport_w: Option<f64>,
    viewport_h: Option<f64>,
    view_state: super::shell_menu::NativeMenuViewState,
) -> Result<super::shell_menu::NativeContextMenuOutcome, String> {
    let dir = rt.store.desktop_dir(&desktop_id)?;
    let pbufs: Vec<PathBuf> = item_paths.into_iter().map(PathBuf::from).collect();
    let (mut outcome, newly_created) = tauri::async_runtime::spawn_blocking(move || {
        super::shell_menu::show_native_context_menu_blocking(dir, pbufs, view_state)
    })
    .await
    .map_err(|e| e.to_string())??;

    if !newly_created.is_empty() {
        let vw = viewport_w.unwrap_or(1920.0);
        let vh = viewport_h.unwrap_or(1080.0);
        if let Ok(Some(first)) = rt.store.place_existing_entries_near(
            &desktop_id,
            &newly_created,
            canvas_x,
            canvas_y,
            vw,
            vh,
        ) {
            if newly_created.len() == 1 && outcome.action == "shell" {
                outcome.action = "created".to_string();
                outcome.created_id = Some(first.id);
                outcome.created_name = Some(first.name);
            }
        }
    }

    if outcome.shell_invoked || !newly_created.is_empty() {
        emit_state(&app);
        let app_delayed = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(650));
            emit_state(&app_delayed);
        });
    }

    // Restore keyboard focus to the Orbit Desktop window after the temporary Win32 menu helper closes,
    // so inline rename inputs immediately receive typing (including after "New > Folder" or "Rename").
    if matches!(outcome.action.as_str(), "created" | "rename") {
        if let Some(desk_win) = current_desktop_window(&app) {
            let _ = desk_win.set_focus();
            if let Ok(hwnd) = desk_win.hwnd() {
                unsafe {
                    let _ = windows::Win32::UI::WindowsAndMessaging::SetForegroundWindow(hwnd);
                }
            }
        }
    }

    Ok(outcome)
}

#[tauri::command]
pub(crate) async fn d0_delete_items(
    app: AppHandle,
    rt: State<'_, Arc<LabRuntime>>,
    desktop_id: String,
    item_ids: Vec<String>,
    allow_permanent: Option<bool>,
    confirm_token: Option<String>,
) -> Result<DeleteItemsReport, String> {
    let store = rt.store.clone();
    let allow_perm = allow_permanent.unwrap_or(false);
    if allow_perm {
        let active_id = rt
            .inner
            .lock()
            .map_err(|e| e.to_string())?
            .active_desktop_id
            .clone();
        if active_id != desktop_id {
            if let Some(ref token) = confirm_token {
                store.invalidate_pending_delete_token(token);
            }
            return Err("已切换到其他桌面，旧的永久删除确认已自动取消".to_string());
        }
        let token = confirm_token
            .filter(|s| !s.trim().is_empty())
            .ok_or_else(|| "永久删除缺少一次性确认令牌".to_string())?;
        let report = tauri::async_runtime::spawn_blocking(move || {
            store.confirm_permanent_delete(&desktop_id, &item_ids, &token)
        })
        .await
        .map_err(|e| e.to_string())??;
        emit_state(&app);
        if !report.permanently_deleted.is_empty() {
            emit_toast(
                &app,
                format!("已永久删除 {} 项", report.permanently_deleted.len()),
            );
        }
        return Ok(report);
    }

    let report = tauri::async_runtime::spawn_blocking(move || {
        store.delete_items(&desktop_id, &item_ids, false)
    })
    .await
    .map_err(|e| e.to_string())??;
    emit_state(&app);
    if !report.recycled.is_empty() || !report.removed_refs.is_empty() {
        emit_toast(
            &app,
            format!(
                "已移入回收站 {} 项 · 移除快捷入口 {} 项",
                report.recycled.len(),
                report.removed_refs.len()
            ),
        );
    }
    Ok(report)
}

#[tauri::command]
pub(crate) fn d0_reveal_item_in_explorer(path: String) -> Result<(), String> {
    reveal_item_select_in_explorer(std::path::Path::new(&path))
}

#[tauri::command]
pub(crate) fn d0_copy_desktop_path(
    app: AppHandle,
    rt: State<'_, Arc<LabRuntime>>,
    desktop_id: String,
) -> Result<String, String> {
    let dir = rt.store.desktop_dir(&desktop_id)?;
    let clean = fs_ops::strip_verbatim_prefix(&dir)
        .to_string_lossy()
        .to_string();
    fs_ops::copy_text_to_clipboard(&clean)?;
    emit_toast(&app, format!("已复制桌面路径: {clean}"));
    Ok(clean)
}

#[tauri::command]
pub(crate) async fn d0_list_recent_downloads(
    limit: Option<usize>,
) -> Result<Vec<RecentDownloadEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || fs_ops::list_recent_downloads(limit.unwrap_or(40)))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) fn d0_start_file_transfer(
    app: AppHandle,
    desktop_id: String,
    paths: Vec<String>,
    drop_x: Option<f64>,
    drop_y: Option<f64>,
    mode: TransferMode,
    conflict_policy: ConflictPolicy,
) -> Result<String, String> {
    let pbufs: Vec<PathBuf> = paths.into_iter().map(PathBuf::from).collect();
    if pbufs.is_empty() {
        return Err("没有可传输的文件".to_string());
    }
    let job_id = start_transfer_job(
        app,
        desktop_id,
        pbufs,
        drop_x.unwrap_or(40.0),
        drop_y.unwrap_or(40.0),
        mode,
        conflict_policy,
        0,
    );
    Ok(job_id)
}

#[tauri::command]
pub(crate) fn d0_cancel_transfer(rt: State<'_, Arc<LabRuntime>>, job_id: String) -> bool {
    if let Ok(map) = rt.active_transfers.lock() {
        if let Some(flag) = map.get(&job_id) {
            flag.store(true, Ordering::Relaxed);
            return true;
        }
    }
    false
}

#[tauri::command]
pub(crate) fn d0_rescan_desktop(app: AppHandle) -> Result<LabStatePayload, String> {
    let rt = app
        .try_state::<Arc<LabRuntime>>()
        .ok_or("文件桌面运行时未初始化")?;
    let payload = rt.snapshot()?;
    let _ = app.emit("d0://state-changed", &payload);
    Ok(payload)
}

#[tauri::command]
pub(crate) fn d0_show_control_window(app: AppHandle, tab: Option<String>) -> Result<(), String> {
    let embedded = app
        .try_state::<Arc<LabRuntime>>()
        .is_some_and(|rt| rt.inner.lock().ok().is_some_and(|g| g.embedded_mode));
    if embedded {
        let res = crate::desktop_layer::navigate(&app, "desktop");
        if let Some(target_tab) = tab.filter(|t| !t.trim().is_empty()) {
            let _ = app.emit_to("main", "d0://focus-tab", target_tab);
        }
        return res;
    }
    if let Some(ctrl) = app.get_webview_window(CONTROL_LABEL) {
        let _ = ctrl.show();
        let _ = ctrl.set_focus();
        if let Some(target_tab) = tab.filter(|t| !t.trim().is_empty()) {
            let _ = ctrl.emit("d0://focus-tab", target_tab);
        }
    }
    Ok(())
}

#[cfg(windows)]
#[tauri::command]
pub(crate) async fn d0_set_host_mode(
    app: AppHandle,
    mode: HostMode,
) -> Result<host::HostModeReport, String> {
    set_host_mode_async(app, mode).await
}

#[tauri::command]
pub(crate) async fn d0_toggle_quickpick(
    app: AppHandle,
    show: Option<bool>,
) -> Result<bool, String> {
    toggle_quickpick_async(app, show).await
}

#[tauri::command]
pub(crate) fn d0_save_icon_positions(
    app: AppHandle,
    rt: State<'_, Arc<LabRuntime>>,
    desktop_id: String,
    positions: HashMap<String, IconPosition>,
    viewport_w: Option<f64>,
    viewport_h: Option<f64>,
) -> Result<(), String> {
    rt.store
        .update_positions_with_viewport(&desktop_id, positions, viewport_w, viewport_h)?;
    emit_state(&app);
    Ok(())
}

#[tauri::command]
pub(crate) fn d0_update_settings(
    app: AppHandle,
    rt: State<'_, Arc<LabRuntime>>,
    patch: PartialSettings,
    viewport_w: Option<f64>,
    viewport_h: Option<f64>,
) -> Result<LabStatePayload, String> {
    let icon_size_changed = patch.icon_size.is_some();
    let (next, needs_grid_reflow) = rt.store.update_settings(patch)?;
    let prev_taskbar = {
        let mut guard = rt.inner.lock().map_err(|e| e.to_string())?;
        let prev_tb = guard.settings.auto_hide_taskbar;
        guard.settings = next.clone();
        prev_tb
    };
    if needs_grid_reflow {
        let vw = viewport_w.unwrap_or(1920.0);
        let vh = viewport_h.unwrap_or(1080.0);
        for desk in rt.store.desktops() {
            let _ = rt.store.align_desktop_to_grid(&desk.id, vw, vh, false);
        }
        rt.store.append_event(
            "layout_mode",
            format!(
                "已按网格重排避免重叠 (mode={:?}, iconSize={:?})",
                next.layout_mode, next.icon_size
            ),
        );
    } else if next.layout_mode == LayoutMode::Free && !icon_size_changed {
        rt.store.append_event("layout_mode", "切换为自由摆放模式");
    } else if icon_size_changed {
        rt.store.append_event(
            "icon_size",
            format!("图标大小已切换为 {:?}", next.icon_size),
        );
    }
    #[cfg(windows)]
    if prev_taskbar != next.auto_hide_taskbar {
        sync_taskbar_policy(&app);
    }
    let payload = rt.snapshot()?;
    let _ = app.emit("d0://state-changed", &payload);
    Ok(payload)
}

#[tauri::command]
pub(crate) fn d0_align_icons_to_grid(
    app: AppHandle,
    rt: State<'_, Arc<LabRuntime>>,
    desktop_id: String,
    viewport_w: f64,
    viewport_h: f64,
    compact: bool,
) -> Result<LabStatePayload, String> {
    rt.store
        .align_desktop_to_grid(&desktop_id, viewport_w, viewport_h, compact)?;
    rt.store.append_event(
        "grid_align",
        format!("desktop={desktop_id} compact={compact}"),
    );
    let payload = rt.snapshot()?;
    let _ = app.emit("d0://state-changed", &payload);
    emit_toast(
        &app,
        if compact {
            "已按网格重新整理图标"
        } else {
            "已对齐到最近空闲网格"
        },
    );
    Ok(payload)
}

#[cfg(windows)]
#[tauri::command]
pub(crate) fn d0_restore_taskbar(
    app: AppHandle,
    rt: State<'_, Arc<LabRuntime>>,
) -> Result<TaskbarRuntimeStatus, String> {
    let status = rt.taskbar.disable();
    if let Ok(mut g) = rt.inner.lock() {
        g.settings.auto_hide_taskbar = false;
        let _ = rt.store.save_settings(&g.settings);
    }
    rt.store
        .append_event("taskbar", "用户手动请求恢复 Windows 任务栏并关闭自动隐藏");
    schedule_work_area_sync(app.clone());
    emit_state(&app);
    Ok(status)
}

#[cfg(windows)]
#[tauri::command]
pub(crate) async fn d0_start_native_drag(
    window: WebviewWindow,
    app: AppHandle,
    rt: State<'_, Arc<LabRuntime>>,
    paths: Vec<String>,
    allow_move: bool,
    hide_on_leave: bool,
) -> Result<DragOutResult, String> {
    let result = drag_drop::start_native_drag(window, paths, allow_move, hide_on_leave).await?;
    rt.store.append_event(
        "drag_out",
        format!(
            "outcome={} effect={} hr={} hid={} count={}",
            result.outcome,
            result.effect,
            result.hresult,
            result.hid_source,
            result.paths.len()
        ),
    );
    if result.hid_source {
        if let Ok(mut g) = rt.inner.lock() {
            g.quickpick_visible = false;
        }
    }
    emit_state(&app);
    Ok(result)
}

#[cfg(windows)]
#[tauri::command]
pub(crate) fn d0_is_cursor_over_other_window(app: AppHandle) -> bool {
    let mut own = Vec::new();
    if let Some(desk_label) = current_desktop_label(&app) {
        if let Some(win) = app.get_webview_window(&desk_label) {
            if let Ok(hwnd) = win.hwnd() {
                own.push(hwnd.0 as isize);
            }
        }
    }
    if let Some(win) = app.get_webview_window(QUICKPICK_LABEL) {
        if let Ok(hwnd) = win.hwnd() {
            own.push(hwnd.0 as isize);
        }
    }
    host::is_cursor_over_other_window(&own)
}

#[cfg(windows)]
#[tauri::command]
pub(crate) fn d0_inspect_z_order(app: AppHandle) -> Result<ZOrderReport, String> {
    let desktop = current_desktop_window(&app).ok_or("文件桌面窗口不可用")?;
    let desktop_hwnd = desktop.hwnd().map_err(|e| e.to_string())?;
    let ref_hwnd = app
        .get_webview_window(CONTROL_LABEL)
        .or_else(|| app.get_webview_window("main"))
        .and_then(|w| w.hwnd().ok());
    Ok(host::inspect_z_order(desktop_hwnd, ref_hwnd))
}

#[cfg(windows)]
#[tauri::command]
pub(crate) fn d0_simulate_explorer_restart(app: AppHandle) -> Result<(), String> {
    let desktop = current_desktop_window(&app).ok_or("文件桌面窗口不可用")?;
    let hwnd = desktop.hwnd().map_err(|e| e.to_string())?;
    host::send_synthetic_taskbar_created(hwnd)
}

#[tauri::command]
pub(crate) fn d0_open_item(rt: State<'_, Arc<LabRuntime>>, path: String) -> Result<(), String> {
    let p = PathBuf::from(&path);
    if !p.exists() {
        return Err(format!("文件不存在: {path}"));
    }
    rt.store.append_event("open_item", path.clone());
    open_with_shell(&p)
}

#[tauri::command]
pub(crate) fn d0_reveal_desktop_folder(
    rt: State<'_, Arc<LabRuntime>>,
    desktop_id: String,
) -> Result<(), String> {
    let dir = rt.store.desktop_dir(&desktop_id)?;
    rt.store
        .append_event("reveal_folder", dir.to_string_lossy().to_string());
    reveal_in_explorer(&dir)
}

#[tauri::command]
pub(crate) fn d0_reset_test_files(
    app: AppHandle,
    rt: State<'_, Arc<LabRuntime>>,
) -> Result<(), String> {
    rt.store.ensure_seed_files(true)?;
    rt.store
        .append_event("reset_files", "已重置测试桌面样例文件");
    emit_state(&app);
    Ok(())
}

#[tauri::command]
pub(crate) fn d0_record_manual_check(
    app: AppHandle,
    rt: State<'_, Arc<LabRuntime>>,
    key: String,
    status: String,
    note: String,
) -> Result<(), String> {
    rt.inner
        .lock()
        .map_err(|e| e.to_string())?
        .manual_checks
        .insert(key.clone(), status.clone());
    rt.store
        .append_event("manual_check", format!("{key}={status} {note}"));
    emit_state(&app);
    Ok(())
}

fn handle_hotkey(app: &AppHandle, combo_pressed: &str) {
    if let Some(digit) = combo_pressed
        .strip_prefix("Ctrl+Alt+")
        .and_then(|s| s.parse::<usize>().ok())
    {
        if digit == 0 {
            let app_c = app.clone();
            tauri::async_runtime::spawn(async move {
                let _ = set_desktop_visible_async(app_c, false).await;
            });
            return;
        }
        if (1..=9).contains(&digit) {
            if let Some(rt) = app.try_state::<Arc<LabRuntime>>() {
                if let Some(target) = rt.store.desktops().get(digit - 1) {
                    let app_c = app.clone();
                    let target_id = target.id.clone();
                    tauri::async_runtime::spawn(async move {
                        let _ = switch_desktop_async(app_c, target_id).await;
                    });
                }
            }
            return;
        }
    }
    match combo_pressed {
        "Ctrl+Alt+N" => {
            if let Some(rt) = app.try_state::<Arc<LabRuntime>>() {
                if let Ok(meta) = rt.store.create_blank_desktop(None) {
                    let app_c = app.clone();
                    tauri::async_runtime::spawn(async move {
                        let _ = switch_desktop_async(app_c, meta.id).await;
                    });
                }
            }
        }
        "Ctrl+Alt+D" => {
            toggle_show_or_overlay(app);
        }
        "Ctrl+Alt+Q" => {
            let app_c = app.clone();
            tauri::async_runtime::spawn(async move {
                let _ = toggle_quickpick_async(app_c, None).await;
            });
        }
        _ => {}
    }
}

fn os_version_label() -> String {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        if let Ok(out) = std::process::Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-Command",
                "$p = Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion'; \"$($p.ProductName) $($p.DisplayVersion) Build $($p.CurrentBuild).$($p.UBR)\"",
            ])
            .creation_flags(0x0800_0000)
            .output()
        {
            let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if !text.is_empty() {
                return text;
            }
        }
    }
    std::env::consts::OS.to_string()
}

// ==================== AUTOMATED VERIFICATION SEQUENCES ====================

#[cfg(windows)]
fn run_autotest_sequence(app: AppHandle, rt: Arc<LabRuntime>) {
    use serde_json::json;
    use std::thread::sleep;
    use windows::Win32::UI::WindowsAndMessaging::{
        SetForegroundWindow, SetWindowPos, HWND_TOP, SWP_NOMOVE, SWP_NOSIZE,
    };

    sleep(Duration::from_millis(2400));

    let Some(desktop) = current_desktop_window(&app) else {
        app.exit(1);
        return;
    };
    let Some(control) = app.get_webview_window(CONTROL_LABEL) else {
        app.exit(1);
        return;
    };

    let desktop_hwnd = desktop.hwnd().expect("desktop hwnd");
    let control_hwnd = control.hwnd().expect("control hwnd");

    let _ = tauri::async_runtime::block_on(run_on_ui_async(&app, {
        let ctrl_focus = control.clone();
        move || {
            let _ = ctrl_focus.show();
            let _ = ctrl_focus.set_focus();
            if let Ok(h) = ctrl_focus.hwnd() {
                unsafe {
                    let _ = SetForegroundWindow(h);
                }
            }
        }
    }));
    sleep(Duration::from_millis(450));

    let bottom_before = host::inspect_z_order(desktop_hwnd, Some(control_hwnd));
    let initial_hwnd_hex = bottom_before.desktop_hwnd.clone();

    let _ = tauri::async_runtime::block_on(run_on_ui_async(&app, {
        let desk_top = desktop.clone();
        move || {
            if let Ok(h) = desk_top.hwnd() {
                unsafe {
                    let _ = SetWindowPos(h, Some(HWND_TOP), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE);
                }
            }
            let _ = desk_top.set_focus();
        }
    }));
    sleep(Duration::from_millis(450));
    let bottom_after_activate = host::inspect_z_order(desktop_hwnd, Some(control_hwnd));

    let shell_owned_report =
        tauri::async_runtime::block_on(set_host_mode_async(app.clone(), HostMode::ShellOwned));
    sleep(Duration::from_millis(450));
    let shell_owned_before = host::inspect_z_order(desktop_hwnd, Some(control_hwnd));

    let recreate_start = std::time::Instant::now();
    let recreate_report =
        tauri::async_runtime::block_on(set_host_mode_async(app.clone(), HostMode::BottomLayer));
    let recreate_elapsed_ms = recreate_start.elapsed().as_millis() as u64;
    sleep(Duration::from_millis(600));

    let ui_responsive_after_recreate =
        tauri::async_runtime::block_on(run_on_ui_async(&app, || true)).unwrap_or(false);

    let recreated_desktop = current_desktop_window(&app).expect("recreated desktop");
    let recreated_hwnd = recreated_desktop.hwnd().expect("recreated hwnd");
    let bottom_after_recreate = host::inspect_z_order(recreated_hwnd, Some(control_hwnd));
    let hwnd_changed = bottom_after_recreate.desktop_hwnd != initial_hwnd_hex;
    let recreated_events: Vec<LabEventLog> = rt
        .store
        .recent_events()
        .into_iter()
        .filter(|e| e.kind == "desktop_recreated")
        .collect();

    let count_a1 = rt
        .store
        .list_items(DESKTOP_A_ID)
        .map(|v| v.len())
        .unwrap_or(0);
    let switch_b =
        tauri::async_runtime::block_on(switch_desktop_async(app.clone(), DESKTOP_B_ID.to_string()))
            .map(|p| p.items.len())
            .ok();
    let switch_a2 =
        tauri::async_runtime::block_on(switch_desktop_async(app.clone(), DESKTOP_A_ID.to_string()))
            .map(|p| p.items.len())
            .ok();

    let _ = tauri::async_runtime::block_on(set_desktop_visible_async(app.clone(), false));
    sleep(Duration::from_millis(250));
    let after_hide = host::inspect_z_order(recreated_hwnd, Some(control_hwnd));

    let _ = tauri::async_runtime::block_on(set_desktop_visible_async(app.clone(), true));
    sleep(Duration::from_millis(250));
    let after_restore = host::inspect_z_order(recreated_hwnd, Some(control_hwnd));

    let taskbar_created_sent = host::send_synthetic_taskbar_created(recreated_hwnd);
    sleep(Duration::from_millis(500));
    let explorer_events: Vec<LabEventLog> = rt
        .store
        .recent_events()
        .into_iter()
        .filter(|e| e.kind == "explorer_restarted")
        .collect();
    let after_taskbar_created = host::inspect_z_order(recreated_hwnd, Some(control_hwnd));

    let hdrop_check = {
        let dir_a = rt.store.desktop_dir(DESKTOP_A_ID).expect("dir_a");
        let sample_paths = vec![
            dir_a.join("字幕样例.srt"),
            dir_a.join("封面样例.png"),
            dir_a.join("视频样例.mp4"),
        ];
        let res = tauri::async_runtime::block_on(run_on_ui_async(&app, move || {
            drag_drop::build_shell_data_object(&sample_paths)
                .and_then(|obj| drag_drop::read_cf_hdrop_paths(&obj))
                .map(|paths| {
                    paths
                        .into_iter()
                        .map(|p| p.to_string_lossy().to_string())
                        .collect::<Vec<_>>()
                })
        }));
        match res {
            Ok(Ok(paths)) => json!({ "ok": true, "paths": paths }),
            Ok(Err(err)) => json!({ "ok": false, "error": err }),
            Err(err) => json!({ "ok": false, "error": err }),
        }
    };

    let snapshot = rt.snapshot().ok();
    let frame_check = unsafe {
        use windows::Win32::Foundation::{POINT, RECT};
        use windows::Win32::Graphics::Gdi::ClientToScreen;
        use windows::Win32::UI::WindowsAndMessaging::{GetClientRect, GetWindowRect};
        let mut wr = RECT::default();
        let mut cr = RECT::default();
        let mut pt = POINT::default();
        let _ = GetWindowRect(desktop_hwnd, &mut wr);
        let _ = GetClientRect(desktop_hwnd, &mut cr);
        let _ = ClientToScreen(desktop_hwnd, &mut pt);
        let top_inset = pt.y - wr.top;
        let win_h = wr.bottom - wr.top;
        let cli_h = cr.bottom - cr.top;
        json!({
            "windowRect": [wr.left, wr.top, wr.right, wr.bottom],
            "clientOriginY": pt.y,
            "nonClientTopInsetPx": top_inset,
            "windowHeight": win_h,
            "clientHeight": cli_h,
            "zeroTitlebarOk": top_inset == 0 && cli_h == win_h
        })
    };

    let report = json!({
        "osVersion": os_version_label(),
        "rootDir": rt.store.root().to_string_lossy(),
        "windowFrame": frame_check,
        "shellHierarchy": snapshot.as_ref().map(|s| &s.shell_hierarchy),
        "bottomLayer": {
            "beforeActivate": bottom_before,
            "afterActivateAttempt": bottom_after_activate
        },
        "shellOwned": {
            "modeResult": shell_owned_report.as_ref().ok(),
            "beforeActivate": shell_owned_before
        },
        "bottomLayerAfterRecreate": {
            "modeResult": recreate_report.as_ref().ok(),
            "elapsedMs": recreate_elapsed_ms,
            "uiResponsiveAfterRecreate": ui_responsive_after_recreate,
            "desktopHwndChanged": hwnd_changed,
            "initialHwnd": initial_hwnd_hex,
            "recreatedLabel": current_desktop_label(&app),
            "recreatedEvents": recreated_events,
            "zOrder": bottom_after_recreate
        },
        "desktopSwitch": {
            "desktopAInitialCount": count_a1,
            "desktopBCount": switch_b,
            "desktopAReturnCount": switch_a2
        },
        "hideAndRestore": {
            "afterHide": after_hide,
            "afterRestore": after_restore
        },
        "explorerRestartSimulation": {
            "sentOk": taskbar_created_sent.is_ok(),
            "eventsCaptured": explorer_events,
            "afterZOrder": after_taskbar_created
        },
        "cfHdropReadback": hdrop_check
    });

    let report_path = rt.store.root().join("d0-autotest.json");
    if let Ok(pretty) = serde_json::to_string_pretty(&report) {
        let _ = std::fs::write(&report_path, pretty);
    }
    shutdown_all(&app);
    app.exit(0);
}

#[cfg(windows)]
fn run_we_autotest_sequence(app: AppHandle, rt: Arc<LabRuntime>) {
    use serde_json::json;
    use std::thread::sleep;
    use windows::Win32::UI::WindowsAndMessaging::{
        SetForegroundWindow, SetWindowPos, HWND_TOP, SWP_NOMOVE, SWP_NOSIZE,
    };

    sleep(Duration::from_millis(2400));
    let Some(desktop) = current_desktop_window(&app) else {
        app.exit(1);
        return;
    };
    let Some(control) = app.get_webview_window(CONTROL_LABEL) else {
        app.exit(1);
        return;
    };
    let desktop_hwnd = desktop.hwnd().expect("desktop hwnd");
    let control_hwnd = control.hwnd().expect("control hwnd");

    let _ = tauri::async_runtime::block_on(run_on_ui_async(&app, {
        let ctrl = control.clone();
        move || {
            let _ = ctrl.show();
            let _ = ctrl.set_focus();
            if let Ok(h) = ctrl.hwnd() {
                unsafe {
                    let _ = SetForegroundWindow(h);
                }
            }
        }
    }));
    sleep(Duration::from_millis(350));

    let lib_snapshot = we_library::scan_local_library(&[], false);
    let initial_we_pid = lib_snapshot.discovery.running_we_pid;
    let pick_video = lib_snapshot
        .items
        .iter()
        .find(|i| i.kind == "video" && i.source == "workshop_local")
        .cloned();
    let pick_scene = lib_snapshot
        .items
        .iter()
        .find(|i| i.kind == "scene" && i.source == "workshop_local")
        .cloned();

    let test_one = |item_opt: Option<we_library::WeWallpaperItem>, label: &str| {
        let Some(item) = item_opt else {
            return json!({ "label": label, "skipped": true });
        };
        let open_res = tauri::async_runtime::block_on(we_apply_wallpaper_async(
            app.clone(),
            item.project_json.clone(),
            item.title.clone(),
            item.kind.clone(),
            Some(DESKTOP_A_ID.to_string()),
            item.workshop_id.clone(),
            None,
        ));
        if let Err(err) = open_res {
            return json!({ "label": label, "openOk": false, "openError": err });
        }
        let open_report = open_res.unwrap();
        sleep(Duration::from_millis(2000));
        let _ = tauri::async_runtime::block_on(run_on_ui_async(&app, {
            let d = desktop.clone();
            move || {
                if let Ok(h) = d.hwnd() {
                    unsafe {
                        let _ =
                            SetWindowPos(h, Some(HWND_TOP), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE);
                    }
                }
            }
        }));
        sleep(Duration::from_millis(350));
        let z_after = host::inspect_z_order(desktop_hwnd, Some(control_hwnd));
        let named_count = we_host::list_all_named_windows(we_host::ORBIT_WE_WINDOW_NAME).len();
        json!({
            "label": label,
            "title": item.title,
            "openOk": true,
            "elapsedMs": open_report.elapsed_ms,
            "namedWindowCount": named_count,
            "zOrderAfterActivate": z_after
        })
    };

    let video_result = test_one(pick_video, "video");
    let scene_result = test_one(pick_scene, "scene");
    let close_report =
        tauri::async_runtime::block_on(we_stop_wallpaper_async(app.clone(), true)).ok();
    sleep(Duration::from_millis(700));
    let final_we_pid = we_library::detect_running_we_exe().map(|(pid, _)| pid);

    let report = json!({
        "osVersion": os_version_label(),
        "videoTest": video_result,
        "sceneTest": scene_result,
        "closeReport": close_report,
        "residualWindowCount": we_host::list_all_named_windows(we_host::ORBIT_WE_WINDOW_NAME).len(),
        "initialWeMainPid": initial_we_pid,
        "finalWeMainPid": final_we_pid,
        "weMainPidPreserved": initial_we_pid.is_some() && initial_we_pid == final_we_pid
    });

    let report_path = rt.store.root().join("d0-we-autotest.json");
    if let Ok(pretty) = serde_json::to_string_pretty(&report) {
        let _ = std::fs::write(&report_path, pretty);
    }
    shutdown_all(&app);
    app.exit(0);
}

#[cfg(windows)]
fn run_d1_autotest_sequence(app: AppHandle, rt: Arc<LabRuntime>) {
    use serde_json::json;
    use std::fs;
    use std::thread::sleep;
    use windows::Win32::UI::WindowsAndMessaging::{
        SetForegroundWindow, SetWindowPos, HWND_TOP, SWP_NOMOVE, SWP_NOSIZE,
    };

    sleep(Duration::from_millis(2400));

    let Some(desktop) = current_desktop_window(&app) else {
        app.exit(1);
        return;
    };
    let Some(control) = app.get_webview_window(CONTROL_LABEL) else {
        app.exit(1);
        return;
    };
    let desktop_hwnd = desktop.hwnd().expect("desktop hwnd");
    let control_hwnd = control.hwnd().expect("control hwnd");

    let _ = tauri::async_runtime::block_on(run_on_ui_async(&app, {
        let ctrl = control.clone();
        move || {
            let _ = ctrl.show();
            let _ = ctrl.set_focus();
            if let Ok(h) = ctrl.hwnd() {
                unsafe {
                    let _ = SetForegroundWindow(h);
                }
            }
        }
    }));
    sleep(Duration::from_millis(300));

    // Switch store to free mode for exact coordinate checks.
    let _ = rt.store.update_settings(PartialSettings {
        layout_mode: Some(LayoutMode::Free),
        ..Default::default()
    });
    if let Ok(mut g) = rt.inner.lock() {
        g.settings = rt.store.load_settings();
    }

    // 1. 20 mixed files arbitrary placement + SQLite reopen persistence check.
    let desk_sys = rt
        .store
        .create_blank_desktop(Some("系统壁纸桌面"))
        .expect("create sys desk");
    let desk_local = rt
        .store
        .create_blank_desktop(Some("本地壁纸桌面"))
        .expect("create local desk");
    let desk_we = rt
        .store
        .create_blank_desktop(Some("动态壁纸桌面"))
        .expect("create we desk");

    let sys_dir = PathBuf::from(&desk_sys.folder);
    let exts = [
        "txt", "md", "srt", "png", "json", "csv", "log", "mp4", "html", "pdf",
    ];
    let mut expected_pos = HashMap::new();
    for i in 0..20usize {
        let name = format!("item_{i:02}.{}", exts[i % exts.len()]);
        fs::write(sys_dir.join(&name), format!("d1-mixed-file-{i}")).expect("write mixed file");
        expected_pos.insert(
            format!("file:{name}"),
            IconPosition {
                x: 36.0 + (i % 5) as f64 * 165.5,
                y: 48.0 + (i / 5) as f64 * 127.25,
            },
        );
    }
    rt.store
        .update_positions(&desk_sys.id, expected_pos.clone())
        .expect("save 20 pos");
    let reopened = LabStore::open_with_mode(StoreMode::CustomDir(rt.store.root().to_path_buf()))
        .expect("reopen sqlite");
    let persisted_items = reopened.list_items(&desk_sys.id).expect("list reopened");
    let positions_ok = persisted_items.len() == 20
        && persisted_items.iter().all(|it| {
            expected_pos
                .get(&it.id)
                .is_some_and(|e| (it.x - e.x).abs() < 0.01 && (it.y - e.y).abs() < 0.01)
        });

    // 2. Copy, conflict policies (keep_both / skip / overwrite), cancellable copy.
    let src_dir = rt.store.root().join("transfer-src");
    let _ = fs::create_dir_all(&src_dir);
    let dup_src = src_dir.join("dup.txt");
    fs::write(&dup_src, "NEW-V2").unwrap();
    fs::write(PathBuf::from(&desk_local.folder).join("dup.txt"), "OLD-V1").unwrap();
    let cancel_false = AtomicBool::new(false);
    let conflicts = rt
        .store
        .detect_conflicts(&desk_local.id, std::slice::from_ref(&dup_src))
        .unwrap();
    let skip_res = rt
        .store
        .apply_transfer_batch(
            "t-skip",
            &desk_local.id,
            std::slice::from_ref(&dup_src),
            20.0,
            20.0,
            TransferMode::Copy,
            ConflictPolicy::Skip,
            &cancel_false,
            0,
            |_| {},
        )
        .unwrap();
    let keep_res = rt
        .store
        .apply_transfer_batch(
            "t-keep",
            &desk_local.id,
            std::slice::from_ref(&dup_src),
            20.0,
            20.0,
            TransferMode::Copy,
            ConflictPolicy::KeepBoth,
            &cancel_false,
            0,
            |_| {},
        )
        .unwrap();
    let over_res = rt
        .store
        .apply_transfer_batch(
            "t-over",
            &desk_local.id,
            std::slice::from_ref(&dup_src),
            20.0,
            20.0,
            TransferMode::Copy,
            ConflictPolicy::Overwrite,
            &cancel_false,
            0,
            |_| {},
        )
        .unwrap();
    let big_src_1 = src_dir.join("cancel-big-1.bin");
    let big_src_2 = src_dir.join("cancel-big-2.bin");
    fs::write(&big_src_1, vec![9u8; 1024 * 1024]).unwrap();
    fs::write(&big_src_2, vec![7u8; 1024 * 1024]).unwrap();
    let cancel_paths = vec![big_src_1.clone(), big_src_2.clone()];
    let cancel_flag = Arc::new(AtomicBool::new(false));
    let cancel_trigger = cancel_flag.clone();
    let cancel_res = rt
        .store
        .apply_transfer_batch(
            "t-cancel",
            &desk_local.id,
            &cancel_paths,
            40.0,
            40.0,
            TransferMode::Copy,
            ConflictPolicy::KeepBoth,
            &cancel_flag,
            25,
            move |p| {
                if p.done_bytes > 0 {
                    cancel_trigger.store(true, Ordering::Relaxed);
                }
            },
        )
        .unwrap();
    let leftover_part = fs::read_dir(&desk_local.folder)
        .unwrap()
        .filter_map(|e| e.ok())
        .any(|e| e.file_name().to_string_lossy().ends_with(".orbitpart"));

    // 3. External rename tracking via NTFS File-ID.
    let target_old = sys_dir.join("item_00.txt");
    let target_new = sys_dir.join("item_00_renamed_ext.txt");
    let orig_xy = expected_pos["file:item_00.txt"].clone();
    let _ = rt.store.scan_desktop(&desk_sys.id).unwrap(); // ensure file_index stored
    fs::rename(&target_old, &target_new).unwrap();
    let after_ext_rename = rt.store.scan_desktop(&desk_sys.id).unwrap();
    let renamed_item = after_ext_rename
        .items
        .iter()
        .find(|i| i.name == "item_00_renamed_ext.txt");
    let rename_tracked_ok = after_ext_rename.tracked_renames.len() == 1
        && renamed_item
            .is_some_and(|i| (i.x - orig_xy.x).abs() < 0.01 && (i.y - orig_xy.y).abs() < 0.01);

    // 4. Offline folder detection (non-destructive).
    let ext_folder = rt.store.root().join("mounted-ext");
    let ext_moved = rt.store.root().join("mounted-ext-offline");
    let _ = fs::create_dir_all(&ext_folder);
    fs::write(ext_folder.join("keep_me.txt"), "offline-test").unwrap();
    let (mounted, _) = rt
        .store
        .mount_existing_folder(&ext_folder, Some("外置盘桌面"))
        .unwrap();
    let (_, reused_dup) = rt
        .store
        .mount_existing_folder(&ext_folder, Some("重复挂载"))
        .unwrap();
    let _ = rt.store.scan_desktop(&mounted.id).unwrap();
    fs::rename(&ext_folder, &ext_moved).unwrap();
    let offline_scan = rt.store.scan_desktop(&mounted.id).unwrap();
    fs::rename(&ext_moved, &ext_folder).unwrap();
    let replug_scan = rt.store.scan_desktop(&mounted.id).unwrap();

    // 5. Real Recycle Bin deletion test via IFileOperation.
    let recycle_file = PathBuf::from(&desk_local.folder).join("recycle_check.txt");
    fs::write(&recycle_file, "to recycle bin").unwrap();
    let recycle_report = rt
        .store
        .delete_items(
            &desk_local.id,
            &["file:recycle_check.txt".to_string()],
            false,
        )
        .unwrap();

    // 6. Lifecycle: rename display name (folder unchanged), archive/restore, unlink preserves files.
    let renamed_meta = rt
        .store
        .rename_desktop(&mounted.id, "外置盘（已改显示名）")
        .unwrap();
    let folder_unchanged = fs_ops::canonical_folder_key(std::path::Path::new(&renamed_meta.folder))
        == fs_ops::canonical_folder_key(&ext_folder);
    rt.store.archive_desktop(&mounted.id).unwrap();
    let archived_count = rt.store.archived_desktops().len();
    rt.store.restore_desktop(&mounted.id).unwrap();
    rt.store.unlink_desktop(&mounted.id).unwrap();
    let unlink_preserved = ext_folder.join("keep_me.txt").is_file();

    // 7. Per-desktop independent wallpaper live switching: system <-> local_image <-> WE <-> system!
    let local_img = rt.store.root().join("local-bg.png");
    let mut img_bytes = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut img_bytes, 64, 64);
        enc.set_color(png::ColorType::Rgba);
        enc.set_depth(png::BitDepth::Eight);
        let mut w = enc.write_header().unwrap();
        let mut px = Vec::with_capacity(64 * 64 * 4);
        for y in 0..64 {
            for x in 0..64 {
                px.extend_from_slice(&[(x * 3) as u8, 60 + (y * 2) as u8, 180, 255]);
            }
        }
        w.write_image_data(&px).unwrap();
    }
    fs::write(&local_img, img_bytes).unwrap();
    rt.store
        .set_desktop_wallpaper(
            &desk_local.id,
            DesktopWallpaperConfig {
                source: "local_image".to_string(),
                local_path: Some(local_img.to_string_lossy().to_string()),
                position: "fill".to_string(),
                background_color: "#0F172A".to_string(),
                ..Default::default()
            },
        )
        .unwrap();

    // Switch A (system) -> B (local_image).
    let state_sys =
        tauri::async_runtime::block_on(switch_desktop_async(app.clone(), desk_sys.id.clone()))
            .unwrap();
    let state_local =
        tauri::async_runtime::block_on(switch_desktop_async(app.clone(), desk_local.id.clone()))
            .unwrap();
    let local_img_data = wallpaper::load_wallpaper_image_data(
        &rt.store.get_desktop_wallpaper(&desk_local.id).unwrap(),
        &rt.inner.lock().unwrap().wallpaper,
    );

    // Optional live Wallpaper Engine per-desktop test (if running WE & local item available).
    let initial_we_pid = we_library::detect_running_we_exe().map(|(pid, _)| pid);
    let we_lib = we_library::scan_local_library(&[], false);
    let we_item = we_lib
        .items
        .iter()
        .find(|i| (i.kind == "video" || i.kind == "scene") && i.source == "workshop_local")
        .cloned();
    let we_switch_report = if let (Some(pid), Some(item)) = (initial_we_pid, we_item) {
        let preview_path =
            wallpaper::resolve_we_preview_path(std::path::Path::new(&item.project_json))
                .map(|p| p.to_string_lossy().to_string());
        rt.store
            .set_desktop_wallpaper(
                &desk_we.id,
                DesktopWallpaperConfig {
                    source: "wallpaper_engine".to_string(),
                    we_project_json: Some(item.project_json.clone()),
                    we_title: Some(item.title.clone()),
                    we_kind: Some(item.kind.clone()),
                    we_workshop_id: item.workshop_id.clone(),
                    we_preview_path: preview_path,
                    ..Default::default()
                },
            )
            .unwrap();

        // Switch to WE desktop -> must auto-launch named WE window below desktop!
        let state_on_we =
            tauri::async_runtime::block_on(switch_desktop_async(app.clone(), desk_we.id.clone()))
                .unwrap();
        sleep(Duration::from_millis(1800));
        let _ = tauri::async_runtime::block_on(run_on_ui_async(&app, {
            let d = desktop.clone();
            move || {
                if let Ok(h) = d.hwnd() {
                    unsafe {
                        let _ =
                            SetWindowPos(h, Some(HWND_TOP), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE);
                    }
                }
            }
        }));
        sleep(Duration::from_millis(300));
        let z_on_we = host::inspect_z_order(desktop_hwnd, Some(control_hwnd));
        let count_on_we = we_host::list_all_named_windows(we_host::ORBIT_WE_WINDOW_NAME).len();

        // Switch away to local_image desktop -> MUST close named WE window cleanly!
        let state_back_local = tauri::async_runtime::block_on(switch_desktop_async(
            app.clone(),
            desk_local.id.clone(),
        ))
        .unwrap();
        sleep(Duration::from_millis(600));
        let count_after_leave =
            we_host::list_all_named_windows(we_host::ORBIT_WE_WINDOW_NAME).len();

        // Switch back to WE desktop -> binding MUST persist & re-launch!
        let state_return_we =
            tauri::async_runtime::block_on(switch_desktop_async(app.clone(), desk_we.id.clone()))
                .unwrap();
        sleep(Duration::from_millis(1400));
        let count_on_return = we_host::list_all_named_windows(we_host::ORBIT_WE_WINDOW_NAME).len();

        // Finally switch back to system desktop -> zero residual WE window & WE main PID intact!
        let state_final_sys =
            tauri::async_runtime::block_on(switch_desktop_async(app.clone(), desk_sys.id.clone()))
                .unwrap();
        sleep(Duration::from_millis(600));
        let count_final = we_host::list_all_named_windows(we_host::ORBIT_WE_WINDOW_NAME).len();
        let final_we_pid = we_library::detect_running_we_exe().map(|(p, _)| p);

        json!({
            "tested": true,
            "title": item.title,
            "kind": item.kind,
            "weSourceOnDesk": state_on_we.active_wallpaper.source,
            "weActiveOnDesk": state_on_we.we_active.active,
            "namedWindowCountOnWe": count_on_we,
            "zOrderOnWe": z_on_we,
            "sourceAfterLeave": state_back_local.active_wallpaper.source,
            "weActiveAfterLeave": state_back_local.we_active.active,
            "namedWindowCountAfterLeave": count_after_leave,
            "weActiveOnReturn": state_return_we.we_active.active,
            "namedWindowCountOnReturn": count_on_return,
            "sourceFinalSys": state_final_sys.active_wallpaper.source,
            "residualWindowCountFinal": count_final,
            "initialWePid": pid,
            "finalWePid": final_we_pid,
            "weMainPidPreserved": final_we_pid == Some(pid)
        })
    } else {
        json!({ "tested": false, "reason": "WE 未运行或本机无可用作品" })
    };

    let frame_check = unsafe {
        use windows::Win32::Foundation::{POINT, RECT};
        use windows::Win32::Graphics::Gdi::ClientToScreen;
        use windows::Win32::UI::WindowsAndMessaging::{GetClientRect, GetWindowRect};
        let mut wr = RECT::default();
        let mut cr = RECT::default();
        let mut pt = POINT::default();
        let _ = GetWindowRect(desktop_hwnd, &mut wr);
        let _ = GetClientRect(desktop_hwnd, &mut cr);
        let _ = ClientToScreen(desktop_hwnd, &mut pt);
        let top_inset = pt.y - wr.top;
        let win_h = wr.bottom - wr.top;
        let cli_h = cr.bottom - cr.top;
        json!({
            "windowRect": [wr.left, wr.top, wr.right, wr.bottom],
            "clientOriginY": pt.y,
            "nonClientTopInsetPx": top_inset,
            "windowHeight": win_h,
            "clientHeight": cli_h,
            "zeroTitlebarOk": top_inset == 0 && cli_h == win_h
        })
    };

    let report = json!({
        "osVersion": os_version_label(),
        "rootDir": rt.store.root().to_string_lossy(),
        "windowFrame": frame_check,
        "twentyFilesPersistence": {
            "count": persisted_items.len(),
            "allCoordinatesMatch": positions_ok
        },
        "transferAndConflicts": {
            "conflictDetected": conflicts.len() == 1,
            "skipStatus": skip_res.items.first().map(|i| &i.status),
            "keepBothDestName": keep_res.items.first().map(|i| &i.dest_name),
            "overwriteStatus": over_res.items.first().map(|i| &i.status),
            "overwriteContentOk": fs::read_to_string(PathBuf::from(&desk_local.folder).join("dup.txt")).ok().as_deref() == Some("NEW-V2"),
            "cancelStatus": cancel_res.status,
            "leftoverPartFile": leftover_part
        },
        "externalRenameTracking": {
            "ok": rename_tracked_ok,
            "trackedRenames": after_ext_rename.tracked_renames
        },
        "offlineFolderProtection": {
            "duplicateMountReused": reused_dup,
            "offlineDetected": offline_scan.offline,
            "savedCountPreserved": offline_scan.saved_item_count,
            "repluggedOnline": !replug_scan.offline
        },
        "recycleBinDeletion": {
            "recycled": recycle_report.recycled,
            "failed": recycle_report.failed,
            "sourceGone": !recycle_file.exists()
        },
        "lifecycle": {
            "displayNameUpdated": renamed_meta.name == "外置盘（已改显示名）",
            "folderPathUnchanged": folder_unchanged,
            "archivedCount": archived_count,
            "unlinkPreservedRealFiles": unlink_preserved
        },
        "perDesktopWallpapers": {
            "sysDesktopSource": state_sys.active_wallpaper.source,
            "localDesktopSource": state_local.active_wallpaper.source,
            "localImageLoaded": local_img_data.data_url.as_deref().is_some_and(|s| s.starts_with("data:image/png;base64,")),
            "weSwitch": we_switch_report
        },
        "directExplorerAccessAfterExit": sys_dir.is_dir() && sys_dir.join("item_00_renamed_ext.txt").is_file()
    });

    let report_path = rt.store.root().join("d1-autotest.json");
    if let Ok(pretty) = serde_json::to_string_pretty(&report) {
        let _ = fs::write(&report_path, pretty);
    }
    shutdown_all(&app);
    app.exit(0);
}

// ==================== ENTRYPOINTS ====================

pub fn run_lab(autotest: bool, we_autotest: bool) {
    run_with_mode(StoreMode::D0Lab, autotest, we_autotest, false);
}

pub fn run_file_desktop(d1_autotest: bool) {
    let mode = if d1_autotest {
        let dir = if let Ok(cwd) = std::env::current_dir() {
            if cwd.join("src-tauri").is_dir() {
                cwd.join("output").join("d1-autotest")
            } else {
                std::env::temp_dir().join("orbitstart-d1-autotest")
            }
        } else {
            std::env::temp_dir().join("orbitstart-d1-autotest")
        };
        let _ = std::fs::remove_dir_all(&dir);
        StoreMode::CustomDir(dir)
    } else {
        StoreMode::D1Production
    };
    run_with_mode(mode, false, false, d1_autotest);
}

fn run_with_mode(store_mode: StoreMode, autotest: bool, we_autotest: bool, d1_autotest: bool) {
    let store = Arc::new(LabStore::open_with_mode(store_mode).expect("无法初始化文件桌面数据存储"));
    let runtime = build_runtime(store.clone(), false, autotest || we_autotest || d1_autotest);
    #[cfg(windows)]
    let initial_host_mode = runtime
        .inner
        .lock()
        .map(|g| g.host_mode)
        .unwrap_or(HostMode::BottomLayer);

    let hotkey_map: Arc<HashMap<Shortcut, &'static str>> = Arc::new(
        HOTKEY_SPECS
            .iter()
            .filter_map(|(combo, _)| {
                combo
                    .to_lowercase()
                    .parse::<Shortcut>()
                    .ok()
                    .map(|sh| (sh, *combo))
            })
            .collect(),
    );

    let rt_setup = runtime.clone();
    let hotkey_map_cb = hotkey_map.clone();
    let is_d1 = store.mode_name() == "d1-desktop";
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(runtime.clone())
        .invoke_handler(tauri::generate_handler![
            d0_get_state,
            d0_start_orbit_desktop,
            d0_stop_orbit_desktop,
            d0_switch_desktop,
            d0_set_desktop_visible,
            d0_set_host_mode,
            d0_toggle_quickpick,
            d0_save_icon_positions,
            d0_update_settings,
            d0_align_icons_to_grid,
            d0_restore_taskbar,
            d0_start_native_drag,
            d0_is_cursor_over_other_window,
            d0_inspect_z_order,
            d0_simulate_explorer_restart,
            d0_open_item,
            d0_reveal_desktop_folder,
            d0_reveal_item_in_explorer,
            d0_copy_desktop_path,
            d0_reset_test_files,
            d0_record_manual_check,
            d0_show_control_window,
            // D1 desktop lifecycle & file ops
            d0_create_desktop,
            d0_mount_folder_desktop,
            d0_pick_folder_dialog,
            d0_rename_desktop,
            d0_archive_desktop,
            d0_restore_desktop,
            d0_unlink_desktop,
            d0_relocate_desktop_folder,
            d0_migrate_desktop_folder,
            d0_migration_snapshot,
            d0_migrate_resources,
            d0_set_desktops_root,
            d0_rename_item,
            d0_delete_items,
            d0_list_recent_downloads,
            d0_start_file_transfer,
            d0_cancel_transfer,
            d0_rescan_desktop,
            // Per-desktop wallpaper & WE
            d0_get_wallpaper_image,
            d0_set_desktop_wallpaper,
            d0_pick_local_wallpaper_image,
            d0_refresh_system_wallpaper,
            d0_we_scan_library,
            d0_we_apply_wallpaper,
            d0_we_stop_wallpaper,
            d0_we_inspect_stack,
            d0_we_probe_get_wallpaper,
            d0_we_open_workshop_url,
            d0_we_start_steam_openid,
            d0_we_disconnect_steam,
            d0_dock_save_entries,
            d0_dock_catalog_list,
            d0_dock_catalog_icons,
            d0_dock_launch_item,
            d0_dock_open_system_folder,
            d0_dock_add_resources,
            d0_dock_remove_resource,
            d0_dock_report_rect,
            d0_dock_drop_resource_at_cursor,
            d0_system_monitor_sample,
            d0_create_new_entry,
            d0_sort_icons,
            d0_clipboard_set_files,
            d0_clipboard_get_files,
            d0_copy_text,
            d0_open_with_dialog,
            d0_show_item_properties,
            d0_open_in_terminal,
            d0_move_items_into_folder,
            d0_show_native_context_menu,
        ])
        .setup(move |app| {
            let webview_dir = rt_setup.store.webview_data_dir();
            let title = if is_d1 {
                "OrbitStart 多桌面管理面板"
            } else {
                "OrbitStart D0 原生可行性控制台"
            };

            let control = WebviewWindowBuilder::new(
                app,
                CONTROL_LABEL,
                WebviewUrl::App("file-desktop-d0.html?role=control".into()),
            )
            .title(title)
            .data_directory(webview_dir.clone())
            .inner_size(760.0, 900.0)
            .center()
            .visible(true)
            .build()?;

            #[cfg(windows)]
            let report = {
                let desktop = build_desktop_window(app.handle(), Some(webview_dir), DESKTOP_LABEL)?;
                install_desktop_host(app.handle(), &rt_setup, &desktop, initial_host_mode)?
            };

            if let Some(main_win) = app.get_webview_window("main") {
                let _ = main_win.destroy();
            }

            #[cfg(windows)]
            {
                if let Ok(mut g) = rt_setup.inner.lock() {
                    g.owner_hwnd = report.owner_hwnd;
                }
                rt_setup.store.append_event(
                    "startup",
                    format!("mode={} {}", rt_setup.store.mode_name(), report.note),
                );
                let _ = control.set_focus();
                sync_taskbar_policy(app.handle());
                // Sync initial active desktop's independent wallpaper (skipped during autotests that manage transitions).
                if !autotest && !we_autotest && !d1_autotest {
                    let app_wp = app.handle().clone();
                    tauri::async_runtime::spawn(async move {
                        sync_active_desktop_wallpaper_async(app_wp).await;
                    });
                }
            }

            #[cfg(desktop)]
            {
                let hm = hotkey_map_cb.clone();
                let plugin = tauri_plugin_global_shortcut::Builder::new()
                    .with_handler(move |app, shortcut, event| {
                        if event.state == ShortcutState::Pressed {
                            if let Some(combo) = hm.get(shortcut) {
                                handle_hotkey(app, combo);
                            }
                        }
                    })
                    .build();
                if let Err(err) = app.handle().plugin(plugin) {
                    rt_setup
                        .store
                        .append_event("hotkey_error", format!("插件初始化失败: {err}"));
                } else {
                    let mut statuses = Vec::new();
                    for (combo, action) in &HOTKEY_SPECS {
                        let parsed = combo.to_lowercase().parse::<Shortcut>();
                        let status = match parsed {
                            Ok(sh) => match app.global_shortcut().register(sh) {
                                Ok(()) => HotkeyStatus {
                                    combo: (*combo).to_string(),
                                    action: (*action).to_string(),
                                    registered: true,
                                    error: None,
                                },
                                Err(err) => HotkeyStatus {
                                    combo: (*combo).to_string(),
                                    action: (*action).to_string(),
                                    registered: false,
                                    error: Some(err.to_string()),
                                },
                            },
                            Err(err) => HotkeyStatus {
                                combo: (*combo).to_string(),
                                action: (*action).to_string(),
                                registered: false,
                                error: Some(err.to_string()),
                            },
                        };
                        statuses.push(status);
                    }
                    if let Ok(mut g) = rt_setup.inner.lock() {
                        g.hotkeys = statuses;
                    }
                }
            }

            #[cfg(desktop)]
            {
                let menu = MenuBuilder::new(app)
                    .text("fd-console", "打开多桌面管理面板")
                    .text("fd-new", "新建空白桌面 (Ctrl+Alt+N)")
                    .text("fd-toggle", "隐藏 / 恢复文件桌面 (Ctrl+Alt+0)")
                    .text("fd-restore-taskbar", "立即恢复 Windows 任务栏")
                    .separator()
                    .text("fd-quickpick", "打开快取面板 (Ctrl+Alt+Q)")
                    .text("fd-folder", "打开桌面根目录")
                    .separator()
                    .text("fd-quit", "退出文件桌面")
                    .build()?;
                let mut tray_builder = TrayIconBuilder::with_id("orbitstart-file-desktop")
                    .tooltip(if is_d1 {
                        "OrbitStart 文件桌面"
                    } else {
                        "OrbitStart D0 文件桌面验证"
                    })
                    .menu(&menu)
                    .show_menu_on_left_click(false)
                    .on_tray_icon_event(|tray, event| {
                        if let TrayIconEvent::Click {
                            button: MouseButton::Left,
                            button_state: MouseButtonState::Up,
                            ..
                        } = event
                        {
                            if let Some(ctrl) = tray.app_handle().get_webview_window(CONTROL_LABEL)
                            {
                                let _ = ctrl.show();
                                let _ = ctrl.set_focus();
                            }
                        }
                    });
                if let Some(icon) = app.default_window_icon().cloned() {
                    tray_builder = tray_builder.icon(icon);
                }
                tray_builder.build(app)?;
            }

            if d1_autotest {
                #[cfg(windows)]
                {
                    let app_auto = app.handle().clone();
                    let rt_auto = rt_setup.clone();
                    std::thread::spawn(move || run_d1_autotest_sequence(app_auto, rt_auto));
                }
            } else if we_autotest {
                #[cfg(windows)]
                {
                    let app_auto = app.handle().clone();
                    let rt_auto = rt_setup.clone();
                    std::thread::spawn(move || run_we_autotest_sequence(app_auto, rt_auto));
                }
            } else if autotest {
                #[cfg(windows)]
                {
                    let app_auto = app.handle().clone();
                    let rt_auto = rt_setup.clone();
                    std::thread::spawn(move || run_autotest_sequence(app_auto, rt_auto));
                }
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            let app = window.app_handle();
            if window.label() == CONTROL_LABEL
                && matches!(event, WindowEvent::CloseRequested { .. })
            {
                shutdown_all(app);
                app.exit(0);
                return;
            }
            handle_window_event(window, event);
        })
        .on_menu_event(|app, event| match event.id().as_ref() {
            "fd-console" => {
                if let Some(ctrl) = app.get_webview_window(CONTROL_LABEL) {
                    let _ = ctrl.show();
                    let _ = ctrl.set_focus();
                }
            }
            "fd-new" => {
                if let Some(rt) = app.try_state::<Arc<LabRuntime>>() {
                    if let Ok(meta) = rt.store.create_blank_desktop(None) {
                        let app_c = app.clone();
                        tauri::async_runtime::spawn(async move {
                            let _ = switch_desktop_async(app_c, meta.id).await;
                        });
                    }
                }
            }
            "fd-toggle" => {
                if let Some(rt) = app.try_state::<Arc<LabRuntime>>() {
                    let visible = rt.inner.lock().map(|g| g.desktop_visible).unwrap_or(true);
                    let app_c = app.clone();
                    tauri::async_runtime::spawn(async move {
                        let _ = set_desktop_visible_async(app_c, !visible).await;
                    });
                }
            }
            "fd-restore-taskbar" =>
            {
                #[cfg(windows)]
                if let Some(rt) = app.try_state::<Arc<LabRuntime>>() {
                    let _ = rt.taskbar.disable();
                    if let Ok(mut g) = rt.inner.lock() {
                        g.settings.auto_hide_taskbar = false;
                        let _ = rt.store.save_settings(&g.settings);
                    }
                    rt.store
                        .append_event("taskbar", "从托盘立即恢复 Windows 任务栏");
                    schedule_work_area_sync(app.clone());
                    emit_state(app);
                }
            }
            "fd-quickpick" => {
                let app_c = app.clone();
                tauri::async_runtime::spawn(async move {
                    let _ = toggle_quickpick_async(app_c, None).await;
                });
            }
            "fd-folder" => {
                if let Some(rt) = app.try_state::<Arc<LabRuntime>>() {
                    let _ = reveal_in_explorer(&rt.store.desktops_root_dir());
                }
            }
            "fd-quit" => {
                shutdown_all(app);
                app.exit(0);
            }
            _ => {}
        });

    let app_exit = runtime.clone();
    builder
        .build(tauri::generate_context!())
        .expect("failed to build OrbitStart file desktop")
        .run(move |_, event| {
            #[cfg(windows)]
            if matches!(event, tauri::RunEvent::Exit) {
                if let Ok(map) = app_exit.active_transfers.lock() {
                    for flag in map.values() {
                        flag.store(true, Ordering::Relaxed);
                    }
                }
                if app_exit
                    .inner
                    .lock()
                    .ok()
                    .is_some_and(|g| g.we_active.active)
                    || we_host::find_we_play_window(we_host::ORBIT_WE_WINDOW_NAME).is_some()
                {
                    if let Some((_, exe)) = we_library::detect_running_we_exe() {
                        let _ = we_host::close_named_window(&exe);
                    }
                }
                app_exit.taskbar.shutdown();
                host::shutdown();
            }
        });
}
