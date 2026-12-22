import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { AppWindow, File, Folder, Globe, Terminal } from "lucide-react";
import type { LocalTask } from "../../types";
import { configForDisplay, loadScreen } from "./layout";
import { useDesktopSession } from "../../desktop/sessionPower";
import { MOTION_MODE_BOOTSTRAP_KEY, readBootstrapMotionMode } from "../../motion/policy";
import { FixedStatus, Widgets, type Shortcut, type WorkspaceLink } from "./Widgets";
import "./desktop.css";

const label = getCurrentWebviewWindow().label;
const isBar = label.startsWith("desktop-bar-");
const configKey = configForDisplay(label.replace("desktop-bar-", "desktop-layer-"));

interface Feed {
  items: Shortcut[];
  tasks: LocalTask[];
  taskCount: number;
  workspaces: WorkspaceLink[];
}

const icons = { app: AppWindow, folder: Folder, file: File, website: Globe, script: Terminal, action_chain: Terminal };
function DockIcon({ item }: { item: Shortcut }) {
  const [failed, setFailed] = useState("");
  if (item.icon.startsWith("data:image/") && failed !== item.icon) {
    return <img src={item.icon} width={30} height={30} alt="" onError={() => setFailed(item.icon)}/>;
  }
  const Icon = icons[item.kind] || AppWindow;
  return <Icon size={26}/>;
}

function useRegion() {
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const host = root.current!;
    let disposed = false;
    let latest = "";
    let applied = "";
    let sending = false;
    async function flush() {
      if (sending || disposed || applied === latest) return;
      sending = true;
      try {
        while (!disposed && latest !== applied) {
          const snapshot = latest;
          await invoke("desktop_region", { rects: JSON.parse(snapshot) });
          applied = snapshot;
        }
      } catch (e) {
        console.error("无法同步桌面组件区域", e);
      } finally { sending = false; }
    }
    function measure() {
      const scale = window.devicePixelRatio;
      const rects = Array.from(host.querySelectorAll(".scene-widget, .scene-error")).map(node => {
        const r = node.getBoundingClientRect();
        return {
          left: Math.floor(r.left * scale), top: Math.floor(r.top * scale),
          right: Math.ceil(r.right * scale), bottom: Math.ceil(r.bottom * scale)
        };
      }).filter(r => r.right > r.left && r.bottom > r.top);
      latest = JSON.stringify(rects);
      void flush();
    }
    const observer = new ResizeObserver(measure);
    const update = () => {
      observer.disconnect();
      observer.observe(host);
      host.querySelectorAll(".scene-widget, .scene-error").forEach(node => observer.observe(node));
      measure();
    };
    // ResizeObserver already handles track titles and wrapped lyrics. Rebuild
    // only for changes to the canvas or widgets, not each progress-bar tick.
    const changes = new MutationObserver(records => {
      if (records.some(({ target }) => target === host || (target instanceof Element &&
        target.matches(".scene-canvas, .scene-widget, .scene-error")))) update();
    });
    changes.observe(host, { subtree: true, childList: true, attributes: true, attributeFilter: ["style", "class", "data-stack", "data-composition"] });
    window.addEventListener("resize", measure);
    // The host starts hidden. Do not wait for a paint or animation frame to make it visible.
    update();
    return () => {
      disposed = true;
      observer.disconnect();
      changes.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);
  return root;
}

function useScreen() {
  const [config, setConfig] = useState(() => loadScreen(configKey));
  const [covered, setCovered] = useState(false);
  useEffect(() => {
    let changed = false;
    const off = listen<boolean>("orbit://layer-covered", event => {
      changed = true;
      setCovered(event.payload);
    }, { target: label });
    void off.then(() => invoke<boolean>("desktop_screen_covered")).then(initial => {
      if (!changed) setCovered(initial);
    }).catch(console.error);
    return () => { changed = true; void off.then(stop => stop()).catch(console.error); };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.motion = readBootstrapMotionMode();
    const storage = (event: StorageEvent) => {
      if (!event.key || event.key === MOTION_MODE_BOOTSTRAP_KEY) document.documentElement.dataset.motion = readBootstrapMotionMode();
      if (!event.key || event.key === configKey) setConfig(loadScreen(configKey));
    };
    window.addEventListener("storage", storage);
    return () => window.removeEventListener("storage", storage);
  }, []);

  return { config, covered };
}

function Bar() {
  const { config, covered } = useScreen();
  const layout = config.layout;
  const session = useDesktopSession();
  const visible = !session.paused && !(covered && layout.avoidFullscreen) &&
    layout.positions.status.enabled && config.edge !== "floating";
  const [error, setError] = useState("");
  useEffect(() => {
    void invoke("desktop_bar_ready", { visible }).catch(console.error);
  }, [visible]);
  const status = layout.positions.status;
  const open = (action: string) => void invoke("desktop_action", { action, id: null }).catch(e => setError(String(e)));
  return <div className="orbit-scene desktop-layer system-bar">
    {visible && <div className={"scene-status-box" + ((status.panel ?? layout.panel) ? " framed" : "")} style={{
      color: status.color ?? layout.foreground,
      backgroundColor: (status.panel ?? layout.panel) ? `rgb(10 10 11 / ${layout.panelOpacity}%)` : undefined }}>
      <FixedStatus key={session.generation} layout={layout} open={open}/>
      {error && <button className="bar-error" role="alert" onClick={() => setError("")}>{error} ×</button>}
    </div>}
  </div>;
}

