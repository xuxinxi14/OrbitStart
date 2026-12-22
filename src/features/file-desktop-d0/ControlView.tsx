import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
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
  type PendingWorkshopItem,
  type TodoThemeStyle,
  type WallpaperSource,
  type WeStackReport,
  type WeWallpaperItem,
  type ZOrderReport,
} from "./types";

import { QuickMigrateModal } from "./QuickMigrateModal";
import { DesktopMigrateFolderModal } from "./DesktopMigrateFolderModal";

export function ControlView() {
  const { state, error } = useLabState();
  const [statusMsg, setStatusMsg] = useState("");
  const [busyMode, setBusyMode] = useState(false);
  const [zReport, setZReport] = useState<ZOrderReport | null>(null);
  const [showArchived, setShowArchived] = useState(false);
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

  useEffect(() => {
    if (!wpTargetId && state?.activeDesktopId) {
      setWpTargetId(state.activeDesktopId);
    } else if (
      wpTargetId &&
      state &&
      !state.desktops.some(d => d.id === wpTargetId)
    ) {
      setWpTargetId(state.activeDesktopId);
    }
  }, [state?.activeDesktopId, state?.desktops, wpTargetId]);

  const targetDesktop = useMemo(() => {
    return (
      state?.desktops.find(d => d.id === wpTargetId) ??
      state?.desktops.find(d => d.id === state.activeDesktopId) ??
      null
    );
  }, [state?.desktops, state?.activeDesktopId, wpTargetId]);

  useEffect(() => {
    if (targetDesktop?.wallpaper.backgroundColor) {
      setCustomColor(targetDesktop.wallpaper.backgroundColor);
    }
  }, [targetDesktop?.id, targetDesktop?.wallpaper.backgroundColor]);

  useEffect(() => {
    const offToast = listen<string>("d0://toast", ev => setStatusMsg(ev.payload));
    const offFocusWp = listen<{ desktopId: string }>("d0://focus-wallpaper-tab", ev => {
      if (ev.payload.desktopId) setWpTargetId(ev.payload.desktopId);
      document.getElementById("fd-wallpaper-section")?.scrollIntoView({ behavior: "smooth" });
    });
    const offFocusTab = listen<string>("d0://focus-tab", ev => {
      if (ev.payload === "todo") {
        document.getElementById("fd-todo-section")?.scrollIntoView({ behavior: "smooth" });
      } else if (ev.payload === "monitor") {
        document.getElementById("fd-monitor-section")?.scrollIntoView({ behavior: "smooth" });
      }
    });
    return () => {
      void offToast.then(fn => fn()).catch(() => {});
      void offFocusWp.then(fn => fn()).catch(() => {});
      void offFocusTab.then(fn => fn()).catch(() => {});
    };
  }, []);

  async function runAction<T>(fn: () => Promise<T>, label: string): Promise<T | undefined> {
    try {
      setStatusMsg(`${label}…`);
      const res = await fn();
      setStatusMsg(`${label} 完成`);
      return res;
    } catch (e) {
      setStatusMsg(`${label} 失败: ${e}`);
      return undefined;
    }
  }

  function updateSetting(
    patch: Partial<
      Pick<LabSettings, "layoutMode" | "iconSize" | "autoHideTaskbar" | "autoHideHud" | "orbMode">
    > & {
      dock?: Partial<OrbitDockSettings>;
      todo?: Partial<DesktopTodoSettings> & { resetPosition?: boolean };
      monitor?: Partial<DesktopMonitorSettings> & { resetPosition?: boolean };
    }
  ) {
    void invoke("d0_update_settings", {
      patch,
      viewportW: window.screen.availWidth,
      viewportH: window.screen.availHeight,
    }).catch(e => setStatusMsg(`更新设置失败: ${String(e)}`));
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
        `将「${item.title}」设为「${targetDesktop.name}」壁纸`
      );
    } finally {
      setWeBusy(false);
    }
  }

  const filteredWeItems = useMemo(() => {
    if (!weLibrary) return [];
    const kw = weSearch.trim().toLowerCase();
    return weLibrary.items.filter(item => {
      if (weFilter !== "all" && item.kind !== weFilter) return false;
      if (!kw) return true;
      return (
        item.title.toLowerCase().includes(kw) ||
        (item.workshopId ?? "").includes(kw) ||
        item.kind.toLowerCase().includes(kw)
      );
    });
  }, [weLibrary, weFilter, weSearch]);

  const desktopsUsingProject = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const d of state?.desktops ?? []) {
      if (d.wallpaper.source === "wallpaper_engine" && d.wallpaper.weProjectJson) {
        const key = d.wallpaper.weProjectJson.toLowerCase();
        const arr = map.get(key) ?? [];
        arr.push(d.name);
        map.set(key, arr);
      }
    }
    return map;
  }, [state?.desktops]);

  const targetWp = targetDesktop?.wallpaper ?? DEFAULT_WALLPAPER_CFG;

  return (
    <div className="d0-control">
      <header>
        <div>
          <h1>
            {state?.runMode === "d1-desktop" ? "OrbitStart 多桌面管理面板" : "OrbitStart D0/D1 控制台"}
          </h1>
          <div style={{ fontSize: 11.5, color: "var(--muted)" }}>
            默认根目录：{state?.desktopsRootDir ?? "加载中…"}
            {state?.desktopsRootFreeBytes != null && (
              <> · 可用空间 {formatBytes(state.desktopsRootFreeBytes)}</>
            )}
          </div>
        </div>
        <div className="d0-row">
          <button className="active" onClick={() => setQuickMigrateOpen(true)}>
            ⇄ 快速迁移资源
          </button>
          <button
            className="active"
            onClick={() =>
              void runAction(
                () => invoke("d0_create_desktop", { name: null, switchTo: true }),
                "新建空白桌面"
              )
            }
          >
            ＋ 新建空白桌面
          </button>
          <button
            onClick={() =>
              void runAction(
                () => invoke("d0_set_desktop_visible", { visible: !state?.desktopVisible }),
                state?.desktopVisible ? "隐藏文件桌面" : "恢复文件桌面"
              )
            }
          >
            {state?.desktopVisible ? "回原桌面" : "显示文件桌面"}
          </button>
        </div>
      </header>

      {(error || statusMsg) && (
        <div className="d0-card" style={{ padding: "7px 10px", fontSize: 12 }}>
          {error ? <span style={{ color: "var(--bad)" }}>{error}</span> : statusMsg}
        </div>
      )}

      {/* ==================== 1. MULTI-DESKTOP MANAGER ==================== */}
      <section className="d0-card">
        <div className="d0-row" style={{ justifyContent: "space-between", marginBottom: 8 }}>
          <h2 style={{ margin: 0 }}>我的桌面 ({state?.desktops.length ?? 0})</h2>
          <div className="d0-row">
            <button
              onClick={async () => {
                const picked = await invoke<string | null>("d0_pick_folder_dialog", {
                  title: "选择要作为桌面打开的现有文件夹",
                });
                if (!picked) return;
                await runAction(
                  () => invoke("d0_mount_folder_desktop", { folder: picked, name: null, switchTo: true }),
                  "从文件夹打开桌面"
                );
              }}
            >
              从已有文件夹打开
            </button>
            <button
              onClick={async () => {
                const picked = await invoke<string | null>("d0_pick_folder_dialog", {
                  title: "选择新建桌面的默认根目录",
                });
                if (!picked) return;
                await runAction(
                  () => invoke("d0_set_desktops_root", { newRoot: picked }),
                  "更新默认根目录"
                );
              }}
            >
              修改默认根目录
            </button>
            {(state?.archivedDesktops.length ?? 0) > 0 && (
              <button onClick={() => setShowArchived(v => !v)}>
                {showArchived ? "隐藏" : "查看"}已归档 ({state!.archivedDesktops.length})
              </button>
            )}
          </div>
        </div>

        <div className="d0-desk-list">
          {(state?.desktops ?? []).map((desk, idx) => {
            const isActive = desk.id === state?.activeDesktopId;
            const isEditing = editingDesktopId === desk.id;
            return (
              <div
                key={desk.id}
                className={"d0-desk-card" + (isActive ? " active" : "")}
              >
                <div className="d0-desk-card-top">
                  <div>
                    {isEditing ? (
                      <div className="d0-row">
                        <input
                          className="d0-input"
                          value={desktopNameDraft}
                          autoFocus
                          onChange={e => setDesktopNameDraft(e.target.value)}
                          onKeyDown={e => {
                            if (e.key === "Enter") {
                              void runAction(
                                () =>
                                  invoke("d0_rename_desktop", {
                                    desktopId: desk.id,
                                    newName: desktopNameDraft,
                                  }),
                                "重命名桌面"
                              );
                              setEditingDesktopId(null);
                            }
                            if (e.key === "Escape") setEditingDesktopId(null);
                          }}
                        />
                        <button
                          className="active"
                          onClick={() => {
                            void runAction(
                              () =>
                                invoke("d0_rename_desktop", {
                                  desktopId: desk.id,
                                  newName: desktopNameDraft,
                                }),
                              "重命名桌面"
                            );
                            setEditingDesktopId(null);
                          }}
                        >
                          保存
                        </button>
                      </div>
                    ) : (
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <strong>
                          {idx < 9 ? `[${idx + 1}] ` : ""}
                          {desk.name}
                        </strong>
                        {isActive && <span className="d0-chip ok">当前</span>}
                        {desk.offline && <span className="d0-chip bad">离线</span>}
                      </div>
                    )}
                    <div className="d0-desk-sub">
                      {desk.itemCount} 项 · 壁纸：{desk.wallpaperSummary}
                    </div>
                    <div className="d0-desk-path" title={desk.folder}>
                      {desk.folder}
                    </div>
                  </div>
                </div>
                <div className="d0-row" style={{ marginTop: 6 }}>
                  {!isActive && (
                    <button
                      className="active"
                      onClick={() =>
                        void runAction(
                          () => invoke("d0_switch_desktop", { desktopId: desk.id }),
                          `切换到「${desk.name}」`
                        )
                      }
                    >
                      切换
                    </button>
                  )}
                  <button
                    onClick={() => {
                      setWpTargetId(desk.id);
                      document.getElementById("fd-wallpaper-section")?.scrollIntoView({ behavior: "smooth" });
                    }}
                  >
                    配壁纸
                  </button>
                  <button
                    onClick={() => {
                      setEditingDesktopId(desk.id);
                      setDesktopNameDraft(desk.name);
                    }}
                  >
                    改名
                  </button>
                  <button
                    disabled={desk.offline}
                    onClick={() => setMigratingDesktop(desk)}
                  >
                    迁移位置
                  </button>
                  <button
                    onClick={() =>
                      void invoke("d0_reveal_desktop_folder", { desktopId: desk.id })
                    }
                  >
                    打开目录
                  </button>
                  <button
                    onClick={() =>
                      void invoke("d0_copy_desktop_path", { desktopId: desk.id })
                    }
                  >
                    复制路径
                  </button>
                  <button
                    onClick={() =>
                      void runAction(
                        () => invoke("d0_archive_desktop", { desktopId: desk.id }),
                        `收起「${desk.name}」`
                      )
                    }
                  >
                    收起归档
                  </button>
                  <button className="danger" onClick={() => setConfirmUnlink(desk)}>
                    解除关联
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {showArchived && (state?.archivedDesktops.length ?? 0) > 0 && (
          <div style={{ marginTop: 10 }}>
            <div style={{ fontSize: 11.5, color: "var(--muted)", marginBottom: 6 }}>
              已归档桌面（文件夹与图标坐标均完整保留）
            </div>
            <div className="d0-desk-list">
              {state!.archivedDesktops.map(desk => (
                <div key={desk.id} className="d0-desk-card">
                  <strong>{desk.name}</strong>
                  <div className="d0-desk-path">{desk.folder}</div>
                  <div className="d0-row" style={{ marginTop: 6 }}>
                    <button
                      className="active"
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
                      恢复并切换
                    </button>
                    <button
                      onClick={() =>
                        void invoke("d0_reveal_desktop_folder", { desktopId: desk.id })
                      }
                    >
                      打开目录
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* ==================== 2. PER-DESKTOP INDEPENDENT WALLPAPER ==================== */}
      <section className="d0-card" id="fd-wallpaper-section">
        <div className="d0-row" style={{ justifyContent: "space-between", marginBottom: 8 }}>
          <h2 style={{ margin: 0 }}>每桌面独立壁纸中心</h2>
          <div className="d0-row">
            <span style={{ fontSize: 11.5, color: "var(--muted)" }}>当前配置目标：</span>
            <select
              className="d0-input"
              value={targetDesktop?.id ?? ""}
              onChange={e => setWpTargetId(e.target.value)}
            >
              {(state?.desktops ?? []).map(d => (
                <option key={d.id} value={d.id}>
                  {d.name}（{WALLPAPER_SOURCE_LABELS[d.wallpaper.source]}）
                </option>
              ))}
            </select>
          </div>
        </div>

        {targetDesktop && (
          <>
            <div className="d0-explain" style={{ marginTop: 0, marginBottom: 8 }}>
              <strong>正在为「{targetDesktop.name}」单独配置壁纸</strong>：
              {targetDesktop.wallpaperSummary}（切换到其他桌面时自动切换对应壁纸，互不覆盖；动态壁纸仅在可见桌面播放）。
            </div>

            <div className="d0-row" style={{ marginBottom: 8 }}>
              <button
                className={targetWp.source === "system" ? "active" : ""}
                onClick={() =>
                  void setWallpaperForTarget(
                    { ...DEFAULT_WALLPAPER_CFG, source: "system" },
                    "跟随 Windows 壁纸"
                  )
                }
              >
                跟随 Windows
              </button>
              <button
                className={targetWp.source === "local_image" ? "active" : ""}
                onClick={async () => {
                  const picked = await invoke<string | null>("d0_pick_local_wallpaper_image");
                  if (!picked) return;
                  await setWallpaperForTarget(
                    {
                      ...targetWp,
                      source: "local_image",
                      localPath: picked,
                      weProjectJson: null,
                      weTitle: null,
                    },
                    "本地图片壁纸"
                  );
                }}
              >
                选择本地图片…
              </button>
              <button
                className={targetWp.source === "solid" ? "active" : ""}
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
                纯色背景
              </button>
              <button
                onClick={() =>
                  void runAction(
                    () => invoke("d0_refresh_system_wallpaper"),
                    "刷新系统壁纸缓存"
                  )
                }
              >
                刷新系统壁纸
              </button>
            </div>

            {targetWp.source === "local_image" && (
              <div className="d0-row" style={{ marginBottom: 8 }}>
                <span style={{ fontSize: 11.5, color: "var(--muted)" }}>适配方式：</span>
                {WALLPAPER_POSITIONS.map(p => (
                  <button
                    key={p.value}
                    className={targetWp.position === p.value ? "active" : ""}
                    onClick={() =>
                      void setWallpaperForTarget({ ...targetWp, position: p.value }, `适配-${p.label}`)
                    }
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            )}

            <div className="d0-row" style={{ marginBottom: 10 }}>
              <span style={{ fontSize: 11.5, color: "var(--muted)" }}>纯色色板：</span>
              {SOLID_PRESETS.map(hex => (
                <button
                  key={hex}
                  title={hex}
                  style={{
                    width: 22,
                    height: 22,
                    padding: 0,
                    background: hex,
                    border:
                      targetWp.source === "solid" && targetWp.backgroundColor.toUpperCase() === hex
                        ? "2px solid #7dd3fc"
                        : "1px solid rgba(255,255,255,0.25)",
                  }}
                  onClick={() => {
                    setCustomColor(hex);
                    void setWallpaperForTarget(
                      { ...DEFAULT_WALLPAPER_CFG, source: "solid", backgroundColor: hex },
                      `纯色 ${hex}`
                    );
                  }}
                />
              ))}
              <input
                type="color"
                value={customColor}
                onChange={e => setCustomColor(e.target.value.toUpperCase())}
                style={{ width: 28, height: 24, padding: 0, border: "none", background: "transparent" }}
              />
              <button
                onClick={() =>
                  void setWallpaperForTarget(
                    { ...DEFAULT_WALLPAPER_CFG, source: "solid", backgroundColor: customColor },
                    `纯色 ${customColor}`
                  )
                }
              >
                应用此颜色
              </button>
            </div>
          </>
        )}

        <div className="d0-divider" />

        <div className="d0-row" style={{ marginBottom: 8 }}>
          <strong style={{ fontSize: 12 }}>Wallpaper Engine 动态壁纸库</strong>
          <button
            disabled={weBusy}
            onClick={async () => {
              setWeBusy(true);
              try {
                const snap = await runAction(
                  () => invoke<LocalLibrarySnapshot>("d0_we_scan_library", { extraDirs: null }),
                  "扫描本机 Wallpaper Engine 壁纸库"
                );
                if (snap) setWeLibrary(snap);
              } finally {
                setWeBusy(false);
              }
            }}
          >
            扫描本机壁纸库
          </button>
          <button
            disabled={weBusy}
            onClick={async () => {
              setWeBusy(true);
              try {
                const p = await runAction(
                  () => invoke<GetWallpaperProbe>("d0_we_probe_get_wallpaper"),
                  "探测当前壁纸"
                );
                if (p) setWeProbe(p);
              } finally {
                setWeBusy(false);
              }
            }}
          >
            探测当前壁纸
          </button>
          <button
            disabled={weBusy}
            onClick={async () => {
              setWeBusy(true);
              try {
                const stack = await runAction(
                  () => invoke<WeStackReport>("d0_we_inspect_stack"),
                  "检测 4 层 Z-Order 与内存"
                );
                if (stack) {
                  setWeStack(stack);
                  setZReport(stack.zOrder);
                }
              } finally {
                setWeBusy(false);
              }
            }}
          >
            检测层级与内存
          </button>
          {state?.weActive.active && (
            <button
              className="danger"
              disabled={weBusy}
              onClick={() =>
                void runAction(
                  () => invoke("d0_we_stop_wallpaper", { clearBinding: true }),
                  "停止并恢复跟随系统"
                )
              }
            >
              停止当前动态壁纸
            </button>
          )}
        </div>

        <div className="d0-row" style={{ marginBottom: 6 }}>
          {!state?.weSteamAuth.connected ? (
            <button
              disabled={weBusy}
              onClick={async () => {
                setWeBusy(true);
                try {
                  await runAction(
                    () => invoke("d0_we_start_steam_openid"),
                    "Steam OpenID 身份验证"
                  );
                } finally {
                  setWeBusy(false);
                }
              }}
            >
              Steam OpenID 登录（仅验证身份）
            </button>
          ) : (
            <button
              disabled={weBusy}
              onClick={() => void runAction(() => invoke("d0_we_disconnect_steam"), "断开 Steam")}
            >
              断开 Steam ({state.weSteamAuth.steamId})
            </button>
          )}
          <input
            className="d0-input"
            style={{ flex: 1, minWidth: 180 }}
            placeholder="粘贴创意工坊链接 / steam:// / 数字 ID"
            value={weWorkshopInput}
            onChange={e => setWeWorkshopInput(e.target.value)}
          />
          <button
            disabled={weBusy || !weWorkshopInput.trim()}
            onClick={() =>
              void runAction(
                () =>
                  invoke<PendingWorkshopItem>("d0_we_open_workshop_url", {
                    input: weWorkshopInput,
                  }),
                "解析创意工坊链接"
              )
            }
          >
            解析 / 接续
          </button>
        </div>

        {weProbe && (
          <div className="d0-explain">
            <strong>getWallpaper 探测：</strong>
            {weProbe.note}
            {weProbe.configSelected.length > 0 && ` · ${weProbe.configSelected.join(" | ")}`}
          </div>
        )}

        {weStack && (
          <div className="d0-explain">
            <strong>4 层层级：</strong>参考窗 z={String(weStack.zOrder.referenceZ)} · 文件桌面 z=
            {String(weStack.zOrder.desktopZ)} · WE 播放窗 z={String(weStack.zOrder.wallpaperZ)} ·
            Progman z={String(weStack.zOrder.shellHostZ)} · 播放窗数={weStack.namedWindowCount}
            <br />
            {weStack.processes
              .map(p => `${p.name}(${p.pid}): WS ${p.workingSetMb}MB / Priv ${p.privateMb}MB`)
              .join(" · ")}
          </div>
        )}

        {weLibrary && (
          <>
            <div className="d0-row" style={{ marginTop: 8 }}>
              {weLibrary.discovery.libraries.map(lib => (
                <span key={lib.path} className={"d0-chip " + (lib.online ? "ok" : "bad")}>
                  {lib.path} {lib.online ? `在线(${lib.workshopCount})` : "离线"}
                </span>
              ))}
            </div>
            <div className="d0-row" style={{ marginTop: 8 }}>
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
                  className={weFilter === k ? "active" : ""}
                  onClick={() => setWeFilter(k)}
                >
                  {label}
                  {k === "all"
                    ? ` (${weLibrary.items.length})`
                    : ` (${weLibrary.countsByKind[k] ?? 0})`}
                </button>
              ))}
              <input
                className="d0-input"
                style={{ flex: 1, minWidth: 120 }}
                placeholder="筛选标题 / ID"
                value={weSearch}
                onChange={e => setWeSearch(e.target.value)}
              />
            </div>

            <div className="d0-we-grid">
              {filteredWeItems.map(item => {
                const boundTo = desktopsUsingProject.get(item.projectJson.toLowerCase()) ?? [];
                const isTargetBound =
                  targetWp.source === "wallpaper_engine" &&
                  targetWp.weProjectJson?.toLowerCase() === item.projectJson.toLowerCase();
                return (
                  <div key={item.id} className={"d0-we-card" + (isTargetBound ? " active" : "")}>
                    <div className="d0-we-thumb">
                      {item.previewDataUrl ? (
                        <img src={item.previewDataUrl} alt="" />
                      ) : (
                        <span>{item.kind}</span>
                      )}
                    </div>
                    <div className="d0-we-title" title={item.title}>
                      {item.title}
                    </div>
                    <div className="d0-we-meta">
                      <span>
                        {item.kind} · {(item.approxSizeBytes / (1024 * 1024)).toFixed(1)} MB
                      </span>
                      {boundTo.length > 0 && (
                        <span style={{ color: "#7dd3fc" }} title={boundTo.join("、")}>
                          已绑 {boundTo.length} 桌
                        </span>
                      )}
                    </div>
                    <button
                      disabled={weBusy || item.blockedByDefault || !targetDesktop}
                      onClick={() => void applyWeToTarget(item)}
                    >
                      {item.blockedByDefault
                        ? "已禁止应用型"
                        : isTargetBound
                        ? `已绑定「${targetDesktop?.name}」`
                        : `设为「${targetDesktop?.name ?? "当前"}」壁纸`}
                    </button>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>

      {/* ==================== 3. APPEARANCE & DIAGNOSTICS ==================== */}
      <section className="d0-card">
        <h2>图标与显示设置</h2>
        <div className="d0-toggle-row">
          <div className="d0-toggle-label">
            <span>图标大小（桌面内也可按 Ctrl + 滚轮缩放）</span>
            <small>
              当前：{ICON_SIZE_SPECS[settings.iconSize]?.label ?? "中"}
            </small>
          </div>
          <div className="d0-row">
            {ICON_SIZE_ORDER.map(size => (
              <button
                key={size}
                className={settings.iconSize === size ? "active" : ""}
                onClick={() => updateSetting({ iconSize: size })}
              >
                {ICON_SIZE_SPECS[size].label}
              </button>
            ))}
          </div>
        </div>
        <div className="d0-toggle-row">
          <div className="d0-toggle-label">
            <span>图标摆放模式</span>
            <small>{isGridMode ? "隐藏网格自动吸附（不重叠）" : "自由摆放（任意像素坐标）"}</small>
          </div>
          <div className="d0-row">
            <button
              className={isGridMode ? "active" : ""}
              onClick={() => updateSetting({ layoutMode: "grid" })}
            >
              隐藏网格对齐
            </button>
            <button
              className={!isGridMode ? "active" : ""}
              onClick={() => updateSetting({ layoutMode: "free" })}
            >
              自由摆放
            </button>
          </div>
        </div>
        <div className="d0-toggle-row">
          <div className="d0-toggle-label">
            <span>自动隐藏系统任务栏</span>
            <small>
              状态：{TASKBAR_STATE_LABELS[state?.taskbarStatus.state ?? "idle"] ?? state?.taskbarStatus.state}
            </small>
          </div>
          <div className="d0-row">
            <button
              className={settings.autoHideTaskbar ? "active" : ""}
              onClick={() => updateSetting({ autoHideTaskbar: !settings.autoHideTaskbar })}
            >
              {settings.autoHideTaskbar ? "已开启" : "已关闭"}
            </button>
            <button onClick={() => void invoke("d0_restore_taskbar")}>立即恢复任务栏</button>
          </div>
        </div>
        <div className="d0-toggle-row">
          <div className="d0-toggle-label">
            <span>桌面悬浮球显示方式</span>
            <small>替代原右上角横条，可拖动位置并点击展开菜单</small>
          </div>
          <div className="d0-row">
            {(
              [
                ["autoDim", "自动变淡"],
                ["autoHide", "贴边隐藏"],
                ["always", "始终显示"],
              ] as Array<[OrbMode, string]>
            ).map(([m, label]) => (
              <button
                key={m}
                className={orbMode === m ? "active" : ""}
                onClick={() => updateSetting({ orbMode: m })}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="d0-toggle-row">
          <div className="d0-toggle-label">
            <span>常用栏（Orbit Dock）</span>
            <small>
              {dock.enabled ? "已启用" : "已关闭"} ·{" "}
              {dock.scope === "global" ? "全局共享" : "每桌面独立"} · {dock.iconSizePx}px
            </small>
          </div>
          <div className="d0-row">
            <button
              className={dock.enabled ? "active" : ""}
              onClick={() => updateSetting({ dock: { enabled: !dock.enabled } })}
            >
              {dock.enabled ? "已启用" : "已关闭"}
            </button>
            {(
              [
                ["global", "全局共享"],
                ["perDesktop", "独立桌面"],
              ] as Array<[DockScope, string]>
            ).map(([sc, label]) => (
              <button
                key={sc}
                className={dock.scope === sc ? "active" : ""}
                onClick={() => updateSetting({ dock: { scope: sc } })}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="d0-toggle-row">
          <div className="d0-toggle-label">
            <span>常用栏位置与大小</span>
            <small>尺寸范围 36px–72px（交互式 Dock 栏将在下一步接入）</small>
          </div>
          <div className="d0-row">
            {(
              [
                ["bottom", "底"],
                ["left", "左"],
                ["right", "右"],
                ["top", "顶"],
              ] as Array<[DockPosition, string]>
            ).map(([pos, label]) => (
              <button
                key={pos}
                className={dock.position === pos ? "active" : ""}
                onClick={() => updateSetting({ dock: { position: pos } })}
              >
                {label}
              </button>
            ))}
            <input
              type="range"
              min={36}
              max={72}
              step={2}
              value={dock.iconSizePx}
              onChange={e => updateSetting({ dock: { iconSizePx: Number(e.target.value) } })}
              style={{ width: 96 }}
            />
            <span style={{ fontSize: 11.5, color: "var(--muted)" }}>{dock.iconSizePx}px</span>
          </div>
        </div>
      </section>

      <section className="d0-card" id="fd-todo-section">
        <h2>桌面待办清单设置</h2>
        <div className="d0-toggle-row">
          <div className="d0-toggle-label">
            <span>显示桌面待办清单</span>
            <small>{todo.enabled ? "当前在桌面显示" : "当前已隐藏（不显示）"}</small>
          </div>
          <div className="d0-row">
            <button
              className={todo.enabled ? "active" : ""}
              onClick={() => updateSetting({ todo: { enabled: !todo.enabled } })}
            >
              {todo.enabled ? "已显示" : "不显示"}
            </button>
            {(
              [
                ["glass", "随主题·玻璃"],
                ["minimal", "随主题·极简"],
                ["paper", "暖色便签"],
                ["galaxy", "深空暗金"],
              ] as Array<[TodoThemeStyle, string]>
            ).map(([st, label]) => (
              <button
                key={st}
                className={todo.themeStyle === st ? "active" : ""}
                onClick={() => updateSetting({ todo: { themeStyle: st } })}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="d0-toggle-row">
          <div className="d0-toggle-label">
            <span>待办透明度与字号</span>
            <small>
              透明度 {opacityToPercent(todo.opacity, DEFAULT_TODO_SETTINGS.opacity)}% · 字号{" "}
              {todo.fontSizePx}px
            </small>
          </div>
          <div className="d0-row">
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={opacityToPercent(todo.opacity, DEFAULT_TODO_SETTINGS.opacity)}
              onChange={e => updateSetting({ todo: { opacity: Number(e.target.value) / 100 } })}
              style={{ width: 92 }}
            />
            <input
              type="range"
              min={11}
              max={20}
              step={1}
              value={todo.fontSizePx}
              onChange={e => updateSetting({ todo: { fontSizePx: Number(e.target.value) } })}
              style={{ width: 80 }}
            />
            <button onClick={() => updateSetting({ todo: { resetPosition: true } })}>
              重置位置
            </button>
          </div>
        </div>
      </section>

      <section className="d0-card" id="fd-monitor-section">
        <h2>CPU / 内存 / GPU 监测设置</h2>
        <div className="d0-toggle-row">
          <div className="d0-toggle-label">
            <span>监测开关与显示内容</span>
            <small>可选择只显示某些指标、单个指标或完全不显示</small>
          </div>
          <div className="d0-row">
            <button
              className={monitor.enabled ? "active" : ""}
              onClick={() => updateSetting({ monitor: { enabled: !monitor.enabled } })}
            >
              {monitor.enabled ? "已开启" : "不显示"}
            </button>
            <button
              className={monitor.showCpu ? "active" : ""}
              onClick={() => updateSetting({ monitor: { showCpu: !monitor.showCpu, enabled: true } })}
            >
              {monitor.showCpu ? "✓ CPU" : "CPU"}
            </button>
            <button
              className={monitor.showMemory ? "active" : ""}
              onClick={() =>
                updateSetting({ monitor: { showMemory: !monitor.showMemory, enabled: true } })
              }
            >
              {monitor.showMemory ? "✓ 内存" : "内存"}
            </button>
            <button
              className={monitor.showGpu ? "active" : ""}
              onClick={() => updateSetting({ monitor: { showGpu: !monitor.showGpu, enabled: true } })}
            >
              {monitor.showGpu ? "✓ GPU" : "GPU"}
            </button>
          </div>
        </div>
        <div className="d0-toggle-row">
          <div className="d0-toggle-label">
            <span>透明度、字号与布局</span>
            <small>
              背景 {opacityToPercent(monitor.opacity, DEFAULT_MONITOR_SETTINGS.opacity)}% · 字号{" "}
              {monitor.fontSizePx}px
            </small>
          </div>
          <div className="d0-row">
            {(
              [
                ["card", "卡片"],
                ["row", "横条"],
                ["compact", "极简"],
              ] as Array<[MonitorLayout, string]>
            ).map(([ly, label]) => (
              <button
                key={ly}
                className={monitor.layout === ly ? "active" : ""}
                onClick={() => updateSetting({ monitor: { layout: ly } })}
              >
                {label}
              </button>
            ))}
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={opacityToPercent(monitor.opacity, DEFAULT_MONITOR_SETTINGS.opacity)}
              onChange={e => updateSetting({ monitor: { opacity: Number(e.target.value) / 100 } })}
              style={{ width: 88 }}
            />
            <input
              type="range"
              min={11}
              max={32}
              step={1}
              value={monitor.fontSizePx}
              onChange={e => updateSetting({ monitor: { fontSizePx: Number(e.target.value) } })}
              style={{ width: 80 }}
            />
            <button onClick={() => updateSetting({ monitor: { resetPosition: true } })}>
              重置位置
            </button>
          </div>
        </div>
      </section>

      <section className="d0-card">
        <h2>桌面层级模式与诊断</h2>
        <div className="d0-row" style={{ marginBottom: 8 }}>
          {(["bottomLayer", "shellOwned", "tempOverlay"] as HostMode[]).map(mode => (
            <button
              key={mode}
              disabled={busyMode}
              className={state?.hostMode === mode ? "active" : ""}
              onClick={async () => {
                setBusyMode(true);
                try {
                  await runAction(
                    () => invoke("d0_set_host_mode", { mode }),
                    `切换到 ${HOST_MODE_LABELS[mode]}`
                  );
                } finally {
                  setBusyMode(false);
                }
              }}
            >
              {HOST_MODE_LABELS[mode]}
            </button>
          ))}
          <button
            onClick={async () => {
              const r = await runAction(() => invoke<ZOrderReport>("d0_inspect_z_order"), "检测 Z-Order");
              if (r) setZReport(r);
            }}
          >
            检测 Z-Order
          </button>
          <button onClick={() => void invoke("d0_toggle_quickpick", { show: null })}>
            打开快取
          </button>
          {state?.runMode === "d0-lab" && (
            <button
              onClick={() =>
                void runAction(() => invoke("d0_reset_test_files"), "重置 D0 样例文件")
              }
            >
              重置样例文件
            </button>
          )}
        </div>

        {zReport && (
          <dl className="d0-kv" style={{ marginBottom: 8 }}>
            <dt>桌面 HWND / Z</dt>
            <dd>
              {zReport.desktopHwnd} / z={String(zReport.desktopZ)}
            </dd>
            <dt>参考窗 / WE / Shell</dt>
            <dd>
              ref={String(zReport.referenceZ)} · we={String(zReport.wallpaperZ)} · shell=
              {String(zReport.shellHostZ)}
            </dd>
          </dl>
        )}

        <div className="d0-row">
          {(state?.hotkeys ?? []).map(hk => (
            <span
              key={hk.combo}
              className={"d0-chip " + (hk.registered ? "ok" : "bad")}
              title={hk.error ?? hk.action}
            >
              {hk.combo} · {hk.action} {hk.registered ? "✓" : "✗"}
            </span>
          ))}
        </div>
      </section>

      <section className="d0-card">
        <h2>最近事件日志 ({state?.events.length ?? 0})</h2>
        <div className="d0-log">
          {[...(state?.events ?? [])].reverse().map((ev, idx) => (
            <div className="d0-log-row" key={`${ev.tsMs}-${idx}`}>
              [{formatTime(ev.tsMs)}] <strong>{ev.kind}</strong> {ev.detail}
            </div>
          ))}
        </div>
      </section>

      {confirmUnlink && (
        <div className="d0-modal-backdrop">
          <div className="d0-modal">
            <h3>解除关联「{confirmUnlink.name}」？</h3>
            <p style={{ fontSize: 12, color: "#cbd5e1", margin: "0 0 10px" }}>
              解除关联仅从 OrbitStart 移除此桌面配置与坐标记录，<strong>不会删除</strong>真实文件夹和其中的任何文件：
              <br />
              <code style={{ fontSize: 11, color: "#7dd3fc" }}>{confirmUnlink.folder}</code>
            </p>
            <div className="d0-row" style={{ justifyContent: "flex-end" }}>
              <button onClick={() => setConfirmUnlink(null)}>取消</button>
              <button
                className="danger"
                onClick={() => {
                  const target = confirmUnlink;
                  setConfirmUnlink(null);
                  void runAction(
                    () => invoke("d0_unlink_desktop", { desktopId: target.id }),
                    `解除关联「${target.name}」`
                  );
                }}
              >
                确认解除关联
              </button>
            </div>
          </div>
        </div>
      )}
      <QuickMigrateModal
        open={quickMigrateOpen}
        activeDesktopId={state?.activeDesktopId}
        onClose={() => setQuickMigrateOpen(false)}
        onToast={setStatusMsg}
      />

      <DesktopMigrateFolderModal
        desktop={migratingDesktop}
        onClose={() => setMigratingDesktop(null)}
        onToast={setStatusMsg}
      />
    </div>
  );
}
