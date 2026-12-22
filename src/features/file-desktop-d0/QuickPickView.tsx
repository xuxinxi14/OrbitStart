import { useEffect, useMemo, useState, type PointerEvent as ReactPointerEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  DEFAULT_SETTINGS,
  iconSizeCssVars,
  itemBadge,
  useLabState,
  type DesktopItemView,
  type DragOutResult,
} from "./types";

export function QuickPickView() {
  const { state, refresh } = useLabState();
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<"recent" | "name">("recent");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [hint, setHint] = useState("拖拽任意项目到外部软件时，快取面板会自动收起");

  const settings = state?.settings ?? DEFAULT_SETTINGS;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        void invoke("d0_toggle_quickpick", { show: false });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = (state?.items ?? []).filter(it => !q || it.name.toLowerCase().includes(q));
    if (sortBy === "recent") {
      return [...list].sort((a, b) => b.modifiedMs - a.modifiedMs);
    }
    return [...list].sort((a, b) => a.name.localeCompare(b.name));
  }, [state?.items, query, sortBy]);

  function handleQuickPointerDown(e: ReactPointerEvent<HTMLDivElement>, item: DesktopItemView) {
    if (e.button !== 0 || !e.isPrimary) return;
    e.stopPropagation();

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

    const dragPaths = (state?.items ?? []).filter(it => nextSel.has(it.id)).map(it => it.path);
    const startX = e.clientX;
    const startY = e.clientY;
    let started = false;

    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };

    const onMove = (ev: PointerEvent) => {
      if (started) return;
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return;
      started = true;
      cleanup();
      void invoke<DragOutResult>("d0_start_native_drag", {
        paths: dragPaths,
        allowMove: false,
        hideOnLeave: true,
      })
        .then(res => {
          setHint(`拖出结果: ${res.outcome} (${res.effect})`);
          void refresh();
        })
        .catch(err => setHint(`拖出失败: ${err}`));
    };

    const onUp = () => cleanup();
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  return (
    <div className="d0-quickpick" style={iconSizeCssVars(settings.iconSize)}>
      <div className="d0-quickpick-head">
        <span className="d0-hud-badge">快取</span>
        <select
          className="d0-input"
          value={state?.activeDesktopId ?? ""}
          onChange={e => void invoke("d0_switch_desktop", { desktopId: e.target.value })}
        >
          {(state?.desktops ?? []).map(d => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        <input
          placeholder="搜索文件名…"
          value={query}
          onChange={e => setQuery(e.target.value)}
        />
        <button
          className={sortBy === "recent" ? "active" : ""}
          onClick={() => setSortBy(sortBy === "recent" ? "name" : "recent")}
        >
          {sortBy === "recent" ? "最近放入" : "按名称"}
        </button>
        <button onClick={() => void invoke("d0_toggle_quickpick", { show: false })}>Esc</button>
      </div>
      <div className="d0-quickpick-grid">
        {items.map(item => (
          <div
            key={item.id}
            className={"d0-quick-item" + (selected.has(item.id) ? " selected" : "")}
            title={item.path}
            onPointerDown={e => handleQuickPointerDown(e, item)}
            onDoubleClick={() => void invoke("d0_open_item", { path: item.path })}
          >
            <div className="d0-icon-img">
              {item.iconDataUrl ? (
                <img src={item.iconDataUrl} alt="" draggable={false} />
              ) : (
                <div className="d0-icon-fallback">{itemBadge(item)}</div>
              )}
              {item.isRef && <span className="d0-ref-badge">↗</span>}
            </div>
            <div className="d0-icon-name">{item.name}</div>
          </div>
        ))}
      </div>
      <div className="d0-quickpick-foot">
        <span>{hint}</span>
        <span>共 {items.length} 项</span>
      </div>
    </div>
  );
}
