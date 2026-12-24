use super::{cached_settings, displays, hide_bubble_window, local_tasks, open_db};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

#[tauri::command]
pub async fn save_layout_file(window: WebviewWindow, json: String) -> Result<bool, String> {
    use tauri_plugin_dialog::DialogExt;
    if window.label() != "main" || json.len() > 32768 {
        return Err("请在主窗口导出 32 KB 以内的布局".into());
    }
    let value: serde_json::Value =
        serde_json::from_str(&json).map_err(|_| "布局文件格式错误".to_string())?;
    if value["format"] != "orbitstart.layout"
        || value["version"] != 1
        || !value["appearance"].is_object()
    {
        return Err("布局文件格式错误".into());
    }
    let picked = window
        .dialog()
        .file()
        .set_parent(&window)
        .set_title("保存桌面布局")
        .add_filter("OrbitStart 布局", &["json"])
        .set_file_name("OrbitStart.layout.json")
        .blocking_save_file();
    let Some(picked) = picked else {
        return Ok(false);
    };
    let path = picked.into_path().map_err(|error| error.to_string())?;
    if !path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("json"))
    {
        return Err("请使用 .json 扩展名".into());
    }
    std::fs::write(path, json).map_err(|error| format!("无法保存布局，{error}"))?;
    Ok(true)
}

fn check(window: &WebviewWindow) -> Result<(), String> {
    if !displays::is_layer(window.label())
        || !displays::enabled(window.app_handle(), window.label())
    {
        return Err("当前窗口不能执行该桌面操作".into());
    }
    Ok(())
}

pub fn navigate(app: &AppHandle, page: &str) -> Result<(), String> {
    let shelf_entry = page
        .strip_prefix("shelf/")
        .is_some_and(|id| id.len() == 36 && id.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-'));
    let workspace_tasks = page
        .strip_prefix("tasks/")
        .is_some_and(|id| !id.is_empty() && id.len() <= 1024 && !id.chars().any(char::is_control));
    if !shelf_entry
        && !workspace_tasks
        && !matches!(
            page,
            "desktop" | "tasks" | "shelf" | "search" | "workspaces"
        )
    {
        return Err("未知目标页面".into());
    }
    let main = app.get_webview_window("main").ok_or("主窗口不可用")?;
    hide_bubble_window(app);
    #[cfg(desktop)]
    super::restore_and_focus_main_window(&main);
    #[cfg(not(desktop))]
    {
        main.show().map_err(|e| e.to_string())?;
        main.unminimize().map_err(|e| e.to_string())?;
        main.set_focus().map_err(|e| e.to_string())?;
    }
    main.emit("orbit://layer-navigate", page)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn desktop_action(
    window: WebviewWindow,
    action: String,
    id: Option<String>,
) -> Result<(), String> {
    if !crate::appbar::allowed(&window) {
        check(&window)?;
    } else if !matches!(action.as_str(), "tasks" | "workspaces" | "search" | "shelf")
        || id.is_some()
    {
        return Err("该工具栏不支持此操作".into());
    }
    let app = window.app_handle();
    if cached_settings(app)?.safe_mode {
        return Err("安全模式下桌面组件已停用".into());
    }
    match action.as_str() {
        "tasks" => match id {
            Some(id) => navigate(app, &format!("tasks/{id}")),
            None => navigate(app, "tasks"),
        },
        "shelf" => match id {
            Some(id) => navigate(app, &format!("shelf/{id}")),
            None => navigate(app, "shelf"),
        },
        "launch" => app
            .emit_to("main", "orbit://run-workspace", id.ok_or("缺少工作区 ID")?)
            .map_err(|e| e.to_string()),
        "item" => app
            .emit_to("main", "orbit://layer-item", id.ok_or("缺少资源 ID")?)
            .map_err(|e| e.to_string()),
        page => navigate(app, page),
    }
}

#[derive(Serialize)]
pub struct SystemSample {
    idle: u64,
    total: u64,
    ram: u32,
    battery: Option<u8>,
    constrained: bool,
}

#[cfg(windows)]
pub fn power_state() -> (Option<u8>, bool) {
    use windows::Win32::{
        System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS},
        UI::WindowsAndMessaging::{GetSystemMetrics, SM_REMOTESESSION},
    };
    let mut power = SYSTEM_POWER_STATUS::default();
    let remote = unsafe { GetSystemMetrics(SM_REMOTESESSION) } != 0;
    if unsafe { GetSystemPowerStatus(&mut power) }.is_err() {
        return (None, remote);
    }
    let battery = (power.BatteryLifePercent <= 100 && power.BatteryFlag & 128 == 0)
        .then_some(power.BatteryLifePercent);
    let low = power.ACLineStatus == 0 && battery.is_some_and(|p| p <= 20);
    (battery, remote || low || power.SystemStatusFlag == 1)
}

#[tauri::command]
pub fn desktop_system_sample(window: WebviewWindow) -> Result<SystemSample, String> {
    if window.label() != "main"
        && !displays::is_layer(window.label())
        && !crate::appbar::allowed(&window)
    {
        return Err("该窗口不支持系统状态".into());
    }
    #[cfg(not(windows))]
    return Err("仅支持 Windows 系统状态".into());
    #[cfg(windows)]
    {
        use windows::Win32::{
            Foundation::FILETIME,
            System::{
                SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX},
                Threading::GetSystemTimes,
            },
        };
        let ticks = |t: FILETIME| ((t.dwHighDateTime as u64) << 32) | t.dwLowDateTime as u64;
        let (mut idle, mut kernel, mut user) = Default::default();
        let mut memory = MEMORYSTATUSEX {
            dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32,
            ..Default::default()
        };
        let (battery, constrained) = power_state();
        unsafe {
            GetSystemTimes(Some(&mut idle), Some(&mut kernel), Some(&mut user))
                .map_err(|e| e.to_string())?;
            GlobalMemoryStatusEx(&mut memory).map_err(|e| e.to_string())?;
            Ok(SystemSample {
                idle: ticks(idle),
                total: ticks(kernel) + ticks(user),
                ram: memory.dwMemoryLoad,
                battery,
                constrained,
            })
        }
    }
}

