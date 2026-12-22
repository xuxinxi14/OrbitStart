import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { Cpu, Gauge, GripHorizontal, Lock, MemoryStick, Settings, Unlock } from "lucide-react";
import {
  DEFAULT_MONITOR_SETTINGS,
  opacityToRatio,
  type DesktopMonitorSettings,
  type SystemMonitorSample,
} from "./types";

interface DesktopSystemMonitorProps {
  settings: DesktopMonitorSettings;
  onUpdateMonitor: (patch: Partial<DesktopMonitorSettings> & { resetPosition?: boolean }) => void;
}

function loadLevelClass(pct: number | null): "low" | "mid" | "high" | "na" {
  if (pct == null || Number.isNaN(pct)) return "na";
  if (pct >= 85) return "high";
  if (pct >= 65) return "mid";
  return "low";
}

function clampPos(x: number, y: number, w: number, h: number): { x: number; y: number } {
  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 720;
  return {
    x: Math.round(Math.max(10, Math.min(Math.max(10, vw - w - 10), x))),
    y: Math.round(Math.max(10, Math.min(Math.max(10, vh - h - 10), y))),
  };
}

export function DesktopSystemMonitor({
  settings: rawSettings,
  onUpdateMonitor,
}: DesktopSystemMonitorProps) {
  const settings = useMemo(
    () => ({ ...DEFAULT_MONITOR_SETTINGS, ...rawSettings }),
    [rawSettings]
  );

  const visibleCount =
    (settings.showCpu ? 1 : 0) +
    (settings.showMemory ? 1 : 0) +
    (settings.showGpu ? 1 : 0);

  const active = settings.enabled && visibleCount > 0;
  const [sample, setSample] = useState<SystemMonitorSample | null>(null);
  const [dragPos, setDragPos] = useState<{ x: number; y: number } | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let inFlight = false;

    const poll = () => {
      if (cancelled || inFlight || document.hidden) return;
      inFlight = true;
      void invoke<SystemMonitorSample>("d0_system_monitor_sample")
        .then(res => {
          if (!cancelled) setSample(res);
        })
        .catch(() => {})
        .finally(() => {
          inFlight = false;
        });
    };

    poll();
    const timer = window.setInterval(poll, Math.max(500, Math.min(5000, settings.refreshMs)));
    const onVis = () => {
      if (!document.hidden) poll();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [active, settings.refreshMs]);

  const computePos = useCallback((): { x: number; y: number } => {
    const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
    const vh = typeof window !== "undefined" ? window.innerHeight : 720;
    const estW =
      settings.layout === "row"
        ? Math.max(150, visibleCount * Math.round(settings.fontSizePx * 7.6))
        : settings.layout === "compact"
        ? Math.max(120, visibleCount * Math.round(settings.fontSizePx * 5.8))
        : Math.max(185, Math.round(settings.fontSizePx * 15));
    const estH =
      settings.layout === "card"
        ? Math.max(72, visibleCount * Math.round(settings.fontSizePx * 2.55) + 26)
        : Math.max(40, Math.round(settings.fontSizePx * 2.6) + 16);
    const baseX = settings.x ?? Math.max(20, vw - estW - 28);
    const baseY = settings.y ?? Math.max(20, vh - estH - 88);
    return clampPos(baseX, baseY, estW, estH);
  }, [settings.fontSizePx, settings.layout, settings.x, settings.y, visibleCount]);

  useEffect(() => {
    if (!active) return;
    const onResize = () => setDragPos(null);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [active]);

  if (!active) return null;

  const pos = dragPos ?? computePos();

  function handlePointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (settings.locked || e.button !== 0) return;
    if ((e.target as Element).closest("button")) return;
    e.stopPropagation();
    const startPos = computePos();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: startPos.x,
      originY: startPos.y,
      moved: false,
    };
  }

  function handlePointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    d.moved = true;
    const rect = rootRef.current?.getBoundingClientRect();
    setDragPos(
      clampPos(d.originX + dx, d.originY + dy, rect?.width ?? 220, rect?.height ?? 80)
    );
  }

  function handlePointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    dragRef.current = null;
    if (d.moved) {
      const rect = rootRef.current?.getBoundingClientRect();
      const finalPos = clampPos(
        d.originX + (e.clientX - d.startX),
        d.originY + (e.clientY - d.startY),
        rect?.width ?? 220,
        rect?.height ?? 80
      );
      setDragPos(null);
      onUpdateMonitor({ x: finalPos.x, y: finalPos.y });
    }
  }

  const metrics: Array<{
    key: "cpu" | "memory" | "gpu";
    label: string;
    value: number | null;
    detail?: string;
    icon: "cpu" | "mem" | "gpu";
  }> = [];

  if (settings.showCpu) {
    metrics.push({
      key: "cpu",
      label: "CPU",
      value: sample ? sample.cpuPercent : null,
      icon: "cpu",
    });
  }
  if (settings.showMemory) {
    metrics.push({
      key: "memory",
      label: "内存",
      value: sample ? sample.memoryPercent : null,
      detail:
        settings.showMemoryDetail && sample
          ? `${sample.memoryUsedGb.toFixed(1)}/${sample.memoryTotalGb.toFixed(0)}G`
          : undefined,
      icon: "mem",
    });
  }
  if (settings.showGpu) {
    metrics.push({
      key: "gpu",
      label: "GPU",
      value: sample ? sample.gpuPercent : null,
      detail:
        settings.showMemoryDetail && sample?.gpuMemoryUsedGb != null
          ? `${sample.gpuMemoryUsedGb.toFixed(1)}G`
          : undefined,
      icon: "gpu",
    });
  }

  const bgAlpha = opacityToRatio(settings.opacity, DEFAULT_MONITOR_SETTINGS.opacity);
  const txtAlpha = Math.max(
    0.35,
    opacityToRatio(settings.textOpacity, DEFAULT_MONITOR_SETTINGS.textOpacity)
  );
  const iconSize = Math.max(12, Math.min(26, Math.round(settings.fontSizePx * 0.95)));

  const rootStyle = {
    left: pos.x,
    top: pos.y,
    "--sysmon-bg-alpha": bgAlpha.toFixed(3),
    "--sysmon-blur": `${Math.round(bgAlpha * 18)}px`,
    "--sysmon-border-alpha": (bgAlpha > 0.04 ? Math.min(0.24, bgAlpha * 0.28 + 0.04) : 0).toFixed(3),
    "--sysmon-text-alpha": txtAlpha.toFixed(3),
    "--sysmon-fs": `${settings.fontSizePx}px`,
  } as CSSProperties;

  const isFrameless = bgAlpha <= 0.06;

  return (
    <section
      ref={rootRef}
      className={
        `d0-sysmon-widget layout-${settings.layout}` +
        (isFrameless ? " is-frameless" : "") +
        (settings.locked ? " is-locked" : "")
      }
      style={rootStyle}
      aria-label="系统性能监测"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onContextMenu={e => e.stopPropagation()}
    >
      <div className="d0-sysmon-toolbar" onPointerDown={e => e.stopPropagation()}>
        {!settings.locked && <GripHorizontal size={12} className="d0-sysmon-grip" />}
        <button
          type="button"
          className={"d0-sysmon-tool-btn" + (settings.locked ? " active" : "")}
          title={settings.locked ? "解锁拖动" : "锁定位置"}
          onClick={() => onUpdateMonitor({ locked: !settings.locked })}
        >
          {settings.locked ? <Lock size={11} /> : <Unlock size={11} />}
        </button>
        <button
          type="button"
          className="d0-sysmon-tool-btn"
          title="系统监测设置"
          onClick={() => void invoke("d0_show_control_window", { tab: "monitor" })}
        >
          <Settings size={11} />
        </button>
      </div>

      <div className="d0-sysmon-metrics">
        {metrics.map(m => {
          const level = loadLevelClass(m.value);
          const pctText = m.value != null ? `${Math.round(m.value)}%` : "--%";
          const widthPct = m.value != null ? Math.max(2, Math.min(100, m.value)) : 0;

          return (
            <div key={m.key} className={`d0-sysmon-item level-${level}`}>
              <div className="d0-sysmon-line">
                <span className="d0-sysmon-label">
                  {m.icon === "cpu" && <Cpu size={iconSize} />}
                  {m.icon === "mem" && <MemoryStick size={iconSize} />}
                  {m.icon === "gpu" && <Gauge size={iconSize} />}
                  <span>{m.label}</span>
                </span>
                <span className="d0-sysmon-values">
                  {m.detail && <small className="d0-sysmon-detail">{m.detail}</small>}
                  <strong className="d0-sysmon-pct">{pctText}</strong>
                </span>
              </div>
              {settings.showBars && settings.layout !== "compact" && (
                <div className="d0-sysmon-bar">
                  <div className="d0-sysmon-bar-fill" style={{ width: `${widthPct}%` }} />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
