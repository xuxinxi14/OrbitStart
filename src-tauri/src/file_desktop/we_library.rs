use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Serialize;
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{Read, Write};
use std::net::TcpListener;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const MAX_PREVIEW_BYTES: u64 = 1536 * 1024; // 1.5 MiB

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SteamLibraryInfo {
    pub path: String,
    pub online: bool,
    pub has_wallpaper_engine: bool,
    pub we_dir: Option<String>,
    pub workshop_dir: Option<String>,
    pub workshop_count: usize,
    pub acf_installed_count: Option<usize>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SteamDiscovery {
    pub steam_root: Option<String>,
    pub running_we_pid: Option<u32>,
    pub running_we_exe: Option<String>,
    pub we_dir: Option<String>,
    pub libraries: Vec<SteamLibraryInfo>,
    pub local_installed_manifest_count: usize,
    pub note: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WeWallpaperItem {
    pub id: String,
    pub workshop_id: Option<String>,
    pub source: String,
    pub title: String,
    pub kind: String,
    pub entry_file: String,
    pub project_json: String,
    pub folder: String,
    pub preview_data_url: Option<String>,
    pub tags: Vec<String>,
    pub supports_audio: bool,
    pub approx_size_bytes: u64,
    pub blocked_by_default: bool,
    pub needs_interaction_test: bool,
    pub workshop_url: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalLibrarySnapshot {
    pub discovery: SteamDiscovery,
    pub items: Vec<WeWallpaperItem>,
    pub counts_by_kind: HashMap<String, usize>,
    pub manifest_note: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GetWallpaperProbe {
    pub cli_command: String,
    pub cli_exit_code: Option<i32>,
    pub cli_stdout: String,
    pub cli_stderr: String,
    pub config_selected: Vec<String>,
    pub note: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingWorkshopItem {
    pub workshop_id: String,
    pub status: String,
    pub workshop_url: String,
    pub steam_uri: String,
    pub project_json: Option<String>,
    pub note: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SteamAuthState {
    pub connected: bool,
    pub steam_id: Option<String>,
    pub status_text: String,
    pub subscription_boundary: String,
    pub download_boundary: String,
}

impl Default for SteamAuthState {
    fn default() -> Self {
        Self {
            connected: false,
            steam_id: None,
            status_text: "未连接 Steam OpenID（本机已下载壁纸可直接扫描使用）".to_string(),
            subscription_boundary:
                "Steam OpenID 仅验证身份，不自动提供私有订阅列表；本机库计数来自 appworkshop_431960.acf，不冒充当前账号订阅".to_string(),
            download_boundary:
                "应用内直连下载创意工坊内容需单独授权途径验证；当前通过打开 Steam 创意工坊页面由 Steam 客户端下载后自动接续".to_string(),
        }
    }
}

pub fn detect_running_we_exe() -> Option<(u32, String)> {
    use windows::core::PWSTR;
    use windows::Win32::{
        Foundation::CloseHandle,
        System::Threading::{
            OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
            PROCESS_QUERY_LIMITED_INFORMATION,
        },
    };
    crate::windows_process::find(|name, pid| {
        if !name.eq_ignore_ascii_case("wallpaper32.exe")
            && !name.eq_ignore_ascii_case("wallpaper64.exe")
        {
            return None;
        }
        let mut buffer = vec![0u16; 32768];
        let mut size = buffer.len() as u32;
        unsafe {
            let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
            let result = QueryFullProcessImageNameW(
                process,
                PROCESS_NAME_WIN32,
                PWSTR(buffer.as_mut_ptr()),
                &mut size,
            );
            let _ = CloseHandle(process);
            result.ok()?;
        }
        let value = String::from_utf16(&buffer[..size as usize]).ok()?;
        let exe = Path::new(&value);
        if !exe.file_name()?.eq_ignore_ascii_case(name)
            || !exe
                .parent()?
                .file_name()?
                .eq_ignore_ascii_case("wallpaper_engine")
        {
            return None;
        }
        Some((pid, value))
    })
    .ok()
    .flatten()
}

fn query_reg_value(key: &str, value_name: &str) -> Option<String> {
    let out = Command::new("reg.exe")
        .args(["query", key, "/v", value_name])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout);
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed
            .to_ascii_lowercase()
            .starts_with(&value_name.to_ascii_lowercase())
        {
            let parts: Vec<&str> = trimmed.split_whitespace().collect();
            if parts.len() >= 3 {
                let idx = line.find(parts[1])? + parts[1].len();
                let val = line[idx..].trim().replace('/', r"\");
                if !val.is_empty() {
                    return Some(val);
                }
            }
        }
    }
    None
}

fn detect_steam_root() -> Option<String> {
    for (key, val) in [
        (r"HKCU\Software\Valve\Steam", "SteamPath"),
        (r"HKLM\SOFTWARE\WOW6432Node\Valve\Steam", "InstallPath"),
        (r"HKLM\SOFTWARE\Valve\Steam", "InstallPath"),
    ] {
        if let Some(path) = query_reg_value(key, val) {
            if Path::new(&path).is_dir() {
                return Some(path);
            }
        }
    }
    for fallback in [r"C:\Program Files (x86)\Steam", r"C:\Program Files\Steam"] {
        if Path::new(fallback).is_dir() {
            return Some(fallback.to_string());
        }
    }
    None
}

pub fn parse_vdf_library_paths(content: &str) -> Vec<String> {
    let mut paths = Vec::new();
    let mut seen = HashSet::new();
    for line in content.lines() {
        let trimmed = line.trim();
        let mut tokens = Vec::new();
        let mut chars = trimmed.chars().peekable();
        while let Some(ch) = chars.next() {
            if ch == '"' {
                let mut tok = String::new();
                while let Some(c) = chars.next() {
                    if c == '\\' {
                        if let Some(next) = chars.next() {
                            tok.push(next);
                        }
                    } else if c == '"' {
                        break;
                    } else {
                        tok.push(c);
                    }
                }
                tokens.push(tok);
            }
        }
        if tokens.len() >= 2 && tokens[0].eq_ignore_ascii_case("path") {
            let normalized = tokens[1].replace('/', r"\");
            let key = normalized.to_ascii_lowercase();
            if !normalized.is_empty() && seen.insert(key) {
                paths.push(normalized);
            }
        }
    }
    paths
}

fn count_acf_installed_items(acf_path: &Path) -> Option<usize> {
    let content = fs::read_to_string(acf_path).ok()?;
    let mut in_installed = false;
    let mut depth = 0i32;
    let mut count = 0usize;
    for line in content.lines() {
        let trimmed = line.trim();
        if !in_installed {
            if trimmed.eq_ignore_ascii_case("\"WorkshopItemsInstalled\"") {
                in_installed = true;
            }
            continue;
        }
        if trimmed == "{" {
            depth += 1;
            continue;
        }
        if trimmed == "}" {
            depth -= 1;
            if depth <= 0 {
                break;
            }
            continue;
        }
        if depth == 1 && trimmed.starts_with('"') && trimmed.ends_with('"') {
            let id = &trimmed[1..trimmed.len() - 1];
            if !id.is_empty() && id.bytes().all(|b| b.is_ascii_digit()) {
                count += 1;
            }
        }
    }
    Some(count)
}

fn path_online(path: &Path) -> bool {
    fs::metadata(path).map(|m| m.is_dir()).unwrap_or(false)
}

pub fn discover_steam_libraries(extra_dirs: &[String]) -> SteamDiscovery {
    let running = detect_running_we_exe();
    let (running_we_pid, running_we_exe) = match running {
        Some((pid, exe)) => (Some(pid), Some(exe)),
        None => (None, None),
    };
    let steam_root = detect_steam_root();
    let mut lib_paths = Vec::new();
    let mut seen = HashSet::new();

    if let Some(ref root) = steam_root {
        let vdf_path = Path::new(root).join("steamapps").join("libraryfolders.vdf");
        if let Ok(content) = fs::read_to_string(&vdf_path) {
            for p in parse_vdf_library_paths(&content) {
                if seen.insert(p.to_ascii_lowercase()) {
                    lib_paths.push(p);
                }
            }
        }
        if seen.insert(root.to_ascii_lowercase()) {
            lib_paths.push(root.clone());
        }
    }
    for extra in extra_dirs {
        let trimmed = extra.trim();
        if !trimmed.is_empty() && seen.insert(trimmed.to_ascii_lowercase()) {
            lib_paths.push(trimmed.to_string());
        }
    }

    let mut libraries = Vec::new();
    let mut we_dir: Option<String> = running_we_exe
        .as_deref()
        .and_then(|e| Path::new(e).parent())
        .map(|p| p.to_string_lossy().to_string());
    let mut total_manifest = 0usize;

    for lib in lib_paths {
        let lib_path = Path::new(&lib);
        let online = path_online(lib_path);
        if !online {
            libraries.push(SteamLibraryInfo {
                path: lib,
                online: false,
                has_wallpaper_engine: false,
                we_dir: None,
                workshop_dir: None,
                workshop_count: 0,
                acf_installed_count: None,
            });
            continue;
        }
        let candidate_we = lib_path
            .join("steamapps")
            .join("common")
            .join("wallpaper_engine");
        let has_we = path_online(&candidate_we);
        if has_we && we_dir.is_none() {
            we_dir = Some(candidate_we.to_string_lossy().to_string());
        }
        let candidate_ws = lib_path
            .join("steamapps")
            .join("workshop")
            .join("content")
            .join("431960");
        let ws_online = path_online(&candidate_ws);
        let ws_count = if ws_online {
            fs::read_dir(&candidate_ws)
                .ok()
                .map(|rd| {
                    rd.filter_map(|e| e.ok())
                        .filter(|e| e.path().is_dir())
                        .count()
                })
                .unwrap_or(0)
        } else {
            0
        };
        let acf_path = lib_path
            .join("steamapps")
            .join("workshop")
            .join("appworkshop_431960.acf");
        let acf_count = count_acf_installed_items(&acf_path);
        if let Some(c) = acf_count {
            total_manifest += c;
        }

        libraries.push(SteamLibraryInfo {
            path: lib,
            online: true,
            has_wallpaper_engine: has_we,
            we_dir: has_we.then(|| candidate_we.to_string_lossy().to_string()),
            workshop_dir: ws_online.then(|| candidate_ws.to_string_lossy().to_string()),
            workshop_count: ws_count,
            acf_installed_count: acf_count,
        });
    }

    let note = if running_we_exe.is_some() {
        "已检测到运行中的 Wallpaper Engine 进程".to_string()
    } else if we_dir.is_some() {
        "已定位 Wallpaper Engine 安装目录，但当前未检测到运行中进程".to_string()
    } else {
        "未检测到 Wallpaper Engine 安装目录或运行进程".to_string()
    };

    SteamDiscovery {
        steam_root,
        running_we_pid,
        running_we_exe,
        we_dir,
        libraries,
        local_installed_manifest_count: total_manifest,
        note,
    }
}

fn preview_mime(path: &Path) -> Option<&'static str> {
    match path.extension()?.to_str()?.to_ascii_lowercase().as_str() {
        "jpg" | "jpeg" => Some("image/jpeg"),
        "png" => Some("image/png"),
        "gif" => Some("image/gif"),
        "webp" => Some("image/webp"),
        _ => None,
    }
}

fn load_bounded_preview(folder: &Path, preview_rel: &str) -> Option<String> {
    if preview_rel.trim().is_empty() {
        return None;
    }
    let path = folder.join(preview_rel);
    let meta = fs::metadata(&path).ok()?;
    if !meta.is_file() || meta.len() > MAX_PREVIEW_BYTES {
        return None;
    }
    let mime = preview_mime(&path)?;
    let bytes = fs::read(&path).ok()?;
    Some(format!("data:{mime};base64,{}", STANDARD.encode(bytes)))
}

fn shallow_folder_size(folder: &Path) -> u64 {
    fs::read_dir(folder)
        .ok()
        .map(|rd| {
            rd.filter_map(|e| e.ok())
                .filter_map(|e| e.metadata().ok())
                .filter(|m| m.is_file())
                .map(|m| m.len())
                .sum()
        })
        .unwrap_or(0)
}

pub fn parse_project_json(
    project_json_path: &Path,
    source: &str,
    load_preview: bool,
) -> Option<WeWallpaperItem> {
    let raw = fs::read_to_string(project_json_path).ok()?;
    let json: Value = serde_json::from_str(&raw).ok()?;
    let folder = project_json_path.parent()?;
    let folder_name = folder.file_name()?.to_string_lossy().to_string();

    let title = json
        .get("title")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(&folder_name)
        .to_string();
    let kind_raw = json
        .get("type")
        .and_then(|v| v.as_str())
        .unwrap_or("unknown")
        .to_ascii_lowercase();
    let kind = match kind_raw.as_str() {
        "scene" | "video" | "web" | "application" => kind_raw,
        _ => "unknown".to_string(),
    };
    let entry_file = json
        .get("file")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let preview_rel = json.get("preview").and_then(|v| v.as_str()).unwrap_or("");
    let workshop_id = json
        .get("workshopid")
        .and_then(|v| {
            v.as_str()
                .map(str::to_string)
                .or_else(|| v.as_u64().map(|n| n.to_string()))
        })
        .filter(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()))
        .or_else(|| {
            (source == "workshop_local" && folder_name.bytes().all(|b| b.is_ascii_digit()))
                .then(|| folder_name.clone())
        });
    let tags = json
        .get("tags")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|t| t.as_str().map(str::to_string))
                .collect()
        })
        .unwrap_or_default();
    let supports_audio = json
        .pointer("/general/supportsaudioprocessing")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);

    let workshop_url = workshop_id
        .as_deref()
        .map(|id| format!("https://steamcommunity.com/sharedfiles/filedetails/?id={id}"));

    Some(WeWallpaperItem {
        id: format!("{source}:{folder_name}"),
        workshop_id,
        source: source.to_string(),
        title,
        blocked_by_default: kind == "application",
        needs_interaction_test: kind == "web",
        kind,
        entry_file,
        project_json: project_json_path.to_string_lossy().to_string(),
        folder: folder.to_string_lossy().to_string(),
        preview_data_url: if load_preview {
            load_bounded_preview(folder, preview_rel)
        } else {
            None
        },
        tags,
        supports_audio,
        approx_size_bytes: shallow_folder_size(folder),
        workshop_url,
    })
}

