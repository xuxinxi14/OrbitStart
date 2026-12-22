import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Pencil, Play, Plus, Search, Trash2 } from "lucide-react";
import { listen } from "@tauri-apps/api/event";
import type { LocalTask, ObsidianTask } from "../../types";
import type { Workspace } from "../../components/Workspaces/types";
import { deleteLocalTask, hasNativeBridge, noteTaskPage, saveLocalTask, toggleObsidianTaskCompletion, type NoteTaskPage } from "../../lib/native";
import { FocusPanel } from "./FocusPanel";
import "./tasks.css";

const filters = { open: "待办", today: "今天", late: "已逾期", done: "已完成", all: "全部" };
type Filter = keyof typeof filters;
const resumeKey = (id: string) => "orbitstart.workspace.next.v1." + id;

interface Props {
  navigation: number;
  obsidianEnabled: boolean;
  noteRevision: number;
  openNote: (task: ObsidianTask) => void;
  tasks: LocalTask[] | null;
  workspaces: Workspace[];
  disabledWorkspaces?: Workspace[];
  inspectWorkspace?: (id:string)=>void;
  initialWorkspace: string;
  initialQuery: string;
  initialTaskId?: string;
  onWorkspace?: (id:string)=>void;
  error: string;
  reload: () => void;
  onLaunch: (id: string) => void;
  unfinished?: string;
  reviewLaunch: () => void;
  onEnd: (id: string) => void;
  launching: boolean;
}

