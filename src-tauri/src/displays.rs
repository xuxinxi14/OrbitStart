use super::{
    appbar::{self, Edge},
    cached_settings, desktop_layer,
};
use serde::Serialize;
use std::collections::BTreeMap;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, Monitor, WebviewWindow};

const PREFIX: &str = "desktop-layer-";

pub fn is_layer(label: &str) -> bool {
    label
        .strip_prefix(PREFIX)
        .is_some_and(|id| id.len() == 16 && id.bytes().all(|c| c.is_ascii_hexdigit()))
}

#[derive(Clone, Serialize, PartialEq)]
pub struct Screen {
    id: String,
    name: String,
    width: u32,
    height: u32,
    current: bool,
    connected: bool,
    enabled: bool,
    reserved: bool,
}

#[derive(Default)]
struct Registry {
    // Only session intent lives here. The layout is persisted separately in the WebView profile.
    wanted: BTreeMap<String, Screen>,
    loading: BTreeMap<String, std::time::Instant>,
    watcher: Option<std::thread::Thread>,
    bars: BTreeMap<String, Bar>,
}
#[derive(Default)]
pub struct DisplayState(Mutex<Registry>);

#[cfg(windows)]
fn device(name: &str) -> Option<(String, String)> {
    use windows::{
        core::PCWSTR,
        Win32::Graphics::Gdi::{EnumDisplayDevicesW, DISPLAY_DEVICEW},
    };
    let name: Vec<_> = name.encode_utf16().chain([0]).collect();
    let mut info = DISPLAY_DEVICEW {
        cb: std::mem::size_of::<DISPLAY_DEVICEW>() as u32,
        ..Default::default()
    };
    // EDD_GET_DEVICE_INTERFACE_NAME provides the monitor interface path, unlike the volatile DISPLAYn number.
    unsafe { EnumDisplayDevicesW(PCWSTR(name.as_ptr()), 0, &mut info, 1) }
        .ok()
        .ok()?;
    let text = |s: &[u16]| {
        String::from_utf16_lossy(&s[..s.iter().position(|c| *c == 0).unwrap_or(s.len())])
    };
    let path = text(&info.DeviceID);
    (!path.is_empty()).then(|| (path, text(&info.DeviceString)))
}

#[cfg(not(windows))]
fn device(_: &str) -> Option<(String, String)> {
    None
}

fn label(identity: &str) -> String {
    // Stable FNV-1a, so the window label and storage key don't contain hardware paths.
    let hash = identity.bytes().fold(0xcbf29ce484222325u64, |h, b| {
        (h ^ b as u64).wrapping_mul(0x100000001b3)
    });
    format!("{PREFIX}{hash:016x}")
}

fn screens(window: &WebviewWindow) -> Result<Vec<(Screen, Monitor)>, String> {
    let current = window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| window.primary_monitor().ok().flatten());
    let mut screens = Vec::new();
    for monitor in window.available_monitors().map_err(|e| e.to_string())? {
        let Some(name) = monitor.name() else { continue };
        let (path, title) = device(name).unwrap_or_else(|| (name.clone(), name.clone()));
        let mut id = label(&path);
        if screens.iter().any(|(s, _): &(Screen, Monitor)| s.id == id) {
            id = label(name);
        }
        let screen = Screen {
            id,
            name: title,
            width: monitor.size().width,
            height: monitor.size().height,
            current: current.as_ref().and_then(Monitor::name) == Some(name),
            connected: true,
            enabled: false,
            reserved: false,
        };
        screens.push((screen, monitor));
    }
    Ok(screens)
}

#[tauri::command]
pub async fn desktop_layer_status(window: WebviewWindow) -> Result<Vec<Screen>, String> {
    if window.label() != "main" {
        return Err("请在主窗口选择显示器".into());
    }
    let mut screens: Vec<_> = screens(&window)?.into_iter().map(|(s, _)| s).collect();
    let state = window.state::<DisplayState>();
    let registry = state.0.lock().map_err(|e| e.to_string())?;
    for (id, wanted) in &registry.wanted {
        if let Some(found) = screens.iter_mut().find(|s| &s.id == id) {
            found.enabled = true;
            found.reserved = registry
                .bars
                .get(id)
                .is_some_and(|b| b.active && b.ready == Some(true));
        } else {
            screens.push(Screen {
                current: false,
                connected: false,
                enabled: true,
                ..wanted.clone()
            });
        }
    }
    Ok(screens)
}