fn scan_dir_projects(dir: &Path, source: &str, load_preview: bool, out: &mut Vec<WeWallpaperItem>) {
    let Ok(rd) = fs::read_dir(dir) else {
        return;
    };
    let mut folders: Vec<PathBuf> = rd
        .filter_map(|e| e.ok().map(|entry| entry.path()))
        .filter(|p| p.is_dir())
        .collect();
    folders.sort();
    for folder in folders {
        let pj = folder.join("project.json");
        if pj.is_file() {
            if let Some(item) = parse_project_json(&pj, source, load_preview) {
                out.push(item);
            }
        }
    }
}

pub fn scan_local_library(extra_dirs: &[String], load_previews: bool) -> LocalLibrarySnapshot {
    let discovery = discover_steam_libraries(extra_dirs);
    let mut items = Vec::new();
    let mut seen_projects = HashSet::new();

    for lib in &discovery.libraries {
        if !lib.online {
            continue;
        }
        if let Some(ref ws_dir) = lib.workshop_dir {
            let mut found = Vec::new();
            scan_dir_projects(
                Path::new(ws_dir),
                "workshop_local",
                load_previews,
                &mut found,
            );
            for item in found {
                if seen_projects.insert(item.project_json.to_ascii_lowercase()) {
                    items.push(item);
                }
            }
        }
        if let Some(ref we_dir) = lib.we_dir {
            for (sub, source) in [
                ("defaultprojects", "default_project"),
                ("myprojects", "my_project"),
            ] {
                let mut found = Vec::new();
                scan_dir_projects(
                    &Path::new(we_dir).join("projects").join(sub),
                    source,
                    load_previews,
                    &mut found,
                );
                for item in found {
                    if seen_projects.insert(item.project_json.to_ascii_lowercase()) {
                        items.push(item);
                    }
                }
            }
        }
    }

    let mut counts_by_kind = HashMap::new();
    for item in &items {
        *counts_by_kind.entry(item.kind.clone()).or_insert(0) += 1;
    }

    let manifest_note = format!(
        "本机 appworkshop_431960.acf 记录 {} 个已安装项（仅表示本机缓存，不冒充当前账号私有订阅）",
        discovery.local_installed_manifest_count
    );

    LocalLibrarySnapshot {
        discovery,
        items,
        counts_by_kind,
        manifest_note,
    }
}

