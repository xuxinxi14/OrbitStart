import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { localLyrics, lyricAt, lyricsChanged, parseLyrics, songKey, type LyricSheet } from "./lyricStore";

interface Props {
  title: string;
  artist: string;
  time?: { duration: number; position: number; rate: number; measuredAt: number } | null;
  controls?: HTMLElement | null;
}

export default function Lyrics({ title, artist, time, controls }: Props) {
  const key = songKey(title, artist);
  const [record, setRecord] = useState<{ key: string; sheet: LyricSheet | null }>();
  const sheet = record?.key === key ? record.sheet : null;
  const [line, setLine] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const channel = useRef<BroadcastChannel>();
  const fileFor = useRef("");
  const version = useRef(0);
  useEffect(() => {
    setConfirm(false);
    setMessage("");
    setRecord(undefined);
    if (!key) return;
    const refresh = async () => {
      const id = ++version.current;
      try {
        const sheet = await localLyrics(key);
        if (id === version.current) setRecord({ key, sheet });
      } catch (e) { if (id === version.current) setMessage("无法读取本地歌词 · " + String(e)); }
    };
    void refresh();
    const events = new BroadcastChannel(lyricsChanged);
    channel.current = events;
    events.onmessage = refresh;
    return () => {
      version.current++;
      events.close();
      channel.current = undefined;
    };
  }, [key]);

  useEffect(() => {
    if (!sheet || !time) { setLine(""); return; }
    let timer = 0;
    const sync = () => {
      clearTimeout(timer);
      if (document.hidden) return;
      const position = time.position + Math.max(0, Date.now() - time.measuredAt) * time.rate;
      if (position >= time.duration) { setLine(""); return; }
      const { text, delay } = lyricAt(sheet, position);
      setLine(text);
      if (time.rate > 0) {
        const remaining = time.duration - position;
        timer = window.setTimeout(sync, Math.max(16, Math.ceil(Math.min(remaining, delay ?? remaining) / time.rate)));
      }
    };
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", sync); };
  }, [sheet, time]);

  async function save(next: File | LyricSheet | null) {
    if (busy || !key) return;
    const id = ++version.current;
    setBusy(true);
    setMessage("");
    setConfirm(false);
    try {
      const value = next instanceof File ? await parseLyrics(next) : next;
      if (id !== version.current) return;
      const result = await localLyrics(key, value);
      if (id === version.current) setRecord({ key, sheet: result });
      // Other layers reload only their current track. No lyrics or file paths in the event.
      channel.current?.postMessage(null);
    } catch (e) { if (id === version.current) setMessage(String(e)); }
    finally { setBusy(false); }
  }
  const adjust = (adjustment: number) => { if (sheet) void save({ ...sheet, adjustment }); };
  return <>
    <div className="scene-lyrics">
      {sheet && time ? line || "　" : title || "等待播放"}
    </div>
    {controls && createPortal(<div className="scene-adjust lyric-controls" onPointerDown={e => e.stopPropagation()}>
      <span title={title + " · " + artist}>{title || "请先播放歌曲，再关联本地歌词"}</span>
      {key && <>
        <label className="scene-upload">{sheet ? "替换 LRC" : "关联 LRC"}
          <input aria-label="关联当前曲目的歌词" type="file" accept=".lrc" disabled={busy}
            onClick={() => { fileFor.current = key; }}
            onChange={e => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (fileFor.current !== key) setMessage("已切换曲目，请重新选择歌词");
              else if (file) void save(file);
            }} />
        </label>
        {!time && <span>播放器未提供时间轴，暂时仅显示歌名</span>}
        {sheet && <>
          <button disabled={busy || sheet.adjustment >= 30000} onClick={() => adjust(sheet.adjustment + 250)}>提前 0.25 秒</button>
          <button disabled={busy || sheet.adjustment <= -30000} onClick={() => adjust(sheet.adjustment - 250)}>延后 0.25 秒</button>
          <button title="恢复歌词文件原有偏移" disabled={busy || sheet.adjustment === 0} onClick={() => adjust(0)}>
            {sheet.adjustment === 0 ? "原始时间" : (sheet.adjustment > 0 ? "已提前 " : "已延后 ") + Math.abs(sheet.adjustment) / 1000 + " 秒 · 复位"}
          </button>
          <button disabled={busy} onClick={() => confirm ? void save(null) : setConfirm(true)}>{confirm ? "确认移除本地歌词" : "移除歌词"}</button>
          {confirm && <button onClick={() => setConfirm(false)}>取消</button>}
        </>}
      </>}
      {message && <span role="alert">{message}</span>}
    </div>, controls)}
  </>;
}
