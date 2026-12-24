import { phase0Snapshot } from "../data/catalog";
import { applyCatalogEdit, browserGroups, type CatalogChanges, type CatalogEdit, type RemovalImpact } from "../features/catalog/batch";
import { STORAGE_KEY_STEPS, type WorkspaceStep } from "../components/Workspaces/types";
import type {
  ExportResult,
  ImportResult,
  LocalTask,
  TaskTemplate,
  AppSettings,
  MotionMode,
  ObsidianNoteIndex,
  ObsidianScanResult,
  ObsidianSearchResult,
  ObsidianTask,
  ObsidianVaultConfig,
  OrbitItem,
  OrbitItemInput,
  PluginStateUpdate,
  ResourcePathStatusReport,
  Phase0Snapshot,
  PluginRuntimeSource,
  Trip,
  TripInput,
  TripSearchResult,
  TripUpdateInput
} from "../types";

export type WindowAppearance = Pick<Phase0Snapshot, "settings" | "themes">;

const storageKey = "orbitstart.browser.items";
const snapshotKey = "orbitstart.browser.snapshot";
const tripsKey = "orbitstart.browser.trips";
const obsidianVaultsKey = "orbitstart.browser.obsidian.vaults";
const obsidianNotesKey = "orbitstart.browser.obsidian.notes";
const obsidianTasksKey = "orbitstart.browser.obsidian.tasks";

type TauriInternals = {
  invoke?: unknown;
};

export class NativeCommandError extends Error {
  readonly command: string;
  readonly cause?: unknown;

  constructor(command: string, cause?: unknown) {
    super(`Native command "${command}" failed${cause === undefined ? "" : `: ${describeError(cause)}`}`);
    this.name = "NativeCommandError";
    this.command = command;
    this.cause = cause;
  }
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  try {
    return JSON.stringify(error);
  } catch {
    try {
      return String(error);
    } catch {
      return "Unknown native error";
    }
  }
}

export function hasNativeBridge(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const internals = (window as Window & { __TAURI_INTERNALS__?: TauriInternals }).__TAURI_INTERNALS__;
    return typeof internals?.invoke === "function";
  } catch {
    return false;
  }
}

async function logNativeCommandFailure(command: string, cause: unknown): Promise<void> {
  if (command === "log_frontend_error" || !hasNativeBridge()) return;

  try {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke<void>("log_frontend_error", {
      message: `Native command "${command}" failed: ${describeError(cause)}`
    });
  } catch {
    // Logging must not mask the original command failure or recursively log itself.
  }
}

async function invokeNative<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (!hasNativeBridge()) {
    throw new NativeCommandError(command, new Error("Tauri native bridge is unavailable"));
  }

  try {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<T>(command, args);
  } catch (cause) {
    const error = cause instanceof NativeCommandError ? cause : new NativeCommandError(command, cause);
    await logNativeCommandFailure(command, error.cause);
    throw error;
  }
}

function readBrowserItems(): OrbitItem[] {
  const raw = window.localStorage.getItem(storageKey);
  if (!raw) return phase0Snapshot.items;
  try {
    return JSON.parse(raw) as OrbitItem[];
  } catch {
    return phase0Snapshot.items;
  }
}

function writeBrowserItems(items: OrbitItem[]) {
  window.localStorage.setItem(storageKey, JSON.stringify(items));
}

function readBrowserSnapshot(): Phase0Snapshot {
  const raw = window.localStorage.getItem(snapshotKey);
  if (!raw) {
    return {
      ...phase0Snapshot,
      items: readBrowserItems()
    };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<Phase0Snapshot>;
    return {
      ...phase0Snapshot,
      ...parsed,
      themes: [...phase0Snapshot.themes, ...(parsed.themes ?? []).filter(t => !phase0Snapshot.themes.some(b => b.id === t.id))],
      settings: {
        ...phase0Snapshot.settings,
        ...(parsed.settings ?? {})
      },
      items: readBrowserItems()
    };
  } catch {
    return {
      ...phase0Snapshot,
      items: readBrowserItems()
    };
  }
}

function writeBrowserSnapshot(snapshot: Phase0Snapshot) {
  window.localStorage.setItem(snapshotKey, JSON.stringify(snapshot));
  writeBrowserItems(snapshot.items);
}

function readBrowserTrips(): Trip[] {
  const raw = window.localStorage.getItem(tripsKey);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as Trip[];
  } catch {
    return [];
  }
}

function writeBrowserTrips(trips: Trip[]) {
  window.localStorage.setItem(tripsKey, JSON.stringify(trips));
}

function readBrowserObsidianVaults(): ObsidianVaultConfig[] {
  const raw = window.localStorage.getItem(obsidianVaultsKey);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as ObsidianVaultConfig[];
  } catch {
    return [];
  }
}

function writeBrowserObsidianVaults(vaults: ObsidianVaultConfig[]) {
  window.localStorage.setItem(obsidianVaultsKey, JSON.stringify(vaults));
}

function readBrowserObsidianNotes(): ObsidianNoteIndex[] {
  const raw = window.localStorage.getItem(obsidianNotesKey);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as ObsidianNoteIndex[];
  } catch {
    return [];
  }
}

function writeBrowserObsidianNotes(notes: ObsidianNoteIndex[]) {
  window.localStorage.setItem(obsidianNotesKey, JSON.stringify(notes));
}

function readBrowserObsidianTasks(): ObsidianTask[] {
  const raw = window.localStorage.getItem(obsidianTasksKey);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as ObsidianTask[];
  } catch {
    return [];
  }
}

function writeBrowserObsidianTasks(tasks: ObsidianTask[]) {
  window.localStorage.setItem(obsidianTasksKey, JSON.stringify(tasks));
}

function sortTrips(trips: Trip[]) {
  return trips.slice().sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);
}

function sortObsidianTasks(tasks: ObsidianTask[]) {
  const priorityRank: Record<string, number> = { high: 0, medium: 1, low: 2 };
  return tasks.slice().sort((a, b) => {
    const dueA = a.dueDate ?? "9999-99-99";
    const dueB = b.dueDate ?? "9999-99-99";
    if (dueA !== dueB) return dueA.localeCompare(dueB);
    const rankA = priorityRank[a.priority ?? ""] ?? 3;
    const rankB = priorityRank[b.priority ?? ""] ?? 3;
    if (rankA !== rankB) return rankA - rankB;
    return String(b.modifiedAt).localeCompare(String(a.modifiedAt));
  });
}

function sortObsidianNotes(notes: ObsidianNoteIndex[]) {
  return notes.slice().sort((a, b) => {
    if (Number(a.favorite) !== Number(b.favorite)) return Number(b.favorite) - Number(a.favorite);
    const modified = String(b.modifiedAt).localeCompare(String(a.modifiedAt));
    if (modified !== 0) return modified;
    return a.title.localeCompare(b.title, "zh-Hans-CN");
  });
}

function normalizeTripInput(input: TripInput | (TripUpdateInput & { itemId?: string })) {
  const category = input.category;
  return {
    ...input,
    title: input.title.trim().slice(0, 50),
    content: input.content.slice(0, 4000),
    status: category === "status" ? (input.status ?? "todo") : null,
    tags: Array.from(new Set(input.tags.map((tag) => tag.trim()).filter(Boolean))).slice(0, 12),
    pinned: Boolean(input.pinned)
  };
}

