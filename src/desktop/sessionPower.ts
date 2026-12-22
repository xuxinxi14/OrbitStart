import { useSyncExternalStore } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

const listeners = new Set<() => void>();
let status = 0;
let disconnect: (() => void) | undefined;

function publish(value: number) {
  if (!Number.isSafeInteger(value) || value < 0 || Math.floor(value / 16) <= Math.floor(status / 16)) return;
  status = value;
  listeners.forEach(listener => listener());
}

function subscribe(callback: () => void) {
  if (!isTauri()) return () => {};
  listeners.add(callback);
  if (!disconnect) {
    const update = () => { void invoke<number>("desktop_session_state").then(publish).catch(console.error); };
    const visible = () => { if (!document.hidden) update(); };
    const off = listen<number>("orbit://desktop-session", event => publish(event.payload)).catch(console.error);
    void off.then(update);
    window.addEventListener("focus", update);
    document.addEventListener("visibilitychange", visible);
    disconnect = () => {
      window.removeEventListener("focus", update);
      document.removeEventListener("visibilitychange", visible);
      void off.then(stop => stop?.());
    };
  }
  return () => {
    listeners.delete(callback);
    if (!listeners.size) {
      disconnect?.();
      disconnect = undefined;
    }
  };
}

const snapshot = () => status;

export function useDesktopSession() {
  const state = useSyncExternalStore(subscribe, snapshot);
  return { paused: (state & 15) !== 0, generation: Math.floor(state / 16) };
}
