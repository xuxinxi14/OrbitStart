use super::{obsidian_task_from_row, open_db, ObsidianTask};
use rusqlite::params;
use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Request {
    query: String,
    vault_id: Option<String>,
    today: String,
    filter: Filter,
    page: Option<u32>,
}

#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
enum Filter {
    Open,
    Done,
    Today,
    Late,
    All,
}

#[derive(Serialize, Default)]
struct Counts {
    open: usize,
    done: usize,
    today: usize,
    late: usize,
    all: usize,
}

#[derive(Serialize)]
pub struct Page {
    counts: Counts,
    tasks: Vec<ObsidianTask>,
    page: usize,
    pages: usize,
}

const SIZE: usize = 40;
const FROM: &str = "
    FROM obsidian_tasks t
    JOIN obsidian_vaults v ON v.id=t.vault_id
    JOIN obsidian_notes n ON n.id=t.note_id
    WHERE (?1 IS NULL OR t.vault_id=?1)
    AND (?2='' OR instr(lower(t.text || ' ' || n.title || ' ' || t.relative_path ||
        ' ' || v.name || ' ' || t.tags_json),lower(?2)) > 0)";

fn read(request: Request) -> Result<Page, String> {
    let mut conn = open_db()?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let q = request.query.trim();
    let counts = tx
        .query_row(
            &format!(
                "SELECT COUNT(*), COUNT(*) FILTER (WHERE t.completed=0),
             COUNT(*) FILTER (WHERE t.completed=0 AND t.due_date=?3),
             COUNT(*) FILTER (WHERE t.completed=0 AND t.due_date<>'' AND t.due_date<?3) {FROM}"
            ),
            params![request.vault_id, q, request.today],
            |row| {
                let all = row.get(0)?;
                let open = row.get(1)?;
                Ok(Counts {
                    open,
                    all,
                    done: all - open,
                    today: row.get(2)?,
                    late: row.get(3)?,
                })
            },
        )
        .map_err(|e| e.to_string())?;
    let (total, predicate) = match request.filter {
        Filter::Open => (counts.open, "t.completed=0"),
        Filter::Done => (counts.done, "t.completed=1"),
        Filter::Today => (counts.today, "t.completed=0 AND t.due_date=?3"),
        Filter::Late => (
            counts.late,
            "t.completed=0 AND t.due_date<>'' AND t.due_date<?3",
        ),
        Filter::All => (counts.all, "1"),
    };
    let pages = total.div_ceil(SIZE);
    let page = (request.page.unwrap_or(0) as usize).min(pages.saturating_sub(1));
    let mut tasks = Vec::new();
    if request.page.is_some() && total > 0 {
        let sql = format!(
            "SELECT t.id, t.vault_id, v.name, t.note_id, n.title, t.file_path,
            t.relative_path, t.line_number, t.raw_text, t.text, t.completed, t.tags_json,
            t.due_date, t.priority, t.completed_at, t.modified_at
            {FROM} AND {predicate}
            ORDER BY t.completed, (t.due_date IS NULL OR t.due_date=''), t.due_date,
            CASE t.priority WHEN 'high' THEN 0 WHEN 'medium' THEN 1 WHEN 'low' THEN 2 ELSE 3 END,
            t.modified_at DESC, t.id LIMIT ?4 OFFSET ?5"
        );
        let mut stmt = tx.prepare(&sql).map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(
                params![request.vault_id, q, request.today, SIZE, page * SIZE],
                obsidian_task_from_row,
            )
            .map_err(|e| e.to_string())?;
        for row in rows {
            tasks.push(row.map_err(|e| e.to_string())?);
        }
    }
    Ok(Page {
        counts,
        tasks,
        page,
        pages,
    })
}

#[tauri::command]
pub async fn obsidian_task_page(request: Request) -> Result<Page, String> {
    tauri::async_runtime::spawn_blocking(move || read(request))
        .await
        .map_err(|e| e.to_string())?
}
