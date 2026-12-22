import { useEffect, useState } from "react";
import { FileText, StickyNote, X } from "lucide-react";
import { hasNativeBridge, launchTarget, revealTarget, saveLocalTask } from "../../lib/native";
import { readLaunchPlan, commitWorkspace } from "../../components/Workspaces/repository";
import type { Workspace } from "../../components/Workspaces/types";
import { addEntries, labelOf, observeShelf, readShelf, removeEntry, type Entry } from "./store";
import "./shelf.css";

interface Props {
  workspaces: Workspace[];
  openTasks: (workspaceId: string, query: string) => void;
  refreshTasks: () => void;
  startId: string;
}

export default function Shelf({ workspaces, openTasks, refreshTasks, startId }: Props) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [mode, setMode] = useState<Entry["type"]>("path");
  const [text, setText] = useState("");
  const [workspace, setWorkspace] = useState("");
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [task, setTask] = useState<{ title: string; workspace: string }>();
  const native = hasNativeBridge();
  const selected = workspaces.find(w => w.id === workspace);

  useEffect(() => {
    const refresh = () => {
      try { setEntries(readShelf()); }
      catch (e) { setError(String(e)); }
    };
    refresh();
    return observeShelf(refresh);
  }, []);

  useEffect(() => {
    if (startId) document.getElementById("shelf-" + startId)?.scrollIntoView({ block: "nearest" });
  }, [startId, entries]);

  async function run(action: () => Promise<string | void> | string | void) {
    if (busy) return;
    setBusy(true);
    setTask(undefined);
    setError("");
    setNotice("");
    setConfirm("");
    try { setNotice(await action() || ""); }
    catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }

  async function pick(folder: boolean) {
    const { invoke } = await import("@tauri-apps/api/core");
    const target = await invoke<string | null>("shelf_pick_path", { folder });
    if (target) addEntries("path", [target]);
  }

  async function toTask(entry: Entry) {
    const title = [...labelOf(entry)].slice(0, 240).join("");
    await saveLocalTask({
      id: crypto.randomUUID(), createdAt: Date.now(), title, details: entry.value === title ? null : entry.value,
      completed: false, dueDate: null, workspaceId: selected?.id ?? null, revision: 0
    });
    refreshTasks();
    setTask({ title, workspace: selected?.id ?? "" });
    return "已添加任务，原记录保留在暂存架";
  }

  async function toWorkspace(entry: Entry) {
    if (!selected || entry.type !== "path") return;
    const { invoke } = await import("@tauri-apps/api/core");
    const type = await invoke<"folder" | "file">("shelf_path_kind", { target: entry.value });
    const data = await readLaunchPlan(selected.id);
    const current = data.workspaces.find(w => w.id === selected.id && w.enabled);
    if (!current) throw new Error("工作区已停用或删除");
    const steps = data.steps.filter(s => s.workspaceId === current.id);
    if (steps.some(s => s.target === entry.value)) throw new Error("该路径已在此工作区中");
    const now = new Date().toISOString();
    current.updatedAt = now;
    data.steps.push({
      id: "step_" + crypto.randomUUID(), workspaceId: current.id, title: labelOf(entry),
      order: steps.reduce((n, s) => Math.max(n, s.order), 0) + 1, target: entry.value, type,
      enabled: true, createdAt: now, updatedAt: now
    });
    await commitWorkspace(data.revision, "update", current.id, current, data.steps);
    return "已添加到「" + current.name + "」的启动步骤";
  }

  const visible = entries.filter(e => e.value.toLowerCase().includes(query.trim().toLowerCase()));
  return <section className="shelf-view surface-panel" aria-label="暂存架">
    <form onSubmit={e => {
      e.preventDefault();
      void run(() => {
        const count = addEntries(mode, mode === "path" ? text.split(/\r?\n/) : [text]);
        setText("");
        setQuery("");
        return "已暂存 " + count + " 项";
      });
    }}>
      <div className="shelf-tools">
        <button type="button" aria-pressed={mode === "path"} onClick={() => setMode("path")}>文件路径</button>
        <button type="button" aria-pressed={mode === "note"} onClick={() => setMode("note")}>随记</button>
        {native && <>
          <button type="button" disabled={busy} onClick={() => void run(() => pick(false))}>选取文件</button>
          <button type="button" disabled={busy} onClick={() => void run(() => pick(true))}>选取文件夹</button>
        </>}
        <button className="primary-action compact-action" disabled={busy || !text.trim()}>添加到暂存架</button>
      </div>
      <textarea rows={3} aria-label={mode === "path" ? "粘贴路径" : "随记内容"} value={text}
        onChange={e => setText(e.target.value)} onKeyDown={e => {
          if (e.ctrlKey && e.key === "Enter") e.currentTarget.form?.requestSubmit();
        }}
        placeholder={mode === "path" ? "拖入文件、文件夹，或每行粘贴一个完整路径" : "输入或粘贴文字，Ctrl + Enter 保存"} />
    </form>
    <div className="shelf-tools">
      <span>{entries.length} / 100 · 移除记录不删除原文件</span>
      <input type="search" aria-label="搜索暂存架" placeholder="搜索路径或随记" value={query} onChange={e => setQuery(e.target.value)} />
      {!!workspaces.length && <select aria-label="选择目标工作区" value={selected?.id ?? ""}
        onChange={e => { setWorkspace(e.target.value); setConfirm(""); }}>
        <option value="">不关联工作区</option>
        {workspaces.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
      </select>}
    </div>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice} {task && <button onClick={() => openTasks(task.workspace, task.title)}>查看任务</button>}</p>}
    {!visible.length && <p>{query ? "没有匹配的记录" : "暂存架为空。内容仅保存在本机，不随桌面布局分享。"}</p>}
    {visible.map(entry => <article key={entry.id} id={"shelf-" + entry.id} data-selected={entry.id === startId}>
      {entry.type === "path" ? <FileText size={17}/> : <StickyNote size={17}/>}
      <div className="shelf-body">
        {entry.type === "path" && <strong>{labelOf(entry)}</strong>}
        <div>{entry.value}</div>
      </div>
      <div className="shelf-tools">
        {native && entry.type === "path" && <>
          <button disabled={busy} onClick={() => void run(() => launchTarget(entry.value).then(() => {}))}>打开</button>
          <button disabled={busy} onClick={() => void run(() => revealTarget(entry.value).then(() => {}))}>定位</button>
          {selected && (confirm === entry.id ? <>
            <button disabled={busy} onClick={() => void run(() => toWorkspace(entry))}>随「{selected.name}」启动</button>
            <button onClick={() => setConfirm("")}>取消</button>
          </> : <button disabled={busy} onClick={() => setConfirm(entry.id)}>加入工作区</button>)}
        </>}
        <button disabled={busy} onClick={() => void run(async () => { await navigator.clipboard.writeText(entry.value); return "已复制"; })}>复制</button>
        <button disabled={busy} onClick={() => void run(() => toTask(entry))}>转任务</button>
        <button disabled={busy} aria-label={"移除记录 " + labelOf(entry)}
          onClick={() => void run(() => removeEntry(entry.id))}><X size={15}/></button>
      </div>
    </article>)}
  </section>;
}
