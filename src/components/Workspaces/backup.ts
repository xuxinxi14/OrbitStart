import { readWorkspaceData, readWorkspaces, saveBrowserWorkspaceData, type WorkspaceData } from "./repository";
import type { WorkspaceStep } from "./types";

function check(valid: unknown): asserts valid {
  if (!valid) throw new Error("工作区格式有误，请检查标识、步骤类型和依赖关系");
}

function record(value: unknown) {
  check(value && typeof value === "object" && !Array.isArray(value));
  return value as Record<string, unknown>;
}

function str(value: unknown) {
  check(typeof value === "string" && !value.includes("\0"));
  return value;
}
const optional = (value: unknown) => value == null ? undefined : str(value);
function flag(value: unknown, fallback = false) {
  check(value == null || typeof value === "boolean");
  return value ?? fallback;
}
function numeric(value: unknown, minimum = -2147483648) {
  check(typeof value === "number" && Number.isSafeInteger(value) && value >= minimum && value <= 2147483647);
  return value;
}
function choice<T extends string>(value: unknown, allowed: T[]): T {
  check(allowed.includes(value as T));
  return value as T;
}
function identifier(value: unknown) {
  const id = str(value);
  check(/^[a-zA-Z0-9_.-]{1,160}$/.test(id));
  return id;
}

function parseStep(raw: unknown): WorkspaceStep {
  const s = record(raw);
  const wait = s.waitCondition == null ? null : record(s.waitCondition);
  const script = s.scriptConfig == null ? null : record(s.scriptConfig);
  const layout = s.windowLayout == null ? null : record(s.windowLayout);
  const deps = s.dependsOn ?? [];
  check(Array.isArray(deps));
  const type = choice(s.type, ["item", "app", "file", "folder", "website", "wait", "script", "action_chain"]);
  return {
    id: identifier(s.id), workspaceId: identifier(s.workspaceId), order: numeric(s.order, 0),
    type: type === "action_chain" ? "item" : type,
    title: str(s.title), target: str(s.target), itemId: optional(s.itemId),
    enabled: flag(s.enabled), color: optional(s.color), arguments: optional(s.arguments),
    workingDirectory: optional(s.workingDirectory), delayMs: numeric(s.delayMs ?? 0, 0),
    failurePolicy: choice<"continue" | "stop">(s.failurePolicy ?? "continue", ["continue", "stop"]),
    dependsOn: deps.map(identifier), createdAt: str(s.createdAt), updatedAt: str(s.updatedAt),
    waitCondition: wait ? {
      type: choice(wait.type, ["time", "process", "process_start", "process_stop", "port", "path", "url"]),
      value: str(wait.value), timeoutMs: numeric(wait.timeoutMs ?? 30000, 0)
    } : undefined,
    scriptConfig: script ? {
      type: choice(script.type, ["bat", "ps1"]), content: str(script.content ?? ""),
      useFile: flag(script.useFile), filePath: optional(script.filePath)
    } : undefined,
    windowLayout: layout ? {
      x: numeric(layout.x), y: numeric(layout.y), width: numeric(layout.width), height: numeric(layout.height),
      processName: str(layout.processName), windowTitle: optional(layout.windowTitle),
      executablePath: optional(layout.executablePath), isMaximized: flag(layout.isMaximized),
      alwaysOnTop: flag(layout.alwaysOnTop), capturedAt: str(layout.capturedAt)
    } : undefined
  };
}

