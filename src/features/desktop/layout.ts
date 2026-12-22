export const widgets = { clock: "时钟", dock: "快捷启动", tasks: "任务清单", focus: "专注计时", shelf: "暂存架", workspaces: "工作区", media: "音乐", lyrics: "歌词", spectrum: "频谱", status: "状态栏" };
export const statusLabels = {
  search: "搜索", workspaces: "工作区", tasks: "任务", shelf: "暂存架", music: "音乐",
  cpu: "CPU", ram: "内存", battery: "电量", date: "日期", time: "时间"
};
export const statusKeys = Object.keys(statusLabels) as (keyof typeof statusLabels)[];
export const statusZones = { left: "左侧", center: "居中", right: "右侧", off: "隐藏" };
export type StatusParts = Record<keyof typeof statusLabels, keyof typeof statusZones>;
export const defaultStatus: StatusParts = {
  search: "left", workspaces: "left", tasks: "left", shelf: "off", music: "off",
  cpu: "right", ram: "right", battery: "right", date: "off", time: "right"
};
export const dockSources = { frequent: "收藏与常用", favorites: "仅收藏", recent: "最近使用", group: "指定分组", windows: "运行中窗口" };
export const spectrumStyles = { mirror: "镜像柱", gradient: "渐变柱", line: "细线" };
export const dockStyles = { auto: "跟随底板", bare: "悬浮", glass: "玻璃", reflection: "倒影" };
export const clockStyles = { wide: "横排星期", script: "手写叠字", digital: "数字秒钟", stack: "左对齐" };
export type Widget = keyof typeof widgets;
export const widgetIds = Object.keys(widgets) as Widget[];
export interface Placement {
  x: number;
  y: number;
  enabled: boolean;
  locked?: boolean;
  scale?: number;
  color?: string;
  panel?: boolean;
}
export interface Zone { x: number; y: number; w: number; h: number }
export const zoneLimit = 8;
export interface Layout {
  zones: Zone[];
  responsive?: boolean;
  composition?: Preset;
  foreground: string;
  panelOpacity: number;
  dockStyle: keyof typeof dockStyles;
  effects: boolean;
  illustration: boolean;
  positions: Record<Widget, Placement>;
  layers: Widget[]; // Back to front, including hidden widgets.
  snapEdges: boolean;
  snapCenters: boolean;
  type: "script" | "digital" | "wide" | "stack";
  spectrumStyle: keyof typeof spectrumStyles;
  panel: boolean;
  quietMedia: boolean;
  hideDock: boolean;
  hideStatus: boolean;
  statusWide: boolean;
  statusParts: StatusParts;
  avoidFullscreen: boolean;
  scale: number;
  shade: number;
  dockSource: keyof typeof dockSources;
  dockLimit: number;
  group: string;
  wallpaperProfile: string;
  mediaSource: string;
  showCover: boolean;
}
const position = (x: number, y: number, enabled = true) => ({ x, y, enabled });
function preset(type: Layout["type"], clock: Placement, dock: Placement, tasks: Placement, workspaces: Placement): Layout {
  const music = type === "script", column = type === "stack";
  return { type, zones: [], layers: [...widgetIds], snapEdges: true, snapCenters: true,
    foreground: "#ffffff", panelOpacity: type === "digital" ? 54 : 74, effects: true, illustration: true,
    dockStyle: music ? "reflection" : "auto",
    positions: { clock, dock, tasks, workspaces, focus: position(6, 24, false), shelf: position(95, 58, false),
      media: music ? position(50, 86) : position(type === "digital" ? 5 : 50, 65, false),
      lyrics: position(50, 73, false),
      spectrum: column ? { ...position(7, 76), color: "#ff478b" } : position(50, music ? 74 : 82, music),
      status: column ? position(6, 56) : position(0, 0, false) },
    spectrumStyle: column ? "line" : type === "digital" ? "gradient" : "mirror", panel: type === "digital",
    scale: 1, shade: music || column ? 8 : 20, dockSource: "frequent", dockLimit: 9, group: "", wallpaperProfile: "", mediaSource: "", showCover: false, quietMedia: true, hideDock: false, hideStatus: false, statusWide: false,
    statusParts: column ? { ...defaultStatus, cpu: "left", ram: "left", music: "off", date: "off", time: "off", battery: "off", search: "off", workspaces: "off", tasks: "off" } : { ...defaultStatus }, avoidFullscreen: true };
}
export const presets = {
  "居中留白": preset("wide", position(50, 43), position(50, 98), position(4, 44, false), position(96, 44, false)),
  "顶部手写": preset("script", position(50, 2), position(50, 96), position(5, 55, false), position(96, 54, false)),
  "右侧工作台": preset("digital", position(97, 2), position(50, 98), position(97, 32), position(97, 76)),
  "左侧纵列": preset("stack", position(7, 12), position(7, 90), position(6, 48, false), position(6, 75, false))
};
export type Preset = keyof typeof presets;
export type LayoutId = Preset | `custom-${string}`;
export const names = Object.keys(presets) as Preset[];
for (const name of names) presets[name].composition = name;
export const configKey = "orbitstart.desktop.v1";
export const ownerKey = "orbitstart.desktop.original-display";
export function configForDisplay(id: string) {
  return id && localStorage.getItem(ownerKey) !== id ? configKey + "." + id : configKey;
}
export const layoutChanged = "orbitstart:desktop-layout-changed";
export type BarEdge = "floating" | "top" | "bottom";
// This screen's Shell preference deliberately stays out of shared layouts.
export interface Config {
  active: LayoutId;
  layouts: Record<LayoutId, Layout>;
  personal: Partial<Record<LayoutId, { title: string; base: Preset }>>;
  bindings: Record<string, LayoutId>;
  edge: BarEdge;
}
export function layoutIds(config: Config) {
  return Object.keys(config.layouts) as LayoutId[];
}
export function layoutTitle(config: Config, id: LayoutId) {
  return config.personal[id]?.title ?? id;
}
function validPersonal(config: Config, id: string): id is `custom-${string}` {
  if (!/^custom-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) return false;
  const item = config.personal?.[id as LayoutId];
  return typeof item?.title === "string" && !!item.title.trim() && item.title.length <= 40 &&
    names.includes(item.base) && !!config.layouts?.[id as LayoutId];
}
function restoreLocal(layout: Layout, value: Layout) {
  // Pre-G5 layouts keep their original dock and wallpaper until explicitly reset.
  if (value.dockStyle === undefined) layout.dockStyle = "auto";
  if (value.illustration === undefined) {
    layout.illustration = false;
    for (const id of ["media", "spectrum", "status"] as const) {
      if (!value.positions?.[id]) layout.positions[id].enabled = false;
    }
  }
  restoreAppearance(layout, value);
  if (typeof value.group === "string") layout.group = value.group;
  if (typeof value.dockSource === "string" && Object.prototype.hasOwnProperty.call(dockSources, value.dockSource)) {
    layout.dockSource = value.dockSource;
  } else if (layout.group) layout.dockSource = "group";
  if (typeof value.wallpaperProfile === "string") layout.wallpaperProfile = value.wallpaperProfile.slice(0, 128);
  if (typeof value.mediaSource === "string" && value.mediaSource.length <= 512) layout.mediaSource = value.mediaSource;
}

