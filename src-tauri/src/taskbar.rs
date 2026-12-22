use serde::Serialize;
use std::fs::{File, OpenOptions};
use std::io::{BufRead, BufReader, Read, Seek, Write};
use std::process::{ChildStdin, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

const PREVIEW: Duration = Duration::from_secs(15);
// Keep one OS-wide lock, but never consume the other edition's recovery record.
const JOURNAL: &[u8] = if cfg!(feature = "studio") {
    b"OrbitStartStudio:taskbar:v1:restore-visible"
} else if cfg!(feature = "preview") {
    b"OrbitStartPreview:taskbar:v1:restore-visible"
} else {
    b"OrbitStart:taskbar:v1:restore-visible"
};

#[derive(Default)]
struct Session {
    pipe: Option<ChildStdin>,
    phase: Option<&'static str>,
    until: Option<Instant>,
    error: Option<String>,
}
#[derive(Default)]
pub struct TaskbarState(Mutex<Session>);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    phase: &'static str,
    auto_hide: bool,
    remaining_ms: u64,
    error: Option<String>,
}

fn journal_path() -> Result<std::path::PathBuf, String> {
    // One lease for this user's taskbar, shared by installed and portable copies.
    let base = std::env::var_os("LOCALAPPDATA").ok_or("无法定位本机用户目录")?;
    Ok(std::path::PathBuf::from(base)
        .join("OrbitStart")
        .join("taskbar-session.lock"))
}

fn journal(create: bool) -> Result<Option<File>, String> {
    let path = journal_path()?;
    if create {
        std::fs::create_dir_all(path.parent().ok_or("无法定位任务栏记录")?)
            .map_err(|e| e.to_string())?;
    }
    let file = match OpenOptions::new()
        .read(true)
        .write(true)
        .create(create)
        .open(path)
    {
        Ok(f) => f,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound && !create => return Ok(None),
        Err(e) => return Err(e.to_string()),
    };
    file.try_lock()
        .map_err(|_| "另一个 OrbitStart 实例正管理任务栏".to_string())?;
    Ok(Some(file))
}

