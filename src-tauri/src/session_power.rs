use std::sync::atomic::{AtomicU64, Ordering};

// Low bits represent independent reasons to pause. The monotonically increasing
// upper bits let a WebView catch up even if a lock/unlock pair was coalesced.
static STATE: AtomicU64 = AtomicU64::new(0);

pub fn paused() -> bool {
    STATE.load(Ordering::Acquire) & 15 != 0
}

#[tauri::command]
pub fn desktop_session_state() -> u64 {
    STATE.load(Ordering::Acquire)
}

#[cfg(windows)]
pub use win::install;

#[cfg(windows)]
mod win {
    use super::*;
    use std::cell::RefCell;
    use tauri::{AppHandle, Emitter, Manager};
    use windows::Win32::{
        Foundation::{HANDLE, HWND, LPARAM, LRESULT, WPARAM},
        System::{
            Power::{
                RegisterPowerSettingNotification, UnregisterPowerSettingNotification, HPOWERNOTIFY,
                POWERBROADCAST_SETTING,
            },
            RemoteDesktop::{
                WTSRegisterSessionNotification, WTSUnRegisterSessionNotification,
                NOTIFY_FOR_THIS_SESSION,
            },
            SystemServices::GUID_SESSION_DISPLAY_STATUS,
        },
        UI::{
            Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass},
            WindowsAndMessaging::{
                DEVICE_NOTIFY_WINDOW_HANDLE, PBT_APMRESUMEAUTOMATIC, PBT_APMRESUMESUSPEND,
                PBT_APMSUSPEND, PBT_POWERSETTINGCHANGE, WM_NCDESTROY, WM_POWERBROADCAST,
                WM_TIMECHANGE, WM_WTSSESSION_CHANGE, WTS_CONSOLE_CONNECT, WTS_CONSOLE_DISCONNECT,
                WTS_REMOTE_CONNECT, WTS_REMOTE_DISCONNECT, WTS_SESSION_LOCK, WTS_SESSION_UNLOCK,
            },
        },
    };
    const ID: usize = 0x4f535057;
    const LOCKED: u64 = 1;
    const DISPLAY_OFF: u64 = 2;
    const SUSPENDED: u64 = 4;
    const DISCONNECTED: u64 = 8;

    // Registration and teardown both run on the main window owner thread.
    struct Registration {
        app: AppHandle,
        power: Option<HPOWERNOTIFY>,
        wts: bool,
    }
    thread_local! {
        static HOOK:RefCell<Option<Registration>>=const{RefCell::new(None)};
    }

    fn update(mask: u64, enabled: bool) {
        let before = desktop_session_state();
        let flags = if enabled {
            before | mask
        } else {
            before & !mask
        };
        if flags == before {
            return;
        }
        let crossing = (before & 15 == 0) != (flags & 15 == 0);
        let next = if crossing { flags + 16 } else { flags };
        STATE.store(next, Ordering::Release);
        if !crossing {
            return;
        }
        if let Some(app) = HOOK.with(|hook| hook.borrow().as_ref().map(|s| s.app.clone())) {
            if next & 15 != 0 {
                crate::spectrum::suspend(&app);
                crate::media::suspend(&app);
            }
            crate::focus::wake(&app);
            let _ = app.emit("orbit://desktop-session", next);
        }
    }

    unsafe extern "system" fn on_message(
        hwnd: HWND,
        message: u32,
        param: WPARAM,
        data: LPARAM,
        _id: usize,
        _reference: usize,
    ) -> LRESULT {
        match message {
            WM_WTSSESSION_CHANGE => match param.0 as u32 {
                WTS_SESSION_LOCK => update(LOCKED, true),
                WTS_SESSION_UNLOCK => update(LOCKED, false),
                WTS_REMOTE_DISCONNECT | WTS_CONSOLE_DISCONNECT => update(DISCONNECTED, true),
                WTS_REMOTE_CONNECT | WTS_CONSOLE_CONNECT => update(DISCONNECTED, false),
                _ => {}
            },
            WM_POWERBROADCAST => match param.0 as u32 {
                PBT_APMSUSPEND => update(SUSPENDED, true),
                PBT_APMRESUMEAUTOMATIC | PBT_APMRESUMESUSPEND => update(SUSPENDED, false),
                PBT_POWERSETTINGCHANGE if data.0 != 0 => {
                    // The system owns this payload only for the lifetime of the message.
                    let setting = &*(data.0 as *const POWERBROADCAST_SETTING);
                    let guid = setting.PowerSetting;
                    if guid == GUID_SESSION_DISPLAY_STATUS && setting.DataLength == 4 {
                        // MONITOR_DISPLAY_STATE is a little-endian DWORD (off, on, dim).
                        match setting.Data[0] {
                            0 => update(DISPLAY_OFF, true),
                            1 | 2 => update(DISPLAY_OFF, false),
                            _ => {}
                        }
                    }
                }
                _ => {}
            },
            WM_TIMECHANGE => {
                if let Some(app) = HOOK.with(|hook| hook.borrow().as_ref().map(|s| s.app.clone())) {
                    crate::focus::wake(&app);
                }
            }
            WM_NCDESTROY => {
                let registered = HOOK.with(|hook| hook.take());
                let _ = RemoveWindowSubclass(hwnd, Some(on_message), ID);
                if let Some(registered) = registered {
                    if registered.wts {
                        let _ = WTSUnRegisterSessionNotification(hwnd);
                    }
                    if let Some(power) = registered.power {
                        let _ = UnregisterPowerSettingNotification(power);
                    }
                }
            }
            _ => {}
        }
        DefSubclassProc(hwnd, message, param, data)
    }

    pub fn install(app: &AppHandle) -> Result<(), String> {
        let main = app.get_webview_window("main").ok_or("无法获取主窗口")?;
        let app = app.clone();
        let target = main.clone();
        main.run_on_main_thread(move || {
            let Ok(hwnd) = target.hwnd() else {
                return;
            };
            unsafe {
                if !SetWindowSubclass(hwnd, Some(on_message), ID, 0).as_bool() {
                    eprintln!("无法接收 Windows 会话事件");
                    return;
                }
                let wts = WTSRegisterSessionNotification(hwnd, NOTIFY_FOR_THIS_SESSION).is_ok();
                let power = RegisterPowerSettingNotification(
                    HANDLE(hwnd.0),
                    &GUID_SESSION_DISPLAY_STATUS,
                    DEVICE_NOTIFY_WINDOW_HANDLE,
                )
                .ok();
                if !wts || power.is_none() {
                    eprintln!("系统未提供部分锁屏或显示器状态通知");
                }
                HOOK.with(|hook| hook.replace(Some(Registration { app, power, wts })));
            }
        })
        .map_err(|e| e.to_string())
    }
}
