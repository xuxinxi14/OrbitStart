use crate::{displays, open_db};
use rusqlite::{params, Connection, TransactionBehavior};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use tauri::{AppHandle, Emitter, WebviewWindow};

pub fn migrate(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS workspace_version (
        id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL);
        INSERT OR IGNORE INTO workspace_version VALUES(1,0);
        CREATE TABLE IF NOT EXISTS workspace_definitions (
            id TEXT PRIMARY KEY NOT NULL, ordinal INTEGER NOT NULL, body TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS workspace_steps (
            id TEXT PRIMARY KEY NOT NULL, owner TEXT NOT NULL REFERENCES workspace_definitions(id),
            ordinal INTEGER NOT NULL, body TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS workspace_step_owner ON workspace_steps(owner,ordinal);",
    )
    .map_err(|e| e.to_string())
}

#[derive(Serialize, Deserialize)]
pub struct Document {
    #[serde(default)]
    revision: i64,
    workspaces: Vec<Value>,
    steps: Vec<Value>,
    #[serde(skip_deserializing, skip_serializing_if = "Vec::is_empty")]
    counts: Vec<Counts>,
}

#[derive(Serialize)]
struct Counts {
    id: String,
    total: usize,
    enabled: usize,
    issues: usize,
}

// Only the editor, the launcher and an explicit backup need actual step bodies.
// Diagnose broken references without loading scripts into the workspaces list.
fn counts(conn: &Connection) -> Result<Vec<Counts>, String> {
    let mut stmt = conn.prepare(
        "SELECT owner, count(*), sum(json_extract(body,'$.enabled') IS 1),
         sum(CASE WHEN json_extract(body,'$.enabled') IS 1 AND (
           (COALESCE(json_extract(body,'$.itemId'),'') <> '' AND
            NOT EXISTS(SELECT 1 FROM items i WHERE i.id=json_extract(s.body,'$.itemId')))
           OR EXISTS(SELECT 1 FROM json_each(s.body,'$.dependsOn') dep
             LEFT JOIN workspace_steps d ON d.id=dep.value AND d.owner=s.owner
             WHERE dep.value IS NOT NULL AND (d.id IS NULL OR json_extract(d.body,'$.enabled') IS NOT 1
                OR json_extract(d.body,'$.order') >= json_extract(s.body,'$.order')))
         ) THEN 1 ELSE 0 END) FROM workspace_steps s GROUP BY owner"
    ).map_err(|e| e.to_string())?;
    let result = stmt
        .query_map([], |r| {
            Ok(Counts {
                id: r.get(0)?,
                total: r.get(1)?,
                enabled: r.get(2)?,
                issues: r.get(3)?,
            })
        })
        .map_err(|e| e.to_string())?;
    result
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())
}

pub(crate) fn version(conn: &Connection) -> Result<i64, String> {
    conn.query_row(
        "SELECT revision FROM workspace_version WHERE id=1",
        [],
        |r| r.get(0),
    )
    .map_err(|e| e.to_string())
}

fn query(conn: &Connection, sql: &str, id: Option<&str>) -> Result<Vec<Value>, String> {
    let mut stmt = conn.prepare(sql).map_err(|e| e.to_string())?;
    let mut rows = stmt
        .query(rusqlite::params_from_iter(id))
        .map_err(|e| e.to_string())?;
    let mut result = Vec::new();
    while let Some(row) = rows.next().map_err(|e| e.to_string())? {
        let text: String = row.get(0).map_err(|e| e.to_string())?;
        result.push(serde_json::from_str(&text).map_err(|e| format!("工作区数据无法解析，{e}"))?);
    }
    Ok(result)
}

fn snapshot(conn: &Connection, id: Option<&str>, summary: bool) -> Result<Document, String> {
    let revision = version(conn)?;
    let workspaces = query(
        conn,
        if id.is_some() {
            "SELECT body FROM workspace_definitions WHERE id=?1"
        } else {
            "SELECT body FROM workspace_definitions ORDER BY ordinal"
        },
        id,
    )?;
    let steps = if summary {
        vec![]
    } else {
        query(
            conn,
            if id.is_some() {
                "SELECT body FROM workspace_steps WHERE owner=?1 ORDER BY ordinal"
            } else {
                "SELECT body FROM workspace_steps ORDER BY ordinal"
            },
            id,
        )?
    };
    Ok(Document {
        revision,
        workspaces,
        steps,
        counts: Vec::new(),
    })
}

