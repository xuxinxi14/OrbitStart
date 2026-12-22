import { widgetIds, type Layout } from "./layout";
import { profiles, type Profile } from "./performance";

// Describe work implied by the configuration, without polling a second time
// or presenting unmeasured memory estimates as live readings.
export function ComponentCost({ layout, fixed, profile }: { layout: Layout; fixed: boolean; profile: Profile }) {
  const { positions: p, statusParts: parts } = layout;
  const count = widgetIds.filter(id => p[id].enabled).length;
  const { fps, sampleMs } = profiles[profile];
  const metrics = p.status.enabled && [parts.cpu, parts.ram, parts.battery].some(zone => zone !== "off");
  const media = p.media.enabled || p.lyrics.enabled || (p.status.enabled && parts.music !== "off");
  const windows = p.dock.enabled && layout.dockSource === "windows";
  if (!count) return null;
  return <details className="scene-cost">
    <summary>此屏常驻开销 · {count} 个组件 · {fixed ? 2 : 1} 个窗口{p.spectrum.enabled ? " · 音频分析需授权" : ""}</summary>
    <ul>
      <li>常驻组件共用一个窗口。{fixed ? "固定状态栏另开一个窗口，切回悬浮可释放。" : "切换布局会复用桌面窗口。"}预览时主窗口也会绘制组件。</li>
      {p.spectrum.enabled && <li>频谱授权后分析系统声音，绘制上限为每秒 {fps} 帧。多屏共用音频分析。</li>}
      {media && <li>监听 Windows 播放器。{p.media.enabled && layout.showCover && "切歌时额外读取封面。"}{p.lyrics.enabled && "歌词跟随播放进度刷新。"}</li>}
      {metrics && <li>系统指标每 {sampleMs / 1000} 秒采样一次，隐藏 CPU、内存和电量可停止采样。</li>}
      {windows && <li>每 {Math.max(2, sampleMs / 1000)} 秒读取运行中的窗口，最多显示 {layout.dockLimit} 项。</li>}
      {p.clock.enabled && <li>时钟按{layout.type === "digital" ? "秒" : "分钟"}更新。</li>}
      <li>{layout.avoidFullscreen ? "其他应用全屏时暂停此屏组件。" : "其他应用全屏时仍运行此屏组件。"}实际刷新频率可能随电源状态降低。</li>
    </ul>
  </details>;
}
