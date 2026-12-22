import {
  AlertTriangle,
  Check,
  ChevronRight,
  GripVertical,
  LayoutGrid,
  Lightbulb,
  Loader2,
  Pencil,
  Pin,
  Star,
  Trash2
} from "lucide-react";
import { memo, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { useDroppable } from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { AnimatePresence, m } from "motion/react";
import { MotionCollapse, MotionTooltip, useMotionPolicy, useMotionTransition } from "../../motion";
import "./resource-motion.css";
import {
  groupLabelsForItem,
  inputFromItem,
  subTagDisplayName,
  subTagNodeTotal,
  type SubTagNode
} from "./model";
import type { OrbitGroup, OrbitItem } from "../../types";

type RenderIcon = (props: { name: string; size?: number }) => ReactNode;

function ResourceDetails({ item, label }: { item: OrbitItem; label: string }) {
  const local = item.kind === "file" || item.kind === "app" || item.kind === "folder";
  const extension = local && item.kind !== "folder" ? item.target.match(/\.([a-z0-9]{1,8})$/i)?.[1] : undefined;
  // Keep command bodies and URL query strings out of the list.
  const location = local ? item.target : item.kind === "website" ? item.target.split(/[?#]/, 1)[0] : item.subtitle;
  return <>
    <small className="resource-location" title={location}>{location}</small>
    <small className="resource-kind">{label}{extension && " · " + extension.toUpperCase()}</small>
  </>;
}

// Share one observer per scroll container. Keep the sortable row, keyboard target
// and fixed-size icon shell mounted so measuring a drop never depends on scrolling.
type IconViewport = {
  observer: IntersectionObserver;
  listeners: Map<Element, (visible: boolean) => void>;
};
const iconViewports = new WeakMap<Element, IconViewport>();

function observeIcon(element: Element, update: (visible: boolean) => void) {
  const root = element.closest(".workspace") ?? document.documentElement;
  let viewport = iconViewports.get(root);
  if (!viewport) {
    const listeners: IconViewport["listeners"] = new Map();
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) listeners.get(entry.target)?.(entry.isIntersecting);
    }, { root: root === document.documentElement ? null : root, rootMargin: "360px 0px" });
    viewport = { observer, listeners };
    iconViewports.set(root, viewport);
  }
  const { observer, listeners } = viewport;
  listeners.set(element, update);
  observer.observe(element);
  return () => {
    observer.unobserve(element);
    listeners.delete(element);
    if (!listeners.size) {
      observer.disconnect();
      iconViewports.delete(root);
    }
  };
}

function ResourceIcon({ name, size, style, immediate, renderIcon: Icon }: {
  name: string;
  size: number;
  style: CSSProperties;
  immediate: boolean;
  renderIcon: RenderIcon;
}) {
  const { isPaused } = useMotionPolicy();
  const ref = useRef<HTMLSpanElement>(null);
  const [nearby, setNearby] = useState(() => typeof IntersectionObserver === "undefined");
  useEffect(() => {
    if (ref.current && typeof IntersectionObserver !== "undefined" && !immediate) {
      return observeIcon(ref.current, setNearby);
    }
  }, [immediate]);
  return <span ref={ref} className="resource-icon" style={style}>
    {!isPaused && (immediate || nearby) && <Icon name={name} size={size} />}
  </span>;
}

export type ResourceLaunchState =
  | "idle"
  | "launching"
  | "success"
  | "error"
  | "delete-error";

export const SortableGroupTab = memo(function SortableGroupTab({
  group,
  activeGroup,
  setActiveGroup,
  hotkey,
  hotkeyBinderEnabled,
  externalDropTarget,
  renderIcon
}: {
  group: OrbitGroup;
  activeGroup: string;
  setActiveGroup: (id: string) => void;
  hotkey: string | null | undefined;
  hotkeyBinderEnabled: boolean;
  externalDropTarget: boolean;
  renderIcon: RenderIcon;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: group.id });
  const dndTransform = transform ? CSS.Transform.toString(transform) : "none";
  const style = {
    transform: dndTransform,
    transition,
    opacity: isDragging ? 0.5 : 1,
    position: "relative",
    display: "inline-flex",
    alignItems: "center",
    "--dnd-transform": dndTransform,
    "--dnd-transition": transition || "none"
  } as CSSProperties;

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`group-tab-wrapper ${activeGroup === group.id ? "selected" : ""} ${externalDropTarget ? "external-drop-target" : ""} ${isDragging ? "dragging" : ""}`}
      data-group-id={group.id}
      data-resource-drop-group-id={group.id}
      data-motion-transform="dnd"
      data-dnd-active={Boolean(transform) || isDragging ? "true" : "false"}
      {...attributes}
      {...listeners}
    >
      <button
        type="button"
        className={`group-tab-btn ${activeGroup === group.id ? "selected" : ""}`}
        onClick={() => setActiveGroup(group.id)}
      >
        {renderIcon({ name: group.icon, size: 16 })}
        <span>{group.title}</span>
      </button>
      {hotkeyBinderEnabled && hotkey && (
        <span className="tab-hotkey-badge" onPointerDown={(event) => event.stopPropagation()}>
          {hotkey}
        </span>
      )}
    </div>
  );
});

