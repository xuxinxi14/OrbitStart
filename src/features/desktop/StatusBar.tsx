import { Fragment, useEffect, useState, type ReactNode } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { statusKeys, type StatusParts } from "./layout";
import { Briefcase, Inbox, ListChecks, Search } from "lucide-react";
import { profiles, useProfile } from "./performance";

interface Sample { idle: number; total: number; ram: number; battery: number | null; constrained: boolean }
interface Props {
  search: () => void;
  openTasks: () => void;
  openWorkspaces: () => void;
  openShelf: () => void;
  music: ReactNode;
  parts: StatusParts;
  wide: boolean;
}

export function StatusBar({ search, openTasks, openWorkspaces, openShelf, music, parts, wide }: Props) {
  const profile = useProfile();
  const [now, setNow] = useState(() => new Date());
  const [sample, setSample] = useState<{ cpu?: number; ram: number; battery: number | null }>();
  const metrics = parts.cpu !== "off" || parts.ram !== "off" || parts.battery !== "off";
  const clock = parts.time !== "off" || parts.date !== "off";
  useEffect(() => {
    if (!metrics && !clock) return;
    let timer = 0;
    let revision = 0;
    let previous: Sample | undefined;
    const poll = async () => {
      const current = ++revision;
      clearTimeout(timer);
      if (document.hidden) { previous = undefined; return; }
      if (clock) setNow(new Date());
      if (metrics && isTauri()) {
        try {
          const result = await invoke<Sample>("desktop_system_sample");
          if (revision !== current) return;
          const cpu = previous && result.total > previous.total
            ? Math.round(100 * (1 - (result.idle - previous.idle) / (result.total - previous.total))) : undefined;
          previous = result;
          setSample({ cpu: cpu == null ? undefined : Math.max(0, Math.min(100, cpu)), ram: result.ram, battery: result.battery });
        } catch {
          if (revision !== current) return;
          previous = undefined;
          setSample(undefined);
        }
      }
      const interval = profiles[previous?.constrained ? "light" : profile].sampleMs;
      timer = window.setTimeout(poll, previous ? interval : 60000 - Date.now() % 60000);
    };
    document.addEventListener("visibilitychange", poll);
    void poll();
    return () => {
      revision++;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [profile, metrics, clock]);

  const content: Record<keyof StatusParts, ReactNode> = {
    search: <button aria-label="搜索资源" onClick={search}><Search size={15}/></button>,
    workspaces: <button aria-label="管理工作区" onClick={() => openWorkspaces()}><Briefcase size={15}/></button>,
    tasks: <button aria-label="打开任务清单" onClick={() => openTasks()}><ListChecks size={15}/></button>,
    shelf: <button aria-label="打开暂存架" onClick={() => openShelf()}><Inbox size={15}/></button>,
    music,
    cpu: <span className="desk-metric">CPU <b>{sample?.cpu == null ? "—" : sample.cpu + "%"}</b></span>,
    ram: <span className="desk-metric">内存 <b>{sample ? sample.ram + "%" : "—"}</b></span>,
    battery: sample?.battery == null && statusKeys.some(id => id !== "battery" && parts[id] !== "off")
      ? null : <span>电量 {sample?.battery == null ? "—" : sample.battery + "%"}</span>,
    date: <span>{now.toLocaleDateString("zh-CN", { month: "long", day: "numeric", weekday: "short" })}</span>,
    time: <time>{now.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false })}</time>
  };
  return <div className={wide ? "scene-status wide" : "scene-status"}>
    {(["left", "center", "right"] as const).map(zone => {
      const ids = statusKeys.filter(id => parts[id] === zone && content[id]);
      return !wide && !ids.length ? null : <div className={"status-zone " + zone} key={zone}>
        {ids.map(id => <Fragment key={id}>{content[id]}</Fragment>)}
      </div>;
    })}
  </div>;
}