fn owns_change(file: &mut File) -> Result<bool, String> {
    let mut bytes = Vec::new();
    file.rewind().map_err(|e| e.to_string())?;
    file.take(JOURNAL.len() as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.is_empty() {
        return Ok(false);
    }
    if bytes != JOURNAL {
        return Err("无法识别任务栏恢复记录，请使用系统设置".into());
    }
    Ok(true)
}

fn clear(file: &File) -> Result<(), String> {
    file.set_len(0)
        .and_then(|_| file.sync_data())
        .map_err(|e| e.to_string())
}

#[cfg(windows)]
fn shell_state(change: Option<bool>) -> Result<bool, String> {
    use windows::{
        core::w,
        Win32::{
            Foundation::LPARAM,
            UI::{
                Shell::{SHAppBarMessage, ABM_GETSTATE, ABM_SETSTATE, ABS_AUTOHIDE, APPBARDATA},
                WindowsAndMessaging::FindWindowW,
            },
        },
    };
    unsafe {
        let hwnd =
            FindWindowW(w!("Shell_TrayWnd"), None).map_err(|_| "暂时找不到 Windows 任务栏")?;
        let mut data = APPBARDATA {
            cbSize: std::mem::size_of::<APPBARDATA>() as u32,
            hWnd: hwnd,
            ..Default::default()
        };
        // A zero result also occurs when Explorer disappears. Never clear
        // the recovery marker based on a reply from a stale taskbar.
        let read_flags = |data: &mut APPBARDATA| -> Result<u32, String> {
            let flags = SHAppBarMessage(ABM_GETSTATE, data) as u32;
            if FindWindowW(w!("Shell_TrayWnd"), None).ok() != Some(hwnd) {
                return Err("Windows 任务栏正在重启，请稍后重试".into());
            }
            Ok(flags)
        };
        let flags = read_flags(&mut data)?;
        let current = flags & ABS_AUTOHIDE != 0;
        if let Some(desired) = change.filter(|value| *value != current) {
            data.lParam = LPARAM(if desired {
                flags | ABS_AUTOHIDE
            } else {
                flags & !ABS_AUTOHIDE
            } as isize);
            SHAppBarMessage(ABM_SETSTATE, &mut data);
            // The return value of ABM_SETSTATE does not indicate whether Explorer applied the change.
            for _ in 0..12 {
                std::thread::sleep(Duration::from_millis(75));
                let actual = read_flags(&mut data)? & ABS_AUTOHIDE != 0;
                if actual == desired {
                    return Ok(actual);
                }
            }
            return Err("Windows 未应用任务栏更改，请在系统设置中检查".into());
        }
        Ok(current)
    }
}

#[cfg(not(windows))]
fn shell_state(_: Option<bool>) -> Result<bool, String> {
    Err("该功能仅支持 Windows".into())
}

fn restore(file: &mut File) -> Result<(), String> {
    if !owns_change(file)? {
        return Ok(());
    }
    // Only a visible -> auto-hidden change creates a journal. Preserve all other shell bits.
    shell_state(Some(false))?;
    clear(file)
}

#[cfg(windows)]
fn supervise() -> Result<(), String> {
    use std::sync::mpsc::{sync_channel, RecvTimeoutError};
    let mut input = std::io::stdin();
    let mut first = [0];
    if input.read_exact(&mut first).is_err() || first != [b'P'] {
        return Ok(());
    }
    let mut file = journal(true)?.ok_or("无法保存任务栏恢复记录")?;
    if owns_change(&mut file)? {
        return Err("请先处理上次任务栏恢复记录".into());
    }
    if shell_state(None)? {
        return Err("系统已开启自动隐藏，未作更改".into());
    }
    let (tx, rx) = sync_channel(2);
    std::thread::Builder::new()
        .name("orbit-parent".into())
        .spawn(move || {
            let mut byte = [0];
            while input.read_exact(&mut byte).is_ok() {
                if tx.send(byte[0]).is_err() || byte[0] != b'K' {
                    break;
                }
            }
            // EOF when the parent exits, including an abnormal termination.
        })
        .map_err(|e| e.to_string())?;
    file.write_all(JOURNAL)
        .and_then(|_| file.sync_data())
        .map_err(|e| e.to_string())?;
    let run = || -> Result<(), String> {
        let report = |stage: &str| {
            let mut out = std::io::stdout().lock();
            writeln!(out, "{stage}")
                .and_then(|_| out.flush())
                .map_err(|e| e.to_string())
        };
        shell_state(Some(true))?;
        let deadline = Instant::now() + PREVIEW;
        report("preview")?;
        let mut confirmed = false;
        loop {
            let remaining = deadline.saturating_duration_since(Instant::now());
            if !confirmed && remaining.is_zero() {
                break;
            }
            let tick = Duration::from_secs(1);
            match rx.recv_timeout(if confirmed { tick } else { tick.min(remaining) }) {
                Ok(b'K') if !confirmed && Instant::now() < deadline => {
                    confirmed = true;
                    report("active")?;
                }
                Ok(_) | Err(RecvTimeoutError::Disconnected) => break,
                Err(RecvTimeoutError::Timeout) => {}
            }
            // If Windows or the user changed the setting back, surrender ownership immediately.
            if matches!(shell_state(None), Ok(false)) {
                return clear(&file);
            }
        }
        Ok(())
    };
    let result = run();
    // Explorer can be restarting during a display change. Retry briefly and retain the marker on failure.
    for attempt in 0..4 {
        if attempt > 0 {
            std::thread::sleep(Duration::from_millis(500));
        }
        match restore(&mut file) {
            Ok(()) => return result,
            Err(e) if attempt == 3 => return Err(e),
            Err(_) => {}
        }
    }
    unreachable!()
}

#[cfg(windows)]
pub fn guard_main() {
    if let Err(error) = supervise() {
        let _ = writeln!(std::io::stdout(), "error {error}");
    }
}

fn changed(app: &AppHandle) {
    let _ = app.emit_to("main", "orbit://taskbar-changed", ());
}

fn start(app: &AppHandle, session: &mut Session) -> Result<(), String> {
    let mut command = Command::new(std::env::current_exe().map_err(|e| e.to_string())?);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    let mut child = command
        .arg("--orbit-taskbar-guard")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| e.to_string())?;
    let mut pipe = child.stdin.take().ok_or("无法建立任务栏控制通道")?;
    let output = child.stdout.take().ok_or("无法建立任务栏反馈通道")?;
    let handle = app.clone();
    std::thread::Builder::new()
        .name("orbit-taskbar".into())
        .spawn(move || {
            let state = handle.state::<TaskbarState>();
            for line in BufReader::new(output).lines().map_while(Result::ok) {
                let Ok(mut session) = state.0.lock() else {
                    break;
                };
                if let Some(error) = line.strip_prefix("error ") {
                    session.error = Some(error.to_owned());
                } else if session.phase != Some("restoring") {
                    match line.as_str() {
                        "preview" => {
                            session.phase = Some("preview");
                            session.until = Some(Instant::now() + PREVIEW);
                        }
                        "active" => {
                            session.phase = Some("active");
                            session.until = None;
                        }
                        _ => {}
                    }
                }
                drop(session);
                changed(&handle);
            }
            let success = child.wait().is_ok_and(|s| s.success());
            if let Ok(mut session) = state.0.lock() {
                session.pipe = None;
                session.phase = None;
                session.until = None;
                if !success {
                    session.error = Some("任务栏恢复进程意外退出，请检查系统设置".into());
                }
            }
            changed(&handle);
        })
        .map_err(|e| e.to_string())?;
    pipe.write_all(b"P").map_err(|e| e.to_string())?;
    *session = Session {
        pipe: Some(pipe),
        phase: Some("starting"),
        ..Default::default()
    };
    Ok(())
}

