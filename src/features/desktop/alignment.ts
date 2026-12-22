import type { Layout, Widget } from "./layout";

// CSS uses left: x% plus translateX(-x%). The actual travel is the canvas
// width minus the rendered widget width, including its zoom and border.
export function axis(start: number, extent: number, size: number,
  peers: [number, number][], layout: Layout) {
  const travel = extent - size;
  const stops: { offset: number; line: number }[] = [];
  function add(offset: number, line: number) {
    if (offset >= 0 && offset <= travel) stops.push({ offset, line });
  }
  for (const [near, far] of [[0, extent], ...peers]) {
    if (layout.snapEdges) {
      add(near, near);
      add(far - size, far);
      add(near - size, near);
      add(far, far);
    }
    if (layout.snapCenters) {
      const center = (near + far) / 2;
      add(center - size / 2, center);
    }
  }
  return (delta: number, snap: boolean): { value: number; guide?: number } => {
    if (travel <= 0 || delta === 0) return { value: start };
    const raw = Math.max(0, Math.min(travel, start * travel / 100 + delta));
    let closest: typeof stops[number] | undefined;
    let distance = 6;
    if (snap) for (const stop of stops) {
      const gap = Math.abs(raw - stop.offset);
      if (gap <= 6 && (!closest || gap < distance)) {
        closest = stop;
        distance = gap;
      }
    }
    return { value: Math.min(100, (closest?.offset ?? raw) / travel * 100), guide: closest?.line };
  };
}

export function canMove(layout: Layout, id: Widget, fixed: boolean) {
  const position = layout.positions[id];
  return position.enabled && !position.locked && !(id === "status" && fixed);
}

export function shiftLayer(layout: Layout, id: Widget, direction: -1 | 1, fixed: boolean) {
  if (!canMove(layout, id, fixed)) return;
  const layers = layout.layers.slice();
  const from = layers.indexOf(id);
  // Keep disabled, fixed and locked widgets in their saved slots.
  for (let i = from + direction; i >= 0 && i < layers.length; i += direction) {
    if (!canMove(layout, layers[i], fixed)) continue;
    [layers[from], layers[i]] = [layers[i], layers[from]];
    return layers;
  }
}
