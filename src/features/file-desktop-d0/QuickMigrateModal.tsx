import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Check,
  Copy,
  Monitor,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import {
  NATIVE_DESKTOP_ID,
  type ConflictPolicy,
  type MigrationBatchReport,
  type MigrationDesktopPane,
  type MigrationItem,
  type TransferMode,
} from "./types";
import "./quick-migrate.css";

interface QuickMigrateModalProps {
  open: boolean;
  activeDesktopId?: string;
  onClose: () => void;
  onToast?: (message: string) => void;
}

interface DragState {
  sourceDesktopId: string;
  items: MigrationItem[];
  x: number;
  y: number;
  hoverTargetId: string | null;
}

function itemExtBadge(item: MigrationItem): string {
  if (item.isDir) return "DIR";
  if (item.ext) return item.ext.slice(0, 4).toUpperCase();
  return "FILE";
}

export function QuickMigrateModal({
  open,
  activeDesktopId,
  onClose,
  onToast,
}: QuickMigrateModalProps) {
  const [panes, setPanes] = useState<MigrationDesktopPane[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [leftId, setLeftId] = useState<string>(NATIVE_DESKTOP_ID);
  const [rightId, setRightId] = useState<string>("");
  const [mode, setMode] = useState<TransferMode>("move");
  const [conflictPolicy, setConflictPolicy] = useState<ConflictPolicy>("keepBoth");
  const [search, setSearch] = useState("");
  const [banner, setBanner] = useState<{ text: string; warn?: boolean } | null>(null);
  const [copiedPaneId, setCopiedPaneId] = useState<string | null>(null);

  // Selection belongs to one focused pane at a time for unambiguous dragging.
  const [selPaneId, setSelPaneId] = useState<string>("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [anchorId, setAnchorId] = useState<string | null>(null);

  // Marquee box selection rectangle (viewport coords)
  const [marquee, setMarquee] = useState<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null>(null);

  // Active pointer drag state
  const [drag, setDrag] = useState<DragState | null>(null);

  const leftGridRef = useRef<HTMLDivElement>(null);
  const rightGridRef = useRef<HTMLDivElement>(null);

  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    try {
      const list = await invoke<MigrationDesktopPane[]>("d0_migration_snapshot");
      setPanes(list);
      setLeftId(prev => {
        if (prev && list.some(p => p.id === prev)) return prev;
        return list[0]?.id ?? NATIVE_DESKTOP_ID;
      });
      setRightId(prev => {
        if (prev && list.some(p => p.id === prev)) return prev;
        const preferred =
          (activeDesktopId && list.find(p => p.id === activeDesktopId)) ||
          list.find(p => !p.isNative) ||
          list[1] ||
          list[0];
        return preferred?.id ?? "";
      });
    } catch (e) {
      setBanner({ text: `加载桌面资源失败：${String(e)}`, warn: true });
    } finally {
      setLoading(false);
    }
  }, [activeDesktopId]);

  useEffect(() => {
    if (!open) return;
    setBanner(null);
    setSelectedIds(new Set());
    setSelPaneId("");
    setSearch("");
    void loadSnapshot();
  }, [open, loadSnapshot]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, onClose]);

  const paneMap = useMemo(() => new Map(panes.map(p => [p.id, p])), [panes]);
  const leftPane = paneMap.get(leftId) ?? panes[0] ?? null;
  const rightPane = paneMap.get(rightId) ?? panes[1] ?? panes[0] ?? null;

  const filterItems = useCallback(
    (items: MigrationItem[]) => {
      const kw = search.trim().toLowerCase();
      if (!kw) return items;
      return items.filter(
        it =>
          it.name.toLowerCase().includes(kw) ||
          it.ext.toLowerCase().includes(kw)
      );
    },
    [search]
  );

  const executeMigration = useCallback(
    async (sourceDesktopId: string, targetDesktopId: string, items: MigrationItem[]) => {
      if (busy || items.length === 0 || sourceDesktopId === targetDesktopId) return;
      const targetPane = paneMap.get(targetDesktopId);
      if (targetPane?.offline) {
        setBanner({
          text: `目标桌面「${targetPane.name}」当前离线，无法迁移`,
          warn: true,
        });
        return;
      }
      setBusy(true);
      setBanner(null);
      try {
        const report = await invoke<MigrationBatchReport>("d0_migrate_resources", {
          sourceDesktopId,
          targetDesktopId,
          itemIds: items.map(it => it.id),
          itemPaths: items.map(it => it.path),
          mode,
          conflictPolicy,
        });
        const okCount = report.moved + report.copied;
        const targetName = targetPane?.name ?? targetDesktopId;
        if (report.errors.length > 0) {
          const msg = `完成 ${okCount} 项，跳过 ${report.skipped} 项，失败 ${report.errors.length} 项：${report.errors[0]}`;
          setBanner({ text: msg, warn: true });
          onToast?.(msg);
        } else if (okCount > 0) {
          const verb = mode === "move" ? "迁移" : "复制";
          const msg = `已将 ${okCount} 项资源${verb}到「${targetName}」${
            report.skipped > 0 ? `（跳过 ${report.skipped} 项同名）` : ""
          }`;
          setBanner({ text: msg, warn: false });
          onToast?.(msg);
        } else if (report.skipped > 0) {
          setBanner({
            text: `目标「${targetName}」已存在同名项目，已跳过 ${report.skipped} 项`,
            warn: false,
          });
        }
        setSelectedIds(new Set());
        await loadSnapshot();
      } catch (e) {
        const msg = `迁移失败：${String(e)}`;
        setBanner({ text: msg, warn: true });
        onToast?.(msg);
      } finally {
        setBusy(false);
      }
    },
    [busy, conflictPolicy, loadSnapshot, mode, onToast, paneMap]
  );

  async function copyPath(pane: MigrationDesktopPane) {
    if (!pane.folder) return;
    try {
      if (!pane.isNative) {
        await invoke("d0_copy_desktop_path", { desktopId: pane.id });
      } else {
        await navigator.clipboard.writeText(pane.folder);
        onToast?.(`已复制原桌面路径：${pane.folder}`);
      }
      setCopiedPaneId(pane.id);
      window.setTimeout(() => setCopiedPaneId(cur => (cur === pane.id ? null : cur)), 1600);
    } catch {
      try {
        await navigator.clipboard.writeText(pane.folder);
        setCopiedPaneId(pane.id);
        onToast?.(`已复制路径：${pane.folder}`);
        window.setTimeout(() => setCopiedPaneId(cur => (cur === pane.id ? null : cur)), 1600);
      } catch {
        // ignore clipboard error
      }
    }
  }

  function handleGridBlankPointerDown(
    e: ReactPointerEvent<HTMLDivElement>,
    pane: MigrationDesktopPane,
    gridEl: HTMLDivElement | null
  ) {
    if (e.button !== 0 || busy || !gridEl) return;
    if ((e.target as Element).closest(".d0-qm-card")) return;
    e.stopPropagation();

    const startX = e.clientX;
    const startY = e.clientY;
    const additive = e.ctrlKey || e.metaKey;
    const baseSelection =
      additive && selPaneId === pane.id ? new Set(selectedIds) : new Set<string>();

    setSelPaneId(pane.id);
    setSelectedIds(baseSelection);
    setMarquee({ x1: startX, y1: startY, x2: startX, y2: startY });

    const onMove = (ev: PointerEvent) => {
      setMarquee({ x1: startX, y1: startY, x2: ev.clientX, y2: ev.clientY });
      const minX = Math.min(startX, ev.clientX);
      const maxX = Math.max(startX, ev.clientX);
      const minY = Math.min(startY, ev.clientY);
      const maxY = Math.max(startY, ev.clientY);

      const hit = new Set(baseSelection);
      const cards = gridEl.querySelectorAll<HTMLElement>(".d0-qm-card[data-qm-item-id]");
      cards.forEach(card => {
        const rect = card.getBoundingClientRect();
        if (rect.left < maxX && rect.right > minX && rect.top < maxY && rect.bottom > minY) {
          const id = card.dataset.qmItemId;
          if (id) hit.add(id);
        }
      });
      setSelectedIds(hit);
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setMarquee(null);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  function handleCardPointerDown(
    e: ReactPointerEvent<HTMLDivElement>,
    pane: MigrationDesktopPane,
    item: MigrationItem,
    visibleItems: MigrationItem[]
  ) {
    if (e.button !== 0 || busy) return;
    e.stopPropagation();

    const samePane = selPaneId === pane.id;
    let nextSelected: Set<string>;
    if (e.shiftKey && samePane && anchorId) {
      const idxA = visibleItems.findIndex(x => x.id === anchorId);
      const idxB = visibleItems.findIndex(x => x.id === item.id);
      if (idxA !== -1 && idxB !== -1) {
        const [lo, hi] = idxA < idxB ? [idxA, idxB] : [idxB, idxA];
        nextSelected = new Set(selectedIds);
        for (let i = lo; i <= hi; i += 1) {
          nextSelected.add(visibleItems[i].id);
        }
      } else {
        nextSelected = new Set([item.id]);
      }
      setSelPaneId(pane.id);
      setSelectedIds(nextSelected);
      return;
    }

    if (e.ctrlKey || e.metaKey) {
      nextSelected = samePane ? new Set(selectedIds) : new Set<string>();
      if (nextSelected.has(item.id)) nextSelected.delete(item.id);
      else nextSelected.add(item.id);
      setSelPaneId(pane.id);
      setSelectedIds(nextSelected);
      setAnchorId(item.id);
      return;
    }

    const alreadySelected = samePane && selectedIds.has(item.id);
    if (!alreadySelected) {
      nextSelected = new Set([item.id]);
      setSelPaneId(pane.id);
      setSelectedIds(nextSelected);
      setAnchorId(item.id);
    } else {
      nextSelected = new Set(selectedIds);
    }

    const dragItems = pane.items.filter(it => nextSelected.has(it.id));
    const startX = e.clientX;
    const startY = e.clientY;
    let draggingNow = false;
    let latestTarget: string | null = null;

    const findDropTarget = (cx: number, cy: number): string | null => {
      const els = document.elementsFromPoint(cx, cy);
      for (const el of els) {
        const host = el.closest?.("[data-qm-drop-id]") as HTMLElement | null;
        const targetId = host?.dataset.qmDropId;
        if (targetId) {
          if (targetId === pane.id) return null;
          return targetId;
        }
      }
      return null;
    };

    const onMove = (ev: PointerEvent) => {
      if (!draggingNow && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) {
        return;
      }
      draggingNow = true;
      latestTarget = findDropTarget(ev.clientX, ev.clientY);
      setDrag({
        sourceDesktopId: pane.id,
        items: dragItems,
        x: ev.clientX,
        y: ev.clientY,
        hoverTargetId: latestTarget,
      });
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setDrag(null);
      if (!draggingNow) {
        // Simple click on an already-multi-selected item collapses selection to just this item.
        if (alreadySelected && nextSelected.size > 1) {
          setSelectedIds(new Set([item.id]));
          setAnchorId(item.id);
        }
        return;
      }
      if (latestTarget && latestTarget !== pane.id) {
        void executeMigration(pane.id, latestTarget, dragItems);
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  if (!open) return null;

  const marqueeStyle = marquee
    ? {
        left: Math.min(marquee.x1, marquee.x2),
        top: Math.min(marquee.y1, marquee.y2),
        width: Math.abs(marquee.x2 - marquee.x1),
        height: Math.abs(marquee.y2 - marquee.y1),
      }
    : undefined;

  function renderPane(
    pane: MigrationDesktopPane | null,
    side: "left" | "right",
    otherPane: MigrationDesktopPane | null
  ) {
    if (!pane) {
      return (
        <div className="d0-qm-pane">
          <div className="d0-qm-empty">暂无可用桌面</div>
        </div>
      );
    }

    const visibleItems = filterItems(pane.items);
    const isSelHere = selPaneId === pane.id;
    const selectedHereCount = isSelHere
      ? pane.items.filter(it => selectedIds.has(it.id)).length
      : 0;
    const canDrop = Boolean(drag && drag.sourceDesktopId !== pane.id && !pane.offline);
    const isDropHover = Boolean(drag && drag.hoverTargetId === pane.id && !pane.offline);
    const gridRef = side === "left" ? leftGridRef : rightGridRef;

    return (
      <section
        className={
          "d0-qm-pane" +
          (canDrop ? " is-drop-ready" : "") +
          (isDropHover ? " is-drop-hover" : "")
        }
        data-qm-drop-id={pane.id}
      >
        <div className="d0-qm-pane-head">
          <div className="d0-qm-pane-head-top">
            <select
              className="d0-qm-select"
              value={pane.id}
              aria-label={side === "left" ? "左侧桌面" : "右侧桌面"}
              onChange={e => {
                const next = e.target.value;
                if (side === "left") setLeftId(next);
                else setRightId(next);
                if (selPaneId === pane.id) setSelectedIds(new Set());
              }}
            >
              {panes.map(p => (
                <option key={p.id} value={p.id}>
                  {p.isNative ? "🪟 " : "🖥️ "}
                  {p.name} ({p.items.length})
                </option>
              ))}
            </select>

            <div className="d0-qm-pane-head-actions">
              <button
                type="button"
                className="d0-qm-btn"
                disabled={visibleItems.length === 0 || busy}
                onClick={() => {
                  setSelPaneId(pane.id);
                  if (selectedHereCount === visibleItems.length) {
                    setSelectedIds(new Set());
                  } else {
                    setSelectedIds(new Set(visibleItems.map(it => it.id)));
                  }
                }}
              >
                {selectedHereCount > 0 && selectedHereCount === visibleItems.length
                  ? "取消全选"
                  : `全选 (${visibleItems.length})`}
              </button>
              {otherPane && otherPane.id !== pane.id && selectedHereCount > 0 && (
                <button
                  type="button"
                  className="d0-qm-btn primary"
                  disabled={busy || otherPane.offline}
                  onClick={() => {
                    const chosen = pane.items.filter(it => selectedIds.has(it.id));
                    void executeMigration(pane.id, otherPane.id, chosen);
                  }}
                >
                  {side === "left" ? (
                    <>
                      {mode === "move" ? "迁移" : "复制"} {selectedHereCount} 项
                      <ArrowRight size={13} />
                    </>
                  ) : (
                    <>
                      <ArrowLeft size={13} />
                      {mode === "move" ? "迁移" : "复制"} {selectedHereCount} 项
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          <button
            type="button"
            className="d0-qm-pane-path"
            title={pane.folder ? `点击复制路径：${pane.folder}` : "目录不可用"}
            onClick={() => void copyPath(pane)}
          >
            <span>{pane.folder || "目录不可用"}</span>
            {copiedPaneId === pane.id ? (
              <Check size={12} color="#34d399" />
            ) : (
              <Copy size={11} />
            )}
          </button>
        </div>

        <div
          ref={gridRef}
          className="d0-qm-grid"
          onPointerDown={e => handleGridBlankPointerDown(e, pane, gridRef.current)}
        >
          {pane.offline ? (
            <div className="d0-qm-empty">
              该桌面目录暂时离线或不可访问
              <br />
              {pane.offlineReason}
            </div>
          ) : loading && panes.length === 0 ? (
            <div className="d0-qm-empty">正在读取桌面资源…</div>
          ) : visibleItems.length === 0 ? (
            <div className="d0-qm-empty">
              {search.trim()
                ? "没有匹配当前搜索词的资源"
                : "当前桌面为空，可直接从另一侧拖拽或框选拖入资源"}
            </div>
          ) : (
            visibleItems.map(item => {
              const isSelected = isSelHere && selectedIds.has(item.id);
              const isDraggingCard = Boolean(
                drag &&
                  drag.sourceDesktopId === pane.id &&
                  drag.items.some(d => d.id === item.id)
              );
              return (
                <div
                  key={item.id}
                  data-qm-item-id={item.id}
                  className={
                    "d0-qm-card" +
                    (isSelected ? " selected" : "") +
                    (isDraggingCard ? " is-dragging" : "")
                  }
                  title={`${item.name}\n${item.path}${
                    item.isPublicDesktop ? "\n（公共桌面项：移动可能需要管理员权限）" : ""
                  }`}
                  onPointerDown={e => handleCardPointerDown(e, pane, item, visibleItems)}
                  onDoubleClick={() => {
                    void invoke("d0_open_item", { path: item.path }).catch(() => {});
                  }}
                >
                  <div className="d0-qm-icon">
                    {item.iconDataUrl ? (
                      <img src={item.iconDataUrl} alt="" draggable={false} />
                    ) : (
                      <div className="d0-qm-icon-fallback">{itemExtBadge(item)}</div>
                    )}
                    {item.isRef && <span className="d0-qm-badge">↗引用</span>}
                    {item.isPublicDesktop && <span className="d0-qm-badge pub">公共</span>}
                  </div>
                  <div className="d0-qm-name">{item.name}</div>
                </div>
              );
            })
          )}
        </div>

        {isDropHover && drag && (
          <div className="d0-qm-drop-overlay">
            <div className="d0-qm-drop-badge">
              松开即可{mode === "move" ? "迁移" : "复制"} {drag.items.length} 项到「{pane.name}」
            </div>
          </div>
        )}
      </section>
    );
  }

  return (
    <div
      className="d0-qm-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="跨桌面快速迁移"
      onPointerDown={e => {
        e.stopPropagation();
        if (e.target === e.currentTarget && !busy) onClose();
      }}
      onContextMenu={e => e.stopPropagation()}
    >
      <div className="d0-qm-window" onPointerDown={e => e.stopPropagation()}>
        <header className="d0-qm-header">
          <div className="d0-qm-title">
            <strong>
              <ArrowLeftRight size={17} color="#38bdf8" />
              跨桌面快速迁移
            </strong>
            <small>
              在任意窗格空白处按住拖动可框选多个图标，直接拖到另一侧桌面或上方任意桌面卡片即可迁移
            </small>
          </div>

          <div className="d0-qm-controls">
            <div className="d0-qm-seg" role="group" aria-label="迁移方式">
              <button
                type="button"
                className={mode === "move" ? "active" : ""}
                onClick={() => setMode("move")}
              >
                移动迁移
              </button>
              <button
                type="button"
                className={mode === "copy" ? "active" : ""}
                onClick={() => setMode("copy")}
              >
                复制保留
              </button>
            </div>

            <select
              className="d0-qm-select"
              value={conflictPolicy}
              aria-label="同名冲突处理"
              onChange={e => setConflictPolicy(e.target.value as ConflictPolicy)}
            >
              <option value="keepBoth">同名：保留两份</option>
              <option value="skip">同名：跳过</option>
              <option value="overwrite">同名：覆盖</option>
            </select>

            <label className="d0-qm-search">
              <Search size={13} />
              <input
                type="search"
                placeholder="筛选文件名…"
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
            </label>

            <button
              type="button"
              className="d0-qm-btn"
              disabled={loading || busy}
              onClick={() => void loadSnapshot()}
            >
              <RefreshCw size={13} />
              刷新
            </button>

            <button
              type="button"
              className="d0-qm-btn"
              disabled={busy}
              onClick={onClose}
            >
              <X size={14} />
              关闭
            </button>
          </div>
        </header>

        {/* Top Drop Strip: ALL desktops reachable in one drag! */}
        <div className="d0-qm-strip" aria-label="全部桌面快捷投放栏">
          <span className="d0-qm-strip-label">快捷投放 / 切换目标桌面：</span>
          {panes.map(p => {
            const isShown = p.id === leftPane?.id || p.id === rightPane?.id;
            const isDropReady = Boolean(drag && drag.sourceDesktopId !== p.id && !p.offline);
            const isDropHover = Boolean(drag && drag.hoverTargetId === p.id && !p.offline);
            return (
              <button
                key={p.id}
                type="button"
                data-qm-drop-id={p.id}
                className={
                  "d0-qm-pill" +
                  (p.isNative ? " is-native" : "") +
                  (isShown ? " is-shown" : "") +
                  (isDropReady ? " is-drop-ready" : "") +
                  (isDropHover ? " is-drop-hover" : "")
                }
                title={
                  drag
                    ? `拖放到此处即可将选中资源迁移至「${p.name}」`
                    : `${p.name} (${p.folder}) · 点击在右侧打开`
                }
                onClick={() => {
                  if (p.id === leftId) return;
                  setRightId(p.id);
                }}
              >
                <Monitor size={13} />
                <span>{p.name}</span>
                <em>{p.items.length}</em>
              </button>
            );
          })}
        </div>

        {banner && (
          <div className={"d0-qm-banner" + (banner.warn ? " warn" : "")}>
            <span>{banner.text}</span>
            <button type="button" className="d0-qm-btn" onClick={() => setBanner(null)}>
              收起
            </button>
          </div>
        )}

        <div className="d0-qm-body">
          {renderPane(leftPane, "left", rightPane)}
          {renderPane(rightPane, "right", leftPane)}
        </div>

        <footer className="d0-qm-footer">
          <span>
            提示：空白处按住拖动画框多选 · Ctrl 多选 · Shift 连选 · 拖动选中项到对侧或上方任意桌面卡片松手即完成
            {mode === "move" ? "移动" : "复制"}
          </span>
          <span>
            {busy
              ? "正在执行迁移…"
              : selectedIds.size > 0
              ? `已选中 ${selectedIds.size} 项（拖向目标桌面即可迁移）`
              : `共 ${panes.length} 个桌面`}
          </span>
        </footer>
      </div>

      {marqueeStyle && <div className="d0-qm-marquee" style={marqueeStyle} />}

      {drag && (
        <div className="d0-qm-drag-ghost" style={{ left: drag.x, top: drag.y }}>
          <em>
            {mode === "move" ? "迁移" : "复制"} {drag.items.length} 项
          </em>
          <span>
            {drag.hoverTargetId
              ? `松开 → 「${paneMap.get(drag.hoverTargetId)?.name ?? "目标桌面"}」`
              : drag.items.length === 1
              ? drag.items[0].name
              : `${drag.items[0].name} 等 ${drag.items.length} 项`}
          </span>
        </div>
      )}
    </div>
  );
}