pub fn attach(app: &AppHandle, label: &str, selected: &tauri::Monitor) -> Result<(), String> {
    if !displays::enabled(app, label) {
        return Ok(());
    }
    let area = selected.work_area();
    let layer = if let Some(layer) = app.get_webview_window(label) {
        layer
    } else {
        displays::layer_loading(app, label, true);
        WebviewWindowBuilder::new(app, label, WebviewUrl::App("desktop-layer.html".into()))
            .title("OrbitStart 桌面组件")
            .inner_size(1.0, 1.0)
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .focused(false)
            .focusable(false)
            .always_on_bottom(true)
            .skip_taskbar(true)
            .resizable(false)
            .visible(false)
            .build()
            .map_err(|e| e.to_string())?
    };
    if let Err(error) = layer
        .set_position(area.position)
        .and_then(|_| layer.set_size(area.size))
    {
        let _ = layer.destroy();
        return Err(error.to_string());
    }
    if !displays::enabled(app, label) {
        let _ = layer.destroy();
        return Ok(());
    }
    let _ = app.emit_to(label, "orbit://layer-refresh", ());
    Ok(())
}

#[derive(Deserialize)]
pub struct Bounds {
    left: i32,
    top: i32,
    right: i32,
    bottom: i32,
}

#[cfg(windows)]
fn apply_region(window: &WebviewWindow, rects: &[Bounds]) -> Result<(), String> {
    use windows::Win32::Graphics::Gdi::{
        CombineRgn, CreateRectRgn, DeleteObject, SetWindowRgn, RGN_OR,
    };
    let hwnd = window.hwnd().map_err(|e| e.to_string())?;
    let size = window.inner_size().map_err(|e| e.to_string())?;
    let w = size.width as i32;
    let h = size.height as i32;
    // Borderless, shadowless host. Rectangles arrive in physical client pixels.
    // Never expose the full transparent surface as a mouse input target.
    unsafe {
        let combined = CreateRectRgn(0, 0, 0, 0);
        if combined.0.is_null() {
            return Err("无法创建桌面区域".into());
        }
        for r in rects {
            let (l, t, rr, b) = (r.left.max(0), r.top.max(0), r.right.min(w), r.bottom.min(h));
            if l >= rr || t >= b {
                continue;
            }
            let part = CreateRectRgn(l, t, rr, b);
            if part.0.is_null() {
                let _ = DeleteObject(combined.into());
                return Err("无法创建组件区域".into());
            }
            let result = CombineRgn(Some(combined), Some(combined), Some(part), RGN_OR);
            let _ = DeleteObject(part.into());
            if result.0 == 0 {
                let _ = DeleteObject(combined.into());
                return Err("无法合并组件区域".into());
            }
        }
        // On success Windows owns the region.
        if SetWindowRgn(hwnd, Some(combined), true) == 0 {
            let _ = DeleteObject(combined.into());
            return Err("无法应用桌面区域".into());
        }
    }
    Ok(())
}

