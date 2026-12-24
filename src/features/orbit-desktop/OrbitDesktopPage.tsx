import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  Activity,
  ArrowLeftRight,
  Cpu,
  FolderInput,
  FolderOpen,
  Gauge,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  ListTodo,
  MemoryStick,
  Play,
  Plus,
  RotateCcw,
  Sliders,
  Square,
  Trash2,
  EyeOff,
} from "lucide-react";
import {
  DEFAULT_DOCK_SETTINGS,
  DEFAULT_MONITOR_SETTINGS,
  DEFAULT_SETTINGS,
  DEFAULT_TODO_SETTINGS,
  DEFAULT_WALLPAPER_CFG,
  formatBytes,
  formatTime,
  HOST_MODE_LABELS,
  ICON_SIZE_ORDER,
  ICON_SIZE_SPECS,
  opacityToPercent,
  SOLID_PRESETS,
  TASKBAR_STATE_LABELS,
  useLabState,
  WALLPAPER_POSITIONS,
  WALLPAPER_SOURCE_LABELS,
  type DesktopMeta,
  type DesktopMonitorSettings,
  type DesktopTodoSettings,
  type DesktopWallpaperConfig,
  type DockPosition,
  type DockScope,
  type GetWallpaperProbe,
  type HostMode,
  type LabSettings,
  type LocalLibrarySnapshot,
  type MonitorLayout,
  type OrbMode,
  type OrbitDockSettings,
  type SystemMonitorSample,
  type TodoFilterId,
  type TodoSortMode,
  type TodoThemeStyle,
  type WallpaperSource,
  type WeStackReport,
  type WeWallpaperItem,
  type ZOrderReport,
} from "../file-desktop-d0/types";
import { QuickMigrateModal } from "../file-desktop-d0/QuickMigrateModal";
import { DesktopMigrateFolderModal } from "../file-desktop-d0/DesktopMigrateFolderModal";
import "./orbit-desktop.css";

type TabId = "desktops" | "wallpaper" | "dock" | "todo" | "monitor" | "appearance";

interface OrbitDesktopPageProps {
  onOpenLegacyDesktopEditor: () => void;
  onToast?: (message: string) => void;
  initialTab?: string | null;
  focusTabSeq?: number;
}

const DOCK_POSITION_OPTIONS: Array<{ value: DockPosition; label: string }> = [
  { value: "bottom", label: "底部（推荐）" },
  { value: "left", label: "左侧" },
  { value: "right", label: "右侧" },
  { value: "top", label: "顶部" },
];

const DOCK_SIZE_PRESETS: Array<{ label: string; px: number }> = [
  { label: "小 (40px)", px: 40 },
  { label: "中 (48px)", px: 48 },
  { label: "大 (58px)", px: 58 },
];

const ORB_MODE_OPTIONS: Array<{ value: OrbMode; label: string; desc: string }> = [
  { value: "autoDim", label: "静止自动变淡", desc: "默认模式，沉浸且随时可见" },
  { value: "autoHide", label: "贴边自动隐藏", desc: "悬停或靠近时柔和显现" },
  { value: "always", label: "始终保持清晰", desc: "固定高对比度显示" },
];

const TODO_THEME_OPTIONS: Array<{ value: TodoThemeStyle; label: string; desc: string }> = [
  { value: "glass", label: "随主题 · 玻璃", desc: "自动适配当前应用主题与高级主题风格" },
  { value: "minimal", label: "随主题 · 极简", desc: "弱化边框并跟随当前主题配色，融入壁纸" },
  { value: "paper", label: "暖色便签", desc: "固定经典纸质待办卡片质感" },
  { value: "galaxy", label: "深空暗金", desc: "固定深邃暗色配青金微光边框" },
];

const TODO_FILTER_OPTIONS: Array<{ value: TodoFilterId; label: string }> = [
  { value: "open", label: "待办" },
  { value: "today", label: "今天" },
  { value: "important", label: "重要" },
  { value: "late", label: "逾期" },
  { value: "done", label: "已完成" },
  { value: "all", label: "全部" },
];

const TODO_SORT_OPTIONS: Array<{ value: TodoSortMode; label: string }> = [
  { value: "smart", label: "智能排序（逾期/今日/优先级）" },
  { value: "manual", label: "手动拖拽排序" },
  { value: "priority", label: "按优先级" },
  { value: "due", label: "按截止日期" },
  { value: "created", label: "按创建时间" },
];

const MONITOR_LAYOUT_OPTIONS: Array<{ value: MonitorLayout; label: string; desc: string }> = [
  { value: "card", label: "纵向卡片", desc: "清晰展示每项指标与进度条" },
  { value: "row", label: "横向胶囊", desc: "单行横排，贴边不占高度" },
  { value: "compact", label: "极简纯字", desc: "紧凑数值，适合高透明浮层" },
];

const VALID_TABS: ReadonlySet<string> = new Set([
  "desktops",
  "wallpaper",
  "dock",
  "todo",
  "monitor",
  "appearance",
]);

function resolveTab(raw?: string | null): TabId | null {
  return raw && VALID_TABS.has(raw) ? (raw as TabId) : null;
}

function SmoothSlider({
  value,
  min,
  max,
  step = 1,
  className = "od-slider",
  style,
  ariaLabel,
  onCommit,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  className?: string;
  style?: CSSProperties;
  ariaLabel: string;
  onCommit: (next: number) => void;
}) {
  const [draft, setDraft] = useState<number | null>(null);
  const draggingRef = useRef(false);
  const timerRef = useRef<number>(0);
  const latestRef = useRef(value);

  useEffect(() => {
    if (!draggingRef.current) {
      setDraft(null);
    }
  }, [value]);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  const current = draft ?? value;

  const scheduleCommit = (next: number) => {
    latestRef.current = next;
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      onCommit(latestRef.current);
    }, 45);
  };

  const flushCommit = () => {
    if (!draggingRef.current && draft === null) return;
    draggingRef.current = false;
    window.clearTimeout(timerRef.current);
    if (draft !== null) {
      onCommit(latestRef.current);
      timerRef.current = window.setTimeout(() => {
        if (!draggingRef.current) setDraft(null);
      }, 300);
    }
  };

  return (
    <input
      type="range"
      className={className}
      style={style}
      min={min}
      max={max}
      step={step}
      value={current}
      aria-label={ariaLabel}
      onPointerDown={() => {
        draggingRef.current = true;
      }}
      onChange={e => {
        const next = Number(e.target.value);
        if (!Number.isFinite(next)) return;
        setDraft(next);
        scheduleCommit(next);
      }}
      onPointerUp={flushCommit}
      onBlur={flushCommit}
      onKeyUp={flushCommit}
    />
  );
}

