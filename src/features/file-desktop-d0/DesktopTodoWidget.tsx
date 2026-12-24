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
  BookmarkPlus,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Flag,
  GripHorizontal,
  GripVertical,
  LayoutTemplate,
  ListTodo,
  Lock,
  MoreHorizontal,
  Pause,
  Pencil,
  Pin,
  Play,
  Plus,
  Repeat,
  RotateCcw,
  Search,
  Settings,
  Tag,
  Timer,
  Trash2,
  Undo2,
  Unlock,
  X,
} from "lucide-react";
import type { LocalSubTask, LocalTask, TaskRecurrence, TaskTemplate } from "../../types";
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

const SORT_CYCLE: TodoSortMode[] = ["smart", "manual", "priority", "due", "created"];
const SORT_LABELS: Record<TodoSortMode, string> = {
  smart: "智能排序",
  manual: "手动排序",
  priority: "按优先级",
  due: "按截止日",
  created: "按创建时间",
};

const RECURRENCE_CYCLE: Array<TaskRecurrence | null> = [null, "daily", "weekdays", "weekly", "monthly"];
const RECURRENCE_LABELS: Record<TaskRecurrence, string> = {
  daily: "每天",
  weekdays: "工作日",
  weekly: "每周",
  monthly: "每月",
};

const ESTIMATE_PRESETS: Array<number | null> = [null, 15, 25, 45, 60];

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

