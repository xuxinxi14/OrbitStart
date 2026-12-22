use base64::{engine::general_purpose::STANDARD, Engine};
use std::{mem::size_of, os::windows::ffi::OsStrExt, path::Path};
use windows::{
    core::PCWSTR,
    Win32::{
        Foundation::SIZE,
        Graphics::Gdi::{
            CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, GdiFlush, GetDIBits,
            GetObjectW, SelectObject, BITMAP, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS,
            HBITMAP, HGDIOBJ,
        },
        System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED},
        UI::{
            Shell::{
                IShellItemImageFactory, SHCreateItemFromParsingName, SHGetFileInfoW, SHFILEINFOW,
                SHGFI_ICON, SHGFI_LARGEICON, SIIGBF_BIGGERSIZEOK, SIIGBF_ICONONLY,
                SIIGBF_RESIZETOFIT,
            },
            WindowsAndMessaging::{DestroyIcon, DrawIconEx, DI_NORMAL, HICON},
        },
    },
};

const EDGE: i32 = 32;
const BYTES: usize = (EDGE * EDGE * 4) as usize;
const SHELL_ITEM_ICON_EDGE: i32 = 64;

fn encode_rgba_png(rgba: &[u8], width: u32, height: u32) -> Option<String> {
    let mut png = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut png, width, height);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        encoder.set_compression(png::Compression::Fast);
        encoder.write_header().ok()?.write_image_data(rgba).ok()?;
    }
    Some(format!("data:image/png;base64,{}", STANDARD.encode(png)))
}

pub fn load_shell_item(parsing_name: &str) -> Option<String> {
    let wide: Vec<u16> = std::ffi::OsStr::new(parsing_name)
        .encode_wide()
        .chain(Some(0))
        .collect();
    let (rgba, width, height) = unsafe {
        let initialized = CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok();
        let extracted = (|| -> Option<(Vec<u8>, u32, u32)> {
            let factory: IShellItemImageFactory =
                SHCreateItemFromParsingName(PCWSTR(wide.as_ptr()), None).ok()?;
            let size = SIZE {
                cx: SHELL_ITEM_ICON_EDGE,
                cy: SHELL_ITEM_ICON_EDGE,
            };
            let bitmap = factory
                .GetImage(size, SIIGBF_RESIZETOFIT | SIIGBF_BIGGERSIZEOK)
                .or_else(|_| factory.GetImage(size, SIIGBF_ICONONLY | SIIGBF_BIGGERSIZEOK))
                .ok()?;
            let pixels = extract_hbitmap_rgba(bitmap);
            let _ = DeleteObject(HGDIOBJ(bitmap.0));
            pixels
        })();
        if initialized {
            CoUninitialize();
        }
        extracted?
    };

    encode_rgba_png(&rgba, width, height)
}

unsafe fn extract_hbitmap_rgba(bitmap: HBITMAP) -> Option<(Vec<u8>, u32, u32)> {
    let mut bm = BITMAP::default();
    let read = GetObjectW(
        HGDIOBJ(bitmap.0),
        size_of::<BITMAP>() as i32,
        Some((&mut bm as *mut BITMAP).cast()),
    );
    if read == 0 || bm.bmWidth <= 0 || bm.bmHeight <= 0 {
        return None;
    }
    let width = bm.bmWidth as u32;
    let height = bm.bmHeight as u32;
    let byte_len = (width as usize)
        .checked_mul(height as usize)?
        .checked_mul(4)?;
    let mut buffer = vec![0u8; byte_len];

    let mut bmi = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: bm.bmWidth,
            biHeight: -bm.bmHeight, // top-down
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            ..Default::default()
        },
        ..Default::default()
    };

    let dc = CreateCompatibleDC(None);
    if dc.is_invalid() {
        return None;
    }
    let lines = GetDIBits(
        dc,
        bitmap,
        0,
        height,
        Some(buffer.as_mut_ptr().cast()),
        &mut bmi,
        DIB_RGB_COLORS,
    );
    let _ = DeleteDC(dc);
    if lines == 0 {
        return None;
    }

    let mut has_any_alpha = false;
    let mut has_any_rgb = false;
    for px in buffer.chunks_exact_mut(4) {
        px.swap(0, 2); // BGRA -> RGBA
        if px[3] != 0 {
            has_any_alpha = true;
        }
        if px[0] != 0 || px[1] != 0 || px[2] != 0 {
            has_any_rgb = true;
        }
    }
    if !has_any_alpha && has_any_rgb {
        for px in buffer.chunks_exact_mut(4) {
            px[3] = 255;
        }
    } else if !has_any_alpha && !has_any_rgb {
        return None;
    }

    Some((buffer, width, height))
}

pub fn load(path: &Path) -> Option<String> {
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    let rgba = unsafe {
        // The caller can already be in an apartment. Only balance our own successful initialization.
        let initialized = CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok();
        let mut info = SHFILEINFOW::default();
        let found = SHGetFileInfoW(
            PCWSTR(wide.as_ptr()),
            Default::default(),
            Some(&mut info),
            size_of::<SHFILEINFOW>() as u32,
            SHGFI_ICON | SHGFI_LARGEICON,
        );
        let icon = info.hIcon;
        let pixels = if found != 0 && !icon.is_invalid() {
            let result = draw(icon);
            let _ = DestroyIcon(icon);
            result
        } else {
            None
        };
        if initialized {
            CoUninitialize();
        }
        pixels?
    };

    encode_rgba_png(&rgba, EDGE as u32, EDGE as u32)
}

unsafe fn draw(icon: HICON) -> Option<Vec<u8>> {
    let info = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: EDGE,
            biHeight: -EDGE,
            biPlanes: 1,
            biBitCount: 32,
            ..Default::default()
        },
        ..Default::default()
    };
    let mut bits = std::ptr::null_mut();
    let bitmap = CreateDIBSection(None, &info, DIB_RGB_COLORS, &mut bits, None, 0).ok()?;
    let object = HGDIOBJ(bitmap.0);
    let dc = CreateCompatibleDC(None);
    if dc.is_invalid() || bits.is_null() {
        if !dc.is_invalid() {
            let _ = DeleteDC(dc);
        }
        let _ = DeleteObject(object);
        return None;
    }
    let previous = SelectObject(dc, object);
    // Reconstruct alpha from two backgrounds. This also works with older mask-based icons.
    let render = |value: u8| -> Option<Vec<u8>> {
        std::ptr::write_bytes(bits.cast::<u8>(), value, BYTES);
        DrawIconEx(dc, 0, 0, icon, EDGE, EDGE, 0, None, DI_NORMAL).ok()?;
        GdiFlush().ok().ok()?;
        Some(std::slice::from_raw_parts(bits.cast::<u8>(), BYTES).to_vec())
    };
    let pixels = if previous.is_invalid() {
        None
    } else {
        let result = render(0).zip(render(255));
        SelectObject(dc, previous);
        result
    };
    let _ = DeleteDC(dc);
    let _ = DeleteObject(object);
    let (mut black, white) = pixels?;
    for (pixel, light) in black.chunks_exact_mut(4).zip(white.chunks_exact(4)) {
        let alpha = 255 - light[1].saturating_sub(pixel[1]);
        pixel.swap(0, 2);
        pixel[3] = alpha;
        if alpha != 0 {
            for channel in &mut pixel[..3] {
                *channel =
                    ((*channel as u32 * 255 + alpha as u32 / 2) / alpha as u32).min(255) as u8;
            }
        }
    }
    Some(black)
}
