export type Entry = { id: string; type: "path" | "note"; value: string };
const key = "orbitstart.shelf.v1";
const changed = "orbit:shelf-changed";

export function isPath(value: string) {
  return /^(?:[a-z]:[\\/]|\\\\[^\\/?\.]+\\[^\\/]+)/i.test(value) &&
    !/[\x00-\x1f"<>|*?]/.test(value) && !value.includes("://");
}

export function readShelf(): Entry[] {
  const list = JSON.parse(localStorage.getItem(key) ?? "[]");
  if (!Array.isArray(list) || list.some(e => !e || typeof e.id !== "string" ||
      typeof e.value !== "string" || !e.value.trim() ||
      !(e.type === "note" || (e.type === "path" && isPath(e.value))))) {
    throw new Error("暂存数据异常，已停止写入");
  }
  return list;
}

export function observeShelf(refresh: () => void) {
  const storage = (event: StorageEvent) => {
    if (!event.key || event.key === key) refresh();
  };
  window.addEventListener(changed, refresh);
  window.addEventListener("storage", storage);
  return () => {
    window.removeEventListener(changed, refresh);
    window.removeEventListener("storage", storage);
  };
}

function write(entries: Entry[]) {
  if (entries.length > 100) throw new Error("暂存架最多存放 100 项，请先移除不需要的记录");
  localStorage.setItem(key, JSON.stringify(entries));
  window.dispatchEvent(new Event(changed));
}

export function labelOf(entry: Entry) {
  if (entry.type === "note") return entry.value.split(/\r?\n/, 1)[0].slice(0, 80);
  return entry.value.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || entry.value;
}

export function removeEntry(id: string) {
  write(readShelf().filter(e => e.id !== id));
}

export function addEntries(type: Entry["type"], values: string[]) {
  const entries = readShelf();
  const distinct = new Set(values.map(s => s.trim()).filter(Boolean).map(s =>
    type === "path" ? s.replace(/^"(.*)"$/, "$1") : s));
  if (!distinct.size) throw new Error("请先输入内容");
  const next: Entry[] = [];
  for (const value of distinct) {
    if (value.length > 8192) throw new Error("单项不能超过 8192 个字符");
    if (type === "path" && !isPath(value)) throw new Error("请每行粘贴一个完整的 Windows 文件或文件夹路径");
    next.push(entries.find(e => e.type === type && e.value === value) ?? { id: crypto.randomUUID(), type, value });
  }
  const ids = new Set(next.map(e => e.id));
  write([...next, ...entries.filter(e => !ids.has(e.id))]);
  return next.length;
}
