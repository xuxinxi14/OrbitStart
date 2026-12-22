use crate::{displays, normalize_group_value, now_string, open_db, split_group_ids};
use rusqlite::{params, Connection, TransactionBehavior};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

#[derive(Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Impact {
    trips: usize,
    shortcuts: usize,
    workspaces: usize,
    steps: usize,
    initialized: bool,
    workspace_revision: i64,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Edit {
    AddTag { tag: String },
    RemoveTag { tag: String },
    SubTag { path: String },
    Favorite { value: bool },
    Delete { impact: Impact },
}

#[derive(Serialize, Default)]
pub struct Changes {
    groups: Vec<(String, String)>,
    count: usize,
}

// A connection-local selection avoids variable limits and lets all dependent
// tables see the same IDs. Never read icons, scripts or launch targets here.
pub(crate) fn select(conn: &Connection, ids: &[String]) -> Result<(), String> {
    if ids.is_empty() || ids.iter().any(|id| id.is_empty()) {
        return Err("请先选择资源".into());
    }
    conn.execute_batch(
        "CREATE TEMP TABLE selected_resources(id TEXT PRIMARY KEY NOT NULL, position INTEGER NOT NULL) WITHOUT ROWID;",
    )
    .map_err(|e| e.to_string())?;
    let found = conn.execute(
        "INSERT OR IGNORE INTO selected_resources SELECT i.id, j.key FROM json_each(?1) j JOIN items i ON i.id=j.value",
        [serde_json::to_string(ids).map_err(|e| e.to_string())?],
    ).map_err(|e| e.to_string())?;
    if found != ids.len() {
        return Err("选中资源已变化或重复，请刷新后重新选择".into());
    }
    Ok(())
}

fn impact(conn: &Connection) -> Result<Impact, String> {
    conn.query_row(
        "SELECT (SELECT count(*) FROM trips WHERE item_id IN (SELECT id FROM selected_resources)),
          (SELECT count(*) FROM settings WHERE key IN (SELECT 'hotkey_item:' || id FROM selected_resources) AND value <> ''),
          count(DISTINCT owner), count(*), (SELECT revision FROM workspace_version WHERE id=1)
         FROM workspace_steps WHERE json_extract(body,'$.itemId') IN (SELECT id FROM selected_resources)",
        [], |row| Ok(Impact {
            trips: row.get(0)?, shortcuts: row.get(1)?, workspaces: row.get(2)?,
            steps: row.get(3)?, initialized: row.get::<_, i64>(4)? > 0,
            workspace_revision: row.get(4)?,
        })
    ).map_err(|e|e.to_string())
}

#[tauri::command]
pub async fn catalog_removal_impact(
    window: WebviewWindow,
    ids: Vec<String>,
) -> Result<Impact, String> {
    if window.label() != "main" {
        return Err("请在主窗口中检查资源".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let mut conn = open_db()?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        select(&tx, &ids)?;
        impact(&tx)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn change_tags(tx: &Connection, tag: &str, add: bool, now: &str) -> Result<Changes, String> {
    if tag.is_empty() || tag == "all" || tag.contains(',') || tag.trim() != tag {
        return Err("无效的资源标签".into());
    }
    if add
        && !tx
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM groups WHERE id=?1)",
                [tag],
                |r| r.get::<_, bool>(0),
            )
            .map_err(|e| e.to_string())?
    {
        return Err("该标签已被移除".into());
    }
    let mut changes = Changes::default();
    {
        let mut stmt = tx
            .prepare("SELECT id,kind,group_id FROM items WHERE id IN (SELECT id FROM selected_resources)")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                ))
            })
            .map_err(|e| e.to_string())?;
        for row in rows {
            let (id, kind, old) = row.map_err(|e| e.to_string())?;
            let mut groups = split_group_ids(&old);
            if add {
                groups.push(tag.into());
            } else {
                groups.retain(|g| g != tag);
            }
            let next = normalize_group_value(&groups.join(","), &kind);
            if next != old {
                changes.groups.push((id, next));
            }
        }
    }
    let mut update = tx
        .prepare("UPDATE items SET group_id=?2, updated_at=?3 WHERE id=?1")
        .map_err(|e| e.to_string())?;
    for (id, group) in &changes.groups {
        update
            .execute(params![id, group, now])
            .map_err(|e| e.to_string())?;
    }
    changes.count = changes.groups.len();
    Ok(changes)
}