fn changed(app: &AppHandle) {
    let _ = app.emit_to("main", "orbit://displays-changed", ());
}

pub fn layer_loading(app: &AppHandle, id: &str, loading: bool) {
    let state = app.state::<DisplayState>();
    let Ok(mut s) = state.0.lock() else { return };
    if loading && s.wanted.contains_key(id) {
        s.loading.insert(id.to_owned(), std::time::Instant::now());
    } else {
        s.loading.remove(id);
    }
}

fn destroy(app: &AppHandle, id: &str) -> Result<(), String> {
    {
        let state = app.state::<DisplayState>();
        let mut s = state.0.lock().map_err(|e| e.to_string())?;
        s.bars.remove(id);
        s.loading.remove(id);
    }
    let closed = appbar::close(app, id);
    if let Some(host) = app.get_webview_window(id) {
        let _ = host.hide();
        host.destroy().map_err(|e| e.to_string())?;
    }
    closed
}

pub fn disable(app: &AppHandle, id: &str) -> Result<(), String> {
    if !is_layer(id) {
        return Err("无效的常驻窗口".into());
    }
    app.state::<DisplayState>()
        .0
        .lock()
        .map_err(|e| e.to_string())?
        .wanted
        .remove(id);
    let result = destroy(app, id);
    changed(app);
    result
}

pub fn stop(app: &AppHandle) -> Result<(), String> {
    {
        let state = app.state::<DisplayState>();
        let mut s = state.0.lock().map_err(|e| e.to_string())?;
        s.wanted.clear();
        s.loading.clear();
        s.bars.clear();
        if let Some(thread) = &s.watcher {
            thread.unpark();
        }
    }
    let mut error = None;
    let windows = app.webview_windows();
    let ids: std::collections::BTreeSet<_> = windows
        .keys()
        .filter_map(|id| {
            if is_layer(id) {
                Some(id.clone())
            } else {
                appbar::owner(id)
            }
        })
        .collect();
    for id in &ids {
        if let Err(e) = destroy(app, id) {
            error = Some(e);
        }
    }
    changed(app);
    error.map_or(Ok(()), Err)
}

pub fn enabled(app: &AppHandle, id: &str) -> bool {
    app.state::<DisplayState>()
        .0
        .lock()
        .is_ok_and(|s| s.wanted.contains_key(id))
}

pub fn notify(app: &AppHandle, event: &str, except: &str) {
    for id in app
        .webview_windows()
        .keys()
        .filter(|id| is_layer(id) && id.as_str() != except)
    {
        let _ = app.emit_to(id.as_str(), event, ());
    }
}

#[tauri::command]
pub async fn set_desktop_layer(
    window: WebviewWindow,
    enabled: bool,
    monitor: String,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("请在主窗口控制常驻桌面".into());
    }
    let app = window.app_handle();
    if !enabled {
        return disable(app, &monitor);
    }
    if !cfg!(windows) || cached_settings(app)?.safe_mode {
        return Err("仅在 Windows 非安全模式下可开启桌面组件".into());
    }
    if crate::file_desktop::lab::is_desktop_running(app) {
        let _ = crate::file_desktop::lab::stop_orbit_desktop_async(app.clone()).await;
    }
    let (screen, target) = screens(&window)?
        .into_iter()
        .find(|(s, _)| s.id == monitor)
        .ok_or("显示器已断开，请重新选择")?;
    let state = app.state::<DisplayState>();
    {
        let mut registry = state.0.lock().map_err(|e| e.to_string())?;
        registry.wanted.insert(monitor.clone(), screen);
        if registry.watcher.is_none() {
            let handle = app.clone();
            match std::thread::Builder::new()
                .name("orbit-displays".into())
                .spawn(move || watch(handle))
            {
                Ok(thread) => registry.watcher = Some(thread.thread().clone()),
                Err(e) => {
                    registry.wanted.remove(&monitor);
                    return Err(e.to_string());
                }
            }
        }
    }
    if let Err(e) = desktop_layer::attach(app, &monitor, &target) {
        let _ = disable(app, &monitor);
        return Err(e);
    }
    changed(app);
    Ok(())
}

fn covered_origin() -> Option<(i32, i32)> {
    #[cfg(all(desktop, windows))]
    return super::foreground_fullscreen_origin();
    #[cfg(not(all(desktop, windows)))]
    None
}

