use crate::{displays, open_db};
use rusqlite::{params, Connection, TransactionBehavior};
use serde::Serialize;
use std::{
    sync::{mpsc, Mutex, MutexGuard},
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

const NOTICE: &str = "task-notice";
const CHANGED: &str = "orbit://focus-changed";

pub fn migrate(conn: &Connection) -> Result<(), String> {
    super::ensure_table_column(
        conn,
        "local_tasks",
        "remind_at",
        "ALTER TABLE local_tasks ADD COLUMN remind_at INTEGER",
    )?;
    super::ensure_table_column(
        conn,
        "local_tasks",
        "notified",
        "ALTER TABLE local_tasks ADD COLUMN notified INTEGER NOT NULL DEFAULT 0",
    )?;
    conn.execute_batch(
        "CREATE INDEX IF NOT EXISTS pending_reminders ON local_tasks(remind_at)
             WHERE completed=0 AND notified=0 AND remind_at IS NOT NULL;
         CREATE TABLE IF NOT EXISTS focus_session (
             id INTEGER PRIMARY KEY CHECK(id=1), phase TEXT NOT NULL DEFAULT 'idle',
             task_id TEXT, deadline INTEGER, remaining INTEGER NOT NULL DEFAULT 0,
             duration INTEGER NOT NULL DEFAULT 1500000, revision INTEGER NOT NULL DEFAULT 0,
             notified INTEGER NOT NULL DEFAULT 0
         );
         INSERT OR IGNORE INTO focus_session(id) VALUES(1);
         CREATE TRIGGER IF NOT EXISTS unlink_focus_task AFTER DELETE ON local_tasks
         BEGIN
             UPDATE focus_session SET task_id=NULL,revision=revision+1 WHERE task_id=OLD.id;
         END;
         CREATE TABLE IF NOT EXISTS focus_totals (
             day TEXT PRIMARY KEY, minutes INTEGER NOT NULL DEFAULT 0
         );",
    )
    .map_err(|e| e.to_string())
}

fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    phase: String,
    task_id: Option<String>,
    title: Option<String>,
    deadline: Option<i64>,
    remaining: i64,
    duration: i64,
    revision: i64,
    today_minutes: i64,
}

fn read(conn: &Connection) -> Result<Session, String> {
    conn.query_row(
        "SELECT s.phase,t.id,t.title,s.deadline,s.remaining,s.duration,s.revision,
         COALESCE((SELECT minutes FROM focus_totals WHERE day=date('now','localtime')),0)
         FROM focus_session s LEFT JOIN local_tasks t ON s.task_id=t.id WHERE s.id=1",
        [],
        |r| {
            Ok(Session {
                phase: r.get(0)?,
                task_id: r.get(1)?,
                title: r.get(2)?,
                deadline: r.get(3)?,
                remaining: r.get(4)?,
                duration: r.get(5)?,
                revision: r.get(6)?,
                today_minutes: r.get(7)?,
            })
        },
    )
    .map_err(|e| e.to_string())
}

fn allowed(window: &WebviewWindow) -> Result<(), String> {
    if window.label() == "main"
        || (displays::is_layer(window.label())
            && displays::enabled(window.app_handle(), window.label()))
    {
        Ok(())
    } else {
        Err("此窗口不能控制专注计时".into())
    }
}

#[tauri::command]
pub fn focus_state(window: WebviewWindow) -> Result<Session, String> {
    allowed(&window)?;
    read(&open_db()?)
}

pub(crate) fn changed(app: &AppHandle) {
    let _ = app.emit_to("main", CHANGED, ());
    displays::notify(app, CHANGED, "");
}

