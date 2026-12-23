use serde::{Deserialize, Serialize};
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

const COPY_CHUNK_BYTES: usize = 256 * 1024;
static PART_SEQ: AtomicU64 = AtomicU64::new(1);

pub const DEST_EXISTS_PREFIX: &str = "DEST_EXISTS: ";
pub const TYPE_MISMATCH_PREFIX: &str = "TYPE_MISMATCH: ";

pub fn is_already_exists_err(msg: &str) -> bool {
    msg.starts_with(DEST_EXISTS_PREFIX)
}

#[allow(dead_code)]
pub fn is_type_mismatch_err(msg: &str) -> bool {
    msg.starts_with(TYPE_MISMATCH_PREFIX)
}
const RESERVED_WIN_NAMES: [&str; 22] = [
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

#[derive(Clone, Copy, Debug, Eq, PartialEq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileIdentity {
    pub volume_serial: u32,
    pub file_index: u64,
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RecycleOutcome {
    Recycled,
    CannotRecycle(String),
}

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ConflictPolicy {
    #[default]
    Ask,
    KeepBoth,
    Skip,
    Overwrite,
}

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TransferMode {
    #[default]
    Copy,
    Move,
    Reference,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConflictEntry {
    pub name: String,
    pub src_path: String,
    pub dest_path: String,
    pub src_size: u64,
    pub dest_size: u64,
    #[serde(default)]
    pub dest_is_dir: bool,
    #[serde(default)]
    pub type_mismatch: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransferItemResult {
    pub src_path: String,
    pub dest_name: String,
    pub action: String,
    pub status: String, // "done" | "skipped" | "cancelled" | "error"
    pub bytes_copied: u64,
    pub error: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransferProgressPayload {
    pub job_id: String,
    pub desktop_id: String,
    pub mode: String,
    #[serde(default = "default_conflict_policy_keep_both")]
    pub conflict_policy: ConflictPolicy,
    pub status: String, // "running" | "completed" | "cancelled" | "failed"
    pub total_files: usize,
    pub done_files: usize,
    pub total_bytes: u64,
    pub done_bytes: u64,
    pub current_file: String,
    pub items: Vec<TransferItemResult>,
    pub pending_retry_paths: Vec<String>,
}

fn default_conflict_policy_keep_both() -> ConflictPolicy {
    ConflictPolicy::KeepBoth
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentDownloadEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub ext: String,
    pub size_bytes: u64,
    pub modified_ms: u64,
}

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

pub fn strip_verbatim_prefix(path: &Path) -> PathBuf {
    let raw = path.to_string_lossy();
    if let Some(rest) = raw.strip_prefix(r"\\?\UNC\") {
        PathBuf::from(format!(r"\\{rest}"))
    } else if let Some(rest) = raw.strip_prefix(r"\\?\") {
        PathBuf::from(rest)
    } else {
        path.to_path_buf()
    }
}

pub fn canonical_folder_key(path: &Path) -> String {
    let resolved = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let cleaned = strip_verbatim_prefix(&resolved);
    let mut text = cleaned.to_string_lossy().to_string();
    #[cfg(windows)]
    {
        text = text.replace('/', "\\");
        while text.len() > 3 && text.ends_with('\\') {
            text.pop();
        }
        text.to_lowercase()
    }
    #[cfg(not(windows))]
    {
        while text.len() > 1 && text.ends_with('/') {
            text.pop();
        }
        text
    }
}

pub fn validate_file_name(name: &str) -> Result<(), String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("名称不能为空".to_string());
    }
    if name != trimmed && (name.ends_with(' ') || name.starts_with(' ')) {
        return Err("文件名首尾不能包含空格".to_string());
    }
    if trimmed == "." || trimmed == ".." {
        return Err("无效的文件名".to_string());
    }
    if trimmed.ends_with('.') {
        return Err("Windows 文件名不能以句点结尾".to_string());
    }
    if trimmed.chars().any(|c| {
        matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || c.is_control()
    }) {
        return Err("文件名不能包含 \\ / : * ? \" < > | 或控制字符".to_string());
    }
    let stem = trimmed
        .split('.')
        .next()
        .unwrap_or(trimmed)
        .to_ascii_uppercase();
    if RESERVED_WIN_NAMES.contains(&stem.as_str()) {
        return Err(format!("“{trimmed}”是 Windows 保留设备名，无法使用"));
    }
    Ok(())
}

pub fn unique_dest_path_starting_at(dir: &Path, file_name: &str, start_index: usize) -> PathBuf {
    if start_index == 0 {
        let candidate = dir.join(file_name);
        if !candidate.exists() {
            return candidate;
        }
    }
    let p = Path::new(file_name);
    let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or(file_name);
    let ext = p.extension().and_then(|s| s.to_str()).unwrap_or("");
    let begin = start_index.max(1);
    for index in begin..(begin + 10_000) {
        let next_name = if ext.is_empty() {
            format!("{stem} ({index})")
        } else {
            format!("{stem} ({index}).{ext}")
        };
        let next_path = dir.join(next_name);
        if !next_path.exists() {
            return next_path;
        }
    }
    let seq = PART_SEQ.fetch_add(1, Ordering::Relaxed);
    dir.join(format!(
        "{stem} ({}-{seq}){}",
        now_ms(),
        if ext.is_empty() {
            String::new()
        } else {
            format!(".{ext}")
        }
    ))
}

#[allow(dead_code)]
pub fn unique_dest_path(dir: &Path, file_name: &str) -> PathBuf {
    unique_dest_path_starting_at(dir, file_name, 0)
}

#[cfg(windows)]
fn is_drive_root(path: &Path) -> bool {
    let cleaned = strip_verbatim_prefix(path);
    let s = cleaned.to_string_lossy().replace('/', "\\");
    let bytes = s.as_bytes();
    (bytes.len() == 2 && bytes[1] == b':' && bytes[0].is_ascii_alphabetic())
        || (bytes.len() == 3
            && bytes[1] == b':'
            && bytes[2] == b'\\'
            && bytes[0].is_ascii_alphabetic())
}

#[cfg(windows)]
fn windows_desktop_dirs() -> Vec<String> {
    use windows::Win32::{
        System::Com::CoTaskMemFree,
        UI::Shell::{
            FOLDERID_Desktop, FOLDERID_PublicDesktop, SHGetKnownFolderPath, KF_FLAG_DEFAULT,
        },
    };
    let mut keys = Vec::new();
    if let Ok(profile) = std::env::var("USERPROFILE") {
        keys.push(canonical_folder_key(
            &PathBuf::from(&profile).join("Desktop"),
        ));
        keys.push(canonical_folder_key(
            &PathBuf::from(&profile).join("OneDrive").join("Desktop"),
        ));
    }
    for folder_id in [&FOLDERID_Desktop, &FOLDERID_PublicDesktop] {
        unsafe {
            if let Ok(ptr) = SHGetKnownFolderPath(folder_id, KF_FLAG_DEFAULT, None) {
                if !ptr.is_null() {
                    if let Ok(text) = ptr.to_string() {
                        if !text.trim().is_empty() {
                            keys.push(canonical_folder_key(Path::new(&text)));
                        }
                    }
                    CoTaskMemFree(Some(ptr.0.cast()));
                }
            }
        }
    }
    keys.sort();
    keys.dedup();
    keys
}

#[cfg(windows)]
pub fn resolve_native_desktop_dirs() -> (Option<PathBuf>, Option<PathBuf>) {
    use windows::Win32::{
        System::Com::CoTaskMemFree,
        UI::Shell::{
            FOLDERID_Desktop, FOLDERID_PublicDesktop, SHGetKnownFolderPath, KF_FLAG_DEFAULT,
        },
    };
    let query = |folder_id: &windows::core::GUID| -> Option<PathBuf> {
        unsafe {
            let ptr = SHGetKnownFolderPath(folder_id, KF_FLAG_DEFAULT, None).ok()?;
            if ptr.is_null() {
                return None;
            }
            let text = ptr.to_string().ok();
            CoTaskMemFree(Some(ptr.0.cast()));
            text.filter(|t| !t.trim().is_empty())
                .map(PathBuf::from)
                .filter(|p| p.is_dir())
        }
    };
    let user_desktop = query(&FOLDERID_Desktop).or_else(|| {
        std::env::var_os("USERPROFILE")
            .map(|p| PathBuf::from(p).join("Desktop"))
            .filter(|p| p.is_dir())
    });
    let public_desktop = query(&FOLDERID_PublicDesktop).filter(|pub_dir| {
        user_desktop
            .as_ref()
            .is_none_or(|u| canonical_folder_key(u) != canonical_folder_key(pub_dir))
    });
    (user_desktop, public_desktop)
}

#[cfg(not(windows))]
pub fn resolve_native_desktop_dirs() -> (Option<PathBuf>, Option<PathBuf>) {
    (None, None)
}

fn validate_folder_safety_rules(path: &Path) -> Result<(), String> {
    let key = canonical_folder_key(path);
    #[cfg(windows)]
    {
        if is_drive_root(path) {
            return Err("出于安全考虑，不能直接将整个磁盘根目录设为文件桌面".to_string());
        }
        for desk_key in windows_desktop_dirs() {
            if key == desk_key {
                return Err(
                    "不能直接将真实的 Windows 桌面目录设为 Orbit 文件桌面（请另选目录，保留原桌面独立）"
                        .to_string(),
                );
            }
        }
        for env_name in ["WINDIR", "SystemRoot"] {
            if let Ok(val) = std::env::var(env_name) {
                let sys_key = canonical_folder_key(Path::new(&val));
                if key == sys_key || key.starts_with(&format!("{sys_key}\\")) {
                    return Err("不能将 Windows 系统目录设为文件桌面".to_string());
                }
            }
        }
        for env_name in ["ProgramFiles", "ProgramFiles(x86)"] {
            if let Ok(val) = std::env::var(env_name) {
                let pf_key = canonical_folder_key(Path::new(&val));
                if key == pf_key || key.starts_with(&format!("{pf_key}\\")) {
                    return Err("不能将 Program Files 安装目录设为文件桌面".to_string());
                }
            }
        }
    }

    if let Ok(exe) = std::env::current_exe() {
        if let Some(exe_dir) = exe.parent() {
            let exe_key = canonical_folder_key(exe_dir);
            if key == exe_key {
                return Err("不能将 OrbitStart 程序目录直接设为文件桌面".to_string());
            }
        }
    }

    Ok(())
}

pub fn validate_mount_folder(path: &Path) -> Result<(), String> {
    let raw = path.to_string_lossy();
    if raw.trim().is_empty() {
        return Err("文件夹路径不能为空".to_string());
    }
    if !path.exists() {
        return Err(format!("目录不存在或驱动器未连接: {}", path.display()));
    }
    if !path.is_dir() {
        return Err(format!("指定路径不是文件夹: {}", path.display()));
    }
    validate_folder_safety_rules(path)
}

pub fn validate_desktop_target_folder(path: &Path) -> Result<(), String> {
    let raw = path.to_string_lossy();
    if raw.trim().is_empty() {
        return Err("目标目录路径不能为空".to_string());
    }
    if path.exists() && !path.is_dir() {
        return Err(format!("目标路径已存在且不是文件夹: {}", path.display()));
    }
    if !path.exists() {
        let mut ancestor = path.parent();
        let mut has_existing_ancestor = false;
        while let Some(a) = ancestor {
            if a.exists() {
                has_existing_ancestor = a.is_dir();
                break;
            }
            ancestor = a.parent();
        }
        if !has_existing_ancestor {
            return Err(format!(
                "目标路径所在驱动器或父目录不可访问: {}",
                path.display()
            ));
        }
    }
    validate_folder_safety_rules(path)
}

#[cfg(windows)]
pub fn query_file_identity(path: &Path) -> Option<FileIdentity> {
    use std::os::windows::fs::OpenOptionsExt;
    use std::os::windows::io::AsRawHandle;
    use windows::Win32::{
        Foundation::HANDLE,
        Storage::FileSystem::{
            GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION, FILE_FLAG_BACKUP_SEMANTICS,
            FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_SHARE_WRITE,
        },
    };

    let file = OpenOptions::new()
        .access_mode(0)
        .share_mode((FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE).0)
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS.0)
        .open(path)
        .ok()?;
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    unsafe {
        GetFileInformationByHandle(HANDLE(file.as_raw_handle()), &mut info).ok()?;
    }
    let file_index = ((info.nFileIndexHigh as u64) << 32) | (info.nFileIndexLow as u64);
    if file_index == 0 {
        return None;
    }
    Some(FileIdentity {
        volume_serial: info.dwVolumeSerialNumber,
        file_index,
    })
}

#[cfg(not(windows))]
pub fn query_file_identity(_path: &Path) -> Option<FileIdentity> {
    None
}

#[cfg(windows)]
pub fn free_disk_space_bytes(path: &Path) -> Option<u64> {
    use windows::core::PCWSTR;
    use windows::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;

    let mut probe = path;
    while !probe.exists() {
        probe = probe.parent()?;
    }
    let clean = strip_verbatim_prefix(probe);
    let wide: Vec<u16> = clean
        .as_os_str()
        .to_string_lossy()
        .encode_utf16()
        .chain([0])
        .collect();
    let mut free_avail: u64 = 0;
    let res =
        unsafe { GetDiskFreeSpaceExW(PCWSTR(wide.as_ptr()), Some(&mut free_avail), None, None) };
    if res.is_ok() {
        Some(free_avail)
    } else {
        None
    }
}

#[cfg(not(windows))]
pub fn free_disk_space_bytes(_path: &Path) -> Option<u64> {
    None
}

#[cfg(windows)]
pub fn copy_text_to_clipboard(text: &str) -> Result<(), String> {
    use windows::Win32::{
        Foundation::{GlobalFree, HANDLE},
        System::{
            DataExchange::{CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData},
            Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE},
        },
    };
    const CF_UNICODETEXT: u32 = 13;

    let utf16: Vec<u16> = text.encode_utf16().chain([0]).collect();
    let byte_len = utf16.len() * std::mem::size_of::<u16>();

    unsafe {
        OpenClipboard(None).map_err(|e| format!("打开剪贴板失败: {e}"))?;
        let res = (|| -> Result<(), String> {
            EmptyClipboard().map_err(|e| format!("清空剪贴板失败: {e}"))?;
            let hmem = GlobalAlloc(GMEM_MOVEABLE, byte_len)
                .map_err(|e| format!("分配剪贴板内存失败: {e}"))?;
            let ptr = GlobalLock(hmem);
            if ptr.is_null() {
                let _ = GlobalFree(Some(hmem));
                return Err("锁定剪贴板内存失败".to_string());
            }
            std::ptr::copy_nonoverlapping(utf16.as_ptr(), ptr.cast::<u16>(), utf16.len());
            let _ = GlobalUnlock(hmem);
            if let Err(err) = SetClipboardData(CF_UNICODETEXT, Some(HANDLE(hmem.0))) {
                let _ = GlobalFree(Some(hmem));
                return Err(format!("写入剪贴板失败: {err}"));
            }
            Ok(())
        })();
        let _ = CloseClipboard();
        res
    }
}

