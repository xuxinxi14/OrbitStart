import { useEffect, useMemo, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { Timer } from "lucide-react";
import { useDesktopSession } from "../../desktop/sessionPower";
import type { LocalTask } from "../../types";
import "./focus.css";

interface Session {
  taskId: string | null;
  title: string | null;
  phase: "idle" | "running" | "paused" | "finished";
  deadline: number | null;
  remaining: number;
  duration: number;
  revision: number;
  todayMinutes: number;
}

type Action = "start" | "stop" | "pause" | "resume";
const browserKey = "orbitstart.preview.focus";
const localDay = (time: number) => new Date(time).toDateString();

function browserFocus() {
  const stored = JSON.parse(localStorage.getItem(browserKey) ?? "null");
  const session: Session = stored?.session ?? {
    taskId: null, title: null, phase: "idle", deadline: null, remaining: 0,
    duration: 1500000, revision: 0, todayMinutes: 0
  };
  const now = Date.now();
  if (stored?.day !== localDay(now)) session.todayMinutes = 0;
  if (session.phase === "running" && session.deadline && session.deadline <= now) {
    session.phase = "finished";
    session.remaining = 0;
    if (localDay(session.deadline) === localDay(now)) session.todayMinutes += session.duration / 60000;
    session.revision++;
    storePreview(session);
  }
  return session;
}

function storePreview(session: Session) {
  localStorage.setItem(browserKey, JSON.stringify({ session, day: localDay(Date.now()) }));
}

function changePreview(action: Action, revision: number, minutes: number, task?: LocalTask) {
  const session = browserFocus();
  if (session.revision !== revision) throw new Error("专注状态已更新，请重试");
  if (action === "start") {
    session.duration = session.remaining = minutes * 60000;
    session.deadline = Date.now() + session.duration;
    session.taskId = task?.id ?? null;
    session.title = task?.title ?? null;
    session.phase = "running";
  } else if (action === "pause") {
    session.remaining = Math.max(0, (session.deadline ?? Date.now()) - Date.now());
    session.deadline = null;
    session.phase = "paused";
  } else if (action === "resume") {
    session.deadline = Date.now() + session.remaining;
    session.phase = "running";
  } else {
    session.phase = "idle";
    session.taskId = session.title = session.deadline = null;
    session.remaining = 0;
  }
  session.revision++;
  storePreview(session);
  return session;
}

function mmss(time: number) {
  const seconds = Math.max(0, Math.ceil(time / 1000));
  return [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, "0")).join(":");
}

interface Props {
  tasks?: LocalTask[] | null;
  preferredId?: string;
  clearTask?: () => void;
  workspaces?: {id:string; name:string}[];
  context?: string;
  openTasks?: () => void;
}