fn check(window: &WebviewWindow) -> Result<(), String> {
    match window.label() {
        "main" | "settings" | "plugins" | "themes" | "about" => Ok(()),
        _ => Err("当前窗口无权管理工作区".into()),
    }
}

pub fn notify(app: &AppHandle, definitions: bool) {
    let _ = app.emit("orbit://workspaces-changed", definitions);
    if definitions {
        displays::notify(app, "orbit://layer-refresh", "");
    }
}

#[tauri::command]
pub async fn read_workspace_store(
    window: WebviewWindow,
    id: Option<String>,
    summary: bool,
    overview: Option<bool>,
) -> Result<Document, String> {
    check(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut conn = open_db()?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        let mut data = snapshot(&tx, id.as_deref(), summary)?;
        if overview == Some(true) && summary && id.is_none() {
            data.counts = counts(&tx)?;
        }
        Ok(data)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn field<'a>(row: &'a Value, key: &str) -> Result<&'a str, String> {
    row.get(key)
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty() && !s.contains('\0'))
        .ok_or_else(|| format!("工作区字段 {key} 缺失或无效"))
}

fn validate(data: &Document) -> Result<(), String> {
    let mut ids = HashSet::new();
    for ws in &data.workspaces {
        let id = field(ws, "id")?;
        field(ws, "name")?;
        if !ids.insert(id) {
            return Err("工作区 ID 重复，未写入".into());
        }
    }
    let mut steps = HashSet::new();
    for step in &data.steps {
        if !ids.contains(field(step, "workspaceId")?) {
            return Err("启动步骤缺少所属工作区，未写入".into());
        }
        if !steps.insert(field(step, "id")?) {
            return Err("启动步骤 ID 重复，未写入".into());
        }
    }
    Ok(())
}

fn append(conn: &Connection, data: &Document) -> Result<(), String> {
    for (table, rows) in [
        ("workspace_definitions", &data.workspaces),
        ("workspace_steps", &data.steps),
    ] {
        let offset: i64 = conn
            .query_row(
                &format!("SELECT COALESCE(MAX(ordinal)+1,0) FROM {table}"),
                [],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        let mut statement=conn.prepare(if table=="workspace_definitions" {
            "INSERT INTO workspace_definitions(id,ordinal,body) VALUES(?1,?2,?3)"
        } else {
            "INSERT INTO workspace_steps(id,ordinal,body,owner) VALUES(?1,?2,?3,json_extract(?3,'$.workspaceId'))"
        }).map_err(|e|e.to_string())?;
        for (index, row) in rows.iter().enumerate() {
            statement
                .execute(params![
                    field(row, "id")?,
                    offset + index as i64,
                    row.to_string()
                ])
                .map_err(|e| e.to_string())?;
        }
    }
    conn.execute(
        "UPDATE workspace_version SET revision=revision+1 WHERE id=1",
        [],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

fn initialize(data: Document) -> Result<bool, String> {
    let mut conn = open_db()?;
    let tx = conn
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|e| e.to_string())?;
    if version(&tx)? != 0 {
        return Ok(false);
    }
    if data.revision != 0 {
        return Err("工作区迁移版本不匹配".into());
    }
    validate(&data)?;
    append(&tx, &data)?;
    let saved = snapshot(&tx, None, false)?;
    if saved.workspaces != data.workspaces || saved.steps != data.steps {
        return Err("工作区迁移核对失败，已保留原配置".into());
    }
    // Keep stale references editable. A broken query, unlike a missing user
    // resource, must prevent the migration marker from being committed.
    counts(&tx)?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(true)
}

#[tauri::command]
pub async fn initialize_workspace_store(
    window: WebviewWindow,
    app: AppHandle,
    data: Document,
) -> Result<(), String> {
    check(&window)?;
    if tauri::async_runtime::spawn_blocking(move || initialize(data))
        .await
        .map_err(|e| e.to_string())??
    {
        notify(&app, true);
    }
    Ok(())
}

#[cfg(desktop)]
fn commit_hotkey(
    app: &AppHandle,
    tx: rusqlite::Transaction<'_>,
    key: &str,
    old: &str,
    wanted: &str,
) -> Result<(), String> {
    use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};
    let parse = |value: &str| crate::normalize_hotkey(value).parse::<Shortcut>();
    let old_key = parse(old).ok();
    let new_key = if wanted.is_empty() {
        None
    } else {
        Some(parse(wanted).map_err(|e| format!("快捷键格式无效，{e}"))?)
    };
    let other = {
        let mut stmt=tx.prepare("SELECT value FROM settings WHERE key!=?1 AND (key='global_hotkey' OR key GLOB 'hotkey_*:*')").map_err(|e|e.to_string())?;
        let rows = stmt
            .query_map([key], |r| r.get::<_, String>(0))
            .map_err(|e| e.to_string())?;
        rows.filter_map(|r| parse(&r.ok()?).ok())
            .collect::<Vec<_>>()
    };
    let shortcuts = app.global_shortcut();
    if new_key.as_ref().is_some_and(|k| other.contains(k)) {
        return Err("快捷键已分配给其他功能，请重新录制".into());
    }
    // Register first so a conflict with another app leaves the existing shortcut intact.
    let register = new_key.filter(|k| Some(*k) != old_key || !shortcuts.is_registered(*k));
    let release = old_key
        .filter(|k| Some(*k) != new_key && !other.contains(k) && shortcuts.is_registered(*k));
    if let Some(k) = register {
        shortcuts
            .register(k)
            .map_err(|e| format!("无法注册快捷键 {wanted}，请换一组快捷键。{e}"))?;
    }
    if let Some(k) = release {
        if let Err(err) = shortcuts.unregister(k) {
            if let Some(new) = register {
                let _ = shortcuts.unregister(new);
            }
            return Err(format!("无法释放旧快捷键，{err}"));
        }
    }
    if let Err(err) = tx.commit() {
        if let Some(new) = register {
            let _ = shortcuts.unregister(new);
        }
        if let Some(previous) = release {
            let _ = shortcuts.register(previous);
        }
        return Err(err.to_string());
    }
    Ok(())
}

#[derive(Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Edit {
    Create,
    Update,
    Delete,
}

