import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

interface Status {
  phase: "idle" | "starting" | "preview" | "confirming" | "active" | "restoring" | "busy" | "recovery";
  autoHide: boolean;
  remainingMs: number;
  error?: string;
}
type Action = "status" | "preview" | "confirm" | "restore" | "forget" | "cancel-preview";

function control(action: Action) {
  return invoke<Status>("taskbar_control", { action });
}

function Panel() {
  const [state, setState] = useState<Status>();
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const revision = useRef(0);
  const trying = useRef(false);

  const run = useCallback(async (action: Action) => {
    const current = ++revision.current;
    if (action !== "status") setPending(true);
    if (action === "preview") trying.current = true;
    try {
      const next = await control(action);
      if (revision.current !== current) return;
      setState(next);
      setError(next.error || "");
      trying.current = next.phase === "starting" || next.phase === "preview";
    } catch (e) {
      if (revision.current === current) setError(String(e));
    } finally {
      if (revision.current === current) setPending(false);
    }
  }, []);

  useEffect(() => {
    let disposed = false;
    const off = listen("orbit://taskbar-changed", () => { if (!disposed) void run("status"); });
    void off.then(() => { if (!disposed) void run("status"); }).catch(e => setError(String(e)));
    const focus = () => void run("status");
    window.addEventListener("focus", focus);
    return () => {
      revision.current++;
      disposed = true;
      if (trying.current) void control("cancel-preview").catch(console.error);
      window.removeEventListener("focus", focus);
      void off.then(stop => stop()).catch(console.error);
    };
  }, [run]);

  useEffect(() => {
    if (state?.phase !== "preview") return;
    const end = Date.now() + state.remainingMs;
    const tick = () => setSeconds(Math.max(0, Math.ceil((end - Date.now()) / 1000)));
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [state]);

  const phase = state?.phase;
  return <div className="scene-taskbar">
    <div>
      <strong>Windows 任务栏 · 所有屏幕</strong>
      <button onClick={() => void invoke("launch_target", { target: "ms-settings:taskbar" }).catch(e => setError(String(e)))}>
        打开系统设置 ↗
      </button>
    </div>
    {phase === "idle" && (state?.autoHide ?
      <span>系统已启用自动隐藏。OrbitStart 会保留这项设置。</span> :
      <div>
        <span>试用后需在 15 秒内确认。确认后持续至本次退出，期间会运行一个独立的恢复进程。</span>
        <button disabled={pending} onClick={() => void run("preview")}>试用自动隐藏</button>
      </div>)}
    {phase === "preview" && <div>
      <span role="status">{seconds} 秒后恢复任务栏。鼠标移到屏幕边缘可唤出。</span>
      <button disabled={pending || seconds === 0} onClick={() => void run("confirm")}>本次运行保留</button>
      <button disabled={pending} onClick={() => void run("restore")}>立即恢复</button>
    </div>}
    {phase === "active" && <div>
      <span>本次运行已开启自动隐藏，随时可从系统托盘恢复。</span>
      <button disabled={pending} onClick={() => void run("restore")}>恢复任务栏</button>
    </div>}
    {phase === "recovery" && <div>
      <span>上次更改没有正常结束。如已自行调整 Windows 设置，请保留现状。</span>
      <button disabled={pending} onClick={() => void run("restore")}>恢复为始终显示</button>
      <button disabled={pending} onClick={() => void run("forget")}>保留现状并清除记录</button>
    </div>}
    {phase === "busy" && <span>任务栏记录暂不可用，可能正由其他实例管理。</span>}
    {phase === "starting" && <span>正在启动恢复进程…</span>}
    {phase === "confirming" && <span>正在确认…</span>}
    {phase === "restoring" && <span>正在恢复…</span>}
    {error && <span role="alert">{error}</span>}
    {(!!error || phase === "busy") && <button onClick={() => void run("status")}>刷新状态</button>}
  </div>;
}

export function TaskbarControl() {
  const [open, setOpen] = useState(false);
  return <>
    <button aria-expanded={open} onClick={() => setOpen(!open)}>Windows 任务栏 {open ? "−" : "+"}</button>
    {open && <Panel/>}
  </>;
}
