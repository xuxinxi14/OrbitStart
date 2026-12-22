//! Append catalog links without round-tripping existing steps (including scripts).
use crate::{catalog_batch, open_db, workspace_store};
use rusqlite::{params, Connection, TransactionBehavior};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::HashSet;
use tauri::{Manager, WebviewWindow};

#[derive(Serialize)]
struct Destination {
    id: String,
    name: String,
    enabled: bool,
    duplicates: usize,
}
#[derive(Serialize)]
pub struct Preview {
    revision: i64,
    workspaces: Vec<Destination>,
}

fn preview(ids: Vec<String>) -> Result<Preview, String> {
    let mut conn = open_db()?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let revision = workspace_store::version(&tx)?;
    catalog_batch::select(&tx, &ids)?;
    let mut stmt = tx.prepare(
        "WITH existing AS (
          SELECT owner, count(DISTINCT json_extract(body,'$.itemId')) AS n FROM workspace_steps
          WHERE json_extract(body,'$.itemId') IN (SELECT id FROM selected_resources)
          GROUP BY owner)
         SELECT w.id, json_extract(w.body,'$.name'), json_extract(w.body,'$.enabled') IS 1, coalesce(e.n,0)
         FROM workspace_definitions w LEFT JOIN existing e ON e.owner=w.id ORDER BY w.ordinal"
    ).map_err(|e|e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok(Destination {
                id: r.get(0)?,
                name: r.get(1)?,
                enabled: r.get(2)?,
                duplicates: r.get(3)?,
            })
        })
        .map_err(|e| e.to_string())?;
    Ok(Preview {
        revision,
        workspaces: rows.collect::<Result<_, _>>().map_err(|e| e.to_string())?,
    })
}

#[tauri::command]
pub async fn workspace_selection_preview(
    window: WebviewWindow,
    ids: Vec<String>,
) -> Result<Preview, String> {
    if window.label() != "main" {
        return Err("请在主窗口中选择工作区".into());
    }
    tauri::async_runtime::spawn_blocking(move || preview(ids))
        .await
        .map_err(|e| e.to_string())?
}

#[derive(Deserialize)]
pub struct Request {
    revision: i64,
    ids: Vec<String>,
    owners: Vec<String>,
    create: Option<String>,
    at: String,
}

#[derive(Serialize)]
pub struct Added {
    count: usize,
    changed: Vec<String>,
}

fn random_id(conn: &Connection) -> Result<String, String> {
    conn.query_row("SELECT lower(hex(randomblob(16)))", [], |r| r.get(0))
        .map_err(|e| e.to_string())
}

fn append(mut input: Request) -> Result<Added, String> {
    if input.at.is_empty()
        || input.at.len() > 64
        || input.create.is_some() != input.owners.is_empty()
        || input.owners.iter().collect::<HashSet<_>>().len() != input.owners.len()
    {
        return Err("请选择一个或多个工作区，或新建一个工作区".into());
    }
    let mut conn = open_db()?;
    let tx = conn
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|e| e.to_string())?;
    if input.revision == 0 || input.revision != workspace_store::version(&tx)? {
        return Err("工作区已变化，请刷新后重新选择".into());
    }
    catalog_batch::select(&tx, &input.ids)?;
    if let Some(title) = input.create {
        let title = title.trim();
        if title.is_empty() || title.chars().count() > 120 {
            return Err("请输入 1 至 120 个字的工作区名称".into());
        }
        let id = format!("ws_{}", random_id(&tx)?);
        let body = json!({
            "id":id, "name":title, "description":format!("由 {} 个资源创建",input.ids.len()),
            "enabled":true, "icon":"Briefcase", "color":"#27d7c6", "createdAt":input.at,
            "updatedAt":input.at, "launchCount":0
        });
        tx.execute(
            "INSERT INTO workspace_definitions(id,ordinal,body) VALUES
            (?1,(SELECT coalesce(max(ordinal)+1,0) FROM workspace_definitions),?2)",
            params![id, body.to_string()],
        )
        .map_err(|e| e.to_string())?;
        input.owners.push(id);
    }
    let mut result = Added {
        count: 0,
        changed: Vec::new(),
    };
    for owner in input.owners {
        let exists = tx
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM workspace_definitions WHERE id=?1)",
                [&owner],
                |r| r.get::<_, bool>(0),
            )
            .map_err(|e| e.to_string())?;
        if !exists {
            return Err("目标工作区不存在，已取消整批添加".into());
        }
        // Keep stored order, dependencies, launch statistics, hotkeys and disabled steps intact.
        // Assign consecutive numbers only to the new links, after both existing order maxima.
        let (ordinal,offset):(i64,i64) = tx.query_row("SELECT coalesce(max(ordinal),-1),coalesce(max(CAST(json_extract(body,'$.order') AS INTEGER)),0)
            FROM workspace_steps WHERE owner=?1",[&owner],|r|Ok((r.get(0)?,r.get(1)?))).map_err(|e|e.to_string())?;
        if offset > i32::MAX as i64 - input.ids.len() as i64 {
            return Err("步骤顺序超出范围，请先整理工作区".into());
        }
        let prefix = format!("step_{}_", random_id(&tx)?);
        let count = tx.execute(
            "WITH selected AS (
                SELECT id, row_number() OVER (ORDER BY position) AS n FROM selected_resources
                WHERE id NOT IN (SELECT coalesce(json_extract(body,'$.itemId'),'') FROM workspace_steps WHERE owner=?1)
            )
            INSERT INTO workspace_steps(id,owner,ordinal,body)
            SELECT ?2 || s.n, ?1, ?5+s.n,
                json_object('id',?2 || s.n,'workspaceId',?1,'order',?3+s.n,'type','item','itemId',i.id,
                'title',i.title,'target',i.target,'arguments','','workingDirectory','','failurePolicy','continue',
                'enabled',json('true'),'delayMs',0,'createdAt',?4,'updatedAt',?4)
            FROM selected s JOIN items i ON i.id=s.id",
            params![owner,prefix,offset,input.at,ordinal]
        ).map_err(|e| e.to_string())?;
        if count > 0 {
            tx.execute(
                "UPDATE workspace_definitions SET body=json_set(body,'$.updatedAt',?2) WHERE id=?1",
                params![owner, input.at],
            )
            .map_err(|e| e.to_string())?;
            result.count += count;
            result.changed.push(owner);
        }
    }
    if result.count > 0 {
        tx.execute(
            "UPDATE workspace_version SET revision=revision+1 WHERE id=1",
            [],
        )
        .map_err(|e| e.to_string())?;
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(result)
}

#[tauri::command]
pub async fn append_workspace_selection(
    window: WebviewWindow,
    input: Request,
) -> Result<Added, String> {
    if window.label() != "main" {
        return Err("请在主窗口中添加资源".into());
    }
    let result = tauri::async_runtime::spawn_blocking(move || append(input))
        .await
        .map_err(|e| e.to_string())??;
    if result.count > 0 {
        workspace_store::notify(window.app_handle(), true);
    }
    Ok(result)
}