#[cfg(not(windows))]
pub fn copy_text_to_clipboard(_text: &str) -> Result<(), String> {
    Err("仅支持 Windows".to_string())
}

#[cfg(windows)]
pub fn copy_files_to_clipboard(paths: &[PathBuf], is_cut: bool) -> Result<(), String> {
    use windows::core::w;
    use windows::Win32::{
        Foundation::{GlobalFree, HANDLE, POINT},
        System::{
            DataExchange::{
                CloseClipboard, EmptyClipboard, OpenClipboard, RegisterClipboardFormatW,
                SetClipboardData,
            },
            Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE, GMEM_ZEROINIT},
        },
        UI::Shell::DROPFILES,
    };

    const CF_HDROP: u32 = 15;
    const DROPEFFECT_COPY: u32 = 1;
    const DROPEFFECT_MOVE: u32 = 2;

    if paths.is_empty() {
        return Err("没有可复制的文件".to_string());
    }

    let mut wide_paths: Vec<u16> = Vec::new();
    for p in paths {
        let clean = strip_verbatim_prefix(p);
        wide_paths.extend(clean.to_string_lossy().encode_utf16());
        wide_paths.push(0);
    }
    wide_paths.push(0);

    let header_size = std::mem::size_of::<DROPFILES>();
    let total_bytes = header_size + wide_paths.len() * std::mem::size_of::<u16>();

    unsafe {
        OpenClipboard(None).map_err(|e| format!("打开剪贴板失败: {e}"))?;
        let res = (|| -> Result<(), String> {
            EmptyClipboard().map_err(|e| format!("清空剪贴板失败: {e}"))?;

            let hdrop_mem = GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, total_bytes)
                .map_err(|e| format!("分配剪贴板内存失败: {e}"))?;
            let ptr = GlobalLock(hdrop_mem);
            if ptr.is_null() {
                let _ = GlobalFree(Some(hdrop_mem));
                return Err("锁定剪贴板内存失败".to_string());
            }
            let drop_files = DROPFILES {
                pFiles: header_size as u32,
                pt: POINT { x: 0, y: 0 },
                fNC: false.into(),
                fWide: true.into(),
            };
            std::ptr::write(ptr.cast::<DROPFILES>(), drop_files);
            std::ptr::copy_nonoverlapping(
                wide_paths.as_ptr(),
                ptr.cast::<u8>().add(header_size).cast::<u16>(),
                wide_paths.len(),
            );
            let _ = GlobalUnlock(hdrop_mem);
            if let Err(err) = SetClipboardData(CF_HDROP, Some(HANDLE(hdrop_mem.0))) {
                let _ = GlobalFree(Some(hdrop_mem));
                return Err(format!("写入文件剪贴板失败: {err}"));
            }

            let fmt_effect = RegisterClipboardFormatW(w!("Preferred DropEffect"));
            if fmt_effect != 0 {
                if let Ok(heffect) =
                    GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, std::mem::size_of::<u32>())
                {
                    let eptr = GlobalLock(heffect);
                    if !eptr.is_null() {
                        let effect = if is_cut {
                            DROPEFFECT_MOVE
                        } else {
                            DROPEFFECT_COPY
                        };
                        std::ptr::write(eptr.cast::<u32>(), effect);
                        let _ = GlobalUnlock(heffect);
                        if SetClipboardData(fmt_effect, Some(HANDLE(heffect.0))).is_err() {
                            let _ = GlobalFree(Some(heffect));
                        }
                    } else {
                        let _ = GlobalFree(Some(heffect));
                    }
                }
            }

            Ok(())
        })();
        let _ = CloseClipboard();
        res
    }
}

