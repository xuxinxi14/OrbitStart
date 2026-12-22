import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { emitTo, listen } from "@tauri-apps/api/event";
import { ArrowLeftRight, Check, Copy, FolderInput, FolderOpen } from "lucide-react";
import {
  cellKey,
  cellToXY,
  DEFAULT_DOCK_SETTINGS,
  DEFAULT_MONITOR_SETTINGS,
  DEFAULT_SETTINGS,
  DEFAULT_TODO_SETTINGS,
  formatBytes,
  gridDimensions,
  ICON_SIZE_ORDER,
  ICON_SIZE_SPECS,
  iconSizeCssVars,
  itemBadge,
  snapToNearestFreeCell,
  useLabState,
  type ConflictPolicy,
  type DeleteItemFailure,
  type DeleteItemsReport,
  type DesktopItemView,
  type DesktopMeta,
  type DesktopMonitorSettings,
  type DesktopTodoSettings,
  type DragOutResult,
  type DragOverPayload,
  type DropConflictPayload,
  type LabSettings,
  type RecentDownloadEntry,
  type TransferMode,
  type TransferProgressPayload,
  type WallpaperImagePayload,
} from "./types";
import { OrbitDesktopOrb } from "./OrbitDesktopOrb";
import { OrbitDock } from "./OrbitDock";
import { DesktopTodoWidget } from "./DesktopTodoWidget";
import { DesktopSystemMonitor } from "./DesktopSystemMonitor";
import { QuickMigrateModal } from "./QuickMigrateModal";
import { DesktopMigrateFolderModal } from "./DesktopMigrateFolderModal";

const CLIPBOARD_STORAGE_KEY = "orbitstart.fileDesktop.clipboardPaths";

