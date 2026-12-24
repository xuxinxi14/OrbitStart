use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{Emitter, Manager};

const TRASH_RETENTION_MS: i64 = 30 * 24 * 60 * 60 * 1000;
const MAX_TIMER_SETTLE_SECS: i64 = 7 * 24 * 60 * 60;
static RECURRENCE_SEQ: AtomicU64 = AtomicU64::new(1);

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn is_zero_i64(value: &i64) -> bool {
    *value == 0
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LocalSubTask {
    pub id: String,
    pub title: String,
    pub done: bool,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TaskTemplate {
    pub id: String,
    pub name: String,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub details: Option<String>,
    #[serde(default)]
    pub priority: u8,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tag: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub estimated_minutes: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recurrence: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub subtasks: Vec<LocalSubTask>,
    pub created_at: i64,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LocalTask {
    id: String,
    title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    details: Option<String>,
    completed: bool,
    workspace_id: Option<String>,
    due_date: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    remind_at: Option<i64>,
    #[serde(default)]
    priority: u8,
    #[serde(default)]
    pinned: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    tag: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    subtasks: Vec<LocalSubTask>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    estimated_minutes: Option<u32>,
    #[serde(default, skip_serializing_if = "is_zero_i64")]
    actual_seconds: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    timer_started_at: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    completed_at: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    recurrence: Option<String>,
    #[serde(default, skip_serializing_if = "is_zero_i64")]
    sort_order: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    deleted_at: Option<i64>,
    created_at: i64,
    revision: i64,
}

pub fn migrate(conn: &Connection) -> Result<(), String> {
    // A removed workspace must not delete its linked tasks.
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS local_tasks (
            id TEXT PRIMARY KEY NOT NULL, title TEXT NOT NULL, completed INTEGER NOT NULL,
            workspace_id TEXT, due_date TEXT, created_at INTEGER NOT NULL, revision INTEGER NOT NULL
        );",
    )
    .map_err(|e| e.to_string())
}

pub fn add_details(conn: &Connection) -> Result<(), String> {
    super::ensure_table_column(
        conn,
        "local_tasks",
        "details",
        "ALTER TABLE local_tasks ADD COLUMN details TEXT;",
    )
}

pub fn add_rich_fields(conn: &Connection) -> Result<(), String> {
    super::ensure_table_column(
        conn,
        "local_tasks",
        "priority",
        "ALTER TABLE local_tasks ADD COLUMN priority INTEGER NOT NULL DEFAULT 0;",
    )?;
    super::ensure_table_column(
        conn,
        "local_tasks",
        "pinned",
        "ALTER TABLE local_tasks ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;",
    )?;
    super::ensure_table_column(
        conn,
        "local_tasks",
        "tag",
        "ALTER TABLE local_tasks ADD COLUMN tag TEXT;",
    )?;
    super::ensure_table_column(
        conn,
        "local_tasks",
        "subtasks_json",
        "ALTER TABLE local_tasks ADD COLUMN subtasks_json TEXT;",
    )
}

pub fn add_p0_fields(conn: &Connection) -> Result<(), String> {
    super::ensure_table_column(
        conn,
        "local_tasks",
        "estimated_minutes",
        "ALTER TABLE local_tasks ADD COLUMN estimated_minutes INTEGER;",
    )?;
    super::ensure_table_column(
        conn,
        "local_tasks",
        "actual_seconds",
        "ALTER TABLE local_tasks ADD COLUMN actual_seconds INTEGER NOT NULL DEFAULT 0;",
    )?;
    super::ensure_table_column(
        conn,
        "local_tasks",
        "timer_started_at",
        "ALTER TABLE local_tasks ADD COLUMN timer_started_at INTEGER;",
    )?;
    super::ensure_table_column(
        conn,
        "local_tasks",
        "completed_at",
        "ALTER TABLE local_tasks ADD COLUMN completed_at INTEGER;",
    )?;
    super::ensure_table_column(
        conn,
        "local_tasks",
        "recurrence",
        "ALTER TABLE local_tasks ADD COLUMN recurrence TEXT;",
    )?;
    super::ensure_table_column(
        conn,
        "local_tasks",
        "sort_order",
        "ALTER TABLE local_tasks ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;",
    )?;
    super::ensure_table_column(
        conn,
        "local_tasks",
        "deleted_at",
        "ALTER TABLE local_tasks ADD COLUMN deleted_at INTEGER;",
    )?;
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS task_templates (
            id TEXT PRIMARY KEY NOT NULL,
            name TEXT NOT NULL,
            title TEXT NOT NULL,
            details TEXT,
            priority INTEGER NOT NULL DEFAULT 0,
            tag TEXT,
            estimated_minutes INTEGER,
            recurrence TEXT,
            subtasks_json TEXT,
            created_at INTEGER NOT NULL
        );",
    )
    .map_err(|e| e.to_string())
}

fn parse_subtasks(raw: Option<String>) -> Vec<LocalSubTask> {
    raw.and_then(|s| serde_json::from_str::<Vec<LocalSubTask>>(&s).ok())
        .unwrap_or_default()
}

fn serialize_subtasks(subtasks: &[LocalSubTask]) -> Option<String> {
    if subtasks.is_empty() {
        None
    } else {
        serde_json::to_string(subtasks).ok()
    }
}

fn normalize_recurrence(raw: Option<&str>) -> Result<Option<String>, String> {
    let Some(s) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    match s {
        "daily" | "weekdays" | "weekly" | "monthly" => Ok(Some(s.to_string())),
        _ => Err("重复周期无效".into()),
    }
}

fn sanitize_subtasks(subtasks: &[LocalSubTask]) -> Vec<LocalSubTask> {
    subtasks
        .iter()
        .filter_map(|sub| {
            let title = sub.title.trim();
            if title.is_empty() || sub.id.trim().is_empty() {
                return None;
            }
            Some(LocalSubTask {
                id: sub.id.trim().chars().take(64).collect(),
                title: title.chars().take(200).collect(),
                done: sub.done,
            })
        })
        .take(50)
        .collect()
}

const TASK_SELECT_COLS: &str =
    "id, title, completed, workspace_id, due_date, created_at, revision, details, remind_at,
     priority, pinned, tag, subtasks_json,
     estimated_minutes, actual_seconds, timer_started_at, completed_at, recurrence, sort_order, deleted_at";

fn task_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<LocalTask> {
    let priority_i64: i64 = row.get(9).unwrap_or(0);
    let pinned_i64: i64 = row.get(10).unwrap_or(0);
    let tag: Option<String> = row.get(11).unwrap_or(None);
    let subtasks_raw: Option<String> = row.get(12).unwrap_or(None);
    let estimated_i64: Option<i64> = row.get(13).unwrap_or(None);
    let actual_seconds: i64 = row.get(14).unwrap_or(0);
    let timer_started_at: Option<i64> = row.get(15).unwrap_or(None);
    let completed_at: Option<i64> = row.get(16).unwrap_or(None);
    let recurrence: Option<String> = row.get(17).unwrap_or(None);
    let sort_order: i64 = row.get(18).unwrap_or(0);
    let deleted_at: Option<i64> = row.get(19).unwrap_or(None);
    Ok(LocalTask {
        id: row.get(0)?,
        title: row.get(1)?,
        completed: row.get(2)?,
        workspace_id: row.get(3)?,
        due_date: row.get(4)?,
        created_at: row.get(5)?,
        revision: row.get(6)?,
        details: row.get(7)?,
        remind_at: row.get(8)?,
        priority: priority_i64.clamp(0, 3) as u8,
        pinned: pinned_i64 != 0,
        tag,
        subtasks: parse_subtasks(subtasks_raw),
        estimated_minutes: estimated_i64.and_then(|v| (v > 0).then(|| v.min(1440) as u32)),
        actual_seconds: actual_seconds.max(0),
        timer_started_at,
        completed_at,
        recurrence,
        sort_order,
        deleted_at,
    })
}

pub fn pending(conn: &Connection) -> Result<(Vec<LocalTask>, usize), String> {
    let sql = format!(
        "SELECT {TASK_SELECT_COLS}, count(*) OVER()
         FROM local_tasks WHERE completed=0 AND deleted_at IS NULL
         ORDER BY pinned DESC, priority DESC, due_date IS NULL, due_date, sort_order, created_at DESC, id LIMIT 4"
    );
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let mut total = 0;
    let rows = stmt
        .query_map([], |row| {
            total = row.get(20)?;
            task_row(row)
        })
        .map_err(|e| e.to_string())?;
    let tasks = rows
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok((tasks, total))
}

pub fn list(conn: &Connection) -> Result<Vec<LocalTask>, String> {
    let sql = format!(
        "SELECT {TASK_SELECT_COLS}
         FROM local_tasks
         WHERE deleted_at IS NULL
         ORDER BY completed, pinned DESC, priority DESC, due_date IS NULL, due_date, sort_order, created_at DESC, id"
    );
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let rows = stmt.query_map([], task_row).map_err(|e| e.to_string())?;
    rows.collect::<Result<_, _>>().map_err(|e| e.to_string())
}

fn validate(conn: &Connection, task: &mut LocalTask) -> Result<(), String> {
    let now = now_ms();
    task.title = task.title.trim().to_owned();
    task.priority = task.priority.min(3);
    task.tag = task
        .tag
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.chars().take(32).collect());
    task.subtasks = sanitize_subtasks(&task.subtasks);
    task.recurrence = normalize_recurrence(task.recurrence.as_deref())?;
    if let Some(est) = task.estimated_minutes {
        if !(1..=1440).contains(&est) {
            return Err("预计时长应为 1 至 1440 分钟".into());
        }
    }
    if !(0..=86_400_000).contains(&task.actual_seconds) {
        return Err("累计耗时无效".into());
    }
    if task
        .timer_started_at
        .is_some_and(|value| !(1..=253_402_300_799_999).contains(&value))
    {
        return Err("计时开始时间无效".into());
    }
    if task.completed {
        task.remind_at = None;
        if let Some(started) = task.timer_started_at.take() {
            let delta = ((now - started) / 1000).clamp(0, MAX_TIMER_SETTLE_SECS);
            task.actual_seconds = (task.actual_seconds + delta).clamp(0, 86_400_000);
        }
        task.completed_at = task.completed_at.or(Some(now));
    } else {
        task.completed_at = None;
    }
    if task
        .remind_at
        .is_some_and(|value| !(1..=253_402_300_799_999).contains(&value))
    {
        return Err("提醒时间无效".into());
    }
    if task.title.is_empty()
        || task.title.chars().count() > 240
        || task
            .details
            .as_ref()
            .is_some_and(|v| v.chars().count() > 8192)
        || task.id.trim().is_empty()
        || task.id.len() > 128
        || task
            .workspace_id
            .as_ref()
            .is_some_and(|id| id.trim().is_empty() || id.len() > 512)
        || !(0..9_007_199_254_740_991).contains(&task.revision)
        || !(0..=8_640_000_000_000_000).contains(&task.created_at)
    {
        return Err("任务字段无效，标题应为 1 至 240 个字符".into());
    }
    if let Some(date) = &task.due_date {
        let valid: bool = conn
            .query_row(
                "SELECT length(?1) = 10 AND ?1 >= '0001-01-01' AND date(?1, '+0 days') IS ?1",
                [date],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        if !valid {
            return Err("截止日期无效".into());
        }
    }
    Ok(())
}

fn insert(conn: &Connection, t: &LocalTask) -> Result<usize, String> {
    let subtasks_json = serialize_subtasks(&t.subtasks);
    conn.execute(
        "INSERT INTO local_tasks (
            id,title,completed,workspace_id,due_date,created_at,revision,details,remind_at,
            priority,pinned,tag,subtasks_json,
            estimated_minutes,actual_seconds,timer_started_at,completed_at,recurrence,sort_order,deleted_at
         )
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20)
         ON CONFLICT(id) DO NOTHING",
        params![
            t.id,
            t.title,
            t.completed,
            t.workspace_id,
            t.due_date,
            t.created_at,
            t.revision,
            t.details,
            t.remind_at,
            t.priority as i64,
            if t.pinned { 1i64 } else { 0i64 },
            t.tag,
            subtasks_json,
            t.estimated_minutes.map(|v| v as i64),
            t.actual_seconds,
            t.timer_started_at,
            t.completed_at,
            t.recurrence,
            t.sort_order,
            t.deleted_at
        ],
    )
    .map_err(|e| e.to_string())
}