#[cfg(not(windows))]
pub fn copy_files_to_clipboard(_paths: &[PathBuf], _is_cut: bool) -> Result<(), String> {
    Err("仅支持 Windows".to_string())
}

#[cfg(windows)]
pub fn read_files_from_clipboard() -> Result<(Vec<PathBuf>, bool), String> {
    use windows::core::w;
    use windows::Win32::{
        Foundation::HGLOBAL,
        System::{
            DataExchange::{
                CloseClipboard, GetClipboardData, IsClipboardFormatAvailable, OpenClipboard,
                RegisterClipboardFormatW,
            },
            Memory::{GlobalLock, GlobalUnlock},
        },
        UI::Shell::{DragQueryFileW, HDROP},
    };

    const CF_HDROP: u32 = 15;
    const DROPEFFECT_COPY: u32 = 1;
    const DROPEFFECT_MOVE: u32 = 2;

    unsafe {
        if IsClipboardFormatAvailable(CF_HDROP).is_err() {
            return Ok((Vec::new(), false));
        }
        OpenClipboard(None).map_err(|e| format!("打开剪贴板失败: {e}"))?;
        let res = (|| -> Result<(Vec<PathBuf>, bool), String> {
            let handle = match GetClipboardData(CF_HDROP) {
                Ok(h) if !h.0.is_null() => h,
                _ => return Ok((Vec::new(), false)),
            };
            let hdrop = HDROP(handle.0);
            let count = DragQueryFileW(hdrop, 0xFFFF_FFFF, None);
            let mut out = Vec::with_capacity(count as usize);
            for idx in 0..count {
                let len = DragQueryFileW(hdrop, idx, None);
                if len == 0 {
                    continue;
                }
                let mut buf = vec![0u16; (len + 1) as usize];
                let copied = DragQueryFileW(hdrop, idx, Some(&mut buf));
                if copied > 0 {
                    let s = String::from_utf16_lossy(&buf[..copied as usize]);
                    if !s.trim().is_empty() {
                        out.push(PathBuf::from(s));
                    }
                }
            }

            let mut is_cut = false;
            let fmt_effect = RegisterClipboardFormatW(w!("Preferred DropEffect"));
            if fmt_effect != 0 && IsClipboardFormatAvailable(fmt_effect).is_ok() {
                if let Ok(ehandle) = GetClipboardData(fmt_effect) {
                    if !ehandle.0.is_null() {
                        let ptr = GlobalLock(HGLOBAL(ehandle.0));
                        if !ptr.is_null() {
                            let effect = std::ptr::read_unaligned(ptr.cast::<u32>());
                            is_cut =
                                (effect & DROPEFFECT_MOVE) != 0 && (effect & DROPEFFECT_COPY) == 0;
                            let _ = GlobalUnlock(HGLOBAL(ehandle.0));
                        }
                    }
                }
            }

            Ok((out, is_cut))
        })();
        let _ = CloseClipboard();
        res
    }
}

#[cfg(not(windows))]
pub fn read_files_from_clipboard() -> Result<(Vec<PathBuf>, bool), String> {
    Ok((Vec::new(), false))
}

#[cfg(windows)]
pub fn show_item_properties(path: &Path) -> Result<(), String> {
    use windows::core::PCWSTR;
    use windows::Win32::UI::Shell::{SHObjectProperties, SHOP_FILEPATH};

    let clean = strip_verbatim_prefix(path);
    if !clean.exists() {
        return Err(format!("路径不存在: {}", clean.display()));
    }
    let wide: Vec<u16> = clean.to_string_lossy().encode_utf16().chain([0]).collect();
    let ok =
        unsafe { SHObjectProperties(None, SHOP_FILEPATH, PCWSTR(wide.as_ptr()), PCWSTR::null()) };
    if ok.as_bool() {
        Ok(())
    } else {
        Err("无法打开 Windows 属性窗口".to_string())
    }
}