fn edit_items(app: &AppHandle, ids: Vec<String>, edit: Edit) -> Result<Changes, String> {
    let mut conn = open_db()?;
    let tx = conn
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|e| e.to_string())?;
    select(&tx, &ids)?;
    let now = now_string();
    let mut changes = Changes::default();
    let mut shortcuts: Vec<String> = Vec::new();
    match &edit {
        Edit::AddTag { tag } => changes = change_tags(&tx, tag, true, &now)?,
        Edit::RemoveTag { tag } => changes = change_tags(&tx, tag, false, &now)?,
        Edit::Favorite { value } => {
            changes.count = tx
                .execute(
                    "UPDATE items SET favorite=?1, updated_at=?2
                WHERE id IN (SELECT id FROM selected_resources) AND favorite <> ?1",
                    params![value, now],
                )
                .map_err(|e| e.to_string())?;
        }
        Edit::SubTag { path } => {
            changes.count = tx
                .execute(
                    "UPDATE items SET sub_tag=?1, updated_at=?2
                WHERE id IN (SELECT id FROM selected_resources) AND sub_tag <> ?1",
                    params![path.trim(), now],
                )
                .map_err(|e| e.to_string())?;
        }
        Edit::Delete { impact: expected } => {
            if &impact(&tx)? != expected {
                return Err("关联数据已变化，请重新确认删除范围".into());
            }
            let mut stmt = tx
                .prepare(
                    "SELECT value FROM settings WHERE key IN
                (SELECT 'hotkey_item:' || id FROM selected_resources) AND value <> ''",
                )
                .map_err(|e| e.to_string())?;
            shortcuts = stmt
                .query_map([], |r| r.get(0))
                .map_err(|e| e.to_string())?
                .collect::<Result<_, _>>()
                .map_err(|e| e.to_string())?;
            tx.execute_batch("DELETE FROM settings WHERE key IN (SELECT 'hotkey_item:' || id FROM selected_resources);
                DELETE FROM trips WHERE item_id IN (SELECT id FROM selected_resources);
                DELETE FROM items WHERE id IN (SELECT id FROM selected_resources);").map_err(|e|e.to_string())?;
            changes.count = ids.len();
        }
    }
    tx.commit().map_err(|e| e.to_string())?;
    if changes.count > 0 {
        if matches!(edit, Edit::Delete { .. }) {
            #[cfg(desktop)]
            for key in shortcuts {
                use tauri_plugin_global_shortcut::GlobalShortcutExt;
                if let Ok(key) =
                    crate::normalize_hotkey(&key).parse::<tauri_plugin_global_shortcut::Shortcut>()
                {
                    let _ = app.global_shortcut().unregister(key);
                }
            }
            let _ = app.emit("orbit://trips-changed", ());
        }
        // The initiating window consumes the compact result directly.
        for id in app
            .webview_windows()
            .keys()
            .filter(|id| id.as_str() != "main" && !displays::is_layer(id))
        {
            let _ = app.emit_to(id.as_str(), "orbit://refresh-resources", ());
        }
        displays::notify(app, "orbit://layer-refresh", "");
    }
    Ok(changes)
}

#[tauri::command]
pub async fn edit_catalog_selection(
    window: WebviewWindow,
    ids: Vec<String>,
    edit: Edit,
) -> Result<Changes, String> {
    if window.label() != "main" {
        return Err("请在主窗口中整理资源".into());
    }
    let app = window.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || edit_items(&app, ids, edit))
        .await
        .map_err(|e| e.to_string())?
}