fn cancel(session: &mut Session) {
    if let Some(mut pipe) = session.pipe.take() {
        let _ = pipe.write_all(b"R");
        session.phase = Some("restoring");
        session.until = None;
    }
}

pub fn release(app: &AppHandle) {
    if let Ok(mut session) = app.state::<TaskbarState>().0.lock() {
        cancel(&mut session);
    }
    changed(app);
}

fn control(app: &AppHandle, action: &str) -> Result<Status, String> {
    let state = app.state::<TaskbarState>();
    let mut session = state.0.lock().map_err(|e| e.to_string())?;
    match action {
        "preview" => {
            if session.phase.is_some() {
                return Err("请等待上一次操作结束".into());
            }
            if super::cached_settings(app)?.safe_mode {
                return Err("安全模式下不更改任务栏".into());
            }
            if shell_state(None)? {
                return Err("Windows 已启用自动隐藏".into());
            }
            start(app, &mut session)?;
        }
        "confirm" => {
            if session.phase != Some("preview")
                || session.until.is_none_or(|until| Instant::now() >= until)
            {
                return Err("试用已结束，请重新开启".into());
            }
            session
                .pipe
                .as_mut()
                .ok_or("任务栏控制通道已关闭")?
                .write_all(b"K")
                .map_err(|e| e.to_string())?;
            session.phase = Some("confirming");
        }
        "restore" | "forget" if session.phase.is_none() => {
            if let Some(mut file) = journal(false)? {
                if action == "restore" {
                    restore(&mut file)?;
                } else if owns_change(&mut file)? {
                    clear(&file)?;
                }
            }
            session.error = None;
        }
        "restore" => cancel(&mut session),
        "cancel-preview" => {
            if matches!(session.phase, Some("starting" | "preview")) {
                cancel(&mut session);
            }
        }
        "status" => {}
        _ => return Err("无效的任务栏操作".into()),
    }
    let mut phase = session.phase.unwrap_or("idle");
    let remaining_ms = session
        .until
        .map(|until| until.saturating_duration_since(Instant::now()).as_millis() as u64)
        .unwrap_or(0);
    let error = session.error.clone();
    drop(session);
    if phase == "idle" {
        match journal(false) {
            Ok(Some(mut file)) => {
                if owns_change(&mut file)? {
                    phase = "recovery";
                }
            }
            Err(_) => phase = "busy",
            _ => {}
        }
    }
    Ok(Status {
        phase,
        auto_hide: shell_state(None)?,
        remaining_ms,
        error,
    })
}

pub fn restore_from_tray(app: AppHandle) {
    tauri::async_runtime::spawn_blocking(move || {
        if let Err(e) = control(&app, "restore") {
            let _ = app.emit_to("main", "orbit://layer-error", e);
        }
        changed(&app);
    });
}

#[tauri::command]
pub async fn taskbar_control(window: WebviewWindow, action: String) -> Result<Status, String> {
    if window.label() != "main" {
        return Err("请在主窗口操作任务栏".into());
    }
    let app = window.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || control(&app, &action))
        .await
        .map_err(|e| e.to_string())?
}
