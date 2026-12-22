import { createRoot } from "react-dom/client";
import { ControlView } from "./ControlView";
import { DesktopView } from "./DesktopView";
import { QuickPickView } from "./QuickPickView";
import { bootstrapDesktopThemeFromCache, useDesktopThemeSync } from "./desktopTheme";
import "./d0.css";
import "./desktop-themes.css";

bootstrapDesktopThemeFromCache();

const role = new URLSearchParams(window.location.search).get("role") ?? "control";

function DesktopRoot() {
  useDesktopThemeSync();
  return role === "desktop" ? (
    <DesktopView />
  ) : role === "quickpick" ? (
    <QuickPickView />
  ) : (
    <ControlView />
  );
}

createRoot(document.getElementById("root")!).render(<DesktopRoot />);
