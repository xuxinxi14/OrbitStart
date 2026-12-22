import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  ArrowUpDown,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Flag,
  GripHorizontal,
  ListTodo,
  Lock,
  Pin,
  Plus,
  Search,
  Settings,
  Tag,
  Trash2,
  Unlock,
  X,
} from "lucide-react";
import type { LocalSubTask, LocalTask } from "../../types";
import {
  DEFAULT_TODO_SETTINGS,
  opacityToRatio,
  type DesktopTodoSettings,
  type TodoFilterId,
  type TodoSortMode,
} from "./types";

interface DesktopTodoWidgetProps {
  settings: DesktopTodoSettings;
  onUpdateTodo: (patch: Partial<DesktopTodoSettings> & { resetPosition?: boolean }) => void;
  onToast?: (message: string) => void;
}

const FILTER_LABELS: Array<{ id: TodoFilterId; label: string }> = [
  { id: "open", label: "待办" },
  { id: "today", label: "今天" },
  { id: "important", label: "重要" },
  { id: "late", label: "逾期" },
  { id: "done", label: "已完成" },
  { id: "all", label: "全部" },
];

const SORT_CYCLE: TodoSortMode[] = ["smart", "priority", "due", "created"];
const SORT_LABELS: Record<TodoSortMode, string> = {
  smart: "智能排序",
  priority: "按优先级",
  due: "按截止日",
  created: "按创建时间",
};

const PRIORITY_META: Record<number, { label: string; short: string; cls: string }> = {
  0: { label: "无优先级", short: "无", cls: "p0" },
  1: { label: "低优先级", short: "低", cls: "p1" },
  2: { label: "中优先级", short: "中", cls: "p2" },
  3: { label: "高优先级", short: "高", cls: "p3" },
};

function dateKeyOffset(daysOffset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}

function formatDueBadge(dueDate: string | null | undefined, today: string, tomorrow: string): {
  text: string;
  tone: "overdue" | "today" | "tomorrow" | "future";
} | null {
  if (!dueDate) return null;
  if (dueDate < today) {
    const short = dueDate.slice(5);
    return { text: `逾期 ${short}`, tone: "overdue" };
  }
  if (dueDate === today) return { text: "今天", tone: "today" };
  if (dueDate === tomorrow) return { text: "明天", tone: "tomorrow" };
  return { text: dueDate.slice(5), tone: "future" };
}

function clampPosition(
  x: number,
  y: number,
  width: number,
  height: number
): { x: number; y: number } {
  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 720;
  const maxX = Math.max(12, vw - Math.min(width, vw - 24) - 12);
  const maxY = Math.max(12, vh - Math.min(height, vh - 24) - 12);
  return {
    x: Math.round(Math.max(12, Math.min(maxX, x))),
    y: Math.round(Math.max(12, Math.min(maxY, y))),
  };
}

