import { useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { AppWindow } from "lucide-react";
import { profiles, useProfile } from "./performance";

interface WindowEntry {
  id: string;
  title: string;
  icon: string | null;
}

export function WindowDock({ limit, report }: { limit: number; report: (reason: unknown) => void }) {
  const [entries, setEntries] = useState<WindowEntry[]>([]);
  const [error, setError] = useState("");
  const previous = useRef<WindowEntry[]>([]);
  const refresh = useRef<() => void>(() => {});
  const profile = useProfile();

  useEffect(() => {
    if (!isTauri()) return;
    let timer = 0;
    let inFlight = false;
    let stopped = false;
    let retry = false;
    async function update() {
      clearTimeout(timer);
      if (stopped || document.hidden) return;
      if (inFlight) { retry = true; return; }
      inFlight = true;
      const old = previous.current;
      const byId = new Map(old.map(entry => [entry.id, entry]));
      try {
        const windows = await invoke<WindowEntry[]>("list_dock_windows", { limit, known: [...byId.keys()] });
        if (stopped) return;
        setError("");
        if (old.length !== windows.length || windows.some((w, i) => old[i].id !== w.id || old[i].title !== w.title)) {
          const next = windows.map(w => ({ ...w, icon: w.icon ?? byId.get(w.id)?.icon ?? null }));
          previous.current = next;
          setEntries(next);
        }
      } catch (e) {
        if (stopped) return;
        previous.current = [];
        setEntries([]);
        setError(String(e));
        return;
      } finally { inFlight = false; }
      if (!document.hidden) timer = window.setTimeout(update, retry ? 100 : Math.max(2000, profiles[profile].sampleMs));
      retry = false;
    }
    refresh.current = update;
    void update();
    document.addEventListener("visibilitychange", update);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [limit, profile]);

  if (!isTauri()) return <small>窗口切换仅限桌面版</small>;
  if (error) return <button title={error} onClick={() => refresh.current()}>重新读取窗口</button>;
  if (!entries.length) return <small>暂无其他窗口</small>;
  return <>{entries.map(entry => <button key={entry.id} title={entry.title}
    aria-label={"切换至 " + entry.title} className="scene-window-button" onClick={async () => {
      try { await invoke("activate_dock_window", { id: entry.id }); }
      catch (e) { report(e); }
      finally { refresh.current(); }
    }}>
    {entry.icon ? <img src={entry.icon} alt="" width={30} height={30}/> : <AppWindow size={26}/>}
  </button>)}</>;
}
