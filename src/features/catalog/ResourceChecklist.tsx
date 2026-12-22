import { useMemo, useState, type ReactNode } from "react";
import type { OrbitItem } from "../../types";
import { matchesItemEnhanced } from "../../lib/searchEngine";
import { PageNav, pageStart } from "./PageNav";

const size = 40;

export function ResourceChecklist({ items, ids, onChange, icon }: {
  items: OrbitItem[];
  ids: string[];
  onChange: (ids: string[]) => void;
  icon: (item: OrbitItem) => ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const selected = useMemo(() => new Set(ids), [ids]);
  const filtered = useMemo(() => query.trim() ? items.filter(item => matchesItemEnhanced(item, query)) : items, [items, query]);
  const start = pageStart(offset, size, filtered.length);
  const page = filtered.slice(start, start + size);
  const all = page.length > 0 && page.every(item => selected.has(item.id));
  function toggle(entries: OrbitItem[], checked: boolean) {
    const next = new Set(selected);
    for (const item of entries) {
      if (checked) next.add(item.id);
      else next.delete(item.id);
    }
    onChange([...next]);
  }
  return <div className="catalog-checklist">
    <label className="wide-field">筛选资源 · 已选 {ids.length} 项
      <input value={query} placeholder="名称、拼音或路径" onChange={e => { setQuery(e.target.value); setOffset(0); }}/>
    </label>
    <div className="catalog-checklist-actions">
      <button className="secondary-action compact-action" disabled={!page.length} type="button"
        onClick={() => toggle(page, !all)}>{all ? "取消本页" : "选择本页"}</button>
      <PageNav label="子目录资源" start={start} size={size} total={filtered.length} change={setOffset}/>
    </div>
    <div key={start + ":" + query} className="catalog-checklist-items">
      {page.map(item => <label key={item.id}>
        <input type="checkbox" checked={selected.has(item.id)} onChange={e => toggle([item], e.target.checked)}/>
        {icon(item)}<span title={item.target}>{item.title}</span>
      </label>)}
      {!page.length && <span>没有匹配的资源</span>}
    </div>
  </div>;
}