#[cfg(not(windows))]
pub fn show_item_properties(_path: &Path) -> Result<(), String> {
    Err("仅支持 Windows".to_string())
}

#[cfg(windows)]
pub fn open_with_dialog(path: &Path) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    let clean = strip_verbatim_prefix(path);
    if !clean.exists() {
        return Err(format!("路径不存在: {}", clean.display()));
    }
    std::process::Command::new("rundll32.exe")
        .raw_arg(format!("shell32.dll,OpenAs_RunDLL {}", clean.display()))
        .creation_flags(0x0800_0000)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("打开“打开方式”对话框失败: {e}"))
}

#[cfg(not(windows))]
pub fn open_with_dialog(_path: &Path) -> Result<(), String> {
    Err("仅支持 Windows".to_string())
}

#[cfg(windows)]
pub fn open_in_terminal(path: &Path) -> Result<(), String> {
    let clean = strip_verbatim_prefix(path);
    let target_dir = if clean.is_dir() {
        clean
    } else {
        clean
            .parent()
            .map(Path::to_path_buf)
            .ok_or_else(|| "无法解析目标目录".to_string())?
    };
    if !target_dir.exists() {
        return Err(format!("目录不存在: {}", target_dir.display()));
    }
    if std::process::Command::new("wt.exe")
        .arg("-d")
        .arg(&target_dir)
        .spawn()
        .is_ok()
    {
        return Ok(());
    }
    let escaped = target_dir.to_string_lossy().replace('\'', "''");
    std::process::Command::new("powershell.exe")
        .args([
            "-NoExit",
            "-Command",
            &format!("Set-Location -LiteralPath '{escaped}'"),
        ])
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("打开终端失败: {e}"))
}

#[cfg(not(windows))]
pub fn open_in_terminal(_path: &Path) -> Result<(), String> {
    Err("仅支持 Windows".to_string())
}

#[cfg(windows)]
struct StaComGuard(bool);
#[cfg(windows)]
impl StaComGuard {
    fn init() -> Self {
        use windows::Win32::System::Com::{CoInitializeEx, COINIT_APARTMENTTHREADED};
        let ok = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) }.is_ok();
        Self(ok)
    }
}
#[cfg(windows)]
impl Drop for StaComGuard {
    fn drop(&mut self) {
        if self.0 {
            unsafe { windows::Win32::System::Com::CoUninitialize() };
        }
    }
}

#[cfg(windows)]
pub fn recycle_path(path: &Path) -> Result<RecycleOutcome, String> {
    use windows::{
        core::PCWSTR,
        Win32::{
            System::Com::{CoCreateInstance, CLSCTX_ALL},
            UI::Shell::{
                FileOperation, IFileOperation, IShellItem, SHCreateItemFromParsingName,
                FOFX_ADDUNDORECORD, FOFX_RECYCLEONDELETE, FOF_ALLOWUNDO, FOF_NOCONFIRMATION,
                FOF_NOERRORUI, FOF_SILENT,
            },
        },
    };

    let clean = super::drag_drop::normalize_shell_path(path)?;
    let wide: Vec<u16> = clean
        .as_os_str()
        .to_string_lossy()
        .encode_utf16()
        .chain([0])
        .collect();

    let _com = StaComGuard::init();
    let op: IFileOperation = unsafe { CoCreateInstance(&FileOperation, None, CLSCTX_ALL) }
        .map_err(|e| format!("创建 IFileOperation 失败: {e}"))?;
    let flags = FOFX_RECYCLEONDELETE
        | FOF_ALLOWUNDO
        | FOF_NOCONFIRMATION
        | FOF_NOERRORUI
        | FOF_SILENT
        | FOFX_ADDUNDORECORD;

    unsafe {
        op.SetOperationFlags(flags)
            .map_err(|e| format!("设置回收站操作标志失败: {e}"))?;
        let item: IShellItem = SHCreateItemFromParsingName(PCWSTR(wide.as_ptr()), None)
            .map_err(|e| format!("解析文件路径失败 ({}): {e}", clean.display()))?;
        op.DeleteItem(&item, None)
            .map_err(|e| format!("加入回收站删除队列失败: {e}"))?;
        match op.PerformOperations() {
            Ok(()) => {
                let aborted = op
                    .GetAnyOperationsAborted()
                    .map(|b| b.as_bool())
                    .unwrap_or(false);
                if aborted && path.exists() {
                    Ok(RecycleOutcome::CannotRecycle(
                        "回收站操作已中止或当前卷不支持回收站".to_string(),
                    ))
                } else if path.exists() {
                    Ok(RecycleOutcome::CannotRecycle(
                        "目标文件仍存在于原位置（可能被占用或不支持回收站）".to_string(),
                    ))
                } else {
                    Ok(RecycleOutcome::Recycled)
                }
            }
            Err(err) => {
                if path.exists() {
                    Ok(RecycleOutcome::CannotRecycle(format!(
                        "无法移入回收站（{err}）"
                    )))
                } else {
                    Ok(RecycleOutcome::Recycled)
                }
            }
        }
    }
}

#[cfg(not(windows))]
pub fn recycle_path(_path: &Path) -> Result<RecycleOutcome, String> {
    Err("仅支持 Windows".to_string())
}

pub fn permanent_delete_path(path: &Path) -> Result<(), String> {
    if !path.exists() {
        return Ok(());
    }
    if path.is_dir() {
        return Err("出于安全考虑，请先在资源管理器中手动确认删除非空文件夹".to_string());
    }
    fs::remove_file(path).map_err(|e| format!("永久删除失败 ({}): {e}", path.display()))
}

fn is_dest_directory(dest: &Path) -> bool {
    fs::symlink_metadata(dest).is_ok_and(|m| m.is_dir())
}

fn type_mismatch_dir_error(dest: &Path) -> String {
    format!(
        "{TYPE_MISMATCH_PREFIX}类型冲突：目标位置“{}”是文件夹，禁止用普通文件覆盖目录（请改选「保留两份」或「跳过」）",
        dest.file_name().and_then(|n| n.to_str()).unwrap_or("同名项目")
    )
}

#[cfg(windows)]
fn rename_no_replace(from: &Path, to: &Path) -> std::io::Result<()> {
    use windows::core::PCWSTR;
    use windows::Win32::Storage::FileSystem::{MoveFileExW, MOVE_FILE_FLAGS};

    let from_w: Vec<u16> = from
        .as_os_str()
        .to_string_lossy()
        .encode_utf16()
        .chain([0])
        .collect();
    let to_w: Vec<u16> = to
        .as_os_str()
        .to_string_lossy()
        .encode_utf16()
        .chain([0])
        .collect();
    // MOVE_FILE_FLAGS(0) intentionally omits MOVEFILE_REPLACE_EXISTING so an existing target fails atomically.
    match unsafe {
        MoveFileExW(
            PCWSTR(from_w.as_ptr()),
            PCWSTR(to_w.as_ptr()),
            MOVE_FILE_FLAGS(0),
        )
    } {
        Ok(()) => Ok(()),
        Err(err) => {
            let win32_code = (err.code().0 as u32) & 0xFFFF;
            if win32_code == 183 || win32_code == 80 {
                Err(std::io::Error::new(
                    std::io::ErrorKind::AlreadyExists,
                    format!("目标位置已存在同名项目 (win32={win32_code})"),
                ))
            } else {
                Err(std::io::Error::from_raw_os_error(win32_code as i32))
            }
        }
    }
}

