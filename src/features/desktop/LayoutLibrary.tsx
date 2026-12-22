import { useEffect, useId, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { Check, ChevronDown } from "lucide-react";
import { layoutIds, layoutTitle, wallpaper, type Config, type LayoutId, type Preset } from "./layout";

interface Props {
  config: Config;
  setConfig: Dispatch<SetStateAction<Config>>;
}

export function LayoutPicker({ config, setConfig }: Props) {
  const [open, setOpen] = useState(false);
  const picker = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const title = layoutTitle(config, config.active);
  useEffect(() => {
    if (!open) return;
    picker.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
    function outside(e: PointerEvent) {
      if (!picker.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [open]);

  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }
  return <div className="scene-picker" ref={picker}
    onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
    <button ref={trigger} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined}
      aria-label={"桌面布局，" + title} title={title} onClick={() => setOpen(!open)}
      onKeyDown={e => {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setOpen(true); }
      }}>
      <span>{title}</span><ChevronDown size={14}/>
    </button>
    {open && <div role="menu" id={menuId} aria-label="桌面布局" className="scene-layout-menu"
      onKeyDown={e => {
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); return; }
        const buttons = Array.from(e.currentTarget.querySelectorAll("button"));
        const index = buttons.indexOf(e.target as HTMLButtonElement);
        const next = e.key === "ArrowDown" ? index + 1 : e.key === "ArrowUp" ? index - 1 :
          e.key === "Home" ? 0 : e.key === "End" ? buttons.length - 1 : null;
        if (next === null) return;
        e.preventDefault();
        e.stopPropagation();
        buttons[(next + buttons.length) % buttons.length].focus();
      }}>
      {layoutIds(config).map(id => <button role="menuitemradio" key={id} tabIndex={-1}
        aria-checked={id === config.active} title={layoutTitle(config, id)}
        onClick={() => { setConfig(c => ({ ...c, active: id })); close(); }}>
        <span className="scene-mini" data-preset={config.layouts[id].composition ?? config.personal[id]?.base ?? id} aria-hidden="true"/>
        <span>{layoutTitle(config, id)}</span>
        {id === config.active && <Check size={15}/>}
      </button>)}
    </div>}
  </div>;
}

export function LayoutLibrary({ config, setConfig, storageKey }: Props & { storageKey: string }) {
  const [action, setAction] = useState<"copy" | "rename" | "delete">();
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const { active, personal, layouts, bindings } = config;
  const current = personal[active];
  const title = layoutTitle(config, active);
  const count = Object.values(bindings).filter(id => id === active).length;
  const base = current?.base ?? active as Preset;

  async function save() {
    if (busy) return;
    const text = name.trim();
    if (!text) return setError("请填写布局名称");
    if (layoutIds(config).some(id => (action === "copy" || id !== active) &&
        layoutTitle(config, id).toLowerCase() === text.toLowerCase())) return setError("此屏已有同名布局");
    if (action === "rename") {
      setConfig({ ...config, personal: { ...personal, [active]: { title: text, base } } });
      setAction(undefined);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const id: LayoutId = `custom-${crypto.randomUUID()}`;
      const blob = await wallpaper(active, undefined, storageKey);
      if (!alive.current) return;
      if (blob) await wallpaper(id, blob, storageKey);
      if (!alive.current) {
        if (blob) await wallpaper(id, null, storageKey);
        return;
      }
      setConfig(previous => ({
        ...previous, active: id,
        layouts: { ...previous.layouts, [id]: structuredClone(previous.layouts[active]) },
        personal: { ...previous.personal, [id]: { title: text, base } }
      }));
    } catch (e) { setError("无法另存布局，" + String(e)); }
    finally { setBusy(false); }
  }

  function remove() {
    if (!current) return;
    const next = { ...layouts };
    const entries = { ...personal };
    delete next[active];
    delete entries[active];
    setConfig({ ...config, active: base, personal: entries, layouts: next,
      bindings: Object.fromEntries(Object.entries(bindings).filter(([, id]) => id !== active)) });
  }

  if (!action) return <>
    <button onClick={() => {
      setError("");
      setName(title.slice(0, 36) + " 副本");
      setAction("copy");
    }}>另存布局</button>
    {current && <>
      <button onClick={() => { setName(title); setError(""); setAction("rename"); }}>重命名</button>
      <button onClick={() => setAction("delete")}>删除布局</button>
    </>}
  </>;
  return <div className="scene-library">
    {action === "delete" ? <>
      <span>删除「{title}」及副本壁纸，切回「{base}」{count ? "，同时解除 " + count + " 个工作区的联动" : ""}？</span>
      <button onClick={remove}>确认删除</button>
    </> : <>
      <label>{action === "copy" ? "另存为" : "重命名为"}
        <input autoFocus value={name} maxLength={40} disabled={busy}
          onChange={e => { setName(e.target.value); setError(""); }}
          onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) void save(); }}/>
      </label>
      <button disabled={busy} onClick={() => void save()}>{busy ? "保存中…" : "保存"}</button>
      {action === "copy" && <span>复制此屏布局和本地壁纸，工作区联动保留在原布局。</span>}
      {error && <span role="alert">{error}</span>}
    </>}
    <button disabled={busy} onClick={() => setAction(undefined)}>取消</button>
  </div>;
}