#[tauri::command]
pub fn desktop_region(window: WebviewWindow, rects: Vec<Bounds>) -> Result<(), String> {
    check(&window)?;
    displays::layer_loading(window.app_handle(), window.label(), false);
    if rects.is_empty() {
        return window.hide().map_err(|e| e.to_string());
    }
    if rects.len() > 24 {
        return Err("桌面组件数量过多".into());
    }
    #[cfg(windows)]
    {
        if let Err(error) = apply_region(&window, &rects) {
            let _ = window.emit_to("main", "orbit://layer-error", &error);
            let _ = displays::disable(window.app_handle(), window.label());
            return Err(error);
        }
        if !window.is_visible().unwrap_or(false) {
            window.show().map_err(|e| e.to_string())?;
            window
                .set_always_on_bottom(true)
                .map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

#[derive(Serialize)]
pub struct DockItem {
    id: String,
    title: String,
    icon: String,
    kind: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Feed {
    items: Vec<DockItem>,
    tasks: Vec<local_tasks::LocalTask>,
    task_count: usize,
    workspaces: Vec<crate::workspace_store::Link>,
}

#[tauri::command]
pub async fn desktop_data(
    window: WebviewWindow,
    group: Option<String>,
    source: Option<String>,
    limit: Option<u32>,
    tasks: bool,
    workspaces: bool,
) -> Result<Feed, String> {
    check(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        let conn = open_db()?;
        let mut items = Vec::new();
        if let Some(group) = group {
            let source = source.as_deref().unwrap_or("frequent");
            let mut stmt = conn
                .prepare(
                    "SELECT id,title,icon,kind FROM items
                 WHERE (?1 = '' OR instr(',' || group_id || ',', ',' || ?1 || ',') > 0)
                   AND (?2 <> 'favorites' OR favorite = 1)
                   AND (?2 <> 'recent' OR CAST(last_launched_at AS INTEGER) > 0)
                 ORDER BY CASE WHEN ?2='recent' THEN CAST(last_launched_at AS INTEGER) END DESC,
                          CASE WHEN ?2='frequent' OR ?2='group' THEN favorite END DESC,
                          CASE WHEN ?2='frequent' OR ?2='group' THEN launch_count END DESC,
                          sort_order, title COLLATE NOCASE, id LIMIT ?3",
                )
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map(
                    rusqlite::params![group, source, limit.unwrap_or(9).clamp(1, 16)],
                    |row| {
                        Ok(DockItem {
                            id: row.get(0)?,
                            title: row.get(1)?,
                            icon: row.get(2)?,
                            kind: row.get(3)?,
                        })
                    },
                )
                .map_err(|e| e.to_string())?;
            items = rows.collect::<Result<_, _>>().map_err(|e| e.to_string())?;
        }
        let (tasks, task_count) = if tasks {
            local_tasks::pending(&conn)?
        } else {
            (Vec::new(), 0)
        };
        let workspaces_enabled = workspaces && !cfg!(feature="lite") && conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM plugin_states WHERE id='workspaces' AND enabled=1)",
            [], |r| r.get::<_,bool>(0)
        ).map_err(|e| e.to_string())?;
        let workspaces = if workspaces_enabled {
            crate::workspace_store::links(&conn)?
        } else {
            Vec::new()
        };
        Ok(Feed {
            items,
            tasks,
            task_count,
            workspaces,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}