// Resident windows retain one validated layout, regardless of library size.
export function loadScreen(key: string): { layout: Layout; edge: BarEdge; base: Preset } {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null") as Config | null;
    if (saved) {
      const id = saved.active;
      const base = validPersonal(saved, id) ? saved.personal[id]!.base : id;
      if (names.includes(base as Preset)) {
        const layout = structuredClone(presets[base as Preset]);
        if (saved.layouts?.[id]) restoreLocal(layout, saved.layouts[id]);
        return { layout, base: base as Preset, edge: saved.edge === "top" || saved.edge === "bottom" ? saved.edge : "floating" };
      }
    }
  } catch { /* Ignore stale preferences. */ }
  return { layout: structuredClone(presets[names[0]]), base: names[0], edge: "floating" };
}
export function loadConfig(key = configKey): Config {
  const result: Config = { active: names[0], layouts: structuredClone(presets), personal: {}, bindings: {}, edge: "floating" };
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null") as Config | null;
    if (!saved) return result;
    for (const id of Object.keys(saved.personal ?? {})) {
      if (!validPersonal(saved, id)) continue;
      const { title, base } = saved.personal[id]!;
      result.personal[id] = { title: title.trim(), base };
      result.layouts[id] = structuredClone(presets[base]);
    }
    const ids = layoutIds(result);
    if (ids.includes(saved.active)) result.active = saved.active;
    if (saved.edge === "top" || saved.edge === "bottom") result.edge = saved.edge;
    result.bindings = Object.fromEntries(Object.entries(saved.bindings ?? {}).filter(([, id]) => ids.includes(id)));
    for (const name of ids) {
      const value = saved.layouts?.[name];
      if (value) restoreLocal(result.layouts[name], value);
    }
  } catch { /* Ignore stale preferences. */ }
  return result;
}