#[cfg(not(windows))]
fn rename_no_replace(from: &Path, to: &Path) -> std::io::Result<()> {
    if fs::symlink_metadata(to).is_ok() {
        return Err(std::io::Error::new(
            std::io::ErrorKind::AlreadyExists,
            "destination already exists",
        ));
    }
    fs::rename(from, to)
}

#[cfg(windows)]
fn commit_overwrite_file(part_path: &Path, dest: &Path) -> Result<(), String> {
    use windows::core::PCWSTR;
    use windows::Win32::Storage::FileSystem::{
        ReplaceFileW, REPLACEFILE_IGNORE_ACL_ERRORS, REPLACEFILE_IGNORE_MERGE_ERRORS,
    };

    if is_dest_directory(dest) {
        let _ = fs::remove_file(part_path);
        return Err(type_mismatch_dir_error(dest));
    }
    if fs::symlink_metadata(dest).is_err() {
        return match rename_no_replace(part_path, dest) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                if is_dest_directory(dest) {
                    let _ = fs::remove_file(part_path);
                    return Err(type_mismatch_dir_error(dest));
                }
                let dest_w: Vec<u16> = dest
                    .as_os_str()
                    .to_string_lossy()
                    .encode_utf16()
                    .chain([0])
                    .collect();
                let part_w: Vec<u16> = part_path
                    .as_os_str()
                    .to_string_lossy()
                    .encode_utf16()
                    .chain([0])
                    .collect();
                unsafe {
                    ReplaceFileW(
                        PCWSTR(dest_w.as_ptr()),
                        PCWSTR(part_w.as_ptr()),
                        PCWSTR::null(),
                        REPLACEFILE_IGNORE_MERGE_ERRORS | REPLACEFILE_IGNORE_ACL_ERRORS,
                        None,
                        None,
                    )
                }
                .map_err(|err| {
                    let _ = fs::remove_file(part_path);
                    if is_dest_directory(dest) {
                        type_mismatch_dir_error(dest)
                    } else {
                        format!("覆盖目标文件失败: {err}")
                    }
                })
            }
            Err(e) => {
                let _ = fs::remove_file(part_path);
                Err(format!("提交目标文件失败: {e}"))
            }
        };
    }

    let dest_w: Vec<u16> = dest
        .as_os_str()
        .to_string_lossy()
        .encode_utf16()
        .chain([0])
        .collect();
    let part_w: Vec<u16> = part_path
        .as_os_str()
        .to_string_lossy()
        .encode_utf16()
        .chain([0])
        .collect();
    match unsafe {
        ReplaceFileW(
            PCWSTR(dest_w.as_ptr()),
            PCWSTR(part_w.as_ptr()),
            PCWSTR::null(),
            REPLACEFILE_IGNORE_MERGE_ERRORS | REPLACEFILE_IGNORE_ACL_ERRORS,
            None,
            None,
        )
    } {
        Ok(()) => Ok(()),
        Err(err) => {
            let win32_code = (err.code().0 as u32) & 0xFFFF;
            if win32_code == 2 {
                return match rename_no_replace(part_path, dest) {
                    Ok(()) => Ok(()),
                    Err(e) => {
                        let _ = fs::remove_file(part_path);
                        if is_dest_directory(dest) {
                            Err(type_mismatch_dir_error(dest))
                        } else {
                            Err(format!("覆盖目标文件失败: {e}"))
                        }
                    }
                };
            }
            let _ = fs::remove_file(part_path);
            if is_dest_directory(dest) {
                Err(type_mismatch_dir_error(dest))
            } else {
                Err(format!("覆盖目标文件失败 (win32={win32_code}): {err}"))
            }
        }
    }
}

#[cfg(not(windows))]
fn commit_overwrite_file(part_path: &Path, dest: &Path) -> Result<(), String> {
    if is_dest_directory(dest) {
        let _ = fs::remove_file(part_path);
        return Err(type_mismatch_dir_error(dest));
    }
    fs::rename(part_path, dest).map_err(|e| {
        let _ = fs::remove_file(part_path);
        format!("覆盖目标文件失败: {e}")
    })
}

fn write_temp_part_cancellable<F>(
    src: &Path,
    parent: &Path,
    base_name: &str,
    cancel_flag: &AtomicBool,
    chunk_delay_ms: u64,
    mut on_chunk: F,
) -> Result<(PathBuf, u64), String>
where
    F: FnMut(u64),
{
    if cancel_flag.load(Ordering::Relaxed) {
        return Err("CANCELLED".to_string());
    }
    if fs::symlink_metadata(src).is_ok_and(|m| m.is_dir()) {
        return Err("源路径是文件夹，不能按普通文件复制".to_string());
    }
    fs::create_dir_all(parent).map_err(|e| format!("创建目标目录失败: {e}"))?;

    let seq = PART_SEQ.fetch_add(1, Ordering::Relaxed);
    let part_name = format!("{base_name}.{}.{seq}.orbitpart", now_ms());
    let part_path = parent.join(part_name);

    let mut reader = File::open(src).map_err(|e| format!("打开源文件失败: {e}"))?;
    let mut writer = OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&part_path)
        .map_err(|e| format!("创建临时文件失败: {e}"))?;

    let mut buf = vec![0u8; COPY_CHUNK_BYTES];
    let mut total_written = 0u64;

    loop {
        if cancel_flag.load(Ordering::Relaxed) {
            drop(writer);
            let _ = fs::remove_file(&part_path);
            return Err("CANCELLED".to_string());
        }
        let n = match reader.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => n,
            Err(e) => {
                drop(writer);
                let _ = fs::remove_file(&part_path);
                return Err(format!("读取源文件失败: {e}"));
            }
        };
        if let Err(e) = writer.write_all(&buf[..n]) {
            drop(writer);
            let _ = fs::remove_file(&part_path);
            return Err(format!("写入目标文件失败: {e}"));
        }
        total_written += n as u64;
        on_chunk(n as u64);
        if chunk_delay_ms > 0 {
            std::thread::sleep(std::time::Duration::from_millis(chunk_delay_ms));
        }
    }

    if let Err(e) = writer.flush() {
        drop(writer);
        let _ = fs::remove_file(&part_path);
        return Err(format!("刷新写入失败: {e}"));
    }
    drop(writer);

    if cancel_flag.load(Ordering::Relaxed) {
        let _ = fs::remove_file(&part_path);
        return Err("CANCELLED".to_string());
    }

    Ok((part_path, total_written))
}

fn commit_keep_both_from_part(
    part_path: &Path,
    dir: &Path,
    base_name: &str,
) -> Result<PathBuf, String> {
    for attempt in 0..256usize {
        let candidate = unique_dest_path_starting_at(dir, base_name, attempt);
        match rename_no_replace(part_path, &candidate) {
            Ok(()) => return Ok(candidate),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => {
                let _ = fs::remove_file(part_path);
                return Err(format!("提交保留两份文件失败: {e}"));
            }
        }
    }
    let _ = fs::remove_file(part_path);
    Err("多次重试后仍无法分配不冲突的新文件名".to_string())
}