export function DesktopTodoWidget({
  settings: rawSettings,
  onUpdateTodo,
  onToast,
}: DesktopTodoWidgetProps) {
  const settings = useMemo(
    () => ({ ...DEFAULT_TODO_SETTINGS, ...rawSettings }),
    [rawSettings]
  );

  const [tasks, setTasks] = useState<LocalTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [filter, setFilter] = useState<TodoFilterId>(settings.defaultFilter);
  const [sortMode, setSortMode] = useState<TodoSortMode>(settings.sortMode);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [showDoneDrawer, setShowDoneDrawer] = useState(false);

  // Quick-add composer state
  const [draftTitle, setDraftTitle] = useState("");
  const [draftPriority, setDraftPriority] = useState<0 | 1 | 2 | 3>(0);
  const [draftDue, setDraftDue] = useState("");
  const [draftTag, setDraftTag] = useState("");
  const [composerExtras, setComposerExtras] = useState(false);

  // Expanded item drafts
  const [subtaskDraft, setSubtaskDraft] = useState("");
  const [detailDraft, setDetailDraft] = useState("");
  const [tagDraft, setTagDraft] = useState("");
  const [titleDraft, setTitleDraft] = useState("");

  // Drag position state
  const widgetRef = useRef<HTMLDivElement>(null);
  const [dragPos, setDragPos] = useState<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);

  const [today, setToday] = useState(() => dateKeyOffset(0));
  const tomorrow = useMemo(() => {
    const parts = today.split("-").map(Number);
    const d = new Date(parts[0], parts[1] - 1, parts[2] + 1);
    return [
      d.getFullYear(),
      String(d.getMonth() + 1).padStart(2, "0"),
      String(d.getDate()).padStart(2, "0"),
    ].join("-");
  }, [today]);

  useEffect(() => {
    setFilter(settings.defaultFilter);
  }, [settings.defaultFilter]);

  useEffect(() => {
    setSortMode(settings.sortMode);
  }, [settings.sortMode]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const next = dateKeyOffset(0);
      setToday(prev => (prev === next ? prev : next));
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const loadTasks = useCallback(async () => {
    try {
      const list = await invoke<LocalTask[]>("list_local_tasks");
      setTasks(list);
    } catch (e) {
      onToast?.(`读取待办失败: ${String(e)}`);
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    if (!settings.enabled) return;
    void loadTasks();
    const off = listen("orbit://tasks-changed", () => {
      void loadTasks();
    });
    return () => {
      void off.then(fn => fn()).catch(() => {});
    };
  }, [settings.enabled, loadTasks]);

  useEffect(() => {
    if (!expandedId) return;
    const item = tasks.find(t => t.id === expandedId);
    if (!item) {
      setExpandedId(null);
      return;
    }
    setTitleDraft(item.title);
    setDetailDraft(item.details ?? "");
    setTagDraft(item.tag ?? "");
    setSubtaskDraft("");
  }, [expandedId]);

  const computePos = useCallback((): { x: number; y: number } => {
    const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
    const w = settings.collapsed ? 228 : settings.widthPx;
    const h = settings.collapsed ? 46 : Math.min(settings.maxHeightPx, 360);
    const baseX = settings.x ?? Math.max(24, vw - settings.widthPx - 28);
    const baseY = settings.y ?? 84;
    return clampPosition(baseX, baseY, w, h);
  }, [settings.collapsed, settings.maxHeightPx, settings.widthPx, settings.x, settings.y]);

  const pos = dragPos ?? computePos();

  useEffect(() => {
    if (!settings.enabled) return;
    const onResize = () => setDragPos(null);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [settings.enabled]);

  if (!settings.enabled) return null;

  async function saveTask(nextTask: LocalTask) {
    setBusyId(nextTask.id);
    try {
      const saved = await invoke<LocalTask>("save_local_task", { task: nextTask });
      setTasks(prev => {
        const exists = prev.some(t => t.id === saved.id);
        return exists ? prev.map(t => (t.id === saved.id ? saved : t)) : [saved, ...prev];
      });
    } catch (e) {
      onToast?.(`保存待办失败: ${String(e)}`);
      void loadTasks();
    } finally {
      setBusyId(null);
    }
  }

  async function removeTask(task: LocalTask) {
    setBusyId(task.id);
    try {
      await invoke("delete_local_task", { id: task.id, revision: task.revision });
      setTasks(prev => prev.filter(t => t.id !== task.id));
      if (expandedId === task.id) setExpandedId(null);
      setConfirmDeleteId(null);
    } catch (e) {
      onToast?.(`删除待办失败: ${String(e)}`);
      void loadTasks();
    } finally {
      setBusyId(null);
    }
  }

  async function handleQuickAdd(e: FormEvent) {
    e.preventDefault();
    const title = draftTitle.trim();
    if (!title) return;
    const newTask: LocalTask = {
      id: crypto.randomUUID(),
      title,
      details: null,
      completed: false,
      workspaceId: null,
      dueDate: draftDue || (filter === "today" ? today : null),
      remindAt: null,
      priority: draftPriority || (filter === "important" ? 2 : 0),
      pinned: false,
      tag: draftTag.trim() || null,
      subtasks: [],
      createdAt: Date.now(),
      revision: 0,
    };
    setDraftTitle("");
    setDraftPriority(0);
    setDraftDue("");
    setDraftTag("");
    setComposerExtras(false);
    await saveTask(newTask);
  }

  async function clearCompleted() {
    const doneList = tasks.filter(t => t.completed);
    if (doneList.length === 0) return;
    for (const item of doneList) {
      try {
        await invoke("delete_local_task", { id: item.id, revision: item.revision });
      } catch {
        // continue best-effort
      }
    }
    void loadTasks();
    onToast?.(`已清理 ${doneList.length} 条已完成待办`);
  }

  function handleHeaderPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (settings.locked || e.button !== 0) return;
    if ((e.target as Element).closest("button, input, textarea, select")) return;
    e.stopPropagation();
    const startPos = computePos();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: startPos.x,
      originY: startPos.y,
      moved: false,
    };
  }

  function handleHeaderPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    d.moved = true;
    const rect = widgetRef.current?.getBoundingClientRect();
    const clamped = clampPosition(
      d.originX + dx,
      d.originY + dy,
      rect?.width ?? settings.widthPx,
      rect?.height ?? 200
    );
    setDragPos(clamped);
  }

  function handleHeaderPointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    dragRef.current = null;
    if (d.moved) {
      const rect = widgetRef.current?.getBoundingClientRect();
      const finalPos = clampPosition(
        d.originX + (e.clientX - d.startX),
        d.originY + (e.clientY - d.startY),
        rect?.width ?? settings.widthPx,
        rect?.height ?? 200
      );
      setDragPos(null);
      onUpdateTodo({ x: finalPos.x, y: finalPos.y });
    }
  }

  const matchesFilter = (t: LocalTask, f: TodoFilterId): boolean => {
    if (f === "all") return true;
    if (f === "done") return t.completed;
    if (t.completed) return false;
    if (f === "today") return t.dueDate === today;
    if (f === "important") return Boolean(t.pinned) || (t.priority ?? 0) >= 2;
    if (f === "late") return Boolean(t.dueDate && t.dueDate < today);
    return true;
  };

  const sortTasks = (list: LocalTask[]): LocalTask[] => {
    return [...list].sort((a, b) => {
      if (a.completed !== b.completed) return Number(a.completed) - Number(b.completed);
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
      if (sortMode === "priority") {
        return (b.priority ?? 0) - (a.priority ?? 0) || (a.dueDate ?? "9999-99-99").localeCompare(b.dueDate ?? "9999-99-99") || b.createdAt - a.createdAt;
      }
      if (sortMode === "due") {
        return (a.dueDate ?? "9999-99-99").localeCompare(b.dueDate ?? "9999-99-99") || (b.priority ?? 0) - (a.priority ?? 0) || b.createdAt - a.createdAt;
      }
      if (sortMode === "created") {
        return b.createdAt - a.createdAt;
      }
      // smart: overdue first -> high priority -> earliest due -> newest
      const aOver = !a.completed && Boolean(a.dueDate && a.dueDate < today) ? 1 : 0;
      const bOver = !b.completed && Boolean(b.dueDate && b.dueDate < today) ? 1 : 0;
      if (aOver !== bOver) return bOver - aOver;
      const aToday = !a.completed && a.dueDate === today ? 1 : 0;
      const bToday = !b.completed && b.dueDate === today ? 1 : 0;
      if (aToday !== bToday) return bToday - aToday;
      return (b.priority ?? 0) - (a.priority ?? 0) || (a.dueDate ?? "9999-99-99").localeCompare(b.dueDate ?? "9999-99-99") || b.createdAt - a.createdAt;
    });
  };

  const normalizedQuery = query.trim().toLowerCase();
  const searched = normalizedQuery
    ? tasks.filter(
        t =>
          t.title.toLowerCase().includes(normalizedQuery) ||
          (t.details ?? "").toLowerCase().includes(normalizedQuery) ||
          (t.tag ?? "").toLowerCase().includes(normalizedQuery)
      )
    : tasks;

  const counts: Record<TodoFilterId, number> = {
    open: searched.filter(t => matchesFilter(t, "open")).length,
    today: searched.filter(t => matchesFilter(t, "today")).length,
    important: searched.filter(t => matchesFilter(t, "important")).length,
    late: searched.filter(t => matchesFilter(t, "late")).length,
    done: searched.filter(t => matchesFilter(t, "done")).length,
    all: searched.length,
  };

  const visibleTasks = sortTasks(searched.filter(t => matchesFilter(t, filter)));
  const completedTasks = sortTasks(searched.filter(t => t.completed));
  const totalCount = tasks.length;
  const doneCount = tasks.filter(t => t.completed).length;
  const progressPct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  const bgAlpha = opacityToRatio(settings.opacity, DEFAULT_TODO_SETTINGS.opacity);
  const widgetStyle = {
    left: pos.x,
    top: pos.y,
    width: settings.collapsed ? "auto" : settings.widthPx,
    maxHeight: settings.collapsed ? undefined : settings.maxHeightPx,
    "--todo-bg-alpha": bgAlpha.toFixed(3),
    "--todo-blur": `${Math.round(bgAlpha * 20)}px`,
    "--todo-border-alpha": Math.min(0.28, bgAlpha * 0.28 + 0.04).toFixed(3),
    "--todo-fs": `${settings.fontSizePx}px`,
  } as CSSProperties;

  const lowOpacityClass = bgAlpha < 0.22 ? " is-ultra-clear" : "";

  if (settings.collapsed) {
    return (
      <div
        ref={widgetRef}
        className={`d0-todo-widget is-collapsed theme-${settings.themeStyle}${lowOpacityClass}${settings.locked ? " is-locked" : ""}`}
        style={widgetStyle}
        onPointerDown={e => e.stopPropagation()}
        onContextMenu={e => e.stopPropagation()}
      >
        <div
          className="d0-todo-pill"
          onPointerDown={handleHeaderPointerDown}
          onPointerMove={handleHeaderPointerMove}
          onPointerUp={handleHeaderPointerUp}
        >
          <ListTodo size={15} className="d0-todo-pill-icon" />
          <strong>待办</strong>
          <span className="d0-todo-pill-count">{counts.open} 项</span>
          {totalCount > 0 && <span className="d0-todo-pill-pct">{progressPct}%</span>}
          <button
            type="button"
            className="d0-todo-icon-btn"
            title="展开待办清单"
            onClick={() => onUpdateTodo({ collapsed: false })}
          >
            <ChevronDown size={14} />
          </button>
          <button
            type="button"
            className="d0-todo-icon-btn"
            title="待办清单设置"
            onClick={() => void invoke("d0_show_control_window", { tab: "todo" })}
          >
            <Settings size={13} />
          </button>
        </div>
      </div>
    );
  }

  function renderTaskItem(task: LocalTask) {
    const prio = Math.min(3, Math.max(0, task.priority ?? 0));
    const prioMeta = PRIORITY_META[prio] ?? PRIORITY_META[0];
    const dueBadge = settings.showDueDate ? formatDueBadge(task.dueDate, today, tomorrow) : null;
    const subtasks = task.subtasks ?? [];
    const subDone = subtasks.filter(s => s.done).length;
    const isExpanded = expandedId === task.id;
    const isBusy = busyId === task.id;

    return (
      <div
        key={task.id}
        className={
          "d0-todo-item" +
          (task.completed ? " is-done" : "") +
          (task.pinned ? " is-pinned" : "") +
          (isExpanded ? " is-expanded" : "")
        }
      >
        <div className="d0-todo-row">
          <button
            type="button"
            className={`d0-todo-check ${prioMeta.cls}${task.completed ? " checked" : ""}`}
            aria-label={task.completed ? `标记 ${task.title} 未完成` : `完成 ${task.title}`}
            disabled={isBusy}
            onClick={() => void saveTask({ ...task, completed: !task.completed })}
          >
            {task.completed && <Check size={11} strokeWidth={3} />}
          </button>

          <button
            type="button"
            className="d0-todo-main"
            onClick={() => {
              setConfirmDeleteId(null);
              setExpandedId(prev => (prev === task.id ? null : task.id));
            }}
          >
            <span className="d0-todo-title">
              {task.pinned && <Pin size={11} className="d0-todo-pin-inline" />}
              {task.title}
            </span>
            {(dueBadge || (settings.showPriority && prio > 0) || (settings.showTags && task.tag) || subtasks.length > 0) && (
              <span className="d0-todo-meta">
                {settings.showPriority && prio > 0 && (
                  <span className={`d0-todo-chip prio-${prio}`}>{prioMeta.short}</span>
                )}
                {dueBadge && (
                  <span className={`d0-todo-chip due-${dueBadge.tone}`}>
                    <Calendar size={10} />
                    {dueBadge.text}
                  </span>
                )}
                {settings.showTags && task.tag && (
                  <span className="d0-todo-chip tag">#{task.tag}</span>
                )}
                {subtasks.length > 0 && (
                  <span className="d0-todo-chip sub">
                    {subDone}/{subtasks.length}
                  </span>
                )}
              </span>
            )}
            {settings.showDetails && !isExpanded && task.details && (
              <span className="d0-todo-preview">{task.details}</span>
            )}
          </button>

          <div className="d0-todo-row-actions">
            <button
              type="button"
              className={"d0-todo-icon-btn" + (task.pinned ? " active" : "")}
              title={task.pinned ? "取消置顶" : "置顶"}
              disabled={isBusy}
              onClick={() => void saveTask({ ...task, pinned: !task.pinned })}
            >
              <Pin size={12} />
            </button>
          </div>
        </div>

        {isExpanded && (
          <div className="d0-todo-detail">
            <input
              type="text"
              className="d0-todo-inline-input"
              value={titleDraft}
              placeholder="待办标题"
              maxLength={240}
              onChange={e => setTitleDraft(e.target.value)}
              onBlur={() => {
                const next = titleDraft.trim();
                if (next && next !== task.title) {
                  void saveTask({ ...task, title: next });
                }
              }}
              onKeyDown={e => {
                if (e.key === "Enter") {
                  e.currentTarget.blur();
                }
              }}
            />

            <textarea
              className="d0-todo-inline-notes"
              rows={2}
              placeholder="添加备注或执行步骤…"
              value={detailDraft}
              onChange={e => setDetailDraft(e.target.value)}
              onBlur={() => {
                const next = detailDraft.trim() || null;
                if (next !== (task.details ?? null)) {
                  void saveTask({ ...task, details: next });
                }
              }}
            />

            <div className="d0-todo-detail-controls">
              <div className="d0-todo-prio-group" role="group" aria-label="优先级">
                {([0, 1, 2, 3] as const).map(level => (
                  <button
                    key={level}
                    type="button"
                    className={`d0-todo-mini-btn p${level}${prio === level ? " active" : ""}`}
                    onClick={() => void saveTask({ ...task, priority: level })}
                  >
                    {PRIORITY_META[level].short}
                  </button>
                ))}
              </div>
              <div className="d0-todo-date-group">
                <button
                  type="button"
                  className={"d0-todo-mini-btn" + (task.dueDate === today ? " active" : "")}
                  onClick={() => void saveTask({ ...task, dueDate: today })}
                >
                  今天
                </button>
                <button
                  type="button"
                  className={"d0-todo-mini-btn" + (task.dueDate === tomorrow ? " active" : "")}
                  onClick={() => void saveTask({ ...task, dueDate: tomorrow })}
                >
                  明天
                </button>
                <input
                  type="date"
                  className="d0-todo-date-input"
                  value={task.dueDate ?? ""}
                  onChange={e => void saveTask({ ...task, dueDate: e.target.value || null })}
                />
                {task.dueDate && (
                  <button
                    type="button"
                    className="d0-todo-mini-btn"
                    title="清除日期"
                    onClick={() => void saveTask({ ...task, dueDate: null })}
                  >
                    <X size={10} />
                  </button>
                )}
              </div>
            </div>

            <div className="d0-todo-tag-row">
              <Tag size={11} />
              <input
                type="text"
                className="d0-todo-tag-input"
                placeholder="标签（如：工作 / 学习）"
                maxLength={32}
                value={tagDraft}
                onChange={e => setTagDraft(e.target.value)}
                onBlur={() => {
                  const next = tagDraft.trim() || null;
                  if (next !== (task.tag ?? null)) {
                    void saveTask({ ...task, tag: next });
                  }
                }}
                onKeyDown={e => {
                  if (e.key === "Enter") e.currentTarget.blur();
                }}
              />
            </div>

            {/* Subtasks checklist */}
            <div className="d0-todo-subtasks">
              {subtasks.map((st: LocalSubTask) => (
                <div key={st.id} className={"d0-todo-sub-row" + (st.done ? " done" : "")}>
                  <button
                    type="button"
                    className={"d0-todo-sub-check" + (st.done ? " checked" : "")}
                    onClick={() => {
                      const nextSubs = subtasks.map(s =>
                        s.id === st.id ? { ...s, done: !s.done } : s
                      );
                      void saveTask({ ...task, subtasks: nextSubs });
                    }}
                  >
                    {st.done && <Check size={9} strokeWidth={3} />}
                  </button>
                  <span className="d0-todo-sub-title">{st.title}</span>
                  <button
                    type="button"
                    className="d0-todo-icon-btn"
                    title="移除子任务"
                    onClick={() => {
                      const nextSubs = subtasks.filter(s => s.id !== st.id);
                      void saveTask({ ...task, subtasks: nextSubs });
                    }}
                  >
                    <X size={11} />
                  </button>
                </div>
              ))}
              <form
                className="d0-todo-sub-add"
                onSubmit={ev => {
                  ev.preventDefault();
                  const title = subtaskDraft.trim();
                  if (!title) return;
                  const nextSubs: LocalSubTask[] = [
                    ...subtasks,
                    { id: crypto.randomUUID(), title, done: false },
                  ];
                  setSubtaskDraft("");
                  void saveTask({ ...task, subtasks: nextSubs });
                }}
              >
                <Plus size={12} />
                <input
                  type="text"
                  placeholder="添加子任务，按 Enter 确认"
                  maxLength={140}
                  value={subtaskDraft}
                  onChange={e => setSubtaskDraft(e.target.value)}
                />
              </form>
            </div>

            <div className="d0-todo-detail-foot">
              <button
                type="button"
                className="d0-todo-mini-btn"
                onClick={() => setExpandedId(null)}
              >
                收起
              </button>
              {confirmDeleteId === task.id ? (
                <div className="d0-todo-confirm-del">
                  <button
                    type="button"
                    className="d0-todo-mini-btn danger"
                    disabled={isBusy}
                    onClick={() => void removeTask(task)}
                  >
                    确认删除
                  </button>
                  <button
                    type="button"
                    className="d0-todo-mini-btn"
                    onClick={() => setConfirmDeleteId(null)}
                  >
                    取消
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="d0-todo-mini-btn danger"
                  onClick={() => setConfirmDeleteId(task.id)}
                >
                  <Trash2 size={11} />
                  删除
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <aside
      ref={widgetRef}
      className={`d0-todo-widget theme-${settings.themeStyle}${lowOpacityClass}${settings.locked ? " is-locked" : ""}`}
      style={widgetStyle}
      aria-label="桌面待办清单"
      onPointerDown={e => e.stopPropagation()}
      onContextMenu={e => e.stopPropagation()}
    >
      <header
        className="d0-todo-head"
        onPointerDown={handleHeaderPointerDown}
        onPointerMove={handleHeaderPointerMove}
        onPointerUp={handleHeaderPointerUp}
      >
        <div className="d0-todo-head-title">
          {!settings.locked && <GripHorizontal size={13} className="d0-todo-grip" />}
          <ListTodo size={15} className="d0-todo-brand-icon" />
          <strong>待办清单</strong>
          <span className="d0-todo-count-pill">{counts.open}</span>
        </div>
        <div className="d0-todo-head-actions">
          <button
            type="button"
            className={"d0-todo-icon-btn" + (searchOpen ? " active" : "")}
            title="搜索待办"
            onClick={() => {
              setSearchOpen(v => !v);
              if (searchOpen) setQuery("");
            }}
          >
            <Search size={13} />
          </button>
          <button
            type="button"
            className="d0-todo-icon-btn"
            title={`当前：${SORT_LABELS[sortMode]}（点击切换）`}
            onClick={() => {
              const idx = SORT_CYCLE.indexOf(sortMode);
              const next = SORT_CYCLE[(idx + 1) % SORT_CYCLE.length];
              setSortMode(next);
              onUpdateTodo({ sortMode: next });
            }}
          >
            <ArrowUpDown size={13} />
          </button>
          <button
            type="button"
            className={"d0-todo-icon-btn" + (settings.locked ? " active" : "")}
            title={settings.locked ? "已锁定位置（点击解锁拖动）" : "锁定桌面位置"}
            onClick={() => onUpdateTodo({ locked: !settings.locked })}
          >
            {settings.locked ? <Lock size={13} /> : <Unlock size={13} />}
          </button>
          <button
            type="button"
            className="d0-todo-icon-btn"
            title="收起为迷你胶囊"
            onClick={() => onUpdateTodo({ collapsed: true })}
          >
            <ChevronUp size={14} />
          </button>
          <button
            type="button"
            className="d0-todo-icon-btn"
            title="打开待办清单设置"
            onClick={() => void invoke("d0_show_control_window", { tab: "todo" })}
          >
            <Settings size={13} />
          </button>
        </div>
      </header>

      {settings.showProgress && totalCount > 0 && (
        <div className="d0-todo-progress">
          <div className="d0-todo-progress-track">
            <div className="d0-todo-progress-fill" style={{ width: `${progressPct}%` }} />
          </div>
          <span>
            {doneCount}/{totalCount} · {progressPct}%
          </span>
        </div>
      )}

      {searchOpen && (
        <div className="d0-todo-search">
          <Search size={12} />
          <input
            type="search"
            autoFocus
            placeholder="搜索标题、备注或标签…"
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
          {query && (
            <button type="button" className="d0-todo-icon-btn" onClick={() => setQuery("")}>
              <X size={12} />
            </button>
          )}
        </div>
      )}

      <div className="d0-todo-filters" role="tablist" aria-label="待办视图筛选">
        {FILTER_LABELS.map(item => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={filter === item.id}
            className={
              "d0-todo-filter-btn" +
              (filter === item.id ? " active" : "") +
              (item.id === "late" && counts.late > 0 ? " has-overdue" : "")
            }
            onClick={() => setFilter(item.id)}
          >
            <span>{item.label}</span>
            {counts[item.id] > 0 && <em>{counts[item.id]}</em>}
          </button>
        ))}
      </div>

      {settings.showQuickAdd && (
        <form className="d0-todo-composer" onSubmit={e => void handleQuickAdd(e)}>
          <div className="d0-todo-composer-row">
            <Plus size={14} className="d0-todo-composer-plus" />
            <input
              type="text"
              placeholder="快速记一条待办，按 Enter 添加…"
              maxLength={240}
              value={draftTitle}
              onFocus={() => setComposerExtras(true)}
              onChange={e => setDraftTitle(e.target.value)}
            />
            {draftTitle.trim() && (
              <button type="submit" className="d0-todo-add-btn">
                添加
              </button>
            )}
          </div>
          {(composerExtras || draftTitle.trim().length > 0) && (
            <div className="d0-todo-composer-extras">
              <button
                type="button"
                className={`d0-todo-mini-btn p${draftPriority}${draftPriority > 0 ? " active" : ""}`}
                title="点击切换优先级"
                onClick={() => setDraftPriority(prev => ((prev + 1) % 4) as 0 | 1 | 2 | 3)}
              >
                <Flag size={10} />
                {PRIORITY_META[draftPriority].short}
              </button>
              <button
                type="button"
                className={"d0-todo-mini-btn" + (draftDue === today ? " active" : "")}
                onClick={() => setDraftDue(prev => (prev === today ? "" : today))}
              >
                今天
              </button>
              <button
                type="button"
                className={"d0-todo-mini-btn" + (draftDue === tomorrow ? " active" : "")}
                onClick={() => setDraftDue(prev => (prev === tomorrow ? "" : tomorrow))}
              >
                明天
              </button>
              <input
                type="text"
                className="d0-todo-mini-tag"
                placeholder="#标签"
                maxLength={24}
                value={draftTag}
                onChange={e => setDraftTag(e.target.value)}
              />
            </div>
          )}
        </form>
      )}

      <div className="d0-todo-list">
        {loading ? (
          <div className="d0-todo-empty">正在读取待办…</div>
        ) : visibleTasks.length === 0 ? (
          <div className="d0-todo-empty">
            {filter === "open"
              ? "当前全部清空，保持轻松节奏"
              : filter === "today"
              ? "今天暂无截止待办"
              : filter === "important"
              ? "暂无标为重要或置顶的任务"
              : filter === "late"
              ? "没有逾期任务，太棒了"
              : "当前视图下暂无任务"}
          </div>
        ) : (
          visibleTasks.map(renderTaskItem)
        )}

        {filter === "open" && settings.showCompleted && completedTasks.length > 0 && (
          <div className="d0-todo-done-section">
            <div className="d0-todo-done-head">
              <button
                type="button"
                className="d0-todo-done-toggle"
                onClick={() => setShowDoneDrawer(v => !v)}
              >
                {showDoneDrawer ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                <span>已完成 ({completedTasks.length})</span>
              </button>
              <button
                type="button"
                className="d0-todo-mini-btn"
                onClick={() => void clearCompleted()}
              >
                清理已完成
              </button>
            </div>
            {showDoneDrawer && (
              <div className="d0-todo-done-list">{completedTasks.map(renderTaskItem)}</div>
            )}
          </div>
        )}
      </div>

      <footer className="d0-todo-foot">
        <span className="d0-todo-foot-hint">{SORT_LABELS[sortMode]} · 与任务清单实时同步</span>
        {filter === "done" && completedTasks.length > 0 && (
          <button
            type="button"
            className="d0-todo-mini-btn danger"
            onClick={() => void clearCompleted()}
          >
            清空已完成
          </button>
        )}
      </footer>
    </aside>
  );
}