function createBrowserItem(input: OrbitItemInput): OrbitItem {
  return {
    ...input,
    id: `${input.kind}-${Date.now()}`,
    launchCount: 0
  };
}

export async function loadSnapshot(scope?: "main" | "aux"): Promise<Phase0Snapshot> {
  try {
    return await invokeNative<Phase0Snapshot>("catalog_snapshot", scope ? { scope } : undefined);
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const snapshot = readBrowserSnapshot();
    if (!scope) return snapshot;
    return scope === "aux" ? { ...snapshot, items: [], itemCount: snapshot.items.length, logs: [] } :
      { ...snapshot, logs: [] };
  }
}

export async function loadCatalogLogs(): Promise<Phase0Snapshot["logs"]> {
  return hasNativeBridge() ? invokeNative("catalog_logs") : readBrowserSnapshot().logs;
}

export async function loadCatalogCount(): Promise<number> {
  return hasNativeBridge() ? invokeNative("catalog_count") : readBrowserSnapshot().items.length;
}

export async function loadWindowAppearance(): Promise<WindowAppearance> {
  try {
    return await invokeNative<WindowAppearance>("window_appearance");
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const snapshot = readBrowserSnapshot();
    return {
      settings: snapshot.settings,
      themes: snapshot.themes
    };
  }
}

export async function createItem(input: OrbitItemInput): Promise<OrbitItem> {
  try {
    return await invokeNative<OrbitItem>("create_item", { input });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const items = readBrowserItems();
    const item = createBrowserItem(input);
    writeBrowserItems([item, ...items]);
    return item;
  }
}

