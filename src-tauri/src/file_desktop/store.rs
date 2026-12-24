use super::fs_ops::{
    self, canonical_folder_key, move_file_cancellable, move_file_keep_both_cancellable, now_ms,
    query_file_identity, stream_copy_cancellable, stream_copy_keep_both_cancellable,
    strip_verbatim_prefix, validate_file_name, validate_mount_folder, ConflictEntry,
    ConflictPolicy, FileIdentity, RecycleOutcome, TransferItemResult, TransferMode,
    TransferProgressPayload,
};
use super::wallpaper::DesktopWallpaperConfig;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet, VecDeque};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Instant, UNIX_EPOCH};

const PERM_DELETE_TOKEN_TTL_MS: u64 = 10 * 60 * 1000;

pub const DESKTOP_A_ID: &str = "desktop-a";
pub const DESKTOP_B_ID: &str = "desktop-b";
pub const NATIVE_DESKTOP_ID: &str = "__windows_native_desktop__";

const PREF_SETTINGS: &str = "settings_json";
const PREF_ACTIVE_DESKTOP_ID: &str = "active_desktop_id";
const PREF_HOST_MODE: &str = "host_mode";
const PREF_WE_EXTRA_DIRS: &str = "we_extra_dirs_json";

#[derive(Clone, Debug)]
pub enum StoreMode {
    D0Lab,
    D1Production,
    CustomDir(PathBuf),
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopMeta {
    pub id: String,
    pub name: String,
    pub description: String,
    pub folder: String,
    pub status: String, // "active" | "archived"
    pub is_pinned: bool,
    pub sort_order: i64,
    pub offline: bool,
    pub offline_reason: Option<String>,
    pub item_count: usize,
    pub wallpaper: DesktopWallpaperConfig,
    pub wallpaper_summary: String,
    pub last_used_at: u64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IconPosition {
    pub x: f64,
    pub y: f64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VirtualRef {
    pub id: String,
    pub name: String,
    pub path: String,
    pub is_dir: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopItemView {
    pub id: String,
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub is_ref: bool,
    pub missing: bool,
    pub ext: String,
    pub size_bytes: u64,
    pub modified_ms: u64,
    pub x: f64,
    pub y: f64,
    pub icon_data_url: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopScanResult {
    pub offline: bool,
    pub offline_reason: Option<String>,
    pub saved_item_count: usize,
    pub tracked_renames: Vec<(String, String)>,
    pub recovery_backups: Vec<String>,
    pub items: Vec<DesktopItemView>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MigrationItem {
    pub id: String,
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub is_ref: bool,
    pub is_public_desktop: bool,
    pub ext: String,
    pub size_bytes: u64,
    pub modified_ms: u64,
    pub icon_data_url: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MigrationDesktopPane {
    pub id: String,
    pub name: String,
    pub folder: String,
    pub is_native: bool,
    pub is_active: bool,
    pub offline: bool,
    pub offline_reason: Option<String>,
    pub items: Vec<MigrationItem>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MigrationBatchReport {
    pub source_desktop_id: String,
    pub target_desktop_id: String,
    pub mode: String,
    pub moved: usize,
    pub copied: usize,
    pub skipped: usize,
    pub moved_names: Vec<String>,
    pub errors: Vec<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopFolderMigrationReport {
    pub desktop: DesktopMeta,
    pub old_folder: String,
    pub new_folder: String,
    pub moved_entries: usize,
    pub total_bytes: u64,
    pub cross_volume: bool,
    pub warning: Option<String>,
}

#[allow(dead_code)]
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DropInSummary {
    pub copied: Vec<String>,
    pub moved: Vec<String>,
    pub referenced: Vec<String>,
    pub repositioned: Vec<String>,
    pub errors: Vec<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteItemFailure {
    pub item_id: String,
    pub name: String,
    pub path: String,
    pub needs_permanent_confirm: bool,
    pub error: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteItemsReport {
    pub desktop_id: String,
    pub permanent_confirm_token: Option<String>,
    pub recycled: Vec<String>,
    pub removed_refs: Vec<String>,
    pub permanently_deleted: Vec<String>,
    pub failed: Vec<DeleteItemFailure>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LabEventLog {
    pub ts_ms: u64,
    pub kind: String,
    pub detail: String,
}

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum LayoutMode {
    #[default]
    Grid,
    Free,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatedDesktopEntry {
    pub id: String,
    pub name: String,
    pub path: String,
    pub is_dir: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MovedIntoFolderRecord {
    pub name: String,
    pub dest_path: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MoveIntoFolderReport {
    pub target_name: String,
    pub moved: usize,
    pub copied: usize,
    pub skipped: usize,
    pub moved_records: Vec<MovedIntoFolderRecord>,
    pub errors: Vec<String>,
}

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum IconSize {
    Small,
    #[default]
    Medium,
    Large,
    Xlarge,
}

impl IconSize {
    pub fn cell_metrics(self) -> (f64, f64) {
        match self {
            IconSize::Small => (88.0, 88.0),
            IconSize::Medium => (108.0, 112.0),
            IconSize::Large => (128.0, 132.0),
            IconSize::Xlarge => (148.0, 154.0),
        }
    }
}

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DockScope {
    #[default]
    Global,
    PerDesktop,
}

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DockPosition {
    #[default]
    Bottom,
    Left,
    Right,
    Top,
}

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum OrbMode {
    #[default]
    AutoDim,
    AutoHide,
    Always,
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[serde(default)]
pub struct OrbitDockSettings {
    pub enabled: bool,
    pub scope: DockScope,
    pub position: DockPosition,
    pub icon_size_px: u32,
    pub auto_hide: bool,
    pub magnification: bool,
    pub show_this_pc: bool,
    pub show_recycle_bin: bool,
}

impl Default for OrbitDockSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            scope: DockScope::Global,
            position: DockPosition::Bottom,
            icon_size_px: 48,
            auto_hide: false,
            magnification: true,
            show_this_pc: true,
            show_recycle_bin: true,
        }
    }
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PartialOrbitDockSettings {
    pub enabled: Option<bool>,
    pub scope: Option<DockScope>,
    pub position: Option<DockPosition>,
    pub icon_size_px: Option<u32>,
    pub auto_hide: Option<bool>,
    pub magnification: Option<bool>,
    pub show_this_pc: Option<bool>,
    pub show_recycle_bin: Option<bool>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[serde(default)]
pub struct DesktopTodoSettings {
    pub enabled: bool,
    pub opacity: f64,
    pub font_size_px: u32,
    pub width_px: u32,
    pub max_height_px: u32,
    pub theme_style: String,
    pub default_filter: String,
    pub sort_mode: String,
    pub show_progress: bool,
    pub show_quick_add: bool,
    pub show_completed: bool,
    pub show_priority: bool,
    pub show_due_date: bool,
    pub show_tags: bool,
    pub show_details: bool,
    pub locked: bool,
    pub collapsed: bool,
    pub x: Option<f64>,
    pub y: Option<f64>,
}

impl Default for DesktopTodoSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            opacity: 0.78,
            font_size_px: 13,
            width_px: 324,
            max_height_px: 440,
            theme_style: "glass".to_string(),
            default_filter: "open".to_string(),
            sort_mode: "smart".to_string(),
            show_progress: true,
            show_quick_add: true,
            show_completed: false,
            show_priority: true,
            show_due_date: true,
            show_tags: true,
            show_details: true,
            locked: false,
            collapsed: false,
            x: None,
            y: None,
        }
    }
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PartialDesktopTodoSettings {
    pub enabled: Option<bool>,
    pub opacity: Option<f64>,
    pub font_size_px: Option<u32>,
    pub width_px: Option<u32>,
    pub max_height_px: Option<u32>,
    pub theme_style: Option<String>,
    pub default_filter: Option<String>,
    pub sort_mode: Option<String>,
    pub show_progress: Option<bool>,
    pub show_quick_add: Option<bool>,
    pub show_completed: Option<bool>,
    pub show_priority: Option<bool>,
    pub show_due_date: Option<bool>,
    pub show_tags: Option<bool>,
    pub show_details: Option<bool>,
    pub locked: Option<bool>,
    pub collapsed: Option<bool>,
    pub x: Option<f64>,
    pub y: Option<f64>,
    pub reset_position: Option<bool>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[serde(default)]
pub struct DesktopMonitorSettings {
    pub enabled: bool,
    pub show_cpu: bool,
    pub show_memory: bool,
    pub show_gpu: bool,
    pub show_memory_detail: bool,
    pub show_bars: bool,
    pub opacity: f64,
    pub text_opacity: f64,
    pub font_size_px: u32,
    pub layout: String,
    pub refresh_ms: u32,
    pub locked: bool,
    pub x: Option<f64>,
    pub y: Option<f64>,
}

impl Default for DesktopMonitorSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            show_cpu: true,
            show_memory: true,
            show_gpu: true,
            show_memory_detail: true,
            show_bars: true,
            opacity: 0.72,
            text_opacity: 0.96,
            font_size_px: 13,
            layout: "card".to_string(),
            refresh_ms: 1500,
            locked: false,
            x: None,
            y: None,
        }
    }
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PartialDesktopMonitorSettings {
    pub enabled: Option<bool>,
    pub show_cpu: Option<bool>,
    pub show_memory: Option<bool>,
    pub show_gpu: Option<bool>,
    pub show_memory_detail: Option<bool>,
    pub show_bars: Option<bool>,
    pub opacity: Option<f64>,
    pub text_opacity: Option<f64>,
    pub font_size_px: Option<u32>,
    pub layout: Option<String>,
    pub refresh_ms: Option<u32>,
    pub locked: Option<bool>,
    pub x: Option<f64>,
    pub y: Option<f64>,
    pub reset_position: Option<bool>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[serde(default)]
pub struct LabSettings {
    pub layout_mode: LayoutMode,
    pub icon_size: IconSize,
    pub auto_hide_taskbar: bool,
    pub auto_hide_hud: bool,
    pub orb_mode: OrbMode,
    pub dock: OrbitDockSettings,
    pub todo: DesktopTodoSettings,
    pub monitor: DesktopMonitorSettings,
    pub grid_cell_w: f64,
    pub grid_cell_h: f64,
    pub grid_origin_x: f64,
    pub grid_origin_y: f64,
    pub desktops_root_dir: Option<String>,
}

impl Default for LabSettings {
    fn default() -> Self {
        let (grid_cell_w, grid_cell_h) = IconSize::Medium.cell_metrics();
        Self {
            layout_mode: LayoutMode::Grid,
            icon_size: IconSize::Medium,
            auto_hide_taskbar: true,
            auto_hide_hud: false,
            orb_mode: OrbMode::AutoDim,
            dock: OrbitDockSettings::default(),
            todo: DesktopTodoSettings::default(),
            monitor: DesktopMonitorSettings::default(),
            grid_cell_w,
            grid_cell_h,
            grid_origin_x: 20.0,
            grid_origin_y: 20.0,
            desktops_root_dir: None,
        }
    }
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PartialSettings {
    pub layout_mode: Option<LayoutMode>,
    pub icon_size: Option<IconSize>,
    pub auto_hide_taskbar: Option<bool>,
    pub auto_hide_hud: Option<bool>,
    pub orb_mode: Option<OrbMode>,
    pub dock: Option<PartialOrbitDockSettings>,
    pub todo: Option<PartialDesktopTodoSettings>,
    pub monitor: Option<PartialDesktopMonitorSettings>,
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DockResourceItem {
    pub id: String,
    pub resource_id: String,
    pub title: String,
    pub kind: String,
    pub icon: String,
    pub target: String,
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum DockEntry {
    Item {
        #[serde(flatten)]
        item: DockResourceItem,
    },
    Folder {
        id: String,
        name: String,
        items: Vec<DockResourceItem>,
    },
}

pub fn dock_scope_key(scope: DockScope, active_desktop_id: &str) -> String {
    match scope {
        DockScope::Global => "global".to_string(),
        DockScope::PerDesktop => {
            if !active_desktop_id.trim().is_empty() {
                format!("desktop:{}", active_desktop_id.trim())
            } else {
                "global".to_string()
            }
        }
    }
}

pub fn normalize_dock_entries(entries: Vec<DockEntry>) -> Vec<DockEntry> {
    let mut seen_resources: HashSet<String> = HashSet::new();
    let mut out = Vec::new();
    for entry in entries {
        match entry {
            DockEntry::Item { item } => {
                if item.resource_id.trim().is_empty() {
                    continue;
                }
                if seen_resources.insert(item.resource_id.clone()) {
                    out.push(DockEntry::Item { item });
                }
            }
            DockEntry::Folder { id, name, items } => {
                let mut deduped = Vec::new();
                for item in items {
                    if !item.resource_id.trim().is_empty()
                        && seen_resources.insert(item.resource_id.clone())
                    {
                        deduped.push(item);
                    }
                }
                if deduped.is_empty() {
                    continue;
                } else if deduped.len() == 1 {
                    let single = deduped.into_iter().next().unwrap();
                    out.push(DockEntry::Item { item: single });
                } else {
                    let clean_name = name.trim();
                    out.push(DockEntry::Folder {
                        id: if id.trim().is_empty() {
                            format!("folder-{}", now_ms())
                        } else {
                            id
                        },
                        name: if clean_name.is_empty() {
                            "新文件夹".to_string()
                        } else {
                            clean_name.to_string()
                        },
                        items: deduped,
                    });
                }
            }
        }
    }
    out
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LegacyPositionsFile {
    #[serde(default)]
    desktops: HashMap<String, HashMap<String, IconPosition>>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LegacyRefsFile {
    #[serde(default)]
    desktops: HashMap<String, Vec<VirtualRef>>,
}

#[derive(Clone)]
struct DbDesktopRow {
    id: String,
    name: String,
    description: String,
    folder_path: String,
    status: String,
    is_pinned: bool,
    sort_order: i64,
    wallpaper_json: String,
    last_used_at: u64,
}

#[derive(Clone)]
struct DbItemRow {
    entry_key: String,
    is_ref: bool,
    ref_name: String,
    ref_path: String,
    ref_is_dir: bool,
    x: f64,
    y: f64,
    volume_serial: Option<u32>,
    file_index: Option<u64>,
    file_size: u64,
}

#[derive(Clone)]
struct PendingDeleteTarget {
    canonical_path: String,
    identity: Option<FileIdentity>,
    size_bytes: u64,
    modified_ms: u64,
}

#[derive(Clone)]
struct PendingPermanentDelete {
    desktop_id: String,
    folder_canonical_key: String,
    created_at_ms: u64,
    targets: HashMap<String, PendingDeleteTarget>,
}

pub struct LabStore {
    root: PathBuf,
    default_desktops_root: PathBuf,
    webview_dir: PathBuf,
    mode_name: String,
    conn: Mutex<Connection>,
    icon_cache: Mutex<HashMap<String, Option<String>>>,
    events: Mutex<VecDeque<LabEventLog>>,
    pending_perm_deletes: Mutex<HashMap<String, PendingPermanentDelete>>,
    perm_delete_seq: AtomicU64,
}

pub fn resolve_lab_root() -> PathBuf {
    if let Some(custom) = std::env::var_os("ORBITSTART_D0_DIR") {
        if !custom.is_empty() {
            return PathBuf::from(custom);
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        if cwd.join("src-tauri").is_dir() {
            return cwd.join("output").join("d0-lab");
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            return parent.join("d0-lab");
        }
    }
    std::env::temp_dir().join("orbitstart-d0-lab")
}

fn resolve_documents_dir() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        use windows::Win32::{
            System::Com::CoTaskMemFree,
            UI::Shell::{FOLDERID_Documents, SHGetKnownFolderPath, KF_FLAG_DEFAULT},
        };
        unsafe {
            if let Ok(ptr) = SHGetKnownFolderPath(&FOLDERID_Documents, KF_FLAG_DEFAULT, None) {
                if !ptr.is_null() {
                    let s = ptr.to_string().ok();
                    CoTaskMemFree(Some(ptr.0.cast()));
                    if let Some(text) = s.filter(|t| !t.trim().is_empty()) {
                        let p = PathBuf::from(text);
                        if p.is_dir() {
                            return Some(p);
                        }
                    }
                }
            }
        }
    }
    std::env::var_os("USERPROFILE")
        .map(|p| PathBuf::from(p).join("Documents"))
        .filter(|p| p.is_dir())
}

fn resolve_d1_paths() -> (PathBuf, PathBuf, PathBuf) {
    if let Some(custom) = std::env::var_os("ORBITSTART_FILE_DESKTOP_DIR") {
        if !custom.is_empty() {
            let root = PathBuf::from(custom);
            return (
                root.clone(),
                root.join("desktops"),
                root.join("file-desktop-webview"),
            );
        }
    }
    let standard_base = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|| std::env::current_dir().unwrap_or_else(|_| PathBuf::from(".")));
    let exe = std::env::current_exe().ok();
    let data_dir = crate::portable::resolve_data_directory(exe.as_deref(), &standard_base);
    let _ = crate::portable::prepare_data_directory(&data_dir);
    let desktops_root = match data_dir.mode {
        crate::portable::DataDirectoryMode::Portable => data_dir.path.join("OrbitStart Desktops"),
        crate::portable::DataDirectoryMode::Standard => resolve_documents_dir()
            .map(|docs| docs.join("OrbitStart Desktops"))
            .unwrap_or_else(|| data_dir.path.join("OrbitStart Desktops")),
    };
    let webview_dir = data_dir.path.join("file-desktop-webview");
    (data_dir.path, desktops_root, webview_dir)
}

fn init_sqlite_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "
        PRAGMA journal_mode = WAL;
        PRAGMA foreign_keys = ON;
        PRAGMA busy_timeout = 5000;

        CREATE TABLE IF NOT EXISTS file_desktops (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            folder_path TEXT NOT NULL,
            canonical_key TEXT NOT NULL UNIQUE,
            status TEXT NOT NULL DEFAULT 'active',
            is_pinned INTEGER NOT NULL DEFAULT 0,
            sort_order INTEGER NOT NULL DEFAULT 0,
            wallpaper_json TEXT NOT NULL DEFAULT '{}',
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            last_used_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS file_desktop_items (
            desktop_id TEXT NOT NULL,
            entry_key TEXT NOT NULL,
            is_ref INTEGER NOT NULL DEFAULT 0,
            ref_name TEXT NOT NULL DEFAULT '',
            ref_path TEXT NOT NULL DEFAULT '',
            ref_is_dir INTEGER NOT NULL DEFAULT 0,
            x REAL NOT NULL,
            y REAL NOT NULL,
            volume_serial INTEGER,
            file_index INTEGER,
            file_size INTEGER NOT NULL DEFAULT 0,
            updated_at INTEGER NOT NULL,
            PRIMARY KEY (desktop_id, entry_key),
            FOREIGN KEY (desktop_id) REFERENCES file_desktops(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_file_desktop_items_fid
            ON file_desktop_items(desktop_id, volume_serial, file_index);

        CREATE TABLE IF NOT EXISTS file_desktop_prefs (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS orbit_dock_layouts (
            scope_key TEXT PRIMARY KEY,
            entries_json TEXT NOT NULL DEFAULT '[]',
            updated_at INTEGER NOT NULL
        );
        ",
    )
    .map_err(|e| format!("初始化 file_desktops.db 表结构失败: {e}"))
}

fn parse_wallpaper_json(raw: &str) -> DesktopWallpaperConfig {
    serde_json::from_str::<DesktopWallpaperConfig>(raw).unwrap_or_default()
}

fn folder_offline_reason(folder: &Path) -> Option<String> {
    if folder.is_dir() {
        return None;
    }
    let text = folder.to_string_lossy();
    let bytes = text.as_bytes();
    if bytes.len() >= 2 && bytes[1] == b':' && bytes[0].is_ascii_alphabetic() {
        let drive_root = format!("{}:\\", (bytes[0] as char).to_ascii_uppercase());
        if !Path::new(&drive_root).exists() {
            return Some(format!("驱动器 {drive_root} 当前离线或未连接"));
        }
    }
    if folder.exists() && !folder.is_dir() {
        return Some("目标路径不再是文件夹".to_string());
    }
    Some(format!("目录不存在或暂时无法访问: {}", folder.display()))
}

fn next_unique_folder_in(root: &Path, base_name: &str) -> PathBuf {
    let safe_base: String = base_name
        .chars()
        .map(|c| {
            if matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || c.is_control() {
                '_'
            } else {
                c
            }
        })
        .collect();
    let stem = safe_base.trim().trim_end_matches('.');
    let stem = if stem.is_empty() { "新桌面" } else { stem };
    let candidate = root.join(stem);
    if !candidate.exists() {
        return candidate;
    }
    for idx in 1..10_000 {
        let next = root.join(format!("{stem} ({idx})"));
        if !next.exists() {
            return next;
        }
    }
    root.join(format!("{stem}-{}", now_ms()))
}

fn should_default_reference(path: &Path, is_dir: bool) -> bool {
    if is_dir {
        return true;
    }
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    matches!(ext.as_str(), "exe" | "msi" | "bat" | "cmd" | "ps1")
}

fn modified_ms_of(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn build_sample_png(width: u32, height: u32) -> Vec<u8> {
    let mut pixels = vec![0u8; (width * height * 4) as usize];
    for y in 0..height {
        for x in 0..width {
            let idx = ((y * width + x) * 4) as usize;
            let fx = x as f32 / width as f32;
            let fy = y as f32 / height as f32;
            pixels[idx] = (32.0 + fx * 120.0) as u8;
            pixels[idx + 1] = (92.0 + fy * 110.0) as u8;
            pixels[idx + 2] = (176.0 + (1.0 - fx) * 70.0) as u8;
            pixels[idx + 3] = 255;
        }
    }
    let mut encoded = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut encoded, width, height);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        if let Ok(mut writer) = encoder.write_header() {
            let _ = writer.write_image_data(&pixels);
        }
    }
    encoded
}

fn minimal_mp4_bytes() -> Vec<u8> {
    let mut bytes = Vec::new();
    bytes.extend_from_slice(&[
        0x00, 0x00, 0x00, 0x18, b'f', b't', b'y', b'p', b'i', b's', b'o', b'm', 0x00, 0x00, 0x02,
        0x00, b'i', b's', b'o', b'm', b'm', b'p', b'4', b'1',
    ]);
    bytes.extend_from_slice(&[0x00, 0x00, 0x00, 0x08, b'm', b'o', b'o', b'v']);
    bytes
}

impl LabStore {
    #[allow(dead_code)]
    pub fn open() -> Result<Self, String> {
        Self::open_with_mode(StoreMode::D0Lab)
    }

    pub fn open_with_mode(mode: StoreMode) -> Result<Self, String> {
        let (root, default_desktops_root, webview_dir, mode_name, is_d0, is_d1_prod) = match mode {
            StoreMode::D0Lab => {
                let r = resolve_lab_root();
                (
                    r.clone(),
                    r.join("desktops"),
                    r.join("webview-data"),
                    "d0-lab".to_string(),
                    true,
                    false,
                )
            }
            StoreMode::D1Production => {
                let (r, dr, wd) = resolve_d1_paths();
                (r, dr, wd, "d1-desktop".to_string(), false, true)
            }
            StoreMode::CustomDir(dir) => (
                dir.clone(),
                dir.join("desktops"),
                dir.join("webview-data"),
                "d1-desktop".to_string(),
                false,
                false,
            ),
        };

        fs::create_dir_all(&root).map_err(|e| format!("创建数据目录失败: {e}"))?;
        fs::create_dir_all(&default_desktops_root)
            .map_err(|e| format!("创建桌面根目录失败: {e}"))?;
        fs::create_dir_all(&webview_dir).map_err(|e| format!("创建 WebView 数据目录失败: {e}"))?;

        let db_path = root.join("file_desktops.db");
        let existed_before = is_d1_prod && db_path.is_file();
        let conn =
            Connection::open(&db_path).map_err(|e| format!("打开 file_desktops.db 失败: {e}"))?;
        if existed_before {
            let bak_path = db_path.with_file_name("file_desktops.db.pre-d15.bak");
            if !bak_path.exists() {
                if let Ok(mut dst) = Connection::open(&bak_path) {
                    if let Ok(backup) = rusqlite::backup::Backup::new(&conn, &mut dst) {
                        let _ = backup.run_to_completion(
                            32,
                            std::time::Duration::from_millis(20),
                            None,
                        );
                    }
                }
            }
        }
        init_sqlite_schema(&conn)?;

        let store = Self {
            root,
            default_desktops_root,
            webview_dir,
            mode_name,
            conn: Mutex::new(conn),
            icon_cache: Mutex::new(HashMap::new()),
            events: Mutex::new(VecDeque::with_capacity(200)),
            pending_perm_deletes: Mutex::new(HashMap::new()),
            perm_delete_seq: AtomicU64::new(1),
        };

        if is_d0 {
            store.bootstrap_d0_lab()?;
        } else if is_d1_prod {
            store.bootstrap_d1_production()?;
        }
        Ok(store)
    }

    fn bootstrap_d0_lab(&self) -> Result<(), String> {
        let dir_a = self.default_desktops_root.join(DESKTOP_A_ID);
        let dir_b = self.default_desktops_root.join(DESKTOP_B_ID);
        fs::create_dir_all(&dir_a).map_err(|e| format!("创建桌面 A 目录失败: {e}"))?;
        fs::create_dir_all(&dir_b).map_err(|e| format!("创建桌面 B 目录失败: {e}"))?;

        let count = self.desktop_row_count()?;
        if count == 0 {
            let now = now_ms();
            let wp_json = serde_json::to_string(&DesktopWallpaperConfig::default())
                .unwrap_or_else(|_| "{}".to_string());
            let conn = self.conn.lock().map_err(|e| e.to_string())?;
            for (idx, (id, name, desc, folder)) in [
                (
                    DESKTOP_A_ID,
                    "剪辑测试桌面",
                    "预置 .srt / .png / .mp4 真实样例文件",
                    &dir_a,
                ),
                (
                    DESKTOP_B_ID,
                    "开发测试桌面",
                    "预置文档、配置与日志样例",
                    &dir_b,
                ),
            ]
            .into_iter()
            .enumerate()
            {
                let fstr = strip_verbatim_prefix(folder).to_string_lossy().to_string();
                let ckey = canonical_folder_key(folder);
                conn.execute(
                    "INSERT OR IGNORE INTO file_desktops
                     (id, name, description, folder_path, canonical_key, status, is_pinned, sort_order, wallpaper_json, created_at, updated_at, last_used_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, 'active', 1, ?6, ?7, ?8, ?8, ?8)",
                    params![id, name, desc, fstr, ckey, idx as i64, wp_json, now as i64],
                )
                .map_err(|e| format!("初始化 D0 测试桌面失败: {e}"))?;
            }
            drop(conn);
            self.import_legacy_d0_json_if_present()?;
        }

        self.ensure_seed_files(false)?;
        Ok(())
    }

    fn import_legacy_d0_json_if_present(&self) -> Result<(), String> {
        let settings_path = self.root.join("settings.json");
        if let Ok(text) = fs::read_to_string(&settings_path) {
            if let Ok(s) = serde_json::from_str::<LabSettings>(&text) {
                let _ = self.save_settings(&s);
            }
        }
        let now = now_ms() as i64;
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        if let Ok(text) = fs::read_to_string(self.root.join("refs.json")) {
            if let Ok(refs_file) = serde_json::from_str::<LegacyRefsFile>(&text) {
                for (desk_id, list) in refs_file.desktops {
                    for vref in list {
                        let _ = conn.execute(
                            "INSERT OR IGNORE INTO file_desktop_items
                             (desktop_id, entry_key, is_ref, ref_name, ref_path, ref_is_dir, x, y, updated_at)
                             VALUES (?1, ?2, 1, ?3, ?4, ?5, 20.0, 20.0, ?6)",
                            params![desk_id, vref.id, vref.name, vref.path, vref.is_dir as i64, now],
                        );
                    }
                }
            }
        }
        if let Ok(text) = fs::read_to_string(self.root.join("positions.json")) {
            if let Ok(pos_file) = serde_json::from_str::<LegacyPositionsFile>(&text) {
                for (desk_id, map) in pos_file.desktops {
                    for (key, pos) in map {
                        let updated = conn
                            .execute(
                                "UPDATE file_desktop_items SET x = ?1, y = ?2, updated_at = ?3
                                 WHERE desktop_id = ?4 AND entry_key = ?5",
                                params![pos.x, pos.y, now, desk_id, key],
                            )
                            .unwrap_or(0);
                        if updated == 0 {
                            let _ = conn.execute(
                                "INSERT OR IGNORE INTO file_desktop_items
                                 (desktop_id, entry_key, is_ref, x, y, updated_at)
                                 VALUES (?1, ?2, 0, ?3, ?4, ?5)",
                                params![desk_id, key, pos.x, pos.y, now],
                            );
                        }
                    }
                }
            }
        }
        Ok(())
    }

    fn bootstrap_d1_production(&self) -> Result<(), String> {
        if self.desktop_row_count()? == 0 {
            let created = self.create_blank_desktop(Some("日常桌面"))?;
            self.set_pref(PREF_ACTIVE_DESKTOP_ID, &created.id)?;
        }
        Ok(())
    }

    fn desktop_row_count(&self) -> Result<usize, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM file_desktops", [], |r| r.get(0))
            .map_err(|e| format!("查询桌面数量失败: {e}"))?;
        Ok(count.max(0) as usize)
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn mode_name(&self) -> &str {
        &self.mode_name
    }

    pub fn webview_data_dir(&self) -> PathBuf {
        self.webview_dir.clone()
    }

    pub fn desktops_root_dir(&self) -> PathBuf {
        let configured = self.load_settings().desktops_root_dir;
        if let Some(dir) = configured.filter(|s| !s.trim().is_empty()) {
            return PathBuf::from(dir);
        }
        self.default_desktops_root.clone()
    }

    pub fn set_desktops_root(&self, new_root: &Path) -> Result<LabSettings, String> {
        if !new_root.exists() {
            fs::create_dir_all(new_root).map_err(|e| format!("创建桌面根目录失败: {e}"))?;
        }
        validate_mount_folder(new_root)?;
        let clean = strip_verbatim_prefix(new_root);
        let mut settings = self.load_settings();
        settings.desktops_root_dir = Some(clean.to_string_lossy().to_string());
        self.save_settings(&settings)?;
        Ok(settings)
    }

    fn get_pref(&self, key: &str) -> Option<String> {
        let conn = self.conn.lock().ok()?;
        conn.query_row(
            "SELECT value FROM file_desktop_prefs WHERE key = ?1",
            params![key],
            |r| r.get::<_, String>(0),
        )
        .optional()
        .ok()
        .flatten()
    }

    fn set_pref(&self, key: &str, value: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO file_desktop_prefs (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, value],
        )
        .map_err(|e| format!("保存偏好 {key} 失败: {e}"))?;
        Ok(())
    }

    pub fn load_active_desktop_id(&self) -> Option<String> {
        self.get_pref(PREF_ACTIVE_DESKTOP_ID)
    }

    pub fn save_active_desktop_id(&self, desktop_id: &str) {
        let _ = self.set_pref(PREF_ACTIVE_DESKTOP_ID, desktop_id);
        if let Ok(conn) = self.conn.lock() {
            let now = now_ms() as i64;
            let _ = conn.execute(
                "UPDATE file_desktops SET last_used_at = ?1 WHERE id = ?2",
                params![now, desktop_id],
            );
        }
    }

    pub fn load_host_mode_pref(&self) -> Option<String> {
        self.get_pref(PREF_HOST_MODE)
    }

    pub fn save_host_mode_pref(&self, mode: &str) {
        let _ = self.set_pref(PREF_HOST_MODE, mode);
    }

    pub fn load_we_extra_dirs(&self) -> Vec<String> {
        self.get_pref(PREF_WE_EXTRA_DIRS)
            .and_then(|s| serde_json::from_str::<Vec<String>>(&s).ok())
            .unwrap_or_default()
    }

    pub fn save_we_extra_dirs(&self, dirs: &[String]) {
        if let Ok(json) = serde_json::to_string(dirs) {
            let _ = self.set_pref(PREF_WE_EXTRA_DIRS, &json);
        }
    }

    fn fetch_desktop_row(&self, desktop_id: &str) -> Result<DbDesktopRow, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.query_row(
            "SELECT id, name, description, folder_path, status, is_pinned, sort_order, wallpaper_json, last_used_at
             FROM file_desktops WHERE id = ?1",
            params![desktop_id],
            |r| {
                Ok(DbDesktopRow {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    description: r.get(2)?,
                    folder_path: r.get(3)?,
                    status: r.get(4)?,
                    is_pinned: r.get::<_, i64>(5)? != 0,
                    sort_order: r.get(6)?,
                    wallpaper_json: r.get(7)?,
                    last_used_at: r.get::<_, i64>(8)?.max(0) as u64,
                })
            },
        )
        .optional()
        .map_err(|e| format!("查询桌面 {desktop_id} 失败: {e}"))?
        .ok_or_else(|| format!("未找到桌面: {desktop_id}"))
    }

    fn row_to_meta(&self, row: DbDesktopRow) -> DesktopMeta {
        let folder = PathBuf::from(&row.folder_path);
        let offline_reason = folder_offline_reason(&folder);
        let offline = offline_reason.is_some();
        let wallpaper = parse_wallpaper_json(&row.wallpaper_json);
        let wallpaper_summary = wallpaper.summary();
        let saved_count = self.saved_item_count(&row.id);
        let item_count = if offline {
            saved_count
        } else {
            let disk_count = fs::read_dir(&folder)
                .map(|it| it.filter_map(|e| e.ok()).count())
                .unwrap_or(0);
            let ref_count = self.ref_item_count(&row.id);
            disk_count + ref_count
        };
        DesktopMeta {
            id: row.id,
            name: row.name,
            description: row.description,
            folder: row.folder_path,
            status: row.status,
            is_pinned: row.is_pinned,
            sort_order: row.sort_order,
            offline,
            offline_reason,
            item_count,
            wallpaper,
            wallpaper_summary,
            last_used_at: row.last_used_at,
        }
    }

    fn saved_item_count(&self, desktop_id: &str) -> usize {
        self.conn
            .lock()
            .ok()
            .and_then(|c| {
                c.query_row(
                    "SELECT COUNT(*) FROM file_desktop_items WHERE desktop_id = ?1",
                    params![desktop_id],
                    |r| r.get::<_, i64>(0),
                )
                .ok()
            })
            .unwrap_or(0)
            .max(0) as usize
    }

    fn ref_item_count(&self, desktop_id: &str) -> usize {
        self.conn
            .lock()
            .ok()
            .and_then(|c| {
                c.query_row(
                    "SELECT COUNT(*) FROM file_desktop_items WHERE desktop_id = ?1 AND is_ref = 1",
                    params![desktop_id],
                    |r| r.get::<_, i64>(0),
                )
                .ok()
            })
            .unwrap_or(0)
            .max(0) as usize
    }

    pub fn desktop_dir(&self, desktop_id: &str) -> Result<PathBuf, String> {
        let row = self.fetch_desktop_row(desktop_id)?;
        Ok(PathBuf::from(row.folder_path))
    }

    pub fn get_desktop_meta(&self, desktop_id: &str) -> Result<DesktopMeta, String> {
        let row = self.fetch_desktop_row(desktop_id)?;
        Ok(self.row_to_meta(row))
    }

    pub fn list_desktops(&self, include_archived: bool) -> Vec<DesktopMeta> {
        let rows: Vec<DbDesktopRow> = match self.conn.lock() {
            Ok(conn) => {
                let sql = if include_archived {
                    "SELECT id, name, description, folder_path, status, is_pinned, sort_order, wallpaper_json, last_used_at
                     FROM file_desktops ORDER BY sort_order ASC, created_at ASC"
                } else {
                    "SELECT id, name, description, folder_path, status, is_pinned, sort_order, wallpaper_json, last_used_at
                     FROM file_desktops WHERE status = 'active' ORDER BY sort_order ASC, created_at ASC"
                };
                conn.prepare(sql)
                    .ok()
                    .and_then(|mut stmt| {
                        stmt.query_map([], |r| {
                            Ok(DbDesktopRow {
                                id: r.get(0)?,
                                name: r.get(1)?,
                                description: r.get(2)?,
                                folder_path: r.get(3)?,
                                status: r.get(4)?,
                                is_pinned: r.get::<_, i64>(5)? != 0,
                                sort_order: r.get(6)?,
                                wallpaper_json: r.get(7)?,
                                last_used_at: r.get::<_, i64>(8)?.max(0) as u64,
                            })
                        })
                        .ok()
                        .map(|iter| iter.filter_map(|res| res.ok()).collect())
                    })
                    .unwrap_or_default()
            }
            Err(_) => Vec::new(),
        };
        rows.into_iter().map(|r| self.row_to_meta(r)).collect()
    }

    pub fn desktops(&self) -> Vec<DesktopMeta> {
        self.list_desktops(false)
    }

    pub fn archived_desktops(&self) -> Vec<DesktopMeta> {
        self.list_desktops(true)
            .into_iter()
            .filter(|d| d.status == "archived")
            .collect()
    }

    fn next_sort_order(&self) -> i64 {
        self.conn
            .lock()
            .ok()
            .and_then(|c| {
                c.query_row(
                    "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM file_desktops",
                    [],
                    |r| r.get::<_, i64>(0),
                )
                .ok()
            })
            .unwrap_or(0)
    }

    fn next_temp_desktop_name(&self) -> String {
        let existing: HashSet<String> = self
            .list_desktops(true)
            .into_iter()
            .map(|d| d.name)
            .collect();
        for idx in 1..10_000 {
            let candidate = format!("临时桌面 {idx}");
            if !existing.contains(&candidate) {
                return candidate;
            }
        }
        format!("临时桌面 {}", now_ms())
    }

    pub fn create_blank_desktop(&self, name: Option<&str>) -> Result<DesktopMeta, String> {
        let display_name = name
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| self.next_temp_desktop_name());

        let root = self.desktops_root_dir();
        fs::create_dir_all(&root).map_err(|e| format!("创建桌面根目录失败: {e}"))?;
        let folder = next_unique_folder_in(&root, &display_name);
        fs::create_dir_all(&folder).map_err(|e| format!("创建新桌面目录失败: {e}"))?;

        let now = now_ms();
        let id = format!("desk-{now}-{}", self.next_sort_order());
        let sort_order = self.next_sort_order();
        let folder_str = strip_verbatim_prefix(&folder).to_string_lossy().to_string();
        let ckey = canonical_folder_key(&folder);
        let wp_json = serde_json::to_string(&DesktopWallpaperConfig::default())
            .unwrap_or_else(|_| "{}".to_string());

        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO file_desktops
             (id, name, description, folder_path, canonical_key, status, is_pinned, sort_order, wallpaper_json, created_at, updated_at, last_used_at)
             VALUES (?1, ?2, '', ?3, ?4, 'active', 0, ?5, ?6, ?7, ?7, ?7)",
            params![id, display_name, folder_str, ckey, sort_order, wp_json, now as i64],
        )
        .map_err(|e| format!("写入新桌面记录失败: {e}"))?;
        drop(conn);
        self.append_event("desktop_create", format!("{display_name} -> {folder_str}"));
        self.get_desktop_meta(&id)
    }

    pub fn mount_existing_folder(
        &self,
        folder: &Path,
        name: Option<&str>,
    ) -> Result<(DesktopMeta, bool), String> {
        validate_mount_folder(folder)?;
        let ckey = canonical_folder_key(folder);

        let existing_id: Option<String> = {
            let conn = self.conn.lock().map_err(|e| e.to_string())?;
            conn.query_row(
                "SELECT id FROM file_desktops WHERE canonical_key = ?1",
                params![ckey],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| format!("检查重复目录失败: {e}"))?
        };
        if let Some(id) = existing_id {
            let meta = self.restore_desktop(&id)?;
            self.append_event(
                "desktop_mount_reused",
                format!("复用已有桌面 {}", meta.name),
            );
            return Ok((meta, true));
        }

        let clean = strip_verbatim_prefix(folder);
        let display_name = name
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| {
                clean
                    .file_name()
                    .and_then(|n| n.to_str())
                    .filter(|s| !s.is_empty())
                    .unwrap_or("文件夹桌面")
                    .to_string()
            });

        let now = now_ms();
        let sort_order = self.next_sort_order();
        let id = format!("desk-{now}-{sort_order}");
        let folder_str = clean.to_string_lossy().to_string();
        let wp_json = serde_json::to_string(&DesktopWallpaperConfig::default())
            .unwrap_or_else(|_| "{}".to_string());

        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO file_desktops
             (id, name, description, folder_path, canonical_key, status, is_pinned, sort_order, wallpaper_json, created_at, updated_at, last_used_at)
             VALUES (?1, ?2, '已挂载本地文件夹', ?3, ?4, 'active', 0, ?5, ?6, ?7, ?7, ?7)",
            params![id, display_name, folder_str, ckey, sort_order, wp_json, now as i64],
        )
        .map_err(|e| format!("挂载文件夹桌面失败: {e}"))?;
        drop(conn);
        self.append_event("desktop_mount", format!("{display_name} -> {folder_str}"));
        Ok((self.get_desktop_meta(&id)?, false))
    }

    pub fn rename_desktop(&self, desktop_id: &str, new_name: &str) -> Result<DesktopMeta, String> {
        let trimmed = new_name.trim();
        if trimmed.is_empty() {
            return Err("桌面显示名不能为空".to_string());
        }
        let now = now_ms() as i64;
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let changed = conn
            .execute(
                "UPDATE file_desktops SET name = ?1, updated_at = ?2 WHERE id = ?3",
                params![trimmed, now, desktop_id],
            )
            .map_err(|e| format!("重命名桌面失败: {e}"))?;
        drop(conn);
        if changed == 0 {
            return Err(format!("未找到桌面: {desktop_id}"));
        }
        self.append_event(
            "desktop_rename",
            format!("{desktop_id} -> {trimmed} (目录保持不变)"),
        );
        self.get_desktop_meta(desktop_id)
    }

    pub fn archive_desktop(&self, desktop_id: &str) -> Result<(), String> {
        let now = now_ms() as i64;
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let changed = conn
            .execute(
                "UPDATE file_desktops SET status = 'archived', updated_at = ?1 WHERE id = ?2",
                params![now, desktop_id],
            )
            .map_err(|e| format!("归档桌面失败: {e}"))?;
        drop(conn);
        if changed == 0 {
            return Err(format!("未找到桌面: {desktop_id}"));
        }
        self.invalidate_pending_deletes_for_desktop(desktop_id);
        self.append_event(
            "desktop_archive",
            format!("已归档 {desktop_id}（文件与布局均保留）"),
        );
        Ok(())
    }

    pub fn restore_desktop(&self, desktop_id: &str) -> Result<DesktopMeta, String> {
        let now = now_ms() as i64;
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let changed = conn
            .execute(
                "UPDATE file_desktops SET status = 'active', updated_at = ?1 WHERE id = ?2",
                params![now, desktop_id],
            )
            .map_err(|e| format!("恢复桌面失败: {e}"))?;
        drop(conn);
        if changed == 0 {
            return Err(format!("未找到桌面: {desktop_id}"));
        }
        self.append_event("desktop_restore", format!("已恢复 {desktop_id}"));
        self.get_desktop_meta(desktop_id)
    }

    pub fn unlink_desktop(&self, desktop_id: &str) -> Result<(), String> {
        let row = self.fetch_desktop_row(desktop_id)?;
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "DELETE FROM file_desktops WHERE id = ?1",
            params![desktop_id],
        )
        .map_err(|e| format!("解除关联失败: {e}"))?;
        let _ = conn.execute(
            "DELETE FROM orbit_dock_layouts WHERE scope_key = ?1",
            params![format!("desktop:{desktop_id}")],
        );
        drop(conn);
        self.invalidate_pending_deletes_for_desktop(desktop_id);
        self.append_event(
            "desktop_unlink",
            format!(
                "已解除关联 {}（真实目录完整保留: {}）",
                row.name, row.folder_path
            ),
        );
        Ok(())
    }

    pub fn relocate_desktop_folder(
        &self,
        desktop_id: &str,
        new_folder: &Path,
    ) -> Result<DesktopMeta, String> {
        validate_mount_folder(new_folder)?;
        let clean = strip_verbatim_prefix(new_folder);
        let folder_str = clean.to_string_lossy().to_string();
        let ckey = canonical_folder_key(new_folder);
        let now = now_ms() as i64;
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let conflict: Option<String> = conn
            .query_row(
                "SELECT id FROM file_desktops WHERE canonical_key = ?1 AND id <> ?2",
                params![ckey, desktop_id],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        if conflict.is_some() {
            return Err("该文件夹已经绑定到另一张桌面，无法重复关联".to_string());
        }
        conn.execute(
            "UPDATE file_desktops SET folder_path = ?1, canonical_key = ?2, updated_at = ?3 WHERE id = ?4",
            params![folder_str, ckey, now, desktop_id],
        )
        .map_err(|e| format!("重新定位桌面目录失败: {e}"))?;
        drop(conn);
        self.invalidate_pending_deletes_for_desktop(desktop_id);
        self.append_event("desktop_relocate", format!("{desktop_id} -> {folder_str}"));
        self.get_desktop_meta(desktop_id)
    }

    pub fn migrate_desktop_folder(
        &self,
        desktop_id: &str,
        new_folder: &Path,
    ) -> Result<DesktopFolderMigrationReport, String> {
        let row = self.fetch_desktop_row(desktop_id)?;
        let old_dir = PathBuf::from(&row.folder_path);
        if let Some(reason) = folder_offline_reason(&old_dir) {
            return Err(format!("原桌面目录离线或不可访问，无法迁移: {reason}"));
        }

        fs_ops::validate_desktop_target_folder(new_folder)?;
        let new_ckey = canonical_folder_key(new_folder);

        {
            let conn = self.conn.lock().map_err(|e| e.to_string())?;
            let conflict: Option<String> = conn
                .query_row(
                    "SELECT name FROM file_desktops WHERE canonical_key = ?1 AND id <> ?2",
                    params![new_ckey, desktop_id],
                    |r| r.get(0),
                )
                .optional()
                .map_err(|e| e.to_string())?;
            if let Some(other_name) = conflict {
                return Err(format!(
                    "目标目录已经绑定到桌面「{other_name}」，请另选目录"
                ));
            }
        }

        let (moved_entries, total_bytes, cross_volume, warning) =
            fs_ops::migrate_desktop_directory(&old_dir, new_folder)?;

        let clean_old = strip_verbatim_prefix(&old_dir)
            .to_string_lossy()
            .to_string();
        let clean_new = strip_verbatim_prefix(new_folder)
            .to_string_lossy()
            .to_string();
        let final_ckey = canonical_folder_key(new_folder);
        let now = now_ms() as i64;

        {
            let conn = self.conn.lock().map_err(|e| e.to_string())?;
            conn.execute(
                "UPDATE file_desktops SET folder_path = ?1, canonical_key = ?2, updated_at = ?3 WHERE id = ?4",
                params![clean_new, final_ckey, now, desktop_id],
            )
            .map_err(|e| format!("更新桌面目录记录失败: {e}"))?;
        }

        self.invalidate_pending_deletes_for_desktop(desktop_id);
        // Immediately rescan so NTFS volume_serial/file_index refresh while keeping every icon's exact (x, y).
        let _ = self.scan_desktop(desktop_id);

        self.append_event(
            "desktop_migrate",
            format!(
                "「{}」目录迁移: {clean_old} -> {clean_new} ({moved_entries} 项{})",
                row.name,
                if cross_volume { "，跨盘迁移" } else { "" }
            ),
        );
        let desktop = self.get_desktop_meta(desktop_id)?;
        Ok(DesktopFolderMigrationReport {
            desktop,
            old_folder: clean_old,
            new_folder: clean_new,
            moved_entries,
            total_bytes,
            cross_volume,
            warning,
        })
    }

    fn scan_native_desktop_dir(
        &self,
        dir: &Path,
        is_public: bool,
        seen_names: &mut HashSet<String>,
        out: &mut Vec<MigrationItem>,
    ) {
        let Ok(rd) = fs::read_dir(dir) else {
            return;
        };
        let mut entries: Vec<PathBuf> = rd.filter_map(|e| e.ok().map(|x| x.path())).collect();
        entries.sort_by(|a, b| a.file_name().cmp(&b.file_name()));
        for path in entries {
            let name = path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("")
                .to_string();
            if name.is_empty() {
                continue;
            }
            let lower = name.to_ascii_lowercase();
            if lower == "desktop.ini"
                || lower == "thumbs.db"
                || lower.ends_with(".orbitpart")
                || lower.ends_with(".orbitbak")
            {
                continue;
            }
            let dedup_key = format!("{}::{}", if is_public { "pub" } else { "usr" }, lower);
            if !seen_names.insert(dedup_key) {
                continue;
            }
            let Ok(meta) = fs::metadata(&path) else {
                continue;
            };
            let is_dir = meta.is_dir();
            let size_bytes = if is_dir { 0 } else { meta.len() };
            let modified_ms = modified_ms_of(&meta);
            let ext = if is_dir {
                String::new()
            } else {
                path.extension()
                    .and_then(|e| e.to_str())
                    .unwrap_or("")
                    .to_ascii_lowercase()
            };
            let icon_data_url = self.load_icon(&path, modified_ms, size_bytes);
            let clean_path = strip_verbatim_prefix(&path).to_string_lossy().to_string();
            out.push(MigrationItem {
                id: format!("native:{}:{}", if is_public { "pub" } else { "usr" }, name),
                name,
                path: clean_path,
                is_dir,
                is_ref: false,
                is_public_desktop: is_public,
                ext,
                size_bytes,
                modified_ms,
                icon_data_url,
            });
        }
    }

    pub fn list_migration_panes(
        &self,
        active_desktop_id: &str,
    ) -> Result<Vec<MigrationDesktopPane>, String> {
        let mut panes: Vec<MigrationDesktopPane> = Vec::new();

        // Pane 0: Windows native desktop (User Desktop + Public Desktop items).
        let (user_desktop, public_desktop) = fs_ops::resolve_native_desktop_dirs();
        let mut native_items = Vec::new();
        let mut seen = HashSet::new();
        if let Some(ref ud) = user_desktop {
            self.scan_native_desktop_dir(ud, false, &mut seen, &mut native_items);
        }
        if let Some(ref pd) = public_desktop {
            self.scan_native_desktop_dir(pd, true, &mut seen, &mut native_items);
        }
        let native_folder = user_desktop
            .as_ref()
            .map(|p| strip_verbatim_prefix(p).to_string_lossy().to_string())
            .unwrap_or_default();
        panes.push(MigrationDesktopPane {
            id: NATIVE_DESKTOP_ID.to_string(),
            name: "Windows 原桌面".to_string(),
            folder: native_folder,
            is_native: true,
            is_active: false,
            offline: user_desktop.is_none(),
            offline_reason: if user_desktop.is_none() {
                Some("未检测到 Windows 原桌面目录".to_string())
            } else {
                None
            },
            items: native_items,
        });

        // Panes 1..N: All active Orbit Desktops.
        let desktops = self.list_desktops(false);
        for desk in desktops {
            let scan = self
                .scan_desktop(&desk.id)
                .unwrap_or_else(|e| DesktopScanResult {
                    offline: true,
                    offline_reason: Some(e),
                    saved_item_count: 0,
                    tracked_renames: Vec::new(),
                    recovery_backups: Vec::new(),
                    items: Vec::new(),
                });
            let items = scan
                .items
                .into_iter()
                .map(|it| MigrationItem {
                    id: it.id,
                    name: it.name,
                    path: it.path,
                    is_dir: it.is_dir,
                    is_ref: it.is_ref,
                    is_public_desktop: false,
                    ext: it.ext,
                    size_bytes: it.size_bytes,
                    modified_ms: it.modified_ms,
                    icon_data_url: it.icon_data_url,
                })
                .collect();
            panes.push(MigrationDesktopPane {
                id: desk.id.clone(),
                name: desk.name,
                folder: desk.folder,
                is_native: false,
                is_active: desk.id == active_desktop_id,
                offline: scan.offline,
                offline_reason: scan.offline_reason,
                items,
            });
        }

        Ok(panes)
    }

    pub fn migrate_resources_between_desktops(
        &self,
        source_desktop_id: &str,
        target_desktop_id: &str,
        item_ids: &[String],
        item_paths: &[String],
        mode: TransferMode,
        conflict_policy: ConflictPolicy,
    ) -> Result<MigrationBatchReport, String> {
        let mode_label = match mode {
            TransferMode::Move => "move",
            TransferMode::Copy => "copy",
            TransferMode::Reference => "reference",
        };
        if source_desktop_id == target_desktop_id {
            return Ok(MigrationBatchReport {
                source_desktop_id: source_desktop_id.to_string(),
                target_desktop_id: target_desktop_id.to_string(),
                mode: mode_label.to_string(),
                moved: 0,
                copied: 0,
                skipped: 0,
                moved_names: Vec::new(),
                errors: Vec::new(),
            });
        }

        let target_is_native = target_desktop_id == NATIVE_DESKTOP_ID;
        let source_is_native = source_desktop_id == NATIVE_DESKTOP_ID;
        let target_dir = if target_is_native {
            let (ud, _) = fs_ops::resolve_native_desktop_dirs();
            ud.ok_or_else(|| "无法定位 Windows 原桌面目录".to_string())?
        } else {
            let d = self.desktop_dir(target_desktop_id)?;
            if let Some(reason) = folder_offline_reason(&d) {
                return Err(format!("目标桌面离线或不可访问: {reason}"));
            }
            d
        };
        let target_key = canonical_folder_key(&target_dir);

        // Prepare target grid occupancy if target is an Orbit Desktop so migrated icons land cleanly without overlapping.
        let settings = self.load_settings();
        let (def_w, def_h) = Self::default_grid_viewport();
        let (max_cols, max_rows) = Self::grid_dimensions(&settings, def_w, def_h);
        let mut occupied: HashSet<(i32, i32)> = HashSet::new();
        if !target_is_native {
            if let Ok(existing) = self.list_items(target_desktop_id) {
                for item in existing {
                    let cell = snap_to_nearest_free_cell(
                        item.x, item.y, &occupied, max_cols, max_rows, &settings,
                    );
                    occupied.insert(cell);
                }
            }
        }

        let mut report = MigrationBatchReport {
            source_desktop_id: source_desktop_id.to_string(),
            target_desktop_id: target_desktop_id.to_string(),
            mode: mode_label.to_string(),
            moved: 0,
            copied: 0,
            skipped: 0,
            moved_names: Vec::new(),
            errors: Vec::new(),
        };

        let mut target_pos_updates: Vec<(String, f64, f64, Option<FileIdentity>, u64)> = Vec::new();
        let mut target_ref_inserts: Vec<(String, String, String, bool, f64, f64)> = Vec::new();
        let mut source_db_removals: Vec<String> = Vec::new();

        let source_db_rows: HashMap<String, DbItemRow> = if !source_is_native {
            self.load_db_items(source_desktop_id)
                .unwrap_or_default()
                .into_iter()
                .map(|r| (r.entry_key.clone(), r))
                .collect()
        } else {
            HashMap::new()
        };

        let effective_policy = match conflict_policy {
            ConflictPolicy::Ask => ConflictPolicy::KeepBoth,
            other => other,
        };

        let count = item_ids.len().max(item_paths.len());
        for idx in 0..count {
            let item_id = item_ids.get(idx).map(|s| s.as_str()).unwrap_or("");
            let item_path_str = item_paths.get(idx).map(|s| s.as_str()).unwrap_or("");

            // Handle virtual references stored in DB when migrating from an Orbit Desktop.
            if !source_is_native && item_id.starts_with("ref:") {
                if let Some(rrow) = source_db_rows.get(item_id) {
                    if target_is_native {
                        report.errors.push(format!(
                            "「{}」为桌面虚拟快捷引用，仅支持在 Orbit 桌面间迁移",
                            rrow.ref_name
                        ));
                        continue;
                    }
                    let cell = snap_to_nearest_free_cell(
                        settings.grid_origin_x,
                        settings.grid_origin_y,
                        &occupied,
                        max_cols,
                        max_rows,
                        &settings,
                    );
                    occupied.insert(cell);
                    let pos = cell_to_position(cell.0, cell.1, &settings);
                    let next_ref_id = format!("ref:{}-{idx}", now_ms());
                    target_ref_inserts.push((
                        next_ref_id,
                        rrow.ref_name.clone(),
                        rrow.ref_path.clone(),
                        rrow.ref_is_dir,
                        pos.x,
                        pos.y,
                    ));
                    if mode == TransferMode::Move {
                        source_db_removals.push(item_id.to_string());
                        report.moved += 1;
                    } else {
                        report.copied += 1;
                    }
                    report.moved_names.push(rrow.ref_name.clone());
                }
                continue;
            }

            if item_path_str.trim().is_empty() {
                continue;
            }
            let src = PathBuf::from(item_path_str);
            let base_name = src
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("未命名")
                .to_string();

            if !src.exists() {
                report
                    .errors
                    .push(format!("「{base_name}」不存在或已被移除"));
                continue;
            }
            if src
                .parent()
                .is_some_and(|p| canonical_folder_key(p) == target_key)
            {
                report.skipped += 1;
                continue;
            }

            if mode == TransferMode::Reference && !target_is_native {
                let cell = snap_to_nearest_free_cell(
                    settings.grid_origin_x,
                    settings.grid_origin_y,
                    &occupied,
                    max_cols,
                    max_rows,
                    &settings,
                );
                occupied.insert(cell);
                let pos = cell_to_position(cell.0, cell.1, &settings);
                target_ref_inserts.push((
                    format!("ref:{}-{idx}", now_ms()),
                    base_name.clone(),
                    strip_verbatim_prefix(&src).to_string_lossy().to_string(),
                    src.is_dir(),
                    pos.x,
                    pos.y,
                ));
                report.copied += 1;
                report.moved_names.push(base_name);
                continue;
            }

            let direct_dest = target_dir.join(&base_name);
            let exists = fs::symlink_metadata(&direct_dest).is_ok();
            if exists && effective_policy == ConflictPolicy::Skip {
                report.skipped += 1;
                continue;
            }

            let op_res: Result<(PathBuf, bool), String> = match (mode, effective_policy) {
                (TransferMode::Move, ConflictPolicy::KeepBoth) => {
                    fs_ops::move_entry_keep_both(&src, &target_dir, &base_name)
                        .map(|(dest, _)| (dest, true))
                }
                (TransferMode::Move, ConflictPolicy::Overwrite) => {
                    fs_ops::move_entry_recursive(&src, &direct_dest, true)
                        .map(|_| (direct_dest.clone(), true))
                }
                (TransferMode::Move, _) => fs_ops::move_entry_recursive(&src, &direct_dest, false)
                    .map(|_| (direct_dest.clone(), true)),
                (_, ConflictPolicy::KeepBoth) => {
                    fs_ops::copy_entry_keep_both(&src, &target_dir, &base_name)
                        .map(|(dest, _)| (dest, false))
                }
                (_, ConflictPolicy::Overwrite) => {
                    fs_ops::copy_entry_recursive(&src, &direct_dest, true)
                        .map(|_| (direct_dest.clone(), false))
                }
                (_, _) => fs_ops::copy_entry_recursive(&src, &direct_dest, false)
                    .map(|_| (direct_dest.clone(), false)),
            };

            match op_res {
                Ok((final_dest, was_moved)) => {
                    let final_name = final_dest
                        .file_name()
                        .and_then(|n| n.to_str())
                        .unwrap_or(&base_name)
                        .to_string();
                    if was_moved {
                        report.moved += 1;
                        if !source_is_native {
                            let old_key = item_id
                                .strip_prefix("file:")
                                .unwrap_or(&base_name)
                                .to_string();
                            source_db_removals.push(old_key);
                        }
                    } else {
                        report.copied += 1;
                    }
                    report.moved_names.push(final_name.clone());

                    if !target_is_native {
                        let cell = snap_to_nearest_free_cell(
                            settings.grid_origin_x,
                            settings.grid_origin_y,
                            &occupied,
                            max_cols,
                            max_rows,
                            &settings,
                        );
                        occupied.insert(cell);
                        let pos = cell_to_position(cell.0, cell.1, &settings);
                        let fid = query_file_identity(&final_dest);
                        let sz = fs::metadata(&final_dest).map(|m| m.len()).unwrap_or(0);
                        target_pos_updates.push((final_name, pos.x, pos.y, fid, sz));
                    }
                }
                Err(err) => {
                    // Helpful message when moving public desktop items without elevation.
                    let hint = if item_id.starts_with("native:pub:") && mode == TransferMode::Move {
                        format!("「{base_name}」位于公共桌面，移动需要管理员权限（可切换为「复制」模式）: {err}")
                    } else {
                        format!("「{base_name}」迁移失败: {err}")
                    };
                    report.errors.push(hint);
                }
            }
        }

        if !target_pos_updates.is_empty()
            || !target_ref_inserts.is_empty()
            || !source_db_removals.is_empty()
        {
            let now = now_ms() as i64;
            let mut conn = self.conn.lock().map_err(|e| e.to_string())?;
            let tx = conn.transaction().map_err(|e| e.to_string())?;
            for old_key in source_db_removals {
                let _ = tx.execute(
                    "DELETE FROM file_desktop_items WHERE desktop_id = ?1 AND entry_key = ?2",
                    params![source_desktop_id, old_key],
                );
            }
            for (key, x, y, fid, sz) in target_pos_updates {
                let vol = fid.map(|f| f.volume_serial as i64);
                let fidx = fid.map(|f| f.file_index as i64);
                let _ = tx.execute(
                    "INSERT INTO file_desktop_items
                     (desktop_id, entry_key, is_ref, x, y, volume_serial, file_index, file_size, updated_at)
                     VALUES (?1, ?2, 0, ?3, ?4, ?5, ?6, ?7, ?8)
                     ON CONFLICT(desktop_id, entry_key) DO UPDATE SET
                        x = excluded.x,
                        y = excluded.y,
                        volume_serial = COALESCE(excluded.volume_serial, volume_serial),
                        file_index = COALESCE(excluded.file_index, file_index),
                        file_size = excluded.file_size,
                        updated_at = excluded.updated_at",
                    params![target_desktop_id, key, x, y, vol, fidx, sz as i64, now],
                );
            }
            for (id, name, path, is_dir, x, y) in target_ref_inserts {
                let _ = tx.execute(
                    "INSERT OR REPLACE INTO file_desktop_items
                     (desktop_id, entry_key, is_ref, ref_name, ref_path, ref_is_dir, x, y, updated_at)
                     VALUES (?1, ?2, 1, ?3, ?4, ?5, ?6, ?7, ?8)",
                    params![target_desktop_id, id, name, path, is_dir as i64, x, y, now],
                );
            }
            tx.commit().map_err(|e| e.to_string())?;
        }

        self.append_event(
            "quick_migrate",
            format!(
                "{source_desktop_id} -> {target_desktop_id} ({mode_label}): moved={} copied={} skipped={} err={}",
                report.moved,
                report.copied,
                report.skipped,
                report.errors.len()
            ),
        );
        Ok(report)
    }

    pub fn get_desktop_wallpaper(
        &self,
        desktop_id: &str,
    ) -> Result<DesktopWallpaperConfig, String> {
        let row = self.fetch_desktop_row(desktop_id)?;
        Ok(parse_wallpaper_json(&row.wallpaper_json))
    }

    pub fn set_desktop_wallpaper(
        &self,
        desktop_id: &str,
        config: DesktopWallpaperConfig,
    ) -> Result<DesktopMeta, String> {
        let json = serde_json::to_string(&config).map_err(|e| e.to_string())?;
        let now = now_ms() as i64;
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let changed = conn
            .execute(
                "UPDATE file_desktops SET wallpaper_json = ?1, updated_at = ?2 WHERE id = ?3",
                params![json, now, desktop_id],
            )
            .map_err(|e| format!("保存桌面壁纸配置失败: {e}"))?;
        drop(conn);
        if changed == 0 {
            return Err(format!("未找到桌面: {desktop_id}"));
        }
        self.append_event(
            "desktop_wallpaper",
            format!("{desktop_id} -> {}", config.summary()),
        );
        self.get_desktop_meta(desktop_id)
    }

    pub fn load_settings(&self) -> LabSettings {
        let mut settings = self
            .get_pref(PREF_SETTINGS)
            .and_then(|text| serde_json::from_str::<LabSettings>(&text).ok())
            .unwrap_or_default();
        let (cell_w, cell_h) = settings.icon_size.cell_metrics();
        settings.grid_cell_w = cell_w;
        settings.grid_cell_h = cell_h;
        settings.dock.icon_size_px = settings.dock.icon_size_px.clamp(36, 72);
        settings
    }

    pub fn save_settings(&self, settings: &LabSettings) -> Result<(), String> {
        let json = serde_json::to_string(settings).map_err(|e| e.to_string())?;
        self.set_pref(PREF_SETTINGS, &json)
    }

    pub fn load_dock_entries(&self, scope_key: &str) -> Vec<DockEntry> {
        let raw: Option<String> = self.conn.lock().ok().and_then(|conn| {
            conn.query_row(
                "SELECT entries_json FROM orbit_dock_layouts WHERE scope_key = ?1",
                params![scope_key],
                |r| r.get(0),
            )
            .optional()
            .ok()
            .flatten()
        });
        raw.and_then(|text| serde_json::from_str::<Vec<DockEntry>>(&text).ok())
            .map(normalize_dock_entries)
            .unwrap_or_default()
    }

    pub fn save_dock_entries(
        &self,
        scope_key: &str,
        entries: Vec<DockEntry>,
    ) -> Result<Vec<DockEntry>, String> {
        let normalized = normalize_dock_entries(entries);
        let json = serde_json::to_string(&normalized).map_err(|e| e.to_string())?;
        let now = now_ms() as i64;
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO orbit_dock_layouts (scope_key, entries_json, updated_at)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(scope_key) DO UPDATE SET
               entries_json = excluded.entries_json,
               updated_at = excluded.updated_at",
            params![scope_key, json, now],
        )
        .map_err(|e| format!("保存 Orbit Dock 布局失败: {e}"))?;
        Ok(normalized)
    }

    pub fn update_settings(&self, patch: PartialSettings) -> Result<(LabSettings, bool), String> {
        let mut current = self.load_settings();
        let prev_mode = current.layout_mode;
        let prev_size = current.icon_size;
        if let Some(mode) = patch.layout_mode {
            current.layout_mode = mode;
        }
        if let Some(size) = patch.icon_size {
            current.icon_size = size;
            let (cell_w, cell_h) = size.cell_metrics();
            current.grid_cell_w = cell_w;
            current.grid_cell_h = cell_h;
        }
        if let Some(v) = patch.auto_hide_taskbar {
            current.auto_hide_taskbar = v;
        }
        if let Some(orb_mode) = patch.orb_mode {
            current.orb_mode = orb_mode;
            current.auto_hide_hud = orb_mode == OrbMode::AutoHide;
        } else if let Some(v) = patch.auto_hide_hud {
            current.auto_hide_hud = v;
            current.orb_mode = if v {
                OrbMode::AutoHide
            } else {
                OrbMode::AutoDim
            };
        }
        if let Some(dock_patch) = patch.dock {
            if let Some(v) = dock_patch.enabled {
                current.dock.enabled = v;
            }
            if let Some(v) = dock_patch.scope {
                current.dock.scope = v;
            }
            if let Some(v) = dock_patch.position {
                current.dock.position = v;
            }
            if let Some(v) = dock_patch.icon_size_px {
                current.dock.icon_size_px = v.clamp(36, 72);
            }
            if let Some(v) = dock_patch.auto_hide {
                current.dock.auto_hide = v;
            }
            if let Some(v) = dock_patch.magnification {
                current.dock.magnification = v;
            }
            if let Some(v) = dock_patch.show_this_pc {
                current.dock.show_this_pc = v;
            }
            if let Some(v) = dock_patch.show_recycle_bin {
                current.dock.show_recycle_bin = v;
            }
        }
        if let Some(todo_patch) = patch.todo {
            if let Some(v) = todo_patch.enabled {
                current.todo.enabled = v;
            }
            if let Some(v) = todo_patch.opacity {
                if v.is_finite() {
                    let ratio = if v > 1.0 { v / 100.0 } else { v };
                    current.todo.opacity = ratio.clamp(0.0, 1.0);
                }
            }
            if let Some(v) = todo_patch.font_size_px {
                current.todo.font_size_px = v.clamp(11, 20);
            }
            if let Some(v) = todo_patch.width_px {
                current.todo.width_px = v.clamp(260, 520);
            }
            if let Some(v) = todo_patch.max_height_px {
                current.todo.max_height_px = v.clamp(240, 820);
            }
            if let Some(v) = todo_patch.theme_style {
                if matches!(v.as_str(), "glass" | "minimal" | "paper" | "galaxy") {
                    current.todo.theme_style = v;
                }
            }
            if let Some(v) = todo_patch.default_filter {
                if matches!(
                    v.as_str(),
                    "open" | "today" | "important" | "late" | "done" | "all"
                ) {
                    current.todo.default_filter = v;
                }
            }
            if let Some(v) = todo_patch.sort_mode {
                if matches!(
                    v.as_str(),
                    "smart" | "manual" | "priority" | "due" | "created"
                ) {
                    current.todo.sort_mode = v;
                }
            }
            if let Some(v) = todo_patch.show_progress {
                current.todo.show_progress = v;
            }
            if let Some(v) = todo_patch.show_quick_add {
                current.todo.show_quick_add = v;
            }
            if let Some(v) = todo_patch.show_completed {
                current.todo.show_completed = v;
            }
            if let Some(v) = todo_patch.show_priority {
                current.todo.show_priority = v;
            }
            if let Some(v) = todo_patch.show_due_date {
                current.todo.show_due_date = v;
            }
            if let Some(v) = todo_patch.show_tags {
                current.todo.show_tags = v;
            }
            if let Some(v) = todo_patch.show_details {
                current.todo.show_details = v;
            }
            if let Some(v) = todo_patch.locked {
                current.todo.locked = v;
            }
            if let Some(v) = todo_patch.collapsed {
                current.todo.collapsed = v;
            }
            if todo_patch.reset_position == Some(true) {
                current.todo.x = None;
                current.todo.y = None;
            } else {
                if let Some(v) = todo_patch.x {
                    if v.is_finite() {
                        current.todo.x = Some(v.clamp(0.0, 10000.0));
                    }
                }
                if let Some(v) = todo_patch.y {
                    if v.is_finite() {
                        current.todo.y = Some(v.clamp(0.0, 10000.0));
                    }
                }
            }
        }
        if let Some(mon_patch) = patch.monitor {
            if let Some(v) = mon_patch.enabled {
                current.monitor.enabled = v;
            }
            if let Some(v) = mon_patch.show_cpu {
                current.monitor.show_cpu = v;
            }
            if let Some(v) = mon_patch.show_memory {
                current.monitor.show_memory = v;
            }
            if let Some(v) = mon_patch.show_gpu {
                current.monitor.show_gpu = v;
            }
            if let Some(v) = mon_patch.show_memory_detail {
                current.monitor.show_memory_detail = v;
            }
            if let Some(v) = mon_patch.show_bars {
                current.monitor.show_bars = v;
            }
            if let Some(v) = mon_patch.opacity {
                if v.is_finite() {
                    let ratio = if v > 1.0 { v / 100.0 } else { v };
                    current.monitor.opacity = ratio.clamp(0.0, 1.0);
                }
            }
            if let Some(v) = mon_patch.text_opacity {
                if v.is_finite() {
                    let ratio = if v > 1.0 { v / 100.0 } else { v };
                    current.monitor.text_opacity = ratio.clamp(0.35, 1.0);
                }
            }
            if let Some(v) = mon_patch.font_size_px {
                current.monitor.font_size_px = v.clamp(11, 32);
            }
            if let Some(v) = mon_patch.layout {
                if matches!(v.as_str(), "card" | "row" | "compact") {
                    current.monitor.layout = v;
                }
            }
            if let Some(v) = mon_patch.refresh_ms {
                current.monitor.refresh_ms = v.clamp(1000, 5000);
            }
            if let Some(v) = mon_patch.locked {
                current.monitor.locked = v;
            }
            if mon_patch.reset_position == Some(true) {
                current.monitor.x = None;
                current.monitor.y = None;
            } else {
                if let Some(v) = mon_patch.x {
                    if v.is_finite() {
                        current.monitor.x = Some(v.clamp(0.0, 10000.0));
                    }
                }
                if let Some(v) = mon_patch.y {
                    if v.is_finite() {
                        current.monitor.y = Some(v.clamp(0.0, 10000.0));
                    }
                }
            }
        }
        self.save_settings(&current)?;
        let entered_grid = prev_mode != LayoutMode::Grid && current.layout_mode == LayoutMode::Grid;
        let resized_in_grid =
            current.layout_mode == LayoutMode::Grid && prev_size != current.icon_size;
        Ok((current, entered_grid || resized_in_grid))
    }

    pub fn ensure_seed_files(&self, force: bool) -> Result<(), String> {
        let Ok(dir_a) = self.desktop_dir(DESKTOP_A_ID) else {
            return Ok(());
        };
        let Ok(dir_b) = self.desktop_dir(DESKTOP_B_ID) else {
            return Ok(());
        };
        let _ = fs::create_dir_all(&dir_a);
        let _ = fs::create_dir_all(&dir_b);

        let a_empty = fs::read_dir(&dir_a)
            .map(|mut it| it.next().is_none())
            .unwrap_or(true);
        if force || a_empty {
            fs::write(
                dir_a.join("字幕样例.srt"),
                "1\r\n00:00:00,000 --> 00:00:03,000\r\nOrbitStart 原生文件桌面测试字幕\r\n\r\n2\r\n00:00:03,200 --> 00:00:06,000\r\n可以直接拖动到剪映 / Premiere / 资源管理器\r\n",
            )
            .map_err(|e| e.to_string())?;
            fs::write(dir_a.join("封面样例.png"), build_sample_png(128, 72))
                .map_err(|e| e.to_string())?;
            fs::write(dir_a.join("视频样例.mp4"), minimal_mp4_bytes())
                .map_err(|e| e.to_string())?;
            fs::write(
                dir_a.join("剪辑说明.txt"),
                "这是 OrbitStart 文件桌面验证的剪辑测试桌面。\r\n所有操作均隔离在指定测试目录中，不会触碰真实的 Windows 桌面。\r\n",
            )
            .map_err(|e| e.to_string())?;
        }

        let b_empty = fs::read_dir(&dir_b)
            .map(|mut it| it.next().is_none())
            .unwrap_or(true);
        if force || b_empty {
            fs::write(
                dir_b.join("设计说明.md"),
                "# 开发测试桌面\n\n- 支持 Ctrl+Alt+1~9 快速切换\n- 每张桌面拥有独立的壁纸绑定\n",
            )
            .map_err(|e| e.to_string())?;
            fs::write(
                dir_b.join("测试配置.json"),
                "{\n  \"desktop\": \"desktop-b\",\n  \"mode\": \"isolated-lab\"\n}\n",
            )
            .map_err(|e| e.to_string())?;
            fs::write(dir_b.join("运行日志.log"), "[D1] dev desktop ready\r\n")
                .map_err(|e| e.to_string())?;
        }

        if force {
            if let Ok(conn) = self.conn.lock() {
                let _ = conn.execute(
                    "DELETE FROM file_desktop_items WHERE desktop_id IN (?1, ?2)",
                    params![DESKTOP_A_ID, DESKTOP_B_ID],
                );
            }
            if let Ok(mut cache) = self.icon_cache.lock() {
                cache.clear();
            }
        }
        Ok(())
    }

    pub fn append_event(&self, kind: &str, detail: impl Into<String>) {
        let entry = LabEventLog {
            ts_ms: now_ms(),
            kind: kind.to_string(),
            detail: detail.into(),
        };
        if let Ok(mut events) = self.events.lock() {
            if events.len() >= 200 {
                events.pop_front();
            }
            events.push_back(entry.clone());
        }
        if let Ok(line) = serde_json::to_string(&entry) {
            if let Ok(mut file) = OpenOptions::new()
                .create(true)
                .append(true)
                .open(self.root.join("file-desktop-events.jsonl"))
            {
                let _ = writeln!(file, "{line}");
            }
        }
    }

    pub fn recent_events(&self) -> Vec<LabEventLog> {
        self.events
            .lock()
            .map(|e| e.iter().cloned().collect())
            .unwrap_or_default()
    }

    fn invalidate_icon_cache_for(&self, path: &Path) {
        let prefix = format!("{}|", path.to_string_lossy().to_lowercase());
        if let Ok(mut cache) = self.icon_cache.lock() {
            cache.retain(|k, _| !k.to_lowercase().starts_with(&prefix));
        }
    }

    fn load_icon(&self, path: &Path, modified_ms: u64, size_bytes: u64) -> Option<String> {
        let key = format!("{}|{modified_ms}|{size_bytes}", path.to_string_lossy());
        if let Ok(cache) = self.icon_cache.lock() {
            if let Some(hit) = cache.get(&key) {
                return hit.clone();
            }
        }
        #[cfg(windows)]
        let icon = load_high_res_icon(path).or_else(|| crate::shell_icon::load(path));
        #[cfg(not(windows))]
        let icon = None;
        if let Ok(mut cache) = self.icon_cache.lock() {
            if cache.len() > 800 {
                cache.clear();
            }
            cache.insert(key, icon.clone());
        }
        icon
    }

    fn load_db_items(&self, desktop_id: &str) -> Result<Vec<DbItemRow>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT entry_key, is_ref, ref_name, ref_path, ref_is_dir, x, y, volume_serial, file_index, file_size
                 FROM file_desktop_items WHERE desktop_id = ?1",
            )
            .map_err(|e| format!("读取图标记录失败: {e}"))?;
        let rows = stmt
            .query_map(params![desktop_id], |r| {
                let vol: Option<i64> = r.get(7)?;
                let fid: Option<i64> = r.get(8)?;
                Ok(DbItemRow {
                    entry_key: r.get(0)?,
                    is_ref: r.get::<_, i64>(1)? != 0,
                    ref_name: r.get(2)?,
                    ref_path: r.get(3)?,
                    ref_is_dir: r.get::<_, i64>(4)? != 0,
                    x: r.get(5)?,
                    y: r.get(6)?,
                    volume_serial: vol.map(|v| v as u32),
                    file_index: fid.map(|v| v as u64),
                    file_size: r.get::<_, i64>(9)?.max(0) as u64,
                })
            })
            .map_err(|e| format!("迭代图标记录失败: {e}"))?;
        Ok(rows.filter_map(|r| r.ok()).collect())
    }

    pub fn scan_desktop(&self, desktop_id: &str) -> Result<DesktopScanResult, String> {
        let dir = self.desktop_dir(desktop_id)?;
        let db_rows = self.load_db_items(desktop_id)?;
        let saved_item_count = db_rows.len();

        if let Some(reason) = folder_offline_reason(&dir) {
            // Never purge saved coordinates when a drive or directory is offline!
            return Ok(DesktopScanResult {
                offline: true,
                offline_reason: Some(reason),
                saved_item_count,
                tracked_renames: Vec::new(),
                recovery_backups: Vec::new(),
                items: Vec::new(),
            });
        }

        let read_dir = match fs::read_dir(&dir) {
            Ok(rd) => rd,
            Err(err) => {
                return Ok(DesktopScanResult {
                    offline: true,
                    offline_reason: Some(format!("无法读取桌面目录: {err}")),
                    saved_item_count,
                    tracked_renames: Vec::new(),
                    recovery_backups: Vec::new(),
                    items: Vec::new(),
                });
            }
        };

        let mut recovery_backups: Vec<String> = Vec::new();
        let mut disk_entries: Vec<PathBuf> = Vec::new();
        for path in read_dir.filter_map(|res| res.ok().map(|e| e.path())) {
            let name = path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("")
                .to_string();
            let lower = name.to_ascii_lowercase();
            if lower.ends_with(".orbitpart") {
                continue;
            }
            if lower.ends_with(".orbitbak") {
                // Read-only discovery: report historical backups for manual inspection without touching them.
                recovery_backups.push(name);
                continue;
            }
            disk_entries.push(path);
        }
        recovery_backups.sort();
        disk_entries.sort_by(|a, b| a.file_name().cmp(&b.file_name()));

        let settings = self.load_settings();
        let (def_w, def_h) = Self::default_grid_viewport();
        let (max_cols, max_rows) = Self::grid_dimensions(&settings, def_w, def_h);

        let mut file_rows: Vec<DbItemRow> = Vec::new();
        let mut ref_rows: Vec<DbItemRow> = Vec::new();
        for row in db_rows {
            if row.is_ref {
                ref_rows.push(row);
            } else {
                file_rows.push(row);
            }
        }

        let mut exact_idx: HashMap<String, usize> = HashMap::new();
        let mut lower_idx: HashMap<String, usize> = HashMap::new();
        for (idx, row) in file_rows.iter().enumerate() {
            exact_idx.insert(row.entry_key.clone(), idx);
            lower_idx.insert(row.entry_key.to_lowercase(), idx);
        }

        let mut matched_db: HashSet<usize> = HashSet::new();
        struct DiskMeta {
            name: String,
            path: PathBuf,
            is_dir: bool,
            size_bytes: u64,
            modified_ms: u64,
            ext: String,
            identity: Option<FileIdentity>,
            matched_row: Option<DbItemRow>,
        }
        let mut metas: Vec<DiskMeta> = Vec::with_capacity(disk_entries.len());
        let mut fid_updates: Vec<(String, Option<String>, FileIdentity, u64)> = Vec::new(); // (new_key, old_key_if_renamed, fid, size)

        for path in disk_entries {
            let name = path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or_default()
                .to_string();
            let meta = fs::metadata(&path).ok();
            let is_dir = meta.as_ref().is_some_and(|m| m.is_dir());
            let size_bytes = if is_dir {
                0
            } else {
                meta.as_ref().map_or(0, |m| m.len())
            };
            let modified_ms = meta.as_ref().map_or(0, modified_ms_of);
            let ext = if is_dir {
                String::new()
            } else {
                path.extension()
                    .and_then(|e| e.to_str())
                    .unwrap_or("")
                    .to_ascii_lowercase()
            };
            let identity = query_file_identity(&path);

            let row_idx = exact_idx
                .get(&name)
                .copied()
                .or_else(|| lower_idx.get(&name.to_lowercase()).copied())
                .filter(|idx| !matched_db.contains(idx));
            let matched_row = row_idx.map(|idx| {
                matched_db.insert(idx);
                let row = file_rows[idx].clone();
                if let Some(fid) = identity {
                    if row.volume_serial != Some(fid.volume_serial)
                        || row.file_index != Some(fid.file_index)
                        || row.entry_key != name
                        || row.file_size != size_bytes
                    {
                        let old_key = if row.entry_key != name {
                            Some(row.entry_key.clone())
                        } else {
                            None
                        };
                        fid_updates.push((name.clone(), old_key, fid, size_bytes));
                    }
                }
                row
            });

            metas.push(DiskMeta {
                name,
                path,
                is_dir,
                size_bytes,
                modified_ms,
                ext,
                identity,
                matched_row,
            });
        }

        // External rename tracking via NTFS (volume_serial, file_index).
        let mut unmatched_by_fid: HashMap<FileIdentity, usize> = HashMap::new();
        for (idx, row) in file_rows.iter().enumerate() {
            if matched_db.contains(&idx) {
                continue;
            }
            if let (Some(vol), Some(fidx)) = (row.volume_serial, row.file_index) {
                if fidx != 0 {
                    unmatched_by_fid.insert(
                        FileIdentity {
                            volume_serial: vol,
                            file_index: fidx,
                        },
                        idx,
                    );
                }
            }
        }

        let mut tracked_renames: Vec<(String, String)> = Vec::new();
        for meta in &mut metas {
            if meta.matched_row.is_some() {
                continue;
            }
            let Some(fid) = meta.identity else {
                continue;
            };
            if let Some(db_idx) = unmatched_by_fid.remove(&fid) {
                let row = file_rows[db_idx].clone();
                matched_db.insert(db_idx);
                tracked_renames.push((row.entry_key.clone(), meta.name.clone()));
                fid_updates.push((
                    meta.name.clone(),
                    Some(row.entry_key.clone()),
                    fid,
                    meta.size_bytes,
                ));
                meta.matched_row = Some(row);
            }
        }

        // Compute occupied cells/positions for any truly new files without saved coordinates.
        let mut occupied_cells: HashSet<(i32, i32)> = HashSet::new();
        for meta in &metas {
            if let Some(ref row) = meta.matched_row {
                let cell = snap_to_nearest_free_cell(
                    row.x,
                    row.y,
                    &occupied_cells,
                    max_cols,
                    max_rows,
                    &settings,
                );
                occupied_cells.insert(cell);
            }
        }
        for rrow in &ref_rows {
            let cell = snap_to_nearest_free_cell(
                rrow.x,
                rrow.y,
                &occupied_cells,
                max_cols,
                max_rows,
                &settings,
            );
            occupied_cells.insert(cell);
        }

        let mut new_item_inserts: Vec<(String, f64, f64, Option<FileIdentity>, u64)> = Vec::new();
        let mut items: Vec<DesktopItemView> = Vec::with_capacity(metas.len() + ref_rows.len());

        for meta in metas {
            let (x, y) = if let Some(ref row) = meta.matched_row {
                (row.x, row.y)
            } else {
                let cell = snap_to_nearest_free_cell(
                    settings.grid_origin_x,
                    settings.grid_origin_y,
                    &occupied_cells,
                    max_cols,
                    max_rows,
                    &settings,
                );
                occupied_cells.insert(cell);
                let pos = cell_to_position(cell.0, cell.1, &settings);
                new_item_inserts.push((
                    meta.name.clone(),
                    pos.x,
                    pos.y,
                    meta.identity,
                    meta.size_bytes,
                ));
                (pos.x, pos.y)
            };

            let icon_data_url = self.load_icon(&meta.path, meta.modified_ms, meta.size_bytes);
            items.push(DesktopItemView {
                id: format!("file:{}", meta.name),
                name: meta.name,
                path: meta.path.to_string_lossy().to_string(),
                is_dir: meta.is_dir,
                is_ref: false,
                missing: false,
                ext: meta.ext,
                size_bytes: meta.size_bytes,
                modified_ms: meta.modified_ms,
                x,
                y,
                icon_data_url,
            });
        }

        // Persist identity updates, tracked renames, and newly discovered file coordinates in one transaction.
        if !fid_updates.is_empty() || !new_item_inserts.is_empty() {
            let now = now_ms() as i64;
            if let Ok(mut conn) = self.conn.lock() {
                if let Ok(tx) = conn.transaction() {
                    for (new_key, old_key, fid, size) in fid_updates {
                        if let Some(old) = old_key {
                            let _ = tx.execute(
                                "UPDATE file_desktop_items
                                 SET entry_key = ?1, volume_serial = ?2, file_index = ?3, file_size = ?4, updated_at = ?5
                                 WHERE desktop_id = ?6 AND entry_key = ?7",
                                params![
                                    new_key,
                                    fid.volume_serial as i64,
                                    fid.file_index as i64,
                                    size as i64,
                                    now,
                                    desktop_id,
                                    old
                                ],
                            );
                        } else {
                            let _ = tx.execute(
                                "UPDATE file_desktop_items
                                 SET volume_serial = ?1, file_index = ?2, file_size = ?3, updated_at = ?4
                                 WHERE desktop_id = ?5 AND entry_key = ?6",
                                params![
                                    fid.volume_serial as i64,
                                    fid.file_index as i64,
                                    size as i64,
                                    now,
                                    desktop_id,
                                    new_key
                                ],
                            );
                        }
                    }
                    for (key, x, y, fid, size) in new_item_inserts {
                        let vol = fid.map(|f| f.volume_serial as i64);
                        let fidx = fid.map(|f| f.file_index as i64);
                        let _ = tx.execute(
                            "INSERT OR IGNORE INTO file_desktop_items
                             (desktop_id, entry_key, is_ref, x, y, volume_serial, file_index, file_size, updated_at)
                             VALUES (?1, ?2, 0, ?3, ?4, ?5, ?6, ?7, ?8)",
                            params![desktop_id, key, x, y, vol, fidx, size as i64, now],
                        );
                    }
                    let _ = tx.commit();
                }
            }
        }

        for (old_name, new_name) in &tracked_renames {
            self.append_event(
                "external_rename_tracked",
                format!("{desktop_id}: {old_name} -> {new_name} (已保留原坐标)"),
            );
        }

        for rrow in ref_rows {
            let target_path = Path::new(&rrow.ref_path);
            let exists = target_path.exists();
            let meta = if exists {
                fs::metadata(target_path).ok()
            } else {
                None
            };
            let modified_ms = meta.as_ref().map_or(0, modified_ms_of);
            let size_bytes = if rrow.ref_is_dir {
                0
            } else {
                meta.as_ref().map_or(0, |m| m.len())
            };
            let ext = if rrow.ref_is_dir {
                String::new()
            } else {
                target_path
                    .extension()
                    .and_then(|e| e.to_str())
                    .unwrap_or("")
                    .to_ascii_lowercase()
            };
            items.push(DesktopItemView {
                id: rrow.entry_key,
                name: rrow.ref_name,
                path: rrow.ref_path.clone(),
                is_dir: rrow.ref_is_dir,
                is_ref: true,
                missing: !exists,
                ext,
                size_bytes,
                modified_ms,
                x: rrow.x,
                y: rrow.y,
                icon_data_url: if exists {
                    self.load_icon(target_path, modified_ms, size_bytes)
                } else {
                    None
                },
            });
        }

        Ok(DesktopScanResult {
            offline: false,
            offline_reason: None,
            saved_item_count,
            tracked_renames,
            recovery_backups,
            items,
        })
    }

    pub fn list_items(&self, desktop_id: &str) -> Result<Vec<DesktopItemView>, String> {
        Ok(self.scan_desktop(desktop_id)?.items)
    }

    fn grid_dimensions(settings: &LabSettings, viewport_w: f64, viewport_h: f64) -> (i32, i32) {
        let cols = ((viewport_w - settings.grid_origin_x) / settings.grid_cell_w).floor() as i32;
        let rows = ((viewport_h - settings.grid_origin_y) / settings.grid_cell_h).floor() as i32;
        (cols.max(4), rows.max(4))
    }

    fn default_grid_viewport() -> (f64, f64) {
        #[cfg(windows)]
        {
            let wa = super::host::primary_work_area();
            let w = (wa.right - wa.left) as f64;
            let h = (wa.bottom - wa.top) as f64;
            if w > 300.0 && h > 300.0 {
                return (w, h);
            }
        }
        (1920.0, 1080.0)
    }

    pub fn update_positions(
        &self,
        desktop_id: &str,
        updates: HashMap<String, IconPosition>,
    ) -> Result<(), String> {
        self.update_positions_with_viewport(desktop_id, updates, None, None)
    }

    pub fn update_positions_with_viewport(
        &self,
        desktop_id: &str,
        updates: HashMap<String, IconPosition>,
        viewport_w: Option<f64>,
        viewport_h: Option<f64>,
    ) -> Result<(), String> {
        let _ = self.desktop_dir(desktop_id)?;
        let settings = self.load_settings();

        let normalized: HashMap<String, IconPosition> = updates
            .into_iter()
            .map(|(k, v)| (k.strip_prefix("file:").unwrap_or(&k).to_string(), v))
            .collect();

        let final_positions: Vec<(String, IconPosition)> =
            if settings.layout_mode == LayoutMode::Grid {
                let (def_w, def_h) = Self::default_grid_viewport();
                let vw = viewport_w.filter(|v| *v > 200.0).unwrap_or(def_w);
                let vh = viewport_h.filter(|v| *v > 200.0).unwrap_or(def_h);
                let (max_cols, max_rows) = Self::grid_dimensions(&settings, vw, vh);

                let current_items = self.list_items(desktop_id)?;
                let mut occupied: HashSet<(i32, i32)> = HashSet::new();
                for item in &current_items {
                    let key = item.id.strip_prefix("file:").unwrap_or(&item.id);
                    if normalized.contains_key(key) {
                        continue;
                    }
                    let cell = snap_to_nearest_free_cell(
                        item.x, item.y, &occupied, max_cols, max_rows, &settings,
                    );
                    occupied.insert(cell);
                }

                let mut ordered: Vec<(String, IconPosition)> = normalized.into_iter().collect();
                ordered.sort_by(|a, b| {
                    a.1.x
                        .partial_cmp(&b.1.x)
                        .unwrap_or(std::cmp::Ordering::Equal)
                        .then_with(|| {
                            a.1.y
                                .partial_cmp(&b.1.y)
                                .unwrap_or(std::cmp::Ordering::Equal)
                        })
                        .then_with(|| a.0.cmp(&b.0))
                });

                ordered
                    .into_iter()
                    .map(|(key, pos)| {
                        let (col, row) = snap_to_nearest_free_cell(
                            pos.x, pos.y, &occupied, max_cols, max_rows, &settings,
                        );
                        occupied.insert((col, row));
                        (key, cell_to_position(col, row, &settings))
                    })
                    .collect()
            } else {
                normalized.into_iter().collect()
            };

        let now = now_ms() as i64;
        let mut conn = self.conn.lock().map_err(|e| e.to_string())?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        for (key, pos) in final_positions {
            let updated = tx
                .execute(
                    "UPDATE file_desktop_items SET x = ?1, y = ?2, updated_at = ?3
                     WHERE desktop_id = ?4 AND entry_key = ?5",
                    params![pos.x, pos.y, now, desktop_id, key],
                )
                .map_err(|e| format!("更新坐标失败: {e}"))?;
            if updated == 0 {
                tx.execute(
                    "INSERT INTO file_desktop_items (desktop_id, entry_key, is_ref, x, y, updated_at)
                     VALUES (?1, ?2, 0, ?3, ?4, ?5)",
                    params![desktop_id, key, pos.x, pos.y, now],
                )
                .map_err(|e| format!("写入坐标失败: {e}"))?;
            }
        }
        tx.commit().map_err(|e| format!("提交坐标事务失败: {e}"))
    }

    pub fn align_desktop_to_grid(
        &self,
        desktop_id: &str,
        viewport_w: f64,
        viewport_h: f64,
        compact: bool,
    ) -> Result<(), String> {
        let _ = self.desktop_dir(desktop_id)?;
        let settings = self.load_settings();
        let (max_cols, max_rows) = Self::grid_dimensions(&settings, viewport_w, viewport_h);
        let mut items = self.list_items(desktop_id)?;
        if items.is_empty() {
            return Ok(());
        }

        let updates: Vec<(String, IconPosition)> = if compact {
            items.sort_by(|a, b| {
                a.is_dir
                    .cmp(&b.is_dir)
                    .reverse()
                    .then_with(|| a.name.cmp(&b.name))
            });
            items
                .into_iter()
                .enumerate()
                .map(|(idx, item)| {
                    let col = (idx as i32) / max_rows;
                    let row = (idx as i32) % max_rows;
                    let key = item
                        .id
                        .strip_prefix("file:")
                        .unwrap_or(&item.id)
                        .to_string();
                    (key, cell_to_position(col.min(max_cols - 1), row, &settings))
                })
                .collect()
        } else {
            items.sort_by(|a, b| {
                a.x.partial_cmp(&b.x)
                    .unwrap_or(std::cmp::Ordering::Equal)
                    .then_with(|| a.y.partial_cmp(&b.y).unwrap_or(std::cmp::Ordering::Equal))
                    .then_with(|| a.name.cmp(&b.name))
            });
            let mut occupied: HashSet<(i32, i32)> = HashSet::new();
            items
                .into_iter()
                .map(|item| {
                    let (col, row) = snap_to_nearest_free_cell(
                        item.x, item.y, &occupied, max_cols, max_rows, &settings,
                    );
                    occupied.insert((col, row));
                    let key = item
                        .id
                        .strip_prefix("file:")
                        .unwrap_or(&item.id)
                        .to_string();
                    (key, cell_to_position(col, row, &settings))
                })
                .collect()
        };

        let now = now_ms() as i64;
        let mut conn = self.conn.lock().map_err(|e| e.to_string())?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        for (key, pos) in updates {
            let _ = tx.execute(
                "UPDATE file_desktop_items SET x = ?1, y = ?2, updated_at = ?3
                 WHERE desktop_id = ?4 AND entry_key = ?5",
                params![pos.x, pos.y, now, desktop_id, key],
            );
        }
        tx.commit().map_err(|e| e.to_string())
    }

    pub fn sort_desktop_items(
        &self,
        desktop_id: &str,
        sort_by: &str,
        ascending: bool,
        viewport_w: f64,
        viewport_h: f64,
    ) -> Result<(), String> {
        let _ = self.desktop_dir(desktop_id)?;
        let settings = self.load_settings();
        let (max_cols, max_rows) = Self::grid_dimensions(&settings, viewport_w, viewport_h);
        let mut items = self.list_items(desktop_id)?;
        if items.is_empty() {
            return Ok(());
        }

        items.sort_by(|a, b| {
            // Keep folders grouped first (standard Windows Explorer convention)
            let dir_ord = b.is_dir.cmp(&a.is_dir);
            if dir_ord != std::cmp::Ordering::Equal {
                return dir_ord;
            }
            let primary = match sort_by {
                "size" => a.size_bytes.cmp(&b.size_bytes),
                "type" => a
                    .ext
                    .to_ascii_lowercase()
                    .cmp(&b.ext.to_ascii_lowercase())
                    .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())),
                "modified" => a.modified_ms.cmp(&b.modified_ms),
                _ => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
            };
            let directed = if ascending {
                primary
            } else {
                primary.reverse()
            };
            directed.then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
        });

        let updates: Vec<(String, IconPosition)> = items
            .into_iter()
            .enumerate()
            .map(|(idx, item)| {
                let col = (idx as i32) / max_rows;
                let row = (idx as i32) % max_rows;
                let key = item
                    .id
                    .strip_prefix("file:")
                    .unwrap_or(&item.id)
                    .to_string();
                (key, cell_to_position(col.min(max_cols - 1), row, &settings))
            })
            .collect();

        let now = now_ms() as i64;
        let mut conn = self.conn.lock().map_err(|e| e.to_string())?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        for (key, pos) in updates {
            let _ = tx.execute(
                "UPDATE file_desktop_items SET x = ?1, y = ?2, updated_at = ?3
                 WHERE desktop_id = ?4 AND entry_key = ?5",
                params![pos.x, pos.y, now, desktop_id, key],
            );
        }
        tx.commit().map_err(|e| e.to_string())?;
        self.append_event(
            "sort_icons",
            format!("desktop={desktop_id} sort={sort_by} asc={ascending}"),
        );
        Ok(())
    }

    pub fn create_new_entry(
        &self,
        desktop_id: &str,
        kind: &str,
        x: Option<f64>,
        y: Option<f64>,
        viewport_w: f64,
        viewport_h: f64,
    ) -> Result<CreatedDesktopEntry, String> {
        let dir = self.desktop_dir(desktop_id)?;
        if let Some(reason) = folder_offline_reason(&dir) {
            return Err(reason);
        }

        let (is_dir, default_name, template_bytes): (bool, &str, Option<&[u8]>) = match kind {
            "folder" => (true, "新建文件夹", None),
            "txt" => (false, "新建文本文档.txt", Some(b"")),
            "md" => (false, "新建文档.md", Some(b"")),
            "rtf" => (
                false,
                "新建 RTF 文档.rtf",
                Some(b"{\\rtf1\\ansi\\deff0}\r\n"),
            ),
            "html" => (
                false,
                "新建网页.html",
                Some(
                    "<!DOCTYPE html>\r\n<html lang=\"zh-CN\">\r\n<head>\r\n  <meta charset=\"UTF-8\">\r\n  <title>新建网页</title>\r\n</head>\r\n<body>\r\n  \r\n</body>\r\n</html>\r\n"
                        .as_bytes(),
                ),
            ),
            "ps1" => (false, "新建脚本.ps1", Some(b"")),
            other => return Err(format!("不支持的新建类型: {other}")),
        };

        let dest = fs_ops::unique_dest_path(&dir, default_name);
        if is_dir {
            fs::create_dir(&dest).map_err(|e| format!("创建文件夹失败: {e}"))?;
        } else {
            fs::write(&dest, template_bytes.unwrap_or(b""))
                .map_err(|e| format!("创建文件失败: {e}"))?;
        }

        let name = dest
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .ok_or_else(|| "无法获取新建项目名称".to_string())?;
        let settings = self.load_settings();
        let existing = self.list_items(desktop_id).unwrap_or_default();
        let vw = viewport_w.max(320.0);
        let vh = viewport_h.max(240.0);
        let (max_cols, max_rows) = Self::grid_dimensions(&settings, vw, vh);
        let desired_x = x.unwrap_or(20.0).clamp(8.0, (vw - 110.0).max(8.0));
        let desired_y = y.unwrap_or(48.0).clamp(8.0, (vh - 110.0).max(8.0));

        let pos = if settings.layout_mode == LayoutMode::Grid {
            let mut occupied: HashSet<(i32, i32)> = HashSet::new();
            for it in &existing {
                if it.id == format!("file:{name}") {
                    continue;
                }
                let cell =
                    snap_to_nearest_free_cell(it.x, it.y, &occupied, max_cols, max_rows, &settings);
                occupied.insert(cell);
            }
            let (col, row) = snap_to_nearest_free_cell(
                desired_x, desired_y, &occupied, max_cols, max_rows, &settings,
            );
            cell_to_position(col, row, &settings)
        } else {
            IconPosition {
                x: desired_x,
                y: desired_y,
            }
        };

        let fid = query_file_identity(&dest);
        let sz = fs::metadata(&dest).map(|m| m.len()).unwrap_or(0);
        let now = now_ms() as i64;
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO file_desktop_items
             (desktop_id, entry_key, is_ref, x, y, volume_serial, file_index, file_size, updated_at)
             VALUES (?1, ?2, 0, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT(desktop_id, entry_key) DO UPDATE SET
                x = excluded.x,
                y = excluded.y,
                volume_serial = COALESCE(excluded.volume_serial, volume_serial),
                file_index = COALESCE(excluded.file_index, file_index),
                file_size = excluded.file_size,
                updated_at = excluded.updated_at",
            params![
                desktop_id,
                name,
                pos.x,
                pos.y,
                fid.map(|f| f.volume_serial as i64),
                fid.map(|f| f.file_index as i64),
                sz as i64,
                now
            ],
        )
        .map_err(|e| format!("记录新建项目位置失败: {e}"))?;
        drop(conn);

        self.append_event("item_create", format!("{desktop_id}: {name} (kind={kind})"));
        Ok(CreatedDesktopEntry {
            id: format!("file:{name}"),
            name,
            path: fs_ops::strip_verbatim_prefix(&dest)
                .to_string_lossy()
                .to_string(),
            is_dir,
        })
    }

    pub fn place_existing_entries_near(
        &self,
        desktop_id: &str,
        names: &[String],
        x: Option<f64>,
        y: Option<f64>,
        viewport_w: f64,
        viewport_h: f64,
    ) -> Result<Option<CreatedDesktopEntry>, String> {
        if names.is_empty() {
            return Ok(None);
        }
        let dir = self.desktop_dir(desktop_id)?;
        let settings = self.load_settings();
        let existing = self.list_items(desktop_id).unwrap_or_default();
        let vw = viewport_w.max(320.0);
        let vh = viewport_h.max(240.0);
        let (max_cols, max_rows) = Self::grid_dimensions(&settings, vw, vh);
        let desired_x = x.unwrap_or(20.0).clamp(8.0, (vw - 110.0).max(8.0));
        let desired_y = y.unwrap_or(48.0).clamp(8.0, (vh - 110.0).max(8.0));

        let new_set: HashSet<&str> = names.iter().map(|s| s.as_str()).collect();
        let mut occupied: HashSet<(i32, i32)> = HashSet::new();
        for it in &existing {
            let key = it.id.strip_prefix("file:").unwrap_or(&it.id);
            if new_set.contains(key) {
                continue;
            }
            let cell =
                snap_to_nearest_free_cell(it.x, it.y, &occupied, max_cols, max_rows, &settings);
            occupied.insert(cell);
        }

        let now = now_ms() as i64;
        let mut first_created: Option<CreatedDesktopEntry> = None;
        let mut conn = self.conn.lock().map_err(|e| e.to_string())?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        for (idx, name) in names.iter().enumerate() {
            let full = dir.join(name);
            if !full.exists() {
                continue;
            }
            let pos = if settings.layout_mode == LayoutMode::Grid {
                let (col, row) = snap_to_nearest_free_cell(
                    desired_x, desired_y, &occupied, max_cols, max_rows, &settings,
                );
                occupied.insert((col, row));
                cell_to_position(col, row, &settings)
            } else {
                IconPosition {
                    x: (desired_x + (idx as f64) * 24.0).clamp(8.0, (vw - 110.0).max(8.0)),
                    y: (desired_y + (idx as f64) * 24.0).clamp(8.0, (vh - 110.0).max(8.0)),
                }
            };
            let fid = query_file_identity(&full);
            let meta = fs::metadata(&full).ok();
            let sz = meta.as_ref().map(|m| m.len()).unwrap_or(0);
            let is_dir = meta.as_ref().is_some_and(|m| m.is_dir());
            let _ = tx.execute(
                "INSERT INTO file_desktop_items
                 (desktop_id, entry_key, is_ref, x, y, volume_serial, file_index, file_size, updated_at)
                 VALUES (?1, ?2, 0, ?3, ?4, ?5, ?6, ?7, ?8)
                 ON CONFLICT(desktop_id, entry_key) DO UPDATE SET
                    x = excluded.x,
                    y = excluded.y,
                    volume_serial = COALESCE(excluded.volume_serial, volume_serial),
                    file_index = COALESCE(excluded.file_index, file_index),
                    file_size = excluded.file_size,
                    updated_at = excluded.updated_at",
                params![
                    desktop_id,
                    name,
                    pos.x,
                    pos.y,
                    fid.map(|f| f.volume_serial as i64),
                    fid.map(|f| f.file_index as i64),
                    sz as i64,
                    now
                ],
            );
            if first_created.is_none() {
                first_created = Some(CreatedDesktopEntry {
                    id: format!("file:{name}"),
                    name: name.clone(),
                    path: fs_ops::strip_verbatim_prefix(&full)
                        .to_string_lossy()
                        .to_string(),
                    is_dir,
                });
            }
        }
        tx.commit().map_err(|e| e.to_string())?;
        Ok(first_created)
    }

    pub fn move_items_into_folder(
        &self,
        desktop_id: &str,
        target_folder_id: &str,
        item_ids: &[String],
        copy_mode: bool,
    ) -> Result<MoveIntoFolderReport, String> {
        let dir = self.desktop_dir(desktop_id)?;
        if let Some(reason) = folder_offline_reason(&dir) {
            return Err(reason);
        }
        let all_items = self.list_items(desktop_id)?;
        let target_item = all_items
            .iter()
            .find(|it| it.id == target_folder_id)
            .ok_or_else(|| "目标文件夹不存在".to_string())?;
        if !target_item.is_dir {
            return Err("目标项目不是文件夹".to_string());
        }
        let target_dir = fs_ops::strip_verbatim_prefix(Path::new(&target_item.path));
        if !target_dir.exists() || !target_dir.is_dir() {
            return Err(format!("目标文件夹不可访问: {}", target_dir.display()));
        }

        let mut moved = 0usize;
        let mut copied = 0usize;
        let mut skipped = 0usize;
        let mut moved_records = Vec::new();
        let mut removed_keys = Vec::new();
        let mut errors = Vec::new();

        for item_id in item_ids {
            if item_id == target_folder_id {
                skipped += 1;
                continue;
            }
            let Some(item) = all_items.iter().find(|it| &it.id == item_id) else {
                skipped += 1;
                continue;
            };
            if item.is_ref {
                skipped += 1;
                continue;
            }
            let src = fs_ops::strip_verbatim_prefix(Path::new(&item.path));
            if !src.exists() {
                skipped += 1;
                continue;
            }
            let res = if copy_mode {
                fs_ops::copy_entry_keep_both(&src, &target_dir, &item.name)
            } else {
                fs_ops::move_entry_keep_both(&src, &target_dir, &item.name)
            };
            match res {
                Ok((dest_path, _bytes)) => {
                    if copy_mode {
                        copied += 1;
                    } else {
                        moved += 1;
                        self.invalidate_icon_cache_for(&src);
                        if let Some(key) = item_id.strip_prefix("file:") {
                            removed_keys.push(key.to_string());
                        }
                        moved_records.push(MovedIntoFolderRecord {
                            name: item.name.clone(),
                            dest_path: fs_ops::strip_verbatim_prefix(&dest_path)
                                .to_string_lossy()
                                .to_string(),
                        });
                    }
                }
                Err(err) => {
                    errors.push(format!("{}: {err}", item.name));
                }
            }
        }

        if !removed_keys.is_empty() {
            let mut conn = self.conn.lock().map_err(|e| e.to_string())?;
            let tx = conn.transaction().map_err(|e| e.to_string())?;
            for key in &removed_keys {
                let _ = tx.execute(
                    "DELETE FROM file_desktop_items WHERE desktop_id = ?1 AND entry_key = ?2",
                    params![desktop_id, key],
                );
            }
            let _ = tx.commit();
        }

        self.append_event(
            "drop_into_folder",
            format!(
                "desktop={desktop_id} target={} copy={copy_mode} moved={moved} copied={copied} skipped={skipped}",
                target_item.name
            ),
        );

        Ok(MoveIntoFolderReport {
            target_name: target_item.name.clone(),
            moved,
            copied,
            skipped,
            moved_records,
            errors,
        })
    }

    pub fn rename_item(
        &self,
        desktop_id: &str,
        item_id: &str,
        new_name: &str,
    ) -> Result<String, String> {
        let trimmed = new_name.trim();
        validate_file_name(trimmed)?;
        let dir = self.desktop_dir(desktop_id)?;
        if let Some(reason) = folder_offline_reason(&dir) {
            return Err(reason);
        }

        if let Some(old_name) = item_id.strip_prefix("file:") {
            let src = dir.join(old_name);
            if !src.exists() {
                return Err(format!("文件不存在: {old_name}"));
            }
            if old_name == trimmed {
                return Ok(item_id.to_string());
            }
            let dest = dir.join(trimmed);
            let only_case_change = old_name.eq_ignore_ascii_case(trimmed);
            if !only_case_change && dest.exists() {
                return Err(format!("当前桌面已存在同名项目“{trimmed}”"));
            }
            // Newly created folders on Windows can be briefly held by Shell/Defender/Search Indexer
            // (os error 5 ACCESS_DENIED or 32 SHARING_VIOLATION). Retry with short backoff.
            let retry_delays_ms = [25u64, 50, 80, 120, 160, 200, 250];
            let mut rename_err: Option<std::io::Error> = None;
            for attempt in 0..=retry_delays_ms.len() {
                match fs::rename(&src, &dest) {
                    Ok(()) => {
                        rename_err = None;
                        break;
                    }
                    Err(err) => {
                        let is_transient =
                            matches!(err.raw_os_error(), Some(5) | Some(32) | Some(33))
                                || err.kind() == std::io::ErrorKind::PermissionDenied;
                        if is_transient && attempt < retry_delays_ms.len() {
                            std::thread::sleep(std::time::Duration::from_millis(
                                retry_delays_ms[attempt],
                            ));
                            continue;
                        }
                        rename_err = Some(err);
                        break;
                    }
                }
            }
            if let Some(err) = rename_err {
                return Err(format!("重命名失败: {err}"));
            }
            self.invalidate_icon_cache_for(&src);
            let fid = query_file_identity(&dest);
            let now = now_ms() as i64;
            let mut conn = self.conn.lock().map_err(|e| e.to_string())?;
            let tx = conn.transaction().map_err(|e| e.to_string())?;
            let vol = fid.map(|f| f.volume_serial as i64);
            let fidx = fid.map(|f| f.file_index as i64);
            if !only_case_change {
                // Remove any stale coordinate row left behind by a previously deleted item of the same name
                // so updating entry_key never fails with UNIQUE constraint failed.
                let _ = tx.execute(
                    "DELETE FROM file_desktop_items WHERE desktop_id = ?1 AND entry_key = ?2",
                    params![desktop_id, trimmed],
                );
            }
            let updated = tx
                .execute(
                    "UPDATE file_desktop_items
                     SET entry_key = ?1, volume_serial = COALESCE(?2, volume_serial), file_index = COALESCE(?3, file_index), updated_at = ?4
                     WHERE desktop_id = ?5 AND entry_key = ?6",
                    params![trimmed, vol, fidx, now, desktop_id, old_name],
                )
                .map_err(|e| format!("同步重命名记录失败: {e}"))?;
            if updated == 0 {
                let sz = fs::metadata(&dest).map(|m| m.len()).unwrap_or(0);
                let _ = tx.execute(
                    "INSERT OR REPLACE INTO file_desktop_items
                     (desktop_id, entry_key, is_ref, x, y, volume_serial, file_index, file_size, updated_at)
                     VALUES (?1, ?2, 0, 20.0, 48.0, ?3, ?4, ?5, ?6)",
                    params![desktop_id, trimmed, vol, fidx, sz as i64, now],
                );
            }
            tx.commit()
                .map_err(|e| format!("提交重命名记录失败: {e}"))?;
            drop(conn);
            self.append_event(
                "item_rename",
                format!("{desktop_id}: {old_name} -> {trimmed}"),
            );
            Ok(format!("file:{trimmed}"))
        } else {
            let now = now_ms() as i64;
            let conn = self.conn.lock().map_err(|e| e.to_string())?;
            let changed = conn
                .execute(
                    "UPDATE file_desktop_items SET ref_name = ?1, updated_at = ?2
                     WHERE desktop_id = ?3 AND entry_key = ?4 AND is_ref = 1",
                    params![trimmed, now, desktop_id, item_id],
                )
                .map_err(|e| format!("重命名快捷入口失败: {e}"))?;
            drop(conn);
            if changed == 0 {
                return Err("未找到对应的快捷入口".to_string());
            }
            self.append_event(
                "ref_rename",
                format!("{desktop_id}: {item_id} -> {trimmed}"),
            );
            Ok(item_id.to_string())
        }
    }

    pub fn invalidate_pending_deletes_for_desktop(&self, desktop_id: &str) {
        if let Ok(mut map) = self.pending_perm_deletes.lock() {
            map.retain(|_, v| v.desktop_id != desktop_id);
        }
    }

    pub fn invalidate_pending_delete_token(&self, token: &str) {
        if let Ok(mut map) = self.pending_perm_deletes.lock() {
            map.remove(token);
        }
    }

    pub fn delete_items(
        &self,
        desktop_id: &str,
        item_ids: &[String],
        allow_permanent: bool,
    ) -> Result<DeleteItemsReport, String> {
        if allow_permanent {
            return Err("永久删除必须使用有效的一次性确认令牌（拒绝无校验删除）".to_string());
        }
        self.delete_items_with_recycler(desktop_id, item_ids, false, None, fs_ops::recycle_path)
    }

    pub fn confirm_permanent_delete(
        &self,
        desktop_id: &str,
        item_ids: &[String],
        confirm_token: &str,
    ) -> Result<DeleteItemsReport, String> {
        self.delete_items_with_recycler(
            desktop_id,
            item_ids,
            true,
            Some(confirm_token),
            fs_ops::recycle_path,
        )
    }

    fn delete_items_with_recycler<F>(
        &self,
        desktop_id: &str,
        item_ids: &[String],
        allow_permanent: bool,
        confirm_token: Option<&str>,
        recycler: F,
    ) -> Result<DeleteItemsReport, String>
    where
        F: Fn(&Path) -> Result<RecycleOutcome, String>,
    {
        let dir = self.desktop_dir(desktop_id)?;
        let current_folder_key = canonical_folder_key(&dir);
        let mut report = DeleteItemsReport {
            desktop_id: desktop_id.to_string(),
            permanent_confirm_token: None,
            recycled: Vec::new(),
            removed_refs: Vec::new(),
            permanently_deleted: Vec::new(),
            failed: Vec::new(),
        };

        if allow_permanent {
            let token = confirm_token
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| "永久删除缺少一次性确认令牌".to_string())?;
            let now = now_ms();
            let pending = {
                let mut map = self
                    .pending_perm_deletes
                    .lock()
                    .map_err(|e| e.to_string())?;
                map.retain(|_, v| now.saturating_sub(v.created_at_ms) <= PERM_DELETE_TOKEN_TTL_MS);
                map.remove(token)
            }
            .ok_or_else(|| {
                "永久删除确认已失效（可能已切换桌面、重新定位目录、超时或已使用）".to_string()
            })?;

            if pending.desktop_id != desktop_id {
                return Err("永久删除确认令牌属于其他桌面，已拒绝跨桌面删除".to_string());
            }
            if pending.folder_canonical_key != current_folder_key {
                return Err("目标桌面目录已重新定位或变更，已取消永久删除".to_string());
            }
            if let Some(reason) = folder_offline_reason(&dir) {
                return Err(reason);
            }

            for item_id in item_ids {
                let Some(name) = item_id.strip_prefix("file:") else {
                    continue;
                };
                let Some(target) = pending.targets.get(item_id) else {
                    report.failed.push(DeleteItemFailure {
                        item_id: item_id.clone(),
                        name: name.to_string(),
                        path: dir.join(name).to_string_lossy().to_string(),
                        needs_permanent_confirm: false,
                        error: "该文件不在原永久删除确认名单中，已跳过".to_string(),
                    });
                    continue;
                };
                let path = dir.join(name);
                if !path.exists() {
                    report.failed.push(DeleteItemFailure {
                        item_id: item_id.clone(),
                        name: name.to_string(),
                        path: path.to_string_lossy().to_string(),
                        needs_permanent_confirm: false,
                        error: "目标文件已不存在，未执行删除".to_string(),
                    });
                    continue;
                }
                let Ok(meta) = fs::symlink_metadata(&path) else {
                    report.failed.push(DeleteItemFailure {
                        item_id: item_id.clone(),
                        name: name.to_string(),
                        path: path.to_string_lossy().to_string(),
                        needs_permanent_confirm: false,
                        error: "无法读取目标文件元数据，已取消永久删除".to_string(),
                    });
                    continue;
                };
                if meta.is_dir() {
                    report.failed.push(DeleteItemFailure {
                        item_id: item_id.clone(),
                        name: name.to_string(),
                        path: path.to_string_lossy().to_string(),
                        needs_permanent_confirm: false,
                        error: "目标已变为文件夹，禁止永久删除".to_string(),
                    });
                    continue;
                }
                let cur_path_key = canonical_folder_key(&path);
                let cur_identity = query_file_identity(&path);
                let cur_size = meta.len();
                let cur_modified = modified_ms_of(&meta);
                if cur_path_key != target.canonical_path
                    || cur_identity != target.identity
                    || cur_size != target.size_bytes
                    || cur_modified != target.modified_ms
                {
                    report.failed.push(DeleteItemFailure {
                        item_id: item_id.clone(),
                        name: name.to_string(),
                        path: path.to_string_lossy().to_string(),
                        needs_permanent_confirm: false,
                        error: "目标文件已被替换或修改，已取消永久删除".to_string(),
                    });
                    continue;
                }
                match fs_ops::permanent_delete_path(&path) {
                    Ok(()) => {
                        self.invalidate_icon_cache_for(&path);
                        let _ = self.delete_item_row(desktop_id, name);
                        report.permanently_deleted.push(name.to_string());
                    }
                    Err(err) => report.failed.push(DeleteItemFailure {
                        item_id: item_id.clone(),
                        name: name.to_string(),
                        path: path.to_string_lossy().to_string(),
                        needs_permanent_confirm: false,
                        error: err,
                    }),
                }
            }

            self.append_event(
                "delete_items_permanent",
                format!(
                    "desktop={desktop_id} permanent={} failed={}",
                    report.permanently_deleted.len(),
                    report.failed.len()
                ),
            );
            return Ok(report);
        }

        let mut confirm_targets: HashMap<String, PendingDeleteTarget> = HashMap::new();
        for item_id in item_ids {
            if let Some(name) = item_id.strip_prefix("file:") {
                if let Some(reason) = folder_offline_reason(&dir) {
                    report.failed.push(DeleteItemFailure {
                        item_id: item_id.clone(),
                        name: name.to_string(),
                        path: dir.join(name).to_string_lossy().to_string(),
                        needs_permanent_confirm: false,
                        error: reason,
                    });
                    continue;
                }
                let path = dir.join(name);
                if !path.exists() {
                    let _ = self.delete_item_row(desktop_id, name);
                    continue;
                }
                match recycler(&path) {
                    Ok(RecycleOutcome::Recycled) => {
                        self.invalidate_icon_cache_for(&path);
                        let _ = self.delete_item_row(desktop_id, name);
                        report.recycled.push(name.to_string());
                    }
                    Ok(RecycleOutcome::CannotRecycle(reason)) => {
                        let meta = fs::symlink_metadata(&path).ok();
                        let can_confirm_perm = meta.as_ref().is_some_and(|m| !m.is_dir());
                        if can_confirm_perm {
                            let m = meta.unwrap();
                            confirm_targets.insert(
                                item_id.clone(),
                                PendingDeleteTarget {
                                    canonical_path: canonical_folder_key(&path),
                                    identity: query_file_identity(&path),
                                    size_bytes: m.len(),
                                    modified_ms: modified_ms_of(&m),
                                },
                            );
                        }
                        report.failed.push(DeleteItemFailure {
                            item_id: item_id.clone(),
                            name: name.to_string(),
                            path: path.to_string_lossy().to_string(),
                            needs_permanent_confirm: can_confirm_perm,
                            error: reason,
                        });
                    }
                    Err(err) => {
                        report.failed.push(DeleteItemFailure {
                            item_id: item_id.clone(),
                            name: name.to_string(),
                            path: path.to_string_lossy().to_string(),
                            needs_permanent_confirm: false,
                            error: err,
                        });
                    }
                }
            } else {
                // Virtual ref: ONLY delete DB record, never delete target file/folder!
                if self.delete_item_row(desktop_id, item_id).is_ok() {
                    report.removed_refs.push(item_id.clone());
                }
            }
        }

        if !confirm_targets.is_empty() {
            let now = now_ms();
            let seq = self.perm_delete_seq.fetch_add(1, Ordering::Relaxed);
            let token = format!("pdel-{now}-{seq}");
            if let Ok(mut map) = self.pending_perm_deletes.lock() {
                map.retain(|_, v| now.saturating_sub(v.created_at_ms) <= PERM_DELETE_TOKEN_TTL_MS);
                map.insert(
                    token.clone(),
                    PendingPermanentDelete {
                        desktop_id: desktop_id.to_string(),
                        folder_canonical_key: current_folder_key,
                        created_at_ms: now,
                        targets: confirm_targets,
                    },
                );
            }
            report.permanent_confirm_token = Some(token);
        }

        self.append_event(
            "delete_items",
            format!(
                "desktop={desktop_id} recycled={} removed_refs={} permanent={} failed={}",
                report.recycled.len(),
                report.removed_refs.len(),
                report.permanently_deleted.len(),
                report.failed.len()
            ),
        );
        Ok(report)
    }

    fn delete_item_row(&self, desktop_id: &str, entry_key: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "DELETE FROM file_desktop_items WHERE desktop_id = ?1 AND entry_key = ?2",
            params![desktop_id, entry_key],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn detect_conflicts(
        &self,
        desktop_id: &str,
        paths: &[PathBuf],
    ) -> Result<Vec<ConflictEntry>, String> {
        let dir = self.desktop_dir(desktop_id)?;
        if folder_offline_reason(&dir).is_some() {
            return Ok(Vec::new());
        }
        let dir_key = canonical_folder_key(&dir);
        let mut conflicts = Vec::new();
        for src in paths {
            if !src.exists() || should_default_reference(src, src.is_dir()) {
                continue;
            }
            if let Some(parent) = src.parent() {
                if canonical_folder_key(parent) == dir_key {
                    continue;
                }
            }
            let Some(name) = src.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            let dest = dir.join(name);
            if let Ok(dest_meta) = fs::symlink_metadata(&dest) {
                let src_is_dir = fs::symlink_metadata(src).is_ok_and(|m| m.is_dir());
                let dest_is_dir = dest_meta.is_dir();
                let src_size = fs::metadata(src).map(|m| m.len()).unwrap_or(0);
                let dest_size = if dest_is_dir { 0 } else { dest_meta.len() };
                conflicts.push(ConflictEntry {
                    name: name.to_string(),
                    src_path: src.to_string_lossy().to_string(),
                    dest_path: dest.to_string_lossy().to_string(),
                    src_size,
                    dest_size,
                    dest_is_dir,
                    type_mismatch: dest_is_dir != src_is_dir,
                });
            }
        }
        Ok(conflicts)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn apply_transfer_batch<F>(
        &self,
        job_id: &str,
        desktop_id: &str,
        paths: &[PathBuf],
        drop_x: f64,
        drop_y: f64,
        mode: TransferMode,
        conflict_policy: ConflictPolicy,
        cancel_flag: &AtomicBool,
        chunk_delay_ms: u64,
        mut on_progress: F,
    ) -> Result<TransferProgressPayload, String>
    where
        F: FnMut(&TransferProgressPayload),
    {
        let dir = self.desktop_dir(desktop_id)?;
        if let Some(reason) = folder_offline_reason(&dir) {
            return Err(reason);
        }
        let dir_key = canonical_folder_key(&dir);
        let settings = self.load_settings();
        let (def_w, def_h) = Self::default_grid_viewport();
        let (max_cols, max_rows) = Self::grid_dimensions(&settings, def_w, def_h);
        let mut occupied: HashSet<(i32, i32)> = HashSet::new();
        if settings.layout_mode == LayoutMode::Grid {
            if let Ok(existing) = self.list_items(desktop_id) {
                for item in existing {
                    let cell = snap_to_nearest_free_cell(
                        item.x, item.y, &occupied, max_cols, max_rows, &settings,
                    );
                    occupied.insert(cell);
                }
            }
        }

        let total_bytes: u64 = paths
            .iter()
            .filter(|p| p.is_file() && !should_default_reference(p, false))
            .filter_map(|p| fs::metadata(p).ok().map(|m| m.len()))
            .sum();

        let mut progress = TransferProgressPayload {
            job_id: job_id.to_string(),
            desktop_id: desktop_id.to_string(),
            mode: match mode {
                TransferMode::Copy => "copy",
                TransferMode::Move => "move",
                TransferMode::Reference => "reference",
            }
            .to_string(),
            conflict_policy,
            status: "running".to_string(),
            total_files: paths.len(),
            done_files: 0,
            total_bytes,
            done_bytes: 0,
            current_file: String::new(),
            items: Vec::new(),
            pending_retry_paths: Vec::new(),
        };
        on_progress(&progress);

        let mut last_emit = Instant::now();
        let mut pos_updates: Vec<(String, f64, f64, Option<FileIdentity>, u64)> = Vec::new();
        let mut ref_inserts: Vec<(String, String, String, bool, f64, f64)> = Vec::new();
        let mut cancelled = false;
        let mut had_error = false;

        for (index, src) in paths.iter().enumerate() {
            if cancel_flag.load(Ordering::Relaxed) {
                cancelled = true;
                for rem in &paths[index..] {
                    progress
                        .pending_retry_paths
                        .push(rem.to_string_lossy().to_string());
                    progress.items.push(TransferItemResult {
                        src_path: rem.to_string_lossy().to_string(),
                        dest_name: rem
                            .file_name()
                            .and_then(|n| n.to_str())
                            .unwrap_or("")
                            .to_string(),
                        action: progress.mode.clone(),
                        status: "cancelled".to_string(),
                        bytes_copied: 0,
                        error: Some("用户已取消".to_string()),
                    });
                }
                break;
            }

            let raw_x =
                (drop_x + (index % 4) as f64 * settings.grid_cell_w).max(settings.grid_origin_x);
            let raw_y =
                (drop_y + (index / 4) as f64 * settings.grid_cell_h).max(settings.grid_origin_y);
            let (x, y) = if settings.layout_mode == LayoutMode::Grid {
                let cell = snap_to_nearest_free_cell(
                    raw_x, raw_y, &occupied, max_cols, max_rows, &settings,
                );
                occupied.insert(cell);
                let pos = cell_to_position(cell.0, cell.1, &settings);
                (pos.x, pos.y)
            } else {
                (raw_x, raw_y)
            };

            let file_name = src
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("未命名")
                .to_string();
            progress.current_file = file_name.clone();

            if !src.exists() {
                had_error = true;
                progress
                    .pending_retry_paths
                    .push(src.to_string_lossy().to_string());
                progress.items.push(TransferItemResult {
                    src_path: src.to_string_lossy().to_string(),
                    dest_name: file_name,
                    action: progress.mode.clone(),
                    status: "error".to_string(),
                    bytes_copied: 0,
                    error: Some(format!("路径不存在: {}", src.display())),
                });
                progress.done_files += 1;
                on_progress(&progress);
                continue;
            }

            // Same-desktop drop: reposition only.
            if src
                .parent()
                .is_some_and(|parent| canonical_folder_key(parent) == dir_key)
            {
                let fid = query_file_identity(src);
                let sz = fs::metadata(src).map(|m| m.len()).unwrap_or(0);
                pos_updates.push((file_name.clone(), x, y, fid, sz));
                progress.items.push(TransferItemResult {
                    src_path: src.to_string_lossy().to_string(),
                    dest_name: file_name,
                    action: "reposition".to_string(),
                    status: "done".to_string(),
                    bytes_copied: 0,
                    error: None,
                });
                progress.done_files += 1;
                on_progress(&progress);
                continue;
            }

            let is_dir = src.is_dir();
            if mode == TransferMode::Reference || should_default_reference(src, is_dir) {
                let id = format!("ref:{}-{index}", now_ms());
                ref_inserts.push((
                    id,
                    file_name.clone(),
                    strip_verbatim_prefix(src).to_string_lossy().to_string(),
                    is_dir,
                    x,
                    y,
                ));
                progress.items.push(TransferItemResult {
                    src_path: src.to_string_lossy().to_string(),
                    dest_name: file_name,
                    action: "reference".to_string(),
                    status: "done".to_string(),
                    bytes_copied: 0,
                    error: None,
                });
                progress.done_files += 1;
                on_progress(&progress);
                continue;
            }

            let direct_dest = dir.join(&file_name);
            let direct_meta = fs::symlink_metadata(&direct_dest).ok();
            let exists = direct_meta.is_some();

            if exists && conflict_policy == ConflictPolicy::Skip {
                progress.items.push(TransferItemResult {
                    src_path: src.to_string_lossy().to_string(),
                    dest_name: file_name,
                    action: "skip".to_string(),
                    status: "skipped".to_string(),
                    bytes_copied: 0,
                    error: None,
                });
                progress.done_files += 1;
                on_progress(&progress);
                continue;
            }

            if exists
                && conflict_policy == ConflictPolicy::Overwrite
                && direct_meta.as_ref().is_some_and(|m| m.is_dir())
            {
                had_error = true;
                progress
                    .pending_retry_paths
                    .push(src.to_string_lossy().to_string());
                progress.items.push(TransferItemResult {
                    src_path: src.to_string_lossy().to_string(),
                    dest_name: file_name.clone(),
                    action: progress.mode.clone(),
                    status: "error".to_string(),
                    bytes_copied: 0,
                    error: Some(format!(
                        "{}类型冲突：目标位置“{file_name}”是同名文件夹，禁止用文件覆盖目录（请改选「保留两份」或「跳过」）",
                        fs_ops::TYPE_MISMATCH_PREFIX
                    )),
                });
                progress.done_files += 1;
                on_progress(&progress);
                continue;
            }

            let base_done = progress.done_bytes;
            let mut file_done = 0u64;
            let job_clone = progress.job_id.clone();
            let desk_clone = progress.desktop_id.clone();
            let mode_clone = progress.mode.clone();
            let policy_clone = progress.conflict_policy;
            let curr_clone = file_name.clone();
            let total_files_snap = progress.total_files;
            let done_files_snap = progress.done_files;
            let total_bytes_snap = progress.total_bytes;

            let mut emit_chunk = |chunk: u64| {
                file_done += chunk;
                if last_emit.elapsed().as_millis() >= 60 {
                    last_emit = Instant::now();
                    on_progress(&TransferProgressPayload {
                        job_id: job_clone.clone(),
                        desktop_id: desk_clone.clone(),
                        mode: mode_clone.clone(),
                        conflict_policy: policy_clone,
                        status: "running".to_string(),
                        total_files: total_files_snap,
                        done_files: done_files_snap,
                        total_bytes: total_bytes_snap,
                        done_bytes: base_done + file_done,
                        current_file: curr_clone.clone(),
                        items: Vec::new(),
                        pending_retry_paths: Vec::new(),
                    });
                }
            };

            let op_res: Result<(PathBuf, u64), String> = match conflict_policy {
                ConflictPolicy::KeepBoth | ConflictPolicy::Ask => match mode {
                    TransferMode::Move => move_file_keep_both_cancellable(
                        src,
                        &dir,
                        &file_name,
                        cancel_flag,
                        chunk_delay_ms,
                        &mut emit_chunk,
                    ),
                    _ => stream_copy_keep_both_cancellable(
                        src,
                        &dir,
                        &file_name,
                        cancel_flag,
                        chunk_delay_ms,
                        &mut emit_chunk,
                    ),
                },
                ConflictPolicy::Skip => match mode {
                    TransferMode::Move => move_file_cancellable(
                        src,
                        &direct_dest,
                        false,
                        cancel_flag,
                        chunk_delay_ms,
                        &mut emit_chunk,
                    )
                    .map(|w| (direct_dest.clone(), w)),
                    _ => stream_copy_cancellable(
                        src,
                        &direct_dest,
                        false,
                        cancel_flag,
                        chunk_delay_ms,
                        &mut emit_chunk,
                    )
                    .map(|w| (direct_dest.clone(), w)),
                },
                ConflictPolicy::Overwrite => match mode {
                    TransferMode::Move => move_file_cancellable(
                        src,
                        &direct_dest,
                        true,
                        cancel_flag,
                        chunk_delay_ms,
                        &mut emit_chunk,
                    )
                    .map(|w| (direct_dest.clone(), w)),
                    _ => stream_copy_cancellable(
                        src,
                        &direct_dest,
                        true,
                        cancel_flag,
                        chunk_delay_ms,
                        &mut emit_chunk,
                    )
                    .map(|w| (direct_dest.clone(), w)),
                },
            };

            match op_res {
                Ok((committed_dest, written)) => {
                    let dest_name = committed_dest
                        .file_name()
                        .and_then(|n| n.to_str())
                        .unwrap_or(&file_name)
                        .to_string();
                    self.invalidate_icon_cache_for(&committed_dest);
                    let fid = query_file_identity(&committed_dest);
                    pos_updates.push((dest_name.clone(), x, y, fid, written));
                    progress.done_bytes += written;
                    progress.done_files += 1;
                    progress.items.push(TransferItemResult {
                        src_path: src.to_string_lossy().to_string(),
                        dest_name,
                        action: progress.mode.clone(),
                        status: "done".to_string(),
                        bytes_copied: written,
                        error: None,
                    });
                    on_progress(&progress);
                }
                Err(err)
                    if conflict_policy == ConflictPolicy::Skip
                        && fs_ops::is_already_exists_err(&err) =>
                {
                    progress.items.push(TransferItemResult {
                        src_path: src.to_string_lossy().to_string(),
                        dest_name: file_name,
                        action: "skip".to_string(),
                        status: "skipped".to_string(),
                        bytes_copied: 0,
                        error: None,
                    });
                    progress.done_files += 1;
                    on_progress(&progress);
                }
                Err(err) if err == "CANCELLED" => {
                    cancelled = true;
                    for rem in &paths[index..] {
                        progress
                            .pending_retry_paths
                            .push(rem.to_string_lossy().to_string());
                        progress.items.push(TransferItemResult {
                            src_path: rem.to_string_lossy().to_string(),
                            dest_name: rem
                                .file_name()
                                .and_then(|n| n.to_str())
                                .unwrap_or("")
                                .to_string(),
                            action: progress.mode.clone(),
                            status: "cancelled".to_string(),
                            bytes_copied: 0,
                            error: Some("用户已取消".to_string()),
                        });
                    }
                    break;
                }
                Err(err) => {
                    had_error = true;
                    progress.done_files += 1;
                    progress
                        .pending_retry_paths
                        .push(src.to_string_lossy().to_string());
                    progress.items.push(TransferItemResult {
                        src_path: src.to_string_lossy().to_string(),
                        dest_name: file_name,
                        action: progress.mode.clone(),
                        status: "error".to_string(),
                        bytes_copied: 0,
                        error: Some(err),
                    });
                    on_progress(&progress);
                }
            }
        }

        // Persist completed coordinates and refs atomically.
        if !pos_updates.is_empty() || !ref_inserts.is_empty() {
            let now = now_ms() as i64;
            let mut conn = self.conn.lock().map_err(|e| e.to_string())?;
            let tx = conn.transaction().map_err(|e| e.to_string())?;
            for (key, x, y, fid, sz) in pos_updates {
                let vol = fid.map(|f| f.volume_serial as i64);
                let fidx = fid.map(|f| f.file_index as i64);
                let _ = tx.execute(
                    "INSERT INTO file_desktop_items
                     (desktop_id, entry_key, is_ref, x, y, volume_serial, file_index, file_size, updated_at)
                     VALUES (?1, ?2, 0, ?3, ?4, ?5, ?6, ?7, ?8)
                     ON CONFLICT(desktop_id, entry_key) DO UPDATE SET
                        x = excluded.x,
                        y = excluded.y,
                        volume_serial = COALESCE(excluded.volume_serial, volume_serial),
                        file_index = COALESCE(excluded.file_index, file_index),
                        file_size = excluded.file_size,
                        updated_at = excluded.updated_at",
                    params![desktop_id, key, x, y, vol, fidx, sz as i64, now],
                );
            }
            for (id, name, path, is_dir, x, y) in ref_inserts {
                let _ = tx.execute(
                    "INSERT OR REPLACE INTO file_desktop_items
                     (desktop_id, entry_key, is_ref, ref_name, ref_path, ref_is_dir, x, y, updated_at)
                     VALUES (?1, ?2, 1, ?3, ?4, ?5, ?6, ?7, ?8)",
                    params![desktop_id, id, name, path, is_dir as i64, x, y, now],
                );
            }
            tx.commit().map_err(|e| e.to_string())?;
        }

        progress.current_file.clear();
        progress.status = if cancelled {
            "cancelled".to_string()
        } else if had_error {
            "failed".to_string()
        } else {
            "completed".to_string()
        };
        on_progress(&progress);
        Ok(progress)
    }

    #[allow(dead_code)]
    pub fn handle_drop_in(
        &self,
        desktop_id: &str,
        paths: &[PathBuf],
        drop_x: f64,
        drop_y: f64,
        shift_move: bool,
        alt_ref: bool,
    ) -> Result<DropInSummary, String> {
        let mode = if alt_ref {
            TransferMode::Reference
        } else if shift_move {
            TransferMode::Move
        } else {
            TransferMode::Copy
        };
        let cancel = AtomicBool::new(false);
        let res = self.apply_transfer_batch(
            &format!("drop-{}", now_ms()),
            desktop_id,
            paths,
            drop_x,
            drop_y,
            mode,
            ConflictPolicy::KeepBoth,
            &cancel,
            0,
            |_| {},
        )?;
        let mut summary = DropInSummary {
            copied: Vec::new(),
            moved: Vec::new(),
            referenced: Vec::new(),
            repositioned: Vec::new(),
            errors: Vec::new(),
        };
        for item in res.items {
            if item.status == "error" {
                summary
                    .errors
                    .push(item.error.unwrap_or_else(|| item.dest_name.clone()));
            } else if item.status == "done" {
                match item.action.as_str() {
                    "copy" => summary.copied.push(item.dest_name),
                    "move" => summary.moved.push(item.dest_name),
                    "reference" => summary.referenced.push(item.dest_name),
                    "reposition" => summary.repositioned.push(item.dest_name),
                    _ => {}
                }
            }
        }
        Ok(summary)
    }
}

pub fn cell_to_position(col: i32, row: i32, settings: &LabSettings) -> IconPosition {
    IconPosition {
        x: settings.grid_origin_x + col.max(0) as f64 * settings.grid_cell_w,
        y: settings.grid_origin_y + row.max(0) as f64 * settings.grid_cell_h,
    }
}

pub fn snap_to_nearest_free_cell(
    target_x: f64,
    target_y: f64,
    occupied: &HashSet<(i32, i32)>,
    max_cols: i32,
    max_rows: i32,
    settings: &LabSettings,
) -> (i32, i32) {
    let cols = max_cols.max(1);
    let rows = max_rows.max(1);
    let desired_col = ((target_x - settings.grid_origin_x) / settings.grid_cell_w)
        .round()
        .clamp(0.0, (cols - 1) as f64) as i32;
    let desired_row = ((target_y - settings.grid_origin_y) / settings.grid_cell_h)
        .round()
        .clamp(0.0, (rows - 1) as f64) as i32;

    if !occupied.contains(&(desired_col, desired_row)) {
        return (desired_col, desired_row);
    }

    let mut best: Option<(i32, i32, i32)> = None;
    for col in 0..cols {
        for row in 0..rows {
            if occupied.contains(&(col, row)) {
                continue;
            }
            let dc = col - desired_col;
            let dr = row - desired_row;
            let dist_sq = dc * dc + dr * dr;
            let better = match best {
                None => true,
                Some((b_dist, b_col, b_row)) => {
                    dist_sq < b_dist
                        || (dist_sq == b_dist && (col < b_col || (col == b_col && row < b_row)))
                }
            };
            if better {
                best = Some((dist_sq, col, row));
            }
        }
    }

    best.map(|(_, c, r)| (c, r))
        .unwrap_or((desired_col, desired_row))
}

#[cfg(windows)]
fn load_high_res_icon(path: &Path) -> Option<String> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    use std::mem::size_of;
    use windows::{
        core::PCWSTR,
        Win32::{
            Foundation::SIZE,
            Graphics::Gdi::{
                CreateCompatibleDC, DeleteDC, DeleteObject, GetDIBits, GetObjectW, BITMAP,
                BITMAPINFO, BITMAPINFOHEADER, DIB_RGB_COLORS, HGDIOBJ,
            },
            System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED},
            UI::Shell::{IShellItemImageFactory, SHCreateItemFromParsingName, SIIGBF_RESIZETOFIT},
        },
    };

    let clean = super::drag_drop::normalize_shell_path(path).ok()?;
    let wide: Vec<u16> = clean
        .as_os_str()
        .to_string_lossy()
        .encode_utf16()
        .chain(Some(0))
        .collect();

    let (width, height, rgba) = unsafe {
        let com_init = CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok();
        let extracted = (|| -> Option<(u32, u32, Vec<u8>)> {
            let factory: IShellItemImageFactory =
                SHCreateItemFromParsingName(PCWSTR(wide.as_ptr()), None).ok()?;
            let hbm = factory
                .GetImage(SIZE { cx: 96, cy: 96 }, SIIGBF_RESIZETOFIT)
                .ok()?;
            if hbm.is_invalid() {
                return None;
            }
            let mut bm = BITMAP::default();
            let got = GetObjectW(
                HGDIOBJ(hbm.0),
                size_of::<BITMAP>() as i32,
                Some((&mut bm as *mut BITMAP).cast()),
            );
            if got == 0 || bm.bmWidth <= 0 || bm.bmHeight <= 0 {
                let _ = DeleteObject(HGDIOBJ(hbm.0));
                return None;
            }
            let w = bm.bmWidth;
            let h = bm.bmHeight;
            let mut bmi = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: w,
                    biHeight: -h,
                    biPlanes: 1,
                    biBitCount: 32,
                    ..Default::default()
                },
                ..Default::default()
            };
            let mut pixels = vec![0u8; (w * h * 4) as usize];
            let dc = CreateCompatibleDC(None);
            let lines = if !dc.is_invalid() {
                let res = GetDIBits(
                    dc,
                    hbm,
                    0,
                    h as u32,
                    Some(pixels.as_mut_ptr().cast()),
                    &mut bmi,
                    DIB_RGB_COLORS,
                );
                let _ = DeleteDC(dc);
                res
            } else {
                0
            };
            let _ = DeleteObject(HGDIOBJ(hbm.0));
            if lines == 0 {
                return None;
            }
            let mut any_alpha = false;
            for px in pixels.chunks_exact_mut(4) {
                px.swap(0, 2);
                if px[3] != 0 {
                    any_alpha = true;
                }
            }
            if !any_alpha {
                for px in pixels.chunks_exact_mut(4) {
                    px[3] = 255;
                }
            }
            Some((w as u32, h as u32, pixels))
        })();
        if com_init {
            CoUninitialize();
        }
        extracted?
    };

    let mut png_bytes = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut png_bytes, width, height);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        encoder.set_compression(png::Compression::Fast);
        encoder.write_header().ok()?.write_image_data(&rgba).ok()?;
    }
    Some(format!(
        "data:image/png;base64,{}",
        STANDARD.encode(png_bytes)
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_root(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "orbitstart-d1-store-{tag}-{}-{}",
            std::process::id(),
            now_ms()
        ));
        fs::create_dir_all(&dir).expect("create temp root");
        dir
    }

    #[test]
    fn grid_snap_avoids_overlapping_cells() {
        let settings = LabSettings::default();
        let mut occupied = HashSet::new();
        occupied.insert((0, 0));
        occupied.insert((0, 1));
        occupied.insert((1, 0));

        let picked = snap_to_nearest_free_cell(
            settings.grid_origin_x,
            settings.grid_origin_y,
            &occupied,
            8,
            6,
            &settings,
        );
        assert!(!occupied.contains(&picked));
        assert_eq!(picked, (1, 1));
    }

    #[test]
    fn settings_roundtrip_and_default_values() {
        let dir = temp_root("settings");
        let store =
            LabStore::open_with_mode(StoreMode::CustomDir(dir.clone())).expect("open store");

        let defaults = store.load_settings();
        assert_eq!(defaults.layout_mode, LayoutMode::Grid);
        assert_eq!(defaults.icon_size, IconSize::Medium);
        assert_eq!((defaults.grid_cell_w, defaults.grid_cell_h), (108.0, 112.0));
        assert!(defaults.auto_hide_taskbar);
        assert!(!defaults.auto_hide_hud);

        let (resized, reflow_large) = store
            .update_settings(PartialSettings {
                layout_mode: None,
                icon_size: Some(IconSize::Large),
                auto_hide_taskbar: None,
                auto_hide_hud: None,
                ..Default::default()
            })
            .expect("resize to large in grid");
        assert!(reflow_large);
        assert_eq!(resized.icon_size, IconSize::Large);
        assert_eq!((resized.grid_cell_w, resized.grid_cell_h), (128.0, 132.0));

        let (updated, reflow_free) = store
            .update_settings(PartialSettings {
                layout_mode: Some(LayoutMode::Free),
                icon_size: Some(IconSize::Xlarge),
                auto_hide_taskbar: Some(false),
                auto_hide_hud: Some(true),
                ..Default::default()
            })
            .expect("update to free + xlarge");
        assert!(!reflow_free);
        assert_eq!(updated.layout_mode, LayoutMode::Free);
        assert_eq!(updated.icon_size, IconSize::Xlarge);
        assert_eq!((updated.grid_cell_w, updated.grid_cell_h), (148.0, 154.0));
        assert!(!updated.auto_hide_taskbar);
        assert!(updated.auto_hide_hud);

        let reloaded = LabStore::open_with_mode(StoreMode::CustomDir(dir.clone()))
            .expect("reopen")
            .load_settings();
        assert_eq!(reloaded.layout_mode, LayoutMode::Free);
        assert_eq!(reloaded.icon_size, IconSize::Xlarge);
        assert!(!reloaded.auto_hide_taskbar);
        assert!(reloaded.auto_hide_hud);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn twenty_mixed_files_persist_free_positions_across_reopen() {
        let dir = temp_root("20files");
        let store = LabStore::open_with_mode(StoreMode::CustomDir(dir.clone())).expect("open");
        store
            .update_settings(PartialSettings {
                layout_mode: Some(LayoutMode::Free),
                ..Default::default()
            })
            .expect("free mode");
        let desk = store
            .create_blank_desktop(Some("混合验收桌面"))
            .expect("create");
        let desk_dir = PathBuf::from(&desk.folder);

        let exts = [
            "txt", "md", "json", "srt", "png", "mp4", "csv", "log", "html", "pdf",
        ];
        let mut expected = HashMap::new();
        for i in 0..20usize {
            let name = format!("file_{i:02}.{}", exts[i % exts.len()]);
            fs::write(desk_dir.join(&name), format!("sample-{i}")).expect("write");
            expected.insert(
                format!("file:{name}"),
                IconPosition {
                    x: 42.0 + (i as f64) * 37.5,
                    y: 55.0 + ((i % 5) as f64) * 91.25,
                },
            );
        }
        store
            .update_positions(&desk.id, expected.clone())
            .expect("save 20 positions");
        drop(store);

        let reopened = LabStore::open_with_mode(StoreMode::CustomDir(dir.clone())).expect("reopen");
        let items = reopened.list_items(&desk.id).expect("list 20");
        assert_eq!(items.len(), 20);
        for item in items {
            let exp = expected.get(&item.id).expect("expected entry");
            assert!((item.x - exp.x).abs() < 0.01, "x mismatch for {}", item.id);
            assert!((item.y - exp.y).abs() < 0.01, "y mismatch for {}", item.id);
        }
        let _ = fs::remove_dir_all(&dir);
    }

    #[cfg(windows)]
    #[test]
    fn external_rename_preserves_coordinates_via_ntfs_file_id() {
        let dir = temp_root("rename-track");
        let store = LabStore::open_with_mode(StoreMode::CustomDir(dir.clone())).expect("open");
        store
            .update_settings(PartialSettings {
                layout_mode: Some(LayoutMode::Free),
                ..Default::default()
            })
            .expect("free mode");
        let desk = store
            .create_blank_desktop(Some("改名追踪"))
            .expect("create");
        let desk_dir = PathBuf::from(&desk.folder);
        let original = desk_dir.join("notes.txt");
        let renamed = desk_dir.join("notes-final-v2.txt");
        fs::write(&original, "keep my spot").expect("write");

        let mut pos = HashMap::new();
        pos.insert(
            "file:notes.txt".to_string(),
            IconPosition { x: 432.0, y: 218.0 },
        );
        store.update_positions(&desk.id, pos).expect("save pos");
        let first_scan = store.scan_desktop(&desk.id).expect("first scan");
        assert_eq!(first_scan.items.len(), 1);

        // External rename outside OrbitStart.
        fs::rename(&original, &renamed).expect("external rename");
        let second_scan = store.scan_desktop(&desk.id).expect("second scan");
        assert_eq!(second_scan.tracked_renames.len(), 1);
        let item = second_scan
            .items
            .iter()
            .find(|i| i.name == "notes-final-v2.txt")
            .expect("renamed item");
        assert!((item.x - 432.0).abs() < 0.01);
        assert!((item.y - 218.0).abs() < 0.01);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn offline_folder_preserves_saved_coordinates() {
        let dir = temp_root("offline");
        let external = dir.join("external-proj");
        let moved = dir.join("external-proj-unplugged");
        fs::create_dir_all(&external).expect("mkdir");
        fs::write(external.join("a.txt"), "1").expect("write a");
        fs::write(external.join("b.txt"), "2").expect("write b");

        let store = LabStore::open_with_mode(StoreMode::CustomDir(dir.clone())).expect("open");
        store
            .update_settings(PartialSettings {
                layout_mode: Some(LayoutMode::Free),
                ..Default::default()
            })
            .expect("free");
        let (desk, _) = store
            .mount_existing_folder(&external, Some("外置项目"))
            .expect("mount");
        let mut pos = HashMap::new();
        pos.insert(
            "file:a.txt".to_string(),
            IconPosition { x: 300.0, y: 120.0 },
        );
        pos.insert(
            "file:b.txt".to_string(),
            IconPosition { x: 520.0, y: 260.0 },
        );
        store.update_positions(&desk.id, pos).expect("save");

        // Simulate drive going offline.
        fs::rename(&external, &moved).expect("simulate unplug");
        let offline_scan = store.scan_desktop(&desk.id).expect("offline scan");
        assert!(offline_scan.offline);
        assert_eq!(offline_scan.saved_item_count, 2);

        // Drive comes back online.
        fs::rename(&moved, &external).expect("simulate replug");
        let online_scan = store.scan_desktop(&desk.id).expect("online scan");
        assert!(!online_scan.offline);
        let a = online_scan
            .items
            .iter()
            .find(|i| i.name == "a.txt")
            .unwrap();
        assert!((a.x - 300.0).abs() < 0.01 && (a.y - 120.0).abs() < 0.01);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn desktop_lifecycle_and_non_destructive_unlink() {
        let dir = temp_root("lifecycle");
        let real_folder = dir.join("my-existing-folder");
        fs::create_dir_all(&real_folder).expect("mkdir");
        fs::write(real_folder.join("keep.txt"), "do not delete").expect("write");

        let store = LabStore::open_with_mode(StoreMode::CustomDir(dir.clone())).expect("open");
        let (m1, reused1) = store
            .mount_existing_folder(&real_folder, Some("原项目"))
            .expect("mount 1");
        assert!(!reused1);
        let (m2, reused2) = store
            .mount_existing_folder(&real_folder, Some("重复挂载"))
            .expect("mount 2");
        assert!(reused2);
        assert_eq!(m1.id, m2.id);

        let renamed = store.rename_desktop(&m1.id, "新显示名").expect("rename");
        assert_eq!(renamed.name, "新显示名");
        assert_eq!(
            PathBuf::from(&renamed.folder),
            strip_verbatim_prefix(&fs::canonicalize(&real_folder).unwrap())
        );

        store.archive_desktop(&m1.id).expect("archive");
        assert!(store.list_desktops(false).is_empty());
        assert_eq!(store.archived_desktops().len(), 1);
        store.restore_desktop(&m1.id).expect("restore");
        assert_eq!(store.list_desktops(false).len(), 1);

        store.unlink_desktop(&m1.id).expect("unlink");
        assert!(store.list_desktops(true).is_empty());
        assert!(
            real_folder.join("keep.txt").is_file(),
            "real files must remain on unlink"
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn per_desktop_independent_wallpapers_persist() {
        let dir = temp_root("wp-per-desk");
        let store = LabStore::open_with_mode(StoreMode::CustomDir(dir.clone())).expect("open");
        let d_sys = store.create_blank_desktop(Some("系统壁纸")).unwrap();
        let d_local = store.create_blank_desktop(Some("本地图片")).unwrap();
        let d_we = store.create_blank_desktop(Some("动态壁纸")).unwrap();
        let d_solid = store.create_blank_desktop(Some("纯色桌面")).unwrap();

        store
            .set_desktop_wallpaper(
                &d_local.id,
                DesktopWallpaperConfig {
                    source: "local_image".to_string(),
                    local_path: Some(r"E:\Walls\a.png".to_string()),
                    position: "fit".to_string(),
                    ..Default::default()
                },
            )
            .unwrap();
        store
            .set_desktop_wallpaper(
                &d_we.id,
                DesktopWallpaperConfig {
                    source: "wallpaper_engine".to_string(),
                    we_project_json: Some(r"D:\WE\3030685386\project.json".to_string()),
                    we_title: Some("Space".to_string()),
                    we_kind: Some("scene".to_string()),
                    we_workshop_id: Some("3030685386".to_string()),
                    ..Default::default()
                },
            )
            .unwrap();
        store
            .set_desktop_wallpaper(
                &d_solid.id,
                DesktopWallpaperConfig {
                    source: "solid".to_string(),
                    background_color: "#1B2A4A".to_string(),
                    ..Default::default()
                },
            )
            .unwrap();
        drop(store);

        let reopened = LabStore::open_with_mode(StoreMode::CustomDir(dir.clone())).unwrap();
        assert_eq!(
            reopened.get_desktop_wallpaper(&d_sys.id).unwrap().source,
            "system"
        );
        let local = reopened.get_desktop_wallpaper(&d_local.id).unwrap();
        assert_eq!(local.source, "local_image");
        assert_eq!(local.position, "fit");
        let we = reopened.get_desktop_wallpaper(&d_we.id).unwrap();
        assert_eq!(we.source, "wallpaper_engine");
        assert_eq!(we.we_workshop_id.as_deref(), Some("3030685386"));
        let solid = reopened.get_desktop_wallpaper(&d_solid.id).unwrap();
        assert_eq!(solid.source, "solid");
        assert_eq!(solid.background_color, "#1B2A4A");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn conflict_policies_keep_both_skip_and_overwrite() {
        let dir = temp_root("conflicts");
        let src_dir = dir.join("src");
        fs::create_dir_all(&src_dir).unwrap();
        let src = src_dir.join("dup.txt");
        fs::write(&src, "NEW_CONTENT").unwrap();

        let store = LabStore::open_with_mode(StoreMode::CustomDir(dir.clone())).unwrap();
        let desk = store.create_blank_desktop(Some("冲突测试")).unwrap();
        let desk_dir = PathBuf::from(&desk.folder);
        fs::write(desk_dir.join("dup.txt"), "OLD_CONTENT").unwrap();

        let conflicts = store
            .detect_conflicts(&desk.id, std::slice::from_ref(&src))
            .unwrap();
        assert_eq!(conflicts.len(), 1);

        let cancel = AtomicBool::new(false);
        let skip = store
            .apply_transfer_batch(
                "j1",
                &desk.id,
                std::slice::from_ref(&src),
                20.0,
                20.0,
                TransferMode::Copy,
                ConflictPolicy::Skip,
                &cancel,
                0,
                |_| {},
            )
            .unwrap();
        assert_eq!(skip.items[0].status, "skipped");
        assert_eq!(
            fs::read_to_string(desk_dir.join("dup.txt")).unwrap(),
            "OLD_CONTENT"
        );

        let keep = store
            .apply_transfer_batch(
                "j2",
                &desk.id,
                std::slice::from_ref(&src),
                20.0,
                20.0,
                TransferMode::Copy,
                ConflictPolicy::KeepBoth,
                &cancel,
                0,
                |_| {},
            )
            .unwrap();
        assert_eq!(keep.items[0].dest_name, "dup (1).txt");
        assert_eq!(
            fs::read_to_string(desk_dir.join("dup (1).txt")).unwrap(),
            "NEW_CONTENT"
        );

        let overwrite = store
            .apply_transfer_batch(
                "j3",
                &desk.id,
                std::slice::from_ref(&src),
                20.0,
                20.0,
                TransferMode::Copy,
                ConflictPolicy::Overwrite,
                &cancel,
                0,
                |_| {},
            )
            .unwrap();
        assert_eq!(overwrite.items[0].status, "done");
        assert_eq!(
            fs::read_to_string(desk_dir.join("dup.txt")).unwrap(),
            "NEW_CONTENT"
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[cfg(windows)]
    #[test]
    fn high_res_icon_loader_returns_valid_png_data_url() {
        let dir = temp_root("hires-icon");
        let png_file = dir.join("sample.png");
        fs::write(&png_file, build_sample_png(64, 64)).expect("write sample png");
        let txt_file = dir.join("sample.txt");
        fs::write(&txt_file, "hello").expect("write sample txt");

        let png_url = load_high_res_icon(&png_file);
        let txt_url = load_high_res_icon(&txt_file);
        assert!(
            png_url
                .as_deref()
                .is_some_and(|s| s.starts_with("data:image/png;base64,")),
            "expected PNG data URL for sample.png, got {png_url:?}"
        );
        assert!(
            txt_url
                .as_deref()
                .is_some_and(|s| s.starts_with("data:image/png;base64,")),
            "expected PNG data URL for sample.txt, got {txt_url:?}"
        );

        let _ = fs::remove_dir_all(&dir);
    }
}

#[cfg(test)]
mod d1_safety_regression_tests {
    use super::*;
    use std::sync::Arc;

    fn setup(tag: &str) -> (PathBuf, LabStore, DesktopMeta) {
        let dir = std::env::temp_dir().join(format!(
            "orbitstart-d1-1-{tag}-{}-{}",
            std::process::id(),
            now_ms()
        ));
        fs::create_dir_all(dir.join("src")).unwrap();
        let store = LabStore::open_with_mode(StoreMode::CustomDir(dir.clone())).unwrap();
        let desk = store.create_blank_desktop(Some("安全回归")).unwrap();
        (dir, store, desk)
    }

    #[test]
    fn overwrite_must_not_displace_directory() {
        let (dir, store, desk) = setup("folder");
        let src = dir.join("src/素材");
        fs::write(&src, "file").unwrap();
        let old = PathBuf::from(&desk.folder).join("素材");
        fs::create_dir(&old).unwrap();
        fs::write(old.join("keep.txt"), "protected").unwrap();

        let conflicts = store
            .detect_conflicts(&desk.id, std::slice::from_ref(&src))
            .unwrap();
        assert_eq!(conflicts.len(), 1);
        assert!(conflicts[0].dest_is_dir);
        assert!(conflicts[0].type_mismatch);

        let p = store
            .apply_transfer_batch(
                "test-folder-overwrite",
                &desk.id,
                std::slice::from_ref(&src),
                25.,
                30.,
                TransferMode::Copy,
                ConflictPolicy::Overwrite,
                &AtomicBool::new(false),
                0,
                |_| {},
            )
            .unwrap();
        assert_eq!(p.status, "failed");
        assert_eq!(p.pending_retry_paths.len(), 1);
        assert!(old.is_dir());
        assert_eq!(
            fs::read_to_string(old.join("keep.txt")).unwrap(),
            "protected"
        );

        let names: Vec<String> = fs::read_dir(&desk.folder)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().to_string())
            .collect();
        assert!(!names.iter().any(|n| n.ends_with(".orbitbak")));

        let scan = store.scan_desktop(&desk.id).unwrap();
        assert!(scan.items.iter().any(|i| i.name == "素材" && i.is_dir));

        // Skip and KeepBoth still succeed cleanly without touching the directory.
        let skip = store
            .apply_transfer_batch(
                "test-folder-skip",
                &desk.id,
                std::slice::from_ref(&src),
                25.,
                30.,
                TransferMode::Copy,
                ConflictPolicy::Skip,
                &AtomicBool::new(false),
                0,
                |_| {},
            )
            .unwrap();
        assert_eq!(skip.items[0].status, "skipped");
        assert!(old.join("keep.txt").is_file());

        let keep = store
            .apply_transfer_batch(
                "test-folder-keep",
                &desk.id,
                std::slice::from_ref(&src),
                25.,
                30.,
                TransferMode::Copy,
                ConflictPolicy::KeepBoth,
                &AtomicBool::new(false),
                0,
                |_| {},
            )
            .unwrap();
        assert_eq!(keep.items[0].status, "done");
        assert!(old.join("keep.txt").is_file());
        assert!(PathBuf::from(&desk.folder)
            .join(&keep.items[0].dest_name)
            .is_file());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn read_only_orbitbak_detection_never_deletes_backup() {
        let (dir, store, desk) = setup("orbitbak-ro");
        let bak_dir = PathBuf::from(&desk.folder).join("素材.12345.orbitbak");
        fs::create_dir(&bak_dir).unwrap();
        fs::write(bak_dir.join("keep.txt"), "manual-recover").unwrap();

        let scan = store.scan_desktop(&desk.id).unwrap();
        assert_eq!(
            scan.recovery_backups,
            vec!["素材.12345.orbitbak".to_string()]
        );
        assert!(!scan.items.iter().any(|i| i.name.ends_with(".orbitbak")));
        assert_eq!(
            fs::read_to_string(bak_dir.join("keep.txt")).unwrap(),
            "manual-recover"
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn keep_both_must_preserve_new_arrival() {
        let (dir, _store, desk) = setup("race");
        let src = dir.join("src/a.txt");
        fs::write(&src, "copy").unwrap();
        let dest = PathBuf::from(&desk.folder).join("a.txt");
        let result =
            stream_copy_cancellable(&src, &dest, false, &AtomicBool::new(false), 0, |_| {
                fs::write(&dest, "arrived").unwrap();
            });
        assert!(result.is_err());
        assert!(fs_ops::is_already_exists_err(result.as_ref().unwrap_err()));
        assert_eq!(fs::read_to_string(&dest).unwrap(), "arrived");
        let leftovers = fs::read_dir(&desk.folder)
            .unwrap()
            .filter_map(|e| e.ok())
            .any(|e| e.file_name().to_string_lossy().ends_with(".orbitpart"));
        assert!(!leftovers);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn move_without_overwrite_must_preserve_new_arrival() {
        let (dir, _store, desk) = setup("move-race");
        let src = dir.join("src/m.txt");
        fs::write(&src, "moving").unwrap();
        let dest = PathBuf::from(&desk.folder).join("m.txt");
        fs::write(&dest, "arrived-first").unwrap();

        let res = move_file_cancellable(&src, &dest, false, &AtomicBool::new(false), 0, |_| {});
        assert!(res.is_err());
        assert!(fs_ops::is_already_exists_err(res.as_ref().unwrap_err()));
        assert_eq!(fs::read_to_string(&src).unwrap(), "moving");
        assert_eq!(fs::read_to_string(&dest).unwrap(), "arrived-first");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn skip_race_preserves_new_arrival() {
        let (dir, store, desk) = setup("skip-race");
        let src = dir.join("src/s.txt");
        fs::write(&src, "late-copy").unwrap();
        let dest = PathBuf::from(&desk.folder).join("s.txt");

        let p = store
            .apply_transfer_batch(
                "skip-race",
                &desk.id,
                std::slice::from_ref(&src),
                10.,
                10.,
                TransferMode::Copy,
                ConflictPolicy::Skip,
                &AtomicBool::new(false),
                0,
                |_| {
                    if !dest.exists() {
                        let _ = fs::write(&dest, "winner");
                    }
                },
            )
            .unwrap();
        assert_eq!(p.status, "completed");
        assert_eq!(p.items[0].status, "skipped");
        assert!(p.pending_retry_paths.is_empty());
        assert_eq!(fs::read_to_string(&dest).unwrap(), "winner");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn concurrent_keep_both_imports_preserve_both_files() {
        let (dir, store, desk) = setup("concurrent-keep");
        let src_a_dir = dir.join("src_a");
        let src_b_dir = dir.join("src_b");
        fs::create_dir_all(&src_a_dir).unwrap();
        fs::create_dir_all(&src_b_dir).unwrap();
        let src_a = src_a_dir.join("dup.txt");
        let src_b = src_b_dir.join("dup.txt");
        fs::write(&src_a, vec![b'A'; 512 * 1024]).unwrap();
        fs::write(&src_b, vec![b'B'; 512 * 1024]).unwrap();

        let store = Arc::new(store);
        let s1 = store.clone();
        let s2 = store.clone();
        let id1 = desk.id.clone();
        let id2 = desk.id.clone();

        let t1 = std::thread::spawn(move || {
            s1.apply_transfer_batch(
                "c1",
                &id1,
                &[src_a],
                10.,
                10.,
                TransferMode::Copy,
                ConflictPolicy::KeepBoth,
                &AtomicBool::new(false),
                2,
                |_| {},
            )
            .unwrap()
        });
        let t2 = std::thread::spawn(move || {
            s2.apply_transfer_batch(
                "c2",
                &id2,
                &[src_b],
                40.,
                40.,
                TransferMode::Copy,
                ConflictPolicy::KeepBoth,
                &AtomicBool::new(false),
                2,
                |_| {},
            )
            .unwrap()
        });

        let r1 = t1.join().unwrap();
        let r2 = t2.join().unwrap();
        assert_eq!(r1.status, "completed");
        assert_eq!(r2.status, "completed");
        assert_ne!(r1.items[0].dest_name, r2.items[0].dest_name);

        let contents: HashSet<u8> = fs::read_dir(&desk.folder)
            .unwrap()
            .filter_map(|e| e.ok())
            .filter_map(|e| fs::read(e.path()).ok())
            .filter_map(|b| b.first().copied())
            .collect();
        assert!(contents.contains(&b'A'));
        assert!(contents.contains(&b'B'));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn missing_pending_for_retry() {
        let (dir, store, desk) = setup("missing");
        let src = dir.join("src/gone.txt");
        let p = store
            .apply_transfer_batch(
                "test",
                &desk.id,
                std::slice::from_ref(&src),
                0.,
                0.,
                TransferMode::Copy,
                ConflictPolicy::KeepBoth,
                &AtomicBool::new(false),
                0,
                |_| {},
            )
            .unwrap();
        assert_eq!(p.status, "failed");
        assert_eq!(
            p.pending_retry_paths,
            vec![src.to_string_lossy().to_string()]
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn retry_preserves_mode_desktop_and_does_not_duplicate_succeeded() {
        let (dir, store, desk) = setup("retry-mode");
        let existing = dir.join("src/ok.txt");
        let missing = dir.join("src/later.txt");
        fs::write(&existing, "present").unwrap();

        let p_move = store
            .apply_transfer_batch(
                "retry-move",
                &desk.id,
                &[existing.clone(), missing.clone()],
                10.,
                10.,
                TransferMode::Move,
                ConflictPolicy::KeepBoth,
                &AtomicBool::new(false),
                0,
                |_| {},
            )
            .unwrap();
        assert_eq!(p_move.status, "failed");
        assert_eq!(p_move.desktop_id, desk.id);
        assert_eq!(p_move.mode, "move");
        assert_eq!(
            p_move.pending_retry_paths,
            vec![missing.to_string_lossy().to_string()]
        );
        assert!(PathBuf::from(&desk.folder).join("ok.txt").is_file());

        fs::write(&missing, "recovered").unwrap();
        let retry_paths: Vec<PathBuf> = p_move
            .pending_retry_paths
            .iter()
            .map(PathBuf::from)
            .collect();
        let p_retry = store
            .apply_transfer_batch(
                "retry-move-2",
                &p_move.desktop_id,
                &retry_paths,
                40.,
                40.,
                TransferMode::Move,
                p_move.conflict_policy,
                &AtomicBool::new(false),
                0,
                |_| {},
            )
            .unwrap();
        assert_eq!(p_retry.status, "completed");
        assert!(PathBuf::from(&desk.folder).join("later.txt").is_file());
        assert!(!missing.exists());
        assert!(!PathBuf::from(&desk.folder).join("ok (1).txt").exists());

        // Reference mode retry keeps mode = "reference".
        let missing_ref = dir.join("src/later-ref.txt");
        let p_ref = store
            .apply_transfer_batch(
                "retry-ref",
                &desk.id,
                std::slice::from_ref(&missing_ref),
                20.,
                20.,
                TransferMode::Reference,
                ConflictPolicy::KeepBoth,
                &AtomicBool::new(false),
                0,
                |_| {},
            )
            .unwrap();
        assert_eq!(p_ref.status, "failed");
        assert_eq!(p_ref.mode, "reference");
        assert_eq!(p_ref.desktop_id, desk.id);
        assert_eq!(
            p_ref.pending_retry_paths,
            vec![missing_ref.to_string_lossy().to_string()]
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn references_remain_non_destructive() {
        let (dir, store, desk) = setup("refs");
        let folder = dir.join("src");
        fs::write(folder.join("keep.txt"), "safe").unwrap();
        store
            .apply_transfer_batch(
                "test",
                &desk.id,
                &[folder.clone()],
                12.,
                90.,
                TransferMode::Copy,
                ConflictPolicy::KeepBoth,
                &AtomicBool::new(false),
                0,
                |_| {},
            )
            .unwrap();
        let id = store.list_items(&desk.id).unwrap()[0].id.clone();
        let rep = store.delete_items(&desk.id, &[id], false).unwrap();
        assert_eq!(rep.removed_refs.len(), 1);
        assert!(folder.join("keep.txt").is_file());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn permanent_delete_token_blocks_cross_desktop_switch_and_replay() {
        let (dir, store, desk_a) = setup("pdel-switch");
        let desk_b = store.create_blank_desktop(Some("桌面 B")).unwrap();
        let file_a = PathBuf::from(&desk_a.folder).join("报告.txt");
        let file_b = PathBuf::from(&desk_b.folder).join("报告.txt");
        fs::write(&file_a, "A").unwrap();
        fs::write(&file_b, "B").unwrap();

        // Bare allow_permanent without token must be rejected.
        assert!(store
            .delete_items(&desk_a.id, &["file:报告.txt".to_string()], true)
            .is_err());
        assert!(file_a.is_file() && file_b.is_file());

        // Mock recycle failure on desktop A -> issues one-time token bound to A.
        let r1 = store
            .delete_items_with_recycler(
                &desk_a.id,
                &["file:报告.txt".to_string()],
                false,
                None,
                |_| Ok(RecycleOutcome::CannotRecycle("mock".to_string())),
            )
            .unwrap();
        let token = r1.permanent_confirm_token.expect("expected token");
        assert_eq!(r1.desktop_id, desk_a.id);

        // Attempting to use A's token against B must fail and consume token; B remains untouched.
        assert!(store
            .confirm_permanent_delete(&desk_b.id, &["file:报告.txt".to_string()], &token)
            .is_err());
        assert!(file_a.is_file() && file_b.is_file());

        // Replaying the consumed token against A must also fail.
        assert!(store
            .confirm_permanent_delete(&desk_a.id, &["file:报告.txt".to_string()], &token)
            .is_err());
        assert!(file_a.is_file());

        // Invalidating pending deletes on desktop switch must reject old token.
        let r2 = store
            .delete_items_with_recycler(
                &desk_a.id,
                &["file:报告.txt".to_string()],
                false,
                None,
                |_| Ok(RecycleOutcome::CannotRecycle("mock".to_string())),
            )
            .unwrap();
        let token2 = r2.permanent_confirm_token.unwrap();
        store.invalidate_pending_deletes_for_desktop(&desk_a.id);
        assert!(store
            .confirm_permanent_delete(&desk_a.id, &["file:报告.txt".to_string()], &token2)
            .is_err());
        assert!(file_a.is_file());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn permanent_delete_token_blocks_same_name_replacement() {
        let (dir, store, desk_a) = setup("pdel-replace");
        let file_a = PathBuf::from(&desk_a.folder).join("报告.txt");
        fs::write(&file_a, "ORIGINAL_OLD").unwrap();

        let r1 = store
            .delete_items_with_recycler(
                &desk_a.id,
                &["file:报告.txt".to_string()],
                false,
                None,
                |_| Ok(RecycleOutcome::CannotRecycle("mock".to_string())),
            )
            .unwrap();
        let token = r1.permanent_confirm_token.unwrap();

        // Replace with a brand-new file sharing the same name.
        fs::remove_file(&file_a).unwrap();
        fs::write(&file_a, "BRAND_NEW_IMPORTANT_CONTENT").unwrap();

        let r2 = store
            .confirm_permanent_delete(&desk_a.id, &["file:报告.txt".to_string()], &token)
            .unwrap();
        assert!(r2.permanently_deleted.is_empty());
        assert_eq!(r2.failed.len(), 1);
        assert_eq!(
            fs::read_to_string(&file_a).unwrap(),
            "BRAND_NEW_IMPORTANT_CONTENT"
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn permanent_delete_token_blocks_folder_relocation() {
        let (dir, store, desk_a) = setup("pdel-relocate");
        let file_old = PathBuf::from(&desk_a.folder).join("报告.txt");
        fs::write(&file_old, "OLD_FOLDER_FILE").unwrap();

        let new_dir = dir.join("relocated-target");
        fs::create_dir_all(&new_dir).unwrap();
        let file_new = new_dir.join("报告.txt");
        fs::write(&file_new, "NEW_FOLDER_FILE").unwrap();

        let r1 = store
            .delete_items_with_recycler(
                &desk_a.id,
                &["file:报告.txt".to_string()],
                false,
                None,
                |_| Ok(RecycleOutcome::CannotRecycle("mock".to_string())),
            )
            .unwrap();
        let token = r1.permanent_confirm_token.unwrap();

        store.relocate_desktop_folder(&desk_a.id, &new_dir).unwrap();
        assert!(store
            .confirm_permanent_delete(&desk_a.id, &["file:报告.txt".to_string()], &token)
            .is_err());
        assert_eq!(fs::read_to_string(&file_new).unwrap(), "NEW_FOLDER_FILE");
        assert_eq!(fs::read_to_string(&file_old).unwrap(), "OLD_FOLDER_FILE");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn permanent_delete_token_succeeds_for_verified_unchanged_file() {
        let (dir, store, desk_a) = setup("pdel-ok");
        let file_a = PathBuf::from(&desk_a.folder).join("报告.txt");
        fs::write(&file_a, "TO_DELETE").unwrap();

        let r1 = store
            .delete_items_with_recycler(
                &desk_a.id,
                &["file:报告.txt".to_string()],
                false,
                None,
                |_| Ok(RecycleOutcome::CannotRecycle("mock".to_string())),
            )
            .unwrap();
        let token = r1.permanent_confirm_token.unwrap();

        let r2 = store
            .confirm_permanent_delete(&desk_a.id, &["file:报告.txt".to_string()], &token)
            .unwrap();
        assert_eq!(r2.permanently_deleted, vec!["报告.txt".to_string()]);
        assert!(r2.failed.is_empty());
        assert!(!file_a.exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn dock_and_orb_settings_roundtrip_and_clamp() {
        let (dir, store, _desk_a) = setup("dock-settings");
        let defaults = store.load_settings();
        assert!(defaults.dock.enabled);
        assert_eq!(defaults.dock.scope, DockScope::Global);
        assert_eq!(defaults.dock.position, DockPosition::Bottom);
        assert_eq!(defaults.dock.icon_size_px, 48);
        assert!(defaults.dock.magnification);
        assert!(defaults.dock.show_this_pc);
        assert!(defaults.dock.show_recycle_bin);
        assert_eq!(defaults.orb_mode, OrbMode::AutoDim);

        let (updated, _) = store
            .update_settings(PartialSettings {
                orb_mode: Some(OrbMode::AutoHide),
                dock: Some(PartialOrbitDockSettings {
                    scope: Some(DockScope::PerDesktop),
                    position: Some(DockPosition::Left),
                    icon_size_px: Some(10),
                    auto_hide: Some(true),
                    show_recycle_bin: Some(false),
                    ..Default::default()
                }),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(updated.orb_mode, OrbMode::AutoHide);
        assert!(updated.auto_hide_hud);
        assert_eq!(updated.dock.scope, DockScope::PerDesktop);
        assert_eq!(updated.dock.position, DockPosition::Left);
        assert_eq!(updated.dock.icon_size_px, 36);
        assert!(updated.dock.auto_hide);
        assert!(!updated.dock.show_recycle_bin);
        assert!(updated.dock.show_this_pc);

        let (clamped_hi, _) = store
            .update_settings(PartialSettings {
                orb_mode: Some(OrbMode::Always),
                dock: Some(PartialOrbitDockSettings {
                    icon_size_px: Some(120),
                    ..Default::default()
                }),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(clamped_hi.orb_mode, OrbMode::Always);
        assert!(!clamped_hi.auto_hide_hud);
        assert_eq!(clamped_hi.dock.icon_size_px, 72);

        drop(store);
        let reopened = LabStore::open_with_mode(StoreMode::CustomDir(dir.clone())).unwrap();
        let persisted = reopened.load_settings();
        assert_eq!(persisted.orb_mode, OrbMode::Always);
        assert_eq!(persisted.dock.scope, DockScope::PerDesktop);
        assert_eq!(persisted.dock.position, DockPosition::Left);
        assert_eq!(persisted.dock.icon_size_px, 72);
        assert!(!persisted.dock.show_recycle_bin);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn legacy_settings_json_deserializes_with_dock_defaults() {
        let legacy = r#"{"layoutMode":"free","iconSize":"large","autoHideTaskbar":false,"autoHideHud":true,"gridCellW":128,"gridCellH":132,"gridOriginX":20,"gridOriginY":20,"desktopsRootDir":null}"#;
        let parsed: LabSettings = serde_json::from_str(legacy).unwrap();
        assert_eq!(parsed.layout_mode, LayoutMode::Free);
        assert_eq!(parsed.icon_size, IconSize::Large);
        assert!(parsed.auto_hide_hud);
        assert_eq!(parsed.orb_mode, OrbMode::AutoDim);
        assert!(parsed.dock.enabled);
        assert_eq!(parsed.dock.scope, DockScope::Global);
        assert_eq!(parsed.dock.position, DockPosition::Bottom);
        assert_eq!(parsed.dock.icon_size_px, 48);
    }

    fn make_dock_item(rid: &str, title: &str) -> DockResourceItem {
        DockResourceItem {
            id: format!("di-{rid}"),
            resource_id: rid.to_string(),
            title: title.to_string(),
            kind: "app".to_string(),
            icon: "AppWindow".to_string(),
            target: format!("C:\\mock\\{rid}.exe"),
        }
    }

    #[test]
    fn dock_entries_global_and_per_desktop_isolation() {
        let (dir, store, desk_a) = setup("dock-scope");
        let desk_b = store.create_blank_desktop(Some("桌面 B")).unwrap();

        let key_global = dock_scope_key(DockScope::Global, &desk_a.id);
        let key_a = dock_scope_key(DockScope::PerDesktop, &desk_a.id);
        let key_b = dock_scope_key(DockScope::PerDesktop, &desk_b.id);
        assert_eq!(key_global, "global");
        assert_ne!(key_a, key_b);

        store
            .save_dock_entries(
                &key_global,
                vec![DockEntry::Item {
                    item: make_dock_item("g1", "Global App"),
                }],
            )
            .unwrap();
        store
            .save_dock_entries(
                &key_a,
                vec![DockEntry::Item {
                    item: make_dock_item("a1", "Desk A App"),
                }],
            )
            .unwrap();
        store
            .save_dock_entries(
                &key_b,
                vec![DockEntry::Item {
                    item: make_dock_item("b1", "Desk B App"),
                }],
            )
            .unwrap();

        drop(store);
        let reopened = LabStore::open_with_mode(StoreMode::CustomDir(dir.clone())).unwrap();
        assert_eq!(reopened.load_dock_entries(&key_global).len(), 1);
        assert!(matches!(
            &reopened.load_dock_entries(&key_a)[0],
            DockEntry::Item { item } if item.resource_id == "a1"
        ));
        assert!(matches!(
            &reopened.load_dock_entries(&key_b)[0],
            DockEntry::Item { item } if item.resource_id == "b1"
        ));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn dock_entries_normalize_dedup_and_unwrap_single_item_folder() {
        let (dir, store, _desk_a) = setup("dock-norm");
        let saved = store
            .save_dock_entries(
                "global",
                vec![
                    DockEntry::Folder {
                        id: "empty".to_string(),
                        name: "空组".to_string(),
                        items: vec![],
                    },
                    DockEntry::Folder {
                        id: "single".to_string(),
                        name: "单项组".to_string(),
                        items: vec![make_dock_item("r1", "One")],
                    },
                    DockEntry::Item {
                        item: make_dock_item("r1", "Dup One"),
                    },
                    DockEntry::Folder {
                        id: "pair".to_string(),
                        name: "   ".to_string(),
                        items: vec![
                            make_dock_item("r2", "Two"),
                            make_dock_item("r3", "Three"),
                            make_dock_item("r2", "Dup Two"),
                        ],
                    },
                ],
            )
            .unwrap();

        assert_eq!(saved.len(), 2);
        assert!(matches!(
            &saved[0],
            DockEntry::Item { item } if item.resource_id == "r1"
        ));
        assert!(matches!(
            &saved[1],
            DockEntry::Folder { name, items, .. } if name == "新文件夹" && items.len() == 2
        ));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn migrate_desktop_folder_moves_files_and_preserves_state() {
        let dir = std::env::temp_dir().join(format!(
            "orbitstart-migrate-desktop-folder-{}-{}",
            std::process::id(),
            now_ms()
        ));
        fs::create_dir_all(&dir).unwrap();
        let store = LabStore::open_with_mode(StoreMode::CustomDir(dir.clone())).unwrap();
        let desk = store.create_blank_desktop(Some("研究桌面")).unwrap();
        let old_dir = PathBuf::from(&desk.folder);

        // Seed files & nested folder inside the desktop.
        fs::write(old_dir.join("paper.pdf"), "pdf-content").unwrap();
        fs::create_dir_all(old_dir.join("notes")).unwrap();
        fs::write(old_dir.join("notes").join("draft.md"), "# Draft").unwrap();

        // Set custom icon coordinates (switch to free layout to verify exact pixel preservation), custom wallpaper, and per-desktop dock entry.
        store
            .update_settings(PartialSettings {
                layout_mode: Some(LayoutMode::Free),
                ..PartialSettings::default()
            })
            .unwrap();
        let mut custom_pos = HashMap::new();
        custom_pos.insert(
            "file:paper.pdf".to_string(),
            IconPosition { x: 340.0, y: 220.0 },
        );
        custom_pos.insert(
            "file:notes".to_string(),
            IconPosition { x: 460.0, y: 220.0 },
        );
        store.update_positions(&desk.id, custom_pos).unwrap();

        let wp = DesktopWallpaperConfig {
            source: "solid".to_string(),
            background_color: "#1E293B".to_string(),
            ..DesktopWallpaperConfig::default()
        };
        store.set_desktop_wallpaper(&desk.id, wp.clone()).unwrap();
        let dock_scope = format!("desktop:{}", desk.id);
        store
            .save_dock_entries(
                &dock_scope,
                vec![DockEntry::Item {
                    item: make_dock_item("res-42", "Notion"),
                }],
            )
            .unwrap();

        // Migrate desktop folder to a new location.
        let new_dir = dir.join("relocated-home").join("research-desk");
        let report = store.migrate_desktop_folder(&desk.id, &new_dir).unwrap();
        assert_eq!(report.desktop.id, desk.id);
        assert_eq!(report.desktop.name, "研究桌面");
        assert_eq!(report.moved_entries, 2);
        assert!(!old_dir.exists(), "old folder should be moved away");
        assert!(new_dir.join("paper.pdf").is_file());
        assert!(new_dir.join("notes").join("draft.md").is_file());

        // Verify coordinates, wallpaper, and dock entries are 100% preserved.
        let scan = store.scan_desktop(&desk.id).unwrap();
        let paper = scan.items.iter().find(|i| i.name == "paper.pdf").unwrap();
        let notes = scan.items.iter().find(|i| i.name == "notes").unwrap();
        assert!((paper.x - 340.0).abs() < 0.01 && (paper.y - 220.0).abs() < 0.01);
        assert!((notes.x - 460.0).abs() < 0.01 && (notes.y - 220.0).abs() < 0.01);

        let after_wp = store.get_desktop_wallpaper(&desk.id).unwrap();
        assert_eq!(after_wp.source, "solid");
        assert_eq!(after_wp.background_color, "#1E293B");

        let after_dock = store.load_dock_entries(&dock_scope);
        assert_eq!(after_dock.len(), 1);
        assert!(matches!(&after_dock[0], DockEntry::Item { item } if item.resource_id == "res-42"));

        // Reject migrating into a subdirectory of itself.
        let self_sub = new_dir.join("sub");
        assert!(store.migrate_desktop_folder(&desk.id, &self_sub).is_err());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn migrate_resources_between_desktops_moves_files_and_folders() {
        let dir = std::env::temp_dir().join(format!(
            "orbitstart-quick-migrate-resources-{}-{}",
            std::process::id(),
            now_ms()
        ));
        fs::create_dir_all(&dir).unwrap();
        let store = LabStore::open_with_mode(StoreMode::CustomDir(dir.clone())).unwrap();
        let desk_a = store.create_blank_desktop(Some("桌面甲")).unwrap();
        let desk_b = store.create_blank_desktop(Some("桌面乙")).unwrap();
        let dir_a = PathBuf::from(&desk_a.folder);
        let dir_b = PathBuf::from(&desk_b.folder);

        let f1 = dir_a.join("report.txt");
        let sub = dir_a.join("assets");
        fs::write(&f1, "hello").unwrap();
        fs::create_dir_all(&sub).unwrap();
        fs::write(sub.join("logo.svg"), "<svg/>").unwrap();

        let report = store
            .migrate_resources_between_desktops(
                &desk_a.id,
                &desk_b.id,
                &["file:report.txt".to_string(), "file:assets".to_string()],
                &[
                    f1.to_string_lossy().to_string(),
                    sub.to_string_lossy().to_string(),
                ],
                TransferMode::Move,
                ConflictPolicy::KeepBoth,
            )
            .unwrap();
        assert_eq!(report.moved, 2);
        assert!(report.errors.is_empty());
        assert!(!f1.exists());
        assert!(!sub.exists());
        assert!(dir_b.join("report.txt").is_file());
        assert!(dir_b.join("assets").join("logo.svg").is_file());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn todo_and_monitor_opacity_accept_ratio_and_percent_and_clamp_dimensions() {
        let dir = std::env::temp_dir().join(format!(
            "orbitstart-slider-opacity-{}-{}",
            std::process::id(),
            now_ms()
        ));
        fs::create_dir_all(&dir).unwrap();
        let store = LabStore::open_with_mode(StoreMode::CustomDir(dir.clone())).unwrap();

        let (s1, _) = store
            .update_settings(PartialSettings {
                todo: Some(PartialDesktopTodoSettings {
                    opacity: Some(0.45),
                    width_px: Some(520),
                    max_height_px: Some(820),
                    ..PartialDesktopTodoSettings::default()
                }),
                monitor: Some(PartialDesktopMonitorSettings {
                    opacity: Some(0.76),
                    text_opacity: Some(0.6),
                    ..PartialDesktopMonitorSettings::default()
                }),
                ..PartialSettings::default()
            })
            .unwrap();
        assert!((s1.todo.opacity - 0.45).abs() < 1e-6);
        assert_eq!(s1.todo.width_px, 520);
        assert_eq!(s1.todo.max_height_px, 820);
        assert!((s1.monitor.opacity - 0.76).abs() < 1e-6);
        assert!((s1.monitor.text_opacity - 0.6).abs() < 1e-6);

        // Also accept percentage values (> 1.0) gracefully.
        let (s2, _) = store
            .update_settings(PartialSettings {
                todo: Some(PartialDesktopTodoSettings {
                    opacity: Some(64.0),
                    ..PartialDesktopTodoSettings::default()
                }),
                monitor: Some(PartialDesktopMonitorSettings {
                    opacity: Some(30.0),
                    text_opacity: Some(85.0),
                    ..PartialDesktopMonitorSettings::default()
                }),
                ..PartialSettings::default()
            })
            .unwrap();
        assert!((s2.todo.opacity - 0.64).abs() < 1e-6);
        assert!((s2.monitor.opacity - 0.30).abs() < 1e-6);
        assert!((s2.monitor.text_opacity - 0.85).abs() < 1e-6);

        let _ = fs::remove_dir_all(&dir);
    }
}