#[tauri::command]
pub fn desktop_screen_covered(window: WebviewWindow) -> bool {
    if !is_layer(window.label()) && !appbar::allowed(&window) {
        return false;
    }
    let Some(origin) = covered_origin() else {
        return false;
    };
    // The bar can still be hidden on the primary monitor during initial render.
    appbar::owner(window.label())
        .and_then(|id| window.app_handle().get_webview_window(&id))
        .unwrap_or(window)
        .current_monitor()
        .ok()
        .flatten()
        .is_some_and(|m| (m.position().x, m.position().y) == origin)
}

struct Bar {
    edge: Edge,
    ready: Option<bool>,
    active: bool,
    dirty: bool,
    started: std::time::Instant,
}

pub fn has_bar(app: &AppHandle, id: &str) -> bool {
    let state = app.state::<DisplayState>();
    state
        .0
        .lock()
        .is_ok_and(|s| s.bars.contains_key(id) && s.wanted.contains_key(id))
}

pub fn bar_matches(app: &AppHandle, id: &str, edge: Edge, visible: bool) -> bool {
    let state = app.state::<DisplayState>();
    state.0.lock().is_ok_and(|s| {
        s.wanted.contains_key(id)
            && s.bars
                .get(id)
                .is_some_and(|b| b.edge == edge && b.ready == Some(visible))
    })
}

#[tauri::command]
pub fn configure_desktop_bar(window: WebviewWindow, edge: Option<Edge>) -> Result<(), String> {
    let id = window.label();
    let app = window.app_handle();
    if !is_layer(id) {
        return Err("只能调整当前常驻屏幕的状态栏".into());
    }
    let state = app.state::<DisplayState>();
    let mut s = state.0.lock().map_err(|e| e.to_string())?;
    if !s.wanted.contains_key(id) {
        return Err("此屏已停止常驻".into());
    }
    let active = if let Some(edge) = edge {
        let bar = s.bars.entry(id.to_owned()).or_insert_with(|| Bar {
            edge,
            ready: None,
            active: false,
            dirty: true,
            started: std::time::Instant::now(),
        });
        bar.edge = edge;
        bar.dirty = true;
        bar.active
    } else {
        if s.bars.remove(id).is_none() {
            return Ok(());
        }
        false
    };
    if let Some(thread) = &s.watcher {
        thread.unpark();
    }
    drop(s);
    let _ = app.emit_to(id, "orbit://bar-active", active);
    if edge.is_none() {
        appbar::close(app, id)?;
        changed(app);
    }
    Ok(())
}

// Do not reserve a strip for an uninitialised renderer.
#[tauri::command]
pub fn desktop_bar_ready(window: WebviewWindow, visible: bool) -> Result<(), String> {
    let id = appbar::owner(window.label()).ok_or("无效的工具栏")?;
    let state = window.state::<DisplayState>();
    let mut s = state.0.lock().map_err(|e| e.to_string())?;
    let bar = s.bars.get_mut(&id).ok_or("此屏已关闭工具栏")?;
    bar.ready = Some(visible);
    let edge = bar.edge;
    bar.dirty = visible;
    if let Some(thread) = &s.watcher {
        thread.unpark();
    }
    drop(s);
    changed(window.app_handle());
    // The monitor watcher sleeps during a session pause. Release even then.
    if !visible {
        if let Err(error) = appbar::position(window.clone(), None, edge) {
            bar_result(window.app_handle(), &id, edge, Err(error));
        }
    }
    Ok(())
}

pub fn bar_result(app: &AppHandle, id: &str, edge: Edge, result: Result<(), String>) {
    let state = app.state::<DisplayState>();
    let Ok(mut s) = state.0.lock() else { return };
    let Some(bar) = s.bars.get_mut(id) else {
        return;
    };
    if bar.edge != edge || (bar.active && result.is_ok()) {
        return;
    }
    bar.active = result.is_ok();
    if result.is_err() {
        s.bars.remove(id);
    }
    drop(s);
    let _ = app.emit_to(id, "orbit://bar-active", result.is_ok());
    changed(app);
    if let Err(error) = result {
        let _ = appbar::close(app, id);
        let _ = app.emit_to(
            "main",
            "orbit://layer-error",
            format!("{error}，已恢复悬浮状态栏"),
        );
    }
}