function Layer() {
  const root = useRegion();
  const { config, covered } = useScreen();
  const [feed, setFeed] = useState<Feed>();
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [revision, setRevision] = useState(0);
  const [fixed, setFixed] = useState(false);
  const original = config.layout;
  const edge = original.positions.status.enabled && config.edge !== "floating" ? config.edge : null;
  const layout = fixed && edge ? { ...original, positions: {
    ...original.positions, status: { ...original.positions.status, enabled: false }
  } } : original;
  useEffect(() => {
    let stale = false;
    const off = listen<boolean>("orbit://bar-active", e => {
      if (!stale) setFixed(e.payload);
    }, { target: label });
    void off.then(() => {
      if (!stale) return invoke("configure_desktop_bar", { edge });
    }).catch(e => { if (!stale) { setFixed(false); setMessage(String(e)); } });
    return () => { stale = true; void off.then(stop => stop()).catch(console.error); };
  }, [edge]);
  const session = useDesktopSession();
  const paused = session.paused || (covered && layout.avoidFullscreen);
  const source = layout.dockSource;
  const limit = layout.dockLimit;
  const group = paused || !layout.positions.dock.enabled || source === "windows" ? null :
    source === "group" ? layout.group || null : "";
  const tasks = !paused && layout.positions.tasks.enabled;
  const workspaces = !paused && (layout.positions.workspaces.enabled || tasks);
  const shelf = !paused && layout.positions.shelf.enabled;
  const reload = () => setRevision(n => n + 1);
  const report = (e: unknown) => setMessage(String(e));
  const action = (action: string, id?: string) => {
    void invoke("desktop_action", { action, id: id ?? null }).catch(report);
  };

  useEffect(() => {
    if (!shelf) return;
    const off = getCurrentWebviewWindow().onDragDropEvent(({ payload }) => {
      if (payload.type !== "drop") return;
      const point = payload.position.toLogical(window.devicePixelRatio);
      if (!document.elementFromPoint(point.x, point.y)?.closest(".scene-shelf-box")) return;
      void import("../shelf/store").then(({ addEntries }) => {
        addEntries("path", payload.paths);
      }).catch(report);
    });
    return () => { void off.then(fn => fn()).catch(console.error); };
  }, [shelf]);

  useEffect(() => {
    // Paused screens and layouts without a catalog feed still listen for
    // session/layout changes, but have no data to invalidate.
    if (group === null && !tasks && !workspaces) return;
    let disposed = false;
    let timer = 0;
    const refresh = () => {
      if (disposed) return;
      clearTimeout(timer);
      timer = window.setTimeout(reload, 120);
    };
    const events = ["layer-refresh"];
    if (group !== null) events.push("item-created", "item-updated", "item-deleted", "refresh-resources");
    if (tasks) events.push("tasks-changed");
    if (workspaces) events.push("plugin-state-updated");
    const offs = events.map(name => listen("orbit://" + name, refresh, { target: label }));
    return () => {
      disposed = true;
      clearTimeout(timer);
      offs.forEach(off => void off.then(stop => stop()).catch(console.error));
    };
  }, [group, tasks, workspaces]);

  useEffect(() => {
    let stale = false;
    if (group === null && !tasks && !workspaces) {
      setFeed(undefined);
      setError("");
      return;
    }
    invoke<Feed>("desktop_data", { group, source, limit, tasks, workspaces }).then(data => {
      if (stale) return;
      setError("");
      setFeed(data);
    }).catch(e => {
      if (!stale) { setFeed(undefined); setError(String(e)); }
    });
    return () => { stale = true; };
  }, [group, source, limit, tasks, workspaces, revision]);

  if (paused) return <div ref={root} className="orbit-scene desktop-layer"/>;
  return <div ref={root} className="orbit-scene desktop-layer" data-composition={layout.composition ?? config.base} data-effects={layout.effects}>
    <div className="scene-canvas">
      <Widgets key={session.generation} rightDesk={(layout.composition ?? config.base) === "右侧工作台"} layout={layout} shortcuts={group === null ? [] : feed?.items ?? []} renderIcon={item => <DockIcon item={item}/>}
        search={() => action("search")} openItem={id => action("item", id)}
        workspaces={feed?.workspaces ?? []} launch={id => action("launch", id)} openWorkspaces={() => action("workspaces")}
        pending={feed?.tasks ?? []} taskCount={feed?.taskCount ?? null} openShelf={id => action("shelf", id)} openTasks={id => action("tasks", id)}
        error={error} reload={reload} report={report}
        complete={task => invoke("save_local_task", { task: { ...task, completed: true } })}/>
    </div>
    {(message || error) && <button className="scene-error" role="alert" onClick={() => {
      setMessage("");
      if (error) reload();
    }}>{message || "桌面数据加载失败，点击重试"}</button>}
  </div>;
}

createRoot(document.getElementById("root")!).render(isBar ? <Bar/> : <Layer/>);
