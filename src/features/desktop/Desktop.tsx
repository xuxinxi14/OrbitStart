import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { axis, canMove, shiftLayer } from "./alignment";
import { splitGroupIds } from "../catalog/model";
import { useDesktopSession } from "../../desktop/sessionPower";
import { useMotionPolicy } from "../../motion";
import { ArrowLeft, Maximize, Minimize, SlidersHorizontal, PanelLeft, PanelRight, Minus, Check, Undo2 } from "lucide-react";
import { fitsPreview, reflow, zonesFor } from "./reflow";
import { AvoidZones, ZoneSettings } from "./AvoidZones";
import { DesktopOrb } from "./DesktopOrb";
import { freePosition, WidgetPicker } from "./WidgetPicker";
import { getAppWindow } from "../../desktop/windowControls";
import { hasNativeBridge, saveLocalTask } from "../../lib/native";
import type { OrbitGroup, OrbitItem, LocalTask } from "../../types";
import type { Workspace } from "../../components/Workspaces/types";
import { dockSources, configKey, defaultStatus, statusKeys, statusLabels, statusZones, type StatusParts, layoutChanged, loadConfig, layoutIds, layoutTitle, presets, wallpaper, widgetIds, widgets, type Layout, type LayoutId, type Preset, type Widget } from "./layout";
import { AppearancePanel, WidgetStyle } from "./AppearancePanel";
import { WallpaperControls } from "./WallpaperControls";
import { LayoutLibrary, LayoutPicker } from "./LayoutLibrary";
import { ComponentCost } from "./ComponentCost";
import { LayoutShare } from "./LayoutShare";
import { AudioPermission } from "./Spectrum";
import { Widgets } from "./Widgets";
import { PinLayer } from "./PinLayer";
import { TaskbarControl } from "./TaskbarControl";
import { profiles, setProfile, useProfile, type Profile } from "./performance";
import "./desktop.css";
import "./studio.css";

const sections = ["组件", "外观", "联动", "布局"] as const;

interface Props {
  items: OrbitItem[];
  initialPreset?: Preset;
  groups: OrbitGroup[];
  workspaces: Workspace[];
  tasks: LocalTask[] | null;
  error: string;
  reload: () => void;
  requestTasks: (enabled: boolean) => void;
  openWorkspaces: () => void;
  openShelf: (id?: string) => void;
  openTasks: (workspace?: string) => void;
  exit: () => void;
  launch: (id: string) => void;
  openItem: (item: OrbitItem) => void;
  renderIcon: (name: string) => ReactNode;
  search: () => void;
}

