import { FocusPanel } from "../tasks/FocusPanel";
import { WindowDock } from "./WindowDock";
import { readShelf, labelOf, observeShelf } from "../shelf/store";
import { followSize } from "./reflow";
import { useRef, useLayoutEffect, lazy, Suspense, useEffect, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { ArrowUpRight, CheckCheck, Inbox, Layers, Pause, Play, Plus, Search, SkipBack, SkipForward } from "lucide-react";
import type { OrbitItem, LocalTask } from "../../types";
import { presets, widgets, type Layout, type Widget } from "./layout";
import { Spectrum } from "./Spectrum";
import { StatusBar } from "./StatusBar";
import { useProfile } from "./performance";

const Lyrics = lazy(() => import("./Lyrics"));

function Clock({ type }: Pick<Layout, "type">) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer = 0;
    const step = type === "digital" ? 1000 : 60000;
    const update = () => {
      clearTimeout(timer);
      if (document.hidden) return;
      const date = new Date();
      setNow(date);
      timer = window.setTimeout(update, step - date.getTime() % step);
    };
    update();
    document.addEventListener("visibilitychange", update);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", update); };
  }, [type]);
  if (type === "digital") {
    const time = now.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
    const seconds = String(now.getSeconds()).padStart(2, "0");
    return <div className="scene-clock digital desk-time">
      <time dateTime={time + ":" + seconds}>{time}<b>:{seconds}</b></time>
      <small>{now.toLocaleDateString("zh-CN", { month: "long", day: "numeric" })}　{now.toLocaleDateString("zh-CN", { weekday: "long" })}</small>
      <svg viewBox="0 0 72 72" aria-hidden="true" fill="none" stroke="currentColor">
        <circle cx="36" cy="36" r="32" pathLength="60" strokeDasharray=".3 .7" strokeWidth="3" opacity=".5"/>
        <circle cx="36" cy="36" r="32" pathLength="12" strokeDasharray=".07 .93" strokeWidth="6"/>
        <path d="M36 36V21" strokeLinecap="round" strokeWidth="3" transform={`rotate(${now.getHours()*30 + now.getMinutes()/2} 36 36)`}/>
        <path d="M36 36V12" strokeLinecap="round" strokeWidth="2" transform={`rotate(${now.getMinutes()*6} 36 36)`}/>
        <path d="M36 42V9" stroke="#ffc58d" strokeWidth="1.4" transform={`rotate(${now.getSeconds()*6} 36 36)`}/>
        <circle cx="36" cy="36" r="2" fill="currentColor"/>
      </svg>
    </div>;
  }
  if (type === "stack") {
    return <div className="scene-clock stack">
      <strong>{now.toLocaleDateString("en-US", { month: "long" })}</strong>
      <span>{now.toLocaleDateString("en-US", { weekday: "long" })}</span>
      <time>{now.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false })}</time>
      <small>{now.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}</small>
    </div>;
  }
  return <div className={"scene-clock " + type}>
    <span>{now.toLocaleDateString("en-US", { weekday: "long" })}</span>
    <time>{now.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false })}</time>
    <small>{now.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}</small>
  </div>;
}

interface Timeline {
  duration: number;
  position: number;
  measuredAt: number;
  rate: number;
  seekable: boolean;
}

interface Track {
  title: string;
  artist: string;
  source: string;
  preferred: string;
  sources: string[];
  coverEnabled: boolean;
  timeline: Timeline | null;
  playing: boolean;
  previous: boolean;
  toggle: boolean;
  next: boolean;
  error: string | null;
}

