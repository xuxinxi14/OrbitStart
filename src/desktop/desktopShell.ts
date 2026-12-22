import { listen } from "@tauri-apps/api/event";
import { installExternalOpenGuard } from "./externalOpen";
import { installKeyboardShortcuts } from "./keyboardShortcuts";
import { showAndFocusWindow } from "./windowControls";

interface DesktopShellOptions {
  closeTransientUi: () => void;
  onEscape?: (event: KeyboardEvent) => boolean;
  focusSearch: () => void;
  openCommandPalette: () => void;
  openCommandBar: () => void;
  openSettings: () => void;
  openPanel: (panel: string) => void;
  refreshResources: () => void | Promise<void>;
  toggleSafeMode: () => void | Promise<void>;
  focusGroup: (groupId: string) => void;
  focusSubtag: (subtagPath: string) => void;
}

function installDragGuard() {
  const onDragStart = (event: DragEvent) => {
    const target = event.target;
    if (target instanceof HTMLImageElement || (target instanceof HTMLElement && target.closest("a"))) {
      event.preventDefault();
    }
  };
  window.addEventListener("dragstart", onDragStart, { capture: true });
  return () => window.removeEventListener("dragstart", onDragStart, { capture: true });
}

function installTauriEventBridge(options: DesktopShellOptions) {
  let disposed = false;
  const disposers: Array<() => void> = [];
  const register = async (registerFn: () => Promise<() => void>) => {
    const unlisten = await registerFn();
    if (disposed) {
      unlisten();
    } else {
      disposers.push(unlisten);
    }
  };
  const attach = async () => {
    try {
      await register(() =>
        listen("orbit://focus-search", () => {
          options.focusSearch();
        })
      );
      await register(() =>
        listen("orbit://open-command-bar", () => {
          options.openCommandBar();
        })
      );
      await register(() =>
        listen("orbit://open-settings", () => {
          options.openSettings();
        })
      );
      await register(() =>
        listen("orbit://open-panel", (event) => {
          options.openPanel(event.payload as string);
        })
      );
      await register(() =>
        listen("orbit://refresh-resources", () => {
          void options.refreshResources();
        })
      );
      await register(() =>
        listen("orbit://toggle-safe-mode", () => {
          void options.toggleSafeMode();
        })
      );
      await register(() =>
        listen("orbit://focus-group", (event) => {
          options.focusGroup(event.payload as string);
        })
      );
      await register(() =>
        listen("orbit://focus-subtag", (event) => {
          options.focusSubtag(event.payload as string);
        })
      );
    } catch {
      // Browser preview does not provide Tauri's event bridge.
    }
  };
  void attach();
  return () => {
    disposed = true;
    disposers.splice(0).forEach((dispose) => dispose());
  };
}

export function installDesktopShell(options: DesktopShellOptions) {
  const disposers = [
    installKeyboardShortcuts({
      closeTransientUi: options.closeTransientUi,
      onEscape: options.onEscape,
      openCommandPalette: options.openCommandPalette,
      refreshResources: options.refreshResources
    }),
    installExternalOpenGuard(),
    installDragGuard(),
    installTauriEventBridge(options)
  ];

  return () => disposers.forEach((dispose) => dispose());
}
