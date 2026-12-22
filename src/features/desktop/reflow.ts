import type { Layout, Widget } from "./layout";

export function zonesFor(host: HTMLElement, layout: Layout) {
  const s = host.parentElement!.getBoundingClientRect();
  return layout.zones.map(z => new DOMRect(s.left + z.x*s.width, s.top + z.y*s.height, z.w*s.width, z.h*s.height));
}

const intersects = (a: DOMRect, b: DOMRect, gap: number) =>
  a.left < b.right + gap && a.right + gap > b.left && a.top < b.bottom + gap && a.bottom + gap > b.top;

function measure(host: HTMLElement, layout: Layout, fixed: boolean) {
  const area = host.getBoundingClientRect();
  const obstacles = zonesFor(host, layout);
  const orb = host.parentElement?.querySelector(".desk-orb");
  if (orb) obstacles.push(orb.getBoundingClientRect());
  const items = Array.from(host.querySelectorAll<HTMLElement>("[data-widget]")).flatMap(el => {
    const id = el.dataset.widget as Widget;
    if (fixed && id === "status") return [];
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return []; // Idle media reserves no space until its next ResizeObserver update.
    if (layout.positions[id].locked) {
      obstacles.push(rect);
      return [];
    }
    return [{ id, rect }];
  });
  return { area, items, obstacles };
}

// Check the rendered result too. Font loading, zoom rounding and live content can change measurements.
export function fitsPreview(host: HTMLElement, layout: Layout, fixed: boolean) {
  const { area, items, obstacles } = measure(host, layout, fixed);
  return items.every(({ rect }) => {
    if (rect.left < area.left-1 || rect.top < area.top-1 || rect.right > area.right+1 ||
        rect.bottom > area.bottom+1 || obstacles.some(b => intersects(rect,b,5))) return false;
    obstacles.push(rect);
    return true;
  });
}

const columnOrder: Widget[] = ["tasks","workspaces","focus","shelf","dock","lyrics","clock","status","media","spectrum"];

// Anchor related widgets as a group, using actual heights (including wrapped lyrics).
function compositionTargets(area: DOMRect, items: ReturnType<typeof measure>["items"], name?: string) {
  const targets = new Map<Widget, {x:number; y:number}>();
  const right = name === "右侧工作台", music = name === "顶部手写";
  const inset = Math.round(area.width * (right ? .018 : .028));
  const gap = Math.max(14, Math.round(area.height*.018));
  const mid = area.left + area.width/2;
  function group(ids: Widget[], side: "left"|"right"|"middle", anchor: number, align: number) {
    const rows = ids.flatMap(id => items.filter(item => item.id === id));
    const height = rows.reduce((n,item) => n+item.rect.height+gap,-gap);
    let y = Math.max(area.top, Math.min(area.bottom-height, area.top+anchor*area.height-align*height));
    for (const {id,rect} of rows) {
      const x = side === "left" ? area.left+inset : side === "right" ? area.right-inset-rect.width : mid-rect.width/2;
      targets.set(id,{x,y});
      y += rect.height+gap;
    }
  }
  if (right) {
    group(["clock","tasks","workspaces"],"right",.035,0);
    group(["status","focus","shelf","media"],"left",.035,0);
    group(["lyrics","spectrum","dock"],"middle",.98,1);
  } else {
    group(["clock"],"middle",music ? .015 : .39,music ? 0 : .5);
    group(["status"],"left",.04,0);
    group(music ? ["focus","tasks"] : ["focus","tasks","media"],"left",.53,.5);
    group(["workspaces","shelf"],"right",.53,.5);
    group(music ? ["lyrics","spectrum","media","dock"] : ["lyrics","spectrum","dock"],"middle",.975,1);
  }
  return targets;
}

