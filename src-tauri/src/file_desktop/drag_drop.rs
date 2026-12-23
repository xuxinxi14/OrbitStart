use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc};
use tauri::WebviewWindow;
use windows::{
    core::{BOOL, HRESULT, PCWSTR},
    Win32::{
        Foundation::{
            DRAGDROP_S_CANCEL, DRAGDROP_S_DROP, DRAGDROP_S_USEDEFAULTCURSORS, HWND, POINT, RECT,
            S_OK,
        },
        System::{
            Com::{
                CoCreateInstance, IDataObject, CLSCTX_INPROC_SERVER, DVASPECT_CONTENT, FORMATETC,
                TYMED_HGLOBAL,
            },
            Memory::{GlobalLock, GlobalUnlock},
            Ole::{
                DoDragDrop, IDropSource, IDropSource_Impl, ReleaseStgMedium, CF_HDROP, DROPEFFECT,
                DROPEFFECT_COPY, DROPEFFECT_LINK, DROPEFFECT_MOVE, DROPEFFECT_NONE,
            },
            SystemServices::{MK_LBUTTON, MODIFIERKEYS_FLAGS},
        },
        UI::{
            Input::KeyboardAndMouse::{
                GetAsyncKeyState, ReleaseCapture, VK_CONTROL, VK_LBUTTON, VK_MENU, VK_SHIFT,
            },
            Shell::{
                CIDLData_CreateFromIDArray, CLSID_DragDropHelper, Common::ITEMIDLIST,
                DragQueryFileW, IDragSourceHelper, ILFindLastID, ILFree, SHCreateDataObject,
                SHParseDisplayName, HDROP,
            },
            WindowsAndMessaging::{GetCursorPos, GetWindowRect, ShowWindow, SW_HIDE},
        },
    },
};

pub static INTERNAL_DRAG_ACTIVE: AtomicBool = AtomicBool::new(false);

struct InternalDragGuard;
impl InternalDragGuard {
    fn enter() -> Self {
        INTERNAL_DRAG_ACTIVE.store(true, Ordering::SeqCst);
        Self
    }
}
impl Drop for InternalDragGuard {
    fn drop(&mut self) {
        INTERNAL_DRAG_ACTIVE.store(false, Ordering::SeqCst);
    }
}

