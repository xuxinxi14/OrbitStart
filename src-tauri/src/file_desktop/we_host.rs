use serde::Serialize;
use std::collections::HashSet;
use std::os::windows::process::CommandExt;
use std::path::Path;
use std::process::Command;
use std::time::{Duration, Instant};
use windows::{
    core::BOOL,
    Win32::{
        Foundation::{HWND, LPARAM, RECT},
        Graphics::Dwm::{
            DwmSetWindowAttribute, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_DONOTROUND,
            DWM_WINDOW_CORNER_PREFERENCE,
        },
        UI::WindowsAndMessaging::{
            EnumWindows, GetClassNameW, GetWindowLongPtrW, GetWindowTextW,
            GetWindowThreadProcessId, IsWindow, IsWindowVisible, SetWindowLongPtrW, SetWindowPos,
            GWL_EXSTYLE, GWL_STYLE, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOSENDCHANGING,
            SWP_SHOWWINDOW, WS_BORDER, WS_CAPTION, WS_DLGFRAME, WS_EX_APPWINDOW, WS_EX_NOACTIVATE,
            WS_EX_TOOLWINDOW, WS_MAXIMIZEBOX, WS_MINIMIZEBOX, WS_POPUP, WS_SYSMENU, WS_THICKFRAME,
        },
    },
};