export function FocusPanel({ tasks, openTasks, preferredId, context, clearTask, workspaces }: Props) {
  const [session, setSession] = useState<Session>();
  const [choice, setChoice] = useState<{scope?:string;id:string}>();
  const taskId = choice && choice.scope===context ? choice.id : preferredId;
  const [minutes, setMinutes] = useState("25");
  const [now, setNow] = useState(Date.now);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const compact = !!openTasks;
  const { paused, generation } = useDesktopSession();
  const options = useMemo(() => tasks?.filter(task => !task.completed), [tasks]);
  const selected = useMemo(() => options?.find(task => task.id === taskId), [options, taskId]);
  const workspaceNames = useMemo(()=>new Map(workspaces?.map(ws=>[ws.id,ws.name])),[workspaces]);
  function taskName(t: LocalTask) {
    const owner = workspaces && t.workspaceId && (workspaceNames.get(t.workspaceId) ?? "工作区 " + t.workspaceId.slice(-4));
    return owner ? owner + " · " + t.title : t.title;
  }
  const activeTask = tasks?.find(t=>t.id===session?.taskId);
  const activeLabel = activeTask ? taskName(activeTask) : session?.title;

  useEffect(() => {
    if (paused) return;
    let disposed = false;
    let seq = 0;
    let dayTimer = 0;
    const refresh = async () => {
      const id = ++seq;
      if (disposed || document.hidden) return;
      try {
        const next = isTauri() ? await invoke<Session>("focus_state") : browserFocus();
        if (!disposed && id === seq) {
          setSession(current => current && current.revision > next.revision ? current : next);
          setNow(Date.now());
        }
      } catch (e) {
        if (!disposed && id === seq) setError(String(e));
      }
      if (disposed || id !== seq) return;
      const midnight = new Date();
      midnight.setHours(24, 0, 0, 0);
      clearTimeout(dayTimer);
      dayTimer = window.setTimeout(refresh, midnight.getTime() - Date.now() + 100);
    };
    const storage = (e: StorageEvent) => { if (e.key === browserKey) void refresh(); };
    const off = isTauri() ? listen("orbit://focus-changed", refresh, { target: getCurrentWebviewWindow().label })
      .catch(error => { console.error(error); return undefined; })
      .then(stop => { void refresh(); return stop; }) : undefined;
    if (!off) void refresh();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("storage", storage);
    return () => {
      disposed = true;
      clearTimeout(dayTimer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("storage", storage);
      void off?.then(stop => stop?.()).catch(console.error);
    };
  }, [retry, paused, generation]);

  useEffect(() => {
    if (paused || session?.phase !== "running" || !session.deadline) return;
    const end = session.deadline;
    let timer = 0;
    const update = () => {
      clearTimeout(timer);
      if (document.hidden) return;
      const time = Date.now();
      setNow(time);
      const delta = end - time;
      if (delta <= 0) {
        timer = window.setTimeout(() => setRetry(n => n + 1), isTauri() ? 1200 : 0);
      } else timer = window.setTimeout(update, (delta % 1000 || 1000) + 5);
    };
    update();
    document.addEventListener("visibilitychange", update);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", update); };
  }, [session?.phase, session?.deadline, retry, paused, generation]);

  const change = async (action: Action) => {
    if (busy || !session) return;
    setBusy(true);
    setError("");
    try {
      const amount = compact ? session.duration / 60000 : Number(minutes);
      const next = isTauri()
        ? await invoke<Session>("change_focus", { action, revision: session.revision, taskId: selected?.id ?? null, minutes: amount })
        : changePreview(action, session.revision, amount, selected);
      setNow(Date.now());
      setSession(current => current && current.revision > next.revision ? current : next);
    } catch (e) {
      setError(String(e));
      setRetry(n => n + 1);
    } finally { setBusy(false); }
  };

  const running = session?.phase === "running";
  const active = running || session?.phase === "paused";
  const finished = session?.phase === "finished";
  const label = running ? "专注中" : finished ? "专注结束" : active ? "已暂停" : "专注";
  return <section className={"focus-panel" + (compact ? " compact" : "")} aria-label="专注计时">
    {active && !compact && <progress className="session-progress" aria-label="本次专注进度" max={session!.duration}
      value={Math.min(session!.duration,Math.max(0,session!.duration-(running ? (session!.deadline ?? now)-now : session!.remaining)))}/>}
    <div className="focus-caption">
      {compact ? <button onClick={() => openTasks()}><Timer size={15}/>{label}</button> : <strong><Timer size={17}/>{label}</strong>}
      {active && <time>{mmss(running ? (session?.deadline ?? now) - now : session!.remaining)}</time>}
      {session && <small>今天 {session.todayMinutes} 分钟</small>}
    </div>
    {(active || finished) && activeLabel && <span className="focus-title" title={activeLabel}>{activeLabel}</span>}
    {!active && compact && selected && <button className="focus-selection"
      title={taskName(selected) + " · 点击切换到自由专注"} aria-label={"取消专注任务 " + taskName(selected)}
      onClick={clearTask}><span>{taskName(selected)}</span> ×</button>}
    {!active && !compact && <>
      <select value={selected?.id ?? ""} aria-label="专注任务" onChange={e => setChoice({scope:context,id:e.target.value})}>
        <option value="">自由专注</option>
        {options?.map(t => <option key={t.id} value={t.id}>{workspaces ? taskName(t) : t.title}</option>)}
      </select>
      <label><input type="number" aria-label="专注分钟数" value={minutes} min={1} max={180}
        onChange={e => setMinutes(e.target.value)} /> 分钟</label>
    </>}
    {active ? <>
      <button disabled={busy} onClick={() => void change(running ? "pause" : "resume")}>{running ? "暂停" : "继续"}</button>
      <button disabled={busy} title="提前结束不计入今日时长" onClick={() => void change("stop")}>提前结束</button>
    </> : <>
      <button disabled={!session || busy || (!compact && (!Number.isInteger(+minutes) || +minutes < 1 || +minutes > 180))}
        onClick={() => void change("start")}>{compact ? "开始 " + (session?.duration ?? 1500000) / 60000 + " 分钟" : "开始专注"}</button>
      {finished && <button disabled={busy} onClick={() => void change("stop")}>收起</button>}
    </>}
    {error && <button role="alert" onClick={() => { setError(""); setRetry(n => n + 1); }}>{error} · 重试</button>}
  </section>;
}