function definitions(value: unknown): WorkspaceData {
  const data = record(value);
  check(Array.isArray(data.workspaces) && Array.isArray(data.steps));
  const owners = new Set<string>();
  const workspaces = data.workspaces.map(raw => {
    const w = record(raw);
    const id = identifier(w.id);
    check(!owners.has(id) && str(w.name).trim());
    owners.add(id);
    return {
      id, name: str(w.name), description: optional(w.description), icon: optional(w.icon), color: optional(w.color),
      enabled: false, launchCount: 0, createdAt: str(w.createdAt), updatedAt: str(w.updatedAt),
      preventDuplicate: flag(w.preventDuplicate, true)
    };
  });
  const steps = data.steps.map(parseStep);
  const byId = new Map(steps.map(s => [s.id, s]));
  check(byId.size === steps.length);
  const children = new Map<string, string[]>();
  const degree = new Map<string, number>();
  const ready: string[] = [];
  for (const s of steps) {
    check(owners.has(s.workspaceId));
    const deps = s.dependsOn ?? [];
    degree.set(s.id, deps.length);
    if (!deps.length) ready.push(s.id);
    for (const dep of deps) {
      check(byId.get(dep)?.workspaceId === s.workspaceId);
      if (!children.has(dep)) children.set(dep, []);
      children.get(dep)!.push(s.id);
    }
  }
  for (const id of ready) {
    for (const child of children.get(id) ?? []) {
      const remaining = degree.get(child)! - 1;
      degree.set(child, remaining);
      if (remaining === 0) ready.push(child);
    }
  }
  check(ready.length === steps.length);
  return { workspaces, steps };
}

export const backupWorkspaces = async () => definitions(await readWorkspaceData());

const scriptPath = /\.(?:ps1|bat|cmd|vbs|js|ts|ahk|sh|py|wsf|hta)\s*$/i;

export async function inspectBackup(json: string) {
  const catalog = record(JSON.parse(json.trim()));
  if (!Array.isArray(catalog.items)) throw new Error("缺少资源列表，请选择 OrbitStart 数据备份");
  if (typeof catalog.version === "number" && catalog.version > 6) throw new Error("备份来自更新的版本，请先升级 OrbitStart");
  const data = catalog.workspaceData == null ? undefined : definitions(catalog.workspaceData);
  const existing = new Set(data ? (await readWorkspaces()).map(w => w.id) : []);
  const duplicates = data?.workspaces.filter(w => existing.has(w.id)).length ?? 0;
  let scripts = 0;
  if (data) {
    const sensitive = new Set<string>();
    const targets = new Set<string>();
    for (const item of catalog.items) {
      if (typeof item?.target !== "string" || typeof item.id !== "string") throw new Error("备份中的资源格式有误");
      if (item.kind === "script" || item.kind === "action_chain" || scriptPath.test(item.target)) {
        targets.add(item.target);
      }
    }
    for (const item of catalog.items) if (targets.has(item.target)) sensitive.add(item.id);
    for (const step of data.steps) {
      if (step.type === "script" || step.scriptConfig || scriptPath.test(step.target) ||
          targets.has(step.target) || (step.itemId && sensitive.has(step.itemId))) {
        scripts++;
        step.enabled = false;
      }
    }
  }
  return {
    data, catalog, duplicates, scripts, items: catalog.items.length,
    tasks: Array.isArray(catalog.localTasks) ? catalog.localTasks.length : 0
  };
}

export async function restoreWorkspaces(data: WorkspaceData, itemIds: Record<string, string> = {}) {
  const current = await readWorkspaceData();
  const existing = new Set(current.workspaces.map(w => w.id));
  const added = data.workspaces.filter(w => !existing.has(w.id));
  const steps = data.steps.filter(s => !existing.has(s.workspaceId));
  const taken = new Set(current.steps.map(s => s.id));
  const ids = new Map<string, string>();
  for (const step of steps) {
    const next = taken.has(step.id) ? "step_" + crypto.randomUUID() : step.id;
    ids.set(step.id, next);
    taken.add(next);
  }
  let missing = 0;
  for (const step of steps) {
    const mapped = step.itemId && Object.prototype.hasOwnProperty.call(itemIds, step.itemId) ? itemIds[step.itemId] : undefined;
    const unresolved = !!step.itemId && !mapped;
    if (unresolved) missing++;
    current.steps.push({
      ...step, id: ids.get(step.id)!, dependsOn: step.dependsOn?.map(id => ids.get(id)!),
      itemId: mapped, enabled: step.enabled && !unresolved && step.type !== "script" && !step.scriptConfig
    });
  }
  if (added.length) saveBrowserWorkspaceData({ ...current, workspaces: current.workspaces.concat(added) });
  return { workspacesImported: added.length, workspacesSkipped: data.workspaces.length - added.length, missing };
}