pub fn stream_copy_cancellable<F>(
    src: &Path,
    dest: &Path,
    overwrite: bool,
    cancel_flag: &AtomicBool,
    chunk_delay_ms: u64,
    on_chunk: F,
) -> Result<u64, String>
where
    F: FnMut(u64),
{
    if is_dest_directory(dest) {
        return Err(type_mismatch_dir_error(dest));
    }
    let parent = dest
        .parent()
        .ok_or_else(|| format!("目标路径无效: {}", dest.display()))?;
    let base_name = dest
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("transfer");
    let (part_path, total_written) = write_temp_part_cancellable(
        src,
        parent,
        base_name,
        cancel_flag,
        chunk_delay_ms,
        on_chunk,
    )?;

    if overwrite {
        commit_overwrite_file(&part_path, dest)?;
    } else {
        match rename_no_replace(&part_path, dest) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                let _ = fs::remove_file(&part_path);
                return Err(format!(
                    "{DEST_EXISTS_PREFIX}目标位置已存在同名项目，未执行覆盖"
                ));
            }
            Err(e) => {
                let _ = fs::remove_file(&part_path);
                return Err(format!("提交目标文件失败: {e}"));
            }
        }
    }

    Ok(total_written)
}

pub fn stream_copy_keep_both_cancellable<F>(
    src: &Path,
    dir: &Path,
    base_name: &str,
    cancel_flag: &AtomicBool,
    chunk_delay_ms: u64,
    on_chunk: F,
) -> Result<(PathBuf, u64), String>
where
    F: FnMut(u64),
{
    let (part_path, total_written) =
        write_temp_part_cancellable(src, dir, base_name, cancel_flag, chunk_delay_ms, on_chunk)?;
    let committed = commit_keep_both_from_part(&part_path, dir, base_name)?;
    Ok((committed, total_written))
}

pub fn move_file_cancellable<F>(
    src: &Path,
    dest: &Path,
    overwrite: bool,
    cancel_flag: &AtomicBool,
    chunk_delay_ms: u64,
    mut on_chunk: F,
) -> Result<u64, String>
where
    F: FnMut(u64),
{
    if cancel_flag.load(Ordering::Relaxed) {
        return Err("CANCELLED".to_string());
    }
    if is_dest_directory(dest) {
        return Err(type_mismatch_dir_error(dest));
    }
    let size = fs::metadata(src).map(|m| m.len()).unwrap_or(0);
    if !overwrite {
        match rename_no_replace(src, dest) {
            Ok(()) => {
                on_chunk(size);
                return Ok(size);
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                return Err(format!(
                    "{DEST_EXISTS_PREFIX}目标位置已存在同名项目，未执行覆盖"
                ));
            }
            Err(_) => {
                // Fall back to stream copy (e.g., cross-volume move) while strictly keeping overwrite=false.
            }
        }
    }
    let copied =
        stream_copy_cancellable(src, dest, overwrite, cancel_flag, chunk_delay_ms, on_chunk)?;
    fs::remove_file(src).map_err(|e| format!("移动后删除源文件失败: {e}"))?;
    Ok(copied)
}

pub fn move_file_keep_both_cancellable<F>(
    src: &Path,
    dir: &Path,
    base_name: &str,
    cancel_flag: &AtomicBool,
    chunk_delay_ms: u64,
    mut on_chunk: F,
) -> Result<(PathBuf, u64), String>
where
    F: FnMut(u64),
{
    if cancel_flag.load(Ordering::Relaxed) {
        return Err("CANCELLED".to_string());
    }
    let size = fs::metadata(src).map(|m| m.len()).unwrap_or(0);
    for attempt in 0..256usize {
        let candidate = unique_dest_path_starting_at(dir, base_name, attempt);
        match rename_no_replace(src, &candidate) {
            Ok(()) => {
                on_chunk(size);
                return Ok((candidate, size));
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(_) => break,
        }
    }
    let (dest, copied) = stream_copy_keep_both_cancellable(
        src,
        dir,
        base_name,
        cancel_flag,
        chunk_delay_ms,
        on_chunk,
    )?;
    fs::remove_file(src).map_err(|e| format!("移动后删除源文件失败: {e}"))?;
    Ok((dest, copied))
}

pub fn dir_stats(path: &Path) -> (usize, u64) {
    let Ok(meta) = fs::symlink_metadata(path) else {
        return (0, 0);
    };
    if meta.file_type().is_symlink() {
        return (1, 0);
    }
    if !meta.is_dir() {
        return (1, meta.len());
    }
    let mut count = 0usize;
    let mut bytes = 0u64;
    let mut stack = vec![path.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let Ok(rd) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in rd.filter_map(|e| e.ok()) {
            let p = entry.path();
            let Ok(m) = fs::symlink_metadata(&p) else {
                continue;
            };
            if m.file_type().is_symlink() {
                count += 1;
            } else if m.is_dir() {
                stack.push(p);
            } else {
                count += 1;
                bytes = bytes.saturating_add(m.len());
            }
        }
    }
    (count, bytes)
}

fn is_path_inside(child: &Path, parent: &Path) -> bool {
    let ck = canonical_folder_key(child);
    let pk = canonical_folder_key(parent);
    if ck == pk {
        return true;
    }
    #[cfg(windows)]
    {
        let sep = if pk.ends_with('\\') { "" } else { "\\" };
        ck.starts_with(&format!("{pk}{sep}"))
    }
    #[cfg(not(windows))]
    {
        let sep = if pk.ends_with('/') { "" } else { "/" };
        ck.starts_with(&format!("{pk}{sep}"))
    }
}

pub fn same_volume_hint(a: &Path, b: &Path) -> bool {
    #[cfg(windows)]
    {
        let ak = canonical_folder_key(a);
        let bk = canonical_folder_key(b);
        let ab = ak.as_bytes();
        let bb = bk.as_bytes();
        if ab.len() >= 2 && ab[1] == b':' && bb.len() >= 2 && bb[1] == b':' {
            return ab[0].eq_ignore_ascii_case(&bb[0]);
        }
    }
    false
}

fn copy_dir_tree(src: &Path, dest: &Path) -> Result<u64, String> {
    if is_path_inside(dest, src) {
        return Err("不能将文件夹复制到自身或其子目录中".to_string());
    }
    fs::create_dir_all(dest)
        .map_err(|e| format!("创建目标文件夹失败 ({}): {e}", dest.display()))?;
    let mut total_bytes = 0u64;
    let cancel = AtomicBool::new(false);
    let rd = fs::read_dir(src).map_err(|e| format!("读取源文件夹失败 ({}): {e}", src.display()))?;
    for entry in rd {
        let entry = entry.map_err(|e| format!("遍历源文件夹失败: {e}"))?;
        let child_src = entry.path();
        let child_dest = dest.join(entry.file_name());
        let meta = fs::symlink_metadata(&child_src)
            .map_err(|e| format!("读取文件属性失败 ({}): {e}", child_src.display()))?;
        if meta.is_dir() && !meta.file_type().is_symlink() {
            total_bytes = total_bytes.saturating_add(copy_dir_tree(&child_src, &child_dest)?);
        } else {
            let copied =
                stream_copy_cancellable(&child_src, &child_dest, true, &cancel, 0, |_| {})?;
            total_bytes = total_bytes.saturating_add(copied);
        }
    }
    Ok(total_bytes)
}

pub fn copy_entry_recursive(src: &Path, dest: &Path, overwrite: bool) -> Result<u64, String> {
    let src_meta = fs::symlink_metadata(src)
        .map_err(|e| format!("源路径不可访问 ({}): {e}", src.display()))?;
    let src_is_dir = src_meta.is_dir() && !src_meta.file_type().is_symlink();
    if src_is_dir {
        if is_path_inside(dest, src) {
            return Err("不能将文件夹复制到自身或其子目录中".to_string());
        }
        if let Ok(dm) = fs::symlink_metadata(dest) {
            if !dm.is_dir() {
                return Err(format!("目标位置已存在同名文件: {}", dest.display()));
            }
            if !overwrite {
                return Err(format!(
                    "{DEST_EXISTS_PREFIX}目标位置已存在同名文件夹，未执行覆盖"
                ));
            }
        }
        copy_dir_tree(src, dest)
    } else {
        let cancel = AtomicBool::new(false);
        stream_copy_cancellable(src, dest, overwrite, &cancel, 0, |_| {})
    }
}

pub fn copy_entry_keep_both(
    src: &Path,
    dir: &Path,
    base_name: &str,
) -> Result<(PathBuf, u64), String> {
    let src_meta = fs::symlink_metadata(src)
        .map_err(|e| format!("源路径不可访问 ({}): {e}", src.display()))?;
    let src_is_dir = src_meta.is_dir() && !src_meta.file_type().is_symlink();
    if src_is_dir {
        let dest = unique_dest_path_starting_at(dir, base_name, 0);
        let bytes = copy_dir_tree(src, &dest)?;
        Ok((dest, bytes))
    } else {
        let cancel = AtomicBool::new(false);
        stream_copy_keep_both_cancellable(src, dir, base_name, &cancel, 0, |_| {})
    }
}

pub fn move_entry_recursive(src: &Path, dest: &Path, overwrite: bool) -> Result<u64, String> {
    let src_meta = fs::symlink_metadata(src)
        .map_err(|e| format!("源路径不可访问 ({}): {e}", src.display()))?;
    let src_is_dir = src_meta.is_dir() && !src_meta.file_type().is_symlink();
    if src_is_dir {
        if is_path_inside(dest, src) {
            return Err("不能将文件夹移动到自身或其子目录中".to_string());
        }
        if let Ok(dm) = fs::symlink_metadata(dest) {
            if !dm.is_dir() {
                return Err(format!("目标位置已存在同名文件: {}", dest.display()));
            }
            if !overwrite {
                return Err(format!(
                    "{DEST_EXISTS_PREFIX}目标位置已存在同名文件夹，未执行覆盖"
                ));
            }
        }
        if !overwrite {
            match rename_no_replace(src, dest) {
                Ok(()) => {
                    let (_, bytes) = dir_stats(dest);
                    return Ok(bytes);
                }
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                    return Err(format!(
                        "{DEST_EXISTS_PREFIX}目标位置已存在同名文件夹，未执行覆盖"
                    ));
                }
                Err(_) => {
                    // Cross-volume directory move fallback
                }
            }
        }
        let bytes = copy_dir_tree(src, dest)?;
        fs::remove_dir_all(src)
            .map_err(|e| format!("迁移目录后清理源目录失败 ({}): {e}", src.display()))?;
        Ok(bytes)
    } else {
        let cancel = AtomicBool::new(false);
        move_file_cancellable(src, dest, overwrite, &cancel, 0, |_| {})
    }
}