export function DesktopView() {
  const { state, refresh } = useLabState();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [directDragOut, setDirectDragOut] = useState(false);
  const [toast, setToast] = useState("");
  const [dragOver, setDragOver] = useState<DragOverPayload | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; item: DesktopItemView | null } | null>(null);
  const [marquee, setMarquee] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const [localOffsets, setLocalOffsets] = useState<Record<string, { x: number; y: number }>>({});
  const [gridPreviews, setGridPreviews] = useState<{ x: number; y: number }[]>([]);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [wpImageUrl, setWpImageUrl] = useState<string | null>(null);
  const [conflictPrompt, setConflictPrompt] = useState<DropConflictPayload | null>(null);
  const [transfer, setTransfer] = useState<TransferProgressPayload | null>(null);
  const [permDelete, setPermDelete] = useState<{
    desktopId: string;
    desktopName: string;
    confirmToken: string | null;
    items: DeleteItemFailure[];
  } | null>(null);
  const [downloadsOpen, setDownloadsOpen] = useState(false);
  const [downloads, setDownloads] = useState<RecentDownloadEntry[]>([]);
  const [dlSelected, setDlSelected] = useState<Set<string>>(new Set());
  const [dlLoading, setDlLoading] = useState(false);
  const [quickMigrateOpen, setQuickMigrateOpen] = useState(false);
  const [migratingDesktop, setMigratingDesktop] = useState<DesktopMeta | null>(null);
  const [pathCopied, setPathCopied] = useState(false);
  const pathCopyTimerRef = useRef<number>(0);

  const canvasRef = useRef<HTMLDivElement>(null);
  const toastTimerRef = useRef<number>(0);
  const wpCacheRef = useRef<Map<string, string | null>>(new Map());
  const renameInputRef = useRef<HTMLInputElement>(null);
  const activeDesktopIdRef = useRef<string>("");
  activeDesktopIdRef.current = state?.activeDesktopId ?? "";

  const settings = state?.settings ?? DEFAULT_SETTINGS;
  const isGridMode = settings.layoutMode === "grid";
  const iconSpec = ICON_SIZE_SPECS[settings.iconSize] ?? ICON_SIZE_SPECS.medium;
  const items = state?.items ?? [];
  const activeDesktop = state?.desktops.find(d => d.id === state.activeDesktopId);
  const activeWp = state?.activeWallpaper;
  const weActive = !!state?.weActive?.active;

  function showToast(msg: string) {
    setToast(msg);
    window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(""), 2600);
  }

  // Load & cache active desktop's independent wallpaper image on demand.
  useEffect(() => {
    const key = activeWp?.imageKey;
    const deskId = state?.activeDesktopId;
    if (!activeWp || !key || activeWp.source === "solid") {
      setWpImageUrl(null);
      return;
    }
    if (wpCacheRef.current.has(key)) {
      setWpImageUrl(wpCacheRef.current.get(key) ?? null);
      return;
    }
    let cancelled = false;
    void invoke<WallpaperImagePayload>("d0_get_wallpaper_image", { desktopId: deskId || null })
      .then(res => {
        if (wpCacheRef.current.size > 16) wpCacheRef.current.clear();
        wpCacheRef.current.set(res.imageKey, res.dataUrl);
        if (!cancelled && res.imageKey === key) {
          setWpImageUrl(res.dataUrl);
        }
      })
      .catch(() => {
        if (!cancelled) setWpImageUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeWp?.imageKey, activeWp?.source, state?.activeDesktopId]);

  useEffect(() => {
    const offToast = listen<string>("d0://toast", event => showToast(event.payload));
    const offDragOver = listen<DragOverPayload>("d0://drag-over", event => {
      setDragOver(event.payload.active ? event.payload : null);
    });
    const offConflict = listen<DropConflictPayload>("d0://drop-conflict", event => {
      setConflictPrompt(event.payload);
    });
    const offProgress = listen<TransferProgressPayload>("d0://transfer-progress", event => {
      setTransfer(prev => {
        if (event.payload.items.length === 0 && prev && prev.jobId === event.payload.jobId) {
          return { ...prev, ...event.payload, items: prev.items };
        }
        return event.payload;
      });
    });
    return () => {
      window.clearTimeout(toastTimerRef.current);
      window.clearTimeout(pathCopyTimerRef.current);
      void offToast.then(fn => fn()).catch(() => {});
      void offDragOver.then(fn => fn()).catch(() => {});
      void offConflict.then(fn => fn()).catch(() => {});
      void offProgress.then(fn => fn()).catch(() => {});
    };
  }, []);

  useEffect(() => {
    setSelected(new Set());
    setLocalOffsets({});
    setGridPreviews([]);
    setMenu(null);
    setRenamingId(null);
    setPermDelete(null);
    setConflictPrompt(null);
  }, [state?.activeDesktopId]);

  useEffect(() => {
    if (renamingId) {
      window.setTimeout(() => {
        renameInputRef.current?.focus();
        const dot = renameDraft.lastIndexOf(".");
        if (dot > 0) renameInputRef.current?.setSelectionRange(0, dot);
        else renameInputRef.current?.select();
      }, 15);
    }
  }, [renamingId]);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [menu]);

  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey || e.deltaY === 0) return;
      e.preventDefault();
      const idx = ICON_SIZE_ORDER.indexOf(settings.iconSize);
      const nextIdx = Math.max(0, Math.min(ICON_SIZE_ORDER.length - 1, idx + (e.deltaY < 0 ? 1 : -1)));
      if (nextIdx === idx) return;
      const nextSize = ICON_SIZE_ORDER[nextIdx];
      updateSetting({ iconSize: nextSize });
      showToast(`图标大小：${ICON_SIZE_SPECS[nextSize].label}`);
    };
    window.addEventListener("wheel", onWheel, { passive: false });
    return () => window.removeEventListener("wheel", onWheel);
  }, [settings.iconSize]);

  async function deleteSelectedItems(
    ids: string[],
    allowPermanent = false,
    expectedDesktopId?: string,
    confirmToken?: string | null
  ) {
    const originDesktopId = expectedDesktopId ?? state?.activeDesktopId ?? "";
    const originDesktopName =
      state?.desktops.find(d => d.id === originDesktopId)?.name ?? originDesktopId;
    if (!originDesktopId || ids.length === 0) return;
    if (allowPermanent && originDesktopId !== activeDesktopIdRef.current) {
      setPermDelete(null);
      showToast("已切换到其他桌面，旧的永久删除确认已取消");
      return;
    }
    try {
      const report = await invoke<DeleteItemsReport>(
        "d0_delete_items",
        allowPermanent
          ? {
              desktopId: originDesktopId,
              itemIds: ids,
              allowPermanent: true,
              confirmToken: confirmToken ?? null,
            }
          : {
              desktopId: originDesktopId,
              itemIds: ids,
              allowPermanent: false,
            }
      );
      if (activeDesktopIdRef.current !== originDesktopId) {
        // Ignore stale delete responses after switching to another desktop.
        return;
      }
      setSelected(new Set());
      const needPerm = report.failed.filter(f => f.needsPermanentConfirm);
      if (needPerm.length > 0 && !allowPermanent) {
        setPermDelete({
          desktopId: report.desktopId ?? originDesktopId,
          desktopName: originDesktopName,
          confirmToken: report.permanentConfirmToken ?? null,
          items: needPerm,
        });
      } else if (report.failed.length > 0) {
        showToast(`部分项目删除失败: ${report.failed[0].error}`);
      }
    } catch (e) {
      if (activeDesktopIdRef.current === originDesktopId) {
        showToast(`删除失败: ${e}`);
      }
    }
  }

  function startRename(item: DesktopItemView) {
    setMenu(null);
    setRenamingId(item.id);
    setRenameDraft(item.name);
  }

  async function commitRename(item: DesktopItemView) {
    const nextName = renameDraft.trim();
    setRenamingId(null);
    if (!nextName || nextName === item.name || !state?.activeDesktopId) return;
    try {
      const updatedId = await invoke<string>("d0_rename_item", {
        desktopId: state.activeDesktopId,
        itemId: item.id,
        newName: nextName,
      });
      setSelected(new Set([updatedId]));
      showToast(`已重命名为「${nextName}」`);
    } catch (e) {
      showToast(`重命名失败: ${e}`);
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (renamingId || conflictPrompt || downloadsOpen || permDelete || quickMigrateOpen || migratingDesktop) {
        if (e.key === "Escape") {
          setRenamingId(null);
          setConflictPrompt(null);
          setDownloadsOpen(false);
          setPermDelete(null);
          setQuickMigrateOpen(false);
          setMigratingDesktop(null);
        }
        return;
      }
      if (e.key === "Escape") {
        setMenu(null);
        setSelected(new Set());
        if (state?.hostMode === "tempOverlay") {
          void invoke("d0_set_host_mode", { mode: "bottomLayer" }).catch(() => {});
        }
      } else if (e.key === "F2" && selected.size === 1) {
        const onlyId = Array.from(selected)[0];
        const target = items.find(it => it.id === onlyId);
        if (target) {
          e.preventDefault();
          startRename(target);
        }
      } else if (e.key === "Delete" && selected.size > 0) {
        e.preventDefault();
        void deleteSelectedItems(Array.from(selected), false);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        setSelected(new Set(items.map(it => it.id)));
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c" && selected.size > 0) {
        const paths = items.filter(it => selected.has(it.id) && !it.isRef).map(it => it.path);
        if (paths.length > 0) {
          localStorage.setItem(CLIPBOARD_STORAGE_KEY, JSON.stringify(paths));
          showToast(`已复制 ${paths.length} 个文件（可 Ctrl+V 粘贴到任意桌面）`);
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v" && state?.activeDesktopId) {
        try {
          const raw = localStorage.getItem(CLIPBOARD_STORAGE_KEY);
          const paths = raw ? (JSON.parse(raw) as string[]) : [];
          if (paths.length > 0) {
            void invoke("d0_start_file_transfer", {
              desktopId: state.activeDesktopId,
              paths,
              dropX: 40,
              dropY: 40,
              mode: "copy",
              conflictPolicy: "keepBoth",
            }).catch(err => showToast(`粘贴失败: ${err}`));
          }
        } catch {
          // ignore invalid clipboard payload
        }
      } else if (e.key === "F5") {
        e.preventDefault();
        void invoke("d0_rescan_desktop").then(() => showToast("已刷新桌面"));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [renamingId, conflictPrompt, downloadsOpen, permDelete, quickMigrateOpen, migratingDesktop, selected, items, state?.hostMode, state?.activeDesktopId]);

  const bgClass = `d0-desktop bg-${activeWp?.position ?? "fill"}${weActive ? " we-passthrough" : ""}`;
  const bgStyle: CSSProperties = {
    ...iconSizeCssVars(settings.iconSize),
    ...(weActive
      ? { backgroundColor: "rgba(0, 0, 0, 0.004)" }
      : activeWp?.source === "solid"
      ? { backgroundColor: activeWp.backgroundColor ?? "#0f172a" }
      : wpImageUrl
      ? { backgroundColor: activeWp?.backgroundColor ?? "#0f172a", backgroundImage: `url("${wpImageUrl}")` }
      : { backgroundColor: activeWp?.backgroundColor ?? "#0f172a" }),
  };

  function getCanvasMetrics() {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (rect && rect.width > 0 && rect.height > 0) {
      return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
    }
    return { left: 0, top: 44, width: window.innerWidth, height: Math.max(200, window.innerHeight - 44) };
  }

  function computeGridTargets(
    dragIds: string[],
    originMap: Map<string, { x: number; y: number }>,
    dx: number,
    dy: number
  ) {
    const { width, height } = getCanvasMetrics();
    const [maxCols, maxRows] = gridDimensions(settings, width, height);
    const dragSet = new Set(dragIds);
    const occupied = new Set<string>();
    for (const item of items) {
      if (dragSet.has(item.id)) continue;
      const cell = snapToNearestFreeCell(item.x, item.y, occupied, maxCols, maxRows, settings);
      occupied.add(cellKey(cell[0], cell[1]));
    }
    const requested = dragIds
      .map(id => {
        const base = originMap.get(id)!;
        return { id, x: base.x + dx, y: base.y + dy };
      })
      .sort((a, b) => a.x - b.x || a.y - b.y || a.id.localeCompare(b.id));

    const result: Record<string, { x: number; y: number }> = {};
    const previews: { x: number; y: number }[] = [];
    for (const req of requested) {
      const [col, row] = snapToNearestFreeCell(req.x, req.y, occupied, maxCols, maxRows, settings);
      occupied.add(cellKey(col, row));
      const pos = cellToXY(col, row, settings);
      result[req.id] = pos;
      previews.push(pos);
    }
    return { result, previews };
  }

  function handleCanvasPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (
      e.button !== 0 ||
      (e.target as Element).closest(".d0-icon, .d0-hud-wrap, .d0-path-bar, .d0-todo-widget, .d0-sysmon-widget, .d0-qm-backdrop, .d0-context-menu, .d0-modal-backdrop, .d0-transfer-card, .d0-offline-banner")
    ) {
      return;
    }
    setMenu(null);
    setRenamingId(null);
    const { left: cLeft, top: cTop } = getCanvasMetrics();
    const startX = e.clientX - cLeft;
    const startY = e.clientY - cTop;
    setSelected(new Set());
    setMarquee({ x1: startX, y1: startY, x2: startX, y2: startY });

    const onMove = (ev: PointerEvent) => {
      const curX = ev.clientX - cLeft;
      const curY = ev.clientY - cTop;
      setMarquee({ x1: startX, y1: startY, x2: curX, y2: curY });
      const minX = Math.min(startX, curX);
      const maxX = Math.max(startX, curX);
      const minY = Math.min(startY, curY);
      const maxY = Math.max(startY, curY);
      const hit = new Set<string>();
      for (const item of items) {
        if (
          item.x < maxX &&
          item.x + iconSpec.tileW > minX &&
          item.y < maxY &&
          item.y + iconSpec.previewH > minY
        ) {
          hit.add(item.id);
        }
      }
      setSelected(hit);
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setMarquee(null);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  function handleIconPointerDown(e: ReactPointerEvent<HTMLDivElement>, item: DesktopItemView) {
    if (e.button !== 0 || !e.isPrimary || renamingId === item.id) return;
    e.stopPropagation();
    setMenu(null);

    const nextSel = new Set(selected);
    if (e.ctrlKey || e.metaKey) {
      if (nextSel.has(item.id)) nextSel.delete(item.id);
      else nextSel.add(item.id);
      setSelected(nextSel);
      return;
    }
    if (!nextSel.has(item.id)) {
      nextSel.clear();
      nextSel.add(item.id);
      setSelected(nextSel);
    }

    const dragIds = Array.from(nextSel);
    const dragPaths = items.filter(it => nextSel.has(it.id)).map(it => it.path);
    const startX = e.clientX;
    const startY = e.clientY;
    const originMap = new Map(items.map(it => [it.id, { x: it.x, y: it.y }]));
    let moved = false;
    let handedOff = false;
    let checkingExternal = false;

    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };

    const triggerNativeDrag = () => {
      if (handedOff) return;
      handedOff = true;
      cleanup();
      setLocalOffsets({});
      setGridPreviews([]);
      void invoke<DragOutResult>("d0_start_native_drag", {
        paths: dragPaths,
        allowMove: false,
        hideOnLeave: false,
      })
        .then(res => {
          showToast(`原生拖出: ${res.outcome} (${res.effect})`);
          void refresh();
        })
        .catch(err => showToast(`拖出失败: ${err}`));
    };

    const onMove = (ev: PointerEvent) => {
      if (handedOff) return;
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!moved && Math.hypot(dx, dy) < 6) return;
      moved = true;

      if (directDragOut) {
        triggerNativeDrag();
        return;
      }

      const { width: cWidth, height: cHeight } = getCanvasMetrics();
      const patch: Record<string, { x: number; y: number }> = {};
      for (const id of dragIds) {
        const base = originMap.get(id);
        if (!base) continue;
        patch[id] = {
          x: Math.max(8, Math.min(cWidth - iconSpec.tileW - 8, base.x + dx)),
          y: Math.max(8, Math.min(cHeight - iconSpec.previewH - 8, base.y + dy)),
        };
      }
      setLocalOffsets(patch);

      if (isGridMode) {
        setGridPreviews(computeGridTargets(dragIds, originMap, dx, dy).previews);
      } else {
        setGridPreviews([]);
      }

      if (!checkingExternal) {
        checkingExternal = true;
        void invoke<boolean>("d0_is_cursor_over_other_window")
          .then(overOther => {
            checkingExternal = false;
            if (overOther && !handedOff) triggerNativeDrag();
          })
          .catch(() => {
            checkingExternal = false;
          });
      }
    };

    const onUp = (ev: PointerEvent) => {
      cleanup();
      setGridPreviews([]);
      if (!moved || handedOff) return;
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      const { width: cWidth, height: cHeight } = getCanvasMetrics();
      const positions = isGridMode
        ? computeGridTargets(dragIds, originMap, dx, dy).result
        : Object.fromEntries(
            dragIds.map(id => {
              const base = originMap.get(id)!;
              return [
                id,
                {
                  x: Math.max(8, Math.min(cWidth - iconSpec.tileW - 8, base.x + dx)),
                  y: Math.max(8, Math.min(cHeight - iconSpec.previewH - 8, base.y + dy)),
                },
              ];
            })
          );
      setLocalOffsets({});
      void invoke("d0_save_icon_positions", {
        desktopId: state?.activeDesktopId,
        positions,
        viewportW: cWidth,
        viewportH: cHeight,
      }).catch(err => showToast(`保存坐标失败: ${err}`));
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  function handleContextMenu(e: ReactMouseEvent, item: DesktopItemView | null) {
    e.preventDefault();
    e.stopPropagation();
    if (item && !selected.has(item.id)) {
      setSelected(new Set([item.id]));
    }
    setMenu({
      x: Math.min(e.clientX, window.innerWidth - 230),
      y: Math.min(e.clientY, window.innerHeight - 360),
      item,
    });
  }

  function updateSetting(
    patch: Partial<Pick<LabSettings, "layoutMode" | "iconSize" | "autoHideTaskbar" | "autoHideHud" | "orbMode">> & {
      todo?: Partial<DesktopTodoSettings> & { resetPosition?: boolean };
      monitor?: Partial<DesktopMonitorSettings> & { resetPosition?: boolean };
    }
  ) {
    void invoke("d0_update_settings", {
      patch,
      viewportW: window.innerWidth,
      viewportH: window.innerHeight,
    }).catch(err => showToast(String(err)));
  }

  async function openRecentDownloads() {
    setDownloadsOpen(true);
    setDlLoading(true);
    setDlSelected(new Set());
    try {
      const list = await invoke<RecentDownloadEntry[]>("d0_list_recent_downloads", { limit: 40 });
      setDownloads(list);
    } catch (e) {
      showToast(`读取下载目录失败: ${e}`);
    } finally {
      setDlLoading(false);
    }
  }

  async function importSelectedDownloads(mode: TransferMode) {
    if (!state?.activeDesktopId || dlSelected.size === 0) return;
    const paths = Array.from(dlSelected);
    setDownloadsOpen(false);
    await invoke("d0_start_file_transfer", {
      desktopId: state.activeDesktopId,
      paths,
      dropX: 40,
      dropY: 48,
      mode,
      conflictPolicy: "keepBoth",
    }).catch(e => showToast(`导入失败: ${e}`));
  }

  async function resolveConflict(policy: ConflictPolicy) {
    if (!conflictPrompt) return;
    const p = conflictPrompt;
    setConflictPrompt(null);
    await invoke("d0_start_file_transfer", {
      desktopId: p.desktopId,
      paths: p.paths,
      dropX: p.dropX,
      dropY: p.dropY,
      mode: p.mode,
      conflictPolicy: policy,
    }).catch(e => showToast(`传输失败: ${e}`));
  }

  const dropOutlineStyle = useMemo(() => {
    if (!dragOver) return undefined;
    const { left: cLeft, top: cTop, width: cWidth, height: cHeight } = getCanvasMetrics();
    const localX = dragOver.x - cLeft;
    const localY = dragOver.y - cTop;
    if (isGridMode) {
      const [maxCols, maxRows] = gridDimensions(settings, cWidth, cHeight);
      const occupied = new Set<string>();
      for (const item of items) {
        const cell = snapToNearestFreeCell(item.x, item.y, occupied, maxCols, maxRows, settings);
        occupied.add(cellKey(cell[0], cell[1]));
      }
      const [col, row] = snapToNearestFreeCell(
        localX - iconSpec.tileW / 2,
        localY - iconSpec.previewH / 2,
        occupied,
        maxCols,
        maxRows,
        settings
      );
      const pos = cellToXY(col, row, settings);
      return { left: pos.x, top: pos.y, width: iconSpec.tileW, height: iconSpec.previewH };
    }
    return {
      left: Math.max(8, Math.min(cWidth - 140, localX - 66)),
      top: Math.max(8, Math.min(cHeight - 100, localY - 46)),
    };
  }, [dragOver, isGridMode, items, settings, iconSpec.tileW, iconSpec.previewH]);

  const marqueeStyle = marquee
    ? {
        left: Math.min(marquee.x1, marquee.x2),
        top: Math.min(marquee.y1, marquee.y2),
        width: Math.abs(marquee.x2 - marquee.x1),
        height: Math.abs(marquee.y2 - marquee.y1),
      }
    : undefined;

  async function copyActiveDesktopPath() {
    if (!activeDesktop) return;
    try {
      await invoke<string>("d0_copy_desktop_path", { desktopId: activeDesktop.id });
    } catch {
      try {
        await navigator.clipboard.writeText(activeDesktop.folder);
        showToast(`已复制桌面路径: ${activeDesktop.folder}`);
      } catch (e) {
        showToast(`复制路径失败: ${String(e)}`);
        return;
      }
    }
    setPathCopied(true);
    window.clearTimeout(pathCopyTimerRef.current);
    pathCopyTimerRef.current = window.setTimeout(() => setPathCopied(false), 1800);
  }

  return (
    <div className={bgClass} style={bgStyle} onContextMenu={e => handleContextMenu(e, null)}>
      <div className="d0-scrim" />

      {activeDesktop && (
        <div
          className="d0-path-bar"
          onPointerDown={e => e.stopPropagation()}
          onContextMenu={e => e.stopPropagation()}
        >
          <button
            type="button"
            className={"d0-path-copy-btn" + (pathCopied ? " copied" : "")}
            title={`当前桌面目录：${activeDesktop.folder}\n点击快速复制路径`}
            onClick={() => void copyActiveDesktopPath()}
          >
            <FolderOpen size={13} className="d0-path-icon" />
            <span className="d0-path-desk-name">{activeDesktop.name}</span>
            <span className="d0-path-sep">·</span>
            <span className="d0-path-text">{activeDesktop.folder}</span>
            <span className="d0-path-copy-tag">
              {pathCopied ? (
                <>
                  <Check size={12} />
                  已复制
                </>
              ) : (
                <Copy size={12} />
              )}
            </span>
          </button>
          <button
            type="button"
            className="d0-path-action-btn"
            title="打开跨桌面快速迁移窗口（支持拖动与框选拖动）"
            onClick={() => setQuickMigrateOpen(true)}
          >
            <ArrowLeftRight size={13} />
            <span>快速迁移</span>
          </button>
          <button
            type="button"
            className="d0-path-action-btn icon-only"
            title="迁移当前桌面文件夹位置（带走全部资源）"
            onClick={() => setMigratingDesktop(activeDesktop)}
          >
            <FolderInput size={13} />
          </button>
        </div>
      )}

      <OrbitDesktopOrb
        desktops={state?.desktops ?? []}
        activeDesktopId={state?.activeDesktopId ?? ""}
        activeDesktop={activeDesktop}
        itemCount={items.length}
        settings={settings}
        weActive={weActive}
        weTitle={state?.weActive?.title}
        onUpdateSetting={updateSetting}
        onOpenDownloads={() => void openRecentDownloads()}
        onOpenQuickMigrate={() => setQuickMigrateOpen(true)}
        onAlignGrid={() => {
          if (!state?.activeDesktopId) return;
          void invoke("d0_align_icons_to_grid", {
            desktopId: state.activeDesktopId,
            viewportW: window.innerWidth,
            viewportH: window.innerHeight,
            compact: true,
          });
        }}
      />

      <OrbitDock
        dock={{ ...DEFAULT_DOCK_SETTINGS, ...(settings.dock ?? {}) }}
        scopeKey={state?.dockScopeKey ?? "global"}
        entries={state?.dockEntries ?? []}
        onToast={showToast}
      />

      <DesktopTodoWidget
        settings={{ ...DEFAULT_TODO_SETTINGS, ...(settings.todo ?? {}) }}
        onUpdateTodo={patch => updateSetting({ todo: patch })}
        onToast={showToast}
      />

      <DesktopSystemMonitor
        settings={{ ...DEFAULT_MONITOR_SETTINGS, ...(settings.monitor ?? {}) }}
        onUpdateMonitor={patch => updateSetting({ monitor: patch })}
      />

      {toast && <div className="d0-toast">{toast}</div>}

      {state?.weActive.error && activeWp?.source === "wallpaper_engine" && !weActive && (
        <div className="d0-wp-fallback-pill" title={state.weActive.error}>
          动态壁纸回退静态预览：{state.weActive.error}
        </div>
      )}

      {(state?.recoveryBackups?.length ?? 0) > 0 && !state?.desktopOffline && (
        <div
          className="d0-wp-fallback-pill"
          style={{ pointerEvents: "auto", display: "flex", alignItems: "center", gap: 8 }}
          onPointerDown={e => e.stopPropagation()}
        >
          <span>
            检测到 {state!.recoveryBackups!.length} 个历史备份（.orbitbak），请人工核对，不会自动删除或替换
          </span>
          {activeDesktop && (
            <button
              onClick={() => void invoke("d0_reveal_desktop_folder", { desktopId: activeDesktop.id })}
            >
              打开目录
            </button>
          )}
        </div>
      )}

      {state?.desktopOffline && (
        <div className="d0-offline-banner" onPointerDown={e => e.stopPropagation()}>
          <div>
            <strong>当前桌面目录离线或无法访问</strong>
            <div style={{ fontSize: 12, color: "#cbd5e1", marginTop: 4 }}>
              {state.desktopOfflineReason}（已安全保留 {state.savedItemCount} 条图标位置记录，未清理任何数据）
            </div>
          </div>
          <div className="d0-row">
            <button onClick={() => void invoke("d0_rescan_desktop")}>重试</button>
            <button
              onClick={async () => {
                const picked = await invoke<string | null>("d0_pick_folder_dialog", {
                  title: "重新定位桌面文件夹",
                });
                if (picked && state.activeDesktopId) {
                  await invoke("d0_relocate_desktop_folder", {
                    desktopId: state.activeDesktopId,
                    newFolder: picked,
                  }).catch(e => showToast(String(e)));
                }
              }}
            >
              重新定位目录
            </button>
          </div>
        </div>
      )}

      <div ref={canvasRef} className="d0-canvas" onPointerDown={handleCanvasPointerDown}>
        {gridPreviews.map((p, idx) => (
          <div key={idx} className="d0-grid-slot-preview" style={{ left: p.x, top: p.y }} />
        ))}

        {items.map(item => {
          const pos = localOffsets[item.id] ?? { x: item.x, y: item.y };
          const isRenaming = renamingId === item.id;
          return (
            <div
              key={item.id}
              className={
                "d0-icon" +
                (selected.has(item.id) ? " selected" : "") +
                (item.missing ? " missing" : "")
              }
              style={{ left: pos.x, top: pos.y }}
              title={item.missing ? `目标暂时不可访问: ${item.path}` : item.path}
              onPointerDown={e => handleIconPointerDown(e, item)}
              onDoubleClick={e => {
                if (isRenaming) return;
                e.stopPropagation();
                void invoke("d0_open_item", { path: item.path }).catch(err => showToast(String(err)));
              }}
              onContextMenu={e => handleContextMenu(e, item)}
            >
              <div className="d0-icon-img">
                {item.iconDataUrl ? (
                  <img src={item.iconDataUrl} alt="" draggable={false} />
                ) : (
                  <div className="d0-icon-fallback">{itemBadge(item)}</div>
                )}
                {item.isRef && <span className="d0-ref-badge">↗</span>}
              </div>
              {isRenaming ? (
                <input
                  ref={renameInputRef}
                  className="d0-inline-rename"
                  value={renameDraft}
                  onPointerDown={e => e.stopPropagation()}
                  onChange={e => setRenameDraft(e.target.value)}
                  onKeyDown={e => {
                    e.stopPropagation();
                    if (e.key === "Enter") void commitRename(item);
                    if (e.key === "Escape") setRenamingId(null);
                  }}
                  onBlur={() => void commitRename(item)}
                />
              ) : (
                <div className="d0-icon-name">{item.name}</div>
              )}
            </div>
          );
        })}

        {marqueeStyle && <div className="d0-marquee" style={marqueeStyle} />}

        {dragOver && dropOutlineStyle && (
          <div className="d0-drop-outline" style={dropOutlineStyle}>
            {dragOver.modeLabel}
            <br />
            {dragOver.count} 个项目
          </div>
        )}
      </div>

      {transfer && (
        <div className="d0-transfer-card" onPointerDown={e => e.stopPropagation()}>
          <div className="d0-transfer-head">
            <span>
              {transfer.status === "running"
                ? `正在传输 (${transfer.doneFiles}/${transfer.totalFiles})`
                : transfer.status === "cancelled"
                ? "传输已取消"
                : transfer.status === "failed"
                ? "传输结束（有失败项）"
                : `传输完成 (${transfer.doneFiles}/${transfer.totalFiles})`}
            </span>
            {transfer.status === "running" ? (
              <button
                className="danger"
                onClick={() => void invoke("d0_cancel_transfer", { jobId: transfer.jobId })}
              >
                取消
              </button>
            ) : (
              <div className="d0-row">
                {transfer.pendingRetryPaths.length > 0 && (
                  <button
                    onClick={() => {
                      const paths = transfer.pendingRetryPaths;
                      const deskId = transfer.desktopId;
                      const retryMode: TransferMode =
                        transfer.mode === "move"
                          ? "move"
                          : transfer.mode === "reference"
                          ? "reference"
                          : "copy";
                      const hasTypeMismatch = transfer.items.some(
                        it => it.status === "error" && (it.error ?? "").startsWith("TYPE_MISMATCH:")
                      );
                      const retryPolicy: ConflictPolicy = hasTypeMismatch
                        ? "keepBoth"
                        : transfer.conflictPolicy === "overwrite" ||
                          transfer.conflictPolicy === "skip" ||
                          transfer.conflictPolicy === "keepBoth"
                        ? transfer.conflictPolicy
                        : "keepBoth";
                      setTransfer(null);
                      void invoke("d0_start_file_transfer", {
                        desktopId: deskId,
                        paths,
                        dropX: 40,
                        dropY: 40,
                        mode: retryMode,
                        conflictPolicy: retryPolicy,
                      });
                    }}
                  >
                    重试未完成
                  </button>
                )}
                <button onClick={() => setTransfer(null)}>关闭</button>
              </div>
            )}
          </div>
          {transfer.currentFile && (
            <div className="d0-transfer-file">{transfer.currentFile}</div>
          )}
          <div className="d0-progress-bar">
            <div
              className="d0-progress-fill"
              style={{
                width: `${
                  transfer.totalBytes > 0
                    ? Math.min(100, Math.round((transfer.doneBytes / transfer.totalBytes) * 100))
                    : transfer.totalFiles > 0
                    ? Math.round((transfer.doneFiles / transfer.totalFiles) * 100)
                    : 0
                }%`,
              }}
            />
          </div>
        </div>
      )}

      {menu && (
        <div
          className="d0-context-menu"
          style={{ left: menu.x, top: menu.y }}
          onPointerDown={e => e.stopPropagation()}
        >
          {menu.item ? (
            <>
              <button
                onClick={() => {
                  const target = menu.item!;
                  setMenu(null);
                  void invoke("d0_open_item", { path: target.path }).catch(e => showToast(String(e)));
                }}
              >
                打开
              </button>
              <button
                onClick={() => {
                  const target = menu.item!;
                  setMenu(null);
                  void invoke("d0_reveal_item_in_explorer", { path: target.path }).catch(e =>
                    showToast(String(e))
                  );
                }}
              >
                在资源管理器中显示
              </button>
              <button onClick={() => startRename(menu.item!)}>重命名 (F2)</button>
              <button
                onClick={() => {
                  const paths = items.filter(it => selected.has(it.id)).map(it => it.path);
                  setMenu(null);
                  void invoke<DragOutResult>("d0_start_native_drag", {
                    paths,
                    allowMove: false,
                    hideOnLeave: false,
                  }).then(res => showToast(`拖出: ${res.outcome} (${res.effect})`));
                }}
              >
                发起原生拖出（选中项）
              </button>
              <button
                className="danger"
                onClick={() => {
                  const ids = Array.from(selected);
                  setMenu(null);
                  void deleteSelectedItems(ids, false);
                }}
              >
                {menu.item.isRef ? "移除快捷入口" : "移到回收站 (Delete)"}
              </button>
              <div className="d0-context-sep" />
            </>
          ) : (
            <>
              <button
                onClick={() => {
                  setMenu(null);
                  void invoke("d0_show_control_window");
                  if (activeDesktop) {
                    void emitTo("d0-control", "d0://focus-wallpaper-tab", {
                      desktopId: activeDesktop.id,
                    });
                  }
                }}
              >
                更换「{activeDesktop?.name ?? "当前桌面"}」壁纸…
              </button>
              <button
                onClick={() => {
                  setMenu(null);
                  setQuickMigrateOpen(true);
                }}
              >
                快速迁移资源（跨原桌面 / 各桌面）…
              </button>
              <button
                onClick={() => {
                  setMenu(null);
                  if (activeDesktop) setMigratingDesktop(activeDesktop);
                }}
              >
                迁移「{activeDesktop?.name ?? "当前桌面"}」存储位置…
              </button>
              <button
                onClick={() => {
                  setMenu(null);
                  void openRecentDownloads();
                }}
              >
                从下载目录挑选文件…
              </button>
              <button
                onClick={() => {
                  setMenu(null);
                  if (activeDesktop) {
                    void invoke("d0_copy_desktop_path", { desktopId: activeDesktop.id });
                  }
                }}
              >
                复制当前桌面路径
              </button>
              <button
                onClick={() => {
                  setMenu(null);
                  if (activeDesktop) {
                    void invoke("d0_reveal_desktop_folder", { desktopId: activeDesktop.id });
                  }
                }}
              >
                在资源管理器中打开目录
              </button>
              <div className="d0-context-sep" />
            </>
          )}
          <div className="d0-context-menu-sizes">
            <span>图标大小</span>
            {ICON_SIZE_ORDER.map(size => (
              <button
                key={size}
                className={settings.iconSize === size ? "active" : ""}
                onClick={() => {
                  setMenu(null);
                  updateSetting({ iconSize: size });
                }}
              >
                {ICON_SIZE_SPECS[size].label}
              </button>
            ))}
          </div>
          <button
            onClick={() => {
              setMenu(null);
              updateSetting({ layoutMode: isGridMode ? "free" : "grid" });
            }}
          >
            图标模式：切到{isGridMode ? "自由摆放" : "隐藏网格对齐"}
          </button>
          <button
            onClick={() => {
              setMenu(null);
              void invoke("d0_align_icons_to_grid", {
                desktopId: state?.activeDesktopId,
                viewportW: window.innerWidth,
                viewportH: window.innerHeight,
                compact: true,
              });
            }}
          >
            按网格整理图标
          </button>
          <button
            onClick={() => {
              setMenu(null);
              setDirectDragOut(v => !v);
            }}
          >
            {directDragOut ? "✓ 拖动直接拖出到外部软件" : "拖动直接拖出到外部软件"}
          </button>
          <button
            onClick={() => {
              setMenu(null);
              updateSetting({ autoHideTaskbar: !settings.autoHideTaskbar });
            }}
          >
            {settings.autoHideTaskbar ? "✓ 自动隐藏系统任务栏" : "自动隐藏系统任务栏"}
          </button>
          <button
            onClick={() => {
              setMenu(null);
              const nextAutoHide = !(settings.orbMode === "autoHide" || settings.autoHideHud);
              updateSetting({ orbMode: nextAutoHide ? "autoHide" : "autoDim" });
            }}
          >
            {settings.orbMode === "autoHide" || settings.autoHideHud
              ? "✓ 悬浮球贴边自动隐藏"
              : "悬浮球贴边自动隐藏"}
          </button>
          <button
            onClick={() => {
              setMenu(null);
              const nextEnabled = !(settings.todo?.enabled ?? DEFAULT_TODO_SETTINGS.enabled);
              updateSetting({ todo: { enabled: nextEnabled } });
            }}
          >
            {(settings.todo?.enabled ?? DEFAULT_TODO_SETTINGS.enabled)
              ? "✓ 显示桌面待办清单"
              : "显示桌面待办清单"}
          </button>
          <button
            onClick={() => {
              setMenu(null);
              const nextEnabled = !(settings.monitor?.enabled ?? DEFAULT_MONITOR_SETTINGS.enabled);
              updateSetting({ monitor: { enabled: nextEnabled } });
            }}
          >
            {(settings.monitor?.enabled ?? DEFAULT_MONITOR_SETTINGS.enabled)
              ? "✓ 显示 CPU/内存/GPU 监测"
              : "显示 CPU/内存/GPU 监测"}
          </button>
          <div className="d0-context-sep" />
          <button
            onClick={() => {
              setMenu(null);
              void invoke("d0_rescan_desktop").then(() => showToast("已刷新"));
            }}
          >
            刷新 (F5)
          </button>
        </div>
      )}

      {conflictPrompt && (() => {
        const hasTypeMismatch = conflictPrompt.conflicts.some(c => c.destIsDir || c.typeMismatch);
        return (
          <div className="d0-modal-backdrop" onPointerDown={e => e.stopPropagation()}>
            <div className="d0-modal">
              <h3>发现 {conflictPrompt.conflicts.length} 个同名冲突</h3>
              {hasTypeMismatch && (
                <p style={{ fontSize: 12, color: "#fde68a", margin: "0 0 8px" }}>
                  存在文件与同名文件夹类型冲突，已禁止覆盖，请改选「保留两份」或「跳过冲突」。
                </p>
              )}
              <div className="d0-modal-list">
                {conflictPrompt.conflicts.map(c => (
                  <div key={c.name} className="d0-modal-row">
                    <span>
                      {c.name}
                      {(c.destIsDir || c.typeMismatch) && (
                        <strong style={{ color: "#fde68a", marginLeft: 6, fontSize: 11 }}>
                          同名文件夹（禁止覆盖）
                        </strong>
                      )}
                    </span>
                    <span style={{ color: "var(--muted)", fontSize: 11 }}>
                      源 {formatBytes(c.srcSize)} · 目标 {c.destIsDir ? "文件夹" : formatBytes(c.destSize)}
                    </span>
                  </div>
                ))}
              </div>
              <div className="d0-row" style={{ justifyContent: "flex-end" }}>
                <button onClick={() => setConflictPrompt(null)}>取消</button>
                <button onClick={() => void resolveConflict("skip")}>跳过冲突</button>
                <button className="active" onClick={() => void resolveConflict("keepBoth")}>
                  保留两份
                </button>
                <button
                  className="danger"
                  disabled={hasTypeMismatch}
                  title={hasTypeMismatch ? "存在文件与文件夹类型冲突，禁止覆盖" : undefined}
                  onClick={() => void resolveConflict("overwrite")}
                >
                  覆盖原有文件
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {permDelete && permDelete.items.length > 0 && (
        <div className="d0-modal-backdrop" onPointerDown={e => e.stopPropagation()}>
          <div className="d0-modal">
            <h3>无法移入回收站</h3>
            <p style={{ fontSize: 12, color: "#cbd5e1", margin: "0 0 10px" }}>
              以下位于「{permDelete.desktopName}」的文件未能放入 Windows 回收站。只有确认永久删除后才会直接移除（不可恢复）。
            </p>
            <div className="d0-modal-list">
              {permDelete.items.map(f => (
                <div key={f.itemId} className="d0-modal-row">
                  <span>{f.name}</span>
                  <span style={{ color: "var(--bad)", fontSize: 11 }}>{f.error}</span>
                </div>
              ))}
            </div>
            <div className="d0-row" style={{ justifyContent: "flex-end" }}>
              <button onClick={() => setPermDelete(null)}>取消保留</button>
              <button
                className="danger"
                onClick={() => {
                  const snapshot = permDelete;
                  setPermDelete(null);
                  if (
                    snapshot.desktopId !== activeDesktopIdRef.current ||
                    snapshot.desktopId !== state?.activeDesktopId
                  ) {
                    showToast("已切换到其他桌面，旧的永久删除确认已取消");
                    return;
                  }
                  const ids = snapshot.items.map(f => f.itemId);
                  void deleteSelectedItems(ids, true, snapshot.desktopId, snapshot.confirmToken);
                }}
              >
                永久删除 ({permDelete.items.length})
              </button>
            </div>
          </div>
        </div>
      )}

      {downloadsOpen && (
        <div className="d0-modal-backdrop" onPointerDown={e => e.stopPropagation()}>
          <div className="d0-modal d0-modal-wide">
            <div className="d0-row" style={{ justifyContent: "space-between", marginBottom: 8 }}>
              <h3 style={{ margin: 0 }}>
                从最近下载导入到「{activeDesktop?.name ?? "当前桌面"}」
              </h3>
              <button onClick={() => setDownloadsOpen(false)}>关闭</button>
            </div>
            <p style={{ fontSize: 11.5, color: "var(--muted)", margin: "0 0 8px" }}>
              只读列出下载目录最新完成的文件（已排除 .crdownload / .part / .tmp）。
            </p>
            <div className="d0-modal-list" style={{ maxHeight: 300 }}>
              {dlLoading ? (
                <div style={{ padding: 12, color: "var(--muted)" }}>读取中…</div>
              ) : downloads.length === 0 ? (
                <div style={{ padding: 12, color: "var(--muted)" }}>下载目录暂无已完成文件</div>
              ) : (
                downloads.map(entry => {
                  const checked = dlSelected.has(entry.path);
                  return (
                    <label key={entry.path} className="d0-modal-row" style={{ cursor: "pointer" }}>
                      <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            const next = new Set(dlSelected);
                            if (checked) next.delete(entry.path);
                            else next.add(entry.path);
                            setDlSelected(next);
                          }}
                        />
                        {entry.isDir ? "📁 " : ""}
                        {entry.name}
                      </span>
                      <span style={{ color: "var(--muted)", fontSize: 11 }}>
                        {entry.isDir ? "文件夹(建引用)" : formatBytes(entry.sizeBytes)}
                      </span>
                    </label>
                  );
                })
              )}
            </div>
            <div className="d0-row" style={{ justifyContent: "flex-end", marginTop: 10 }}>
              <button
                disabled={dlSelected.size === 0}
                onClick={() => void importSelectedDownloads("reference")}
              >
                仅建立引用 ({dlSelected.size})
              </button>
              <button
                disabled={dlSelected.size === 0}
                onClick={() => void importSelectedDownloads("move")}
              >
                移动到桌面 ({dlSelected.size})
              </button>
              <button
                className="active"
                disabled={dlSelected.size === 0}
                onClick={() => void importSelectedDownloads("copy")}
              >
                复制到桌面 ({dlSelected.size})
              </button>
            </div>
          </div>
        </div>
      )}
      <QuickMigrateModal
        open={quickMigrateOpen}
        activeDesktopId={state?.activeDesktopId}
        onClose={() => setQuickMigrateOpen(false)}
        onToast={showToast}
      />

      <DesktopMigrateFolderModal
        desktop={migratingDesktop}
        onClose={() => setMigratingDesktop(null)}
        onToast={showToast}
      />
    </div>
  );
}
