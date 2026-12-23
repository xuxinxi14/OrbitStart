use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;

use serde::{Deserialize, Serialize};
use windows::{
    core::{Interface, PCSTR, PCWSTR},
    Win32::{
        Foundation::{HWND, LPARAM, LRESULT, POINT, WPARAM},
        System::Ole::{OleInitialize, OleUninitialize},
        UI::{
            Input::KeyboardAndMouse::{GetAsyncKeyState, VK_SHIFT},
            Shell::{
                Common::ITEMIDLIST, IContextMenu, IContextMenu2, IContextMenu3, ILFindLastID,
                ILFree, IShellFolder, SHGetDesktopFolder, SHParseDisplayName, CMF_CANRENAME,
                CMF_EXPLORE, CMF_EXTENDEDVERBS, CMF_NORMAL, CMIC_MASK_PTINVOKE,
                CMINVOKECOMMANDINFOEX, GCS_VERBA, GCS_VERBW, SEE_MASK_UNICODE,
            },
            WindowsAndMessaging::{
                AppendMenuW, CreatePopupMenu, CreateWindowExW, DefWindowProcW, DestroyMenu,
                DestroyWindow, DispatchMessageW, GetCursorPos, InsertMenuW, PeekMessageW,
                PostMessageW, RegisterClassW, SetForegroundWindow, TrackPopupMenuEx,
                TranslateMessage, HMENU, MF_BYPOSITION, MF_CHECKED, MF_POPUP, MF_SEPARATOR,
                MF_STRING, MSG, PM_REMOVE, SW_SHOWNORMAL, TPM_LEFTALIGN, TPM_RETURNCMD,
                TPM_RIGHTBUTTON, TPM_TOPALIGN, WM_DRAWITEM, WM_INITMENUPOPUP, WM_MEASUREITEM,
                WM_MENUCHAR, WM_NULL, WNDCLASSW, WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_POPUP,
            },
        },
    },
};

use super::fs_ops;

const CMD_SHELL_FIRST: u32 = 1;
const CMD_SHELL_LAST: u32 = 0x5FFF;

const CMD_VIEW_SMALL: u32 = 0x6001;
const CMD_VIEW_MEDIUM: u32 = 0x6002;
const CMD_VIEW_LARGE: u32 = 0x6003;
const CMD_VIEW_XLARGE: u32 = 0x6004;
const CMD_VIEW_TOGGLE_GRID: u32 = 0x6010;
const CMD_VIEW_ALIGN_GRID: u32 = 0x6011;
const CMD_VIEW_TOGGLE_TODO: u32 = 0x6012;
const CMD_VIEW_TOGGLE_MONITOR: u32 = 0x6013;
const CMD_VIEW_TOGGLE_ORB_HIDE: u32 = 0x6014;
const CMD_VIEW_TOGGLE_TASKBAR: u32 = 0x6015;
const CMD_VIEW_TOGGLE_DRAG_OUT: u32 = 0x6016;

const CMD_SORT_NAME: u32 = 0x6020;
const CMD_SORT_SIZE: u32 = 0x6021;
const CMD_SORT_TYPE: u32 = 0x6022;
const CMD_SORT_MODIFIED: u32 = 0x6023;
const CMD_SORT_ASC: u32 = 0x6024;
const CMD_SORT_DESC: u32 = 0x6025;

const CMD_REFRESH: u32 = 0x6030;
const CMD_CHANGE_WALLPAPER: u32 = 0x6040;
const CMD_QUICK_MIGRATE: u32 = 0x6041;
const CMD_MIGRATE_FOLDER: u32 = 0x6042;
const CMD_OPEN_DOWNLOADS: u32 = 0x6043;
const CMD_COPY_DESKTOP_PATH: u32 = 0x6044;
const CMD_REVEAL_DESKTOP_FOLDER: u32 = 0x6045;
const CMD_OPEN_SETTINGS: u32 = 0x6046;

const CMD_COPY_ITEM_PATHS: u32 = 0x6050;
const CMD_NATIVE_DRAG_OUT: u32 = 0x6051;
const CMD_REMOVE_REF: u32 = 0x6052;
const CMD_MOVE_NATIVE_DESKTOP: u32 = 0x6060;
const CMD_MOVE_DESKTOP_BASE: u32 = 0x6100;