fn compute_next_due_date(
    conn: &Connection,
    base_due: Option<&str>,
    recurrence: &str,
) -> Result<String, String> {
    let next = match recurrence {
        "daily" => match base_due {
            Some(base) => conn.query_row("SELECT date(?1, '+1 day')", [base], |r| r.get(0)),
            None => conn.query_row("SELECT date('now', 'localtime', '+1 day')", [], |r| {
                r.get(0)
            }),
        },
        "weekdays" => {
            let (cand, weekday): (String, String) = match base_due {
                Some(base) => conn.query_row(
                    "SELECT date(?1, '+1 day'), strftime('%w', date(?1, '+1 day'))",
                    [base],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                ),
                None => conn.query_row(
                    "SELECT date('now', 'localtime', '+1 day'), strftime('%w', date('now', 'localtime', '+1 day'))",
                    [],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                ),
            }
            .map_err(|e| e.to_string())?;
            let adjust = match weekday.as_str() {
                "6" => "+2 days",
                "0" => "+1 day",
                _ => "+0 days",
            };
            return conn
                .query_row("SELECT date(?1, ?2)", params![cand, adjust], |r| r.get(0))
                .map_err(|e| e.to_string());
        }
        "weekly" => match base_due {
            Some(base) => conn.query_row("SELECT date(?1, '+7 days')", [base], |r| r.get(0)),
            None => conn.query_row("SELECT date('now', 'localtime', '+7 days')", [], |r| {
                r.get(0)
            }),
        },
        "monthly" => match base_due {
            Some(base) => conn.query_row("SELECT date(?1, '+1 month')", [base], |r| r.get(0)),
            None => conn.query_row("SELECT date('now', 'localtime', '+1 month')", [], |r| {
                r.get(0)
            }),
        },
        _ => return Err("重复周期无效".into()),
    };
    next.map_err(|e| e.to_string())
}

