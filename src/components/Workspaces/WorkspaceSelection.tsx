import { useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { X } from "lucide-react";
import { readWorkspaceData, readWorkspaces, saveBrowserWorkspaceData } from "./repository";
import type { OrbitItem } from "../../types";
import { STORAGE_KEY_STEPS, STORAGE_KEY_WORKSPACES, type WorkspaceStep } from "./types";
import "./workspace-selection.css";

interface Destination { id: string; name: string; enabled: boolean; duplicates: number }
interface Preview { revision: number; workspaces: Destination[]; browserState?: [string | null, string | null] }
interface Added { count: number; changed: string[] }
interface Props {
  ids: string[];
  catalog: ReadonlyMap<string, OrbitItem>;
  creating: boolean;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  close: () => void;
  saved: (added: Added, edit: boolean) => void;
}

async function preview(ids: string[]): Promise<Preview> {
  if (isTauri()) {
    const load = () => invoke<Preview>("workspace_selection_preview", { ids });
    const result = await load();
    if (result.revision) return result;
    await readWorkspaces(); // First-use migration.
    return load();
  }
  // Browser previews have no SQLite revision. Keep the two source values
  // only while this dialog is open, and refuse to write over newer data.
  const browserState: Preview["browserState"] = [
    localStorage.getItem(STORAGE_KEY_WORKSPACES), localStorage.getItem(STORAGE_KEY_STEPS)
  ];
  const { workspaces, steps, revision } = await readWorkspaceData();
  const selected = new Set(ids);
  const seen = new Map<string, Set<string>>();
  for (const s of steps) {
    if (!s.itemId || !selected.has(s.itemId)) continue;
    const set = seen.get(s.workspaceId) ?? new Set<string>();
    set.add(s.itemId);
    seen.set(s.workspaceId, set);
  }
  return { revision, browserState, workspaces: workspaces.map(({ id, name, enabled }) => ({
    id, name, enabled, duplicates: seen.get(id)?.size ?? 0
  })) };
}

async function append({ revision, browserState }: Preview, ids: string[], owners: string[], create: string | null, catalog: Props["catalog"]): Promise<Added> {
  ids = Array.from(new Set(ids));
  if (!ids.length || ids.some(id => !catalog.has(id))) throw new Error("资源已变化，请关闭并重新选择");
  const at = new Date().toISOString();
  if (isTauri()) return invoke("append_workspace_selection", { input: { revision, ids, owners, create, at } });
  const data = await readWorkspaceData();
  if (create) {
    const id = "ws_" + crypto.randomUUID();
    data.workspaces.push({ id, name: create, description: "由 " + ids.length + " 个资源创建", enabled: true,
      color: "#27d7c6", icon: "Briefcase", createdAt: at, updatedAt: at, launchCount: 0 });
    owners = [id];
  }
  const changed: string[] = [];
  let count = 0;
  for (const owner of owners) {
    const workspace = data.workspaces.find(w => w.id === owner);
    if (!workspace) throw new Error("工作区已变化，请刷新后重新选择");
    const existing = data.steps.filter(s => s.workspaceId === owner);
    const linked = new Set(existing.map(s => s.itemId));
    let order = existing.reduce((n, s) => Math.max(s.order, n), 0);
    const steps: WorkspaceStep[] = [];
    for (const id of ids) {
      if (linked.has(id)) continue;
      const item = catalog.get(id);
      if (!item) throw new Error("资源已变化，请重新选择");
      steps.push({ id: "step_" + crypto.randomUUID(), workspaceId: owner, order: ++order, type: "item",
        itemId: id, title: item.title, target: item.target, enabled: true, arguments: "", workingDirectory: "",
        failurePolicy: "continue", delayMs: 0, createdAt: at, updatedAt: at });
    }
    if (steps.length) {
      data.steps = data.steps.concat(steps);
      workspace.updatedAt = at;
      count += steps.length;
      changed.push(owner);
    }
  }
  if (!browserState || browserState[0] !== localStorage.getItem(STORAGE_KEY_WORKSPACES) ||
      browserState[1] !== localStorage.getItem(STORAGE_KEY_STEPS)) {
    throw new Error("工作区已变化，请刷新后重新选择");
  }
  if (count) saveBrowserWorkspaceData(data);
  return { changed, count };
}

export default function WorkspaceSelection({ ids, catalog, creating, busy, setBusy, saved, close }: Props) {
  const [fresh, setFresh] = useState(creating);
  const [name, setName] = useState("");
  const [query, setQuery] = useState("");
  const [targets, setTargets] = useState(new Set<string>());
  const [edit, setEdit] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [data, setData] = useState<Preview>();
  useEffect(() => {
    let disposed = false;
    setData(undefined);
    setTargets(new Set());
    setError("");
    void preview(ids).then(result => {
      if (!disposed) setData(result);
    }).catch(e => { if (!disposed) setError(String(e)); });
    return () => { disposed = true; };
  }, [ids, retry]);

  const list = data?.workspaces ?? [];
  const shown = list.filter(w => w.name.toLowerCase().includes(query.trim().toLowerCase()));
  const selected = fresh ? [] : list.filter(w => targets.has(w.id));
  const count = fresh ? ids.length : selected.reduce((total, w) => total + ids.length - w.duplicates, 0);
  const destinationCount = fresh ? 1 : selected.length;
  const sensitive = ids.some(id => ["script", "action_chain"].includes(catalog.get(id)?.kind ?? ""));
  const canSave = !!data && count > 0 && (!fresh || !!name.trim()) && !busy && !error;
  async function save() {
    if (!canSave || !data) return;
    setBusy(true);
    try {
      const added = await append(data, ids, selected.map(w => w.id), fresh ? name.trim() : null, catalog);
      saved(added, edit && destinationCount === 1);
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }
  return <section className="palette-backdrop centered-backdrop" role="dialog" aria-modal="true"
    aria-labelledby="workspace-selection-title" onClick={e => { if (!busy && e.target === e.currentTarget) close(); }}>
    <div className="modal-panel dialog-panel workspace-selection">
      <div className="modal-head">
        <h2 id="workspace-selection-title">将 {ids.length} 个资源加入工作区</h2>
        <button type="button" className="icon-action" aria-label="关闭" disabled={busy} onClick={close}><X size={18}/></button>
      </div>
      <div className="dialog-body">
        <div className="workspace-selection-mode">
          <button aria-pressed={!fresh} disabled={busy} onClick={() => setFresh(false)}>已有工作区</button>
          <button aria-pressed={fresh} disabled={busy} onClick={() => setFresh(true)}>新建工作区</button>
        </div>
        {fresh ? <input autoFocus aria-label="新工作区名称" placeholder="工作区名称" value={name} maxLength={120}
          disabled={busy} onChange={e => setName(e.target.value)}
          onKeyDown={event => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing || event.repeat) return;
            event.preventDefault();
            if (canSave) void save();
          }}/> : <>
          <input aria-label="搜索工作区" placeholder="搜索工作区" value={query} onChange={e => setQuery(e.target.value)}/>
          <div className="workspace-selection-list">
            {data && !shown.length && <p>{list.length ? "没有匹配的工作区" : "还没有工作区，可切换到新建工作区。"}</p>}
            {shown.map(w => <label key={w.id}>
              <input type="checkbox" disabled={busy || w.duplicates === ids.length} checked={targets.has(w.id)}
                onChange={e => {
                  const next = new Set(targets);
                  if (e.target.checked) next.add(w.id);
                  else next.delete(w.id);
                  setTargets(next);
                }}/>
              <span>{w.name}{!w.enabled && " · 已停用"}</span>
              <small>新增 {ids.length - w.duplicates}{w.duplicates > 0 && " · 已有 " + w.duplicates}</small>
            </label>)}
          </div>
        </>}
        {!data && !error && <p role="status">正在检查已有步骤…</p>}
        {error && <p role="alert">{error} <button disabled={busy} onClick={() => setRetry(n => n + 1)}>重新读取</button></p>}
        <p>{fresh ? "按选择顺序保存。创建后先查看任务，准备好再启动。" : "按选择顺序追加到末尾，跳过已经关联的资源。已有步骤和启用状态保持不变。"}</p>
        {sensitive && <p className="dialog-warning">包含脚本或动作链。保存后不会立即启动，今后启动工作区时会执行。</p>}
        {destinationCount === 1 && <label><input type="checkbox" checked={edit} disabled={busy}
          onChange={e => setEdit(e.target.checked)}/> 保存后调整启动顺序和高级设置</label>}
      </div>
      <div className="modal-actions">
        <span aria-live="polite">{destinationCount} 个工作区 · 新增 {count} 步</span>
        <button className="secondary-action" disabled={busy} onClick={close}>取消</button>
        <button className="primary-action" disabled={!canSave} onClick={() => void save()}>{busy ? "保存中…" : fresh ? "创建并添加" : "确认添加"}</button>
      </div>
    </div>
  </section>;
}
