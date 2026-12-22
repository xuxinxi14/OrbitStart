use std::collections::HashSet;
use std::sync::{
    atomic::{AtomicBool, AtomicU32, Ordering},
    Arc, Mutex,
};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

#[derive(Default)]
struct State {
    allowed: bool,
    consumers: Arc<HashSet<String>>,
    interval_ms: Arc<AtomicU32>,
    worker: Option<Arc<AtomicBool>>,
}

impl State {
    fn stop(&mut self) {
        if let Some(stopped) = self.worker.take() {
            stopped.store(true, Ordering::Release);
        }
    }
}

#[derive(Default)]
pub struct SpectrumState(Mutex<State>);

pub fn suspend(app: &AppHandle) {
    let state = app.state::<SpectrumState>();
    if let Ok(mut active) = state.0.lock() {
        active.stop();
        active.consumers = Arc::default();
    };
}

pub fn detach(app: &AppHandle, label: &str) {
    let state = app.state::<SpectrumState>();
    let Ok(mut state) = state.0.lock() else {
        return;
    };
    Arc::make_mut(&mut state.consumers).remove(label);
    if state.consumers.is_empty() {
        state.stop();
    }
}

pub fn revoke(app: &AppHandle) {
    let state = app.state::<SpectrumState>();
    let Ok(mut state) = state.0.lock() else {
        return;
    };
    state.allowed = false;
    Arc::make_mut(&mut state.consumers).clear();
    state.stop();
    drop(state);
    let _ = app.emit("orbit://spectrum-permission", false);
}

#[tauri::command]
pub fn spectrum_allowed(state: tauri::State<'_, SpectrumState>) -> bool {
    state.0.lock().map(|s| s.allowed).unwrap_or(false)
}

#[tauri::command]
pub fn spectrum_permission(window: WebviewWindow, enabled: bool) -> Result<(), String> {
    if window.label() != "main" {
        return Err("请从主窗口控制频谱权限".into());
    }
    let app = window.app_handle();
    if !enabled {
        revoke(app);
        return Ok(());
    }
    if !cfg!(windows) || super::cached_settings(app)?.safe_mode {
        return Err("仅在 Windows 非安全模式下支持音频频谱".into());
    }
    app.state::<SpectrumState>()
        .0
        .lock()
        .map_err(|e| e.to_string())?
        .allowed = true;
    let _ = app.emit("orbit://spectrum-permission", true);
    Ok(())
}

#[tauri::command]
pub fn spectrum_session(
    window: WebviewWindow,
    enabled: bool,
    fps: Option<u32>,
) -> Result<bool, String> {
    if window.label() != "main" && !super::displays::is_layer(window.label()) {
        return Err("当前窗口不支持音频频谱".into());
    }
    let app = window.app_handle();
    if !enabled {
        detach(app, window.label());
        return Ok(false);
    }
    let state = app.state::<SpectrumState>();
    let mut state = state.0.lock().map_err(|e| e.to_string())?;
    if !state.allowed || crate::session_power::paused() {
        return Ok(false);
    }
    let interval = match fps {
        Some(12) => 84,
        Some(60) => 17,
        _ => 42,
    };
    state.interval_ms.store(interval, Ordering::Relaxed);
    #[cfg(windows)]
    if state.worker.is_none() {
        let flag = Arc::new(AtomicBool::new(false));
        let interval = state.interval_ms.clone();
        let stopped = flag.clone();
        let handle = app.clone();
        std::thread::Builder::new()
            .name("orbit-spectrum".into())
            .spawn(move || {
                let publish = |bins: &[u8]| {
                    let state = handle.state::<SpectrumState>();
                    let Ok(s) = state.0.lock() else { return };
                    if stopped.load(Ordering::Acquire) {
                        return;
                    }
                    let targets = s.consumers.clone();
                    drop(s);
                    for target in targets.iter() {
                        let _ = handle.emit_to(target.as_str(), "orbit://spectrum", bins);
                    }
                };
                native::watch(&stopped, &interval, publish);
            })
            .map_err(|e| e.to_string())?;
        state.worker = Some(flag);
    }
    Arc::make_mut(&mut state.consumers).insert(window.label().into());
    Ok(true)
}