function useMediaSession(active: boolean, preferred: string, progress: boolean, cover: boolean, onSources?: (sources: string[]) => void) {
  const [track, setTrack] = useState<Track>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setTrack(previous => active && previous?.preferred === preferred && previous.coverEnabled === cover ? previous : undefined);
    setError("");
    if (!active || !isTauri()) { onSources?.([]); return; }
    let disposed = false;
    let attached = false;
    let previousSources: string[] | undefined;
    const sync = () => {
      const enabled = !disposed && !document.hidden;
      if (attached === enabled) return;
      attached = enabled;
      if (!enabled && !disposed) setTrack(undefined);
      void invoke("media_session", { enabled, preferred, progress, cover, list: !!onSources }).catch(e => { if (!disposed) setError(String(e)); });
    };
    const listener = listen<Track>("orbit://media", ({ payload }) => {
      if (disposed || !attached || payload.preferred !== preferred || (!payload.error && payload.coverEnabled !== cover)) return;
      setTrack(payload);
      if (onSources && (!previousSources || previousSources.length !== payload.sources.length ||
        previousSources.some((id, index) => id !== payload.sources[index]))) {
        previousSources = payload.sources;
        onSources(payload.sources);
      }
      setError("");
    }, { target: getCurrentWebviewWindow().label }).then(off => {
      if (disposed) return off();
      document.addEventListener("visibilitychange", sync);
      sync();
      return off;
    }).catch(e => { if (!disposed) setError(String(e)); });
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", sync);
      sync();
      void listener.then(off => off?.());
    };
  }, [active, preferred, progress, cover, onSources]);
  async function send(action: string, position?: number) {
    if (!track || busy) return;
    setBusy(true);
    setError("");
    const seek = position !== undefined && track.timeline ? {
      position, title: track.title, artist: track.artist, duration: track.timeline.duration
    } : null;
    try { await invoke("media_control", { action, source: track.source, seek }); }
    catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }
  const title = track?.title || (track?.source ? "媒体播放" : preferred ? "等待播放器" : "暂无媒体播放");
  return { title, track, error, send, busy };
}

function playTime(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}

function MusicTimeline({ time, busy, seek }: { time: Timeline; busy: boolean; seek: (ms: number) => void }) {
  const [now, setNow] = useState(Date.now);
  const [draft, setDraft] = useState<number>();
  const profile = useProfile();
  useEffect(() => {
    let timer = 0;
    const tick = () => {
      window.clearTimeout(timer);
      if (document.hidden || !time.rate) return;
      const current = Date.now();
      setNow(current);
      if (time.position + (current - time.measuredAt) * time.rate < time.duration) {
        timer = window.setTimeout(tick, profile === "light" ? 3000 : 1000);
      }
    };
    tick();
    document.addEventListener("visibilitychange", tick);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", tick); };
  }, [time, profile]);
  const value = draft ?? Math.min(time.duration, time.position + Math.max(0, now - time.measuredAt) * time.rate);
  const commit = () => {
    if (draft !== undefined && !busy && time.seekable) seek(draft);
    setDraft(undefined);
  };
  return <div className="scene-timeline">
    <span>{playTime(value)}</span>
    <input type="range" aria-label="播放进度" aria-valuetext={playTime(value) + " / " + playTime(time.duration)}
      disabled={busy || !time.seekable} min={0} max={time.duration} step={Math.min(1000, time.duration)}
      value={value} style={{ "--played": (value / time.duration * 100) + "%" } as CSSProperties}
      onChange={e => setDraft(e.target.valueAsNumber)}
      onPointerUp={commit} onKeyUp={commit} onBlur={() => setDraft(undefined)} onPointerCancel={() => setDraft(undefined)} />
    <span>{playTime(time.duration)}</span>
  </div>;
}

function AlbumCover({ track: { source, title, artist } }: { track: Track }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let disposed = false;
    // Skip intermediate tracks when the user presses Next several times.
    const timer = window.setTimeout(() => {
      void invoke<string | null>("media_cover", { source, title, artist })
        .then(image => { if (!disposed) setSrc(image); })
        .catch(() => { if (!disposed) setSrc(null); });
    }, 180);
    return () => { disposed = true; clearTimeout(timer); };
  }, [source, title, artist]);
  return src ? <img className="scene-album" src={src} width="42" height="42" alt="" decoding="async" onError={() => setSrc(null)} /> : null;
}

function Music({ session, compact = false }: { session: ReturnType<typeof useMediaSession>; compact?: boolean }) {
  const { title, track, error, send, busy } = session;
  if (compact) {
    return <button className="scene-music-toggle" onClick={() => void send(track?.playing ? "pause" : "play")} disabled={busy || !track?.toggle}
      aria-label={track?.playing ? "暂停当前音乐" : "播放当前音乐"} title={error || track?.error || [title, track?.artist].filter(Boolean).join(" · ")}>
      {track?.playing ? <Pause size={14}/> : <Play size={14}/>}<span>{title}</span>
    </button>;
  }
  return <div className="scene-media">
    {track?.coverEnabled && track.source && <AlbumCover key={JSON.stringify([track.source, track.title, track.artist])} track={track} />}
    <div><strong title={isTauri() ? title : "请在 Windows 客户端使用音乐控制"}>{title}</strong>
      <small>{error || track?.error || track?.artist}</small></div>
    {track?.source && <>
      <button aria-label="上一首" disabled={busy || !track.previous} onClick={() => void send("previous")}><SkipBack size={15}/></button>
      <button aria-label={track.playing ? "暂停" : "播放"} disabled={busy || !track.toggle} onClick={() => void send(track.playing ? "pause" : "play")}>
        {track.playing ? <Pause size={17}/> : <Play size={17}/>}</button>
      <button aria-label="下一首" disabled={busy || !track.next} onClick={() => void send("next")}><SkipForward size={15}/></button>
      {track.timeline && <MusicTimeline key={JSON.stringify([track.source, track.title, track.artist, track.timeline.duration])}
        time={track.timeline} busy={busy} seek={ms => void send("seek", ms)} />}
    </>}
  </div>;
}

