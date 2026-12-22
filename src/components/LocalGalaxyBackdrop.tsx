import { memo, type CSSProperties } from "react";
import { localGalaxyAssets } from "../theme/localGalaxyAssets";

export { localGalaxyAssets };
export const galaxyAssetVars = {
  "--asset-divider-glow": `url("${localGalaxyAssets.effects.dividerGlow.src}")`,
  "--asset-search-edge": `url("${localGalaxyAssets.effects.searchEdge.src}")`,
  "--asset-active-tab-glow": `url("${localGalaxyAssets.effects.activeTabGlow.src}")`,
  "--asset-cyan-glow": `url("${localGalaxyAssets.effects.cyanGlow.src}")`,
  "--asset-gold-glow": `url("${localGalaxyAssets.effects.goldGlow.src}")`,
  "--asset-radar": `url("${localGalaxyAssets.ornaments.radar.src}")`,
  "--asset-compass-star": `url("${localGalaxyAssets.ornaments.compass.src}")`,
  "--asset-log-texture": `url("${localGalaxyAssets.textures.logs.src}")`,
  "--asset-settings-star-map": `url("${localGalaxyAssets.ornaments.settingsStarMap.src}")`,
  "--asset-scan-orbit": `url("${localGalaxyAssets.ornaments.scanOrbit.src}")`,
  "--asset-astrolabe": `url("${localGalaxyAssets.ornaments.astrolabe.src}")`,
  "--asset-panel-corner": `url("${localGalaxyAssets.frames.corner.src}")`
} as CSSProperties;

interface LocalGalaxyBackdropProps {
  singleLayer?: boolean;
  mainOpacity?: number;
  nebulaOpacity?: number;
  starOpacity?: number;
  topGlowOpacity?: number;
  orbitOpacity?: number;
  showOrbitLayer?: boolean;
  continuous?: boolean;
}

export const LocalGalaxyBackdrop = memo(function LocalGalaxyBackdrop({
  singleLayer = false,
  mainOpacity = 0.82,
  nebulaOpacity = 0.16,
  starOpacity = 0.16,
  topGlowOpacity = 0.14,
  orbitOpacity = 0.08,
  showOrbitLayer = true,
  continuous = false
}: LocalGalaxyBackdropProps) {
  return (
    <div
      className="local-galaxy-backdrop"
      aria-hidden="true"
      data-motion-continuous={continuous ? "" : undefined}
    >
      <img
        className="galaxy-layer galaxy-layer-main"
        src={localGalaxyAssets.backgrounds.main.src}
        alt=""
        decoding="async"
        draggable={false}
        style={{ opacity: mainOpacity }}
      />
      {!singleLayer && <>
      <img
        className="galaxy-layer galaxy-layer-nebula"
        src={localGalaxyAssets.backgrounds.nebula.src}
        alt=""
        decoding="async"
        draggable={false}
        style={{ opacity: nebulaOpacity }}
      />
      <img
        className="galaxy-layer galaxy-layer-stars"
        src={localGalaxyAssets.textures.stars.src}
        alt=""
        decoding="async"
        draggable={false}
        style={{ opacity: starOpacity }}
      />
      <img
        className="galaxy-layer galaxy-layer-top-flow"
        src={localGalaxyAssets.effects.topFlow.src}
        alt=""
        decoding="async"
        draggable={false}
        style={{ opacity: topGlowOpacity }}
      />
      {showOrbitLayer && (
        <img
          className="galaxy-layer galaxy-layer-orbit"
          src={localGalaxyAssets.ornaments.orbit.src}
          alt=""
          decoding="async"
          draggable={false}
          style={{ opacity: orbitOpacity }}
        />
      )}
      </>}
    </div>
  );
});
