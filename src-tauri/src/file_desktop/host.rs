use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock};
use tauri::WebviewWindow;
use windows::{
    core::{w, BOOL},
    Win32::{
        Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, WPARAM},
        Graphics::Dwm::{
            DwmSetWindowAttribute, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_DONOTROUND,
            DWM_WINDOW_CORNER_PREFERENCE,
        },
        UI::{
            Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass},
            WindowsAndMessaging::{
                EnumChildWindows, EnumWindows, FindWindowExW, FindWindowW, GetAncestor,
                GetClassNameW, GetCursorPos, GetForegroundWindow, GetShellWindow, GetTopWindow,
                GetWindow, GetWindowLongPtrW, GetWindowRect, GetWindowTextW, IsWindow,
                IsWindowVisible, PostMessageW, RegisterWindowMessageW, SetForegroundWindow,
                SetWindowLongPtrW, SetWindowPos, ShowWindow, SystemParametersInfoW,
                WindowFromPoint, GA_ROOT, GWLP_HWNDPARENT, GWL_EXSTYLE, GWL_STYLE, GW_HWNDNEXT,
                HWND_BOTTOM, HWND_TOP, SPI_GETWORKAREA, SPI_SETWORKAREA, SWP_FRAMECHANGED,
                SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSENDCHANGING, SWP_NOSIZE, SWP_NOZORDER,
                SWP_SHOWWINDOW, SW_HIDE, SW_SHOW, WINDOWPOS, WM_ACTIVATE, WM_DESTROY,
                WM_DISPLAYCHANGE, WM_DPICHANGED, WM_KILLFOCUS, WM_NCACTIVATE, WM_NCCALCSIZE,
                WM_NCDESTROY, WM_NCPAINT, WM_SETFOCUS, WM_SETTINGCHANGE, WM_SHOWWINDOW,
                WM_WINDOWPOSCHANGED, WM_WINDOWPOSCHANGING, WS_BORDER, WS_CAPTION, WS_CLIPCHILDREN,
                WS_CLIPSIBLINGS, WS_DLGFRAME, WS_EX_APPWINDOW, WS_EX_TOOLWINDOW, WS_MAXIMIZEBOX,
                WS_MINIMIZEBOX, WS_POPUP, WS_SYSMENU, WS_THICKFRAME,
            },
        },
    },
};

const SUBCLASS_ID: usize = 0x4F53_4430; // "OSD0"

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum HostMode {
    BottomLayer,
    ShellOwned,
    TempOverlay,
}

