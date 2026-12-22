import { useEffect, useState } from "react";

export const galaxyLevels = {
  palette: "仅配色",
  still: "单层背景",
  full: "完整星云"
};
export type GalaxyLevel = keyof typeof galaxyLevels;
const key = "orbitstart.theme.galaxy.detail";
type Galaxy = typeof import("../components/LocalGalaxyBackdrop");

function readLevel(): GalaxyLevel {
  const value = localStorage.getItem(key);
  return value === "palette" || value === "still" ? value : "full";
}

export function useGalaxy(enabled: boolean) {
  const [level, setLevel] = useState(readLevel);
  const [loaded, setLoaded] = useState<Galaxy | null>(null);
  const [visible, setVisible] = useState(!document.hidden);
  const [failed, setFailed] = useState(false);
  const load = enabled && visible && level !== "palette";

  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (!event.key || event.key === key) setLevel(readLevel());
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const sync = () => setVisible(!document.hidden && document.documentElement.dataset.windowState !== "hidden");
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-window-state"] });
    document.addEventListener("visibilitychange", sync);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", sync);
    };
  }, [enabled]);

  useEffect(() => {
    setFailed(false);
    if (!load) {
      setLoaded(null);
      return;
    }
    let cancelled = false;
    void import("../components/LocalGalaxyBackdrop").then(module => {
      if (!cancelled) setLoaded(module);
    }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [load]);

  const galaxy = load ? loaded : null;
  useEffect(() => {
    if (galaxy && level === "full") document.documentElement.dataset.galaxyDetail = "full";
    else delete document.documentElement.dataset.galaxyDetail;
    return () => { delete document.documentElement.dataset.galaxyDetail; };
  }, [galaxy, level]);

  return {
    galaxy, level, failed,
    selectLevel: (next: GalaxyLevel) => {
      localStorage.setItem(key, next);
      setLevel(next);
    }
  };
}