function fileNameFromPath(path: string) {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

function extensionFromPath(path: string) {
  const name = fileNameFromPath(path);
  const index = name.lastIndexOf(".");
  return index >= 0 ? name.slice(index + 1).toLowerCase() : "";
}

function fallbackInputFromPath(path: string): OrbitItemInput {
  const name = fileNameFromPath(path);
  const title = name.replace(/\.[^.]+$/, "") || name;
  const extension = extensionFromPath(path);
  const scriptExtensions = new Set(["ps1", "bat", "cmd", "sh", "py", "js", "ts", "vbs", "ahk"]);
  const appExtensions = new Set(["exe", "lnk", "appref-ms", "msi"]);
  if (scriptExtensions.has(extension)) {
    return {
      ...makeDroppedInputBase(title, path),
      kind: "script",
      group: "scripts",
      icon: "TerminalSquare",
      accent: "#41e0a8",
      tags: ["drag-drop", "script", extension].filter(Boolean)
    };
  }
  if (appExtensions.has(extension)) {
    return {
      ...makeDroppedInputBase(title, path),
      kind: "app",
      group: "apps",
      icon: "AppWindow",
      accent: "#5cc8ff",
      tags: ["drag-drop", "app", extension].filter(Boolean)
    };
  }
  return {
    ...makeDroppedInputBase(title, path),
    kind: "file",
    group: "work",
    icon: "FileText",
    accent: "#f6b95b",
    tags: ["drag-drop", "file", extension].filter(Boolean)
  };
}

function makeDroppedInputBase(title: string, path: string): OrbitItemInput {
  return {
    title,
    subtitle: path,
    kind: "file",
    group: "work",
    target: path,
    aliases: [title, path],
    tags: ["drag-drop"],
    icon: "FileText",
    accent: "#f6b95b",
    favorite: false
  };
}

export async function createItemsFromPaths(paths: string[], group?: string): Promise<OrbitItem[]> {
  try {
    return await invokeNative<OrbitItem[]>("create_items_from_paths", { paths, group: group ?? null });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const current = readBrowserItems();
    const created = paths.map((path) => {
      const input = fallbackInputFromPath(path);
      return createBrowserItem(group ? { ...input, group } : input);
    });
    writeBrowserItems([...created, ...current]);
    return created;
  }
}

export async function pickResourceInput(mode: "file" | "folder"): Promise<OrbitItemInput | null> {
  return await invokeNative<OrbitItemInput | null>("pick_resource_input", { mode });
}

export async function pickIconImage(): Promise<string | null> {
  return await invokeNative<string | null>("pick_icon_image");
}

export async function createGroup(title: string): Promise<Phase0Snapshot["groups"]> {
  try {
    return await invokeNative<Phase0Snapshot["groups"]>("create_group", { title });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const snapshot = readBrowserSnapshot();
    const id = `group-${Date.now()}`;
    const nextGroups = [
      ...snapshot.groups,
      {
        id,
        title,
        icon: "Bookmark",
        description: `自定义标签：${title}`,
        custom: true
      }
    ];
    writeBrowserSnapshot({ ...snapshot, groups: nextGroups });
    return nextGroups;
  }
}

export async function createCustomGroup(
  id: string,
  title: string,
  icon: string,
  description: string
): Promise<Phase0Snapshot["groups"]> {
  try {
    return await invokeNative<Phase0Snapshot["groups"]>("create_custom_group", {
      id,
      title,
      icon,
      description
    });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const snapshot = readBrowserSnapshot();
    const nextGroups = [
      ...snapshot.groups.filter((g) => g.id !== id),
      {
        id,
        title,
        icon,
        description,
        custom: true
      }
    ];
    writeBrowserSnapshot({ ...snapshot, groups: nextGroups });
    return nextGroups;
  }
}

export async function deleteGroup(id: string): Promise<Phase0Snapshot["groups"]> {
  try {
    return await invokeNative<Phase0Snapshot["groups"]>("delete_group", { id });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const snapshot = readBrowserSnapshot();
    const nextGroups = snapshot.groups.filter((group) => group.id !== id);
    const fallbackGroupForKind = (kind: string) => {
      if (kind === "app") return "apps";
      if (kind === "website") return "web";
      if (kind === "script") return "scripts";
      return "work";
    };
    const nextItems = snapshot.items.map((item) => {
      const currentGroups = item.group.split(",").map((group) => group.trim()).filter(Boolean);
      if (!currentGroups.includes(id)) return item;
      const nextItemGroups = currentGroups.filter((group) => group !== id);
      return {
        ...item,
        group: nextItemGroups.length ? Array.from(new Set(nextItemGroups)).join(",") : fallbackGroupForKind(item.kind)
      };
    });
    writeBrowserSnapshot({ ...snapshot, groups: nextGroups, items: nextItems });
    return nextGroups;
  }
}

export async function renameGroup(id: string, newTitle: string): Promise<Phase0Snapshot["groups"]> {
  const cleanTitle = newTitle.trim();
  try {
    return await invokeNative<Phase0Snapshot["groups"]>("rename_group", { id, newTitle: cleanTitle });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const snapshot = readBrowserSnapshot();
    const nextGroups = snapshot.groups.map((group) =>
      group.id === id
        ? { ...group, title: cleanTitle, description: `自定义标签：${cleanTitle}` }
        : group
    );
    writeBrowserSnapshot({ ...snapshot, groups: nextGroups });
    return nextGroups;
  }
}

export async function updateItem(item: OrbitItem): Promise<OrbitItem> {
  try {
    return await invokeNative<OrbitItem>("update_item", { item });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const items = readBrowserItems().map((candidate) => (candidate.id === item.id ? item : candidate));
    writeBrowserItems(items);
    return item;
  }
}

export async function deleteItem(id: string): Promise<void> {
  try {
    await invokeNative<void>("delete_item", { id });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    writeBrowserItems(readBrowserItems().filter((item) => item.id !== id));
    writeBrowserTrips(readBrowserTrips().filter((trip) => trip.itemId !== id));
  }
}

const browserItemHotkeys = "orbitstart.browser.item_hotkeys";
function browserImpact(selected: Set<string>): RemovalImpact {
  const keys = JSON.parse(localStorage.getItem(browserItemHotkeys) ?? "{}");
  const steps: WorkspaceStep[] = JSON.parse(localStorage.getItem(STORAGE_KEY_STEPS) ?? "[]");
  const linked = steps.filter(s => s.itemId && selected.has(s.itemId));
  return {
    trips: readBrowserTrips().filter(t => selected.has(t.itemId)).length,
    shortcuts: Array.from(selected).filter(id => !!keys[id]).length,
    workspaces: new Set(linked.map(s => s.workspaceId)).size,
    steps: linked.length, initialized: true,
    workspaceRevision: JSON.stringify(linked.map(s => [s.workspaceId, s.id, s.itemId, s.updatedAt]))
  };
}

export async function catalogRemovalImpact(ids: string[]): Promise<RemovalImpact> {
  if (hasNativeBridge()) return invokeNative("catalog_removal_impact", { ids });
  return browserImpact(new Set(ids));
}

export async function editCatalogSelection(ids: string[], edit: CatalogEdit): Promise<CatalogChanges> {
  if (hasNativeBridge()) return invokeNative("edit_catalog_selection", { ids, edit });
  const selected = new Set(ids);
  const items = readBrowserItems();
  if (!ids.length || selected.size !== ids.length || items.filter(item => selected.has(item.id)).length !== ids.length) {
    throw new Error("选中资源已变化或重复，请刷新后重新选择");
  }
  const groups = browserGroups(items, selected, edit);
  const changes = { groups, count: 0 };
  const next = applyCatalogEdit(items, selected, edit, changes);
  changes.count = edit.type === "delete" ? ids.length : next.reduce((n, item, i) => n + Number(item !== items[i]), 0);
  if (edit.type !== "delete") {
    if (changes.count) writeBrowserItems(next);
    return changes;
  }
  if (JSON.stringify(browserImpact(selected)) !== JSON.stringify(edit.impact)) throw new Error("关联数据已变化，请重新确认删除范围");
  const previous = [tripsKey, browserItemHotkeys].map(key => [key, localStorage.getItem(key)] as const);
  try {
    const keys = JSON.parse(localStorage.getItem(browserItemHotkeys) ?? "{}");
    for (const id of ids) delete keys[id];
    if (edit.impact.trips) writeBrowserTrips(readBrowserTrips().filter(t => !selected.has(t.itemId)));
    if (edit.impact.shortcuts) localStorage.setItem(browserItemHotkeys, JSON.stringify(keys));
    writeBrowserItems(next);
  } catch (error) {
    for (const [key, raw] of previous) {
      if (raw == null) localStorage.removeItem(key);
      else localStorage.setItem(key, raw);
    }
    throw error;
  }
  return changes;
}

export async function listTrips(itemId: string): Promise<Trip[]> {
  try {
    return await invokeNative<Trip[]>("list_trips", { itemId });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    return sortTrips(readBrowserTrips().filter((trip) => trip.itemId === itemId));
  }
}

export async function createTrip(input: TripInput): Promise<Trip> {
  const normalized = normalizeTripInput(input);
  try {
    return await invokeNative<Trip>("create_trip", normalized);
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const now = Math.floor(Date.now() / 1000);
    const trip: Trip = {
      id: `trip-${input.itemId}-${Date.now()}`,
      itemId: input.itemId,
      title: normalized.title,
      content: normalized.content,
      category: normalized.category,
      status: normalized.status,
      tags: normalized.tags,
      pinned: normalized.pinned,
      createdAt: now,
      updatedAt: now,
      lastViewedAt: null
    };
    writeBrowserTrips([trip, ...readBrowserTrips()]);
    return trip;
  }
}

export async function updateTrip(id: string, updates: TripUpdateInput): Promise<Trip> {
  const normalized = normalizeTripInput(updates);
  try {
    return await invokeNative<Trip>("update_trip", { id, ...normalized });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const trips = readBrowserTrips();
    const next = trips.map((trip) => (
      trip.id === id
        ? {
            ...trip,
            ...normalized,
            updatedAt: Math.floor(Date.now() / 1000)
          }
        : trip
    ));
    writeBrowserTrips(next);
    const updated = next.find((trip) => trip.id === id);
    if (!updated) throw new Error(`Trip not found: ${id}`);
    return updated;
  }
}

export async function markTripViewed(id: string): Promise<void> {
  try {
    await invokeNative<void>("mark_trip_viewed", { id });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const now = Math.floor(Date.now() / 1000);
    writeBrowserTrips(readBrowserTrips().map((trip) => (trip.id === id ? { ...trip, lastViewedAt: now } : trip)));
  }
}

export async function deleteTrip(id: string): Promise<void> {
  try {
    await invokeNative<void>("delete_trip", { id });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    writeBrowserTrips(readBrowserTrips().filter((trip) => trip.id !== id));
  }
}

export async function searchTrips(query: string): Promise<TripSearchResult[]> {
  try {
    return await invokeNative<TripSearchResult[]>("search_trips", { query });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const q = query.trim().toLowerCase();
    const items = readBrowserItems();
    const itemById = new Map(items.map((item) => [item.id, item]));
    return sortTrips(readBrowserTrips())
      .filter((trip) => {
        if (!q) return true;
        return `${trip.title} ${trip.content} ${trip.category} ${trip.status ?? ""} ${trip.tags.join(" ")}`.toLowerCase().includes(q);
      })
      .slice(0, 20)
      .map((trip) => {
        const item = itemById.get(trip.itemId);
        return {
          trip,
          itemId: trip.itemId,
          itemTitle: item?.title ?? "Unknown resource",
          itemIcon: item?.icon ?? "Lightbulb",
          itemKind: item?.kind ?? "file"
        };
      });
  }
}

export async function tripCountForItems(itemIds: string[]): Promise<Record<string, number>> {
  try {
    return await invokeNative<Record<string, number>>("trip_count_for_items", { itemIds });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const counts: Record<string, number> = {};
    for (const itemId of itemIds) counts[itemId] = 0;
    for (const trip of readBrowserTrips()) {
      if (itemIds.includes(trip.itemId)) counts[trip.itemId] = (counts[trip.itemId] ?? 0) + 1;
    }
    return counts;
  }
}

export async function pickObsidianVaultPath(): Promise<string | null> {
  try {
    return await invokeNative<string | null>("pick_obsidian_vault_path");
  } catch (error) {
    if (hasNativeBridge()) throw error;
    return null;
  }
}

export async function listObsidianVaults(): Promise<ObsidianVaultConfig[]> {
  try {
    return await invokeNative<ObsidianVaultConfig[]>("list_obsidian_vaults");
  } catch (error) {
    if (hasNativeBridge()) throw error;
    return readBrowserObsidianVaults();
  }
}

export async function addObsidianVault(path: string, name?: string): Promise<ObsidianVaultConfig> {
  try {
    return await invokeNative<ObsidianVaultConfig>("add_obsidian_vault", { path, name });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const now = `${Math.floor(Date.now() / 1000)}`;
    const cleanPath = path.trim();
    const vault: ObsidianVaultConfig = {
      id: `obsvault-${Date.now()}`,
      name: name?.trim() || cleanPath.split(/[\\/]/).filter(Boolean).pop() || "Obsidian Vault",
      path: cleanPath,
      enabled: true,
      lastIndexedAt: null,
      fileCount: 0,
      taskCount: 0,
      openInObsidian: true,
      createdAt: now
    };
    const vaults = readBrowserObsidianVaults().filter((candidate) => candidate.path !== cleanPath);
    writeBrowserObsidianVaults([vault, ...vaults]);
    return vault;
  }
}

export async function removeObsidianVault(id: string): Promise<void> {
  try {
    await invokeNative<void>("remove_obsidian_vault", { id });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    writeBrowserObsidianVaults(readBrowserObsidianVaults().filter((vault) => vault.id !== id));
    writeBrowserObsidianNotes(readBrowserObsidianNotes().filter((note) => note.vaultId !== id));
    writeBrowserObsidianTasks(readBrowserObsidianTasks().filter((task) => task.vaultId !== id));
  }
}

export async function scanObsidianVault(vaultId: string): Promise<ObsidianScanResult> {
  try {
    return await invokeNative<ObsidianScanResult>("scan_obsidian_vault", { vaultId });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const vaults = readBrowserObsidianVaults();
    const vault = vaults.find((candidate) => candidate.id === vaultId);
    if (!vault) throw new Error(`Obsidian vault not found: ${vaultId}`);
    const tasks = readBrowserObsidianTasks().filter((task) => task.vaultId === vaultId);
    const scannedVault = {
      ...vault,
      lastIndexedAt: `${Math.floor(Date.now() / 1000)}`,
      fileCount: vault.fileCount,
      taskCount: tasks.length
    };
    writeBrowserObsidianVaults(vaults.map((candidate) => (candidate.id === vaultId ? scannedVault : candidate)));
    return { vault: scannedVault, noteCount: scannedVault.fileCount, taskCount: tasks.length };
  }
}

export async function listObsidianTasks(options: { includeCompleted?: boolean; query?: string } = {}): Promise<ObsidianTask[]> {
  try {
    return await invokeNative<ObsidianTask[]>("list_obsidian_tasks", {
      includeCompleted: options.includeCompleted ?? false,
      query: options.query ?? ""
    });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const q = (options.query ?? "").trim().toLowerCase();
    return sortObsidianTasks(
      readBrowserObsidianTasks()
        .filter((task) => options.includeCompleted || !task.completed)
        .filter((task) => {
          if (!q) return true;
          return `${task.text} ${task.noteTitle} ${task.relativePath} ${task.vaultName} ${task.tags.join(" ")}`.toLowerCase().includes(q);
        })
    );
  }
}

export type TaskFilter = "open" | "done" | "today" | "late" | "all";
export interface NoteTaskPage {
  counts: Record<TaskFilter, number>;
  tasks: ObsidianTask[];
  page: number;
  pages: number;
}

export async function noteTaskPage(request: {
  filter: TaskFilter; today: string; query: string; page?: number; vaultId?: string;
}): Promise<NoteTaskPage> {
  if (hasNativeBridge()) return invokeNative("obsidian_task_page", { request });
  const tasks = (await listObsidianTasks({ includeCompleted: true, query: request.query }))
    .filter(t => !request.vaultId || t.vaultId === request.vaultId);
  const counts = { all: tasks.length, open: 0, done: 0, today: 0, late: 0 };
  const selected = tasks.filter(t => {
    const today = !t.completed && t.dueDate === request.today;
    const late = !t.completed && !!t.dueDate && t.dueDate < request.today;
    if (today) counts.today++;
    if (late) counts.late++;
    counts[t.completed ? "done" : "open"]++;
    return request.filter === "all" || request.filter === (t.completed ? "done" : "open")
      || (request.filter === "today" && today) || (request.filter === "late" && late);
  });
  const pages = Math.ceil(selected.length / 40);
  const page = Math.min(request.page ?? 0, Math.max(0, pages - 1));
  return { counts, tasks: request.page == null ? [] : selected.slice(page * 40, (page + 1) * 40), page, pages };
}

export async function listObsidianNotes(options: { vaultId?: string; query?: string } = {}): Promise<ObsidianNoteIndex[]> {
  try {
    return await invokeNative<ObsidianNoteIndex[]>("list_obsidian_notes", {
      vaultId: options.vaultId ?? null,
      query: options.query ?? ""
    });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const q = (options.query ?? "").trim().toLowerCase();
    const vaultId = options.vaultId && options.vaultId !== "all" ? options.vaultId : "";
    return sortObsidianNotes(
      readBrowserObsidianNotes()
        .filter((note) => !vaultId || note.vaultId === vaultId)
        .filter((note) => {
          if (!q) return true;
          return `${note.title} ${note.relativePath} ${note.vaultName} ${note.tags.join(" ")}`.toLowerCase().includes(q);
        })
    );
  }
}

export async function toggleObsidianNoteFavorite(id: string, favorite: boolean): Promise<void> {
  try {
    await invokeNative<void>("toggle_obsidian_note_favorite", { id, favorite });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    writeBrowserObsidianNotes(
      readBrowserObsidianNotes().map((note) => (note.id === id ? { ...note, favorite } : note))
    );
  }
}

export async function listObsidianNoteTasks(noteId: string): Promise<ObsidianTask[]> {
  try {
    return await invokeNative<ObsidianTask[]>("list_obsidian_note_tasks", { noteId });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    return readBrowserObsidianTasks()
      .filter((task) => task.noteId === noteId)
      .sort((a, b) => a.lineNumber - b.lineNumber);
  }
}

export async function openObsidianTodoWindow(noteId: string): Promise<void> {
  try {
    await invokeNative<void>("open_obsidian_todo_window", { noteId });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    window.open(`?panel=todo&noteId=${encodeURIComponent(noteId)}`, "orbitstart-todo-panel", "width=520,height=720,resizable=yes");
  }
}

export async function setTodoWindowAlwaysOnTop(enabled: boolean): Promise<void> {
  try {
    await invokeNative<void>("set_todo_window_always_on_top", { enabled });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    void enabled;
  }
}

export async function toggleObsidianTaskCompletion(task: ObsidianTask): Promise<ObsidianTask> {
  return await invokeNative<ObsidianTask>("toggle_obsidian_task_completion", {
    taskId: task.id, expected: task.completed, rawText: task.rawText, modifiedAt: task.modifiedAt
  });
}

export async function searchObsidian(query: string): Promise<ObsidianSearchResult[]> {
  try {
    return await invokeNative<ObsidianSearchResult[]>("search_obsidian", { query });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    return (await listObsidianTasks({ query })).slice(0, 25).map((task) => ({
      kind: "task",
      id: task.id,
      title: task.text,
      subtitle: `${task.vaultName} · ${task.relativePath}`,
      icon: "NotebookText",
      vaultId: task.vaultId,
      vaultName: task.vaultName,
      relativePath: task.relativePath,
      lineNumber: task.lineNumber,
      task
    }));
  }
}

export async function openObsidianNote(vaultId: string, relativePath: string, lineNumber?: number | null): Promise<string> {
  try {
    return await invokeNative<string>("open_obsidian_note", { vaultId, relativePath, lineNumber });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    return `本地预览模式：已模拟打开 Obsidian 笔记 ${relativePath}${lineNumber ? `:${lineNumber}` : ""}`;
  }
}

export async function launchItem(id: string, target: string): Promise<string> {
  try {
    return await invokeNative<string>("launch_item", { id });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    return `本地预览模式：已模拟启动 ${target}`;
  }
}

export async function launchTarget(target: string): Promise<string> {
  try {
    return await invokeNative<string>("launch_target", { target });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    return `本地预览模式：已模拟启动 ${target}`;
  }
}

export async function revealTarget(target: string): Promise<string> {
  try {
    return await invokeNative<string>("reveal_target", { target });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    return `本地预览模式：已模拟打开所在位置 ${target}`;
  }
}

export async function getItemPathStatus(id: string): Promise<ResourcePathStatusReport> {
  try {
    return await invokeNative<ResourcePathStatusReport>("get_item_path_status", { id });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const item = readBrowserItems().find((candidate) => candidate.id === id);
    return {
      pathMode: item?.pathMode ?? "absolute",
      target: item?.target ?? "",
      basePath: item?.basePath,
      status: "invalid",
      message: "本地预览模式无法检查磁盘路径"
    };
  }
}

export async function scanShortcuts(): Promise<OrbitItem[]> {
  try {
    return await invokeNative<OrbitItem[]>("scan_shortcuts");
  } catch (error) {
    if (hasNativeBridge()) throw error;
    return readBrowserItems();
  }
}

export async function scanBrowserBookmarks(): Promise<OrbitItem[]> {
  try {
    return await invokeNative<OrbitItem[]>("scan_browser_bookmarks");
  } catch (error) {
    if (hasNativeBridge()) throw error;
    return readBrowserItems();
  }
}

export async function setPluginEnabled(id: string, enabled: boolean): Promise<PluginStateUpdate> {
  try {
    return await invokeNative<PluginStateUpdate>("set_plugin_enabled", { id, enabled });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const snapshot = readBrowserSnapshot();
    const plugins = snapshot.plugins.map((plugin) => (plugin.id === id ? { ...plugin, enabled } : plugin));
    const next = {
      ...snapshot,
      plugins
    };
    writeBrowserSnapshot(next);
    const commands = snapshot.commands.filter((command) => plugins.some((plugin) => plugin.id === command.pluginId && plugin.enabled));
    return { settings: next.settings, plugins, commands };
  }
}

export async function readPluginRuntime(id: string): Promise<PluginRuntimeSource | null> {
  try {
    return await invokeNative<PluginRuntimeSource | null>("read_plugin_runtime", { id });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    return null;
  }
}

export async function recordPluginRuntimeEvent(pluginId: string, level: "info" | "warn" | "error", message: string): Promise<void> {
  try {
    await invokeNative<void>("record_plugin_runtime_event", { pluginId, level, message });
  } catch {
    const logger = level === "error" ? console.error : level === "warn" ? console.warn : console.info;
    logger(`[${pluginId}] ${message}`);
  }
}

export async function setActiveTheme(themeId: string): Promise<AppSettings> {
  try {
    return await invokeNative<AppSettings>("set_active_theme", { themeId });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const snapshot = readBrowserSnapshot();
    const next = {
      ...snapshot,
      settings: { ...snapshot.settings, activeThemeId: themeId }
    };
    writeBrowserSnapshot(next);
    return next.settings;
  }
}

export async function setDensity(density: string): Promise<AppSettings> {
  try {
    return await invokeNative<AppSettings>("set_density", { density });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const snapshot = readBrowserSnapshot();
    const next = {
      ...snapshot,
      settings: { ...snapshot.settings, density }
    };
    writeBrowserSnapshot(next);
    return next.settings;
  }
}

export async function setMotionMode(motionMode: MotionMode): Promise<AppSettings> {
  try {
    return await invokeNative<AppSettings>("set_motion_mode", { motionMode });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const snapshot = readBrowserSnapshot();
    const next = {
      ...snapshot,
      settings: { ...snapshot.settings, motionMode }
    };
    writeBrowserSnapshot(next);
    return next.settings;
  }
}

export async function setCloseBehavior(closeBehavior: "tray" | "exit"): Promise<AppSettings> {
  try {
    return await invokeNative<AppSettings>("set_close_behavior", { behavior: closeBehavior });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const snapshot = readBrowserSnapshot();
    const next = {
      ...snapshot,
      settings: { ...snapshot.settings, closeBehavior }
    };
    writeBrowserSnapshot(next);
    return next.settings;
  }
}

export async function setSafeMode(enabled: boolean): Promise<PluginStateUpdate> {
  try {
    return await invokeNative<PluginStateUpdate>("set_safe_mode", { enabled });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const snapshot = readBrowserSnapshot();
    const next = {
      ...snapshot,
      settings: { ...snapshot.settings, safeMode: enabled }
    };
    writeBrowserSnapshot(next);
    const plugins = enabled
      ? snapshot.plugins.map((plugin) => plugin.builtin ? plugin : { ...plugin, enabled: false })
      : snapshot.plugins;
    const commands = snapshot.commands.filter((command) => plugins.some((plugin) => plugin.id === command.pluginId && plugin.enabled));
    return { settings: next.settings, plugins, commands };
  }
}

export async function setAutoPinnedMode(enabled: boolean): Promise<AppSettings> {
  try {
    return await invokeNative<AppSettings>("set_auto_pinned_mode", { enabled });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const snapshot = readBrowserSnapshot();
    const next = {
      ...snapshot,
      settings: { ...snapshot.settings, autoPinnedMode: enabled }
    };
    writeBrowserSnapshot(next);
    return next.settings;
  }
}

export async function setDisplayMode(mode: "simple" | "detailed"): Promise<AppSettings> {
  try {
    return await invokeNative<AppSettings>("set_display_mode", { mode });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const snapshot = readBrowserSnapshot();
    const next = {
      ...snapshot,
      settings: { ...snapshot.settings, displayMode: mode }
    };
    writeBrowserSnapshot(next);
    return next.settings;
  }
}

export async function setResourceMode(mode: "hierarchical" | "single"): Promise<AppSettings> {
  try {
    return await invokeNative<AppSettings>("set_resource_mode", { mode });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const snapshot = readBrowserSnapshot();
    const next = {
      ...snapshot,
      settings: { ...snapshot.settings, resourceMode: mode }
    };
    writeBrowserSnapshot(next);
    return next.settings;
  }
}

export async function setHotkeyBehavior(behavior: "command_bar" | "open_only"): Promise<AppSettings> {
  try {
    return await invokeNative<AppSettings>("set_hotkey_behavior", { behavior });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const snapshot = readBrowserSnapshot();
    const next = {
      ...snapshot,
      settings: { ...snapshot.settings, hotkeyBehavior: behavior }
    };
    writeBrowserSnapshot(next);
    return next.settings;
  }
}

const localTasksKey = "orbitstart.browser.local-tasks";
const localTaskTrashKey = "orbitstart.browser.local-tasks-trash";
const localTaskTemplatesKey = "orbitstart.browser.local-task-templates";
const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

function browserTaskTrash(): LocalTask[] {
  try {
    const raw = JSON.parse(localStorage.getItem(localTaskTrashKey) ?? "[]");
    if (!Array.isArray(raw)) return [];
    const cutoff = Date.now() - TRASH_RETENTION_MS;
    const kept = raw.filter((t: LocalTask) => t && (!t.deletedAt || t.deletedAt >= cutoff));
    if (kept.length !== raw.length) {
      localStorage.setItem(localTaskTrashKey, JSON.stringify(kept));
    }
    return kept;
  } catch {
    return [];
  }
}

function browserTaskTemplates(): TaskTemplate[] {
  try {
    const raw = JSON.parse(localStorage.getItem(localTaskTemplatesKey) ?? "[]");
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function parseTasks(value: unknown): LocalTask[] {
  if (!Array.isArray(value)) throw new Error("任务数据格式不正确");
  return value.map((task: LocalTask) => {
    if (!task || typeof task.id !== "string" || !task.id.trim() || task.id.length > 128 ||
        typeof task.title !== "string" || !task.title.trim() || [...task.title.trim()].length > 240 ||
        (task.remindAt != null && (!Number.isSafeInteger(task.remindAt) || task.remindAt <= 0 || task.remindAt > 253402300799999)) ||
        (task.details != null && (typeof task.details !== "string" || [...task.details].length > 8192)) ||
        typeof task.completed !== "boolean" || !Number.isSafeInteger(task.createdAt) || task.createdAt < 0 ||
        !Number.isSafeInteger(task.revision) || task.revision < 1 ||
        (task.workspaceId !== null && (typeof task.workspaceId !== "string" || !task.workspaceId.trim() || task.workspaceId.length > 512)) ||
        (task.dueDate !== null && (typeof task.dueDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(task.dueDate) ||
          task.dueDate < "0001-01-01" || new Date(task.dueDate).toISOString().slice(0, 10) !== task.dueDate))) {
      throw new Error("任务字段无效");
    }
    return { ...task, title: task.title.trim(), remindAt: task.completed ? null : task.remindAt };
  });
}

function browserTasks(): LocalTask[] {
  return parseTasks(JSON.parse(localStorage.getItem(localTasksKey) ?? "[]"));
}

export async function listLocalTasks(): Promise<LocalTask[]> {
  return hasNativeBridge() ? invokeNative<LocalTask[]>("list_local_tasks") : browserTasks();
}

export async function saveLocalTask(task: LocalTask): Promise<LocalTask> {
  if (hasNativeBridge()) return invokeNative<LocalTask>("save_local_task", { task });
  const tasks = browserTasks();
  const existing = tasks.find(t => t.id === task.id);
  if ((existing?.revision ?? 0) !== task.revision) throw new Error("任务已更改或删除，请刷新后重试");
  const [saved] = parseTasks([{ ...task, revision: task.revision + 1 }]);
  localStorage.setItem(localTasksKey, JSON.stringify([saved, ...tasks.filter(t => t.id !== saved.id)]));
  return saved;
}

export async function deleteLocalTask({ id, revision }: LocalTask): Promise<void> {
  if (hasNativeBridge()) return invokeNative<void>("delete_local_task", { id, revision });
  const tasks = browserTasks();
  if (!tasks.some(t => t.id === id && t.revision === revision)) throw new Error("任务已更改或删除，请刷新后重试");
  localStorage.setItem(localTasksKey, JSON.stringify(tasks.filter(t => t.id !== id)));
}

export async function softDeleteLocalTask({ id, revision }: Pick<LocalTask, "id" | "revision">): Promise<void> {
  if (hasNativeBridge()) return invokeNative<void>("soft_delete_local_task", { id, revision });
  const tasks = browserTasks();
  const target = tasks.find(t => t.id === id && t.revision === revision);
  if (!target) throw new Error("任务已更改或删除，请刷新后重试");
  localStorage.setItem(localTasksKey, JSON.stringify(tasks.filter(t => t.id !== id)));
  const trash = browserTaskTrash();
  localStorage.setItem(
    localTaskTrashKey,
    JSON.stringify([{ ...target, deletedAt: Date.now(), timerStartedAt: null, remindAt: null, revision: revision + 1 }, ...trash])
  );
}

export async function listTrashedLocalTasks(): Promise<LocalTask[]> {
  return hasNativeBridge() ? invokeNative<LocalTask[]>("list_trashed_local_tasks") : browserTaskTrash();
}

export async function restoreTrashedLocalTask(id: string): Promise<LocalTask> {
  if (hasNativeBridge()) return invokeNative<LocalTask>("restore_trashed_local_task", { id });
  const trash = browserTaskTrash();
  const target = trash.find(t => t.id === id);
  if (!target) throw new Error("回收站中未找到该任务");
  const restored: LocalTask = { ...target, deletedAt: null, timerStartedAt: null, revision: target.revision + 1 };
  localStorage.setItem(localTaskTrashKey, JSON.stringify(trash.filter(t => t.id !== id)));
  localStorage.setItem(localTasksKey, JSON.stringify([restored, ...browserTasks()]));
  return restored;
}

export async function purgeTrashedLocalTask(id: string): Promise<void> {
  if (hasNativeBridge()) return invokeNative<void>("purge_trashed_local_task", { id });
  const trash = browserTaskTrash();
  localStorage.setItem(localTaskTrashKey, JSON.stringify(trash.filter(t => t.id !== id)));
}

export async function emptyLocalTaskTrash(): Promise<number> {
  if (hasNativeBridge()) return invokeNative<number>("empty_local_task_trash");
  const count = browserTaskTrash().length;
  localStorage.setItem(localTaskTrashKey, JSON.stringify([]));
  return count;
}

export async function reorderLocalTasks(orderedIds: string[]): Promise<void> {
  if (hasNativeBridge()) return invokeNative<void>("reorder_local_tasks", { orderedIds });
  const orderMap = new Map(orderedIds.map((id, idx) => [id, idx]));
  const next = browserTasks().map(t => (orderMap.has(t.id) ? { ...t, sortOrder: orderMap.get(t.id) } : t));
  localStorage.setItem(localTasksKey, JSON.stringify(next));
}

export async function listTaskTemplates(): Promise<TaskTemplate[]> {
  return hasNativeBridge() ? invokeNative<TaskTemplate[]>("list_task_templates") : browserTaskTemplates();
}

export async function saveTaskTemplate(template: TaskTemplate): Promise<TaskTemplate> {
  if (hasNativeBridge()) return invokeNative<TaskTemplate>("save_task_template", { template });
  const list = browserTaskTemplates();
  const exists = list.some(t => t.id === template.id);
  const next = exists ? list.map(t => (t.id === template.id ? template : t)) : [template, ...list];
  localStorage.setItem(localTaskTemplatesKey, JSON.stringify(next));
  return template;
}

export async function deleteTaskTemplate(id: string): Promise<void> {
  if (hasNativeBridge()) return invokeNative<void>("delete_task_template", { id });
  const list = browserTaskTemplates();
  localStorage.setItem(localTaskTemplatesKey, JSON.stringify(list.filter(t => t.id !== id)));
}

export async function exportCatalogJson(includeWorkspaces = false): Promise<ExportResult> {
  const workspaceData = includeWorkspaces ? await (await import("../components/Workspaces/backup")).backupWorkspaces() : undefined;
  try {
    return await invokeNative<ExportResult>("export_catalog_json", { workspaceData });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const exportedAt = `${Date.now()}`;
    const snapshot = readBrowserSnapshot();
    const json = JSON.stringify({ version: 6, workspaceData, exportedAt, items: snapshot.items, localTasks: browserTasks(), plugins: snapshot.plugins, activeThemeId: snapshot.settings.activeThemeId }, null, 2);
    return { path: "local-preview", json };
  }
}

export async function importCatalogJson(json: string): Promise<ImportResult> {
  const backup = await import("../components/Workspaces/backup");
  const { data, catalog } = await backup.inspectBackup(json);
  const restore = async () => {
    if (data && hasNativeBridge()) {
      // The desktop transaction remaps references after inserting resources.
      // Only send the validated, disabled definitions produced by the preview.
      return importResourceCatalog(JSON.stringify({ ...catalog, workspaceData: data }));
    }
    const result = await importResourceCatalog(json);
    if (!data) return result;
    try {
      const restored = await backup.restoreWorkspaces(data, result.itemIdMap);
      return { ...result, ...restored, itemIdMap: undefined };
    } catch (error) {
      throw new Error(`资源和任务已导入，工作区保存失败。释放本地空间后可重新导入。${String(error)}`);
    }
  };
  if (!data || !navigator.locks) return restore();
  return navigator.locks.request("orbitstart:workspaces:active-launch", { ifAvailable: true }, lock => {
    if (!lock) throw new Error("正在启动或恢复工作区，请稍后再导入");
    return restore();
  });
}

async function importResourceCatalog(json: string): Promise<ImportResult> {
  if (hasNativeBridge()) return invokeNative<ImportResult>("import_catalog_json", { json });
  const parsed = JSON.parse(json.trim()) as { items: OrbitItem[]; localTasks?: LocalTask[] };
  const current = [...readBrowserSnapshot().items];
  const ids = new Set(current.map(item => item.id));
  const targets = new Map(current.map((item, index) => [item.target, index]));
  const imported = new Map<string, string>();
  const itemIdMap: Record<string, string> = Object.create(null);
  let inserted = 0;
  for (const item of parsed.items) {
    if (!item || typeof item.target !== "string" || typeof item.id !== "string") throw new Error("资源格式有误");
    const duplicate = imported.get(item.target);
    if (duplicate) {
      itemIdMap[item.id] = duplicate;
      continue;
    }
    const index = targets.get(item.target);
    const id = index === undefined ? (ids.has(item.id) || !item.id ? crypto.randomUUID() : item.id) : current[index].id;
    if (index === undefined) inserted++;
    ids.add(id);
    current[index ?? current.length] = { ...item, id };
    imported.set(item.target, id);
    itemIdMap[item.id] = id;
  }
  const merged = new Map(browserTasks().map(t => [t.id, t]));
  const previous = merged.size;
  for (const task of parseTasks(parsed.localTasks ?? [])) {
    if (!merged.has(task.id)) merged.set(task.id, { ...task, remindAt: null });
  }
  const priorTasks = localStorage.getItem(localTasksKey);
  if (merged.size > previous) localStorage.setItem(localTasksKey, JSON.stringify([...merged.values()]));
  try {
    writeBrowserItems(current);
  } catch (error) {
    if (priorTasks === null) localStorage.removeItem(localTasksKey);
    else localStorage.setItem(localTasksKey, priorTasks);
    throw error;
  }
  return {
    imported: imported.size, inserted, updated: imported.size - inserted, skipped: parsed.items.length - imported.size,
    tripsImported: 0, tasksImported: merged.size - previous, itemIds: [...imported.values()], itemIdMap
  };
}

export async function createPluginTemplate(name: string): Promise<string> {
  try {
    return await invokeNative<string>("create_plugin_template", { name });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    return `local-preview/plugins/${name}`;
  }
}

export async function openDataDirectory(): Promise<string> {
  try {
    return await invokeNative<string>("open_data_directory");
  } catch (error) {
    if (hasNativeBridge()) throw error;
    return "local-preview";
  }
}

export async function resetSoftware(): Promise<void> {
  try {
    await invokeNative<void>("reset_software");
  } catch (error) {
    if (hasNativeBridge()) throw error;
    window.localStorage.clear();
  }
}

export async function openAuxWindow(panel: "settings" | "plugins" | "themes" | "about"): Promise<void> {
  try {
    await invokeNative<void>("open_aux_window", { panel });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    window.location.hash = panel === "settings" ? "settings" : `settings-${panel}`;
  }
}

export async function getAutostartEnabled(): Promise<boolean> {
  try {
    return await invokeNative<boolean>("get_autostart_enabled");
  } catch (error) {
    if (hasNativeBridge()) throw error;
    return false;
  }
}

export async function setAutostartEnabled(enabled: boolean): Promise<void> {
  try {
    await invokeNative<void>("set_autostart_enabled", { enabled });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    // 浏览器预览静默失败
  }
}

export async function updateGlobalHotkey(oldHotkey: string, newHotkey: string): Promise<void> {
  try {
    await invokeNative<void>("update_global_hotkey", { newHotkey });
  } catch (e) {
    if (hasNativeBridge()) throw e;
    console.warn("Failed to update global hotkey natively, fallback to browser state update", e);
    const snapshot = readBrowserSnapshot();
    const next = {
      ...snapshot,
      settings: { ...snapshot.settings, globalHotkey: newHotkey }
    };
    writeBrowserSnapshot(next);
  }
}

export async function updateGlobalMinimizeHotkey(oldHotkey: string, newHotkey: string): Promise<void> {
  try {
    await invokeNative<void>("update_global_minimize_hotkey", { newHotkey });
  } catch (e) {
    if (hasNativeBridge()) throw e;
    console.warn("Failed to update global minimize hotkey natively, fallback to browser state update", e);
    const snapshot = readBrowserSnapshot();
    const next = {
      ...snapshot,
      settings: { ...snapshot.settings, globalMinimizeHotkey: newHotkey }
    };
    writeBrowserSnapshot(next);
  }
}

export async function previewScanShortcuts(): Promise<OrbitItemInput[]> {
  try {
    return await invokeNative<OrbitItemInput[]>("preview_scan_shortcuts");
  } catch (error) {
    if (hasNativeBridge()) throw error;
    return [
      {
        title: "示例本地程序 (Uninstall)",
        subtitle: "C:\\Program Files\\Example\\uninstall.exe",
        kind: "app",
        group: "apps",
        target: "C:\\Program Files\\Example\\uninstall.exe",
        aliases: ["uninstall"],
        tags: ["shortcut", "scan"],
        icon: "AppWindow",
        accent: "#5cc8ff",
        favorite: false
      },
      {
        title: "谷歌浏览器",
        subtitle: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
        kind: "app",
        group: "apps",
        target: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
        aliases: ["chrome"],
        tags: ["shortcut", "scan"],
        icon: "AppWindow",
        accent: "#5cc8ff",
        favorite: false
      }
    ];
  }
}

export async function previewScanBrowserBookmarks(): Promise<OrbitItemInput[]> {
  try {
    return await invokeNative<OrbitItemInput[]>("preview_scan_browser_bookmarks");
  } catch (error) {
    if (hasNativeBridge()) throw error;
    return [
      {
        title: "Baidu",
        subtitle: "https://www.baidu.com",
        kind: "website",
        group: "web",
        target: "https://www.baidu.com",
        aliases: ["baidu"],
        tags: ["bookmark", "browser"],
        icon: "Globe",
        accent: "#37d6bf",
        favorite: false
      },
      {
        title: "GitHub",
        subtitle: "https://github.com",
        kind: "website",
        group: "web",
        target: "https://github.com",
        aliases: ["github"],
        tags: ["bookmark", "browser"],
        icon: "Globe",
        accent: "#37d6bf",
        favorite: false
      }
    ];
  }
}

export async function importScannedItems(items: OrbitItemInput[]): Promise<ImportResult> {
  try {
    return await invokeNative<ImportResult>("import_scanned_items", { items });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const current = readBrowserItems();
    const created = items.map((input) => {
      return {
        ...input,
        id: `${input.kind}-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
        launchCount: 0
      };
    });
    const nextItems = [...created, ...current];
    writeBrowserItems(nextItems);
    return {
      imported: created.length,
      inserted: created.length,
      updated: 0,
      skipped: 0,
      tripsImported: 0,
      itemIds: created.map((item) => item.id)
    };
  }
}

export async function hydrateShortcutIcons(itemIds: string[]): Promise<number> {
  if (itemIds.length === 0) return 0;
  try {
    return await invokeNative<number>("hydrate_shortcut_icons", { itemIds });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    console.warn("Failed to hydrate shortcut icons", error);
    return 0;
  }
}

export async function reorderItems(orderedIds: string[]): Promise<void> {
  try {
    await invokeNative<void>("reorder_items", { orderedIds });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const items = readBrowserItems();
    const orderMap = new Map(orderedIds.map((id, index) => [id, index]));
    const reordered = [...items].sort((a, b) => {
      const aIdx = orderMap.get(a.id) ?? Number.MAX_SAFE_INTEGER;
      const bIdx = orderMap.get(b.id) ?? Number.MAX_SAFE_INTEGER;
      return aIdx - bIdx;
    });
    writeBrowserItems(reordered);
  }
}

export async function reorderGroups(orderedIds: string[]): Promise<Phase0Snapshot["groups"]> {
  try {
    return await invokeNative<Phase0Snapshot["groups"]>("reorder_groups", { orderedIds });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const snapshot = readBrowserSnapshot();
    const orderMap = new Map(orderedIds.map((id, index) => [id, index]));
    const reordered = [...snapshot.groups].sort((a, b) => {
      const aIdx = orderMap.get(a.id) ?? Number.MAX_SAFE_INTEGER;
      const bIdx = orderMap.get(b.id) ?? Number.MAX_SAFE_INTEGER;
      return aIdx - bIdx;
    });
    writeBrowserSnapshot({ ...snapshot, groups: reordered });
    return reordered;
  }
}

export async function getGroupHotkeys(): Promise<Record<string, string>> {
  try {
    return await invokeNative<Record<string, string>>("get_group_hotkeys");
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const raw = window.localStorage.getItem("orbitstart.browser.group_hotkeys");
    return raw ? JSON.parse(raw) : {};
  }
}

export async function updateGroupHotkey(groupId: string, hotkey: string | null): Promise<void> {
  try {
    await invokeNative<void>("update_group_hotkey", { groupId, newHotkey: hotkey });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const raw = window.localStorage.getItem("orbitstart.browser.group_hotkeys");
    const map = raw ? JSON.parse(raw) : {};
    if (hotkey) {
      map[groupId] = hotkey;
    } else {
      delete map[groupId];
    }
    window.localStorage.setItem("orbitstart.browser.group_hotkeys", JSON.stringify(map));
  }
}

export async function getSubTagHotkeys(): Promise<Record<string, string>> {
  try {
    return await invokeNative<Record<string, string>>("get_subtag_hotkeys");
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const raw = window.localStorage.getItem("orbitstart.browser.subtag_hotkeys");
    return raw ? JSON.parse(raw) : {};
  }
}

export async function updateSubTagHotkey(subtagPath: string, hotkey: string | null): Promise<void> {
  try {
    await invokeNative<void>("update_subtag_hotkey", { subtagPath, newHotkey: hotkey });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const raw = window.localStorage.getItem("orbitstart.browser.subtag_hotkeys");
    const map = raw ? JSON.parse(raw) : {};
    if (hotkey) {
      map[subtagPath] = hotkey;
    } else {
      delete map[subtagPath];
    }
    window.localStorage.setItem("orbitstart.browser.subtag_hotkeys", JSON.stringify(map));
  }
}

export async function getItemHotkeys(): Promise<Record<string, string>> {
  try {
    return await invokeNative<Record<string, string>>("get_item_hotkeys");
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const raw = window.localStorage.getItem("orbitstart.browser.item_hotkeys");
    return raw ? JSON.parse(raw) : {};
  }
}

export async function updateItemHotkey(itemId: string, hotkey: string | null): Promise<void> {
  try {
    await invokeNative<void>("update_item_hotkey", { itemId, newHotkey: hotkey });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const raw = window.localStorage.getItem("orbitstart.browser.item_hotkeys");
    const map = raw ? JSON.parse(raw) : {};
    if (hotkey) {
      map[itemId] = hotkey;
    } else {
      delete map[itemId];
    }
    window.localStorage.setItem("orbitstart.browser.item_hotkeys", JSON.stringify(map));
  }
}


export async function setBubbleSetting(key: string, value: string): Promise<AppSettings> {
  try {
    return await invokeNative<AppSettings>("set_bubble_setting", { key, value });
  } catch (error) {
    if (hasNativeBridge()) throw error;
    const snapshot = readBrowserSnapshot();
    const camelKey = key.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
    const parsedValue = value === "true" ? true : value === "false" ? false : isNaN(Number(value)) ? value : Number(value);
    const next = {
      ...snapshot,
      settings: { ...snapshot.settings, [camelKey]: parsedValue }
    };
    writeBrowserSnapshot(next);
    return next.settings;
  }
}

export async function exitFloatingModeAndShowMain(action?: string): Promise<void> {
  await invokeNative<void>("exit_floating_mode_and_show_main", { action });
}
