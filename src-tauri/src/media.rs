use serde::Serialize;
use std::collections::HashMap;
use std::sync::{mpsc, Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
struct Track {
    title: String,
    artist: String,
    source: String,
    preferred: String,
    sources: Vec<String>,
    cover_enabled: bool,
    timeline: Option<Timeline>,
    playing: bool,
    previous: bool,
    toggle: bool,
    next: bool,
    error: Option<String>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Timeline {
    duration: i64,
    position: i64,
    measured_at: i64,
    rate: f64,
    seekable: bool,
}

#[derive(serde::Deserialize)]
pub struct Seek {
    title: String,
    artist: String,
    duration: i64,
    position: i64,
}

#[derive(Clone, PartialEq)]
struct Choice {
    preferred: String,
    list: bool,
    progress: bool,
    cover: bool,
}

struct Watch {
    consumers: HashMap<String, Choice>,
    wake: mpsc::SyncSender<()>,
    stopped: Arc<std::sync::atomic::AtomicBool>,
}

#[derive(Default)]
pub struct MediaState(Mutex<Option<Watch>>);

pub fn suspend(app: &AppHandle) {
    let state = app.state::<MediaState>();
    if let Ok(mut active) = state.0.lock() {
        if let Some(watch) = active.take() {
            watch
                .stopped
                .store(true, std::sync::atomic::Ordering::Release);
            let _ = watch.wake.try_send(());
        }
    };
}

pub fn detach(app: &AppHandle, label: &str) {
    let state = app.state::<MediaState>();
    let Ok(mut guard) = state.0.lock() else {
        return;
    };
    if let Some(watch) = guard.as_mut() {
        if watch.consumers.remove(label).is_none() {
            return;
        }
        if watch.consumers.is_empty() {
            watch
                .stopped
                .store(true, std::sync::atomic::Ordering::Release);
            let _ = watch.wake.try_send(());
            *guard = None;
        } else {
            let _ = watch.wake.try_send(());
        }
    }
}

#[tauri::command]
pub fn media_session(
    window: WebviewWindow,
    enabled: bool,
    preferred: Option<String>,
    list: Option<bool>,
    progress: Option<bool>,
    cover: Option<bool>,
) -> Result<(), String> {
    let app = window.app_handle();
    if window.label() != "main"
        && !super::displays::is_layer(window.label())
        && !crate::appbar::allowed(&window)
    {
        return Err("该窗口不支持媒体会话".into());
    }
    if !enabled {
        detach(app, window.label());
        return Ok(());
    }
    #[cfg(not(windows))]
    return Err("仅支持 Windows 媒体会话".into());
    #[cfg(windows)]
    {
        let choice = Choice {
            preferred: preferred.unwrap_or_default(),
            list: window.label() == "main" && list.unwrap_or(false),
            progress: progress.unwrap_or(false),
            cover: cover.unwrap_or(false),
        };
        if choice.preferred.len() > 2048 {
            return Err("播放器标识过长".into());
        }
        let state = app.state::<MediaState>();
        let mut guard = state.0.lock().map_err(|e| e.to_string())?;
        if crate::session_power::paused() {
            return Ok(());
        }
        if let Some(watch) = guard.as_mut() {
            watch
                .consumers
                .insert(window.label().into(), choice.clone());
            if !matches!(
                watch.wake.try_send(()),
                Err(mpsc::TrySendError::Disconnected(_))
            ) {
                return Ok(());
            }
        }
        let (wake, rx) = mpsc::sync_channel(1);
        let watch = Watch {
            consumers: HashMap::from([(window.label().into(), choice)]),
            wake: wake.clone(),
            stopped: Arc::new(std::sync::atomic::AtomicBool::new(false)),
        };
        let stopped = watch.stopped.clone();
        let handle = app.clone();
        std::thread::Builder::new()
            .name("orbit-media".into())
            .spawn(move || native::watch(handle, wake, rx, stopped))
            .map_err(|e| e.to_string())?;
        *guard = Some(watch);
        Ok(())
    }
}

#[tauri::command]
pub async fn media_cover(
    window: WebviewWindow,
    source: String,
    title: String,
    artist: String,
) -> Result<Option<String>, String> {
    let preference = window
        .state::<MediaState>()
        .0
        .lock()
        .map_err(|e| e.to_string())?
        .as_ref()
        .and_then(|w| w.consumers.get(window.label()))
        .filter(|c| c.cover)
        .map(|c| c.preferred.clone())
        .ok_or("请先开启专辑封面")?;
    if source.is_empty() || (!preference.is_empty() && preference != source) {
        return Ok(None);
    }
    #[cfg(windows)]
    return tauri::async_runtime::spawn_blocking(move || {
        native::cover(&source, &title, &artist, &preference)
    })
    .await
    .map_err(|error| error.to_string());
    #[cfg(not(windows))]
    Ok(None)
}

#[tauri::command]
pub async fn media_control(
    window: WebviewWindow,
    action: String,
    source: String,
    seek: Option<Seek>,
) -> Result<(), String> {
    let (preferred, wake) = window
        .state::<MediaState>()
        .0
        .lock()
        .map_err(|e| e.to_string())?
        .as_ref()
        .and_then(|w| {
            w.consumers
                .get(window.label())
                .map(|c| (c.preferred.clone(), w.wake.clone()))
        })
        .ok_or("请先开启音乐组件")?;
    if source.is_empty() || (!preferred.is_empty() && source != preferred) {
        return Err("播放器已切换，请重试".into());
    }
    #[cfg(windows)]
    return tauri::async_runtime::spawn_blocking(move || {
        native::control(&action, &source, &preferred, seek)?;
        let _ = wake.try_send(());
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?;
    #[cfg(not(windows))]
    Err("当前系统不支持音乐控制".into())
}

#[cfg(windows)]
mod native {
    use super::*;
    use std::sync::atomic::{AtomicBool, Ordering};
    use windows::{
        Foundation::TypedEventHandler,
        Media::Control::{
            GlobalSystemMediaTransportControlsSession as Session,
            GlobalSystemMediaTransportControlsSessionManager as SessionManager,
            GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
        },
        Win32::System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED},
    };

    struct Apartment;
    impl Apartment {
        fn init() -> windows::core::Result<Self> {
            unsafe {
                RoInitialize(RO_INIT_MULTITHREADED)?;
            }
            Ok(Self)
        }
    }
    impl Drop for Apartment {
        fn drop(&mut self) {
            unsafe { RoUninitialize() };
        }
    }

    struct Subscription {
        session: Session,
        metadata: i64,
        state: i64,
        timeline: Option<i64>,
        progress: bool,
    }
    impl Drop for Subscription {
        fn drop(&mut self) {
            let _ = self.session.RemoveMediaPropertiesChanged(self.metadata);
            let _ = self.session.RemovePlaybackInfoChanged(self.state);
            if let Some(token) = self.timeline {
                let _ = self.session.RemoveTimelinePropertiesChanged(token);
            }
        }
    }

    fn subscribe(
        session: Session,
        wake: &mpsc::SyncSender<()>,
        progress: bool,
    ) -> windows::core::Result<Subscription> {
        let tx = wake.clone();
        let metadata = session.MediaPropertiesChanged(&TypedEventHandler::new(move |_, _| {
            let _ = tx.try_send(());
            Ok(())
        }))?;
        let tx = wake.clone();
        let state = session
            .PlaybackInfoChanged(&TypedEventHandler::new(move |_, _| {
                let _ = tx.try_send(());
                Ok(())
            }))
            .inspect_err(|_| {
                let _ = session.RemoveMediaPropertiesChanged(metadata);
            })?;
        // Some players publish every clock tick. Coalesce those events without
        // delaying play/pause, track changes or our own seek operations.
        let tx = wake.clone();
        let last = Mutex::new(None::<std::time::Instant>);
        let timeline = if progress {
            session
                .TimelinePropertiesChanged(&TypedEventHandler::new(move |_, _| {
                    if let Ok(mut time) = last.try_lock() {
                        if time.is_none_or(|previous| previous.elapsed().as_secs() >= 5) {
                            *time = Some(std::time::Instant::now());
                            let _ = tx.try_send(());
                        }
                    }
                    Ok(())
                }))
                .ok()
        } else {
            None
        };
        Ok(Subscription {
            progress,
            session,
            metadata,
            state,
            timeline,
        })
    }

    fn timeline(session: &Session, rate: f64, seekable: bool) -> Option<Timeline> {
        let info = session.GetTimelineProperties().ok()?;
        // WinRT TimeSpan is measured in 100 ns ticks and DateTime starts in 1601.
        let start = info.StartTime().ok()?.Duration / 10_000;
        let duration = info.EndTime().ok()?.Duration / 10_000 - start;
        if !(1..=604_800_000).contains(&duration) {
            return None;
        }
        let position = info.Position().ok()?.Duration / 10_000 - start;
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .ok()?
            .as_millis() as i64;
        let measured_at = info
            .LastUpdatedTime()
            .ok()
            .map(|time| time.UniversalTime / 10_000 - 11_644_473_600_000)
            .filter(|t| (now - duration..=now).contains(t))
            .unwrap_or(now);
        let seekable = seekable
            && info
                .MinSeekTime()
                .ok()
                .zip(info.MaxSeekTime().ok())
                .is_some_and(|(min, max)| max.Duration > min.Duration);
        Some(Timeline {
            duration,
            position: position.clamp(0, duration),
            measured_at,
            rate,
            seekable,
        })
    }

    fn read(session: &Session, progress: bool) -> windows::core::Result<Track> {
        let state = session.GetPlaybackInfo()?;
        let controls = state.Controls()?;
        let meta = session.TryGetMediaPropertiesAsync()?.get()?;
        let playing = state.PlaybackStatus()? == Status::Playing;
        let rate = if progress && playing {
            state
                .PlaybackRate()
                .and_then(|value| value.Value())
                .ok()
                .filter(|v| v.is_finite() && *v > 0. && *v <= 16.)
                .unwrap_or(1.)
        } else {
            0.
        };
        Ok(Track {
            timeline: if progress {
                timeline(
                    session,
                    rate,
                    controls.IsPlaybackPositionEnabled().unwrap_or(false),
                )
            } else {
                None
            },
            title: meta.Title()?.to_string_lossy(),
            artist: meta.Artist()?.to_string_lossy(),
            source: session.SourceAppUserModelId()?.to_string_lossy(),
            playing,
            previous: controls.IsPreviousEnabled()?,
            next: controls.IsNextEnabled()?,
            toggle: if playing {
                controls.IsPauseEnabled()?
            } else {
                controls.IsPlayEnabled()?
            } || controls.IsPlayPauseToggleEnabled()?,
            error: None,
            ..Default::default()
        })
    }

    // The Windows source ID identifies an application, not individual browser tabs.
    // Prefer the active tab when several sessions belong to the same application.
    fn sessions(manager: &SessionManager, list: bool) -> (String, HashMap<String, Session>) {
        let mut apps = HashMap::new();
        if list {
            if let Ok(all) = manager.GetSessions() {
                for i in 0..all.Size().unwrap_or_default() {
                    let Ok(session) = all.GetAt(i) else {
                        continue;
                    };
                    let Ok(source) = session.SourceAppUserModelId() else {
                        continue;
                    };
                    if !source.is_empty() {
                        apps.entry(source.to_string_lossy()).or_insert(session);
                    }
                }
            }
        }
        let mut current = String::new();
        if let Ok(session) = manager.GetCurrentSession() {
            if let Ok(source) = session.SourceAppUserModelId() {
                current = source.to_string_lossy();
                if !current.is_empty() {
                    apps.insert(current.clone(), session);
                }
            }
        }
        (current, apps)
    }

    pub fn watch(
        app: AppHandle,
        wake: mpsc::SyncSender<()>,
        rx: mpsc::Receiver<()>,
        stopped: Arc<AtomicBool>,
    ) {
        let choices = || {
            let state = app.state::<MediaState>();
            state
                .0
                .lock()
                .ok()
                .and_then(|guard| {
                    guard
                        .as_ref()
                        .filter(|watch| Arc::ptr_eq(&stopped, &watch.stopped))
                        .map(|watch| watch.consumers.clone())
                })
                .unwrap_or_default()
        };
        let run = || -> windows::core::Result<()> {
            let _apartment = Apartment::init()?;
            let manager = SessionManager::RequestAsync()?.get()?;
            let tx = wake.clone();
            let token = manager.CurrentSessionChanged(&TypedEventHandler::new(move |_, _| {
                let _ = tx.try_send(());
                Ok(())
            }))?;
            let tx = wake.clone();
            let collection = manager
                .SessionsChanged(&TypedEventHandler::new(move |_, _| {
                    let _ = tx.try_send(());
                    Ok(())
                }))
                .ok();
            let mut subscriptions: HashMap<String, Subscription> = HashMap::new();
            while !stopped.load(Ordering::Acquire) {
                let consumers = choices();
                if consumers.is_empty() {
                    break;
                }
                let enumerate = consumers
                    .values()
                    .any(|c| c.list || !c.preferred.is_empty());
                let (current, apps) = sessions(&manager, enumerate);
                let mut sources: Vec<_> = apps.keys().cloned().collect();
                sources.sort();
                let mut tracks = HashMap::new();
                let progress_sources: std::collections::HashSet<_> = consumers
                    .values()
                    .filter(|c| c.progress)
                    .map(|c| {
                        if c.preferred.is_empty() {
                            current.clone()
                        } else {
                            c.preferred.clone()
                        }
                    })
                    .collect();
                for (label, choice) in consumers {
                    let source = if choice.preferred.is_empty() {
                        &current
                    } else {
                        &choice.preferred
                    };
                    let mut track = tracks
                        .entry(source.clone())
                        .or_insert_with(|| {
                            let Some(session) = apps.get(source) else {
                                return Track {
                                    error: (!source.is_empty())
                                        .then(|| "固定的播放器暂不可用".into()),
                                    ..Default::default()
                                };
                            };
                            let progress = progress_sources.contains(source);
                            if subscriptions.get(source).map(|s| (&s.session, s.progress))
                                != Some((session, progress))
                            {
                                subscriptions.remove(source);
                                if let Ok(sub) = subscribe(session.clone(), &wake, progress) {
                                    subscriptions.insert(source.clone(), sub);
                                }
                            }
                            read(session, progress).unwrap_or_else(|_| Track {
                                error: Some("暂时无法读取曲目信息".into()),
                                ..Default::default()
                            })
                        })
                        .clone();
                    track.preferred = choice.preferred;
                    track.cover_enabled = choice.cover;
                    if !choice.progress {
                        track.timeline = None;
                    }
                    if choice.list {
                        track.sources = sources.clone();
                    }
                    if !stopped.load(Ordering::Acquire) {
                        let _ = app.emit_to(label.as_str(), "orbit://media", &track);
                    }
                }
                subscriptions
                    .retain(|source, _| apps.contains_key(source) && tracks.contains_key(source));
                // Some players never emit a metadata change when a stream reconnects.
                if let Err(mpsc::RecvTimeoutError::Disconnected) =
                    rx.recv_timeout(std::time::Duration::from_secs(60))
                {
                    break;
                }
            }
            if let Some(token) = collection {
                let _ = manager.RemoveSessionsChanged(token);
            }
            let _ = manager.RemoveCurrentSessionChanged(token);
            Ok(())
        };
        if run().is_err() {
            for (label, choice) in choices() {
                let _ = app.emit_to(
                    label.as_str(),
                    "orbit://media",
                    Track {
                        preferred: choice.preferred,
                        error: Some("系统媒体会话不可用，请检查播放器或系统权限".into()),
                        ..Default::default()
                    },
                );
            }
        }
    }

    pub fn cover(source: &str, title: &str, artist: &str, preferred: &str) -> Option<String> {
        use base64::{engine::general_purpose::STANDARD, Engine};
        use windows::Graphics::Imaging::{
            BitmapAlphaMode, BitmapDecoder, BitmapPixelFormat, BitmapTransform,
            ColorManagementMode, ExifOrientationMode,
        };
        let _apartment = Apartment::init().ok()?;
        let manager = SessionManager::RequestAsync().ok()?.get().ok()?;
        let (current, apps) = sessions(&manager, !preferred.is_empty());
        if preferred.is_empty() && current != source {
            return None;
        }
        let meta = apps
            .get(source)?
            .TryGetMediaPropertiesAsync()
            .ok()?
            .get()
            .ok()?;
        if meta.Title().ok()?.to_string_lossy() != title
            || meta.Artist().ok()?.to_string_lossy() != artist
        {
            return None;
        }
        let stream = meta.Thumbnail().ok()?.OpenReadAsync().ok()?.get().ok()?;
        if !(1..=4 * 1024 * 1024).contains(&stream.Size().ok()?) {
            return None;
        }
        let decoder = BitmapDecoder::CreateAsync(&stream).ok()?.get().ok()?;
        let (w, h) = (decoder.PixelWidth().ok()?, decoder.PixelHeight().ok()?);
        if w == 0 || h == 0 || w.checked_mul(h)? > 4_194_304 || w.max(h) > 4096 {
            return None;
        }
        let edge = w.max(h).max(96);
        let (w, h) = ((w * 96 / edge).max(1), (h * 96 / edge).max(1));
        let transform = BitmapTransform::new().ok()?;
        transform.SetScaledWidth(w).ok()?;
        transform.SetScaledHeight(h).ok()?;
        let pixels = decoder
            .GetPixelDataTransformedAsync(
                BitmapPixelFormat::Rgba8,
                BitmapAlphaMode::Straight,
                &transform,
                ExifOrientationMode::IgnoreExifOrientation,
                ColorManagementMode::DoNotColorManage,
            )
            .ok()?
            .get()
            .ok()?
            .DetachPixelData()
            .ok()?;
        if pixels.len() != (w * h * 4) as usize {
            return None;
        }
        let mut png = Vec::new();
        {
            let mut encoder = png::Encoder::new(&mut png, w, h);
            encoder.set_color(png::ColorType::Rgba);
            encoder.set_depth(png::BitDepth::Eight);
            encoder.set_compression(png::Compression::Fast);
            encoder
                .write_header()
                .ok()?
                .write_image_data(&pixels)
                .ok()?;
        }
        Some(format!("data:image/png;base64,{}", STANDARD.encode(png)))
    }

    pub fn control(
        action: &str,
        source: &str,
        preferred: &str,
        seek: Option<Seek>,
    ) -> Result<(), String> {
        let send = || -> windows::core::Result<bool> {
            let _apartment = Apartment::init()?;
            let manager = SessionManager::RequestAsync()?.get()?;
            let (current, apps) = sessions(&manager, !preferred.is_empty());
            if preferred.is_empty() && current != source {
                return Ok(false);
            }
            let Some(session) = apps.get(source) else {
                return Ok(false);
            };
            let operation = match action {
                "seek" => {
                    let Some(request) = seek else {
                        return Ok(false);
                    };
                    let track = read(session, true)?;
                    let Some(time) = track.timeline else {
                        return Ok(false);
                    };
                    if !time.seekable
                        || request.title != track.title
                        || request.artist != track.artist
                        || request.duration != time.duration
                        || !(0..=time.duration).contains(&request.position)
                    {
                        return Ok(false);
                    }
                    let info = session.GetTimelineProperties()?;
                    let Some(position) = info
                        .StartTime()?
                        .Duration
                        .checked_add(request.position * 10_000)
                    else {
                        return Ok(false);
                    };
                    if position < info.MinSeekTime()?.Duration
                        || position > info.MaxSeekTime()?.Duration
                    {
                        return Ok(false);
                    }
                    session.TryChangePlaybackPositionAsync(position)?
                }
                "previous" => session.TrySkipPreviousAsync()?,
                "next" => session.TrySkipNextAsync()?,
                "play" if session.GetPlaybackInfo()?.Controls()?.IsPlayEnabled()? => {
                    session.TryPlayAsync()?
                }
                "pause" if session.GetPlaybackInfo()?.Controls()?.IsPauseEnabled()? => {
                    session.TryPauseAsync()?
                }
                "play" | "pause" => session.TryTogglePlayPauseAsync()?,
                _ => return Ok(false),
            };
            operation.get()
        };
        if send().unwrap_or(false) {
            Ok(())
        } else {
            Err("当前播放器未接受操作".into())
        }
    }
}
