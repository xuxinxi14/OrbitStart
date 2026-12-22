import { ChevronLeft, ChevronRight } from "lucide-react";

interface Props {
  label: string;
  start: number;
  size: number;
  total: number;
  end?: number;
  change: (start: number) => void;
}

export function pageStart(offset: number, size: number, total: number) {
  return Math.max(0, Math.min(offset, (Math.ceil(total / size) - 1) * size));
}

export function PageNav({ label, start, total, size, change, end = Math.min(total, start + size) }: Props) {
  if (total <= size) return null;
  const page = 1 + Math.floor(start / size);
  const pages = Math.ceil(total / size);
  return <nav aria-label={label + "分页"} className="catalog-pages">
    <span aria-live="polite">{start + 1}–{end} / {total}</span>
    <button type="button" aria-label={label + "上一页"} disabled={start === 0}
      onClick={() => change(start - size)}><ChevronLeft size={15}/></button>
    <select aria-label={label + "页码"} value={page} onChange={e => change((Number(e.target.value) - 1) * size)}>
      {Array.from({ length: pages }, (_, index) =>
        <option key={index} value={index + 1}>第 {index + 1} 页</option>)}
    </select>
    <button type="button" aria-label={label + "下一页"} disabled={end >= total}
      onClick={() => change(end)}><ChevronRight size={15}/></button>
    {end - start > size && <button type="button" onClick={() => change(start)}>只看本页</button>}
  </nav>;
}
