import { useEffect, useState, type CSSProperties } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export type HostMode = "bottomLayer" | "shellOwned" | "tempOverlay";
export type LayoutMode = "grid" | "free";
export type IconSize = "small" | "medium" | "large" | "xlarge";
export type DockScope = "global" | "perDesktop";
export type DockPosition = "bottom" | "left" | "right" | "top";
export type OrbMode = "autoDim" | "autoHide" | "always";
export type WallpaperSource = "system" | "local_image" | "wallpaper_engine" | "solid";
export type TransferMode = "copy" | "move" | "reference";
export type ConflictPolicy = "ask" | "keepBoth" | "skip" | "overwrite";

export interface OrbitDockSettings {
  enabled: boolean;
  scope: DockScope;
  position: DockPosition;
  iconSizePx: number;
  autoHide: boolean;
  magnification: boolean;
  showThisPc: boolean;
  showRecycleBin: boolean;
}

export interface DockResourceItem {
  id: string;
  resourceId: string;
  title: string;
  kind: string;
  icon: string;
  target: string;
}

export type DockEntry =
  | ({ type: "item" } & DockResourceItem)
  | { type: "folder"; id: string; name: string; items: DockResourceItem[] };

export interface DockCatalogGroup {
  id: string;
  title: string;
  icon: string;
}

export interface DockCatalogItem {
  id: string;
  title: string;
  subtitle: string;
  kind: string;
  groupId: string;
  target: string;
  icon: string;
  favorite: boolean;
}

export interface DockCatalogSnapshot {
  groups: DockCatalogGroup[];
  items: DockCatalogItem[];
}

