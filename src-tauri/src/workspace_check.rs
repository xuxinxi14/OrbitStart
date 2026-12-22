use super::{get_item, open_db, portable::is_network_path, resolve_item_target};
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Probe {
    item_id: Option<String>,
    path: String,
    kind: String,
}

#[derive(Serialize)]
pub struct Finding {
    path: String,
    problem: Option<String>,
    skipped: bool,
}

fn inspect(path: &str, kind: &str, network: bool) -> Finding {
    if super::is_shell_app_target(path) {
        #[cfg(windows)]
        let exists = super::windows_apps::shell_app_exists(path);
        #[cfg(not(windows))]
        let exists = false;
        return Finding {
            path: path.into(),
            problem: if exists {
                None
            } else {
                Some("未找到对应的已安装 Windows 应用".into())
            },
            skipped: false,
        };
    }
    let target = Path::new(path);
    let skip = |message: &str| Finding {
        path: path.into(),
        problem: Some(message.into()),
        skipped: true,
    };
    if !network && is_network_path(target) {
        return skip("未检查共享路径");
    }
    if !target.is_absolute() {
        return skip("启动时由系统解析，未检查相对路径或命令名");
    }
    let problem = match std::fs::metadata(target) {
        Ok(meta) if kind == "folder" && !meta.is_dir() => Some("需要一个文件夹"),
        Ok(meta) if kind == "file" && !meta.is_file() => Some("需要一个文件"),
        Ok(_) => None,
        Err(e) => Some(match e.kind() {
            std::io::ErrorKind::NotFound => "路径不存在",
            std::io::ErrorKind::PermissionDenied => "没有访问权限",
            _ if is_network_path(target) => "共享位置不可访问",
            _ => "无法读取此路径",
        }),
    };
    Finding {
        path: path.into(),
        problem: problem.map(str::to_owned),
        skipped: false,
    }
}

#[tauri::command]
pub async fn workspace_check_paths(
    window: tauri::WebviewWindow,
    probes: Vec<Probe>,
    network: bool,
) -> Result<Vec<Finding>, String> {
    if window.label() != "main" {
        return Err("请在主窗口检查工作区".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let conn = open_db()?;
        let mut result = Vec::with_capacity(probes.len());
        for probe in probes {
            let target = if let Some(id) = probe.item_id {
                get_item(&conn, &id)?
                    .ok_or_else(|| "找不到关联资源".to_owned())
                    .and_then(|item| resolve_item_target(&item))
            } else {
                Ok(probe.path)
            };
            result.push(match target {
                Ok(value) => inspect(&value, &probe.kind, network),
                Err(error) => Finding {
                    path: String::new(),
                    problem: Some(error),
                    skipped: false,
                },
            });
        }
        Ok(result)
    })
    .await
    .map_err(|e| e.to_string())?
}