impl HostMode {
    pub fn label(self) -> &'static str {
        match self {
            HostMode::BottomLayer => "bottomLayer",
            HostMode::ShellOwned => "shellOwned",
            HostMode::TempOverlay => "tempOverlay",
        }
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RectSnapshot {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

impl From<RECT> for RectSnapshot {
    fn from(r: RECT) -> Self {
        Self {
            left: r.left,
            top: r.top,
            right: r.right,
            bottom: r.bottom,
        }
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowNodeInfo {
    pub hwnd: String,
    pub class_name: String,
    pub title: String,
    pub visible: bool,
    pub rect: RectSnapshot,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellHierarchySnapshot {
    pub shell_window: Option<String>,
    pub progman: Option<String>,
    pub def_view_host: Option<String>,
    pub def_view_host_class: Option<String>,
    pub def_view: Option<String>,
    pub list_view: Option<String>,
    pub top_candidates: Vec<WindowNodeInfo>,
    pub note: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostEvent {
    pub kind: String,
    pub detail: String,
    pub shell_before: Option<ShellHierarchySnapshot>,
    pub shell_after: Option<ShellHierarchySnapshot>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostModeReport {
    pub mode: HostMode,
    pub owner_hwnd: Option<String>,
    pub work_area: RectSnapshot,
    pub note: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ZOrderReport {
    pub desktop_hwnd: String,
    pub desktop_z: Option<usize>,
    pub reference_hwnd: Option<String>,
    pub reference_title: Option<String>,
    pub reference_z: Option<usize>,
    pub shell_host_hwnd: Option<String>,
    pub shell_host_z: Option<usize>,
    pub wallpaper_hwnd: Option<String>,
    pub wallpaper_z: Option<usize>,
    pub normal_above_desktop: Option<bool>,
    pub desktop_above_wallpaper: Option<bool>,
    pub wallpaper_above_shell: Option<bool>,
    pub desktop_above_shell: Option<bool>,
    pub is_tool_window: bool,
    pub has_app_window: bool,
    pub is_visible: bool,
    pub wallpaper_is_tool_window: Option<bool>,
    pub wallpaper_has_app_window: Option<bool>,
    pub wallpaper_visible: Option<bool>,
    pub wallpaper_rect: Option<RectSnapshot>,
    pub owner_hwnd: Option<String>,
    pub window_rect: RectSnapshot,
    pub work_area_rect: RectSnapshot,
    pub foreground_hwnd: Option<String>,
    pub foreground_title: String,
}

#[derive(Clone)]
struct HookEntry {
    mode: HostMode,
    taskbar_created_msg: u32,
    on_event: Arc<dyn Fn(HostEvent) + Send + Sync>,
    last_shell: ShellHierarchySnapshot,
    linked_wallpaper_hwnd: Option<isize>,
}

unsafe fn sync_linked_wallpaper_raw(desktop_hwnd: HWND, we_raw: isize, wa: RECT) {
    let we_hwnd = HWND(we_raw as _);
    if we_hwnd.0.is_null() || !IsWindow(Some(we_hwnd)).as_bool() {
        return;
    }
    if IsWindowVisible(desktop_hwnd).as_bool() {
        let _ = SetWindowPos(
            we_hwnd,
            Some(desktop_hwnd),
            wa.left,
            wa.top,
            (wa.right - wa.left).max(1),
            (wa.bottom - wa.top).max(1),
            SWP_NOACTIVATE | SWP_NOSENDCHANGING | SWP_SHOWWINDOW,
        );
    } else {
        let _ = ShowWindow(we_hwnd, SW_HIDE);
    }
}

static HOOKS: OnceLock<Mutex<HashMap<isize, HookEntry>>> = OnceLock::new();

#[derive(Default)]
struct NativeIconsShield {
    suppressed: bool,
    was_visible: bool,
    target_hwnd: Option<isize>,
}

static NATIVE_ICONS_SHIELD: OnceLock<Mutex<NativeIconsShield>> = OnceLock::new();

fn native_icons_shield() -> &'static Mutex<NativeIconsShield> {
    NATIVE_ICONS_SHIELD.get_or_init(|| Mutex::new(NativeIconsShield::default()))
}

/// Shields or restores the native Windows desktop icon list (`SysListView32` inside `SHELLDLL_DefView`)
/// without mutating the user's persistent Explorer registry setting.
/// Keeps the native Windows static wallpaper rendered by `Progman`/`WorkerW` intact while ensuring
/// native desktop icons never bleed through behind Orbit Desktop (e.g., if Wallpaper Engine exits).
pub fn set_native_desktop_icons_suppressed(suppress: bool) {
    let Ok(mut state) = native_icons_shield().lock() else {
        return;
    };
    if suppress {
        let Some((_host, def_view, list_view, _)) = find_def_view_host_raw() else {
            return;
        };
        let target = list_view.unwrap_or(def_view);
        if target.0.is_null() {
            return;
        }
        let currently_visible = unsafe { IsWindowVisible(target).as_bool() };
        if !state.suppressed {
            state.was_visible = currently_visible;
        }
        if currently_visible {
            unsafe {
                let _ = ShowWindow(target, SW_HIDE);
            }
        }
        state.suppressed = true;
        state.target_hwnd = Some(target.0 as isize);
    } else {
        if !state.suppressed {
            return;
        }
        let should_restore = state.was_visible;
        let saved_raw = state.target_hwnd.take();
        state.suppressed = false;
        state.was_visible = false;

        if should_restore {
            let live_target = find_def_view_host_raw()
                .map(|(_host, def_view, list_view, _)| list_view.unwrap_or(def_view))
                .or_else(|| {
                    saved_raw
                        .map(|raw| HWND(raw as _))
                        .filter(|h| !h.0.is_null() && unsafe { IsWindow(Some(*h)).as_bool() })
                });
            if let Some(target) = live_target {
                unsafe {
                    let _ = ShowWindow(target, SW_SHOW);
                }
            }
        }
    }
}

fn hooks() -> &'static Mutex<HashMap<isize, HookEntry>> {
    HOOKS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn fmt_hwnd(hwnd: HWND) -> String {
    format!("0x{:X}", hwnd.0 as usize)
}

fn window_class(hwnd: HWND) -> String {
    let mut buf = [0u16; 128];
    let len = unsafe { GetClassNameW(hwnd, &mut buf) };
    if len <= 0 {
        return String::new();
    }
    String::from_utf16_lossy(&buf[..len as usize])
}

fn window_title(hwnd: HWND) -> String {
    let mut buf = [0u16; 256];
    let len = unsafe { GetWindowTextW(hwnd, &mut buf) };
    if len <= 0 {
        return String::new();
    }
    String::from_utf16_lossy(&buf[..len as usize])
}

fn window_rect(hwnd: HWND) -> RECT {
    let mut rect = RECT::default();
    let _ = unsafe { GetWindowRect(hwnd, &mut rect) };
    rect
}

pub fn primary_work_area() -> RECT {
    let mut rect = RECT::default();
    let ok = unsafe {
        SystemParametersInfoW(
            SPI_GETWORKAREA,
            0,
            Some((&mut rect as *mut RECT).cast()),
            Default::default(),
        )
    };
    if ok.is_err() || rect.right <= rect.left || rect.bottom <= rect.top {
        RECT {
            left: 0,
            top: 0,
            right: 1280,
            bottom: 720,
        }
    } else {
        rect
    }
}

fn find_def_view_host_raw() -> Option<(HWND, HWND, Option<HWND>, Vec<WindowNodeInfo>)> {
    struct ScanState {
        host: Option<(HWND, HWND, Option<HWND>)>,
        candidates: Vec<WindowNodeInfo>,
    }

    unsafe extern "system" fn enum_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let state = &mut *(lparam.0 as *mut ScanState);
        let cls = window_class(hwnd);
        if cls != "Progman" && cls != "WorkerW" {
            return BOOL(1);
        }
        let def_view = FindWindowExW(Some(hwnd), None, w!("SHELLDLL_DefView"), None).ok();
        if cls == "Progman" || def_view.is_some() {
            state.candidates.push(WindowNodeInfo {
                hwnd: fmt_hwnd(hwnd),
                class_name: cls,
                title: window_title(hwnd),
                visible: IsWindowVisible(hwnd).as_bool(),
                rect: window_rect(hwnd).into(),
            });
        }
        if let Some(dv) = def_view {
            if !dv.0.is_null() && state.host.is_none() {
                let lv = FindWindowExW(Some(dv), None, w!("SysListView32"), None)
                    .ok()
                    .filter(|h| !h.0.is_null());
                state.host = Some((hwnd, dv, lv));
            }
        }
        BOOL(1)
    }

    unsafe extern "system" fn child_probe(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let found = &mut *(lparam.0 as *mut Option<HWND>);
        if window_class(hwnd) == "SHELLDLL_DefView" {
            *found = Some(hwnd);
            return BOOL(0);
        }
        BOOL(1)
    }

    let mut state = ScanState {
        host: None,
        candidates: Vec::new(),
    };
    unsafe {
        let _ = EnumWindows(
            Some(enum_proc),
            LPARAM((&mut state as *mut ScanState) as isize),
        );
    }

    if state.host.is_none() {
        // Fallback: check GetShellWindow or Progman recursively for SHELLDLL_DefView.
        for seed in [
            unsafe { GetShellWindow() },
            unsafe { FindWindowW(w!("Progman"), None) }.unwrap_or(HWND::default()),
        ] {
            if seed.0.is_null() {
                continue;
            }
            let mut found: Option<HWND> = None;
            unsafe {
                let _ = EnumChildWindows(
                    Some(seed),
                    Some(child_probe),
                    LPARAM((&mut found as *mut Option<HWND>) as isize),
                );
            }
            if let Some(dv) = found {
                let lv = unsafe { FindWindowExW(Some(dv), None, w!("SysListView32"), None) }
                    .ok()
                    .filter(|h| !h.0.is_null());
                state.host = Some((seed, dv, lv));
                break;
            }
        }
    }

    state
        .host
        .map(|(host, dv, lv)| (host, dv, lv, state.candidates))
}

pub fn probe_shell_hierarchy() -> ShellHierarchySnapshot {
    let shell_win = unsafe { GetShellWindow() };
    let progman = unsafe { FindWindowW(w!("Progman"), None) }.ok();
    match find_def_view_host_raw() {
        Some((host, dv, lv, candidates)) => ShellHierarchySnapshot {
            shell_window: (!shell_win.0.is_null()).then(|| fmt_hwnd(shell_win)),
            progman: progman.filter(|h| !h.0.is_null()).map(fmt_hwnd),
            def_view_host: Some(fmt_hwnd(host)),
            def_view_host_class: Some(window_class(host)),
            def_view: Some(fmt_hwnd(dv)),
            list_view: lv.map(fmt_hwnd),
            top_candidates: candidates,
            note: "已定位 SHELLDLL_DefView 宿主窗口".to_string(),
        },
        None => ShellHierarchySnapshot {
            shell_window: (!shell_win.0.is_null()).then(|| fmt_hwnd(shell_win)),
            progman: progman.filter(|h| !h.0.is_null()).map(fmt_hwnd),
            def_view_host: None,
            def_view_host_class: None,
            def_view: None,
            list_view: None,
            top_candidates: Vec::new(),
            note: "未检测到承载 SHELLDLL_DefView 的 Progman/WorkerW 窗口（可能受沙箱桌面或权限隔离影响）".to_string(),
        },
    }
}

fn find_shell_host_hwnd() -> Option<HWND> {
    find_def_view_host_raw().map(|(host, _, _, _)| host)
}

unsafe extern "system" fn subclass_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
    _uid: usize,
    _ref_data: usize,
) -> LRESULT {
    // Eliminate non-client titlebar/border strip completely so WebView2 fills 100% of window rect.
    if msg == WM_NCCALCSIZE && wparam.0 != 0 {
        return LRESULT(0);
    }
    if msg == WM_NCPAINT {
        return LRESULT(0);
    }
    if msg == WM_NCACTIVATE {
        return LRESULT(1);
    }
    let entry = hooks()
        .lock()
        .ok()
        .and_then(|map| map.get(&(hwnd.0 as isize)).cloned());
    if let Some(entry) = entry {
        if msg == WM_WINDOWPOSCHANGING && lparam.0 != 0 {
            if matches!(entry.mode, HostMode::BottomLayer | HostMode::ShellOwned) {
                let pos = &mut *(lparam.0 as *mut WINDOWPOS);
                pos.hwndInsertAfter = HWND_BOTTOM;
                pos.flags &= !SWP_NOZORDER;
            }
        } else if msg == entry.taskbar_created_msg && msg != 0 {
            let before = entry.last_shell.clone();
            let after = probe_shell_hierarchy();
            let mut detail = format!("捕获 TaskbarCreated，当前模式={}", entry.mode.label());
            if entry.mode == HostMode::ShellOwned {
                if let Some(shell_hwnd) = find_shell_host_hwnd() {
                    SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, shell_hwnd.0 as isize);
                    detail.push_str(&format!("，已重绑 Owner={}", fmt_hwnd(shell_hwnd)));
                } else {
                    detail.push_str("，未找到新 Shell 宿主，保持当前 Owner");
                }
            }
            let wa = primary_work_area();
            let _ = SetWindowPos(
                hwnd,
                Some(if entry.mode == HostMode::TempOverlay {
                    HWND_TOP
                } else {
                    HWND_BOTTOM
                }),
                wa.left,
                wa.top,
                wa.right - wa.left,
                wa.bottom - wa.top,
                SWP_NOACTIVATE,
            );
            if let Some(we_raw) = entry.linked_wallpaper_hwnd {
                sync_linked_wallpaper_raw(hwnd, we_raw, wa);
            }
            if let Ok(mut map) = hooks().lock() {
                if let Some(slot) = map.get_mut(&(hwnd.0 as isize)) {
                    slot.last_shell = after.clone();
                }
            }
            (entry.on_event)(HostEvent {
                kind: "explorer_restarted".to_string(),
                detail,
                shell_before: Some(before),
                shell_after: Some(after),
            });
        } else {
            match msg {
                WM_DESTROY | WM_NCDESTROY => {
                    if let Ok(mut map) = hooks().lock() {
                        map.remove(&(hwnd.0 as isize));
                    }
                    let _ = RemoveWindowSubclass(hwnd, Some(subclass_proc), SUBCLASS_ID);
                }
                WM_ACTIVATE => {
                    let state = (wparam.0 & 0xFFFF) as u32;
                    (entry.on_event)(HostEvent {
                        kind: "wm_activate".to_string(),
                        detail: format!("state={state}, mode={}", entry.mode.label()),
                        shell_before: None,
                        shell_after: None,
                    });
                }
                WM_SETFOCUS => {
                    (entry.on_event)(HostEvent {
                        kind: "wm_setfocus".to_string(),
                        detail: format!("mode={}", entry.mode.label()),
                        shell_before: None,
                        shell_after: None,
                    });
                }
                WM_KILLFOCUS => {
                    (entry.on_event)(HostEvent {
                        kind: "wm_killfocus".to_string(),
                        detail: format!("mode={}", entry.mode.label()),
                        shell_before: None,
                        shell_after: None,
                    });
                }
                WM_DISPLAYCHANGE => {
                    let wa = primary_work_area();
                    if IsWindowVisible(hwnd).as_bool() {
                        let _ = SetWindowPos(
                            hwnd,
                            Some(if entry.mode == HostMode::TempOverlay {
                                HWND_TOP
                            } else {
                                HWND_BOTTOM
                            }),
                            wa.left,
                            wa.top,
                            wa.right - wa.left,
                            wa.bottom - wa.top,
                            SWP_NOACTIVATE,
                        );
                        if let Some(we_raw) = entry.linked_wallpaper_hwnd {
                            sync_linked_wallpaper_raw(hwnd, we_raw, wa);
                        }
                    }
                    (entry.on_event)(HostEvent {
                        kind: "wm_displaychange".to_string(),
                        detail: format!("workArea={}x{}", wa.right - wa.left, wa.bottom - wa.top),
                        shell_before: None,
                        shell_after: None,
                    });
                }
                WM_DPICHANGED => {
                    let dpi_x = (wparam.0 & 0xFFFF) as u32;
                    (entry.on_event)(HostEvent {
                        kind: "wm_dpichanged".to_string(),
                        detail: format!("dpi={dpi_x}"),
                        shell_before: None,
                        shell_after: None,
                    });
                }
                WM_SHOWWINDOW => {
                    if wparam.0 == 0 {
                        if let Some(we_raw) = entry.linked_wallpaper_hwnd {
                            let we_hwnd = HWND(we_raw as _);
                            if !we_hwnd.0.is_null() && IsWindow(Some(we_hwnd)).as_bool() {
                                let _ = ShowWindow(we_hwnd, SW_HIDE);
                            }
                        }
                    }
                    (entry.on_event)(HostEvent {
                        kind: "wm_showwindow".to_string(),
                        detail: format!("visible={}", wparam.0 != 0),
                        shell_before: None,
                        shell_after: None,
                    });
                }
                WM_WINDOWPOSCHANGED => {
                    if let Some(we_raw) = entry.linked_wallpaper_hwnd {
                        if IsWindowVisible(hwnd).as_bool() {
                            sync_linked_wallpaper_raw(hwnd, we_raw, primary_work_area());
                        }
                    }
                }
                WM_SETTINGCHANGE => {
                    if wparam.0 == SPI_SETWORKAREA.0 as usize {
                        let wa = primary_work_area();
                        if IsWindowVisible(hwnd).as_bool() {
                            let _ = SetWindowPos(
                                hwnd,
                                Some(if entry.mode == HostMode::TempOverlay {
                                    HWND_TOP
                                } else {
                                    HWND_BOTTOM
                                }),
                                wa.left,
                                wa.top,
                                wa.right - wa.left,
                                wa.bottom - wa.top,
                                SWP_NOACTIVATE,
                            );
                            if let Some(we_raw) = entry.linked_wallpaper_hwnd {
                                sync_linked_wallpaper_raw(hwnd, we_raw, wa);
                            }
                        }
                        (entry.on_event)(HostEvent {
                            kind: "wm_workarea_changed".to_string(),
                            detail: format!(
                                "workArea={}x{}",
                                wa.right - wa.left,
                                wa.bottom - wa.top
                            ),
                            shell_before: None,
                            shell_after: None,
                        });
                    }
                }
                _ => {}
            }
        }
    }
    DefSubclassProc(hwnd, msg, wparam, lparam)
}

fn ensure_tool_window_style(hwnd: HWND) {
    unsafe {
        let style = GetWindowLongPtrW(hwnd, GWL_STYLE);
        let strip_mask = (WS_CAPTION.0
            | WS_BORDER.0
            | WS_DLGFRAME.0
            | WS_THICKFRAME.0
            | WS_MINIMIZEBOX.0
            | WS_MAXIMIZEBOX.0
            | WS_SYSMENU.0) as isize;
        let next_style =
            (style & !strip_mask) | (WS_POPUP.0 | WS_CLIPSIBLINGS.0 | WS_CLIPCHILDREN.0) as isize;

        let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        let next_ex = (ex_style | WS_EX_TOOLWINDOW.0 as isize) & !(WS_EX_APPWINDOW.0 as isize);

        if next_style != style {
            SetWindowLongPtrW(hwnd, GWL_STYLE, next_style);
        }
        if next_ex != ex_style {
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, next_ex);
        }

        let no_round: DWM_WINDOW_CORNER_PREFERENCE = DWMWCP_DONOTROUND;
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_WINDOW_CORNER_PREFERENCE,
            (&no_round as *const DWM_WINDOW_CORNER_PREFERENCE).cast(),
            std::mem::size_of::<DWM_WINDOW_CORNER_PREFERENCE>() as u32,
        );

        let _ = SetWindowPos(
            hwnd,
            None,
            0,
            0,
            0,
            0,
            SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE,
        );
    }
}

pub fn uninstall(window: &WebviewWindow) {
    if let Ok(hwnd) = window.hwnd() {
        let key = hwnd.0 as isize;
        let had = hooks()
            .lock()
            .ok()
            .is_some_and(|mut map| map.remove(&key).is_some());
        if had {
            unsafe {
                let _ = RemoveWindowSubclass(hwnd, Some(subclass_proc), SUBCLASS_ID);
            }
        }
    }
}

pub fn set_linked_wallpaper(window: &WebviewWindow, we_hwnd: Option<HWND>) {
    let Ok(desktop_hwnd) = window.hwnd() else {
        return;
    };
    let raw = we_hwnd.map(|h| h.0 as isize);
    if let Ok(mut map) = hooks().lock() {
        if let Some(slot) = map.get_mut(&(desktop_hwnd.0 as isize)) {
            slot.linked_wallpaper_hwnd = raw;
        }
    }
    if let Some(we_raw) = raw {
        unsafe {
            let wa = primary_work_area();
            let _ = SetWindowPos(
                desktop_hwnd,
                Some(HWND_BOTTOM),
                wa.left,
                wa.top,
                wa.right - wa.left,
                wa.bottom - wa.top,
                SWP_NOACTIVATE | SWP_SHOWWINDOW,
            );
            sync_linked_wallpaper_raw(desktop_hwnd, we_raw, wa);
        }
    }
}

pub fn sync_work_area(window: &WebviewWindow, mode: HostMode) {
    if let Ok(hwnd) = window.hwnd() {
        let wa = primary_work_area();
        let linked = hooks().lock().ok().and_then(|map| {
            map.get(&(hwnd.0 as isize))
                .and_then(|e| e.linked_wallpaper_hwnd)
        });
        unsafe {
            if IsWindowVisible(hwnd).as_bool() {
                let _ = SetWindowPos(
                    hwnd,
                    Some(if mode == HostMode::TempOverlay {
                        HWND_TOP
                    } else {
                        HWND_BOTTOM
                    }),
                    wa.left,
                    wa.top,
                    wa.right - wa.left,
                    wa.bottom - wa.top,
                    SWP_NOACTIVATE,
                );
                if let Some(we_raw) = linked {
                    sync_linked_wallpaper_raw(hwnd, we_raw, wa);
                }
            }
        }
    }
}

pub fn install(
    window: &WebviewWindow,
    mode: HostMode,
    on_event: Arc<dyn Fn(HostEvent) + Send + Sync>,
) -> Result<HostModeReport, String> {
    let hwnd = window.hwnd().map_err(|e| e.to_string())?;
    ensure_tool_window_style(hwnd);

    let taskbar_created_msg = unsafe { RegisterWindowMessageW(w!("TaskbarCreated")) };
    let already_installed = hooks()
        .lock()
        .ok()
        .is_some_and(|map| map.contains_key(&(hwnd.0 as isize)));
    if !already_installed {
        let ok = unsafe { SetWindowSubclass(hwnd, Some(subclass_proc), SUBCLASS_ID, 0) }.as_bool();
        if !ok {
            return Err("无法挂载文件桌面宿主 SetWindowSubclass".to_string());
        }
        if let Ok(mut map) = hooks().lock() {
            map.insert(
                hwnd.0 as isize,
                HookEntry {
                    mode,
                    taskbar_created_msg,
                    on_event,
                    last_shell: probe_shell_hierarchy(),
                    linked_wallpaper_hwnd: None,
                },
            );
        }
    }
    apply_mode(window, mode)
}

pub fn apply_mode(window: &WebviewWindow, mode: HostMode) -> Result<HostModeReport, String> {
    let hwnd = window.hwnd().map_err(|e| e.to_string())?;
    ensure_tool_window_style(hwnd);
    let wa = primary_work_area();

    let (owner_hwnd, note) = match mode {
        HostMode::BottomLayer => {
            unsafe {
                SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, 0);
            }
            if let Ok(mut map) = hooks().lock() {
                if let Some(slot) = map.get_mut(&(hwnd.0 as isize)) {
                    slot.mode = mode;
                }
            }
            unsafe {
                SetWindowPos(
                    hwnd,
                    Some(HWND_BOTTOM),
                    wa.left,
                    wa.top,
                    wa.right - wa.left,
                    wa.bottom - wa.top,
                    SWP_FRAMECHANGED | SWP_NOACTIVATE | SWP_SHOWWINDOW,
                )
                .map_err(|e| format!("BottomLayer SetWindowPos 失败: {e}"))?;
            }
            (
                None,
                "独立底层桌面（推荐）：不绑定系统桌面，支持 Win+D 切换".to_string(),
            )
        }
        HostMode::ShellOwned => {
            let Some(shell_hwnd) = find_shell_host_hwnd() else {
                return Err(
                    "未找到承载 SHELLDLL_DefView 的 Progman/WorkerW 宿主窗口，保持原模式"
                        .to_string(),
                );
            };
            unsafe {
                SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, shell_hwnd.0 as isize);
            }
            if let Ok(mut map) = hooks().lock() {
                if let Some(slot) = map.get_mut(&(hwnd.0 as isize)) {
                    slot.mode = mode;
                    slot.last_shell = probe_shell_hierarchy();
                }
            }
            unsafe {
                SetWindowPos(
                    hwnd,
                    Some(HWND_BOTTOM),
                    wa.left,
                    wa.top,
                    wa.right - wa.left,
                    wa.bottom - wa.top,
                    SWP_FRAMECHANGED | SWP_NOACTIVATE | SWP_SHOWWINDOW,
                )
                .map_err(|e| format!("ShellOwned SetWindowPos 失败: {e}"))?;
            }
            (
                Some(fmt_hwnd(shell_hwnd)),
                format!(
                    "挂载到系统桌面（实验）：Owner={} ({})，会影响 Win+D 切换",
                    fmt_hwnd(shell_hwnd),
                    window_class(shell_hwnd)
                ),
            )
        }
        HostMode::TempOverlay => {
            unsafe {
                SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, 0);
            }
            if let Ok(mut map) = hooks().lock() {
                if let Some(slot) = map.get_mut(&(hwnd.0 as isize)) {
                    slot.mode = mode;
                }
            }
            unsafe {
                SetWindowPos(
                    hwnd,
                    Some(HWND_TOP),
                    wa.left,
                    wa.top,
                    wa.right - wa.left,
                    wa.bottom - wa.top,
                    SWP_FRAMECHANGED | SWP_SHOWWINDOW,
                )
                .map_err(|e| format!("TempOverlay SetWindowPos 失败: {e}"))?;
                let _ = SetForegroundWindow(hwnd);
            }
            (
                None,
                "临时置前全屏（应急）：盖在最上层，按 Esc 或快捷键收回".to_string(),
            )
        }
    };

    Ok(HostModeReport {
        mode,
        owner_hwnd,
        work_area: wa.into(),
        note,
    })
}

