import { useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { CircleDot } from "lucide-react";
import type { OrbitItem } from "../../types";

const prefix = "orbit-icon:";
let revision = 0;

// Native item-change events contain full icons for legacy consumers. Keep the
// UI's long-lived list compact, including newly imported and edited resources.
export function compactCatalogItem(item: OrbitItem): OrbitItem {
  return item.icon.startsWith("data:image/") && isTauri()
    ? { ...item, icon: prefix + "ui" + (++revision) + ":" + item.id }
    : item;
}

export function isCatalogImage(value: string) {
  return value.startsWith(prefix) && value.indexOf(":", prefix.length) > prefix.length;
}

type Subscriber = (value: string | null) => void;
type Entry = {
  id: string;
  src?: string | null;
  listeners: Set<Subscriber>;
};

const active = new Map<string, Entry>();
const pending = new Set<Entry>();
let scheduled = false;

function schedule() {
  if (scheduled || !pending.size) return;
  scheduled = true;
  queueMicrotask(() => void flush());
}

async function flush() {
  const batch: Entry[] = [];
  for (const entry of pending) {
    pending.delete(entry);
    batch.push(entry);
    if (batch.length === 32) break;
  }
  try {
    if (!batch.length) return;
    const images = await invoke<Array<string | null>>("catalog_icons", { ids: batch.map(e => e.id) });
    if (!images.length) throw new Error("图标批次为空");
    batch.forEach((entry, index) => {
      if (!entry.listeners.size) return;
      // Native code can stop at a byte limit, so request the remaining IDs later.
      if (index >= images.length) {
        pending.add(entry);
        return;
      }
      entry.src = images[index];
      entry.listeners.forEach(update => update(images[index]));
    });
  } catch (error) {
    console.warn("读取资源图标失败", error);
    for (const entry of batch) {
      entry.src = null;
      entry.listeners.forEach(update => update(null));
    }
  } finally {
    scheduled = false;
    schedule();
  }
}

function subscribe(reference: string, update: Subscriber) {
  const id = reference.slice(reference.indexOf(":", prefix.length) + 1);
  const entry: Entry = active.get(reference) ?? { id, listeners: new Set() };
  if (!entry.listeners.size) {
    active.set(reference, entry);
    pending.add(entry);
    schedule();
  }
  entry.listeners.add(update);
  if (entry.src !== undefined) update(entry.src);
  return () => {
    entry.listeners.delete(update);
    if (!entry.listeners.size) {
      pending.delete(entry);
      active.delete(reference);
    }
  };
}

export function CatalogImage({ reference, size }: { reference: string; size: number }) {
  const [src, setSrc] = useState(() => active.get(reference)?.src);
  useEffect(() => subscribe(reference, setSrc), [reference]);
  if (src === undefined) return <span aria-hidden="true" style={{ display: "inline-block", width: size, height: size }} />;
  if (!src) return <CircleDot size={size} strokeWidth={1.8} />;
  return <img src={src} alt="" width={size} height={size} className="custom-resource-icon"
    decoding="async" onError={() => setSrc(null)} />;
}
