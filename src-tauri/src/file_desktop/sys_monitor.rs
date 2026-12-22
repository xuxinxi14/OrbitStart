use serde::Serialize;
use std::sync::{Mutex, OnceLock};

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemMonitorSample {
    pub cpu_percent: f32,
    pub memory_percent: f32,
    pub memory_used_gb: f64,
    pub memory_total_gb: f64,
    pub gpu_percent: Option<f32>,
    pub gpu_memory_used_gb: Option<f64>,
}

#[cfg(windows)]
mod win_impl {
    use super::SystemMonitorSample;
    use std::collections::HashMap;
    use std::time::{Duration, Instant};
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::FILETIME;
    use windows::Win32::System::Performance::{
        PdhAddEnglishCounterW, PdhCloseQuery, PdhCollectQueryData, PdhGetFormattedCounterArrayW,
        PdhOpenQueryW, PDH_CSTATUS_NEW_DATA, PDH_CSTATUS_VALID_DATA, PDH_FMT_COUNTERVALUE_ITEM_W,
        PDH_FMT_DOUBLE, PDH_HCOUNTER, PDH_HQUERY, PDH_MORE_DATA,
    };
    use windows::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
    use windows::Win32::System::Threading::GetSystemTimes;

    fn wide_null(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    fn filetime_to_u64(t: FILETIME) -> u64 {
        ((t.dwHighDateTime as u64) << 32) | (t.dwLowDateTime as u64)
    }

    /// Extract the engine identity key from a Windows GPU Engine instance name such as
    /// `pid_1234_luid_0x00000000_0x00010539_phys_0_eng_0_engtype_3D` ->
    /// `luid_0x00000000_0x00010539_phys_0_eng_0_engtype_3D`.
    /// Summing utilization across PIDs per engine and taking the max across engines
    /// matches Windows Task Manager's overall GPU percentage.
    fn gpu_engine_key(instance_name: &str) -> String {
        if let Some(pos) = instance_name.find("_luid_") {
            instance_name[pos + 1..].to_string()
        } else {
            instance_name.to_string()
        }
    }

    struct PdhGpuTracker {
        query: PDH_HQUERY,
        gpu_util_counter: Option<PDH_HCOUNTER>,
        gpu_mem_counter: Option<PDH_HCOUNTER>,
        warmed_up: bool,
        created_at: Instant,
    }

    // PDH query handles are accessed strictly under the engine Mutex.
    unsafe impl Send for PdhGpuTracker {}

    impl Drop for PdhGpuTracker {
        fn drop(&mut self) {
            if !self.query.0.is_null() {
                unsafe {
                    let _ = PdhCloseQuery(self.query);
                }
            }
        }
    }

    impl PdhGpuTracker {
        fn open() -> Option<Self> {
            unsafe {
                let mut query = PDH_HQUERY::default();
                if PdhOpenQueryW(PCWSTR::null(), 0, &mut query) != 0 {
                    return None;
                }

                let mut util_counter = PDH_HCOUNTER::default();
                let util_path = wide_null(r"\GPU Engine(*)\Utilization Percentage");
                let util_ok =
                    PdhAddEnglishCounterW(query, PCWSTR(util_path.as_ptr()), 0, &mut util_counter)
                        == 0;

                let mut mem_counter = PDH_HCOUNTER::default();
                let mem_path = wide_null(r"\GPU Adapter Memory(*)\Dedicated Usage");
                let mem_ok =
                    PdhAddEnglishCounterW(query, PCWSTR(mem_path.as_ptr()), 0, &mut mem_counter)
                        == 0;

                if !util_ok && !mem_ok {
                    let _ = PdhCloseQuery(query);
                    return None;
                }

                // Baseline sample so the next tick yields valid rate values.
                let _ = PdhCollectQueryData(query);

                Some(Self {
                    query,
                    gpu_util_counter: util_ok.then_some(util_counter),
                    gpu_mem_counter: mem_ok.then_some(mem_counter),
                    warmed_up: false,
                    created_at: Instant::now(),
                })
            }
        }

        fn read_counter_array(counter: PDH_HCOUNTER) -> Option<Vec<(String, f64)>> {
            unsafe {
                let mut buf_size: u32 = 0;
                let mut item_count: u32 = 0;
                let status = PdhGetFormattedCounterArrayW(
                    counter,
                    PDH_FMT_DOUBLE,
                    &mut buf_size,
                    &mut item_count,
                    None,
                );
                if status != PDH_MORE_DATA || buf_size == 0 || item_count == 0 {
                    return None;
                }

                // Allocate an aligned Vec<u64> backing buffer for PDH_FMT_COUNTERVALUE_ITEM_W array.
                let u64_len = (buf_size as usize).div_ceil(std::mem::size_of::<u64>());
                let mut backing = vec![0u64; u64_len];
                let ptr = backing.as_mut_ptr() as *mut PDH_FMT_COUNTERVALUE_ITEM_W;
                let status2 = PdhGetFormattedCounterArrayW(
                    counter,
                    PDH_FMT_DOUBLE,
                    &mut buf_size,
                    &mut item_count,
                    Some(ptr),
                );
                if status2 != 0 {
                    return None;
                }

                let slice = std::slice::from_raw_parts(ptr, item_count as usize);
                let mut out = Vec::with_capacity(slice.len());
                for item in slice {
                    let cstatus = item.FmtValue.CStatus;
                    if cstatus != PDH_CSTATUS_VALID_DATA && cstatus != PDH_CSTATUS_NEW_DATA {
                        continue;
                    }
                    let val = item.FmtValue.Anonymous.doubleValue;
                    if !val.is_finite() || val < 0.0 {
                        continue;
                    }
                    let name = if item.szName.is_null() {
                        String::new()
                    } else {
                        item.szName.to_string().unwrap_or_default()
                    };
                    out.push((name, val));
                }
                Some(out)
            }
        }

        fn collect(&mut self) -> (Option<f32>, Option<f64>) {
            let ok = unsafe { PdhCollectQueryData(self.query) == 0 };
            if !ok {
                return (None, None);
            }
            self.warmed_up = true;

            let gpu_pct = self.gpu_util_counter.and_then(|counter| {
                let rows = Self::read_counter_array(counter)?;
                let mut per_engine: HashMap<String, f64> = HashMap::new();
                for (name, val) in rows {
                    let key = gpu_engine_key(&name);
                    *per_engine.entry(key).or_insert(0.0) += val;
                }
                if per_engine.is_empty() {
                    return Some(0.0);
                }
                let max_pct = per_engine
                    .into_values()
                    .fold(0.0_f64, |acc, v| acc.max(v))
                    .clamp(0.0, 100.0);
                Some((max_pct * 10.0).round() as f32 / 10.0)
            });

            let gpu_mem_gb = self.gpu_mem_counter.and_then(|counter| {
                let rows = Self::read_counter_array(counter)?;
                let total_bytes: f64 = rows.into_iter().map(|(_, v)| v).sum();
                if total_bytes <= 0.0 {
                    return None;
                }
                let gb = total_bytes / (1024.0 * 1024.0 * 1024.0);
                Some((gb * 100.0).round() / 100.0)
            });

            (gpu_pct, gpu_mem_gb)
        }
    }

    pub struct MonitorEngine {
        prev_cpu: Option<(u64, u64)>,
        last_cpu_pct: f32,
        pdh: Option<PdhGpuTracker>,
        pdh_init_attempted: bool,
        last_gpu_pct: Option<f32>,
        last_gpu_mem_gb: Option<f64>,
    }

    impl MonitorEngine {
        pub fn new() -> Self {
            Self {
                prev_cpu: None,
                last_cpu_pct: 0.0,
                pdh: None,
                pdh_init_attempted: false,
                last_gpu_pct: None,
                last_gpu_mem_gb: None,
            }
        }

        pub fn sample(&mut self) -> Result<SystemMonitorSample, String> {
            // 1. CPU via GetSystemTimes delta
            let (mut idle_ft, mut kernel_ft, mut user_ft) = Default::default();
            unsafe {
                GetSystemTimes(Some(&mut idle_ft), Some(&mut kernel_ft), Some(&mut user_ft))
                    .map_err(|e| format!("读取 CPU 使用率失败: {e}"))?;
            }
            let idle = filetime_to_u64(idle_ft);
            let total = filetime_to_u64(kernel_ft).saturating_add(filetime_to_u64(user_ft));
            if let Some((prev_idle, prev_total)) = self.prev_cpu {
                let dt = total.saturating_sub(prev_total);
                let di = idle.saturating_sub(prev_idle);
                if dt > 0 {
                    let busy = dt.saturating_sub(di) as f64;
                    let pct = ((busy / dt as f64) * 100.0).clamp(0.0, 100.0);
                    self.last_cpu_pct = (pct * 10.0).round() as f32 / 10.0;
                }
            }
            self.prev_cpu = Some((idle, total));

            // 2. Memory via GlobalMemoryStatusEx
            let mut mem = MEMORYSTATUSEX {
                dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32,
                ..Default::default()
            };
            unsafe {
                GlobalMemoryStatusEx(&mut mem).map_err(|e| format!("读取内存使用率失败: {e}"))?;
            }
            let total_bytes = mem.ullTotalPhys as f64;
            let avail_bytes = mem.ullAvailPhys as f64;
            let used_bytes = (total_bytes - avail_bytes).max(0.0);
            let gb_div = 1024.0 * 1024.0 * 1024.0;
            let memory_total_gb = ((total_bytes / gb_div) * 10.0).round() / 10.0;
            let memory_used_gb = ((used_bytes / gb_div) * 10.0).round() / 10.0;
            let memory_percent = if total_bytes > 0.0 {
                let pct = ((used_bytes / total_bytes) * 100.0).clamp(0.0, 100.0);
                (pct * 10.0).round() as f32 / 10.0
            } else {
                mem.dwMemoryLoad as f32
            };

            // 3. GPU via Windows PDH English Performance Counters
            // Rebuild wildcard query periodically (every 15s) to pick up newly launched GPU processes.
            let need_refresh_pdh = self
                .pdh
                .as_ref()
                .is_some_and(|p| p.created_at.elapsed() >= Duration::from_secs(15));

            if need_refresh_pdh {
                if let Some(ref mut tracker) = self.pdh {
                    let (g_pct, g_mem) = tracker.collect();
                    if g_pct.is_some() {
                        self.last_gpu_pct = g_pct;
                    }
                    if g_mem.is_some() {
                        self.last_gpu_mem_gb = g_mem;
                    }
                }
                // Replace with fresh wildcard query (already collected baseline in open()).
                self.pdh = PdhGpuTracker::open();
            } else {
                if self.pdh.is_none() && !self.pdh_init_attempted {
                    self.pdh_init_attempted = true;
                    self.pdh = PdhGpuTracker::open();
                } else if let Some(ref mut tracker) = self.pdh {
                    let (g_pct, g_mem) = tracker.collect();
                    if g_pct.is_some() {
                        self.last_gpu_pct = g_pct;
                    }
                    if g_mem.is_some() {
                        self.last_gpu_mem_gb = g_mem;
                    }
                }
            }

            Ok(SystemMonitorSample {
                cpu_percent: self.last_cpu_pct,
                memory_percent,
                memory_used_gb,
                memory_total_gb,
                gpu_percent: self.last_gpu_pct,
                gpu_memory_used_gb: self.last_gpu_mem_gb,
            })
        }
    }
}

#[cfg(windows)]
static MONITOR_ENGINE: OnceLock<Mutex<win_impl::MonitorEngine>> = OnceLock::new();

pub fn collect_sample() -> Result<SystemMonitorSample, String> {
    #[cfg(windows)]
    {
        let engine = MONITOR_ENGINE.get_or_init(|| Mutex::new(win_impl::MonitorEngine::new()));
        let mut guard = engine.lock().map_err(|e| e.to_string())?;
        guard.sample()
    }
    #[cfg(not(windows))]
    {
        Err("系统性能监测仅支持 Windows".into())
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    #[test]
    fn collects_valid_cpu_and_memory_and_does_not_panic_on_gpu() {
        let first = collect_sample().expect("first sample");
        std::thread::sleep(std::time::Duration::from_millis(120));
        let second = collect_sample().expect("second sample");
        assert!((0.0..=100.0).contains(&second.cpu_percent));
        assert!((0.0..=100.0).contains(&second.memory_percent));
        assert!(second.memory_total_gb > 0.0);
        assert!(first.memory_total_gb > 0.0);
        if let Some(gpu) = second.gpu_percent {
            assert!((0.0..=100.0).contains(&gpu));
        }
    }
}
