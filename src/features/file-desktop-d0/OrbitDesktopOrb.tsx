import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  DEFAULT_MONITOR_SETTINGS,
  DEFAULT_TODO_SETTINGS,
  ICON_SIZE_ORDER,
  ICON_SIZE_SPECS,
  wallpaperSourceShortTag,
  type DesktopMeta,
  type DesktopMonitorSettings,
  type DesktopTodoSettings,
  type IconSize,
  type LabSettings,
  type OrbMode,
} from "./types";

const ORB_POS_STORAGE_KEY = "orbitdesktop.orb.pos";
const ORB_SIZE = 44;
const ORB_MARGIN = 12;
const MENU_WIDTH = 272;
const MENU_EST_HEIGHT = 430;

interface OrbPos {
  x: number;
  y: number;
}

function clampPos(pos: OrbPos, vw = window.innerWidth, vh = window.innerHeight): OrbPos {
  return {
    x: Math.max(ORB_MARGIN, Math.min(Math.max(ORB_MARGIN, vw - ORB_SIZE - ORB_MARGIN), pos.x)),
    y: Math.max(ORB_MARGIN, Math.min(Math.max(ORB_MARGIN, vh - ORB_SIZE - ORB_MARGIN), pos.y)),
  };
}

function loadInitialPos(): OrbPos {
  try {
    const raw = localStorage.getItem(ORB_POS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<OrbPos>;
      if (typeof parsed.x === "number" && typeof parsed.y === "number") {
        return clampPos({ x: parsed.x, y: parsed.y });
      }
    }
  } catch {
    // ignore invalid stored position
  }
  return clampPos({ x: window.innerWidth - 64, y: 20 });
}

interface OrbitDesktopOrbProps {
  desktops: DesktopMeta[];
  activeDesktopId: string;
  activeDesktop?: DesktopMeta;
  itemCount: number;
  settings: LabSettings;
  weActive: boolean;
  weTitle?: string;
  onUpdateSetting: (
    patch: Partial<Pick<LabSettings, "layoutMode" | "iconSize">> & {
      todo?: Partial<DesktopTodoSettings>;
      monitor?: Partial<DesktopMonitorSettings>;
    }
  ) => void;
  onOpenDownloads: () => void;
  onOpenQuickMigrate?: () => void;
  onAlignGrid: () => void;
}

