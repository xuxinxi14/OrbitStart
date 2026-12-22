import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Monitor, MonitorOff, RefreshCw } from "lucide-react";
import { configForDisplay, ownerKey } from "./layout";

interface Screen {
  id: string;
  name: string;
  width: number;
  height: number;
  current: boolean;
  connected: boolean;
  enabled: boolean;
  reserved: boolean;
}

interface Props {
  empty: boolean;
  onDisplay: (key: string) => void;
  report: (e: unknown) => void;
}

export function PinLayer({ empty, onDisplay, report }: Props) {
  const [screens, setScreens] = useState<Screen[]>([]);
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false);
  const revision = useRef(0);
  const callbacks = useRef({ onDisplay, report });
  callbacks.current = { onDisplay, report };
  const selectedId = useRef("");
  const screen = screens.find(screen => screen.id === selected);

  const choose = useCallback((id: string) => {
    selectedId.current = id;
    setSelected(id);
    callbacks.current.onDisplay(configForDisplay(id));
  }, []);

  const refresh = useCallback(async () => {
    const version = ++revision.current;
    try {
      const list = await invoke<Screen[]>("desktop_layer_status");
      if (version !== revision.current) return;
      const first = list.find(s => s.current) ?? list.find(s => s.connected);
      if (first && !localStorage.getItem(ownerKey)) localStorage.setItem(ownerKey, first.id);
      setScreens(list);
      const next = list.find(s => s.id === selectedId.current) ?? first ?? list[0];
      if (next && next.id !== selectedId.current) choose(next.id);
    } catch (e) {
      if (version === revision.current) callbacks.current.report(e);
    }
  }, [choose]);

  useEffect(() => {
    const listeners = [
      listen("orbit://displays-changed", refresh),
      listen<string>("orbit://layer-error", e => callbacks.current.report(e.payload))
    ];
    window.addEventListener("focus", refresh);
    void refresh();
    return () => {
      revision.current++;
      window.removeEventListener("focus", refresh);
      listeners.forEach(off => void off.then(stop => stop()).catch(console.error));
    };
  }, [refresh]);

  async function toggle() {
    if (!screen || busy) return;
    setBusy(true);
    try {
      await invoke("set_desktop_layer", { enabled: !screen.enabled, monitor: screen.id });
    } catch (e) { report(e); }
    finally { await refresh(); setBusy(false); }
  }

  return <>
    {screens.length > 0 && <select aria-label="编辑与常驻显示器" title={screen?.name} value={selected} disabled={busy}
      onChange={e => choose(e.target.value)}>
      {screens.map((m, index) => <option key={m.id} value={m.id}>
        {m.connected ? `屏幕 ${index + 1} · ${m.width}×${m.height}${m.reserved ? " · 常驻并占位" : m.enabled ? " · 常驻" : ""}` : `已断开 · ${m.name}`}
      </option>)}
    </select>}
    <button title="刷新显示器列表" aria-label="刷新显示器列表" disabled={busy} onClick={() => void refresh()}>
      <RefreshCw size={13}/>
    </button>
    <button disabled={busy || !screen || (!screen.enabled && (!screen.connected || empty))} onClick={toggle}
      title={screen?.enabled ? "只关闭此屏，托盘可关闭全部屏幕" : empty ? "请先添加组件" : "仅本次运行常驻此屏，保留 Windows 壁纸"}>
      {screen?.enabled ? <MonitorOff size={15}/> : <Monitor size={15}/>}
      {screen?.enabled ? screen.connected ? "关闭此屏常驻" : "取消重连恢复" : "常驻此屏"}
    </button>
  </>;
}
