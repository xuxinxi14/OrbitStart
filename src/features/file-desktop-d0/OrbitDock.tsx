import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  AppWindow,
  BookOpen,
  Briefcase,
  CircleDot,
  Code2,
  Compass,
  Cpu,
  Database,
  FileText,
  Folder,
  FolderOpen,
  Gamepad2,
  Globe,
  Image,
  LayoutGrid,
  Mail,
  MessageSquare,
  Music,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Shield,
  Sparkles,
  Terminal,
  Trash2,
  Video,
  Wrench,
  X,
  Zap,
} from "lucide-react";
import {
  type DockCatalogItem,
  type DockCatalogSnapshot,
  type DockEntry,
  type DockResourceItem,
  type OrbitDockSettings,
} from "./types";

const ICON_MAP = {
  AppWindow,
  BookOpen,
  Briefcase,
  CircleDot,
  Code2,
  Compass,
  Cpu,
  Database,
  FileText,
  Folder,
  FolderOpen,
  Gamepad2,
  Globe,
  Image,
  LayoutGrid,
  Mail,
  MessageSquare,
  Music,
  Search,
  Settings,
  Shield,
  Sparkles,
  Terminal,
  Video,
  Wrench,
  Zap,
};

const ICON_REF_PREFIX = "orbit-icon:";

function isIconRef(value: string): boolean {
  return value.startsWith(ICON_REF_PREFIX) && value.indexOf(":", ICON_REF_PREFIX.length) > ICON_REF_PREFIX.length;
}

const iconCache = new Map<string, string | null>();
const iconSubs = new Map<string, Set<(src: string | null) => void>>();
const iconPending = new Set<string>();
let iconFlushScheduled = false;

function scheduleIconFlush() {
  if (iconFlushScheduled || iconPending.size === 0) return;
  iconFlushScheduled = true;
  queueMicrotask(() => {
    void flushIconBatch();
  });
}

async function flushIconBatch() {
  const batch: string[] = [];
  for (const ref of iconPending) {
    iconPending.delete(ref);
    batch.push(ref);
    if (batch.length >= 32) break;
  }
  try {
    if (batch.length === 0) return;
    const ids = batch.map(r => r.slice(r.indexOf(":", ICON_REF_PREFIX.length) + 1));
    const results = await invoke<Array<string | null>>("d0_dock_catalog_icons", { ids });
    batch.forEach((ref, idx) => {
      if (idx >= results.length) {
        iconPending.add(ref);
        return;
      }
      const val = results[idx] ?? null;
      iconCache.set(ref, val);
      const set = iconSubs.get(ref);
      if (set) {
        for (const cb of set) cb(val);
      }
    });
  } catch {
    for (const ref of batch) {
      iconCache.set(ref, null);
      const set = iconSubs.get(ref);
      if (set) {
        for (const cb of set) cb(null);
      }
    }
  } finally {
    iconFlushScheduled = false;
    scheduleIconFlush();
  }
}

function DockGlyph({
  icon,
  kind,
  size,
}: {
  icon: string;
  kind: string;
  size: number;
}) {
  const [src, setSrc] = useState<string | null>(() => {
    if (icon.startsWith("data:image/")) return icon;
    if (isIconRef(icon) && iconCache.has(icon)) return iconCache.get(icon) ?? null;
    return null;
  });

  useEffect(() => {
    if (icon.startsWith("data:image/")) {
      setSrc(icon);
      return;
    }
    if (!isIconRef(icon)) {
      setSrc(null);
      return;
    }
    if (iconCache.has(icon)) {
      setSrc(iconCache.get(icon) ?? null);
      return;
    }
    let set = iconSubs.get(icon);
    if (!set) {
      set = new Set();
      iconSubs.set(icon, set);
    }
    set.add(setSrc);
    iconPending.add(icon);
    scheduleIconFlush();
    return () => {
      set?.delete(setSrc);
      if (set && set.size === 0) iconSubs.delete(icon);
    };
  }, [icon]);

  if (src) {
    return (
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        className="d0-dock-img"
        draggable={false}
        onError={() => setSrc(null)}
      />
    );
  }

  const Named = ICON_MAP[icon as keyof typeof ICON_MAP];
  if (Named) return <Named size={size} strokeWidth={1.8} />;
  if (kind === "website" || kind === "url") return <Globe size={size} strokeWidth={1.8} />;
  if (kind === "script" || kind === "command") return <Terminal size={size} strokeWidth={1.8} />;
  if (kind === "folder") return <Folder size={size} strokeWidth={1.8} />;
  if (kind === "file") return <FileText size={size} strokeWidth={1.8} />;
  return <AppWindow size={size} strokeWidth={1.8} />;
}

function ThisPcGlyph({ size }: { size: number }) {
  return (
    <svg viewBox="0 0 36 36" width={size} height={size} aria-hidden="true">
      <defs>
        <linearGradient id="dock-pc-scr" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="100%" stopColor="#0ea5e9" />
        </linearGradient>
      </defs>
      <rect x="4" y="6" width="28" height="19" rx="3.5" fill="rgba(15,23,42,0.92)" stroke="rgba(148,163,184,0.72)" strokeWidth="1.6" />
      <rect x="6.5" y="8.5" width="23" height="14" rx="2" fill="url(#dock-pc-scr)" opacity="0.92" />
      <path d="M7 18 L17 11 L29 19 L29 22.5 L7 22.5 Z" fill="rgba(2,132,199,0.52)" />
      <rect x="14" y="25.5" width="8" height="2.6" rx="1" fill="rgba(203,213,225,0.8)" />
      <rect x="10.5" y="28.2" width="15" height="2.2" rx="1.1" fill="rgba(226,232,240,0.9)" />
    </svg>
  );
}

