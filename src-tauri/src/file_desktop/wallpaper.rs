use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use windows::{
    core::{PCWSTR, PWSTR},
    Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_ALL,
        COINIT_APARTMENTTHREADED,
    },
    Win32::UI::Shell::{
        DesktopWallpaper, IDesktopWallpaper, DESKTOP_WALLPAPER_POSITION, DWPOS_CENTER, DWPOS_FILL,
        DWPOS_FIT, DWPOS_SPAN, DWPOS_STRETCH, DWPOS_TILE,
    },
};

const MAX_WALLPAPER_BYTES: u64 = 24 * 1024 * 1024;
const MAX_PREVIEW_FALLBACK_BYTES: u64 = 4 * 1024 * 1024;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemWallpaperInfo {
    pub monitor_id: Option<String>,
    pub path: Option<String>,
    pub position: String,
    pub background_color: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data_url: Option<String>,
    pub error: Option<String>,
}

impl SystemWallpaperInfo {
    pub fn without_data_url(&self) -> Self {
        Self {
            monitor_id: self.monitor_id.clone(),
            path: self.path.clone(),
            position: self.position.clone(),
            background_color: self.background_color.clone(),
            data_url: None,
            error: self.error.clone(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[serde(default)]
pub struct DesktopWallpaperConfig {
    pub source: String, // "system" | "local_image" | "wallpaper_engine" | "solid"
    pub local_path: Option<String>,
    pub position: String, // "fill" | "fit" | "stretch" | "tile" | "center" | "span"
    pub background_color: String,
    pub we_project_json: Option<String>,
    pub we_title: Option<String>,
    pub we_kind: Option<String>,
    pub we_workshop_id: Option<String>,
    pub we_preview_path: Option<String>,
}

impl Default for DesktopWallpaperConfig {
    fn default() -> Self {
        Self {
            source: "system".to_string(),
            local_path: None,
            position: "fill".to_string(),
            background_color: "#0F172A".to_string(),
            we_project_json: None,
            we_title: None,
            we_kind: None,
            we_workshop_id: None,
            we_preview_path: None,
        }
    }
}

impl DesktopWallpaperConfig {
    pub fn summary(&self) -> String {
        match self.source.as_str() {
            "local_image" => {
                let name = self
                    .local_path
                    .as_deref()
                    .and_then(|p| Path::new(p).file_name())
                    .and_then(|n| n.to_str())
                    .unwrap_or("未选择图片");
                format!("本地图片 · {name}")
            }
            "wallpaper_engine" => {
                let title = self.we_title.as_deref().unwrap_or("未选择作品");
                format!("动态壁纸 · {title}")
            }
            "solid" => format!("纯色 · {}", self.background_color),
            _ => "跟随 Windows".to_string(),
        }
    }

    pub fn image_key(&self, sys_wp: &SystemWallpaperInfo) -> String {
        match self.source.as_str() {
            "local_image" => {
                let p = self.local_path.as_deref().unwrap_or("");
                format!("local:{}:{}", p, file_stamp(Path::new(p)))
            }
            "wallpaper_engine" => {
                let p = self
                    .we_preview_path
                    .as_deref()
                    .map(PathBuf::from)
                    .or_else(|| {
                        self.we_project_json
                            .as_deref()
                            .and_then(|pj| resolve_we_preview_path(Path::new(pj)))
                    });
                match p {
                    Some(path) => format!("we:{}:{}", path.to_string_lossy(), file_stamp(&path)),
                    None => "we:none".to_string(),
                }
            }
            "solid" => format!("solid:{}", self.background_color),
            _ => {
                let p = sys_wp.path.as_deref().unwrap_or("");
                format!("sys:{}:{}", p, file_stamp(Path::new(p)))
            }
        }
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveWallpaperView {
    pub source: String,
    pub position: String,
    pub background_color: String,
    pub image_key: String,
    pub summary: String,
    pub local_path: Option<String>,
    pub we_title: Option<String>,
    pub we_kind: Option<String>,
    pub we_project_json: Option<String>,
    pub we_workshop_id: Option<String>,
    pub error: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WallpaperImagePayload {
    pub image_key: String,
    pub data_url: Option<String>,
    pub error: Option<String>,
}

struct ComGuard(bool);

impl ComGuard {
    fn init_sta() -> Self {
        let initialized = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) }.is_ok();
        Self(initialized)
    }
}

impl Drop for ComGuard {
    fn drop(&mut self) {
        if self.0 {
            unsafe { CoUninitialize() };
        }
    }
}

unsafe fn pwstr_to_string_and_free(ptr: PWSTR) -> Option<String> {
    if ptr.is_null() {
        return None;
    }
    let result = ptr.to_string().ok();
    CoTaskMemFree(Some(ptr.0.cast()));
    result
}

fn colorref_to_hex(color: u32) -> String {
    let r = color & 0xFF;
    let g = (color >> 8) & 0xFF;
    let b = (color >> 16) & 0xFF;
    format!("#{r:02X}{g:02X}{b:02X}")
}

fn position_name(pos: DESKTOP_WALLPAPER_POSITION) -> &'static str {
    match pos {
        DWPOS_CENTER => "center",
        DWPOS_TILE => "tile",
        DWPOS_STRETCH => "stretch",
        DWPOS_FIT => "fit",
        DWPOS_FILL => "fill",
        DWPOS_SPAN => "span",
        _ => "fill",
    }
}

fn mime_for_path(path: &Path) -> Option<&'static str> {
    match path.extension()?.to_str()?.to_ascii_lowercase().as_str() {
        "jpg" | "jpeg" => Some("image/jpeg"),
        "png" => Some("image/png"),
        "webp" => Some("image/webp"),
        "bmp" => Some("image/bmp"),
        "gif" => Some("image/gif"),
        _ => None,
    }
}

fn file_stamp(path: &Path) -> String {
    if path.as_os_str().is_empty() {
        return "0".to_string();
    }
    match fs::metadata(path) {
        Ok(meta) => {
            let mtime = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_secs())
                .unwrap_or(0);
            format!("{}-{mtime}", meta.len())
        }
        Err(_) => "missing".to_string(),
    }
}

pub fn resolve_we_preview_path(project_json: &Path) -> Option<PathBuf> {
    let dir = project_json.parent()?;
    if let Ok(text) = fs::read_to_string(project_json) {
        if let Ok(val) = serde_json::from_str::<Value>(&text) {
            if let Some(preview_name) = val.get("preview").and_then(|v| v.as_str()) {
                let candidate = dir.join(preview_name);
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }
    for name in ["preview.jpg", "preview.png", "preview.gif", "preview.webp"] {
        let candidate = dir.join(name);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

pub fn load_local_image_data_url(path: &Path) -> Result<String, String> {
    load_image_data_url_with_limit(path, MAX_WALLPAPER_BYTES)
}

fn load_image_data_url_with_limit(path: &Path, max_bytes: u64) -> Result<String, String> {
    if path.as_os_str().is_empty() {
        return Err("未指定壁纸图片路径".to_string());
    }
    let Some(mime) = mime_for_path(path) else {
        return Err(format!("不支持的壁纸图片格式: {}", path.display()));
    };
    let meta =
        fs::metadata(path).map_err(|e| format!("无法访问壁纸图片 ({}): {e}", path.display()))?;
    if meta.len() > max_bytes {
        return Err(format!(
            "壁纸图片超过大小上限 ({:.1} MiB > {:.1} MiB)",
            meta.len() as f64 / (1024.0 * 1024.0),
            max_bytes as f64 / (1024.0 * 1024.0)
        ));
    }
    let bytes = fs::read(path).map_err(|e| format!("读取壁纸图片失败: {e}"))?;
    Ok(format!("data:{mime};base64,{}", STANDARD.encode(bytes)))
}

pub fn resolve_active_wallpaper_meta(
    config: &DesktopWallpaperConfig,
    sys_wp: &SystemWallpaperInfo,
) -> ActiveWallpaperView {
    let image_key = config.image_key(sys_wp);
    let summary = config.summary();
    match config.source.as_str() {
        "local_image" => {
            let error = match config.local_path.as_deref() {
                Some(p) if Path::new(p).is_file() => None,
                Some(p) => Some(format!("本地壁纸文件不存在或磁盘离线: {p}")),
                None => Some("尚未选择本地壁纸图片".to_string()),
            };
            ActiveWallpaperView {
                source: "local_image".to_string(),
                position: config.position.clone(),
                background_color: config.background_color.clone(),
                image_key,
                summary,
                local_path: config.local_path.clone(),
                we_title: None,
                we_kind: None,
                we_project_json: None,
                we_workshop_id: None,
                error,
            }
        }
        "wallpaper_engine" => {
            let error = match config.we_project_json.as_deref() {
                Some(p) if Path::new(p).is_file() => None,
                Some(p) => Some(format!("Wallpaper Engine 作品文件不可用: {p}")),
                None => Some("尚未绑定 Wallpaper Engine 作品".to_string()),
            };
            ActiveWallpaperView {
                source: "wallpaper_engine".to_string(),
                position: config.position.clone(),
                background_color: config.background_color.clone(),
                image_key,
                summary,
                local_path: None,
                we_title: config.we_title.clone(),
                we_kind: config.we_kind.clone(),
                we_project_json: config.we_project_json.clone(),
                we_workshop_id: config.we_workshop_id.clone(),
                error,
            }
        }
        "solid" => ActiveWallpaperView {
            source: "solid".to_string(),
            position: config.position.clone(),
            background_color: config.background_color.clone(),
            image_key,
            summary,
            local_path: None,
            we_title: None,
            we_kind: None,
            we_project_json: None,
            we_workshop_id: None,
            error: None,
        },
        _ => ActiveWallpaperView {
            source: "system".to_string(),
            position: sys_wp.position.clone(),
            background_color: sys_wp.background_color.clone(),
            image_key,
            summary,
            local_path: sys_wp.path.clone(),
            we_title: None,
            we_kind: None,
            we_project_json: None,
            we_workshop_id: None,
            error: sys_wp.error.clone(),
        },
    }
}

pub fn load_wallpaper_image_data(
    config: &DesktopWallpaperConfig,
    sys_wp: &SystemWallpaperInfo,
) -> WallpaperImagePayload {
    let image_key = config.image_key(sys_wp);
    match config.source.as_str() {
        "local_image" => {
            let Some(p) = config.local_path.as_deref() else {
                return WallpaperImagePayload {
                    image_key,
                    data_url: None,
                    error: Some("尚未选择本地壁纸图片".to_string()),
                };
            };
            match load_local_image_data_url(Path::new(p)) {
                Ok(url) => WallpaperImagePayload {
                    image_key,
                    data_url: Some(url),
                    error: None,
                },
                Err(err) => WallpaperImagePayload {
                    image_key,
                    data_url: None,
                    error: Some(err),
                },
            }
        }
        "wallpaper_engine" => {
            let preview_path = config
                .we_preview_path
                .as_deref()
                .map(PathBuf::from)
                .filter(|p| p.is_file())
                .or_else(|| {
                    config
                        .we_project_json
                        .as_deref()
                        .and_then(|pj| resolve_we_preview_path(Path::new(pj)))
                });
            let Some(path) = preview_path else {
                return WallpaperImagePayload {
                    image_key,
                    data_url: None,
                    error: None,
                };
            };
            match load_image_data_url_with_limit(&path, MAX_PREVIEW_FALLBACK_BYTES) {
                Ok(url) => WallpaperImagePayload {
                    image_key,
                    data_url: Some(url),
                    error: None,
                },
                Err(err) => WallpaperImagePayload {
                    image_key,
                    data_url: None,
                    error: Some(err),
                },
            }
        }
        "solid" => WallpaperImagePayload {
            image_key,
            data_url: None,
            error: None,
        },
        _ => WallpaperImagePayload {
            image_key,
            data_url: sys_wp.data_url.clone(),
            error: sys_wp.error.clone(),
        },
    }
}

pub fn read_system_wallpaper() -> SystemWallpaperInfo {
    let _com = ComGuard::init_sta();
    let mut info = SystemWallpaperInfo {
        monitor_id: None,
        path: None,
        position: "fill".to_string(),
        background_color: "#0F172A".to_string(),
        data_url: None,
        error: None,
    };

    let wallpaper: IDesktopWallpaper =
        match unsafe { CoCreateInstance(&DesktopWallpaper, None, CLSCTX_ALL) } {
            Ok(instance) => instance,
            Err(error) => {
                info.error = Some(format!("创建 IDesktopWallpaper 失败: {error}"));
                return info;
            }
        };

    if let Ok(color) = unsafe { wallpaper.GetBackgroundColor() } {
        info.background_color = colorref_to_hex(color.0);
    }

    if let Ok(pos) = unsafe { wallpaper.GetPosition() } {
        info.position = position_name(pos).to_string();
    }

    let monitor_id = unsafe {
        wallpaper
            .GetMonitorDevicePathCount()
            .ok()
            .filter(|&count| count > 0)
            .and_then(|_| wallpaper.GetMonitorDevicePathAt(0).ok())
            .and_then(|ptr| pwstr_to_string_and_free(ptr))
    };
    info.monitor_id = monitor_id.clone();

    let raw_path = unsafe {
        let wide: Option<Vec<u16>> = monitor_id
            .as_deref()
            .map(|id| id.encode_utf16().chain([0]).collect());
        let param = wide
            .as_deref()
            .map(|buf| PCWSTR(buf.as_ptr()))
            .unwrap_or(PCWSTR::null());
        wallpaper
            .GetWallpaper(param)
            .ok()
            .and_then(|ptr| pwstr_to_string_and_free(ptr))
    };

    let Some(path_str) = raw_path.filter(|s| !s.trim().is_empty()) else {
        info.error = Some("当前显示器未返回静态壁纸路径（可能为纯色或幻灯片）".to_string());
        return info;
    };
    info.path = Some(path_str.clone());

    match load_local_image_data_url(Path::new(&path_str)) {
        Ok(url) => info.data_url = Some(url),
        Err(err) => info.error = Some(err),
    }

    info
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn desktop_wallpaper_probe_does_not_fail_critically() {
        let info = read_system_wallpaper();
        assert!(info.background_color.starts_with('#'));
        assert_eq!(info.background_color.len(), 7);
        assert!(matches!(
            info.position.as_str(),
            "center" | "tile" | "stretch" | "fit" | "fill" | "span"
        ));
    }

    #[test]
    fn wallpaper_config_defaults_and_summary() {
        let cfg: DesktopWallpaperConfig = serde_json::from_str("{}").expect("default deserialize");
        assert_eq!(cfg.source, "system");
        assert_eq!(cfg.position, "fill");
        assert_eq!(cfg.summary(), "跟随 Windows");

        let local = DesktopWallpaperConfig {
            source: "local_image".to_string(),
            local_path: Some(r"D:\Wallpapers\sunset.jpg".to_string()),
            ..Default::default()
        };
        assert_eq!(local.summary(), "本地图片 · sunset.jpg");

        let we = DesktopWallpaperConfig {
            source: "wallpaper_engine".to_string(),
            we_title: Some("Cyber City 4K".to_string()),
            ..Default::default()
        };
        assert_eq!(we.summary(), "动态壁纸 · Cyber City 4K");

        let solid = DesktopWallpaperConfig {
            source: "solid".to_string(),
            background_color: "#1E293B".to_string(),
            ..Default::default()
        };
        assert_eq!(solid.summary(), "纯色 · #1E293B");
    }

    #[test]
    fn local_image_loader_reads_valid_png_and_reports_missing() {
        let dir = std::env::temp_dir().join(format!(
            "orbitstart-d1-wp-{}-{}",
            std::process::id(),
            super::super::fs_ops::now_ms()
        ));
        fs::create_dir_all(&dir).expect("mkdir");
        let img = dir.join("wall.png");
        let mut bytes = Vec::new();
        {
            let mut enc = png::Encoder::new(&mut bytes, 2, 2);
            enc.set_color(png::ColorType::Rgba);
            enc.set_depth(png::BitDepth::Eight);
            let mut w = enc.write_header().expect("png header");
            w.write_image_data(&[255u8; 16]).expect("png data");
        }
        fs::write(&img, bytes).expect("write png");

        let url = load_local_image_data_url(&img).expect("load local png");
        assert!(url.starts_with("data:image/png;base64,"));
        assert!(load_local_image_data_url(&dir.join("missing.png")).is_err());
        let _ = fs::remove_dir_all(&dir);
    }
}