export function OrbitDesktopOrb({
  desktops,
  activeDesktopId,
  activeDesktop,
  itemCount,
  settings,
  weActive,
  weTitle,
  onUpdateSetting,
  onOpenDownloads,
  onOpenQuickMigrate,
  onAlignGrid,
}: OrbitDesktopOrbProps) {
  const [pos, setPos] = useState<OrbPos>(loadInitialPos);
  const [open, setOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [dimmed, setDimmed] = useState(false);
  const [dragging, setDragging] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const dimTimerRef = useRef<number>(0);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);

  const orbMode: OrbMode = settings.orbMode ?? (settings.autoHideHud ? "autoHide" : "autoDim");
  const isGridMode = settings.layoutMode === "grid";

  const wake = () => {
    setDimmed(false);
    window.clearTimeout(dimTimerRef.current);
    if (orbMode === "autoDim" && !open && !hovered && !dragging) {
      dimTimerRef.current = window.setTimeout(() => setDimmed(true), 2500);
    }
  };

  useEffect(() => {
    wake();
    return () => window.clearTimeout(dimTimerRef.current);
  }, [orbMode, open, hovered, dragging]);

  useEffect(() => {
    const onResize = () => {
      setPos(prev => clampPos(prev));
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function handlePointerDown(e: ReactPointerEvent<HTMLButtonElement>) {
    e.stopPropagation();
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: pos.x,
      originY: pos.y,
      moved: false,
    };
    setDragging(true);
    setDimmed(false);
  }

  function handlePointerMove(e: ReactPointerEvent<HTMLButtonElement>) {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.moved && Math.hypot(dx, dy) > 5) {
      d.moved = true;
      if (open) setOpen(false);
    }
    if (d.moved) {
      setPos(clampPos({ x: d.originX + dx, y: d.originY + dy }));
    }
  }

  function handlePointerUp(e: ReactPointerEvent<HTMLButtonElement>) {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    e.stopPropagation();
    dragRef.current = null;
    setDragging(false);
    if (d.moved) {
      const finalPos = clampPos({
        x: d.originX + (e.clientX - d.startX),
        y: d.originY + (e.clientY - d.startY),
      });
      setPos(finalPos);
      try {
        localStorage.setItem(ORB_POS_STORAGE_KEY, JSON.stringify(finalPos));
      } catch {
        // ignore storage failure
      }
    } else {
      setOpen(prev => !prev);
    }
  }

  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 720;
  const openLeft = pos.x + ORB_SIZE / 2 > vw / 2;
  const openUp = pos.y > vh - MENU_EST_HEIGHT && pos.y > vh / 2;
  const menuStyle: CSSProperties = {
    width: MENU_WIDTH,
    ...(openLeft ? { right: 0 } : { left: 0 }),
    ...(openUp ? { bottom: ORB_SIZE + 10 } : { top: ORB_SIZE + 10 }),
  };

  const pillSideStyle: CSSProperties = openLeft
    ? { right: ORB_SIZE + 10 }
    : { left: ORB_SIZE + 10 };

  const rootClass =
    "d0-orb-root" +
    ` mode-${orbMode}` +
    (open ? " is-open" : "") +
    (hovered ? " is-hovered" : "") +
    (dimmed ? " is-dimmed" : "") +
    (dragging ? " is-dragging" : "");

  const wpTag = activeDesktop
    ? wallpaperSourceShortTag(activeDesktop.wallpaper.source)
    : "系";

  return (
    <div
      ref={rootRef}
      className={rootClass}
      style={{ left: pos.x, top: pos.y }}
      onPointerDown={e => e.stopPropagation()}
      onPointerEnter={() => {
        setHovered(true);
        setDimmed(false);
      }}
      onPointerLeave={() => {
        setHovered(false);
      }}
    >
      {orbMode === "autoHide" && !open && !hovered && !dragging && (
        <div className="d0-orb-edge-dot" aria-hidden="true" />
      )}

      {!open && (hovered || dragging) && activeDesktop && (
        <div className="d0-orb-hover-pill" style={pillSideStyle}>
          <span className="d0-wp-tag">{wpTag}</span>
          <span>{activeDesktop.name}</span>
        </div>
      )}

      <button
        type="button"
        className="d0-orb-btn"
        aria-label="Orbit Desktop 菜单"
        aria-expanded={open}
        title={`${activeDesktop?.name ?? "Orbit Desktop"}（点击展开菜单，拖动移动位置）`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => {
          dragRef.current = null;
          setDragging(false);
        }}
      >
        <svg viewBox="0 0 36 36" className="d0-orb-glyph" aria-hidden="true">
          <defs>
            <linearGradient id="d0-orb-grad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#65f1e4" />
              <stop offset="55%" stopColor="#38bdf8" />
              <stop offset="100%" stopColor="#d6a85c" />
            </linearGradient>
          </defs>
          <circle cx="18" cy="18" r="11" fill="none" stroke="url(#d0-orb-grad)" strokeWidth="1.5" opacity="0.82" />
          <ellipse
            cx="18"
            cy="18"
            rx="14.5"
            ry="5.8"
            transform="rotate(-24 18 18)"
            fill="none"
            stroke="url(#d0-orb-grad)"
            strokeWidth="1.4"
          />
          <circle cx="18" cy="18" r="3.4" fill="url(#d0-orb-grad)" />
          <circle cx="29" cy="12" r="1.9" fill="#f4ebd3" opacity="0.92" />
        </svg>
        {weActive && <span className="d0-orb-live-dot" title="动态壁纸运行中" />}
      </button>

      {open && (
        <div className="d0-orb-menu" style={menuStyle} role="menu">
          <div className="d0-orb-menu-head">
            <div className="d0-orb-menu-title">
              <strong>{activeDesktop?.name ?? "Orbit Desktop"}</strong>
              <span className="d0-orb-wp-pill">{wpTag}</span>
            </div>
            <div className="d0-orb-menu-sub">
              {itemCount} 个项目 · {activeDesktop?.wallpaperSummary ?? "跟随 Windows"}
            </div>
          </div>

          <div className="d0-orb-section">
            <div className="d0-orb-section-label">切换桌面</div>
            <div className="d0-orb-desktop-list">
              {desktops.map(d => {
                const active = d.id === activeDesktopId;
                return (
                  <button
                    key={d.id}
                    type="button"
                    className={"d0-orb-item" + (active ? " active" : "")}
                    title={`${d.name} · ${d.wallpaperSummary}`}
                    onClick={() => {
                      setOpen(false);
                      void invoke("d0_switch_desktop", { desktopId: d.id });
                    }}
                  >
                    <span className="d0-wp-tag">{wallpaperSourceShortTag(d.wallpaper.source)}</span>
                    <span className="d0-orb-item-name">{d.name}</span>
                    {active && <span className="d0-orb-item-mark">当前</span>}
                  </button>
                );
              })}
              <button
                type="button"
                className="d0-orb-item d0-orb-item-accent"
                onClick={() => {
                  setOpen(false);
                  void invoke("d0_create_desktop", { name: null, switchTo: true });
                }}
              >
                <span>＋ 新建空白桌面</span>
                <span className="d0-orb-item-hint">Ctrl+Alt+N</span>
              </button>
            </div>
          </div>

          <div className="d0-orb-section">
            <div className="d0-orb-section-label">快捷工具与布局</div>
            <div className="d0-orb-grid-actions">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  void invoke("d0_toggle_quickpick", { show: null });
                }}
              >
                快取
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onOpenDownloads();
                }}
              >
                最近下载
              </button>
              {onOpenQuickMigrate && (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onOpenQuickMigrate();
                  }}
                >
                  快速迁移
                </button>
              )}
              <button
                type="button"
                className={isGridMode ? "active" : ""}
                onClick={() =>
                  onUpdateSetting({ layoutMode: isGridMode ? "free" : "grid" })
                }
              >
                {isGridMode ? "隐藏网格" : "自由摆放"}
              </button>
              <button
                type="button"
                disabled={!isGridMode}
                onClick={() => {
                  setOpen(false);
                  onAlignGrid();
                }}
              >
                按网格整理
              </button>
              <button
                type="button"
                className={(settings.todo?.enabled ?? DEFAULT_TODO_SETTINGS.enabled) ? "active" : ""}
                onClick={() =>
                  onUpdateSetting({
                    todo: { enabled: !(settings.todo?.enabled ?? DEFAULT_TODO_SETTINGS.enabled) },
                  })
                }
              >
                {(settings.todo?.enabled ?? DEFAULT_TODO_SETTINGS.enabled) ? "✓ 桌面待办" : "桌面待办"}
              </button>
              <button
                type="button"
                className={(settings.monitor?.enabled ?? DEFAULT_MONITOR_SETTINGS.enabled) ? "active" : ""}
                onClick={() =>
                  onUpdateSetting({
                    monitor: {
                      enabled: !(settings.monitor?.enabled ?? DEFAULT_MONITOR_SETTINGS.enabled),
                    },
                  })
                }
              >
                {(settings.monitor?.enabled ?? DEFAULT_MONITOR_SETTINGS.enabled) ? "✓ 性能监测" : "性能监测"}
              </button>
            </div>
            <div className="d0-orb-size-row">
              <span>图标</span>
              <div className="d0-orb-size-pills">
                {ICON_SIZE_ORDER.map((sz: IconSize) => (
                  <button
                    key={sz}
                    type="button"
                    className={settings.iconSize === sz ? "active" : ""}
                    onClick={() => onUpdateSetting({ iconSize: sz })}
                  >
                    {ICON_SIZE_SPECS[sz].label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="d0-orb-section d0-orb-section-foot">
            <button
              type="button"
              className="d0-orb-item"
              onClick={() => {
                setOpen(false);
                void invoke("d0_show_control_window");
              }}
            >
              <span>打开 Orbit Desktop 设置</span>
            </button>
            {weActive && (
              <button
                type="button"
                className="d0-orb-item"
                title={weTitle ? `停止动态壁纸：${weTitle}` : "停止动态壁纸"}
                onClick={() => {
                  setOpen(false);
                  void invoke("d0_we_stop_wallpaper", { clearBinding: true });
                }}
              >
                <span>停动图</span>
              </button>
            )}
            <button
              type="button"
              className="d0-orb-item danger"
              onClick={() => {
                setOpen(false);
                void invoke("d0_set_desktop_visible", { visible: false });
              }}
            >
              <span>返回 Windows 原桌面</span>
              <span className="d0-orb-item-hint">Ctrl+Alt+0</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