function localTime(value: number) {
  const date = new Date(value);
  return new Date(value - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
function reminderText(value: number) {
  return new Date(value).toLocaleString("zh-CN", {
    month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false
  });
}
function todayKey() {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
}

export default function TaskList({ disabledWorkspaces=[], inspectWorkspace, navigation, obsidianEnabled, noteRevision, openNote, tasks, workspaces, initialWorkspace, initialQuery, initialTaskId, onWorkspace, reload, error, launching, onLaunch, unfinished, reviewLaunch, onEnd }: Props) {
  const [scope, setScope] = useState(initialWorkspace);
  const [picked, setPicked] = useState(initialTaskId);
  const [pickVersion, setPickVersion] = useState(0);
  const [ending, setEnding] = useState(false);
  const [nextId, setNextId] = useState("");
  const [nextTitle, setNextTitle] = useState("");
  const [receipt, setReceipt] = useState("");
  const resumeId = useMemo(() => {
    try { return scope ? localStorage.getItem(resumeKey(scope)) : null; }
    catch { return null; }
  }, [scope, navigation, tasks]);
  const [filter, setFilter] = useState<Filter>(initialQuery ? "all" : "open");
  const [query, setQuery] = useState(initialQuery);
  const [editing, setEditing] = useState<LocalTask | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [workspaceId, setWorkspaceId] = useState(initialWorkspace);
  const [details, setDetails] = useState("");
  const [showDetails, setShowDetails] = useState(false);
  const [due, setDue] = useState("");
  const [reminder, setReminder] = useState("");
  const [showReminder, setShowReminder] = useState(false);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    // A reminder can reopen the current page. Change the list without discarding a draft.
    setScope(initialWorkspace);
    setPicked(initialTaskId);
    setReceipt("");
    setEnding(false);
    if (!editing && !title && !details && !due && !reminder) setWorkspaceId(initialWorkspace);
    setQuery(initialQuery);
    setFilter(initialQuery ? "all" : "open");
    setNow(Date.now());
  }, [navigation, initialWorkspace, initialQuery, initialTaskId]);
  useEffect(() => {
    if (!hasNativeBridge()) return;
    const off = listen("orbit://reminder-due", () => setNow(Date.now()), { target: "main" }).catch(console.error);
    return () => { void off.then(stop => stop?.()); };
  }, []);
  useEffect(() => {
    const refresh = () => setNow(Date.now());
    const next = (tasks ?? []).reduce((at, t) =>
      t.remindAt && !t.completed && t.remindAt > now ? Math.min(at, t.remindAt) : at, Infinity);
    const timer = Number.isFinite(next) ? window.setTimeout(refresh, Math.max(0, Math.min(next - Date.now() + 50, 2147483647))) : 0;
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [now, tasks]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [today, setToday] = useState(todayKey);
  const input = useRef<HTMLInputElement>(null);
  const [showNotes, setShowNotes] = useState(() => localStorage.getItem("orbitstart.tasks.include-notes") === "1");
  const [notePage, setNotePage] = useState<NoteTaskPage | null>(null);
  const [noteFailure, setNoteFailure] = useState("");
  const [page, setPage] = useState(0);
  const [retry, setRetry] = useState(0);
  const merged = obsidianEnabled && showNotes && !scope;

  useEffect(() => { setPage(0); }, [filter, query, merged]);
  useEffect(() => {
    setNotePage(null);
    setNoteFailure("");
    if (!merged) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      noteTaskPage({ query, today, filter, page })
        .then(result => { if (!cancelled) setNotePage(result); })
        .catch(reason => { if (!cancelled) setNoteFailure(String(reason)); });
    }, query ? 180 : 0);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [merged, query, today, filter, page, noteRevision, retry]);

  async function toggleNote(task: ObsidianTask) {
    if (busy) return;
    setBusy(true);
    setFailure("");
    try { await toggleObsidianTaskCompletion(task); }
    catch (e) { setFailure(String(e)); }
    finally {
      setRetry(n => n + 1);
      setBusy(false);
    }
  }

  useEffect(() => {
    const update = () => setToday(todayKey());
    const midnight = new Date();
    midnight.setHours(24, 0, 0, 0);
    const timer = window.setTimeout(update, midnight.getTime() - Date.now() + 100);
    window.addEventListener("focus", update);
    return () => { window.clearTimeout(timer); window.removeEventListener("focus", update); };
  }, [today]);

  const disabledNames = new Map(disabledWorkspaces.map(w=>[w.id,w.name]));
  const names = new Map(workspaces.map(w => [w.id, w.name]));
  const pending = scope ? (tasks ?? []).filter(t => t.workspaceId === scope && !t.completed) : [];
  const resume = pending.find(t => t.id === resumeId);
  const hasDraft = !!(editing || title || details || due || reminder);
  function changeScope(id: string) {
    setScope(id);
    setPicked(undefined);
    if (id && names.has(id)) onWorkspace?.(id);
    if (!hasDraft) setWorkspaceId(id);
    setEnding(false);
    setReceipt("");
    setQuery("");
    setFilter(id ? "open" : "all");
  }

  async function finishWork(event: FormEvent) {
    event.preventDefault();
    if (busy || launching || !names.has(scope) || !tasks || error) return;
    const text = nextTitle.trim();
    let next = pending.find(t => nextId ? t.id === nextId : t.title === text);
    if (!next && (nextId || !text)) return;
    setBusy(true);
    setFailure("");
    try {
      if (!next) {
        next = await saveLocalTask({ id: crypto.randomUUID(), title: text, workspaceId: scope,
          dueDate: null, remindAt: null, details: null, completed: false, createdAt: Date.now(), revision: 0 });
        reload();
      }
      // The task remains the source of truth, including subsequent edits and completion.
      let pinned = true;
      try { localStorage.setItem(resumeKey(scope), next.id); }
      catch { pinned = false; }
      onEnd(scope);
      changeScope("");
      setReceipt(pinned ? `${names.get(scope)} · 已记录下一步「${next.title}」`
        : "待办已保留，但本机无法保存下次置顶位置。");
    } catch (e) {
      setFailure(String(e));
    } finally {
      setBusy(false);
    }
  }
  const missing = new Set((tasks ?? []).map(t => t.workspaceId).filter((id): id is string => !!id && !names.has(id)));
  if (scope && !names.has(scope)) missing.add(scope);
  const workspaceOptions = <>
    {workspaces.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
    {[...missing].map((id, i) => <option key={id} value={id}>{disabledNames.has(id) ? disabledNames.get(id)+" · 已停用" : "工作区不可用 "+(i+1)}</option>)}
  </>;
  const matches = (t: LocalTask, key: Filter) => {
    if (key === "all") return true;
    if (key === "done") return t.completed;
    if (t.completed) return false;
    if (key === "today") return t.dueDate === today;
    if (key === "late") return !!t.dueDate && t.dueDate < today;
    return true;
  };
  const scoped = (tasks ?? []).filter(t => (!scope || t.workspaceId === scope) &&
    (!query.trim() || t.title.toLowerCase().includes(query.trim().toLowerCase()) || t.details?.toLowerCase().includes(query.trim().toLowerCase())));
  const dueAlert = (t: LocalTask) => !!t.remindAt && !t.completed && t.remindAt <= now;
  const visible = scoped.filter(t => matches(t, filter)).sort((a, b) =>
    Number(b.id === resume?.id) - Number(a.id === resume?.id) ||
    Number(dueAlert(b)) - Number(dueAlert(a)) || Number(a.completed) - Number(b.completed) ||
    (a.dueDate ?? "9999-99-99").localeCompare(b.dueDate ?? "9999-99-99") || b.createdAt - a.createdAt);

  function edit(task: LocalTask | null) {
    setEditing(task);
    setDetails(task?.details ?? "");
    setShowDetails(!!task?.details);
    setTitle(task?.title ?? "");
    setDue(task?.dueDate ?? "");
    setReminder(task?.remindAt ? localTime(task.remindAt) : "");
    setShowReminder(!!task?.remindAt);
    setWorkspaceId(task ? task.workspaceId ?? "" : scope);
    setRemoving(null);
    setFailure("");
    input.current?.focus();
  }

  async function mutate(action: () => Promise<unknown>, success?: () => void) {
    if (busy) return;
    setBusy(true);
    setFailure("");
    try {
      await action();
      success?.();
      setRemoving(null);
      reload();
    } catch (e) {
      setFailure(String(e));
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) return;
    const previous = editing?.remindAt;
    const remindAt = previous && localTime(previous) === reminder ? previous : reminder ? new Date(reminder).getTime() : null;
    if (remindAt != null && remindAt !== previous && (!Number.isFinite(remindAt) || remindAt <= Date.now() || localTime(remindAt) !== reminder)) {
      setFailure("请选择有效的未来提醒时间");
      return;
    }
    const task = {
      ...(editing ?? { id: crypto.randomUUID(), completed: false, createdAt: Date.now(), revision: 0 }),
      remindAt, title: title.trim(), details: details.trim() || null, workspaceId: workspaceId || null, dueDate: due || null
    };
    void mutate(() => saveLocalTask(task), () => {
      const nextScope = scope && task.workspaceId !== scope ? "" : scope;
      setScope(nextScope);
      setQuery("");
      if (!matches(task, filter)) setFilter(task.completed ? "done" : "open");
      edit(null);
      setWorkspaceId(nextScope);
    });
  }

  return <section className="local-tasks surface-panel" aria-label="任务清单">
    {receipt && <div className="task-receipt" role="status">{receipt}<button onClick={() => setReceipt("")}>知道了</button></div>}
    {scope && <div className="task-workspace">
      <div className="task-workspace-heading">
        <div><strong>{names.get(scope) ?? disabledNames.get(scope) ?? "工作区不可用"}</strong>
          {tasks && !error && <small>{pending.length} 项待办</small>}</div>
        {disabledNames.has(scope) && <button onClick={()=>inspectWorkspace?.(scope)}>已停用 · 检查并启用</button>}
        {names.has(scope) && !ending && <>
          <button className="primary-action compact-action" disabled={busy || launching}
            onClick={() => unfinished === scope ? reviewLaunch() : onLaunch(scope)}>
            <Play size={14}/>{unfinished === scope ? "查看未完成项" : "启动工作区"}
          </button>
          <button disabled={busy || launching} onClick={() => {
            setNextId(resume?.id ?? (pending.length === 1 ? pending[0].id : ""));
            setNextTitle("");
            setFailure("");
            setEnding(true);
          }}>结束工作</button>
        </>}
        <button disabled={busy} onClick={() => changeScope("")}>全部任务</button>
      </div>
      {ending && names.has(scope) && <form className="task-handoff" onSubmit={finishWork}>
        <label>下次从哪里继续？
          {pending.length > 0 && <select aria-label="选择下一步" value={nextId} disabled={busy}
            onChange={e => setNextId(e.target.value)}>
            <option value="">写一条新待办</option>
            {pending.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}
          </select>}
        </label>
        {!nextId && <input autoFocus aria-label="下一步" maxLength={240} disabled={busy}
          placeholder="例如，核对图 2 的文献出处" value={nextTitle} onChange={e => setNextTitle(e.target.value)}/>}
        <button className="primary-action compact-action"
          disabled={busy || launching || !tasks || !!error || (nextId ? !pending.some(t => t.id === nextId) : !nextTitle.trim())}>
          记录并结束
        </button>
        <button type="button" disabled={busy} onClick={() => setEnding(false)}>取消</button>
        <small>下次进入时置顶这条待办。外部应用和专注计时保持原状。</small>
      </form>}
    </div>}
    <FocusPanel tasks={scope ? pending : tasks} workspaces={scope ? undefined : workspaces} context={JSON.stringify([navigation,scope,pickVersion])}
      preferredId={(scope ? pending : tasks)?.find(t=>t.id===picked && !t.completed)?.id ?? resume?.id}/>
    <form className="task-form" onSubmit={submit}>
      <input ref={input} aria-label="任务标题" placeholder="输入任务，按 Enter 保存" maxLength={240}
        value={title} onChange={e => setTitle(e.target.value)} disabled={busy} />
      <select aria-label="任务所属工作区" value={workspaceId} onChange={e => setWorkspaceId(e.target.value)} disabled={busy}>
        <option value="">不关联工作区</option>{workspaceOptions}
      </select>
      <input aria-label="截止日期" type="date" min="0001-01-01" max="9999-12-31" value={due}
        onChange={e => setDue(e.target.value)} disabled={busy} />
      <button type="submit" className="primary-action compact-action" disabled={busy || !tasks || !title.trim()}>
        {!editing && <Plus size={16} />}{editing ? "保存修改" : "添加任务"}
      </button>
      <button type="button" aria-expanded={showDetails} onClick={() => setShowDetails(v => !v)}>{showDetails ? "收起备注" : "备注"}</button>
      {!editing?.completed && <button type="button" aria-expanded={showReminder}
        onClick={() => setShowReminder(v => !v)}>{showReminder ? "收起提醒" : reminder ? "已设提醒" : "提醒"}</button>}
      {showReminder && <div className="reminder-form">
        <label>提醒时间 <input type="datetime-local" max="9999-12-31T23:59" disabled={busy}
          value={reminder} onChange={e => setReminder(e.target.value)} /></label>
        {due && <button type="button" onClick={() => setReminder(due + "T09:00")}>截止日 09:00</button>}
        <button type="button" onClick={() => setReminder(localTime(Date.now() + 30 * 60000))}>30 分钟后</button>
        {reminder && <button type="button" onClick={() => setReminder("")}>清除提醒</button>}
        <small>{hasNativeBridge() ? "按本机时间提醒，退出后在下次启动时补发" : "浏览器预览仅在任务页显示到期状态"}</small>
      </div>}
      {showDetails && <textarea aria-label="任务备注" placeholder="补充说明或文件路径" rows={3} maxLength={8192}
        value={details} disabled={busy} onChange={e => setDetails(e.target.value)} />}
      {editing && <button type="button" disabled={busy} onClick={() => edit(null)}>取消编辑</button>}
    </form>
    {obsidianEnabled && <div className="task-source">
      <label><input type="checkbox" checked={showNotes} disabled={!!scope}
        onChange={e => {
          setShowNotes(e.target.checked);
          localStorage.setItem("orbitstart.tasks.include-notes", e.target.checked ? "1" : "0");
        }}/> 同时显示 Obsidian 待办</label>
      {scope ? "筛选工作区时只显示本地任务" : merged && "勾选笔记待办会修改原文"}
    </div>}
    <div className="task-controls">
      {(Object.keys(filters) as Filter[]).map(key => <button key={key} type="button"
        aria-pressed={key === filter} onClick={() => setFilter(key)}>
        {filters[key]} <span>{scoped.filter(t => matches(t, key)).length + (merged ? notePage?.counts[key] ?? 0 : 0)}</span>
      </button>)}
      <label><Search size={15} /><input type="search" aria-label="搜索任务" placeholder="搜索任务" value={query} onChange={e => setQuery(e.target.value)} /></label>
      <select aria-label="按工作区筛选" value={scope} disabled={busy} onChange={e => changeScope(e.target.value)}>
        <option value="">全部工作区</option>{workspaceOptions}</select>
    </div>
    {(error || failure) && <div role="alert">{error || failure} <button onClick={() => { edit(null); reload(); }}>重新加载</button></div>}
    {merged && <h3>本地任务 · {visible.length}</h3>}
    {!error && !tasks && <p role="status">正在读取本地任务…</p>}
    {!error && tasks && !visible.length && <p>{tasks.length ? "当前筛选下没有任务" : "还没有任务。在上方输入第一条任务，可选工作区和截止日期。"}</p>}
    {visible.map(t => <div key={t.id} className="local-task-row">
      <div className="task-pick"><input type="checkbox" aria-label={t.title} checked={t.completed} disabled={busy || editing?.id === t.id}
        onChange={() => void mutate(() => saveLocalTask({ ...t, completed: !t.completed }))} />
        <button type="button" title={t.completed ? "编辑任务" : "选作专注任务"} disabled={busy || !!editing}
          onClick={() => {
            if (t.completed) { edit(t); return; }
            setPicked(t.id);
            setPickVersion(v=>v+1);
          }}>
          {resume?.id === t.id && <strong className="task-resume">上次停在这里</strong>}
          {t.pinned && <span className="task-resume">置顶</span>}
          {t.priority && t.priority > 0 ? <span className="task-resume">{t.priority === 3 ? "高优先" : t.priority === 2 ? "中优先" : "低优先"}</span> : null}
          {t.title}
          {t.tag && <small>#{t.tag}</small>}
          {t.subtasks && t.subtasks.length > 0 && <small>子任务 {t.subtasks.filter(s => s.done).length}/{t.subtasks.length}</small>}
          {t.details && <small title={t.details}>{t.details}</small>}
        </button>
      </div>
      {t.remindAt && !t.completed && <div className="task-reminder" data-due={dueAlert(t)}>
        <span>{dueAlert(t) ? "已到提醒时间" : "提醒"} · {reminderText(t.remindAt)}</span>
        {dueAlert(t) && <>
          <button disabled={busy || !!editing} onClick={() => void mutate(() => saveLocalTask({ ...t, remindAt: Date.now() + 600000 }))}>10 分钟后</button>
          <button disabled={busy || !!editing} onClick={() => void mutate(() => saveLocalTask({ ...t, remindAt: null }))}>知道了</button>
        </>}
      </div>}
      {!scope && t.workspaceId && (names.has(t.workspaceId)
        ? <button className="task-launch" title="启动关联工作区" disabled={busy || launching}
          onClick={() => onLaunch(t.workspaceId!)}><Play size={13}/>{names.get(t.workspaceId)}</button>
        : disabledNames.has(t.workspaceId) ? <button className="task-launch" onClick={()=>inspectWorkspace?.(t.workspaceId!)}>{disabledNames.get(t.workspaceId)} · 检查并启用</button>
        : <span className="task-unavailable">工作区不可用</span>)}
      <time data-late={matches(t, "late")}>{t.dueDate === today ? "今天" : t.dueDate}</time>
      {removing === t.id ? <>
        <button disabled={busy} className="task-danger" onClick={() => void mutate(() => deleteLocalTask(t))}>确认删除</button>
        <button disabled={busy} onClick={() => setRemoving(null)}>取消</button>
      </> : <>
        <button aria-label={`编辑任务 ${t.title}`} disabled={busy || !!editing} onClick={() => edit(t)}><Pencil size={15} /></button>
        <button aria-label={`删除任务 ${t.title}`} disabled={busy || !!editing} onClick={() => setRemoving(t.id)}><Trash2 size={15} /></button>
      </>}
    </div>)}
    {merged && <>
      <h3>Obsidian 待办{notePage && " · " + notePage.counts[filter]}</h3>
      {noteFailure ? <div role="alert">{noteFailure} <button onClick={() => setRetry(n => n + 1)}>重试</button></div>
        : !notePage ? <p role="status">正在读取笔记索引…</p>
        : !notePage.tasks.length && <p>当前筛选没有笔记待办。可在 Obsidian 页面添加或重新扫描笔记库。</p>}
      {notePage?.tasks.map(t => <div key={t.id} className="local-task-row">
        <label><input type="checkbox" checked={t.completed} disabled={busy || !hasNativeBridge()}
          onChange={() => void toggleNote(t)} />
          <span>{t.text || t.rawText}<small>{t.vaultName} · {t.relativePath} · 第 {t.lineNumber} 行</small></span>
        </label>
        <time data-late={!t.completed && !!t.dueDate && t.dueDate < today}>{t.dueDate === today ? "今天" : t.dueDate}</time>
        <button onClick={() => openNote(t)}>打开原文</button>
      </div>)}
      {notePage && notePage.pages > 1 && <div className="task-source">
        <button disabled={notePage.page === 0} onClick={() => setPage(notePage.page - 1)}>上一页</button>
        {notePage.page + 1} / {notePage.pages}
        <button disabled={notePage.page + 1 === notePage.pages} onClick={() => setPage(notePage.page + 1)}>下一页</button>
      </div>}
    </>}
  </section>;
}