static NATIVE_MENU_OPEN: AtomicBool = AtomicBool::new(false);
static CLASS_REGISTERED: OnceLock<Result<(), String>> = OnceLock::new();

#[derive(Default)]
struct ActiveMenuHook {
    cm2: Option<IContextMenu2>,
    cm3: Option<IContextMenu3>,
}

thread_local! {
    static MENU_HOOK: std::cell::RefCell<ActiveMenuHook> = std::cell::RefCell::new(ActiveMenuHook::default());
}

struct MenuOpenGuard;
impl MenuOpenGuard {
    fn try_enter() -> Option<Self> {
        NATIVE_MENU_OPEN
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .ok()
            .map(|_| Self)
    }
}
impl Drop for MenuOpenGuard {
    fn drop(&mut self) {
        NATIVE_MENU_OPEN.store(false, Ordering::SeqCst);
    }
}

struct OleGuard(bool);
impl OleGuard {
    fn init() -> Self {
        let ok = unsafe { OleInitialize(None) }.is_ok();
        Self(ok)
    }
}
impl Drop for OleGuard {
    fn drop(&mut self) {
        if self.0 {
            unsafe { OleUninitialize() };
        }
    }
}

struct PidlGuard(*mut ITEMIDLIST);
impl Drop for PidlGuard {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe { ILFree(Some(self.0.cast_const())) };
        }
    }
}

struct HMenuGuard(HMENU);
impl Drop for HMenuGuard {
    fn drop(&mut self) {
        if !self.0 .0.is_null() {
            unsafe {
                let _ = DestroyMenu(self.0);
            }
        }
    }
}

