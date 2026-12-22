use serde::Serialize;
use tauri::{Manager, WebviewWindow};

#[derive(Serialize)]
pub struct Entry {
    id: String,
    title: String,
    icon: Option<String>,
}

fn check(window: &WebviewWindow) -> Result<(), String> {
    let app = window.app_handle();
    if window.label() != "main" && !super::displays::enabled(app, window.label()) {
        return Err("当前窗口不能操作启动栏".into());
    }
    if super::cached_settings(app)?.safe_mode {
        return Err("安全模式下无法切换外部窗口".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn list_dock_windows(
    window: WebviewWindow,
    known: Vec<String>,
    limit: usize,
) -> Result<Vec<Entry>, String> {
    check(&window)?;
    #[cfg(windows)]
    return tauri::async_runtime::spawn_blocking(move || {
        platform::list(&known, limit.clamp(1, 16))
    })
    .await
    .map_err(|e| e.to_string());
    #[cfg(not(windows))]
    {
        let _ = (known, limit);
        Ok(Vec::new())
    }
}

#[tauri::command]
pub fn activate_dock_window(window: WebviewWindow, id: String) -> Result<(), String> {
    check(&window)?;
    #[cfg(windows)]
    return platform::activate(&id);
    #[cfg(not(windows))]
    {
        let _ = id;
        Err("此功能仅限 Windows".into())
    }
}

#[cfg(windows)]
mod platform {
    use super::Entry;
    use crate::{
        CloseHandle, EnumWindows, GetWindowLongW, GetWindowTextW, GetWindowThreadProcessId,
        IsWindowVisible, OpenProcess, QueryFullProcessImageNameW,
    };
    use std::{collections::HashMap, ffi::c_void, mem::size_of, path::Path};
    use windows::Win32::{
        Foundation::HWND,
        Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED},
        UI::WindowsAndMessaging::{
            GetShellWindow, GetWindow, IsIconic, SetForegroundWindow, ShowWindowAsync, GW_OWNER,
            SW_RESTORE,
        },
    };

    struct Candidate {
        handle: HWND,
        pid: u32,
        id: String,
        title: String,
    }

    unsafe fn candidate(handle: HWND) -> Option<Candidate> {
        let mut pid = 0;
        GetWindowThreadProcessId(handle.0, &mut pid);
        if pid == 0
            || pid == std::process::id()
            || IsWindowVisible(handle.0) == 0
            || handle == GetShellWindow()
        {
            return None;
        }
        let extended = GetWindowLongW(handle.0, -20);
        // Exclude tool windows and non-activating overlays. An explicit app window may have an owner.
        if extended & (0x80 | 0x08000000) != 0
            || (extended & 0x40000 == 0 && GetWindow(handle, GW_OWNER).is_ok())
        {
            return None;
        }
        let mut cloaked = 0_u32;
        let _ = DwmGetWindowAttribute(
            handle,
            DWMWA_CLOAKED,
            (&mut cloaked as *mut u32).cast(),
            size_of::<u32>() as u32,
        );
        if cloaked != 0 {
            return None;
        }
        let mut title = [0_u16; 384];
        let count = GetWindowTextW(handle.0, title.as_mut_ptr(), title.len() as i32);
        if count <= 0 {
            return None;
        }
        let title = String::from_utf16_lossy(&title[..count as usize]);
        if title.trim().is_empty() {
            return None;
        }
        Some(Candidate {
            handle,
            pid,
            id: format!("{pid}-{:x}", handle.0 as usize),
            title,
        })
    }

    unsafe extern "system" fn collect(hwnd: *mut c_void, state: isize) -> i32 {
        let entries = &mut *(state as *mut Vec<Candidate>);
        if let Some(entry) = candidate(HWND(hwnd)) {
            entries.push(entry);
        }
        1
    }

    fn current() -> Vec<Candidate> {
        let mut entries = Vec::new();
        unsafe {
            EnumWindows(collect, &mut entries as *mut Vec<Candidate> as isize);
        }
        entries
    }

    unsafe fn icon(pid: u32) -> Option<String> {
        let handle = OpenProcess(0x1000, 0, pid);
        if handle.is_null() {
            return None;
        }
        let mut buffer = [0_u16; 1024];
        let mut size = buffer.len() as u32;
        let ok = QueryFullProcessImageNameW(handle, 0, buffer.as_mut_ptr(), &mut size);
        CloseHandle(handle);
        if ok == 0 {
            return None;
        }
        let path = String::from_utf16_lossy(&buffer[..size as usize]);
        if crate::portable::is_network_path(Path::new(&path)) {
            return None;
        }
        crate::shell_icon::load(Path::new(&path))
    }

    pub fn list(known: &[String], limit: usize) -> Vec<Entry> {
        let mut icons = HashMap::new();
        current()
            .into_iter()
            .take(limit)
            .map(|candidate| {
                let image = if known.contains(&candidate.id) {
                    None
                } else {
                    icons
                        .entry(candidate.pid)
                        .or_insert_with(|| unsafe { icon(candidate.pid) })
                        .clone()
                };
                Entry {
                    id: candidate.id,
                    title: candidate.title,
                    icon: image,
                }
            })
            .collect()
    }

    pub fn activate(id: &str) -> Result<(), String> {
        // Match a freshly enumerated window, never a raw handle supplied by a webview.
        let target = current()
            .into_iter()
            .find(|entry| entry.id == id)
            .ok_or("窗口已关闭或切换到其他桌面")?;
        unsafe {
            if IsIconic(target.handle).as_bool() {
                let _ = ShowWindowAsync(target.handle, SW_RESTORE);
            }
            SetForegroundWindow(target.handle)
                .ok()
                .map_err(|_| "Windows 暂未允许切换到此窗口".to_string())
        }
    }
}
