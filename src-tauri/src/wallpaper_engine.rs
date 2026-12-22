use tauri::{Manager, WebviewWindow};

fn check(window: &WebviewWindow) -> Result<(), String> {
    if window.label() != "main" || super::cached_settings(window.app_handle())?.safe_mode {
        return Err("请在非安全模式的主窗口操作 Wallpaper Engine".into());
    }
    Ok(())
}

// Only resolve the executable from a live Wallpaper Engine process. Never execute a path from a layout.
#[cfg(windows)]
fn running() -> Option<String> {
    use windows::core::PWSTR;
    use windows::Win32::{
        Foundation::CloseHandle,
        System::Threading::{
            OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
            PROCESS_QUERY_LIMITED_INFORMATION,
        },
    };
    super::windows_process::find(|name, pid| {
        if !name.eq_ignore_ascii_case("wallpaper32.exe")
            && !name.eq_ignore_ascii_case("wallpaper64.exe")
        {
            return None;
        }
        let mut buffer = vec![0u16; 32768];
        let mut size = buffer.len() as u32;
        unsafe {
            let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
            let result = QueryFullProcessImageNameW(
                process,
                PROCESS_NAME_WIN32,
                PWSTR(buffer.as_mut_ptr()),
                &mut size,
            );
            let _ = CloseHandle(process);
            result.ok()?;
        }
        let value = String::from_utf16(&buffer[..size as usize]).ok()?;
        let exe = std::path::Path::new(&value);
        if !exe.file_name()?.eq_ignore_ascii_case(name)
            || !exe
                .parent()?
                .file_name()?
                .eq_ignore_ascii_case("wallpaper_engine")
        {
            return None;
        }
        Some(value)
    })
    .ok()
    .flatten()
}

#[cfg(not(windows))]
fn running() -> Option<String> {
    None
}

#[tauri::command]
pub async fn wallpaper_engine_path(window: WebviewWindow) -> Result<Option<String>, String> {
    check(&window)?;
    tauri::async_runtime::spawn_blocking(running)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn wallpaper_engine_control(
    window: WebviewWindow,
    expected: String,
    action: String,
    profile: String,
) -> Result<(), String> {
    check(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        let exe = running()
            .filter(|value| value == &expected)
            .ok_or("Wallpaper Engine 已退出或路径改变，请重新检测")?;
        check(&window)?;
        let mut command = std::process::Command::new(exe);
        command.arg("-control");
        match action.as_str() {
            "pause" | "play" => {
                command.arg(action);
            }
            "openProfile" => {
                let name = profile.trim();
                if name.is_empty()
                    || name.len() > 512
                    || name.starts_with('-')
                    || name.contains('"')
                    || name.chars().any(char::is_control)
                {
                    return Err("请输入有效的 Wallpaper Engine 配置名称".to_string());
                }
                command.args(["openProfile", "-profile", name]);
            }
            _ => return Err("不支持的壁纸操作".to_string()),
        }
        command
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("发送壁纸指令失败，{e}"))
    })
    .await
    .map_err(|e| e.to_string())?
}