pub fn move_entry_keep_both(
    src: &Path,
    dir: &Path,
    base_name: &str,
) -> Result<(PathBuf, u64), String> {
    let src_meta = fs::symlink_metadata(src)
        .map_err(|e| format!("源路径不可访问 ({}): {e}", src.display()))?;
    let src_is_dir = src_meta.is_dir() && !src_meta.file_type().is_symlink();
    if src_is_dir {
        for attempt in 0..256usize {
            let candidate = unique_dest_path_starting_at(dir, base_name, attempt);
            if is_path_inside(&candidate, src) {
                return Err("不能将文件夹移动到自身或其子目录中".to_string());
            }
            match rename_no_replace(src, &candidate) {
                Ok(()) => {
                    let (_, bytes) = dir_stats(&candidate);
                    return Ok((candidate, bytes));
                }
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
                Err(_) => break,
            }
        }
        let candidate = unique_dest_path_starting_at(dir, base_name, 0);
        if is_path_inside(&candidate, src) {
            return Err("不能将文件夹移动到自身或其子目录中".to_string());
        }
        let bytes = copy_dir_tree(src, &candidate)?;
        fs::remove_dir_all(src)
            .map_err(|e| format!("迁移目录后清理源目录失败 ({}): {e}", src.display()))?;
        Ok((candidate, bytes))
    } else {
        let cancel = AtomicBool::new(false);
        move_file_keep_both_cancellable(src, dir, base_name, &cancel, 0, |_| {})
    }
}

pub fn migrate_desktop_directory(
    old_dir: &Path,
    new_dir: &Path,
) -> Result<(usize, u64, bool, Option<String>), String> {
    if !old_dir.exists() || !old_dir.is_dir() {
        return Err(format!("原桌面目录不存在或不可访问: {}", old_dir.display()));
    }
    validate_desktop_target_folder(new_dir)?;

    let old_key = canonical_folder_key(old_dir);
    let new_key = canonical_folder_key(new_dir);
    if old_key == new_key {
        return Err("目标路径与当前桌面目录相同，无需迁移".to_string());
    }
    if is_path_inside(new_dir, old_dir) {
        return Err("不能将桌面迁移到自身的子目录中".to_string());
    }
    if is_path_inside(old_dir, new_dir) {
        return Err("不能将桌面迁移到当前目录的父目录中".to_string());
    }

    let target_existed_empty = if new_dir.exists() {
        let mut rd = fs::read_dir(new_dir)
            .map_err(|e| format!("无法读取目标目录 ({}): {e}", new_dir.display()))?;
        if rd.next().is_some() {
            return Err(format!(
                "目标目录不为空，请改选空目录或修改新文件夹名称: {}",
                new_dir.display()
            ));
        }
        true
    } else {
        false
    };

    let (top_entries, total_bytes) = {
        let count = fs::read_dir(old_dir)
            .map_err(|e| format!("无法读取原桌面目录: {e}"))?
            .filter_map(|e| e.ok())
            .count();
        let (_, bytes) = dir_stats(old_dir);
        (count, bytes)
    };

    if let Some(parent) = new_dir.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("创建目标父目录失败 ({}): {e}", parent.display()))?;
    }

    let same_vol = same_volume_hint(old_dir, new_dir);
    if !same_vol {
        if let Some(free) = free_disk_space_bytes(new_dir) {
            let required = total_bytes.saturating_add(16 * 1024 * 1024);
            if free < required {
                return Err(format!(
                    "目标磁盘可用空间不足（需要约 {} MB，当前剩余 {} MB）",
                    required / (1024 * 1024),
                    free / (1024 * 1024)
                ));
            }
        }
    }

    // Fast path: atomic directory rename when on the same volume.
    let mut fast_renamed = false;
    if target_existed_empty {
        if fs::remove_dir(new_dir).is_ok() {
            if rename_no_replace(old_dir, new_dir).is_ok() {
                fast_renamed = true;
            } else {
                let _ = fs::create_dir_all(new_dir);
            }
        }
    } else if rename_no_replace(old_dir, new_dir).is_ok() {
        fast_renamed = true;
    }

    if fast_renamed {
        return Ok((top_entries, total_bytes, false, None));
    }

    // Cross-volume (or locked parent) safe path: copy every entry first, verify zero errors, then clean old source.
    fs::create_dir_all(new_dir)
        .map_err(|e| format!("创建目标桌面目录失败 ({}): {e}", new_dir.display()))?;

    let mut copied_entries: Vec<(PathBuf, bool)> = Vec::new();
    let mut copied_bytes = 0u64;
    let rd = fs::read_dir(old_dir)
        .map_err(|e| format!("读取原桌面目录失败 ({}): {e}", old_dir.display()))?;
    for entry in rd {
        let entry = entry.map_err(|e| format!("遍历原桌面目录失败: {e}"))?;
        let src_path = entry.path();
        let dest_path = new_dir.join(entry.file_name());
        let meta = fs::symlink_metadata(&src_path)
            .map_err(|e| format!("读取文件属性失败 ({}): {e}", src_path.display()))?;
        let is_dir = meta.is_dir() && !meta.file_type().is_symlink();
        let bytes = copy_entry_recursive(&src_path, &dest_path, true).map_err(|err| {
            format!(
                "复制「{}」时出错（已中断迁移，原桌面数据未删除）: {err}",
                entry.file_name().to_string_lossy()
            )
        })?;
        copied_bytes = copied_bytes.saturating_add(bytes);
        copied_entries.push((src_path, is_dir));
    }

    // Clean up source entries now that every entry is safely persisted in new_dir.
    let mut cleanup_issues: Vec<String> = Vec::new();
    for (src_path, is_dir) in copied_entries {
        let res = if is_dir {
            fs::remove_dir_all(&src_path)
        } else {
            fs::remove_file(&src_path)
        };
        if let Err(err) = res {
            cleanup_issues.push(format!(
                "{}: {err}",
                src_path
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("文件")
            ));
        }
    }
    if cleanup_issues.is_empty() {
        if let Err(err) = fs::remove_dir(old_dir) {
            cleanup_issues.push(format!("原空目录暂被占用未能移除: {err}"));
        }
    }

    let warning = if cleanup_issues.is_empty() {
        None
    } else {
        Some(format!(
            "文件已全部完整迁移到新目录，但原目录有部分占用残留（{}）",
            cleanup_issues.join("；")
        ))
    };

    Ok((top_entries, copied_bytes, true, warning))
}