#[tauri::command]
pub fn change_focus(
    window: WebviewWindow,
    action: String,
    revision: i64,
    minutes: Option<i64>,
    task_id: Option<String>,
) -> Result<Session, String> {
    allowed(&window)?;
    let mut db = open_db()?;
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|e| e.to_string())?;
    let mut s = read(&tx)?;
    let time = now();
    if s.revision != revision || (s.phase == "running" && s.deadline.unwrap_or(0) <= time) {
        wake(window.app_handle());
        return Err("计时已更新，请按当前状态重试".into());
    }
    match action.as_str() {
        "start" if s.phase == "idle" || s.phase == "finished" => {
            let minutes = minutes.unwrap_or(25);
            if !(1..=180).contains(&minutes) {
                return Err("专注时长应为 1 到 180 分钟".into());
            }
            if let Some(id) = task_id.as_deref() {
                let pending: bool = tx
                    .query_row(
                        "SELECT EXISTS(SELECT 1 FROM local_tasks WHERE id=?1 AND completed=0)",
                        [id],
                        |r| r.get(0),
                    )
                    .map_err(|e| e.to_string())?;
                if !pending {
                    return Err("关联任务已完成或移除".into());
                }
            }
            s.task_id = task_id;
            s.duration = minutes * 60_000;
            s.remaining = s.duration;
            s.deadline = Some(time + s.duration);
            s.phase = "running".into();
        }
        "pause" if s.phase == "running" => {
            s.remaining = (s.deadline.unwrap_or(time) - time).clamp(1, s.duration);
            s.deadline = None;
            s.phase = "paused".into();
        }
        "resume" if s.phase == "paused" => {
            s.deadline = Some(time + s.remaining);
            s.phase = "running".into();
        }
        "stop" if s.phase != "idle" => {
            s.task_id = None;
            s.remaining = 0;
            s.deadline = None;
            s.phase = "idle".into();
        }
        _ => return Err("暂时不能执行此计时操作".into()),
    }
    tx.execute("UPDATE focus_session SET phase=?1,task_id=?2,deadline=?3,remaining=?4,duration=?5,revision=revision+1,notified=0 WHERE id=1",
        params![s.phase,s.task_id,s.deadline,s.remaining,s.duration]).map_err(|e|e.to_string())?;
    let session = read(&tx)?;
    tx.commit().map_err(|e| e.to_string())?;
    wake(window.app_handle());
    changed(window.app_handle());
    Ok(session)
}

#[derive(Default, Clone, Serialize)]
pub struct Notice {
    count: usize,
    focus: bool,
}

struct Scheduler {
    tx: mpsc::SyncSender<()>,
    gate: Mutex<()>,
    notice: Mutex<Notice>,
}

pub fn begin_reset(app: &AppHandle) -> Result<MutexGuard<'_, ()>, String> {
    let guard = app
        .state::<Scheduler>()
        .inner()
        .gate
        .lock()
        .map_err(|e| e.to_string())?;
    if let Some(popup) = app.get_webview_window(NOTICE) {
        let _ = popup.destroy();
    }
    Ok(guard)
}

pub fn wake(app: &AppHandle) {
    if let Some(state) = app.try_state::<Scheduler>() {
        let _ = state.tx.try_send(());
    }
}

#[tauri::command]
pub fn read_notice(window: WebviewWindow) -> Result<Notice, String> {
    if window.label() != NOTICE {
        return Err("当前窗口不支持读取提醒".into());
    }
    let state = window.state::<Scheduler>();
    let notice = state.notice.lock().map_err(|e| e.to_string())?.clone();
    Ok(notice)
}

#[tauri::command]
pub async fn close_notice(window: WebviewWindow, open: bool) -> Result<(), String> {
    if window.label() != NOTICE {
        return Err("无效的提醒窗口".into());
    }
    if open {
        crate::desktop_layer::navigate(window.app_handle(), "tasks")?;
    }
    window.destroy().map_err(|e| e.to_string())
}

