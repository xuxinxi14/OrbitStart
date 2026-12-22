import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { Orbit } from "lucide-react";

const positionKey = "orbitstart.desktop.orb.v1";
const size = 40;
const inset = 12;
const clamp = (n: number) => Math.max(0, Math.min(1, n));
function readPosition() {
  try {
    const p = JSON.parse(localStorage.getItem(positionKey) ?? "null");
    if (Number.isFinite(p?.x) && Number.isFinite(p?.y)) return { x: clamp(p.x), y: clamp(p.y) };
  } catch { /* Storage is optional for the handle. */ }
  return { x: 0, y: 0 };
}

export function DesktopOrb({ editing, collapsed, expand, children }: {
  editing: boolean; collapsed: boolean; expand: () => void; children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [point, setPoint] = useState(readPosition);
  const root = useRef<HTMLDivElement>(null);
  const handle = useRef<HTMLButtonElement>(null);
  const moved = useRef(false);
  const x = `calc(${inset}px + (100% - ${size + 2 * inset}px) * ${point.x})`;
  const y = `calc(${inset}px + (100% - ${size + 2 * inset}px) * ${point.y})`;

  useEffect(() => {
    if (!open) return;
    function outside(e: globalThis.PointerEvent) {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [open]);

  function start(e: PointerEvent<HTMLButtonElement>) {
    if (!e.isPrimary || e.button !== 0) return;
    const node = e.currentTarget;
    const host = root.current!.getBoundingClientRect();
    const width = Math.max(1, host.width - size - inset * 2);
    const height = Math.max(1, host.height - size - inset * 2);
    moved.current = false;
    node.setPointerCapture(e.pointerId);
    let next = point;
    node.onpointermove = event => {
      if (event.pointerId !== e.pointerId) return;
      const dx = event.clientX - e.clientX, dy = event.clientY - e.clientY;
      if (!moved.current && Math.hypot(dx, dy) < 5) return;
      moved.current = true;
      setOpen(false);
      next = { x: clamp(point.x + dx / width), y: clamp(point.y + dy / height) };
      setPoint(next);
    };
    node.onlostpointercapture = () => {
      node.onpointermove = node.onlostpointercapture = null;
      if (moved.current) {
        try { localStorage.setItem(positionKey, JSON.stringify(next)); } catch { /* Retain this session. */ }
      }
    };
  }

  return <div className="desk-handle" ref={root} hidden={editing && !collapsed}
    onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}
    onKeyDown={e => {
      if (e.key === "Escape" && open) {
        e.stopPropagation(); e.preventDefault(); setOpen(false); handle.current?.focus();
      }
    }}>
    <button ref={handle} className="desk-orb" style={{ left: x, top: y }} onPointerDown={start}
      aria-label={editing ? "展开设置" : "桌面工具"} aria-expanded={open}
      title={editing ? "继续编辑布局" : "桌面工具 · 拖动可移位"}
      onClick={e => {
        if (e.detail && moved.current) return;
        if (editing) expand(); else setOpen(!open);
      }}>
      <Orbit size={21} strokeWidth={1.6}/>
    </button>
    <div className="scene-tools" role="group" aria-label="桌面工具" hidden={!open}
      style={{ left: `clamp(12px, ${x}, 100% - 256px)`,
        ...(point.y < .5 ? { top: `calc(${y} + 48px)`, maxHeight: `calc(100% - ${y} - 60px)` }
          : { bottom: `calc(100% - ${y} + 8px)`, maxHeight: `calc(${y} - 20px)` }) }}
      onClick={e => {
        if ((e.target as Element).closest("[role=menuitemradio], [data-close-orb]")) {
          setOpen(false);
          handle.current?.focus({ preventScroll: true });
        }
      }}>
      {children}
    </div>
  </div>;
}