struct HwndGuard(HWND);
impl Drop for HwndGuard {
    fn drop(&mut self) {
        if !self.0 .0.is_null() {
            unsafe {
                let _ = DestroyWindow(self.0);
            }
        }
    }
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeMenuDesktopTarget {
    pub id: String,
    pub name: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeMenuViewState {
    pub desktop_name: String,
    pub icon_size: String,
    pub is_grid_mode: bool,
    pub todo_enabled: bool,
    pub monitor_enabled: bool,
    pub orb_auto_hide: bool,
    pub auto_hide_taskbar: bool,
    pub direct_drag_out: bool,
    pub sort_by: String,
    pub sort_asc: bool,
    pub is_ref_item: bool,
    pub other_desktops: Vec<NativeMenuDesktopTarget>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeContextMenuOutcome {
    pub action: String,
    pub value: Option<String>,
    pub created_id: Option<String>,
    pub created_name: Option<String>,
    pub shell_invoked: bool,
}

impl NativeContextMenuOutcome {
    pub fn none() -> Self {
        Self {
            action: "none".to_string(),
            value: None,
            created_id: None,
            created_name: None,
            shell_invoked: false,
        }
    }

    pub fn simple(action: &str) -> Self {
        Self {
            action: action.to_string(),
            value: None,
            created_id: None,
            created_name: None,
            shell_invoked: false,
        }
    }

    pub fn with_value(action: &str, value: impl Into<String>) -> Self {
        Self {
            action: action.to_string(),
            value: Some(value.into()),
            created_id: None,
            created_name: None,
            shell_invoked: false,
        }
    }
}

fn to_wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain([0]).collect()
}

fn parse_pidl(path: &Path) -> Result<PidlGuard, String> {
    let clean = fs_ops::strip_verbatim_prefix(path);
    let wide = to_wide(&clean.to_string_lossy());
    let mut pidl: *mut ITEMIDLIST = std::ptr::null_mut();
    unsafe {
        SHParseDisplayName(PCWSTR(wide.as_ptr()), None, &mut pidl, 0, None)
            .map_err(|e| format!("SHParseDisplayName 失败 ({}): {e}", clean.display()))?;
    }
    if pidl.is_null() {
        return Err(format!("无法解析 Shell 路径: {}", clean.display()));
    }
    Ok(PidlGuard(pidl))
}

unsafe extern "system" fn menu_host_wnd_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    match msg {
        WM_INITMENUPOPUP | WM_DRAWITEM | WM_MEASUREITEM | WM_MENUCHAR => {
            let handled = MENU_HOOK.with(|cell| {
                let hook = cell.borrow();
                if let Some(ref cm3) = hook.cm3 {
                    let mut result = LRESULT(0);
                    if cm3
                        .HandleMenuMsg2(msg, wparam, lparam, Some(&mut result))
                        .is_ok()
                    {
                        return Some(result);
                    }
                }
                if let Some(ref cm2) = hook.cm2 {
                    if cm2.HandleMenuMsg(msg, wparam, lparam).is_ok() {
                        return Some(LRESULT(0));
                    }
                }
                None
            });
            if let Some(res) = handled {
                return res;
            }
        }
        _ => {}
    }
    DefWindowProcW(hwnd, msg, wparam, lparam)
}

fn ensure_host_window_class() -> Result<(), String> {
    CLASS_REGISTERED
        .get_or_init(|| {
            let class_name = to_wide("OrbitStartShellMenuHost");
            let wc = WNDCLASSW {
                lpfnWndProc: Some(menu_host_wnd_proc),
                lpszClassName: PCWSTR(class_name.as_ptr()),
                ..Default::default()
            };
            let atom = unsafe { RegisterClassW(&wc) };
            if atom == 0 {
                // Class may already exist in this process; that is safe.
            }
            Ok(())
        })
        .clone()
}

fn create_helper_window(pt: POINT) -> Result<HwndGuard, String> {
    ensure_host_window_class()?;
    let class_name = to_wide("OrbitStartShellMenuHost");
    let title = to_wide("");
    let hwnd = unsafe {
        CreateWindowExW(
            WS_EX_TOOLWINDOW | WS_EX_TOPMOST,
            PCWSTR(class_name.as_ptr()),
            PCWSTR(title.as_ptr()),
            WS_POPUP,
            pt.x,
            pt.y,
            1,
            1,
            None,
            None,
            None,
            None,
        )
    }
    .map_err(|e| format!("创建原生菜单宿主窗口失败: {e}"))?;
    Ok(HwndGuard(hwnd))
}

unsafe fn append_string(menu: HMENU, id: u32, text: &str, checked: bool) {
    let wide = to_wide(text);
    let mut flags = MF_STRING;
    if checked {
        flags |= MF_CHECKED;
    }
    let _ = AppendMenuW(menu, flags, id as usize, PCWSTR(wide.as_ptr()));
}

unsafe fn append_sep(menu: HMENU) {
    let _ = AppendMenuW(menu, MF_SEPARATOR, 0, PCWSTR::null());
}

unsafe fn append_popup(menu: HMENU, sub: HMENU, text: &str) {
    let wide = to_wide(text);
    let _ = AppendMenuW(menu, MF_POPUP, sub.0 as usize, PCWSTR(wide.as_ptr()));
}

unsafe fn insert_popup(menu: HMENU, pos: u32, sub: HMENU, text: &str) {
    let wide = to_wide(text);
    let _ = InsertMenuW(
        menu,
        pos,
        MF_BYPOSITION | MF_POPUP,
        sub.0 as usize,
        PCWSTR(wide.as_ptr()),
    );
}

unsafe fn insert_string(menu: HMENU, pos: u32, id: u32, text: &str) {
    let wide = to_wide(text);
    let _ = InsertMenuW(
        menu,
        pos,
        MF_BYPOSITION | MF_STRING,
        id as usize,
        PCWSTR(wide.as_ptr()),
    );
}

unsafe fn insert_sep(menu: HMENU, pos: u32) {
    let _ = InsertMenuW(menu, pos, MF_BYPOSITION | MF_SEPARATOR, 0, PCWSTR::null());
}

fn get_command_verb(cm: &IContextMenu, id_offset: u32) -> Option<String> {
    let mut wide_buf = vec![0u16; 256];
    let ok_w = unsafe {
        cm.GetCommandString(
            id_offset as usize,
            GCS_VERBW,
            None,
            windows::core::PSTR(wide_buf.as_mut_ptr().cast::<u8>()),
            wide_buf.len() as u32,
        )
        .is_ok()
    };
    if ok_w {
        let len = wide_buf
            .iter()
            .position(|&c| c == 0)
            .unwrap_or(wide_buf.len());
        let verb = String::from_utf16_lossy(&wide_buf[..len])
            .trim()
            .to_ascii_lowercase();
        if !verb.is_empty() {
            return Some(verb);
        }
    }

    let mut ansi_buf = vec![0u8; 256];
    let ok_a = unsafe {
        cm.GetCommandString(
            id_offset as usize,
            GCS_VERBA,
            None,
            windows::core::PSTR(ansi_buf.as_mut_ptr()),
            ansi_buf.len() as u32,
        )
        .is_ok()
    };
    if ok_a {
        let len = ansi_buf
            .iter()
            .position(|&c| c == 0)
            .unwrap_or(ansi_buf.len());
        let verb = String::from_utf8_lossy(&ansi_buf[..len])
            .trim()
            .to_ascii_lowercase();
        if !verb.is_empty() {
            return Some(verb);
        }
    }
    None
}

fn invoke_shell_command(
    cm: &IContextMenu,
    hwnd: HWND,
    id_offset: u32,
    pt: POINT,
    working_dir: &Path,
) -> Result<(), String> {
    let dir_clean = fs_ops::strip_verbatim_prefix(working_dir);
    let dir_wide = to_wide(&dir_clean.to_string_lossy());
    let dir_ansi = std::ffi::CString::new(dir_clean.to_string_lossy().as_bytes()).ok();

    let mut info = CMINVOKECOMMANDINFOEX {
        cbSize: std::mem::size_of::<CMINVOKECOMMANDINFOEX>() as u32,
        fMask: SEE_MASK_UNICODE | CMIC_MASK_PTINVOKE,
        hwnd,
        lpVerb: PCSTR(id_offset as usize as *const u8),
        lpVerbW: PCWSTR(id_offset as usize as *const u16),
        lpDirectory: dir_ansi
            .as_ref()
            .map(|c| PCSTR(c.as_ptr().cast::<u8>()))
            .unwrap_or(PCSTR::null()),
        lpDirectoryW: PCWSTR(dir_wide.as_ptr()),
        nShow: SW_SHOWNORMAL.0,
        ptInvoke: pt,
        ..Default::default()
    };

    unsafe {
        cm.InvokeCommand((&mut info as *mut CMINVOKECOMMANDINFOEX).cast())
            .map_err(|e| format!("执行系统右键命令失败: {e}"))
    }
}

fn snapshot_dir_names(dir: &Path) -> HashSet<String> {
    let mut set = HashSet::new();
    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if !name.is_empty() {
                set.insert(name);
            }
        }
    }
    set
}

