import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { AppSettings, ThemeManifest } from "../../types";
import foundation from "../../theme/foundation.json";

const THEME_BOOTSTRAP_KEY = "orbitstart.theme.bootstrap.v1";
const STANDARD_THEMES = foundation as ThemeManifest[];
const isStandardThemeId = (id: string) => STANDARD_THEMES.some(t => t.id === id);

export type DesktopThemeTier = "basic" | "premium";
export type DesktopThemeTone = "light" | "dark";

export function parseColorToRgb(raw?: string | null): [number, number, number] | null {
  if (!raw) return null;
  const value = raw.trim();
  if (!value) return null;

  if (value.startsWith("#")) {
    const hex = value.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      return Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) ? null : [r, g, b];
    }
    if (hex.length === 6 || hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      return Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) ? null : [r, g, b];
    }
    return null;
  }

  const rgbMatch = value.match(
    /^rgba?\(\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})/i
  );
  if (rgbMatch) {
    const r = Math.min(255, Math.max(0, Number(rgbMatch[1])));
    const g = Math.min(255, Math.max(0, Number(rgbMatch[2])));
    const b = Math.min(255, Math.max(0, Number(rgbMatch[3])));
    return [r, g, b];
  }

  return null;
}

function rgbStr(rgb: [number, number, number]): string {
  return `${rgb[0]}, ${rgb[1]}, ${rgb[2]}`;
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function classifyThemeTier(resolvedId: string): DesktopThemeTier {
  if (isStandardThemeId(resolvedId) || resolvedId.startsWith("atelier-")) {
    return "basic";
  }
  return "premium";
}

export function detectThemeTone(
  resolvedId: string,
  tokens: Record<string, string>
): DesktopThemeTone {
  if (resolvedId === "orbit-light") return "light";
  if (resolvedId === "orbit-dark-base" || resolvedId === "local-galaxy" || resolvedId === "aurora-focus") {
    return "dark";
  }
  const surfaceRgb =
    parseColorToRgb(tokens["--surface"]) ??
    parseColorToRgb(tokens["--bg"]) ??
    parseColorToRgb(tokens["--bg-deep"]);
  if (surfaceRgb) {
    return relativeLuminance(surfaceRgb) >= 0.42 ? "light" : "dark";
  }
  return "dark";
}

/**
 * Populates derived RGB channel variables (`--d0-*-rgb`) plus `data-theme-tier`
 * and `data-theme-tone` on the given root element. Shared by both the main
 * window (for Orbit Desktop settings previews) and the Orbit Desktop window.
 */
export function applyDerivedThemeVars(
  root: HTMLElement,
  resolvedId: string,
  tokens: Record<string, string>
): void {
  const tier = classifyThemeTier(resolvedId);
  const tone = detectThemeTone(resolvedId, tokens);
  root.dataset.themeTier = tier;
  root.dataset.themeTone = tone;

  const isLight = tone === "light";
  const fallbackSurface: [number, number, number] = isLight ? [250, 251, 253] : [16, 22, 36];
  const fallbackSurface2: [number, number, number] = isLight ? [238, 241, 246] : [25, 33, 52];
  const fallbackBg: [number, number, number] = isLight ? [245, 247, 250] : [11, 16, 28];
  const fallbackLine: [number, number, number] = isLight ? [203, 213, 225] : [255, 255, 255];
  const fallbackLineStrong: [number, number, number] = isLight ? [148, 163, 184] : [255, 255, 255];
  const fallbackText: [number, number, number] = isLight ? [24, 30, 42] : [241, 245, 249];
  const fallbackSoft: [number, number, number] = isLight ? [55, 65, 81] : [203, 213, 225];
  const fallbackMuted: [number, number, number] = isLight ? [100, 116, 139] : [148, 163, 184];
  const fallbackAccent: [number, number, number] = isLight ? [33, 94, 198] : [56, 189, 248];
  const fallbackAccent2: [number, number, number] = isLight ? [8, 117, 97] : [45, 212, 191];
  const fallbackAccent3: [number, number, number] = isLight ? [190, 48, 65] : [248, 113, 113];
  const fallbackOk: [number, number, number] = isLight ? [16, 138, 92] : [52, 211, 153];
  const fallbackWarning: [number, number, number] = isLight ? [180, 102, 16] : [251, 191, 36];
  const fallbackDanger: [number, number, number] = isLight ? [198, 46, 62] : [248, 113, 113];

  const pickRgb = (keys: string[], fallback: [number, number, number]): [number, number, number] => {
    for (const key of keys) {
      const parsed = parseColorToRgb(tokens[key]);
      if (parsed) return parsed;
    }
    return fallback;
  };

  const accentRgb = pickRgb(["--accent", "--teal", "--gold"], fallbackAccent);
  const onAccentRgb =
    parseColorToRgb(tokens["--on-accent"]) ??
    (relativeLuminance(accentRgb) > 0.42 ? [20, 22, 26] : [255, 255, 255]);

  const derived: Record<string, string> = {
    "--d0-surface-rgb": rgbStr(pickRgb(["--surface", "--bg-panel", "--bg"], fallbackSurface)),
    "--d0-surface-2-rgb": rgbStr(pickRgb(["--surface-2", "--bg-panel-soft", "--surface"], fallbackSurface2)),
    "--d0-bg-rgb": rgbStr(pickRgb(["--bg", "--bg-deep", "--app-bg"], fallbackBg)),
    "--d0-line-rgb": rgbStr(pickRgb(["--line", "--border-soft"], fallbackLine)),
    "--d0-line-strong-rgb": rgbStr(pickRgb(["--line-strong", "--line", "--border-gold"], fallbackLineStrong)),
    "--d0-text-rgb": rgbStr(pickRgb(["--text", "--text-main"], fallbackText)),
    "--d0-soft-rgb": rgbStr(pickRgb(["--soft", "--text-soft", "--text"], fallbackSoft)),
    "--d0-muted-rgb": rgbStr(pickRgb(["--muted", "--text-muted"], fallbackMuted)),
    "--d0-accent-rgb": rgbStr(accentRgb),
    "--d0-accent-2-rgb": rgbStr(pickRgb(["--accent-2", "--gold", "--teal-soft"], fallbackAccent2)),
    "--d0-accent-3-rgb": rgbStr(pickRgb(["--accent-3", "--violet", "--danger"], fallbackAccent3)),
    "--d0-ok-rgb": rgbStr(pickRgb(["--ok", "--teal", "--accent-2"], fallbackOk)),
    "--d0-warning-rgb": rgbStr(pickRgb(["--warning", "--gold", "--accent-2"], fallbackWarning)),
    "--d0-danger-rgb": rgbStr(pickRgb(["--danger", "--accent-3"], fallbackDanger)),
    "--d0-on-accent-rgb": rgbStr(onAccentRgb),
    "--d0-shadow-rgb": isLight ? "15, 23, 42" : "0, 0, 0",
  };

  for (const [key, value] of Object.entries(derived)) {
    root.style.setProperty(key, value);
  }
}

let stopSystemListener: (() => void) | undefined;

function applyTokensToDesktopRoot(
  resolved: Pick<ThemeManifest, "id" | "tokens">,
  preferenceId: string
): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.theme = preferenceId;
  root.dataset.resolvedTheme = resolved.id;

  const previousKeys = root.dataset.themeTokenKeys
    ? root.dataset.themeTokenKeys.split(",")
    : [];
  for (const key of previousKeys) {
    if (key && !(key in resolved.tokens)) {
      root.style.removeProperty(key);
    }
  }

  const nextKeys = Object.keys(resolved.tokens);
  for (const [key, value] of Object.entries(resolved.tokens)) {
    root.style.setProperty(key, value);
  }
  root.dataset.themeTokenKeys = nextKeys.join(",");

  // Never paint solid backgroundColor onto root/body here — Orbit Desktop must remain transparent
  // so Wallpaper Engine passthrough and native desktop wallpapers stay visible.
  applyDerivedThemeVars(root, resolved.id, resolved.tokens);
}