pub fn restore(conn: &Connection, tasks: Vec<LocalTask>) -> Result<usize, String> {
    let mut count = 0;
    for mut t in tasks {
        validate(conn, &mut t)?;
        // A backup is not permission to schedule notifications on another machine.
        t.remind_at = None;
        t.revision = t.revision.max(1);
        count += insert(conn, &t)?;
    }
    Ok(count)
}

const CONFLICT: &str = "任务已更改或删除，请刷新后重试";

fn save(conn: &Connection, mut t: LocalTask) -> Result<LocalTask, String> {
    validate(conn, &mut t)?;
    let was_completed: Option<bool> = if t.revision >= 1 {
        conn.query_row(
            "SELECT completed FROM local_tasks WHERE id=?1 AND deleted_at IS NULL",
            [&t.id],
            |r| r.get(0),
        )
        .ok()
    } else {
        None
    };

    t.revision += 1;
    let subtasks_json = serialize_subtasks(&t.subtasks);
    let changed = if t.revision == 1 {
        insert(conn, &t)?
    } else {
        conn.execute(
            "UPDATE local_tasks SET title=?2,completed=?3,workspace_id=?4,due_date=?5,revision=?6,details=?8,
             notified=CASE WHEN remind_at IS ?9 THEN notified ELSE 0 END, remind_at=?9,
             priority=?10, pinned=?11, tag=?12, subtasks_json=?13,
             estimated_minutes=?14, actual_seconds=?15, timer_started_at=?16,
             completed_at=?17, recurrence=?18, sort_order=?19
             WHERE id=?1 AND revision=?6-1 AND created_at=?7 AND deleted_at IS NULL",
            params![
                t.id,
                t.title,
                t.completed,
                t.workspace_id,
                t.due_date,
                t.revision,
                t.created_at,
                t.details,
                t.remind_at,
                t.priority as i64,
                if t.pinned { 1i64 } else { 0i64 },
                t.tag,
                subtasks_json,
                t.estimated_minutes.map(|v| v as i64),
                t.actual_seconds,
                t.timer_started_at,
                t.completed_at,
                t.recurrence,
                t.sort_order
            ],
        )
        .map_err(|e| e.to_string())?
    };
    if changed != 1 {
        return Err(CONFLICT.into());
    }

    if was_completed == Some(false) && t.completed {
        if let Some(ref rec) = t.recurrence {
            let next_due = compute_next_due_date(conn, t.due_date.as_deref(), rec)?;
            let seq = RECURRENCE_SEQ.fetch_add(1, Ordering::Relaxed);
            let ts = now_ms();
            let reset_subtasks: Vec<LocalSubTask> = t
                .subtasks
                .iter()
                .map(|sub| LocalSubTask {
                    id: format!("{}-r{seq}", sub.id.chars().take(48).collect::<String>()),
                    title: sub.title.clone(),
                    done: false,
                })
                .collect();
            let next_task = LocalTask {
                id: format!("rec-{ts}-{seq}"),
                title: t.title.clone(),
                details: t.details.clone(),
                completed: false,
                workspace_id: t.workspace_id.clone(),
                due_date: Some(next_due),
                remind_at: None,
                priority: t.priority,
                pinned: t.pinned,
                tag: t.tag.clone(),
                subtasks: reset_subtasks,
                estimated_minutes: t.estimated_minutes,
                actual_seconds: 0,
                timer_started_at: None,
                completed_at: None,
                recurrence: Some(rec.clone()),
                sort_order: t.sort_order,
                deleted_at: None,
                created_at: ts,
                revision: 1,
            };
            let _ = insert(conn, &next_task)?;
        }
    }

    Ok(t)
}

