use super::{
    file_modified_at, get_obsidian_note, get_obsidian_task, get_obsidian_vault,
    insert_obsidian_note, insert_obsidian_task, normalize_obsidian_note_relative_path,
    normalize_obsidian_vault_path, now_string, open_db, parse_obsidian_file,
    parse_obsidian_task_line, resolve_obsidian_note_path, ObsidianTask, ObsidianVaultConfig,
};
use rusqlite::{params, Connection, TransactionBehavior};
use std::fs::OpenOptions;
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::Path;
use tauri::Emitter;

fn checkbox_offset(content: &str, task: &ObsidianTask) -> Option<usize> {
    let mut fenced = false;
    let mut offset = 0;
    for (index, line) in content.lines().enumerate() {
        if line.trim_start().starts_with("```") || line.trim_start().starts_with("~~~") {
            fenced = !fenced;
        }
        if index as i64 + 1 == task.line_number {
            if fenced
                || line != task.raw_text
                || parse_obsidian_task_line(line)?.0 != task.completed
            {
                return None;
            }
            return Some(offset + line.find('[')? + 1);
        }
        offset += line.len();
        if content.as_bytes().get(offset) == Some(&b'\r') {
            offset += 1;
        }
        offset += 1;
    }
    None
}

fn reindex_note(
    conn: &Connection,
    vault: &ObsidianVaultConfig,
    root: &Path,
    file: &Path,
    task: &ObsidianTask,
) -> Result<(), String> {
    let (mut note, tasks) = parse_obsidian_file(vault, root, file, &now_string())?;
    if note.id != task.note_id {
        return Err("笔记位置已变更，请重新扫描笔记库".into());
    }
    note.favorite = get_obsidian_note(conn, &note.id)?.is_some_and(|old| old.favorite);
    conn.execute("DELETE FROM obsidian_tasks WHERE note_id=?1", [&note.id])
        .map_err(|e| e.to_string())?;
    insert_obsidian_note(conn, &note)?;
    for entry in tasks {
        insert_obsidian_task(conn, &entry)?;
    }
    conn.execute("UPDATE obsidian_vaults SET task_count=(SELECT COUNT(*) FROM obsidian_tasks WHERE vault_id=?1) WHERE id=?1", [&vault.id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

fn write_checkbox(
    id: &str,
    expected: bool,
    expected_line: &str,
    version: &str,
) -> Result<ObsidianTask, String> {
    let mut conn = open_db()?;
    let tx = conn
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|e| e.to_string())?;
    let task = get_obsidian_task(&tx, id)?.ok_or("任务已移动或删除，请在刷新后重试")?;
    if task.completed != expected || task.raw_text != expected_line || task.modified_at != version {
        return Err("待办列表已更新，本次未修改笔记，请重新确认".into());
    }
    let vault = get_obsidian_vault(&tx, &task.vault_id)?.ok_or("笔记库已移除")?;
    let root = normalize_obsidian_vault_path(&vault.path)?;
    let relative = normalize_obsidian_note_relative_path(&task.relative_path)?;
    let (path, canonical) = resolve_obsidian_note_path(&root, &relative)?;
    if canonical != relative || !canonical.to_lowercase().ends_with(".md") {
        return Err("笔记路径已更改，请重新扫描笔记库".into());
    }

    let mut options = OpenOptions::new();
    options.read(true).write(true);
    // Refuse competing writers and file replacements while checking the same open handle.
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        options.share_mode(1); // FILE_SHARE_READ
    }
    let mut file = options
        .open(&path)
        .map_err(|e| format!("无法写入笔记，请检查是否只读或正被占用。{e}"))?;
    let mut content = String::new();
    file.read_to_string(&mut content)
        .map_err(|e| e.to_string())?;
    let current = file_modified_at(&path);
    let offset = checkbox_offset(&content, &task);
    let Some(index) = offset.filter(|_| current == version) else {
        drop(file);
        drop(content);
        reindex_note(&tx, &vault, &root, &path, &task)?;
        tx.commit().map_err(|e| e.to_string())?;
        return Err("笔记在上次索引后有变化，已重新读取。本次未写入，请确认后重试".into());
    };

    // All supported checkbox states occupy one ASCII byte. Never reserialize the note.
    let replacement = if expected { " " } else { "x" };
    file.seek(SeekFrom::Start(index as u64))
        .and_then(|_| file.write_all(replacement.as_bytes()))
        .and_then(|_| file.sync_data())
        .map_err(|e| format!("写入笔记失败，请核对原文。{e}"))?;
    drop(file);
    let modified = file_modified_at(&path);
    let mut raw = task.raw_text.clone();
    let local = raw.find('[').ok_or("复选框格式有误")? + 1;
    raw.replace_range(local..local + 1, replacement);
    let db_error = |e: rusqlite::Error| format!("笔记已写入，索引更新失败，请重新扫描。{e}");
    tx.execute(
        "UPDATE obsidian_tasks SET completed=?2,completed_at=?3,raw_text=?4 WHERE id=?1",
        params![id, !expected, (!expected).then(now_string), raw],
    )
    .map_err(db_error)?;
    tx.execute(
        "UPDATE obsidian_tasks SET modified_at=?2 WHERE note_id=?1",
        params![task.note_id, modified],
    )
    .map_err(db_error)?;
    tx.execute(
        "UPDATE obsidian_notes SET modified_at=?2 WHERE id=?1",
        params![task.note_id, modified],
    )
    .map_err(db_error)?;
    let updated = get_obsidian_task(&tx, id)?.ok_or("未能读取更新后的任务")?;
    tx.commit().map_err(db_error)?;
    Ok(updated)
}

#[tauri::command]
pub async fn toggle_obsidian_task_completion(
    app: tauri::AppHandle,
    task_id: String,
    expected: bool,
    raw_text: String,
    modified_at: String,
) -> Result<ObsidianTask, String> {
    let result = tauri::async_runtime::spawn_blocking(move || {
        write_checkbox(&task_id, expected, &raw_text, &modified_at)
    })
    .await
    .map_err(|e| e.to_string())?;
    let _ = app.emit("orbit://obsidian-changed", ());
    result
}