fn collect_selected_wallpapers(value: &Value, depth: usize, out: &mut Vec<String>) {
    if depth > 6 {
        return;
    }
    match value {
        Value::Object(map) => {
            if let Some(sw) = map.get("selectedwallpapers").and_then(|v| v.as_object()) {
                for (monitor_key, entry) in sw {
                    if let Some(file) = entry.get("file").and_then(|v| v.as_str()) {
                        out.push(format!("{monitor_key}: {file}"));
                    }
                }
            }
            for (k, v) in map {
                if k != "selectedwallpapers" {
                    collect_selected_wallpapers(v, depth + 1, out);
                }
            }
        }
        Value::Array(arr) => {
            for v in arr {
                collect_selected_wallpapers(v, depth + 1, out);
            }
        }
        _ => {}
    }
}

pub fn probe_active_wallpaper(
    we_dir: Option<&Path>,
    running_exe: Option<&str>,
) -> GetWallpaperProbe {
    let mut cli_command = String::new();
    let mut cli_exit_code = None;
    let mut cli_stdout = String::new();
    let mut cli_stderr = String::new();

    if let Some(exe) = running_exe {
        cli_command = format!("\"{exe}\" -control getWallpaper -monitor 0");
        match Command::new(exe)
            .args(["-control", "getWallpaper", "-monitor", "0"])
            .creation_flags(CREATE_NO_WINDOW)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .output()
        {
            Ok(out) => {
                cli_exit_code = out.status.code();
                cli_stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
                cli_stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
            }
            Err(err) => {
                cli_stderr = format!("调用失败: {err}");
            }
        }
    }

    let mut config_selected = Vec::new();
    if let Some(dir) = we_dir {
        let cfg_path = dir.join("config.json");
        if let Ok(raw) = fs::read_to_string(&cfg_path) {
            if let Ok(json) = serde_json::from_str::<Value>(&raw) {
                collect_selected_wallpapers(&json, 0, &mut config_selected);
            }
        }
    }
    config_selected.sort();
    config_selected.dedup();

    let note = if running_exe.is_none() {
        "未检测到运行中的 Wallpaper Engine，无法执行 getWallpaper".to_string()
    } else if !cli_stdout.is_empty() {
        "CLI getWallpaper 已返回当前壁纸路径".to_string()
    } else if !config_selected.is_empty() {
        "CLI getWallpaper 管道输出为空（GUI 子系统重定向限制）；已通过只读解析 config.json 获取当前选中项".to_string()
    } else {
        "CLI getWallpaper 管道输出为空，且 config.json 未找到 selectedwallpapers".to_string()
    };

    GetWallpaperProbe {
        cli_command,
        cli_exit_code,
        cli_stdout,
        cli_stderr,
        config_selected,
        note,
    }
}