export function applyDesktopTheme(theme: { id: string; tokens: Record<string, string> }): void {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  stopSystemListener?.();
  stopSystemListener = undefined;

  if (theme.id === "orbit-system") {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => {
      const resolved =
        STANDARD_THEMES.find(t => t.id === (media.matches ? "orbit-dark-base" : "orbit-light")) ??
        STANDARD_THEMES[1];
      applyTokensToDesktopRoot(resolved, theme.id);
    };
    update();
    media.addEventListener("change", update);
    stopSystemListener = () => media.removeEventListener("change", update);
    return;
  }

  const resolved = STANDARD_THEMES.find(t => t.id === theme.id) ?? theme;
  applyTokensToDesktopRoot(resolved, theme.id);
}

export function bootstrapDesktopThemeFromCache(): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  try {
    const raw = window.localStorage.getItem(THEME_BOOTSTRAP_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { id?: string; tokens?: Record<string, string> };
      if (typeof parsed?.id === "string" && parsed.tokens && typeof parsed.tokens === "object") {
        applyDesktopTheme({ id: parsed.id, tokens: parsed.tokens });
        return;
      }
    }
  } catch {
    // Fallback to standard system theme below.
  }
  applyDesktopTheme(STANDARD_THEMES[0]);
}

export function useDesktopThemeSync(): void {
  useEffect(() => {
    let cancelled = false;
    bootstrapDesktopThemeFromCache();

    const fetchActive = () => {
      void invoke<ThemeManifest>("get_active_theme")
        .then(theme => {
          if (!cancelled && theme?.id) {
            applyDesktopTheme(theme);
          }
        })
        .catch(() => {});
    };

    fetchActive();

    const unlistenThemePromise = listen<ThemeManifest>("orbit://theme-changed", event => {
      if (!cancelled && event.payload?.id) {
        applyDesktopTheme(event.payload);
      }
    });

    const unlistenSettingsPromise = listen<AppSettings>("orbit://settings-updated", () => {
      if (!cancelled) fetchActive();
    });

    const onStorage = (event: StorageEvent) => {
      if (event.key === THEME_BOOTSTRAP_KEY && event.newValue) {
        bootstrapDesktopThemeFromCache();
      }
    };
    window.addEventListener("storage", onStorage);

    return () => {
      cancelled = true;
      window.removeEventListener("storage", onStorage);
      void unlistenThemePromise.then(fn => fn()).catch(() => {});
      void unlistenSettingsPromise.then(fn => fn()).catch(() => {});
    };
  }, []);
}
