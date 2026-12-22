import { STORAGE_KEY_STEPS, STORAGE_KEY_WORKSPACES, type Workspace, type WorkspaceStep } from "./types";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export interface WorkspaceData {
  workspaces: Workspace[];
  steps: WorkspaceStep[];
}

const changed = "orbit:workspace-definitions-changed";
export type WorkspaceCounts = { id: string; total: number; enabled: number; issues: number };
type Snapshot = WorkspaceData & { revision: number; counts?: WorkspaceCounts[] };

function readList<T>(key: string): T[] {
  const data = JSON.parse(localStorage.getItem(key) ?? "[]");
  if (!Array.isArray(data)) throw new Error("本机工作区数据异常，已停止写入");
  return data;
}

function legacy(summary: boolean): Snapshot {
  return { revision: 0, workspaces: readList<Workspace>(STORAGE_KEY_WORKSPACES),
    steps: summary ? [] : readList<WorkspaceStep>(STORAGE_KEY_STEPS) };
}

// A zero revision means no WebView has imported the previous store yet. Leave
// both legacy keys intact, even after success. Never silently fall back after
// a native failure, or the two copies could start diverging.
let migrating: Promise<void> | undefined;
async function read(id: string | null, summary: boolean, overview = false): Promise<Snapshot> {
  if (!isTauri()) return legacy(summary);
  const load = () => invoke<Snapshot>("read_workspace_store", { id, summary, overview });
  const current = await load();
  if (current.revision > 0) return current;
  migrating ??= invoke<void>("initialize_workspace_store", { data: legacy(false) })
    .finally(() => { migrating = undefined; });
  await migrating;
  const initialized = await load();
  if (!initialized.revision) throw new Error("工作区尚未迁移完成，请重试");
  return initialized;
}

export const readWorkspaces = async () => (await read(null, true)).workspaces;
export const readWorkspaceData = () => read(null, false);
export async function readWorkspaceOverview() {
  const data = await read(null, true, true);
  const counts = new Map((data.counts ?? []).map(value => [value.id, value]));
  if (!isTauri()) {
    for (const step of readList<WorkspaceStep>(STORAGE_KEY_STEPS)) {
      const entry = counts.get(step.workspaceId) ?? { id: step.workspaceId, total: 0, enabled: 0, issues: 0 };
      entry.total++;
      if (step.enabled) entry.enabled++;
      counts.set(entry.id, entry);
    }
  }
  return { workspaces: data.workspaces, revision: data.revision, counts };
}
export async function readLaunchPlan(id: string) {
  const data = await read(id, false);
  if (isTauri()) return data;
  return { revision: data.revision, workspaces: data.workspaces.filter(w => w.id === id),
    steps: data.steps.filter(s => s.workspaceId === id) };
}

export async function recordWorkspaceLaunch(id: string) {
  const at = new Date().toISOString();
  if (isTauri()) return invoke<void>("record_workspace_launch", { id, at });
  const snapshot = await readWorkspaceData();
  const ws = snapshot.workspaces.find(w => w.id === id);
  if (!ws) return;
  ws.launchCount = (ws.launchCount || 0) + 1;
  ws.lastLaunchedAt = at;
  saveBrowserWorkspaceData(snapshot);
}

export async function commitWorkspace(revision: number, action: "create" | "update" | "delete",
    id: string, workspace: Workspace | null, steps: WorkspaceStep[]) {
  if (isTauri()) {
    if (!revision) throw new Error("未读取工作区版本，已停止保存");
    return invoke<void>("commit_workspace", { action, id, data: { workspaces: workspace ? [workspace] : [], steps, revision } });
  }
  const current = legacy(false);
  const previous = current.workspaces.find(w => w.id === id);
  if (action === "create" ? !!previous : !previous) throw new Error("工作区已存在或已移除，请刷新后重试");
  if (!workspace) current.workspaces = current.workspaces.filter(w => w.id !== id);
  else if (action === "create") current.workspaces.push(workspace);
  else current.workspaces = current.workspaces.map(w => w.id === id ? {
    ...workspace, launchCount: w.launchCount, lastLaunchedAt: w.lastLaunchedAt
  } : w);
  current.steps = current.steps.filter(s => s.workspaceId !== id).concat(steps);
  saveBrowserWorkspaceData(current);
}

export function saveBrowserWorkspaceData({ workspaces, steps }: Snapshot) {
  if (isTauri()) throw new Error("请通过本机工作区存储写入");
  const next = JSON.stringify(workspaces);
  const previousSteps = localStorage.getItem(STORAGE_KEY_STEPS);
  localStorage.setItem(STORAGE_KEY_STEPS, JSON.stringify(steps));
  try {
    localStorage.setItem(STORAGE_KEY_WORKSPACES, next);
  } catch (error) {
    if (previousSteps === null) localStorage.removeItem(STORAGE_KEY_STEPS);
    else localStorage.setItem(STORAGE_KEY_STEPS, previousSteps);
    throw error;
  }
  window.dispatchEvent(new Event(changed));
}

export function observeWorkspaces(refresh: (definitions: boolean) => void) {
  if (isTauri()) {
    let stopped = false;
    const off = listen<boolean>("orbit://workspaces-changed", event => {
      if (!stopped) refresh(event.payload);
    }).catch(console.error);
    void off.then(() => { if (!stopped) refresh(true); });
    return () => {
      stopped = true;
      void off.then(stop => stop?.());
    };
  }
  const changedHere = () => refresh(true);
  const onStorage = (event: StorageEvent) => {
    if (!event.key || event.key === STORAGE_KEY_STEPS || event.key === STORAGE_KEY_WORKSPACES) refresh(true);
  };
  window.addEventListener(changed, changedHere);
  window.addEventListener("storage", onStorage);
  refresh(true);
  return () => {
    window.removeEventListener(changed, changedHere);
    window.removeEventListener("storage", onStorage);
  };
}