fn delete(conn: &Connection, id: &str, revision: i64) -> Result<(), String> {
    let changed = conn
        .execute(
            "DELETE FROM local_tasks WHERE id=?1 AND revision=?2",
            params![id, revision],
        )
        .map_err(|e| e.to_string())?;
    if changed != 1 {
        return Err(CONFLICT.into());
    }
    Ok(())
}

fn soft_delete(conn: &Connection, id: &str, revision: i64) -> Result<(), String> {
    let deleted_at = now_ms();
    let changed = conn
        .execute(
            "UPDATE local_tasks
             SET deleted_at=?3, timer_started_at=NULL, remind_at=NULL, revision=revision+1
             WHERE id=?1 AND revision=?2 AND deleted_at IS NULL",
            params![id, revision, deleted_at],
        )
        .map_err(|e| e.to_string())?;
    if changed != 1 {
        return Err(CONFLICT.into());
    }
    Ok(())
}

fn purge_expired_trash(conn: &Connection, now: i64) -> Result<usize, String> {
    let cutoff = now - TRASH_RETENTION_MS;
    conn.execute(
        "DELETE FROM local_tasks WHERE deleted_at IS NOT NULL AND deleted_at < ?1",
        params![cutoff],
    )
    .map_err(|e| e.to_string())
}