fn commit(app: &AppHandle, id: &str, action: Edit, mut data: Document) -> Result<(), String> {
    let mut conn = open_db()?;
    let tx = conn
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|e| e.to_string())?;
    if data.revision == 0 || version(&tx)? != data.revision {
        return Err("工作区已更新，保留了你的草稿。请重新打开工作区再保存".into());
    }
    validate(&data)?;
    let previous = snapshot(&tx, Some(id), true)?.workspaces.pop();
    if (action == Edit::Create) != previous.is_none() {
        return Err("工作区已存在或已被移除，请刷新后重试".into());
    }
    if action == Edit::Delete {
        if !data.workspaces.is_empty() || !data.steps.is_empty() {
            return Err("删除请求中包含意外的工作区内容".into());
        }
    } else {
        if data.workspaces.len() != 1 || field(&data.workspaces[0], "id")? != id {
            return Err("工作区 ID 不匹配".into());
        }
        let ws = &mut data.workspaces[0];
        if let Some(existing) = previous.as_ref() {
            for key in ["launchCount", "lastLaunchedAt"] {
                if let Some(value) = existing.get(key) {
                    ws[key] = value.clone();
                }
            }
        }
    }
    let key = format!("hotkey_workspace:{id}");
    let old = crate::setting(&tx, &key, "")?;
    let wanted = data
        .workspaces
        .first()
        .filter(|ws| ws["enabled"] == true)
        .and_then(|ws| ws["hotkey"].as_str())
        .unwrap_or_default()
        .trim();
    if wanted.is_empty() {
        tx.execute("DELETE FROM settings WHERE key=?1", [&key])
            .map_err(|e| e.to_string())?;
    } else {
        crate::set_setting_value(&tx, &key, wanted)?;
    }
    // Keep other definitions, their step bodies and the order of the list untouched.
    let ordinal = if previous.is_some() {
        let ordinal: i64 = tx
            .query_row(
                "SELECT ordinal FROM workspace_definitions WHERE id=?1",
                [id],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM workspace_steps WHERE owner=?1", [id])
            .map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM workspace_definitions WHERE id=?1", [id])
            .map_err(|e| e.to_string())?;
        Some(ordinal)
    } else {
        None
    };
    append(&tx, &data)?;
    if let Some(index) = ordinal.filter(|_| action == Edit::Update) {
        tx.execute(
            "UPDATE workspace_definitions SET ordinal=?2 WHERE id=?1",
            params![id, index],
        )
        .map_err(|e| e.to_string())?;
    }
    #[cfg(desktop)]
    return commit_hotkey(app, tx, &key, &old, wanted);
    #[cfg(not(desktop))]
    tx.commit().map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn commit_workspace(
    window: WebviewWindow,
    app: AppHandle,
    id: String,
    action: Edit,
    data: Document,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("请在主窗口中编辑工作区".into());
    }
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || commit(&handle, &id, action, data))
        .await
        .map_err(|e| e.to_string())??;
    notify(&app, true);
    Ok(())
}

