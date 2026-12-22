import { RotateCcw } from "lucide-react";
import { clockStyles, dockStyles, spectrumStyles, type Layout, type Preset } from "./layout";

interface Props {
  layout: Layout;
  base: Preset;
  composition: Preset;
  update: (patch: Partial<Layout>) => void;
  reset: () => void;
  background: boolean;
  toggleSpectrum: (enabled: boolean) => void;
}

function Options<K extends string>({ title, options, value, choose }: {
  title: string; options: Record<K, string>; value: K; choose: (key: K) => void;
}) {
  return <div className="desk-options" role="group" aria-label={title}>
    {(Object.keys(options) as K[]).map(key => <button key={key} aria-pressed={value === key}
      onClick={() => choose(key)}>{options[key]}</button>)}
  </div>;
}

export function WidgetStyle({ id, layout, update }: Pick<Props, "layout" | "update"> & { id: "clock" | "dock" | "spectrum" }) {
  if (id === "clock") return <Options title="时钟样式" options={clockStyles} value={layout.type} choose={type => update({ type })}/>;
  if (id === "dock") return <Options title="启动栏外观" options={dockStyles} value={layout.dockStyle} choose={dockStyle => update({ dockStyle })}/>;
  return <Options title="频谱样式" options={spectrumStyles} value={layout.spectrumStyle} choose={spectrumStyle => update({ spectrumStyle })}/>;
}

export function AppearancePanel({ layout, base, composition, update, reset, background, toggleSpectrum }: Props) {
  const spectrum = layout.positions.spectrum;
  return <div className="desk-appearance" aria-label="布局外观">
    <header><strong>布局外观</strong>
      <button title="恢复当前布局的组件和外观，保留本地壁纸、数据来源和工作区联动" onClick={reset}>
        <RotateCcw size={13}/>恢复预设
      </button>
    </header>
    <section>
      <span>时钟排版</span>
      <WidgetStyle id="clock" layout={layout} update={update}/>
      <label>整体前景色<span>{layout.foreground.toUpperCase()}</span>
        <input type="color" value={layout.foreground} onChange={e => update({ foreground: e.target.value })}/>
      </label>
      <label>组件底板<input type="checkbox" checked={layout.panel} onChange={e => update({ panel: e.target.checked })}/></label>
      <label>底板透明度<input type="range" min="0" max="100" value={100 - layout.panelOpacity}
        onChange={e => update({ panelOpacity: 100 - Number(e.target.value) })}/><output>{100 - layout.panelOpacity}%</output></label>
    </section>
    <section>
      <span>启动栏外观</span>
      <WidgetStyle id="dock" layout={layout} update={update}/>
      <label>音乐频谱<input type="checkbox" checked={spectrum.enabled}
        onChange={e => toggleSpectrum(e.target.checked)}/></label>
      <WidgetStyle id="spectrum" layout={layout} update={update}/>
      {spectrum.enabled && <small>系统音频需在 Windows 客户端的「联动」中授权。</small>}
    </section>
    <section>
      <label>布局动效<input type="checkbox" checked={layout.effects} onChange={e => update({ effects: e.target.checked })}/></label>
      {(composition === "顶部手写" || composition === "左侧纵列") &&
        <label>预览插画{background && <small>本地壁纸优先</small>}
          <input type="checkbox" checked={layout.illustration} onChange={e => update({ illustration: e.target.checked })}/>
        </label>}
      <small>恢复目标为「{base}」。单独设置的颜色和底板优先。可在「布局」中另存副本。</small>
    </section>
  </div>;
}