export interface RectSnapshot {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface DesktopWallpaperConfig {
  source: WallpaperSource;
  localPath: string | null;
  position: string;
  backgroundColor: string;
  weProjectJson: string | null;
  weTitle: string | null;
  weKind: string | null;
  weWorkshopId: string | null;
  wePreviewPath: string | null;
}

export interface ActiveWallpaperView {
  source: WallpaperSource;
  position: string;
  backgroundColor: string;
  imageKey: string;
  summary: string;
  localPath: string | null;
  weTitle: string | null;
  weKind: string | null;
  weProjectJson: string | null;
  weWorkshopId: string | null;
  error: string | null;
}

export interface WallpaperImagePayload {
  imageKey: string;
  dataUrl: string | null;
  error: string | null;
}

export interface DesktopMeta {
  id: string;
  name: string;
  description: string;
  folder: string;
  status: "active" | "archived";
  isPinned: boolean;
  sortOrder: number;
  offline: boolean;
  offlineReason: string | null;
  itemCount: number;
  wallpaper: DesktopWallpaperConfig;
  wallpaperSummary: string;
  lastUsedAt: number;
}

export interface DesktopItemView {
  id: string;
  name: string;
  path: string;
  isDir: boolean;
  isRef: boolean;
  missing: boolean;
  ext: string;
  sizeBytes: number;
  modifiedMs: number;
  x: number;
  y: number;
  iconDataUrl: string | null;
}

export type TodoThemeStyle = "glass" | "minimal" | "paper" | "galaxy";
export type TodoFilterId = "open" | "today" | "important" | "late" | "done" | "all";
export type TodoSortMode = "smart" | "manual" | "priority" | "due" | "created";
export type MonitorLayout = "card" | "row" | "compact";

export interface DesktopTodoSettings {
  enabled: boolean;
  opacity: number;
  fontSizePx: number;
  widthPx: number;
  maxHeightPx: number;
  themeStyle: TodoThemeStyle;
  defaultFilter: TodoFilterId;
  sortMode: TodoSortMode;
  showProgress: boolean;
  showQuickAdd: boolean;
  showCompleted: boolean;
  showPriority: boolean;
  showDueDate: boolean;
  showTags: boolean;
  showDetails: boolean;
  locked: boolean;
  collapsed: boolean;
  x?: number | null;
  y?: number | null;
}

export interface DesktopMonitorSettings {
  enabled: boolean;
  showCpu: boolean;
  showMemory: boolean;
  showGpu: boolean;
  showMemoryDetail: boolean;
  showBars: boolean;
  opacity: number;
  textOpacity: number;
  fontSizePx: number;
  layout: MonitorLayout;
  refreshMs: number;
  locked: boolean;
  x?: number | null;
  y?: number | null;
}

export interface SystemMonitorSample {
  cpuPercent: number;
  memoryPercent: number;
  memoryUsedGb: number;
  memoryTotalGb: number;
  gpuPercent: number | null;
  gpuMemoryUsedGb: number | null;
}

export interface LabSettings {
  layoutMode: LayoutMode;
  iconSize: IconSize;
  autoHideTaskbar: boolean;
  autoHideHud: boolean;
  orbMode?: OrbMode;
  dock?: OrbitDockSettings;
  todo?: DesktopTodoSettings;
  monitor?: DesktopMonitorSettings;
  gridCellW: number;
  gridCellH: number;
  gridOriginX: number;
  gridOriginY: number;
  desktopsRootDir: string | null;
}

export interface TaskbarRuntimeStatus {
  state: string;
  autoHideActive: boolean;
  error: string | null;
}

export interface SystemWallpaperInfo {
  monitorId: string | null;
  path: string | null;
  position: string;
  backgroundColor: string;
  error: string | null;
}

export interface WindowNodeInfo {
  hwnd: string;
  className: string;
  title: string;
  visible: boolean;
  rect: RectSnapshot;
}

export interface ShellHierarchySnapshot {
  shellWindow: string | null;
  progman: string | null;
  defViewHost: string | null;
  defViewHostClass: string | null;
  defView: string | null;
  listView: string | null;
  topCandidates: WindowNodeInfo[];
  note: string;
}

export interface HotkeyStatus {
  combo: string;
  action: string;
  registered: boolean;
  error: string | null;
}

export interface LabEventLog {
  tsMs: number;
  kind: string;
  detail: string;
}

export interface ZOrderReport {
  desktopHwnd: string;
  desktopZ: number | null;
  referenceHwnd: string | null;
  referenceTitle: string | null;
  referenceZ: number | null;
  shellHostHwnd: string | null;
  shellHostZ: number | null;
  wallpaperHwnd: string | null;
  wallpaperZ: number | null;
  normalAboveDesktop: boolean | null;
  desktopAboveWallpaper: boolean | null;
  wallpaperAboveShell: boolean | null;
  desktopAboveShell: boolean | null;
  isToolWindow: boolean;
  hasAppWindow: boolean;
  isVisible: boolean;
  wallpaperIsToolWindow: boolean | null;
  wallpaperHasAppWindow: boolean | null;
  wallpaperVisible: boolean | null;
  wallpaperRect: RectSnapshot | null;
  ownerHwnd: string | null;
  windowRect: RectSnapshot;
  workAreaRect: RectSnapshot;
  foregroundHwnd: string | null;
  foregroundTitle: string;
}

export interface DragOutResult {
  outcome: string;
  effect: string;
  hresult: string;
  paths: string[];
  hidSource: boolean;
}

export interface SteamLibraryInfo {
  path: string;
  online: boolean;
  hasWallpaperEngine: boolean;
  weDir: string | null;
  workshopDir: string | null;
  workshopCount: number;
  acfInstalledCount: number | null;
}

export interface SteamDiscovery {
  steamRoot: string | null;
  runningWePid: number | null;
  runningWeExe: string | null;
  weDir: string | null;
  libraries: SteamLibraryInfo[];
  localInstalledManifestCount: number;
  note: string;
}

export interface WeWallpaperItem {
  id: string;
  workshopId: string | null;
  source: string;
  title: string;
  kind: string;
  entryFile: string;
  projectJson: string;
  folder: string;
  previewDataUrl: string | null;
  tags: string[];
  supportsAudio: boolean;
  approxSizeBytes: number;
  blockedByDefault: boolean;
  needsInteractionTest: boolean;
  workshopUrl: string | null;
}

export interface LocalLibrarySnapshot {
  discovery: SteamDiscovery;
  items: WeWallpaperItem[];
  countsByKind: Record<string, number>;
  manifestNote: string;
}

export interface GetWallpaperProbe {
  cliCommand: string;
  cliExitCode: number | null;
  cliStdout: string;
  cliStderr: string;
  configSelected: string[];
  note: string;
}

export interface PendingWorkshopItem {
  workshopId: string;
  status: string;
  workshopUrl: string;
  steamUri: string;
  projectJson: string | null;
  note: string;
}

export interface SteamAuthState {
  connected: boolean;
  steamId: string | null;
  statusText: string;
  subscriptionBoundary: string;
  downloadBoundary: string;
}

export interface WeActiveState {
  active: boolean;
  title: string;
  kind: string;
  projectJson: string;
  hwnd: string | null;
  windowClass: string | null;
  pid: number | null;
  error: string | null;
}

export interface ProcessMemorySample {
  pid: number;
  name: string;
  workingSetMb: number;
  privateMb: number;
}

export interface WeStackReport {
  zOrder: ZOrderReport;
  processes: ProcessMemorySample[];
  namedWindowCount: number;
}

export interface ConflictEntry {
  name: string;
  srcPath: string;
  destPath: string;
  srcSize: number;
  destSize: number;
  destIsDir?: boolean;
  typeMismatch?: boolean;
}

export interface DropConflictPayload {
  desktopId: string;
  paths: string[];
  conflicts: ConflictEntry[];
  dropX: number;
  dropY: number;
  mode: TransferMode;
}

export interface TransferItemResult {
  srcPath: string;
  destName: string;
  action: string;
  status: "done" | "skipped" | "cancelled" | "error";
  bytesCopied: number;
  error: string | null;
}

export interface TransferProgressPayload {
  jobId: string;
  desktopId: string;
  mode: string;
  conflictPolicy?: ConflictPolicy;
  status: "running" | "completed" | "cancelled" | "failed";
  totalFiles: number;
  doneFiles: number;
  totalBytes: number;
  doneBytes: number;
  currentFile: string;
  items: TransferItemResult[];
  pendingRetryPaths: string[];
}

export interface DeleteItemFailure {
  itemId: string;
  name: string;
  path: string;
  needsPermanentConfirm: boolean;
  error: string;
}

export interface DeleteItemsReport {
  desktopId?: string;
  permanentConfirmToken?: string | null;
  recycled: string[];
  removedRefs: string[];
  permanentlyDeleted: string[];
  failed: DeleteItemFailure[];
}

export interface RecentDownloadEntry {
  name: string;
  path: string;
  isDir: boolean;
  ext: string;
  sizeBytes: number;
  modifiedMs: number;
}

export const NATIVE_DESKTOP_ID = "__windows_native_desktop__";

export interface MigrationItem {
  id: string;
  name: string;
  path: string;
  isDir: boolean;
  isRef: boolean;
  isPublicDesktop: boolean;
  ext: string;
  sizeBytes: number;
  modifiedMs: number;
  iconDataUrl: string | null;
}

export interface MigrationDesktopPane {
  id: string;
  name: string;
  folder: string;
  isNative: boolean;
  isActive: boolean;
  offline: boolean;
  offlineReason: string | null;
  items: MigrationItem[];
}

export interface MigrationBatchReport {
  sourceDesktopId: string;
  targetDesktopId: string;
  mode: string;
  moved: number;
  copied: number;
  skipped: number;
  movedNames: string[];
  errors: string[];
}

export interface DesktopFolderMigrationReport {
  desktop: DesktopMeta;
  oldFolder: string;
  newFolder: string;
  movedEntries: number;
  totalBytes: number;
  crossVolume: boolean;
  warning: string | null;
}

export interface LabState {
  runMode: string;
  rootDir: string;
  desktopsRootDir: string;
  desktopsRootFreeBytes: number | null;
  activeDesktopId: string;
  desktopLabel: string;
  desktopRunning?: boolean;
  embeddedMode?: boolean;
  desktopVisible: boolean;
  quickpickVisible: boolean;
  hostMode: HostMode;
  ownerHwnd: string | null;
  desktopOffline: boolean;
  desktopOfflineReason: string | null;
  savedItemCount: number;
  recoveryBackups?: string[];
  desktops: DesktopMeta[];
  archivedDesktops: DesktopMeta[];
  items: DesktopItemView[];
  settings: LabSettings;
  taskbarStatus: TaskbarRuntimeStatus;
  wallpaper: SystemWallpaperInfo;
  activeWallpaper: ActiveWallpaperView;
  shellHierarchy: ShellHierarchySnapshot;
  weActive: WeActiveState;
  weDiscovery: SteamDiscovery | null;
  weSteamAuth: SteamAuthState;
  wePendingWorkshop: PendingWorkshopItem[];
  hotkeys: HotkeyStatus[];
  manualChecks: Record<string, string>;
  events: LabEventLog[];
  dockScopeKey?: string;
  dockEntries?: DockEntry[];
}

export interface DragOverPayload {
  active: boolean;
  x: number;
  y: number;
  count: number;
  modeLabel: string;
}

export const HOST_MODE_LABELS: Record<HostMode, string> = {
  bottomLayer: "独立底层桌面（推荐）",
  shellOwned: "挂载到系统桌面（实验）",
  tempOverlay: "临时置前全屏（应急）",
};

export const TASKBAR_STATE_LABELS: Record<string, string> = {
  idle: "未隐藏（正常显示）",
  starting: "正在隐藏...",
  active: "已自动隐藏",
  system_already_autohide: "系统已开启自动隐藏",
  error: "控制异常",
};

export const WALLPAPER_SOURCE_LABELS: Record<WallpaperSource, string> = {
  system: "跟随 Windows",
  local_image: "本地图片",
  wallpaper_engine: "动态壁纸",
  solid: "纯色背景",
};

export const WALLPAPER_POSITIONS = [
  { value: "fill", label: "填充" },
  { value: "fit", label: "适应" },
  { value: "stretch", label: "拉伸" },
  { value: "center", label: "居中" },
  { value: "tile", label: "平铺" },
];

export const SOLID_PRESETS = [
  "#0F172A",
  "#111827",
  "#1E293B",
  "#172554",
  "#1E1B4B",
  "#064E3B",
  "#3B0764",
  "#450A0A",
];

export const ICON_SIZE_ORDER: IconSize[] = ["small", "medium", "large", "xlarge"];

export const ICON_SIZE_SPECS: Record<
  IconSize,
  { label: string; imgPx: number; boxPx: number; tileW: number; previewH: number; fontPx: number }
> = {
  small: { label: "小", imgPx: 28, boxPx: 32, tileW: 78, previewH: 80, fontPx: 11 },
  medium: { label: "中", imgPx: 36, boxPx: 40, tileW: 96, previewH: 98, fontPx: 12 },
  large: { label: "大", imgPx: 48, boxPx: 52, tileW: 116, previewH: 118, fontPx: 12.5 },
  xlarge: { label: "超大", imgPx: 64, boxPx: 68, tileW: 136, previewH: 140, fontPx: 13 },
};

export const DEFAULT_DOCK_SETTINGS: OrbitDockSettings = {
  enabled: true,
  scope: "global",
  position: "bottom",
  iconSizePx: 48,
  autoHide: false,
  magnification: true,
  showThisPc: true,
  showRecycleBin: true,
};

export function opacityToRatio(value: number | undefined | null, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  if (value > 1) return Math.max(0, Math.min(1, value / 100));
  return Math.max(0, Math.min(1, value));
}

export function opacityToPercent(value: number | undefined | null, fallback: number): number {
  return Math.round(opacityToRatio(value, fallback) * 100);
}

export const DEFAULT_TODO_SETTINGS: DesktopTodoSettings = {
  enabled: true,
  opacity: 0.78,
  fontSizePx: 13,
  widthPx: 324,
  maxHeightPx: 440,
  themeStyle: "glass",
  defaultFilter: "open",
  sortMode: "smart",
  showProgress: true,
  showQuickAdd: true,
  showCompleted: false,
  showPriority: true,
  showDueDate: true,
  showTags: true,
  showDetails: true,
  locked: false,
  collapsed: false,
  x: null,
  y: null,
};

export const DEFAULT_MONITOR_SETTINGS: DesktopMonitorSettings = {
  enabled: true,
  showCpu: true,
  showMemory: true,
  showGpu: true,
  showMemoryDetail: true,
  showBars: true,
  opacity: 0.72,
  textOpacity: 0.96,
  fontSizePx: 13,
  layout: "card",
  refreshMs: 1500,
  locked: false,
  x: null,
  y: null,
};

export const DEFAULT_SETTINGS: LabSettings = {
  layoutMode: "grid",
  iconSize: "medium",
  autoHideTaskbar: true,
  autoHideHud: false,
  orbMode: "autoDim",
  dock: DEFAULT_DOCK_SETTINGS,
  todo: DEFAULT_TODO_SETTINGS,
  monitor: DEFAULT_MONITOR_SETTINGS,
  gridCellW: 108,
  gridCellH: 112,
  gridOriginX: 20,
  gridOriginY: 20,
  desktopsRootDir: null,
};

export const DEFAULT_WALLPAPER_CFG: DesktopWallpaperConfig = {
  source: "system",
  localPath: null,
  position: "fill",
  backgroundColor: "#0F172A",
  weProjectJson: null,
  weTitle: null,
  weKind: null,
  weWorkshopId: null,
  wePreviewPath: null,
};

export function iconSizeCssVars(iconSize: IconSize): CSSProperties {
  const spec = ICON_SIZE_SPECS[iconSize] ?? ICON_SIZE_SPECS.medium;
  return {
    "--d0-img-size": `${spec.imgPx}px`,
    "--d0-img-box": `${spec.boxPx}px`,
    "--d0-tile-w": `${spec.tileW}px`,
    "--d0-preview-h": `${spec.previewH}px`,
    "--d0-font-size": `${spec.fontPx}px`,
  } as CSSProperties;
}

export function formatTime(tsMs: number): string {
  return new Date(tsMs).toTimeString().slice(0, 8);
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null || bytes < 0) return "-";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

export function itemBadge(item: DesktopItemView): string {
  if (item.isDir) return "DIR";
  return (item.ext || "FILE").slice(0, 4);
}

export function wallpaperSourceShortTag(source: WallpaperSource): string {
  switch (source) {
    case "local_image":
      return "图";
    case "wallpaper_engine":
      return "动";
    case "solid":
      return "色";
    default:
      return "系";
  }
}

export function gridDimensions(settings: LabSettings, width: number, height: number): [number, number] {
  const cols = Math.max(4, Math.floor((width - settings.gridOriginX) / settings.gridCellW));
  const rows = Math.max(4, Math.floor((height - settings.gridOriginY) / settings.gridCellH));
  return [cols, rows];
}

export function cellKey(col: number, row: number): string {
  return `${col},${row}`;
}

export function snapToNearestFreeCell(
  targetX: number,
  targetY: number,
  occupied: Set<string>,
  maxCols: number,
  maxRows: number,
  settings: LabSettings
): [number, number] {
  const desiredCol = Math.max(
    0,
    Math.min(maxCols - 1, Math.round((targetX - settings.gridOriginX) / settings.gridCellW))
  );
  const desiredRow = Math.max(
    0,
    Math.min(maxRows - 1, Math.round((targetY - settings.gridOriginY) / settings.gridCellH))
  );
  if (!occupied.has(cellKey(desiredCol, desiredRow))) {
    return [desiredCol, desiredRow];
  }

  let best: [number, number, number] | null = null;
  for (let col = 0; col < maxCols; col++) {
    for (let row = 0; row < maxRows; row++) {
      if (occupied.has(cellKey(col, row))) continue;
      const dc = col - desiredCol;
      const dr = row - desiredRow;
      const distSq = dc * dc + dr * dr;
      if (
        !best ||
        distSq < best[0] ||
        (distSq === best[0] && (col < best[1] || (col === best[1] && row < best[2])))
      ) {
        best = [distSq, col, row];
      }
    }
  }
  return best ? [best[1], best[2]] : [desiredCol, desiredRow];
}

export function cellToXY(col: number, row: number, settings: LabSettings) {
  return {
    x: settings.gridOriginX + col * settings.gridCellW,
    y: settings.gridOriginY + row * settings.gridCellH,
  };
}

export function useLabState() {
  const [state, setState] = useState<LabState | null>(null);
  const [error, setError] = useState("");

  async function refresh() {
    try {
      const next = await invoke<LabState>("d0_get_state");
      setState(next);
      setError("");
    } catch (e) {
      setError(String(e));
    }
  }

  useEffect(() => {
    void refresh();
    const unlistenPromise = listen<LabState>("d0://state-changed", event => {
      setState(event.payload);
      setError("");
    });
    return () => {
      void unlistenPromise.then(fn => fn()).catch(() => {});
    };
  }, []);

  return { state, error, refresh, setError };
}
