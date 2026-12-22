import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";

interface Props {
  profile: string;
  setProfile: (name: string) => void;
}

export function WallpaperControls({ profile, setProfile }: Props) {
  const [open, setOpen] = useState(false);
  const [path, setPath] = useState("");
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);

  async function detect() {
    setBusy(true);
    setPath("");
    setFeedback("");
    try {
      const exe = await invoke<string | null>("wallpaper_engine_path");
      if (exe) setPath(exe);
      else setFeedback("未找到运行中的 Wallpaper Engine，请先启动它。仅识别 wallpaper_engine 目录。");
    } catch (e) { setFeedback(String(e)); }
    finally { setBusy(false); }
  }

  async function send(action: "pause" | "play" | "openProfile") {
    setBusy(true);
    try {
      await invoke("wallpaper_engine_control", { expected: path, action, profile });
      setFeedback("已发送指令，请在桌面查看结果。");
    } catch (e) { setFeedback(String(e)); }
    finally { setBusy(false); }
  }

  return <>
    <button aria-expanded={open} onClick={() => {
      setOpen(!open);
      if (!open) void detect();
    }}>Wallpaper Engine {open ? "−" : "+"}</button>
    {open && <div className="scene-wallpaper">
      <button disabled={busy} onClick={() => void detect()}>重新检测</button>
      {path && <>
        <span>请核对路径，操作将影响所有屏幕</span>
        <code>{path}</code>
        <button disabled={busy} onClick={() => void send("pause")}>暂停壁纸</button>
        <button disabled={busy} onClick={() => void send("play")}>播放壁纸</button>
        <input aria-label="Wallpaper Engine 配置名称" placeholder="已保存的配置名称" value={profile}
          maxLength={128} onChange={e => setProfile(e.target.value)}/>
        <button disabled={busy || !profile.trim()} onClick={() => void send("openProfile")}>应用配置</button>
      </>}
      {feedback && <span role="status">{feedback}</span>}
    </div>}
  </>;
}