export function DroppableSubTagSection({ path, children }: { path: string; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: `droppable-subtag-${path}` });
  const transition = useMotionTransition("instant");
  return (
    <div
      ref={setNodeRef}
      id={`droppable-subtag-wrapper-${path}`}
      className={`subtag-droppable-wrapper ${isOver ? "drag-over" : ""}`}
      style={{ position: "relative" }}
    >
      {children}
      <AnimatePresence initial={false}>
        {isOver && (
        <m.div
          className="droppable-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={transition}
        >
          <span className="droppable-overlay-text">移动到此处</span>
        </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export const SortableSubTagSection = memo(function SortableSubTagSection({
  node,
  depth,
  collapsedSubTagPaths,
  displayMode,
  renderResourceCards,
  renderSubTagResourceSection,
  toggleSubTagCollapsed,
  hotkeysBoundToSubTag,
  hotkeyBinderEnabled
}: {
  node: SubTagNode;
  depth: number;
  collapsedSubTagPaths: string[];
  displayMode: string;
  renderResourceCards: (items: OrbitItem[]) => ReactNode;
  renderSubTagResourceSection: (node: SubTagNode, depth: number) => ReactNode;
  toggleSubTagCollapsed: (path: string) => void;
  hotkeysBoundToSubTag: Record<string, string>;
  hotkeyBinderEnabled: boolean;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: `subtag-sortable-${node.path}`
  });
  const dndTransform = transform ? CSS.Transform.toString(transform) : "none";
  const style = {
    transform: dndTransform,
    transition,
    opacity: isDragging ? 0.5 : undefined,
    "--dnd-transform": dndTransform,
    "--dnd-transition": transition || "none"
  } as CSSProperties;
  const collapsed = collapsedSubTagPaths.includes(node.path);
  const total = subTagNodeTotal(node);

  return (
    <div
      ref={setNodeRef}
      style={style}
      data-motion-transform="dnd"
      data-dnd-active={Boolean(transform) || isDragging ? "true" : "false"}
    >
      <DroppableSubTagSection path={node.path}>
        <section className="subtag-resource-section" style={{ "--subtag-depth": depth } as CSSProperties}>
          <header className="subtag-resource-head" data-folder-id={node.path}>
            <div
              className="subtag-drag-handle"
              {...attributes}
              {...listeners}
              style={{ cursor: "grab", display: "flex", alignItems: "center", marginRight: "6px", color: "var(--text-muted)" }}
            >
              <GripVertical size={14} />
            </div>
            <button
              type="button"
              className={`subtag-collapse-button ${collapsed ? "" : "expanded"}`}
              onClick={() => toggleSubTagCollapsed(node.path)}
              aria-label={collapsed ? "展开子目录" : "收起子目录"}
              aria-expanded={!collapsed}
            >
              <ChevronRight size={15} />
            </button>
            <div className="subtag-resource-title" title={subTagDisplayName(node.path)}>
              <strong>{node.name}</strong>
              <span>{total} 个资源</span>
              {hotkeyBinderEnabled && hotkeysBoundToSubTag[node.path] && (
                <span className="subtag-hotkey-badge" onPointerDown={(event) => event.stopPropagation()}>
                  {hotkeysBoundToSubTag[node.path]}
                </span>
              )}
            </div>
          </header>
          <MotionCollapse open={!collapsed} className="subtag-resource-body" instant={total > 40}>
              {node.items.length > 0 && (
                <div className={`resource-list subtag-resource-list display-${displayMode}`}>
                  {renderResourceCards(node.items)}
                </div>
              )}
              <SortableContext items={node.children.map((child) => `subtag-sortable-${child.path}`)} strategy={verticalListSortingStrategy}>
                {node.children.map((child) => renderSubTagResourceSection(child, depth + 1))}
              </SortableContext>
          </MotionCollapse>
        </section>
      </DroppableSubTagSection>
    </div>
  );
});

export function DroppableRootSection({ children, displayMode }: { children: ReactNode; displayMode: string }) {
  const { setNodeRef, isOver } = useDroppable({ id: "droppable-subtag-root" });
  const transition = useMotionTransition("instant");
  return (
    <div
      ref={setNodeRef}
      className={`root-droppable-wrapper resource-list display-${displayMode} ${isOver ? "drag-over" : ""}`}
      style={{ position: "relative" }}
    >
      {children}
      <AnimatePresence initial={false}>
        {isOver && (
        <m.div
          className="droppable-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={transition}
        >
          <span className="droppable-overlay-text">移动到此处</span>
        </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function DroppableOrbitDockBar({
  visible,
  scopeLabel,
  alreadyInDock
}: {
  visible: boolean;
  scopeLabel: string;
  alreadyInDock: boolean;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: "droppable-orbit-dock",
    disabled: !visible
  });
  const transition = useMotionTransition("instant");
  return (
    <AnimatePresence initial={false}>
      {visible && (
        <m.div
          ref={setNodeRef}
          className={`orbit-dock-dropzone ${isOver ? "is-over" : ""} ${alreadyInDock ? "is-already" : ""}`}
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={transition}
          aria-live="polite"
        >
          <LayoutGrid size={16} aria-hidden="true" />
          <div className="orbit-dock-dropzone-copy">
            <strong>
              {isOver
                ? alreadyInDock
                  ? "该资源已在 Orbit Dock 中"
                  : "松开即可移动到 Orbit Dock"
                : `拖拽到此处或直接拖向屏幕中的 Orbit Dock（${scopeLabel}）`}
            </strong>
            <small>
              {alreadyInDock
                ? "保持原位置不变，不重复添加"
                : "资源中心仍会保留原条目，Orbit Dock 中可一键快速启动"}
            </small>
          </div>
        </m.div>
      )}
    </AnimatePresence>
  );
}

export const SortableResourceRow = memo(function SortableResourceRow({
  item,
  selectedIds,
  batchMode,
  busy,
  onToggleSelected,
  onOpenItem,
  groups,
  tripCounts,
  showTripsAction,
  onOpenTrips,
  inOrbitDock = false,
  onToggleOrbitDock,
  onToggleFavorite,
  onEdit,
  onDelete,
  onNewAnimationComplete,
  onDeleteAnimationComplete,
  resourceIconStyle,
  renderIcon,
  formatLastLaunched,
  hotkey,
  isOverlay = false,
  isSimple = false,
  simpleKindLabel,
  densityFactor = 0,
  launchState = "idle",
  isNew = false,
  isDeleting = false,
  galaxyStar,
  isKeyboardHighlighted = false
}: {
  item: OrbitItem;
  selectedIds: ReadonlySet<string>;
  batchMode: boolean;
  busy: boolean;
  onToggleSelected: (id: string, shiftKey?: boolean) => void;
  onOpenItem: (item: OrbitItem) => void;
  groups: OrbitGroup[];
  tripCounts: Record<string, number>;
  showTripsAction: boolean;
  onOpenTrips: (item: OrbitItem) => void;
  inOrbitDock?: boolean;
  onToggleOrbitDock?: (item: OrbitItem) => void;
  onToggleFavorite: (item: OrbitItem) => void;
  onEdit: (item: OrbitItem) => void;
  onDelete: (item: OrbitItem) => void;
  onNewAnimationComplete?: (id: string) => void;
  onDeleteAnimationComplete?: (id: string) => void;
  resourceIconStyle: (item: OrbitItem) => CSSProperties;
  renderIcon: RenderIcon;
  formatLastLaunched: (item: OrbitItem) => string;
  hotkey?: string;
  isOverlay?: boolean;
  isSimple?: boolean;
  simpleKindLabel?: string;
  densityFactor?: number;
  launchState?: ResourceLaunchState;
  isNew?: boolean;
  isDeleting?: boolean;
  galaxyStar?: string;
  isKeyboardHighlighted?: boolean;
}) {
  const { effectiveMode, transformsEnabled } = useMotionPolicy();
  const previousFavoriteRef = useRef(item.favorite);
  const isNewRef = useRef(isNew);
  const isDeletingRef = useRef(isDeleting);
  const onNewAnimationCompleteRef = useRef(onNewAnimationComplete);
  const onDeleteAnimationCompleteRef = useRef(onDeleteAnimationComplete);
  const [justFavorited, setJustFavorited] = useState(false);
  const dragDisabled = batchMode || isOverlay || isDeleting || launchState === "launching";
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: isOverlay ? `${item.id}::overlay` : item.id,
    disabled: dragDisabled
  });
  const dragScale = transformsEnabled ? 1.025 : 1;
  const dndTransform = isOverlay
      ? `scale(${dragScale})`
      : transform
        ? `${CSS.Transform.toString(transform)} ${isDragging ? `scale(${dragScale})` : ""}`
        : isDragging
          ? `scale(${dragScale})`
          : "none";
  const style = {
    transform: dndTransform,
    transition: isOverlay ? undefined : transition,
    zIndex: isOverlay ? 10000 : isDragging ? 100 : undefined,
    "--dnd-transform": dndTransform,
    "--dnd-transition": isOverlay ? "none" : transition || "none"
  } as CSSProperties;
  const iconSize = isSimple ? (densityFactor > 0.5 ? 24 : 32) : 26;
  isNewRef.current = isNew;
  isDeletingRef.current = isDeleting;
  onNewAnimationCompleteRef.current = onNewAnimationComplete;
  onDeleteAnimationCompleteRef.current = onDeleteAnimationComplete;

  useEffect(() => {
    return () => {
      if (isNewRef.current) {
        onNewAnimationCompleteRef.current?.(item.id);
      }
      if (isDeletingRef.current) {
        onDeleteAnimationCompleteRef.current?.(item.id);
      }
    };
  }, [item.id]);

  useEffect(() => {
    const wasFavorite = previousFavoriteRef.current;
    previousFavoriteRef.current = item.favorite;
    if (effectiveMode === "minimal" || effectiveMode === "off") {
      setJustFavorited(false);
    } else if (!wasFavorite && item.favorite) {
      setJustFavorited(true);
    } else if (!item.favorite) {
      setJustFavorited(false);
    }
  }, [effectiveMode, item.favorite]);

  useEffect(() => {
    if (effectiveMode !== "off") return;
    if (isNew) onNewAnimationComplete?.(item.id);
    if (isDeleting) onDeleteAnimationComplete?.(item.id);
  }, [
    effectiveMode,
    isDeleting,
    isNew,
    item.id,
    onDeleteAnimationComplete,
    onNewAnimationComplete
  ]);

  return (
    <article
      ref={setNodeRef}
      style={style}
      className={`resource-row ${selectedIds.has(item.id) ? "selected" : ""} ${isKeyboardHighlighted ? "keyboard-highlighted" : ""} ${isDragging ? "placeholder" : isOverlay ? "dragging" : ""} ${isSimple ? "simple-mode" : ""} ${isNew ? "motion-resource-new" : ""} ${isDeleting ? "motion-resource-deleting" : ""}`}
      data-resource-id={item.id}
      data-resource-layout={simpleKindLabel ? "list" : undefined}
      data-launch-state={launchState}
      data-motion-state={isDeleting ? "deleting" : isNew ? "new" : undefined}
      data-motion-transform="dnd"
      data-dnd-overlay={isOverlay ? "true" : undefined}
      data-dnd-active={isOverlay || Boolean(transform) || isDragging ? "true" : "false"}
      aria-busy={launchState === "launching"}
      {...(dragDisabled ? {} : attributes)}
      {...(dragDisabled ? {} : listeners)}
      onDragStart={(event) => event.preventDefault()}
      onAnimationEnd={(event) => {
        if (
          isNew &&
          (event.animationName === "orbit-resource-enter" ||
            event.animationName === "orbit-resource-fade-enter")
        ) {
          onNewAnimationComplete?.(item.id);
        }
        if (
          isDeleting &&
          (event.animationName === "orbit-resource-exit" ||
            event.animationName === "orbit-resource-fade-exit")
        ) {
          onDeleteAnimationComplete?.(item.id);
        }
      }}
    >
      {hotkey && !batchMode && !isOverlay && (
        <span className="resource-hotkey-badge" aria-label={`全局快捷键 ${hotkey}`}>
          {hotkey}
        </span>
      )}
      {batchMode && !isOverlay && (
        <label className="tile-check" onPointerDown={(event) => event.stopPropagation()}>
          <input
            type="checkbox"
            checked={selectedIds.has(item.id)}
            disabled={busy || isDeleting}
            onClick={(event) => {
              event.stopPropagation();
              onToggleSelected(item.id, event.shiftKey);
            }}
            onChange={() => undefined}
          />
        </label>
      )}
      <button
        type="button"
        className="resource-launch"
        title={item.subtitle || item.target}
        onClick={(event) => (batchMode ? onToggleSelected(item.id, event.shiftKey) : onOpenItem(item))}
        disabled={busy || launchState === "launching" || isDeleting || isDragging || isOverlay}
      >
        <span className="resource-icon-shell">
          <ResourceIcon name={item.icon} size={iconSize} style={resourceIconStyle(item)}
            immediate={isOverlay || isDragging || isKeyboardHighlighted} renderIcon={renderIcon} />
          {launchState !== "idle" && (
            <span className={`resource-launch-status is-${launchState}`} aria-live="polite">
              {launchState === "launching" && <Loader2 size={13} aria-hidden="true" />}
              {launchState === "success" && <Check size={13} aria-hidden="true" />}
              {(launchState === "error" || launchState === "delete-error") && (
                <AlertTriangle size={12} aria-hidden="true" />
              )}
              <span className="sr-only">
                {launchState === "launching"
                  ? "正在启动"
                  : launchState === "success"
                    ? "启动成功"
                    : launchState === "delete-error"
                      ? "删除失败"
                      : "启动失败"}
              </span>
            </span>
          )}
        </span>
        <span className="resource-copy" title={item.subtitle || item.target}>
          <strong>{item.title}</strong>
          {simpleKindLabel && <ResourceDetails item={item} label={simpleKindLabel} />}
          {!isSimple && <small>{item.subtitle || item.target}</small>}
          {!isSimple && (
            <span className="resource-group-tags" aria-label="资源标签">
              {groupLabelsForItem(item, groups).map((group) => (
                <em key={group.id} data-group-id={group.id}>{group.title}</em>
              ))}
            </span>
          )}
        </span>
        {!isSimple && (
          <span className="resource-meta-column">
            <em>{item.launchCount} 次启动</em>
            <small>{formatLastLaunched(item)}</small>
          </span>
        )}
      </button>
      {!batchMode && !isSimple && !isOverlay && (
        <div className="tile-actions" onPointerDown={(event) => event.stopPropagation()}>
          {onToggleOrbitDock && (
            <MotionTooltip label={inOrbitDock ? "已在 Orbit Dock（点击移出）" : "移动到 Orbit Dock"} placement="top">
              <button
                type="button"
                className={`dock-action ${inOrbitDock ? "is-in-dock" : ""}`}
                aria-label={inOrbitDock ? "从 Orbit Dock 移除" : "移动到 Orbit Dock"}
                onClick={() => onToggleOrbitDock(item)}
                disabled={busy || isDragging}
              >
                <Pin size={15} fill={inOrbitDock ? "currentColor" : "none"} />
              </button>
            </MotionTooltip>
          )}
          {showTripsAction && (
            <MotionTooltip label="Tips" placement="top">
              <button
                type="button"
                className={`trip-action ${tripCounts[item.id] ? "has-trips" : ""}`}
                aria-label="Tips"
                onClick={() => onOpenTrips(item)}
                disabled={busy || isDragging}
              >
                <Lightbulb size={15} />
                {tripCounts[item.id] > 0 && <span className="trip-badge">{tripCounts[item.id]}</span>}
              </button>
            </MotionTooltip>
          )}
          <MotionTooltip label="星标" placement="top">
            <button
              type="button"
              className={`favorite-action ${item.favorite ? "is-favorite" : ""} ${justFavorited ? "just-favorited" : ""}`}
              aria-label="星标"
              onClick={() => onToggleFavorite(item)}
              disabled={busy || isDragging}
              onAnimationEnd={(event) => {
                if (
                  event.animationName === "orbit-favorite-confirm" ||
                  event.animationName === "orbit-favorite-glow"
                ) {
                  setJustFavorited(false);
                }
              }}
            >
              {item.favorite && galaxyStar ? (
                <img src={galaxyStar} alt="" decoding="async" />
              ) : (
                <Star size={15} fill={item.favorite ? "currentColor" : "none"} />
              )}
            </button>
          </MotionTooltip>
          <MotionTooltip label="编辑" placement="top">
            <button type="button" className="edit-action" aria-label="编辑" onClick={() => onEdit(item)} disabled={isDragging}>
              <Pencil size={15} />
            </button>
          </MotionTooltip>
          <MotionTooltip label="删除" placement="top">
            <button type="button" className="delete-action" aria-label="删除" onClick={() => onDelete(item)} disabled={busy || isDragging}>
              <Trash2 size={15} />
            </button>
          </MotionTooltip>
        </div>
      )}
      {!batchMode && isSimple && !isOverlay && (
        <div className="tile-actions tile-actions-simple" onPointerDown={(event) => event.stopPropagation()}>
          {onToggleOrbitDock && (
            <button
              type="button"
              className={`dock-action ${inOrbitDock ? "is-in-dock" : ""}`}
              aria-label={inOrbitDock ? "从 Orbit Dock 移除" : "移动到 Orbit Dock"}
              title={inOrbitDock ? "已在 Orbit Dock（点击移出）" : "移动到 Orbit Dock"}
              onClick={() => onToggleOrbitDock(item)}
              disabled={busy || isDragging}
            >
              <Pin size={13} fill={inOrbitDock ? "currentColor" : "none"} />
            </button>
          )}
          {showTripsAction && (
            <button
              type="button"
              className={`trip-action ${tripCounts[item.id] ? "has-trips" : ""}`}
              aria-label="Tips"
              title="Tips"
              onClick={() => onOpenTrips(item)}
              disabled={busy || isDragging}
            >
              <Lightbulb size={13} />
            </button>
          )}
          <button
            type="button"
            className={`favorite-action ${item.favorite ? "is-favorite" : ""}`}
            aria-label={item.favorite ? "取消星标" : "星标"}
            title={item.favorite ? "取消星标" : "星标"}
            onClick={() => onToggleFavorite(item)}
            disabled={busy || isDragging}
          >
            {item.favorite && galaxyStar ? (
              <img src={galaxyStar} alt="" decoding="async" />
            ) : (
              <Star size={13} fill={item.favorite ? "currentColor" : "none"} />
            )}
          </button>
          <button
            type="button"
            className="edit-action"
            aria-label="编辑"
            title="编辑"
            onClick={() => onEdit(item)}
            disabled={isDragging}
          >
            <Pencil size={13} />
          </button>
        </div>
      )}
    </article>
  );
}, (prev, next) => {
  if (prev.item !== next.item) return false;
  if (prev.selectedIds.has(prev.item.id) !== next.selectedIds.has(next.item.id)) return false;
  if ((prev.tripCounts[prev.item.id] ?? 0) !== (next.tripCounts[next.item.id] ?? 0)) return false;
  return (
    prev.batchMode === next.batchMode &&
    prev.busy === next.busy &&
    prev.groups === next.groups &&
    prev.showTripsAction === next.showTripsAction &&
    prev.inOrbitDock === next.inOrbitDock &&
    prev.onToggleOrbitDock === next.onToggleOrbitDock &&
    prev.hotkey === next.hotkey &&
    prev.isOverlay === next.isOverlay &&
    prev.isSimple === next.isSimple &&
    prev.simpleKindLabel === next.simpleKindLabel &&
    prev.densityFactor === next.densityFactor &&
    prev.launchState === next.launchState &&
    prev.isNew === next.isNew &&
    prev.isDeleting === next.isDeleting &&
    prev.galaxyStar === next.galaxyStar &&
    prev.isKeyboardHighlighted === next.isKeyboardHighlighted &&
    prev.onToggleSelected === next.onToggleSelected &&
    prev.onOpenItem === next.onOpenItem &&
    prev.onOpenTrips === next.onOpenTrips &&
    prev.onToggleFavorite === next.onToggleFavorite &&
    prev.onEdit === next.onEdit &&
    prev.onDelete === next.onDelete &&
    prev.onNewAnimationComplete === next.onNewAnimationComplete &&
    prev.onDeleteAnimationComplete === next.onDeleteAnimationComplete &&
    prev.resourceIconStyle === next.resourceIconStyle &&
    prev.renderIcon === next.renderIcon &&
    prev.formatLastLaunched === next.formatLastLaunched
  );
});