fn list_trashed(conn: &Connection) -> Result<Vec<LocalTask>, String> {
    let _ = purge_expired_trash(conn, now_ms())?;
    let sql = format!(
        "SELECT {TASK_SELECT_COLS}
         FROM local_tasks
         WHERE deleted_at IS NOT NULL
         ORDER BY deleted_at DESC, id"
    );
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let rows = stmt.query_map([], task_row).map_err(|e| e.to_string())?;
    rows.collect::<Result<_, _>>().map_err(|e| e.to_string())
}

fn restore_trashed(conn: &Connection, id: &str) -> Result<LocalTask, String> {
    let changed = conn
        .execute(
            "UPDATE local_tasks
             SET deleted_at=NULL, timer_started_at=NULL, revision=revision+1
             WHERE id=?1 AND deleted_at IS NOT NULL",
            params![id],
        )
        .map_err(|e| e.to_string())?;
    if changed != 1 {
        return Err("回收站中未找到该任务".into());
    }
    let sql = format!("SELECT {TASK_SELECT_COLS} FROM local_tasks WHERE id=?1");
    conn.query_row(&sql, params![id], task_row)
        .map_err(|e| e.to_string())
}

fn purge_trashed(conn: &Connection, id: &str) -> Result<(), String> {
    let changed = conn
        .execute(
            "DELETE FROM local_tasks WHERE id=?1 AND deleted_at IS NOT NULL",
            params![id],
        )
        .map_err(|e| e.to_string())?;
    if changed != 1 {
        return Err("回收站中未找到该任务".into());
    }
    Ok(())
}

fn empty_trash(conn: &Connection) -> Result<usize, String> {
    conn.execute("DELETE FROM local_tasks WHERE deleted_at IS NOT NULL", [])
        .map_err(|e| e.to_string())
}

fn reorder(conn: &mut Connection, ordered_ids: &[String]) -> Result<(), String> {
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    for (idx, id) in ordered_ids.iter().enumerate() {
        let _ = tx
            .execute(
                "UPDATE local_tasks SET sort_order=?1 WHERE id=?2 AND deleted_at IS NULL",
                params![idx as i64, id],
            )
            .map_err(|e| e.to_string())?;
    }
    tx.commit().map_err(|e| e.to_string())
}

