import { useSyncExternalStore } from "react";

const key = "orbitstart.desktop.performance";
export const profiles = {
  light: { label: "轻量", fps: 12, sampleMs: 5000 },
  balanced: { label: "均衡", fps: 24, sampleMs: 2000 },
  immersive: { label: "沉浸", fps: 60, sampleMs: 1000 }
};
export type Profile = keyof typeof profiles;

export function readProfile(): Profile {
  const value = localStorage.getItem(key);
  return value === "light" || value === "immersive" ? value : "balanced";
}

export function setProfile(value: Profile) {
  localStorage.setItem(key, value);
  window.dispatchEvent(new Event(key));
}

export function watchProfile(update: () => void) {
  const storage = (e: StorageEvent) => { if (!e.key || e.key === key) update(); };
  window.addEventListener(key, update);
  window.addEventListener("storage", storage);
  return () => {
    window.removeEventListener(key, update);
    window.removeEventListener("storage", storage);
  };
}

export function useProfile() {
  return useSyncExternalStore(watchProfile, readProfile);
}
