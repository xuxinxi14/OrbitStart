import { useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import type { Layout } from "./layout";
import { profiles, readProfile, watchProfile } from "./performance";

export function AudioPermission({ visible, report }: { visible: boolean; report: (e: unknown) => void }) {
  const [allowed, setAllowed] = useState(false);
  useEffect(() => {
    let disposed = false;
    const off = listen<boolean>("orbit://spectrum-permission", e => setAllowed(e.payload));
    void off.then(() => invoke<boolean>("spectrum_allowed")).then(value => {
      if (!disposed) setAllowed(value);
    }).catch(report);
    return () => { disposed = true; void off.then(stop => stop()).catch(console.error); };
  }, []);
  if (!visible && !allowed) return null;
  return <div className="scene-permission">
    <span>{allowed ? "已允许本次运行时使用系统音频，关闭频谱后停止分析。" :
      "频谱会分析所有应用和通知的播放声音。仅在本机处理，不保存音频，不使用麦克风。"}</span>
    <button onClick={() => void invoke("spectrum_permission", { enabled: !allowed }).catch(report)}>
      {allowed ? "撤销授权" : "允许本次使用"}
    </button>
  </div>;
}

function draw(canvas: HTMLCanvasElement, data: number[], style: Layout["spectrumStyle"], color = "#ffffff") {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);
  if (!data.some(value => value > 0)) return;
  const step = width / data.length;
  if (style === "line") {
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    const dx = width / Math.max(1, data.length - 1);
    const y = (v: number) => height - 3 - v * (height - 6) / 100;
    ctx.moveTo(0, y(data[0]));
    for (let i = 1; i < data.length; i++) {
      ctx.quadraticCurveTo((i - 1) * dx, y(data[i - 1]), (i - .5) * dx, y((data[i - 1] + data[i]) / 2));
    }
    ctx.lineTo(width, y(data[data.length - 1]));
    ctx.stroke();
    return;
  }
  if (style === "mirror") {
    // Interpolate the 48 native bands into fine strokes without polling faster.
    const count = data.length * 3;
    const baseline = Math.round(height * .64);
    ctx.fillStyle = color;
    for (let i = 0; i < count; i++) {
      const index = Math.floor(i / 3);
      const a = data[index], b = data[index + 1] ?? a;
      const h = Math.max(2, Math.round((a + (b - a) * (i % 3) / 3) * baseline / 100));
      const x = Math.round(i * width / count);
      const w = Math.max(1, Math.round(width / count) - 2);
      ctx.fillRect(x, baseline - h, w, h);
      ctx.globalAlpha = .32;
      ctx.fillRect(x, baseline + 2, w, h / 2);
      ctx.globalAlpha = 1;
    }
    return;
  }
  const gradient = ctx.createLinearGradient(0, 0, width, 0);
  gradient.addColorStop(0, "#f78ace");
  gradient.addColorStop(.33, "#9487ff");
  gradient.addColorStop(.65, "#53eacd");
  gradient.addColorStop(1, "#ffdb74");
  ctx.fillStyle = gradient;
  data.forEach((value, i) => {
    const h = Math.max(2, value * height / 100);
    ctx.fillRect(i * step + 2, height - h, step - 4, h);
  });
}

export function Spectrum({ style, color }: { style: Layout["spectrumStyle"]; color?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const mode = useRef(style);
  mode.current = style;
  const tint = useRef(color);
  tint.current = color;
  const [status, setStatus] = useState(isTauri() ? "" : "音频频谱需要 Windows 客户端");
  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let subscribed = false;
    let version = 0;
    let previous = "";
    const show = (message: string) => {
      if (message !== previous && !disposed) {
        previous = message;
        setStatus(message);
      }
    };
    const sync = () => {
      const current = ++version;
      const enabled = !disposed && !document.hidden;
      if (!enabled && !subscribed) return;
      subscribed = enabled;
      void invoke<boolean>("spectrum_session", { enabled, fps: profiles[readProfile()].fps }).then(granted => {
        if (disposed || version !== current || !enabled) return;
        if (!granted) {
          if (canvas.current) draw(canvas.current, [], mode.current);
          show("请在主窗口的「编辑布局」中允许频谱");
        } else show("");
      }).catch(e => show(String(e)));
    };
    const listeners = [
      listen<number[]>("orbit://spectrum", ({ payload }) => {
        if (!subscribed || disposed || !canvas.current) return;
        show(payload.length ? "" : "无法读取播放设备，正在重试");
        draw(canvas.current, payload, mode.current, tint.current);
      }, { target: getCurrentWebviewWindow().label }),
      listen<boolean>("orbit://spectrum-permission", sync)
    ];
    let stopWatching: (() => void) | undefined;
    void Promise.all(listeners).then(() => {
      if (disposed) return;
      stopWatching = watchProfile(sync);
      document.addEventListener("visibilitychange", sync);
      sync();
    }).catch(e => show(String(e)));
    return () => {
      disposed = true;
      stopWatching?.();
      document.removeEventListener("visibilitychange", sync);
      sync();
      listeners.forEach(off => void off.then(stop => stop()).catch(console.error));
    };
  }, []);
  return <div className="scene-spectrum" title={status || undefined}>
    <canvas ref={canvas} width={960} height={144} aria-label="系统音频频谱"/>
    {status && <small className={status.startsWith("请在主窗口") || !isTauri() ? "spectrum-hint" : undefined}>{status}</small>}
  </div>;
}