struct PidlGuard(*mut ITEMIDLIST);
impl Drop for PidlGuard {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe { ILFree(Some(self.0.cast_const())) };
        }
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DropModifiers {
    pub shift: bool,
    pub alt: bool,
    pub ctrl: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DragOutResult {
    pub outcome: String,
    pub effect: String,
    pub hresult: String,
    pub paths: Vec<String>,
    pub hid_source: bool,
}

pub fn read_drop_modifiers() -> DropModifiers {
    unsafe {
        DropModifiers {
            shift: (GetAsyncKeyState(VK_SHIFT.0 as i32) as u16 & 0x8000) != 0,
            alt: (GetAsyncKeyState(VK_MENU.0 as i32) as u16 & 0x8000) != 0,
            ctrl: (GetAsyncKeyState(VK_CONTROL.0 as i32) as u16 & 0x8000) != 0,
        }
    }
}

fn strip_verbatim_prefix(path: &Path) -> PathBuf {
    let raw = path.to_string_lossy();
    if let Some(rest) = raw.strip_prefix(r"\\?\UNC\") {
        PathBuf::from(format!(r"\\{rest}"))
    } else if let Some(rest) = raw.strip_prefix(r"\\?\") {
        PathBuf::from(rest)
    } else {
        path.to_path_buf()
    }
}

pub fn normalize_shell_path(path: &Path) -> Result<PathBuf, String> {
    if !path.exists() {
        return Err(format!("文件不存在: {}", path.display()));
    }
    let canonical = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    Ok(strip_verbatim_prefix(&canonical))
}

fn parse_pidl(path: &Path) -> Result<PidlGuard, String> {
    let wide: Vec<u16> = path
        .as_os_str()
        .to_string_lossy()
        .encode_utf16()
        .chain([0])
        .collect();
    let mut pidl: *mut ITEMIDLIST = std::ptr::null_mut();
    unsafe {
        SHParseDisplayName(PCWSTR(wide.as_ptr()), None, &mut pidl, 0, None)
            .map_err(|e| format!("SHParseDisplayName 失败 ({}): {e}", path.display()))?;
    }
    if pidl.is_null() {
        return Err(format!(
            "SHParseDisplayName 返回空 PIDL: {}",
            path.display()
        ));
    }
    Ok(PidlGuard(pidl))
}

pub fn build_shell_data_object(paths: &[PathBuf]) -> Result<IDataObject, String> {
    if paths.is_empty() {
        return Err("没有可拖出的文件".to_string());
    }
    let normalized: Vec<PathBuf> = paths
        .iter()
        .map(|p| normalize_shell_path(p))
        .collect::<Result<_, _>>()?;

    let first_parent = normalized[0].parent().map(Path::to_path_buf);
    let same_parent = first_parent.is_some()
        && normalized
            .iter()
            .all(|p| p.parent() == first_parent.as_deref());

    let item_pidls: Vec<PidlGuard> = normalized
        .iter()
        .map(|p| parse_pidl(p))
        .collect::<Result<_, _>>()?;

    if same_parent {
        let parent_pidl = parse_pidl(first_parent.as_deref().unwrap())?;
        let child_pidls: Vec<*const ITEMIDLIST> = item_pidls
            .iter()
            .map(|guard| unsafe { ILFindLastID(guard.0.cast_const()).cast_const() })
            .collect();
        unsafe {
            SHCreateDataObject::<Option<&IDataObject>, IDataObject>(
                Some(parent_pidl.0.cast_const()),
                Some(&child_pidls),
                None,
            )
            .map_err(|e| format!("SHCreateDataObject 失败: {e}"))
        }
    } else {
        let desktop_root = ITEMIDLIST::default();
        let abs_pidls: Vec<*const ITEMIDLIST> = item_pidls
            .iter()
            .map(|guard| guard.0.cast_const())
            .collect();
        unsafe {
            CIDLData_CreateFromIDArray(&desktop_root, Some(&abs_pidls))
                .map_err(|e| format!("CIDLData_CreateFromIDArray 失败: {e}"))
        }
    }
}

pub fn read_cf_hdrop_paths(data_object: &IDataObject) -> Result<Vec<PathBuf>, String> {
    let format = FORMATETC {
        cfFormat: CF_HDROP.0,
        ptd: std::ptr::null_mut(),
        dwAspect: DVASPECT_CONTENT.0,
        lindex: -1,
        tymed: TYMED_HGLOBAL.0 as u32,
    };
    let mut medium = unsafe { data_object.GetData(&format) }
        .map_err(|e| format!("IDataObject::GetData(CF_HDROP) 失败: {e}"))?;

    let result = unsafe {
        if medium.tymed != TYMED_HGLOBAL.0 as u32 {
            Err(format!("意外的 STGMEDIUM tymed: {}", medium.tymed))
        } else {
            let hglobal = medium.u.hGlobal;
            let locked = GlobalLock(hglobal);
            if locked.is_null() {
                Err("GlobalLock(CF_HDROP) 返回空指针".to_string())
            } else {
                let hdrop = HDROP(locked);
                let count = DragQueryFileW(hdrop, u32::MAX, None);
                let mut paths = Vec::with_capacity(count as usize);
                for index in 0..count {
                    let len = DragQueryFileW(hdrop, index, None);
                    let mut buf = vec![0u16; len as usize + 1];
                    let copied = DragQueryFileW(hdrop, index, Some(&mut buf));
                    paths.push(PathBuf::from(String::from_utf16_lossy(
                        &buf[..copied as usize],
                    )));
                }
                let _ = GlobalUnlock(hglobal);
                Ok(paths)
            }
        }
    };

    unsafe { ReleaseStgMedium(&mut medium) };
    result
}

#[windows::core::implement(IDropSource)]
struct OrbitDropSource {
    hide_on_leave_hwnd: Option<isize>,
    did_hide: Arc<AtomicBool>,
}

impl IDropSource_Impl for OrbitDropSource_Impl {
    fn QueryContinueDrag(&self, escape_pressed: BOOL, key_state: MODIFIERKEYS_FLAGS) -> HRESULT {
        if escape_pressed.as_bool() {
            return DRAGDROP_S_CANCEL;
        }
        if (key_state & MK_LBUTTON).0 == 0 {
            return DRAGDROP_S_DROP;
        }
        if let Some(raw_hwnd) = self.hide_on_leave_hwnd {
            if !self.did_hide.load(Ordering::Acquire) {
                unsafe {
                    let hwnd = HWND(raw_hwnd as _);
                    let mut rect = RECT::default();
                    let mut pt = POINT::default();
                    if GetWindowRect(hwnd, &mut rect).is_ok() && GetCursorPos(&mut pt).is_ok() {
                        let outside = pt.x < rect.left
                            || pt.x > rect.right
                            || pt.y < rect.top
                            || pt.y > rect.bottom;
                        if outside {
                            let _ = ShowWindow(hwnd, SW_HIDE);
                            self.did_hide.store(true, Ordering::Release);
                        }
                    }
                }
            }
        }
        S_OK
    }

    fn GiveFeedback(&self, _effect: DROPEFFECT) -> HRESULT {
        DRAGDROP_S_USEDEFAULTCURSORS
    }
}

fn effect_label(effect: DROPEFFECT) -> &'static str {
    if (effect & DROPEFFECT_MOVE).0 != 0 {
        "move"
    } else if (effect & DROPEFFECT_COPY).0 != 0 {
        "copy"
    } else if (effect & DROPEFFECT_LINK).0 != 0 {
        "link"
    } else {
        "none"
    }
}