export function reflow(host: HTMLElement, layout: Layout, fixed: boolean) {
  const { area, items, obstacles } = measure(host, layout, fixed);
  const name = host.parentElement?.dataset.composition;
  const column = name === "左侧纵列";
  const targets = compositionTargets(area,items,name);
  // Keep the right half of the bundled portrait clear. User wallpaper and
  // explicit exclusions always use their own composition.
  const portrait = column && layout.illustration && !layout.zones.length &&
    host.parentElement?.querySelector(".scene-illustration");
  const edge = Math.min(portrait ? area.left + area.width * .54 : area.right, ...zonesFor(host,layout)
    .filter(z => z.left > area.left + area.width*.32 && z.height > area.height*.5).map(z => z.left-12));
  const largest = [...items].sort((a,b) => b.rect.width*b.rect.height - a.rect.width*a.rect.height);
  const ordered = column ? [...items].sort((a,b) => columnOrder.indexOf(a.id)-columnOrder.indexOf(b.id))
    : Array.from(targets.keys(), id => items.find(item => item.id === id)!);
  const gap = 14;
  // First try full size. Prefer shrinking the wide decorative elements over text.
  const steps = [
    { wave: 0, decor: 0, text: 0 },
    { wave: .05, decor: 0, text: 0 },
    { wave: .10, decor: 0, text: 0 },
    { wave: .15, decor: 0, text: 0 },
    { wave: .15, decor: .10, text: 0 },
    { wave: .15, decor: .15, text: .05 },
    { wave: .20, decor: .20, text: .10 }
  ];
  for (const step of steps) for (const order of [ordered,largest]) {
    const blocks = [...obstacles];
    const positions = { ...layout.positions };
    let row = area.top + 24;
    let resized = 0;
    let placed = 0;
    for (const {id,rect} of order) {
      const current = positions[id];
      const scale = current.scale ?? layout.scale;
      const decorative = ["spectrum","lyrics","dock","clock"].includes(id);
      const floor = decorative ? .8 : .9;
      const reduction = id === "spectrum" ? step.wave : decorative ? step.decor : step.text;
      const next = Math.min(scale, Math.max(floor, scale - reduction));
      const w = rect.width * next/scale, h = rect.height * next/scale;
      const list = column && ["tasks","workspaces","focus","shelf"].includes(id);
      const target = column ? undefined : targets.get(id);
      let tx = target?.x ?? rect.left, ty = target?.y ?? rect.top;
      if (list) { tx = edge-w-8; ty = row; }
      else if (column) {
        const rail = Math.min(edge, ...blocks.filter(b => b.width >= 200 && b.left > area.left+300).map(b=>b.left-gap));
        const center = (area.left + edge)/2;
        if (id === "dock") { tx = center-w/2; ty = area.bottom-h-28; }
        if (id === "lyrics") { tx = center-w/2; ty = area.bottom-h-100; }
        if (id === "spectrum") { tx = (area.left+rail-w)/2; ty = area.bottom-h-190; }
        if (id === "media") { tx = area.left+88; ty = area.top + area.height*.56; }
        if (id === "status") { tx = area.left+88; ty = area.top + area.height*.44; }
      }
      const xs = [tx,area.left,area.right-w], ys = [ty,area.top,area.bottom-h];
      for (const b of blocks) {
        xs.push(b.left,b.right-w,b.right+gap,b.left-w-gap);
        ys.push(b.top,b.bottom-h,b.bottom+gap,b.top-h-gap);
      }
      let best: DOMRect | undefined, score = Infinity;
      for (const x of xs) for (const y of ys) {
        if (x < area.left || y < area.top || x+w > area.right+.01 || y+h > area.bottom+.01) continue;
        const cost = (x-tx)**2 + (y-ty)**2;
        if (cost >= score) continue;
        const box = new DOMRect(x,y,w,h);
        if (blocks.some(b=>intersects(box,b,11))) continue;
        best = box;
        score = cost;
      }
      if (!best) break;
      blocks.push(best);
      if (list) row = best.bottom + gap;
      const percent = (d:number, travel:number) => travel <= 0 ? 0 : Math.min(100,Math.max(0,d*100/travel));
      positions[id] = { ...current, x: percent(best.left-area.left, area.width-w), y: percent(best.top-area.top, area.height-h) };
      if (next < scale) { positions[id].scale = next; resized++; }
      placed++;
    }
    if (placed === items.length) return { result: { ...layout, positions, responsive: !column }, resized };
  }
  return null;
}


// Only follow size changes after the user accepts smart layout. Keep the saved
// coordinates intact, and never persist temporary zoom from a smaller window.
export function followSize(host: HTMLElement, layout: Layout) {
  const nodes = Array.from(host.querySelectorAll<HTMLElement>("[data-widget]"));
  const fixed = !!host.dataset.edge;
  const clear = () => {
    for (const n of nodes) {
      n.style.removeProperty("--auto-x");
      n.style.removeProperty("--auto-y");
      n.style.removeProperty("--auto-scale");
    }
  };
  let previous = "";
  function arrange() {
    const key = [host.clientWidth,host.clientHeight,...nodes.flatMap(n => [n.offsetWidth,n.offsetHeight])].join(",");
    if (key === previous) return;
    clear();
    const plan = reflow(host,layout,fixed);
    if (plan) for (const n of nodes) {
      const id = n.dataset.widget as Widget;
      const pos = plan.result.positions[id];
      if (pos.locked || (fixed && id === "status")) continue;
      n.style.setProperty("--auto-x",pos.x+"%");
      n.style.setProperty("--auto-y",pos.y+"%");
      n.style.setProperty("--auto-scale",String(pos.scale ?? layout.scale));
    }
    previous = [host.clientWidth,host.clientHeight,...nodes.flatMap(n => [n.offsetWidth,n.offsetHeight])].join(",");
  }
  arrange();
  const observer = new ResizeObserver(arrange);
  observer.observe(host);
  nodes.forEach(n => observer.observe(n));
  return () => { observer.disconnect(); clear(); };
}
