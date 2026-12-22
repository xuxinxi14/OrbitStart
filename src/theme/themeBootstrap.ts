import type { ThemeManifest } from "../types";
import { applyDerivedThemeVars } from "../features/file-desktop-d0/desktopTheme";

import foundation from "./foundation.json";
import atelier from "./atelier.css?url";
import creative from "./creative-mode.css?url";
import aurora from "./aurora-focus.css?url";
import ink from "./ink-blue.css?url";
import orbit from "./orbit-dark.css?url";

const skins = new Map([
  ["atelier", atelier], ["creative-mode", creative], ["aurora-focus", aurora],
  ["ink-blue", ink], ["orbit-dark", orbit]
]);
export const standardThemes: ThemeManifest[] = foundation as ThemeManifest[];
export const isStandardTheme = (id: string) => standardThemes.some(t => t.id === id);

let stopSystem: (() => void) | undefined;
function switchSkin(id: string) {
  const key = id.startsWith("atelier-") ? "atelier" : id;
  const previous = document.querySelector<HTMLLinkElement>("link[data-orbit-skin]");
  if (previous?.dataset.orbitSkin === key) return;
  previous?.remove();
  const href = skins.get(key);
  if (!href) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = href;
  link.dataset.orbitSkin = key;
  document.head.append(link);
}

const THEME_BOOTSTRAP_KEY = "orbitstart.theme.bootstrap.v1";

interface CachedThemeBootstrap {
  id: string;
  isAtelier: boolean;
  tokens: Record<string, string>;
}

export function applyThemeToDocument(theme: {
  id: string;
  tokens: Record<string, string>;
}): void {
  if (typeof document === "undefined") return;
  stopSystem?.();
  stopSystem = undefined;
  switchSkin(theme.id);
  if (theme.id === "orbit-system") {
    const system = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => {
      const resolved = standardThemes.find(t => t.id === (system.matches ? "orbit-dark-base" : "orbit-light"))!;
      applyTokens(resolved, theme.id);
    };
    update();
    system.addEventListener("change", update);
    stopSystem = () => system.removeEventListener("change", update);
    return;
  }
  applyTokens(standardThemes.find(t => t.id === theme.id) ?? theme, theme.id);
}

function applyTokens(theme: Pick<ThemeManifest, "id" | "tokens">, preference: string) {
  const root = document.documentElement;
  root.dataset.theme = preference;
  root.dataset.resolvedTheme = theme.id;
  root.style.colorScheme = isStandardTheme(theme.id) ? (theme.id === "orbit-light" ? "light" : "dark") : "";
  if (theme.id.startsWith("atelier-")) {
    root.dataset.themeStyle = "atelier";
  } else if (isStandardTheme(theme.id)) {
    root.dataset.themeStyle = "standard";
  } else {
    delete root.dataset.themeStyle;
  }

  const previousKeys = root.dataset.themeTokenKeys
    ? root.dataset.themeTokenKeys.split(",")
    : [];
  for (const key of previousKeys) {
    if (key && !(key in theme.tokens)) {
      root.style.removeProperty(key);
    }
  }

  const nextKeys = Object.keys(theme.tokens);
  for (const [key, value] of Object.entries(theme.tokens)) {
    root.style.setProperty(key, value);
  }
  root.dataset.themeTokenKeys = nextKeys.join(",");

  const bg = theme.tokens["--bg"];
  if (bg) {
    root.style.backgroundColor = bg;
    if (document.body) {
      document.body.style.backgroundColor = bg;
    }
  }

  applyDerivedThemeVars(root, theme.id, theme.tokens);
}

export function persistThemeBootstrap(theme: ThemeManifest): void {
  if (typeof window === "undefined") return;
  try {
    const payload: CachedThemeBootstrap = {
      id: theme.id,
      isAtelier: theme.id.startsWith("atelier-"),
      tokens: theme.tokens
    };
    window.localStorage.setItem(THEME_BOOTSTRAP_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or sandbox restrictions.
  }
}

export function initializeThemeRoot(): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  try {
    const raw = window.localStorage.getItem(THEME_BOOTSTRAP_KEY);
    if (!raw) return applyThemeToDocument(standardThemes[0]);
    const parsed = JSON.parse(raw) as Partial<CachedThemeBootstrap>;
    if (
      typeof parsed?.id === "string" &&
      parsed.tokens &&
      typeof parsed.tokens === "object"
    ) {
      applyThemeToDocument({
        id: parsed.id,
        tokens: parsed.tokens
      });
      return;
    }
  } catch {
    // Ignore corrupt cached theme entries.
  }
  applyThemeToDocument(standardThemes[0]);
}