fn sync_bar(app: &AppHandle, id: &str, monitor: &Monitor, changed: bool) {
    let state = app.state::<DisplayState>();
    let Ok(mut s) = state.0.lock() else { return };
    let Some(bar) = s.bars.get_mut(id) else {
        return;
    };
    let edge = bar.edge;
    let dirty = std::mem::take(&mut bar.dirty);
    let ready = bar.ready;
    let expired = bar.started.elapsed().as_secs() >= 15;
    drop(s);
    let result = match app.get_webview_window(&appbar::label(id)) {
        None if ready.is_some() => Err("状态栏窗口意外关闭".into()),
        None => appbar::build(app, id).and_then(|window| {
            if !has_bar(app, id) {
                window.destroy().map_err(|e| e.to_string())?;
            }
            Ok(())
        }),
        Some(window) => match ready {
            None if expired => Err("状态栏加载超时".into()),
            Some(visible) if dirty || (visible && changed) => {
                appbar::position(window, visible.then(|| monitor.clone()), edge)
            }
            _ => Ok(()),
        },
    };
    if result.is_err() {
        bar_result(app, id, edge, result);
    }
}

fn watch(app: AppHandle) {
    let state = app.state::<DisplayState>();
    let mut previous = BTreeMap::new();
    let mut covered = None;
    loop {
        std::thread::park_timeout(std::time::Duration::from_secs(2));
        let wanted = {
            let Ok(mut registry) = state.0.lock() else {
                return;
            };
            if registry.wanted.is_empty() {
                registry.watcher = None;
                return;
            }
            registry.wanted.clone()
        };
        if crate::session_power::paused() {
            // A sleeping renderer cannot acknowledge its first region.
            if let Ok(mut s) = state.0.lock() {
                for t in s.loading.values_mut() {
                    *t = std::time::Instant::now();
                }
                for b in s.bars.values_mut().filter(|b| b.ready.is_none()) {
                    b.started = std::time::Instant::now();
                }
            }
            continue;
        }
        let Some(main) = app.get_webview_window("main") else {
            return;
        };
        let Ok(attached) = screens(&main) else {
            continue;
        };
        let mut next = BTreeMap::new();
        let shell_changed = appbar::dirty();
        let fullscreen = covered_origin();
        let mut next_covered = None;
        for (s, monitor) in attached {
            let expired = state.0.lock().is_ok_and(|r| {
                r.loading
                    .get(&s.id)
                    .is_some_and(|start| start.elapsed().as_secs() >= 20)
            });
            if expired {
                let _ = disable(&app, &s.id);
                let _ = app.emit_to(
                    "main",
                    "orbit://layer-error",
                    "桌面组件加载超时，已关闭此屏常驻，请重新开启",
                );
                continue;
            }
            let area = monitor.work_area();
            let geometry = (
                monitor.position().x,
                monitor.position().y,
                monitor.size().width,
                monitor.size().height,
                area.position.x,
                area.position.y,
                area.size.width,
                area.size.height,
                monitor.scale_factor().to_bits(),
            );
            if wanted.contains_key(&s.id)
                && enabled(&app, &s.id)
                && (previous.get(&s.id) != Some(&geometry)
                    || app.get_webview_window(&s.id).is_none())
            {
                if let Err(e) = desktop_layer::attach(&app, &s.id, &monitor) {
                    let _ = disable(&app, &s.id);
                    let _ = app.emit_to("main", "orbit://layer-error", e);
                }
            }
            if wanted.contains_key(&s.id) && enabled(&app, &s.id) {
                sync_bar(
                    &app,
                    &s.id,
                    &monitor,
                    shell_changed || previous.get(&s.id) != Some(&geometry),
                );
            }
            if wanted.contains_key(&s.id)
                && fullscreen == Some((monitor.position().x, monitor.position().y))
            {
                next_covered = Some(s.id.clone());
            }
            next.insert(s.id, geometry);
        }
        if covered != next_covered {
            if let Some(id) = covered.as_deref() {
                let _ = app.emit_to(id, "orbit://layer-covered", false);
                let _ = app.emit_to(appbar::label(id).as_str(), "orbit://layer-covered", false);
            }
            if let Some(id) = next_covered.as_deref() {
                let _ = app.emit_to(id, "orbit://layer-covered", true);
                let _ = app.emit_to(appbar::label(id).as_str(), "orbit://layer-covered", true);
            }
            covered = next_covered;
        }
        for id in wanted.keys().filter(|id| !next.contains_key(*id)) {
            let _ = destroy(&app, id);
        }
        if previous != next {
            changed(&app);
        }
        previous = next;
    }
}