#[cfg(windows)]
mod native {
    use super::*;
    use std::time::{Duration, Instant};
    use windows::core::GUID;
    use windows::Win32::Media::Audio::*;
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_ALL,
        COINIT_MULTITHREADED,
    };

    const N: usize = 2048;
    const BANDS: usize = 48;
    struct Analyzer {
        samples: [f32; N],
        window: [f32; N],
        head: usize,
        rate: f32,
        levels: [u8; BANDS],
    }

    impl Analyzer {
        fn new(rate: u32) -> Self {
            Self {
                samples: [0.; N],
                head: 0,
                rate: rate as f32,
                levels: [0; BANDS],
                window: std::array::from_fn(|i| {
                    0.5 - 0.5 * (std::f32::consts::TAU * i as f32 / N as f32).cos()
                }),
            }
        }
        fn push(&mut self, value: f32) {
            self.samples[self.head] = value;
            self.head = (self.head + 1) % N;
        }
        fn analyze(&mut self) {
            // Fixed-size radix-2 FFT. Only send logarithmic band levels across IPC.
            let mut re = [0.0; N];
            let mut im = [0.0; N];
            for i in 0..N {
                let reverse = i.reverse_bits() >> (usize::BITS - N.trailing_zeros());
                re[reverse] = self.samples[(self.head + i) % N] * self.window[i];
            }
            let mut len = 2;
            while len <= N {
                let (s, c) = (-std::f32::consts::TAU / len as f32).sin_cos();
                let (mut wr, mut wi) = (1., 0.);
                for k in 0..len / 2 {
                    for a in (k..N).step_by(len) {
                        let b = a + len / 2;
                        let (x, y) = (wr * re[b] - wi * im[b], wi * re[b] + wr * im[b]);
                        re[b] = re[a] - x;
                        im[b] = im[a] - y;
                        re[a] += x;
                        im[a] += y;
                    }
                    (wr, wi) = (wr * c - wi * s, wr * s + wi * c);
                }
                len *= 2;
            }
            let end = (16000. * N as f32 / self.rate).min(N as f32 / 2.);
            let mut lo = 1;
            for (i, level) in self.levels.iter_mut().enumerate() {
                let hi = (end.powf((i + 1) as f32 / BANDS as f32).round() as usize)
                    .max(lo + 1)
                    .min(N / 2);
                let power = (lo..hi)
                    .map(|b| re[b] * re[b] + im[b] * im[b])
                    .fold(0., f32::max);
                let db = 10. * (power / ((N / 4) as f32).powi(2)).max(1e-10).log10();
                *level = level
                    .saturating_sub(15)
                    .max(((db + 72.) * 100. / 72.).clamp(0., 100.) as u8);
                lo = hi;
            }
        }
    }

    struct Mix(*mut WAVEFORMATEX);
    impl Drop for Mix {
        fn drop(&mut self) {
            unsafe { CoTaskMemFree(Some(self.0.cast())) }
        }
    }

    fn device_id(device: &IMMDevice) -> Option<String> {
        unsafe {
            let id = device.GetId().ok()?;
            let value = id.to_string().ok();
            CoTaskMemFree(Some(id.0.cast()));
            value
        }
    }

    fn stream(stopped: &AtomicBool, interval: &AtomicU32, publish: &impl Fn(&[u8])) -> Option<()> {
        unsafe {
            let devices: IMMDeviceEnumerator =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).ok()?;
            let device = devices.GetDefaultAudioEndpoint(eRender, eMultimedia).ok()?;
            let device_name = device_id(&device)?;
            let client: IAudioClient = device.Activate(CLSCTX_ALL, None).ok()?;
            let mix = Mix(client.GetMixFormat().ok()?);
            let fmt = *mix.0.as_ref()?;
            let tag = match fmt.wFormatTag {
                0xfffe if fmt.cbSize >= 22 => {
                    let kind = (*mix.0.cast::<WAVEFORMATEXTENSIBLE>()).SubFormat;
                    if kind == GUID::from_u128(0x00000003_0000_0010_8000_00aa00389b71) {
                        3
                    } else if kind == GUID::from_u128(0x00000001_0000_0010_8000_00aa00389b71) {
                        1
                    } else {
                        return None;
                    }
                }
                tag => tag,
            };
            let bits = fmt.wBitsPerSample;
            let stride = fmt.nBlockAlign as usize;
            let width = bits as usize / 8;
            if !matches!((tag, bits), (3, 32) | (1, 16 | 24 | 32))
                || fmt.nChannels == 0
                || stride != width * fmt.nChannels as usize
                || fmt.nSamplesPerSec == 0
            {
                return None;
            }
            client
                .Initialize(
                    AUDCLNT_SHAREMODE_SHARED,
                    AUDCLNT_STREAMFLAGS_LOOPBACK,
                    2_000_000,
                    0,
                    mix.0,
                    None,
                )
                .ok()?;
            let reader: IAudioCaptureClient = client.GetService().ok()?;
            let mut analyzer = Analyzer::new(fmt.nSamplesPerSec);
            let mut check = Instant::now();
            let mut constrained = crate::desktop_layer::power_state().1;
            let mut idle = false;
            client.Start().ok()?;
            let result = (|| {
                while !stopped.load(Ordering::Acquire) {
                    let frame_ms = if idle {
                        100
                    } else if constrained {
                        84
                    } else {
                        interval.load(Ordering::Relaxed)
                    };
                    std::thread::sleep(Duration::from_millis(frame_ms.into()));
                    if stopped.load(Ordering::Acquire) {
                        break;
                    }
                    if check.elapsed().as_secs() >= 2 {
                        check = Instant::now();
                        constrained = crate::desktop_layer::power_state().1;
                        let now = devices.GetDefaultAudioEndpoint(eRender, eMultimedia).ok()?;
                        if device_id(&now)? != device_name {
                            break;
                        }
                    }
                    let mut active = false;
                    while reader.GetNextPacketSize().ok()? > 0 && !stopped.load(Ordering::Acquire) {
                        let (mut ptr, mut frames, mut flags) = (std::ptr::null_mut(), 0, 0);
                        reader
                            .GetBuffer(&mut ptr, &mut frames, &mut flags, None, None)
                            .ok()?;
                        if frames == 0 {
                            break;
                        }
                        if !ptr.is_null() && flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 == 0 {
                            // The packet is borrowed only until ReleaseBuffer. Keep the most recent mono window.
                            let bytes = std::slice::from_raw_parts(ptr, frames as usize * stride);
                            for frame in bytes.chunks_exact(stride) {
                                let mut sum = 0.;
                                for sample in frame.chunks_exact(width) {
                                    sum += match (tag, bits) {
                                        (3, 32) => f32::from_le_bytes(sample.try_into().unwrap()),
                                        (1, 16) => {
                                            i16::from_le_bytes(sample.try_into().unwrap()) as f32
                                                / 32768.
                                        }
                                        (1, 24) => {
                                            i32::from_le_bytes([0, sample[0], sample[1], sample[2]])
                                                as f32
                                                / 2147483648.
                                        }
                                        _ => {
                                            i32::from_le_bytes(sample.try_into().unwrap()) as f32
                                                / 2147483648.
                                        }
                                    };
                                }
                                let v = sum / fmt.nChannels as f32;
                                active |= v.abs() > 0.00001;
                                analyzer.push(v);
                            }
                        } else {
                            for _ in 0..frames.min(N as u32) {
                                analyzer.push(0.);
                            }
                        }
                        reader.ReleaseBuffer(frames).ok()?;
                    }
                    if active {
                        analyzer.analyze();
                        publish(&analyzer.levels);
                    } else if !idle {
                        analyzer.samples.fill(0.);
                        analyzer.levels.fill(0);
                        publish(&analyzer.levels);
                    }
                    idle = !active;
                }
                Some(())
            })();
            let _ = client.Stop();
            result
        }
    }

    pub fn watch(stopped: &AtomicBool, interval: &AtomicU32, publish: impl Fn(&[u8])) {
        if unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.is_err() {
            publish(&[]);
            return;
        }
        while !stopped.load(Ordering::Acquire) {
            if stream(stopped, interval, &publish).is_none() {
                publish(&[]);
                for _ in 0..50 {
                    if stopped.load(Ordering::Acquire) {
                        break;
                    }
                    std::thread::sleep(Duration::from_millis(100));
                }
            }
        }
        unsafe { CoUninitialize() };
    }
}
