import {
  AudioLines, Boxes, CheckSquare, ChevronRight, Clock3, Inbox, Layers, ListMusic, LockKeyhole,
  Monitor, Music2, Plus, Timer, type LucideIcon
} from "lucide-react";
import { widgets, type Layout, type Widget } from "./layout";

const catalogue: Record<Widget, [LucideIcon, string]> = {
  clock: [Clock3, "日期、星期和时间"],
  dock: [Boxes, "常用应用和资源"],
  status: [Monitor, "系统用量与快捷操作"],
  tasks: [CheckSquare, "查看并勾选待办"],
  workspaces: [Layers, "一键启动一组资源"],
  focus: [Timer, "开始计时，查看今日进度"],
  shelf: [Inbox, "快速打开暂存的文件"],
  media: [Music2, "曲目、播放和进度"],
  lyrics: [ListMusic, "与本地 LRC 歌词同步"],
  spectrum: [AudioLines, "随系统音频变化，需授权"]
};
const groups: [string, Widget[]][] = [
  ["桌面", ["clock", "dock", "status"]],
  ["效率", ["tasks", "workspaces", "focus", "shelf"]],
  ["声音", ["media", "lyrics", "spectrum"]]
];

export function WidgetPicker({layout, choose, note, selected}: {
  layout: Layout; choose: (id: Widget) => void; note: string; selected: Widget | "";
}) {
  return <div className="desk-catalog">
    <p role="status">{note || "点 ＋ 添加，拖动组件摆放。点已添加的组件可调样式、大小和层级。"}</p>
    {groups.map(([name, ids]) => <section key={name}>
      <h4>{name}</h4>
      {ids.map(id => {
        const [Icon, text] = catalogue[id];
        const { enabled, locked } = layout.positions[id];
        return <button key={id} data-present={enabled} aria-current={selected === id} aria-label={(enabled ? "调整" : "添加") + widgets[id]}
          onClick={() => choose(id)}>
          <Icon size={18} strokeWidth={1.65}/>
          <span>{widgets[id]}<small>{text}</small></span>
          {enabled ? <>{locked && <LockKeyhole size={13}/>}{selected === id && <small>调整</small>}<ChevronRight size={15}/></> : <Plus size={17}/>}
        </button>;
      })}
    </section>)}
  </div>;
}

// Only the newly added widget may move. Try the saved location first, then
// the edges of occupied rectangles, without scanning the canvas pixel by pixel.
export function freePosition(host: HTMLElement, node: HTMLElement, panel: HTMLElement | null, initial: boolean, zones: DOMRect[]) {
  const bounds = host.getBoundingClientRect();
  const rect = node.getBoundingClientRect();
  const travelX = bounds.width - rect.width, travelY = bounds.height - rect.height;
  if (travelX < 0 || travelY < 0) return null;
  const peers = Array.from(host.querySelectorAll<HTMLElement>("[data-widget]")).filter(el => el !== node);
  const orb = host.parentElement?.querySelector(".desk-orb");
  const boxes = peers.map(el => el.getBoundingClientRect());
  boxes.push(...zones);
  if (orb && orb.getBoundingClientRect().width) boxes.push(orb.getBoundingClientRect());
  const covers = (x: number, y: number, b: DOMRect) =>
    x < b.right + 10 && x + rect.width + 10 > b.left && y < b.bottom + 10 && y + rect.height + 10 > b.top;
  const fits = (x: number, y: number) =>
    x >= bounds.left && y >= bounds.top && x <= bounds.left + travelX && y <= bounds.top + travelY &&
    !boxes.some(b => covers(x, y, b));
  // Pair utility panels when adding from a preset. Never rearrange existing widgets.
  if (initial) {
    const clock = peers.find(el => el.dataset.widget === "clock")?.getBoundingClientRect();
    if (clock && host.parentElement?.dataset.composition === "左侧纵列" &&
      node.matches(".scene-tasks-box,.scene-workspaces-box,.scene-focus-box,.scene-shelf-box")) {
      const x = clock.right + 22;
      for (const y of [bounds.top + 12, ...boxes.map(b => b.bottom + 14).sort((a,b) => a-b)]) {
        if (fits(x, y)) return { x, y };
      }
    }
    const buddy = node.dataset.widget === "focus" ? "tasks" : node.dataset.widget === "shelf" ? "workspaces" : "";
    const anchor = peers.find(el => el.dataset.widget === buddy)?.getBoundingClientRect();
    if (anchor) {
      const y = buddy === "tasks" ? anchor.top - rect.height - 14 : anchor.bottom + 14;
      if (fits(anchor.left, y)) return { x: anchor.left, y };
    }
  }
  if (fits(rect.left, rect.top)) return { x: rect.left, y: rect.top };
  const editor = panel?.getBoundingClientRect();
  const obstacles = editor ? [...boxes, editor] : boxes;
  const xs = [rect.left, bounds.left, bounds.left + travelX];
  const ys = [rect.top, bounds.top, bounds.top + travelY];
  for (const b of obstacles) {
    xs.push(b.left, b.left - rect.width - 11, b.right + 11, b.right - rect.width);
    ys.push(b.top, b.top - rect.height - 11, b.bottom + 11, b.bottom - rect.height);
  }
  let best = Infinity, result = null;
  for (const x of xs) for (const y of ys) {
    const column = host.parentElement?.dataset.composition === "左侧纵列";
    const distance = Math.hypot(x - rect.left, y - rect.top) + (column ? .68 * (x - bounds.left) : 0)
      + (editor && covers(x, y, editor) ? 60 : 0);
    if (distance >= best || !fits(x, y)) continue;
    best = distance;
    result = { x, y };
  }
  return result;
}