pub async fn start_native_drag(
    window: WebviewWindow,
    paths: Vec<String>,
    allow_move: bool,
    hide_on_leave: bool,
) -> Result<DragOutResult, String> {
    let normalized: Vec<PathBuf> = paths
        .iter()
        .map(|s| normalize_shell_path(Path::new(s)))
        .collect::<Result<_, _>>()?;
    if normalized.is_empty() {
        return Err("没有可拖出的文件".to_string());
    }
    let display_paths: Vec<String> = normalized
        .iter()
        .map(|p| p.to_string_lossy().to_string())
        .collect();

    let (tx, rx) = mpsc::sync_channel(1);
    let target = window.clone();
    window
        .run_on_main_thread(move || {
            let _guard = InternalDragGuard::enter();
            let result = (|| -> Result<DragOutResult, String> {
                unsafe {
                    let _ = ReleaseCapture();
                }
                if unsafe { (GetAsyncKeyState(VK_LBUTTON.0 as i32) as u16 & 0x8000) == 0 } {
                    return Ok(DragOutResult {
                        outcome: "cancelled".to_string(),
                        effect: "none".to_string(),
                        hresult: "0x00040101".to_string(),
                        paths: display_paths,
                        hid_source: false,
                    });
                }
                let data_object = build_shell_data_object(&normalized)?;
                // Optionally attach Shell drag helper; ignore failures so drag always works.
                let _helper_res: Result<IDragSourceHelper, _> =
                    unsafe { CoCreateInstance(&CLSID_DragDropHelper, None, CLSCTX_INPROC_SERVER) };
                if let (Ok(helper), Ok(hwnd)) = (_helper_res, target.hwnd()) {
                    let mut pt = POINT::default();
                    let _ = unsafe { GetCursorPos(&mut pt) };
                    let _ =
                        unsafe { helper.InitializeFromWindow(Some(hwnd), Some(&pt), &data_object) };
                }

                let did_hide = Arc::new(AtomicBool::new(false));
                let hide_hwnd = if hide_on_leave {
                    target.hwnd().ok().map(|h| h.0 as isize)
                } else {
                    None
                };
                let drop_source: IDropSource = OrbitDropSource {
                    hide_on_leave_hwnd: hide_hwnd,
                    did_hide: did_hide.clone(),
                }
                .into();

                let allowed = if allow_move {
                    DROPEFFECT_COPY | DROPEFFECT_MOVE | DROPEFFECT_LINK
                } else {
                    DROPEFFECT_COPY | DROPEFFECT_LINK
                };
                let mut performed = DROPEFFECT_NONE;
                let hr = unsafe { DoDragDrop(&data_object, &drop_source, allowed, &mut performed) };
                let outcome = if hr == DRAGDROP_S_DROP {
                    "dropped"
                } else {
                    "cancelled"
                };
                Ok(DragOutResult {
                    outcome: outcome.to_string(),
                    effect: effect_label(performed).to_string(),
                    hresult: format!("0x{:08X}", hr.0 as u32),
                    paths: display_paths,
                    hid_source: did_hide.load(Ordering::Acquire),
                })
            })();
            let _ = tx.send(result);
        })
        .map_err(|e| format!("无法在 UI 线程发起原生拖放: {e}"))?;

    tauri::async_runtime::spawn_blocking(move || {
        rx.recv()
            .map_err(|_| "原生拖放线程未返回结果".to_string())?
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};
    use windows::Win32::System::Ole::{OleInitialize, OleUninitialize};

    struct TempDir(PathBuf);
    impl TempDir {
        fn new(label: &str) -> Self {
            let stamp = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos();
            let dir = std::env::temp_dir().join(format!(
                "orbitstart-d0-{label}-{}-{stamp}",
                std::process::id()
            ));
            fs::create_dir_all(&dir).expect("create temp dir");
            Self(dir)
        }
    }
    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn write_sample_png(path: &Path) {
        let mut out = Vec::new();
        {
            let mut encoder = png::Encoder::new(&mut out, 2, 2);
            encoder.set_color(png::ColorType::Rgba);
            encoder.set_depth(png::BitDepth::Eight);
            let mut writer = encoder.write_header().expect("png header");
            writer.write_image_data(&[255; 16]).expect("png data");
        }
        fs::write(path, out).expect("write png");
    }

    #[test]
    fn normalize_shell_path_strips_verbatim_prefix() {
        let stripped = strip_verbatim_prefix(Path::new(r"\\?\E:\OrbitStart\file.srt"));
        assert_eq!(stripped, PathBuf::from(r"E:\OrbitStart\file.srt"));

        let unc = strip_verbatim_prefix(Path::new(r"\\?\UNC\server\share\a.mp4"));
        assert_eq!(unc, PathBuf::from(r"\\server\share\a.mp4"));
    }

    #[test]
    fn shell_data_object_exposes_valid_cf_hdrop_for_srt_png_mp4() {
        let ole_ok = unsafe { OleInitialize(None) }.is_ok();
        let temp = TempDir::new("hdrop");
        let srt = temp.0.join("字幕样例.srt");
        let png_path = temp.0.join("封面样例.png");
        let mp4 = temp.0.join("视频样例.mp4");
        fs::write(&srt, "1\n00:00:00,000 --> 00:00:02,000\nHello OrbitStart\n").expect("write srt");
        write_sample_png(&png_path);
        fs::write(
            &mp4,
            b"\x00\x00\x00\x18ftypisom\x00\x00\x02\x00isomiso2mp41\x00\x00\x00\x08moov",
        )
        .expect("write mp4");

        let expected: Vec<PathBuf> = [&srt, &png_path, &mp4]
            .iter()
            .map(|p| normalize_shell_path(p).expect("normalize"))
            .collect();
        let data_object = build_shell_data_object(&expected).expect("build_shell_data_object");
        let actual = read_cf_hdrop_paths(&data_object).expect("read_cf_hdrop_paths");
        assert_eq!(actual, expected);

        drop(data_object);
        if ole_ok {
            unsafe { OleUninitialize() };
        }
    }
}