pub const ORBIT_WE_WINDOW_NAME: &str = "OrbitStartD0Wallpaper";
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WeWindowMatch {
    pub hwnd_raw: isize,
    pub hwnd: String,
    pub pid: u32,
    pub class_name: String,
    pub title: String,
    pub visible: bool,
    pub is_tool_window: bool,
    pub has_app_window: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WeOpenReport {
    pub window: WeWindowMatch,
    pub original_class: String,
    pub original_title: String,
    pub original_tool_window: bool,
    pub original_app_window: bool,
    pub command_line: String,
    pub elapsed_ms: u64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WeCloseReport {
    pub command_line: String,
    pub closed_cleanly: bool,
    pub residual_window: Option<WeWindowMatch>,
    pub elapsed_ms: u64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessMemorySample {
    pub pid: u32,
    pub name: String,
    pub working_set_mb: f64,
    pub private_mb: f64,
}

fn read_class(hwnd: HWND) -> String {
    let mut buf = [0u16; 128];
    let n = unsafe { GetClassNameW(hwnd, &mut buf) };
    if n <= 0 {
        String::new()
    } else {
        String::from_utf16_lossy(&buf[..n as usize])
    }
}

fn read_title(hwnd: HWND) -> String {
    let mut buf = [0u16; 256];
    let n = unsafe { GetWindowTextW(hwnd, &mut buf) };
    if n <= 0 {
        String::new()
    } else {
        String::from_utf16_lossy(&buf[..n as usize])
    }
}

fn we_process_pids() -> HashSet<u32> {
    let mut pids = HashSet::new();
    let _ = crate::windows_process::find::<()>(|name, pid| {
        if name.eq_ignore_ascii_case("wallpaper32.exe")
            || name.eq_ignore_ascii_case("wallpaper64.exe")
            || name.eq_ignore_ascii_case("webwallpaper32.exe")
            || name.eq_ignore_ascii_case("ui32.exe")
        {
            pids.insert(pid);
        }
        None
    });
    pids
}

pub fn is_we_play_window_alive(hwnd_raw: isize) -> bool {
    if hwnd_raw == 0 {
        return false;
    }
    let hwnd = HWND(hwnd_raw as _);
    unsafe {
        if !IsWindow(Some(hwnd)).as_bool() || !IsWindowVisible(hwnd).as_bool() {
            return false;
        }
    }
    let mut pid = 0u32;
    unsafe {
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
    }
    if pid == 0 {
        return false;
    }
    we_process_pids().contains(&pid)
}

pub fn find_we_play_window(window_name: &str) -> Option<WeWindowMatch> {
    let pids = we_process_pids();
    struct Search {
        target: String,
        pids: HashSet<u32>,
        found: Option<WeWindowMatch>,
    }

    unsafe extern "system" fn enum_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let s = &mut *(lparam.0 as *mut Search);
        let title = read_title(hwnd);
        if title.is_empty() {
            return BOOL(1);
        }
        if !title.eq_ignore_ascii_case(&s.target)
            && !title
                .to_ascii_lowercase()
                .contains(&s.target.to_ascii_lowercase())
        {
            return BOOL(1);
        }
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if !s.pids.is_empty() && !s.pids.contains(&pid) {
            return BOOL(1);
        }
        let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        s.found = Some(WeWindowMatch {
            hwnd_raw: hwnd.0 as isize,
            hwnd: format!("0x{:X}", hwnd.0 as usize),
            pid,
            class_name: read_class(hwnd),
            title,
            visible: IsWindowVisible(hwnd).as_bool(),
            is_tool_window: (ex & WS_EX_TOOLWINDOW.0 as isize) != 0,
            has_app_window: (ex & WS_EX_APPWINDOW.0 as isize) != 0,
        });
        BOOL(0)
    }

    let mut search = Search {
        target: window_name.to_string(),
        pids,
        found: None,
    };
    unsafe {
        let _ = EnumWindows(
            Some(enum_proc),
            LPARAM((&mut search as *mut Search) as isize),
        );
    }
    search.found
}

pub fn list_all_named_windows(window_name: &str) -> Vec<WeWindowMatch> {
    let pids = we_process_pids();
    struct Search {
        target: String,
        pids: HashSet<u32>,
        found: Vec<WeWindowMatch>,
    }

    unsafe extern "system" fn enum_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let s = &mut *(lparam.0 as *mut Search);
        let title = read_title(hwnd);
        if !title
            .to_ascii_lowercase()
            .contains(&s.target.to_ascii_lowercase())
        {
            return BOOL(1);
        }
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if !s.pids.is_empty() && !s.pids.contains(&pid) {
            return BOOL(1);
        }
        let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        s.found.push(WeWindowMatch {
            hwnd_raw: hwnd.0 as isize,
            hwnd: format!("0x{:X}", hwnd.0 as usize),
            pid,
            class_name: read_class(hwnd),
            title,
            visible: IsWindowVisible(hwnd).as_bool(),
            is_tool_window: (ex & WS_EX_TOOLWINDOW.0 as isize) != 0,
            has_app_window: (ex & WS_EX_APPWINDOW.0 as isize) != 0,
        });
        BOOL(1)
    }

    let mut search = Search {
        target: window_name.to_string(),
        pids,
        found: Vec::new(),
    };
    unsafe {
        let _ = EnumWindows(
            Some(enum_proc),
            LPARAM((&mut search as *mut Search) as isize),
        );
    }
    search.found
}

pub fn open_in_window_spawn(
    exe: &str,
    project_json: &str,
    work_area: RECT,
) -> Result<(WeOpenReport, String), String> {
    let path = Path::new(project_json);
    if !path.is_file() {
        return Err(format!("壁纸 project.json 不存在: {project_json}"));
    }
    if !path
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("json"))
    {
        return Err("仅允许加载 project.json 壁纸描述文件".to_string());
    }
    let clean_path = super::drag_drop::normalize_shell_path(path)?;
    let clean_str = clean_path.to_string_lossy().to_string();

    if let Some(item) = super::we_library::parse_project_json(&clean_path, "workshop_local", false)
    {
        if item.blocked_by_default {
            return Err("安全策略：默认禁止自动执行 application 类型壁纸".to_string());
        }
    }

    let w = (work_area.right - work_area.left).max(320);
    let h = (work_area.bottom - work_area.top).max(200);
    let args = vec![
        "-control".to_string(),
        "openWallpaper".to_string(),
        "-file".to_string(),
        clean_str.clone(),
        "-playInWindow".to_string(),
        ORBIT_WE_WINDOW_NAME.to_string(),
        "-width".to_string(),
        w.to_string(),
        "-height".to_string(),
        h.to_string(),
        "-x".to_string(),
        work_area.left.to_string(),
        "-y".to_string(),
        work_area.top.to_string(),
        "-borderless".to_string(),
    ];
    let command_line = format!("\"{exe}\" {}", args.join(" "));
    let start = Instant::now();

    Command::new(exe)
        .args(&args)
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|e| format!("发送 openWallpaper 指令失败: {e}"))?;

    let deadline = start + Duration::from_secs(7);
    let mut found = None;
    while Instant::now() < deadline {
        if let Some(m) = find_we_play_window(ORBIT_WE_WINDOW_NAME) {
            found = Some(m);
            break;
        }
        std::thread::sleep(Duration::from_millis(100));
    }

    let Some(win) = found else {
        return Err(format!(
            "已发送指令，但 7 秒内未枚举到标题包含 \"{ORBIT_WE_WINDOW_NAME}\" 的 Wallpaper Engine 播放窗口"
        ));
    };

    let report = WeOpenReport {
        original_class: win.class_name.clone(),
        original_title: win.title.clone(),
        original_tool_window: win.is_tool_window,
        original_app_window: win.has_app_window,
        window: win,
        command_line,
        elapsed_ms: start.elapsed().as_millis() as u64,
    };
    Ok((report, clean_str))
}

