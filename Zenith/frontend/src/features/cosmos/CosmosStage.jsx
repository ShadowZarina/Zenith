import { GalaxyCardGrid } from "./GalaxyCardGrid.jsx";
import { SystemCardGrid } from "./SystemCardGrid.jsx";
import { ZoomWarpLayer } from "./ZoomWarpLayer.jsx";

function CosmosBackdrop() {
  return (
    <div className="canvas-backdrop-layer" data-sprite-slot="backdrop" aria-hidden="true">
      <svg
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
        style={{ width: "100%", height: "100%", display: "block" }}
      >
        <defs>
          <radialGradient id="cosmos-astrolabe-wash" cx="8%" cy="10%" r="42%">
            <stop offset="0%" stopColor="rgba(124,192,181,0.11)" />
            <stop offset="48%" stopColor="rgba(146,102,186,0.07)" />
            <stop offset="100%" stopColor="rgba(19,21,32,0)" />
          </radialGradient>
          <radialGradient id="cosmos-nexus-wash" cx="92%" cy="84%" r="36%">
            <stop offset="0%" stopColor="rgba(201,107,124,0.10)" />
            <stop offset="55%" stopColor="rgba(96,134,206,0.05)" />
            <stop offset="100%" stopColor="rgba(19,21,32,0)" />
          </radialGradient>
        </defs>
        <rect width="1440" height="900" fill="url(#cosmos-astrolabe-wash)" />
        <rect width="1440" height="900" fill="url(#cosmos-nexus-wash)" />
        <circle cx="-10" cy="-20" r="290" fill="none" stroke="rgba(186,198,232,0.08)" strokeWidth="1" />
        <circle cx="-10" cy="-20" r="322" fill="none" stroke="rgba(124,192,181,0.06)" strokeWidth="0.9" strokeDasharray="3 9" />
        <circle cx="1460" cy="910" r="330" fill="none" stroke="rgba(201,107,124,0.08)" strokeWidth="1" />
        <g stroke="rgba(186,198,232,0.11)" strokeWidth="0.9" fill="none">
          <path d="M72 190 L165 132 L248 228 L190 356" />
          <path d="M1185 170 L1278 124 L1360 220" />
        </g>
        <path d="M190 356 L248 228" stroke="rgba(201,107,124,0.28)" strokeWidth="1.1" fill="none" />
        <g fontFamily="JetBrains Mono, ui-monospace, monospace" fontSize="9.5" letterSpacing="0.09em" fill="rgba(196,204,230,0.2)">
          <text x="165" y="114">CYG-04</text>
          <text x="1266" y="106">HEX-07</text>
        </g>
      </svg>
    </div>
  );
}

/**
 * Unified outer-level stage for Universe (galaxies) and Galaxy (star systems).
 */
export function CosmosStage({
  canvasLevel,
  universe = null,
  galaxies = [],
  activeGalaxy = null,
  systems = [],
  selectedGalaxyId = null,
  selectedSystemId = null,
  starCountsByGalaxy = null,
  starCountsBySystem = null,
  linkCountsBySystem = null,
  revisionsBySystem = null,
  warpDirection = null,
  warpOrigin = null,
  disableInnerWarp = false,
  canEdit = false,
  hideLevelHint = false,
  onSelectGalaxy,
  onEnterGalaxy,
  onAddGalaxy,
  onSelectSystem,
  onEnterSystem,
  onAddSystem,
  onZoomOutToUniverse,
  onClearSelection,
  overlayChildren = null,
}) {
  const isGalaxyLevel = canvasLevel === "galaxy";
  const levelKey = isGalaxyLevel
    ? `galaxy:${activeGalaxy?.id ?? "none"}`
    : `universe:${universe?.id ?? "root"}`;
  const levelLabel = isGalaxyLevel
    ? `GALAXY · ${activeGalaxy?.name ?? "Galaxy"}`
    : `UNIVERSE · ${universe?.name ?? "Universe"}`;

  function handleBackgroundClick(event) {
    if (event.target.closest?.(".cosmos-card, .ctx-menu, .edge-tab, .canvas-banner, .canvas-state-overlay, button")) {
      return;
    }
    onClearSelection?.();
  }

  return (
    <div
      className="canvas-wrap"
      style={{ cursor: "default" }}
      aria-label={isGalaxyLevel ? `${activeGalaxy?.name ?? "Galaxy"} star systems` : `${universe?.name ?? "Universe"} galaxies`}
      onClick={handleBackgroundClick}
    >
      <CosmosBackdrop />

      {!hideLevelHint && <span className="level-hint">{levelLabel}</span>}

      {disableInnerWarp ? (
        isGalaxyLevel ? (
          <SystemCardGrid
            galaxy={activeGalaxy}
            systems={systems}
            selectedSystemId={selectedSystemId}
            starCountsBySystem={starCountsBySystem}
            linkCountsBySystem={linkCountsBySystem}
            revisionsBySystem={revisionsBySystem}
            canEdit={canEdit}
            onSelectSystem={onSelectSystem}
            onEnterSystem={onEnterSystem}
            onAddSystem={onAddSystem}
            onZoomOutToUniverse={onZoomOutToUniverse}
          />
        ) : (
          <GalaxyCardGrid
            galaxies={galaxies}
            systems={systems}
            selectedGalaxyId={selectedGalaxyId}
            starCountsByGalaxy={starCountsByGalaxy}
            starCountsBySystem={starCountsBySystem}
            canEdit={canEdit}
            onSelectGalaxy={onSelectGalaxy}
            onEnterGalaxy={onEnterGalaxy}
            onAddGalaxy={onAddGalaxy}
          />
        )
      ) : (
        <ZoomWarpLayer levelKey={levelKey} direction={warpDirection} origin={warpOrigin}>
          {isGalaxyLevel ? (
            <SystemCardGrid
              galaxy={activeGalaxy}
              systems={systems}
              selectedSystemId={selectedSystemId}
              starCountsBySystem={starCountsBySystem}
              linkCountsBySystem={linkCountsBySystem}
              revisionsBySystem={revisionsBySystem}
              canEdit={canEdit}
              onSelectSystem={onSelectSystem}
              onEnterSystem={onEnterSystem}
              onAddSystem={onAddSystem}
              onZoomOutToUniverse={onZoomOutToUniverse}
            />
          ) : (
            <GalaxyCardGrid
              galaxies={galaxies}
              systems={systems}
              selectedGalaxyId={selectedGalaxyId}
              starCountsByGalaxy={starCountsByGalaxy}
              starCountsBySystem={starCountsBySystem}
              canEdit={canEdit}
              onSelectGalaxy={onSelectGalaxy}
              onEnterGalaxy={onEnterGalaxy}
              onAddGalaxy={onAddGalaxy}
            />
          )}
        </ZoomWarpLayer>
      )}

      {overlayChildren}
    </div>
  );
}
