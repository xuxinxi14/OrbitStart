import { useState, type PointerEvent } from "react";
import { Scan, X } from "lucide-react";
import { zoneLimit, type Zone } from "./layout";

export function ZoneSettings({ zones, draw, remove }: {
  zones: Zone[]; draw: () => void; remove: (index: number) => void;
}) {
  return <section className="studio-block">
    <h4>壁纸避让区 · {zones.length} / {zoneLimit}</h4>
    <p>框住想保留的画面。新组件会绕开这些区域，原有组件不动，仍可手动拖入。</p>
    <button disabled={zones.length >= zoneLimit} onClick={draw}><Scan size={16}/>框选避让区</button>
    {zones.map((z,i) => <div className="zone-row" key={i}>
      区域 {i+1}<small>{Math.round(z.w*100)}% × {Math.round(z.h*100)}%</small>
      <button aria-label={"删除区域" + (i+1)} onClick={() => remove(i)}><X size={14}/></button>
    </div>)}
  </section>;
}

export function AvoidZones({ zones, drawing, finish }: {
  zones: Zone[]; drawing: boolean; finish: (zone?: Zone) => void;
}) {
  const [draft, setDraft] = useState<Zone>();
  function start(e: PointerEvent<HTMLDivElement>) {
    if (!drawing || e.button !== 0 || !e.isPrimary) return;
    const node = e.currentTarget;
    const rect = node.getBoundingClientRect();
    const clamp = (v: number) => Math.min(1, Math.max(0, v));
    const x = clamp((e.clientX - rect.left) / rect.width);
    const y = clamp((e.clientY - rect.top) / rect.height);
    function selection(ev: globalThis.PointerEvent) {
      const u = clamp((ev.clientX - rect.left) / rect.width);
      const v = clamp((ev.clientY - rect.top) / rect.height);
      return { x: Math.min(x,u), y: Math.min(y,v), w: Math.abs(x-u), h: Math.abs(y-v) };
    }
    node.setPointerCapture(e.pointerId);
    node.onpointermove = ev => { if (ev.pointerId === e.pointerId) setDraft(selection(ev)); };
    node.onpointerup = ev => {
      if (ev.pointerId !== e.pointerId) return;
      const z = selection(ev);
      if (z.w * rect.width >= 12 && z.h * rect.height >= 12) finish(z);
    };
    node.onlostpointercapture = () => {
      node.onpointermove = node.onpointerup = node.onlostpointercapture = null;
      setDraft(undefined);
    };
  }
  return <>
    <div className="zone-overlay" data-drawing={drawing} onPointerDown={start}>
      {(draft ? [...zones, draft] : zones).map(({x,y,w,h},i) =>
        <div className="zone-border" key={i} style={{left:x*100+"%",top:y*100+"%",width:w*100+"%",height:h*100+"%"}}>
          <span>避让区 {i+1}</span>
        </div>)}
    </div>
    {drawing && <div className="zone-tip">拖动框选壁纸，松开保存<button autoFocus onClick={() => finish()}>取消 · Esc</button></div>}
  </>;
}