pub fn apply_embedded_style_and_position(
    we_hwnd: HWND,
    desktop_hwnd: HWND,
    work_area: RECT,
) -> Option<WeWindowMatch> {
    unsafe {
        if !IsWindow(Some(we_hwnd)).as_bool() {
            return None;
        }
        let style = GetWindowLongPtrW(we_hwnd, GWL_STYLE);
        let strip = (WS_CAPTION.0
            | WS_BORDER.0
            | WS_DLGFRAME.0
            | WS_THICKFRAME.0
            | WS_MINIMIZEBOX.0
            | WS_MAXIMIZEBOX.0
            | WS_SYSMENU.0) as isize;
        let next_style = (style & !strip) | WS_POPUP.0 as isize;
        if next_style != style {
            SetWindowLongPtrW(we_hwnd, GWL_STYLE, next_style);
        }

        let ex = GetWindowLongPtrW(we_hwnd, GWL_EXSTYLE);
        let next_ex = (ex | WS_EX_TOOLWINDOW.0 as isize | WS_EX_NOACTIVATE.0 as isize)
            & !(WS_EX_APPWINDOW.0 as isize);
        if next_ex != ex {
            SetWindowLongPtrW(we_hwnd, GWL_EXSTYLE, next_ex);
        }

        let no_round: DWM_WINDOW_CORNER_PREFERENCE = DWMWCP_DONOTROUND;
        let _ = DwmSetWindowAttribute(
            we_hwnd,
            DWMWA_WINDOW_CORNER_PREFERENCE,
            (&no_round as *const DWM_WINDOW_CORNER_PREFERENCE).cast(),
            std::mem::size_of::<DWM_WINDOW_CORNER_PREFERENCE>() as u32,
        );

        let _ = SetWindowPos(
            we_hwnd,
            Some(desktop_hwnd),
            work_area.left,
            work_area.top,
            (work_area.right - work_area.left).max(1),
            (work_area.bottom - work_area.top).max(1),
            SWP_FRAMECHANGED | SWP_NOACTIVATE | SWP_NOSENDCHANGING | SWP_SHOWWINDOW,
        );
    }
    find_we_play_window(ORBIT_WE_WINDOW_NAME)
}

pub fn close_named_window(exe: &str) -> WeCloseReport {
    let args = [
        "-control",
        "closeWallpaper",
        "-location",
        ORBIT_WE_WINDOW_NAME,
    ];
    let command_line = format!("\"{exe}\" {}", args.join(" "));
    let start = Instant::now();
    let _ = Command::new(exe)
        .args(args)
        .creation_flags(CREATE_NO_WINDOW)
        .spawn();

    let deadline = start + Duration::from_secs(3);
    while Instant::now() < deadline {
        if find_we_play_window(ORBIT_WE_WINDOW_NAME).is_none() {
            return WeCloseReport {
                command_line,
                closed_cleanly: true,
                residual_window: None,
                elapsed_ms: start.elapsed().as_millis() as u64,
            };
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    let residual = find_we_play_window(ORBIT_WE_WINDOW_NAME);
    WeCloseReport {
        command_line,
        closed_cleanly: residual.is_none(),
        residual_window: residual,
        elapsed_ms: start.elapsed().as_millis() as u64,
    }
}

pub fn sample_we_and_orbit_processes() -> Vec<ProcessMemorySample> {
    let my_pid = std::process::id();
    let script = format!(
        "Get-CimInstance Win32_Process | Where-Object {{ $_.Name -match '^(wallpaper32|wallpaper64|webwallpaper32|ui32)\\.exe$' -or $_.ProcessId -eq {my_pid} }} | ForEach-Object {{ \"$($_.ProcessId)|$($_.Name)|$($_.WorkingSetSize)|$($_.PrivatePageCount)\" }}"
    );
    let Ok(out) = Command::new("powershell.exe")
        .args(["-NoProfile", "-Command", &script])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
    else {
        return Vec::new();
    };
    let text = String::from_utf8_lossy(&out.stdout);
    let mut list = Vec::new();
    for line in text.lines() {
        let parts: Vec<&str> = line.trim().split('|').collect();
        if parts.len() != 4 {
            continue;
        }
        let Ok(pid) = parts[0].parse::<u32>() else {
            continue;
        };
        let ws = parts[2].parse::<f64>().unwrap_or(0.0) / (1024.0 * 1024.0);
        let priv_b = parts[3].parse::<f64>().unwrap_or(0.0) / (1024.0 * 1024.0);
        list.push(ProcessMemorySample {
            pid,
            name: parts[1].to_string(),
            working_set_mb: (ws * 10.0).round() / 10.0,
            private_mb: (priv_b * 10.0).round() / 10.0,
        });
    }
    list.sort_by_key(|p| (p.name.clone(), p.pid));
    list
}
