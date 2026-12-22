import type { OrbitItem } from "../../types";
import { joinGroupIds, splitGroupIds } from "./model";

export interface RemovalImpact {
  trips: number;
  shortcuts: number;
  workspaces: number;
  steps: number;
  initialized: boolean;
  workspaceRevision: number | string;
}

export type CatalogEdit =
  | { type: "addTag" | "removeTag"; tag: string }
  | { type: "subTag"; path: string }
  | { type: "favorite"; value: boolean }
  | { type: "delete"; impact: RemovalImpact };

export interface CatalogChanges {
  count: number;
  groups: [string, string][];
}

export function browserGroups(items: OrbitItem[], ids: Set<string>, edit: CatalogEdit) {
  const groups: CatalogChanges["groups"] = [];
  if (edit.type !== "addTag" && edit.type !== "removeTag") return groups;
  for (const item of items) {
    if (!ids.has(item.id)) continue;
    const old = splitGroupIds(item.group);
    const fallback = { app: "apps", website: "web", script: "scripts", file: "work", folder: "work", action_chain: "work" };
    const group = joinGroupIds(edit.type === "addTag" ? [...old, edit.tag] : old.filter(id => id !== edit.tag)) || fallback[item.kind];
    if (item.group !== group) groups.push([item.id, group]);
  }
  return groups;
}

// Preserve object identities outside the edited fields, including changes from
// other windows that arrived while the native transaction was in flight.
export function applyCatalogEdit(items: OrbitItem[], ids: ReadonlySet<string>, edit: CatalogEdit, changes: CatalogChanges) {
  if (edit.type === "delete") return items.filter(item => !ids.has(item.id));
  const groups = new Map(changes.groups);
  return items.map(item => {
    if (!ids.has(item.id)) return item;
    if (edit.type === "favorite") return item.favorite === edit.value ? item : { ...item, favorite: edit.value };
    if (edit.type === "subTag") {
      const subTag = edit.path.trim();
      return (item.subTag ?? "") === subTag ? item : { ...item, subTag };
    }
    const group = groups.get(item.id);
    return group === undefined || group === item.group ? item : { ...item, group };
  });
}