pub fn hide_desktop(window: &WebviewWindow) {
    if let Ok(hwnd) = window.hwnd() {
        unsafe {
            let _ = ShowWindow(hwnd, SW_HIDE);
        }
    }
}

pub fn show_desktop_in_mode(
    window: &WebviewWindow,
    mode: HostMode,
) -> Result<HostModeReport, String> {
    apply_mode(window, mode)
}

pub fn inspect_z_order(desktop_hwnd: HWND, reference_hwnd: Option<HWND>) -> ZOrderReport {
    let shell_host = find_shell_host_hwnd();
    let linked_we = hooks()
        .lock()
        .ok()
        .and_then(|map| {
            map.get(&(desktop_hwnd.0 as isize))
                .and_then(|e| e.linked_wallpaper_hwnd)
        })
        .map(|r| HWND(r as _))
        .filter(|h| !h.0.is_null() && unsafe { IsWindow(Some(*h)) }.as_bool());
    let fg = unsafe { GetForegroundWindow() };
    let fg_valid = !fg.0.is_null();

    let effective_ref = reference_hwnd.filter(|h| !h.0.is_null()).or_else(|| {
        if fg_valid && fg != desktop_hwnd && Some(fg) != shell_host && Some(fg) != linked_we {
            Some(fg)
        } else {
            None
        }
    });

    let mut desktop_z = None;
    let mut reference_z = None;
    let mut shell_host_z = None;
    let mut wallpaper_z = None;
    let mut idx = 0usize;

    let mut current = unsafe { GetTopWindow(None) }.ok();
    while let Some(cur) = current {
        if cur.0.is_null() {
            break;
        }
        if cur == desktop_hwnd {
            desktop_z = Some(idx);
        }
        if Some(cur) == effective_ref {
            reference_z = Some(idx);
        }
        if Some(cur) == shell_host {
            shell_host_z = Some(idx);
        }
        if Some(cur) == linked_we {
            wallpaper_z = Some(idx);
        }
        idx += 1;
        if idx > 4096 {
            break;
        }
        current = unsafe { GetWindow(cur, GW_HWNDNEXT) }.ok();
    }

    let ex_style = unsafe { GetWindowLongPtrW(desktop_hwnd, GWL_EXSTYLE) };
    let owner_raw = unsafe { GetWindowLongPtrW(desktop_hwnd, GWLP_HWNDPARENT) };
    let we_ex = linked_we.map(|h| unsafe { GetWindowLongPtrW(h, GWL_EXSTYLE) });

    ZOrderReport {
        desktop_hwnd: fmt_hwnd(desktop_hwnd),
        desktop_z,
        reference_hwnd: effective_ref.map(fmt_hwnd),
        reference_title: effective_ref.map(window_title),
        reference_z,
        shell_host_hwnd: shell_host.map(fmt_hwnd),
        shell_host_z,
        wallpaper_hwnd: linked_we.map(fmt_hwnd),
        wallpaper_z,
        normal_above_desktop: reference_z.zip(desktop_z).map(|(r, d)| r < d),
        desktop_above_wallpaper: desktop_z.zip(wallpaper_z).map(|(d, w)| d < w),
        wallpaper_above_shell: wallpaper_z.zip(shell_host_z).map(|(w, s)| w < s),
        desktop_above_shell: desktop_z.zip(shell_host_z).map(|(d, s)| d < s),
        is_tool_window: (ex_style & WS_EX_TOOLWINDOW.0 as isize) != 0,
        has_app_window: (ex_style & WS_EX_APPWINDOW.0 as isize) != 0,
        is_visible: unsafe { IsWindowVisible(desktop_hwnd) }.as_bool(),
        wallpaper_is_tool_window: we_ex.map(|ex| (ex & WS_EX_TOOLWINDOW.0 as isize) != 0),
        wallpaper_has_app_window: we_ex.map(|ex| (ex & WS_EX_APPWINDOW.0 as isize) != 0),
        wallpaper_visible: linked_we.map(|h| unsafe { IsWindowVisible(h) }.as_bool()),
        wallpaper_rect: linked_we.map(|h| window_rect(h).into()),
        owner_hwnd: (owner_raw != 0).then(|| format!("0x{:X}", owner_raw as usize)),
        window_rect: window_rect(desktop_hwnd).into(),
        work_area_rect: primary_work_area().into(),
        foreground_hwnd: fg_valid.then(|| fmt_hwnd(fg)),
        foreground_title: if fg_valid {
            window_title(fg)
        } else {
            String::new()
        },
    }
}

