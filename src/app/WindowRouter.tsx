import { useEffect, useState, type ReactNode } from "react";

type TauriWindowMetadata = {
  metadata?: {
    currentWindow?: {
      label?: string;
    };
  };
};

function getWindowLabelFromUrl(): string | null {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  const label = params.get("label");
  if (label) return label;
  return params.get("panel") === "todo" ? "todo-panel" : null;
}

function getTauriWindowLabel(): string | null {
  if (typeof window === "undefined") return null;
  const internals = (window as Window & { __TAURI_INTERNALS__?: TauriWindowMetadata }).__TAURI_INTERNALS__;
  return internals?.metadata?.currentWindow?.label ?? null;
}

function resolveInitialWindowLabel(): string {
  return getWindowLabelFromUrl() || getTauriWindowLabel() || "main";
}

/** Routes only full-size application windows. Floating windows have dedicated HTML entries. */
export function WindowRouter({ renderMain }: { renderMain: (windowLabel: string) => ReactNode }) {
  const [windowLabel, setWindowLabel] = useState<string>(resolveInitialWindowLabel);

  useEffect(() => {
    const resolved = getWindowLabelFromUrl() || getTauriWindowLabel();
    if (resolved && resolved !== windowLabel) {
      setWindowLabel(resolved);
    }
  }, [windowLabel]);

  return <>{renderMain(windowLabel)}</>;
}