fn list_templates(conn: &Connection) -> Result<Vec<TaskTemplate>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, name, title, details, priority, tag, estimated_minutes, recurrence, subtasks_json, created_at
             FROM task_templates ORDER BY created_at DESC, id",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            let priority_i64: i64 = row.get(4).unwrap_or(0);
            let est_i64: Option<i64> = row.get(6).unwrap_or(None);
            let subs_raw: Option<String> = row.get(8).unwrap_or(None);
            Ok(TaskTemplate {
                id: row.get(0)?,
                name: row.get(1)?,
                title: row.get(2)?,
                details: row.get(3)?,
                priority: priority_i64.clamp(0, 3) as u8,
                tag: row.get(5)?,
                estimated_minutes: est_i64.and_then(|v| (v > 0).then(|| v.min(1440) as u32)),
                recurrence: row.get(7)?,
                subtasks: parse_subtasks(subs_raw),
                created_at: row.get(9)?,
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<_, _>>().map_err(|e| e.to_string())
}

fn save_template(conn: &Connection, mut tpl: TaskTemplate) -> Result<TaskTemplate, String> {
    tpl.id = tpl.id.trim().to_string();
    tpl.title = tpl.title.trim().to_string();
    tpl.name = if tpl.name.trim().is_empty() {
        tpl.title.clone()
    } else {
        tpl.name.trim().to_string()
    };
    tpl.priority = tpl.priority.min(3);
    tpl.tag = tpl
        .tag
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.chars().take(32).collect());
    tpl.recurrence = normalize_recurrence(tpl.recurrence.as_deref())?;
    if let Some(est) = tpl.estimated_minutes {
        if !(1..=1440).contains(&est) {
            return Err("预计时长应为 1 至 1440 分钟".into());
        }
    }
    tpl.subtasks = sanitize_subtasks(&tpl.subtasks)
        .into_iter()
        .map(|mut s| {
            s.done = false;
            s
        })
        .collect();
    if tpl.id.is_empty()
        || tpl.id.len() > 128
        || tpl.title.is_empty()
        || tpl.title.chars().count() > 240
        || tpl.name.chars().count() > 80
        || tpl
            .details
            .as_ref()
            .is_some_and(|v| v.chars().count() > 8192)
    {
        return Err("模板字段无效".into());
    }
    if tpl.created_at <= 0 {
        tpl.created_at = now_ms();
    }
    let subtasks_json = serialize_subtasks(&tpl.subtasks);
    conn.execute(
        "INSERT INTO task_templates (id, name, title, details, priority, tag, estimated_minutes, recurrence, subtasks_json, created_at)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)
         ON CONFLICT(id) DO UPDATE SET
           name=excluded.name,
           title=excluded.title,
           details=excluded.details,
           priority=excluded.priority,
           tag=excluded.tag,
           estimated_minutes=excluded.estimated_minutes,
           recurrence=excluded.recurrence,
           subtasks_json=excluded.subtasks_json",
        params![
            tpl.id,
            tpl.name,
            tpl.title,
            tpl.details,
            tpl.priority as i64,
            tpl.tag,
            tpl.estimated_minutes.map(|v| v as i64),
            tpl.recurrence,
            subtasks_json,
            tpl.created_at
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(tpl)
}

fn delete_template(conn: &Connection, id: &str) -> Result<(), String> {
    conn.execute("DELETE FROM task_templates WHERE id=?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

fn emit_tasks_changed(app: &tauri::AppHandle, exclude_label: &str) {
    super::focus::wake(app);
    super::focus::changed(app);
    let _ = app.emit("orbit://tasks-changed", ());
    super::displays::notify(app, "orbit://tasks-changed", exclude_label);
}

#[tauri::command]
pub fn list_local_tasks() -> Result<Vec<LocalTask>, String> {
    list(&super::open_db()?)
}

#[tauri::command]
pub fn save_local_task(window: tauri::WebviewWindow, task: LocalTask) -> Result<LocalTask, String> {
    let saved = save(&super::open_db()?, task)?;
    super::focus::wake(window.app_handle());
    if saved.revision > 1 {
        super::focus::changed(window.app_handle());
    }
    let _ = window.app_handle().emit("orbit://tasks-changed", ());
    super::displays::notify(window.app_handle(), "orbit://tasks-changed", window.label());
    Ok(saved)
}

#[tauri::command]
pub fn delete_local_task(app: tauri::AppHandle, id: String, revision: i64) -> Result<(), String> {
    delete(&super::open_db()?, &id, revision)?;
    emit_tasks_changed(&app, "");
    Ok(())
}

#[tauri::command]
pub fn soft_delete_local_task(
    app: tauri::AppHandle,
    id: String,
    revision: i64,
) -> Result<(), String> {
    soft_delete(&super::open_db()?, &id, revision)?;
    emit_tasks_changed(&app, "");
    Ok(())
}

#[tauri::command]
pub fn list_trashed_local_tasks() -> Result<Vec<LocalTask>, String> {
    list_trashed(&super::open_db()?)
}

#[tauri::command]
pub fn restore_trashed_local_task(app: tauri::AppHandle, id: String) -> Result<LocalTask, String> {
    let restored = restore_trashed(&super::open_db()?, &id)?;
    emit_tasks_changed(&app, "");
    Ok(restored)
}

#[tauri::command]
pub fn purge_trashed_local_task(app: tauri::AppHandle, id: String) -> Result<(), String> {
    purge_trashed(&super::open_db()?, &id)?;
    emit_tasks_changed(&app, "");
    Ok(())
}

#[tauri::command]
pub fn empty_local_task_trash(app: tauri::AppHandle) -> Result<usize, String> {
    let removed = empty_trash(&super::open_db()?)?;
    emit_tasks_changed(&app, "");
    Ok(removed)
}

#[tauri::command]
pub fn reorder_local_tasks(app: tauri::AppHandle, ordered_ids: Vec<String>) -> Result<(), String> {
    let mut conn = super::open_db()?;
    reorder(&mut conn, &ordered_ids)?;
    emit_tasks_changed(&app, "");
    Ok(())
}

#[tauri::command]
pub fn list_task_templates() -> Result<Vec<TaskTemplate>, String> {
    list_templates(&super::open_db()?)
}

#[tauri::command]
pub fn save_task_template(
    app: tauri::AppHandle,
    template: TaskTemplate,
) -> Result<TaskTemplate, String> {
    let saved = save_template(&super::open_db()?, template)?;
    emit_tasks_changed(&app, "");
    Ok(saved)
}

#[tauri::command]
pub fn delete_task_template(app: tauri::AppHandle, id: String) -> Result<(), String> {
    delete_template(&super::open_db()?, &id)?;
    emit_tasks_changed(&app, "");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn).unwrap();
        add_details(&conn).unwrap();
        crate::focus::migrate(&conn).unwrap();
        add_rich_fields(&conn).unwrap();
        add_p0_fields(&conn).unwrap();
        conn
    }

    fn fixture() -> LocalTask {
        LocalTask {
            id: "one".into(),
            title: "  写作  ".into(),
            details: None,
            remind_at: None,
            completed: false,
            workspace_id: Some("workspace".into()),
            due_date: Some("2028-02-29".into()),
            priority: 2,
            pinned: true,
            tag: Some("工作".into()),
            subtasks: vec![LocalSubTask {
                id: "s1".into(),
                title: "大纲".into(),
                done: false,
            }],
            estimated_minutes: None,
            actual_seconds: 0,
            timer_started_at: None,
            completed_at: None,
            recurrence: None,
            sort_order: 0,
            deleted_at: None,
            created_at: 1000,
            revision: 0,
        }
    }

    #[test]
    fn preserves_links_and_rejects_stale_edits() {
        let conn = test_conn();
        let mut item = save(&conn, fixture()).unwrap();
        assert_eq!(item.title, "写作");
        assert_eq!(item.priority, 2);
        assert!(item.pinned);
        assert_eq!(item.tag.as_deref(), Some("工作"));
        assert_eq!(item.subtasks.len(), 1);
        assert_eq!(list(&conn).unwrap(), vec![item.clone()]);
        item.completed = true;
        let updated = save(&conn, item.clone()).unwrap();
        assert!(updated.completed_at.is_some());
        assert!(save(&conn, item).is_err());
        assert!(delete(&conn, "one", 1).is_err());
        assert_eq!(restore(&conn, vec![fixture()]).unwrap(), 0);
        assert_eq!(list(&conn).unwrap(), vec![updated]);
        delete(&conn, "one", 2).unwrap();
        assert!(list(&conn).unwrap().is_empty());
        assert_eq!(restore(&conn, vec![fixture()]).unwrap(), 1);
    }

    #[test]
    fn rejects_invalid_dates_and_empty_titles() {
        let conn = test_conn();
        let mut item = fixture();
        item.due_date = Some("2027-02-29".into());
        assert!(save(&conn, item.clone()).is_err());
        item.due_date = None;
        item.title = "   ".into();
        assert!(save(&conn, item.clone()).is_err());
        item.title = "合法".into();
        item.recurrence = Some("yearly".into());
        assert!(save(&conn, item.clone()).is_err());
        item.recurrence = None;
        item.estimated_minutes = Some(0);
        assert!(save(&conn, item).is_err());
    }

    #[test]
    fn settles_running_timer_on_completion() {
        let conn = test_conn();
        let mut item = fixture();
        item.estimated_minutes = Some(25);
        item.actual_seconds = 30;
        item.timer_started_at = Some(now_ms() - 5500);
        let saved = save(&conn, item).unwrap();
        assert!(saved.timer_started_at.is_some());
        let mut done_item = saved.clone();
        done_item.completed = true;
        let completed = save(&conn, done_item).unwrap();
        assert!(completed.timer_started_at.is_none());
        assert!(completed.completed_at.is_some());
        assert!(completed.actual_seconds >= 34);
    }

    #[test]
    fn recurrence_spawns_next_occurrence_with_reset_subtasks() {
        let conn = test_conn();
        let mut daily = fixture();
        daily.id = "rec-daily".into();
        daily.due_date = Some("2026-12-25".into());
        daily.recurrence = Some("daily".into());
        daily.subtasks[0].done = true;
        let mut created = save(&conn, daily).unwrap();
        created.completed = true;
        save(&conn, created).unwrap();

        let all = list(&conn).unwrap();
        assert_eq!(all.len(), 2);
        let next = all.iter().find(|t| !t.completed).unwrap();
        assert_eq!(next.due_date.as_deref(), Some("2026-12-26"));
        assert_eq!(next.recurrence.as_deref(), Some("daily"));
        assert!(!next.subtasks[0].done);

        // Friday -> Monday for weekdays
        assert_eq!(
            compute_next_due_date(&conn, Some("2026-12-25"), "weekdays").unwrap(),
            "2026-12-28"
        );
        // Sunday -> Monday
        assert_eq!(
            compute_next_due_date(&conn, Some("2026-12-27"), "weekdays").unwrap(),
            "2026-12-28"
        );
        assert_eq!(
            compute_next_due_date(&conn, Some("2026-12-25"), "weekly").unwrap(),
            "2027-01-01"
        );
        assert_eq!(
            compute_next_due_date(&conn, Some("2026-12-25"), "monthly").unwrap(),
            "2027-01-25"
        );
    }

    #[test]
    fn soft_delete_trash_restore_and_expiry_work() {
        let conn = test_conn();
        let mut item = fixture();
        item.timer_started_at = Some(now_ms() - 2000);
        let saved = save(&conn, item).unwrap();
        soft_delete(&conn, &saved.id, saved.revision).unwrap();
        assert!(list(&conn).unwrap().is_empty());
        let trashed = list_trashed(&conn).unwrap();
        assert_eq!(trashed.len(), 1);
        assert!(trashed[0].timer_started_at.is_none());
        let restored = restore_trashed(&conn, &saved.id).unwrap();
        assert!(restored.deleted_at.is_none());
        assert_eq!(list(&conn).unwrap().len(), 1);

        soft_delete(&conn, &restored.id, restored.revision).unwrap();
        // Force older than 30 days and verify auto purge
        let old_ts = now_ms() - TRASH_RETENTION_MS - 10_000;
        conn.execute(
            "UPDATE local_tasks SET deleted_at=?1 WHERE id=?2",
            params![old_ts, restored.id],
        )
        .unwrap();
        assert!(list_trashed(&conn).unwrap().is_empty());
    }

    #[test]
    fn reorder_and_template_roundtrip() {
        let mut conn = test_conn();
        let mut a = fixture();
        a.id = "a".into();
        let mut b = fixture();
        b.id = "b".into();
        b.title = "第二项".into();
        save(&conn, a).unwrap();
        save(&conn, b).unwrap();
        reorder(&mut conn, &["b".into(), "a".into()]).unwrap();
        let all = list(&conn).unwrap();
        assert_eq!(all[0].id, "b");
        assert_eq!(all[0].sort_order, 0);
        assert_eq!(all[1].id, "a");
        assert_eq!(all[1].sort_order, 1);

        let tpl = TaskTemplate {
            id: "tpl-1".into(),
            name: "晨间复盘".into(),
            title: "检查今日重点".into(),
            details: Some("先看逾期项".into()),
            priority: 3,
            tag: Some("日常".into()),
            estimated_minutes: Some(15),
            recurrence: Some("weekdays".into()),
            subtasks: vec![LocalSubTask {
                id: "st1".into(),
                title: "整理清单".into(),
                done: true,
            }],
            created_at: 2000,
        };
        let saved_tpl = save_template(&conn, tpl).unwrap();
        assert!(!saved_tpl.subtasks[0].done);
        assert_eq!(list_templates(&conn).unwrap().len(), 1);
        delete_template(&conn, "tpl-1").unwrap();
        assert!(list_templates(&conn).unwrap().is_empty());
    }
}