pub fn list_recent_downloads(limit: usize) -> Vec<RecentDownloadEntry> {
    let Some(downloads_dir) = resolve_downloads_dir() else {
        return Vec::new();
    };
    let Ok(read_dir) = fs::read_dir(&downloads_dir) else {
        return Vec::new();
    };
    let mut entries = Vec::new();
    for entry in read_dir.filter_map(|e| e.ok()) {
        let path = entry.path();
        let name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("")
            .to_string();
        if name.is_empty() || name.starts_with('.') {
            continue;
        }
        let lower = name.to_ascii_lowercase();
        if lower == "desktop.ini"
            || lower == "thumbs.db"
            || lower.ends_with(".crdownload")
            || lower.ends_with(".part")
            || lower.ends_with(".tmp")
            || lower.ends_with(".opdownload")
            || lower.ends_with(".orbitpart")
        {
            continue;
        }
        let Ok(meta) = fs::metadata(&path) else {
            continue;
        };
        let is_dir = meta.is_dir();
        let modified_ms = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        let ext = if is_dir {
            String::new()
        } else {
            path.extension()
                .and_then(|e| e.to_str())
                .unwrap_or("")
                .to_ascii_lowercase()
        };
        entries.push(RecentDownloadEntry {
            name,
            path: path.to_string_lossy().to_string(),
            is_dir,
            ext,
            size_bytes: if is_dir { 0 } else { meta.len() },
            modified_ms,
        });
    }
    entries.sort_by(|a, b| b.modified_ms.cmp(&a.modified_ms));
    entries.truncate(limit.clamp(1, 200));
    entries
}

fn resolve_downloads_dir() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        use windows::Win32::{
            System::Com::CoTaskMemFree,
            UI::Shell::{FOLDERID_Downloads, SHGetKnownFolderPath, KF_FLAG_DEFAULT},
        };
        unsafe {
            if let Ok(ptr) = SHGetKnownFolderPath(&FOLDERID_Downloads, KF_FLAG_DEFAULT, None) {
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
        .map(|p| PathBuf::from(p).join("Downloads"))
        .filter(|p| p.is_dir())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "orbitstart-d1-fsops-{tag}-{}-{}",
            std::process::id(),
            now_ms()
        ));
        fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

    #[cfg(windows)]
    #[test]
    fn ntfs_file_identity_persists_across_rename() {
        let dir = temp_dir("fid");
        let a = dir.join("before.txt");
        let b = dir.join("after.txt");
        fs::write(&a, "identity test").expect("write before");
        let id_before = query_file_identity(&a).expect("query before");
        fs::rename(&a, &b).expect("rename file");
        let id_after = query_file_identity(&b).expect("query after");
        assert_eq!(id_before, id_after);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn validation_rejects_illegal_names_and_real_desktop() {
        assert!(validate_file_name("report.pdf").is_ok());
        assert!(validate_file_name("新建 文稿 (1).txt").is_ok());
        assert!(validate_file_name("").is_err());
        assert!(validate_file_name("..").is_err());
        assert!(validate_file_name("a/b.txt").is_err());
        assert!(validate_file_name("bad.").is_err());
        assert!(validate_file_name("CON.txt").is_err());
        assert!(validate_file_name("NUL").is_err());

        #[cfg(windows)]
        {
            let profile = std::env::var("USERPROFILE").expect("USERPROFILE");
            let real_desktop = PathBuf::from(profile).join("Desktop");
            if real_desktop.is_dir() {
                assert!(validate_mount_folder(&real_desktop).is_err());
            }
            assert!(validate_mount_folder(Path::new(r"C:\")).is_err());
        }
    }

    #[test]
    fn canonical_folder_key_normalizes_separators_and_prefix() {
        let k1 = canonical_folder_key(Path::new(r"\\?\E:\OrbitStart\"));
        let k2 = canonical_folder_key(Path::new(r"e:/OrbitStart"));
        assert_eq!(k1, k2);
    }

    #[test]
    fn cancellable_stream_copy_cleans_up_part_file() {
        let dir = temp_dir("cancel");
        let src = dir.join("big.bin");
        let dest = dir.join("big-copy.bin");
        let payload = vec![42u8; COPY_CHUNK_BYTES * 4];
        fs::write(&src, &payload).expect("write source");

        let cancel = AtomicBool::new(false);
        let mut chunks = 0usize;
        let res = stream_copy_cancellable(&src, &dest, false, &cancel, 0, |_| {
            chunks += 1;
            if chunks == 1 {
                cancel.store(true, Ordering::Relaxed);
            }
        });
        assert_eq!(res, Err("CANCELLED".to_string()));
        assert!(src.exists(), "source must remain intact");
        assert!(!dest.exists(), "partial destination must not be committed");
        let leftovers: Vec<_> = fs::read_dir(&dir)
            .unwrap()
            .filter_map(|e| e.ok())
            .filter(|e| e.file_name().to_string_lossy().ends_with(".orbitpart"))
            .collect();
        assert!(leftovers.is_empty(), "no .orbitpart files should remain");

        let _ = fs::remove_dir_all(&dir);
    }

    #[cfg(windows)]
    #[test]
    fn recycle_path_moves_temp_file_to_recycle_bin() {
        let dir = temp_dir("recycle");
        let target = dir.join("recycle-me.txt");
        fs::write(&target, "safe recycle test").expect("write target");
        let outcome = recycle_path(&target).expect("recycle_path call");
        assert_eq!(outcome, RecycleOutcome::Recycled);
        assert!(
            !target.exists(),
            "recycled file should no longer exist at source"
        );
        let _ = fs::remove_dir_all(&dir);
    }
}