fn pump_thread_messages_briefly() {
    unsafe {
        let mut msg = MSG::default();
        for _ in 0..32 {
            if !PeekMessageW(&mut msg, None, 0, 0, PM_REMOVE).as_bool() {
                break;
            }
            let _ = TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
    }
}

fn map_orbit_command(
    cmd: u32,
    view_state: &NativeMenuViewState,
) -> Option<NativeContextMenuOutcome> {
    match cmd {
        CMD_VIEW_SMALL => Some(NativeContextMenuOutcome::with_value("iconSize", "small")),
        CMD_VIEW_MEDIUM => Some(NativeContextMenuOutcome::with_value("iconSize", "medium")),
        CMD_VIEW_LARGE => Some(NativeContextMenuOutcome::with_value("iconSize", "large")),
        CMD_VIEW_XLARGE => Some(NativeContextMenuOutcome::with_value("iconSize", "xlarge")),
        CMD_VIEW_TOGGLE_GRID => Some(NativeContextMenuOutcome::simple("toggleGrid")),
        CMD_VIEW_ALIGN_GRID => Some(NativeContextMenuOutcome::simple("alignGrid")),
        CMD_VIEW_TOGGLE_TODO => Some(NativeContextMenuOutcome::simple("toggleTodo")),
        CMD_VIEW_TOGGLE_MONITOR => Some(NativeContextMenuOutcome::simple("toggleMonitor")),
        CMD_VIEW_TOGGLE_ORB_HIDE => Some(NativeContextMenuOutcome::simple("toggleOrbHide")),
        CMD_VIEW_TOGGLE_TASKBAR => Some(NativeContextMenuOutcome::simple("toggleTaskbar")),
        CMD_VIEW_TOGGLE_DRAG_OUT => Some(NativeContextMenuOutcome::simple("toggleDirectDragOut")),
        CMD_SORT_NAME => Some(NativeContextMenuOutcome::with_value("sort", "name")),
        CMD_SORT_SIZE => Some(NativeContextMenuOutcome::with_value("sort", "size")),
        CMD_SORT_TYPE => Some(NativeContextMenuOutcome::with_value("sort", "type")),
        CMD_SORT_MODIFIED => Some(NativeContextMenuOutcome::with_value("sort", "modified")),
        CMD_SORT_ASC => Some(NativeContextMenuOutcome::with_value("sortDir", "asc")),
        CMD_SORT_DESC => Some(NativeContextMenuOutcome::with_value("sortDir", "desc")),
        CMD_REFRESH => Some(NativeContextMenuOutcome::simple("refresh")),
        CMD_CHANGE_WALLPAPER => Some(NativeContextMenuOutcome::simple("changeWallpaper")),
        CMD_QUICK_MIGRATE => Some(NativeContextMenuOutcome::simple("quickMigrate")),
        CMD_MIGRATE_FOLDER => Some(NativeContextMenuOutcome::simple("migrateFolder")),
        CMD_OPEN_DOWNLOADS => Some(NativeContextMenuOutcome::simple("openDownloads")),
        CMD_COPY_DESKTOP_PATH => Some(NativeContextMenuOutcome::simple("copyDesktopPath")),
        CMD_REVEAL_DESKTOP_FOLDER => Some(NativeContextMenuOutcome::simple("revealDesktopFolder")),
        CMD_OPEN_SETTINGS => Some(NativeContextMenuOutcome::simple("openSettings")),
        CMD_COPY_ITEM_PATHS => Some(NativeContextMenuOutcome::simple("copyItemPaths")),
        CMD_NATIVE_DRAG_OUT => Some(NativeContextMenuOutcome::simple("nativeDragOut")),
        CMD_REMOVE_REF => Some(NativeContextMenuOutcome::simple("removeRef")),
        CMD_MOVE_NATIVE_DESKTOP => Some(NativeContextMenuOutcome::with_value(
            "moveToDesktop",
            "__native_desktop__",
        )),
        c if c >= CMD_MOVE_DESKTOP_BASE => {
            let idx = (c - CMD_MOVE_DESKTOP_BASE) as usize;
            view_state
                .other_desktops
                .get(idx)
                .map(|d| NativeContextMenuOutcome::with_value("moveToDesktop", d.id.clone()))
        }
        _ => None,
    }
}

pub fn show_native_context_menu_blocking(
    desktop_dir: PathBuf,
    item_paths: Vec<PathBuf>,
    view_state: NativeMenuViewState,
) -> Result<(NativeContextMenuOutcome, Vec<String>), String> {
    let Some(_open_guard) = MenuOpenGuard::try_enter() else {
        return Ok((NativeContextMenuOutcome::none(), Vec::new()));
    };

    let _ole = OleGuard::init();
    let mut pt = POINT::default();
    unsafe {
        let _ = GetCursorPos(&mut pt);
    }
    let shift_down = unsafe { (GetAsyncKeyState(VK_SHIFT.0 as i32) as u16 & 0x8000) != 0 };
    let helper = create_helper_window(pt)?;

    let clean_dir = fs_ops::strip_verbatim_prefix(&desktop_dir);
    if !clean_dir.exists() {
        return Err(format!("桌面目录不存在: {}", clean_dir.display()));
    }

    let is_item_menu = !item_paths.is_empty();
    let desktop_folder: IShellFolder =
        unsafe { SHGetDesktopFolder().map_err(|e| format!("SHGetDesktopFolder 失败: {e}"))? };

    let dir_pidl = parse_pidl(&clean_dir)?;
    let target_folder: IShellFolder = unsafe {
        desktop_folder
            .BindToObject(dir_pidl.0.cast_const(), None)
            .map_err(|e| format!("绑定桌面 Shell 文件夹失败: {e}"))?
    };

    let mut _child_guards: Vec<PidlGuard> = Vec::new();
    let cm: IContextMenu = if is_item_menu {
        let mut child_ptrs: Vec<*const ITEMIDLIST> = Vec::new();
        let mut parent_folder_override: Option<IShellFolder> = None;

        // If all items share the same parent folder (could differ from desktop_dir for virtual refs),
        // bind that parent folder cleanly.
        let first_parent = item_paths.first().and_then(|p| {
            fs_ops::strip_verbatim_prefix(p)
                .parent()
                .map(Path::to_path_buf)
        });
        let same_as_desktop = first_parent.as_ref().is_some_and(|p| {
            fs_ops::canonical_folder_key(p) == fs_ops::canonical_folder_key(&clean_dir)
        });
        if !same_as_desktop {
            if let Some(ref pdir) = first_parent {
                if pdir.exists() {
                    if let Ok(ppidl) = parse_pidl(pdir) {
                        if let Ok(pf) = unsafe {
                            desktop_folder
                                .BindToObject::<_, IShellFolder>(ppidl.0.cast_const(), None)
                        } {
                            parent_folder_override = Some(pf);
                        }
                    }
                }
            }
        }

        for p in &item_paths {
            let clean = fs_ops::strip_verbatim_prefix(p);
            if !clean.exists() {
                continue;
            }
            if let Ok(guard) = parse_pidl(&clean) {
                let last = unsafe { ILFindLastID(guard.0.cast_const()) };
                if !last.is_null() {
                    child_ptrs.push(last);
                    _child_guards.push(guard);
                }
            }
        }
        if child_ptrs.is_empty() {
            return Err("选中的文件当前不可访问".to_string());
        }
        let folder_ref = parent_folder_override.as_ref().unwrap_or(&target_folder);
        unsafe {
            folder_ref
                .GetUIObjectOf::<IContextMenu>(helper.0, &child_ptrs, None)
                .map_err(|e| format!("获取原生文件右键菜单失败: {e}"))?
        }
    } else {
        unsafe {
            target_folder
                .CreateViewObject::<IContextMenu>(helper.0)
                .map_err(|e| format!("获取原生桌面背景右键菜单失败: {e}"))?
        }
    };

    let cm2 = cm.cast::<IContextMenu2>().ok();
    let cm3 = cm.cast::<IContextMenu3>().ok();

    let hmenu =
        HMenuGuard(unsafe { CreatePopupMenu() }.map_err(|e| format!("CreatePopupMenu 失败: {e}"))?);

    let mut qflags = CMF_NORMAL | CMF_EXPLORE;
    if is_item_menu {
        qflags |= CMF_CANRENAME;
    }
    if shift_down {
        qflags |= CMF_EXTENDEDVERBS;
    }
    unsafe {
        cm.QueryContextMenu(hmenu.0, 0, CMD_SHELL_FIRST, CMD_SHELL_LAST, qflags)
            .ok()
            .map_err(|e| format!("填充系统右键菜单失败: {e}"))?;
    }

    // Build OrbitStart submenus (ownership transferred to hmenu once inserted/appended)
    unsafe {
        if is_item_menu {
            append_sep(hmenu.0);
            if let Ok(orbit_sub) = CreatePopupMenu() {
                if let Ok(move_sub) = CreatePopupMenu() {
                    for (idx, desk) in view_state.other_desktops.iter().enumerate() {
                        append_string(
                            move_sub,
                            CMD_MOVE_DESKTOP_BASE + idx as u32,
                            &desk.name,
                            false,
                        );
                    }
                    if !view_state.other_desktops.is_empty() {
                        append_sep(move_sub);
                    }
                    append_string(move_sub, CMD_MOVE_NATIVE_DESKTOP, "Windows 原桌面", false);
                    append_sep(move_sub);
                    append_string(move_sub, CMD_QUICK_MIGRATE, "打开快速迁移窗口…", false);
                    append_popup(orbit_sub, move_sub, "移动到其他桌面");
                }
                append_string(orbit_sub, CMD_COPY_ITEM_PATHS, "复制文件地址", false);
                append_string(
                    orbit_sub,
                    CMD_NATIVE_DRAG_OUT,
                    "发起原生拖出（选中项）",
                    false,
                );
                if view_state.is_ref_item {
                    append_sep(orbit_sub);
                    append_string(orbit_sub, CMD_REMOVE_REF, "移除桌面快捷入口", false);
                }
                append_popup(hmenu.0, orbit_sub, "OrbitStart 多桌面");
            }
        } else {
            // Top of background menu: 查看(V) / 排序方式(O) / 刷新(E) — mirrors native Windows desktop!
            let mut pos = 0u32;
            if let Ok(view_sub) = CreatePopupMenu() {
                append_string(
                    view_sub,
                    CMD_VIEW_SMALL,
                    "小图标",
                    view_state.icon_size == "small",
                );
                append_string(
                    view_sub,
                    CMD_VIEW_MEDIUM,
                    "中等图标",
                    view_state.icon_size == "medium",
                );
                append_string(
                    view_sub,
                    CMD_VIEW_LARGE,
                    "大图标",
                    view_state.icon_size == "large",
                );
                append_string(
                    view_sub,
                    CMD_VIEW_XLARGE,
                    "超大图标",
                    view_state.icon_size == "xlarge",
                );
                append_sep(view_sub);
                append_string(
                    view_sub,
                    CMD_VIEW_TOGGLE_GRID,
                    "将图标与网格对齐",
                    view_state.is_grid_mode,
                );
                append_string(view_sub, CMD_VIEW_ALIGN_GRID, "按网格自动整理图标", false);
                append_sep(view_sub);
                append_string(
                    view_sub,
                    CMD_VIEW_TOGGLE_TODO,
                    "显示桌面待办清单",
                    view_state.todo_enabled,
                );
                append_string(
                    view_sub,
                    CMD_VIEW_TOGGLE_MONITOR,
                    "显示 CPU / 内存 / GPU 监测",
                    view_state.monitor_enabled,
                );
                append_string(
                    view_sub,
                    CMD_VIEW_TOGGLE_ORB_HIDE,
                    "悬浮球贴边自动隐藏",
                    view_state.orb_auto_hide,
                );
                append_string(
                    view_sub,
                    CMD_VIEW_TOGGLE_TASKBAR,
                    "自动隐藏系统任务栏",
                    view_state.auto_hide_taskbar,
                );
                append_string(
                    view_sub,
                    CMD_VIEW_TOGGLE_DRAG_OUT,
                    "拖动直接拖出到外部软件",
                    view_state.direct_drag_out,
                );
                insert_popup(hmenu.0, pos, view_sub, "查看(&V)");
                pos += 1;
            }

            if let Ok(sort_sub) = CreatePopupMenu() {
                append_string(
                    sort_sub,
                    CMD_SORT_NAME,
                    "名称",
                    view_state.sort_by == "name",
                );
                append_string(
                    sort_sub,
                    CMD_SORT_SIZE,
                    "大小",
                    view_state.sort_by == "size",
                );
                append_string(
                    sort_sub,
                    CMD_SORT_TYPE,
                    "项目类型",
                    view_state.sort_by == "type",
                );
                append_string(
                    sort_sub,
                    CMD_SORT_MODIFIED,
                    "修改日期",
                    view_state.sort_by == "modified",
                );
                append_sep(sort_sub);
                append_string(sort_sub, CMD_SORT_ASC, "升序", view_state.sort_asc);
                append_string(sort_sub, CMD_SORT_DESC, "降序", !view_state.sort_asc);
                insert_popup(hmenu.0, pos, sort_sub, "排序方式(&O)");
                pos += 1;
            }

            insert_string(hmenu.0, pos, CMD_REFRESH, "刷新(&E)");
            pos += 1;
            insert_sep(hmenu.0, pos);

            // Bottom of background menu: OrbitStart desktop wallpaper & migration tools
            append_sep(hmenu.0);
            append_string(
                hmenu.0,
                CMD_CHANGE_WALLPAPER,
                &format!("更换「{}」壁纸…", view_state.desktop_name),
                false,
            );
            if let Ok(tools_sub) = CreatePopupMenu() {
                append_string(
                    tools_sub,
                    CMD_QUICK_MIGRATE,
                    "快速迁移资源（跨原桌面 / 各桌面）…",
                    false,
                );
                append_string(
                    tools_sub,
                    CMD_MIGRATE_FOLDER,
                    &format!("迁移「{}」存储位置…", view_state.desktop_name),
                    false,
                );
                append_string(tools_sub, CMD_OPEN_DOWNLOADS, "从下载目录挑选文件…", false);
                append_sep(tools_sub);
                append_string(tools_sub, CMD_COPY_DESKTOP_PATH, "复制当前桌面路径", false);
                append_string(
                    tools_sub,
                    CMD_REVEAL_DESKTOP_FOLDER,
                    "在资源管理器中打开目录",
                    false,
                );
                append_sep(tools_sub);
                append_string(
                    tools_sub,
                    CMD_OPEN_SETTINGS,
                    "打开 Orbit Desktop 设置…",
                    false,
                );
                append_popup(hmenu.0, tools_sub, "OrbitStart 桌面管理");
            }
        }
    }

    // Install thread-local hook so 3rd-party icons & submenus (7-Zip, QQ, Notepad++, New >) render natively
    MENU_HOOK.with(|cell| {
        *cell.borrow_mut() = ActiveMenuHook { cm2, cm3 };
    });

    let chosen = unsafe {
        let _ = SetForegroundWindow(helper.0);
        let cmd = TrackPopupMenuEx(
            hmenu.0,
            (TPM_LEFTALIGN | TPM_TOPALIGN | TPM_RETURNCMD | TPM_RIGHTBUTTON).0,
            pt.x,
            pt.y,
            helper.0,
            None,
        );
        let _ = PostMessageW(Some(helper.0), WM_NULL, WPARAM(0), LPARAM(0));
        cmd.0 as u32
    };

    // Always clear thread-local hook before COM objects drop
    MENU_HOOK.with(|cell| {
        *cell.borrow_mut() = ActiveMenuHook::default();
    });

    if chosen == 0 {
        return Ok((NativeContextMenuOutcome::none(), Vec::new()));
    }

    if let Some(orbit_outcome) = map_orbit_command(chosen, &view_state) {
        return Ok((orbit_outcome, Vec::new()));
    }

    if (CMD_SHELL_FIRST..=CMD_SHELL_LAST).contains(&chosen) {
        let id_offset = chosen - CMD_SHELL_FIRST;
        let verb = get_command_verb(&cm, id_offset);

        // Intercept verbs that need OrbitStart UI coordination
        if let Some(ref v) = verb {
            if v == "rename" && is_item_menu {
                return Ok((NativeContextMenuOutcome::simple("rename"), Vec::new()));
            }
            if v == "properties" && is_item_menu && item_paths.len() == 1 {
                return Ok((NativeContextMenuOutcome::simple("properties"), Vec::new()));
            }
        }

        let before_names = snapshot_dir_names(&clean_dir);
        invoke_shell_command(&cm, helper.0, id_offset, pt, &clean_dir)?;
        pump_thread_messages_briefly();

        let after_names = snapshot_dir_names(&clean_dir);
        let mut newly_created: Vec<String> =
            after_names.difference(&before_names).cloned().collect();
        newly_created.sort();

        let mut outcome = match verb.as_deref() {
            Some("cut") => NativeContextMenuOutcome::simple("cut"),
            Some("copy") => NativeContextMenuOutcome::simple("copy"),
            _ => NativeContextMenuOutcome::simple("shell"),
        };
        outcome.shell_invoked = true;
        return Ok((outcome, newly_created));
    }

    Ok((NativeContextMenuOutcome::none(), Vec::new()))
}
