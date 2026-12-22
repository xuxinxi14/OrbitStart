import {
  AppWindow,
  Briefcase,
  Blocks,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  PanelRightClose,
  PanelRightOpen,
  CircleDot,
  Command,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileCode2,
  FileText,
  FolderKanban,
  FolderOpen,
  FolderSearch,
  Gem,
  Globe,
  Grid3X3,
  Hammer,
  Import,
  Info,
  Image,
  LayoutDashboard,
  Inbox,
  ListChecks,
  Monitor,
  Lightbulb,
  NotebookText,
  Palette,
  PanelsTopLeft,
  Pencil,
  Pin,
  PinOff,
  PlusCircle,
  Power,
  Puzzle,
  RefreshCcw,
  Save,
  ScanSearch,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Star,
  TerminalSquare,
  Trash2,
  Upload,
  Workflow,
  X,
  SlidersHorizontal,
  Keyboard,
  Play,
  GripVertical
} from "lucide-react";
import type { CSSProperties, MouseEvent as ReactMouseEvent, ReactNode } from "react";
import { lazy, Suspense, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { DndContext, closestCenter, pointerWithin, rectIntersection, MouseSensor, TouchSensor, useSensor, useSensors, DragEndEvent, DragStartEvent, DragOverlay, useDroppable } from "@dnd-kit/core";
import { createPortal } from "react-dom";
import { SortableContext, arrayMove, rectSortingStrategy, useSortable, horizontalListSortingStrategy, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { AnimatePresence, m, useIsPresent } from "motion/react";

class SmartMouseSensor extends MouseSensor {
  static activators = [
    {
      eventName: "onMouseDown" as const,
      handler: (event: any, options: any) => {
        const element = event.target as HTMLElement;
        const isSubTagHeader = element.closest(".subtag-resource-head");
        if (isSubTagHeader) {
          options.activationConstraint = {
            delay: 250,
            tolerance: 8,
          };
        } else {
          options.activationConstraint = {
            distance: 8,
          };
        }
        return MouseSensor.activators[0].handler(event, options);
      }
    }
  ];
}

class SmartTouchSensor extends TouchSensor {
  static activators = [
    {
      eventName: "onTouchStart" as const,
      handler: (event: any, options: any) => {
        const element = event.target as HTMLElement;
        const isSubTagHeader = element.closest(".subtag-resource-head");
        if (isSubTagHeader) {
          options.activationConstraint = {
            delay: 250,
            tolerance: 8,
          };
        } else {
          options.activationConstraint = {
            delay: 250,
            tolerance: 8,
          };
        }
        return TouchSensor.activators[0].handler(event, options);
      }
    }
  ];
}

import { galaxyLevels, useGalaxy, type GalaxyLevel } from "./theme/useGalaxy";
import { WindowResizeEdges } from "./components/layout/WindowResizeEdges";
import {
  ToastViewport,
  defaultToastDuration,
  inferToastSeverity,
  renderToastIcon,
  type ToastItem,
  type ToastSeverity
} from "./components/ToastViewport";
import { APP_VERSION } from "./appVersion";
import { LayoutGrid as GridView, List as RowView, ArrowUpRight as Jump, ArrowRight as Forward } from "lucide-react";
import TodayRail from "./features/tasks/TodayRail";
import "./studio.css";
const studioBuild = import.meta.env.MODE === "orbit-studio";
const previewBuild = studioBuild || import.meta.env.MODE === "orbit-preview";
const productLabel = studioBuild ? "OrbitStart Studio" : previewBuild ? "OrbitStart 体验版" : "OrbitStart";
const lastWorkspaceKey = "orbitstart.workspace.last.v1";
import {
  contextMenuFromEvent,
  copyText,
  editableElementFrom,
  type ContextMenuState,
  runEditMenuCommand,
  type EditMenuCommand
} from "./desktop/contextMenu";
import { installDesktopShell } from "./desktop/desktopShell";
import {
  closeWindow,
  getAppWindow,
  minimizeWindow,
  revealCurrentWindow,
  toggleMaximizeWindow
} from "./desktop/windowControls";
import { buildSortedResults, SCORE_THRESHOLD, matchesCommandEnhanced as scoreMatchesCommand, scoreItem, getPinyinInitials, recencyBonus } from "./lib/searchEngine";
import { removeItemById, upsertItemById, upsertItemsById } from "./lib/catalogState";
import { CatalogImage, compactCatalogItem, isCatalogImage } from "./features/catalog/CatalogImage";
import { WindowRouter } from "./app/WindowRouter";
import { dismissTopModalOnEscape, hasOpenModalInStack } from "./motion/modalStack";
import { applyThemeToDocument, persistThemeBootstrap, isStandardTheme } from "./theme/themeBootstrap";
import {
  MotionCollapse,
  MotionDialog,
  MotionPage,
  MotionProvider,
  MotionStatusSwap,
  MotionTooltip,
  MotionTooltipButton,
  motionVariants,
  readBootstrapMotionMode,
  useMotionPolicy,
  useMotionTransition
} from "./motion";
import { ImportPreviewDialog, type ImportPreviewState } from "./features/catalog/ImportPreviewDialog";
import { ResourcePathRepairDialog } from "./features/catalog/ResourcePathRepairDialog";
import type { ResourcePathRepairPreviewEntry } from "./features/catalog/resourcePathRepair";
import {
  ResourceEditorDialog,
  type EditorState,
  type ResourceEditorKindOption
} from "./features/catalog/ResourceEditorDialog";
import {
  DroppableOrbitDockBar,
  DroppableRootSection,
  SortableGroupTab,
  SortableResourceRow,
  SortableSubTagSection,
  type ResourceLaunchState
} from "./features/catalog/ResourceList";
import type { LabState } from "./features/file-desktop-d0/types";
import {
  buildDefaultImportSelection,
  buildSubTagTree,
  cleanSubTag,
  groupLabelsForItem,
  inputFromItem,
  itemHasGroup,
  mergeGroupValues,
  normalizeDroppedResourceGroup,
  normalizeGroupValue,
  splitGroupIds,
  subTagDisplayName,
  subTagNodeTotal,
  subTagParts,
  uniqueList,
  visibleSubTagItems,
  type SubTagNode
} from "./features/catalog/model";
import { tripCategoryLabels } from "./lib/tripTemplates";
import {
  shouldShowOnboarding
} from "./lib/onboarding";
import {
  addObsidianVault,
  createItem,
  createItemsFromPaths,
  createGroup,
  createCustomGroup,
  renameGroup,
  deleteGroup,
  createPluginTemplate,
  deleteItem,
  catalogRemovalImpact,
  editCatalogSelection,
  exportCatalogJson,
  importCatalogJson,
  listObsidianNoteTasks,
  listObsidianNotes,
  noteTaskPage,
  listObsidianVaults,
  loadSnapshot,
  loadCatalogLogs,
  loadCatalogCount,
  loadWindowAppearance,
  listLocalTasks,
  openObsidianNote,
  openObsidianTodoWindow,
  openAuxWindow,
  openDataDirectory,
  resetSoftware,
  pickIconImage,
  pickObsidianVaultPath,
  pickResourceInput,
  revealTarget,
  removeObsidianVault,
  scanBrowserBookmarks,
  scanObsidianVault,
  scanShortcuts,
  updateGlobalHotkey,
  updateGlobalMinimizeHotkey,
  previewScanShortcuts,
  previewScanBrowserBookmarks,
  importScannedItems,
  hydrateShortcutIcons,
  getItemPathStatus,
  searchTrips,
  setTodoWindowAlwaysOnTop,
  toggleObsidianTaskCompletion,
  setActiveTheme,
  setCloseBehavior,
  setDensity,
  setPluginEnabled,
  setSafeMode,
  setAutoPinnedMode,
  setDisplayMode,
  setHotkeyBehavior,
  toggleObsidianNoteFavorite,
  tripCountForItems,
  updateItem,
  launchItem,
  getAutostartEnabled,
  setAutostartEnabled,
  reorderItems,
  reorderGroups,
  getGroupHotkeys,
  updateGroupHotkey,
  getSubTagHotkeys,
  updateSubTagHotkey,
  getItemHotkeys,
  updateItemHotkey,
  launchTarget,
  setBubbleSetting,
  setMotionMode
} from "./lib/native";
import { createOrbitPluginHost } from "./plugin/api";
import {
  PLUGIN_STORAGE_CHANGED_EVENT,
  type PluginStorageChangedDetail
} from "./plugin/storageEvents";
import {
  parseStoredWorkspaceLaunch,
  STORAGE_KEY_ACTIVE_LAUNCH,
  type WorkspaceLaunchProgress
} from "./components/Workspaces/workspaceLaunch";
import type {
  AppSettings,
  MotionMode,
  ItemKind,
  LocalTask,
  ObsidianNoteIndex,
  ObsidianTask,
  ObsidianVaultConfig,
  OrbitCommand,
  OrbitGroup,
  OrbitItem,
  OrbitItemInput,
  OrbitPluginManifest,
  PluginLog,
  PluginStateUpdate,
  SearchResult,
  ThemeManifest,
  TripSearchResult
} from "./types";
import type { ScenarioTag, ScenarioGroup } from "./lib/onboarding";
import { PageNav, pageStart } from "./features/catalog/PageNav";
import { ResourceChecklist } from "./features/catalog/ResourceChecklist";
import { applyCatalogEdit, type CatalogEdit, type RemovalImpact } from "./features/catalog/batch";
import type { Workspace } from "./components/Workspaces/types";
import { observeWorkspaces, readWorkspaces } from "./components/Workspaces/repository";

const appIconSrc = new URL("../design/app-icons/orbitstart-first-icon-ui.png", import.meta.url).href;
const RESOURCE_RENDER_PAGE_SIZE = 120;
const LARGE_CATALOG_MOTION_THRESHOLD = 2000;
const WORKSPACE_LAUNCH_STALE_AFTER_MS = 60_000;
const IMPORT_PREVIEW_PAGE_SIZE = 100;

const WorkspaceSelection = lazy(() => import("./components/Workspaces/WorkspaceSelection"));
const loadWorkspacesModule = () => import("./components/Workspaces/Workspaces");
const Shelf = lazy(() => import("./features/shelf/Shelf"));
const TaskList = lazy(() => import("./features/tasks/TaskList"));
const Desktop = lazy(() => import("./features/desktop/Desktop"));
const OrbitDesktopPage = lazy(() => import("./features/orbit-desktop/OrbitDesktopPage"));
const loadTripPanelModule = () => import("./components/TripPanel");
const prefetchWorkspaces = () => {
  void loadWorkspacesModule();
};
const prefetchTripPanel = () => {
  void loadTripPanelModule();
};
const escapeCssAttr = (value: string) => (
  typeof globalThis.CSS?.escape === "function"
    ? globalThis.CSS.escape(value)
    : value.replace(/["\\]/g, "\\$&")
);

const restrictToHorizontalAxis = ({ transform }: any) => ({
  ...transform,
  y: 0,
});

const Workspaces = lazy(async () => {
  const module = await loadWorkspacesModule();
  return { default: module.Workspaces };
});
const TripPanel = lazy(async () => {
  const module = await loadTripPanelModule();
  return { default: module.TripPanel };
});
const OnboardingWizard = lazy(async () => {
  const module = await import("./components/OnboardingWizard");
  return { default: module.OnboardingWizard };
});
const tripStatusLabels: Record<string, string> = {
  todo: "待处理",
  "in-progress": "进行中",
  done: "已完成",
  "needs-update": "需更新"
};

type ViewId = "dashboard" | "desktop" | "tasks" | "shelf" | "trips" | "obsidian" | "workspaces" | "settings" | "logs";
type SettingsSection = "general" | "workbench" | "plugins" | "themes" | "obsidian" | "dev" | "data" | "about" | "bubble";
type AuxPanel = "settings" | "plugins" | "themes" | "about";
type TodoPanelPayload = {
  noteId: string;
  vaultId?: string;
  vaultName?: string;
  relativePath?: string;
  title?: string;
};
type AppDialogState =
  | { type: "group"; value: string }
  | { type: "group-rename"; group: OrbitGroup; value: string }
  | { type: "group-delete"; group: OrbitGroup }
  | { type: "delete-item"; item: OrbitItem }
  | { type: "batch-workspace"; ids: string[]; creating: boolean }
  | { type: "batch-delete"; ids: string[]; impact: RemovalImpact; outside: number }
  | { type: "batch-move"; groupId: string }
  | { type: "template"; value: string }
  | { type: "group-hotkey"; groupId: string; value: string }
  | { type: "app-update"; version: string; body: string; pendingUpdate: any }
  | { type: "reset-confirm" }
  | { type: "create-subtag"; value: string; itemIds: string[] }
  | { type: "subtag-rename"; oldPath: string; value: string }
  | { type: "subtag-hotkey"; subtagPath: string; value: string }
  | { type: "item-hotkey"; item: OrbitItem; value: string }
  | { type: "subtag-delete-confirm"; subtagPath: string }
  | { type: "batch-remove-tag"; tagId: string }
  | { type: "plugin-permission"; plugin: OrbitPluginManifest; permissions: string[] };

function getInitialView(): ViewId {
  if (typeof window === "undefined") return "dashboard";
  const requestedView = new URLSearchParams(window.location.search).get("view") ?? window.location.hash.replace("#", "");
  if (requestedView === "desktop") return "desktop";
  return requestedView === "shelf" || requestedView === "tasks" || requestedView === "workspaces" || requestedView === "settings" || requestedView === "logs" || requestedView === "trips" || requestedView === "obsidian" ? requestedView : "dashboard";
}

function getAuxPanel(): AuxPanel | null {
  if (typeof window === "undefined") return null;
  const panel = new URLSearchParams(window.location.search).get("panel");
  if (panel === "settings" || panel === "plugins" || panel === "themes" || panel === "about") return panel;
  const label = getAppWindow()?.label;
  return label === "settings" || label === "plugins" || label === "themes" || label === "about" ? label : null;
}

function getTodoPanelPayload(): TodoPanelPayload | null {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  const panel = params.get("panel");
  const label = getAppWindow()?.label;
  if (panel !== "todo" && label !== "todo-panel") return null;
  return {
    noteId: params.get("noteId") ?? "",
    vaultId: params.get("vaultId") ?? undefined,
    vaultName: params.get("vaultName") ?? undefined,
    relativePath: params.get("relativePath") ?? undefined,
    title: params.get("title") ?? undefined
  };
}

function sectionFromPanel(panel: AuxPanel | null): SettingsSection {
  if (panel === "plugins" || panel === "themes" || panel === "about") return panel;
  return "general";
}

const iconMap = {
  AppWindow,
  Blocks,
  Bookmark,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileCode2,
  FileText,
  FolderKanban,
  FolderOpen,
  FolderSearch,
  Gem,
  Globe,
  Grid3X3,
  Hammer,
  Import,
  NotebookText,
  Palette,
  PanelsTopLeft,
  PlusCircle,
  Puzzle,
  RefreshCcw,
  Save,
  ScanSearch,
  Search,
  Sparkles,
  TerminalSquare,
  Upload,
  Workflow
};

const baseKindOptions: ResourceEditorKindOption[] = [
  { value: "app", label: "应用", icon: "AppWindow", group: "apps", accent: "#5cc8ff" },
  { value: "file", label: "文件", icon: "FileText", group: "work", accent: "#f6b95b" },
  { value: "folder", label: "文件夹", icon: "FolderOpen", group: "work", accent: "#8bd450" },
  { value: "website", label: "网址", icon: "Globe", group: "web", accent: "#37d6bf", pluginId: "core-websites" },
  { value: "script", label: "脚本", icon: "TerminalSquare", group: "scripts", accent: "#41e0a8" },
  { value: "action_chain", label: "动作链", icon: "Workflow", group: "work", accent: "#ff7a90", pluginId: "core-actions" }
];

const kindLabels = new Map(baseKindOptions.map(option => [option.value, option.label]));

// Static geometry. Only the two groups move when the search field gains focus.
const resourceOrbit = (
  <svg className="resource-orbit" viewBox="0 0 640 76" preserveAspectRatio="none" aria-hidden="true" fill="none">
    {[0, 1].map(side => (
      <g key={side} stroke="currentColor">
        {Array.from({ length: 9 }, (_, i) => (
          <path key={i} opacity={0.14 + i * 0.034}
            d={`M0 ${48 - i * 2} C180 ${side ? -26 + i * 7 : 130 - i * 8} 395 ${side ? 125 - i * 6 : -78 + i * 9} 640 ${36 + i * 2}`} />
        ))}
      </g>
    ))}
  </svg>
);

function Icon({ name, size = 22 }: { name: string; size?: number }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (isCatalogImage(name)) return <CatalogImage key={name} reference={name} size={size} />;
  if (name.startsWith("data:image/") && failedSrc !== name) {
    return (
      <img
        src={name}
        alt=""
        width={size}
        height={size}
        className="custom-resource-icon"
        decoding="async"
        loading="lazy"
        onError={() => setFailedSrc(name)}
      />
    );
  }
  const Component = iconMap[name as keyof typeof iconMap] ?? CircleDot;
  return <Component size={size} strokeWidth={1.8} />;
}

function MotionPresenceLayer({
  children,
  kind = "panel",
  className = ""
}: {
  children: ReactNode;
  kind?: "panel" | "command" | "drawer" | "fade" | "context";
  className?: string;
}) {
  const enterTransition = useMotionTransition(kind === "context" ? "context" : "overlay");
  const exitTransition = useMotionTransition(
    kind === "context" ? "contextExit" : kind === "drawer" ? "drawerExit" : "exit"
  );
  const isPresent = useIsPresent();
  const layerRef = useRef<HTMLDivElement>(null);
  const variants = motionVariants.fade;
  const exitVariant = {
    ...(variants.exit as Record<string, unknown>),
    transition: exitTransition
  };

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    if (isPresent) layer.removeAttribute("inert");
    else layer.setAttribute("inert", "");
  }, [isPresent]);

  return (
    <m.div
      ref={layerRef}
      className={`motion-presence-layer motion-presence-${kind} ${className}`.trim()}
      data-presence={isPresent ? "present" : "exiting"}
      variants={variants}
      initial="hidden"
      animate="visible"
      exit={exitVariant}
      transition={enterTransition}
    >
      {children}
    </m.div>
  );
}

function makeEmptyInput(kind: ItemKind = "app"): OrbitItemInput {
  const option = baseKindOptions.find((candidate) => candidate.value === kind) ?? baseKindOptions[0];
  return {
    title: "",
    subtitle: "",
    kind,
    group: option.group,
    target: "",
    arguments: "",
    aliases: [],
    tags: [],
    subTag: "",
    icon: option.icon,
    accent: option.accent,
    favorite: false,
    pathMode: "absolute"
  };
}

function supportsRelativeResourcePath(kind: ItemKind): boolean {
  return kind === "app" || kind === "file" || kind === "folder" || kind === "script";
}

function dropGroupIdFromElement(target: EventTarget | Element | null) {
  const element = target instanceof Element ? target : null;
  return element?.closest<HTMLElement>("[data-resource-drop-group-id]")?.dataset.resourceDropGroupId ?? null;
}

function dropGroupIdAtPoint(x: number, y: number) {
  return dropGroupIdFromElement(document.elementFromPoint(x, y));
}

function isTauriRuntime() {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function matchesCommand(command: OrbitCommand, query: string) {
  return scoreMatchesCommand(command, query);
}

function parseTimestampSeconds(value?: string): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const numeric = Number(trimmed);
  if (Number.isFinite(numeric)) {
    return numeric > 1e12 ? numeric / 1000 : numeric;
  }
  const parsedMs = Date.parse(trimmed);
  return Number.isFinite(parsedMs) ? parsedMs / 1000 : null;
}

function lastLaunchedText(item: OrbitItem) {
  if (!item.lastLaunchedAt) return "未启动";
  const seconds = parseTimestampSeconds(item.lastLaunchedAt);
  if (seconds === null) return item.lastLaunchedAt;
  const delta = Math.max(0, Math.floor(Date.now() / 1000 - seconds));
  if (delta < 60) return "刚刚";
  if (delta < 3600) return `${Math.floor(delta / 60)} 分钟前`;
  if (delta < 86400) return `${Math.floor(delta / 3600)} 小时前`;
  return `${Math.floor(delta / 86400)} 天前`;
}

function normalizeKeyboardEventKey(key: string): string {
  if (key === " ") return "space";
  const lower = key.toLowerCase();
  if (lower === "esc") return "escape";
  return lower;
}

function matchesConfiguredHotkey(event: KeyboardEvent, hotkey: string): boolean {
  const trimmed = hotkey.trim();
  if (!trimmed) return false;
  const tokens = trimmed
    .split("+")
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
  if (tokens.length === 0) return false;

  let needCtrl = false;
  let needAlt = false;
  let needShift = false;
  let needMeta = false;
  let mainKey = "";

  for (const token of tokens) {
    if (token === "ctrl" || token === "control") needCtrl = true;
    else if (token === "alt" || token === "option") needAlt = true;
    else if (token === "shift") needShift = true;
    else if (token === "win" || token === "meta" || token === "super" || token === "cmd" || token === "command") {
      needMeta = true;
    } else {
      mainKey = token === "esc" ? "escape" : token;
    }
  }

  if (!mainKey) return false;
  if (
    event.ctrlKey !== needCtrl ||
    event.altKey !== needAlt ||
    event.shiftKey !== needShift ||
    event.metaKey !== needMeta
  ) {
    return false;
  }

  return normalizeKeyboardEventKey(event.key) === mainKey;
}

function WindowMinimizeGlyph() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
      <path d="M1 5H9" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

function WindowMaximizeGlyph() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
      <rect x="1.5" y="1.5" width="7" height="7" rx="0.8" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

function WindowRestoreGlyph() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
      <rect x="1.5" y="3" width="5.5" height="5.5" rx="0.6" stroke="currentColor" strokeWidth="1.15" />
      <path d="M3.2 3V1.9C3.2 1.62 3.42 1.4 3.7 1.4H8.1C8.38 1.4 8.6 1.62 8.6 1.9V6.3C8.6 6.58 8.38 6.8 8.1 6.8H7" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" />
    </svg>
  );
}

function WindowCloseGlyph() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
      <path d="M2 2L8 8M8 2L2 8" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
    </svg>
  );
}

function pluginDetail(plugin: OrbitPluginManifest) {
  const samples: Record<string, { author: string; features: string[]; demo: string }> = {
    "core-shortcuts": {
      author: "OrbitStart Core",
      features: ["扫描桌面和开始菜单", "解析 .lnk 目标", "提取应用图标", "保留快捷方式启动路径"],
      demo: "扫描后首页会出现带真实图标的软件卡片。"
    },
    "core-themes": {
      author: "OrbitStart Core",
      features: ["主题 token", "实时切换", "本地主题包", "主题 JSON 复制"],
      demo: "选择任意主题后，界面会即时应用对应的颜色、层级和密度变量。"
    },
    "core-plugin-dev": {
      author: "OrbitStart Core",
      features: ["插件模板", "manifest 校验", "本地打包", "开发文档"],
      demo: "创建 Hello Command 后会在插件目录生成 plugin.json 和 main.ts。"
    },
    "hello-command": {
      author: "Local Plugin Template",
      features: ["命令注册", "搜索结果展示", "通知反馈"],
      demo: "在命令面板搜索 hello，可看到本地插件命令。"
    },
    "tips-search": {
      author: "OrbitStart Local Plugin",
      features: ["Tip 内容搜索", "命令面板入口", "打开资源 TipPanel"],
      demo: "在命令面板输入 Tip 内容关键词，可直接跳到对应资源提示。"
    }
  };

  return samples[plugin.id] ?? {
    author: plugin.builtin ? "OrbitStart Core" : "Local plugin author",
    features: [
      `${plugin.contributes.commands} commands`,
      `${plugin.contributes.searchProviders} search providers`,
      `${plugin.contributes.themes} themes`,
      `${plugin.contributes.views} views`
    ],
    demo: plugin.description
  };
}

function debounce<T extends (...args: any[]) => void>(func: T, wait: number): (...args: Parameters<T>) => void {
  let timeout: number | null = null;
  return (...args: Parameters<T>) => {
    if (timeout !== null) {
      clearTimeout(timeout);
    }
    timeout = window.setTimeout(() => {
      func(...args);
    }, wait);
  };
}

interface SortableKpiCardProps {
  id: string;
  children: React.ReactNode;
}

function SortableKpiCard({ id, children }: SortableKpiCardProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: id,
  });
  const dndTransform = transform ? CSS.Transform.toString(transform) : "none";

  const style = {
    transform: dndTransform,
    transition,
    opacity: isDragging ? 0.5 : 1,
    "--dnd-transform": dndTransform,
    "--dnd-transition": transition || "none"
  } as CSSProperties;

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`workbench-kpi-sortable ${isDragging ? "dragging" : ""}`}
      data-motion-transform="dnd"
      data-dnd-active={Boolean(transform) || isDragging ? "true" : "false"}
    >
      <article
        className="kpi-card workbench-kpi-card"
        style={{ cursor: "grab", userSelect: "none" }}
        {...attributes}
        {...listeners}
      >
        {children}
      </article>
    </div>
  );
}

interface SortableActionButtonProps {
  id: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}

function SortableActionButton({ id, onClick, disabled, children }: SortableActionButtonProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: id,
  });
  const dndTransform = transform ? CSS.Transform.toString(transform) : "none";

  const style = {
    transform: dndTransform,
    transition,
    opacity: isDragging ? 0.5 : 1,
    "--dnd-transform": dndTransform,
    "--dnd-transition": transition || "none"
  } as CSSProperties;

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`workbench-action-sortable ${isDragging ? "dragging" : ""}`}
      data-motion-transform="dnd"
      data-dnd-active={Boolean(transform) || isDragging ? "true" : "false"}
    >
      <button
        className="wide-command"
        style={{ cursor: "grab", userSelect: "none" }}
        onClick={() => {
          if (isDragging) return;
          onClick();
        }}
        disabled={disabled}
        {...attributes}
        {...listeners}
      >
        {children}
      </button>
    </div>
  );
}

function MotionWorkbenchPanel({ children }: { children: ReactNode }) {
  const { animationsEnabled, transformsEnabled } = useMotionPolicy();
  const transition = useMotionTransition("panel");
  const variants = !animationsEnabled
    ? {
        hidden: { opacity: 1 },
        visible: { opacity: 1 },
        exit: { opacity: 1 }
      }
    : transformsEnabled
      ? motionVariants.drawer
      : motionVariants.fade;

  return (
    <m.aside
      className="surface-panel operations-panel resource-detail-panel"
      variants={variants}
      initial="hidden"
      animate="visible"
      exit="exit"
      transition={transition}
      data-motion-panel="workbench"
    >
      {children}
    </m.aside>
  );
}

function DensitySlider({
  value,
  isSimple,
  shellRef,
  onCommit
}: {
  value: number;
  isSimple: boolean;
  shellRef: React.RefObject<HTMLElement | null>;
  onCommit: (nextValue: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const commitTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  useEffect(() => () => {
    if (commitTimerRef.current !== null) {
      window.clearTimeout(commitTimerRef.current);
    }
  }, []);

  const applyCssPreview = (nextNum: number) => {
    const shell = shellRef.current;
    if (!shell) return;
    const factor = nextNum / 100;
    shell.style.setProperty("--density-factor", factor.toString());
    shell.style.setProperty(
      "--resource-min-width",
      isSimple ? `${140 - factor * 30}px` : `${220 - factor * 30}px`
    );
  };

  const scheduleCommit = (nextStr: string) => {
    if (commitTimerRef.current !== null) {
      window.clearTimeout(commitTimerRef.current);
    }
    commitTimerRef.current = window.setTimeout(() => {
      commitTimerRef.current = null;
      onCommit(nextStr);
    }, 160);
  };

  const flushCommit = (nextStr: string) => {
    if (commitTimerRef.current !== null) {
      window.clearTimeout(commitTimerRef.current);
      commitTimerRef.current = null;
    }
    onCommit(nextStr);
  };

  return (
    <MotionTooltip label={`界面密度：${draft}%`} placement="top">
      <div className="density-slider-container">
        <SlidersHorizontal size={15} className="density-slider-icon" />
        <input
          type="range"
          className="density-slider"
          min="0"
          max="100"
          aria-label={`界面密度：${draft}%`}
          value={draft}
          onChange={(event) => {
            const nextStr = event.target.value;
            const nextNum = parseInt(nextStr, 10) || 0;
            setDraft(nextNum);
            applyCssPreview(nextNum);
            scheduleCommit(nextStr);
          }}
          onPointerUp={(event) => flushCommit(event.currentTarget.value)}
          onKeyUp={(event) => flushCommit(event.currentTarget.value)}
        />
      </div>
    </MotionTooltip>
  );
}

export default function App() {
  return <WindowRouter renderMain={(windowLabel) => <MainApp windowLabel={windowLabel} />} />;
}

interface MainAppProps {
  windowLabel: string;
}

export function MainApp({ windowLabel }: MainAppProps) {
  const bootstrapMotionMode = useMemo(readBootstrapMotionMode, []);
  const auxPanel = useMemo(() => {
    const panel = new URLSearchParams(window.location.search).get("panel");
    if (panel === "settings" || panel === "plugins" || panel === "themes" || panel === "about") return panel;
    return windowLabel === "settings" || windowLabel === "plugins" || windowLabel === "themes" || windowLabel === "about" ? windowLabel : null;
  }, [windowLabel]);

  const isAuxWindow = Boolean(auxPanel);

  const initialTodoPanelPayload = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    const panel = params.get("panel");
    if (panel !== "todo" && windowLabel !== "todo-panel") return null;
    return {
      noteId: params.get("noteId") ?? "",
      vaultId: params.get("vaultId") ?? undefined,
      vaultName: params.get("vaultName") ?? undefined,
      relativePath: params.get("relativePath") ?? undefined,
      title: params.get("title") ?? undefined
    };
  }, [windowLabel]);

  const isTodoPanelWindow = Boolean(initialTodoPanelPayload);
  const isBubbleWindow = false;
  const [items, setItems] = useState<OrbitItem[]>([]);
  const [auxItemCount, setAuxItemCount] = useState(0);
  const [localOrder, setLocalOrder] = useState<string[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [groups, setGroups] = useState<OrbitGroup[]>([]);
  const [commands, setCommands] = useState<OrbitCommand[]>([]);
  const [plugins, setPlugins] = useState<OrbitPluginManifest[]>([]);
  const [themes, setThemes] = useState<ThemeManifest[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [bubbleOpacityDraft, setBubbleOpacityDraft] = useState<number | null>(null);
  const [logs, setLogs] = useState<PluginLog[]>([]);
  const [logRevision, setLogRevision] = useState(0);
  const [logError, setLogError] = useState("");
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [activeView, setActiveView] = useState<ViewId>(getInitialView);
  const activeViewRef = useRef(activeView);
  activeViewRef.current = activeView;
  const [shelfId, setShelfId] = useState("");
  const openShelf = useCallback((id = "") => {
    setShelfId(id);
    setActiveView("shelf");
  }, []);
  useEffect(() => { if (activeView !== "shelf") setShelfId(""); }, [activeView]);
  const [taskContext, setTaskContext] = useState({ workspace: "", query: "", taskId: "", key: 0 });
  const [localTasks, setLocalTasks] = useState<LocalTask[] | null>(null);
  const [taskLoadError, setTaskLoadError] = useState("");
  const [taskRevision, setTaskRevision] = useState(0);
  const refreshTasks = () => setTaskRevision(value => value + 1);
  const rememberWorkspace = useCallback((id: string) => {
    if (!id) return;
    setLastWorkspaceId(id);
    try { localStorage.setItem(lastWorkspaceKey, id); }
    catch { /* Keep the current session even without storage. */ }
  }, []);
  const openTasks = useCallback((workspace = "", query = "", taskId = "") => {
    rememberWorkspace(workspace);
    setTaskContext(previous => ({ workspace, query, taskId, key: previous.key + 1 }));
    setActiveView("tasks");
  }, [rememberWorkspace]);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>(() => sectionFromPanel(auxPanel));
  const [activeGroup, setActiveGroup] = useState("all");
  const [collapsedSubTagPaths, setCollapsedSubTagPaths] = useState<string[]>([]);
  const [hideWorkbench, setHideWorkbench] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return localStorage.getItem("orbitstart.dashboard.hide_workbench") === "true";
  });
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [catalogView, setCatalogView] = useState<"cards" | "list">(() => {
    try { return localStorage.getItem("orbitstart.catalog.layout") === "list" ? "list" : "cards"; }
    catch { return "cards"; }
  });
  const [searchHighlightIndex, setSearchHighlightIndex] = useState(-1);
  const groupTabsScrollRef = useRef<HTMLDivElement | null>(null);
  const contextMenuOpenIdRef = useRef(0);
  const palettePointerActiveRef = useRef(false);
  const [resourceOffset, setResourceOffset] = useState(0);
  const [resourceRenderLimit, setResourceRenderLimit] = useState(RESOURCE_RENDER_PAGE_SIZE);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState("");
  const deferredPaletteQuery = useDeferredValue(paletteQuery);
  const mainAppShellRef = useRef<HTMLElement | null>(null);
  const workspaceScrollRef = useRef<HTMLElement | null>(null);
  const viewScrollTopsRef = useRef<Partial<Record<ViewId, number>>>({});
  const tripSearchSeqRef = useRef(0);
  const obsidianSearchSeqRef = useRef(0);
  const prevHotkeyBinderEnabledRef = useRef(false);
  const [pluginResults, setPluginResults] = useState<SearchResult[]>([]);
  const [paletteSelectedIndex, setPaletteSelectedIndex] = useState(0);
  const [firstDesktop, setFirstDesktop] = useState<import("./features/desktop/layout").Preset>();
  const [legacyDesktopEditorOpen, setLegacyDesktopEditorOpen] = useState(false);
  useEffect(()=>{if(activeView!=="desktop" && firstDesktop) setFirstDesktop(undefined);},[activeView,firstDesktop]);
  useEffect(()=>{if(activeView!=="desktop" && legacyDesktopEditorOpen) setLegacyDesktopEditorOpen(false);},[activeView,legacyDesktopEditorOpen]);
  const [showOnboarding, setShowOnboarding] = useState(() => shouldShowOnboarding());
  const [snapshotLoading, setSnapshotLoading] = useState(true);
  const [isWindowMaximized, setIsWindowMaximized] = useState(false);
  const [toast, setToastState] = useState("");
  const [toastSeverity, setToastSeverity] = useState<ToastSeverity>("info");
  const [floatingToasts, setFloatingToasts] = useState<ToastItem[]>([]);
  const nextToastIdRef = useRef(1);
  const dismissFloatingToast = (id: number) => {
    setFloatingToasts((previous) => previous.filter((entry) => entry.id !== id));
  };
  const setToast = (message: string, explicitSeverity?: ToastSeverity) => {
    const text = message.trim();
    if (!text) return;
    const severity = explicitSeverity ?? inferToastSeverity(text);
    setToastState(text);
    setToastSeverity(severity);
    const id = nextToastIdRef.current++;
    const durationMs = defaultToastDuration(severity);
    setFloatingToasts((previous) => {
      const deduped = previous.filter((entry) => entry.message !== text);
      return [...deduped.slice(-3), { id, message: text, severity, durationMs }];
    });
  };
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [resourcePathRepairOpen, setResourcePathRepairOpen] = useState(false);
  const auxCatalogNeeded = useRef(false);
  auxCatalogNeeded.current = isAuxWindow && (resourcePathRepairOpen || !!editor);
  useEffect(() => {
    if (isAuxWindow && !resourcePathRepairOpen && !editor && items.length) setItems([]);
  }, [isAuxWindow, resourcePathRepairOpen, editor, items.length]);
  const [backupOpen, setBackupOpen] = useState(false);
  const [backupJson, setBackupJson] = useState("");
  const [backupPath, setBackupPath] = useState("");
  const [backupPreview, setBackupPreview] = useState("");
  const [includeWorkspaces, setIncludeWorkspaces] = useState(false);
  const backupFile = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!backupOpen) {
      setBackupJson("");
      setBackupPreview("");
      setIncludeWorkspaces(false);
    }
  }, [backupOpen]);
  const [dialog, setDialog] = useState<AppDialogState | null>(null);
  const [subTagSelectModal, setSubTagSelectModal] = useState<{
    isOpen: boolean;
    currentValue: string;
    onSelect: (tag: string) => void;
  } | null>(null);
  const [subTagSelectSearch, setSubTagSelectSearch] = useState("");

  const [subTagOrder, setSubTagOrder] = useState<string[]>(() => {
    try {
      const stored = localStorage.getItem("storedSubTagOrder");
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    localStorage.setItem("storedSubTagOrder", JSON.stringify(subTagOrder));
  }, [subTagOrder]);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | undefined;
    listen<string>("orbit://bubble-error", (event) => {
      setToast(event.payload);
    }).then((dispose) => {
      unlisten = dispose;
    }).catch(console.error);
    return () => unlisten?.();
  }, []);
  const [updateProgress, setUpdateProgress] = useState<number | null>(null);
  const [updatingState, setUpdatingState] = useState<"idle" | "downloading" | "applying">("idle");
  const [isCheckingForUpdate, setIsCheckingForUpdate] = useState(false);
  const [updateCheckMessage, setUpdateCheckMessage] = useState("检查 GitHub Release 中是否有可用更新。");
  const [localAuxPanel, setLocalAuxPanel] = useState<AuxPanel | null>(null);
  const [busy, setBusy] = useState(false);
  const [resourceLaunchStates, setResourceLaunchStates] = useState<Record<string, ResourceLaunchState>>({});
  const [newResourceIds, setNewResourceIds] = useState<string[]>([]);
  const [deletingResourceIds, setDeletingResourceIds] = useState<string[]>([]);
  const [batchMode, setBatchMode] = useState(false);
  const [composing, setComposing] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const selection = useMemo(() => new Set(selectedIds), [selectedIds]);
  const [selectionAnchorId, setSelectionAnchorId] = useState<string | null>(null);
  const [batchGroup, setBatchGroup] = useState("apps");
  const [selectedPlugin, setSelectedPlugin] = useState<OrbitPluginManifest | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [externalDropGroupId, setExternalDropGroupId] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [autostartState, setAutostartState] = useState(false);
  const [commandBarOpen, setCommandBarOpen] = useState(false);
  const [commandBarQuery, setCommandBarQuery] = useState("");
  const deferredCommandBarQuery = useDeferredValue(commandBarQuery);
  const [commandBarSelectedIndex, setCommandBarSelectedIndex] = useState(0);
  const [isRecordingHotkey, setIsRecordingHotkey] = useState(false);
  const [recordedKeys, setRecordedKeys] = useState<string[]>([]);
  const [isRecordingMinimizeHotkey, setIsRecordingMinimizeHotkey] = useState(false);
  const [recordedMinimizeKeys, setRecordedMinimizeKeys] = useState<string[]>([]);
  const minimizeHotkeyInputRef = useRef<HTMLInputElement>(null);
  const [tripCounts, setTripCounts] = useState<Record<string, number>>({});
  // Keep only IDs during an in-flight count. Once resolved, reuse the same
  // zero-inclusive map as the UI instead of retaining a second catalog index.
  const tripCountScope = useRef<{ pending: string[] } | { size: number; counts: Record<string, number> } | null>(null);
  const [tripCountRevision, setTripCountRevision] = useState(0);
  const [tripPanelItem, setTripPanelItem] = useState<OrbitItem | null>(null);
  const [tripPanelHighlightId, setTripPanelHighlightId] = useState<string | null>(null);
  const [tripsQuery, setTripsQuery] = useState("");
  const [tripSearchResults, setTripSearchResults] = useState<TripSearchResult[]>([]);
  const [obsidianVaults, setObsidianVaults] = useState<ObsidianVaultConfig[]>([]);
  const [obsidianCounts, setObsidianCounts] = useState({ open: 0, today: 0 });
  const [obsidianNotes, setObsidianNotes] = useState<ObsidianNoteIndex[]>([]);
  const [activeObsidianVault, setActiveObsidianVault] = useState("all");
  const [obsidianQuery, setObsidianQuery] = useState("");
  const [obsidianScanningId, setObsidianScanningId] = useState<string | null>(null);
  const [obsidianVaultDeleteCandidate, setObsidianVaultDeleteCandidate] = useState<ObsidianVaultConfig | null>(null);
  const [todoPanelPayload, setTodoPanelPayload] = useState<TodoPanelPayload>(initialTodoPanelPayload ?? { noteId: "" });
  const [todoPanelTasks, setTodoPanelTasks] = useState<ObsidianTask[]>([]);
  const [todoPanelPinned, setTodoPanelPinned] = useState(false);
  const [todoSaving, setTodoSaving] = useState(false);
  const [todoRevision, setTodoRevision] = useState(0);
  const [todoPanelLoading, setTodoPanelLoading] = useState(false);
  const [updaterError, setUpdaterError] = useState<string | null>(null);

  const [workbenchStatisticsOrder, setWorkbenchStatisticsOrder] = useState<string[]>(() => {
    try {
      const stored = localStorage.getItem("storedWorkbenchStatisticsOrder");
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length === 4) return parsed;
      }
    } catch {}
    return ["items_count", "enabled_plugins", "active_theme", "safe_mode"];
  });

  const [workbenchActionsOrder, setWorkbenchActionsOrder] = useState<string[]>(() => {
    try {
      const stored = localStorage.getItem("storedWorkbenchActionsOrder");
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length === 5) return parsed;
      }
    } catch {}
    return ["new_group", "scan_programs", "import_bookmarks", "export_backup", "open_command_panel"];
  });

  useEffect(() => {
    localStorage.setItem("storedWorkbenchStatisticsOrder", JSON.stringify(workbenchStatisticsOrder));
  }, [workbenchStatisticsOrder]);

  useEffect(() => {
    localStorage.setItem("storedWorkbenchActionsOrder", JSON.stringify(workbenchActionsOrder));
  }, [workbenchActionsOrder]);

  const hotkeyInputRef = useRef<HTMLInputElement>(null);

  const [importPreview, setImportPreview] = useState<ImportPreviewState | null>(null);
  const [pluginHostRevision, setPluginHostRevision] = useState(0);
  const paletteInputRef = useRef<HTMLInputElement>(null);
  const commandBarInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const resourcePanelRef = useRef<HTMLElement>(null);
  const resourceFilterMotionReadyRef = useRef(false);
  const contextMenuRef = useRef<HTMLElement>(null);
  const contextEditTargetRef = useRef<HTMLElement | null>(null);
  const lastPointerRef = useRef({ x: 24, y: 24 });
  const dropInProgressRef = useRef(false);
  const editorRef = useRef<EditorState | null>(null);
  editorRef.current = editor;
  const launchingResourceIdsRef = useRef(new Set<string>());
  const resourceMotionTimersRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const resourceDeletionInFlightRef = useRef(new Set<string>());
  const resourceDeletionAnimationCompletedRef = useRef(new Set<string>());
  const resourceDeletionBackendCompletedRef = useRef(new Set<string>());
  const activeGroupRef = useRef(activeGroup);

  useEffect(() => {
    return () => {
      resourceMotionTimersRef.current.forEach((timer) => clearTimeout(timer));
      resourceMotionTimersRef.current.clear();
      resourceDeletionInFlightRef.current.clear();
      resourceDeletionAnimationCompletedRef.current.clear();
      resourceDeletionBackendCompletedRef.current.clear();
    };
  }, []);

  useEffect(() => {
    activeGroupRef.current = activeGroup;
  }, [activeGroup]);

  const [hotkeysBoundToGroup, setHotkeysBoundToGroup] = useState<Record<string, string>>({});
  const [hotkeysBoundToSubTag, setHotkeysBoundToSubTag] = useState<Record<string, string>>({});
  const [hotkeysBoundToItem, setHotkeysBoundToItem] = useState<Record<string, string>>({});
  const [groupDragActiveId, setGroupDragActiveId] = useState<string | null>(null);

  const pluginStateReady = !snapshotLoading || plugins.length > 0;
  const pluginEnabled = (id: string) => plugins.some((plugin) => plugin.id === id && plugin.enabled);
  const hotkeyBinderEnabled = pluginEnabled("hotkey-binder");

  const fetchGroupHotkeys = async () => {
    try {
      const keys = await getGroupHotkeys();
      setHotkeysBoundToGroup(keys);
    } catch (e) {
      console.error("Failed to load group hotkeys", e);
    }
  };

  const fetchSubTagHotkeys = async () => {
    try {
      const keys = await getSubTagHotkeys();
      setHotkeysBoundToSubTag(keys);
    } catch (e) {
      console.error("Failed to load subtag hotkeys", e);
    }
  };

  const fetchItemHotkeys = async () => {
    try {
      const keys = await getItemHotkeys();
      setHotkeysBoundToItem(keys);
    } catch (e) {
      console.error("Failed to load item hotkeys", e);
    }
  };

  useEffect(() => {
    prevHotkeyBinderEnabledRef.current = hotkeyBinderEnabled;
    if (hotkeyBinderEnabled && !isAuxWindow && !isTodoPanelWindow) {
      void fetchGroupHotkeys();
      void fetchSubTagHotkeys();
      void fetchItemHotkeys();
    } else {
      setHotkeysBoundToGroup({});
      setHotkeysBoundToSubTag({});
      setHotkeysBoundToItem({});
    }
  }, [hotkeyBinderEnabled]);

  const handleGroupDragStart = (event: DragStartEvent) => {
    setGroupDragActiveId(event.active.id as string);
  };

  const handleGroupDragEnd = (event: DragEndEvent) => {
    setGroupDragActiveId(null);
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    setGroups((prev) => {
      const oldIndex = prev.findIndex((g) => g.id === active.id);
      const newIndex = prev.findIndex((g) => g.id === over.id);
      if (oldIndex === -1 || newIndex === -1) return prev;
      const next = arrayMove(prev, oldIndex, newIndex);
      void reorderGroups(next.map((g) => g.id)).then((updatedGroups) => {
        setGroups(updatedGroups);
      }).catch((err) => {
        console.error("Failed to reorder groups:", err);
      });
      return next;
    });
  };

  const handleGroupDragCancel = () => {
    setGroupDragActiveId(null);
  };

  const handleGroupHotkeyKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    event.preventDefault();
    event.stopPropagation();

    if (event.key === "Escape") {
      setDialog(null);
      return;
    }

    if (event.key === "Backspace") {
      if (dialog?.type === "group-hotkey") {
        setBusy(true);
        void updateGroupHotkey(dialog.groupId, null).then(async () => {
          const group = groups.find((g) => g.id === dialog.groupId);
          setToast(`分组「${group?.title}」已解除快捷键绑定`);
          setDialog(null);
          const keys = await getGroupHotkeys();
          setHotkeysBoundToGroup(keys);
        }).catch((error) => {
          setToast(`解除绑定失败：${String(error)}`);
        }).finally(() => {
          setBusy(false);
        });
      }
      return;
    }

    const key = event.key;
    const isModifier = ["Control", "Alt", "Shift", "Meta", "OS"].includes(key);

    const keys: string[] = [];
    if (event.ctrlKey) keys.push("Ctrl");
    if (event.altKey) keys.push("Alt");
    if (event.shiftKey) keys.push("Shift");
    if (event.metaKey) keys.push("Win");

    if (!isModifier) {
      let keyName = key;
      if (keyName === " ") keyName = "Space";
      if (keyName.length === 1) {
        keyName = keyName.toUpperCase();
      } else {
        keyName = keyName.charAt(0).toUpperCase() + keyName.slice(1);
      }
      if (!keys.includes(keyName)) {
        keys.push(keyName);
      }
    }

    const combination = keys.slice(0, 4).join("+");
    setDialog((prev) => prev?.type === "group-hotkey" ? { ...prev, value: combination } : prev);
  };

  const handleGroupHotkeyKeyUp = async (event: React.KeyboardEvent<HTMLInputElement>) => {
    event.preventDefault();
    event.stopPropagation();

    if (dialog?.type === "group-hotkey" && dialog.value) {
      const parts = dialog.value.split("+");
      const hasMainKey = parts.length > 0 && !["Ctrl", "Alt", "Shift", "Win"].includes(parts[parts.length - 1]);

      if (hasMainKey) {
        setBusy(true);
        try {
          const group = groups.find((g) => g.id === dialog.groupId);
          await updateGroupHotkey(dialog.groupId, dialog.value);
          setToast(`分组「${group?.title}」已绑定快捷键：${dialog.value}`);
          setDialog(null);
          const keysList = await getGroupHotkeys();
          setHotkeysBoundToGroup(keysList);
        } catch (error) {
          setToast(`绑定失败：${String(error)}`);
        } finally {
          setBusy(false);
        }
      }
    }
  };
  const handleSubTagHotkeyKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    event.preventDefault();
    event.stopPropagation();

    if (event.key === "Escape") {
      setDialog(null);
      return;
    }

    if (event.key === "Backspace") {
      if (dialog?.type === "subtag-hotkey") {
        setBusy(true);
        void updateSubTagHotkey(dialog.subtagPath, null).then(async () => {
          setToast(`子目录「${dialog.subtagPath}」已解除快捷键绑定`);
          setDialog(null);
          await fetchSubTagHotkeys();
        }).catch((error) => {
          setToast(`解除绑定失败：${String(error)}`);
        }).finally(() => {
          setBusy(false);
        });
      }
      return;
    }

    const key = event.key;
    const isModifier = ["Control", "Alt", "Shift", "Meta", "OS"].includes(key);

    const keys: string[] = [];
    if (event.ctrlKey) keys.push("Ctrl");
    if (event.altKey) keys.push("Alt");
    if (event.shiftKey) keys.push("Shift");
    if (event.metaKey) keys.push("Win");

    if (!isModifier) {
      let keyName = key;
      if (keyName === " ") keyName = "Space";
      if (keyName.length === 1) {
        keyName = keyName.toUpperCase();
      } else {
        keyName = keyName.charAt(0).toUpperCase() + keyName.slice(1);
      }
      if (!keys.includes(keyName)) {
        keys.push(keyName);
      }
    }

    const combination = keys.slice(0, 4).join("+");
    setDialog((prev) => prev?.type === "subtag-hotkey" ? { ...prev, value: combination } : prev);
  };

  const handleSubTagHotkeyKeyUp = async (event: React.KeyboardEvent<HTMLInputElement>) => {
    event.preventDefault();
    event.stopPropagation();

    if (dialog?.type === "subtag-hotkey" && dialog.value) {
      const parts = dialog.value.split("+");
      const hasMainKey = parts.length > 0 && !["Ctrl", "Alt", "Shift", "Win"].includes(parts[parts.length - 1]);

      if (hasMainKey) {
        setBusy(true);
        try {
          await updateSubTagHotkey(dialog.subtagPath, dialog.value);
          setToast(`子目录「${dialog.subtagPath}」已绑定快捷键：${dialog.value}`);
          setDialog(null);
          await fetchSubTagHotkeys();
        } catch (error) {
          setToast(`绑定失败：${String(error)}`);
        } finally {
          setBusy(false);
        }
      }
    }
  };

  const handleItemHotkeyKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    event.preventDefault();
    event.stopPropagation();

    if (event.key === "Escape") {
      setDialog(null);
      return;
    }

    if (event.key === "Backspace") {
      if (dialog?.type === "item-hotkey") {
        setBusy(true);
        void updateItemHotkey(dialog.item.id, null).then(async () => {
          setToast(`资源「${dialog.item.title}」已解除快捷键绑定`);
          setDialog(null);
          await fetchItemHotkeys();
        }).catch((error) => {
          setToast(`解除绑定失败：${String(error)}`);
        }).finally(() => {
          setBusy(false);
        });
      }
      return;
    }

    const key = event.key;
    const isModifier = ["Control", "Alt", "Shift", "Meta", "OS"].includes(key);
    const keys: string[] = [];
    if (event.ctrlKey) keys.push("Ctrl");
    if (event.altKey) keys.push("Alt");
    if (event.shiftKey) keys.push("Shift");
    if (event.metaKey) keys.push("Win");

    if (!isModifier) {
      let keyName = key;
      if (keyName === " ") keyName = "Space";
      if (keyName.length === 1) {
        keyName = keyName.toUpperCase();
      } else {
        keyName = keyName.charAt(0).toUpperCase() + keyName.slice(1);
      }
      if (!keys.includes(keyName)) keys.push(keyName);
    }

    const combination = keys.slice(0, 4).join("+");
    setDialog((prev) => prev?.type === "item-hotkey" ? { ...prev, value: combination } : prev);
  };

  const handleItemHotkeyKeyUp = async (event: React.KeyboardEvent<HTMLInputElement>) => {
    event.preventDefault();
    event.stopPropagation();

    if (dialog?.type === "item-hotkey" && dialog.value) {
      const parts = dialog.value.split("+");
      const hasMainKey = parts.length > 0 && !["Ctrl", "Alt", "Shift", "Win"].includes(parts[parts.length - 1]);
      if (hasMainKey) {
        setBusy(true);
        try {
          await updateItemHotkey(dialog.item.id, dialog.value);
          setToast(`资源「${dialog.item.title}」已绑定快捷键：${dialog.value}`);
          setDialog(null);
          await fetchItemHotkeys();
        } catch (error) {
          setToast(`绑定失败：${String(error)}`);
        } finally {
          setBusy(false);
        }
      }
    }
  };

  const checkForUpdates = async (manual: boolean) => {
    if (!isTauriRuntime()) {
      if (manual) {
        const message = "当前处于浏览器开发环境，无法执行自动更新。";
        setUpdateCheckMessage(message);
        setToast(message);
      }
      return;
    }
    setIsCheckingForUpdate(true);
    if (manual) setUpdateCheckMessage("正在检查 GitHub Release 中的更新…");
    try {
      const { check } = await import("@tauri-apps/plugin-updater");
      const update = await check();
      if (update) {
        setUpdaterError(null);
        setUpdateCheckMessage(`发现新版本 v${update.version}，请确认下载并安装。`);
        setDialog({
          type: "app-update",
          version: update.version,
          body: update.body || "",
          pendingUpdate: update,
        });
      } else {
        if (manual) {
          const message = `当前已是最新版本 (v${APP_VERSION})`;
          setUpdateCheckMessage(message);
          setToast(message);
        }
      }
    } catch (err) {
      console.error("Failed to check for updates:", err);
      if (manual) {
        const message = `检查更新失败：${String(err)}`;
        setUpdateCheckMessage(message);
        setToast(message);
      }
    } finally {
      setIsCheckingForUpdate(false);
    }
  };

  const startAppUpdate = async (pendingUpdate: any) => {
    setUpdaterError(null);
    if (!pendingUpdate || typeof pendingUpdate.downloadAndInstall !== "function") {
      const err = "未获取到有效的自动更新包句柄。您可以点击下方按钮前往 GitHub Releases 页面手动下载最新安装包。";
      setUpdaterError(err);
      setToast(err);
      return;
    }
    setUpdateProgress(0);
    setUpdatingState("downloading");
    try {
      let downloaded = 0;
      let contentLength = 0;
      await pendingUpdate.downloadAndInstall((event: any) => {
        switch (event.event) {
          case "Started":
            contentLength = event.data.contentLength || 0;
            break;
          case "Progress":
            downloaded += event.data.chunkLength;
            if (contentLength > 0) {
              setUpdateProgress(Math.round((downloaded / contentLength) * 100));
            }
            break;
          case "Finished":
            setUpdatingState("applying");
            break;
        }
      });
      setToast("更新包下载完成，应用即将自动重启...");
      setUpdateCheckMessage("更新已安装，正在重新启动 OrbitStart…");
      setTimeout(() => {
        void import("@tauri-apps/plugin-process")
          .then(({ relaunch }) => relaunch())
          .catch((error) => {
            console.error("Failed to relaunch after update:", error);
            setToast(`更新已安装，但自动重启失败：${String(error)}`);
            setUpdatingState("idle");
          });
      }, 1500);
    } catch (err) {
      console.error("Failed to download and install update:", err);
      const errMsg = String(err);
      const is404 = errMsg.includes("404") || errMsg.includes("not found") || errMsg.includes("Not Found");
      const userFriendlyError = is404
        ? "GitHub Releases 远程下载资源尚未发布就绪 (HTTP 404)。请稍等片刻重试，或点击下方按钮手动下载安装包。"
        : `下载更新失败：${errMsg}。网络连接可能受限，建议点击下方按钮前往 GitHub 手动下载。`;
      setUpdaterError(userFriendlyError);
      setToast(userFriendlyError);
      setUpdatingState("idle");
    }
  };

  const isLite = import.meta.env.VITE_APP_LITE === "true";
  const tripsFeatureEnabled = !isLite && (!pluginStateReady || pluginEnabled("tips-search"));
  const obsidianFeatureEnabled = !isLite && (!pluginStateReady || (pluginEnabled("core-obsidian") && pluginEnabled("obsidian-search")));
  const workspacesFeatureEnabled = !isLite && (!pluginStateReady || pluginEnabled("workspaces"));
  const pickingWorkspace = composing && batchMode && workspacesFeatureEnabled;
  const workspacePlugin = plugins.find(plugin => plugin.id === "workspaces");
  const mainWindow = !isAuxWindow && !isTodoPanelWindow && !isBubbleWindow;
  const [desktopNeedsTasks, setDesktopNeedsTasks] = useState(false);
  const needsTasks = mainWindow && ((activeView === "dashboard" && (settings?.workbenchVisible ?? !hideWorkbench)) || activeView === "tasks" || (activeView === "desktop" && desktopNeedsTasks) ||
    (paletteOpen && !!deferredPaletteQuery.trim()) || (commandBarOpen && !!deferredCommandBarQuery.trim()));
  const needsNotes = mainWindow && activeView === "obsidian" && obsidianFeatureEnabled;
  const needsVaults = needsNotes || (obsidianFeatureEnabled && settingsSection === "obsidian" &&
    (isAuxWindow || !!localAuxPanel || activeView === "settings"));

  useEffect(() => {
    let cancelled = false;
    setTaskLoadError("");
    if (!needsTasks) {
      setLocalTasks(null);
      return;
    }
    listLocalTasks().then(tasks => {
      if (!cancelled) setLocalTasks(tasks);
    }).catch(error => {
      if (!cancelled) setTaskLoadError(String(error));
    });
    return () => { cancelled = true; };
  }, [needsTasks, taskRevision]);
  const effectivePlugins = useMemo(
    () => plugins.map((plugin) => {
      if (plugin.id === "obsidian-search" && !obsidianFeatureEnabled) {
        return { ...plugin, enabled: false };
      }
      return plugin;
    }),
    [plugins, obsidianFeatureEnabled]
  );
  const pluginHost = useMemo(() => createOrbitPluginHost(effectivePlugins), [effectivePlugins]);

  useEffect(() => {
    if (isTauriRuntime()) {
      void getAutostartEnabled()
        .then(setAutostartState)
        .catch((error) => {
          console.error("Failed to read autostart state:", error);
          setToast(`无法读取开机启动状态：${String(error)}`);
        });
    }
  }, []);

  useEffect(() => {
    if (isTodoPanelWindow) {
      document.body.classList.add("todo-body");
    } else {
      document.body.classList.remove("todo-body");
    }
  }, [isTodoPanelWindow]);

  useEffect(() => {
    if (isAuxWindow) {
      document.body.classList.add("aux-body");
    } else {
      document.body.classList.remove("aux-body");
    }
  }, [isAuxWindow]);

  useEffect(() => {
    if (isBubbleWindow) {
      document.body.classList.add("bubble-body");
      document.documentElement.classList.add("bubble-html");
    } else {
      document.body.classList.remove("bubble-body");
      document.documentElement.classList.remove("bubble-html");
    }
  }, [isBubbleWindow]);

  useEffect(() => {
    setLocalOrder(items.map((item) => item.id));
  }, [items]);

  const debouncedReorder = useMemo(
    () =>
      debounce(async (orderedIds: string[]) => {
        try {
          await reorderItems(orderedIds);
        } catch (error) {
          console.error("Failed to persist reorder:", error);
        }
      }, 300),
    []
  );

  const sensors = useSensors(
    useSensor(SmartMouseSensor, {
      activationConstraint: {
        distance: 8,
      },
    }),
    useSensor(SmartTouchSensor, {
      activationConstraint: {
        delay: 250,
        tolerance: 8,
      },
    })
  );

  const [dockResourceIds, setDockResourceIds] = useState<ReadonlySet<string>>(() => new Set());
  const [dockScopeLabel, setDockScopeLabel] = useState("全局常用栏");
  const [orbitDesktopFocusTab, setOrbitDesktopFocusTab] = useState<string | null>(null);
  const [orbitDesktopFocusSeq, setOrbitDesktopFocusSeq] = useState(0);

  const syncDockMetaFromLabState = useCallback((payload: LabState | null | undefined) => {
    if (!payload) return;
    const ids = new Set<string>();
    for (const entry of payload.dockEntries ?? []) {
      if (entry.type === "item") {
        ids.add(entry.resourceId);
      } else if (entry.type === "folder") {
        for (const child of entry.items ?? []) {
          ids.add(child.resourceId);
        }
      }
    }
    setDockResourceIds(ids);
    const scope = payload.settings?.dock?.scope ?? "global";
    if (scope === "perDesktop") {
      const desk = (payload.desktops ?? []).find((d) => d.id === payload.activeDesktopId);
      setDockScopeLabel(desk ? `桌面：${desk.name}` : "当前桌面常用栏");
    } else {
      setDockScopeLabel("全局常用栏");
    }
  }, []);

  useEffect(() => {
    if (!mainWindow || !isTauriRuntime()) return;
    let active = true;
    void invoke<LabState>("d0_get_state")
      .then((payload) => {
        if (active) syncDockMetaFromLabState(payload);
      })
      .catch(() => {});
    const offState = listen<LabState>("d0://state-changed", (event) => {
      syncDockMetaFromLabState(event.payload);
    });
    const offFocusTab = listen<string>("d0://focus-tab", (event) => {
      const nextTab = typeof event.payload === "string" ? event.payload.trim() : "";
      if (nextTab) {
        setOrbitDesktopFocusTab(nextTab);
        setOrbitDesktopFocusSeq((n) => n + 1);
      }
      setLegacyDesktopEditorOpen(false);
      setActiveView("desktop");
    });
    return () => {
      active = false;
      void offState.then((unlisten) => unlisten()).catch(() => {});
      void offFocusTab.then((unlisten) => unlisten()).catch(() => {});
    };
  }, [mainWindow, syncDockMetaFromLabState]);

  const addResourcesToOrbitDock = useCallback(async (resourceIds: string[]) => {
    if (!isTauriRuntime() || resourceIds.length === 0) return;
    try {
      const res = await invoke<{
        state: LabState;
        added: number;
        alreadyInDock: number;
      }>("d0_dock_add_resources", { resourceIds, scopeKey: null });
      syncDockMetaFromLabState(res.state);
      if (res.added > 0) {
        if (resourceIds.length === 1) {
          const single = items.find((it) => it.id === resourceIds[0]);
          setToast(single ? `已将「${single.title}」移动到 Orbit Dock` : "已移动到 Orbit Dock");
        } else {
          setToast(
            res.alreadyInDock > 0
              ? `已添加 ${res.added} 项到 Orbit Dock（${res.alreadyInDock} 项已在栏内）`
              : `已添加 ${res.added} 项到 Orbit Dock`
          );
        }
      } else if (res.alreadyInDock > 0) {
        setToast(resourceIds.length === 1 ? "该资源已在 Orbit Dock 中" : "所选资源均已在 Orbit Dock 中");
      }
    } catch (error) {
      setToast(`移动到 Orbit Dock 失败：${String(error)}`, "error");
    }
  }, [items, setToast, syncDockMetaFromLabState]);

  const removeResourceFromOrbitDock = useCallback(async (item: OrbitItem) => {
    if (!isTauriRuntime()) return;
    try {
      const nextState = await invoke<LabState>("d0_dock_remove_resource", {
        resourceId: item.id,
        scopeKey: null
      });
      syncDockMetaFromLabState(nextState);
      setToast(`已将「${item.title}」从 Orbit Dock 移出`);
    } catch (error) {
      setToast(`从 Orbit Dock 移出失败：${String(error)}`, "error");
    }
  }, [setToast, syncDockMetaFromLabState]);

  const toggleResourceOrbitDock = useCallback((item: OrbitItem) => {
    if (dockResourceIds.has(item.id)) {
      void removeResourceFromOrbitDock(item);
    } else {
      void addResourcesToOrbitDock([item.id]);
    }
  }, [addResourcesToOrbitDock, dockResourceIds, removeResourceFromOrbitDock]);

  const handleDragStart = (event: DragStartEvent) => {
    setActiveId(event.active.id as string);
  };

  const customCollisionDetection = (args: any) => {
    // 1. Get collisions from both pointerWithin and rectIntersection
    const pointerCollisions = pointerWithin(args);
    const activeIdStr = String(args.active.id);
    if (!activeIdStr.startsWith("subtag-sortable-")) {
      const dockHit = pointerCollisions.find((c) => String(c.id) === "droppable-orbit-dock");
      if (dockHit) {
        return [dockHit];
      }
    }
    const rectCollisions = rectIntersection(args);
    
    // Merge them to ensure active card overlap is detected even if mouse pointer is outside
    let collisions = [...pointerCollisions];
    for (const rc of rectCollisions) {
      if (!collisions.some((c) => c.id === rc.id)) {
        collisions.push(rc);
      }
    }
    
    // Fall back to closestCenter if no collisions found
    if (collisions.length === 0) {
      collisions = closestCenter(args);
    }
    
    if (collisions.length === 0) return [];
    
    const resolvedCollisions = [...collisions];
    const activeId = args.active.id;
    const activeItem = itemById.get(String(activeId));
    const activeSubTag = activeItem ? (activeItem.subTag || "") : "";
    
    for (const collision of collisions) {
      const collisionIdStr = String(collision.id);
      if (collisionIdStr === "droppable-orbit-dock") continue;
      
      // If it's a resource card collision
      if (!collisionIdStr.startsWith("droppable-subtag-")) {
        const collidedItem = itemById.get(collisionIdStr);
        if (collidedItem) {
          const itemSubTag = collidedItem.subTag || "";
          
          // Only trigger overlay if it is a DIFFERENT directory
          if (itemSubTag !== activeSubTag) {
            const parentContainerId = itemSubTag === "" 
              ? "droppable-subtag-root" 
              : `droppable-subtag-${itemSubTag}`;
            
            // Add the parent container to the collisions list if not already present
            if (!resolvedCollisions.some((c) => c.id === parentContainerId)) {
              const parentContainer = args.droppableContainers.find((c: any) => c.id === parentContainerId);
              if (parentContainer) {
                resolvedCollisions.push({
                  id: parentContainerId,
                  data: { droppableContainer: parentContainer }
                });
              }
            }
          }
        }
      } else {
        // If it's a directory container collision directly,
        // we should check if it's the active item's own directory.
        const targetSubTag = collisionIdStr === "droppable-subtag-root" 
          ? "" 
          : collisionIdStr.replace("droppable-subtag-", "");
          
        if (targetSubTag === activeSubTag) {
          // It's the same directory, remove it from resolvedCollisions so it doesn't show the overlay
          const index = resolvedCollisions.findIndex((c) => c.id === collisionIdStr);
          if (index !== -1) {
            resolvedCollisions.splice(index, 1);
          }
        }
      }
    }
    
    return resolvedCollisions;
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveId(null);
    const { active, over } = event;
    const activeIdStr = active.id as string;
    if (!over) {
      if (isTauriRuntime() && !activeIdStr.startsWith("subtag-sortable-")) {
        void invoke<{
          hit: boolean;
          added: number;
          alreadyInDock: boolean;
        }>("d0_dock_drop_resource_at_cursor", { resourceId: activeIdStr })
          .then((res) => {
            if (!res.hit) return;
            const item = itemById.get(activeIdStr);
            if (res.added > 0) {
              setToast(item ? `已将「${item.title}」拖入 Orbit Dock` : "已拖入 Orbit Dock");
            } else if (res.alreadyInDock) {
              setToast(item ? `「${item.title}」已在 Orbit Dock 中` : "该资源已在 Orbit Dock 中");
            }
          })
          .catch(() => {});
      }
      return;
    }

    const overIdStr = over.id as string;

    if (overIdStr === "droppable-orbit-dock" && !activeIdStr.startsWith("subtag-sortable-")) {
      void addResourcesToOrbitDock([activeIdStr]);
      return;
    }

    // Sub-directory drag sorting
    if (activeIdStr.startsWith("subtag-sortable-")) {
      const activePath = activeIdStr.replace("subtag-sortable-", "");
      let overPath = overIdStr.startsWith("subtag-sortable-")
        ? overIdStr.replace("subtag-sortable-", "")
        : overIdStr.startsWith("droppable-subtag-")
        ? overIdStr.replace("droppable-subtag-", "")
        : "";

      if (!overPath) {
        const overItem = items.find((item) => item.id === overIdStr);
        if (overItem && overItem.subTag) {
          overPath = overItem.subTag;
        }
      }

      if (overPath && activePath !== overPath) {
        setSubTagOrder((prev) => {
          const currentOrder = [...prev];
          if (!currentOrder.includes(activePath)) {
            currentOrder.push(activePath);
          }
          if (!currentOrder.includes(overPath)) {
            currentOrder.push(overPath);
          }
          const oldIndex = currentOrder.indexOf(activePath);
          const newIndex = currentOrder.indexOf(overPath);
          if (oldIndex === -1 || newIndex === -1) return prev;
          return arrayMove(currentOrder, oldIndex, newIndex);
        });
      }
      return;
    }

    // 1. Drop resource card on a subtag target (either droppable or sortable subtag ID)
    if (!activeIdStr.startsWith("subtag-sortable-")) {
      let targetSubTag: string | null = null;
      if (overIdStr.startsWith("droppable-subtag-")) {
        targetSubTag = overIdStr === "droppable-subtag-root" ? "" : overIdStr.replace("droppable-subtag-", "");
      } else if (overIdStr.startsWith("subtag-sortable-")) {
        targetSubTag = overIdStr.replace("subtag-sortable-", "");
      }

      if (targetSubTag !== null) {
        const activeItem = itemById.get(activeIdStr);
        if (activeItem && (activeItem.subTag || "") !== targetSubTag) {
          const previousItem = activeItem;
          const optimistic = { ...activeItem, subTag: targetSubTag };
          applyItemUpdate(optimistic);
          updateItem(optimistic)
            .then((updated) => applyItemUpdate(updated))
            .catch((err) => {
              applyItemUpdate(previousItem);
              setToast(`移动失败: ${String(err)}`, "error");
            });
        }
        return;
      }
    }

    // 2. Drop on another card belonging to a different subTag
    const activeItem = itemById.get(activeIdStr);
    const overItem = itemById.get(overIdStr);
    if (activeItem && overItem && (activeItem.subTag || "") !== (overItem.subTag || "")) {
      const targetSubTag = overItem.subTag || "";
      const previousItem = activeItem;
      const optimistic = { ...activeItem, subTag: targetSubTag };
      applyItemUpdate(optimistic);
      updateItem(optimistic)
        .then((updated) => applyItemUpdate(updated))
        .catch((err) => {
          applyItemUpdate(previousItem);
          setToast(`移动失败: ${String(err)}`, "error");
        });
      return;
    }

    // 3. Drop on another card within the same subTag (local sorting)
    if (activeIdStr === overIdStr) return;
    setLocalOrder((prev) => {
      const oldIndex = prev.indexOf(activeIdStr);
      const newIndex = prev.indexOf(overIdStr);
      if (oldIndex === -1 || newIndex === -1) return prev;
      const next = arrayMove(prev, oldIndex, newIndex);
      void debouncedReorder(next);
      return next;
    });
  };

  const handleDragCancel = () => {
    setActiveId(null);
  };

  const handleStatisticsDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setWorkbenchStatisticsOrder((prev) => {
      const oldIndex = prev.indexOf(active.id as string);
      const newIndex = prev.indexOf(over.id as string);
      if (oldIndex === -1 || newIndex === -1) return prev;
      return arrayMove(prev, oldIndex, newIndex);
    });
  };

  const handleActionsDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setWorkbenchActionsOrder((prev) => {
      const oldIndex = prev.indexOf(active.id as string);
      const newIndex = prev.indexOf(over.id as string);
      if (oldIndex === -1 || newIndex === -1) return prev;
      return arrayMove(prev, oldIndex, newIndex);
    });
  };

  function applySnapshot(snapshot: Awaited<ReturnType<typeof loadSnapshot>>) {
    if (!isAuxWindow || (auxCatalogNeeded.current && snapshot.itemCount === undefined)) {
      // Imports and explicit reloads can replace Tips without changing IDs.
      tripCountScope.current = null;
      setTripCountRevision(value => value + 1);
      setItems(snapshot.items);
      setSelectedIds(previous => {
        if (!previous.length) return previous;
        const available = new Set(snapshot.items.map(item => item.id));
        const remaining = previous.filter(id => available.has(id));
        return remaining.length === previous.length ? previous : remaining;
      });
    }
    if (isAuxWindow) setAuxItemCount(snapshot.itemCount ?? snapshot.items.length);
    setGroups(snapshot.groups);
    setCommands(snapshot.commands);
    setPlugins(snapshot.plugins);
    setThemes(snapshot.themes);
    setSettings(snapshot.settings);
    setLogRevision(value => value + 1);
    setSnapshotLoading(false);
  }

  function applyPluginStateUpdate(update: PluginStateUpdate) {
    setCommands(update.commands);
    setPlugins(update.plugins);
    setSettings(update.settings);
  }

  function applyItemUpdate(item: OrbitItem) {
    const compact = compactCatalogItem(item);
    setItems((previous) => upsertItemById(previous, compact));
  }

  function replaceResourceMotionTimer(key: string, durationMs: number, callback: () => void) {
    const current = resourceMotionTimersRef.current.get(key);
    if (current) clearTimeout(current);
    if (durationMs <= 0) {
      resourceMotionTimersRef.current.delete(key);
      callback();
      return;
    }
    const timer = setTimeout(() => {
      resourceMotionTimersRef.current.delete(key);
      callback();
    }, durationMs);
    resourceMotionTimersRef.current.set(key, timer);
  }

  function markResourcesAsNew(ids: string[]) {
    if (document.documentElement.dataset.motion === "off") return;
    const visibleIds = ids.filter(Boolean).slice(0, 8);
    if (visibleIds.length === 0) return;
    setNewResourceIds((previous) => Array.from(new Set([...previous, ...visibleIds])));
  }

  function completeNewResourceAnimation(id: string) {
    setNewResourceIds((previous) =>
      previous.includes(id)
        ? previous.filter((candidate) => candidate !== id)
        : previous
    );
  }

  function beginItemDeletion(id: string) {
    resourceDeletionInFlightRef.current.add(id);
    resourceDeletionAnimationCompletedRef.current.delete(id);
    resourceDeletionBackendCompletedRef.current.delete(id);
    setDeletingResourceIds((previous) => (previous.includes(id) ? previous : [...previous, id]));
  }

  function finalizeItemDeletion(id: string) {
    resourceDeletionInFlightRef.current.delete(id);
    resourceDeletionAnimationCompletedRef.current.delete(id);
    resourceDeletionBackendCompletedRef.current.delete(id);
    setItems((previous) => removeItemById(previous, id));
    setSelectedIds(previous => previous.includes(id) ? previous.filter(key => key !== id) : previous);
    setDeletingResourceIds((previous) =>
      previous.filter((candidate) => candidate !== id)
    );
    setNewResourceIds((previous) =>
      previous.filter((candidate) => candidate !== id)
    );
    setResourceLaunchStates((previous) => {
      if (!(id in previous)) return previous;
      const next = { ...previous };
      delete next[id];
      return next;
    });
    setTripCounts((previous) => {
      if (!(id in previous)) return previous;
      const next = { ...previous };
      delete next[id];
      return next;
    });
  }

  function isResourceRowRendered(id: string) {
    return Array.from(
      document.querySelectorAll<HTMLElement>("[data-resource-id]")
    ).some((row) => row.dataset.resourceId === id);
  }

  function applyItemDeletion(id: string) {
    if (!resourceDeletionInFlightRef.current.has(id)) {
      // Deletions broadcast from another window have no local exit animation
      // handshake. Apply them immediately instead of waiting for an
      // animationend event that this renderer can never receive.
      finalizeItemDeletion(id);
      return;
    }
    resourceDeletionBackendCompletedRef.current.add(id);
    if (
      resourceDeletionAnimationCompletedRef.current.has(id) ||
      !isResourceRowRendered(id)
    ) {
      finalizeItemDeletion(id);
    }
  }

  function completeItemDeletionAnimation(id: string) {
    if (!resourceDeletionInFlightRef.current.has(id)) return;
    resourceDeletionAnimationCompletedRef.current.add(id);
    if (resourceDeletionBackendCompletedRef.current.has(id)) {
      finalizeItemDeletion(id);
    }
  }

  function restoreFailedItemDeletion(id: string) {
    resourceDeletionInFlightRef.current.delete(id);
    resourceDeletionAnimationCompletedRef.current.delete(id);
    resourceDeletionBackendCompletedRef.current.delete(id);
    setDeletingResourceIds((previous) => previous.filter((candidate) => candidate !== id));
    setResourceLaunchStates((previous) => ({ ...previous, [id]: "delete-error" }));
    replaceResourceMotionTimer(`launch:${id}`, 1200, () => {
      setResourceLaunchStates((previous) => ({ ...previous, [id]: "idle" }));
    });
  }

  async function reload() {
    const wasHotkeyBinderEnabled = prevHotkeyBinderEnabledRef.current;
    const snapshot = await loadSnapshot(isAuxWindow && !auxCatalogNeeded.current ? "aux" : "main");
    applySnapshot(snapshot);
    if (isAuxWindow) return snapshot;
    const nextHotkeyBinderEnabled = snapshot.plugins.some((p) => p.id === "hotkey-binder" && p.enabled);
    if (nextHotkeyBinderEnabled && wasHotkeyBinderEnabled) {
      // Cold boot (false -> true) lets the hotkeyBinderEnabled useEffect perform
      // the single initial fetch; subsequent reloads refresh hotkeys explicitly.
      void fetchGroupHotkeys();
      void fetchSubTagHotkeys();
      void fetchItemHotkeys();
    } else if (!nextHotkeyBinderEnabled) {
      setHotkeysBoundToGroup({});
      setHotkeysBoundToSubTag({});
      setHotkeysBoundToItem({});
    }
    return snapshot;
  }

  async function refreshTripSearch(queryText = tripsQuery) {
    const seq = ++tripSearchSeqRef.current;
    const results = await searchTrips(queryText);
    if (seq === tripSearchSeqRef.current) {
      setTripSearchResults(results);
    }
  }

  async function handleTripsChanged() {
    tripCountScope.current = null;
    setTripCountRevision(value => value + 1);
    if (activeView === "trips") await refreshTripSearch();
  }

  async function refreshObsidian(queryText = obsidianQuery, vaultId = activeObsidianVault) {
    const seq = ++obsidianSearchSeqRef.current;
    if (!needsNotes) {
      if (needsVaults) {
        const vaults = await listObsidianVaults();
        if (seq === obsidianSearchSeqRef.current) setObsidianVaults(vaults);
      }
      return;
    }
    const [vaultList, taskList, noteList] = await Promise.all([
      listObsidianVaults(),
      noteTaskPage({ filter: "open", query: queryText, today: todayKey(), vaultId: vaultId === "all" ? undefined : vaultId }),
      listObsidianNotes({ vaultId: vaultId === "all" ? undefined : vaultId, query: queryText })
    ]);
    if (seq === obsidianSearchSeqRef.current) {
      setObsidianVaults(vaultList);
      setObsidianCounts(taskList.counts);
      setObsidianNotes(noteList);
    }
  }

  async function handleObsidianChanged() {
    await refreshObsidian();
  }

  useEffect(() => {
    if (isTodoPanelWindow) {
      loadWindowAppearance().then(({ themes, settings }) => {
        setThemes(themes);
        setSettings(settings);
      }).catch(error => setToast(`待办外观加载失败：${String(error)}`, "error"))
        .finally(() => setSnapshotLoading(false));
      return;
    }
    reload()
      .catch((error) => setToast(`加载失败：${String(error)}`, "error"))
      .finally(() => setSnapshotLoading(false));
  }, [isTodoPanelWindow]);

  useEffect(() => {
    if (!mainWindow || activeView !== "logs" || snapshotLoading) {
      setLogs(previous => previous.length ? [] : previous);
      return;
    }
    let cancelled = false;
    setLogError("");
    setLoadingLogs(true);
    loadCatalogLogs()
      .then(next => { if (!cancelled) setLogs(next); })
      .catch(error => { if (!cancelled) setLogError(String(error)); })
      .finally(() => { if (!cancelled) setLoadingLogs(false); });
    return () => { cancelled = true; };
  }, [mainWindow, activeView, snapshotLoading, logRevision]);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let frame1 = 0;
    let frame2 = 0;
    frame1 = window.requestAnimationFrame(() => {
      frame2 = window.requestAnimationFrame(() => {
        revealCurrentWindow();
      });
    });
    return () => {
      window.cancelAnimationFrame(frame1);
      window.cancelAnimationFrame(frame2);
    };
  }, []);

  useEffect(() => {
    const currentWindow = getAppWindow();
    if (!currentWindow || !isTauriRuntime()) return;
    let disposed = false;
    let resizeTimer: number | null = null;
    let unlistenResize: (() => void) | null = null;

    const syncMaximized = () => {
      void currentWindow
        .isMaximized()
        .then((maximized) => {
          if (!disposed) setIsWindowMaximized(maximized);
        })
        .catch(() => undefined);
    };

    syncMaximized();
    void currentWindow
      .onResized(() => {
        if (resizeTimer !== null) window.clearTimeout(resizeTimer);
        resizeTimer = window.setTimeout(() => {
          resizeTimer = null;
          syncMaximized();
        }, 80);
      })
      .then((unlisten) => {
        if (disposed) unlisten();
        else unlistenResize = unlisten;
      })
      .catch(() => undefined);

    return () => {
      disposed = true;
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      unlistenResize?.();
    };
  }, []);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let disposed = false;
    const disposers: Array<() => void> = [];

    let countTimer = 0;
    let countRequest = 0;
    const refreshCount = () => {
      if (!isAuxWindow) return;
      window.clearTimeout(countTimer);
      const request = ++countRequest;
      countTimer = window.setTimeout(() => {
        void loadCatalogCount().then(count => {
          if (!disposed && countRequest === request) setAuxItemCount(count);
        }).catch(console.error);
      }, 150);
    };
    void Promise.all([
      ...(!isTodoPanelWindow ? [
        listen<OrbitItem>("orbit://item-created", (event) => {
          refreshCount();
          if (mainWindow || auxCatalogNeeded.current) applyItemUpdate(event.payload);
        }),
        listen<OrbitItem>("orbit://item-updated", (event) => {
          if (mainWindow || auxCatalogNeeded.current) applyItemUpdate(event.payload);
        }),
        listen<{ id: string }>("orbit://item-deleted", (event) => {
          refreshCount();
          if (mainWindow || auxCatalogNeeded.current) applyItemDeletion(event.payload.id);
        })
      ] : []),
      listen<AppSettings>("orbit://settings-updated", (event) => setSettings(event.payload)),
      listen<PluginStateUpdate>("orbit://plugin-state-updated", (event) => applyPluginStateUpdate(event.payload))
    ])
      .then((nextDisposers) => {
        if (disposed) {
          nextDisposers.forEach((dispose) => dispose());
        } else {
          disposers.push(...nextDisposers);
        }
      })
      .catch((error) => console.error("Failed to subscribe to catalog item events", error));

    return () => {
      disposed = true;
      window.clearTimeout(countTimer);
      disposers.splice(0).forEach((dispose) => dispose());
    };
  }, []);

  useEffect(() => {
    if (!mainWindow || !tripsFeatureEnabled || !items.length) {
      tripCountScope.current = null;
      setTripCounts(previous => Object.keys(previous).length ? {} : previous);
      return;
    }
    const scope = tripCountScope.current;
    if (scope && ("pending" in scope
      ? scope.pending.length === items.length && items.every((item, i) => scope.pending[i] === item.id)
      : scope.size === items.length && items.every(item => Object.prototype.hasOwnProperty.call(scope.counts, item.id))
    )) return;
    const request = { pending: items.map(item => item.id) };
    tripCountScope.current = request;
    void tripCountForItems(request.pending).then(counts => {
      if (tripCountScope.current !== request) return;
      tripCountScope.current = { size: request.pending.length, counts };
      setTripCounts(counts);
    }).catch(error => {
      if (tripCountScope.current !== request) return;
      tripCountScope.current = null;
      console.warn("Failed to load trip counts", error);
    });
  }, [items, tripsFeatureEnabled, mainWindow, tripCountRevision]);

  useEffect(() => {
    if (!mainWindow || activeView !== "trips" || !tripsFeatureEnabled) {
      setTripSearchResults([]);
      return;
    }
    const delayMs = tripsQuery.trim().length > 0 ? 150 : 0;
    const timer = window.setTimeout(() => {
      refreshTripSearch(tripsQuery).catch((error) => console.warn("Failed to search trips", error));
    }, delayMs);
    return () => {
      window.clearTimeout(timer);
      tripSearchSeqRef.current += 1;
    };
  }, [tripsQuery, tripsFeatureEnabled, activeView, mainWindow]);

  useEffect(() => {
    if (!needsNotes) {
      setObsidianCounts({ open: 0, today: 0 });
      setObsidianNotes([]);
    }
    if (!needsVaults) {
      setObsidianVaults([]);
      return;
    }
    const delayMs = obsidianQuery.trim().length > 0 ? 150 : 0;
    const timer = window.setTimeout(() => {
      refreshObsidian(obsidianQuery, activeObsidianVault).catch((error) => console.warn("Failed to load Obsidian index", error));
    }, delayMs);
    return () => {
      window.clearTimeout(timer);
      obsidianSearchSeqRef.current += 1;
    };
  }, [obsidianQuery, activeObsidianVault, needsNotes, needsVaults]);

  useLayoutEffect(() => {
    const el = workspaceScrollRef.current;
    if (!el) return;
    el.scrollTop = viewScrollTopsRef.current[activeView] ?? 0;
  }, [activeView]);

  useEffect(() => {
    if (!pluginStateReady) return;
    if (activeView === "trips" && !tripsFeatureEnabled) {
      setActiveView("dashboard");
      setTripPanelItem(null);
      setTripPanelHighlightId(null);
    }
    if ((activeView === "obsidian" && !obsidianFeatureEnabled) ||
        (activeView === "workspaces" && isLite)) {
      setActiveView("dashboard");
    }
  }, [activeView, pluginStateReady, tripsFeatureEnabled, obsidianFeatureEnabled, workspacesFeatureEnabled]);

  useEffect(() => {
    if (!pluginStateReady) return;
    if (settingsSection === "obsidian" && !obsidianFeatureEnabled) {
      setSettingsSection("plugins");
    }
  }, [settingsSection, pluginStateReady, obsidianFeatureEnabled]);

  useEffect(() => {
    const onToast = (event: Event) => {
      const message = (event as CustomEvent<string>).detail;
      setToast(message);
    };
    window.addEventListener("orbit-toast", onToast);
    return () => window.removeEventListener("orbit-toast", onToast);
  }, []);

  useEffect(() => {
    const onOpenTrip = (event: Event) => {
      if (!tripsFeatureEnabled) {
        setToast("Tips 插件已停用，可在插件管理中重新启用。");
        return;
      }
      const detail = (event as CustomEvent<{ itemId: string; tripId?: string }>).detail;
      if (!detail.itemId) {
        setActiveView("trips");
        return;
      }
      const item = items.find((candidate) => candidate.id === detail.itemId);
      if (!item) {
        setToast("未找到关联资源");
        return;
      }
      setActiveView("trips");
      setTripPanelItem(item);
      setTripPanelHighlightId(detail.tripId ?? null);
    };
    window.addEventListener("orbit-open-trip", onOpenTrip);
    return () => window.removeEventListener("orbit-open-trip", onOpenTrip);
  }, [items, tripsFeatureEnabled]);

  useEffect(() => {
    const onOpenObsidian = () => {
      if (!obsidianFeatureEnabled) {
        setToast("Obsidian 插件已停用，可在插件管理中重新启用。");
        return;
      }
      setActiveView("obsidian");
    };
    const onObsidianChanged = () => {
      if (!obsidianFeatureEnabled) return;
      void handleObsidianChanged();
    };
    const off = isTauriRuntime() && (isTodoPanelWindow || obsidianFeatureEnabled)
      ? listen("orbit://obsidian-changed", () => {
          if (isTodoPanelWindow || activeViewRef.current === "tasks") setTodoRevision(n => n + 1);
          if (!isTodoPanelWindow && (needsNotes || needsVaults)) onObsidianChanged();
        })
      : undefined;
    window.addEventListener("orbit-open-obsidian", onOpenObsidian);
    window.addEventListener("orbit://obsidian-changed", onObsidianChanged);
    return () => {
      void off?.then(fn => fn()).catch(console.error);
      window.removeEventListener("orbit-open-obsidian", onOpenObsidian);
      window.removeEventListener("orbit://obsidian-changed", onObsidianChanged);
    };
  }, [obsidianQuery, activeObsidianVault, obsidianFeatureEnabled, needsNotes, needsVaults]);

  useEffect(() => {
    if (!isTodoPanelWindow || !todoPanelPayload.noteId) return;
    let cancelled = false;
    setTodoPanelLoading(true);
    listObsidianNoteTasks(todoPanelPayload.noteId)
      .then((tasks) => {
        if (!cancelled) setTodoPanelTasks(tasks);
      })
      .catch((error) => {
        if (!cancelled) {
          setTodoPanelTasks([]);
          setToast(`读取待办失败：${String(error)}`);
        }
      })
      .finally(() => {
        if (!cancelled) setTodoPanelLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isTodoPanelWindow, todoPanelPayload.noteId, todoRevision]);

  useEffect(() => {
    if (!isTodoPanelWindow || !isTauriRuntime()) return;
    let unlisten: (() => void) | undefined;
    let disposed = false;
    import("@tauri-apps/api/event")
      .then(({ listen }) => listen<TodoPanelPayload>("orbit://todo-note", (event) => {
        setTodoPanelPayload(event.payload);
      }))
      .then((nextUnlisten) => {
        if (disposed) {
          nextUnlisten();
        } else {
          unlisten = nextUnlisten;
        }
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [isTodoPanelWindow]);

  useEffect(() => {
    if (isTodoPanelWindow || isAuxWindow || isBubbleWindow || !isTauriRuntime()) return;
    
    let unlisten: (() => void) | undefined;
    let disposed = false;
    
    import("@tauri-apps/api/event")
      .then(({ listen }) => listen<string>("orbit://bubble-action", (event) => {
        const action = event.payload;
        if (action === "search") {
          setActiveView("dashboard");
          setActiveGroup("all");
          setQuery("");
          requestAnimationFrame(() => searchInputRef.current?.focus());
        } else if (action === "add-resource") {
          setActiveView("dashboard");
          setEditor({ mode: "create", input: makeEmptyInput() });
        } else if (action === "workspace") {
          setActiveView(isLite ? "dashboard" : "workspaces");
          setActiveGroup("all");
        } else if (action === "recent") {
          setActiveView("dashboard");
          setActiveGroup("all");
          setQuery("");
        } else if (action === "settings") {
          void openPanelWindow("settings");
        }
      }))
      .then((nextUnlisten) => {
        if (disposed) {
          nextUnlisten();
        } else {
          unlisten = nextUnlisten;
        }
      })
      .catch((err) => console.error("Failed to setup bubble action listener", err));
      
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [isTodoPanelWindow, isAuxWindow, isBubbleWindow, workspacesFeatureEnabled]);

  useEffect(() => {
    if (isTodoPanelWindow || isAuxWindow || isBubbleWindow || !isTauriRuntime()) return;
    
    let unlisten: (() => void) | undefined;
    let disposed = false;
    
    import("@tauri-apps/api/event")
      .then(({ listen }) => listen<string>("orbit://run-workspace", (event) => {
        const wsId = event.payload;
        if (wsId) {
          void launchWorkspaceFromDashboard(wsId);
        }
      }))
      .then((nextUnlisten) => {
        if (disposed) {
          nextUnlisten();
        } else {
          unlisten = nextUnlisten;
        }
      })
      .catch((err) => console.error("Failed to setup global workspace run listener", err));
      
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [isTodoPanelWindow, isAuxWindow, isBubbleWindow, pluginHost]);


  const layerItem = useRef<(id: string) => void>(() => {});
  layerItem.current = id => {
    const item = items.find(item => item.id === id);
    if (item) void openItem(item);
  };
  useEffect(() => {
    if (!mainWindow || !isTauriRuntime()) return;
    const subscriptions = [
      listen<string>("orbit://layer-item", ({ payload }) => layerItem.current(payload)),
      listen<Array<Pick<OrbitItem, "id" | "target" | "icon">>>("orbit://shortcut-icons", ({ payload }) => {
        const icons = new Map(payload.map(change => [change.id, change]));
        setItems(previous => previous.map(item => {
          const update = icons.get(item.id);
          return update && update.target === item.target && !item.icon.startsWith("data:image/") && !isCatalogImage(item.icon)
            ? { ...item, icon: update.icon } : item;
        }));
      }, { target: "main" }),
      listen("orbit://tasks-changed", () => setTaskRevision(n => n + 1), { target: "main" }),
      listen<string>("orbit://layer-navigate", ({ payload }) => {
        setPaletteOpen(payload === "search");
        if (payload === "desktop") setActiveView("desktop");
        if (payload === "tasks") openTasks();
        if (payload.startsWith("tasks/")) openTasks(workspacesFeatureEnabled ? payload.slice(6) : "");
        if (payload === "shelf" || payload.startsWith("shelf/")) openShelf(payload.slice(6));
        if (payload === "workspaces") {
          if (!isLite) setActiveView("workspaces");
          else setToast("精简版未包含工作区插件");
        }
      })
    ];
    return () => { for (const off of subscriptions) void off.then(unlisten => unlisten()).catch(console.error); };
  }, [mainWindow, openTasks, openShelf, workspacesFeatureEnabled]);

  function focusSearch() {
    setActiveView("dashboard");
    requestAnimationFrame(() => searchInputRef.current?.focus());
  }

  function closeTransientUi() {
    setPaletteOpen(false);
    setCommandBarOpen(false);
    setEditor(null);
    setBackupOpen(false);
    setDialog(null);
    setSelectedPlugin(null);
    setContextMenu(null);
    setSubTagSelectModal(null);
    setSubTagSelectSearch("");
    setResourcePathRepairOpen(false);
  }

  const escapeDispatcherRef = useRef<(event: KeyboardEvent) => boolean>(() => false);
  escapeDispatcherRef.current = (event: KeyboardEvent): boolean => {
    if (isRecordingHotkey || isRecordingMinimizeHotkey) {
      return false;
    }

    if (contextMenu) {
      setContextMenu(null);
      return true;
    }

    if (hasOpenModalInStack()) {
      return dismissTopModalOnEscape();
    }

    if (subTagSelectModal?.isOpen) {
      setSubTagSelectModal(null);
      setSubTagSelectSearch("");
      return true;
    }

    if (dialog) {
      if (dialog.type === "batch-workspace" && busy) return true;
      setDialog(null);
      return true;
    }

    if (importPreview) {
      if (!busy) closeImportPreview();
      return true;
    }

    if (resourcePathRepairOpen) {
      setResourcePathRepairOpen(false);
      return true;
    }

    if (backupOpen) {
      setBackupOpen(false);
      return true;
    }

    if (selectedPlugin) {
      setSelectedPlugin(null);
      return true;
    }

    if (editor) {
      setEditor(null);
      return true;
    }

    if (tripPanelItem) {
      setTripPanelItem(null);
      setTripPanelHighlightId(null);
      return true;
    }

    if (localAuxPanel) {
      setLocalAuxPanel(null);
      return true;
    }

    if (showOnboarding) {
      return true;
    }

    if (commandBarOpen) {
      setCommandBarOpen(false);
      return true;
    }

    if (paletteOpen) {
      setPaletteOpen(false);
      return true;
    }

    if (activeView === "desktop") {
      // The layout menu restores focus on Escape before a second Escape exits.
      if (document.querySelector('.orbit-scene[data-editing=true], .desk-orb[aria-expanded=true]')) return false;
      setActiveView("dashboard");
      return true;
    }

    const activeElement = document.activeElement;
    const isInput = Boolean(
      activeElement &&
        (activeElement.tagName === "INPUT" ||
          activeElement.tagName === "TEXTAREA" ||
          activeElement.getAttribute("contenteditable") === "true")
    );

    if (isInput) {
      const inputEl = activeElement as HTMLInputElement;
      if (inputEl.value && inputEl.value.trim().length > 0) {
        if (activeElement === searchInputRef.current) {
          if (activeView === "dashboard") setQuery("");
          else if (activeView === "trips") setTripsQuery("");
          else if (activeView === "obsidian") setObsidianQuery("");
          return true;
        }
        return true;
      }
    }

    const minimizeKey = settings?.globalMinimizeHotkey ?? "Escape";
    if (minimizeKey.trim() !== "" && matchesConfiguredHotkey(event, minimizeKey)) {
      closeWindow();
      return true;
    }

    return false;
  };

  const openCommandBar = () => {
    setCommandBarQuery("");
    setCommandBarSelectedIndex(0);
    setCommandBarOpen(true);
  };

  useEffect(() => {
    return installDesktopShell({
      closeTransientUi,
      onEscape: (event) => escapeDispatcherRef.current(event),
      focusSearch,
      openCommandPalette: () => setPaletteOpen(true),
      openCommandBar: () => {
        closeTransientUi();
        openCommandBar();
      },
      openSettings: () => {
        setLocalAuxPanel("settings");
        setSettingsSection("general");
      },
      openPanel: (panel) => {
        setLocalAuxPanel(panel as AuxPanel);
        setSettingsSection(sectionFromPanel(panel as AuxPanel));
      },
      refreshResources: async () => {
        if (!isTodoPanelWindow) await reload();
      },
      toggleSafeMode,
      focusGroup: (groupId) => setActiveGroup(groupId),
      focusSubtag: (subtagPath) => {
        setActiveView("dashboard");
        setActiveGroup("all");
        setQuery("");

        const parts = subtagPath.split("/");
        const pathsToExpand: string[] = [];
        for (let i = 1; i <= parts.length; i++) {
          pathsToExpand.push(parts.slice(0, i).join("/"));
        }

        setCollapsedSubTagPaths((prev) =>
          prev.filter((p) => !pathsToExpand.includes(p))
        );

        setTimeout(() => {
          const el = document.getElementById(`droppable-subtag-wrapper-${subtagPath}`);
          if (el) {
            el.scrollIntoView({ behavior: "auto", block: "center" });
            el.classList.add("focus-highlight");
            setTimeout(() => {
              el.classList.remove("focus-highlight");
            }, 2000);
          }
        }, 100);
      }
    });
  }, [settings?.safeMode]);

  useEffect(() => {
    if (paletteOpen) {
      requestAnimationFrame(() => paletteInputRef.current?.focus());
    }
  }, [paletteOpen]);

  useEffect(() => {
    if (!paletteOpen) return;
    requestAnimationFrame(() => {
      document
        .querySelector<HTMLElement>(`[data-palette-result-index="${paletteSelectedIndex}"]`)
        ?.scrollIntoView({ block: "nearest", behavior: "auto" });
    });
  }, [paletteOpen, paletteSelectedIndex]);

  useEffect(() => {
    if (!commandBarOpen) return;
    requestAnimationFrame(() => {
      document
        .querySelector<HTMLElement>(`[data-command-bar-result-index="${commandBarSelectedIndex}"]`)
        ?.scrollIntoView({ block: "nearest", behavior: "auto" });
    });
  }, [commandBarOpen, commandBarSelectedIndex]);

  useEffect(() => {
    const trackPointer = (event: globalThis.PointerEvent) => {
      lastPointerRef.current = { x: event.clientX, y: event.clientY };
    };
    window.addEventListener("pointermove", trackPointer, { passive: true });
    window.addEventListener("pointerdown", trackPointer, { passive: true });
    return () => {
      window.removeEventListener("pointermove", trackPointer);
      window.removeEventListener("pointerdown", trackPointer);
    };
  }, []);

  useEffect(() => {
    if (!contextMenu) return;
    const closeMenu = () => setContextMenu(null);
    const handleScroll = (event: Event) => {
      if (event.target instanceof Node && contextMenuRef.current?.contains(event.target)) {
        return;
      }
      closeMenu();
    };
    window.addEventListener("resize", closeMenu);
    window.addEventListener("scroll", handleScroll, true);
    return () => {
      window.removeEventListener("resize", closeMenu);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [contextMenu]);

  useEffect(() => {
    setSearchHighlightIndex(-1);
  }, [deferredQuery, activeGroup, activeView]);

  useEffect(() => {
    const container = groupTabsScrollRef.current;
    if (!container) return;
    const activeTab = container.querySelector<HTMLElement>(`[data-group-id="${escapeCssAttr(activeGroup)}"]`);
    activeTab?.scrollIntoView({ inline: "nearest", block: "nearest", behavior: "auto" });
  }, [activeGroup]);

  const customMinimizeHotkeyRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
  customMinimizeHotkeyRef.current = (event: KeyboardEvent) => {
    if (isRecordingHotkey || isRecordingMinimizeHotkey) return;
    if (event.key === "Escape") return;

    const minimizeKey = settings?.globalMinimizeHotkey ?? "Escape";
    if (!minimizeKey.trim() || !matchesConfiguredHotkey(event, minimizeKey)) return;

    const hasAnyOverlay =
      Boolean(contextMenu) ||
      hasOpenModalInStack() ||
      Boolean(subTagSelectModal?.isOpen) ||
      Boolean(dialog) ||
      Boolean(importPreview) ||
      resourcePathRepairOpen ||
      backupOpen ||
      Boolean(selectedPlugin) ||
      Boolean(editor) ||
      Boolean(tripPanelItem) ||
      Boolean(localAuxPanel) ||
      showOnboarding ||
      commandBarOpen ||
      paletteOpen;
    if (hasAnyOverlay) return;

    const activeElement = document.activeElement;
    const isInput = Boolean(
      activeElement &&
        (activeElement.tagName === "INPUT" ||
          activeElement.tagName === "TEXTAREA" ||
          activeElement.getAttribute("contenteditable") === "true")
    );
    const hasModifier = event.ctrlKey || event.altKey || event.metaKey;
    if (isInput && !hasModifier) return;

    event.preventDefault();
    event.stopPropagation();
    closeWindow();
  };

  useEffect(() => {
    const handleCustomMinimizeKey = (event: KeyboardEvent) => {
      customMinimizeHotkeyRef.current(event);
    };
    window.addEventListener("keydown", handleCustomMinimizeKey, true);
    return () => {
      window.removeEventListener("keydown", handleCustomMinimizeKey, true);
    };
  }, []);

  useLayoutEffect(() => {
    if (!contextMenu || !contextMenuRef.current) return;
    const rect = contextMenuRef.current.getBoundingClientRect();
    const margin = 10;
    const nextX = Math.min(Math.max(margin, contextMenu.x), Math.max(margin, window.innerWidth - rect.width - margin));
    const nextY = Math.min(Math.max(margin, contextMenu.y), Math.max(margin, window.innerHeight - rect.height - margin));
    if (Math.abs(nextX - contextMenu.x) > 0.5 || Math.abs(nextY - contextMenu.y) > 0.5) {
      setContextMenu((current) => (current ? { ...current, x: nextX, y: nextY } : current));
    }
  }, [contextMenu]);

  useEffect(() => {
    const currentWindow = getAppWindow();
    const unlisteners: (() => void)[] = [];
    const dropOnShelf = (paths: string[], x: number, y: number) => {
      if (editorRef.current || (activeViewRef.current !== "shelf" &&
          !document.elementFromPoint(x, y)?.closest(".scene-shelf-box"))) return false;
      if (!paths.length) {
        setToast("无法取得本地路径，请手动粘贴完整路径");
        return true;
      }
      void import("./features/shelf/store").then(({ addEntries }) => {
        setToast(`已暂存 ${addEntries("path", paths)} 项`);
      }).catch(error => setToast(String(error)));
      return true;
    };
    if (currentWindow && isTauriRuntime()) {
      let scaleFactor = window.devicePixelRatio || 1;
      void currentWindow.scaleFactor().then((value) => {
        if (value > 0) scaleFactor = value;
      }).catch(() => undefined);

      currentWindow.onDragDropEvent((event) => {
        const payload = event.payload;
        if (payload.type === "leave") {
          setDragActive(false);
          setExternalDropGroupId(null);
          return;
        }

        const logicalPosition = payload.position.toLogical(scaleFactor);
        const destinationGroup = normalizeDroppedResourceGroup(
          dropGroupIdAtPoint(logicalPosition.x, logicalPosition.y) ?? activeGroupRef.current
        );

        if (payload.type === "enter" || payload.type === "over") {
          setDragActive(true);
          setExternalDropGroupId(destinationGroup ?? null);
          return;
        }

        setDragActive(false);
        setExternalDropGroupId(null);
        if (editorRef.current && payload.paths.length > 0) {
          const path = payload.paths[0];
          const fileName = path.split(/[/\\]/).pop() || path;
          const title = fileName.replace(/\.[^/.]+$/, "") || fileName;
          setEditor((current) => {
            if (!current) return current;
            return {
              ...current,
              input: {
                ...current.input,
                target: path,
                title: current.input.title.trim() ? current.input.title : title,
                subtitle: current.input.subtitle.trim() ? current.input.subtitle : path,
              }
            };
          });
          setToast(`已通过拖拽填入文件路径：${fileName}`);
          return;
        }
        if (dropOnShelf(payload.paths, logicalPosition.x, logicalPosition.y)) return;
        void createDroppedResources(payload.paths, destinationGroup);
      }).then((unlisten) => {
        unlisteners.push(unlisten);
      }).catch(() => undefined);
    }

    const droppedPathsFromBrowserEvent = (event: DragEvent) => {
      return Array.from(event.dataTransfer?.files ?? [])
        .map((file) => {
          const fileWithPath = file as File & { path?: string };
          return fileWithPath.path ?? file.webkitRelativePath ?? "";
        })
        .filter(Boolean);
    };
    const handleBrowserDrag = (event: DragEvent) => {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
      setDragActive(true);
      const destinationGroup = normalizeDroppedResourceGroup(
        dropGroupIdFromElement(event.target)
        ?? dropGroupIdAtPoint(event.clientX, event.clientY)
        ?? activeGroupRef.current
      );
      setExternalDropGroupId(destinationGroup ?? null);
    };
    const handleBrowserLeave = (event: DragEvent) => {
      event.preventDefault();
      if (event.target === document.body || event.target === document.documentElement) {
        setDragActive(false);
        setExternalDropGroupId(null);
      }
    };
    const handleBrowserDrop = (event: DragEvent) => {
      event.preventDefault();
      setDragActive(false);
      const destinationGroup = normalizeDroppedResourceGroup(
        dropGroupIdFromElement(event.target)
        ?? dropGroupIdAtPoint(event.clientX, event.clientY)
        ?? activeGroupRef.current
      );
      setExternalDropGroupId(null);
      const paths = droppedPathsFromBrowserEvent(event);
      if (dropOnShelf(paths, event.clientX, event.clientY)) return;
      if (paths.length > 0) {
        if (editorRef.current) {
          const path = paths[0];
          const fileName = path.split(/[/\\]/).pop() || path;
          const title = fileName.replace(/\.[^/.]+$/, "") || fileName;
          setEditor((current) => {
            if (!current) return current;
            return {
              ...current,
              input: {
                ...current.input,
                target: path,
                title: current.input.title.trim() ? current.input.title : title,
                subtitle: current.input.subtitle.trim() ? current.input.subtitle : path,
              }
            };
          });
          setToast(`已通过拖拽填入文件路径：${fileName}`);
          return;
        }
        void createDroppedResources(paths, destinationGroup);
      } else if (!isTauriRuntime()) {
        setToast("浏览器预览无法读取本地路径，请在桌面版中拖拽文件");
      }
    };
    window.addEventListener("dragenter", handleBrowserDrag);
    window.addEventListener("dragover", handleBrowserDrag);
    window.addEventListener("dragleave", handleBrowserLeave);
    window.addEventListener("drop", handleBrowserDrop);

    return () => {
      unlisteners.forEach((fn) => fn());
      window.removeEventListener("dragenter", handleBrowserDrag);
      window.removeEventListener("dragover", handleBrowserDrag);
      window.removeEventListener("dragleave", handleBrowserLeave);
      window.removeEventListener("drop", handleBrowserDrop);
    };
  }, []);

  useEffect(() => {
    if (!mainWindow) return;
    const unsubscribe = pluginHost.subscribe(() => setPluginHostRevision((revision) => revision + 1));
    pluginHost.start();
    return () => {
      unsubscribe();
      pluginHost.dispose();
    };
  }, [pluginHost, mainWindow]);

  useEffect(() => {
    if (paletteOpen) pluginHost.startDeferredRuntimes();
  }, [paletteOpen, pluginHost]);

  useEffect(() => {
    if (!paletteOpen) return;
    let cancelled = false;
    const delayMs = deferredPaletteQuery.trim().length > 0 ? 80 : 0;
    const timer = window.setTimeout(() => {
      pluginHost.search.query(deferredPaletteQuery).then((results) => {
        if (!cancelled) setPluginResults(results);
      });
    }, delayMs);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [paletteOpen, deferredPaletteQuery, pluginHost, pluginHostRevision]);

  const activeTheme = useMemo(() => {
    return themes.find((theme) => theme.id === settings?.activeThemeId) ?? themes[0];
  }, [settings?.activeThemeId, themes]);

  useEffect(() => {
    if (!activeTheme) return;
    applyThemeToDocument(activeTheme);
    persistThemeBootstrap(activeTheme);
  }, [activeTheme]);

  const [activeLaunch, setActiveLaunch] =
    useState<WorkspaceLaunchProgress | null>(null);
  const [activeLaunchCancelPending, setActiveLaunchCancelPending] = useState(false);
  const [retryPending, setRetryPending] = useState(false);
  const [retryConfirmed, setRetryConfirmed] = useState("");
  const [foldedLaunchId, setFoldedLaunchId] = useState("");
  const foldedLaunch = activeLaunch?.status === "done" && activeLaunch.result === "error" &&
    activeLaunch.retryable && activeLaunch.launchId === foldedLaunchId ? activeLaunch : null;
  const activeLaunchDismissTimerRef = useRef<number | null>(null);
  const lastShownLaunchCompletionRef = useRef<string | null>(null);

  useEffect(() => {
    const clearDismissTimer = () => {
      if (activeLaunchDismissTimerRef.current !== null) {
        window.clearTimeout(activeLaunchDismissTimerRef.current);
        activeLaunchDismissTimerRef.current = null;
      }
    };

    const checkLaunch = (allowCompleted: boolean) => {
      try {
        const launch = parseStoredWorkspaceLaunch(
          localStorage.getItem(STORAGE_KEY_ACTIVE_LAUNCH)
        );
        if (!launch) {
          clearDismissTimer();
          setActiveLaunch(null);
          return;
        }

        if (launch.status === "running") {
          if (!allowCompleted) {
            // A persisted running snapshot cannot survive a renderer/plugin
            // restart. The plugin converts it to a completed cancellation on
            // activation; never restore it as an indefinitely blocking layer.
            clearDismissTimer();
            setActiveLaunch(null);
            return;
          }
          clearDismissTimer();
          setActiveLaunch(launch);
          return;
        }

        const completionKey = `${launch.workspaceId}:${launch.completedAt ?? 0}`;
        const completionIsFresh =
          launch.completedAt !== null &&
          Date.now() - launch.completedAt >= 0 &&
          Date.now() - launch.completedAt < 5000;
        if (
          !allowCompleted ||
          !completionIsFresh ||
          lastShownLaunchCompletionRef.current === completionKey
        ) {
          if (!allowCompleted || !completionIsFresh) {
            setActiveLaunch(null);
          }
          return;
        }

        lastShownLaunchCompletionRef.current = completionKey;
        clearDismissTimer();
        setActiveLaunch(launch);
        if (launch.result === "success") {
          if (mainWindow) {
            void import("./features/desktop/layout").then(({ applyWorkspaceLayout }) => {
              if (lastShownLaunchCompletionRef.current === completionKey) applyWorkspaceLayout(launch.workspaceId);
            }).catch(e => setToast(`工作区已启动，桌面布局切换失败 · ${String(e)}`));
          }
          activeLaunchDismissTimerRef.current = window.setTimeout(() => {
            setActiveLaunch((current) =>
              current?.status === "done" &&
              `${current.workspaceId}:${current.completedAt ?? 0}` === completionKey
                ? null
                : current
            );
            activeLaunchDismissTimerRef.current = null;
          }, 1400);
        }
      } catch {
        clearDismissTimer();
        setActiveLaunch(null);
      }
    };

    checkLaunch(false);
    const handleStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY_ACTIVE_LAUNCH) {
        checkLaunch(true);
      }
    };
    const handlePluginStorageChanged = (event: Event) => {
      const detail = (event as CustomEvent<PluginStorageChangedDetail>).detail;
      if (detail?.storageKey === STORAGE_KEY_ACTIVE_LAUNCH) {
        checkLaunch(true);
      }
    };
    window.addEventListener("storage", handleStorage);
    window.addEventListener(
      PLUGIN_STORAGE_CHANGED_EVENT,
      handlePluginStorageChanged
    );
    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener(
        PLUGIN_STORAGE_CHANGED_EVENT,
        handlePluginStorageChanged
      );
      clearDismissTimer();
    };
  }, []);

  useEffect(() => {
    if (activeLaunch?.status !== "running") {
      setActiveLaunchCancelPending(false);
      return;
    }
    const lastHeartbeat =
      activeLaunch.updatedAt || activeLaunch.startedAt || Date.now();
    const remaining = Math.max(
      0,
      WORKSPACE_LAUNCH_STALE_AFTER_MS - (Date.now() - lastHeartbeat)
    );
    const timer = window.setTimeout(() => {
      if (
        !activeLaunch ||
        activeLaunch.status !== "running" ||
        Date.now() - (activeLaunch.updatedAt || activeLaunch.startedAt) <
          WORKSPACE_LAUNCH_STALE_AFTER_MS
      ) {
        return;
      }
      const completedAt = Date.now();
      const interrupted: WorkspaceLaunchProgress = {
        ...activeLaunch,
        currentStepId: null,
        currentStepTitle: "启动进度长时间未更新",
        status: "done",
        result: "error",
        updatedAt: completedAt,
        completedAt,
        errorMessage: "工作区运行器可能已中断；可以关闭此提示后重试。"
      };
      localStorage.setItem(
        STORAGE_KEY_ACTIVE_LAUNCH,
        JSON.stringify(interrupted)
      );
      setActiveLaunch(interrupted);
      setActiveLaunchCancelPending(false);
    }, remaining);
    return () => window.clearTimeout(timer);
  }, [activeLaunch]);

  const activeLaunchVisualState = activeLaunch
    ? activeLaunch.status === "running"
      ? "running"
      : activeLaunch.result === "success"
        ? "success"
        : activeLaunch.result === "cancelled"
          ? "cancelled"
        : "error"
    : "idle";
  const activeLaunchProgressRatio = activeLaunch
    ? activeLaunch.totalSteps > 0
      ? activeLaunch.status === "done" && activeLaunch.result !== "success"
        ? Math.min(
            1,
            activeLaunch.completedStepIds.length / activeLaunch.totalSteps
          )
        : Math.min(1, activeLaunch.currentStepIndex / activeLaunch.totalSteps)
      : activeLaunch.status === "done"
        ? 1
        : 0
    : 0;

  const [disabledWorkspaces,setDisabledWorkspaces] = useState<Workspace[]>([]);
  const [dashboardWorkspaces, setDashboardWorkspaces] = useState<Workspace[]>([]);
  const [lastWorkspaceId, setLastWorkspaceId] = useState(() => {
    try { return localStorage.getItem(lastWorkspaceKey) ?? ""; }
    catch { return ""; }
  });
  const recentWorkspace = workspacesFeatureEnabled && activeView === "dashboard"
    ? dashboardWorkspaces.find(ws => ws.id === lastWorkspaceId) : undefined;

  const retryWorkspaceLaunch = async () => {
    if (!activeLaunch?.retryable || retryPending || !workspacesFeatureEnabled) return;
    const id = activeLaunch.launchId;
    if (activeLaunch.retryHasScripts && retryConfirmed !== id) {
      setRetryConfirmed(id);
      return;
    }
    setRetryConfirmed("");
    setRetryPending(true);
    try {
      await pluginHost.commands.run("workspaces.retry-" + id);
    } catch (error) {
      setToast(`无法继续启动工作区 · ${String(error)}`);
    } finally {
      setRetryPending(false);
    }
  };

  const cancelOrDismissWorkspaceLaunch = async () => {
    if (!activeLaunch) return;
    if (activeLaunch.status !== "running") {
      setActiveLaunch(null);
      return;
    }
    if (activeLaunchCancelPending) return;

    setActiveLaunchCancelPending(true);
    setActiveLaunch((current) =>
      current?.status === "running"
        ? { ...current, currentStepTitle: "正在取消工作区启动..." }
        : current
    );
    try {
      await pluginHost.commands.run("workspaces.cancel-active-launch");
    } catch (error) {
      const completedAt = Date.now();
      const interrupted: WorkspaceLaunchProgress = {
        ...activeLaunch,
        currentStepId: null,
        currentStepTitle: "无法联系工作区运行器",
        status: "done",
        result: "error",
        updatedAt: completedAt,
        completedAt,
        errorMessage: `取消失败：${String(error)}`
      };
      localStorage.setItem(
        STORAGE_KEY_ACTIVE_LAUNCH,
        JSON.stringify(interrupted)
      );
      setActiveLaunch(interrupted);
      setActiveLaunchCancelPending(false);
      setToast(`取消工作区启动失败：${String(error)}`);
    }
  };

  const needsWorkspaceList = mainWindow && workspacesFeatureEnabled &&
    (paletteOpen || commandBarOpen || ["dashboard", "tasks", "desktop", "shelf"].includes(activeView));
  useEffect(() => {
    if (!needsWorkspaceList) return;
    let sequence = 0;
    const off = observeWorkspaces(async () => {
      const ticket = ++sequence;
      try {
        const entries = await readWorkspaces();
        if (ticket === sequence) {
          setDashboardWorkspaces(entries.filter(w => w.enabled));
          setDisabledWorkspaces(entries.filter(w => !w.enabled));
        }
      } catch (error) {
        if (ticket === sequence) setToast("无法读取工作区，" + String(error));
      }
    });
    return () => { sequence++; off(); };
  }, [needsWorkspaceList, pluginHostRevision]);

  const getWorkspaceIcon = (name: string, color?: string, size = 20) => {
    const style = { color: color || "var(--text)" };
    switch (name) {
      case "AppWindow": return <AppWindow size={size} style={style} />;
      case "Globe": return <Globe size={size} style={style} />;
      case "FolderOpen": return <FolderOpen size={size} style={style} />;
      case "FileText": return <FileText size={size} style={style} />;
      case "Settings": return <Settings size={size} style={style} />;
      default: return <Briefcase size={size} style={style} />;
    }
  };

  const launchWorkspaceFromDashboard = async (wsId: string) => {
    if (!workspacesFeatureEnabled || !pluginHost?.commands?.run) {
      setToast("工作区插件尚未就绪，请在插件管理中查看状态");
      return;
    }
    if (pluginHost && pluginHost.commands && typeof pluginHost.commands.run === "function") {
      const sanitizedId = wsId.replace(/[^a-zA-Z0-9_\-\.]/g, "_");
      try {

        await pluginHost.commands.run(`workspaces.run-workspace-${sanitizedId}`);
      } catch (err) {
        console.error(err);
        setToast(`启动工作区失败: ${String(err)}`);
      }
    }
  };

  const visibleKindOptions = baseKindOptions.filter((option) => !option.pluginId || pluginEnabled(option.pluginId));

  function itemKindAllowed(item: OrbitItem) {
    if (item.kind === "website") return pluginEnabled("core-websites");
    if (item.kind === "action_chain") return pluginEnabled("core-actions");
    return true;
  }

  const visibleGroups = groups.filter((group) => {
    if (group.id === "work") return false;
    if (group.id === "web") return pluginEnabled("core-websites");
    return true;
  });

  const filteredItems = useMemo(() => {
    const q = deferredQuery.trim();
    const matchesScope = (item: OrbitItem) => itemKindAllowed(item) &&
      (activeGroup === "all" || itemHasGroup(item, activeGroup));
    if (!q) {
      const matched = items.filter(matchesScope);
      const orderMap = new Map(localOrder.map((id, index) => [id, index]));
      return matched.sort((a, b) => (orderMap.get(a.id) ?? Number.MAX_SAFE_INTEGER) -
        (orderMap.get(b.id) ?? Number.MAX_SAFE_INTEGER));
    }
    // Pinyin, fuzzy matching and recency are evaluated just once per candidate.
    const ranked: { item: OrbitItem; score: number }[] = [];
    for (const item of items) {
      if (!matchesScope(item)) continue;
      const score = scoreItem(item, q);
      if (score >= SCORE_THRESHOLD) ranked.push({ item, score });
    }
    ranked.sort((a, b) => b.score - a.score || Number(b.item.favorite) - Number(a.item.favorite) ||
      (b.item.launchCount ?? 0) - (a.item.launchCount ?? 0) || a.item.title.localeCompare(b.item.title, "zh-Hans-CN"));
    return ranked.map(result => result.item);
  }, [activeGroup, items, plugins, deferredQuery, localOrder]);

  useEffect(() => {
    setResourceOffset(0);
    setResourceRenderLimit(RESOURCE_RENDER_PAGE_SIZE);
    setSelectionAnchorId(null);
  }, [activeGroup, deferredQuery]);

  useEffect(() => {
    if (!resourceFilterMotionReadyRef.current) {
      resourceFilterMotionReadyRef.current = true;
      return;
    }
    const panel = resourcePanelRef.current;
    const root = document.documentElement;
    if (!panel || root.dataset.windowState === "hidden" || root.dataset.motion === "off") return;

    const computed = getComputedStyle(root);
    if (root.dataset.theme === "orbit-system" && ["full", "standard"].includes(root.dataset.motion ?? "")) {
      // Limit the reveal to the first few rows. Never transform a sortable target.
      const rows = panel.querySelectorAll(".resource-list.display-simple[data-batch-mode=false] .simple-mode:nth-child(-n+6) .resource-copy");
      const duration = parseFloat(computed.getPropertyValue("--motion-panel")) || 200;
      const easing = computed.getPropertyValue("--ease-enter").trim() || "ease-out";
      const animations = Array.from(rows).slice(0, 6).map((row, index) => row.animate(
        [{ opacity: 0.5, translate: "0 4px" }, { opacity: 1, translate: "0 0" }],
        { duration, delay: index * 18, easing, fill: "backwards" }
      ));
      if (animations.length) return () => animations.forEach(animation => animation.cancel());
    }
    const duration = Number.parseFloat(computed.getPropertyValue("--motion-instant")) || 80;
    const easing = computed.getPropertyValue("--ease-standard").trim() || "ease-out";
    const animation = panel.animate(
      [{ opacity: 0.96 }, { opacity: 1 }],
      { duration, easing }
    );
    return () => animation.cancel();
  }, [activeGroup]);

  const resourceStart = pageStart(resourceOffset, RESOURCE_RENDER_PAGE_SIZE, filteredItems.length);
  const renderedItems = useMemo(
    () => filteredItems.slice(resourceStart, resourceStart + resourceRenderLimit),
    [filteredItems, resourceStart, resourceRenderLimit]
  );
  const resourceEnd = resourceStart + renderedItems.length;
  function goToResourcePage(offset: number) {
    setResourceOffset(offset);
    setResourceRenderLimit(RESOURCE_RENDER_PAGE_SIZE);
    setSearchHighlightIndex(-1);
    setSelectionAnchorId(null);
    resourcePanelRef.current?.scrollIntoView({ block: "start" });
  }

  const rootResourceItems = useMemo(
    () => renderedItems.filter((item) => !cleanSubTag(item.subTag)),
    [renderedItems]
  );

  const subTagTree = useMemo(() => buildSubTagTree(renderedItems, subTagOrder), [renderedItems, subTagOrder]);
  const selectableItemsInView = useMemo(
    () => [...rootResourceItems, ...visibleSubTagItems(subTagTree, collapsedSubTagPaths)],
    [collapsedSubTagPaths, rootResourceItems, subTagTree]
  );

  const favoriteCount = useMemo(() => filteredItems.reduce((sum, item) => sum + Number(item.favorite), 0), [filteredItems]);
  const outsideFilter = useMemo(() => selection.size ? selection.size - filteredItems.reduce((n, item) => n + Number(selection.has(item.id)), 0) : 0, [filteredItems, selection]);
  const itemById = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const itemByTarget = useMemo(() => new Map(items.map((item) => [item.target, item])), [items]);
  const existingSubTags = useMemo(() => {
    const tags = new Set<string>();
    for (const item of items) {
      const parts = subTagParts(item.subTag);
      if (parts.length > 0) {
        let currentPath = "";
        for (const part of parts) {
          currentPath = currentPath ? `${currentPath}/${part}` : part;
          tags.add(currentPath);
        }
      }
    }
    return Array.from(tags).sort((a, b) => a.localeCompare(b, "zh-Hans-CN"));
  }, [items]);
  const enabledPlugins = plugins.filter((plugin) => plugin.enabled).length;
  const densityValue = useMemo(() => {
    if (!settings?.density) return 0;
    if (settings.density === "comfortable") return 0;
    if (settings.density === "compact") return 100;
    const val = parseInt(settings.density, 10);
    return isNaN(val) ? 0 : val;
  }, [settings?.density]);

  const densityFactor = densityValue / 100;
  const isSimple = (settings?.displayMode ?? "simple") === "simple";
  const showRows = isSimple && catalogView === "list";
  function chooseCatalogView(view: "cards" | "list") {
    if (!isSimple) void changeDisplayMode("simple");
    setCatalogView(view);
    try { localStorage.setItem("orbitstart.catalog.layout", view); } catch { /* This session only. */ }
  }
  const density = densityValue > 50 ? "compact" : "comfortable";
  const workbenchVisible = settings?.workbenchVisible ?? !hideWorkbench;
  const workbenchShowStatus = settings?.workbenchShowStatus ?? true;
  const workbenchShowWorkspaces = settings?.workbenchShowWorkspaces ?? true;
  const workbenchShowActions = settings?.workbenchShowActions ?? true;
  const workbenchShowToast = settings?.workbenchShowToast ?? true;
  const workbenchShowStatistics = settings?.workbenchShowStatistics ?? true;
  const [workbenchLayoutVisible, setWorkbenchLayoutVisible] = useState(workbenchVisible);

  useLayoutEffect(() => {
    if (workbenchVisible) {
      setWorkbenchLayoutVisible(true);
    } else if (items.length >= LARGE_CATALOG_MOTION_THRESHOLD) {
      // This also covers settings changes broadcast from an auxiliary window:
      // large catalogues collapse the grid before the exiting panel can hold
      // the two-column layout for another animation frame.
      setWorkbenchLayoutVisible(false);
    }
  }, [items.length, workbenchVisible]);

  const galaxyActive = activeTheme?.id === "local-galaxy";
  const { galaxy, level: galaxyLevel, selectLevel, failed: galaxyFailed } = useGalaxy(
    galaxyActive && !(activeView === "desktop" && legacyDesktopEditorOpen) && !settings?.safeMode
  );
  const artwork = galaxyLevel === "full" ? galaxy : null;
  const themeLabel = activeTheme?.name ? activeTheme.name.toUpperCase() : "ORBITSTART";
  const appShellStyle = {
    ...artwork?.galaxyAssetVars,
    "--density-factor": densityFactor.toString(),
    "--resource-min-width": isSimple 
      ? `${140 - densityFactor * 30}px` 
      : `${220 - densityFactor * 30}px`,
  } as CSSProperties;
  const activeViewMeta: Record<ViewId, { title: string; subtitle: string }> = {
    dashboard: { title: "资源中心", subtitle: "统一管理本地应用、文件、网址与自动化入口" },
    shelf: { title: "暂存架", subtitle: "暂存文件路径和随记，转成任务或加入工作区" },
    tasks: { title: "任务清单", subtitle: "本地保存待办、安排截止日期，按需启动关联工作区" },
    desktop: { title: "Orbit Desktop", subtitle: "多桌面文件工作空间、独立壁纸与常用栏设置" },
    trips: { title: "Tips", subtitle: "为资源记录快捷键、流程、参数和状态提示" },
    obsidian: { title: "Obsidian", subtitle: "只读索引本地 vault，聚合笔记和 Markdown 待办" },
    workspaces: { title: "工作区管理", subtitle: "分组管理启动项，一键按顺序加载办公/开发环境" },
    settings: { title: "设置中心", subtitle: "系统偏好、插件、主题与数据维护" },
    logs: { title: "运行日志", subtitle: "查看最近的插件事件、扫描结果与系统反馈" }
  };

  function iconBaseFor(item: OrbitItem) {
    if (!artwork) return "";
    return item.kind === "website" || item.kind === "script" || item.kind === "action_chain"
      ? artwork.localGalaxyAssets.icons.shellViolet64.src
      : artwork.localGalaxyAssets.icons.shellTeal64.src;
  }

  function resourceIconStyle(item: OrbitItem) {
    return {
      "--accent": item.accent,
      "--asset-icon-base": artwork ? `url("${iconBaseFor(item)}")` : "none"
    } as CSSProperties;
  }

  function renderBrandIcon(size = 24) {
    return <img src={appIconSrc} alt="" width={size} height={size} />;
  }

  function inputWithKind(input: OrbitItemInput, kind: ItemKind): OrbitItemInput {
    const option = baseKindOptions.find((candidate) => candidate.value === kind) ?? baseKindOptions[0];
    const supportsRelativePath = supportsRelativeResourcePath(kind);
    return {
      ...input,
      kind,
      group: normalizeGroupValue(mergeGroupValues(option.group, input.group), option.group),
      icon: option.icon,
      accent: option.accent,
      pathMode: supportsRelativePath ? input.pathMode ?? "absolute" : "absolute",
      basePath: supportsRelativePath ? input.basePath : undefined
    };
  }

  async function openItem(item: OrbitItem) {
    if (launchingResourceIdsRef.current.has(item.id)) return;
    launchingResourceIdsRef.current.add(item.id);
    setResourceLaunchStates((previous) => ({ ...previous, [item.id]: "launching" }));
    try {
      const result = await launchItem(item.id, item.target);
      setToast(result);
      setItems((previous) =>
        previous.map((candidate) =>
          candidate.id === item.id
            ? {
                ...candidate,
                launchCount: candidate.launchCount + 1,
                lastLaunchedAt: String(Math.floor(Date.now() / 1000))
              }
            : candidate
        )
      );
      if (settings?.autoPinnedMode) {
        await reload();
      }
      setResourceLaunchStates((previous) => ({ ...previous, [item.id]: "success" }));
      replaceResourceMotionTimer(`launch:${item.id}`, 1200, () => {
        setResourceLaunchStates((previous) => ({ ...previous, [item.id]: "idle" }));
      });
    } catch (error) {
      setToast(`启动失败：${String(error)}`);
      setResourceLaunchStates((previous) => ({ ...previous, [item.id]: "error" }));
      replaceResourceMotionTimer(`launch:${item.id}`, 1200, () => {
        setResourceLaunchStates((previous) => ({ ...previous, [item.id]: "idle" }));
      });
    } finally {
      launchingResourceIdsRef.current.delete(item.id);
    }
  }

  async function saveEditor() {
    if (!editor) return;
    const option = baseKindOptions.find((candidate) => candidate.value === editor.input.kind) ?? baseKindOptions[0];
    const normalizedInput = {
      ...editor.input,
      group: normalizeGroupValue(editor.input.group, option.group),
      aliases: uniqueList(editor.input.aliases),
      tags: uniqueList(editor.input.tags),
      subTag: cleanSubTag(editor.input.subTag)
    };

    if (!normalizedInput.title.trim() || !normalizedInput.target.trim()) {
      setToast("标题和目标路径/网址不能为空");
      return;
    }

    setBusy(true);
    try {
      let saved: OrbitItem;
      if (editor.mode === "create") {
        saved = await createItem(normalizedInput);
        markResourcesAsNew([saved.id]);
        setToast(`已添加：${normalizedInput.title}`);
      } else {
        saved = await updateItem({
          ...editor.item,
          ...normalizedInput
        });
        setToast(`已更新：${normalizedInput.title}`);
      }
      applyItemUpdate(saved);
      setEditor(null);
    } catch (error) {
      setToast(`保存失败：${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function createDroppedResources(paths: string[], destinationGroupId?: string) {
    const cleanPaths = paths.map((path) => path.trim()).filter(Boolean);
    if (cleanPaths.length === 0 || dropInProgressRef.current) return;

    const destinationGroup = normalizeDroppedResourceGroup(destinationGroupId);
    dropInProgressRef.current = true;
    setBusy(true);
    try {
      const created = await createItemsFromPaths(cleanPaths, destinationGroup);
      const compact = created.map(compactCatalogItem);
      setItems((previous) => upsertItemsById(previous, compact));
      markResourcesAsNew(created.map((item) => item.id));
      setActiveView("dashboard");
      if (destinationGroup) {
        setActiveGroup(destinationGroup);
      }
      setToast(`已通过拖拽创建 ${created.length} 个资源${destinationGroup ? "，并加入目标标签" : ""}`);
    } catch (error) {
      setToast(`拖拽创建失败：${String(error)}`);
    } finally {
      dropInProgressRef.current = false;
      setBusy(false);
    }
  }

  function mergePickedResourceInput(current: OrbitItemInput, picked: OrbitItemInput): OrbitItemInput {
    return {
      ...current,
      kind: picked.kind,
      group: normalizeGroupValue(mergeGroupValues(current.group, picked.group), picked.group),
      target: picked.target,
      title: current.title.trim() ? current.title : picked.title,
      subtitle: current.subtitle.trim() ? current.subtitle : picked.subtitle,
      aliases: Array.from(new Set([...current.aliases, ...picked.aliases])),
      tags: Array.from(new Set([...current.tags, ...picked.tags])),
      icon: picked.icon,
      accent: picked.accent,
      pathMode: picked.pathMode ?? "absolute",
      basePath: picked.basePath
    };
  }

  async function chooseResourceTarget(mode: "file" | "folder") {
    if (!editor) return;
    setBusy(true);
    try {
      const picked = await pickResourceInput(mode);
      if (!picked) return;
      setEditor((current) => (current ? { ...current, input: mergePickedResourceInput(current.input, picked) } : current));
      setToast(mode === "folder" ? "已选择文件夹" : "已选择本地资源");
    } catch (error) {
      setToast(`选择资源失败：${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function chooseCustomIcon() {
    if (!editor) return;
    setBusy(true);
    try {
      const icon = await pickIconImage();
      if (!icon) return;
      setEditor((current) => (current ? { ...current, input: { ...current.input, icon } } : current));
      setToast("已应用自定义图标");
    } catch (error) {
      setToast(`选择图标失败：${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function inspectEditorPath() {
    if (!editor || editor.mode !== "edit") return;
    const statusLabels: Record<string, string> = {
      available: "可用",
      missing: "不存在",
      "permission-denied": "权限不足",
      "network-unavailable": "网络路径暂不可用",
      invalid: "路径无效"
    };

    setBusy(true);
    try {
      const report = await getItemPathStatus(editor.item.id);
      const label = statusLabels[report.status] ?? report.status;
      const location = report.resolvedPath ?? report.target;
      const detail = report.message ? "：" + report.message : "";
      setToast("路径状态：" + label + " · " + location + detail);
    } catch (error) {
      setToast("路径检查失败：" + String(error));
    } finally {
      setBusy(false);
    }
  }

  async function applyResourcePathRepair(entries: readonly ResourcePathRepairPreviewEntry[]) {
    if (entries.length === 0) return;
    setBusy(true);
    const updated: OrbitItem[] = [];
    try {
      const backup = await exportCatalogJson();
      for (const entry of entries) {
        if (!entry.eligible || !entry.replacementTarget) continue;
        const saved = await updateItem({ ...entry.item, target: entry.replacementTarget });
        updated.push(saved);
        applyItemUpdate(saved);
      }
      setResourcePathRepairOpen(false);
      setToast(`已保存 ${updated.length} 项资源路径；已先创建备份：${backup.path}。未修改任何目标磁盘文件。`);
    } catch (error) {
      const detail = updated.length > 0
        ? `已保存 ${updated.length} 项，其余未保存：${String(error)}`
        : `未保存任何路径：${String(error)}`;
      setToast(`路径修复失败：${detail}`);
      throw new Error(detail);
    } finally {
      setBusy(false);
    }
  }

  function resetEditorIcon() {
    setEditor((current) => {
      if (!current) return current;
      const option = baseKindOptions.find((candidate) => candidate.value === current.input.kind) ?? baseKindOptions[0];
      return { ...current, input: { ...current.input, icon: option.icon } };
    });
  }

  async function removeItem(item: OrbitItem) {
    setDialog({ type: "delete-item", item });
  }

  async function confirmRemoveItem(item: OrbitItem) {
    if (resourceDeletionInFlightRef.current.has(item.id)) return;
    beginItemDeletion(item.id);
    setDialog(null);
    try {
      await deleteItem(item.id);
      applyItemDeletion(item.id);
      setToast(`已删除：${item.title}`);
    } catch (error) {
      restoreFailedItemDeletion(item.id);
      setToast(`删除失败：${String(error)}`);
    }
  }

  async function confirmCreateSubTag(subTagName: string, itemIds: string[]) {
    const cleanPath = cleanSubTag(subTagName);
    if (!cleanPath) {
      setToast("子目录名称不能为空");
      return;
    }
    setBusy(true);
    try {
      await changeSelection(itemIds, { type: "subTag", path: cleanPath });
      setToast(`成功创建子目录并移动了 ${itemIds.length} 个资源`);
      setDialog(null);
    } catch (error) {
      console.error("Failed to create subtag", error);
      setToast("创建子目录失败，请重试");
    } finally {
      setBusy(false);
    }
  }

  async function confirmRenameSubTag(oldPath: string, newPath: string) {
    const cleanPath = cleanSubTag(newPath);
    if (!cleanPath) {
      setToast("新子目录名称不能为空");
      return;
    }
    if (cleanPath === oldPath) {
      setDialog(null);
      return;
    }
    setBusy(true);
    try {
      const targetItems = items.filter(
        (item) => item.subTag && (item.subTag === oldPath || item.subTag.startsWith(oldPath + "/"))
      );
      const promises = targetItems.map((item) => {
        let updatedSubTag = cleanPath;
        if (item.subTag && item.subTag.startsWith(oldPath + "/")) {
          updatedSubTag = cleanPath + item.subTag.substring(oldPath.length);
        }
        return updateItem({ ...item, subTag: updatedSubTag });
      });
      await Promise.all(promises);

      // Rename subtag hotkeys if any are bound
      const hotkeyPromises: Promise<void>[] = [];
      Object.entries(hotkeysBoundToSubTag).forEach(([subPath, hotkey]) => {
        if (subPath === oldPath || subPath.startsWith(oldPath + "/")) {
          let newSubPath = cleanPath;
          if (subPath.startsWith(oldPath + "/")) {
            newSubPath = cleanPath + subPath.substring(oldPath.length);
          }
          hotkeyPromises.push(updateSubTagHotkey(subPath, null));
          hotkeyPromises.push(updateSubTagHotkey(newSubPath, hotkey));
        }
      });
      if (hotkeyPromises.length > 0) {
        await Promise.all(hotkeyPromises);
        await fetchSubTagHotkeys();
      }

      await reload();
      setToast(`成功重命名子目录并联动更新了 ${targetItems.length} 个资源项`);
      setDialog(null);
    } catch (error) {
      console.error("Failed to rename subtag", error);
      setToast("重命名子目录失败，请重试");
    } finally {
      setBusy(false);
    }
  }

  async function confirmDeleteSubTag(path: string) {
    setBusy(true);
    try {
      const targetItems = items.filter(
        (item) => item.subTag && (item.subTag === path || item.subTag.startsWith(path + "/"))
      );
      if (targetItems.length) await changeSelection(targetItems.map(item => item.id), { type: "subTag", path: "" });

      // Delete subtag hotkeys if any are bound
      const hotkeyPromises: Promise<void>[] = [];
      Object.entries(hotkeysBoundToSubTag).forEach(([subPath, _]) => {
        if (subPath === path || subPath.startsWith(path + "/")) {
          hotkeyPromises.push(updateSubTagHotkey(subPath, null));
        }
      });
      if (hotkeyPromises.length > 0) {
        await Promise.all(hotkeyPromises);
        await fetchSubTagHotkeys();
      }

      await reload();
      setToast(`成功删除子目录并移除了其下 ${targetItems.length} 个资源项的子目录标记`);
      setDialog(null);
    } catch (error) {
      console.error("Failed to delete subtag", error);
      setToast("删除子目录失败，请重试");
    } finally {
      setBusy(false);
    }
  }

  async function toggleFavorite(item: OrbitItem) {
    const previousItem = item;
    const optimistic = { ...item, favorite: !item.favorite };
    applyItemUpdate(optimistic);
    try {
      const updated = await updateItem(optimistic);
      applyItemUpdate(updated);
    } catch (error) {
      applyItemUpdate(previousItem);
      setToast(`更新收藏失败：${String(error)}`, "error");
    }
  }

  async function addCustomGroup() {
    setDialog({ type: "group", value: "" });
  }

  async function confirmCustomGroup(title: string) {
    if (!title.trim()) {
      setToast("标签名称不能为空");
      return;
    }
    setBusy(true);
    try {
      const nextGroups = await createGroup(title.trim());
      setGroups(nextGroups);
      const created = nextGroups.find((group) => group.title === title.trim());
      if (created) setActiveGroup(created.id);
      setToast(`已创建标签：${title.trim()}`);
      setDialog(null);
    } catch (error) {
      setToast(`创建标签失败：${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function confirmRenameGroup(groupId: string, newTitle: string) {
    const cleanTitle = newTitle.trim();
    if (!cleanTitle) {
      setToast("标签名称不能为空");
      return;
    }
    const targetGroup = groups.find((g) => g.id === groupId);
    if (targetGroup && cleanTitle === targetGroup.title) {
      setDialog(null);
      return;
    }
    setBusy(true);
    try {
      const nextGroups = await renameGroup(groupId, cleanTitle);
      setGroups(nextGroups);
      setToast(`已重命名标签为「${cleanTitle}」`);
      setDialog(null);
    } catch (error) {
      setToast(`重命名标签失败：${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function removeGroup(groupId: string) {
    const group = groups.find((candidate) => candidate.id === groupId);
    if (!group) {
      return;
    }
    const affected = items.filter((item) => itemHasGroup(item, groupId)).length;
    setBusy(true);
    try {
      const nextGroups = await deleteGroup(groupId);
      setGroups(nextGroups);
      if (activeGroup === groupId) setActiveGroup("all");
      await reload();
      setToast(
        affected > 0
          ? `\u5df2\u5220\u9664\u6807\u7b7e\u201c${group.title}\u201d\uff0c\u5e76\u4ece ${affected} \u4e2a\u8d44\u6e90\u4e2d\u79fb\u9664\u8be5\u6807\u7b7e`
          : `\u5df2\u5220\u9664\u6807\u7b7e\u201c${group.title}\u201d`
      );
    } catch (error) {
      setToast(`\u5220\u9664\u6807\u7b7e\u5931\u8d25\uff1a${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  function toggleSelected(id: string, shiftKey = false) {
    const anchorIndex = selectionAnchorId ? selectableItemsInView.findIndex((item) => item.id === selectionAnchorId) : -1;
    const targetIndex = selectableItemsInView.findIndex((item) => item.id === id);

    if (shiftKey && anchorIndex !== -1 && targetIndex !== -1) {
      const [start, end] = anchorIndex < targetIndex ? [anchorIndex, targetIndex] : [targetIndex, anchorIndex];
      const rangeIds = selectableItemsInView.slice(start, end + 1).map((item) => item.id);
      setSelectedIds((current) => Array.from(new Set([...current, ...rangeIds])));
      return;
    }

    const wasSelected = selection.has(id);
    setSelectedIds((current) => (current.includes(id) ? current.filter((itemId) => itemId !== id) : [...current, id]));
    setSelectionAnchorId(wasSelected ? null : id);
  }

  function enterBatchMode(compose = false) {
    setComposing(compose);
    setBatchMode(true);
    setSelectedIds([]);
    setSelectionAnchorId(null);
  }

  function exitBatchMode() {
    setComposing(false);
    setBatchMode(false);
    setSelectedIds([]);
    setSelectionAnchorId(null);
  }

  function addSelection(scope: OrbitItem[]) {
    setSelectedIds(previous => {
      const next = new Set(previous);
      for (const item of scope) next.add(item.id);
      return Array.from(next);
    });
    setSelectionAnchorId(null);
  }

  function clearSelectedItems() {
    setSelectedIds([]);
    setSelectionAnchorId(null);
  }

  async function changeSelection(ids: string[], edit: CatalogEdit) {
    const changes = await editCatalogSelection(ids, edit);
    if (!changes.count) return 0;
    const selected = new Set(ids);
    setItems(previous => applyCatalogEdit(previous, selected, edit, changes));
    if (edit.type === "delete") {
      const omit = <T,>(entries: Record<string, T>) => {
        const next = { ...entries };
        for (const id of selected) delete next[id];
        return next;
      };
      for (const id of selected) {
        resourceDeletionInFlightRef.current.delete(id);
        resourceDeletionAnimationCompletedRef.current.delete(id);
        resourceDeletionBackendCompletedRef.current.delete(id);
      }
      setNewResourceIds(current => current.filter(id => !selected.has(id)));
      setDeletingResourceIds(current => current.filter(id => !selected.has(id)));
      setResourceLaunchStates(omit);
      setTripCounts(omit);
      setHotkeysBoundToItem(omit);
    }
    return changes.count;
  }

  async function batchDeleteSelected() {
    if (!selectedIds.length || busy) return;
    setBusy(true);
    try {
      const impact = await catalogRemovalImpact(selectedIds);
      setDialog({ type: "batch-delete", ids: selectedIds, impact, outside: outsideFilter });
    } catch (error) { setToast("无法检查删除范围，" + String(error)); }
    finally { setBusy(false); }
  }

  async function applyBatch(edit: CatalogEdit, description: string, ids = selectedIds) {
    if (!ids.length || busy) return;
    setBusy(true);
    try {
      const count = await changeSelection(ids, edit);
      if (edit.type === "addTag") setBatchGroup(edit.tag);
      exitBatchMode();
      setDialog(null);
      setToast(count ? description + "，已更新 " + count + " 个资源" : "所选资源无需更改");
    } catch (error) {
      if (edit.type === "delete") setDialog(null);
      setToast("批量操作失败，" + String(error));
    } finally { setBusy(false); }
  }

  function batchMoveSelected() {
    if (selectedIds.length) setDialog({ type: "batch-move", groupId: batchGroup });
  }

  function batchRemoveTagSelected() {
    if (!selectedIds.length) return;
    const tagId = selectedIds.map(id => itemById.get(id)?.group).find(Boolean)?.split(",")[0]?.trim() ?? "";
    setDialog({ type: "batch-remove-tag", tagId });
  }

  function toggleSubTagCollapsed(path: string) {
    const cleanPath = cleanSubTag(path);
    setCollapsedSubTagPaths((current) =>
      current.includes(cleanPath) ? current.filter((candidate) => candidate !== cleanPath) : [...current, cleanPath]
    );
  }

  const latestResourceRowHandlersRef = useRef({
    toggleSelected,
    openItem,
    openTrips: (selectedItem: OrbitItem) => {
      setTripPanelItem(selectedItem);
      setTripPanelHighlightId(null);
    },
    toggleFavorite,
    toggleOrbitDock: toggleResourceOrbitDock,
    editItem: (selectedItem: OrbitItem) => setEditor({ mode: "edit", item: selectedItem, input: inputFromItem(selectedItem) }),
    removeItem,
    completeNewResourceAnimation,
    completeItemDeletionAnimation,
    resourceIconStyle,
    lastLaunchedText
  });
  latestResourceRowHandlersRef.current = {
    toggleSelected,
    openItem,
    openTrips: (selectedItem: OrbitItem) => {
      setTripPanelItem(selectedItem);
      setTripPanelHighlightId(null);
    },
    toggleFavorite,
    toggleOrbitDock: toggleResourceOrbitDock,
    editItem: (selectedItem: OrbitItem) => setEditor({ mode: "edit", item: selectedItem, input: inputFromItem(selectedItem) }),
    removeItem,
    completeNewResourceAnimation,
    completeItemDeletionAnimation,
    resourceIconStyle,
    lastLaunchedText
  };

  const stableResourceRowHandlers = useMemo(
    () => ({
      onToggleSelected: (id: string, shiftKey?: boolean) => latestResourceRowHandlersRef.current.toggleSelected(id, shiftKey),
      onOpenItem: (item: OrbitItem) => latestResourceRowHandlersRef.current.openItem(item),
      onOpenTrips: (selectedItem: OrbitItem) => latestResourceRowHandlersRef.current.openTrips(selectedItem),
      onToggleOrbitDock: (item: OrbitItem) => latestResourceRowHandlersRef.current.toggleOrbitDock(item),
      onToggleFavorite: (item: OrbitItem) => latestResourceRowHandlersRef.current.toggleFavorite(item),
      onEdit: (selectedItem: OrbitItem) => latestResourceRowHandlersRef.current.editItem(selectedItem),
      onDelete: (item: OrbitItem) => latestResourceRowHandlersRef.current.removeItem(item),
      onNewAnimationComplete: (id: string) => latestResourceRowHandlersRef.current.completeNewResourceAnimation(id),
      onDeleteAnimationComplete: (id: string) => latestResourceRowHandlersRef.current.completeItemDeletionAnimation(id),
      resourceIconStyle: (item: OrbitItem) => latestResourceRowHandlersRef.current.resourceIconStyle(item),
      formatLastLaunched: (item: OrbitItem) => latestResourceRowHandlersRef.current.lastLaunchedText(item)
    }),
    []
  );

  function renderResourceCards(cardItems: OrbitItem[]) {
    const highlightedItemId =
      searchHighlightIndex >= 0 && searchHighlightIndex < renderedItems.length
        ? renderedItems[searchHighlightIndex]?.id
        : null;
    return (
      <SortableContext items={cardItems.map((item) => item.id)} strategy={rectSortingStrategy}>
        {cardItems.map((item) => (
          <SortableResourceRow
            key={item.id}
            item={item}
            selectedIds={selection}
            batchMode={batchMode}
            busy={busy}
            onToggleSelected={stableResourceRowHandlers.onToggleSelected}
            onOpenItem={stableResourceRowHandlers.onOpenItem}
            groups={groups}
            tripCounts={tripCounts}
            showTripsAction={tripsFeatureEnabled}
            onOpenTrips={stableResourceRowHandlers.onOpenTrips}
            inOrbitDock={dockResourceIds.has(item.id)}
            onToggleOrbitDock={isTauriRuntime() ? stableResourceRowHandlers.onToggleOrbitDock : undefined}
            onToggleFavorite={stableResourceRowHandlers.onToggleFavorite}
            onEdit={stableResourceRowHandlers.onEdit}
            onDelete={stableResourceRowHandlers.onDelete}
            onNewAnimationComplete={stableResourceRowHandlers.onNewAnimationComplete}
            onDeleteAnimationComplete={stableResourceRowHandlers.onDeleteAnimationComplete}
            resourceIconStyle={stableResourceRowHandlers.resourceIconStyle}
            renderIcon={Icon}
            formatLastLaunched={stableResourceRowHandlers.formatLastLaunched}
            hotkey={hotkeyBinderEnabled ? hotkeysBoundToItem[item.id] : undefined}
            isSimple={isSimple}
            simpleKindLabel={showRows ? kindLabels.get(item.kind) : undefined}
            densityFactor={densityFactor}
            launchState={resourceLaunchStates[item.id] ?? "idle"}
            isNew={newResourceIds.includes(item.id)}
            isDeleting={deletingResourceIds.includes(item.id)}
            galaxyStar={artwork?.localGalaxyAssets.icons.favoriteStar20.src}
            isKeyboardHighlighted={highlightedItemId === item.id}
          />
        ))}
      </SortableContext>
    );
  }

  function renderSubTagResourceSection(node: SubTagNode, depth = 0) {
    return (
      <SortableSubTagSection
        key={node.path}
        node={node}
        depth={depth}
        collapsedSubTagPaths={collapsedSubTagPaths}
        displayMode={settings?.displayMode ?? "simple"}
        renderResourceCards={renderResourceCards}
        renderSubTagResourceSection={renderSubTagResourceSection}
        toggleSubTagCollapsed={toggleSubTagCollapsed}
        hotkeysBoundToSubTag={hotkeysBoundToSubTag}
        hotkeyBinderEnabled={hotkeyBinderEnabled}
      />
    );
  }

  const handleHotkeyKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isRecordingHotkey) return;
    event.preventDefault();
    event.stopPropagation();

    // 如果按下 Escape 键，退出录制并取消
    if (event.key === "Escape") {
      setIsRecordingHotkey(false);
      setRecordedKeys([]);
      return;
    }

    // 如果按下 Backspace，清空录制
    if (event.key === "Backspace") {
      setRecordedKeys([]);
      return;
    }

    const keys: string[] = [];

    // 检测修饰键
    if (event.ctrlKey) keys.push("Ctrl");
    if (event.altKey) keys.push("Alt");
    if (event.shiftKey) keys.push("Shift");
    if (event.metaKey) keys.push("Win");
    
    // 排除修饰键本身的名称
    const key = event.key;
    const isModifierOnly = ["Control", "Alt", "Shift", "Meta", "OS"].includes(key);

    if (!isModifierOnly) {
      let keyName = key;
      if (keyName === " ") keyName = "Space";
      
      // 规范化名称
      if (keyName.length === 1) {
        keyName = keyName.toUpperCase();
      } else {
        // 首字母大写
        keyName = keyName.charAt(0).toUpperCase() + keyName.slice(1);
      }
      keys.push(keyName);
    }

    // 限制最多四个键
    const finalKeys = keys.slice(0, 4);
    setRecordedKeys(finalKeys);
  };

  async function saveHotkey() {
    const hasMainKey = recordedKeys.length > 0 && !["Ctrl", "Alt", "Shift", "Win"].includes(recordedKeys[recordedKeys.length - 1]);
    if (!hasMainKey) {
      setToast("快捷键必须包含一个主键（例如字母、数字或空格）");
      return;
    }
    const newHotkey = recordedKeys.join("+");
    const oldHotkey = settings?.globalHotkey ?? "Ctrl+Alt+Space";
    if (newHotkey === oldHotkey) {
      setIsRecordingHotkey(false);
      return;
    }
    
    setBusy(true);
    try {
      await updateGlobalHotkey(oldHotkey, newHotkey);
      if (settings) {
        setSettings({ ...settings, globalHotkey: newHotkey });
      }
      setToast(`全局热键已更新为：${newHotkey}`);
      setIsRecordingHotkey(false);
    } catch (error) {
      setToast(`注册热键失败，可能被占用：${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  const handleMinimizeHotkeyKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isRecordingMinimizeHotkey) return;
    event.preventDefault();
    event.stopPropagation();

    if (event.key === "Enter") {
      void saveMinimizeHotkey();
      return;
    }

    if (event.key === "Backspace") {
      setRecordedMinimizeKeys([]);
      return;
    }

    const keys: string[] = [];
    if (event.ctrlKey) keys.push("Ctrl");
    if (event.altKey) keys.push("Alt");
    if (event.shiftKey) keys.push("Shift");
    if (event.metaKey) keys.push("Win");
    
    const key = event.key;
    const isModifierOnly = ["Control", "Alt", "Shift", "Meta", "OS"].includes(key);

    if (!isModifierOnly) {
      let keyName = key;
      if (keyName === " ") keyName = "Space";
      if (keyName.length === 1) {
        keyName = keyName.toUpperCase();
      } else {
        keyName = keyName.charAt(0).toUpperCase() + keyName.slice(1);
      }
      keys.push(keyName);
    }

    const finalKeys = keys.slice(0, 4);
    setRecordedMinimizeKeys(finalKeys);
  };

  async function saveMinimizeHotkey() {
    const hasMainKey = recordedMinimizeKeys.length > 0 && !["Ctrl", "Alt", "Shift", "Win"].includes(recordedMinimizeKeys[recordedMinimizeKeys.length - 1]);
    if (!hasMainKey) {
      setToast("快捷键必须包含一个主键（如 Escape、Space 或按键组合）");
      return;
    }
    const newHotkey = recordedMinimizeKeys.join("+");
    const oldHotkey = settings?.globalMinimizeHotkey ?? "Escape";
    if (newHotkey === oldHotkey) {
      setToast(`最小化快捷键已更新为：${newHotkey}`);
      setIsRecordingMinimizeHotkey(false);
      return;
    }
    
    setBusy(true);
    try {
      await updateGlobalMinimizeHotkey(oldHotkey, newHotkey);
      if (settings) {
        setSettings({ ...settings, globalMinimizeHotkey: newHotkey });
      }
      setToast(`最小化快捷键已更新为：${newHotkey}`);
      setIsRecordingMinimizeHotkey(false);
    } catch (error) {
      setToast(`更新最小化快捷键失败：${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function clearMinimizeHotkey() {
    const oldHotkey = settings?.globalMinimizeHotkey ?? "Escape";
    setBusy(true);
    try {
      await updateGlobalMinimizeHotkey(oldHotkey, "");
      if (settings) {
        setSettings({ ...settings, globalMinimizeHotkey: "" });
      }
      setToast("最小化快捷键已禁用");
      setIsRecordingMinimizeHotkey(false);
    } catch (error) {
      setToast(`清除最小化快捷键失败：${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function runNativeItemScan(kind: "shortcuts" | "bookmarks", onClose?: () => void) {
    setBusy(true);
    setToast(kind === "shortcuts" ? "正在扫描本地程序..." : "正在读取浏览器书签...");
    try {
      const scanned = kind === "shortcuts" 
        ? await previewScanShortcuts() 
        : await previewScanBrowserBookmarks();
      
      if (scanned.length === 0) {
        setToast("未扫描到任何可用资源");
        if (onClose) onClose();
        return;
      }

      // Keep the full preview visible, but default-select only likely user-facing launch targets.
      const selectedIndices = buildDefaultImportSelection(kind, scanned);

      setImportPreview({
        kind,
        items: scanned,
        selectedIndices,
        searchQuery: "",
        visibleCount: IMPORT_PREVIEW_PAGE_SIZE,
        onClose
      });
      setToast(kind === "shortcuts" ? "本地程序扫描已就绪，请选择导入" : "浏览器书签扫描已就绪，请选择导入");
    } catch (error) {
      setToast(`扫描失败：${String(error)}`);
      if (onClose) onClose();
    } finally {
      setBusy(false);
    }
  }

  async function runExport() {
    if (!backupOpen) {
      setBackupOpen(true);
      return;
    }
    setBusy(true);
    try {
      const result = await exportCatalogJson(backupOpen && includeWorkspaces);
      setBackupPreview("");
      setBackupJson(result.json);
      setBackupPath(result.path);
      setBackupOpen(true);
      setToast("数据备份已导出");
    } catch (error) {
      setToast(`导出失败：${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function runImport() {
    if (!backupJson.trim()) {
      setToast("请先粘贴 JSON");
      return;
    }
    setBusy(true);
    try {
      if (!backupPreview) {
        const { inspectBackup } = await import("./components/Workspaces/backup");
        const { items, tasks, data, duplicates, scripts } = await inspectBackup(backupJson);
        const counts = `资源 ${items} 项，任务 ${tasks} 条`;
        setBackupPreview(counts + (data
          ? `，工作区 ${data.workspaces.length} 个（跳过已有 ${duplicates} 个），步骤 ${data.steps.length} 个，涉及脚本或动作链 ${scripts} 个。新增工作区及识别到的脚本、动作链步骤均停用，快捷键需重新设置。`
          : "。不含工作区定义。"));
        return;
      }
      const result = await importCatalogJson(backupJson);
      refreshTasks();
      setBackupOpen(false);
      const snapshot = await reload();
      const tripCopy = (result.tripsImported > 0 ? `，恢复 ${result.tripsImported} 条记录` : "") +
        (result.tasksImported ? `，新增 ${result.tasksImported} 条任务` : "");
      const workspaceCopy = result.workspacesImported != null
        ? `，新增 ${result.workspacesImported} 个已停用工作区，跳过 ${result.workspacesSkipped} 个` +
          (result.missing ? `，${result.missing} 个步骤缺少资源` : "")
        : "";
      const skippedCopy = result.skipped > 0 ? `，跳过 ${result.skipped} 个重复项` : "";
      setToast(`导入完成：新增 ${result.inserted} 个、恢复 ${result.updated} 个资源${tripCopy}${workspaceCopy}${skippedCopy}，当前 ${snapshot.itemCount ?? snapshot.items.length} 个资源`);
    } catch (error) {
      setToast(`导入失败：${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function togglePlugin(plugin: OrbitPluginManifest) {
    const sensitivePermissions = plugin.permissions.filter(
      (permission) => permission.risk === "high" || permission.risk === "critical"
    );
    if (!plugin.enabled && sensitivePermissions.length > 0) {
      setDialog({
        type: "plugin-permission",
        plugin,
        permissions: sensitivePermissions.map((permission) => permission.label)
      });
      return;
    }

    await updatePluginEnabledState(plugin, !plugin.enabled);
  }

  async function updatePluginEnabledState(plugin: OrbitPluginManifest, enabled: boolean) {
    setBusy(true);
    try {
      const update = await setPluginEnabled(plugin.id, enabled);
      applyPluginStateUpdate(update);
      setToast(`${plugin.name} 已${enabled ? "启用" : "停用"}`);
      if (plugin.id === "core-websites" && !enabled && activeGroup === "web") {
        setActiveGroup("all");
      }
    } catch (error) {
      setToast(`插件状态更新失败：${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function confirmPluginPermission(plugin: OrbitPluginManifest) {
    setDialog(null);
    await updatePluginEnabledState(plugin, true);
  }

  async function changeTheme(themeId: string) {
    setBusy(true);
    try {
      const nextSettings = await setActiveTheme(themeId);
      setSettings(nextSettings);
      setToast(`已应用主题：${themes.find(t => t.id === themeId)?.name ?? themeId}`);
    } catch (error) {
      setToast(`主题切换失败：${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function changeDensity(next: "comfortable" | "compact" | string) {
    setBusy(true);
    try {
      const nextSettings = await setDensity(next);
      setSettings(nextSettings);
      setToast(`密度已切换`);
    } catch (error) {
      setToast(`密度切换失败：${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function changeMotionMode(next: MotionMode) {
    setBusy(true);
    try {
      const nextSettings = await setMotionMode(next);
      setSettings(nextSettings);
      const labels: Record<MotionMode, string> = {
        full: "完整",
        standard: "标准",
        minimal: "精简",
        off: "关闭"
      };
      setToast(`动画等级已切换为：${labels[next]}`);
    } catch (error) {
      setToast(`动画等级切换失败：${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  const commitDensityValue = useCallback((val: string) => {
    setSettings((prev) => (prev ? { ...prev, density: val } : prev));
    void setDensity(val)
      .then((nextSettings) => {
        setSettings((prev) => (prev ? { ...nextSettings, density: prev.density } : nextSettings));
      })
      .catch((error) => {
        console.error("Failed to persist density:", error);
      });
  }, []);

  async function changeDisplayMode(mode: "simple" | "detailed") {
    setBusy(true);
    try {
      const nextSettings = await setDisplayMode(mode);
      setSettings(nextSettings);
      setToast(`显示模式已应用：${mode === "simple" ? "简约模式" : "详细模式"}`);
    } catch (error) {
      setToast(`显示模式切换失败：${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function changeCloseBehavior(next: "tray" | "exit") {
    setBusy(true);
    try {
      const nextSettings = await setCloseBehavior(next);
      setSettings(nextSettings);
      setToast(next === "tray" ? "关闭按钮已设置为隐藏到托盘" : "关闭按钮已设置为直接退出");
    } catch (error) {
      setToast(`关闭行为更新失败：${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function changeHotkeyBehavior(next: "command_bar" | "open_only") {
    setBusy(true);
    try {
      const nextSettings = await setHotkeyBehavior(next);
      setSettings(nextSettings);
      setToast(next === "command_bar" ? "全局热键已设置为打开 Command Bar" : "全局热键已设置为单纯打开主窗口并聚焦");
    } catch (error) {
      setToast(`热键行为更新失败：${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function openPanelWindow(panel: AuxPanel) {
    // 设置页面直接在主窗口中央本地渲染，不再打开独立的 Tauri 子窗口以保证跟随和关闭生命周期一致
    setLocalAuxPanel(panel);
    setSettingsSection(sectionFromPanel(panel));
  }

  async function toggleSafeMode() {
    setBusy(true);
    try {
      const update = await setSafeMode(!settings?.safeMode);
      applyPluginStateUpdate(update);
      setToast(update.settings.safeMode ? "安全模式已启用：第三方插件暂时停用" : "安全模式已关闭");
    } catch (error) {
      setToast(`安全模式更新失败：${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function toggleAutoPinnedMode() {
    setBusy(true);
    try {
      const next = !settings?.autoPinnedMode;
      const nextSettings = await setAutoPinnedMode(next);
      setSettings(nextSettings);
      setToast(next ? "自动置顶模式已启用：启动资源后自动移动至最前" : "自动置顶模式已关闭");
    } catch (error) {
      setToast(`置顶模式更新失败：${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function toggleAutostart() {
    const next = !autostartState;
    setBusy(true);
    try {
      await setAutostartEnabled(next);
      setAutostartState(next);
      setToast(next ? "开机自启动已启用" : "开机自启动已禁用");
    } catch (error) {
      setToast(`设置自启动失败：${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function createTemplate() {
    setDialog({ type: "template", value: "My Command Plugin" });
  }

  async function confirmCreateTemplate(name: string) {
    if (!name.trim()) {
      setToast("插件名称不能为空");
      return;
    }
    setBusy(true);
    try {
      const path = await createPluginTemplate(name.trim());
      await reload();
      setActiveView("settings");
      setSettingsSection("dev");
      setToast(`插件模板已创建：${path}`);
      setDialog(null);
    } catch (error) {
      setToast(`创建插件模板失败：${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function openDataDir() {
    try {
      const path = await openDataDirectory();
      setToast(`数据目录：${path}`);
    } catch (error) {
      setToast(`打开数据目录失败：${String(error)}`);
    }
  }

  function handleResetSoftware() {
    setDialog({ type: "reset-confirm" });
  }

  async function confirmResetSoftware() {
    setBusy(true);
    try {
      await resetSoftware();
      localStorage.clear();
      try {
        await (await import("./features/desktop/layout")).clearDesktopFiles();
        setToast("已成功恢复初始化，软件即将重启或重新加载");
      } catch {
        setToast("已重置软件，部分本地壁纸或歌词未能清理", "error");
      }
      setTimeout(() => {
        window.location.reload();
      }, 1500);
    } catch (error) {
      setToast(`恢复初始化失败：${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function copyToast(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setToast("已复制到剪贴板");
    } catch {
      setToast(text);
    }
  }

  async function handleCommand(command: OrbitCommand) {
    if (command.id === "core.addItem") {
      setEditor({ mode: "create", input: makeEmptyInput() });
      return;
    }
    if (command.id === "core.addActionChain") {
      setEditor({ mode: "create", input: makeEmptyInput("action_chain") });
      return;
    }
    if (command.id === "core.scanShortcuts") {
      await runNativeItemScan("shortcuts");
      return;
    }
    if (command.id === "core.scanBookmarks") {
      await runNativeItemScan("bookmarks");
      return;
    }
    if (command.id === "core.exportJson") {
      await runExport();
      return;
    }
    if (command.id === "core.themeStudio") {
      await openPanelWindow("themes");
      return;
    }
    if (command.id === "core.createPluginTemplate") {
      await createTemplate();
      return;
    }
    if (command.id === "core.openDataDir") {
      await openDataDir();
      return;
    }
    if (command.id === "core.commandPalette") {
      setPaletteOpen(true);
      return;
    }
    setToast(`命令已触发：${command.title}`);
  }

  interface CommandBarItem {
    id: string;
    title: string;
    subtitle: string;
    icon: string;
    typeLabel: "应用" | "网站" | "分组" | "页面" | "任务" | "工作区";
    groupLabel?: string;
    _score: number;
    lastLaunchedAt?: string;
    launchCount?: number;
    favorite?: boolean;
    run: () => void | Promise<void>;
    resourceId?: string;
  }

  function scoreGeneric(title: string, subtitle: string, query: string): number {
    const q = query.trim().toLowerCase();
    if (!q) return 1;

    const titleLower = title.toLowerCase();
    const subLower = subtitle.toLowerCase();
    const py = getPinyinInitials(title);

    if (titleLower === q) return 100;
    if (titleLower.startsWith(q)) return 80;
    if (titleLower.includes(q)) return 50;
    if (py === q) return 40;
    if (py.startsWith(q)) return 30;
    if (py.includes(q)) return 20;
    if (subLower.includes(q)) return 10;
    return 0;
  }

  function workspaceMatches(text: string) {
    if (!workspacesFeatureEnabled || !text.trim()) return [];
    return dashboardWorkspaces.map(ws => ({ ws, score: scoreGeneric(ws.name, "", text) }))
      .filter(hit => hit.score > 0).sort((a,b) => b.score - a.score).slice(0, 4).map(hit => hit.ws);
  }
  const dashboardMatches = useMemo(() => activeView === "dashboard" ? workspaceMatches(query) : [],
    [activeView, query, dashboardWorkspaces, workspacesFeatureEnabled]);

  const taskHits = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (activeView !== "dashboard" || batchMode || !needle || !localTasks) return [];
    return localTasks.filter(t=>!t.completed && t.title.toLowerCase().includes(needle))
      .sort((a,b)=>Number(b.title.trim().toLowerCase()===needle)-Number(a.title.trim().toLowerCase()===needle))
      .slice(0,4);
  },[activeView,query,batchMode,localTasks]);
  function visitTask(task: LocalTask) {
    setQuery("");
    const ws = workspacesFeatureEnabled && dashboardWorkspaces.find(w=>w.id===task.workspaceId);
    openTasks(ws ? ws.id : "",task.title,task.id);
  }
  const exactTasks = taskHits.filter(t=>t.title.trim().toLowerCase()===query.trim().toLowerCase());
  const exactWorkspaces = dashboardMatches.filter(ws => ws.name.trim().toLowerCase() === query.trim().toLowerCase());
  const defaultWorkspace = !batchMode && searchHighlightIndex < 0
    ? exactWorkspaces.length === 1 ? exactWorkspaces[0] :
      !renderedItems.length && dashboardMatches.length === 1 && !taskHits.length ? dashboardMatches[0] : undefined
    : undefined;
  const defaultTask = searchHighlightIndex < 0 && !exactWorkspaces.length && !batchMode
    ? exactTasks.length === 1 ? exactTasks[0] :
      !renderedItems.length && !dashboardMatches.length && taskHits.length===1 ? taskHits[0] : undefined
    : undefined;

  function taskResults(text: string): SearchResult[] {
    const q = text.trim();
    if (!q) return [];
    const results: SearchResult[] = workspaceMatches(q).map(ws => ({
      id: "workspace:" + ws.id, title: ws.name, subtitle: "工作区 · 查看关联任务与下一步",
      icon: "Briefcase", source: "workspaces", actionLabel: "进入工作区", run: () => openTasks(ws.id)
    }));
    if (scoreGeneric("Orbit Desktop 我的桌面", "orbit desktop 布局 壁纸 多桌面 常用栏 dock", q)) {
      results.push({ id: "page:desktop", title: "Orbit Desktop", subtitle: "配置多桌面、独立壁纸与常用栏并启动", source: "pages",
        icon: "AppWindow", actionLabel: "打开", run: () => setActiveView("desktop") });
    }
    if (scoreGeneric("暂存架", "文件 随记 shelf", q)) {
      results.push({ id: "page:shelf", title: "暂存架", subtitle: "保存文件路径和随记", source: "pages",
        icon: "FolderOpen", actionLabel: "打开", run: () => openShelf() });
    }
    if (scoreGeneric("任务清单", "待办 todo tasks", q)) {
      results.push({ id: "page:tasks", title: "任务清单", subtitle: "查看和添加本地待办", source: "tasks",
        icon: "CheckCircle2", actionLabel: "打开", run: () => openTasks() });
    }
    if (!isLite && scoreGeneric("工作区管理", "workspaces", q)) {
      results.push({ id: "page:workspaces", title: "工作区管理", subtitle: workspacesFeatureEnabled ? "编辑启动步骤和窗口布局" : "查看工作区插件状态", source: "pages",
        icon: "Briefcase", actionLabel: "打开", run: () => setActiveView("workspaces") });
    }
    for (const task of localTasks ?? []) {
      if (!scoreGeneric(task.title, "", q)) continue;
      const ws = workspacesFeatureEnabled && dashboardWorkspaces.find(w => w.id === task.workspaceId);
      results.push({
        id: "task:" + task.id, title: task.title, subtitle: (task.completed ? "已完成" : "待办") + (ws ? " · " + ws.name : ""),
        icon: "CheckCircle2", source: "tasks", actionLabel: "查看任务", run: () => openTasks(ws ? ws.id : "", task.title, task.id)
      });
      if (results.length >= 6) break;
    }
    return results;
  }

  const commandBarResults = useMemo(() => {
    if (!commandBarOpen) return [];
    const q = deferredCommandBarQuery.trim().toLowerCase();
    const groupById = new Map(groups.map((g) => [g.id, g]));

    // 1. Apps & Websites
    const appAndWebsites: CommandBarItem[] = items
      .filter((item) => item.kind === "app" || item.kind === "website")
      .map((item) => {
        const groupObj = groupById.get(item.group);
        const score = q ? scoreItem(item, deferredCommandBarQuery) : 0;
        return {
          id: `item:${item.id}`,
          title: item.title,
          subtitle: item.subtitle || item.target,
          icon: item.icon,
          typeLabel: item.kind === "app" ? "应用" : "网站",
          groupLabel: groupObj?.title,
          _score: score,
          lastLaunchedAt: item.lastLaunchedAt,
          launchCount: item.launchCount || 0,
          favorite: !!item.favorite,
          run: () => openItem(item),
          resourceId: item.id
        };
      });

    // 2. Groups
    const groupItems: CommandBarItem[] = groups.map((g) => {
      const score = q ? scoreGeneric(g.title, "", deferredCommandBarQuery) : 0;
      return {
        id: `group:${g.id}`,
        title: g.title,
        subtitle: `跳转到标签：${g.title}`,
        icon: "Tag",
        typeLabel: "分组",
        _score: score,
        run: () => {
          setActiveGroup(g.id);
          setActiveView("dashboard");
        }
      };
    });

    // 3. Internal Pages
    const internalPageCandidates = [
      { id: "dashboard", title: "工作台", subtitle: "跳转到主页工作台", icon: "LayoutDashboard" },
      { id: "settings", title: "系统设置", subtitle: "管理基础设置", icon: "Settings", panel: "settings", section: "general" },
      { id: "plugins", title: "插件管理", subtitle: "管理已安装插件", icon: "Blocks", panel: "plugins" },
      { id: "themes", title: "主题工作室", subtitle: "管理与编辑主题", icon: "Palette", panel: "themes" },
      { id: "logs", title: "运行日志", subtitle: "查看星际日志", icon: "Database", panel: "logs" },
      { id: "about", title: "关于 OrbitStart", subtitle: "查看软件关于页面", icon: "Info", panel: "about" },
      ...(obsidianFeatureEnabled ? [{ id: "obsidian", title: "Obsidian", subtitle: "管理知识库设置", icon: "NotebookText", panel: "obsidian" }] : [])
    ];

    const pageItems: CommandBarItem[] = internalPageCandidates.map((page) => {
      const score = q ? scoreGeneric(page.title, page.subtitle, deferredCommandBarQuery) : 0;
      return {
        id: `page:${page.id}`,
        title: page.title,
        subtitle: page.subtitle,
        icon: page.icon,
        typeLabel: "页面",
        _score: score,
        run: () => {
          if (page.id === "dashboard") {
            setActiveView("dashboard");
          } else if (page.id === "logs") {
            setActiveView("logs");
          } else if (page.panel) {
            setLocalAuxPanel(page.panel as any);
            if (page.section) {
              setSettingsSection(page.section as any);
            } else {
              setSettingsSection(sectionFromPanel(page.panel as any));
            }
          }
        }
      };
    });

    let merged: CommandBarItem[] = [];
    if (q) {
      const taskItems = taskResults(q).map((item): CommandBarItem => ({
        ...item, typeLabel: item.id.startsWith("page:") ? "页面" : item.source === "workspaces" ? "工作区" : "任务",
        _score: scoreGeneric(item.title, item.subtitle, q) || 10
      }));
      const allCandidates = [...appAndWebsites, ...groupItems, ...pageItems, ...taskItems];
      merged = allCandidates
        .filter((c) => c._score > 0)
        .sort((a, b) => b._score - a._score);
    } else {
      const sortedApps = appAndWebsites.sort((a, b) => {
        const aRecent = recencyBonus(a.lastLaunchedAt);
        const bRecent = recencyBonus(b.lastLaunchedAt);
        if (Math.abs(aRecent - bRecent) > 0.5) return bRecent - aRecent;
        const aLaunch = a.launchCount ?? 0;
        const bLaunch = b.launchCount ?? 0;
        if (aLaunch !== bLaunch) return bLaunch - aLaunch;
        const aFav = a.favorite ? 1 : 0;
        const bFav = b.favorite ? 1 : 0;
        if (aFav !== bFav) return bFav - aFav;
        return a.title.localeCompare(b.title, "zh-Hans-CN");
      });

      merged = [
        ...sortedApps.slice(0, 10),
        ...groupItems,
        ...pageItems
      ];
    }

    return merged.slice(0, 16);
  }, [commandBarOpen, items, groups, deferredCommandBarQuery, obsidianFeatureEnabled, localTasks, workspacesFeatureEnabled, dashboardWorkspaces]);

  useEffect(() => {
    setCommandBarSelectedIndex((prev) => Math.min(prev, Math.max(0, commandBarResults.length - 1)));
  }, [commandBarResults.length]);

  const handleCommandBarKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    const total = commandBarResults.length;
    if (total === 0) {
      if (event.key === "Escape") {
        event.preventDefault();
        setCommandBarOpen(false);
      }
      return;
    }

    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        setCommandBarSelectedIndex((prev) => (prev + 1) % total);
        break;
      case "ArrowUp":
        event.preventDefault();
        setCommandBarSelectedIndex((prev) => (prev - 1 + total) % total);
        break;
      case "Enter":
        event.preventDefault();
        const selected = commandBarResults[commandBarSelectedIndex];
        if (selected) {
          void selected.run();
          setCommandBarOpen(false);
        }
        break;
      case "Escape":
        event.preventDefault();
        setCommandBarOpen(false);
        break;
    }
  };

  useEffect(() => {
    if (commandBarOpen) {
      const timer = setTimeout(() => {
        commandBarInputRef.current?.focus();
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [commandBarOpen]);

  const paletteCommands = useMemo(() => {
    if (!paletteOpen) return [];
    const raw = buildSortedResults({
      items,
      commands,
      paletteQuery: deferredPaletteQuery,
      itemFilter: itemKindAllowed,
      toItemResult: (item) => ({
        id: `item:${item.id}`,
        title: item.title,
        subtitle: item.subtitle,
        icon: item.icon,
        source: item.kind,
        actionLabel: "打开",
        run: () => openItem(item),
        resourceId: item.id
      }),
      toCommandResult: (command) => ({
        id: command.id,
        title: command.title,
        subtitle: command.subtitle,
        icon: command.icon,
        source: command.pluginId,
        actionLabel: "执行命令",
        run: () => handleCommand(command)
      }),
      extraPluginResults: [
        ...pluginHost.commands.list().filter(command => !command.id.startsWith("workspaces.retry-")).map((command) => ({
          id: command.id,
          title: command.title,
          subtitle: command.subtitle,
          icon: command.icon,
          source: command.pluginId,
          actionLabel: "执行插件命令",
          run: command.run
        })),
        ...pluginResults
      ]
    });

    const matches = taskResults(deferredPaletteQuery);
    return matches.length ? [...matches, ...raw].slice(0, 16) : raw;
  }, [paletteOpen, commands, items, deferredPaletteQuery, pluginHost, pluginHostRevision, pluginResults, plugins, localTasks, workspacesFeatureEnabled, dashboardWorkspaces]);

  useEffect(() => {
    setPaletteSelectedIndex((prev) => Math.min(prev, Math.max(0, paletteCommands.length - 1)));
  }, [paletteCommands.length]);

  /** Keyboard navigation handler for command palette. */
  const handlePaletteKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      setPaletteOpen(false);
      return;
    }
    const total = paletteCommands.length;
    if (total === 0) return;

    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        palettePointerActiveRef.current = false;
        setPaletteSelectedIndex((prev) => (prev + 1) % total);
        break;
      case "ArrowUp":
        event.preventDefault();
        palettePointerActiveRef.current = false;
        setPaletteSelectedIndex((prev) => (prev - 1 + total) % total);
        break;
      case "Enter":
        event.preventDefault();
        const selected = paletteCommands[paletteSelectedIndex];
        if (selected) { selected.run(); setPaletteOpen(false); }
        break;
    }
  };

  const navItems: Array<{ id: ViewId; title: string; icon: JSX.Element }> = [
    { id: "dashboard", title: "工作台", icon: <LayoutDashboard size={21} /> },
    ...(!isLite ? [{ id: "workspaces" as const, title: "工作区", icon: <Briefcase size={21} /> }] : []),
    { id: "tasks", title: "任务清单", icon: <ListChecks size={21} /> },
    { id: "shelf", title: "暂存架", icon: <Inbox size={21} /> },
    { id: "desktop", title: "Orbit Desktop", icon: <Monitor size={21} /> },
    ...(tripsFeatureEnabled ? [{ id: "trips" as const, title: "Tips", icon: <Lightbulb size={21} /> }] : []),
    ...(obsidianFeatureEnabled ? [{ id: "obsidian" as const, title: "Obsidian", icon: <NotebookText size={21} /> }] : []),
    { id: "logs", title: "日志", icon: <Database size={21} /> }
  ];

  async function persistWorkbenchSetting(key: string, value: boolean) {
    const camelKey = key.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase()) as keyof AppSettings;
    const previousSettings = settings;
    const previousHideWorkbench = hideWorkbench;
    if (key === "workbench_visible") {
      setHideWorkbench(!value);
      localStorage.setItem("orbitstart.dashboard.hide_workbench", String(!value));
    }
    setSettings((prev) => prev ? ({ ...prev, [camelKey]: value } as AppSettings) : prev);
    try {
      const nextSettings = await setBubbleSetting(key, value ? "true" : "false");
      setSettings(nextSettings);
    } catch (error) {
      setSettings(previousSettings);
      if (key === "workbench_visible") {
        setHideWorkbench(previousHideWorkbench);
        localStorage.setItem("orbitstart.dashboard.hide_workbench", String(previousHideWorkbench));
      }
      setToast(`工作台设置保存失败：${String(error)}`);
    }
  }

  const toggleWorkbenchPanel = () => {
    const nextVisible = !workbenchVisible;
    if (!nextVisible && items.length >= LARGE_CATALOG_MOTION_THRESHOLD) {
      // Large catalogues reflow once, immediately. The outgoing workbench is
      // temporarily overlaid so resource cards never receive per-item motion.
      setWorkbenchLayoutVisible(false);
    }
    void persistWorkbenchSetting("workbench_visible", nextVisible);
  };

  function handleAppContextMenu(event: ReactMouseEvent<HTMLElement>) {
    if (activeId || (event.target instanceof Element && event.target.closest(".window-titlebar"))) {
      event.preventDefault();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const nativeEvent = event.nativeEvent;
    const fallbackPoint = lastPointerRef.current;
    const clientX =
      Number.isFinite(nativeEvent.clientX) && nativeEvent.clientX > 0 && nativeEvent.clientX <= window.innerWidth
        ? nativeEvent.clientX
        : fallbackPoint.x;
    const clientY =
      Number.isFinite(nativeEvent.clientY) && nativeEvent.clientY > 0 && nativeEvent.clientY <= window.innerHeight
        ? nativeEvent.clientY
        : fallbackPoint.y;
    const nextMenu = contextMenuFromEvent({ clientX, clientY, target: nativeEvent.target });
    contextEditTargetRef.current = nextMenu.kind === "edit" ? editableElementFrom(event.nativeEvent.target) : null;
    contextMenuOpenIdRef.current += 1;
    setContextMenu(nextMenu);
  }

  async function runResourceContextAction(action: "launch" | "dock" | "reveal" | "copy" | "edit" | "favorite" | "delete", item: OrbitItem) {
    setContextMenu(null);
    if (action === "launch") {
      await openItem(item);
      return;
    }
    if (action === "dock") {
      toggleResourceOrbitDock(item);
      return;
    }
    if (action === "reveal") {
      try {
        const result = await revealTarget(item.target);
        setToast(result);
      } catch (error) {
        setToast(`打开所在位置失败：${String(error)}`);
      }
      return;
    }
    if (action === "copy") {
      await copyText(item.target);
      setToast("已复制路径 / URL");
      return;
    }
    if (action === "edit") {
      setEditor({ mode: "edit", item, input: inputFromItem(item) });
      return;
    }
    if (action === "favorite") {
      await toggleFavorite(item);
      return;
    }
    removeItem(item);
  }

  async function runBlankContextAction(action: "add" | "scan" | "bookmarks" | "refresh" | "settings") {
    setContextMenu(null);
    if (action === "add") {
      setEditor({ mode: "create", input: makeEmptyInput() });
      return;
    }
    if (action === "scan") {
      await runNativeItemScan("shortcuts");
      return;
    }
    if (action === "bookmarks") {
      await runNativeItemScan("bookmarks");
      return;
    }
    if (action === "refresh") {
      await reload();
      setToast("资源索引已刷新");
      return;
    }
    await openPanelWindow("settings");
  }

  async function runEditContextAction(command: EditMenuCommand) {
    const target = contextEditTargetRef.current;
    setContextMenu(null);
    await runEditMenuCommand(command, target);
  }

  function formatIndexTime(value?: string | null) {
    if (!value) return "未扫描";
    return lastLaunchedText({ lastLaunchedAt: value } as OrbitItem);
  }

  function todayKey() {
    const now = new Date();
    return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
  }

  async function addObsidianVaultFromPicker() {
    setBusy(true);
    try {
      const path = await pickObsidianVaultPath();
      if (!path) {
        setToast("未选择 Obsidian Vault");
        return;
      }
      const vault = await addObsidianVault(path);
      setObsidianScanningId(vault.id);
      await scanObsidianVault(vault.id);
      await refreshObsidian();
      setToast(`已索引 Obsidian Vault：${vault.name}`);
    } catch (error) {
      setToast(`添加 Obsidian Vault 失败：${String(error)}`);
    } finally {
      setObsidianScanningId(null);
      setBusy(false);
    }
  }

  async function rescanAllObsidianVaults() {
    if (obsidianVaults.length === 0) {
      setToast("请先添加 Obsidian Vault");
      return;
    }
    setBusy(true);
    try {
      let totalTasks = 0;
      for (const vault of obsidianVaults) {
        setObsidianScanningId(vault.id);
        const result = await scanObsidianVault(vault.id);
        totalTasks += result.taskCount;
      }
      await refreshObsidian();
      setToast(`已重新扫描 ${obsidianVaults.length} 个 vault，索引 ${totalTasks} 条 checkbox`);
    } catch (error) {
      setToast(`重新扫描失败：${String(error)}`);
    } finally {
      setObsidianScanningId(null);
      setBusy(false);
    }
  }

  async function deleteObsidianVault(vault: ObsidianVaultConfig) {
    setBusy(true);
    try {
      await removeObsidianVault(vault.id);
      await refreshObsidian();
      setObsidianVaultDeleteCandidate(null);
      setToast(`已移除 Obsidian Vault：${vault.name}`);
    } catch (error) {
      setToast(`移除 Obsidian Vault 失败：${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function openObsidianTask(task: ObsidianTask) {
    try {
      const result = await openObsidianNote(task.vaultId, task.relativePath, task.lineNumber);
      setToast(result);
    } catch (error) {
      setToast(`打开 Obsidian 笔记失败：${String(error)}`);
    }
  }

  async function handleTodoToggle(event: React.MouseEvent, task: ObsidianTask) {
    event.stopPropagation();
    if (todoSaving) return;
    setTodoSaving(true);
    try {
      const updated = await toggleObsidianTaskCompletion(task);
      // Update local state to reflect the change immediately
      setTodoPanelTasks((prev) =>
        prev.map(t => t.id === updated.id ? updated : t.noteId === updated.noteId ? { ...t, modifiedAt: updated.modifiedAt } : t)
      );
    } catch (error) {
      setToast(`同步待办状态失败：${String(error)}`);
    } finally {
      setTodoSaving(false);
    }
  }

  async function openObsidianNoteResource(note: ObsidianNoteIndex) {
    try {
      const result = await openObsidianNote(note.vaultId, note.relativePath, null);
      setToast(result);
    } catch (error) {
      setToast(`打开 Obsidian 笔记失败：${String(error)}`);
    }
  }

  async function addObsidianNoteToResources(note: ObsidianNoteIndex) {
    const existing = itemByTarget.get(note.filePath);
    if (existing) {
      setToast("这篇笔记已在资源中心");
      return;
    }
    setBusy(true);
    try {
      const created = await createItem({
        title: note.title,
        subtitle: `${note.vaultName} · ${note.relativePath}`,
        kind: "file",
        group: "work",
        target: note.filePath,
        aliases: uniqueList([note.title, note.relativePath, note.vaultName]),
        tags: uniqueList(["obsidian", note.vaultName, ...note.tags]),
        icon: "NotebookText",
        accent: "#8b7cf6",
        favorite: note.favorite
      });
      applyItemUpdate(created);
      setToast(`已加入资源中心：${note.title}`);
    } catch (error) {
      setToast(`加入资源中心失败：${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function toggleObsidianNoteFavoriteAction(note: ObsidianNoteIndex) {
    const existing = itemByTarget.get(note.filePath);
    if (existing) {
      await toggleFavorite(existing);
      return;
    }
    setBusy(true);
    try {
      await toggleObsidianNoteFavorite(note.id, !note.favorite);
      await refreshObsidian();
    } catch (error) {
      setToast(`更新笔记收藏失败：${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  function editObsidianNoteResource(note: ObsidianNoteIndex) {
    const existing = itemByTarget.get(note.filePath);
    if (existing) {
      setEditor({ mode: "edit", item: existing, input: inputFromItem(existing) });
      return;
    }
    void openObsidianNoteResource(note);
  }

  async function openTodoPanelForNote(note: ObsidianNoteIndex) {
    try {
      await openObsidianTodoWindow(note.id);
    } catch (error) {
      setToast(`打开待办面板失败：${String(error)}`);
    }
  }

  async function toggleTodoPanelPin() {
    const next = !todoPanelPinned;
    try {
      await setTodoWindowAlwaysOnTop(next);
      setTodoPanelPinned(next);
    } catch (error) {
      setToast(`切换置顶失败：${String(error)}`);
    }
  }

  const renderKpiCard = (id: string) => {
    switch (id) {
      case "items_count":
        return (
          <SortableKpiCard key="items_count" id="items_count">
            <span>资源总数</span>
            <strong>{items.length}</strong>
            <em>本地入口与链接</em>
          </SortableKpiCard>
        );
      case "enabled_plugins":
        return (
          <SortableKpiCard key="enabled_plugins" id="enabled_plugins">
            <span>启用插件</span>
            <strong>{enabledPlugins}</strong>
            <em>{plugins.length} 个可用模块</em>
          </SortableKpiCard>
        );
      case "active_theme":
        return (
          <SortableKpiCard key="active_theme" id="active_theme">
            <span>主题方案</span>
            <strong>{themes.length}</strong>
            <em title={activeTheme?.name ?? "默认主题"}>{activeTheme?.name ?? "默认主题"}</em>
          </SortableKpiCard>
        );
      case "safe_mode":
        return (
          <SortableKpiCard key="safe_mode" id="safe_mode">
            <span>安全模式</span>
            <strong>{settings?.safeMode ? "启用" : "关闭"}</strong>
            <em>第三方扩展控制</em>
          </SortableKpiCard>
        );
      default:
        return null;
    }
  };

  const renderActionButton = (id: string) => {
    switch (id) {
      case "new_group":
        return (
          <SortableActionButton key="new_group" id="new_group" onClick={addCustomGroup} disabled={busy}>
            <PlusCircle size={17} />
            <span>新建分组</span>
          </SortableActionButton>
        );
      case "scan_programs":
        return (
          <SortableActionButton key="scan_programs" id="scan_programs" onClick={() => runNativeItemScan("shortcuts")} disabled={busy || !pluginEnabled("core-shortcuts")}>
            <ScanSearch size={17} />
            <span>扫描本地程序</span>
          </SortableActionButton>
        );
      case "import_bookmarks":
        return (
          <SortableActionButton key="import_bookmarks" id="import_bookmarks" onClick={() => runNativeItemScan("bookmarks")} disabled={busy || !pluginEnabled("core-bookmarks")}>
            <Bookmark size={17} />
            <span>导入浏览器书签</span>
          </SortableActionButton>
        );
      case "export_backup":
        return (
          <SortableActionButton key="export_backup" id="export_backup" onClick={runExport} disabled={busy}>
            <Download size={17} />
            <span>备份与恢复</span>
          </SortableActionButton>
        );
      case "open_command_panel":
        return (
          <SortableActionButton key="open_command_panel" id="open_command_panel" onClick={() => setPaletteOpen(true)}>
            <Command size={17} />
            <span>打开命令面板</span>
          </SortableActionButton>
        );
      default:
        return null;
    }
  };

  const renderDashboard = () => (
    <section className="page-layout dashboard-page">
      <section className="group-tabs-row" aria-label="资源分组">
        <div
          ref={groupTabsScrollRef}
          className="group-tabs group-tabs-main"
          onWheel={(event) => {
            const el = event.currentTarget;
            if (el.scrollWidth <= el.clientWidth) return;
            if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
              event.preventDefault();
              el.scrollLeft += event.deltaY;
            }
          }}
        >
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragStart={handleGroupDragStart}
            onDragEnd={handleGroupDragEnd}
            onDragCancel={handleGroupDragCancel}
            modifiers={[restrictToHorizontalAxis]}
          >
            <SortableContext items={visibleGroups.map((g) => g.id)} strategy={horizontalListSortingStrategy}>
              {visibleGroups.map((group) => (
                <SortableGroupTab
                  key={group.id}
                  group={group}
                  activeGroup={activeGroup}
                  setActiveGroup={setActiveGroup}
                  hotkey={hotkeysBoundToGroup[group.id]}
                  hotkeyBinderEnabled={hotkeyBinderEnabled}
                  externalDropTarget={externalDropGroupId === group.id}
                  renderIcon={Icon}
                />
              ))}
            </SortableContext>
          </DndContext>
        </div>
        <button type="button" className="add-group-tab add-group-tab-pinned" onClick={addCustomGroup} disabled={busy}>
          <PlusCircle size={16} />
          <span>新分组</span>
        </button>
        <MotionTooltipButton
          type="button"
          className={`workbench-toggle-btn group-tabs-toggle ${workbenchVisible ? "active" : ""}`}
          tooltip={workbenchVisible ? "收起工作台" : "展开工作台"}
          onClick={toggleWorkbenchPanel}
        >
          {workbenchVisible ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
        </MotionTooltipButton>
      </section>

      <section className={`dashboard-grid ${workbenchLayoutVisible ? "" : "workbench-collapsed"}`}>
        <section ref={resourcePanelRef} className="surface-panel resource-panel" data-view={isSimple ? catalogView : "detailed"}>
          {!batchMode && dashboardMatches.length > 0 && <div className="workspace-search-hits" aria-label="匹配的工作区">
            {dashboardMatches.map(ws => <button key={ws.id} className="secondary-action compact-action"
              type="button" onClick={() => { setQuery(""); openTasks(ws.id); }}>
              <Briefcase size={15}/><strong>{ws.name}</strong>进入工作区{defaultWorkspace?.id === ws.id && <kbd className="hit-key">Enter ↵</kbd>}
            </button>)}
          </div>}
          {!!taskHits.length && <div className="workspace-search-hits task-hits" aria-label="匹配的待办">
            {taskHits.map(task=><button type="button" key={task.id} className="secondary-action compact-action"
              title={task.title} onClick={()=>visitTask(task)}>
              <ListChecks size={15}/><strong>{task.title}</strong>
              <span>{dashboardWorkspaces.find(w=>w.id===task.workspaceId)?.name ?? "待办"}</span>
              {defaultTask?.id===task.id && <kbd className="hit-key">Enter ↵</kbd>}
            </button>)}
          </div>}
          <div className="section-head">
            <div>
              <p className="eyebrow">Resources</p>
              <h2>{pickingWorkspace ? "选择一起打开的资源" : snapshotLoading && items.length === 0 ? "正在加载资源..." : `${filteredItems.length} 个资源`}</h2>
            </div>
            <div className="section-actions">
              <span className="catalog-count">{favoriteCount} 个星标 · {items.length} 个总条目</span>
              <div className="catalog-switch" role="group" aria-label="资源显示方式">
                <button type="button" title="卡片视图" aria-label="卡片视图" aria-pressed={isSimple && !showRows}
                  disabled={busy} onClick={() => chooseCatalogView("cards")}><GridView size={16}/></button>
                <button type="button" title="列表视图" aria-label="列表视图" aria-pressed={showRows}
                  disabled={busy} onClick={() => chooseCatalogView("list")}><RowView size={17}/></button>
              </div>
              <button
                type="button"
                className="secondary-action compact-action"
                onClick={() => setDialog({ type: "create-subtag", value: "", itemIds: [] })}
              >
                添加子目录
              </button>
              <button type="button" className="secondary-action compact-action" disabled={busy} onClick={() => (batchMode ? exitBatchMode() : enterBatchMode())}>
                {pickingWorkspace ? "取消创建" : batchMode ? "退出批量" : "批量管理"}
              </button>
            </div>
          </div>

          <PageNav label="资源库" start={resourceStart} end={resourceEnd} total={filteredItems.length}
            size={RESOURCE_RENDER_PAGE_SIZE} change={goToResourcePage}/>
          <MotionCollapse open={batchMode} className="batch-toolbar-collapse">
            {pickingWorkspace ? <div className="workspace-pick">
              <div>
                <strong>已选 {selectedIds.length} 个{outsideFilter > 0 && " · 筛选外 " + outsideFilter + " 个"}</strong>
                <span>{selectedIds.length ? "按选择顺序启动，点击名称可移除" : "点选应用、文件或网址，可跨分组和分页选择"}</span>
                <button className="primary-action compact-action" type="button" disabled={busy || !selectedIds.length}
                  onClick={() => setDialog({type:"batch-workspace",ids:selectedIds,creating:true})}>下一步 · 命名 <Forward size={15}/></button>
              </div>
              {selectedIds.length > 0 && <div className="picked-resources">
                {selectedIds.slice(0,8).map((id,i) => <button key={id} disabled={busy} type="button"
                  title={"移除 " + itemById.get(id)?.title} onClick={() => toggleSelected(id)}>
                  <b>{i+1}</b><span>{itemById.get(id)?.title}</span><X size={12}/>
                </button>)}
                {selectedIds.length>8 && <span>另有 {selectedIds.length-8} 个</span>}
                <button disabled={busy} onClick={clearSelectedItems}>清空</button>
              </div>}
            </div> : <div className="batch-toolbar">
              <strong>已选 {selectedIds.length} 个{outsideFilter > 0 && " · 筛选外 " + outsideFilter + " 个"}</strong>
              <span className="batch-selection-hint">Shift + 点击可连续选择</span>
              {filteredItems.length > renderedItems.length && <button type="button" disabled={busy || query !== deferredQuery}
                onClick={() => addSelection(renderedItems)}>加选已加载（{resourceStart + 1}–{resourceEnd}）</button>}
              <button type="button" disabled={busy || query !== deferredQuery || !filteredItems.length}
                title="选中全部筛选结果，包括未加载页和折叠目录，保留筛选外已选项"
                onClick={() => addSelection(filteredItems)}>加选全部结果（{filteredItems.length}）</button>
              <button type="button" disabled={busy || query !== deferredQuery || !filteredItems.length} onClick={() => {
                const next = new Set(selection);
                for (const { id } of filteredItems) {
                  if (next.has(id)) next.delete(id);
                  else next.add(id);
                }
                setSelectedIds([...next]);
                setSelectionAnchorId(null);
              }}>反选结果</button>
              <button type="button" disabled={busy} onClick={clearSelectedItems}>清空全部选择</button>
              {workspacesFeatureEnabled && (
                <>
                  <button type="button" disabled={busy || !selectedIds.length}
                    onClick={() => setDialog({ type: "batch-workspace", ids: selectedIds, creating: false })}>加入工作区</button>
                  <button type="button" disabled={busy || !selectedIds.length}
                    onClick={() => setDialog({ type: "batch-workspace", ids: selectedIds, creating: true })}>创建为工作区</button>
                </>
              )}
              {isTauriRuntime() && (
                <button
                  type="button"
                  disabled={busy || !selectedIds.length}
                  onClick={() => void addResourcesToOrbitDock(selectedIds)}
                >
                  发送到 Orbit Dock
                </button>
              )}
              <button type="button" disabled={busy || !selectedIds.length}
                onClick={() => void applyBatch({ type: "favorite", value: true }, "已设为星标")}>加星标</button>
              <button type="button" disabled={busy || !selectedIds.length}
                onClick={() => void applyBatch({ type: "favorite", value: false }, "已取消星标")}>取消星标</button>
              <button type="button" onClick={batchMoveSelected} disabled={busy || selectedIds.length === 0}>加标签</button>
              <button type="button" onClick={batchRemoveTagSelected} disabled={busy || selectedIds.length === 0}>批量移除标签</button>
              <button
                type="button"
                onClick={() => {
                  setSubTagSelectModal({
                    isOpen: true,
                    currentValue: "",
                    onSelect: (val) => {
                      void applyBatch({ type: "subTag", path: val }, val ? "已移动到 " + val : "已移回主目录");
                    }
                  });
                }}
                disabled={busy || selectedIds.length === 0}
              >
                移动至子目录
              </button>
              <button type="button" className="danger-action" onClick={batchDeleteSelected} disabled={busy || selectedIds.length === 0}>删除</button>
            </div>}
          </MotionCollapse>

          <div
            className={`resource-list display-${settings?.displayMode ?? "simple"}`}
            data-batch-mode={batchMode ? "true" : "false"}
            data-resource-count={filteredItems.length}
          >
            <DndContext
              sensors={batchMode ? [] : sensors}
              collisionDetection={customCollisionDetection}
              onDragStart={handleDragStart}
              onDragEnd={handleDragEnd}
              onDragCancel={handleDragCancel}
            >
              <DroppableOrbitDockBar
                visible={isTauriRuntime() && Boolean(activeId && !activeId.startsWith("subtag-sortable-"))}
                scopeLabel={dockScopeLabel}
                alreadyInDock={Boolean(activeId && dockResourceIds.has(activeId))}
              />
              {subTagTree.length > 0 ? (
                <>
                  <DroppableRootSection displayMode={settings?.displayMode ?? "simple"}>
                    {rootResourceItems.length > 0 ? (
                      renderResourceCards(rootResourceItems)
                    ) : (
                      <div className="root-empty-droppable-area" style={{ padding: '24px 16px', border: '1px dashed var(--line)', borderRadius: '8px', color: 'var(--text-muted)', fontSize: '13px', textAlign: 'center', margin: '8px 0', opacity: 0.7, background: 'rgba(255, 255, 255, 0.02)' }}>
                        拖拽资源到此处移回主目录
                      </div>
                    )}
                  </DroppableRootSection>
                  <section className="subtag-resource-block">
                    <div className="section-head slim">
                      <p className="eyebrow">Sub Tags</p>
                      <h2>子目录</h2>
                    </div>
                    <SortableContext items={subTagTree.map(node => `subtag-sortable-${node.path}`)} strategy={verticalListSortingStrategy}>
                      {subTagTree.map((node) => renderSubTagResourceSection(node))}
                    </SortableContext>
                  </section>
                </>
              ) : (
                renderResourceCards(renderedItems)
              )}
              {createPortal(
                <DragOverlay>
                  {activeId ? (() => {
                    const activeItem = itemById.get(activeId);
                    if (!activeItem) return null;
                    return (
                      <SortableResourceRow
                        item={activeItem}
                        selectedIds={selection}
                        batchMode={batchMode}
                        busy={busy}
                        onToggleSelected={toggleSelected}
                        onOpenItem={openItem}
                        groups={groups}
                        tripCounts={tripCounts}
                        showTripsAction={tripsFeatureEnabled}
                        onOpenTrips={(selectedItem) => {
                          setTripPanelItem(selectedItem);
                          setTripPanelHighlightId(null);
                        }}
                        onToggleFavorite={toggleFavorite}
                        onEdit={(selectedItem) => setEditor({ mode: "edit", item: selectedItem, input: inputFromItem(selectedItem) })}
                        onDelete={removeItem}
                        resourceIconStyle={resourceIconStyle}
                        renderIcon={Icon}
                        formatLastLaunched={lastLaunchedText}
                        hotkey={hotkeyBinderEnabled ? hotkeysBoundToItem[activeItem.id] : undefined}
                        isOverlay={true}
                        isSimple={isSimple}
                        simpleKindLabel={showRows ? kindLabels.get(activeItem.kind) : undefined}
                        densityFactor={densityFactor}
                      />
                    );
                  })() : null}
                </DragOverlay>,
                document.body
              )}
            </DndContext>
            {filteredItems.length > RESOURCE_RENDER_PAGE_SIZE && (
              <div className="resource-progressive-load">
                <PageNav label="资源库底部" start={resourceStart} end={resourceEnd} total={filteredItems.length}
                  size={RESOURCE_RENDER_PAGE_SIZE} change={goToResourcePage}/>
                {resourceEnd < filteredItems.length && <button
                  type="button"
                  className="secondary-action compact-action"
                  onClick={() => setResourceRenderLimit((current) => current + RESOURCE_RENDER_PAGE_SIZE)}
                >
                  继续加载
                </button>}
              </div>
            )}
            {snapshotLoading && items.length === 0 && (
              <div className="resource-skeleton-grid" aria-label="正在加载资源" aria-busy="true">
                {Array.from({ length: 6 }, (_, index) => (
                  <div key={index} className="resource-skeleton-card">
                    <span className="resource-skeleton-icon" />
                    <div className="resource-skeleton-copy">
                      <span className="resource-skeleton-line primary" />
                      <span className="resource-skeleton-line secondary" />
                    </div>
                  </div>
                ))}
              </div>
            )}
            {!snapshotLoading && filteredItems.length === 0 && (batchMode || (!dashboardMatches.length && !taskHits.length)) && (
              <div className="empty-state">
                <Search size={28} />
                <strong>未发现匹配资源</strong>
                <span>调整搜索关键词、切换分组，或导入本地资源。</span>
                <div className="empty-state-actions">
                  {query.trim() && (
                    <button type="button" className="secondary-action compact-action" onClick={() => setQuery("")}>
                      清空搜索
                    </button>
                  )}
                  {activeGroup !== "all" && (
                    <button type="button" className="secondary-action compact-action" onClick={() => setActiveGroup("all")}>
                      切换至「全部」分组
                    </button>
                  )}
                  <button
                    type="button"
                    className="primary-action compact-action"
                    onClick={() => setEditor({ mode: "create", input: makeEmptyInput() })}
                  >
                    <PlusCircle size={15} />
                    添加资源
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>

        <AnimatePresence
          initial={false}
          onExitComplete={() => {
            if (!workbenchVisible) setWorkbenchLayoutVisible(false);
          }}
        >
        {workbenchVisible && (
          <MotionWorkbenchPanel>
            <div className="resource-workbench-head">
              <div>
                <p className="eyebrow">Workbench</p>
                <h2>工作台</h2>
              </div>
            </div>

            <TodayRail tasks={localTasks} workspace={recentWorkspace} open={openTasks}
              workspaces={workspacesFeatureEnabled ? dashboardWorkspaces : []}
              reload={refreshTasks} failure={taskLoadError}/>
            {workbenchShowWorkspaces && workspacesFeatureEnabled && !pickingWorkspace && (
              <div className="build-workspace">
                <button type="button" disabled={busy || !items.length} onClick={() => {
                  if (!batchMode) enterBatchMode(true);
                  else if (selectedIds.length) setDialog({type:"batch-workspace",ids:selectedIds,creating:true});
                  resourcePanelRef.current?.scrollIntoView({block:"nearest"});
                }}><Briefcase size={16}/>{batchMode ? selectedIds.length ? "用所选资源创建工作区" : "请先选择资源" : "新建工作区"}<Forward size={15}/></button>
                {!dashboardWorkspaces.length && <small>选几个常用软件和文件，一起启动，任务也留在这里。</small>}
              </div>
            )}
            {(workbenchShowStatistics || workbenchShowStatus) && <details className="overview-detail">
              <summary>工作台概览</summary>
            {workbenchShowStatistics && (
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={handleStatisticsDragEnd}
              >
                <SortableContext items={workbenchStatisticsOrder} strategy={rectSortingStrategy}>
                  <section className="kpi-grid workbench-kpi-grid" aria-label="工作台概览">
                    {workbenchStatisticsOrder.map((id) => renderKpiCard(id))}
                  </section>
                </SortableContext>
              </DndContext>
            )}

            {workbenchShowStatus && (
            <section className="status-card">
              <div className="status-icon">
                <ShieldCheck size={20} />
              </div>
              <div>
                <p>系统状态</p>
                <strong>工作台运行正常</strong>
                <span>所有核心插件已就绪</span>
              </div>
            </section>
            )}

            </details>}
            {workbenchShowWorkspaces && workspacesFeatureEnabled && dashboardWorkspaces.length > 0 && (
              <section className="operation-group workspaces-operation-group">
                <div className="section-head slim">
                  <h2>快捷工作区</h2>
                </div>
                <div className="dashboard-workspaces-list">
                  {dashboardWorkspaces.slice(0, 5).map((ws) => (
                    <div key={ws.id} className="dashboard-workspace-item">
                      <div
                        className="dashboard-ws-icon"
                        style={{
                          backgroundColor: `${ws.color}15`,
                          color: ws.color,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center"
                        }}
                      >
                        {getWorkspaceIcon(ws.icon || "Briefcase", ws.color, 16)}
                      </div>
                      <button type="button" className="dashboard-ws-info" title="查看关联任务与下一步" onClick={() => openTasks(ws.id)}>
                        <strong>{ws.name}</strong>
                        <span>{localTasks?.filter(t=>t.workspaceId===ws.id && !t.completed).length ?? 0} 项待办 · 查看任务</span>
                      </button>
                      <MotionTooltipButton
                        type="button"
                        className="dashboard-ws-run-btn"
                        onClick={() => launchWorkspaceFromDashboard(ws.id)}
                        tooltip="启动此工作区"
                      >
                        <Play size={12} fill="currentColor" />
                      </MotionTooltipButton>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {workbenchShowActions && (
              <section className="operation-group">
                <div className="section-head slim">
                  <h2>常用操作</h2>
                </div>
                <DndContext
                  sensors={sensors}
                  collisionDetection={closestCenter}
                  onDragEnd={handleActionsDragEnd}
                >
                  <SortableContext items={workbenchActionsOrder} strategy={rectSortingStrategy}>
                    {workbenchActionsOrder.map((id) => renderActionButton(id))}
                  </SortableContext>
                </DndContext>
              </section>
            )}

            {workbenchShowToast && (
            <section className={`toast-line toast-line-${toastSeverity}`}>
              {renderToastIcon(toastSeverity, 18)}
              <MotionStatusSwap statusKey={toast}>{toast}</MotionStatusSwap>
            </section>
            )}
          </MotionWorkbenchPanel>
        )}
        </AnimatePresence>
      </section>
    </section>
  );

  const renderTripsPage = () => {
    const totalTrips = Object.values(tripCounts).reduce((sum, value) => sum + value, 0);
    const resourceWithTrips = Object.values(tripCounts).filter((value) => value > 0).length;
    return (
      <section className="page-layout trips-page">
        <section className="kpi-grid trips-kpis" aria-label="Tips 概览">
          <article className="kpi-card">
            <span>Tips 总数</span>
            <strong>{totalTrips}</strong>
            <em>资源使用提示</em>
          </article>
          <article className="kpi-card">
            <span>覆盖资源</span>
            <strong>{resourceWithTrips}</strong>
            <em>{items.length} 个资源中已记录</em>
          </article>
          <article className="kpi-card">
            <span>搜索结果</span>
            <strong>{tripSearchResults.length}</strong>
            <em>{tripsQuery ? "当前关键词" : "最近更新"}</em>
          </article>
          <article className="kpi-card">
            <span>插件入口</span>
            <strong>{pluginEnabled("tips-search") ? "启用" : "停用"}</strong>
            <em>命令面板增强</em>
          </article>
        </section>

        <section className="surface-panel trips-surface">
          <div className="section-head">
            <div>
              <p className="eyebrow">Tip Notes</p>
              <h2>资源提示笔记</h2>
            </div>

          </div>

          <div className="trips-result-grid">
            {tripSearchResults.map((result) => {
              const item = itemById.get(result.itemId);
              return (
                <article key={result.trip.id} className="trip-result-card">
                  <div className="trip-result-head">
                    <span className={`trip-chip ${result.trip.category}`}>{tripCategoryLabels[result.trip.category]}</span>
                    {result.trip.status && <span className={`trip-status ${result.trip.status}`}>{tripStatusLabels[result.trip.status] ?? result.trip.status}</span>}
                  </div>
                  <h3>{result.trip.title}</h3>
                  <p>{result.trip.content.replace(/[#*_`|>-]/g, " ").replace(/\s+/g, " ").trim().slice(0, 160) || "暂无内容"}</p>
                  <div className="trip-result-meta">
                    <span>
                      <Icon name={result.itemIcon} size={15} />
                      {result.itemTitle}
                    </span>
                    <button
                      type="button"
                      className="secondary-action compact-action"
                      onClick={() => {
                        if (item) {
                          setTripPanelItem(item);
                          setTripPanelHighlightId(result.trip.id);
                        }
                      }}
                    >
                      查看
                    </button>
                  </div>
                </article>
              );
            })}
            {tripSearchResults.length === 0 && (
              <div className="empty-state trips-empty-state">
                <Lightbulb size={28} />
                <strong>还没有匹配的 Tips</strong>
                <span>从资源卡片上的灯泡按钮开始记录。</span>
              </div>
            )}
          </div>
        </section>
      </section>
    );
  };

  const renderPlugins = () => (
    <section className="settings-page-grid plugins-settings">
      <div className="setting-card wide-card">
        <div className="section-head">
          <div>
            <p className="eyebrow">Plugins</p>
            <h2>插件管理</h2>
          </div>
          <button className="secondary-action" onClick={toggleSafeMode} disabled={busy}>
            <ShieldAlert size={17} />
            {settings?.safeMode ? "关闭安全模式" : "开启安全模式"}
          </button>
        </div>
        <div className="data-table plugin-table">
          {plugins.map((plugin) => (
            <article key={plugin.id} className={`data-row plugin-card ${!plugin.enabled ? "is-disabled" : ""}`}>
              <div className="data-main">
                <strong>{plugin.name}</strong>
                <span>{plugin.description}</span>
              </div>
              <div className="permission-row">
                {plugin.permissions.slice(0, 3).map((permission) => (
                  <em key={permission.id} className={`risk-${permission.risk}`}>{permission.label}</em>
                ))}
              </div>
              <small>{plugin.builtin ? "核心插件" : "本地插件"} · v{plugin.version}</small>
              <div className="plugin-actions">
                <button className="secondary-action compact-action" onClick={() => setSelectedPlugin(plugin)}>
                  详情
                </button>
                <button className={`switch-button ${plugin.enabled ? "on" : ""}`} onClick={() => togglePlugin(plugin)} disabled={busy}>
                  <Power size={16} />
                  {plugin.enabled ? "停用" : "启用"}
                </button>
              </div>
            </article>
          ))}
        </div>
      </div>
      <div className="setting-card info-card">
        <p className="eyebrow">Behavior</p>
        <h2>即时生效</h2>
        <p>停用网址插件后，相关分组和资源会从界面隐藏，数据仍保留在本地数据库中。</p>
        <button
          type="button"
          className="wide-command"
          onClick={() => {
            setActiveGroup("web");
            setActiveView("dashboard");
            setLocalAuxPanel(null);
          }}
        >
          <Globe size={17} />
          <span>检查网址分组</span>
        </button>
      </div>
    </section>
  );

  const renderThemes = () => {
    const standard = themes.filter(theme => isStandardTheme(theme.id));

    const isBasicLight = (themeId: string) => {
      return ["atelier-zero", "atelier-charcoal", "atelier-mint", "atelier-sky", "atelier-pink", "atelier-grey", "atelier-lavender"].includes(themeId);
    };

    const isBasicDark = (themeId: string) => {
      return ["atelier-rust", "atelier-coal", "atelier-abyss", "atelier-amber"].includes(themeId);
    };

    const premiumThemes = themes.filter(t => !isStandardTheme(t.id) && !t.id.startsWith("atelier-") && t.builtin);
    const basicLightThemes = themes.filter((t) => isBasicLight(t.id));
    const basicDarkThemes = themes.filter((t) => isBasicDark(t.id));
    const otherThemes = themes.filter(t => !standard.includes(t) && !basicLightThemes.includes(t) && !basicDarkThemes.includes(t) && !premiumThemes.includes(t));

    const renderThemeCard = (theme: ThemeManifest) => {
      const selected = theme.id === activeTheme?.id;
      const palette = (t: ThemeManifest) => (
        <span className="theme-sample" aria-hidden="true" style={{
          background: t.tokens["--bg"],
          "--sample-rail": t.tokens["--rail"] ?? t.tokens["--surface-strong"],
          "--sample-panel": t.tokens["--surface"], "--sample-text": t.tokens["--text"],
          "--sample-accent": t.tokens["--accent"] ?? t.tokens["--teal"]
        } as CSSProperties}><i/><i/><i/></span>
      );
      return <button key={theme.id} type="button" aria-pressed={selected} disabled={busy}
        className={`theme-card${selected ? " selected" : ""}`} onClick={() => changeTheme(theme.id)}>
        <span className="theme-samples">
          {theme.id === "orbit-system" ? standard.filter(t => t.id !== theme.id).map(t => <span key={t.id}>{palette(t)}</span>) : palette(theme)}
        </span>
        <strong>{theme.name}{selected && <Check size={15} aria-label="当前主题"/>}</strong>
        <small>{theme.description}</small>
      </button>;
    };

    return (
      <section className="settings-page-grid theme-settings">
        <div className="setting-card wide-card">
          <div className="section-head">
            <div>
              <p className="eyebrow">Theme</p>
              <h2>{activeTheme?.name ?? "未选择主题"}</h2>
            </div>
          </div>
          <div className="theme-group-container">
            <h3 className="theme-group-title">基础外观</h3>
            <div className="theme-grid">{standard.map(renderThemeCard)}</div>
            <h3 className="theme-group-title">高级主题</h3>
            <div className="theme-grid">{premiumThemes.map(renderThemeCard)}</div>
            {galaxyActive && <div className="galaxy-detail">
              <label>星河图层
                <select value={galaxyLevel} onChange={e => selectLevel(e.target.value as GalaxyLevel)}>
                  {(Object.keys(galaxyLevels) as GalaxyLevel[]).map(level =>
                    <option key={level} value={level}>{galaxyLevels[level]}</option>)}
                </select>
              </label>
              <p>{settings?.safeMode ? "安全模式下仅使用配色。" : galaxyFailed ? "图像模块未加载，已保留配色。"
                : galaxyLevel === "full" ? "加载星云、星点、轨道与纹理，可能占用更多内存和显存。"
                : galaxyLevel === "still" ? "只显示一张静态背景图。" : "保留星河的深空底色和金色高光，关闭背景图片。"}</p>
            </div>}
            <h3 className="theme-group-title">Atelier · 亮色</h3>
            <div className="theme-grid">{basicLightThemes.map(renderThemeCard)}</div>
            <h3 className="theme-group-title">Atelier · 暗色</h3>
            <div className="theme-grid">{basicDarkThemes.map(renderThemeCard)}</div>
            {!!otherThemes.length && <>
              <h3 className="theme-group-title">本地主题包</h3>
              <div className="theme-grid">{otherThemes.map(renderThemeCard)}</div>
            </>}
          </div>
        </div>
        <div className="setting-card info-card">
          <p className="eyebrow">Directory</p>
          <h2>主题包目录</h2>
          <p>{settings?.dataDir ? `${settings.dataDir}\\themes` : "加载中"}</p>
          <button className="wide-command" onClick={openDataDir}>
            <FolderOpen size={17} />
            <span>打开数据目录</span>
          </button>
        </div>
      </section>
    );
  };

  const renderDev = () => (
    <section className="settings-page-grid dev-settings">
      <div className="setting-card">
        <p className="eyebrow">Development</p>
        <h2>插件开发工具</h2>
        <p>创建标准插件包结构，接入命令注册、搜索提供者、桌面通知等核心能力。</p>
        <button className="wide-command" onClick={createTemplate} disabled={busy}>
          <FileCode2 size={17} />
          <span>创建插件模板</span>
        </button>
        <button className="wide-command" onClick={openDataDir}>
          <FolderOpen size={17} />
          <span>打开插件目录</span>
        </button>
      </div>
      <div className="setting-card">
        <p className="eyebrow">Theme Dev</p>
        <h2>可分享主题包</h2>
        <p>主题包通过 theme.json 声明 CSS tokens，支持附加 theme.css 扩展高级视觉样式。</p>
        <button className="wide-command" onClick={() => copyToast(JSON.stringify(activeTheme, null, 2))}>
          <Copy size={17} />
          <span>复制当前主题</span>
        </button>
      </div>
      <div className="setting-card wide-card">
        <p className="eyebrow">Local First</p>
        <h2>数据路径</h2>
        <div className="path-list">
          <code>{settings?.dataDir ?? "loading"}\\orbit.db</code>
          <code>{settings?.dataDir ?? "loading"}\\plugins</code>
          <code>{settings?.dataDir ?? "loading"}\\themes</code>
          <code>{settings?.dataDir ?? "loading"}\\backups</code>
        </div>
      </div>
    </section>
  );

  const renderObsidianPage = () => {
    const today = todayKey();
    const totalIndexedTasks = obsidianVaults.reduce((sum, vault) => sum + vault.taskCount, 0);
    const totalIndexedFiles = obsidianVaults.reduce((sum, vault) => sum + vault.fileCount, 0);
    const dueToday = obsidianCounts.today;
    const activeVault = obsidianVaults.find((vault) => vault.id === activeObsidianVault);

    return (
      <section className="page-layout obsidian-page">
        <section className="kpi-grid obsidian-kpis" aria-label="Obsidian overview">
          <article className="kpi-card">
            <span>未完成待办</span>
            <strong>{obsidianCounts.open}</strong>
            <em>当前搜索范围</em>
          </article>
          <article className="kpi-card">
            <span>今日到期</span>
            <strong>{dueToday}</strong>
            <em>{today}</em>
          </article>
          <article className="kpi-card">
            <span>已配置 Vault</span>
            <strong>{obsidianVaults.length}</strong>
            <em>{activeVault?.name ?? "全部仓库"}</em>
          </article>
          <article className="kpi-card">
            <span>索引规模</span>
            <strong>{totalIndexedFiles}</strong>
            <em>{totalIndexedTasks} 条 checkbox</em>
          </article>
        </section>

        <section className="group-tabs obsidian-vault-tabs" aria-label="Obsidian vault tabs">
          <button type="button" className={activeObsidianVault === "all" ? "selected" : ""} onClick={() => setActiveObsidianVault("all")}>
            <CircleDot size={16} />
            <span>全部</span>
            <em>{totalIndexedFiles}</em>
          </button>
          {obsidianVaults.map((vault) => (
            <button key={vault.id} type="button" className={activeObsidianVault === vault.id ? "selected" : ""} onClick={() => setActiveObsidianVault(vault.id)}>
              <NotebookText size={16} />
              <span>{vault.name}</span>
              <em>{vault.fileCount}</em>
            </button>
          ))}
          {obsidianVaults.length === 0 && (
            <button type="button" onClick={addObsidianVaultFromPicker} disabled={busy}>
              <FolderOpen size={16} />
              <span>添加 Vault</span>
            </button>
          )}
        </section>

        <section className="surface-panel obsidian-surface">
          <div className="section-head">
            <div>
              <p className="eyebrow">Obsidian Local Index</p>
              <h2>{obsidianNotes.length} 篇笔记</h2>
            </div>
            <div className="section-actions obsidian-toolbar">
              <span>{obsidianVaults.length} 个 vault · {totalIndexedTasks} 条 checkbox</span>
              <button type="button" className="secondary-action compact-action" onClick={addObsidianVaultFromPicker} disabled={busy}>
                <FolderOpen size={16} />
                添加 Vault
              </button>
              <button type="button" className="secondary-action compact-action" onClick={rescanAllObsidianVaults} disabled={busy || obsidianVaults.length === 0}>
                <RefreshCcw size={16} className={obsidianScanningId ? "spin-icon" : ""} />
                重新扫描
              </button>
            </div>
          </div>



          <div className="resource-list obsidian-note-list">
            {obsidianNotes.map((note) => {
              const linkedItem = itemByTarget.get(note.filePath);
              const isFavorite = linkedItem?.favorite ?? note.favorite;
              return (
                <article key={note.id} className={`resource-row obsidian-note-row ${linkedItem ? "is-resource" : ""}`}>
                  <button type="button" className="resource-launch" onClick={() => void openObsidianNoteResource(note)} disabled={busy}>
                    <span className="resource-icon obsidian-note-icon" style={{ "--accent": linkedItem?.accent ?? "#8b7cf6", "--asset-icon-base": "none" } as CSSProperties}>
                      <NotebookText size={25} />
                    </span>
                    <span className="resource-copy">
                      <strong>{note.title}</strong>
                      <small>{note.relativePath}</small>
                      <span className="resource-group-tags" aria-label="note tags">
                        <em>{note.vaultName}</em>
                        {note.tags.slice(0, 2).map((tag) => (
                          <em key={tag}>{tag}</em>
                        ))}
                        {linkedItem && <em>资源中心</em>}
                      </span>
                    </span>
                    <span className="resource-meta-column">
                      <em>{note.taskCount} 条待办</em>
                      <small>{formatIndexTime(note.modifiedAt)}</small>
                    </span>
                  </button>
                  <div className="tile-actions obsidian-note-actions">
                    <MotionTooltipButton className="trip-action" tooltip="添加到待办" onClick={() => void openTodoPanelForNote(note)} disabled={busy || note.taskCount === 0}>
                      <CheckCircle2 size={15} />
                    </MotionTooltipButton>
                    <MotionTooltipButton className={`favorite-action ${isFavorite ? "is-favorite" : ""}`} tooltip={isFavorite ? "取消星标" : "添加星标"} onClick={() => void toggleObsidianNoteFavoriteAction(note)} disabled={busy}>
                      {isFavorite && artwork ? <img src={artwork.localGalaxyAssets.icons.favoriteStar20.src} alt="" decoding="async" /> : <Star size={15} fill={isFavorite ? "currentColor" : "none"} />}
                    </MotionTooltipButton>
                    <MotionTooltipButton className="edit-action" tooltip={linkedItem ? "编辑资源" : "打开笔记"} onClick={() => editObsidianNoteResource(note)} disabled={busy}>
                      <Pencil size={15} />
                    </MotionTooltipButton>
                    {linkedItem ? (
                      <MotionTooltipButton className="delete-action" tooltip="从资源中心移除" onClick={() => removeItem(linkedItem)} disabled={busy}>
                        <Trash2 size={15} />
                      </MotionTooltipButton>
                    ) : (
                      <MotionTooltipButton className="edit-action" tooltip="添加到资源中心" onClick={() => void addObsidianNoteToResources(note)} disabled={busy}>
                        <PlusCircle size={15} />
                      </MotionTooltipButton>
                    )}
                  </div>
                </article>
              );
            })}
            {obsidianNotes.length === 0 && (
              <div className="empty-state obsidian-empty-state">
                <NotebookText size={28} />
                <strong>{obsidianVaults.length ? "没有匹配的笔记" : "还没有配置 Obsidian Vault"}</strong>
                <span>{obsidianVaults.length ? "调整搜索或重新扫描 vault。" : "添加 vault 后，OrbitStart 会建立只读本地索引。"}</span>
                <button type="button" className="secondary-action compact-action" onClick={obsidianVaults.length ? rescanAllObsidianVaults : addObsidianVaultFromPicker} disabled={busy}>
                  {obsidianVaults.length ? "重新扫描" : "添加 Vault"}
                </button>
              </div>
            )}
          </div>
        </section>
      </section>
    );
  };

  const renderLogs = () => (
    <section className="settings-page-grid logs-settings">
      <div className="setting-card wide-card logs-panel">
        <div className="section-head">
          <div>
            <p className="eyebrow">Logs</p>
            <h2>{loadingLogs ? "正在加载日志…" : `${logs.length} 条最近事件`}</h2>
          </div>
          <button type="button" className="secondary-action" disabled={loadingLogs} onClick={() => setLogRevision(v => v + 1)}>刷新日志</button>
        </div>
        <div className="log-list">
          {logs.map((log) => (
            <article key={log.id} className={`log-row ${log.level}`}>
              <strong>{log.pluginId}</strong>
              <span>{log.message}</span>
              <em>{lastLaunchedText({ lastLaunchedAt: log.createdAt } as OrbitItem)}</em>
            </article>
          ))}
          {logError && <p role="alert">日志读取失败 · {logError}</p>}
          {!loadingLogs && !logError && logs.length === 0 && <p className="empty-copy">暂无插件日志。</p>}
        </div>
      </div>
    </section>
  );

  const renderGeneralSettings = () => (
    <section className="settings-page-grid general-settings">
      <div className="setting-card">
        <p className="eyebrow">General</p>
        <h2>通用配置</h2>
        <p>控制界面密度、全局热键与插件安全策略。</p>
        <div className="setting-list">
          <label>
            唤出全局热键
            <div className="hotkey-input-container">
              <input
                ref={hotkeyInputRef}
                value={isRecordingHotkey ? (recordedKeys.join("+") || "请按下快捷键...") : (settings?.globalHotkey ?? "Ctrl+Alt+Space")}
                readOnly
                onKeyDown={handleHotkeyKeyDown}
                className={isRecordingHotkey ? "recording" : ""}
                placeholder="请按下快捷键..."
                style={{ cursor: isRecordingHotkey ? "pointer" : "default" }}
              />
              {isRecordingHotkey ? (
                <>
                  <button type="button" className="action-btn confirm-btn" onClick={saveHotkey} disabled={busy}>
                    确定
                  </button>
                  <button type="button" className="action-btn cancel-btn" onClick={() => { setIsRecordingHotkey(false); setRecordedKeys([]); }} disabled={busy}>
                    取消
                  </button>
                </>
              ) : (
                <button type="button" className="action-btn" onClick={() => { setIsRecordingHotkey(true); setRecordedKeys([]); setTimeout(() => hotkeyInputRef.current?.focus(), 50); }}>
                  自定义
                </button>
              )}
            </div>
          </label>
          <label>
            最小化快捷键（置顶获焦时生效）
            <div className="hotkey-input-container">
              <input
                ref={minimizeHotkeyInputRef}
                value={isRecordingMinimizeHotkey ? (recordedMinimizeKeys.join("+") || "请按下快捷键...") : (settings?.globalMinimizeHotkey ?? "Escape")}
                readOnly
                onKeyDown={handleMinimizeHotkeyKeyDown}
                className={isRecordingMinimizeHotkey ? "recording" : ""}
                placeholder="请按下快捷键..."
                style={{ cursor: isRecordingMinimizeHotkey ? "pointer" : "default" }}
              />
              {isRecordingMinimizeHotkey ? (
                <>
                  <button type="button" className="action-btn confirm-btn" onClick={saveMinimizeHotkey} disabled={busy}>
                    确定
                  </button>
                  <button type="button" className="action-btn cancel-btn" onClick={() => { setIsRecordingMinimizeHotkey(false); setRecordedMinimizeKeys([]); }} disabled={busy}>
                    取消
                  </button>
                </>
              ) : (
                <>
                  <button type="button" className="action-btn" onClick={() => { setIsRecordingMinimizeHotkey(true); setRecordedMinimizeKeys([]); setTimeout(() => minimizeHotkeyInputRef.current?.focus(), 50); }}>
                    自定义
                  </button>
                  {(settings?.globalMinimizeHotkey ?? "Escape") !== "" && (
                    <button type="button" className="action-btn cancel-btn" onClick={clearMinimizeHotkey} disabled={busy}>
                      禁用
                    </button>
                  )}
                </>
              )}
            </div>
          </label>
          <label>
            热键功能选择
            <select value={settings?.hotkeyBehavior === "open_only" ? "open_only" : "command_bar"} onChange={(event) => changeHotkeyBehavior(event.target.value as "command_bar" | "open_only")}>
              <option value="command_bar">当前版本的 OrbitStart Command Bar</option>
              <option value="open_only">先前版本单纯打开 OrbitStart</option>
            </select>
          </label>
          <label>
            关闭按钮
            <select value={settings?.closeBehavior === "exit" ? "exit" : "tray"} onChange={(event) => changeCloseBehavior(event.target.value as "tray" | "exit")}>
              <option value="tray">隐藏到托盘</option>
              <option value="exit">直接退出</option>
            </select>
          </label>
          <label>
            动画效果
            <select
              value={settings?.motionMode ?? bootstrapMotionMode}
              onChange={(event) => void changeMotionMode(event.target.value as MotionMode)}
              disabled={busy}
              data-testid="motion-mode-select"
            >
              <option value="full">完整：包含品牌背景与连续效果</option>
              <option value="standard">标准：推荐的桌面交互效果</option>
              <option value="minimal">精简：仅保留必要反馈</option>
              <option value="off">关闭：停用非必要动画</option>
            </select>
            <small className="setting-help">
              系统开启“减少动态效果”时，OrbitStart 会自动限制为精简级。
            </small>
          </label>
          <label className="setting-inline">
            <input type="checkbox" checked={Boolean(settings?.safeMode)} onChange={toggleSafeMode} />
            安全模式
          </label>
          {isTauriRuntime() && (
            <label className="setting-inline">
              <input type="checkbox" checked={autostartState} onChange={toggleAutostart} />
              开机自启动
            </label>
          )}
        </div>
      </div>
      <div className="setting-card">
        <p className="eyebrow">Launcher</p>
        <h2>主页行为</h2>
        <p>配置首页资源管理方式与本地程序扫描入口。</p>
        <div className="setting-list action-stack">
          <label className="setting-inline">
            <input type="checkbox" disabled={busy} checked={batchMode} onChange={(event) => (event.target.checked ? enterBatchMode() : exitBatchMode())} />
            批量操作模式
          </label>
          <label className="setting-inline">
            <input type="checkbox" checked={Boolean(settings?.autoPinnedMode)} onChange={toggleAutoPinnedMode} />
            自动置顶模式
          </label>
          <label>
            资源卡片显示模式
            <select value={settings?.displayMode === "detailed" ? "detailed" : "simple"} onChange={(event) => changeDisplayMode(event.target.value as "simple" | "detailed")}>
              <option value="simple">简约模式</option>
              <option value="detailed">详细模式</option>
            </select>
          </label>
          <button className="wide-command" onClick={addCustomGroup}>
            <PlusCircle size={17} />
            <span>新建自定义分组</span>
          </button>
          <button className="wide-command" onClick={() => runNativeItemScan("shortcuts")}>
            <ScanSearch size={17} />
            <span>重新扫描本地图标</span>
          </button>
        </div>
      </div>
    </section>
  );

  const renderWorkbenchSettings = () => (
    <section className="settings-page-grid workbench-settings">
      <div className="setting-card wide-card">
        <p className="eyebrow">Workbench</p>
        <h2>工作台显示</h2>
        <p>控制首页右侧工作台是否显示，以及工作台内保留哪些内容块。</p>
        <div className="setting-list">
          <label className="setting-inline">
            <input
              type="checkbox"
              checked={workbenchVisible}
              onChange={(event) => void persistWorkbenchSetting("workbench_visible", event.target.checked)}
            />
            显示工作台
          </label>
          <label className="setting-inline">
            <input
              type="checkbox"
              checked={workbenchShowStatus}
              onChange={(event) => void persistWorkbenchSetting("workbench_show_status", event.target.checked)}
              disabled={!workbenchVisible}
            />
            显示系统状态
          </label>
          <label className="setting-inline">
            <input
              type="checkbox"
              checked={workbenchShowWorkspaces}
              onChange={(event) => void persistWorkbenchSetting("workbench_show_workspaces", event.target.checked)}
              disabled={!workbenchVisible}
            />
            显示快捷工作区
          </label>
          <label className="setting-inline">
            <input
              type="checkbox"
              checked={workbenchShowActions}
              onChange={(event) => void persistWorkbenchSetting("workbench_show_actions", event.target.checked)}
              disabled={!workbenchVisible}
            />
            显示常用操作
          </label>
          <label className="setting-inline">
            <input
              type="checkbox"
              checked={workbenchShowToast}
              onChange={(event) => void persistWorkbenchSetting("workbench_show_toast", event.target.checked)}
              disabled={!workbenchVisible}
            />
            显示状态提示
          </label>
          <label className="setting-inline">
            <input
              type="checkbox"
              checked={workbenchShowStatistics}
              onChange={(event) => void persistWorkbenchSetting("workbench_show_statistics", event.target.checked)}
              disabled={!workbenchVisible}
            />
            显示信息统计
          </label>
        </div>
      </div>

      <div className="setting-card">
        <p className="eyebrow">Layout</p>
        <h2>开关位置</h2>
        <p>工作台展开/收起按钮固定在根标签栏右侧，标签较多时仅标签区域横向滚动，按钮不会被遮挡。</p>
      </div>
    </section>
  );

  const renderBubbleSettings = () => {
    const bubbleOpacityValue = bubbleOpacityDraft ?? settings?.bubbleOpacity ?? 1.0;

    const patchBubbleSetting = (key: string, value: string) => {
      const camelKey = key.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase()) as keyof AppSettings;
      const parsedValue = value === "true" ? true : value === "false" ? false : Number.isNaN(Number(value)) ? value : Number(value);
      setSettings((prev) => prev ? ({ ...prev, [camelKey]: parsedValue } as AppSettings) : prev);
    };

    const persistBubbleSetting = async (key: string, value: string) => {
      const previousSettings = settings;
      patchBubbleSetting(key, value);
      try {
        const nextSettings = await setBubbleSetting(key, value);
        setSettings(nextSettings);
        return nextSettings;
      } catch (error) {
        setSettings(previousSettings);
        setToast(`悬浮球设置保存失败：${String(error)}`);
        return null;
      }
    };

    const commitBubbleOpacity = async (value: number | null = bubbleOpacityDraft) => {
      if (value === null || !Number.isFinite(value)) return;
      const next = Math.max(0.1, Math.min(1, value));
      setBubbleOpacityDraft(null);
      await persistBubbleSetting("bubble_opacity", String(next));
    };

    return (
      <section className="settings-page-grid bubble-settings">
        <div className="setting-card wide-card">
          <p className="eyebrow">Desktop Experience</p>
          <h2>悬浮启动球</h2>
          <p>控制启动球的启用状态、缩放尺寸、吸附与不透明度。</p>
          <div className="setting-list">
            <label className="setting-inline">
              <input
                type="checkbox"
                checked={Boolean(settings?.bubbleEnabled)}
                onChange={async (event) => {
                  const checked = event.currentTarget.checked;
                  const snapshot = await persistBubbleSetting("bubble_enabled", checked ? "true" : "false");
                  if (!snapshot) return;
                  if (!checked) {
                    const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
                    const bubble = await WebviewWindow.getByLabel("floating-bubble").catch(() => null);
                    await bubble?.destroy().catch(() => undefined);
                  }
                }}
              />
              启用悬浮启动球
            </label>
            <label className="setting-inline">
              <input
                type="checkbox"
                checked={Boolean(settings?.bubbleShowWhenMainHidden)}
                onChange={(event) => void persistBubbleSetting("bubble_show_when_main_hidden", event.currentTarget.checked ? "true" : "false")}
              />
              主窗口隐藏时显示悬浮球
            </label>
            <label className="setting-inline">
              <input
                type="checkbox"
                checked={Boolean(settings?.bubbleAlwaysOnTop)}
                onChange={(event) => void persistBubbleSetting("bubble_always_on_top", event.currentTarget.checked ? "true" : "false")}
              />
              悬浮球始终置顶
            </label>
            <label>
              悬浮球大小
              <select
                value={settings?.bubbleSize ?? 64}
                onChange={(event) => void persistBubbleSetting("bubble_size", event.currentTarget.value)}
              >
                <option value="56">小 (56px)</option>
                <option value="64">中 (64px)</option>
                <option value="72">大 (72px)</option>
              </select>
            </label>
            <label className="setting-inline">
              <input
                type="checkbox"
                checked={Boolean(settings?.bubbleSnapToEdge)}
                onChange={(event) => void persistBubbleSetting("bubble_snap_to_edge", event.currentTarget.checked ? "true" : "false")}
              />
              靠边吸附
            </label>
            <label className="setting-inline">
              <input
                type="checkbox"
                checked={Boolean(settings?.bubbleExpandOnHover)}
                onChange={(event) => void persistBubbleSetting("bubble_expand_on_hover", event.currentTarget.checked ? "true" : "false")}
              />
              鼠标悬浮展开快捷小球
            </label>
            <label className="setting-inline">
              <input
                type="checkbox"
                checked={Boolean(settings?.bubbleAvoidFullscreen)}
                onChange={(event) => void persistBubbleSetting("bubble_avoid_fullscreen", event.currentTarget.checked ? "true" : "false")}
              />
              自动规避全屏应用
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", width: "100%" }}>
                <span>不透明度</span>
                <span>{Math.round(bubbleOpacityValue * 100)}%</span>
              </div>
              <input
                type="range"
                min="0.1"
                max="1.0"
                step="0.05"
                value={bubbleOpacityValue}
                onChange={(event) => {
                  const next = Number(event.currentTarget.value);
                  if (!Number.isFinite(next)) return;
                  setBubbleOpacityDraft(next);
                  patchBubbleSetting("bubble_opacity", String(next));
                  void emit("orbit://bubble-opacity-preview", next).catch(() => undefined);
                }}
                onPointerUp={(event) => void commitBubbleOpacity(Number(event.currentTarget.value))}
                onPointerCancel={(event) => void commitBubbleOpacity(Number(event.currentTarget.value))}
                onKeyUp={(event) => {
                  if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) {
                    void commitBubbleOpacity(Number(event.currentTarget.value));
                  }
                }}
                onBlur={(event) => void commitBubbleOpacity(Number(event.currentTarget.value))}
              />
            </label>
            <button
              type="button"
              className="wide-command"
              onClick={async () => {
                localStorage.removeItem("orbitstart_bubble_position");
                localStorage.removeItem("orbitstart_bubble_align");

                const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
                const { PhysicalPosition } = await import("@tauri-apps/api/dpi");
                const { currentMonitor } = await import("@tauri-apps/api/window");
                try {
                  const bubble = (await WebviewWindow.getByLabel("floating-bubble")) as any;
                  if (bubble) {
                    const monitor = await currentMonitor();
                    if (monitor) {
                      const scaleFactor = monitor.scaleFactor;
                      const monitorX = monitor.position.x;
                      const monitorWidth = monitor.size.width;
                      const monitorY = monitor.position.y;
                      const monitorHeight = monitor.size.height;

                      const configuredSize = settings?.bubbleSize ?? 64;
                      const outerSize = await bubble.outerSize().catch(() => null);
                      const bubbleWidth = outerSize?.width ?? Math.round(configuredSize * scaleFactor);
                      const bubbleHeight = outerSize?.height ?? Math.round(configuredSize * scaleFactor);
                      const visualDiameter = Math.round(configuredSize * scaleFactor);
                      const horizontalInset = Math.max(0, (bubbleWidth - visualDiameter) / 2);
                      const margin = Math.round(4 * scaleFactor);
                      const minX = monitorX + margin - horizontalInset;
                      const maxX = monitorX + monitorWidth - visualDiameter - margin - horizontalInset;
                      const minY = monitorY + margin;
                      const maxY = monitorY + monitorHeight - bubbleHeight - margin;
                      const rawX = monitorX + monitorWidth - bubbleWidth - margin;
                      const rawY = monitorY + monitorHeight * 0.7 - bubbleHeight / 2;
                      const defaultX = Math.min(maxX, Math.max(minX, rawX));
                      const defaultY = Math.min(maxY, Math.max(minY, rawY));
                      await bubble.setPosition(new PhysicalPosition(Math.round(defaultX), Math.round(defaultY)));
                      await bubble.emit("orbit://bubble-reset-position", { x: defaultX, y: defaultY });
                    }
                  }
                } catch (err) {
                  // Ignore reset failures; the next bubble open will compute a safe default.
                }
                setToast("已重置悬浮球位置");
              }}
            >
              <span>重置悬浮球位置</span>
            </button>
          </div>
        </div>
      </section>
    );
  };

  const renderDataSettings = () => (
    <section className="settings-page-grid data-settings">
      <div className="setting-card wide-card">
        <p className="eyebrow">Data</p>
        <h2>数据目录</h2>
        <p>OrbitStart 的数据库、插件、主题与备份文件都存储在本地。</p>
        <div className="path-list">
          <code>{settings?.dataDir ?? "loading"}\\orbit.db</code>
          <code>{settings?.dataDir ?? "loading"}\\plugins</code>
          <code>{settings?.dataDir ?? "loading"}\\themes</code>
          <code>{settings?.dataDir ?? "loading"}\\backups</code>
        </div>
        <button className="wide-command" onClick={openDataDir}>
          <FolderOpen size={17} />
          <span>打开数据目录</span>
        </button>
      </div>
      <div className="setting-card">
        <p className="eyebrow">Backup</p>
        <h2>导入导出</h2>
        <p>导出或恢复资源和本地任务。工作区定义、桌面布局与壁纸需另行保留。</p>
        <button className="wide-command" onClick={runExport}>
          <Download size={17} />
          <span>导出 JSON</span>
        </button>
        <button className="wide-command" onClick={() => setBackupOpen(true)}>
          <Upload size={17} />
          <span>导入 JSON</span>
        </button>
      </div>
      <div className="setting-card">
        <p className="eyebrow">Portable path</p>
        <h2>失效资源修复</h2>
        <p>先检查路径，再按前缀生成逐项预览；确认保存会先创建 catalog 备份，不会修改目标磁盘文件。</p>
        <button className="wide-command" onClick={async () => {
          if (!isAuxWindow) { setResourcePathRepairOpen(true); return; }
          setBusy(true);
          try {
            const snapshot = await loadSnapshot("main");
            setItems(snapshot.items);
            setGroups(snapshot.groups);
            setResourcePathRepairOpen(true);
          } catch (error) { setToast(`读取资源失败 · ${String(error)}`); }
          finally { setBusy(false); }
        }} disabled={busy}>
          <ScanSearch size={17} />
          <span>检查并预览路径修复</span>
        </button>
      </div>
      <div className="setting-card">
        <p className="eyebrow">Reset</p>
        <h2>恢复初始化</h2>
        <p>清空所有本地数据，包括所有的资源、分组和配置，恢复到初始安装状态。</p>
        <button className="wide-command danger-btn" onClick={handleResetSoftware}>
          <RefreshCcw size={17} />
          <span>恢复初始化</span>
        </button>
      </div>
    </section>
  );

  const renderAbout = () => (
    <section className="settings-page-grid about-settings">
      <div className="setting-card wide-card about-card">
        <p className="eyebrow">About</p>
        <h2>{productLabel}</h2>
        <p>原创 Windows 启动工作台，面向本地应用、文件、网址、脚本和插件入口的统一管理。</p>
        <div className="about-stats">
          <span><strong>{isAuxWindow ? auxItemCount : items.length}</strong>资源</span>
          <span><strong>{enabledPlugins}</strong>启用插件</span>
          <span><strong>{themes.length}</strong>主题</span>
          <span><strong>{APP_VERSION}</strong>版本</span>
        </div>
        <div className="about-update-action">
          <button
            type="button"
            className="wide-command"
            data-testid="check-updates-button"
            disabled={previewBuild || isCheckingForUpdate}
            onClick={() => void checkForUpdates(true)}
          >
            <RefreshCcw size={17} aria-hidden="true" />
            <span>{previewBuild ? "体验版不接收正式版更新" : isCheckingForUpdate ? "正在检查更新…" : "检查更新"}</span>
          </button>
          <p className="about-update-status" data-testid="update-check-status" aria-live="polite">
            {updateCheckMessage}
          </p>
        </div>
      </div>
      <div className="setting-card">
        <p className="eyebrow">Desktop Shell</p>
        <h2>桌面外壳</h2>
        <p>自定义标题栏、右键菜单、系统托盘、全局快捷键和外部打开逻辑都由 OrbitStart 接管。</p>
      </div>
      <div className="setting-card">
        <p className="eyebrow">Local Data</p>
        <h2>本地优先</h2>
        <p>{settings?.dataDir ?? "正在加载数据目录"}</p>
      </div>
      <div className="setting-card">
        <p className="eyebrow">Open Source</p>
        <h2>开源项目</h2>
        <p>访问 GitHub 仓库以获取更新或参与贡献。</p>
        <a
          href="https://github.com/xuxinxi14/OrbitStart"
          target="_blank"
          rel="noreferrer"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "var(--space-2)",
            color: "var(--accent)",
            textDecoration: "none",
            fontSize: "var(--font-size-sm)",
            fontWeight: "600",
            marginTop: "var(--space-2)"
          }}
          onClick={(e) => {
            if (isTauriRuntime()) {
              e.preventDefault();
              void launchTarget("https://github.com/xuxinxi14/OrbitStart");
            }
          }}
        >
          github.com/xuxinxi14/OrbitStart
        </a>
      </div>
    </section>
  );

  const renderObsidianSettings = () => (
    <section className="settings-page-grid obsidian-settings">
      <div className="setting-card wide-card">
        <div className="section-head">
          <div>
            <p className="eyebrow">Obsidian</p>
            <h2>Vault 索引</h2>
            <span>只读扫描本地 Markdown checkbox，不写回源文件。</span>
          </div>
          <div className="section-actions obsidian-toolbar">
            <button type="button" className="secondary-action compact-action" onClick={addObsidianVaultFromPicker} disabled={busy}>
              <FolderOpen size={16} />
              添加 Vault
            </button>
            <button type="button" className="secondary-action compact-action" onClick={rescanAllObsidianVaults} disabled={busy || obsidianVaults.length === 0}>
              <RefreshCcw size={16} className={obsidianScanningId ? "spin-icon" : ""} />
              重新扫描
            </button>
          </div>
        </div>
        <div className="obsidian-settings-list">
          {obsidianVaults.map((vault) => (
            <article key={vault.id} className="obsidian-settings-row">
              <div>
                <strong>{vault.name}</strong>
                <span>{vault.path}</span>
                <small>{vault.fileCount} 篇笔记 · {vault.taskCount} 条 checkbox · {formatIndexTime(vault.lastIndexedAt)}</small>
              </div>
              <div>
                <button
                  type="button"
                  className="secondary-action compact-action"
                  onClick={() => {
                    setActiveView("obsidian");
                    setLocalAuxPanel(null);
                  }}
                >
                  查看
                </button>
                <button
                  type="button"
                  className="secondary-action compact-action"
                  onClick={() => void scanObsidianVault(vault.id)
                    .then(() => refreshObsidian())
                    .catch((error) => {
                      console.error("Failed to scan Obsidian vault:", error);
                      setToast(`Vault 扫描失败：${String(error)}`);
                    })}
                  disabled={busy}
                >
                  扫描
                </button>
                <button type="button" className="secondary-action compact-action danger-soft" onClick={() => setObsidianVaultDeleteCandidate(vault)} disabled={busy}>
                  移除
                </button>
              </div>
            </article>
          ))}
          {obsidianVaults.length === 0 && <p className="empty-copy">尚未添加 vault。添加后可在 Obsidian 页面查看笔记与待办。</p>}
        </div>
      </div>
    </section>
  );

  const renderSettings = () => {
    const sections: Array<{ id: SettingsSection; title: string; icon: JSX.Element }> = [
      { id: "general", title: "基础设置", icon: <Settings size={18} /> },
      { id: "workbench", title: "工作台", icon: <PanelsTopLeft size={18} /> },
      { id: "plugins", title: "插件管理", icon: <Blocks size={18} /> },
      { id: "themes", title: "主题工作室", icon: <Palette size={18} /> },
      ...(obsidianFeatureEnabled ? [{ id: "obsidian" as const, title: "Obsidian", icon: <NotebookText size={18} /> }] : []),
      ...(isTauriRuntime() ? [{ id: "bubble" as const, title: "悬浮启动球", icon: <CircleDot size={18} /> }] : []),
      { id: "dev", title: "开发套件", icon: <Hammer size={18} /> },
      { id: "data", title: "数据备份", icon: <Database size={18} /> },
      { id: "about", title: "关于", icon: <Info size={18} /> }
    ];

    return (
      <section className="settings-shell">
        <aside className="settings-menu">
          {sections.map((section) => (
            <button key={section.id} className={settingsSection === section.id ? "active" : ""} onClick={() => setSettingsSection(section.id)}>
              {section.icon}
              <span>{section.title}</span>
            </button>
          ))}
        </aside>
        <div className="settings-content">
          {settingsSection === "general" && renderGeneralSettings()}
          {settingsSection === "workbench" && renderWorkbenchSettings()}
          {settingsSection === "plugins" && renderPlugins()}
          {settingsSection === "themes" && renderThemes()}
          {settingsSection === "obsidian" && obsidianFeatureEnabled && renderObsidianSettings()}
          {settingsSection === "bubble" && isTauriRuntime() && renderBubbleSettings()}
          {settingsSection === "dev" && renderDev()}
          {settingsSection === "data" && renderDataSettings()}
          {settingsSection === "about" && renderAbout()}
        </div>
      </section>
    );
  };

  const renderAppDialog = () => {
    if (!dialog) return null;
    const moveGroups = visibleGroups.filter((group) => group.id !== "all");

    if (dialog.type === "app-update") {
      const isInstalling = updatingState !== "idle";
      const progressLabel = updatingState === "applying"
        ? "正在安装更新…"
        : updateProgress === null || updateProgress === 0
          ? "正在准备下载更新…"
          : `正在下载更新：${updateProgress}%`;
      return (
        <section
          className="palette-backdrop centered-backdrop updater-backdrop"
          role="dialog"
          aria-modal="true"
          data-testid="updater-dialog"
          style={{ zIndex: 12000 }}
          onClick={(event) => {
            if (!isInstalling && event.target === event.currentTarget) setDialog(null);
          }}
        >
          <div className="modal-panel dialog-panel updater-dialog-panel">
            <div className="modal-head">
              <div>
                <p className="eyebrow">Software update</p>
                <h2>发现新版本 v{dialog.version}</h2>
              </div>
              <button type="button" className="icon-action" disabled={isInstalling} onClick={() => setDialog(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="dialog-body updater-dialog-body">
              <p className="updater-intro-text">确认后将下载更新并在安装完成后自动重新启动 OrbitStart。</p>
              {dialog.body && (
                <div className="update-release-notes" data-testid="updater-release-notes">
                  {dialog.body}
                </div>
              )}
              {updaterError && (
                <div className="update-error-banner" style={{ background: "rgba(239, 68, 68, 0.12)", border: "1px solid rgba(239, 68, 68, 0.3)", borderRadius: "8px", padding: "10px 14px", color: "#f87171", fontSize: "13px", display: "flex", flexDirection: "column", gap: "8px" }}>
                  <span>{updaterError}</span>
                  <button
                    type="button"
                    className="secondary-action compact-action"
                    style={{ alignSelf: "flex-start" }}
                    onClick={() => void launchTarget("https://github.com/xuxinxi14/OrbitStart/releases")}
                  >
                    前往 GitHub 手动下载
                  </button>
                </div>
              )}
              {isInstalling && (
                <div className="update-progress" data-testid="updater-progress" aria-live="polite">
                  <span>{progressLabel}</span>
                  {updatingState === "downloading" && updateProgress !== null && (
                    <progress value={updateProgress} max={100}>{updateProgress}%</progress>
                  )}
                </div>
              )}
            </div>
            <div className="modal-actions">
              <button type="button" className="secondary-action" disabled={isInstalling} onClick={() => setDialog(null)}>稍后再说</button>
              <button
                type="button"
                className="primary-action"
                data-testid="updater-install"
                disabled={isInstalling}
                onClick={() => void startAppUpdate(dialog.pendingUpdate)}
              >
                <Download size={17} />
                <span>{isInstalling ? progressLabel : "下载并重启"}</span>
              </button>
            </div>
          </div>
        </section>
      );
    }

    if (dialog.type === "plugin-permission") {
      return (
        <section
          className="palette-backdrop centered-backdrop plugin-permission-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="plugin-permission-title"
          aria-describedby="plugin-permission-description"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setDialog(null);
              setToast("已取消启用高风险插件");
            }
          }}
        >
          <div className="modal-panel dialog-panel plugin-permission-dialog">
            <div className="modal-head">
              <div className="plugin-permission-heading">
                <span className="plugin-permission-icon" aria-hidden="true">
                  <ShieldAlert size={20} />
                </span>
                <div>
                  <p className="eyebrow">Permission review</p>
                  <h2 id="plugin-permission-title">确认启用高风险插件</h2>
                </div>
              </div>
              <button
                type="button"
                className="icon-action"
                aria-label="取消启用"
                onClick={() => {
                  setDialog(null);
                  setToast("已取消启用高风险插件");
                }}
              >
                <X size={18} />
              </button>
            </div>
            <div className="dialog-body plugin-permission-body">
              <p id="plugin-permission-description" className="dialog-warning">
                启用“{dialog.plugin.name}”后，它将获得以下高风险能力。请仅在信任插件来源和用途时继续。
              </p>
              <div className="plugin-permission-list" aria-label="将授予的高风险能力">
                {dialog.permissions.map((permission, index) => (
                  <span key={`${permission}-${index}`}>
                    <ShieldCheck size={15} aria-hidden="true" />
                    {permission}
                  </span>
                ))}
              </div>
            </div>
            <div className="modal-actions">
              <button
                type="button"
                className="secondary-action"
                autoFocus
                onClick={() => {
                  setDialog(null);
                  setToast("已取消启用高风险插件");
                }}
              >
                取消
              </button>
              <button
                type="button"
                className="primary-action"
                onClick={() => void confirmPluginPermission(dialog.plugin)}
                disabled={busy}
              >
                <ShieldCheck size={17} />
                确认启用
              </button>
            </div>
          </div>
        </section>
      );
    }

    if (dialog.type === "group-hotkey") {
      const group = groups.find((g) => g.id === dialog.groupId);
      return (
        <section className="palette-backdrop centered-backdrop" role="dialog" aria-modal="true" onClick={(event) => { if (event.target === event.currentTarget) setDialog(null); }}>
          <div className="modal-panel dialog-panel">
            <div className="modal-head">
              <div>
                <p className="eyebrow">Hotkey Binder</p>
                <h2>录制分组快捷键</h2>
              </div>
              <button type="button" className="icon-action" onClick={() => setDialog(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="dialog-body">
              <p style={{ fontSize: "var(--font-size-sm)", color: "var(--soft)", marginBottom: "var(--space-4)" }}>
                请按下你想为分类 <strong>{group?.title}</strong> 绑定的全局快捷键（如 <code>Ctrl+Shift+1</code>）。录制完成后窗口将自动关闭。
              </p>
              <label>
                按键录制中...
                <input
                  autoFocus
                  readOnly
                  placeholder="按下按键组合进行录制..."
                  value={dialog.value || "请按下按键..."}
                  onKeyDown={handleGroupHotkeyKeyDown}
                  onKeyUp={handleGroupHotkeyKeyUp}
                  className="recording"
                  style={{ caretColor: "transparent", cursor: "pointer", textAlign: "center", fontSize: "16px", fontWeight: "bold" }}
                />
              </label>
              <p style={{ fontSize: "var(--font-size-xs)", color: "var(--soft)", marginTop: "var(--space-2)" }}>
                支持 Ctrl, Alt, Shift, Win + 任意单键。按 <code>Backspace</code> 清除当前绑定，按 <code>Escape</code> 退出。
              </p>
            </div>
            <div className="modal-actions">
              <button type="button" className="secondary-action" onClick={() => setDialog(null)}>取消</button>
            </div>
          </div>
        </section>
      );
    }

    if (dialog.type === "group") {
      return (
        <section className="palette-backdrop centered-backdrop" role="dialog" aria-modal="true" onClick={(event) => { if (event.target === event.currentTarget) setDialog(null); }}>
          <form
            className="modal-panel dialog-panel"
            onSubmit={(event) => {
              event.preventDefault();
              void confirmCustomGroup(dialog.value);
            }}
          >
            <div className="modal-head">
              <div>
                <p className="eyebrow">New group</p>
                <h2>新建自定义分组</h2>
              </div>
              <button type="button" className="icon-action" onClick={() => setDialog(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="dialog-body">
              <label>
                分组名称
                <input
                  autoFocus
                  value={dialog.value}
                  onChange={(event) =>
                    setDialog((current) => (current?.type === "group" ? { ...current, value: event.target.value } : current))
                  }
                  placeholder="例如：AI 工具"
                />
              </label>
            </div>
            <div className="modal-actions">
              <button type="button" className="secondary-action" onClick={() => setDialog(null)}>取消</button>
              <button type="submit" className="primary-action" disabled={busy}>创建</button>
            </div>
          </form>
        </section>
      );
    }

    if (dialog.type === "group-rename") {
      return (
        <section className="palette-backdrop centered-backdrop" role="dialog" aria-modal="true" onClick={(event) => { if (event.target === event.currentTarget) setDialog(null); }}>
          <form
            className="modal-panel dialog-panel"
            onSubmit={(event) => {
              event.preventDefault();
              void confirmRenameGroup(dialog.group.id, dialog.value);
            }}
          >
            <div className="modal-head">
              <div>
                <p className="eyebrow">Rename tag</p>
                <h2>重命名标签</h2>
              </div>
              <button type="button" className="icon-action" onClick={() => setDialog(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="dialog-body">
              <label>
                标签名称
                <input
                  autoFocus
                  value={dialog.value}
                  onChange={(event) =>
                    setDialog((current) => (current?.type === "group-rename" ? { ...current, value: event.target.value } : current))
                  }
                  placeholder="例如：开发工具"
                />
              </label>
            </div>
            <div className="modal-actions">
              <button type="button" className="secondary-action" onClick={() => setDialog(null)}>取消</button>
              <button type="submit" className="primary-action" disabled={busy}>保存</button>
            </div>
          </form>
        </section>
      );
    }

    if (dialog.type === "delete-item") {
      return (
        <section className="palette-backdrop centered-backdrop" role="dialog" aria-modal="true" onClick={(event) => { if (event.target === event.currentTarget) setDialog(null); }}>
          <div className="modal-panel dialog-panel">
            <div className="modal-head">
              <div>
                <p className="eyebrow">Delete resource</p>
                <h2>删除资源</h2>
              </div>
              <button type="button" className="icon-action" onClick={() => setDialog(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="dialog-body">
              <p className="dialog-warning">这只会从 OrbitStart 资源库中移除条目，不会删除磁盘上的真实文件。</p>
              <div className="dialog-target">
                <Icon name={dialog.item.icon} size={22} />
                <span>
                  <strong>{dialog.item.title}</strong>
                  <small>{dialog.item.target}</small>
                </span>
              </div>
            </div>
            <div className="modal-actions">
              <button type="button" className="secondary-action" onClick={() => setDialog(null)}>取消</button>
              <button type="button" className="danger-action dialog-action" onClick={() => void confirmRemoveItem(dialog.item)} disabled={busy}>
                删除
              </button>
            </div>
          </div>
        </section>
      );
    }

    if (dialog.type === "batch-workspace") {
      return <Suspense fallback={null}>
        <WorkspaceSelection ids={dialog.ids} creating={dialog.creating} catalog={itemById}
          busy={busy} setBusy={setBusy} close={() => setDialog(null)} saved={({ count, changed }, edit) => {
            setDialog(null);
            exitBatchMode();
            if (count > 0) {
              void pluginHost?.commands.run("workspaces.reload").catch(console.error);
              if (edit && changed.length === 1) {
                try {
                  localStorage.setItem("orbitstart.workspaces.editing_id", changed[0]);
                } catch {
                  setToast("工作区已保存，无法自动打开编辑器，请在工作区列表中查看");
                  return;
                }
                setActiveView("workspaces");
              } else if (dialog.creating && changed.length === 1) {
                openTasks(changed[0]);
              }
            }
            setToast(count ? "已向 " + changed.length + " 个工作区添加 " + count + " 个步骤" : "资源已在所选工作区中");
          }}/>
      </Suspense>;
    }

    if (dialog.type === "batch-delete") {
      return (
        <section className="palette-backdrop centered-backdrop" role="dialog" aria-modal="true" onClick={(event) => { if (event.target === event.currentTarget) setDialog(null); }}>
          <div className="modal-panel dialog-panel">
            <div className="modal-head">
              <div>
                <p className="eyebrow">Batch delete</p>
                <h2>批量删除</h2>
              </div>
              <button type="button" className="icon-action" onClick={() => setDialog(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="dialog-body">
              <p className="dialog-warning">将从资源库移除 {dialog.ids.length} 个资源，不会删除本地文件。</p>
              {dialog.outside > 0 && <p>发起删除时有 {dialog.outside} 个资源不在筛选结果中。</p>}
              <p>将一并移除 {dialog.impact.trips} 条 Tip 和 {dialog.impact.shortcuts} 个资源快捷键。</p>
              {dialog.impact.steps > 0 && <p className="dialog-warning">{dialog.impact.workspaces} 个工作区的 {dialog.impact.steps} 个步骤引用了这些资源，删除后需重新关联。</p>}
              {!dialog.impact.initialized && <p>旧版工作区还未迁移，无法统计其中的引用。</p>}
            </div>
            <div className="modal-actions">
              <button type="button" className="secondary-action" onClick={() => setDialog(null)}>取消</button>
              <button type="button" className="danger-action dialog-action" onClick={() => void applyBatch({ type: "delete", impact: dialog.impact }, "已从资源库移除", dialog.ids)} disabled={busy}>
                删除
              </button>
            </div>
          </div>
        </section>
      );
    }

    if (dialog.type === "batch-move") {
      return (
        <section className="palette-backdrop centered-backdrop" role="dialog" aria-modal="true" onClick={(event) => { if (event.target === event.currentTarget) setDialog(null); }}>
          <div className="modal-panel dialog-panel">
            <div className="modal-head">
              <div>
                <p className="eyebrow">Batch move</p>
                <h2>添加到标签</h2>
              </div>
              <button type="button" className="icon-action" onClick={() => setDialog(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="dialog-body">
              <p>已选择 {selectedIds.length} 个资源。选择标签后会追加到资源现有标签中。</p>
              <label>
                目标标签
                <select
                  value={dialog.groupId}
                  onChange={(event) =>
                    setDialog((current) => (current?.type === "batch-move" ? { ...current, groupId: event.target.value } : current))
                  }
                >
                  {moveGroups.map((group) => (
                    <option key={group.id} value={group.id}>
                      {group.title}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="modal-actions">
              <button type="button" className="secondary-action" onClick={() => setDialog(null)}>取消</button>
              <button
                type="button"
                className="primary-action"
                onClick={() => void applyBatch({ type: "addTag", tag: dialog.groupId }, "已添加标签")}
                disabled={busy || selectedIds.length === 0 || moveGroups.length === 0}
              >
                添加标签
              </button>
            </div>
          </div>
        </section>
      );
    }

    if (dialog.type === "batch-remove-tag") {
      const selected = items.filter((item) => selection.has(item.id));
      const selectedItemGroups = Array.from(new Set(selected.flatMap((item) => splitGroupIds(item.group)))).filter(Boolean);
      const tagsToRemove = selectedItemGroups.map(id => {
        const groupObj = groups.find(g => g.id === id);
        return { id, title: groupObj ? groupObj.title : id };
      });

      return (
        <section className="palette-backdrop centered-backdrop" role="dialog" aria-modal="true" onClick={(event) => { if (event.target === event.currentTarget) setDialog(null); }}>
          <div className="modal-panel dialog-panel">
            <div className="modal-head">
              <div>
                <p className="eyebrow">Batch remove tag</p>
                <h2>批量移除标签</h2>
              </div>
              <button type="button" className="icon-action" onClick={() => setDialog(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="dialog-body">
              <p>已选择 {selectedIds.length} 个资源。选择标签后会从已选资源中移除该标签。</p>
              {tagsToRemove.length === 0 ? (
                <p style={{ color: "var(--red)" }}>已选择的资源中没有包含任何标签。</p>
              ) : (
                <label>
                  要移除的标签
                  <select
                    value={dialog.tagId}
                    onChange={(event) =>
                      setDialog((current) => (current?.type === "batch-remove-tag" ? { ...current, tagId: event.target.value } : current))
                    }
                  >
                    {tagsToRemove.map((tag) => (
                      <option key={tag.id} value={tag.id}>
                        {tag.title}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            <div className="modal-actions">
              <button type="button" className="secondary-action" onClick={() => setDialog(null)}>取消</button>
              <button
                type="button"
                className="danger-action dialog-action"
                onClick={() => void applyBatch({ type: "removeTag", tag: dialog.tagId }, "已移除标签")}
                disabled={busy || selectedIds.length === 0 || tagsToRemove.length === 0 || !dialog.tagId}
              >
                移除标签
              </button>
            </div>
          </div>
        </section>
      );
    }

    if (dialog.type === "template") {
      return (
        <section className="palette-backdrop centered-backdrop" role="dialog" aria-modal="true" onClick={(event) => { if (event.target === event.currentTarget) setDialog(null); }}>
          <form
            className="modal-panel dialog-panel"
            onSubmit={(event) => {
              event.preventDefault();
              void confirmCreateTemplate(dialog.value);
            }}
          >
            <div className="modal-head">
              <div>
                <p className="eyebrow">Plugin template</p>
                <h2>创建插件模板</h2>
              </div>
              <button type="button" className="icon-action" onClick={() => setDialog(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="dialog-body">
              <label>
                模板名称
                <input
                  autoFocus
                  value={dialog.value}
                  onChange={(event) =>
                    setDialog((current) => (current?.type === "template" ? { ...current, value: event.target.value } : current))
                  }
                />
              </label>
            </div>
            <div className="modal-actions">
              <button type="button" className="secondary-action" onClick={() => setDialog(null)}>取消</button>
              <button type="submit" className="primary-action" disabled={busy}>创建</button>
            </div>
          </form>
        </section>
      );
    }

    if (dialog.type === "reset-confirm") {
      return (
        <section className="palette-backdrop centered-backdrop" role="dialog" aria-modal="true" onClick={(event) => { if (event.target === event.currentTarget) setDialog(null); }}>
          <div className="modal-panel dialog-panel">
            <div className="modal-head">
              <div>
                <p className="eyebrow" style={{ color: "var(--danger)" }}>Reset Software</p>
                <h2>恢复软件初始化</h2>
              </div>
              <button type="button" className="icon-action" onClick={() => setDialog(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="dialog-body">
              <p className="dialog-warning" style={{ margin: 0, padding: "var(--space-3) var(--space-4)", background: "rgba(255, 122, 144, 0.08)", border: "1px solid rgba(255, 122, 144, 0.2)", borderRadius: "8px", color: "var(--danger)", fontSize: "13px", lineHeight: "1.6" }}>
                确定要恢复初始化吗？将清空资源卡片、分组、插件配置、工作区、任务、专注记录、暂存架、桌面布局，以及本机保存的壁纸和歌词副本。此操作无法撤销。
              </p>
            </div>
            <div className="modal-actions">
              <button type="button" className="secondary-action" onClick={() => setDialog(null)}>取消</button>
              <button type="button" className="danger-action dialog-action" onClick={() => { setDialog(null); void confirmResetSoftware(); }} disabled={busy}>
                确定重置
              </button>
            </div>
          </div>
        </section>
      );
    }

    if (dialog.type === "create-subtag") {
      return (
        <section className="palette-backdrop centered-backdrop" role="dialog" aria-modal="true" onClick={(event) => { if (event.target === event.currentTarget) setDialog(null); }}>
          <div className="modal-panel dialog-panel">
            <div className="modal-head">
              <div>
                <p className="eyebrow">Sub Tag</p>
                <h2>新建子目录</h2>
              </div>
              <button type="button" className="icon-action" onClick={() => setDialog(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="dialog-body subtag-dialog-body" style={{ maxHeight: '60vh', overflowY: 'auto' }}>
              <label className="wide-field">
                子目录名称
                <input
                  autoFocus
                  placeholder="例如：开发工具 或 办公/文档"
                  value={dialog.value}
                  onChange={(event) =>
                    setDialog((current) => (current?.type === "create-subtag" ? { ...current, value: event.target.value } : current))
                  }
                />
              </label>

              <ResourceChecklist items={filteredItems} ids={dialog.itemIds} icon={item => <Icon name={item.icon} size={15}/>}
                onChange={itemIds => setDialog(current => current?.type === "create-subtag" ? { ...current, itemIds } : current)}/>
            </div>
            <div className="modal-actions">
              <button type="button" className="secondary-action" onClick={() => setDialog(null)}>取消</button>
              <button
                type="button"
                className="primary-action"
                disabled={busy || !dialog.value.trim() || dialog.itemIds.length === 0}
                onClick={() => void confirmCreateSubTag(dialog.value, dialog.itemIds)}
              >
                确定创建
              </button>
            </div>
          </div>
        </section>
      );
    }

    if (dialog.type === "subtag-hotkey") {
      return (
        <section className="palette-backdrop centered-backdrop" role="dialog" aria-modal="true" onClick={(event) => { if (event.target === event.currentTarget) setDialog(null); }}>
          <div className="modal-panel dialog-panel">
            <div className="modal-head">
              <div>
                <p className="eyebrow">Hotkey Binder</p>
                <h2>录制子目录快捷键</h2>
              </div>
              <button type="button" className="icon-action" onClick={() => setDialog(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="dialog-body">
              <p style={{ fontSize: "var(--font-size-sm)", color: "var(--soft)", marginBottom: "var(--space-4)" }}>
                请按下你想为子目录 <strong>{dialog.subtagPath}</strong> 绑定的全局快捷键（如 <code>Ctrl+Shift+1</code>）。录制完成后窗口将自动关闭。
              </p>
              <label>
                按键录制中...
                <input
                  autoFocus
                  readOnly
                  placeholder="按下按键组合进行录制..."
                  value={dialog.value || "请按下按键..."}
                  onKeyDown={handleSubTagHotkeyKeyDown}
                  onKeyUp={handleSubTagHotkeyKeyUp}
                  className="recording"
                  style={{ caretColor: "transparent", cursor: "pointer", textAlign: "center", fontSize: "16px", fontWeight: "bold" }}
                />
              </label>
              <p style={{ fontSize: "var(--font-size-xs)", color: "var(--soft)", marginTop: "var(--space-2)" }}>
                支持 Ctrl, Alt, Shift, Win + 任意单键。按 <code>Backspace</code> 清除当前绑定，按 <code>Escape</code> 退出。
              </p>
            </div>
            <div className="modal-actions">
              <button type="button" className="secondary-action" onClick={() => setDialog(null)}>取消</button>
            </div>
          </div>
        </section>
      );
    }

    if (dialog.type === "item-hotkey") {
      return (
        <section className="palette-backdrop centered-backdrop item-hotkey-backdrop" role="dialog" aria-modal="true" onClick={(event) => { if (event.target === event.currentTarget) setDialog(null); }}>
          <div className="modal-panel dialog-panel">
            <div className="modal-head">
              <div>
                <p className="eyebrow">Hotkey Binder</p>
                <h2>录制资源快捷键</h2>
              </div>
              <button type="button" className="icon-action" onClick={() => setDialog(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="dialog-body">
              <p style={{ fontSize: "var(--font-size-sm)", color: "var(--soft)", marginBottom: "var(--space-4)" }}>
                请按下要为资源 <strong>{dialog.item.title}</strong> 绑定的全局快捷键（例如 <code>Ctrl+Shift+1</code>）。按下后会直接启动该资源。
              </p>
              <label>
                按键录制中…
                <input
                  autoFocus
                  readOnly
                  placeholder="按下按键组合进行录制..."
                  value={dialog.value || "请按下按键..."}
                  onKeyDown={handleItemHotkeyKeyDown}
                  onKeyUp={handleItemHotkeyKeyUp}
                  className="recording"
                  style={{ caretColor: "transparent", cursor: "pointer", textAlign: "center", fontSize: "16px", fontWeight: "bold" }}
                />
              </label>
              <p style={{ fontSize: "var(--font-size-xs)", color: "var(--soft)", marginTop: "var(--space-2)" }}>
                支持 Ctrl、Alt、Shift、Win + 任意单键。按 <code>Backspace</code> 清除当前绑定，按 <code>Escape</code> 退出。
              </p>
            </div>
            <div className="modal-actions">
              <button type="button" className="secondary-action" onClick={() => setDialog(null)}>取消</button>
            </div>
          </div>
        </section>
      );
    }

    if (dialog.type === "subtag-rename") {
      return (
        <section className="palette-backdrop centered-backdrop" role="dialog" aria-modal="true" onClick={(event) => { if (event.target === event.currentTarget) setDialog(null); }}>
          <form
            className="modal-panel dialog-panel"
            onSubmit={(event) => {
              event.preventDefault();
              void confirmRenameSubTag(dialog.oldPath, dialog.value);
            }}
          >
            <div className="modal-head">
              <div>
                <p className="eyebrow">Rename subtag</p>
                <h2>重命名子目录</h2>
              </div>
              <button type="button" className="icon-action" onClick={() => setDialog(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="dialog-body">
              <label>
                子目录路径名称
                <input
                  autoFocus
                  value={dialog.value}
                  onChange={(event) =>
                    setDialog((current) => (current?.type === "subtag-rename" ? { ...current, value: event.target.value } : current))
                  }
                  placeholder="例如：开发工具 或 办公/文档"
                />
              </label>
            </div>
            <div className="modal-actions">
              <button type="button" className="secondary-action" onClick={() => setDialog(null)}>取消</button>
              <button type="submit" className="primary-action" disabled={busy}>确定</button>
            </div>
          </form>
        </section>
      );
    }

    if (dialog.type === "subtag-delete-confirm") {
      return (
        <section className="palette-backdrop centered-backdrop" role="dialog" aria-modal="true" onClick={(event) => { if (event.target === event.currentTarget) setDialog(null); }}>
          <div className="modal-panel dialog-panel">
            <div className="modal-head">
              <div>
                <p className="eyebrow" style={{ color: "var(--danger)" }}>Delete subtag</p>
                <h2>删除子目录</h2>
              </div>
              <button type="button" className="icon-action" onClick={() => setDialog(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="dialog-body">
              <p className="dialog-warning" style={{ margin: 0, padding: "var(--space-3) var(--space-4)", background: "rgba(255, 122, 144, 0.08)", border: "1px solid rgba(255, 122, 144, 0.2)", borderRadius: "8px", color: "var(--danger)", fontSize: "13px", lineHeight: "1.6" }}>
                确定要删除子目录 <strong>{dialog.subtagPath}</strong> 吗？这只会清除其下所有资源的子目录标记，并解绑关联快捷键，不会删除资源本身或本地文件。
              </p>
            </div>
            <div className="modal-actions">
              <button type="button" className="secondary-action" onClick={() => setDialog(null)}>取消</button>
              <button type="button" className="danger-action dialog-action" onClick={() => { void confirmDeleteSubTag(dialog.subtagPath); }} disabled={busy}>
                确定删除
              </button>
            </div>
          </div>
        </section>
      );
    }

    if (dialog.type === "group-delete") {
      return (
        <section className="palette-backdrop centered-backdrop" role="dialog" aria-modal="true" onClick={(event) => { if (event.target === event.currentTarget) setDialog(null); }}>
          <div className="modal-panel dialog-panel">
            <div className="modal-head">
              <div>
                <p className="eyebrow" style={{ color: "var(--danger)" }}>Delete group</p>
                <h2>删除标签</h2>
              </div>
              <button type="button" className="icon-action" aria-label="关闭" onClick={() => setDialog(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="dialog-body">
              <p className="dialog-warning" style={{ margin: 0 }}>
                确定删除标签「<strong>{dialog.group.title}</strong>」？这会移除该分组标签（不会删除真实文件）。
              </p>
            </div>
            <div className="modal-actions">
              <button type="button" className="secondary-action" onClick={() => setDialog(null)}>取消</button>
              <button
                type="button"
                className="danger-action dialog-action"
                onClick={() => {
                  const groupId = dialog.group.id;
                  setDialog(null);
                  void removeGroup(groupId);
                }}
                disabled={busy}
              >
                确定删除
              </button>
            </div>
          </div>
        </section>
      );
    }

    return null;
  };

  const renderContextMenu = () => {
    if (!contextMenu) return null;
    const resource = contextMenu.kind === "resource" ? items.find((item) => item.id === contextMenu.resourceId) : null;

    const handleMenuKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
      const buttons = Array.from(
        event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")
      );
      if (buttons.length === 0) return;
      const activeIndex = buttons.indexOf(document.activeElement as HTMLButtonElement);
      if (event.key === "ArrowDown") {
        event.preventDefault();
        buttons[(activeIndex + 1) % buttons.length]?.focus();
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        buttons[(activeIndex - 1 + buttons.length) % buttons.length]?.focus();
      } else if (event.key === "Home") {
        event.preventDefault();
        buttons[0]?.focus();
      } else if (event.key === "End") {
        event.preventDefault();
        buttons[buttons.length - 1]?.focus();
      }
    };

    return (
      <>
        <div
          className="context-menu-backdrop"
          onPointerDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
            setContextMenu(null);
          }}
          onContextMenu={(event) => {
            event.preventDefault();
            setContextMenu(null);
          }}
        />
        <section
          ref={contextMenuRef}
          role="menu"
          className="context-menu"
          style={{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }}
          onPointerDown={(event) => event.stopPropagation()}
          onContextMenu={(event) => event.preventDefault()}
          onKeyDown={handleMenuKeyDown}
        >
        {contextMenu.kind === "edit" && (
          <>
            <button type="button" role="menuitem" onClick={() => void runEditContextAction("cut")}>剪切</button>
            <button type="button" role="menuitem" onClick={() => void runEditContextAction("copy")}>复制</button>
            <button type="button" role="menuitem" onClick={() => void runEditContextAction("paste")}>粘贴</button>
            <span className="context-separator" />
            <button type="button" role="menuitem" onClick={() => void runEditContextAction("select-all")}>全选</button>
          </>
        )}

        {contextMenu.kind === "resource" && resource && (
          <>
            <button type="button" role="menuitem" onClick={() => void runResourceContextAction("launch", resource)}>启动</button>
            {isTauriRuntime() && (
              <button type="button" role="menuitem" onClick={() => void runResourceContextAction("dock", resource)}>
                {dockResourceIds.has(resource.id) ? "从 Orbit Dock 移除" : "移动到 Orbit Dock"}
              </button>
            )}
            <span className="context-separator" />
            <button type="button" role="menuitem" onClick={() => void runResourceContextAction("reveal", resource)}>打开所在位置</button>
            <button type="button" role="menuitem" onClick={() => void runResourceContextAction("copy", resource)}>复制路径 / URL</button>
            <span className="context-separator" />
            {hotkeyBinderEnabled && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setDialog({ type: "item-hotkey", item: resource, value: hotkeysBoundToItem[resource.id] || "" });
                    setContextMenu(null);
                  }}
                >
                  {hotkeysBoundToItem[resource.id] ? "修改全局快捷键" : "绑定全局快捷键"}
                </button>
                {hotkeysBoundToItem[resource.id] && (
                  <button
                    type="button"
                    className="context-danger"
                    onClick={async () => {
                      setContextMenu(null);
                      setBusy(true);
                      try {
                        await updateItemHotkey(resource.id, null);
                        setToast(`资源「${resource.title}」已解除快捷键绑定`);
                        await fetchItemHotkeys();
                      } catch (error) {
                        setToast(`解除绑定失败：${String(error)}`);
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    删除全局快捷键
                  </button>
                )}
                <span className="context-separator" />
              </>
            )}
            <button type="button" onClick={() => void runResourceContextAction("edit", resource)}>编辑资源</button>
            <button type="button" onClick={() => void runResourceContextAction("favorite", resource)}>
              {resource.favorite ? "取消收藏" : "收藏"}
            </button>
            <button type="button" className="context-danger" onClick={() => void runResourceContextAction("delete", resource)}>删除资源</button>
          </>
        )}

        {contextMenu.kind === "blank" && (
          <>
            <button type="button" onClick={() => void runBlankContextAction("add")}>添加资源</button>
            <button type="button" onClick={() => void runBlankContextAction("scan")}>扫描桌面 / 开始菜单</button>
            <button type="button" onClick={() => void runBlankContextAction("bookmarks")}>导入浏览器书签</button>
            <span className="context-separator" />
            <button type="button" onClick={() => void runBlankContextAction("refresh")}>刷新资源索引</button>
            <button type="button" onClick={() => void runBlankContextAction("settings")}>打开设置</button>
          </>
        )}

        {contextMenu.kind === "group" && contextMenu.groupId && (() => {
          const targetGroup = groups.find((candidate) => candidate.id === contextMenu.groupId);
          if (!targetGroup) return null;
          const hotkey = hotkeysBoundToGroup[targetGroup.id];
          return (
            <>
              <button type="button" onClick={() => { setActiveGroup(targetGroup.id); setContextMenu(null); }}>{"切换到此标签"}</button>
              
              {hotkeyBinderEnabled && (
                <>
                  <span className="context-separator" />
                  <button
                    type="button"
                    onClick={() => {
                      setDialog({ type: "group-hotkey", groupId: targetGroup.id, value: hotkey || "" });
                      setContextMenu(null);
                    }}
                  >
                    {hotkey ? "修改当前快捷键" : "绑定全局快捷键"}
                  </button>
                  {hotkey && (
                    <button
                      type="button"
                      className="context-danger"
                      onClick={async () => {
                        setContextMenu(null);
                        setBusy(true);
                        try {
                          await updateGroupHotkey(targetGroup.id, null);
                          setToast(`分组「${targetGroup.title}」已解除快捷键绑定`);
                          const keys = await getGroupHotkeys();
                          setHotkeysBoundToGroup(keys);
                        } catch (error) {
                          setToast(`解除绑定失败：${String(error)}`);
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      {"删除全局快捷键"}
                    </button>
                  )}
                </>
              )}

              <span className="context-separator" />
              <button
                type="button"
                onClick={() => {
                  setDialog({ type: "group-rename", group: targetGroup, value: targetGroup.title });
                  setContextMenu(null);
                }}
              >
                {"重命名标签"}
              </button>
              <button
                type="button"
                role="menuitem"
                className="context-danger"
                onClick={() => {
                  setDialog({ type: "group-delete", group: targetGroup });
                  setContextMenu(null);
                }}
                disabled={busy}
              >
                {`删除标签“${targetGroup.title}”`}
              </button>
            </>
          );
        })()}

        {contextMenu.kind === "folder" && contextMenu.folderId && (() => {
          const subtagPath = contextMenu.folderId;
          const hotkey = hotkeysBoundToSubTag[subtagPath];
          return (
            <>
              {hotkeyBinderEnabled && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setDialog({ type: "subtag-hotkey", subtagPath, value: hotkey || "" });
                      setContextMenu(null);
                    }}
                  >
                    {hotkey ? "修改当前快捷键" : "绑定全局快捷键"}
                  </button>
                  {hotkey && (
                    <button
                      type="button"
                      className="context-danger"
                      onClick={async () => {
                        setContextMenu(null);
                        setBusy(true);
                        try {
                          await updateSubTagHotkey(subtagPath, null);
                          setToast(`子目录「${subtagPath}」已解除快捷键绑定`);
                          await fetchSubTagHotkeys();
                        } catch (error) {
                          setToast(`解除绑定失败：${String(error)}`);
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      {"删除全局快捷键"}
                    </button>
                  )}
                  <span className="context-separator" />
                </>
              )}

              <button
                type="button"
                onClick={() => {
                  setDialog({ type: "subtag-rename", oldPath: subtagPath, value: subtagPath });
                  setContextMenu(null);
                }}
              >
                {"重命名子目录"}
              </button>
              <button
                type="button"
                className="context-danger"
                onClick={() => {
                  setDialog({ type: "subtag-delete-confirm", subtagPath });
                  setContextMenu(null);
                }}
              >
                {"删除子目录"}
              </button>
            </>
          );
        })()}
        </section>
      </>
    );
  };

  const renderPluginDetail = () => {
    if (!selectedPlugin) return null;
    const detail = pluginDetail(selectedPlugin);
    return (
      <section className="palette-backdrop" role="dialog" aria-modal="true" onClick={(event) => { if (event.target === event.currentTarget) setSelectedPlugin(null); }}>
        <div className="modal-panel plugin-detail-panel">
          <div className="modal-head">
            <div>
              <p className="eyebrow">Plugin Detail</p>
              <h2>{selectedPlugin.name}</h2>
            </div>
            <button className="icon-action" onClick={() => setSelectedPlugin(null)}>
              <X size={18} />
            </button>
          </div>
          <div className="plugin-detail-body">
            <div className="detail-kv"><span>作者</span><strong>{detail.author}</strong></div>
            <div className="detail-kv"><span>版本</span><strong className="mono-value">{selectedPlugin.version}</strong></div>
            <div className="detail-kv"><span>状态</span><strong>{selectedPlugin.enabled ? "启用" : "停用"}</strong></div>
            <div>
              <h3>功能</h3>
              <div className="detail-tags">{detail.features.map((feature) => <em key={feature}>{feature}</em>)}</div>
            </div>
            <div>
              <h3>权限</h3>
              <div className="detail-tags">
                {selectedPlugin.permissions.map((permission) => <em key={permission.id} className={`risk-${permission.risk}`}>{permission.label}</em>)}
              </div>
            </div>
            <div className="demo-box">
              <h3>演示</h3>
              <p>{detail.demo}</p>
            </div>
          </div>
        </div>
      </section>
    );
  };

  const renderBackupDialog = () => {
    if (!backupOpen) return null;
    return (
      <section className="palette-backdrop" role="dialog" aria-modal="true" onClick={(event) => { if (event.target === event.currentTarget) setBackupOpen(false); }}>
        <div className="modal-panel backup-panel">
          <div className="modal-head">
            <div>
              <p className="eyebrow">Backup</p>
              <h2>备份与恢复</h2>
            </div>
            <button className="icon-action" onClick={() => setBackupOpen(false)}>
              <X size={18} />
            </button>
          </div>
          <div className="backup-options">
            <label><input type="checkbox" checked={includeWorkspaces} disabled={busy}
              onChange={e => { setIncludeWorkspaces(e.target.checked); setBackupPreview(""); }} /> 同时备份工作区、启动步骤和脚本正文</label>
            <p>{includeWorkspaces ? "导出包含工作区。恢复后需检查并手动启用。" : "只备份资源、任务、分组和相关设置。要换机继续工作，请勾选上方选项。"}</p>
            <p>备份可能含本地路径、启动参数和私密内容，请妥善保管。桌面方案可在桌面编辑器单独导出。</p>
          </div>
          {backupPath && <p className="backup-path">上次导出：{backupPath}</p>}
          <details className="backup-code"><summary>查看或粘贴 JSON</summary><textarea aria-label="备份 JSON" disabled={busy} spellCheck={false}
            value={backupJson}
            onChange={event => { setBackupPreview(""); setBackupJson(event.target.value); }}
            placeholder="导出生成 JSON，或选择备份文件、在这里粘贴 JSON。"
          />
          </details>
          {backupPreview && <div className="backup-options" role="status">
            <strong>{backupPreview}</strong>
            <p>仅导入可信备份。相同路径的资源、插件和主题设置可能更新，同 ID 任务与工作区保留本机版本。导入的新任务需重新设置提醒。</p>
          </div>}
          <div className="modal-actions">
            <input ref={backupFile} type="file" accept=".json,application/json" hidden onChange={async e => {
              const file = e.currentTarget.files?.[0];
              e.currentTarget.value = "";
              if (!file) return;
              setBusy(true);
              try {
                setBackupJson(await file.text());
                setBackupPreview("");
              } catch (error) { setToast(String(error)); }
              finally { setBusy(false); }
            }} />
            <button className="secondary-action" onClick={() => backupFile.current?.click()} disabled={busy}>
              选择文件
            </button>
            <button className="secondary-action" onClick={runExport} disabled={busy}>
              <Download size={18} />
              导出
            </button>
            <button className="primary-action" onClick={runImport} disabled={busy || !backupJson.trim()}>
              <Upload size={18} />
              {backupPreview ? "确认导入" : "预览导入"}
            </button>
          </div>
        </div>
      </section>
    );
  };

  const closeImportPreview = () => {
    const onClose = importPreview?.onClose;
    setImportPreview(null);
    onClose?.();
  };

  const handleConfirmImportPreview = async () => {
    if (!importPreview) return;
    const selectedItems = Array.from(importPreview.selectedIndices).map((index) => importPreview.items[index]);
    if (selectedItems.length === 0) {
      setToast("未选中任何导入项");
      return;
    }
    setBusy(true);
    setToast("正在批量导入项目，请稍候...");
    try {
      const result = await importScannedItems(selectedItems);
      await reload();
      const skippedCopy = result.skipped > 0 ? `，跳过 ${result.skipped} 个重复项` : "";
      setToast(`成功处理 ${result.imported} 个资源（新增 ${result.inserted}，更新 ${result.updated}）${skippedCopy}`);
      closeImportPreview();
      if (importPreview.kind === "shortcuts" && result.itemIds.length > 0) {
        void hydrateShortcutIcons(result.itemIds)
          .then(updated => {
            if (updated > 0) {
              setToast(`资源导入完成，已在后台补全 ${updated} 个程序图标`);
            }
          })
          .catch((error) => {
            console.error("Failed to hydrate shortcut icons:", error);
            setToast(`快捷方式图标提取失败：${String(error)}`);
          });
      }
    } catch (error) {
      setToast(`导入失败：${String(error)}`);
    } finally {
      setBusy(false);
    }
  };

  const renderImportPreviewDialog = () => importPreview && (
    <ImportPreviewDialog
      preview={importPreview}
      busy={busy}
      pageSize={IMPORT_PREVIEW_PAGE_SIZE}
      onPreviewChange={setImportPreview}
      onClose={closeImportPreview}
      onConfirm={handleConfirmImportPreview}
      renderItemIcon={(name, size) => <Icon name={name} size={size} />}
    />
  );

  const renderResourcePathRepairDialog = () => resourcePathRepairOpen && (
    <ResourcePathRepairDialog
      items={items}
      busy={busy}
      inspectPath={getItemPathStatus}
      onApply={applyResourcePathRepair}
      onEditItem={(item) => {
        setResourcePathRepairOpen(false);
        setEditor({ mode: "edit", item, input: inputFromItem(item) });
      }}
      onClose={() => setResourcePathRepairOpen(false)}
    />
  );

  const renderResourceEditorDialog = () => editor && (
    <ResourceEditorDialog
      editor={editor}
      kindOptions={visibleKindOptions}
      groups={visibleGroups}
      busy={busy}
      iconStyle={resourceIconStyle(editor.input as OrbitItem)}
      renderIcon={(name, size) => <Icon name={name} size={size} />}
      onInputChange={(input) => {
        setEditor((current) => (current ? { ...current, input } : current));
      }}
      onKindChange={(kind) => {
        setEditor((current) => (
          current ? { ...current, input: inputWithKind(current.input, kind) } : current
        ));
      }}
      onPickTarget={(mode) => void chooseResourceTarget(mode)}
      onInspectPath={() => void inspectEditorPath()}
      onOpenSubTagSelector={(currentValue) => {
        setSubTagSelectModal({
          isOpen: true,
          currentValue,
          onSelect: (subTag) => {
            setEditor((current) => (
              current ? { ...current, input: { ...current.input, subTag } } : current
            ));
          }
        });
      }}
      onPickIcon={() => void chooseCustomIcon()}
      onResetIcon={resetEditorIcon}
      hotkeyEnabled={hotkeyBinderEnabled}
      itemHotkey={editor.mode === "edit" ? hotkeysBoundToItem[editor.item.id] : undefined}
      onRecordHotkey={() => {
        if (editor.mode === "edit") {
          setDialog({ type: "item-hotkey", item: editor.item, value: hotkeysBoundToItem[editor.item.id] || "" });
        }
      }}
      onClearHotkey={() => {
        if (editor.mode !== "edit") return;
        setBusy(true);
        void updateItemHotkey(editor.item.id, null).then(async () => {
          setToast(`资源「${editor.item.title}」已解除快捷键绑定`);
          await fetchItemHotkeys();
        }).catch((error) => {
          setToast(`解除绑定失败：${String(error)}`);
        }).finally(() => {
          setBusy(false);
        });
      }}
      onClose={() => setEditor(null)}
      onSave={() => void saveEditor()}
    />
  );

  const renderTodoPanelWindow = () => {
    const noteTitle = todoPanelPayload.title || todoPanelTasks[0]?.noteTitle || "Obsidian Todo";
    const vaultName = todoPanelPayload.vaultName || todoPanelTasks[0]?.vaultName || "Obsidian";
    const relativePath = todoPanelPayload.relativePath || todoPanelTasks[0]?.relativePath || "";
    return (
      <>
        <main className={`app-shell todo-window-shell density-${density}`} style={appShellStyle} onContextMenu={handleAppContextMenu}>
          {galaxy && (
            <galaxy.LocalGalaxyBackdrop singleLayer={galaxyLevel === "still"}
              mainOpacity={0.56}
              nebulaOpacity={0.1}
              starOpacity={0.1}
              topGlowOpacity={0.1}
              orbitOpacity={0.04}
              showOrbitLayer={false}
            />
          )}
          <WindowResizeEdges disabled={isWindowMaximized} />
          <header className="window-titlebar todo-titlebar" data-tauri-drag-region="deep">
            <div className="window-brand">
              <span className="window-brand-glyph">{renderBrandIcon(12)}</span>
              <span>Todo</span>
            </div>
            <div className="window-drag-fill" />
            <div className="window-controls" data-tauri-drag-region="false">
              <MotionTooltipButton type="button" className={`pin-window ${todoPanelPinned ? "is-pinned" : ""}`} tooltip={todoPanelPinned ? "取消置顶" : "窗口置顶"} onClick={() => void toggleTodoPanelPin()}>
                {todoPanelPinned ? <PinOff size={14} /> : <Pin size={14} />}
              </MotionTooltipButton>
              <MotionTooltipButton type="button" tooltip="最小化" onClick={minimizeWindow}><WindowMinimizeGlyph /></MotionTooltipButton>
              <MotionTooltipButton type="button" tooltip={isWindowMaximized ? "还原窗口" : "最大化"} onClick={toggleMaximizeWindow}>
                {isWindowMaximized ? <WindowRestoreGlyph /> : <WindowMaximizeGlyph />}
              </MotionTooltipButton>
              <MotionTooltipButton type="button" tooltip="关闭" className="close-window" onClick={closeWindow}><WindowCloseGlyph /></MotionTooltipButton>
            </div>
          </header>

          <section className="todo-panel-body">
            <header className="todo-note-head">
              <p className="eyebrow">{vaultName}</p>
              <h1>{noteTitle}</h1>
              <span>{relativePath || "当前笔记"}</span>
            </header>

            <section className="todo-panel-summary">
              <strong>{todoPanelTasks.filter((task) => !task.completed).length}</strong>
              <span>未完成</span>
              <strong>{todoPanelTasks.length}</strong>
              <span>checkbox</span>
            </section>

            <div className="todo-task-list">
              {todoPanelLoading && (
                <div className="empty-state todo-empty-state">
                  <RefreshCcw size={24} className="spin-icon" />
                  <strong>正在读取待办</strong>
                </div>
              )}
              {!todoPanelLoading && todoPanelTasks.map((task) => (
                <div key={task.id} className={`todo-task-row ${task.completed ? "is-completed" : ""}`}>
                  <span className="todo-task-check">
                    <input
                      type="checkbox"
                      checked={task.completed}
                      disabled={todoSaving}
                      onChange={(event) => void handleTodoToggle(event as unknown as React.MouseEvent, task)}
                    />
                  </span>
                  <span className="todo-task-copy" onClick={() => void openObsidianTask(task)} style={{ cursor: "pointer" }}>
                    <strong>{task.text || "未命名待办"}</strong>
                    <small>第 {task.lineNumber} 行{task.tags.length ? ` · ${task.tags.join(" ")}` : ""}</small>
                  </span>
                  <ExternalLink size={15} onClick={() => void openObsidianTask(task)} style={{ cursor: "pointer", flexShrink: 0 }} />
                </div>
              ))}
              {!todoPanelLoading && todoPanelTasks.length === 0 && (
                <div className="empty-state todo-empty-state">
                  <CheckCircle2 size={28} />
                  <strong>这篇笔记没有 checkbox</strong>
                  <span>重新扫描 vault 后会读取 Markdown 里的 - [ ]、-[ ] 和 - [x]。</span>
                </div>
              )}
            </div>
          </section>
        </main>
        <AnimatePresence initial={false}>
          {contextMenu && (
            <MotionPresenceLayer key={`context-${contextMenuOpenIdRef.current}`} kind="context">
              {renderContextMenu()}
            </MotionPresenceLayer>
          )}
        </AnimatePresence>
        <ToastViewport toasts={floatingToasts} onDismiss={dismissFloatingToast} />
      </>
    );
  };

  if (isTodoPanelWindow) {
    return (
      <MotionProvider mode={settings?.motionMode ?? bootstrapMotionMode}>
        {renderTodoPanelWindow()}
      </MotionProvider>
    );
  }

  if (isAuxWindow) {
    const auxTitle = auxPanel === "plugins" ? "插件管理" : auxPanel === "themes" ? "主题工作室" : auxPanel === "about" ? "关于 OrbitStart" : "设置";
    return (
      <MotionProvider mode={settings?.motionMode ?? bootstrapMotionMode}>
        <>
        <main className={`app-shell aux-shell density-${density}`} style={appShellStyle} onContextMenu={handleAppContextMenu}>
          {galaxy && (
            <galaxy.LocalGalaxyBackdrop singleLayer={galaxyLevel === "still"}
              mainOpacity={0.58}
              nebulaOpacity={0.1}
              starOpacity={0.08}
              topGlowOpacity={0.1}
              orbitOpacity={0.05}
              showOrbitLayer={false}
            />
          )}
          <WindowResizeEdges disabled={isWindowMaximized} />
          <header className="window-titlebar" data-tauri-drag-region="deep">
            <div className="window-brand">
              <span className="window-brand-glyph">{renderBrandIcon(12)}</span>
              <span>{auxTitle}</span>
            </div>
            <div className="window-drag-fill" />
            <div className="window-controls" data-tauri-drag-region="false">
              <MotionTooltipButton type="button" tooltip="最小化" onClick={minimizeWindow}><WindowMinimizeGlyph /></MotionTooltipButton>
              <MotionTooltipButton type="button" tooltip={isWindowMaximized ? "还原窗口" : "最大化"} onClick={toggleMaximizeWindow}>
                {isWindowMaximized ? <WindowRestoreGlyph /> : <WindowMaximizeGlyph />}
              </MotionTooltipButton>
              <MotionTooltipButton type="button" tooltip="关闭" className="close-window" onClick={closeWindow}><WindowCloseGlyph /></MotionTooltipButton>
            </div>
          </header>
          <section className="aux-workspace">
            {auxPanel === "about" ? renderAbout() : renderSettings()}
          </section>

          <AnimatePresence initial={false}>
            {selectedPlugin && (
              <MotionPresenceLayer key={`plugin-${selectedPlugin.id}`}>
                {renderPluginDetail()}
              </MotionPresenceLayer>
            )}
            {backupOpen && (
              <MotionPresenceLayer key="backup">
                {renderBackupDialog()}
              </MotionPresenceLayer>
            )}
            {importPreview && (
              <MotionPresenceLayer key="import-preview">
                {renderImportPreviewDialog()}
              </MotionPresenceLayer>
            )}
            {resourcePathRepairOpen && (
              <MotionPresenceLayer key="path-repair">
                {renderResourcePathRepairDialog()}
              </MotionPresenceLayer>
            )}
            {editor && <MotionPresenceLayer key="aux-editor">{renderResourceEditorDialog()}</MotionPresenceLayer>}
          </AnimatePresence>
        </main>
        <AnimatePresence initial={false}>
          {contextMenu && (
            <MotionPresenceLayer key={`context-${contextMenuOpenIdRef.current}`} kind="context">
              {renderContextMenu()}
            </MotionPresenceLayer>
          )}
        </AnimatePresence>
        <ToastViewport toasts={floatingToasts} onDismiss={dismissFloatingToast} />
        </>
      </MotionProvider>
    );
  }

  const activeSearchValue =
    activeView === "dashboard"
      ? query
      : activeView === "trips"
        ? tripsQuery
        : obsidianQuery;

  const clearActiveSearch = () => {
    if (activeView === "dashboard") setQuery("");
    else if (activeView === "trips") setTripsQuery("");
    else setObsidianQuery("");
    requestAnimationFrame(() => searchInputRef.current?.focus());
  };

  return (
    <MotionProvider mode={settings?.motionMode ?? bootstrapMotionMode}>
      <>
      <AnimatePresence initial={false}>
        {showOnboarding && (
          <MotionPresenceLayer key="onboarding">
            <Suspense fallback={null}>
              <OnboardingWizard
          visible={!importPreview}
          canCompose={workspacesFeatureEnabled && items.length > 0}
          onTemplateSelected={async (tags, groups) => {
            // Resolve current Windows username to replace [user] placeholders in template paths
            const userName = (typeof window !== "undefined" && (window as any).__ORBIT_USER_NAME__) || "";
            const resolvePath = (raw: string) =>
              userName ? raw.replace(/\[user\]/g, userName) : raw;

            // 1. Ensure custom groups needed by the templates actually exist
            setBusy(true);
            try {
              for (const g of groups) {
                if (!tags.some(t => t.group === g.id && t.kind !== "action_chain")) continue;
                try {
                  await createCustomGroup(g.id, g.title, g.icon, g.description);
                } catch (e) {
                  console.warn("Failed to create onboarding custom group:", g.title, e);
                }
              }
            } catch (e) {
              // ignore
            }

            // 2. Persist each tag to the SQLite database via createItem
            let created = 0;
            try {
              for (const t of tags) {
                if (t.target.includes("[user]") && !userName) continue;
                if (t.kind === "action_chain") continue;
                try {
                  if (["app","file","folder"].includes(t.kind)) {
                    const {isTauri,invoke}=await import("@tauri-apps/api/core");
                    if (isTauri() && !await invoke<boolean>("check_path_exists",{path:resolvePath(t.target)})) continue;
                  }
                  await createItem({
                    title: t.title,
                    subtitle: t.kind === "app" ? "本地程序" : t.kind === "website" ? "网址" : t.kind === "folder" ? "文件夹" : t.kind === "script" ? "脚本" : "动作链",
                    kind: t.kind,
                    group: t.group,
                    target: resolvePath(t.target),
                    aliases: [],
                    tags: ["template"],
                    icon: t.icon,
                    accent: t.accent,
                    favorite: t.favorite ?? false
                  });
                  created++;
                } catch (e) {
                  console.warn("Failed to create onboarding item:", t.title, e);
                }
              }
              // 3. Reload from database so React state reflects what's actually persisted
              await reload();
              if (!created && tags.length) setToast("未添加示例，可直接扫描或手动添加资源");
            } catch (error) {
              setToast(`创建示例资源失败：${String(error)}`);
            } finally {
              setBusy(false);
            }
          }}
          onScanShortcuts={async () => {
            setBusy(true);
            setToast("正在扫描桌面和开始菜单...");
            try {
              await new Promise<void>((resolve, reject) => {
                runNativeItemScan("shortcuts", resolve).catch(reject);
              });
              return true;
            } catch (e) {
              setToast(`扫描失败：${String(e)}`, "error");
              return false;
            } finally {
              setBusy(false);
            }
          }}
          onScanBookmarks={async () => {
            setBusy(true);
            setToast("正在扫描浏览器书签...");
            try {
              await new Promise<void>((resolve, reject) => {
                runNativeItemScan("bookmarks", resolve).catch(reject);
              });
              return true;
            } catch (e) {
              setToast(`扫描失败：${String(e)}`, "error");
              return false;
            } finally {
              setBusy(false);
            }
          }}
          onComplete={action => {
            setShowOnboarding(false);
            if (action === "compose") {
              setActiveView("dashboard");
              enterBatchMode(true);
            } else if (action && action!=="restore") {
              setFirstDesktop(action);
              setLegacyDesktopEditorOpen(true);
              setActiveView("desktop");
            }
            if (action==="restore") setBackupOpen(true);
            
          }}
              />
            </Suspense>
          </MotionPresenceLayer>
        )}
      </AnimatePresence>
      <main ref={mainAppShellRef} className={`app-shell density-${density} view-${activeView}`} style={appShellStyle} onContextMenu={handleAppContextMenu}>
      {activeView === "desktop" && legacyDesktopEditorOpen ? (
        <Suspense fallback={<div role="status">正在打开桌面…</div>}>
          <Desktop initialPreset={firstDesktop} items={items} groups={groups} workspaces={workspacesFeatureEnabled ? dashboardWorkspaces : []}
            openWorkspaces={() => !isLite ? setActiveView("workspaces") : setToast("精简版未包含工作区插件")}
            tasks={localTasks} error={taskLoadError} reload={refreshTasks} requestTasks={setDesktopNeedsTasks}
            openShelf={openShelf} openTasks={openTasks} exit={() => setLegacyDesktopEditorOpen(false)} launch={launchWorkspaceFromDashboard}
            renderIcon={name => <Icon name={name} size={30} />} openItem={openItem} search={() => setPaletteOpen(true)} />
        </Suspense>
      ) : (<>
      {galaxy && (
        <galaxy.LocalGalaxyBackdrop singleLayer={galaxyLevel === "still"}
          mainOpacity={0.76}
          nebulaOpacity={activeView === "logs" ? 0.12 : 0.16}
          starOpacity={activeView === "settings" ? 0.18 : 0.12}
          topGlowOpacity={activeView === "dashboard" ? 0.16 : 0.12}
          orbitOpacity={activeView === "settings" ? 0.1 : 0.08}
          showOrbitLayer={activeView !== "logs"}
          continuous
        />
      )}
      <WindowResizeEdges disabled={isWindowMaximized} />
      <header className="window-titlebar" data-tauri-drag-region="deep">
        <div className="window-brand">
          <span className="window-brand-glyph">{renderBrandIcon(12)}</span>
          <span>{productLabel}</span>
        </div>
        <div className="window-drag-fill" />
        <div className="window-controls" data-tauri-drag-region="false">
          <MotionTooltipButton type="button" tooltip="最小化" onClick={minimizeWindow}><WindowMinimizeGlyph /></MotionTooltipButton>
          <MotionTooltipButton type="button" tooltip={isWindowMaximized ? "还原窗口" : "最大化"} onClick={toggleMaximizeWindow}>
            {isWindowMaximized ? <WindowRestoreGlyph /> : <WindowMaximizeGlyph />}
          </MotionTooltipButton>
          <MotionTooltipButton type="button" tooltip="关闭" className="close-window" onClick={closeWindow}><WindowCloseGlyph /></MotionTooltipButton>
        </div>
      </header>
      <aside className="sidebar">
        <div className="brand-mark">
          <div className="brand-orbit">
            {renderBrandIcon(24)}
          </div>
          <div>
            <strong>{studioBuild ? "OrbitStart Studio" : previewBuild ? "OrbitStart · G7" : productLabel}</strong>
            <span>Desktop</span>
          </div>
        </div>

        <nav className="rail" aria-label="主导航">
          {navItems.map((item) => (
            <MotionTooltip key={item.id} label={item.title}>
              <button
                type="button"
                className={`rail-button ${activeView === item.id ? "active" : ""}`}
                aria-label={item.title}
                onPointerEnter={() => {
                  if (item.id === "workspaces") prefetchWorkspaces();
                  else if (item.id === "trips") prefetchTripPanel();
                }}
                onClick={() => item.id === "tasks" ? openTasks() : setActiveView(item.id)}
              >
                {item.icon}
                <span className="rail-label">{item.title}</span>
              </button>
            </MotionTooltip>
          ))}
          <MotionTooltip label="命令面板">
            <button type="button" className="rail-button" aria-label="命令面板" onClick={() => setPaletteOpen(true)}>
              <Command size={21} />
            </button>
          </MotionTooltip>
        </nav>

        <MotionTooltip label="系统设置" placement="top">
          <button
            type="button"
            className={`sidebar-cosmic-settings-btn ${localAuxPanel ? "active" : ""}`}
            aria-label="系统设置"
            onClick={() => void openPanelWindow("settings")}
            style={{ marginTop: "auto" }}
          >
            <Settings size={22} className="settings-gear" />
          </button>
        </MotionTooltip>
      </aside>

      <section
        ref={workspaceScrollRef}
        className="workspace"
        onScroll={(event) => {
          viewScrollTopsRef.current[activeView] = event.currentTarget.scrollTop;
        }}
      >
        {activeView !== "desktop" && (
        <header className="topbar">
          <div data-motion-title={activeView}>
            <p className="eyebrow">{activeTheme && isStandardTheme(activeTheme.id) ? "" : themeLabel + " · "}{settings?.globalHotkey ?? "Ctrl+Alt+Space"}</p>
            <h1>{activeViewMeta[activeView].title}</h1>
            <span className="title-subtitle">{activeViewMeta[activeView].subtitle}</span>
          </div>
          {activeView === "dashboard" && activeTheme?.id === "orbit-system" && resourceOrbit}
          {activeView === "dashboard" && (
            <div className="top-actions">
              <button type="button" className="secondary-action compact-action" onClick={() => setActiveView("desktop")}>
                <Monitor size={16} />Orbit Desktop
              </button>
              <DensitySlider
                value={densityValue}
                isSimple={isSimple}
                shellRef={mainAppShellRef}
                onCommit={commitDensityValue}
              />
              <MotionTooltipButton type="button" className="icon-action" tooltip="主题工作室" onClick={() => void openPanelWindow("themes")}>
                <Palette size={19} />
              </MotionTooltipButton>
              <MotionTooltipButton type="button" className="icon-action" tooltip="扫描本地程序" onClick={() => runNativeItemScan("shortcuts")} disabled={busy || !pluginEnabled("core-shortcuts")}>
                <ScanSearch size={19} />
              </MotionTooltipButton>
              <MotionTooltipButton type="button" className="icon-action" tooltip="数据备份" onClick={() => setBackupOpen(true)}>
                <Database size={19} />
              </MotionTooltipButton>
              <MotionTooltipButton type="button" className="icon-action" tooltip="命令面板" onClick={() => setPaletteOpen(true)}>
                <Search size={19} />
              </MotionTooltipButton>
            </div>
          )}
        </header>
        )}

        {(activeView === "dashboard" || (activeView === "trips" && tripsFeatureEnabled) || (activeView === "obsidian" && obsidianFeatureEnabled)) && (
          <section className="hero-strip">
            <div className="search-shell">
              <Search size={19} />
              <input
                ref={searchInputRef}
                value={
                  activeView === "dashboard"
                    ? query
                    : activeView === "trips"
                    ? tripsQuery
                    : obsidianQuery
                }
                onChange={(event) => {
                  const val = event.target.value;
                  if (activeView === "dashboard") {
                    setSearchHighlightIndex(-1);
                    setQuery(val);
                  } else if (activeView === "trips") {
                    setTripsQuery(val);
                  } else {
                    setObsidianQuery(val);
                  }
                }}
                onKeyDown={(event) => {
                  if (activeView !== "dashboard" || event.nativeEvent.isComposing) return;
                  if (event.key === "Enter") {
                    if (batchMode || query !== deferredQuery) { event.preventDefault(); return; }
                    if (defaultWorkspace || (searchHighlightIndex < 0 && exactWorkspaces.length > 1)) {
                      event.preventDefault();
                      if (defaultWorkspace) { setQuery(""); openTasks(defaultWorkspace.id); }
                      else setToast("有多个同名工作区，请点选要进入的工作区");
                      return;
                    }
                    if (defaultTask || (searchHighlightIndex < 0 && exactTasks.length > 1)) {
                      event.preventDefault();
                      if (defaultTask) visitTask(defaultTask);
                      else setToast("有多个同名待办，请按工作区选择");
                      return;
                    }
                  }
                  if (!renderedItems.length) return;
                  if (event.key === "ArrowDown") {
                    event.preventDefault();
                    setSearchHighlightIndex((prev) => {
                      const next = prev < 0 ? 0 : (prev + 1) % renderedItems.length;
                      const targetId = renderedItems[next]?.id;
                      if (targetId) {
                        requestAnimationFrame(() => {
                          document
                            .querySelector<HTMLElement>(`.resource-row[data-resource-id="${escapeCssAttr(targetId)}"]`)
                            ?.scrollIntoView({ block: "nearest", behavior: "auto" });
                        });
                      }
                      return next;
                    });
                  } else if (event.key === "ArrowUp") {
                    event.preventDefault();
                    setSearchHighlightIndex((prev) => {
                      const next = prev <= 0 ? renderedItems.length - 1 : prev - 1;
                      const targetId = renderedItems[next]?.id;
                      if (targetId) {
                        requestAnimationFrame(() => {
                          document
                            .querySelector<HTMLElement>(`.resource-row[data-resource-id="${escapeCssAttr(targetId)}"]`)
                            ?.scrollIntoView({ block: "nearest", behavior: "auto" });
                        });
                      }
                      return next;
                    });
                  } else if (event.key === "Enter" && (query.trim().length > 0 || searchHighlightIndex >= 0)) {
                    event.preventDefault();
                    const picked = renderedItems[searchHighlightIndex >= 0 ? searchHighlightIndex : 0];
                    if (picked) void openItem(picked);
                  }
                }}
                placeholder={
                  activeView === "dashboard"
                    ? localTasks ? "搜索资源、工作区、待办或标签..." : "搜索资源、工作区、插件或标签..."
                    : activeView === "trips"
                    ? "搜索 Tip 标题、内容、状态或标签..."
                    : "搜索笔记标题、路径、Vault 或标签..."
                }
              />
              <div className="search-shell-actions">
                {activeSearchValue && (
                  <button
                    type="button"
                    className="search-clear-button"
                    aria-label="清空搜索"
                    data-motion-icon-button
                    onClick={clearActiveSearch}
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                )}
                <kbd>Ctrl K</kbd>
              </div>
            </div>
            {activeView === "dashboard" && (
              <div className="dashboard-shortcuts">
              {recentWorkspace && (
                <button type="button" className="secondary-action"
                  title={`回到「${recentWorkspace.name}」的关联任务，不启动外部应用`}
                  onClick={() => openTasks(recentWorkspace.id)}>
                  <span className="resume-workspace-label">继续 · {recentWorkspace.name}</span>
                </button>
              )}
              {!isLite && (
                <button type="button" className="secondary-action" onClick={() => setActiveView("workspaces")}>
                  <Briefcase size={16} />工作区
                </button>
              )}
              <button type="button" className="secondary-action" onClick={() => openTasks()}>
                <ListChecks size={16} />任务清单
              </button>
              <button type="button" className="primary-action" onClick={() => setEditor({ mode: "create", input: makeEmptyInput() })} disabled={busy}>
                <PlusCircle size={18} />
                添加资源
              </button>
              </div>
            )}
          </section>
        )}

        <div className="motion-page-stack">
          <AnimatePresence initial={false}>
            <MotionPage key={activeView} className="motion-page-content" data-motion-page={activeView}>
              {activeView === "dashboard" && renderDashboard()}
              {activeView === "desktop" && !legacyDesktopEditorOpen && (
                <Suspense fallback={<div role="status">正在加载 Orbit Desktop…</div>}>
                  <OrbitDesktopPage
                    onOpenLegacyDesktopEditor={() => setLegacyDesktopEditorOpen(true)}
                    onToast={setToast}
                    initialTab={orbitDesktopFocusTab}
                    focusTabSeq={orbitDesktopFocusSeq}
                  />
                </Suspense>
              )}
              {activeView === "shelf" && (
                <Suspense fallback={<div role="status">正在打开暂存架…</div>}>
                  <Shelf startId={shelfId} openTasks={openTasks} refreshTasks={refreshTasks}
                    workspaces={workspacesFeatureEnabled ? dashboardWorkspaces : []} />
                </Suspense>
              )}
              {activeView === "tasks" && (
                <Suspense fallback={<div role="status">正在加载任务清单…</div>}>
                  <TaskList navigation={taskContext.key} tasks={localTasks} error={taskLoadError} reload={refreshTasks}
                    obsidianEnabled={obsidianFeatureEnabled} noteRevision={todoRevision} openNote={openObsidianTask}
                    initialWorkspace={taskContext.workspace} initialQuery={taskContext.query}
                    initialTaskId={taskContext.taskId} onWorkspace={rememberWorkspace}
                    disabledWorkspaces={workspacesFeatureEnabled ? disabledWorkspaces : []}
                    inspectWorkspace={id=>{
                      try { localStorage.setItem("orbitstart.workspaces.editing_id",id); } catch { /* list fallback */ }
                      setActiveView("workspaces");
                    }}
                    unfinished={foldedLaunch?.workspaceId}
                    reviewLaunch={() => setFoldedLaunchId("")}
                    onEnd={id => {
                      rememberWorkspace(id);
                      if (foldedLaunch?.workspaceId === id)
                        setActiveLaunch(current => current?.launchId === foldedLaunch.launchId ? null : current);
                    }}
                    workspaces={workspacesFeatureEnabled ? dashboardWorkspaces : []}
                    launching={activeLaunch?.status === "running"} onLaunch={launchWorkspaceFromDashboard} />
                </Suspense>
              )}
              {activeView === "trips" && tripsFeatureEnabled && renderTripsPage()}
              {activeView === "obsidian" && obsidianFeatureEnabled && renderObsidianPage()}
              {activeView === "workspaces" && !isLite && !workspacesFeatureEnabled && (
                <section className="empty-workspaces surface-panel" aria-label="工作区插件状态">
                  <Briefcase size={28} />
                  <h3>{workspacePlugin ? "工作区插件已停用" : "未找到工作区插件"}</h3>
                  <p>启用后可将应用、文件和网址组合启动，并关联任务清单与桌面布局。停用期间保留本机工作区。</p>
                  {settings?.safeMode && <p>当前处于安全模式，请在插件管理中检查运行限制。</p>}
                  {workspacePlugin && !settings?.safeMode &&
                    <button className="primary-action" disabled={busy} onClick={() => void togglePlugin(workspacePlugin)}>启用工作区插件</button>}
                  <button className="secondary-action" onClick={() => void openPanelWindow("plugins")}>查看插件管理</button>
                </section>
              )}
              {activeView === "workspaces" && workspacesFeatureEnabled && (
                <Suspense
                  fallback={(
                    <div className="lazy-view-fallback" role="status">
                      <RefreshCcw size={16} className="spin-icon" />
                      <span>正在加载工作区…</span>
                    </div>
                  )}
                >
                  <Workspaces pluginHost={pluginHost} items={items} onOpenTasks={openTasks} />
                </Suspense>
              )}
              {activeView === "settings" && renderSettings()}
              {activeView === "logs" && renderLogs()}
            </MotionPage>
          </AnimatePresence>
        </div>
      </section>
      </>)}

      {dragActive && activeView !== "desktop" && (
        <section className="drop-overlay" aria-live="polite">
          <div>
            <Download size={28} />
            <strong>{activeView === "shelf" ? "释放以暂存文件路径" : "释放以添加资源"}</strong>
            <span>
              {activeView === "shelf" ? "仅保留引用，不会移动文件" : externalDropGroupId
                ? `将加入「${groups.find((group) => group.id === externalDropGroupId)?.title ?? externalDropGroupId}」标签`
                : "支持桌面快捷方式、文件、文件夹和脚本"}
            </span>
          </div>
        </section>
      )}





      <AnimatePresence initial={false}>
        {tripsFeatureEnabled && tripPanelItem && (
          <MotionPresenceLayer key={`trips-${tripPanelItem.id}`}>
            <Suspense
              fallback={(
                <section className="palette-backdrop centered-backdrop" role="status">
                  <div className="modal-panel lazy-view-fallback" style={{ padding: "28px 36px" }}>
                    <RefreshCcw size={16} className="spin-icon" />
                    <span>正在加载 Tips…</span>
                  </div>
                </section>
              )}
            >
              <TripPanel
                item={tripPanelItem}
                highlightTripId={tripPanelHighlightId}
                onClose={() => {
                  setTripPanelItem(null);
                  setTripPanelHighlightId(null);
                }}
                onChanged={handleTripsChanged}
              />
            </Suspense>
          </MotionPresenceLayer>
        )}
      </AnimatePresence>

      <AnimatePresence initial={false}>
      {paletteOpen && (
        <MotionPresenceLayer key="command-palette" kind="command">
        <section
          className="palette-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => { if (e.target === e.currentTarget) setPaletteOpen(false); }}
        >
          <div className="command-palette">
            <div className="palette-input">
              <Search size={20} />
              <input
                ref={paletteInputRef}
                value={paletteQuery}
                onChange={(event) => setPaletteQuery(event.target.value)}
                onKeyDown={handlePaletteKeyDown}
                placeholder="搜索应用、文件、网址、脚本、插件或拼音首字母..."
                autoFocus
              />
              {paletteQuery ? (
                <MotionTooltip label="清空搜索" placement="top">
                  <button type="button" aria-label="清空搜索" onClick={() => setPaletteQuery("")} className="palette-clear-btn">
                    <X size={16} />
                  </button>
                </MotionTooltip>
              ) : (
                <MotionTooltip label="关闭命令面板" placement="top">
                  <button type="button" aria-label="关闭命令面板" onClick={() => setPaletteOpen(false)}>
                    <X size={18} />
                  </button>
                </MotionTooltip>
              )}
            </div>
            <div
              className="palette-results"
              onPointerMove={() => { palettePointerActiveRef.current = true; }}
              onPointerLeave={() => { palettePointerActiveRef.current = false; }}
            >
              {paletteCommands.length === 0 && (
                <div className="palette-empty">
                  <Search size={24} />
                  <span>未找到匹配结果</span>
                  <small>试试拼音首字母或更短的关键词</small>
                </div>
              )}
              {paletteCommands.map((result, idx) => (
                <button
                  type="button"
                  key={result.id}
                  data-palette-result-index={idx}
                  data-resource-id={result.resourceId}
                  className={idx === paletteSelectedIndex ? "result-selected" : ""}
                  onClick={async () => {
                    await result.run();
                    setPaletteOpen(false);
                  }}
                  onMouseEnter={() => {
                    if (palettePointerActiveRef.current) setPaletteSelectedIndex(idx);
                  }}
                >
                  <span className="result-icon">
                    <Icon name={result.icon} size={22} />
                  </span>
                  <span>
                    <strong>{result.title}</strong>
                    <small>{result.subtitle}</small>
                  </span>
                  <em>{result.actionLabel}</em>
                  <ChevronRight size={16} />
                </button>
              ))}
            </div>
          </div>
        </section>
        </MotionPresenceLayer>
      )}
      </AnimatePresence>

      {createPortal(
        <AnimatePresence initial={false}>
        {commandBarOpen && (
        <MotionPresenceLayer key="command-bar" kind="command">
        <section
          className="palette-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => { if (e.target === e.currentTarget) setCommandBarOpen(false); }}
        >
          <div className="command-palette command-bar-panel">
            <div className="palette-input">
              <Search size={20} />
              <input
                ref={commandBarInputRef}
                value={commandBarQuery}
                onChange={(event) => setCommandBarQuery(event.target.value)}
                onKeyDown={handleCommandBarKeyDown}
                placeholder="搜索已添加的应用、网站、分组或页面..."
                autoFocus
              />
              {commandBarQuery ? (
                <MotionTooltip label="清空搜索" placement="top">
                  <button type="button" aria-label="清空搜索" onClick={() => setCommandBarQuery("")} className="palette-clear-btn">
                    <X size={16} />
                  </button>
                </MotionTooltip>
              ) : (
                <MotionTooltip label="关闭命令栏" placement="top">
                  <button type="button" aria-label="关闭命令栏" onClick={() => setCommandBarOpen(false)}>
                    <X size={18} />
                  </button>
                </MotionTooltip>
              )}
            </div>
            <div
              className="palette-results"
              onPointerMove={() => { palettePointerActiveRef.current = true; }}
              onPointerLeave={() => { palettePointerActiveRef.current = false; }}
            >
              {commandBarResults.length === 0 && (
                <div className="palette-empty">
                  <Search size={24} />
                  <span>没有找到已整理的入口</span>
                </div>
              )}
              {commandBarResults.map((result, idx) => (
                <button
                  type="button"
                  key={result.id}
                  data-command-bar-result-index={idx}
                  data-resource-id={result.resourceId}
                  className={idx === commandBarSelectedIndex ? "result-selected" : ""}
                  onClick={async () => {
                    await result.run();
                    setCommandBarOpen(false);
                  }}
                  onMouseEnter={() => {
                    if (palettePointerActiveRef.current) setCommandBarSelectedIndex(idx);
                  }}
                >
                  <span className="result-icon">
                    <Icon name={result.icon} size={22} />
                  </span>
                  <span>
                    <strong>{result.title}</strong>
                    <small>{result.subtitle}</small>
                  </span>
                  <div className="result-meta-tags">
                    {result.groupLabel && <em className="meta-group-tag">{result.groupLabel}</em>}
                    <em className="meta-type-tag">{result.typeLabel}</em>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </section>
        </MotionPresenceLayer>
        )}
        </AnimatePresence>,
        document.body
      )}

      <AnimatePresence initial={false}>
        {editor && (
          <MotionPresenceLayer key={`editor-${editor.mode}`}>
            {renderResourceEditorDialog()}
          </MotionPresenceLayer>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
      {selectedPlugin && (
        <MotionPresenceLayer key={`plugin-detail-${selectedPlugin.id}`}>
        <section className="palette-backdrop" role="dialog" aria-modal="true" onClick={(event) => { if (event.target === event.currentTarget) setSelectedPlugin(null); }}>
          <div className="modal-panel plugin-detail-panel">
            <div className="modal-head">
              <div>
                <p className="eyebrow">Plugin Detail</p>
                <h2>{selectedPlugin.name}</h2>
              </div>
              <button className="icon-action" onClick={() => setSelectedPlugin(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="plugin-detail-body">
              {(() => {
                const detail = pluginDetail(selectedPlugin);
                return (
                  <>
                    <div className="detail-kv">
                      <span>作者</span>
                      <strong>{detail.author}</strong>
                    </div>
                    <div className="detail-kv">
                      <span>版本</span>
                      <strong className="mono-value">{selectedPlugin.version}</strong>
                    </div>
                    <div className="detail-kv">
                      <span>状态</span>
                      <strong>{selectedPlugin.enabled ? "启用" : "停用"}</strong>
                    </div>
                    <div>
                      <h3>功能</h3>
                      <div className="detail-tags">
                        {detail.features.map((feature) => (
                          <em key={feature}>{feature}</em>
                        ))}
                      </div>
                    </div>
                    <div>
                      <h3>权限</h3>
                      <div className="detail-tags">
                        {selectedPlugin.permissions.map((permission) => (
                          <em key={permission.id} className={`risk-${permission.risk}`}>{permission.label}</em>
                        ))}
                      </div>
                    </div>
                    <div className="demo-box">
                      <h3>演示</h3>
                      <p>{detail.demo}</p>
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
        </section>
        </MotionPresenceLayer>
      )}
      </AnimatePresence>

      <AnimatePresence initial={false}>
      {backupOpen && (
        <MotionPresenceLayer key="backup-dialog">
          {renderBackupDialog()}
        </MotionPresenceLayer>
      )}
      </AnimatePresence>

      <AnimatePresence initial={false}>
      {localAuxPanel && (
        <MotionPresenceLayer key={`aux-${localAuxPanel}`} kind="drawer">
        <section className="palette-backdrop centered-backdrop aux-backdrop" role="dialog" aria-modal="true" onClick={(event) => { if (event.target === event.currentTarget) setLocalAuxPanel(null); }}>
          <div className="modal-panel settings-modal-panel">
            <div className="modal-head">
              <div>
                <p className="eyebrow">{localAuxPanel === "plugins" ? "Plugins" : localAuxPanel === "themes" ? "Themes" : localAuxPanel === "about" ? "About" : "Settings"}</p>
                <h2>{localAuxPanel === "plugins" ? "插件管理" : localAuxPanel === "themes" ? "主题工作室" : localAuxPanel === "about" ? "关于 OrbitStart" : "系统设置"}</h2>
              </div>
              <MotionTooltipButton
                type="button"
                className="icon-action"
                tooltip="关闭"
                onClick={() => setLocalAuxPanel(null)}
              >
                <X size={18} />
              </MotionTooltipButton>
            </div>
            <div className="aux-workspace" style={{ flex: 1, overflowY: 'auto', padding: '16px' }}>
              {localAuxPanel === "about" ? renderAbout() : renderSettings()}
            </div>
          </div>
        </section>
        </MotionPresenceLayer>
      )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {importPreview && (
          <MotionPresenceLayer key="import-preview">
            {renderImportPreviewDialog()}
          </MotionPresenceLayer>
        )}
        {resourcePathRepairOpen && (
          <MotionPresenceLayer key="path-repair">
            {renderResourcePathRepairDialog()}
          </MotionPresenceLayer>
        )}
      </AnimatePresence>
      </main>
      <AnimatePresence initial={false}>
      {activeLaunch && !foldedLaunch && !editor && (
        <MotionPresenceLayer key={activeLaunch.workspaceId ?? activeLaunch.workspaceName} kind="fade">
        <div
          className="workspace-launch-progress-overlay"
          data-motion-launch-state={activeLaunchVisualState}
          role="dialog"
          aria-modal="true"
          aria-labelledby="workspace-launch-progress-title"
        >
          <div className="workspace-launch-progress-panel" aria-live="polite">
            <div className="launch-panel-header">
              <MotionStatusSwap statusKey={activeLaunchVisualState}>
                {activeLaunchVisualState === "running" ? (
                  <Workflow size={20} className="spin-slow" />
                ) : activeLaunchVisualState === "success" ? (
                  <CheckCircle2 size={20} />
                ) : activeLaunchVisualState === "cancelled" ? (
                  <X size={20} />
                ) : (
                  <ShieldAlert size={20} />
                )}
              </MotionStatusSwap>
              <div>
                <MotionStatusSwap
                  statusKey={activeLaunchVisualState}
                  className="launch-panel-title"
                  id="workspace-launch-progress-title"
                >
                  {activeLaunchVisualState === "running"
                    ? "正在启动工作区"
                    : activeLaunchVisualState === "success"
                      ? "工作区启动完成"
                      : activeLaunchVisualState === "cancelled"
                        ? "工作区启动已取消"
                      : "工作区启动时遇到问题"}
                </MotionStatusSwap>
                <p>{activeLaunch.workspaceName || "当前工作区"}</p>
              </div>
            </div>
            
            <div className="launch-progress-bar-wrapper">
              <div 
                className="launch-progress-bar-fill" 
                style={{ 
                  transform: `scaleX(${activeLaunchProgressRatio})`,
                  transformOrigin: "left center"
                }}
              />
            </div>
            
            <div className="launch-panel-footer">
              <span>
                {activeLaunch.totalSteps > 0
                  ? activeLaunch.status === "running"
                    ? `步骤 ${activeLaunch.currentStepId ? activeLaunch.currentStepIndex + 1 : 0} / ${activeLaunch.totalSteps}`
                    : `完成 ${activeLaunch.completedStepIds.length} / ${activeLaunch.totalSteps}`
                  : "无需启动步骤"}
              </span>
              <MotionStatusSwap
                statusKey={`${activeLaunchVisualState}:${activeLaunch.currentStepIndex}:${activeLaunch.currentStepTitle}`}
              >
                {activeLaunch.failures?.length ? activeLaunch.retryable ? "只需重试未完成的步骤" : "请检查失败的步骤" : activeLaunch.errorMessage ||
                  activeLaunch.currentStepTitle ||
                  "正在准备工作区"}
              </MotionStatusSwap>
            </div>
            {!!activeLaunch.failures?.length && <div className="launch-failures">
              {activeLaunch.failures.map((failure, i) => {
                const resource = failure.itemId && itemById.get(failure.itemId);
                const missing = /Windows 错误代码[：:]\s*[23]\b/.test(failure.message);
                return <div key={i}><strong>{failure.title}</strong>　{missing ? "找不到文件或目录" : failure.message}
                  {resource && missing && <button type="button" className="link-repair" disabled={busy}
                    onClick={()=>setEditor({mode:"edit",item:resource,input:inputFromItem(resource)})}>检查路径 <Jump size={13}/></button>}
                </div>;
              })}
              {activeLaunch.failedStepCount > activeLaunch.failures.length && <small>其余失败步骤可在工作区历史日志中查看。</small>}
            </div>}
            {!!activeLaunch.reusedSteps && <small>已跳过上次成功的 {activeLaunch.reusedSteps} 个步骤。</small>}
            {activeLaunch.retryable && activeLaunch.retryHasScripts && retryConfirmed === activeLaunch.launchId &&
              <small role="alert">未完成步骤包含脚本。失败的脚本可能已执行部分操作，请核对后再继续。</small>}
            <div className="launch-panel-actions">
              {activeLaunch.result === "error" && activeLaunch.retryable && workspacesFeatureEnabled &&
                <button type="button" className="secondary-action compact-action" disabled={retryPending}
                  title="返回关联任务，本次启动的未完成项可稍后查看" onClick={() => {
                    setRetryConfirmed("");
                    setFoldedLaunchId(activeLaunch.launchId);
                    openTasks(activeLaunch.workspaceId);
                  }}>先处理任务</button>}
              {activeLaunch.retryable && workspacesFeatureEnabled &&
                <button type="button" className="primary-action compact-action" disabled={retryPending}
                  data-workspace-launch-action="retry" onClick={() => void retryWorkspaceLaunch()}>
                  {retryConfirmed === activeLaunch.launchId ? "确认重试含脚本的步骤" :
                    `重试未完成的 ${activeLaunch.totalSteps - activeLaunch.completedStepIds.length} 项`}
                </button>}
              <button
                type="button"
                className="secondary-action compact-action"
                data-workspace-launch-action={
                  activeLaunch.status === "running" ? "cancel" : "dismiss"
                }
                onClick={() => void cancelOrDismissWorkspaceLaunch()}
                disabled={
                  activeLaunch.status === "running" &&
                  activeLaunchCancelPending
                }
              >
                {activeLaunch.status === "running"
                  ? activeLaunchCancelPending
                    ? "正在取消…"
                    : "取消启动"
                  : "关闭"}
              </button>
            </div>
          </div>
        </div>
        </MotionPresenceLayer>
      )}
      </AnimatePresence>
      {createPortal(
        <>
          <AnimatePresence initial={false}>
            {dialog && (
              <MotionPresenceLayer key={`dialog-${dialog.type}`}>
                {renderAppDialog()}
              </MotionPresenceLayer>
            )}
          </AnimatePresence>
          <AnimatePresence initial={false}>
            {subTagSelectModal?.isOpen && (
        <MotionPresenceLayer key="subtag-selector">
        <section
          className="dialog-backdrop"
          role="dialog"
          aria-modal="true"
          style={{ zIndex: 11000 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setSubTagSelectModal(null);
              setSubTagSelectSearch("");
            }
          }}
        >
          <div className="dialog-panel" style={{ maxWidth: "420px", width: "100%" }}>
            <div className="dialog-head">
              <h3>选择子目录</h3>
              <button
                type="button"
                className="close-button"
                onClick={() => {
                  setSubTagSelectModal(null);
                  setSubTagSelectSearch("");
                }}
              >
                <X size={18} />
              </button>
            </div>
            <div className="dialog-body" style={{ display: "flex", flexDirection: "column", gap: "12px", maxHeight: "400px", overflowY: "auto" }}>
              <div className="search-shell" style={{ margin: 0, width: "100%", boxSizing: "border-box" }}>
                <Search size={16} />
                <input
                  value={subTagSelectSearch}
                  onChange={(e) => setSubTagSelectSearch(e.target.value)}
                  placeholder="搜索已创建的子目录..."
                  style={{ fontSize: "14px", width: "100%" }}
                  autoFocus
                />
                {subTagSelectSearch && (
                  <MotionTooltipButton type="button" tooltip="清空搜索" onClick={() => setSubTagSelectSearch("")} className="palette-clear-btn" style={{ right: "8px" }}>
                    <X size={14} />
                  </MotionTooltipButton>
                )}
              </div>
              
              <div style={{ display: "flex", flexDirection: "column", gap: "6px", marginTop: "4px" }}>
                {/* None Option */}
                {(!subTagSelectSearch || "无（处于主目录）".includes(subTagSelectSearch.toLowerCase())) && (
                  <button
                    type="button"
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "10px 14px",
                      background: "rgba(255, 255, 255, 0.03)",
                      border: "1px solid rgba(255, 255, 255, 0.08)",
                      borderRadius: "6px",
                      cursor: "pointer",
                      textAlign: "left",
                      color: "var(--foreground-muted)",
                      fontWeight: subTagSelectModal.currentValue === "" ? "bold" : "normal"
                    }}
                    onClick={() => {
                      subTagSelectModal.onSelect("");
                      setSubTagSelectModal(null);
                      setSubTagSelectSearch("");
                    }}
                  >
                    <span>无（移回主目录/根目录）</span>
                    {subTagSelectModal.currentValue === "" && <span style={{ color: "var(--accent)" }}>✓</span>}
                  </button>
                )}

                {existingSubTags
                  .filter((tag) => tag.toLowerCase().includes(subTagSelectSearch.toLowerCase()))
                  .map((tag) => {
                    const isSelected = subTagSelectModal.currentValue === tag;
                    return (
                      <button
                        type="button"
                        key={tag}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          padding: "10px 14px",
                          background: isSelected ? "rgba(255, 255, 255, 0.1)" : "rgba(255, 255, 255, 0.03)",
                          border: isSelected ? "1px solid var(--accent)" : "1px solid rgba(255, 255, 255, 0.08)",
                          borderRadius: "6px",
                          cursor: "pointer",
                          textAlign: "left",
                          color: "var(--foreground)",
                          fontWeight: isSelected ? "bold" : "normal"
                        }}
                        onClick={() => {
                          subTagSelectModal.onSelect(tag);
                          setSubTagSelectModal(null);
                          setSubTagSelectSearch("");
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          <span style={{ opacity: 0.6 }}>📂</span>
                          <span>{tag}</span>
                        </div>
                        {isSelected && <span style={{ color: "var(--accent)" }}>✓</span>}
                      </button>
                    );
                  })}

                {existingSubTags.filter((tag) => tag.toLowerCase().includes(subTagSelectSearch.toLowerCase())).length === 0 &&
                  (subTagSelectSearch ? (
                    <div style={{ textAlign: "center", padding: "20px", color: "var(--foreground-muted)", fontSize: "14px" }}>
                      没有找到匹配的子目录
                    </div>
                  ) : existingSubTags.length === 0 ? (
                    <div style={{ textAlign: "center", padding: "20px", color: "var(--foreground-muted)", fontSize: "14px", display: "flex", flexDirection: "column", gap: "8px" }}>
                      <span>当前没有已创建的子目录</span>
                      <small style={{ fontSize: "12px", opacity: 0.8 }}>请先在主页以‘添加子目录’创建子目录。</small>
                    </div>
                  ) : null)}
              </div>
            </div>
          </div>
        </section>
        </MotionPresenceLayer>
        )}
        </AnimatePresence>
        </>,
        document.body
      )}
      <MotionDialog
        open={Boolean(obsidianVaultDeleteCandidate)}
        backdropClassName="palette-backdrop centered-backdrop"
        className="modal-panel"
        ariaLabelledBy="obsidian-vault-delete-title"
        onBackdropClick={() => {
          if (!busy) setObsidianVaultDeleteCandidate(null);
        }}
      >
        <div className="modal-head">
          <div>
            <p className="eyebrow">Remove Vault</p>
            <h2 id="obsidian-vault-delete-title">移除 Obsidian Vault</h2>
          </div>
        </div>
        <p>
          确定移除「{obsidianVaultDeleteCandidate?.name}」？这只会清理 OrbitStart
          的本地索引，不会删除原始笔记。
        </p>
        <div className="modal-actions">
          <button type="button" className="secondary-action" onClick={() => setObsidianVaultDeleteCandidate(null)} disabled={busy}>
            取消
          </button>
          <button
            type="button"
            className="danger-action"
            onClick={() => {
              if (obsidianVaultDeleteCandidate) void deleteObsidianVault(obsidianVaultDeleteCandidate);
            }}
            disabled={busy}
          >
            移除
          </button>
        </div>
      </MotionDialog>
      <AnimatePresence initial={false}>
        {contextMenu && (
          <MotionPresenceLayer key={`context-${contextMenuOpenIdRef.current}`} kind="context">
            {renderContextMenu()}
          </MotionPresenceLayer>
        )}
      </AnimatePresence>
      <ToastViewport toasts={floatingToasts} onDismiss={dismissFloatingToast} />
      </>
    </MotionProvider>
  );
}