export type Shortcut = Pick<OrbitItem, "id" | "title" | "icon" | "kind">;
export interface WorkspaceLink { id: string; name: string }
interface Props {
  layout: Layout;
  rightDesk: boolean;
  onSources?: (sources: string[]) => void;
  lyricControls?: HTMLElement | null;
  drag?: (event: PointerEvent<HTMLElement>, id: Widget) => void;
  selected?: Widget | "";
  previewMusic?: boolean;
  selectWidget?: (id: Widget) => void;
  shortcuts: Shortcut[];
  openItem: (id: string) => void;
  renderIcon: (item: Shortcut) => ReactNode;
  search: () => void;
  workspaces: WorkspaceLink[];
  openWorkspaces: () => void;
  launch: (id: string) => void;
  pending: LocalTask[];
  taskCount: number | null;
  openShelf: (id?: string) => void;
  openTasks: (workspace?: string) => void;
  complete: (task: LocalTask) => Promise<unknown>;
  error: string;
  reload: () => void;
  report: (error: unknown) => void;
}

function shelfFiles() {
  try {
    return readShelf().filter(entry => entry.type === "path").slice(0, 4)
      .map(entry => ({ id: entry.id, name: labelOf(entry) }));
  } catch { return null; }
}

function ShelfWidget({ open }: { open: Props["openShelf"] }) {
  const [files, setFiles] = useState(shelfFiles);
  useEffect(() => observeShelf(() => setFiles(shelfFiles())), []);
  return <div className="scene-list">
    <button onClick={() => open()}><Inbox size={16}/><strong>暂存架</strong><ArrowUpRight size={15}/></button>
    {!files?.length && <button onClick={() => open()}><Plus size={15}/>{!files ? "无法读取，打开查看" : "添加文件或随记"}</button>}
    {files?.map(file => <button key={file.id} onClick={() => open(file.id)}>
      <span className="desk-item-name" title={file.name}>{file.name}</span>
    </button>)}
  </div>;
}

export function FixedStatus({ layout, open }: { layout: Layout; open: (action: string) => void }) {
  const session = useMediaSession(layout.statusParts.music !== "off", layout.mediaSource, false, false);
  return <StatusBar parts={layout.statusParts} wide music={<Music session={session} compact/>}
    search={() => open("search")} openShelf={() => open("shelf")}
    openTasks={() => open("tasks")} openWorkspaces={() => open("workspaces")}/>;
}