pub fn parse_workshop_id(input: &str) -> Option<String> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return None;
    }
    if trimmed.bytes().all(|b| b.is_ascii_digit()) && trimmed.len() >= 5 {
        return Some(trimmed.to_string());
    }
    if let Some(rest) = trimmed.strip_prefix("steam://url/CommunityFilePage/") {
        let digits: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
        if digits.len() >= 5 {
            return Some(digits);
        }
    }
    if let Some(idx) = trimmed.find("id=") {
        let digits: String = trimmed[idx + 3..]
            .chars()
            .take_while(|c| c.is_ascii_digit())
            .collect();
        if digits.len() >= 5 {
            return Some(digits);
        }
    }
    None
}

pub fn find_local_workshop_project(extra_dirs: &[String], workshop_id: &str) -> Option<PathBuf> {
    let discovery = discover_steam_libraries(extra_dirs);
    for lib in discovery.libraries {
        if let Some(ws_dir) = lib.workshop_dir {
            let candidate = Path::new(&ws_dir).join(workshop_id).join("project.json");
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

pub fn open_workshop_page(workshop_id: &str) -> Result<(), String> {
    let url = format!("https://steamcommunity.com/sharedfiles/filedetails/?id={workshop_id}");
    Command::new("cmd.exe")
        .args(["/C", "start", "", &url])
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("打开创意工坊页面失败: {e}"))
}

fn percent_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len() * 2);
    for byte in input.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~') {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(h), Some(l)) = (
                (bytes[i + 1] as char).to_digit(16),
                (bytes[i + 2] as char).to_digit(16),
            ) {
                out.push(((h << 4) | l) as u8);
                i += 3;
                continue;
            }
        } else if bytes[i] == b'+' {
            out.push(b' ');
            i += 1;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

pub fn start_steam_openid_login() -> Result<SteamAuthState, String> {
    let listener =
        TcpListener::bind("127.0.0.1:0").map_err(|e| format!("无法绑定本机环回回调端口: {e}"))?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    listener
        .set_nonblocking(true)
        .map_err(|e| format!("设置非阻塞监听失败: {e}"))?;

    let realm = format!("http://127.0.0.1:{port}/");
    let return_to = format!("http://127.0.0.1:{port}/callback");
    let auth_url = format!(
        "https://steamcommunity.com/openid/login?openid.ns={}&openid.mode=checkid_setup&openid.return_to={}&openid.realm={}&openid.identity={}&openid.claimed_id={}",
        percent_encode("http://specs.openid.net/auth/2.0"),
        percent_encode(&return_to),
        percent_encode(&realm),
        percent_encode("http://specs.openid.net/auth/2.0/identifier_select"),
        percent_encode("http://specs.openid.net/auth/2.0/identifier_select"),
    );

    Command::new("cmd.exe")
        .args(["/C", "start", "", &auth_url])
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|e| format!("无法打开浏览器发起 Steam OpenID 登录: {e}"))?;

    let deadline = Instant::now() + Duration::from_secs(120);
    let mut query_string = String::new();
    let mut stream_opt = None;

    while Instant::now() < deadline {
        match listener.accept() {
            Ok((mut stream, _)) => {
                let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
                let mut buf = [0u8; 8192];
                let n = stream.read(&mut buf).unwrap_or(0);
                let req = String::from_utf8_lossy(&buf[..n]);
                let first_line = req.lines().next().unwrap_or("");
                if let Some(target) = first_line.split_whitespace().nth(1) {
                    if let Some(q) = target.strip_prefix("/callback?") {
                        query_string = q.to_string();
                        stream_opt = Some(stream);
                        break;
                    }
                }
                let _ = stream.write_all(
                    b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                );
            }
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(120));
            }
            Err(err) => return Err(format!("等待 Steam OpenID 回调失败: {err}")),
        }
    }

    let Some(mut stream) = stream_opt else {
        return Err("Steam OpenID 登录超时（120 秒内未收到回调）".to_string());
    };

    let mut params: Vec<(String, String)> = Vec::new();
    let mut claimed_id = String::new();
    for pair in query_string.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            let dk = percent_decode(k);
            let dv = percent_decode(v);
            if dk == "openid.claimed_id" {
                claimed_id = dv.clone();
            }
            params.push((dk, dv));
        }
    }

    let steam_id = claimed_id
        .rsplit('/')
        .next()
        .filter(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()))
        .map(str::to_string);

    // Verify assertion directly with Steam via curl.exe (openid.mode=check_authentication).
    let mut form_pairs = Vec::new();
    for (k, v) in params {
        if k == "openid.mode" {
            form_pairs.push("openid.mode=check_authentication".to_string());
        } else {
            form_pairs.push(format!("{}={}", percent_encode(&k), percent_encode(&v)));
        }
    }
    let body = form_pairs.join("&");
    let verify_out = Command::new("curl.exe")
        .args([
            "-sS",
            "--max-time",
            "15",
            "-X",
            "POST",
            "-H",
            "Content-Type: application/x-www-form-urlencoded",
            "-d",
            &body,
            "https://steamcommunity.com/openid/login",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output();

    let is_valid = verify_out.as_ref().is_ok_and(|o| {
        o.status.success() && String::from_utf8_lossy(&o.stdout).contains("is_valid:true")
    });

    let (html, result) = if is_valid && steam_id.is_some() {
        let sid = steam_id.clone().unwrap();
        let html = format!(
            "<!doctype html><html lang='zh-CN'><meta charset='utf-8'><title>Steam 登录成功</title><body style='font-family:sans-serif;padding:40px;background:#0f172a;color:#e2e8f0'><h2>Steam OpenID 身份验证成功</h2><p>SteamID：{sid}</p><p>你可以关闭此页面并返回 OrbitStart D0 控制台。注意：OpenID 仅验证身份，不会提供私有订阅列表或下载权限。</p></body></html>"
        );
        let state = SteamAuthState {
            connected: true,
            steam_id: Some(sid.clone()),
            status_text: format!("已通过 Steam OpenID 验证身份（SteamID: {sid}）"),
            ..SteamAuthState::default()
        };
        (html, Ok(state))
    } else {
        let html = "<!doctype html><html lang='zh-CN'><meta charset='utf-8'><title>Steam 验证未通过</title><body style='font-family:sans-serif;padding:40px;background:#0f172a;color:#fecaca'><h2>Steam OpenID 验证未通过</h2><p>请关闭此页面后在 OrbitStart D0 控制台重试。</p></body></html>".to_string();
        (
            html,
            Err("Steam OpenID check_authentication 未返回 is_valid:true".to_string()),
        )
    };

    let response = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        html.len(),
        html
    );
    let _ = stream.write_all(response.as_bytes());
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_vdf_extracts_all_library_paths_including_escaped_backslashes() {
        let sample = r#"
"libraryfolders"
{
	"0"
	{
		"path"		"C:\\Program Files (x86)\\Steam"
	}
	"1"
	{
		"path"		"D:\\SteamLibrary"
	}
	"2"
	{
		"path"		"F:\\SteamLibrary"
	}
}
"#;
        let paths = parse_vdf_library_paths(sample);
        assert_eq!(
            paths,
            vec![
                r"C:\Program Files (x86)\Steam",
                r"D:\SteamLibrary",
                r"F:\SteamLibrary"
            ]
        );
    }

    #[test]
    fn parse_workshop_id_handles_urls_steam_uri_and_numeric() {
        assert_eq!(
            parse_workshop_id(
                "https://steamcommunity.com/sharedfiles/filedetails/?id=3030685386&searchtext=snow"
            ),
            Some("3030685386".to_string())
        );
        assert_eq!(
            parse_workshop_id("steam://url/CommunityFilePage/2985290493"),
            Some("2985290493".to_string())
        );
        assert_eq!(
            parse_workshop_id("3030685386"),
            Some("3030685386".to_string())
        );
        assert_eq!(parse_workshop_id("not-a-workshop-url"), None);
    }

    #[test]
    fn parse_project_json_extracts_scene_and_video_metadata() {
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let dir =
            std::env::temp_dir().join(format!("orbitstart-we-proj-{}-{stamp}", std::process::id()));
        let scene_dir = dir.join("3030685386");
        let app_dir = dir.join("app_item");
        fs::create_dir_all(&scene_dir).expect("scene dir");
        fs::create_dir_all(&app_dir).expect("app dir");

        fs::write(
            scene_dir.join("project.json"),
            r#"{ "title": "Snow Scene", "type": "scene", "file": "scene.json", "preview": "preview.jpg", "workshopid": "3030685386", "tags": ["Landscape"], "general": { "supportsaudioprocessing": true } }"#,
        )
        .expect("write scene project.json");
        fs::write(
            app_dir.join("project.json"),
            r#"{ "title": "Demo App", "type": "application", "file": "demo.exe" }"#,
        )
        .expect("write app project.json");

        let scene = parse_project_json(&scene_dir.join("project.json"), "workshop_local", false)
            .expect("parse scene");
        assert_eq!(scene.kind, "scene");
        assert_eq!(scene.workshop_id.as_deref(), Some("3030685386"));
        assert!(scene.supports_audio);
        assert!(!scene.blocked_by_default);

        let app_item = parse_project_json(&app_dir.join("project.json"), "workshop_local", false)
            .expect("parse app");
        assert_eq!(app_item.kind, "application");
        assert!(app_item.blocked_by_default);

        let _ = fs::remove_dir_all(&dir);
    }
}
