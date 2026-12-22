use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use tauri::{Emitter, Manager};

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LocalSubTask {
    pub id: String,
    pub title: String,
    pub done: bool,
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

fn task_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<LocalTask> {
    let priority_i64: i64 = row.get(9).unwrap_or(0);
    let pinned_i64: i64 = row.get(10).unwrap_or(0);
    let tag: Option<String> = row.get(11).unwrap_or(None);
    let subtasks_raw: Option<String> = row.get(12).unwrap_or(None);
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
    })
}

pub fn pending(conn: &Connection) -> Result<(Vec<LocalTask>, usize), String> {
    let mut stmt = conn.prepare(
        "SELECT id,title,completed,workspace_id,due_date,created_at,revision,details,remind_at,
                priority,pinned,tag,subtasks_json,count(*) OVER()
         FROM local_tasks WHERE completed=0
         ORDER BY pinned DESC, priority DESC, due_date IS NULL, due_date, created_at DESC, id LIMIT 4"
    ).map_err(|e| e.to_string())?;
    let mut total = 0;
    let rows = stmt
        .query_map([], |row| {
            total = row.get(13)?;
            task_row(row)
        })
        .map_err(|e| e.to_string())?;
    let tasks = rows
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok((tasks, total))
}

pub fn list(conn: &Connection) -> Result<Vec<LocalTask>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, title, completed, workspace_id, due_date, created_at, revision, details, remind_at,
                    priority, pinned, tag, subtasks_json
             FROM local_tasks
             ORDER BY completed, pinned DESC, priority DESC, due_date IS NULL, due_date, created_at DESC, id",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt.query_map([], task_row).map_err(|e| e.to_string())?;
    rows.collect::<Result<_, _>>().map_err(|e| e.to_string())
}

fn validate(conn: &Connection, task: &mut LocalTask) -> Result<(), String> {
    task.title = task.title.trim().to_owned();
    task.priority = task.priority.min(3);
    task.tag = task
        .tag
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.chars().take(32).collect());
    task.subtasks = task
        .subtasks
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
        .collect();
    if task.completed {
        task.remind_at = None;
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
        "INSERT INTO local_tasks (id,title,completed,workspace_id,due_date,created_at,revision,details,remind_at,priority,pinned,tag,subtasks_json)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13) ON CONFLICT(id) DO NOTHING",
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
            subtasks_json
        ],
    )
    .map_err(|e| e.to_string())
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
    t.revision += 1;
    let subtasks_json = serialize_subtasks(&t.subtasks);
    let changed = if t.revision == 1 {
        insert(conn, &t)?
    } else {
        conn.execute(
            "UPDATE local_tasks SET title=?2,completed=?3,workspace_id=?4,due_date=?5,revision=?6,details=?8,
             notified=CASE WHEN remind_at IS ?9 THEN notified ELSE 0 END, remind_at=?9,
             priority=?10, pinned=?11, tag=?12, subtasks_json=?13
             WHERE id=?1 AND revision=?6-1 AND created_at=?7",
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
                subtasks_json
            ],
        )
        .map_err(|e| e.to_string())?
    };
    if changed != 1 {
        return Err(CONFLICT.into());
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
    super::focus::wake(&app);
    super::focus::changed(&app);
    let _ = app.emit("orbit://tasks-changed", ());
    super::displays::notify(&app, "orbit://tasks-changed", "");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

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
            created_at: 1000,
            revision: 0,
        }
    }

    #[test]
    fn preserves_links_and_rejects_stale_edits() {
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn).unwrap();
        add_details(&conn).unwrap();
        crate::focus::migrate(&conn).unwrap();
        add_rich_fields(&conn).unwrap();
        let mut item = save(&conn, fixture()).unwrap();
        assert_eq!(item.title, "写作");
        assert_eq!(item.priority, 2);
        assert!(item.pinned);
        assert_eq!(item.tag.as_deref(), Some("工作"));
        assert_eq!(item.subtasks.len(), 1);
        assert_eq!(list(&conn).unwrap(), vec![item.clone()]);
        item.completed = true;
        let updated = save(&conn, item.clone()).unwrap();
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
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn).unwrap();
        add_details(&conn).unwrap();
        crate::focus::migrate(&conn).unwrap();
        add_rich_fields(&conn).unwrap();
        let mut item = fixture();
        item.due_date = Some("2027-02-29".into());
        assert!(save(&conn, item.clone()).is_err());
        item.due_date = None;
        item.title = "   ".into();
        assert!(save(&conn, item).is_err());
    }
}
