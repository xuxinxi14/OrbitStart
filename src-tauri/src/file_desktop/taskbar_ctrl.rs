use serde::Serialize;
use std::io::{BufRead, BufReader, Write};
use std::os::windows::process::CommandExt;
use std::process::{ChildStdin, Command, Stdio};
use std::sync::{Arc, Mutex};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskbarRuntimeStatus {
    pub state: String,
    pub auto_hide_active: bool,
    pub error: Option<String>,
}

struct ControllerInner {
    pipe: Option<ChildStdin>,
    state: String,
    auto_hide_active: bool,
    error: Option<String>,
}

impl Default for ControllerInner {
    fn default() -> Self {
        Self {
            pipe: None,
            state: "idle".to_string(),
            auto_hide_active: false,
            error: None,
        }
    }
}

#[derive(Clone, Default)]
pub struct D0TaskbarController {
    inner: Arc<Mutex<ControllerInner>>,
}

impl D0TaskbarController {
    pub fn status(&self) -> TaskbarRuntimeStatus {
        let guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        TaskbarRuntimeStatus {
            state: guard.state.clone(),
            auto_hide_active: guard.auto_hide_active,
            error: guard.error.clone(),
        }
    }

    pub fn enable<F>(&self, on_change: F) -> Result<(), String>
    where
        F: Fn(TaskbarRuntimeStatus) + Send + Sync + 'static,
    {
        let mut guard = self.inner.lock().map_err(|e| e.to_string())?;
        if guard.pipe.is_some() {
            return Ok(());
        }
        let exe = std::env::current_exe().map_err(|e| format!("无法获取当前程序路径: {e}"))?;
        let mut child = Command::new(exe)
            .arg("--orbit-taskbar-guard")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("启动任务栏守护进程失败: {e}"))?;

        let mut pipe = child.stdin.take().ok_or("无法建立任务栏控制管道")?;
        let stdout = child.stdout.take().ok_or("无法建立任务栏反馈管道")?;

        pipe.write_all(b"P")
            .map_err(|e| format!("发送任务栏隐藏请求失败: {e}"))?;
        guard.pipe = Some(pipe);
        guard.state = "starting".to_string();
        guard.auto_hide_active = false;
        guard.error = None;

        let inner = self.inner.clone();
        let on_change = Arc::new(on_change);
        std::thread::Builder::new()
            .name("orbit-d0-taskbar".to_string())
            .spawn(move || {
                for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                    let snapshot = {
                        let mut g = inner.lock().unwrap_or_else(|e| e.into_inner());
                        if let Some(err) = line.strip_prefix("error ") {
                            if err.contains("系统已开启自动隐藏") {
                                g.state = "system_already_autohide".to_string();
                                g.auto_hide_active = true;
                                g.error = Some(err.to_string());
                            } else {
                                g.state = "error".to_string();
                                g.auto_hide_active = false;
                                g.error = Some(err.to_string());
                            }
                        } else if line == "preview" {
                            if let Some(stdin) = g.pipe.as_mut() {
                                let _ = stdin.write_all(b"K");
                            }
                            g.state = "active".to_string();
                            g.auto_hide_active = true;
                            g.error = None;
                        } else if line == "active" {
                            g.state = "active".to_string();
                            g.auto_hide_active = true;
                            g.error = None;
                        }
                        TaskbarRuntimeStatus {
                            state: g.state.clone(),
                            auto_hide_active: g.auto_hide_active,
                            error: g.error.clone(),
                        }
                    };
                    on_change(snapshot);
                }

                let _ = child.wait();
                let snapshot = {
                    let mut g = inner.lock().unwrap_or_else(|e| e.into_inner());
                    g.pipe = None;
                    if g.state != "error" && g.state != "system_already_autohide" {
                        g.state = "idle".to_string();
                        g.auto_hide_active = false;
                    }
                    TaskbarRuntimeStatus {
                        state: g.state.clone(),
                        auto_hide_active: g.auto_hide_active,
                        error: g.error.clone(),
                    }
                };
                on_change(snapshot);
            })
            .map_err(|e| format!("无法创建任务栏监听线程: {e}"))?;

        Ok(())
    }

    pub fn disable(&self) -> TaskbarRuntimeStatus {
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(mut pipe) = guard.pipe.take() {
            let _ = pipe.write_all(b"R");
        }
        if guard.state == "system_already_autohide" {
            // Respect user's pre-existing Windows auto-hide setting.
            return TaskbarRuntimeStatus {
                state: guard.state.clone(),
                auto_hide_active: guard.auto_hide_active,
                error: guard.error.clone(),
            };
        }
        guard.state = "idle".to_string();
        guard.auto_hide_active = false;
        guard.error = None;
        TaskbarRuntimeStatus {
            state: guard.state.clone(),
            auto_hide_active: guard.auto_hide_active,
            error: guard.error.clone(),
        }
    }

    pub fn shutdown(&self) {
        let _ = self.disable();
    }
}