export function Widgets(props: Props) {
  const { layout, drag, rightDesk } = props;
  const first = layout.layers.find(id => layout.positions[id].enabled);
  const anchor = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const host = anchor.current?.parentElement;
    if (layout.responsive && host) return followSize(host, layout);
  }, [layout, first]);
  const stack = !layout.responsive && rightDesk && (["clock", "tasks", "workspaces"] as const).every(id => {
    const saved = layout.positions[id], initial = presets["右侧工作台"].positions[id];
    return saved.x === initial.x && saved.y === initial.y && !saved.locked;
  });
  const [saving, setSaving] = useState(false);
  const [pickedTask, setPickedTask] = useState<string>();
  const showFocus = layout.positions.focus.enabled;
  const owner = (task: LocalTask) => !task.workspaceId ? "未分组" :
    props.workspaces.find(ws=>ws.id===task.workspaceId)?.name ?? "工作区 " + task.workspaceId.slice(-4);
  const visibleTasks = layout.positions.tasks.enabled ? props.pending.slice(0,4) : [];
  const showOwner = visibleTasks.some(t=>t.workspaceId!==visibleTasks[0]?.workspaceId);
  let nextTask: LocalTask | undefined;
  if (showFocus && pickedTask === undefined) {
    try {
      const workspace = localStorage.getItem("orbitstart.workspace.last.v1");
      const pin = workspace && localStorage.getItem("orbitstart.workspace.next.v1." + workspace);
      nextTask = visibleTasks.find(t=>t.workspaceId===workspace && t.id===pin);
    } catch { /* Free focus when local preferences are unavailable. */ }
  }
  const focusTask = visibleTasks.find(t=>t.id===pickedTask) ?? nextTask;
  const progress = layout.positions.media.enabled || layout.positions.lyrics.enabled;
  const session = useMediaSession(progress ||
    (layout.positions.status.enabled && layout.statusParts.music !== "off"),
    layout.mediaSource, progress, layout.positions.media.enabled && layout.showCover, props.onSources);
  const sample = props.previewMusic && !session.track?.source && !session.error && !session.track?.error;
  const content: Record<Widget, ReactNode> = {
    clock: <Clock type={layout.type}/>,
    focus: <FocusPanel tasks={visibleTasks} preferredId={focusTask?.id} workspaces={props.workspaces}
      openTasks={()=>props.openTasks(focusTask?.workspaceId ?? undefined)}
      clearTask={()=>setPickedTask("")}/>,
    shelf: <ShelfWidget open={props.openShelf}/>,
    media: sample ? <div className="scene-media sample-track" aria-label="播放样式示例">
      <i aria-hidden="true"/><div><strong>潮汐</strong><small>样式示例 · 未在播放</small></div>
      <SkipBack size={15}/><Play size={17}/><SkipForward size={15}/>
    </div> : <Music session={session}/>,
    lyrics: sample ? <div className="scene-lyrics">远山在潮声中醒来</div> : <Suspense fallback={<div className="scene-lyrics">加载歌词…</div>}>
      <Lyrics title={session.track?.title ?? ""} artist={session.track?.artist ?? ""}
        time={session.track?.timeline} controls={props.lyricControls} />
    </Suspense>,
    spectrum: sample ? <div className="scene-spectrum" aria-label="频谱样式示例">
      {layout.spectrumStyle==="line" ? <svg viewBox="0 0 480 72" width="100%" aria-hidden="true">
        <polyline fill="none" stroke="currentColor" strokeWidth="1.8"
          points={Array.from({length:241},(_,i)=>[i*2,36+Math.sin(i*.23)*Math.cos(i*.48)*Math.pow(Math.sin(i*.057),6)*27].join(",")).join(" ")}/>
      </svg> : <div className="sample-bars" data-style={layout.spectrumStyle}>{Array.from({length:64},(_,i)=>
        <i key={i} style={{height:(8+Math.abs(Math.sin(i*.21)*Math.cos(i*1.77))*74)+"%",animationDelay:(-i*.17)+"s"}}/>)}</div>}
    </div> : <Spectrum style={layout.spectrumStyle} color={layout.positions.spectrum.color ?? layout.foreground}/>,
    status: <StatusBar parts={layout.statusParts} wide={layout.statusWide} music={<Music session={session} compact/>} openShelf={props.openShelf} search={props.search} openTasks={props.openTasks} openWorkspaces={props.openWorkspaces}/>,
    dock: <div className="scene-dock">
      <button title="搜索" aria-label="搜索" onClick={props.search}><Search size={23}/></button>
      {layout.dockSource === "windows" ? <WindowDock limit={layout.dockLimit} report={props.report}/> : props.shortcuts.map(item => {
        const same = props.shortcuts.filter(other=>other.icon===item.icon);
        const fallback = same.length>1 && !item.icon.startsWith("data:") && !item.icon.startsWith("orbit-icon:");
        const words = Array.from(item.title.trim());
        const unique = words.findIndex((letter,i)=>same.every(other=>other.id===item.id || Array.from(other.title.trim())[i]!==letter));
        const mark = unique>=0 ? words[unique] : String(same.indexOf(item)+1);
        return <button title={item.title} key={item.id} aria-label={item.title} data-name={item.title}
          onClick={() => props.openItem(item.id)}>{fallback ? <b className="dock-letter">{mark.toUpperCase()}</b> : props.renderIcon(item)}</button>;
      })}
      {layout.dockSource !== "windows" && !props.shortcuts.length && <small>{layout.dockSource === "recent" ? "暂无启动记录" : layout.dockSource === "favorites" ? "暂无收藏" : "暂无资源"}</small>}
    </div>,
    workspaces: <div className="scene-list"><button onClick={() => props.openWorkspaces()}><Layers size={16}/><strong>工作区</strong><ArrowUpRight size={15}/></button>
      {props.workspaces.slice(0, 4).map(ws => <div className="desk-workspace" key={ws.id}>
        <button aria-label={"启动 " + ws.name} title="直接启动工作区" onClick={() => props.launch(ws.id)}><Play size={13}/></button>
        <button title={ws.name + " · 查看关联任务与下一步"} onClick={() => props.openTasks(ws.id)}>
          <span className="desk-item-name">{ws.name}</span>
        </button>
      </div>)}
      {!props.workspaces.length && <button onClick={() => props.openWorkspaces()}><Plus size={15}/>管理工作区</button>}
    </div>,
    tasks: <div className="scene-list" aria-busy={props.taskCount === null && !props.error}>
      <button onClick={() => props.openTasks()}>
        <CheckCheck size={17}/><strong>任务清单</strong><span className="desk-count">{props.taskCount}</span><ArrowUpRight size={15}/>
      </button>
      {props.error ? <button onClick={props.reload}>加载失败，重试</button> :
        props.taskCount === 0 && <button onClick={() => props.openTasks()}><Plus size={15}/>添加任务</button>}
      {visibleTasks.map(task => <div key={task.id} className="desk-todo">
        <input type="checkbox" aria-label={"完成 "+task.title+(showOwner ? " · "+owner(task) : "")} checked={false} disabled={saving} onChange={async () => {
          setSaving(true);
          try { await props.complete(task); }
          catch (e) { props.report(e); }
          finally { setSaving(false); props.reload(); }
        }} />
        <button type="button" aria-pressed={showFocus ? focusTask?.id===task.id : undefined}
          aria-label={task.title + (showOwner ? " · "+owner(task) : "")}
          title={task.title + " · " + owner(task) + (showFocus ? " · 选作下次专注任务" : " · 查看任务")}
          onClick={()=>showFocus ? setPickedTask(task.id===focusTask?.id ? "" : task.id) :
            props.openTasks(task.workspaceId ?? undefined)}>
          <span>{task.title}</span>
          {showOwner && <small>{owner(task)}</small>}{focusTask?.id===task.id && <Play size={12}/>}
        </button>
      </div>)}
    </div>
  };
  return <>{layout.layers.map(id => {
    const { enabled, x, y, locked, scale, panel, color } = layout.positions[id];
    if (!enabled) return null;
    const quiet = !drag && layout.quietMedia;
    const resting = quiet && (id === "media" || id === "lyrics") && !session.track?.source &&
      !session.error && !session.track?.error;
    const hide = !drag && ((id === "dock" && layout.hideDock) || (id === "status" && layout.hideStatus));
    const dockStyle = id === "dock" ? layout.dockStyle : undefined;
    const framed = dockStyle && dockStyle !== "auto" ? dockStyle === "glass" : (panel ?? layout.panel);
    return <section key={id} ref={id === first ? anchor : undefined} aria-label={widgets[id]} data-locked={locked || undefined} data-wide={id === "status" && layout.statusWide || undefined}
      data-quiet={quiet || undefined} data-resting={resting || undefined}
      data-dock={dockStyle} data-clear={layout.panelOpacity === 0 || undefined}
      data-stack={stack && (id === "clock" || id === "tasks" || id === "workspaces") || undefined}
      data-widget={id} data-responsive={layout.responsive || undefined} tabIndex={drag ? 0 : undefined} data-selected={drag && props.selected === id || undefined}
      onFocus={drag ? e => {
        // Lyrics controls live in the editor portal, outside this widget.
        if (e.target === e.currentTarget) props.selectWidget?.(id);
      } : undefined}
      className={`scene-widget scene-${id}-box${framed ? " framed" : ""}${hide ? " hides" : ""}`}
      style={{ left: `var(--auto-x, ${x}%)`, top: `var(--auto-y, ${y}%)`,
        transform: `translate(calc(-1 * var(--auto-x, ${x}%)),calc(-1 * var(--auto-y, ${y}%)))`, color: color ?? layout.foreground,
        "--panel-alpha": layout.panelOpacity / 100, "--zoom": scale ?? layout.scale } as CSSProperties}
      onPointerDown={e => drag?.(e, id)}>
      <div ref={node => { if (node) node.inert = !!drag; }}>{content[id]}</div>
    </section>;
  })}</>;
}