pub fn is_cursor_over_other_window(own_hwnds: &[isize]) -> bool {
    let mut pt = POINT::default();
    if unsafe { GetCursorPos(&mut pt) }.is_err() {
        return false;
    }
    let hit = unsafe { WindowFromPoint(pt) };
    if hit.0.is_null() {
        return false;
    }
    let root = unsafe { GetAncestor(hit, GA_ROOT) };
    if root.0.is_null() {
        return false;
    }
    if own_hwnds.contains(&(root.0 as isize)) {
        return false;
    }
    let cls = window_class(root);
    !matches!(cls.as_str(), "Progman" | "WorkerW" | "SHELLDLL_DefView")
}

pub fn send_synthetic_taskbar_created(hwnd: HWND) -> Result<(), String> {
    let msg = unsafe { RegisterWindowMessageW(w!("TaskbarCreated")) };
    if msg == 0 {
        return Err("RegisterWindowMessageW(TaskbarCreated) 返回 0".to_string());
    }
    unsafe { PostMessageW(Some(hwnd), msg, WPARAM(0), LPARAM(0)) }
        .map_err(|e| format!("发送模拟 TaskbarCreated 失败: {e}"))
}

pub fn shutdown() {
    set_native_desktop_icons_suppressed(false);
    let handles: Vec<isize> = hooks()
        .lock()
        .ok()
        .map(|mut map| {
            let keys: Vec<isize> = map.keys().copied().collect();
            map.clear();
            keys
        })
        .unwrap_or_default();
    for handle in handles {
        unsafe {
            let hwnd = HWND(handle as _);
            let _ = RemoveWindowSubclass(hwnd, Some(subclass_proc), SUBCLASS_ID);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shell_hierarchy_probe_finds_desktop_host() {
        let snapshot = probe_shell_hierarchy();
        assert!(!snapshot.note.is_empty());
        // Record details in stdout when running with --nocapture.
        println!("shell_hierarchy={snapshot:?}");
        // On a normal interactive Windows desktop, Progman or SHELLDLL_DefView should exist.
        assert!(
            snapshot.def_view_host.is_some()
                || snapshot.progman.is_some()
                || snapshot.shell_window.is_some(),
            "Expected at least one Shell window handle on Windows: {snapshot:?}"
        );
    }

    #[test]
    fn borderless_subclass_eliminates_non_client_top_inset() {
        use windows::Win32::Graphics::Gdi::ClientToScreen;
        use windows::Win32::UI::WindowsAndMessaging::{
            CreateWindowExW, DestroyWindow, GetClientRect, WINDOW_EX_STYLE, WS_OVERLAPPEDWINDOW,
        };

        unsafe {
            let hwnd = CreateWindowExW(
                WINDOW_EX_STYLE(0),
                w!("STATIC"),
                w!("OrbitStart 文件桌面"),
                WS_OVERLAPPEDWINDOW,
                0,
                0,
                1280,
                720,
                None,
                None,
                None,
                None,
            )
            .expect("create hidden test window");

            let hooked = SetWindowSubclass(hwnd, Some(subclass_proc), SUBCLASS_ID, 0).as_bool();
            assert!(hooked, "SetWindowSubclass must succeed");

            ensure_tool_window_style(hwnd);
            let _ = SetWindowPos(
                hwnd,
                None,
                0,
                0,
                1280,
                720,
                SWP_FRAMECHANGED | SWP_NOACTIVATE | SWP_NOZORDER,
            );

            let style = GetWindowLongPtrW(hwnd, GWL_STYLE) as u32;
            let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32;
            let mut wr = RECT::default();
            let mut cr = RECT::default();
            let mut client_origin = POINT::default();
            GetWindowRect(hwnd, &mut wr).expect("GetWindowRect");
            GetClientRect(hwnd, &mut cr).expect("GetClientRect");
            let _ = ClientToScreen(hwnd, &mut client_origin);

            let _ = RemoveWindowSubclass(hwnd, Some(subclass_proc), SUBCLASS_ID);
            let _ = DestroyWindow(hwnd);

            assert_eq!(style & WS_CAPTION.0, 0, "WS_CAPTION must be stripped");
            assert_eq!(style & WS_BORDER.0, 0, "WS_BORDER must be stripped");
            assert_eq!(style & WS_DLGFRAME.0, 0, "WS_DLGFRAME must be stripped");
            assert_ne!(style & WS_POPUP.0, 0, "WS_POPUP must be set");
            assert_ne!(
                ex_style & WS_EX_TOOLWINDOW.0,
                0,
                "WS_EX_TOOLWINDOW must be set"
            );
            assert_eq!(
                client_origin.y, wr.top,
                "nonClientTopInsetPx must be 0 (client_origin.y={}, wr.top={})",
                client_origin.y, wr.top
            );
            assert_eq!(
                cr.bottom - cr.top,
                wr.bottom - wr.top,
                "client height must equal window height (client={}, window={})",
                cr.bottom - cr.top,
                wr.bottom - wr.top
            );
            assert_eq!(wr.bottom - wr.top, 720);
        }
    }
}
