use std::{
    collections::HashSet,
    ffi::OsString,
    os::windows::ffi::{OsStrExt, OsStringExt},
    path::{Path, PathBuf},
};
use windows::{
    core::{GUID, PCWSTR, PWSTR},
    Win32::{
        Foundation::{ERROR_NO_MORE_ITEMS, ERROR_SUCCESS, PROPERTYKEY},
        System::{
            Com::{
                CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize,
                CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED,
            },
            Environment::ExpandEnvironmentStringsW,
            Registry::{
                RegCloseKey, RegEnumKeyExW, RegOpenKeyExW, RegQueryValueExW, HKEY,
                HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, REG_EXPAND_SZ, REG_SZ,
                REG_VALUE_TYPE,
            },
        },
        UI::Shell::{
            ApplicationActivationManager, BHID_EnumItems, FOLDERID_AppsFolder,
            FOLDERID_CommonPrograms, FOLDERID_Desktop, FOLDERID_ProgramFiles,
            FOLDERID_ProgramFilesCommon, FOLDERID_ProgramFilesCommonX86, FOLDERID_ProgramFilesX64,
            FOLDERID_ProgramFilesX86, FOLDERID_Programs, FOLDERID_PublicDesktop, FOLDERID_System,
            FOLDERID_SystemX86, FOLDERID_Windows, IApplicationActivationManager, IEnumShellItems,
            IShellItem, IShellItem2, SHCreateItemFromParsingName, SHGetKnownFolderItem,
            SHGetKnownFolderPath, AO_NONE, KF_FLAG_DEFAULT, SIGDN_NORMALDISPLAY,
            SIGDN_PARENTRELATIVEPARSING,
        },
    },
};

pub const SHELL_APPS_PREFIX: &str = "shell:AppsFolder\\";

// PKEY_AppUserModel_ID: {9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3}, 5
const PKEY_APP_USER_MODEL_ID: PROPERTYKEY = PROPERTYKEY {
    fmtid: GUID::from_u128(0x9F4C2855_9F79_4B39_A8D0_E1D42DE1D5F3),
    pid: 5,
};

// PKEY_Link_TargetParsingPath: {B9B4B3FC-2B51-4A42-B5D8-324146AFCF25}, 2
const PKEY_LINK_TARGET_PARSING_PATH: PROPERTYKEY = PROPERTYKEY {
    fmtid: GUID::from_u128(0xB9B4B3FC_2B51_4A42_B5D8_324146AFCF25),
    pid: 2,
};

#[derive(Clone, Debug)]
pub struct DiscoveredWindowsApp {
    pub title: String,
    pub subtitle: String,
    pub target: String,
    pub aliases: Vec<String>,
    pub tags: Vec<String>,
    pub resolved_exe: Option<String>,
}

struct ComGuard(bool);

