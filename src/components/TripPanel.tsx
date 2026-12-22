import { Check, Copy, Edit3, Lightbulb, Loader2, Pin, PlusCircle, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { copyText } from "../desktop/contextMenu";
import { createTrip, deleteTrip, listTrips, markTripViewed, updateTrip } from "../lib/native";
import { renderMarkdown } from "../lib/markdown";
import { tripCategoryLabels } from "../lib/tripTemplates";
import { MotionDialog, MotionTooltip } from "../motion";
import type { OrbitItem, Trip, TripCategory, TripStatus, TripUpdateInput } from "../types";
import { TripEditor } from "./TripEditor";

interface TripPanelProps {
  item: OrbitItem;
  highlightTripId?: string | null;
  onClose: () => void;
  onChanged: () => void | Promise<void>;
}

const statusLabels: Record<TripStatus, string> = {
  todo: "待处理",
  "in-progress": "进行中",
  done: "已完成",
  "needs-update": "需更新"
};

function tripPreview(trip: Trip) {
  return trip.content.replace(/[#*_`|>-]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
}

function formatTime(value: number) {
  if (!value) return "未记录";
  return new Date(value * 1000).toLocaleDateString("zh-CN", { month: "2-digit", day: "2-digit" });
}

export function TripPanel({ item, highlightTripId, onClose, onChanged }: TripPanelProps) {
  const [trips, setTrips] = useState<Trip[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(highlightTripId ?? null);
  const [editingTrip, setEditingTrip] = useState<Trip | null | "new">(null);
  const [deleteCandidate, setDeleteCandidate] = useState<Trip | null>(null);
  const [busy, setBusy] = useState(false);
  const detailRef = useRef<HTMLElement | null>(null);

  const refresh = async (preferredId?: string | null) => {
    setErrorMessage(null);
    try {
      const next = await listTrips(item.id);
      setTrips(next);
      setExpandedId((current) => {
        const candidate = preferredId !== undefined ? preferredId : current;
        if (candidate && next.some((trip) => trip.id === candidate)) return candidate;
        return next[0]?.id ?? null;
      });
    } catch (error) {
      setErrorMessage(`加载 Tip 失败：${String(error)}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setLoading(true);
    void refresh(highlightTripId ?? null);
  }, [item.id]);

  useEffect(() => {
    if (highlightTripId) setExpandedId(highlightTripId);
  }, [highlightTripId]);

  useEffect(() => {
    if (detailRef.current) {
      detailRef.current.scrollTop = 0;
    }
    if (expandedId) {
      void markTripViewed(expandedId).catch(() => undefined);
    }
  }, [expandedId]);

  const grouped = useMemo(() => {
    const groups = new Map<string, Trip[]>();
    for (const trip of trips) {
      const key = trip.pinned ? "pinned" : trip.category;
      groups.set(key, [...(groups.get(key) ?? []), trip]);
    }
    return Array.from(groups.entries());
  }, [trips]);

  const selectedTrip = trips.find((trip) => trip.id === expandedId) ?? trips[0] ?? null;

  const saveTrip = async (input: TripUpdateInput) => {
    setBusy(true);
    setErrorMessage(null);
    try {
      let targetId: string;
      if (editingTrip && editingTrip !== "new") {
        const updated = await updateTrip(editingTrip.id, input);
        targetId = updated.id;
      } else {
        const created = await createTrip({ itemId: item.id, ...input });
        targetId = created.id;
      }
      setEditingTrip(null);
      await refresh(targetId);
      await onChanged();
    } catch (error) {
      setErrorMessage(`保存 Tip 失败：${String(error)}`);
      throw error;
    } finally {
      setBusy(false);
    }
  };

  const togglePinTrip = async (trip: Trip) => {
    setBusy(true);
    setErrorMessage(null);
    try {
      await updateTrip(trip.id, {
        title: trip.title,
        content: trip.content,
        category: trip.category,
        status: trip.status,
        tags: trip.tags,
        pinned: !trip.pinned
      });
      await refresh(trip.id);
      await onChanged();
    } catch (error) {
      setErrorMessage(`更新置顶状态失败：${String(error)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleCopyTrip = async (trip: Trip) => {
    const text = trip.content?.trim() || trip.title;
    await copyText(text).catch(() => undefined);
    setCopiedId(trip.id);
    window.setTimeout(() => {
      setCopiedId((current) => (current === trip.id ? null : current));
    }, 1500);
  };

  const removeTrip = async (trip: Trip) => {
    setBusy(true);
    setErrorMessage(null);
    try {
      await deleteTrip(trip.id);
      setDeleteCandidate(null);
      await refresh(null);
      await onChanged();
    } catch (error) {
      setErrorMessage(`删除 Tip 失败：${String(error)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="palette-backdrop centered-backdrop" role="dialog" aria-modal="true" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="trip-panel">
        <header className="trip-panel-head">
          <div>
            <p className="eyebrow">Tips</p>
            <h2>{item.title}</h2>
            <span>{trips.length} 条提示笔记</span>
          </div>
          <div className="trip-panel-actions">
            <button type="button" className="secondary-action compact-action" onClick={() => setEditingTrip("new")} disabled={busy}>
              <PlusCircle size={16} />
              新增 Tip
            </button>
            <MotionTooltip label="关闭" placement="top">
              <button type="button" className="icon-action" aria-label="关闭" onClick={onClose}>
                <X size={18} />
              </button>
            </MotionTooltip>
          </div>
        </header>

        {errorMessage && (
          <div className="editor-inline-error" role="alert">
            {errorMessage}
          </div>
        )}

        <div className="trip-panel-body">
          {loading ? (
            <div className="trip-detail-empty" style={{ gridColumn: "1 / -1" }}>
              <Loader2 size={24} className="spin-icon" />
              <strong>正在加载 Tips...</strong>
            </div>
          ) : trips.length === 0 ? (
            <div className="trip-detail-empty" style={{ gridColumn: "1 / -1" }}>
              <Lightbulb size={28} />
              <strong>为「{item.title}」添加第一条 Tip</strong>
              <span>记录快捷键、启动参数、常用流程或注意事项。</span>
              <button type="button" className="primary-action" onClick={() => setEditingTrip("new")}>
                <PlusCircle size={16} />
                新增 Tip
              </button>
            </div>
          ) : (
            <>
              <aside className="trip-list">
                {grouped.map(([group, groupTrips]) => (
                  <section className="trip-group" key={group}>
                    <h3>{group === "pinned" ? "置顶" : tripCategoryLabels[group as TripCategory]}</h3>
                    {groupTrips.map((trip) => (
                      <button
                        type="button"
                        key={trip.id}
                        className={`trip-list-item ${trip.id === selectedTrip?.id ? "selected" : ""}`}
                        onClick={() => setExpandedId(trip.id)}
                      >
                        <span className={`trip-category-dot ${trip.category}`} />
                        <span>
                          <strong>{trip.title}</strong>
                          <small>{tripPreview(trip) || tripCategoryLabels[trip.category]}</small>
                        </span>
                        <em>{trip.pinned ? <Pin size={12} /> : formatTime(trip.updatedAt)}</em>
                      </button>
                    ))}
                  </section>
                ))}
              </aside>

              <article ref={detailRef} className="trip-detail">
                {selectedTrip && (
                  <>
                    <div className="trip-detail-head">
                      <div>
                        <span className={`trip-chip ${selectedTrip.category}`}>{tripCategoryLabels[selectedTrip.category]}</span>
                        {selectedTrip.status && <span className={`trip-status ${selectedTrip.status}`}>{statusLabels[selectedTrip.status as TripStatus]}</span>}
                        {selectedTrip.pinned && <span className="trip-status pinned">置顶</span>}
                      </div>
                      <div className="trip-detail-actions">
                        <MotionTooltip label={selectedTrip.pinned ? "取消置顶" : "置顶"} placement="top">
                          <button
                            type="button"
                            aria-label={selectedTrip.pinned ? "取消置顶" : "置顶"}
                            onClick={() => void togglePinTrip(selectedTrip)}
                            disabled={busy}
                          >
                            <Pin size={15} />
                          </button>
                        </MotionTooltip>
                        <MotionTooltip label={copiedId === selectedTrip.id ? "已复制" : "复制内容"} placement="top">
                          <button
                            type="button"
                            aria-label="复制内容"
                            onClick={() => void handleCopyTrip(selectedTrip)}
                          >
                            {copiedId === selectedTrip.id ? <Check size={15} /> : <Copy size={15} />}
                          </button>
                        </MotionTooltip>
                        <MotionTooltip label="编辑" placement="top">
                          <button type="button" aria-label="编辑" onClick={() => setEditingTrip(selectedTrip)} disabled={busy}>
                            <Edit3 size={15} />
                          </button>
                        </MotionTooltip>
                        <MotionTooltip label="删除" placement="top">
                          <button type="button" aria-label="删除" onClick={() => setDeleteCandidate(selectedTrip)} disabled={busy}>
                            <Trash2 size={15} />
                          </button>
                        </MotionTooltip>
                      </div>
                    </div>
                    <h3>{selectedTrip.title}</h3>
                    <div className="trip-markdown" dangerouslySetInnerHTML={{ __html: renderMarkdown(selectedTrip.content || "暂无内容") }} />
                    {selectedTrip.tags.length > 0 && (
                      <div className="trip-tags">
                        {selectedTrip.tags.map((tag) => <span key={tag}>{tag}</span>)}
                      </div>
                    )}
                  </>
                )}
              </article>
            </>
          )}
        </div>

        <TripEditor
          open={Boolean(editingTrip)}
          item={item}
          trip={editingTrip && editingTrip !== "new" ? editingTrip : null}
          onSave={saveTrip}
          onCancel={() => setEditingTrip(null)}
        />
        <MotionDialog
          open={Boolean(deleteCandidate)}
          backdropClassName="palette-backdrop centered-backdrop"
          className="modal-panel"
          ariaLabelledBy="trip-delete-title"
          onBackdropClick={() => {
            if (!busy) setDeleteCandidate(null);
          }}
        >
          <div className="modal-head">
            <div>
              <p className="eyebrow">Delete Tip</p>
              <h2 id="trip-delete-title">删除 Tip</h2>
            </div>
          </div>
          <div className="dialog-body">
            <p style={{ margin: 0 }}>确定删除「{deleteCandidate?.title}」？此操作无法撤销。</p>
          </div>
          <div className="modal-actions">
            <button type="button" className="secondary-action" onClick={() => setDeleteCandidate(null)} disabled={busy}>
              取消
            </button>
            <button
              type="button"
              className="danger-action"
              onClick={() => {
                if (deleteCandidate) void removeTrip(deleteCandidate);
              }}
              disabled={busy}
            >
              删除
            </button>
          </div>
        </MotionDialog>
      </div>
    </section>
  );
}