function restoreAppearance(layout: Layout, value: Layout) {
  layout.responsive = value.responsive === true;
  if (Array.isArray(value.zones)) {
    layout.zones = value.zones.slice(0, zoneLimit).flatMap(z => {
      if (!z) return [];
      const { x, y, w, h } = z;
      return [x,y,w,h].every(Number.isFinite) && x >= 0 && y >= 0 && w > 0 && h > 0 &&
        x + w <= 1.000001 && y + h <= 1.000001 ? [{ x, y, w, h }] : [];
    });
  }
  if (value.composition && names.includes(value.composition)) layout.composition = value.composition;
  if (typeof value.foreground === "string" && /^#[0-9a-f]{6}$/i.test(value.foreground)) layout.foreground = value.foreground;
  if (Number.isInteger(value.panelOpacity) && value.panelOpacity >= 0 && value.panelOpacity <= 100) layout.panelOpacity = value.panelOpacity;
  if (typeof value.dockStyle === "string" && Object.prototype.hasOwnProperty.call(dockStyles, value.dockStyle)) layout.dockStyle = value.dockStyle;
  if (typeof value.effects === "boolean") layout.effects = value.effects;
  if (typeof value.illustration === "boolean") layout.illustration = value.illustration;
  if (typeof value.snapEdges === "boolean") layout.snapEdges = value.snapEdges;
  if (typeof value.snapCenters === "boolean") layout.snapCenters = value.snapCenters;
  if (Array.isArray(value.layers)) {
    const known = value.layers.filter(id => widgetIds.includes(id));
    layout.layers = Array.from(new Set([...known, ...widgetIds]));
  }
  if (typeof value.type === "string" && Object.prototype.hasOwnProperty.call(clockStyles, value.type)) layout.type = value.type;
  if (typeof value.spectrumStyle === "string" && Object.prototype.hasOwnProperty.call(spectrumStyles, value.spectrumStyle)) layout.spectrumStyle = value.spectrumStyle;
  if (Number.isInteger(value.dockLimit) && value.dockLimit >= 1 && value.dockLimit <= 16) layout.dockLimit = value.dockLimit;
  if (typeof value.panel === "boolean") layout.panel = value.panel;
  if (typeof value.quietMedia === "boolean") layout.quietMedia = value.quietMedia;
  if (typeof value.hideDock === "boolean") layout.hideDock = value.hideDock;
  if (typeof value.hideStatus === "boolean") layout.hideStatus = value.hideStatus;
  if (typeof value.showCover === "boolean") layout.showCover = value.showCover;
  if (typeof value.statusWide === "boolean") layout.statusWide = value.statusWide;
  for (const id of statusKeys) {
    const zone = value.statusParts?.[id];
    if (typeof zone === "string" && Object.prototype.hasOwnProperty.call(statusZones, zone)) layout.statusParts[id] = zone;
  }
  if (statusKeys.every(id => layout.statusParts[id] === "off")) layout.statusParts = { ...defaultStatus };
  if (typeof value.avoidFullscreen === "boolean") layout.avoidFullscreen = value.avoidFullscreen;
  if (Number.isFinite(value.scale) && value.scale >= 0.7 && value.scale <= 1.4) layout.scale = value.scale;
  if (Number.isFinite(value.shade) && value.shade >= 0 && value.shade <= 80) layout.shade = value.shade;
  for (const id of widgetIds) {
    const p = value.positions?.[id];
    if (p && typeof p.enabled === "boolean" && [p.x, p.y].every(n => Number.isFinite(n) && n >= 0 && n <= 100)) {
      const restored: Placement = { x: p.x, y: p.y, enabled: p.enabled };
      if (p.locked === true) restored.locked = true;
      if (typeof p.scale === "number" && p.scale >= .5 && p.scale <= 1.8) restored.scale = p.scale;
      if (typeof p.color === "string" && /^#[0-9a-f]{6}$/i.test(p.color)) restored.color = p.color;
      if (typeof p.panel === "boolean") restored.panel = p.panel;
      layout.positions[id] = restored;
    }
  }
}

export function shareLayout(layout: Layout): string {
  // Rebuild from known presentation fields. Never serialize stored bindings or resource paths.
  const safe = structuredClone(presets[names[0]]);
  restoreAppearance(safe, layout);
  const { group, dockSource, wallpaperProfile, mediaSource, ...appearance } = safe;
  return JSON.stringify({ format: "orbitstart.layout", version: 1, appearance });
}

export function parseLayout(input: string): Layout {
  if (!input.trim() || input.length > 32768) throw new Error("请粘贴 32 KB 内的布局内容");
  let shared;
  try { shared = JSON.parse(input); }
  catch { throw new Error("无法识别这段布局内容"); }
  if (shared?.format !== "orbitstart.layout" || shared.version !== 1) throw new Error("仅支持 OrbitStart 第 1 版布局");
  const value = shared.appearance;
  if (typeof value?.type !== "string" || !Object.prototype.hasOwnProperty.call(clockStyles, value.type)) {
    throw new Error("时钟样式无效");
  }
  for (const id of widgetIds) {
    const p = value.positions?.[id];
    if ((id === "shelf" || id === "focus" || id === "lyrics") && p === undefined) continue; // Optional additions to v1.
    if (!p || typeof p.enabled !== "boolean" || ![p.x,p.y].every(n => Number.isFinite(n) && n >= 0 && n <= 100)) {
      throw new Error(widgets[id] + "的位置或开关无效");
    }
  }
  const layout = structuredClone(presets[names[0]]);
  // Older exports did not describe a composition. Keep the receiving preset.
  delete layout.composition;
  restoreAppearance(layout, value);
  return layout;
}

// Called only for a new successful launch. Never start a host or control external software here.
export function applyWorkspaceLayout(workspaceId: string) {
  for (const key of Object.keys(localStorage)) {
    if (key !== configKey && !key.startsWith(configKey + ".desktop-layer-")) continue;
    const config = loadConfig(key);
    const active = config.bindings[workspaceId];
    if (!layoutIds(config).includes(active) || config.active === active) continue;
    localStorage.setItem(key, JSON.stringify({ ...config, active }));
    window.dispatchEvent(new CustomEvent(layoutChanged, { detail: key }));
  }
}

// Keep wallpaper bytes out of localStorage and the catalog snapshot.
export function wallpaper(name: LayoutId, file?: Blob | null, display = configKey): Promise<Blob | null> {
  const key = display === configKey ? name : display + ":" + name;
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("orbitstart.desktop", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("backgrounds");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction("backgrounds", file === undefined ? "readonly" : "readwrite");
      const store = tx.objectStore("backgrounds");
      if (file === null) store.delete(key);
      else if (file) store.put(file, key);
      const read = store.get(key);
      tx.oncomplete = () => resolve(read.result ?? null);
      tx.onabort = () => reject(tx.error);
      db.close();
    };
  });
}

function deleteDesktopDatabase(name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("请关闭其他桌面窗口后重试"));
  });
}

export async function clearDesktopFiles() {
  await Promise.all([deleteDesktopDatabase("orbitstart.desktop"), deleteDesktopDatabase("orbitstart.lyrics")]);
}