function RecycleBinGlyph({ size }: { size: number }) {
  return (
    <svg viewBox="0 0 36 36" width={size} height={size} aria-hidden="true">
      <defs>
        <linearGradient id="dock-bin-body" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="rgba(226,232,240,0.85)" />
          <stop offset="100%" stopColor="rgba(148,163,184,0.45)" />
        </linearGradient>
      </defs>
      <path d="M9 10 H27 L25.2 29.2 A2.4 2.4 0 0 1 22.8 31.4 H13.2 A2.4 2.4 0 0 1 10.8 29.2 Z" fill="url(#dock-bin-body)" stroke="rgba(241,245,249,0.7)" strokeWidth="1.4" />
      <ellipse cx="18" cy="10" rx="9" ry="2.6" fill="rgba(241,245,249,0.55)" stroke="rgba(248,250,252,0.8)" strokeWidth="1.2" />
      <path d="M14.5 16.5 L15.3 26.5 M18 16.2 L18 27 M21.5 16.5 L20.7 26.5" stroke="rgba(51,65,85,0.55)" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

type DragSource = "catalog" | "dock" | "folder-item";

interface ActiveDragState {
  source: DragSource;
  sourceEntryId?: string;
  sourceFolderId?: string;
  item: DockResourceItem;
  isFolder: boolean;
  folderEntry?: Extract<DockEntry, { type: "folder" }>;
  x: number;
  y: number;
  pointerId: number;
}

type DropTarget =
  | { mode: "none" }
  | { mode: "remove" }
  | { mode: "insert"; index: number; indicatorX: number; indicatorY: number }
  | { mode: "stack"; targetEntryId: string; targetName: string; isFolder: boolean };

function normalizeEntries(entries: DockEntry[]): DockEntry[] {
  const seen = new Set<string>();
  const out: DockEntry[] = [];
  for (const entry of entries) {
    if (entry.type === "item") {
      if (!entry.resourceId || seen.has(entry.resourceId)) continue;
      seen.add(entry.resourceId);
      out.push(entry);
    } else {
      const deduped: DockResourceItem[] = [];
      for (const it of entry.items) {
        if (!it.resourceId || seen.has(it.resourceId)) continue;
        seen.add(it.resourceId);
        deduped.push(it);
      }
      if (deduped.length === 0) continue;
      if (deduped.length === 1) {
        out.push({ type: "item", ...deduped[0] });
      } else {
        out.push({
          type: "folder",
          id: entry.id,
          name: entry.name.trim() || "新文件夹",
          items: deduped,
        });
      }
    }
  }
  return out;
}

function collectResourceIds(entries: DockEntry[]): Set<string> {
  const s = new Set<string>();
  for (const e of entries) {
    if (e.type === "item") s.add(e.resourceId);
    else for (const it of e.items) s.add(it.resourceId);
  }
  return s;
}

function distanceToRect(x: number, y: number, r: DOMRect): number {
  const dx = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
  const dy = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
  return Math.hypot(dx, dy);
}

function kindLabel(kind: string): string {
  switch (kind) {
    case "app":
      return "应用";
    case "website":
    case "url":
      return "网站";
    case "folder":
      return "目录";
    case "file":
      return "文件";
    case "script":
    case "command":
      return "脚本";
    default:
      return "资源";
  }
}

function catalogItemToDockItem(item: DockCatalogItem): DockResourceItem {
  return {
    id: `di-${item.id}-${Date.now()}`,
    resourceId: item.id,
    title: item.title,
    kind: item.kind,
    icon: item.icon,
    target: item.target,
  };
}

interface OrbitDockProps {
  dock: OrbitDockSettings;
  scopeKey: string;
  entries: DockEntry[];
  onToast: (msg: string) => void;
}

export function OrbitDock({ dock, scopeKey, entries: serverEntries, onToast }: OrbitDockProps) {
  const [entries, setEntries] = useState<DockEntry[]>(serverEntries);
  const [hovered, setHovered] = useState(false);
  const [cursorAxis, setCursorAxis] = useState<number | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [catalog, setCatalog] = useState<DockCatalogSnapshot | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState("");
  const [catalogGroup, setCatalogGroup] = useState<string>("all");
  const [catalogSearch, setCatalogSearch] = useState("");

  const [openFolderId, setOpenFolderId] = useState<string | null>(null);
  const [folderAnchor, setFolderAnchor] = useState<DOMRect | null>(null);
  const [editingFolderName, setEditingFolderName] = useState(false);
  const [folderNameDraft, setFolderNameDraft] = useState("");

  const [activeDrag, setActiveDrag] = useState<ActiveDragState | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget>({ mode: "none" });

  const dockBarRef = useRef<HTMLDivElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const folderPopRef = useRef<HTMLDivElement>(null);
  const slotRefs = useRef<Map<string, HTMLElement>>(new Map());
  const entriesRef = useRef<DockEntry[]>(entries);
  entriesRef.current = entries;
  const dragRef = useRef<ActiveDragState | null>(null);
  const dropRef = useRef<DropTarget>({ mode: "none" });
  const pendingStartRef = useRef<{
    source: DragSource;
    sourceEntryId?: string;
    sourceFolderId?: string;
    item: DockResourceItem;
    isFolder: boolean;
    folderEntry?: Extract<DockEntry, { type: "folder" }>;
    pointerId: number;
    startX: number;
    startY: number;
    onClick: () => void;
  } | null>(null);

  useEffect(() => {
    setEntries(serverEntries);
  }, [serverEntries, scopeKey]);

  // Report live Dock bar rect to Rust so dragging resources from the main window
  // onto Orbit Dock can hit-test accurately across DPI/monitors.
  useEffect(() => {
    if (!dock.enabled) {
      void invoke("d0_dock_report_rect", { rect: null }).catch(() => {});
      return;
    }
    const report = () => {
      const el = dockBarRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return;
      void invoke("d0_dock_report_rect", {
        rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom },
      }).catch(() => {});
    };
    const rafId = window.requestAnimationFrame(report);
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(report) : null;
    if (ro && dockBarRef.current) ro.observe(dockBarRef.current);
    window.addEventListener("resize", report);
    return () => {
      window.cancelAnimationFrame(rafId);
      ro?.disconnect();
      window.removeEventListener("resize", report);
    };
  }, [dock.enabled, dock.position, dock.iconSizePx, dock.showThisPc, dock.showRecycleBin, entries.length]);

  const isVertical = dock.position === "left" || dock.position === "right";
  const inDockIds = useMemo(() => collectResourceIds(entries), [entries]);
  const openFolder = useMemo(
    () =>
      openFolderId
        ? (entries.find(e => e.type === "folder" && e.id === openFolderId) as
            | Extract<DockEntry, { type: "folder" }>
            | undefined) ?? null
        : null,
    [entries, openFolderId]
  );

  useEffect(() => {
    if (openFolderId && !openFolder) {
      setOpenFolderId(null);
      setFolderAnchor(null);
      setEditingFolderName(false);
    }
  }, [openFolderId, openFolder]);

  async function loadCatalog() {
    setCatalogLoading(true);
    setCatalogError("");
    try {
      const snap = await invoke<DockCatalogSnapshot>("d0_dock_catalog_list");
      setCatalog(snap);
    } catch (e) {
      setCatalogError(String(e));
    } finally {
      setCatalogLoading(false);
    }
  }

  function toggleDrawer() {
    setOpenFolderId(null);
    setDrawerOpen(prev => {
      const next = !prev;
      if (next) void loadCatalog();
      return next;
    });
  }

  async function persistEntries(nextRaw: DockEntry[], okToast?: string) {
    const prev = entriesRef.current;
    const next = normalizeEntries(nextRaw);
    setEntries(next);
    try {
      await invoke("d0_dock_save_entries", { scopeKey, entries: next });
      if (okToast) onToast(okToast);
    } catch (e) {
      setEntries(prev);
      onToast(`保存常用栏失败: ${String(e)}`);
    }
  }

  function launchResource(item: DockResourceItem) {
    void invoke<string>("d0_dock_launch_item", {
      resourceId: item.resourceId,
      fallbackTarget: item.target || null,
    }).catch(e => onToast(`启动失败: ${String(e)}`));
  }

  function openSystemFolder(target: "thisPc" | "recycleBin") {
    void invoke("d0_dock_open_system_folder", { target }).catch(e =>
      onToast(`打开失败: ${String(e)}`)
    );
  }

  function computeDropTarget(drag: ActiveDragState, x: number, y: number): DropTarget {
    const barEl = dockBarRef.current;
    if (!barEl) return { mode: "none" };
    const barRect = barEl.getBoundingClientRect();
    const distBar = distanceToRect(x, y, barRect);

    // Check folder popover containment when dragging an item from inside that folder
    if (drag.source === "folder-item" && folderPopRef.current) {
      const popRect = folderPopRef.current.getBoundingClientRect();
      if (distanceToRect(x, y, popRect) <= 12) {
        return { mode: "none" };
      }
    }

    // Check drag-away removal threshold (> 68px perpendicular distance from Dock bar)
    if ((drag.source === "dock" || drag.source === "folder-item") && distBar > 68) {
      return { mode: "remove" };
    }

    if (distBar > 40) {
      return { mode: "none" };
    }

    // Gather ordered user slots
    const list = entriesRef.current;
    const slotRects: Array<{ entry: DockEntry; rect: DOMRect }> = [];
    for (const entry of list) {
      const el = slotRefs.current.get(entry.id);
      if (el) slotRects.push({ entry, rect: el.getBoundingClientRect() });
    }

    // 1. Center 56% overlap hit-test for stacking into folder (single item onto item or folder)
    if (!drag.isFolder) {
      for (const { entry, rect } of slotRects) {
        if (drag.source === "dock" && entry.id === drag.sourceEntryId) continue;
        const axisStart = isVertical ? rect.top : rect.left;
        const axisLen = isVertical ? rect.height : rect.width;
        const axisPos = isVertical ? y : x;
        const pad = axisLen * 0.22;
        const crossInside = isVertical
          ? x >= rect.left - 12 && x <= rect.right + 12
          : y >= rect.top - 12 && y <= rect.bottom + 12;
        if (crossInside && axisPos >= axisStart + pad && axisPos <= axisStart + axisLen - pad) {
          return {
            mode: "stack",
            targetEntryId: entry.id,
            targetName: entry.type === "folder" ? entry.name : entry.title,
            isFolder: entry.type === "folder",
          };
        }
      }
    }

    // 2. Otherwise compute insert / reorder slot index
    let insertIndex = list.length;
    let indicatorX = isVertical ? barRect.left + barRect.width / 2 : barRect.right - 64;
    let indicatorY = isVertical ? barRect.bottom - 64 : barRect.top + barRect.height / 2;

    if (slotRects.length > 0) {
      let found = false;
      for (let i = 0; i < slotRects.length; i++) {
        const { rect } = slotRects[i];
        const center = isVertical ? rect.top + rect.height / 2 : rect.left + rect.width / 2;
        const pos = isVertical ? y : x;
        if (pos < center) {
          insertIndex = list.findIndex(e => e.id === slotRects[i].entry.id);
          indicatorX = isVertical ? rect.left + rect.width / 2 : rect.left - 4;
          indicatorY = isVertical ? rect.top - 4 : rect.top + rect.height / 2;
          found = true;
          break;
        }
      }
      if (!found) {
        const last = slotRects[slotRects.length - 1].rect;
        insertIndex = list.length;
        indicatorX = isVertical ? last.left + last.width / 2 : last.right + 4;
        indicatorY = isVertical ? last.bottom + 4 : last.top + last.height / 2;
      }
    }

    return { mode: "insert", index: Math.max(0, insertIndex), indicatorX, indicatorY };
  }

  function applyDrop(drag: ActiveDragState, target: DropTarget) {
    const current = entriesRef.current;

    if (target.mode === "remove") {
      if (drag.source === "dock" && drag.sourceEntryId) {
        const next = current.filter(e => e.id !== drag.sourceEntryId);
        void persistEntries(next, `已从常用栏移除「${drag.isFolder ? drag.folderEntry?.name : drag.item.title}」`);
      } else if (drag.source === "folder-item" && drag.sourceFolderId) {
        const next = current.map(e => {
          if (e.type === "folder" && e.id === drag.sourceFolderId) {
            return { ...e, items: e.items.filter(it => it.resourceId !== drag.item.resourceId) };
          }
          return e;
        });
        void persistEntries(next, `已从文件夹移除「${drag.item.title}」`);
      }
      return;
    }

    if (target.mode === "none") {
      return;
    }

    // Check catalog duplicate before mutating
    if (drag.source === "catalog" && collectResourceIds(current).has(drag.item.resourceId)) {
      onToast(`「${drag.item.title}」已在当前常用栏中`);
      return;
    }

    // Build list with dragged entry removed from its original location
    let base: DockEntry[] = current.map(e =>
      e.type === "folder" ? { ...e, items: [...e.items] } : { ...e }
    );
    let movedEntry: DockEntry = drag.isFolder && drag.folderEntry
      ? { ...drag.folderEntry, items: [...drag.folderEntry.items] }
      : { type: "item", ...drag.item };
    let removedIndex = -1;

    if (drag.source === "dock" && drag.sourceEntryId) {
      removedIndex = base.findIndex(e => e.id === drag.sourceEntryId);
      if (removedIndex >= 0) {
        movedEntry = base[removedIndex];
        base.splice(removedIndex, 1);
      }
    } else if (drag.source === "folder-item" && drag.sourceFolderId) {
      base = base.map(e => {
        if (e.type === "folder" && e.id === drag.sourceFolderId) {
          return { ...e, items: e.items.filter(it => it.resourceId !== drag.item.resourceId) };
        }
        return e;
      });
    }

    if (target.mode === "stack" && !drag.isFolder) {
      const targetIdx = base.findIndex(e => e.id === target.targetEntryId);
      if (targetIdx < 0) return;
      const dest = base[targetIdx];
      if (dest.type === "folder") {
        dest.items = [...dest.items, drag.item];
        base[targetIdx] = dest;
        void persistEntries(base, `已将「${drag.item.title}」加入文件夹「${dest.name}」`);
      } else {
        const destItem: DockResourceItem = {
          id: dest.id,
          resourceId: dest.resourceId,
          title: dest.title,
          kind: dest.kind,
          icon: dest.icon,
          target: dest.target,
        };
        const newFolder: Extract<DockEntry, { type: "folder" }> = {
          type: "folder",
          id: `folder-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          name: "新文件夹",
          items: [destItem, drag.item],
        };
        base[targetIdx] = newFolder;
        void persistEntries(base, `已创建文件夹（${dest.title}、${drag.item.title}）`);
      }
      return;
    }

    if (target.mode === "insert") {
      let idx = target.index;
      if (removedIndex >= 0 && removedIndex < idx) idx -= 1;
      idx = Math.max(0, Math.min(base.length, idx));
      base.splice(idx, 0, movedEntry);
      const toast =
        drag.source === "catalog"
          ? `已将「${drag.item.title}」添加到常用栏`
          : drag.source === "folder-item"
          ? `已将「${drag.item.title}」移出文件夹`
          : undefined;
      void persistEntries(base, toast);
    }
  }

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const pending = pendingStartRef.current;
      if (pending && pending.pointerId === e.pointerId) {
        if (Math.hypot(e.clientX - pending.startX, e.clientY - pending.startY) >= 6) {
          const started: ActiveDragState = {
            source: pending.source,
            sourceEntryId: pending.sourceEntryId,
            sourceFolderId: pending.sourceFolderId,
            item: pending.item,
            isFolder: pending.isFolder,
            folderEntry: pending.folderEntry,
            x: e.clientX,
            y: e.clientY,
            pointerId: e.pointerId,
          };
          pendingStartRef.current = null;
          dragRef.current = started;
          setActiveDrag(started);
          const nextDrop = computeDropTarget(started, e.clientX, e.clientY);
          dropRef.current = nextDrop;
          setDropTarget(nextDrop);
        }
        return;
      }

      const active = dragRef.current;
      if (!active || active.pointerId !== e.pointerId) return;
      const updated = { ...active, x: e.clientX, y: e.clientY };
      dragRef.current = updated;
      setActiveDrag(updated);
      const nextDrop = computeDropTarget(updated, e.clientX, e.clientY);
      dropRef.current = nextDrop;
      setDropTarget(nextDrop);
    };

    const onUp = (e: PointerEvent) => {
      const pending = pendingStartRef.current;
      if (pending && pending.pointerId === e.pointerId) {
        pendingStartRef.current = null;
        pending.onClick();
        return;
      }

      const active = dragRef.current;
      if (!active || active.pointerId !== e.pointerId) return;
      const finalDrop = computeDropTarget(active, e.clientX, e.clientY);
      dragRef.current = null;
      dropRef.current = { mode: "none" };
      setActiveDrag(null);
      setDropTarget({ mode: "none" });
      applyDrop(active, finalDrop);
    };

    const onCancel = () => {
      pendingStartRef.current = null;
      dragRef.current = null;
      dropRef.current = { mode: "none" };
      setActiveDrag(null);
      setDropTarget({ mode: "none" });
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
    };
  }, [isVertical, scopeKey]);

  useEffect(() => {
    if (!drawerOpen && !openFolderId) return;
    const onDown = (e: PointerEvent) => {
      if (activeDrag || pendingStartRef.current) return;
      const target = e.target as Node;
      if (dockBarRef.current?.contains(target)) return;
      if (drawerRef.current?.contains(target)) return;
      if (folderPopRef.current?.contains(target)) return;
      setDrawerOpen(false);
      setOpenFolderId(null);
      setEditingFolderName(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDrawerOpen(false);
        setOpenFolderId(null);
        setEditingFolderName(false);
      }
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [drawerOpen, openFolderId, activeDrag]);

  function startPointerCandidate(
    e: ReactPointerEvent,
    cfg: Omit<NonNullable<typeof pendingStartRef.current>, "pointerId" | "startX" | "startY">
  ) {
    if (e.button !== 0) return;
    e.stopPropagation();
    pendingStartRef.current = {
      ...cfg,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
    };
  }

  function magnificationScale(el: HTMLElement | null): number {
    if (!dock.magnification || !hovered || cursorAxis == null || !el || activeDrag) return 1;
    const rect = el.getBoundingClientRect();
    const center = isVertical ? rect.top + rect.height / 2 : rect.left + rect.width / 2;
    const dist = Math.abs(cursorAxis - center);
    const radius = dock.iconSizePx * 2.4;
    if (dist >= radius) return 1;
    const t = 1 - dist / radius;
    return 1 + t * t * 0.34;
  }

  function quickAddCatalogItem(item: DockCatalogItem) {
    if (inDockIds.has(item.id)) {
      onToast(`「${item.title}」已在当前常用栏中`);
      return;
    }
    const dockItem = catalogItemToDockItem(item);
    void persistEntries([...entries, { type: "item", ...dockItem }], `已将「${item.title}」添加到常用栏`);
  }

  function commitFolderRename() {
    if (!openFolder) return;
    const nextName = folderNameDraft.trim() || "新文件夹";
    setEditingFolderName(false);
    if (nextName === openFolder.name) return;
    const next = entries.map(e =>
      e.type === "folder" && e.id === openFolder.id ? { ...e, name: nextName } : e
    );
    void persistEntries(next);
  }

  function removeItemFromFolder(folderId: string, resourceId: string, title: string) {
    const next = entries.map(e => {
      if (e.type === "folder" && e.id === folderId) {
        return { ...e, items: e.items.filter(it => it.resourceId !== resourceId) };
      }
      return e;
    });
    void persistEntries(next, `已从文件夹移除「${title}」`);
  }

  const filteredCatalog = useMemo(() => {
    const list = catalog?.items ?? [];
    const q = catalogSearch.trim().toLowerCase();
    return list.filter(it => {
      if (catalogGroup !== "all") {
        const ids = it.groupId.split(",").map(s => s.trim());
        if (!ids.includes(catalogGroup)) return false;
      }
      if (!q) return true;
      return (
        it.title.toLowerCase().includes(q) ||
        it.subtitle.toLowerCase().includes(q) ||
        it.target.toLowerCase().includes(q)
      );
    });
  }, [catalog, catalogGroup, catalogSearch]);

  if (!dock.enabled) return null;

  const isRevealed =
    !dock.autoHide || hovered || drawerOpen || !!openFolderId || !!activeDrag;
  const iconPx = Math.max(36, Math.min(72, dock.iconSizePx || 48));
  const glyphPx = Math.round(iconPx * 0.56);
  const hasSystemItems = dock.showThisPc || dock.showRecycleBin;

  const drawerStyle: CSSProperties = (() => {
    const offset = iconPx + 36;
    if (dock.position === "top") {
      return { top: offset, left: "50%", transform: "translateX(-50%)" };
    }
    if (dock.position === "left") {
      return { left: offset, top: "50%", transform: "translateY(-50%)" };
    }
    if (dock.position === "right") {
      return { right: offset, top: "50%", transform: "translateY(-50%)" };
    }
    return { bottom: offset, left: "50%", transform: "translateX(-50%)" };
  })();

  const folderPopoverStyle: CSSProperties = (() => {
    const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
    const vh = typeof window !== "undefined" ? window.innerHeight : 720;
    const popW = 286;
    if (!folderAnchor) {
      return { bottom: iconPx + 38, left: Math.max(16, (vw - popW) / 2), width: popW };
    }
    if (dock.position === "bottom") {
      const left = Math.max(16, Math.min(vw - popW - 16, folderAnchor.left + folderAnchor.width / 2 - popW / 2));
      return { bottom: vh - folderAnchor.top + 14, left, width: popW };
    }
    if (dock.position === "top") {
      const left = Math.max(16, Math.min(vw - popW - 16, folderAnchor.left + folderAnchor.width / 2 - popW / 2));
      return { top: folderAnchor.bottom + 14, left, width: popW };
    }
    if (dock.position === "left") {
      const top = Math.max(16, Math.min(vh - 280, folderAnchor.top + folderAnchor.height / 2 - 120));
      return { left: folderAnchor.right + 14, top, width: popW };
    }
    const top = Math.max(16, Math.min(vh - 280, folderAnchor.top + folderAnchor.height / 2 - 120));
    return { right: vw - folderAnchor.left + 14, top, width: popW };
  })();

  const ghostLabel =
    dropTarget.mode === "remove"
      ? "松开以从常用栏移除"
      : dropTarget.mode === "stack"
      ? dropTarget.isFolder
        ? `松开以加入文件夹「${dropTarget.targetName}」`
        : "松开以创建文件夹"
      : activeDrag?.source === "catalog"
      ? `添加到常用栏：${activeDrag.item.title}`
      : activeDrag?.isFolder
      ? activeDrag.folderEntry?.name
      : activeDrag?.item.title;

  return (
    <>
      <div
        className={
          `d0-dock-zone pos-${dock.position}` +
          (dock.autoHide ? " is-autohide" : "") +
          (isRevealed ? " is-revealed" : "")
        }
        style={{ "--dock-icon-px": `${iconPx}px` } as CSSProperties}
        onPointerDown={e => e.stopPropagation()}
        onContextMenu={e => e.stopPropagation()}
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={() => {
          setHovered(false);
          setCursorAxis(null);
        }}
        onPointerMove={e => setCursorAxis(isVertical ? e.clientY : e.clientX)}
      >
        {dock.autoHide && !isRevealed && <div className="d0-dock-edge-handle" aria-hidden="true" />}

        <div ref={dockBarRef} className={`d0-dock-bar pos-${dock.position}`} role="toolbar" aria-label="Orbit Dock 常用栏">
          {dock.showThisPc && (
            <button
              type="button"
              className="d0-dock-slot"
              data-dock-system="thisPc"
              aria-label="此电脑"
              onClick={() => openSystemFolder("thisPc")}
            >
              <span className="d0-dock-tile system">
                <ThisPcGlyph size={Math.round(iconPx * 0.7)} />
              </span>
              <span className="d0-dock-tooltip">此电脑</span>
            </button>
          )}

          {dock.showRecycleBin && (
            <button
              type="button"
              className="d0-dock-slot"
              data-dock-system="recycleBin"
              aria-label="回收站"
              onClick={() => openSystemFolder("recycleBin")}
            >
              <span className="d0-dock-tile system">
                <RecycleBinGlyph size={Math.round(iconPx * 0.7)} />
              </span>
              <span className="d0-dock-tooltip">回收站</span>
            </button>
          )}

          {hasSystemItems && <div className="d0-dock-sep" aria-hidden="true" />}

          {entries.map(entry => {
            const isStackTarget =
              dropTarget.mode === "stack" && dropTarget.targetEntryId === entry.id;
            const isDraggingSelf =
              activeDrag?.source === "dock" && activeDrag.sourceEntryId === entry.id;
            const el = slotRefs.current.get(entry.id) ?? null;
            const scale = magnificationScale(el);
            const tileStyle: CSSProperties = {
              transform: scale > 1.005 ? `scale(${scale.toFixed(3)})` : undefined,
              opacity: isDraggingSelf ? 0.32 : 1,
            };

            if (entry.type === "folder") {
              return (
                <button
                  key={entry.id}
                  ref={node => {
                    if (node) slotRefs.current.set(entry.id, node);
                    else slotRefs.current.delete(entry.id);
                  }}
                  type="button"
                  data-dock-entry-id={entry.id}
                  data-dock-entry-type="folder"
                  aria-label={entry.name}
                  className={
                    "d0-dock-slot" +
                    (isStackTarget ? " is-stack-target" : "") +
                    (openFolderId === entry.id ? " is-open" : "")
                  }
                  style={tileStyle}
                  onPointerDown={e =>
                    startPointerCandidate(e, {
                      source: "dock",
                      sourceEntryId: entry.id,
                      item: entry.items[0],
                      isFolder: true,
                      folderEntry: entry,
                      onClick: () => {
                        const rect = slotRefs.current.get(entry.id)?.getBoundingClientRect() ?? null;
                        setDrawerOpen(false);
                        setEditingFolderName(false);
                        setFolderNameDraft(entry.name);
                        setFolderAnchor(rect);
                        setOpenFolderId(prev => (prev === entry.id ? null : entry.id));
                      },
                    })
                  }
                >
                  <span className="d0-dock-tile folder">
                    <span className="d0-dock-folder-mini">
                      {entry.items.slice(0, 4).map(sub => (
                        <span key={sub.resourceId} className="d0-dock-folder-cell">
                          <DockGlyph icon={sub.icon} kind={sub.kind} size={Math.max(10, Math.round(iconPx * 0.24))} />
                        </span>
                      ))}
                    </span>
                    <span className="d0-dock-folder-count">{entry.items.length}</span>
                  </span>
                  <span className="d0-dock-tooltip">{entry.name}</span>
                </button>
              );
            }

            return (
              <button
                key={entry.id}
                ref={node => {
                  if (node) slotRefs.current.set(entry.id, node);
                  else slotRefs.current.delete(entry.id);
                }}
                type="button"
                data-dock-entry-id={entry.id}
                data-dock-entry-type="item"
                aria-label={entry.title}
                className={"d0-dock-slot" + (isStackTarget ? " is-stack-target" : "")}
                style={tileStyle}
                onPointerDown={e =>
                  startPointerCandidate(e, {
                    source: "dock",
                    sourceEntryId: entry.id,
                    item: entry,
                    isFolder: false,
                    onClick: () => launchResource(entry),
                  })
                }
              >
                <span className="d0-dock-tile">
                  <DockGlyph icon={entry.icon} kind={entry.kind} size={glyphPx} />
                </span>
                <span className="d0-dock-tooltip">{entry.title}</span>
              </button>
            );
          })}

          {entries.length > 0 && <div className="d0-dock-sep" aria-hidden="true" />}

          <button
            type="button"
            className={"d0-dock-slot" + (drawerOpen ? " is-open" : "")}
            data-dock-expand="true"
            aria-label="展开资源卡片目录"
            aria-expanded={drawerOpen}
            onClick={toggleDrawer}
          >
            <span className="d0-dock-tile expand">
              <LayoutGrid size={Math.round(iconPx * 0.46)} strokeWidth={1.9} />
            </span>
            <span className="d0-dock-tooltip">资源卡片目录</span>
          </button>
        </div>
      </div>

      {/* Insertion indicator line while dragging */}
      {activeDrag && dropTarget.mode === "insert" && (
        <div
          className={`d0-dock-insert-bar ${isVertical ? "vertical" : "horizontal"}`}
          style={{
            left: dropTarget.indicatorX,
            top: dropTarget.indicatorY,
          }}
        />
      )}

      {/* Folder popover */}
      {openFolder && (
        <div
          ref={folderPopRef}
          className="d0-dock-folder-popover"
          style={folderPopoverStyle}
          role="dialog"
          aria-label={openFolder.name}
          onPointerDown={e => e.stopPropagation()}
          onContextMenu={e => e.stopPropagation()}
        >
          <div className="d0-dock-folder-head">
            {editingFolderName ? (
              <input
                className="d0-dock-folder-input"
                value={folderNameDraft}
                autoFocus
                onChange={e => setFolderNameDraft(e.target.value)}
                onKeyDown={e => {
                  if (e.key === "Enter") commitFolderRename();
                  if (e.key === "Escape") setEditingFolderName(false);
                }}
                onBlur={commitFolderRename}
              />
            ) : (
              <button
                type="button"
                className="d0-dock-folder-title-btn"
                title="点击重命名文件夹"
                onClick={() => {
                  setFolderNameDraft(openFolder.name);
                  setEditingFolderName(true);
                }}
              >
                {openFolder.name}
              </button>
            )}
            <button
              type="button"
              className="d0-dock-icon-close"
              aria-label="关闭文件夹"
              onClick={() => setOpenFolderId(null)}
            >
              <X size={14} />
            </button>
          </div>
          <div className="d0-dock-folder-grid">
            {openFolder.items.map(sub => (
              <div
                key={sub.resourceId}
                className="d0-dock-folder-item"
                onPointerDown={e =>
                  startPointerCandidate(e, {
                    source: "folder-item",
                    sourceFolderId: openFolder.id,
                    item: sub,
                    isFolder: false,
                    onClick: () => {
                      setOpenFolderId(null);
                      launchResource(sub);
                    },
                  })
                }
              >
                <span className="d0-dock-folder-item-icon">
                  <DockGlyph icon={sub.icon} kind={sub.kind} size={24} />
                </span>
                <span className="d0-dock-folder-item-name" title={sub.title}>
                  {sub.title}
                </span>
                <button
                  type="button"
                  className="d0-dock-folder-item-del"
                  title="从文件夹移除"
                  onPointerDown={e => e.stopPropagation()}
                  onClick={e => {
                    e.stopPropagation();
                    removeItemFromFolder(openFolder.id, sub.resourceId, sub.title);
                  }}
                >
                  <X size={11} />
                </button>
              </div>
            ))}
          </div>
          <div className="d0-dock-folder-hint">拖动图标到栏上可移出，拖远可移除</div>
        </div>
      )}

      {/* OrbitStart Resource Card Directory Drawer */}
      {drawerOpen && (
        <div
          ref={drawerRef}
          className="d0-dock-drawer"
          style={drawerStyle}
          role="dialog"
          aria-label="OrbitStart 资源卡片目录"
          onPointerDown={e => e.stopPropagation()}
          onContextMenu={e => e.stopPropagation()}
        >
          <div className="d0-dock-drawer-head">
            <div>
              <strong>OrbitStart 资源卡片目录</strong>
              <span>拖拽卡片到常用栏即可添加，原资源卡片不会移动或删除</span>
            </div>
            <div className="d0-row">
              <button
                type="button"
                className="d0-dock-icon-close"
                aria-label="刷新资源目录"
                onClick={() => void loadCatalog()}
              >
                <RefreshCw size={14} />
              </button>
              <button
                type="button"
                className="d0-dock-icon-close"
                aria-label="关闭资源目录"
                onClick={() => setDrawerOpen(false)}
              >
                <X size={15} />
              </button>
            </div>
          </div>

          <div className="d0-dock-drawer-tools">
            <div className="d0-dock-search">
              <Search size={14} />
              <input
                value={catalogSearch}
                onChange={e => setCatalogSearch(e.target.value)}
                placeholder="搜索资源卡片…"
              />
            </div>
            <div className="d0-dock-groups">
              <button
                type="button"
                className={catalogGroup === "all" ? "active" : ""}
                onClick={() => setCatalogGroup("all")}
              >
                全部 ({catalog?.items.length ?? 0})
              </button>
              {(catalog?.groups ?? []).map(g => (
                <button
                  key={g.id}
                  type="button"
                  className={catalogGroup === g.id ? "active" : ""}
                  onClick={() => setCatalogGroup(g.id)}
                >
                  {g.title}
                </button>
              ))}
            </div>
          </div>

          <div className="d0-dock-drawer-body">
            {catalogLoading && <div className="d0-dock-empty">正在读取 OrbitStart 资源卡片…</div>}
            {catalogError && <div className="d0-dock-empty error">读取失败：{catalogError}</div>}
            {!catalogLoading && !catalogError && filteredCatalog.length === 0 && (
              <div className="d0-dock-empty">没有匹配的资源卡片</div>
            )}
            {!catalogLoading && !catalogError && filteredCatalog.length > 0 && (
              <div className="d0-dock-card-grid">
                {filteredCatalog.map(item => {
                  const alreadyInDock = inDockIds.has(item.id);
                  return (
                    <div
                      key={item.id}
                      data-catalog-card={item.id}
                      className={"d0-dock-card" + (alreadyInDock ? " in-dock" : "")}
                      title={`${item.title}\n拖到常用栏添加（原卡片保持不变）`}
                      onPointerDown={e =>
                        startPointerCandidate(e, {
                          source: "catalog",
                          item: catalogItemToDockItem(item),
                          isFolder: false,
                          onClick: () => {},
                        })
                      }
                    >
                      <span className="d0-dock-card-icon">
                        <DockGlyph icon={item.icon} kind={item.kind} size={22} />
                      </span>
                      <div className="d0-dock-card-info">
                        <div className="d0-dock-card-title">{item.title}</div>
                        <div className="d0-dock-card-sub">
                          <span>{kindLabel(item.kind)}</span>
                          {alreadyInDock && <span className="d0-dock-card-badge">已在栏中</span>}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="d0-dock-card-add"
                        aria-label={`添加 ${item.title} 到常用栏`}
                        disabled={alreadyInDock}
                        onPointerDown={e => e.stopPropagation()}
                        onClick={e => {
                          e.stopPropagation();
                          quickAddCatalogItem(item);
                        }}
                      >
                        <Plus size={13} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Floating pointer drag ghost + stack / remove prompt */}
      {activeDrag && (
        <div
          className={
            "d0-dock-drag-ghost" +
            (dropTarget.mode === "remove" ? " is-remove" : "") +
            (dropTarget.mode === "stack" ? " is-stack" : "")
          }
          style={{ left: activeDrag.x, top: activeDrag.y }}
          data-dock-remove-hint={dropTarget.mode === "remove" ? "true" : undefined}
          data-dock-stack-hint={dropTarget.mode === "stack" ? "true" : undefined}
        >
          <span className="d0-dock-ghost-icon">
            {dropTarget.mode === "remove" ? (
              <Trash2 size={20} />
            ) : (
              <DockGlyph icon={activeDrag.item.icon} kind={activeDrag.item.kind} size={22} />
            )}
          </span>
          <span className="d0-dock-ghost-label">{ghostLabel}</span>
        </div>
      )}
    </>
  );
}