export default function Desktop(props: Props) {
  const performance = useProfile();
  const session = useDesktopSession();
  const { isPaused } = useMotionPolicy();
  const [storageKey, setStorageKey] = useState(configKey);
  const [config, setConfig] = useState(() => {
    const loaded=loadConfig();
    return props.initialPreset ? {...loaded,active:props.initialPreset} : loaded;
  });
  const [editing, setEditing] = useState(false);
  const [page, setPage] = useState<typeof sections[number] | "调整">("组件");
  const [left, setLeft] = useState(false);
  const [note, setNote] = useState("");
  const [drawing, setDrawing] = useState(false);
  const [trial, setTrial] = useState<{ kit?: string; base: Layout; draft: Layout; id?: Widget; mode: "add" | "plan" | "preview"; resized?: number }>();
  const [offer, setOffer] = useState<{base: Layout; id: Widget}>();
  const editor = useRef<HTMLElement>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [workspace, setWorkspace] = useState("");
  const [selected, setSelected] = useState<Widget | "">("");
  const [sources, setSources] = useState<string[]>([]);
  const [lyricControls, setLyricControls] = useState<HTMLDivElement | null>(null);
  const beforeEditing = useRef(config);
  const [message, setMessage] = useState("");
  const [background, setBackground] = useState<string | undefined>();
  const [revision, setRevision] = useState(0);
  const [full, setFull] = useState(false);
  const nativeFull = useRef(false);
  const canvas = useRef<HTMLDivElement>(null);
  const cancelDrag = useRef<(() => void) | null>(null);
  const vertical = useRef<HTMLDivElement>(null);
  const horizontal = useRef<HTMLDivElement>(null);
  const { active, layouts } = config;
  const original = layouts[active];
  const currentTrial = trial?.base === original ? trial : undefined;
  const previewing = currentTrial?.mode === "preview";
  const layout = currentTrial?.draft ?? original;
  const retry = offer?.base === original ? offer.id : undefined;
  const base = config.personal[active]?.base ?? active as Preset;
  const composition = layout.composition ?? base;
  const fixed = hasNativeBridge() && config.edge !== "floating" && layout.positions.status.enabled;
  const target = selected ? layout.positions[selected] : undefined;
  const movable = !!selected && canMove(layout, selected, fixed);
  const backward = selected && shiftLayer(layout, selected, -1, fixed);
  const forward = selected && shiftLayer(layout, selected, 1, fixed);
  useLayoutEffect(() => () => { cancelDrag.current?.(); }, [layout, editing, fixed, isPaused, storageKey, session.generation]);
  useEffect(() => {
    const refresh = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== storageKey) return;
      beforeEditing.current = loadConfig(storageKey);
      setConfig(beforeEditing.current);
    };
    window.addEventListener(layoutChanged, refresh);
    return () => window.removeEventListener(layoutChanged, refresh);
  }, [storageKey]);
  function selectDisplay(next: string) {
    if (next === storageKey) return;
    beforeEditing.current = loadConfig(next);
    setConfig(beforeEditing.current);
    setStorageKey(next);
    setSelected("");
    setPage("组件");
    setWorkspace("");
  }
  useEffect(() => {
    props.requestTasks(!isPaused && layout.positions.tasks.enabled);
    return () => props.requestTasks(false);
  }, [props.requestTasks, layout.positions.tasks.enabled, isPaused]);
  const report = (error: unknown) => setMessage(String(error));
  const update = (patch: Partial<Layout>) => setConfig(c => ({ ...c, layouts: {
    ...c.layouts, [c.active]: { ...c.layouts[c.active], ...patch }
  } }));
  const place = (id: Widget, patch: Partial<Layout["positions"][Widget]>) => {
    const positions = { ...layout.positions };
    // On the first manual move/lock, keep the other cards exactly where they
    // were rendered. From here on the normal percentage editor owns placement.
    const host = canvas.current;
    const manual = layout.responsive && (patch.x !== undefined || patch.locked);
    if (manual && host) {
      const bounds = host.getBoundingClientRect();
      host.querySelectorAll<HTMLElement>("[data-widget]").forEach(node => {
        const key = node.dataset.widget as Widget;
        if (!positions[key].locked && !(fixed && key === "status")) {
          const scale = Number(node.style.getPropertyValue("--auto-scale"));
          positions[key] = { ...positions[key], ...relativePosition(bounds,node.getBoundingClientRect()),
            ...(scale && scale !== (positions[key].scale ?? layout.scale) ? { scale } : {}) };
        }
      });
    }
    if (host && (patch.x !== undefined || patch.locked) && host.querySelector(`[data-stack][data-widget="${id}"]`)) {
      const area = host.getBoundingClientRect();
      host.querySelectorAll<HTMLElement>("[data-stack]").forEach(node => {
        const key = node.dataset.widget as Widget;
        positions[key] = { ...positions[key], ...relativePosition(area, node.getBoundingClientRect()) };
      });
    }
    positions[id] = { ...positions[id], ...patch };
    update({ positions, ...(manual ? { responsive:false } : {}) });
  };

  function inspect(id: Widget) {
    setSelected(id);
    setPage("调整");
    setNote("");
    const rect = canvas.current?.querySelector(`[data-widget="${id}"]`)?.getBoundingClientRect();
    if (rect) reveal(rect.left, rect.width);
  }

  function reveal(x: number, width: number) {
    const pane = editor.current?.getBoundingClientRect();
    if (!pane) return;
    const margin = pane.width + 16;
    if (left && x < margin && x + width <= window.innerWidth - margin) setLeft(false);
    if (!left && x + width > window.innerWidth - margin && x >= margin) setLeft(true);
  }

  function previewSet(kit: string, wanted: Widget[]) {
    if ((currentTrial && !currentTrial.kit) || !editing || isPaused) return;
    // Switching combinations always starts from the saved layout, never a scaled draft.
    const positions = structuredClone(original.positions);
    for (const id of original.layers) {
      const pos=positions[id];
      if (pos.locked || (id==="status" && fixed)) continue;
      const enable=wanted.includes(id);
      if (enable && !pos.enabled && !layout.panel && pos.panel === undefined &&
          ["focus","workspaces","tasks","shelf"].includes(id)) pos.panel=true;
      pos.enabled=enable;
    }
    setSelected("");
    setOffer(undefined);
    setNote("");
    setMessage("");
    setTrial({kit,base:original,mode:"plan",draft:{...original,positions}});
  }

  function toggleWidget(id: Widget, enabled: boolean, plan = false) {
    const current = layout.positions[id];
    const readable = ["tasks", "workspaces", "focus", "shelf", "media", "status"].includes(id);
    setOffer(undefined);
    if (enabled) {
      const item = { ...current, enabled, ...(readable && current.panel === undefined && !layout.panel ? { panel: true } : {}) };
      setTrial({ base: original, id, mode: plan ? "plan" : "add",
        draft: { ...layout, positions: { ...layout.positions, [id]: item } } });
    } else place(id, { enabled });
    setSelected(enabled ? id : "");
    setNote(!enabled ? `已收起「${widgets[id]}」，保留位置与设置。`
      : current.locked ? `已添加「${widgets[id]}」。位置已锁定，点它可解锁。`
      : `已添加「${widgets[id]}」。点它调整外观，拖动可移位。`);
  }

  useLayoutEffect(() => {
    const host = canvas.current;
    if (!currentTrial || !host || !editing || isPaused || previewing) return;
    const { id, mode } = currentTrial;
    const reject = (reason: string) => {
      setTrial(undefined);
      if (id && !layout.positions[id].locked) setOffer({base: original, id});
      setSelected("");
      setPage("组件");
      setNote(reason);
    };
    if (mode === "plan") {
      const plan = reflow(host, layout, fixed);
      if (!plan) return reject("没有找到合适的空位。请减少组件或调整避让区。");
      setTrial({ ...currentTrial, mode: "preview", draft: plan.result, resized: plan.resized });
      return;
    }
    if (!id) return;
    const node = host.querySelector<HTMLElement>(`[data-widget="${id}"]`);
    if (!node) return reject("暂时无法测量组件，请稍后重试。");
    const accept = () => { setTrial(undefined); update(layout); };
    if (id === "status" && fixed) return accept();
    const rect = node.getBoundingClientRect();
    const area = host.getBoundingClientRect();
    const initial = presets[composition].positions[id];
    const saved = layout.positions[id];
    const zones = zonesFor(host, layout);
    const conflict = zones.some(z => rect.left < z.right && rect.right > z.left && rect.top < z.bottom && rect.bottom > z.top);
    if (layout.responsive && fitsPreview(host,layout,fixed) && !conflict) return accept();
    if ((node.dataset.stack || saved.locked) && !conflict) return accept();
    const next = saved.locked ? null : freePosition(host, node, editor.current,
      saved.x === initial.x && saved.y === initial.y, zones);
    if (!next) return reject(saved.locked ? "锁定位置与避让区冲突，请调整避让区。" : `放不下「${widgets[id]}」。点击下方智能重排，可先预览再确认。`);
    setTrial(undefined);
    if (next.x !== rect.left || next.y !== rect.top) {
      place(id, relativePosition(area, new DOMRect(next.x, next.y, rect.width, rect.height)));
    } else update(layout);
    reveal(next.x, rect.width);
  }, [currentTrial, editing, fixed, isPaused]);

  function finishPreview(apply: boolean) {
    if (!currentTrial) return;
    if (apply && (!canvas.current || isPaused || !fitsPreview(canvas.current, layout, fixed))) {
      setMessage("组件尺寸已变化或发生重叠，请取消预览后重新排布。");
      return;
    }
    if (apply) update(layout);
    else if (currentTrial.id) setOffer({base: original, id: currentTrial.id});
    setSelected("");
    setNote(!apply ? "已取消预览，原布局保留。" : currentTrial.kit==="听歌"
      ? "播放音乐后自动显示。到「联动」选择播放器、配置歌词或允许频谱。"
      : "已应用重排。拖动组件可继续调整。");
    setTrial(undefined);
    setMessage("");
  }

  useEffect(() => {
    if (!editing) return;
    const escape = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.target instanceof HTMLSelectElement ||
        !(e.target === document.body || (e.target instanceof Element && e.target.closest(".orbit-scene")))) return;
      e.preventDefault();
      if (previewing) finishPreview(false);
      else if (drawing) setDrawing(false);
      else if (page === "调整" && !collapsed) setPage("组件");
      else setCollapsed(!collapsed);
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [editing, collapsed, page, drawing, currentTrial]);

  // Keep deleted backgrounds available to Undo until the edit session ends.
  const backgrounds = useMemo(() => ({
    known: new Set<LayoutId>(), pending: new Set<LayoutId>(),
    flush() {
      for (const id of this.pending) void wallpaper(id, null, storageKey).catch(console.error);
      this.pending.clear();
    }
  }), [storageKey]);
  useEffect(() => () => backgrounds.flush(), [backgrounds]);
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(config));
      const current = new Set(Object.keys(config.personal) as LayoutId[]);
      for (const id of backgrounds.known) if (!current.has(id)) backgrounds.pending.add(id);
      for (const id of current) backgrounds.pending.delete(id);
      backgrounds.known = current;
      if (!editing) backgrounds.flush();
    } catch { setMessage("无法保存桌面布局，请检查本机存储空间"); }
  }, [config, storageKey, editing, backgrounds]);

  useEffect(() => {
    let cancelled = false;
    let url = "";
    setBackground(undefined);
    if (isPaused) return;
    wallpaper(active, undefined, storageKey).then(file => {
      if (!cancelled) {
        if (file) url = URL.createObjectURL(file);
        setBackground(url);
      }
    }).catch(error => { if (!cancelled) { setBackground(""); report(error); } });
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url); };
  }, [active, revision, storageKey, isPaused]);

  async function changeWallpaper(file: File | null) {
    try {
      if (file) {
        if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 24 * 1024 * 1024) {
          throw new Error("请选择 24 MB 以内的 JPG、PNG 或 WebP 图片");
        }
        const image = await createImageBitmap(file);
        const pixels = image.width * image.height;
        image.close();
        if (pixels > 34000000) throw new Error("图片尺寸过大，请使用 3400 万像素以内的壁纸");
      }
      await wallpaper(active, file, storageKey);
      setRevision(r => r + 1);
      setMessage("");
    } catch (error) { report(error); }
  }

  useEffect(() => {
    const sync = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", sync);
    return () => {
      document.removeEventListener("fullscreenchange", sync);
      if (nativeFull.current) void getAppWindow()?.setFullscreen(false).catch(console.error);
      if (document.fullscreenElement) void document.exitFullscreen().catch(console.error);
    };
  }, []);

  async function toggleFull() {
    try {
      const win = hasNativeBridge() ? getAppWindow() : null;
      if (win) {
        await win.setFullscreen(!full);
        nativeFull.current = !full;
        setFull(!full);
      } else if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch (e) { report(e); }
  }

  function relativePosition(area: DOMRect, rect: DOMRect) {
    const ratio = (offset: number, travel: number) => travel <= 0 ? 0 : Math.max(0, Math.min(100, 100 * offset / travel));
    return { x: ratio(rect.left - area.left, area.width - rect.width), y: ratio(rect.top - area.top, area.height - rect.height) };
  }

  function movement(node: HTMLElement, id: Widget, snap: boolean) {
    const host = canvas.current!;
    const area = host.getBoundingClientRect();
    const rect = node.getBoundingClientRect();
    const others = snap ? Array.from(host.querySelectorAll<HTMLElement>("[data-widget]"))
      .filter(peer => peer !== node && !(fixed && peer.dataset.widget === "status"))
      .map(peer => peer.getBoundingClientRect()) : [];
    const start = layout.responsive || node.dataset.stack ? relativePosition(area, rect) : layout.positions[id];
    return {
      start,
      travelX: Math.max(0, area.width - rect.width),
      travelY: Math.max(0, area.height - rect.height),
      x: axis(start.x, area.width, rect.width, others.map(r => [r.left - area.left, r.right - area.left]), layout),
      y: axis(start.y, area.height, rect.height, others.map(r => [r.top - area.top, r.bottom - area.top]), layout)
    };
  }

  function nudge(e: KeyboardEvent<HTMLDivElement>) {
    const node = e.target;
    if (!editing || !canvas.current || cancelDrag.current || !(node instanceof HTMLElement) ||
        e.altKey || e.ctrlKey || e.metaKey || e.nativeEvent.isComposing) return;
    const id = node.dataset.widget as Widget | undefined;
    if (!id || !widgetIds.includes(id) || !canMove(layout, id, fixed)) return;
    const dx = Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft");
    const dy = Number(e.key === "ArrowDown") - Number(e.key === "ArrowUp");
    if (!dx && !dy) return;
    e.preventDefault();
    e.stopPropagation();
    const step = e.shiftKey ? 10 : 1;
    const move = movement(node, id, false);
    place(id, { x: move.x(dx * step, false).value, y: move.y(dy * step, false).value });
  }

  function drag(e: PointerEvent<HTMLElement>, id: Widget) {
    const node = e.currentTarget;
    if (!editing || !canvas.current || e.button !== 0 || !e.isPrimary || cancelDrag.current) return;
    node.focus({ preventScroll: true });
    setSelected(id);
    if (!canMove(layout, id, fixed)) return;
    const move = movement(node, id, layout.snapCenters || layout.snapEdges);
    const start = move.start;
    const { pointerId, clientX, clientY } = e;
    const lineX = vertical.current!;
    const lineY = horizontal.current!;
    function finish() {
      node.onpointermove = node.onpointerup = node.onlostpointercapture = node.onpointercancel = null;
      if (node.hasPointerCapture(pointerId)) node.releasePointerCapture(pointerId);
      node.style.removeProperty("translate");
      lineX.hidden = lineY.hidden = true;
      cancelDrag.current = null;
    }
    node.setPointerCapture(pointerId);
    cancelDrag.current = finish;
    let x = start.x, y = start.y;
    node.onpointermove = ev => {
      if (ev.pointerId !== pointerId) return;
      const nextX = move.x(ev.clientX - clientX, !ev.altKey);
      const nextY = move.y(ev.clientY - clientY, !ev.altKey);
      x = nextX.value;
      y = nextY.value;
      // Keep the transient drag separate from React's saved placement. A
      // display/layout change can cancel it without restoring stale styles.
      node.style.translate = `${(x - start.x) * move.travelX / 100}px ${(y - start.y) * move.travelY / 100}px`;
      lineX.hidden = nextX.guide === undefined;
      lineY.hidden = nextY.guide === undefined;
      if (!lineX.hidden) lineX.style.left = nextX.guide + "px";
      if (!lineY.hidden) lineY.style.top = nextY.guide + "px";
    };
    node.onpointercancel = node.onlostpointercapture = ev => {
      if (ev.pointerId === pointerId) cancelDrag.current?.();
    };
    node.onpointerup = ev => {
      if (ev.pointerId !== pointerId) return;
      finish();
      if (x !== start.x || y !== start.y) place(id, { x, y });
    };
  }

  const shortcuts = useMemo(() => {
    const source = layout.dockSource;
    if (!layout.positions.dock.enabled || source === "windows") return [];
    const time = (item: OrbitItem) => Number(item.lastLaunchedAt) || 0;
    const matches = props.items.filter(i => {
      if (source === "favorites") return i.favorite;
      if (source === "recent") return time(i) > 0;
      if (source === "group") return !!layout.group && splitGroupIds(i.group).includes(layout.group);
      return true;
    });
    return matches.sort((a, b) => {
      const primary = source === "recent" ? time(b) - time(a) : source === "favorites" ? 0 :
        Number(!!b.favorite) - Number(!!a.favorite) || b.launchCount - a.launchCount;
      return primary || (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.title.localeCompare(b.title);
    }).slice(0, layout.dockLimit);
  }, [props.items, layout.group, layout.dockSource, layout.dockLimit, layout.positions.dock.enabled]);
  const pending = useMemo(() => {
    let pin = "";
    try {
      const ws = localStorage.getItem("orbitstart.workspace.last.v1");
      if (ws) pin = localStorage.getItem("orbitstart.workspace.next.v1."+ws) ?? "";
    } catch { /* Keep deadline order. */ }
    return (props.tasks ?? []).filter(t => !t.completed).sort((a,b) =>
      Number(b.id===pin)-Number(a.id===pin) ||
      (a.dueDate ?? "9999-99-99").localeCompare(b.dueDate ?? "9999-99-99") || b.createdAt - a.createdAt);
  },[props.tasks]);
  const combinations: [string, Widget[], string][] = [
    ["清爽",["clock","dock"],"时钟与启动栏"],
    ["专注写作",["clock","dock","tasks","workspaces","focus"],"任务、计时与工作区"],
    ["听歌",["clock","dock","media","lyrics","spectrum"],"播放、歌词与频谱"],
    ["工作台",["clock","dock","tasks","workspaces","focus","shelf","status"],"写作、暂存架与状态栏"]
  ];
  const kitButtons = combinations.map(([label, ids, hint]) =>
    <button key={label} type="button" aria-label={label} title={hint} aria-pressed={currentTrial?.kit===label}
      onClick={()=>previewSet(label,ids)}>{label}{!previewing && <small>{hint}</small>}</button>);
  return <section className="orbit-scene" data-editing={editing} data-preview={previewing} data-composition={composition} data-effects={layout.effects && !isPaused} aria-label="我的桌面">
    {background === "" && !isPaused && layout.illustration && composition === "居中留白" &&
      <div className="scene-dawn" aria-hidden="true"/>}
    {background === "" && !isPaused && layout.illustration && (composition === "顶部手写" || composition === "左侧纵列") &&
      <div className="scene-illustration" aria-hidden="true">
        {composition === "顶部手写" && layout.effects && <><i/><i/><i/><i/><i/><i/></>}
      </div>}
    {background && <img className="scene-bg" src={background} alt="" />}
    <div className="scene-shade" style={{ opacity: layout.shade / 100 }} />
    <div ref={canvas} className={"scene-canvas" + (editing ? " editing" : "")} data-edge={fixed ? config.edge : undefined}
      onKeyDown={editing && !previewing ? nudge : undefined}>
      {!isPaused && <Widgets previewMusic={currentTrial?.kit==="听歌"} key={session.generation} rightDesk={composition === "右侧工作台"} layout={fixed ? { ...layout, statusWide: true, hideStatus: false } : layout} drag={editing ? (previewing ? () => {} : drag) : undefined} shortcuts={shortcuts} onSources={editing ? setSources : undefined} lyricControls={lyricControls}
        selected={selected} selectWidget={previewing ? undefined : inspect}
        renderIcon={item => props.renderIcon(item.icon)} search={props.search}
        openItem={id => { const item = shortcuts.find(item => item.id === id); if (item) props.openItem(item); }}
        workspaces={props.workspaces} launch={props.launch} openWorkspaces={props.openWorkspaces}
        pending={pending} taskCount={props.tasks ? pending.length : null} openShelf={props.openShelf} openTasks={props.openTasks}
        error={props.error} reload={props.reload} report={report}
        complete={task => saveLocalTask({ ...task, completed: true })}/>}
      {editing && <>
        <div hidden aria-hidden="true" ref={vertical} className="scene-guide vertical"/>
        <div hidden aria-hidden="true" ref={horizontal} className="scene-guide horizontal"/>
      </>}
    </div>
    {editing && !collapsed && (drawing || page === "布局") &&
      <AvoidZones key={String(drawing)} zones={layout.zones} drawing={drawing} finish={zone => {
        if (zone) update({ zones: [...layout.zones, zone] });
        setDrawing(false);
      }}/>}
    <DesktopOrb editing={editing} collapsed={collapsed} expand={() => setCollapsed(false)}>
      <LayoutPicker config={config} setConfig={setConfig}/>
      <button data-close-orb onClick={() => {
        beforeEditing.current = config;
        setLeft(composition === "右侧工作台");
        setEditing(true);
        setSelected("");
        setNote("");
        setPage("组件");
        setCollapsed(false);
      }}><SlidersHorizontal size={16}/>编辑布局</button>
      <button data-close-orb onClick={toggleFull}>{full ? <Minimize size={16}/> : <Maximize size={16}/>}{full ? "退出全屏" : "全屏"}</button>
      {hasNativeBridge() && <PinLayer empty={!widgetIds.some(id => layout.positions[id].enabled)} report={report}
        onDisplay={selectDisplay}/>}
      <button onClick={props.exit}><ArrowLeft size={16}/>返回工作台</button>
    </DesktopOrb>
    {previewing && <div className="reflow-preview" role="group" aria-label="重排预览">
      {currentTrial.kit ? <div className="kit-switch" role="group" aria-label="切换预览组合">{kitButtons}</div> : <strong>重排预览</strong>}
      <span title={widgetIds.filter(id => layout.positions[id].scale !== original.positions[id].scale)
        .map(id => widgets[id] + " " + Math.round(100 * (layout.positions[id].scale ?? layout.scale)) + "%").join("、")}>
        {widgetIds.filter(id => layout.positions[id].enabled).length} 个组件 · {currentTrial.resized ? "缩小 " + currentTrial.resized + " 个" : "保持尺寸"} · 锁定项不动{layout.responsive && " · 随内容调整"}
      </span>
      <button onClick={() => finishPreview(false)}>取消预览</button>
      <button autoFocus onClick={() => finishPreview(true)}>确认重排</button>
    </div>}
    {editing && !collapsed && !drawing && !previewing && <aside className="scene-editor desk-studio" aria-label="桌面编辑器" ref={editor} data-left={left}>
      <header>
        <strong title={layoutTitle(config, active)}>{layoutTitle(config, active)}</strong>
        <button aria-label="面板换边" title="面板换边" onClick={() => setLeft(!left)}>
          {left ? <PanelRight size={16}/> : <PanelLeft size={16}/>}
        </button>
        <button title="收起设置 · Esc" aria-label="收起设置" onClick={() => setCollapsed(true)}><Minus size={17}/></button>
      </header>
      <nav aria-label="编辑分类">{sections.map(tab => <button key={tab} aria-pressed={page === tab || (tab === "组件" && page === "调整")}
        onClick={() => { setPage(tab); setNote(""); }}>{tab}</button>)}</nav>
      <div className="studio-body" key={page + (page === "调整" ? selected : "")}>
        {page === "组件" && <div className="scene-kits" role="group" aria-label="预览组件组合">
          <p>快捷组合 · 先预览，保留锁定和避让区</p>
          <div>{kitButtons}</div>
        </div>}
        {page === "组件" && <WidgetPicker layout={layout} note={note} selected={selected}
          choose={id => layout.positions[id].enabled ? inspect(id) : toggleWidget(id, true)}/>}
        {page === "调整" && selected && target && <>
          <button className="studio-back" onClick={() => setPage("组件")}><ArrowLeft size={14}/>所有组件</button>
          <h3>{widgets[selected]}</h3>
          <p>{target.locked ? "已锁定位置与层级。解除锁定后可移动。" : !movable ? "状态栏已固定。选择桌面悬浮后可拖动。" : "拖动摆放，按住 Alt 暂停吸附。选中桌面组件后可用方向键微调。"}</p>
          <section className="studio-block">
            {(selected === "clock" || selected === "dock" || selected === "spectrum") &&
              <WidgetStyle id={selected} layout={layout} update={update}/>}
            {!(selected === "status" && fixed) && <label>{widgets[selected]}大小<input type="range" min=".5" max="1.8" step=".05" value={target.scale ?? layout.scale}
              onChange={e => place(selected, { scale: Number(e.target.value) })}/></label>}
            {!(selected === "spectrum" && layout.spectrumStyle === "gradient") &&
              <label>前景<input type="color" value={target.color ?? layout.foreground} onChange={e => place(selected, { color: e.target.value })}/></label>}
            {selected === "dock" && layout.dockStyle !== "auto"
              ? <span>选择「启动栏外观 → 跟随底板」后可独立调整底板</span>
              : <label><input type="checkbox" checked={target.panel ?? layout.panel} onChange={e => place(selected, { panel: e.target.checked })}/>独立底板</label>}
            {!(selected === "status" && fixed) && <label><input type="checkbox" checked={!!target.locked} onChange={e => place(selected, { locked: e.target.checked })}/>锁定位置与层级</label>}
            <button onClick={() => place(selected, { scale: undefined, panel: undefined, color: undefined })}>跟随整体外观</button>
          </section>
          <section className="studio-block">
            <div className="studio-actions">
                {target.enabled && !(selected === "status" && fixed) && <>
                  <button disabled={!backward} onClick={() => backward && update({ layers: backward })}>后移一层</button>
                  <button disabled={!forward} onClick={() => forward && update({ layers: forward })}>前移一层</button>
                  {movable && <button title="点击后用方向键微调，按住 Shift 每次移动 10 像素"
                    onClick={() => canvas.current?.querySelector<HTMLElement>(`[data-widget="${selected}"]`)?.focus({ preventScroll: true })}>
                    聚焦微调 · 方向键 1 px / Shift 10 px</button>}
                </>}
            </div>
            <button onClick={() => { toggleWidget(selected, false); setPage("组件"); }}>从桌面移除{widgets[selected]}</button>
          </section>
          {selected === "dock" && <section className="studio-block">
            <label><input type="checkbox" checked={layout.hideDock} onChange={e => update({ hideDock: e.target.checked })}/>悬停显示启动栏</label>
            {layout.positions.dock.enabled && <>
              <label>启动栏来源<select value={layout.dockSource} onChange={e => {
                const dockSource = e.target.value as Layout["dockSource"];
                const group = layout.group || props.groups.find(g => g.id !== "all")?.id || "";
                update({ dockSource, ...(dockSource === "group" ? { group } : {}) });
              }}>
                {Object.entries(dockSources).map(([key, name]) =>
                  <option key={key} value={key} disabled={key === "windows" && !hasNativeBridge()}>{name}</option>)}
              </select></label>
              {layout.dockSource === "group" && <select aria-label="启动栏资源分组" value={layout.group} onChange={e => update({ group: e.target.value })}>
                {!props.groups.some(g => g.id === layout.group) && <option value={layout.group}>请选择可用分组</option>}
                {props.groups.filter(g => g.id !== "all").map(g => <option key={g.id} value={g.id}>{g.title}</option>)}
              </select>}
              <label>图标上限 {layout.dockLimit}<input type="range" min="1" max="16" step="1" value={layout.dockLimit}
                onChange={e => update({ dockLimit: Number(e.target.value) })}/></label>
            </>}
          </section>}
          {selected === "status" && <section className="studio-block">
            {!fixed && <label><input type="checkbox" checked={layout.hideStatus} onChange={e => update({ hideStatus: e.target.checked })}/>悬停显示状态栏</label>}
            {layout.positions.status.enabled && <details className="status-config">
              <summary>状态栏位置与内容{fixed && (config.edge === "top" ? " · 顶部占位" : " · 底部占位")}</summary>
              <div>
                {hasNativeBridge() && <label>此屏常驻时
                  <select value={config.edge} onChange={e => setConfig({ ...config, edge: e.target.value as typeof config.edge })}>
                    <option value="floating">桌面悬浮</option>
                    <option value="top">顶部占位</option>
                    <option value="bottom">底部占位</option>
                  </select>
                </label>}
                {fixed ? <span>此屏所有布局共用。启用状态栏时会增加一个窗口，占用 40 个逻辑像素，最大化窗口会为它留出空间。</span> :
                  <label><input type="checkbox" checked={layout.statusWide} onChange={e => update({ statusWide: e.target.checked })}/>铺满横向空间</label>}
                <button onClick={() => update({ statusWide: false, statusParts: { ...defaultStatus } })}>还原分区</button>
              </div>
              <div>{statusKeys.map(id => <label key={id}>{statusLabels[id]}
                <select value={layout.statusParts[id]} onChange={e => {
                  const parts: StatusParts = { ...layout.statusParts, [id]: e.target.value };
                  if (statusKeys.every(key => parts[key] === "off")) return setMessage("状态栏需保留一项内容，也可直接关闭状态栏组件");
                  update({ statusParts: parts });
                }}>
                  {Object.entries(statusZones).map(([value, title]) => <option key={value} value={value}>{title}</option>)}
                </select>
              </label>)}</div>
            </details>}
          </section>}
          {["lyrics", "media", "spectrum", "workspaces"].includes(selected) &&
            <button onClick={() => setPage("联动")}>打开联动设置</button>}
          <button onClick={() => setPage("外观")}>调整整体外观</button>
        </>}
        {page === "外观" && <>
          <AppearancePanel layout={layout} base={base} toggleSpectrum={enabled => toggleWidget("spectrum", enabled)}
            composition={composition} update={update} background={!!background}
            reset={() => {
              const { group, dockSource, wallpaperProfile, mediaSource } = layout;
              update({ ...structuredClone(presets[base]), group, dockSource, wallpaperProfile, mediaSource });
              setSelected("");
            }}/>
          <section className="studio-block">
            <h4>空闲显示</h4>
            <label title="没有播放源时隐藏音乐与歌词，未授权时隐藏频谱。编辑时仍可调整。"><input type="checkbox" checked={layout.quietMedia} onChange={e => update({ quietMedia: e.target.checked })}/>空闲时收起音乐组件</label>
          </section>
          <section className="studio-block">
            <h4>壁纸与缩放</h4>
            <label className="scene-upload">本地壁纸<input aria-label="本地壁纸" type="file" accept="image/png,image/jpeg,image/webp" onChange={e => {
              const file = e.target.files?.[0]; if (file) void changeWallpaper(file); e.target.value = "";
            }}/></label>
            {background && <button onClick={() => void changeWallpaper(null)}>移除壁纸</button>}
            <label>整体大小<input type="range" min=".7" max="1.4" step=".05" value={layout.scale} onChange={e => update({ scale: Number(e.target.value) })}/></label>
            <label>压暗<input type="range" min="0" max="80" value={layout.shade} onChange={e => update({ shade: Number(e.target.value) })}/></label>
          </section>
        </>}
        {page === "联动" && <>
          <section className="studio-block">
            <h4>工作区</h4>
            <p>启动工作区后自动切换到指定布局。{!props.workspaces.length && "请先创建并启用工作区。"}</p>
            {props.workspaces.length > 0 && <>
              <select aria-label="联动工作区" value={workspace} onChange={e => setWorkspace(e.target.value)}>
                <option value="">工作区联动…</option>
                {props.workspaces.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
              {workspace && <label>启动成功后<select aria-label="启动后切换布局" value={config.bindings[workspace] ?? ""}
                onChange={e => {
                  const bindings = { ...config.bindings };
                  if (e.target.value) bindings[workspace] = e.target.value as LayoutId;
                  else delete bindings[workspace];
                  setConfig({ ...config, bindings });
                }}>
                <option value="">保持当前布局</option>
                {layoutIds(config).map(id => <option key={id} value={id}>{layoutTitle(config, id)}</option>)}
              </select></label>}
            </>}
          </section>
          <section className="studio-block">
            <h4>音乐与歌词</h4>
            <p>先在组件中添加音乐、歌词或频谱。系统播放器和音频授权仅在 Windows 客户端可用。</p>
            {hasNativeBridge() && (layout.positions.media.enabled || layout.positions.lyrics.enabled || (layout.positions.status.enabled && layout.statusParts.music !== "off")) &&
              <label title="按应用固定播放器。同一浏览器的多个标签页由系统选择，频谱仍跟随整个播放设备。">播放器
                <select aria-label="音乐播放器" value={layout.mediaSource} onChange={e => update({ mediaSource: e.target.value })}>
                  <option value="">跟随系统</option>
                  {layout.mediaSource && !sources.includes(layout.mediaSource) &&
                    <option value={layout.mediaSource}>{layout.mediaSource}（未连接）</option>}
                  {sources.map(id => <option key={id} value={id} title={id}>{id.replace(/_[a-z0-9]+!.+$/i, "")}</option>)}
                </select>
              </label>}
            {hasNativeBridge() && layout.positions.media.enabled &&
              <label title="仅使用播放器提供的缩略图，没有封面时显示文字">
                <input type="checkbox" checked={layout.showCover} onChange={e => update({ showCover: e.target.checked })}/>专辑封面
              </label>}
            {layout.positions.lyrics.enabled && <div className="scene-lyric-panel" ref={setLyricControls}/>}
            {hasNativeBridge() && <AudioPermission visible={layout.positions.spectrum.enabled} report={report}/>}
          </section>
          {hasNativeBridge() && <section className="studio-block">
            <h4>显示与性能</h4>
            <label title="全屏幕共用。低电量、省电模式及远程桌面下自动降至轻量，不会开启任何组件。">
              性能<select aria-label="桌面性能" value={performance} onChange={e => {
                try { setProfile(e.target.value as Profile); } catch (error) { report(error); }
              }}>
                {Object.entries(profiles).map(([id, p]) => <option key={id} value={id}>{p.label} · 频谱 {p.fps} 帧 · 监控 {p.sampleMs / 1000} 秒</option>)}
              </select>
            </label>
            <ComponentCost layout={layout} fixed={fixed} profile={performance}/>
            <label title="此屏有其他应用在前台全屏时，暂停该屏常驻组件">
              <input type="checkbox" checked={layout.avoidFullscreen} onChange={e => update({ avoidFullscreen: e.target.checked })}/>全屏时暂停组件</label>
            <TaskbarControl/>
            <WallpaperControls key={storageKey + active} profile={layout.wallpaperProfile} setProfile={wallpaperProfile => update({ wallpaperProfile })}/>
          </section>}
        </>}
        {page === "布局" && <>
          <ZoneSettings zones={layout.zones} draw={() => setDrawing(true)}
            remove={index => update({ zones: layout.zones.filter((_,i) => i !== index) })}/>
          <section className="studio-block">
            <h4>个人布局</h4>
            <p>先另存副本，再尝试新搭配。切换布局可从悬浮球进入。</p>
            <LayoutLibrary key={storageKey + active} config={config} setConfig={setConfig} storageKey={storageKey}/>
          </section>
          <section className="studio-block">
            <h4>拖动对齐</h4>
            {layout.responsive && <p>智能重排已开启，窗口或内容变化时会自动调整。手动移动或锁定组件后改为自由摆放。</p>}
            <label title="拖动时对齐画布与其他组件的边缘，按 Alt 临时关闭吸附">
              <input type="checkbox" checked={layout.snapEdges} onChange={e => update({ snapEdges: e.target.checked })}/>边缘吸附</label>
            <label title="拖动时对齐画布与其他组件的中心线，按 Alt 临时关闭吸附">
              <input type="checkbox" checked={layout.snapCenters} onChange={e => update({ snapCenters: e.target.checked })}/>中心吸附</label>
          </section>
          <section className="studio-block">
            <h4>分享与导入</h4>
            <LayoutShare key={storageKey + active} layout={layout} active={layoutTitle(config, active)} edge={config.edge} apply={update}/>
          </section>
        </>}
      </div>
      <footer>
        {page === "组件" && <button className="reflow-start" data-retry={!!retry}
          title={retry ? "尝试加入" + widgets[retry] + "，确认前不保存" : "重新安排可移动组件，确认前不保存"}
          onClick={() => retry ? toggleWidget(retry,true,true) : setTrial({base:original,draft:layout,mode:"plan"})}>
          智能重排</button>}
        <button title="恢复进入编辑时的组件与联动，保留壁纸和权限选择" onClick={() => {
          setConfig(beforeEditing.current);
          setEditing(false);
        }}><Undo2 size={14}/>撤销布局</button>
        <button className="studio-done" onClick={() => setEditing(false)}><Check size={15}/>完成布局</button>
      </footer>
    </aside>}
    {message && <button role="alert" className="scene-error" onClick={() => setMessage("")}>{message} ×</button>}
  </section>;
}