function formatDueBadge(
  dueDate: string | null | undefined,
  today: string,
  tomorrow: string
): {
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

function elapsedSeconds(task: LocalTask, nowMs: number): number {
  const base = Math.max(0, task.actualSeconds ?? 0);
  if (!task.timerStartedAt) return base;
  return base + Math.max(0, Math.floor((nowMs - task.timerStartedAt) / 1000));
}

function formatDuration(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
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

interface UndoState {
  id: string;
  title: string;
  expiresAt: number;
  secondsLeft: number;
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
  const [trashedTasks, setTrashedTasks] = useState<LocalTask[]>([]);
  const [templates, setTemplates] = useState<TaskTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [filter, setFilter] = useState<TodoFilterId>(settings.defaultFilter);
  const [sortMode, setSortMode] = useState<TodoSortMode>(settings.sortMode);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [moreMenuId, setMoreMenuId] = useState<string | null>(null);
  const [showDoneDrawer, setShowDoneDrawer] = useState(false);
  const [drawerMode, setDrawerMode] = useState<"none" | "templates" | "trash">("none");
  const [trashQuery, setTrashQuery] = useState("");
  const [undo, setUndo] = useState<UndoState | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Pointer drag-reorder state (immune to Tauri WebView2 file-drop interception)
  const [dragTaskId, setDragTaskId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; position: "above" | "below" } | null>(null);
  const reorderRef = useRef<{
    pointerId: number;
    taskId: string;
    startY: number;
    moved: boolean;
  } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Quick-add composer state
  const [draftTitle, setDraftTitle] = useState("");
  const [draftPriority, setDraftPriority] = useState<0 | 1 | 2 | 3>(0);
  const [draftDue, setDraftDue] = useState("");
  const [draftTag, setDraftTag] = useState("");
  const [draftRecurrence, setDraftRecurrence] = useState<TaskRecurrence | null>(null);
  const [draftEstimate, setDraftEstimate] = useState<number | null>(null);
  const [composerExtras, setComposerExtras] = useState(false);

  // Expanded item drafts
  const [subtaskDraft, setSubtaskDraft] = useState("");
  const [detailDraft, setDetailDraft] = useState("");
  const [tagDraft, setTagDraft] = useState("");
  const [titleDraft, setTitleDraft] = useState("");

  // Drag widget position state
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

  // Only tick every 1s when at least one task timer is actively running (zero idle CPU)
  const hasRunningTimer = useMemo(
    () => tasks.some(t => !t.completed && t.timerStartedAt != null),
    [tasks]
  );

  useEffect(() => {
    if (!settings.enabled || !hasRunningTimer) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [settings.enabled, hasRunningTimer]);

  // 10-second Undo bar countdown
  useEffect(() => {
    if (!undo) return;
    const timer = window.setInterval(() => {
      const left = Math.ceil((undo.expiresAt - Date.now()) / 1000);
      if (left <= 0) {
        setUndo(null);
      } else {
        setUndo(prev => (prev && prev.id === undo.id ? { ...prev, secondsLeft: left } : prev));
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [undo?.id, undo?.expiresAt]);

  // Close `⋯` more menu on outside click or Escape
  useEffect(() => {
    if (!moreMenuId) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!(e.target as Element)?.closest(".d0-todo-more-wrap")) {
        setMoreMenuId(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMoreMenuId(null);
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [moreMenuId]);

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

  const loadTrash = useCallback(async () => {
    try {
      const list = await invoke<LocalTask[]>("list_trashed_local_tasks");
      setTrashedTasks(list);
    } catch {
      // non-fatal
    }
  }, []);

  const loadTemplates = useCallback(async () => {
    try {
      const list = await invoke<TaskTemplate[]>("list_task_templates");
      setTemplates(list);
    } catch {
      // non-fatal
    }
  }, []);

  useEffect(() => {
    if (!settings.enabled) return;
    void loadTasks();
    void loadTrash();
    void loadTemplates();
    const off = listen("orbit://tasks-changed", () => {
      void loadTasks();
      void loadTrash();
      void loadTemplates();
    });
    return () => {
      void off.then(fn => fn()).catch(() => {});
    };
  }, [settings.enabled, loadTasks, loadTrash, loadTemplates]);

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
    const w = settings.collapsed ? 310 : settings.widthPx;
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
      // Recurring tasks spawn a new occurrence on completion; refresh list to show it immediately
      if (saved.completed && saved.recurrence) {
        void loadTasks();
      }
    } catch (e) {
      onToast?.(`保存待办失败: ${String(e)}`);
      void loadTasks();
    } finally {
      setBusyId(null);
    }
  }

  async function toggleTimer(task: LocalTask) {
    const now = Date.now();
    setNowMs(now);
    if (task.timerStartedAt != null) {
      await saveTask({
        ...task,
        actualSeconds: elapsedSeconds(task, now),
        timerStartedAt: null,
      });
    } else {
      await saveTask({
        ...task,
        timerStartedAt: now,
      });
    }
  }

  async function resetTimer(task: LocalTask) {
    await saveTask({
      ...task,
      actualSeconds: 0,
      timerStartedAt: null,
    });
    onToast?.("已重置计时");
  }

  async function softDeleteTask(task: LocalTask) {
    setBusyId(task.id);
    setMoreMenuId(null);
    try {
      await invoke("soft_delete_local_task", { id: task.id, revision: task.revision });
      setTasks(prev => prev.filter(t => t.id !== task.id));
      if (expandedId === task.id) setExpandedId(null);
      setUndo({
        id: task.id,
        title: task.title,
        expiresAt: Date.now() + 10_000,
        secondsLeft: 10,
      });
      void loadTrash();
    } catch (e) {
      onToast?.(`删除待办失败: ${String(e)}`);
      void loadTasks();
    } finally {
      setBusyId(null);
    }
  }

  async function undoDelete() {
    if (!undo) return;
    const targetId = undo.id;
    setUndo(null);
    try {
      await invoke<LocalTask>("restore_trashed_local_task", { id: targetId });
      await loadTasks();
      await loadTrash();
      onToast?.("已撤销删除");
    } catch (e) {
      onToast?.(`撤销失败: ${String(e)}`);
    }
  }

  async function restoreFromTrash(id: string) {
    try {
      await invoke<LocalTask>("restore_trashed_local_task", { id });
      await loadTasks();
      await loadTrash();
      onToast?.("已恢复待办");
    } catch (e) {
      onToast?.(`恢复失败: ${String(e)}`);
    }
  }

  async function purgeFromTrash(id: string) {
    try {
      await invoke("purge_trashed_local_task", { id });
      await loadTrash();
    } catch (e) {
      onToast?.(`彻底删除失败: ${String(e)}`);
    }
  }

  async function emptyTrash() {
    try {
      const removed = await invoke<number>("empty_local_task_trash");
      setTrashedTasks([]);
      onToast?.(removed > 0 ? `已清空 ${removed} 条回收站任务` : "回收站已为空");
    } catch (e) {
      onToast?.(`清空回收站失败: ${String(e)}`);
    }
  }

  async function saveAsTemplate(task: LocalTask) {
    setMoreMenuId(null);
    const template: TaskTemplate = {
      id: crypto.randomUUID(),
      name: task.title.slice(0, 40),
      title: task.title,
      details: task.details ?? null,
      priority: task.priority ?? 0,
      tag: task.tag ?? null,
      estimatedMinutes: task.estimatedMinutes ?? null,
      recurrence: task.recurrence ?? null,
      subtasks: (task.subtasks ?? []).map(s => ({ ...s, done: false })),
      createdAt: Date.now(),
    };
    try {
      await invoke<TaskTemplate>("save_task_template", { template });
      await loadTemplates();
      onToast?.(`已保存模板「${template.name}」`);
    } catch (e) {
      onToast?.(`保存模板失败: ${String(e)}`);
    }
  }

  async function useTemplate(tpl: TaskTemplate) {
    const newTask: LocalTask = {
      id: crypto.randomUUID(),
      title: tpl.title,
      details: tpl.details ?? null,
      completed: false,
      workspaceId: null,
      dueDate: filter === "today" ? today : null,
      remindAt: null,
      priority: tpl.priority ?? 0,
      pinned: false,
      tag: tpl.tag ?? null,
      subtasks: (tpl.subtasks ?? []).map(s => ({
        id: crypto.randomUUID(),
        title: s.title,
        done: false,
      })),
      estimatedMinutes: tpl.estimatedMinutes ?? null,
      actualSeconds: 0,
      timerStartedAt: null,
      completedAt: null,
      recurrence: tpl.recurrence ?? null,
      sortOrder: 0,
      deletedAt: null,
      createdAt: Date.now(),
      revision: 0,
    };
    await saveTask(newTask);
    setDrawerMode("none");
    onToast?.(`已从模板创建「${tpl.name}」`);
  }

  async function deleteTemplate(id: string) {
    try {
      await invoke("delete_task_template", { id });
      await loadTemplates();
    } catch (e) {
      onToast?.(`删除模板失败: ${String(e)}`);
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
      dueDate: draftDue || (filter === "today" ? today : draftRecurrence ? today : null),
      remindAt: null,
      priority: draftPriority || (filter === "important" ? 2 : 0),
      pinned: false,
      tag: draftTag.trim() || null,
      subtasks: [],
      estimatedMinutes: draftEstimate,
      actualSeconds: 0,
      timerStartedAt: null,
      completedAt: null,
      recurrence: draftRecurrence,
      sortOrder: 0,
      deletedAt: null,
      createdAt: Date.now(),
      revision: 0,
    };
    setDraftTitle("");
    setDraftPriority(0);
    setDraftDue("");
    setDraftTag("");
    setDraftRecurrence(null);
    setDraftEstimate(null);
    setComposerExtras(false);
    await saveTask(newTask);
  }

  async function clearCompleted() {
    const doneList = tasks.filter(t => t.completed);
    if (doneList.length === 0) return;
    for (const item of doneList) {
      try {
        await invoke("soft_delete_local_task", { id: item.id, revision: item.revision });
      } catch {
        // continue best-effort
      }
    }
    void loadTasks();
    void loadTrash();
    onToast?.(`已将 ${doneList.length} 条已完成待办移入回收站`);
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
      if (sortMode === "manual") {
        return (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.createdAt - a.createdAt;
      }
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
      // smart: active timer -> overdue -> today -> high priority -> earliest due -> newest
      const aRun = !a.completed && a.timerStartedAt != null ? 1 : 0;
      const bRun = !b.completed && b.timerStartedAt != null ? 1 : 0;
      if (aRun !== bRun) return bRun - aRun;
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
  const openTasksSorted = sortTasks(tasks.filter(t => !t.completed));
  const focusTask =
    openTasksSorted.find(t => t.timerStartedAt != null) ?? openTasksSorted[0] ?? null;

  const totalCount = tasks.length;
  const doneCount = tasks.filter(t => t.completed).length;
  const progressPct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  // Pointer-based manual drag reorder handlers (immune to WebView2 file drop)
  function handleReorderPointerDown(e: ReactPointerEvent<HTMLButtonElement>, task: LocalTask) {
    if (e.button !== 0 || task.completed) return;
    e.stopPropagation();
    e.preventDefault();
    setMoreMenuId(null);
    e.currentTarget.setPointerCapture(e.pointerId);
    reorderRef.current = {
      pointerId: e.pointerId,
      taskId: task.id,
      startY: e.clientY,
      moved: false,
    };
  }

  function handleReorderPointerMove(e: ReactPointerEvent<HTMLButtonElement>) {
    const r = reorderRef.current;
    if (!r || r.pointerId !== e.pointerId) return;
    e.stopPropagation();
    if (!r.moved && Math.abs(e.clientY - r.startY) < 4) return;
    if (!r.moved) {
      r.moved = true;
      setDragTaskId(r.taskId);
    }
    const container = listRef.current;
    if (!container) return;
    const rows = Array.from(container.querySelectorAll<HTMLElement>("[data-todo-open='1']"));
    let hit: { id: string; position: "above" | "below" } | null = null;
    for (const el of rows) {
      const id = el.dataset.todoId;
      if (!id || id === r.taskId) continue;
      const rect = el.getBoundingClientRect();
      if (e.clientY >= rect.top && e.clientY <= rect.bottom) {
        hit = { id, position: e.clientY < rect.top + rect.height / 2 ? "above" : "below" };
        break;
      }
    }
    setDropTarget(hit);
  }

  function handleReorderPointerUp(e: ReactPointerEvent<HTMLButtonElement>) {
    const r = reorderRef.current;
    if (!r || r.pointerId !== e.pointerId) return;
    e.stopPropagation();
    reorderRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const target = dropTarget;
    const moved = r.moved;
    setDragTaskId(null);
    setDropTarget(null);
    if (!moved || !target || target.id === r.taskId) return;

    const currentOpenIds = visibleTasks.filter(t => !t.completed).map(t => t.id);
    const fullOpenIds = openTasksSorted.map(t => t.id);
    const baseIds = currentOpenIds.length === fullOpenIds.length ? currentOpenIds : fullOpenIds;
    const without = baseIds.filter(id => id !== r.taskId);
    const idx = without.indexOf(target.id);
    if (idx < 0) return;
    const insertAt = target.position === "above" ? idx : idx + 1;
    without.splice(insertAt, 0, r.taskId);

    const orderMap = new Map(without.map((id, i) => [id, i]));
    setTasks(prev =>
      prev.map(t => (orderMap.has(t.id) ? { ...t, sortOrder: orderMap.get(t.id) } : t))
    );
    if (sortMode !== "manual") {
      setSortMode("manual");
      onUpdateTodo({ sortMode: "manual" });
    }
    void invoke("reorder_local_tasks", { orderedIds: without }).catch(err => {
      onToast?.(`保存排序失败: ${String(err)}`);
      void loadTasks();
    });
  }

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

  // Single-line Mini Focus Bar when collapsed
  if (settings.collapsed) {
    const focusRunning = focusTask?.timerStartedAt != null;
    const focusElapsed = focusTask ? elapsedSeconds(focusTask, nowMs) : 0;
    const focusRemain =
      focusTask?.estimatedMinutes != null ? focusTask.estimatedMinutes * 60 - focusElapsed : null;

    return (
      <div
        ref={widgetRef}
        className={`d0-todo-widget is-collapsed theme-${settings.themeStyle}${lowOpacityClass}${settings.locked ? " is-locked" : ""}`}
        style={widgetStyle}
        onPointerDown={e => e.stopPropagation()}
        onContextMenu={e => e.stopPropagation()}
      >
        <div
          className={"d0-todo-pill d0-todo-mini-focus" + (focusRunning ? " is-running" : "")}
          onPointerDown={handleHeaderPointerDown}
          onPointerMove={handleHeaderPointerMove}
          onPointerUp={handleHeaderPointerUp}
        >
          {focusTask ? (
            <>
              <button
                type="button"
                className={`d0-todo-check p${Math.min(3, Math.max(0, focusTask.priority ?? 0))}`}
                title={`完成：${focusTask.title}`}
                disabled={busyId === focusTask.id}
                onClick={() => void saveTask({ ...focusTask, completed: true })}
              />
              <span className="d0-todo-mini-title" title={focusTask.title}>
                {focusTask.title}
              </span>
              {(focusRunning || focusElapsed > 0 || focusTask.estimatedMinutes != null) && (
                <span
                  className={
                    "d0-todo-mini-timer" +
                    (focusRunning ? " running" : "") +
                    (focusRemain != null && focusRemain < 0 ? " overtime" : "")
                  }
                >
                  {focusRunning && <i className="d0-todo-live-dot" aria-hidden="true" />}
                  {focusRemain != null
                    ? focusRemain >= 0
                      ? formatDuration(focusRemain)
                      : `+${formatDuration(-focusRemain)}`
                    : formatDuration(focusElapsed)}
                </span>
              )}
              <button
                type="button"
                className={"d0-todo-icon-btn d0-todo-timer-btn" + (focusRunning ? " running" : "")}
                title={focusRunning ? "暂停计时" : "开始计时"}
                disabled={busyId === focusTask.id}
                onClick={() => void toggleTimer(focusTask)}
              >
                {focusRunning ? <Pause size={12} /> : <Play size={12} />}
              </button>
              <span className="d0-todo-pill-count">{counts.open}</span>
            </>
          ) : (
            <>
              <ListTodo size={15} className="d0-todo-pill-icon" />
              <strong>待办</strong>
              <span className="d0-todo-pill-count">全部清空</span>
              {totalCount > 0 && <span className="d0-todo-pill-pct">{progressPct}%</span>}
            </>
          )}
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

  function renderTimerChip(task: LocalTask) {
    const isRunning = !task.completed && task.timerStartedAt != null;
    const elapsed = elapsedSeconds(task, nowMs);
    const hasEst = task.estimatedMinutes != null && task.estimatedMinutes > 0;
    if (!isRunning && elapsed <= 0 && !hasEst) return null;

    let label = "";
    let overtime = false;
    if (hasEst && !task.completed) {
      const remain = task.estimatedMinutes! * 60 - elapsed;
      if (remain >= 0) {
        label = elapsed > 0 || isRunning ? `剩 ${formatDuration(remain)}` : `${task.estimatedMinutes}m`;
      } else {
        label = `超时 +${formatDuration(-remain)}`;
        overtime = true;
      }
    } else {
      label = formatDuration(elapsed);
    }

    return (
      <span
        className={
          "d0-todo-chip timer" +
          (isRunning ? " running" : "") +
          (overtime ? " overtime" : "")
        }
        title={hasEst ? `预计 ${task.estimatedMinutes}m · 实际 ${formatDuration(elapsed)}` : `已计时 ${formatDuration(elapsed)}`}
      >
        {isRunning ? <i className="d0-todo-live-dot" aria-hidden="true" /> : <Timer size={10} />}
        {label}
      </span>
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
    const isRunning = !task.completed && task.timerStartedAt != null;
    const isMoreOpen = moreMenuId === task.id;
    const elapsed = elapsedSeconds(task, nowMs);
    const timerChip = renderTimerChip(task);
    const isDragging = dragTaskId === task.id;
    const dropCls =
      dropTarget?.id === task.id
        ? dropTarget.position === "above"
          ? " drop-above"
          : " drop-below"
        : "";

    return (
      <div
        key={task.id}
        data-todo-id={task.id}
        data-todo-open={task.completed ? "0" : "1"}
        className={
          "d0-todo-item" +
          (task.completed ? " is-done" : "") +
          (task.pinned ? " is-pinned" : "") +
          (isExpanded ? " is-expanded" : "") +
          (isRunning ? " is-running" : "") +
          (isDragging ? " is-dragging" : "") +
          dropCls
        }
      >
        <div className="d0-todo-row">
          {!task.completed && (
            <button
              type="button"
              className="d0-todo-drag-handle"
              title="拖动排序"
              aria-label={`拖动排序 ${task.title}`}
              onPointerDown={e => handleReorderPointerDown(e, task)}
              onPointerMove={handleReorderPointerMove}
              onPointerUp={handleReorderPointerUp}
              onPointerCancel={() => {
                reorderRef.current = null;
                setDragTaskId(null);
                setDropTarget(null);
              }}
            >
              <GripVertical size={12} />
            </button>
          )}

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
              setMoreMenuId(null);
              setExpandedId(prev => (prev === task.id ? null : task.id));
            }}
          >
            <span className="d0-todo-title">
              {task.pinned && <Pin size={11} className="d0-todo-pin-inline" />}
              {task.title}
            </span>
            {(timerChip ||
              dueBadge ||
              task.recurrence ||
              (settings.showPriority && prio > 0) ||
              (settings.showTags && task.tag) ||
              subtasks.length > 0) && (
              <span className="d0-todo-meta">
                {timerChip}
                {settings.showPriority && prio > 0 && (
                  <span className={`d0-todo-chip prio-${prio}`}>{prioMeta.short}</span>
                )}
                {dueBadge && (
                  <span className={`d0-todo-chip due-${dueBadge.tone}`}>
                    <Calendar size={10} />
                    {dueBadge.text}
                  </span>
                )}
                {task.recurrence && (
                  <span className="d0-todo-chip recur">
                    <Repeat size={9} />
                    {RECURRENCE_LABELS[task.recurrence]}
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
            {settings.showDetails && !isExpanded && !task.completed && task.details && (
              <span className="d0-todo-preview">{task.details}</span>
            )}
          </button>

          <div className="d0-todo-row-actions">
            {!task.completed && (
              <button
                type="button"
                className={"d0-todo-icon-btn d0-todo-timer-btn" + (isRunning ? " running" : "")}
                title={isRunning ? "暂停计时" : "开始计时"}
                disabled={isBusy}
                onClick={e => {
                  e.stopPropagation();
                  void toggleTimer(task);
                }}
              >
                {isRunning ? <Pause size={12} /> : <Play size={12} />}
              </button>
            )}
            <div className="d0-todo-more-wrap">
              <button
                type="button"
                className={"d0-todo-icon-btn" + (isMoreOpen ? " active" : "")}
                title="更多操作"
                aria-label="更多操作"
                onClick={e => {
                  e.stopPropagation();
                  setMoreMenuId(prev => (prev === task.id ? null : task.id));
                }}
              >
                <MoreHorizontal size={13} />
              </button>
              {isMoreOpen && (
                <div className="d0-todo-more-menu" role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreMenuId(null);
                      setExpandedId(prev => (prev === task.id ? null : task.id));
                    }}
                  >
                    <Pencil size={12} />
                    {isExpanded ? "收起详情" : "编辑详情"}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreMenuId(null);
                      void saveTask({ ...task, pinned: !task.pinned });
                    }}
                  >
                    <Pin size={12} />
                    {task.pinned ? "取消置顶" : "置顶"}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void saveAsTemplate(task)}
                  >
                    <BookmarkPlus size={12} />
                    存为模板
                  </button>
                  {(elapsed > 0 || task.timerStartedAt != null) && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreMenuId(null);
                        void resetTimer(task);
                      }}
                    >
                      <RotateCcw size={12} />
                      重置计时
                    </button>
                  )}
                  <div className="d0-todo-menu-sep" />
                  <button
                    type="button"
                    role="menuitem"
                    className="danger"
                    onClick={() => void softDeleteTask(task)}
                  >
                    <Trash2 size={12} />
                    移入回收站
                  </button>
                </div>
              )}
            </div>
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

            <div className="d0-todo-detail-controls">
              <div className="d0-todo-chip-group" role="group" aria-label="预计时长">
                <Clock size={11} className="d0-todo-inline-icon" />
                {ESTIMATE_PRESETS.map(mins => (
                  <button
                    key={mins ?? "none"}
                    type="button"
                    className={
                      "d0-todo-mini-btn" +
                      ((task.estimatedMinutes ?? null) === mins ? " active" : "")
                    }
                    onClick={() => void saveTask({ ...task, estimatedMinutes: mins })}
                  >
                    {mins == null ? "不限" : `${mins}m`}
                  </button>
                ))}
              </div>
            </div>

            <div className="d0-todo-detail-controls">
              <div className="d0-todo-chip-group" role="group" aria-label="重复周期">
                <Repeat size={11} className="d0-todo-inline-icon" />
                {RECURRENCE_CYCLE.map(rec => (
                  <button
                    key={rec ?? "none"}
                    type="button"
                    className={
                      "d0-todo-mini-btn" +
                      ((task.recurrence ?? null) === rec ? " active" : "")
                    }
                    onClick={() => void saveTask({ ...task, recurrence: rec })}
                  >
                    {rec == null ? "不重复" : RECURRENCE_LABELS[rec]}
                  </button>
                ))}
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
              <div className="d0-todo-detail-foot-right">
                {(elapsed > 0 || task.timerStartedAt != null) && (
                  <button
                    type="button"
                    className="d0-todo-mini-btn"
                    onClick={() => void resetTimer(task)}
                  >
                    <RotateCcw size={11} />
                    重置计时
                  </button>
                )}
                <button
                  type="button"
                  className="d0-todo-mini-btn danger"
                  disabled={isBusy}
                  onClick={() => void softDeleteTask(task)}
                >
                  <Trash2 size={11} />
                  移入回收站
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  const normalizedTrashQuery = trashQuery.trim().toLowerCase();
  const visibleTrash = normalizedTrashQuery
    ? trashedTasks.filter(t => t.title.toLowerCase().includes(normalizedTrashQuery))
    : trashedTasks;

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
            className={"d0-todo-icon-btn" + (drawerMode === "templates" ? " active" : "")}
            title="任务模板"
            onClick={() => {
              setDrawerMode(prev => (prev === "templates" ? "none" : "templates"));
              void loadTemplates();
            }}
          >
            <LayoutTemplate size={13} />
          </button>
          <button
            type="button"
            className={"d0-todo-icon-btn d0-todo-trash-btn" + (drawerMode === "trash" ? " active" : "")}
            title={`回收站（保留 30 天${trashedTasks.length > 0 ? ` · ${trashedTasks.length} 项` : ""}）`}
            onClick={() => {
              setDrawerMode(prev => (prev === "trash" ? "none" : "trash"));
              void loadTrash();
            }}
          >
            <Trash2 size={13} />
            {trashedTasks.length > 0 && <i className="d0-todo-dot-badge" aria-hidden="true" />}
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
            title="收起为迷你专注条"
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

      {drawerMode === "templates" && (
        <div className="d0-todo-drawer">
          <div className="d0-todo-drawer-head">
            <strong>任务模板 ({templates.length})</strong>
            <button type="button" className="d0-todo-icon-btn" onClick={() => setDrawerMode("none")}>
              <X size={13} />
            </button>
          </div>
          {templates.length === 0 ? (
            <div className="d0-todo-drawer-empty">
              暂无模板。点击任意待办的「⋯ → 存为模板」即可快速保存。
            </div>
          ) : (
            <div className="d0-todo-drawer-list">
              {templates.map(tpl => (
                <div key={tpl.id} className="d0-todo-drawer-row">
                  <div className="d0-todo-drawer-info">
                    <span className="d0-todo-drawer-title">{tpl.name}</span>
                    <span className="d0-todo-drawer-meta">
                      {tpl.estimatedMinutes ? `${tpl.estimatedMinutes}m` : ""}
                      {tpl.recurrence ? ` · ${RECURRENCE_LABELS[tpl.recurrence]}` : ""}
                      {tpl.tag ? ` · #${tpl.tag}` : ""}
                      {tpl.subtasks && tpl.subtasks.length > 0 ? ` · ${tpl.subtasks.length} 子项` : ""}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="d0-todo-mini-btn active"
                    onClick={() => void useTemplate(tpl)}
                  >
                    使用
                  </button>
                  <button
                    type="button"
                    className="d0-todo-icon-btn"
                    title="删除模板"
                    onClick={() => void deleteTemplate(tpl.id)}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {drawerMode === "trash" && (
        <div className="d0-todo-drawer">
          <div className="d0-todo-drawer-head">
            <strong>回收站 ({trashedTasks.length}) · 保留 30 天</strong>
            <div className="d0-todo-drawer-actions">
              {trashedTasks.length > 0 && (
                <button
                  type="button"
                  className="d0-todo-mini-btn danger"
                  onClick={() => void emptyTrash()}
                >
                  清空
                </button>
              )}
              <button type="button" className="d0-todo-icon-btn" onClick={() => setDrawerMode("none")}>
                <X size={13} />
              </button>
            </div>
          </div>
          {trashedTasks.length > 2 && (
            <div className="d0-todo-drawer-search">
              <Search size={11} />
              <input
                type="search"
                placeholder="筛选已删除待办…"
                value={trashQuery}
                onChange={e => setTrashQuery(e.target.value)}
              />
            </div>
          )}
          {visibleTrash.length === 0 ? (
            <div className="d0-todo-drawer-empty">
              {trashedTasks.length === 0 ? "回收站是空的" : "没有匹配的回收站记录"}
            </div>
          ) : (
            <div className="d0-todo-drawer-list">
              {visibleTrash.map(item => (
                <div key={item.id} className="d0-todo-drawer-row">
                  <div className="d0-todo-drawer-info">
                    <span className="d0-todo-drawer-title">{item.title}</span>
                    {item.deletedAt && (
                      <span className="d0-todo-drawer-meta">
                        {new Date(item.deletedAt).toLocaleString("zh-CN", {
                          month: "numeric",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                          hour12: false,
                        })}
                        删除
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    className="d0-todo-mini-btn active"
                    onClick={() => void restoreFromTrash(item.id)}
                  >
                    恢复
                  </button>
                  <button
                    type="button"
                    className="d0-todo-mini-btn danger"
                    title="永久删除"
                    onClick={() => void purgeFromTrash(item.id)}
                  >
                    删
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {drawerMode === "none" && (
        <>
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
                  <button
                    type="button"
                    className={"d0-todo-mini-btn" + (draftEstimate != null ? " active" : "")}
                    title="点击切换预计时长"
                    onClick={() =>
                      setDraftEstimate(prev => {
                        const idx = ESTIMATE_PRESETS.indexOf(prev);
                        return ESTIMATE_PRESETS[(idx + 1) % ESTIMATE_PRESETS.length];
                      })
                    }
                  >
                    <Clock size={10} />
                    {draftEstimate != null ? `${draftEstimate}m` : "时长"}
                  </button>
                  <button
                    type="button"
                    className={"d0-todo-mini-btn" + (draftRecurrence != null ? " active" : "")}
                    title="点击切换重复周期"
                    onClick={() =>
                      setDraftRecurrence(prev => {
                        const idx = RECURRENCE_CYCLE.indexOf(prev);
                        return RECURRENCE_CYCLE[(idx + 1) % RECURRENCE_CYCLE.length];
                      })
                    }
                  >
                    <Repeat size={10} />
                    {draftRecurrence ? RECURRENCE_LABELS[draftRecurrence] : "重复"}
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

          <div ref={listRef} className="d0-todo-list">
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
                    移至回收站
                  </button>
                </div>
                {showDoneDrawer && (
                  <div className="d0-todo-done-list">{completedTasks.map(renderTaskItem)}</div>
                )}
              </div>
            )}
          </div>
        </>
      )}

      {undo && (
        <div className="d0-todo-undo-bar" role="status">
          <span className="d0-todo-undo-text" title={undo.title}>
            已移入回收站「{undo.title}」
          </span>
          <button
            type="button"
            className="d0-todo-undo-btn"
            onClick={() => void undoDelete()}
          >
            <Undo2 size={11} />
            撤销 ({undo.secondsLeft}s)
          </button>
          <button
            type="button"
            className="d0-todo-icon-btn"
            aria-label="关闭撤销提示"
            onClick={() => setUndo(null)}
          >
            <X size={11} />
          </button>
        </div>
      )}

      <footer className="d0-todo-foot">
        <span className="d0-todo-foot-hint">{SORT_LABELS[sortMode]} · 与任务清单实时同步</span>
        {filter === "done" && completedTasks.length > 0 && drawerMode === "none" && (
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