export default function OrbitDesktopPage({
  onOpenLegacyDesktopEditor,
  onToast,
  initialTab,
  focusTabSeq,
}: OrbitDesktopPageProps) {
  const { state, error } = useLabState();
  const [tab, setTab] = useState<TabId>(() => resolveTab(initialTab) ?? "desktops");
  const [liveSample, setLiveSample] = useState<SystemMonitorSample | null>(null);
  const [statusMsg, setStatusMsg] = useState("");
  const [busyAction, setBusyAction] = useState(false);
  const [busyMode, setBusyMode] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [editingDesktopId, setEditingDesktopId] = useState<string | null>(null);
  const [desktopNameDraft, setDesktopNameDraft] = useState("");
  const [confirmUnlink, setConfirmUnlink] = useState<DesktopMeta | null>(null);
  const [quickMigrateOpen, setQuickMigrateOpen] = useState(false);
  const [migratingDesktop, setMigratingDesktop] = useState<DesktopMeta | null>(null);

  // Per-desktop wallpaper editor state
  const [wpTargetId, setWpTargetId] = useState<string>("");
  const [weLibrary, setWeLibrary] = useState<LocalLibrarySnapshot | null>(null);
  const [weFilter, setWeFilter] = useState<"all" | "scene" | "video" | "web">("all");
  const [weSearch, setWeSearch] = useState("");
  const [weWorkshopInput, setWeWorkshopInput] = useState("");
  const [weProbe, setWeProbe] = useState<GetWallpaperProbe | null>(null);
  const [weStack, setWeStack] = useState<WeStackReport | null>(null);
  const [zReport, setZReport] = useState<ZOrderReport | null>(null);
  const [weBusy, setWeBusy] = useState(false);
  const [customColor, setCustomColor] = useState("#0F172A");

  const settings = state?.settings ?? DEFAULT_SETTINGS;
  const dock: OrbitDockSettings = {
    ...DEFAULT_DOCK_SETTINGS,
    ...(settings.dock ?? {}),
  };
  const todo: DesktopTodoSettings = {
    ...DEFAULT_TODO_SETTINGS,
    ...(settings.todo ?? {}),
  };
  const monitor: DesktopMonitorSettings = {
    ...DEFAULT_MONITOR_SETTINGS,
    ...(settings.monitor ?? {}),
  };
  const orbMode: OrbMode = settings.orbMode ?? (settings.autoHideHud ? "autoHide" : "autoDim");
  const isGridMode = settings.layoutMode === "grid";
  const isRunning = !!state?.desktopRunning;
  const isVisible = !!state?.desktopVisible;

  useEffect(() => {
    if (!wpTargetId && state?.activeDesktopId) {
      setWpTargetId(state.activeDesktopId);
    } else if (wpTargetId && state && !state.desktops.some(d => d.id === wpTargetId)) {
      setWpTargetId(state.activeDesktopId);
    }
  }, [state?.activeDesktopId, state?.desktops, wpTargetId]);

  const activeDesktop = useMemo(
    () => state?.desktops.find(d => d.id === state.activeDesktopId) ?? null,
    [state?.desktops, state?.activeDesktopId]
  );

  const targetDesktop = useMemo(
    () =>
      state?.desktops.find(d => d.id === wpTargetId) ??
      state?.desktops.find(d => d.id === state.activeDesktopId) ??
      null,
    [state?.desktops, state?.activeDesktopId, wpTargetId]
  );

  useEffect(() => {
    if (targetDesktop?.wallpaper.backgroundColor) {
      setCustomColor(targetDesktop.wallpaper.backgroundColor);
    }
  }, [targetDesktop?.id, targetDesktop?.wallpaper.backgroundColor]);

  useEffect(() => {
    const resolved = resolveTab(initialTab);
    if (resolved) setTab(resolved);
  }, [initialTab, focusTabSeq]);

  useEffect(() => {
    const offToast = listen<string>("d0://toast", ev => {
      setStatusMsg(ev.payload);
      onToast?.(ev.payload);
    });
    const offFocus = listen<string>("d0://focus-tab", ev => {
      const resolved = resolveTab(ev.payload);
      if (resolved) setTab(resolved);
    });
    return () => {
      void offToast.then(fn => fn()).catch(() => {});
      void offFocus.then(fn => fn()).catch(() => {});
    };
  }, [onToast]);

  useEffect(() => {
    if (tab !== "monitor") return;
    let cancelled = false;
    let inFlight = false;
    const poll = () => {
      if (cancelled || inFlight || document.hidden) return;
      inFlight = true;
      void invoke<SystemMonitorSample>("d0_system_monitor_sample")
        .then(res => {
          if (!cancelled) setLiveSample(res);
        })
        .catch(() => {})
        .finally(() => {
          inFlight = false;
        });
    };
    poll();
    const timer = window.setInterval(poll, Math.max(500, Math.min(5000, monitor.refreshMs)));
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [tab, monitor.refreshMs]);

  async function runAction<T>(fn: () => Promise<T>, label: string): Promise<T | undefined> {
    try {
      setStatusMsg(`${label}…`);
      const res = await fn();
      setStatusMsg(`${label}完成`);
      return res;
    } catch (e) {
      const msg = `${label}失败: ${String(e)}`;
      setStatusMsg(msg);
      onToast?.(msg);
      return undefined;
    }
  }

  function updateSetting(
    patch: Partial<Pick<LabSettings, "layoutMode" | "iconSize" | "autoHideTaskbar" | "orbMode">> & {
      dock?: Partial<OrbitDockSettings>;
      todo?: Partial<DesktopTodoSettings> & { resetPosition?: boolean };
      monitor?: Partial<DesktopMonitorSettings> & { resetPosition?: boolean };
    }
  ) {
    void invoke("d0_update_settings", {
      patch,
      viewportW: window.screen.availWidth,
      viewportH: window.screen.availHeight,
    }).catch(e => {
      const msg = `保存设置失败: ${String(e)}`;
      setStatusMsg(msg);
      onToast?.(msg);
    });
  }

  function updateDock(patch: Partial<OrbitDockSettings>) {
    updateSetting({ dock: patch });
  }

  function updateTodo(patch: Partial<DesktopTodoSettings> & { resetPosition?: boolean }) {
    updateSetting({ todo: patch });
  }

  function updateMonitor(patch: Partial<DesktopMonitorSettings> & { resetPosition?: boolean }) {
    updateSetting({ monitor: patch });
  }

  async function handleStartOrResume() {
    setBusyAction(true);
    try {
      if (isRunning && !isVisible) {
        await runAction(
          () => invoke("d0_set_desktop_visible", { visible: true }),
          "返回 Orbit Desktop"
        );
      } else {
        await runAction(() => invoke("d0_start_orbit_desktop"), "启动 Orbit Desktop");
      }
    } finally {
      setBusyAction(false);
    }
  }

  async function handleHideToNative() {
    setBusyAction(true);
    try {
      await runAction(
        () => invoke("d0_set_desktop_visible", { visible: false }),
        "切回 Windows 原桌面"
      );
    } finally {
      setBusyAction(false);
    }
  }

  async function handleStop() {
    setBusyAction(true);
    try {
      await runAction(() => invoke("d0_stop_orbit_desktop"), "停止 Orbit Desktop");
    } finally {
      setBusyAction(false);
    }
  }

  async function setWallpaperForTarget(cfg: DesktopWallpaperConfig, label: string) {
    if (!targetDesktop) return;
    await runAction(
      () =>
        invoke("d0_set_desktop_wallpaper", {
          desktopId: targetDesktop.id,
          config: cfg,
        }),
      `设置「${targetDesktop.name}」${label}`
    );
  }

  async function applyWeToTarget(item: WeWallpaperItem) {
    if (!targetDesktop) return;
    setWeBusy(true);
    try {
      await runAction(
        () =>
          invoke("d0_we_apply_wallpaper", {
            projectJson: item.projectJson,
            title: item.title,
            kind: item.kind,
            desktopId: targetDesktop.id,
            workshopId: item.workshopId,
            previewPath: null,
          }),
        `绑定「${targetDesktop.name}」动态壁纸`
      );
    } finally {
      setWeBusy(false);
    }
  }

  const desktopsUsingProject = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const d of state?.desktops ?? []) {
      const pj = d.wallpaper.weProjectJson?.toLowerCase();
      if (d.wallpaper.source === "wallpaper_engine" && pj) {
        map.set(pj, [...(map.get(pj) ?? []), d.name]);
      }
    }
    return map;
  }, [state?.desktops]);

  const filteredWeItems = useMemo(() => {
    const list = weLibrary?.items ?? [];
    const q = weSearch.trim().toLowerCase();
    return list.filter(it => {
      if (weFilter !== "all" && it.kind !== weFilter) return false;
      if (!q) return true;
      return (
        it.title.toLowerCase().includes(q) ||
        (it.workshopId ?? "").toLowerCase().includes(q) ||
        it.tags.some(t => t.toLowerCase().includes(q))
      );
    });
  }, [weLibrary, weFilter, weSearch]);

  const targetWp = targetDesktop?.wallpaper ?? DEFAULT_WALLPAPER_CFG;
  const previewScale = Math.max(30, Math.min(54, Math.round(dock.iconSizePx * 0.72)));

  return (
    <div className="od-page">
      <header className="od-topbar">
        <div>
          <p className="eyebrow">ORBIT DESKTOP · 多桌面工作空间</p>
          <h1>Orbit Desktop</h1>
          <span className="title-subtitle">
            配置多桌面目录、独立壁纸与常用栏，设置完成后一键启动
          </span>
        </div>

        <div className="od-launch-bar">
          <span
            className={
              "od-status-pill" +
              (isRunning ? (isVisible ? " running" : " hidden") : "")
            }
          >
            <span className="od-status-dot" />
            {!isRunning
              ? "未启动"
              : isVisible
              ? `运行中 · ${activeDesktop?.name ?? "默认桌面"}`
              : "已切回原桌面"}
          </span>

          {!isRunning ? (
            <button
              type="button"
              className="od-cta-launch"
              disabled={busyAction}
              onClick={() => void handleStartOrResume()}
            >
              <Play size={16} />
              启动 Orbit Desktop
            </button>
          ) : (
            <>
              {isVisible ? (
                <button
                  type="button"
                  className="od-btn"
                  disabled={busyAction}
                  onClick={() => void handleHideToNative()}
                >
                  <EyeOff size={15} />
                  切回原桌面
                </button>
              ) : (
                <button
                  type="button"
                  className="od-cta-launch"
                  disabled={busyAction}
                  onClick={() => void handleStartOrResume()}
                >
                  <Play size={16} />
                  返回 Orbit Desktop
                </button>
              )}
              <button
                type="button"
                className="od-btn danger"
                disabled={busyAction}
                onClick={() => void handleStop()}
              >
                <Square size={14} />
                停止 Orbit Desktop
              </button>
            </>
          )}
        </div>
      </header>

      {(error || statusMsg) && (
        <div className={"od-banner" + (error ? " warn" : "")}>
          <span>{error ? `运行时异常：${error}` : statusMsg}</span>
          {!error && statusMsg && (
            <button type="button" className="od-btn" onClick={() => setStatusMsg("")}>
              收起
            </button>
          )}
        </div>
      )}

      <nav className="od-tabs" aria-label="Orbit Desktop 设置分类">
        {(
          [
            { id: "desktops", label: "多桌面与目录", icon: <FolderOpen size={15} /> },
            { id: "wallpaper", label: "独立壁纸", icon: <ImageIcon size={15} /> },
            { id: "dock", label: "常用栏（Orbit Dock）", icon: <LayoutGrid size={15} /> },
            { id: "todo", label: "待办清单", icon: <ListTodo size={15} /> },
            { id: "monitor", label: "系统监测", icon: <Activity size={15} /> },
            { id: "appearance", label: "外观与高级", icon: <Sliders size={15} /> },
          ] as const
        ).map(item => (
          <button
            key={item.id}
            type="button"
            className={"od-tab" + (tab === item.id ? " active" : "")}
            onClick={() => setTab(item.id)}
          >
            {item.icon}
            {item.label}
          </button>
        ))}
      </nav>

      {/* ==================== TAB 1: DESKTOPS & FOLDERS ==================== */}
      {tab === "desktops" && (
        <section className="od-card">
          <div className="od-card-head">
            <div>
              <h2>桌面列表与存储目录</h2>
              <small className="od-mono">
                默认根目录：{state?.desktopsRootDir ?? "加载中…"}
                {state?.desktopsRootFreeBytes != null
                  ? ` · 可用 ${formatBytes(state.desktopsRootFreeBytes)}`
                  : ""}
              </small>
            </div>
            <div className="od-row">
              <button
                type="button"
                className="od-btn primary"
                onClick={() => setQuickMigrateOpen(true)}
              >
                <ArrowLeftRight size={14} />
                快速迁移资源
              </button>
              <button
                type="button"
                className="od-btn primary"
                onClick={() =>
                  void runAction(
                    () => invoke("d0_create_desktop", { name: null, switchTo: true }),
                    "新建空白桌面"
                  )
                }
              >
                <Plus size={14} />
                新建空白桌面
              </button>
              <button
                type="button"
                className="od-btn"
                onClick={async () => {
                  const picked = await invoke<string | null>("d0_pick_folder_dialog", {
                    title: "选择要挂载为桌面的已有文件夹",
                  });
                  if (picked) {
                    await runAction(
                      () =>
                        invoke("d0_mount_folder_desktop", {
                          folder: picked,
                          name: null,
                          switchTo: true,
                        }),
                      "挂载文件夹桌面"
                    );
                  }
                }}
              >
                挂载已有文件夹
              </button>
              <button
                type="button"
                className="od-btn"
                onClick={async () => {
                  const picked = await invoke<string | null>("d0_pick_folder_dialog", {
                    title: "选择新建桌面的默认根目录",
                  });
                  if (picked) {
                    await runAction(
                      () => invoke("d0_set_desktops_root", { newRoot: picked }),
                      "更改默认根目录"
                    );
                  }
                }}
              >
                更改默认根目录
              </button>
              {(state?.archivedDesktops.length ?? 0) > 0 && (
                <button
                  type="button"
                  className={"od-btn" + (showArchived ? " active" : "")}
                  onClick={() => setShowArchived(v => !v)}
                >
                  已归档 ({state!.archivedDesktops.length})
                </button>
              )}
            </div>
          </div>

          {(state?.recoveryBackups?.length ?? 0) > 0 && !state?.desktopOffline && (
            <div className="od-banner warn">
              <span>
                检测到当前桌面目录存在 {state!.recoveryBackups!.length} 个历史备份文件（.orbitbak），请人工核对，软件不会自动删除或覆盖。
              </span>
              {activeDesktop && (
                <button
                  type="button"
                  className="od-btn"
                  onClick={() =>
                    void invoke("d0_reveal_desktop_folder", { desktopId: activeDesktop.id })
                  }
                >
                  打开目录核对
                </button>
              )}
            </div>
          )}

          <div className="od-desk-grid">
            {(state?.desktops ?? []).map(desk => {
              const isActive = desk.id === state?.activeDesktopId;
              const isEditing = editingDesktopId === desk.id;
              return (
                <div
                  key={desk.id}
                  className={
                    "od-desk-card" +
                    (isActive ? " active" : "") +
                    (desk.offline ? " offline" : "")
                  }
                >
                  <div className="od-row" style={{ justifyContent: "space-between" }}>
                    {isEditing ? (
                      <div className="od-row" style={{ flex: 1 }}>
                        <input
                          className="od-input"
                          style={{ flex: 1, minWidth: 120 }}
                          value={desktopNameDraft}
                          autoFocus
                          onChange={e => setDesktopNameDraft(e.target.value)}
                          onKeyDown={e => {
                            if (e.key === "Enter" && desktopNameDraft.trim()) {
                              void runAction(
                                () =>
                                  invoke("d0_rename_desktop", {
                                    desktopId: desk.id,
                                    newName: desktopNameDraft.trim(),
                                  }),
                                "修改显示名"
                              ).then(() => setEditingDesktopId(null));
                            } else if (e.key === "Escape") {
                              setEditingDesktopId(null);
                            }
                          }}
                        />
                        <button
                          type="button"
                          className="od-btn primary"
                          onClick={() => {
                            if (!desktopNameDraft.trim()) return;
                            void runAction(
                              () =>
                                invoke("d0_rename_desktop", {
                                  desktopId: desk.id,
                                  newName: desktopNameDraft.trim(),
                                }),
                              "修改显示名"
                            ).then(() => setEditingDesktopId(null));
                          }}
                        >
                          保存
                        </button>
                      </div>
                    ) : (
                      <strong style={{ fontSize: 14 }}>{desk.name}</strong>
                    )}
                    <div className="od-row">
                      {isActive && <span className="od-chip ok">当前</span>}
                      {desk.offline && <span className="od-chip bad">离线</span>}
                      <span className="od-chip">
                        {WALLPAPER_SOURCE_LABELS[desk.wallpaper.source] ?? desk.wallpaper.source}
                      </span>
                    </div>
                  </div>

                  <div className="od-meta-line">
                    <span>{desk.itemCount} 个项目</span>
                    <span>壁纸：{desk.wallpaperSummary}</span>
                  </div>
                  <div className="od-mono" style={{ color: "var(--muted)", wordBreak: "break-all" }}>
                    {desk.folder}
                  </div>
                  {desk.offline && (
                    <div className="od-banner warn" style={{ padding: "7px 10px" }}>
                      <span>{desk.offlineReason ?? "目录暂时离线"}</span>
                      <div className="od-row">
                        <button
                          type="button"
                          className="od-btn"
                          onClick={() => void invoke("d0_rescan_desktop")}
                        >
                          重试
                        </button>
                        <button
                          type="button"
                          className="od-btn"
                          onClick={async () => {
                            const picked = await invoke<string | null>("d0_pick_folder_dialog", {
                              title: `重新定位「${desk.name}」文件夹`,
                            });
                            if (picked) {
                              await runAction(
                                () =>
                                  invoke("d0_relocate_desktop_folder", {
                                    desktopId: desk.id,
                                    newFolder: picked,
                                  }),
                                "重新定位目录"
                              );
                            }
                          }}
                        >
                          重新定位
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="od-row" style={{ marginTop: 4 }}>
                    {!isActive && (
                      <button
                        type="button"
                        className="od-btn active"
                        onClick={() =>
                          void runAction(
                            () => invoke("d0_switch_desktop", { desktopId: desk.id }),
                            `切换至「${desk.name}」`
                          )
                        }
                      >
                        设为当前
                      </button>
                    )}
                    <button
                      type="button"
                      className="od-btn"
                      onClick={() => {
                        setWpTargetId(desk.id);
                        setTab("wallpaper");
                      }}
                    >
                      配壁纸
                    </button>
                    <button
                      type="button"
                      className="od-btn"
                      onClick={() => {
                        setEditingDesktopId(desk.id);
                        setDesktopNameDraft(desk.name);
                      }}
                    >
                      改名
                    </button>
                    <button
                      type="button"
                      className="od-btn"
                      disabled={desk.offline}
                      title="更改该桌面的磁盘存储目录并自动带走全部资源（其余设置不变）"
                      onClick={() => setMigratingDesktop(desk)}
                    >
                      <FolderInput size={13} />
                      迁移位置
                    </button>
                    <button
                      type="button"
                      className="od-btn"
                      onClick={() =>
                        void invoke("d0_reveal_desktop_folder", { desktopId: desk.id })
                      }
                    >
                      打开目录
                    </button>
                    <button
                      type="button"
                      className="od-btn"
                      onClick={() =>
                        void invoke("d0_copy_desktop_path", { desktopId: desk.id })
                      }
                    >
                      复制路径
                    </button>
                    <button
                      type="button"
                      className="od-btn"
                      onClick={() =>
                        void runAction(
                          () => invoke("d0_archive_desktop", { desktopId: desk.id }),
                          `归档「${desk.name}」`
                        )
                      }
                    >
                      归档
                    </button>
                    <button
                      type="button"
                      className="od-btn danger"
                      onClick={() => setConfirmUnlink(desk)}
                    >
                      <Trash2 size={13} />
                      取消关联
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {showArchived && (state?.archivedDesktops.length ?? 0) > 0 && (
            <div style={{ marginTop: 8 }}>
              <h3 style={{ fontSize: 13, color: "var(--muted)", margin: "0 0 8px" }}>
                已归档桌面（磁盘文件夹与布局坐标完整保留）
              </h3>
              <div className="od-desk-grid">
                {state!.archivedDesktops.map(desk => (
                  <div key={desk.id} className="od-desk-card">
                    <strong>{desk.name}</strong>
                    <div className="od-mono" style={{ color: "var(--muted)" }}>
                      {desk.folder}
                    </div>
                    <div className="od-row">
                      <button
                        type="button"
                        className="od-btn active"
                        onClick={() =>
                          void runAction(
                            () =>
                              invoke("d0_restore_desktop", {
                                desktopId: desk.id,
                                switchTo: true,
                              }),
                            `恢复「${desk.name}」`
                          )
                        }
                      >
                        恢复桌面
                      </button>
                      <button
                        type="button"
                        className="od-btn danger"
                        onClick={() => setConfirmUnlink(desk)}
                      >
                        取消关联
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* ==================== TAB 2: PER-DESKTOP WALLPAPER ==================== */}
      {tab === "wallpaper" && (
        <section className="od-card">
          <div className="od-card-head">
            <div>
              <h2>独立壁纸配置</h2>
              <small>每张桌面单独记住壁纸，启动前即可预先配置</small>
            </div>
            <div className="od-row">
              {(state?.desktops ?? []).map(desk => (
                <button
                  key={desk.id}
                  type="button"
                  className={"od-btn" + (targetDesktop?.id === desk.id ? " active" : "")}
                  onClick={() => setWpTargetId(desk.id)}
                >
                  {desk.name}
                </button>
              ))}
            </div>
          </div>

          {targetDesktop && (
            <>
              <div className="od-banner">
                <span>
                  正在配置 <strong>{targetDesktop.name}</strong> · 当前：{targetDesktop.wallpaperSummary}
                </span>
                <div className="od-row">
                  {state?.weActive.active && (
                    <button
                      type="button"
                      className="od-btn danger"
                      onClick={() =>
                        void runAction(
                          () => invoke("d0_we_stop_wallpaper", { clearBinding: false }),
                          "停止动态壁纸"
                        )
                      }
                    >
                      暂停动态壁纸
                    </button>
                  )}
                  <button
                    type="button"
                    className="od-btn"
                    onClick={() =>
                      void runAction(
                        () => invoke("d0_refresh_system_wallpaper"),
                        "刷新系统壁纸"
                      )
                    }
                  >
                    刷新系统壁纸
                  </button>
                </div>
              </div>

              <div className="od-row">
                {(["system", "local_image", "wallpaper_engine", "solid"] as WallpaperSource[]).map(
                  src => (
                    <button
                      key={src}
                      type="button"
                      className={"od-btn" + (targetWp.source === src ? " active" : "")}
                      onClick={() => {
                        if (src === "system") {
                          void setWallpaperForTarget(
                            { ...DEFAULT_WALLPAPER_CFG, source: "system" },
                            "跟随系统壁纸"
                          );
                        } else if (src === "solid") {
                          void setWallpaperForTarget(
                            {
                              ...DEFAULT_WALLPAPER_CFG,
                              source: "solid",
                              backgroundColor: customColor,
                            },
                            "纯色背景"
                          );
                        } else if (src === "local_image") {
                          void (async () => {
                            const picked = await invoke<string | null>(
                              "d0_pick_local_wallpaper_image"
                            );
                            if (picked) {
                              await setWallpaperForTarget(
                                {
                                  ...DEFAULT_WALLPAPER_CFG,
                                  source: "local_image",
                                  localPath: picked,
                                  position: targetWp.position || "fill",
                                  backgroundColor: targetWp.backgroundColor || "#0F172A",
                                },
                                "本地图片壁纸"
                              );
                            }
                          })();
                        } else if (!weLibrary) {
                          void runAction(
                            async () => {
                              const snap = await invoke<LocalLibrarySnapshot>(
                                "d0_we_scan_library",
                                { extraDirs: null }
                              );
                              setWeLibrary(snap);
                            },
                            "扫描 Wallpaper Engine 本机库"
                          );
                        }
                      }}
                    >
                      {WALLPAPER_SOURCE_LABELS[src]}
                    </button>
                  )
                )}
              </div>

              {targetWp.source === "local_image" && (
                <div className="od-row">
                  <button
                    type="button"
                    className="od-btn primary"
                    onClick={async () => {
                      const picked = await invoke<string | null>("d0_pick_local_wallpaper_image");
                      if (picked) {
                        await setWallpaperForTarget(
                          {
                            ...targetWp,
                            source: "local_image",
                            localPath: picked,
                          },
                          "本地图片"
                        );
                      }
                    }}
                  >
                    更换本地图片
                  </button>
                  {WALLPAPER_POSITIONS.map(p => (
                    <button
                      key={p.value}
                      type="button"
                      className={"od-btn" + (targetWp.position === p.value ? " active" : "")}
                      onClick={() =>
                        void setWallpaperForTarget(
                          { ...targetWp, source: "local_image", position: p.value },
                          `图片适配（${p.label}）`
                        )
                      }
                    >
                      {p.label}
                    </button>
                  ))}
                  {targetWp.localPath && (
                    <span className="od-mono" style={{ color: "var(--muted)" }}>
                      {targetWp.localPath}
                    </span>
                  )}
                </div>
              )}

              {targetWp.source === "solid" && (
                <div className="od-row">
                  <input
                    type="color"
                    value={customColor}
                    onChange={e => setCustomColor(e.target.value)}
                    aria-label="自定义背景颜色"
                  />
                  <button
                    type="button"
                    className="od-btn primary"
                    onClick={() =>
                      void setWallpaperForTarget(
                        {
                          ...DEFAULT_WALLPAPER_CFG,
                          source: "solid",
                          backgroundColor: customColor,
                        },
                        `纯色 ${customColor}`
                      )
                    }
                  >
                    应用颜色
                  </button>
                  {SOLID_PRESETS.map(hex => (
                    <button
                      key={hex}
                      type="button"
                      className="od-color-swatch"
                      style={{ background: hex }}
                      title={hex}
                      onClick={() => {
                        setCustomColor(hex);
                        void setWallpaperForTarget(
                          { ...DEFAULT_WALLPAPER_CFG, source: "solid", backgroundColor: hex },
                          `纯色 ${hex}`
                        );
                      }}
                    />
                  ))}
                </div>
              )}

              <div className="od-card" style={{ background: "var(--surface-2)" }}>
                <div className="od-card-head">
                  <div>
                    <h2 style={{ fontSize: 13.5 }}>Wallpaper Engine 动态壁纸库</h2>
                    <small>
                      {state?.weDiscovery?.runningWeExe
                        ? `已检测到运行中：PID ${state.weDiscovery.runningWePid}`
                        : "点击扫描可自动发现 Steam 与 Wallpaper Engine 本机作品"}
                    </small>
                  </div>
                  <div className="od-row">
                    <button
                      type="button"
                      className="od-btn primary"
                      onClick={() =>
                        void runAction(async () => {
                          const snap = await invoke<LocalLibrarySnapshot>("d0_we_scan_library", {
                            extraDirs: null,
                          });
                          setWeLibrary(snap);
                        }, "扫描本机壁纸库")
                      }
                    >
                      扫描本机库
                    </button>
                    <button
                      type="button"
                      className="od-btn"
                      onClick={() =>
                        void runAction(async () => {
                          const probe = await invoke<GetWallpaperProbe>(
                            "d0_we_probe_get_wallpaper"
                          );
                          setWeProbe(probe);
                        }, "探测当前动态壁纸")
                      }
                    >
                      探测运行状态
                    </button>
                    {state?.weSteamAuth.connected ? (
                      <button
                        type="button"
                        className="od-btn"
                        onClick={() => void invoke("d0_we_disconnect_steam")}
                      >
                        断开 Steam ({state.weSteamAuth.steamId})
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="od-btn"
                        onClick={() =>
                          void runAction(
                            () => invoke("d0_we_start_steam_openid"),
                            "Steam OpenID 登录"
                          )
                        }
                      >
                        连接 Steam
                      </button>
                    )}
                  </div>
                </div>

                <div className="od-row">
                  <input
                    className="od-input"
                    style={{ flex: 1, minWidth: 220 }}
                    placeholder="粘贴 Steam 创意工坊链接或作品 ID"
                    value={weWorkshopInput}
                    onChange={e => setWeWorkshopInput(e.target.value)}
                  />
                  <button
                    type="button"
                    className="od-btn"
                    onClick={() => {
                      if (!weWorkshopInput.trim()) return;
                      void runAction(
                        () =>
                          invoke("d0_we_open_workshop_url", {
                            input: weWorkshopInput.trim(),
                          }),
                        "打开创意工坊作品"
                      );
                    }}
                  >
                    解析 / 打开工坊
                  </button>
                </div>

                {weProbe && (
                  <div className="od-meta-line od-mono">{weProbe.note}</div>
                )}

                {weLibrary && (
                  <>
                    <div className="od-row">
                      {(
                        [
                          ["all", "全部"],
                          ["scene", "场景"],
                          ["video", "视频"],
                          ["web", "网页"],
                        ] as const
                      ).map(([k, label]) => (
                        <button
                          key={k}
                          type="button"
                          className={"od-btn" + (weFilter === k ? " active" : "")}
                          onClick={() => setWeFilter(k)}
                        >
                          {label}{" "}
                          {k === "all"
                            ? `(${weLibrary.items.length})`
                            : `(${weLibrary.countsByKind[k] ?? 0})`}
                        </button>
                      ))}
                      <input
                        className="od-input"
                        style={{ flex: 1, minWidth: 160 }}
                        placeholder="筛选标题 / 标签 / ID"
                        value={weSearch}
                        onChange={e => setWeSearch(e.target.value)}
                      />
                    </div>
                    <div className="od-we-grid">
                      {filteredWeItems.map(item => {
                        const boundTo =
                          desktopsUsingProject.get(item.projectJson.toLowerCase()) ?? [];
                        const isTargetBound =
                          targetWp.source === "wallpaper_engine" &&
                          targetWp.weProjectJson?.toLowerCase() === item.projectJson.toLowerCase();
                        return (
                          <div
                            key={item.id}
                            className={"od-we-card" + (isTargetBound ? " active" : "")}
                          >
                            <div className="od-we-thumb">
                              {item.previewDataUrl ? (
                                <img src={item.previewDataUrl} alt="" />
                              ) : (
                                <span>{item.kind}</span>
                              )}
                            </div>
                            <div className="od-we-title" title={item.title}>
                              {item.title}
                            </div>
                            <div className="od-meta-line" style={{ justifyContent: "space-between" }}>
                              <span>
                                {item.kind} · {(item.approxSizeBytes / (1024 * 1024)).toFixed(1)} MB
                              </span>
                              {boundTo.length > 0 && (
                                <span style={{ color: "var(--teal-soft)" }}>
                                  已绑 {boundTo.length} 桌
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              className={"od-btn" + (isTargetBound ? " active" : "")}
                              disabled={weBusy || item.blockedByDefault}
                              onClick={() => void applyWeToTarget(item)}
                            >
                              {item.blockedByDefault
                                ? "已禁止应用型"
                                : isTargetBound
                                ? `已绑「${targetDesktop.name}」`
                                : `绑定到「${targetDesktop.name}」`}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>

              <div>
                <h3 style={{ fontSize: 13, color: "var(--muted)", margin: "6px 0" }}>
                  全部桌面壁纸绑定总览
                </h3>
                <table className="od-table">
                  <thead>
                    <tr>
                      <th>桌面</th>
                      <th>来源</th>
                      <th>当前绑定</th>
                      <th style={{ width: 90 }}>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(state?.desktops ?? []).map(d => (
                      <tr key={d.id}>
                        <td>{d.name}</td>
                        <td>{WALLPAPER_SOURCE_LABELS[d.wallpaper.source] ?? d.wallpaper.source}</td>
                        <td style={{ color: "var(--soft)" }}>{d.wallpaperSummary}</td>
                        <td>
                          <button
                            type="button"
                            className="od-btn"
                            onClick={() => setWpTargetId(d.id)}
                          >
                            编辑
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      )}

      {/* ==================== TAB 3: ORBIT DOCK SETTINGS ==================== */}
      {tab === "dock" && (
        <section className="od-card">
          <div className="od-card-head">
            <div>
              <h2>常用栏（Orbit Dock）</h2>
              <small>类 macOS 常用软件与网站栏，支持自定义共享模式、位置与大小</small>
            </div>
            <span className={"od-chip" + (dock.enabled ? " ok" : "")}>
              {dock.enabled ? "默认启用" : "已关闭"}
            </span>
          </div>

          <div className="od-banner">
            <span>
              当前作用域：
              <strong>{dock.scope === "global" ? "全局共享" : `桌面「${activeDesktop?.name ?? "当前"}」`}</strong>
              {" · "}已固定 {state?.dockEntries?.length ?? 0} 个条目/文件夹。点击常用栏最右端展开资源卡片目录，支持拖拽加入（原卡片不动）、拖离移除、两项叠放创建文件夹。
            </span>
          </div>

          <div className="od-dock-stage">
            <div className="od-dock-stage-hint">
              <div>
                位置：{DOCK_POSITION_OPTIONS.find(o => o.value === dock.position)?.label} · 图标：
                {dock.iconSizePx}px
              </div>
              <div>
                模式：{dock.scope === "global" ? "全局共享一套常用栏" : "每张桌面独立一套常用栏"}
              </div>
            </div>
            <div
              className={
                `od-dock-preview pos-${dock.position}` + (!dock.enabled ? " is-disabled" : "")
              }
            >
              {dock.showThisPc && (
                <div
                  className="od-dock-preview-slot"
                  style={{ width: previewScale, height: previewScale }}
                  title="此电脑"
                >
                  电脑
                </div>
              )}
              {dock.showRecycleBin && (
                <div
                  className="od-dock-preview-slot"
                  style={{ width: previewScale, height: previewScale }}
                  title="回收站"
                >
                  回收
                </div>
              )}
              {(dock.showThisPc || dock.showRecycleBin) && <div className="od-dock-preview-sep" />}
              <div
                className="od-dock-preview-slot"
                style={{ width: previewScale, height: previewScale }}
              >
                应用
              </div>
              <div
                className="od-dock-preview-slot folder"
                style={{ width: previewScale, height: previewScale }}
              >
                组
              </div>
              <div
                className="od-dock-preview-slot"
                style={{ width: previewScale, height: previewScale }}
              >
                网站
              </div>
              <div className="od-dock-preview-sep" />
              <div
                className="od-dock-preview-slot accent"
                style={{ width: previewScale, height: previewScale }}
                title="展开资源卡片目录"
              >
                卡片
              </div>
            </div>
          </div>

          <div className="od-setting-row">
            <div className="od-setting-label">
              <strong>启用常用栏（Orbit Dock）</strong>
              <small>默认开启，在 Orbit Desktop 运行期间悬浮于设定边缘</small>
            </div>
            <button
              type="button"
              className={"od-btn" + (dock.enabled ? " active" : "")}
              onClick={() => updateDock({ enabled: !dock.enabled })}
            >
              {dock.enabled ? "已启用" : "已停用"}
            </button>
          </div>

          <div className="od-setting-row">
            <div className="od-setting-label">
              <strong>常用栏共享方式</strong>
              <small>
                {dock.scope === "global"
                  ? "所有桌面共用同一套常用软件、网站与文件夹"
                  : "切换不同桌面时自动切换为该桌面专属常用栏"}
              </small>
            </div>
            <div className="od-row">
              {(
                [
                  ["global", "全局共享一套"],
                  ["perDesktop", "每张桌面独立一套"],
                ] as Array<[DockScope, string]>
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  className={"od-btn" + (dock.scope === val ? " active" : "")}
                  onClick={() => updateDock({ scope: val })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="od-setting-row">
            <div className="od-setting-label">
              <strong>显示位置</strong>
              <small>选择常用栏停靠在屏幕的哪一条边缘</small>
            </div>
            <div className="od-row">
              {DOCK_POSITION_OPTIONS.map(opt => (
                <button
                  key={opt.value}
                  type="button"
                  className={"od-btn" + (dock.position === opt.value ? " active" : "")}
                  onClick={() => updateDock({ position: opt.value })}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="od-setting-row">
            <div className="od-setting-label">
              <strong>图标大小</strong>
              <small>支持预设档位或 36px–72px 无级微调</small>
            </div>
            <div className="od-row">
              {DOCK_SIZE_PRESETS.map(p => (
                <button
                  key={p.px}
                  type="button"
                  className={"od-btn" + (dock.iconSizePx === p.px ? " active" : "")}
                  onClick={() => updateDock({ iconSizePx: p.px })}
                >
                  {p.label}
                </button>
              ))}
              <SmoothSlider
                min={36}
                max={72}
                step={2}
                value={dock.iconSizePx}
                ariaLabel="Orbit Dock 图标大小"
                onCommit={px => updateDock({ iconSizePx: px })}
              />
              <span className="od-mono" style={{ minWidth: 42, textAlign: "right" }}>
                {dock.iconSizePx}px
              </span>
            </div>
          </div>

          <div className="od-setting-row">
            <div className="od-setting-label">
              <strong>悬停放大效果</strong>
              <small>鼠标经过常用栏图标时提供柔和的 macOS 式放大反馈</small>
            </div>
            <button
              type="button"
              className={"od-btn" + (dock.magnification ? " active" : "")}
              onClick={() => updateDock({ magnification: !dock.magnification })}
            >
              {dock.magnification ? "已开启" : "已关闭"}
            </button>
          </div>

          <div className="od-setting-row">
            <div className="od-setting-label">
              <strong>自动隐藏常用栏</strong>
              <small>非悬停时收起为边缘细条，给壁纸与文件留出更大空间</small>
            </div>
            <button
              type="button"
              className={"od-btn" + (dock.autoHide ? " active" : "")}
              onClick={() => updateDock({ autoHide: !dock.autoHide })}
            >
              {dock.autoHide ? "已开启" : "已关闭"}
            </button>
          </div>

          <div className="od-setting-row">
            <div className="od-setting-label">
              <strong>固定系统入口</strong>
              <small>快速访问此电脑与回收站，无需在桌面堆积系统图标</small>
            </div>
            <div className="od-row">
              <button
                type="button"
                className={"od-btn" + (dock.showThisPc ? " active" : "")}
                onClick={() => updateDock({ showThisPc: !dock.showThisPc })}
              >
                {dock.showThisPc ? "✓ 此电脑" : "此电脑"}
              </button>
              <button
                type="button"
                className={"od-btn" + (dock.showRecycleBin ? " active" : "")}
                onClick={() => updateDock({ showRecycleBin: !dock.showRecycleBin })}
              >
                {dock.showRecycleBin ? "✓ 回收站" : "回收站"}
              </button>
            </div>
          </div>
        </section>
      )}

      {/* ==================== TAB 4: DESKTOP TODO LIST ==================== */}
      {tab === "todo" && (() => {
        const todoOpacityPct = opacityToPercent(todo.opacity, DEFAULT_TODO_SETTINGS.opacity);
        const todoAlpha = todoOpacityPct / 100;
        return (
        <section className="od-card">
          <div className="od-card-head">
            <div>
              <h2>桌面待办清单</h2>
              <small>
                参考滴答清单 / Things 经典桌面设计：优先级、置顶、截止日期、标签、子任务与主窗口任务清单实时双向同步，也可随时选择不显示
              </small>
            </div>
            <span className={"od-chip" + (todo.enabled ? " ok" : "")}>
              {todo.enabled ? "桌面显示中" : "已隐藏（不显示）"}
            </span>
          </div>

          <div className="od-widget-stage">
            <div
              className={
                `od-todo-preview theme-${todo.themeStyle}` + (!todo.enabled ? " is-disabled" : "")
              }
              style={{
                fontSize: `${todo.fontSizePx}px`,
                color:
                  todo.themeStyle === "paper"
                    ? "#292524"
                    : todo.themeStyle === "galaxy"
                    ? "#f4f1ea"
                    : "rgb(var(--d0-text-rgb, 241, 245, 249))",
                backgroundColor:
                  todo.themeStyle === "paper"
                    ? `rgba(253, 248, 236, ${todoAlpha.toFixed(2)})`
                    : todo.themeStyle === "galaxy"
                    ? `rgba(14, 20, 38, ${todoAlpha.toFixed(2)})`
                    : todo.themeStyle === "minimal"
                    ? `rgba(var(--d0-surface-rgb, 10, 15, 28), ${(todoAlpha * 0.72).toFixed(2)})`
                    : `rgba(var(--d0-surface-rgb, 15, 23, 42), ${todoAlpha.toFixed(2)})`,
                borderColor:
                  todo.themeStyle === "paper"
                    ? `rgba(180, 145, 92, ${(todoAlpha * 0.42).toFixed(2)})`
                    : todo.themeStyle === "galaxy"
                    ? `rgba(214, 168, 92, ${(todoAlpha * 0.44).toFixed(2)})`
                    : `rgba(var(--d0-line-strong-rgb, 255, 255, 255), ${Math.min(0.85, todoAlpha * 0.45 + 0.12).toFixed(2)})`,
              }}
            >
              <div className="od-todo-preview-head">
                <strong>待办清单</strong>
                <span>{todo.enabled ? "3 项待办" : "已隐藏"}</span>
              </div>
              {todo.showProgress && (
                <div className="od-todo-preview-prog">
                  <div className="od-todo-preview-prog-track">
                    <div className="od-todo-preview-prog-fill" style={{ width: "62%" }} />
                  </div>
                  <span>5/8</span>
                </div>
              )}
              {todo.showQuickAdd && (
                <div className="od-todo-preview-input">＋ 快速记一条待办，按 Enter 添加…</div>
              )}
              <div className="od-todo-preview-row">
                <span className="od-todo-dot p3" />
                <div className="od-todo-preview-copy">
                  <div>完成本周需求评审文档</div>
                  <div className="od-todo-preview-chips">
                    {todo.showPriority && <em className="p3">高</em>}
                    {todo.showDueDate && <em className="today">今天</em>}
                    {todo.showTags && <em className="tag">#工作</em>}
                    <em>2/3</em>
                  </div>
                  {todo.showDetails && <small>补充接口字段说明与验收用例</small>}
                </div>
              </div>
              <div className="od-todo-preview-row">
                <span className="od-todo-dot p2" />
                <div className="od-todo-preview-copy">
                  <div>整理桌面项目归档文件</div>
                  <div className="od-todo-preview-chips">
                    {todo.showPriority && <em className="p2">中</em>}
                    {todo.showDueDate && <em>明天</em>}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="od-setting-row">
            <div className="od-setting-label">
              <strong>在 Orbit Desktop 显示待办清单</strong>
              <small>关闭后完全隐藏桌面待办浮窗，不影响主窗口中的任务清单数据</small>
            </div>
            <div className="od-row">
              <button
                type="button"
                className={"od-btn" + (todo.enabled ? " active" : "")}
                onClick={() => updateTodo({ enabled: true })}
              >
                显示待办清单
              </button>
              <button
                type="button"
                className={"od-btn" + (!todo.enabled ? " active" : "")}
                onClick={() => updateTodo({ enabled: false })}
              >
                不显示
              </button>
            </div>
          </div>

          <div className="od-setting-row">
            <div className="od-setting-label">
              <strong>视觉主题风格</strong>
              <small>
                {TODO_THEME_OPTIONS.find(o => o.value === todo.themeStyle)?.desc}
              </small>
            </div>
            <div className="od-row">
              {TODO_THEME_OPTIONS.map(opt => (
                <button
                  key={opt.value}
                  type="button"
                  className={"od-btn" + (todo.themeStyle === opt.value ? " active" : "")}
                  onClick={() => updateTodo({ themeStyle: opt.value })}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="od-setting-row">
            <div className="od-setting-label">
              <strong>背景透明度</strong>
              <small>支持 0% 完全透明贴合壁纸到 100% 实底卡片</small>
            </div>
            <div className="od-row">
              {[
                { label: "透明", val: 0 },
                { label: "轻透", val: 45 },
                { label: "玻璃", val: 84 },
                { label: "实底", val: 100 },
              ].map(p => (
                <button
                  key={p.val}
                  type="button"
                  className={"od-btn" + (todoOpacityPct === p.val ? " active" : "")}
                  onClick={() => updateTodo({ opacity: p.val / 100 })}
                >
                  {p.label}
                </button>
              ))}
              <SmoothSlider
                min={0}
                max={100}
                step={1}
                value={todoOpacityPct}
                ariaLabel="桌面待办背景透明度"
                onCommit={pct => updateTodo({ opacity: pct / 100 })}
              />
              <span className="od-mono" style={{ minWidth: 42, textAlign: "right" }}>
                {todoOpacityPct}%
              </span>
            </div>
          </div>

          <div className="od-setting-row">
            <div className="od-setting-label">
              <strong>字体大小</strong>
              <small>调节待办列表的文字与角标缩放比例（11px–20px）</small>
            </div>
            <div className="od-row">
              {[12, 13, 15, 18].map(px => (
                <button
                  key={px}
                  type="button"
                  className={"od-btn" + (todo.fontSizePx === px ? " active" : "")}
                  onClick={() => updateTodo({ fontSizePx: px })}
                >
                  {px}px
                </button>
              ))}
              <SmoothSlider
                min={11}
                max={20}
                step={1}
                value={todo.fontSizePx}
                ariaLabel="桌面待办字体大小"
                onCommit={px => updateTodo({ fontSizePx: px })}
              />
              <span className="od-mono" style={{ minWidth: 42, textAlign: "right" }}>
                {todo.fontSizePx}px
              </span>
            </div>
          </div>

          <div className="od-setting-row">
            <div className="od-setting-label">
              <strong>卡片尺寸（宽度 / 最大高度）</strong>
              <small>超出最大高度时内部平滑滚动，不遮挡桌面其他内容</small>
            </div>
            <div className="od-row">
              <span className="od-mono">宽</span>
              <SmoothSlider
                style={{ width: 120 }}
                min={260}
                max={520}
                step={10}
                value={todo.widthPx}
                ariaLabel="桌面待办宽度"
                onCommit={px => updateTodo({ widthPx: px })}
              />
              <span className="od-mono" style={{ minWidth: 42 }}>
                {todo.widthPx}px
              </span>
              <span className="od-mono">高</span>
              <SmoothSlider
                style={{ width: 120 }}
                min={240}
                max={820}
                step={20}
                value={todo.maxHeightPx}
                ariaLabel="桌面待办最大高度"
                onCommit={px => updateTodo({ maxHeightPx: px })}
              />
              <span className="od-mono" style={{ minWidth: 42 }}>
                {todo.maxHeightPx}px
              </span>
            </div>
          </div>

          <div className="od-setting-row">
            <div className="od-setting-label">
              <strong>默认视图与排序方式</strong>
              <small>进入桌面时默认聚焦的待办分类和排序规则</small>
            </div>
            <div className="od-row">
              <select
                className="od-input"
                value={todo.defaultFilter}
                aria-label="默认待办视图"
                onChange={e => updateTodo({ defaultFilter: e.target.value as TodoFilterId })}
              >
                {TODO_FILTER_OPTIONS.map(opt => (
                  <option key={opt.value} value={opt.value}>
                    默认视图：{opt.label}
                  </option>
                ))}
              </select>
              <select
                className="od-input"
                value={todo.sortMode}
                aria-label="默认待办排序"
                onChange={e => updateTodo({ sortMode: e.target.value as TodoSortMode })}
              >
                {TODO_SORT_OPTIONS.map(opt => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="od-setting-row">
            <div className="od-setting-label">
              <strong>显示元素与交互项</strong>
              <small>按个人习惯自由开关进度条、快速添加栏、优先级、日期、标签与备注预览</small>
            </div>
            <div className="od-row">
              {(
                [
                  ["showProgress", "进度条"],
                  ["showQuickAdd", "快速添加栏"],
                  ["showCompleted", "已完成折叠区"],
                  ["showPriority", "优先级色标"],
                  ["showDueDate", "截止日期"],
                  ["showTags", "标签徽章"],
                  ["showDetails", "备注预览"],
                ] as const
              ).map(([field, label]) => (
                <button
                  key={field}
                  type="button"
                  className={"od-btn" + (todo[field] ? " active" : "")}
                  onClick={() => updateTodo({ [field]: !todo[field] })}
                >
                  {todo[field] ? `✓ ${label}` : label}
                </button>
              ))}
            </div>
          </div>

          <div className="od-setting-row">
            <div className="od-setting-label">
              <strong>桌面位置与折叠状态</strong>
              <small>在桌面拖动待办标题栏即可自由摆放；锁定后防止误拖</small>
            </div>
            <div className="od-row">
              <button
                type="button"
                className={"od-btn" + (todo.locked ? " active" : "")}
                onClick={() => updateTodo({ locked: !todo.locked })}
              >
                {todo.locked ? "✓ 已锁定位置" : "允许拖动"}
              </button>
              <button
                type="button"
                className={"od-btn" + (todo.collapsed ? " active" : "")}
                onClick={() => updateTodo({ collapsed: !todo.collapsed })}
              >
                {todo.collapsed ? "✓ 收起为胶囊" : "展开完整面板"}
              </button>
              <button
                type="button"
                className="od-btn"
                onClick={() => updateTodo({ resetPosition: true })}
              >
                <RotateCcw size={13} />
                重置默认位置
              </button>
            </div>
          </div>
        </section>
        );
      })()}

      {/* ==================== TAB 5: CPU / MEMORY / GPU SYSTEM MONITOR ==================== */}
      {tab === "monitor" && (() => {
        const monOpacityPct = opacityToPercent(monitor.opacity, DEFAULT_MONITOR_SETTINGS.opacity);
        const monTextOpacityPct = Math.max(
          35,
          opacityToPercent(monitor.textOpacity, DEFAULT_MONITOR_SETTINGS.textOpacity)
        );
        const monBgAlpha = monOpacityPct / 100;
        const monTxtAlpha = monTextOpacityPct / 100;
        const anyMetricOn = monitor.showCpu || monitor.showMemory || monitor.showGpu;
        const effectivelyVisible = monitor.enabled && anyMetricOn;
        const cpuPct = liveSample ? Math.round(liveSample.cpuPercent) : 28;
        const memPct = liveSample ? Math.round(liveSample.memoryPercent) : 54;
        const gpuPct = liveSample?.gpuPercent != null ? Math.round(liveSample.gpuPercent) : null;
        const memDetail = liveSample
          ? `${liveSample.memoryUsedGb.toFixed(1)}/${liveSample.memoryTotalGb.toFixed(0)}G`
          : "17.2/32G";
        const gpuDetail =
          liveSample?.gpuMemoryUsedGb != null ? `${liveSample.gpuMemoryUsedGb.toFixed(1)}G` : undefined;
        const previewMetrics = [
          monitor.showCpu && { key: "cpu", label: "CPU", val: cpuPct, icon: <Cpu size={Math.max(12, Math.round(monitor.fontSizePx * 0.9))} /> },
          monitor.showMemory && {
            key: "mem",
            label: "内存",
            val: memPct,
            detail: monitor.showMemoryDetail ? memDetail : undefined,
            icon: <MemoryStick size={Math.max(12, Math.round(monitor.fontSizePx * 0.9))} />,
          },
          monitor.showGpu && {
            key: "gpu",
            label: "GPU",
            val: gpuPct,
            detail: monitor.showMemoryDetail ? gpuDetail : undefined,
            icon: <Gauge size={Math.max(12, Math.round(monitor.fontSizePx * 0.9))} />,
          },
        ].filter(Boolean) as Array<{
          key: string;
          label: string;
          val: number | null;
          detail?: string;
          icon: JSX.Element;
        }>;

        return (
          <section className="od-card">
            <div className="od-card-head">
              <div>
                <h2>CPU / 内存 / GPU 实时监测</h2>
                <small>
                  支持自定义透明度、字体大小、排版样式，并可自由选择只显示任意 1~3 项或完全隐藏
                </small>
              </div>
              <span className={"od-chip" + (effectivelyVisible ? " ok" : "")}>
                {effectivelyVisible
                  ? `显示 ${previewMetrics.map(m => m.label).join(" · ")}`
                  : "已隐藏（不显示）"}
              </span>
            </div>

            <div className="od-widget-stage">
              {effectivelyVisible ? (
                <div
                  className={
                    `od-mon-preview layout-${monitor.layout}` +
                    (monOpacityPct <= 6 ? " is-frameless" : "")
                  }
                  style={{
                    fontSize: `${monitor.fontSizePx}px`,
                    color: `rgba(var(--d0-text-rgb, 241, 245, 249), ${monTxtAlpha.toFixed(2)})`,
                    backgroundColor:
                      monOpacityPct <= 6
                        ? "transparent"
                        : `rgba(var(--d0-surface-rgb, 10, 16, 30), ${monBgAlpha.toFixed(2)})`,
                    borderColor:
                      monOpacityPct <= 6
                        ? "transparent"
                        : `rgba(var(--d0-line-strong-rgb, 255, 255, 255), ${Math.min(0.85, monBgAlpha * 0.42 + 0.1).toFixed(2)})`,
                  }}
                >
                  {previewMetrics.map(m => {
                    const cls =
                      m.val == null ? "na" : m.val >= 85 ? "high" : m.val >= 65 ? "mid" : "low";
                    return (
                      <div key={m.key} className={`od-mon-preview-item level-${cls}`}>
                        <div className="od-mon-preview-line">
                          <span className="od-mon-preview-lbl">
                            {m.icon}
                            {m.label}
                          </span>
                          <span className="od-mon-preview-val">
                            {m.detail && <small>{m.detail}</small>}
                            <strong>{m.val != null ? `${m.val}%` : "--%"}</strong>
                          </span>
                        </div>
                        {monitor.showBars && monitor.layout !== "compact" && (
                          <div className="od-mon-preview-bar">
                            <div
                              className="od-mon-preview-fill"
                              style={{ width: `${m.val ?? 0}%` }}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="od-dock-stage-hint">
                  性能监测当前处于「不显示」状态
                  <br />
                  开启下方总开关并至少勾选一项指标即可实时预览
                </div>
              )}
            </div>

            <div className="od-setting-row">
              <div className="od-setting-label">
                <strong>监测浮层总开关</strong>
                <small>关闭后停止后台采样并隐藏桌面浮层，零额外资源开销</small>
              </div>
              <div className="od-row">
                <button
                  type="button"
                  className={"od-btn" + (monitor.enabled ? " active" : "")}
                  onClick={() => updateMonitor({ enabled: true })}
                >
                  显示监测浮层
                </button>
                <button
                  type="button"
                  className={"od-btn" + (!monitor.enabled ? " active" : "")}
                  onClick={() => updateMonitor({ enabled: false })}
                >
                  不显示
                </button>
              </div>
            </div>

            <div className="od-setting-row">
              <div className="od-setting-label">
                <strong>显示内容（自由组合）</strong>
                <small>可单独勾选某一项、任意组合两项，或全部显示 / 隐藏</small>
              </div>
              <div className="od-row">
                <button
                  type="button"
                  className={"od-btn" + (monitor.showCpu ? " active" : "")}
                  onClick={() => updateMonitor({ showCpu: !monitor.showCpu, enabled: true })}
                >
                  <Cpu size={13} />
                  {monitor.showCpu ? "✓ CPU" : "CPU"}
                </button>
                <button
                  type="button"
                  className={"od-btn" + (monitor.showMemory ? " active" : "")}
                  onClick={() => updateMonitor({ showMemory: !monitor.showMemory, enabled: true })}
                >
                  <MemoryStick size={13} />
                  {monitor.showMemory ? "✓ 内存" : "内存"}
                </button>
                <button
                  type="button"
                  className={"od-btn" + (monitor.showGpu ? " active" : "")}
                  onClick={() => updateMonitor({ showGpu: !monitor.showGpu, enabled: true })}
                >
                  <Gauge size={13} />
                  {monitor.showGpu ? "✓ GPU" : "GPU"}
                </button>
                <button
                  type="button"
                  className="od-btn"
                  onClick={() =>
                    updateMonitor({ enabled: true, showCpu: true, showMemory: true, showGpu: true })
                  }
                >
                  全选
                </button>
                <button
                  type="button"
                  className="od-btn"
                  onClick={() =>
                    updateMonitor({ enabled: true, showCpu: true, showMemory: true, showGpu: false })
                  }
                >
                  仅 CPU+内存
                </button>
                <button
                  type="button"
                  className="od-btn"
                  onClick={() =>
                    updateMonitor({ enabled: false, showCpu: false, showMemory: false, showGpu: false })
                  }
                >
                  全部隐藏
                </button>
              </div>
            </div>

            <div className="od-setting-row">
              <div className="od-setting-label">
                <strong>背景透明度</strong>
                <small>调至 0% 时切换为无边框纯文字悬浮 HUD，极简贴合壁纸</small>
              </div>
              <div className="od-row">
                {[
                  { label: "纯字 0%", val: 0 },
                  { label: "轻透 40%", val: 40 },
                  { label: "玻璃 76%", val: 76 },
                  { label: "实底 100%", val: 100 },
                ].map(p => (
                  <button
                    key={p.val}
                    type="button"
                    className={"od-btn" + (monOpacityPct === p.val ? " active" : "")}
                    onClick={() => updateMonitor({ opacity: p.val / 100 })}
                  >
                    {p.label}
                  </button>
                ))}
                <SmoothSlider
                  min={0}
                  max={100}
                  step={1}
                  value={monOpacityPct}
                  ariaLabel="系统监测背景透明度"
                  onCommit={pct => updateMonitor({ opacity: pct / 100 })}
                />
                <span className="od-mono" style={{ minWidth: 42, textAlign: "right" }}>
                  {monOpacityPct}%
                </span>
              </div>
            </div>

            <div className="od-setting-row">
              <div className="od-setting-label">
                <strong>文字不透明度</strong>
                <small>降低文字不透明度可获得柔和的氛围感数值展示（35%–100%）</small>
              </div>
              <div className="od-row">
                <SmoothSlider
                  min={35}
                  max={100}
                  step={1}
                  value={monTextOpacityPct}
                  ariaLabel="系统监测文字不透明度"
                  onCommit={pct => updateMonitor({ textOpacity: pct / 100 })}
                />
                <span className="od-mono" style={{ minWidth: 42, textAlign: "right" }}>
                  {monTextOpacityPct}%
                </span>
              </div>
            </div>

            <div className="od-setting-row">
              <div className="od-setting-label">
                <strong>字体大小</strong>
                <small>支持 11px–32px 无级缩放，图标与进度条按比例自适应</small>
              </div>
              <div className="od-row">
                {[
                  { label: "小 12px", px: 12 },
                  { label: "标准 14px", px: 14 },
                  { label: "大 18px", px: 18 },
                  { label: "超大 24px", px: 24 },
                ].map(p => (
                  <button
                    key={p.px}
                    type="button"
                    className={"od-btn" + (monitor.fontSizePx === p.px ? " active" : "")}
                    onClick={() => updateMonitor({ fontSizePx: p.px })}
                  >
                    {p.label}
                  </button>
                ))}
                <SmoothSlider
                  min={11}
                  max={32}
                  step={1}
                  value={monitor.fontSizePx}
                  ariaLabel="系统监测字体大小"
                  onCommit={px => updateMonitor({ fontSizePx: px })}
                />
                <span className="od-mono" style={{ minWidth: 42, textAlign: "right" }}>
                  {monitor.fontSizePx}px
                </span>
              </div>
            </div>

            <div className="od-setting-row">
              <div className="od-setting-label">
                <strong>布局样式与细节</strong>
                <small>
                  {MONITOR_LAYOUT_OPTIONS.find(o => o.value === monitor.layout)?.desc}
                </small>
              </div>
              <div className="od-row">
                {MONITOR_LAYOUT_OPTIONS.map(opt => (
                  <button
                    key={opt.value}
                    type="button"
                    className={"od-btn" + (monitor.layout === opt.value ? " active" : "")}
                    onClick={() => updateMonitor({ layout: opt.value })}
                  >
                    {opt.label}
                  </button>
                ))}
                <button
                  type="button"
                  className={"od-btn" + (monitor.showMemoryDetail ? " active" : "")}
                  onClick={() => updateMonitor({ showMemoryDetail: !monitor.showMemoryDetail })}
                >
                  {monitor.showMemoryDetail ? "✓ 显示 GB 数值" : "显示 GB 数值"}
                </button>
                <button
                  type="button"
                  className={"od-btn" + (monitor.showBars ? " active" : "")}
                  onClick={() => updateMonitor({ showBars: !monitor.showBars })}
                >
                  {monitor.showBars ? "✓ 负载进度条" : "负载进度条"}
                </button>
              </div>
            </div>

            <div className="od-setting-row">
              <div className="od-setting-label">
                <strong>刷新间隔与桌面位置</strong>
                <small>悬停在桌面监测浮层上可快速锁定或直达此处调整</small>
              </div>
              <div className="od-row">
                {[1000, 1500, 2000, 3000].map(ms => (
                  <button
                    key={ms}
                    type="button"
                    className={"od-btn" + (monitor.refreshMs === ms ? " active" : "")}
                    onClick={() => updateMonitor({ refreshMs: ms })}
                  >
                    {(ms / 1000).toFixed(ms === 1500 ? 1 : 0)}s
                  </button>
                ))}
                <button
                  type="button"
                  className={"od-btn" + (monitor.locked ? " active" : "")}
                  onClick={() => updateMonitor({ locked: !monitor.locked })}
                >
                  {monitor.locked ? "✓ 已锁定位置" : "允许拖动"}
                </button>
                <button
                  type="button"
                  className="od-btn"
                  onClick={() => updateMonitor({ resetPosition: true })}
                >
                  <RotateCcw size={13} />
                  重置默认位置
                </button>
              </div>
            </div>
          </section>
        );
      })()}

      {/* ==================== TAB 6: APPEARANCE & ADVANCED ==================== */}
      {tab === "appearance" && (
        <>
          <section className="od-card">
            <div className="od-card-head">
              <h2>桌面图标、悬浮球与系统行为</h2>
              <small>调整会实时同步到正在运行的 Orbit Desktop</small>
            </div>

            <div className="od-setting-row">
              <div className="od-setting-label">
                <strong>桌面图标大小</strong>
                <small>在桌面内也可按 Ctrl + 滚轮快速缩放</small>
              </div>
              <div className="od-row">
                {ICON_SIZE_ORDER.map(sz => (
                  <button
                    key={sz}
                    type="button"
                    className={"od-btn" + (settings.iconSize === sz ? " active" : "")}
                    onClick={() => updateSetting({ iconSize: sz })}
                  >
                    {ICON_SIZE_SPECS[sz].label}
                  </button>
                ))}
              </div>
            </div>

            <div className="od-setting-row">
              <div className="od-setting-label">
                <strong>图标摆放模式</strong>
                <small>
                  {isGridMode ? "隐藏网格自动吸附，防止图标重叠" : "自由摆放，保留精确像素坐标"}
                </small>
              </div>
              <div className="od-row">
                <button
                  type="button"
                  className={"od-btn" + (isGridMode ? " active" : "")}
                  onClick={() => updateSetting({ layoutMode: "grid" })}
                >
                  隐藏网格对齐
                </button>
                <button
                  type="button"
                  className={"od-btn" + (!isGridMode ? " active" : "")}
                  onClick={() => updateSetting({ layoutMode: "free" })}
                >
                  自由摆放
                </button>
                {activeDesktop && isGridMode && (
                  <button
                    type="button"
                    className="od-btn"
                    onClick={() =>
                      void invoke("d0_align_icons_to_grid", {
                        desktopId: activeDesktop.id,
                        viewportW: window.screen.availWidth,
                        viewportH: window.screen.availHeight,
                        compact: true,
                      })
                    }
                  >
                    按网格整理
                  </button>
                )}
              </div>
            </div>

            <div className="od-setting-row">
              <div className="od-setting-label">
                <strong>桌面悬浮球显示方式</strong>
                <small>
                  {ORB_MODE_OPTIONS.find(o => o.value === orbMode)?.desc}
                </small>
              </div>
              <div className="od-row">
                {ORB_MODE_OPTIONS.map(opt => (
                  <button
                    key={opt.value}
                    type="button"
                    className={"od-btn" + (orbMode === opt.value ? " active" : "")}
                    onClick={() => updateSetting({ orbMode: opt.value })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="od-setting-row">
              <div className="od-setting-label">
                <strong>自动隐藏 Windows 任务栏</strong>
                <small>
                  当前状态：
                  {TASKBAR_STATE_LABELS[state?.taskbarStatus.state ?? "idle"] ??
                    state?.taskbarStatus.state}
                </small>
              </div>
              <div className="od-row">
                <button
                  type="button"
                  className={"od-btn" + (settings.autoHideTaskbar ? " active" : "")}
                  onClick={() => updateSetting({ autoHideTaskbar: !settings.autoHideTaskbar })}
                >
                  {settings.autoHideTaskbar ? "已开启" : "已关闭"}
                </button>
                <button
                  type="button"
                  className="od-btn"
                  onClick={() => void runAction(() => invoke("d0_restore_taskbar"), "恢复任务栏")}
                >
                  <RotateCcw size={13} />
                  立即恢复任务栏
                </button>
              </div>
            </div>

            <div className="od-setting-row">
              <div className="od-setting-label">
                <strong>桌面宿主层级模式</strong>
                <small>推荐使用「独立底层桌面」，完美支持 Win+D 切换</small>
              </div>
              <div className="od-row">
                {(["bottomLayer", "shellOwned"] as HostMode[]).map(mode => (
                  <button
                    key={mode}
                    type="button"
                    disabled={busyMode}
                    className={"od-btn" + (state?.hostMode === mode ? " active" : "")}
                    onClick={async () => {
                      setBusyMode(true);
                      try {
                        await runAction(
                          () => invoke("d0_set_host_mode", { mode }),
                          `切换为 ${HOST_MODE_LABELS[mode]}`
                        );
                      } finally {
                        setBusyMode(false);
                      }
                    }}
                  >
                    {HOST_MODE_LABELS[mode]}
                  </button>
                ))}
              </div>
            </div>
          </section>

          <section className="od-card">
            <div className="od-card-head">
              <div>
                <h2>全局快捷键与兼容工具</h2>
                <small>启动 Orbit Desktop 时自动注册未占用的快捷键，绝不抢占原有绑定</small>
              </div>
            </div>

            {(state?.hotkeys.length ?? 0) > 0 ? (
              <table className="od-table">
                <thead>
                  <tr>
                    <th>快捷键</th>
                    <th>作用</th>
                    <th>状态</th>
                  </tr>
                </thead>
                <tbody>
                  {state!.hotkeys.map(hk => (
                    <tr key={hk.combo}>
                      <td className="od-mono">{hk.combo}</td>
                      <td>{hk.action}</td>
                      <td>
                        <span className={"od-chip" + (hk.registered ? " ok" : " warn")}>
                          {hk.registered ? "已注册" : hk.error ?? "未注册"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="od-meta-line">
                启动 Orbit Desktop 后将在此实时显示快捷键注册与冲突状态（默认 Ctrl+Alt+1~5 / N / D / Q / 0）。
              </div>
            )}

            <div className="od-setting-row" style={{ marginTop: 6 }}>
              <div className="od-setting-label">
                <strong>
                  <Layers size={14} style={{ verticalAlign: "-2px", marginRight: 6 }} />
                  旧版桌面小组件布局编辑器
                </strong>
                <small>
                  保留原有的时钟、媒体、待办等桌面组件布局功能。与 Orbit Desktop 文件桌面互斥，开启其中一方会自动停止另一方。
                </small>
              </div>
              <button
                type="button"
                className="od-btn"
                onClick={onOpenLegacyDesktopEditor}
              >
                进入组件布局编辑器
              </button>
            </div>
          </section>

          <section className="od-card">
            <div className="od-card-head">
              <h2>运行诊断（开发者 / 排查）</h2>
              <button
                type="button"
                className={"od-btn" + (showDiagnostics ? " active" : "")}
                onClick={() => setShowDiagnostics(v => !v)}
              >
                {showDiagnostics ? "收起诊断" : "展开诊断"}
              </button>
            </div>

            {showDiagnostics && (
              <>
                <div className="od-row">
                  <button
                    type="button"
                    className="od-btn"
                    disabled={!isRunning}
                    onClick={() =>
                      void runAction(async () => {
                        const r = await invoke<ZOrderReport>("d0_inspect_z_order");
                        setZReport(r);
                      }, "检查 Z 序")
                    }
                  >
                    检查层级 Z 序
                  </button>
                  <button
                    type="button"
                    className="od-btn"
                    disabled={!isRunning}
                    onClick={() =>
                      void runAction(async () => {
                        const s = await invoke<WeStackReport>("d0_we_inspect_stack");
                        setWeStack(s);
                      }, "检查动态壁纸栈")
                    }
                  >
                    检查壁纸窗口栈
                  </button>
                  <button
                    type="button"
                    className="od-btn"
                    disabled={!isRunning}
                    onClick={() =>
                      void runAction(
                        () => invoke("d0_simulate_explorer_restart"),
                        "模拟 Explorer 重启"
                      )
                    }
                  >
                    模拟 Explorer 重启
                  </button>
                </div>

                {zReport && (
                  <div className="od-meta-line od-mono">
                    desktop={zReport.desktopHwnd} z={zReport.desktopZ} · normalAbove=
                    {String(zReport.normalAboveDesktop)} · desktopAboveShell=
                    {String(zReport.desktopAboveShell)}
                  </div>
                )}
                {weStack && (
                  <div className="od-meta-line od-mono">
                    WE 命名播放窗数量={weStack.namedWindowCount} · 进程=
                    {weStack.processes.map(p => `${p.name}(${p.workingSetMb.toFixed(0)}MB)`).join(", ")}
                  </div>
                )}

                <div className="od-logs">
                  {(state?.events ?? []).slice(-30).map((ev, idx) => (
                    <div key={`${ev.tsMs}-${idx}`}>
                      [{formatTime(ev.tsMs)}] [{ev.kind}] {ev.detail}
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>
        </>
      )}

      {confirmUnlink && (
        <div
          className="od-modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setConfirmUnlink(null)}
        >
          <div className="od-modal" onClick={e => e.stopPropagation()}>
            <strong style={{ fontSize: 15 }}>取消关联桌面「{confirmUnlink.name}」？</strong>
            <div style={{ fontSize: 13, color: "var(--soft)", lineHeight: 1.6 }}>
              只会从 Orbit Desktop 列表中移除映射与坐标记录，<strong>不会删除</strong>磁盘文件夹及里面的任何真实文件：
              <div className="od-mono" style={{ marginTop: 6, color: "var(--muted)" }}>
                {confirmUnlink.folder}
              </div>
            </div>
            <div className="od-row" style={{ justifyContent: "flex-end" }}>
              <button type="button" className="od-btn" onClick={() => setConfirmUnlink(null)}>
                取消
              </button>
              <button
                type="button"
                className="od-btn danger"
                onClick={() => {
                  const target = confirmUnlink;
                  setConfirmUnlink(null);
                  void runAction(
                    () => invoke("d0_unlink_desktop", { desktopId: target.id }),
                    `取消关联「${target.name}」`
                  );
                }}
              >
                确认取消关联
              </button>
            </div>
          </div>
        </div>
      )}
      <QuickMigrateModal
        open={quickMigrateOpen}
        activeDesktopId={state?.activeDesktopId}
        onClose={() => setQuickMigrateOpen(false)}
        onToast={msg => {
          setStatusMsg(msg);
          onToast?.(msg);
        }}
      />

      <DesktopMigrateFolderModal
        desktop={migratingDesktop}
        onClose={() => setMigratingDesktop(null)}
        onToast={msg => {
          setStatusMsg(msg);
          onToast?.(msg);
        }}
      />
    </div>
  );
}