impl ComGuard {
    fn init() -> Self {
        let initialized = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok() };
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

fn to_wide(value: &str) -> Vec<u16> {
    std::ffi::OsStr::new(value)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect()
}

unsafe fn take_pwstr(ptr: PWSTR) -> Option<String> {
    if ptr.is_null() {
        return None;
    }
    let result = ptr.to_string().ok();
    CoTaskMemFree(Some(ptr.0.cast()));
    result
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn known_folder_path(folder_id: &GUID) -> Option<PathBuf> {
    unsafe {
        let raw = SHGetKnownFolderPath(folder_id, KF_FLAG_DEFAULT, None).ok()?;
        let text = take_pwstr(raw)?;
        Some(PathBuf::from(text))
    }
}

pub fn is_shell_app_target(target: &str) -> bool {
    let trimmed = target.trim();
    trimmed.len() > SHELL_APPS_PREFIX.len()
        && trimmed
            .get(..SHELL_APPS_PREFIX.len())
            .map(|prefix| prefix.eq_ignore_ascii_case(SHELL_APPS_PREFIX))
            .unwrap_or(false)
}

pub fn extract_shell_app_aumid(target: &str) -> Option<&str> {
    let trimmed = target.trim();
    if !is_shell_app_target(trimmed) {
        return None;
    }
    let rest = trimmed[SHELL_APPS_PREFIX.len()..].trim();
    if rest.is_empty() {
        None
    } else {
        Some(rest)
    }
}

/// Returns deduplicated Windows shortcut roots:
/// User Desktop (OneDrive-aware), Public Desktop, User Start Menu Programs, Common Start Menu Programs.
pub fn known_shortcut_roots() -> Vec<PathBuf> {
    let mut roots = Vec::new();
    let mut seen = HashSet::new();
    let mut push_root = |candidate: PathBuf| {
        if !candidate.is_dir() {
            return;
        }
        let key = candidate.to_string_lossy().to_lowercase();
        if seen.insert(key) {
            roots.push(candidate);
        }
    };

    for folder_id in [
        &FOLDERID_Desktop,
        &FOLDERID_PublicDesktop,
        &FOLDERID_Programs,
        &FOLDERID_CommonPrograms,
    ] {
        if let Some(path) = known_folder_path(folder_id) {
            push_root(path);
        }
    }

    if let Some(profile) = std::env::var_os("USERPROFILE") {
        push_root(PathBuf::from(profile).join("Desktop"));
    }
    if let Some(public) = std::env::var_os("PUBLIC") {
        push_root(PathBuf::from(public).join("Desktop"));
    }
    if let Some(appdata) = std::env::var_os("APPDATA") {
        push_root(PathBuf::from(appdata).join("Microsoft\\Windows\\Start Menu\\Programs"));
    }
    if let Some(program_data) = std::env::var_os("PROGRAMDATA") {
        push_root(PathBuf::from(program_data).join("Microsoft\\Windows\\Start Menu\\Programs"));
    }

    roots
}

fn expand_known_folder_guid_path(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if !trimmed.starts_with('{') {
        return None;
    }
    let close = trimmed.find('}')?;
    let guid_str = &trimmed[1..close];
    let rest = trimmed[close + 1..].trim_start_matches(['\\', '/']);

    let folder_id: &GUID = match guid_str.to_ascii_uppercase().as_str() {
        "6D809377-6AF0-444B-8957-A3773F02200E" => &FOLDERID_ProgramFilesX64,
        "905E63B6-C1BF-494E-B29C-65B732D3D21A" => &FOLDERID_ProgramFiles,
        "7C5A40EF-A0FB-4BFC-874A-C0F2E0B9FA8E" => &FOLDERID_ProgramFilesX86,
        "6365D5A7-0F0D-45E5-87F6-0DA56B6A4F7D" => &FOLDERID_ProgramFilesCommon,
        "DE974D24-D9C6-4D3E-BF91-F4455120B917" => &FOLDERID_ProgramFilesCommonX86,
        "1AC14E77-02E7-4E5D-B744-2EB1AE5198B7" => &FOLDERID_System,
        "D65231B0-B2F1-4857-A4CE-A8E7C6EA7D27" => &FOLDERID_SystemX86,
        "F38BF404-1D43-42F2-9305-67DE0B28FC23" => &FOLDERID_Windows,
        _ => return None,
    };

    let base = known_folder_path(folder_id)?;
    let full = if rest.is_empty() {
        base
    } else {
        base.join(rest)
    };
    Some(full.to_string_lossy().to_string())
}

fn is_web_uri(value: &str) -> bool {
    let lower = value.trim().to_ascii_lowercase();
    lower.starts_with("http://") || lower.starts_with("https://") || lower.starts_with("mailto:")
}

fn is_non_app_file_extension(path: &str) -> bool {
    let lower = path.trim().to_ascii_lowercase();
    [
        ".chm", ".hlp", ".htm", ".html", ".txt", ".rtf", ".pdf", ".url", ".msi", ".md", ".log",
    ]
    .iter()
    .any(|ext| lower.ends_with(ext))
}

fn is_windows_apps_protected_path(path: &str) -> bool {
    let lower = path.replace('/', "\\").to_ascii_lowercase();
    lower.contains("\\windowsapps\\")
}

fn is_windows_system_path(path: &str) -> bool {
    let lower = path.replace('/', "\\").to_ascii_lowercase();
    lower.contains(":\\windows\\")
}

fn expand_env_vars(raw: &str) -> String {
    let wide = to_wide(raw);
    unsafe {
        let required = ExpandEnvironmentStringsW(PCWSTR(wide.as_ptr()), None);
        if required == 0 || required > 32768 {
            return raw.to_string();
        }
        let mut buf = vec![0u16; required as usize];
        let written = ExpandEnvironmentStringsW(PCWSTR(wide.as_ptr()), Some(&mut buf));
        if written == 0 {
            return raw.to_string();
        }
        let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        OsString::from_wide(&buf[..end])
            .to_string_lossy()
            .to_string()
    }
}

/// Enumerates installed applications exposed in Windows `shell:AppsFolder`
/// (Microsoft Store / MSIX / UWP apps like ChatGPT, plus registered Start Apps).
pub fn enumerate_shell_apps() -> Vec<DiscoveredWindowsApp> {
    let _com = ComGuard::init();
    let mut results = Vec::new();
    let mut seen_aumids = HashSet::new();

    unsafe {
        let Ok(folder) =
            SHGetKnownFolderItem::<IShellItem>(&FOLDERID_AppsFolder, KF_FLAG_DEFAULT, None)
        else {
            return results;
        };
        let Ok(enumerator) = folder.BindToHandler::<_, IEnumShellItems>(None, &BHID_EnumItems)
        else {
            return results;
        };

        loop {
            let mut batch: [Option<IShellItem>; 32] = Default::default();
            let mut fetched = 0u32;
            let hr = enumerator.Next(&mut batch, Some(&mut fetched));
            if fetched == 0 {
                break;
            }
            let batch_len = batch.len();
            for item in batch.into_iter().take(fetched as usize).flatten() {
                if let Some(app) = inspect_shell_app_item(&item, &mut seen_aumids) {
                    results.push(app);
                }
            }
            if hr.is_err() || (fetched as usize) < batch_len {
                break;
            }
        }
    }

    results
}

unsafe fn inspect_shell_app_item(
    item: &IShellItem,
    seen_aumids: &mut HashSet<String>,
) -> Option<DiscoveredWindowsApp> {
    let title = item
        .GetDisplayName(SIGDN_NORMALDISPLAY)
        .ok()
        .and_then(|ptr| take_pwstr(ptr))?;

    let item2 = windows::core::Interface::cast::<IShellItem2>(item).ok();

    let parsing_name = item
        .GetDisplayName(SIGDN_PARENTRELATIVEPARSING)
        .ok()
        .and_then(|ptr| take_pwstr(ptr));
    let prop_aumid = item2
        .as_ref()
        .and_then(|it| it.GetString(&PKEY_APP_USER_MODEL_ID).ok())
        .and_then(|ptr| take_pwstr(ptr));

    let aumid = parsing_name.or(prop_aumid)?;
    if is_web_uri(&aumid) || is_non_app_file_extension(&aumid) {
        return None;
    }

    let aumid_key = aumid.to_ascii_lowercase();
    if !seen_aumids.insert(aumid_key) {
        return None;
    }

    let prop_target = item2
        .as_ref()
        .and_then(|it| it.GetString(&PKEY_LINK_TARGET_PARSING_PATH).ok())
        .and_then(|ptr| take_pwstr(ptr));

    let expanded_from_aumid = expand_known_folder_guid_path(&aumid).or_else(|| {
        let p = Path::new(&aumid);
        if p.is_absolute() {
            Some(aumid.clone())
        } else {
            None
        }
    });

    let resolved_path = prop_target.or(expanded_from_aumid);
    if let Some(ref resolved) = resolved_path {
        if is_web_uri(resolved) || is_non_app_file_extension(resolved) {
            return None;
        }
        let p = Path::new(resolved);
        if p.is_dir() {
            return None;
        }
    }

    let is_packaged_store_app = aumid.contains('!');
    let is_direct_readable_exe = !is_packaged_store_app
        && resolved_path
            .as_deref()
            .map(|p| {
                let path = Path::new(p);
                p.to_ascii_lowercase().ends_with(".exe")
                    && !is_windows_apps_protected_path(p)
                    && !is_windows_system_path(p)
                    && path.is_file()
            })
            .unwrap_or(false);

    let (target, subtitle, tags) = if is_direct_readable_exe {
        let exe = resolved_path.clone().unwrap();
        (
            exe.clone(),
            exe,
            vec![
                "app".to_string(),
                "scan".to_string(),
                "appsfolder".to_string(),
            ],
        )
    } else {
        let shell_target = format!("{SHELL_APPS_PREFIX}{aumid}");
        let subtitle = if is_packaged_store_app {
            format!("Windows 应用 · {aumid}")
        } else if let Some(ref resolved) = resolved_path {
            resolved.clone()
        } else {
            format!("Windows 应用 · {aumid}")
        };
        let mut tags = vec![
            "app".to_string(),
            "scan".to_string(),
            "appsfolder".to_string(),
        ];
        if is_packaged_store_app {
            tags.push("store".to_string());
        }
        (shell_target, subtitle, tags)
    };

    let mut aliases = Vec::new();
    aliases.push(aumid.clone());
    if let Some(ref resolved) = resolved_path {
        if !aliases
            .iter()
            .any(|existing| existing.eq_ignore_ascii_case(resolved))
        {
            aliases.push(resolved.clone());
        }
    }

    let resolved_exe = resolved_path.filter(|p| p.to_ascii_lowercase().ends_with(".exe"));

    Some(DiscoveredWindowsApp {
        title,
        subtitle,
        target,
        aliases,
        tags,
        resolved_exe,
    })
}

fn read_registry_default_string(key: HKEY) -> Option<String> {
    let mut value_type = REG_VALUE_TYPE(0);
    let mut size = 0u32;
    let status = unsafe {
        RegQueryValueExW(
            key,
            PCWSTR::null(),
            None,
            Some(&mut value_type),
            None,
            Some(&mut size),
        )
    };
    if status != ERROR_SUCCESS || size < 2 {
        return None;
    }
    if value_type != REG_SZ && value_type != REG_EXPAND_SZ {
        return None;
    }
    let mut buf = vec![0u16; (size as usize).div_ceil(2)];
    let status = unsafe {
        RegQueryValueExW(
            key,
            PCWSTR::null(),
            None,
            Some(&mut value_type),
            Some(buf.as_mut_ptr().cast::<u8>()),
            Some(&mut size),
        )
    };
    if status != ERROR_SUCCESS {
        return None;
    }
    let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    let raw = OsString::from_wide(&buf[..end])
        .to_string_lossy()
        .to_string();
    let trimmed = raw.trim().trim_matches('"').trim();
    if trimmed.is_empty() {
        return None;
    }
    if value_type == REG_EXPAND_SZ || trimmed.contains('%') {
        Some(expand_env_vars(trimmed))
    } else {
        Some(trimmed.to_string())
    }
}

fn clean_app_path_title(exe_path: &Path) -> String {
    let stem = exe_path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("App")
        .trim();
    let lower = stem.to_ascii_lowercase();
    let generic = matches!(
        lower.as_str(),
        "app" | "launcher" | "main" | "client" | "start" | "bin" | "gui" | "run"
    );
    if generic {
        if let Some(parent_name) = exe_path
            .parent()
            .and_then(|p| p.file_name())
            .and_then(|s| s.to_str())
        {
            let parent_lower = parent_name.to_ascii_lowercase();
            if !matches!(
                parent_lower.as_str(),
                "bin" | "app" | "program" | "application" | "x64" | "x86" | "win64" | "release"
            ) {
                return parent_name.trim().to_string();
            }
        }
    }
    stem.to_string()
}

fn looks_like_registry_helper_exe(exe_path: &str) -> bool {
    let normalized = exe_path.replace('/', "\\").to_ascii_lowercase();
    let bad_path_segments = [
        "\\common files\\microsoft shared\\",
        "\\internet explorer\\",
        "\\windows mail\\",
        "\\windows media player\\",
        "\\windows nt\\accessories\\",
        "\\windows photo viewer\\",
        "\\windows defender\\",
        "\\microsoft office\\",
        "\\libreoffice\\program\\",
    ];
    if bad_path_segments
        .iter()
        .any(|segment| normalized.contains(segment))
    {
        return true;
    }

    let file_name = Path::new(&normalized)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("");
    let bad_exact_names = [
        "wmplayer.exe",
        "tabtip.exe",
        "iexplore.exe",
        "wab.exe",
        "wabmig.exe",
        "pbrush.exe",
        "wordpad.exe",
        "write.exe",
        "cmmgr32.exe",
        "fsquirt.exe",
        "mip.exe",
        "unopkg.exe",
        "msoxmled.exe",
        "msoasb.exe",
        "msoadfsb.exe",
        "skypeserver.exe",
    ];
    if bad_exact_names.contains(&file_name) {
        return true;
    }

    let bad_tokens = [
        "unins",
        "uninstall",
        "setup",
        "update",
        "updater",
        "crash",
        "helper",
        "daemon",
        "service",
        "broker",
        "stub",
        "elevat",
        "mainten",
        "repair",
        "vcredist",
        "dxsetup",
    ];
    bad_tokens.iter().any(|token| file_name.contains(token))
}

/// Scans `HKLM` and `HKCU\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths`
/// to discover C-drive / Program Files executables that lack Start Menu `.lnk` entries.
pub fn enumerate_registry_app_paths() -> Vec<DiscoveredWindowsApp> {
    let mut results = Vec::new();
    let mut seen_exes = HashSet::new();
    let subkey = to_wide("SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths");

    for root in [HKEY_LOCAL_MACHINE, HKEY_CURRENT_USER] {
        let mut root_key = HKEY::default();
        let open_status = unsafe {
            RegOpenKeyExW(
                root,
                PCWSTR(subkey.as_ptr()),
                Some(0),
                KEY_READ,
                &mut root_key,
            )
        };
        if open_status != ERROR_SUCCESS {
            continue;
        }

        let mut index = 0u32;
        loop {
            let mut name_buf = [0u16; 260];
            let mut name_len = name_buf.len() as u32;
            let enum_status = unsafe {
                RegEnumKeyExW(
                    root_key,
                    index,
                    Some(PWSTR(name_buf.as_mut_ptr())),
                    &mut name_len,
                    None,
                    None,
                    None,
                    None,
                )
            };
            if enum_status == ERROR_NO_MORE_ITEMS {
                break;
            }
            index += 1;
            if enum_status != ERROR_SUCCESS || name_len == 0 {
                continue;
            }

            let child_name = OsString::from_wide(&name_buf[..name_len as usize])
                .to_string_lossy()
                .to_string();
            let child_wide = to_wide(&child_name);
            let mut child_key = HKEY::default();
            let child_status = unsafe {
                RegOpenKeyExW(
                    root_key,
                    PCWSTR(child_wide.as_ptr()),
                    Some(0),
                    KEY_READ,
                    &mut child_key,
                )
            };
            if child_status != ERROR_SUCCESS {
                continue;
            }

            let maybe_path = read_registry_default_string(child_key);
            unsafe {
                let _ = RegCloseKey(child_key);
            }

            let Some(exe_path) = maybe_path else {
                continue;
            };
            let exe_lower = exe_path.to_ascii_lowercase();
            if !exe_lower.ends_with(".exe")
                || is_windows_system_path(&exe_path)
                || is_windows_apps_protected_path(&exe_path)
                || looks_like_registry_helper_exe(&exe_path)
            {
                continue;
            }
            let path = Path::new(&exe_path);
            if !path.is_absolute() || !path.is_file() {
                continue;
            }
            if !seen_exes.insert(exe_lower) {
                continue;
            }

            let title = clean_app_path_title(path);
            results.push(DiscoveredWindowsApp {
                title,
                subtitle: exe_path.clone(),
                target: exe_path.clone(),
                aliases: vec![child_name, exe_path.clone()],
                tags: vec![
                    "app".to_string(),
                    "scan".to_string(),
                    "app-paths".to_string(),
                ],
                resolved_exe: Some(exe_path),
            });
        }

        unsafe {
            let _ = RegCloseKey(root_key);
        }
    }

    results
}

/// Verifies whether a `shell:AppsFolder\<AUMID>` target currently resolves in Windows Shell.
pub fn shell_app_exists(target: &str) -> bool {
    let Some(aumid) = extract_shell_app_aumid(target) else {
        return false;
    };
    let canonical = format!("{SHELL_APPS_PREFIX}{aumid}");
    let wide = to_wide(&canonical);
    let _com = ComGuard::init();
    unsafe { SHCreateItemFromParsingName::<_, _, IShellItem>(PCWSTR(wide.as_ptr()), None).is_ok() }
}

/// Launches a `shell:AppsFolder\<AUMID>` application natively using `IApplicationActivationManager`,
/// falling back to `explorer.exe shell:AppsFolder\<AUMID>`.
pub fn launch_shell_app(target: &str, args: Option<&str>) -> Result<(), String> {
    let aumid = extract_shell_app_aumid(target)
        .ok_or_else(|| format!("无效的 Windows 应用标识：{target}"))?;
    let _com = ComGuard::init();

    let aumid_wide = to_wide(aumid);
    let args_wide = args
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(to_wide);
    let args_pcwstr = match &args_wide {
        Some(wide) => PCWSTR(wide.as_ptr()),
        None => PCWSTR::null(),
    };

    let activation = unsafe {
        CoCreateInstance::<_, IApplicationActivationManager>(
            &ApplicationActivationManager,
            None,
            CLSCTX_INPROC_SERVER,
        )
        .and_then(|manager| {
            manager.ActivateApplication(PCWSTR(aumid_wide.as_ptr()), args_pcwstr, AO_NONE)
        })
    };

    if activation.is_ok() {
        return Ok(());
    }

    let shell_arg = format!("{SHELL_APPS_PREFIX}{aumid}");
    std::process::Command::new("explorer.exe")
        .arg(&shell_arg)
        .spawn()
        .map_err(|error| format!("启动 Windows 应用失败：{error}"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_shell_apps_prefix_case_insensitively() {
        assert!(is_shell_app_target(
            "shell:AppsFolder\\OpenAI.Codex_2p2nqsd0c76g0!App"
        ));
        assert!(is_shell_app_target(
            "SHELL:APPSFOLDER\\Microsoft.WindowsStore_8wekyb3d8bbwe!App"
        ));
        assert!(!is_shell_app_target("shell:AppsFolder\\"));
        assert!(!is_shell_app_target(r"C:\Program Files\App\app.exe"));
        assert_eq!(
            extract_shell_app_aumid("shell:AppsFolder\\OpenAI.Codex_2p2nqsd0c76g0!App"),
            Some("OpenAI.Codex_2p2nqsd0c76g0!App")
        );
    }

    #[test]
    fn enumerates_live_shell_apps_and_known_roots() {
        let roots = known_shortcut_roots();
        assert!(
            !roots.is_empty(),
            "known shortcut roots should not be empty"
        );

        let apps = enumerate_shell_apps();
        assert!(
            !apps.is_empty(),
            "shell:AppsFolder should enumerate installed Windows applications"
        );
        let store_apps = apps
            .iter()
            .filter(|app| is_shell_app_target(&app.target))
            .collect::<Vec<_>>();
        assert!(
            !store_apps.is_empty(),
            "expected at least one shell:AppsFolder packaged app"
        );
        for sample in store_apps.iter().take(5) {
            assert!(
                shell_app_exists(&sample.target),
                "enumerated shell app should verify as existing: {}",
                sample.target
            );
        }
        assert!(
            !shell_app_exists("shell:AppsFolder\\NonExistent.FakePackage_0000000000000!App"),
            "non-existent shell app must report false"
        );
    }
}