#[tauri::command]
pub fn record_workspace_launch(
    window: WebviewWindow,
    app: AppHandle,
    id: String,
    at: String,
) -> Result<(), String> {
    if window.label() != "main" || at.len() > 64 {
        return Err("无效的启动记录".into());
    }
    let changed=open_db()?.execute("UPDATE workspace_definitions SET body=json_set(body,
        '$.launchCount', COALESCE(json_extract(body,'$.launchCount'),0)+1,'$.lastLaunchedAt',?2) WHERE id=?1",
        params![id,at]).map_err(|e| e.to_string())?;
    if changed != 0 {
        notify(&app, false);
    }
    Ok(())
}

#[derive(Serialize)]
pub struct Link {
    id: String,
    name: String,
}

pub fn links(conn: &Connection) -> Result<Vec<Link>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id,json_extract(body,'$.name') FROM workspace_definitions
        WHERE json_extract(body,'$.enabled')=1 ORDER BY ordinal LIMIT 4",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok(Link {
                id: r.get(0)?,
                name: r.get(1)?,
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Restored {
    pub workspaces_imported: usize,
    workspaces_skipped: usize,
    missing: usize,
}

// Called inside the catalog transaction, after all resource IDs have been resolved.
pub fn restore(
    conn: &Connection,
    raw: Value,
    items: &HashMap<String, String>,
) -> Result<Restored, String> {
    if version(conn)? == 0 {
        return Err("请先完成本机工作区迁移".into());
    }
    let mut data: Document =
        serde_json::from_value(raw).map_err(|e| format!("工作区备份格式无效，{e}"))?;
    validate(&data)?;
    let count = data.workspaces.len();
    let mut added = HashSet::new();
    for ws in &mut data.workspaces {
        let id = field(ws, "id")?;
        let exists: bool = conn
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM workspace_definitions WHERE id=?1)",
                [id],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        if exists {
            continue;
        }
        added.insert(id.to_owned());
        ws["enabled"] = Value::Bool(false);
        ws["launchCount"] = 0.into();
        if let Some(fields) = ws.as_object_mut() {
            fields.remove("hotkey");
            fields.remove("lastLaunchedAt");
        }
    }
    data.workspaces
        .retain(|ws| ws["id"].as_str().is_some_and(|id| added.contains(id)));
    data.steps.retain(|step| {
        step["workspaceId"]
            .as_str()
            .is_some_and(|id| added.contains(id))
    });
    let mut ids = HashMap::new();
    for step in &data.steps {
        let id = field(step, "id")?;
        let actual: String = conn
            .query_row(
                "SELECT CASE WHEN EXISTS(SELECT 1 FROM workspace_steps WHERE id=?1)
            THEN 'step_' || lower(hex(randomblob(16))) ELSE ?1 END",
                [id],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        ids.insert(
            id.to_owned(),
            (actual, field(step, "workspaceId")?.to_owned()),
        );
    }
    let mut missing = 0;
    for step in &mut data.steps {
        let (new_id, owner) = &ids[field(step, "id")?];
        step["id"] = new_id.clone().into();
        if let Some(deps) = step.get_mut("dependsOn").and_then(Value::as_array_mut) {
            for dep in deps {
                let Some((id, linked)) = dep.as_str().and_then(|key| ids.get(key)) else {
                    return Err("备份中的依赖步骤不存在".into());
                };
                if linked != owner {
                    return Err("备份中存在跨工作区依赖".into());
                }
                *dep = id.clone().into();
            }
        }
        let mut disabled = matches!(step["type"].as_str(), Some("script" | "action_chain"))
            || !step["scriptConfig"].is_null();
        if let Some(reference) = step["itemId"].as_str() {
            if let Some(id) = items.get(reference) {
                step["itemId"] = id.clone().into();
                disabled |= conn
                    .query_row(
                        "SELECT kind IN ('script','action_chain') FROM items WHERE id=?1",
                        [id],
                        |r| r.get::<_, bool>(0),
                    )
                    .map_err(|e| e.to_string())?;
            } else {
                if let Some(fields) = step.as_object_mut() {
                    fields.remove("itemId");
                }
                disabled = true;
                missing += 1;
            }
        }
        if disabled {
            step["enabled"] = Value::Bool(false);
        }
    }
    if !added.is_empty() {
        append(conn, &data)?;
    }
    Ok(Restored {
        workspaces_imported: added.len(),
        workspaces_skipped: count - added.len(),
        missing,
    })
}