fn present(app: &AppHandle, notice: Notice) -> Result<(), String> {
    *app.state::<Scheduler>()
        .notice
        .lock()
        .map_err(|e| e.to_string())? = notice;
    if app.get_webview_window(NOTICE).is_some() {
        return app
            .emit_to(NOTICE, "orbit://notice-refresh", ())
            .map_err(|e| e.to_string());
    }
    let popup = WebviewWindowBuilder::new(app, NOTICE, WebviewUrl::App("task-notice.html".into()))
        .title("OrbitStart 提醒")
        .inner_size(334., 132.)
        .visible(false)
        .decorations(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .focusable(false)
        .build()
        .map_err(|e| e.to_string())?;
    if let Ok(Some(monitor)) = popup.primary_monitor() {
        let area = monitor.work_area();
        let scale = monitor.scale_factor();
        let x = area.position.x + (area.size.width as i32 - (350. * scale).round() as i32).max(0);
        let y = area.position.y + (area.size.height as i32 - (148. * scale).round() as i32).max(0);
        let _ = popup.set_position(tauri::PhysicalPosition::new(x, y));
    }
    if let Err(e) = popup.show() {
        let _ = popup.destroy();
        return Err(e.to_string());
    }
    Ok(())
}

// Only hold the connection while calculating a wakeup. No background DB or per-second JS polling.
fn plan(app: &AppHandle, time: i64) -> Result<(Option<i64>, Option<Notice>, bool), String> {
    let state = app.state::<Scheduler>();
    let _guard = state.gate.lock().map_err(|e| e.to_string())?;
    let mut db = open_db()?;
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|e| e.to_string())?;
    let finished = tx.execute("UPDATE focus_session SET phase='finished',remaining=0,revision=revision+1 WHERE phase='running' AND deadline<=?1", [time]).map_err(|e|e.to_string())?>0;
    if finished {
        tx.execute("INSERT INTO focus_totals(day,minutes) SELECT date(deadline/1000,'unixepoch','localtime'),duration/60000 FROM focus_session WHERE id=1
            ON CONFLICT(day) DO UPDATE SET minutes=minutes+excluded.minutes", []).map_err(|e|e.to_string())?;
    }
    let (next, focus): (Option<i64>,bool) = tx.query_row(
        "SELECT CASE WHEN phase='running' THEN deadline END,phase='finished' AND notified=0 FROM focus_session WHERE id=1",
        [],|r|Ok((r.get(0)?,r.get(1)?))).map_err(|e|e.to_string())?;
    let task_due: Option<i64> = tx.query_row("SELECT min(remind_at) FROM local_tasks WHERE completed=0 AND notified=0 AND remind_at IS NOT NULL",[],|r|r.get(0)).map_err(|e|e.to_string())?;
    let deadline = next.into_iter().chain(task_due).min();
    let notice = if focus || task_due.is_some_and(|due| due <= time) {
        let count = tx.query_row("SELECT count(*) FROM local_tasks WHERE completed=0 AND notified=0 AND remind_at<=?1",[time],|r|r.get(0)).map_err(|e|e.to_string())?;
        Some(Notice { count, focus })
    } else {
        None
    };
    tx.commit().map_err(|e| e.to_string())?;
    Ok((deadline, notice, finished))
}

fn tick(app: &AppHandle) -> Result<Option<Duration>, String> {
    if crate::session_power::paused() {
        // Resume raises a wake signal. Wall-clock deadlines remain unchanged.
        return Ok(None);
    }
    let cutoff = now();
    let (deadline, notice, finished) = plan(app, cutoff)?;
    if finished {
        changed(app);
    }
    if let Some(notice) = notice {
        if crate::session_power::paused() {
            return Ok(None);
        }
        #[cfg(all(desktop, target_os = "windows"))]
        if crate::foreground_fullscreen_origin().is_some() {
            return Ok(Some(Duration::from_secs(10)));
        }
        present(app, notice)?;
        let state = app.state::<Scheduler>();
        let _guard = state.gate.lock().map_err(|e| e.to_string())?;
        let conn = open_db()?;
        conn.execute(
            "UPDATE local_tasks SET notified=1 WHERE completed=0 AND notified=0 AND remind_at<=?1",
            [cutoff],
        )
        .map_err(|e| e.to_string())?;
        conn.execute(
            "UPDATE focus_session SET notified=1 WHERE phase='finished' AND deadline<=?1",
            [cutoff],
        )
        .map_err(|e| e.to_string())?;
        let _ = app.emit_to("main", "orbit://reminder-due", ());
        return Ok(Some(Duration::ZERO));
    }
    Ok(deadline.map(|at| Duration::from_millis((at - now()).clamp(20, 60_000) as u64)))
}

pub fn start(app: &AppHandle) -> std::io::Result<()> {
    let (tx, rx) = mpsc::sync_channel(1);
    app.manage(Scheduler {
        tx,
        gate: Mutex::new(()),
        notice: Mutex::new(Notice::default()),
    });
    let handle = app.clone();
    std::thread::Builder::new()
        .name("orbit-focus".into())
        .spawn(move || loop {
            let delay = match tick(&handle) {
                Ok(delay) => delay,
                Err(error) => {
                    eprintln!("无法更新任务提醒，{error}");
                    Some(Duration::from_secs(30))
                }
            };
            match delay {
                None => {
                    if rx.recv().is_err() {
                        break;
                    }
                }
                Some(d) => {
                    if matches!(
                        rx.recv_timeout(d),
                        Err(mpsc::RecvTimeoutError::Disconnected)
                    ) {
                        break;
                    }
                }
            }
        })?;
    Ok(())
}
