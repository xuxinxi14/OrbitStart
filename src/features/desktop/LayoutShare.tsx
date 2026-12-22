import { useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { clockStyles, parseLayout, shareLayout, widgets, type BarEdge, type Layout } from "./layout";

interface Props {
  layout: Layout;
  active: string;
  edge: BarEdge;
  apply: (next: Layout) => void;
}

export function LayoutShare({ layout, active, edge, apply }: Props) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [source, setSource] = useState("");
  const [preview, setPreview] = useState<Layout>();
  const [busy, setBusy] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  async function saveFile() {
    setBusy(true);
    setMessage("");
    try {
      const json = shareLayout(layout);
      if (isTauri()) {
        if (await invoke<boolean>("save_layout_file", { json })) setMessage("布局文件已保存。");
      } else {
        const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
        const link = document.createElement("a");
        link.download = "OrbitStart.layout.json";
        link.href = url;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (e) { setMessage(String(e)); }
    finally { setBusy(false); }
  }

  async function loadFile(file: File) {
    setBusy(true);
    setMessage("");
    setPreview(undefined);
    setSource("");
    try {
      if (file.size > 32768) throw new Error("文件超过 32 KB，请选择导出的布局文件。");
      const content = (await file.text()).trim();
      setPreview(parseLayout(content));
      setSource(content);
    } catch (e) { setMessage(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  async function copy() {
    const content = shareLayout(layout);
    try {
      await navigator.clipboard.writeText(content);
      setMessage("已复制布局，可在另一块屏幕的编辑器里粘贴。");
    } catch {
      setSource(content);
      setPreview(undefined);
      setMessage("无法访问剪贴板，请手动复制下方内容。");
    }
  }

  function read() {
    try {
      setPreview(parseLayout(source));
      setMessage("");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    }
  }

  const visible = preview ? preview.layers.filter(id => preview.positions[id].enabled) : [];
  return <>
    <button aria-expanded={open} onClick={() => setOpen(!open)}>分享与导入 {open ? "−" : "+"}</button>
    {open && <div className="scene-share">
      <div>
        <button disabled={busy} onClick={() => void copy()}>复制当前布局</button>
        <button disabled={busy} onClick={() => void saveFile()}>保存为文件</button>
        <button disabled={busy} onClick={() => picker.current?.click()}>导入文件</button>
        <input ref={picker} type="file" accept=".json,application/json" hidden onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void loadFile(file);
        }}/>
        <span>只分享组件及外观，保留接收方的壁纸、启动栏来源和工作区绑定。</span>
      </div>
      <textarea rows={2} disabled={busy} maxLength={32768} aria-label="布局内容" placeholder="在这里粘贴 OrbitStart 布局"
        value={source} onChange={e => { setSource(e.target.value); setMessage(""); setPreview(undefined); }}/>
      {message && <span role="status">{message}</span>}
      {!preview ? <button disabled={!source.trim()} onClick={read}>预览布局</button> :
        <div>
          <div className="scene-share-map" aria-label="组件分布">
            {visible.map((id, i) => {
              const docked = id === "status" && edge !== "floating";
              const { x, y } = docked ? { x: 50, y: edge === "top" ? 0 : 100 } : preview.positions[id];
              return <span key={id} title={widgets[id]} style={{ left: x + "%", top: y + "%",
                transform: `translate(${-x}%,${-y}%)` }}>{i+1}</span>;
            })}
          </div>
          <div className="scene-share-summary">
            <strong>{clockStyles[preview.type]}　·　{visible.length} 个组件</strong>
            <span>{visible.length ? "由后至前 · " + visible.map((id, i) => (i+1) + " " + widgets[id]).join("　") : "此布局将隐藏所有组件"}</span>
            {visible.some(id => id === "tasks" || id === "workspaces" || id === "dock" || id === "shelf") &&
              <span>应用后可能显示本机任务、工作区、暂存文件名或启动栏内容。</span>}
            {visible.includes("focus") && <span>专注组件会显示本机当前专注任务的标题。</span>}
            {visible.includes("status") && edge !== "floating" && <span>此屏已选择{edge === "top" ? "顶部" : "底部"}占位，常驻时将为状态栏预留空间。</span>}
            {visible.includes("media") && preview.showCover && <span>音乐组件将显示本机播放器提供的封面。</span>}
            {(visible.includes("media") || visible.includes("lyrics") || (visible.includes("status") && preview.statusParts.music !== "off")) && <span>音乐控件会读取本机媒体会话。播放器选择和本地歌词不会随布局分享。</span>}
            {visible.includes("spectrum") && <span>频谱沿用本次运行的音频授权，未授权时不采集。</span>}
            <button onClick={() => {
              apply({ ...preview, composition: preview.composition ?? layout.composition, dockSource: layout.dockSource, group: layout.group, wallpaperProfile: layout.wallpaperProfile, mediaSource: layout.mediaSource });
              setMessage("已应用到此屏。如需恢复，点击「撤销布局」。");
              setSource("");
              setPreview(undefined);
            }}>应用到此屏的「{active}」</button>
          </div>
        </div>}
    </div>}
  </>;
}
