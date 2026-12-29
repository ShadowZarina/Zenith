import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ReactFlow,
  useReactFlow,
  useViewport,
} from "@xyflow/react";
import { ArrowUp, LayoutGrid, Maximize2, Minus, Plus } from "lucide-react";
import { updateMeasurements } from "../canvas-prototype/flow-nodes.js";
import { CosmosCardNode } from "./CosmosCardNode.jsx";
import {
  COSMOS_CARD_WIDTH,
  getDefaultCosmosPosition,
  loadCosmosLayout,
  resetCosmosLayoutScope,
  saveCosmosLayout,
} from "./cosmos-layout.js";
import { ZoomWarpLayer } from "./ZoomWarpLayer.jsx";

const cosmosNodeTypes = { cosmos: CosmosCardNode };
const EMPTY_EDGES = [];
const COSMOS_CARD_STYLE = { width: COSMOS_CARD_WIDTH };
const FIT_VIEW_OPTIONS = { padding: 0.28 };
const OVERLAY_GUARD_SELECTOR = ".edge-tab, .zoom-pill, .ctx-menu, .canvas-banner, .canvas-state-overlay";

function getElementOrigin(element) {
  const host = element?.closest?.(".canvas-wrap");
  if (!element || !host) return { xPct: 50, yPct: 50 };
  const hostRect = host.getBoundingClientRect();
  const rect = element.getBoundingClientRect();
  if (hostRect.width <= 0 || hostRect.height <= 0) return { xPct: 50, yPct: 50 };
  const xPct = ((rect.left + rect.width / 2 - hostRect.left) / hostRect.width) * 100;
  const yPct = ((rect.top + rect.height / 2 - hostRect.top) / hostRect.height) * 100;
  return {
    xPct: Math.max(0, Math.min(100, xPct)),
    yPct: Math.max(0, Math.min(100, yPct)),
  };
}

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

function CosmosZoomBar({ fitSignal = 0 }) {
  const { zoomIn, zoomOut, zoomTo, fitView } = useReactFlow();
  const { zoom } = useViewport();
  const lastSignalRef = useRef(fitSignal);

  useEffect(() => {
    if (fitSignal && fitSignal !== lastSignalRef.current) {
      lastSignalRef.current = fitSignal;
      fitView({ padding: 0.28, duration: 220 });
    }
  }, [fitSignal, fitView]);

  return (
    <div
      className="zoom-pill nodrag nopan nowheel"
      role="group"
      aria-label="Canvas zoom controls"
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      <button
        type="button"
        aria-label="Zoom out"
        title="Zoom out"
        onClick={() => zoomOut({ duration: 180 })}
      >
        <Minus size={12} strokeWidth={1.5} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="zoom-readout"
        aria-label="Reset zoom to 100%"
        title="Reset zoom to 100%"
        onClick={() => zoomTo(1, { duration: 180 })}
      >
        {Math.round(zoom * 100)}%
      </button>
      <button
        type="button"
        aria-label="Zoom in"
        title="Zoom in"
        onClick={() => zoomIn({ duration: 180 })}
      >
        <Plus size={12} strokeWidth={1.5} aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label="Fit view"
        title="Fit view"
        onClick={() => fitView({ padding: 0.28, duration: 220 })}
      >
        <Maximize2 size={12} strokeWidth={1.5} aria-hidden="true" />
      </button>
    </div>
  );
}

export function selectDraggedCosmosNode(node, selectItem, closeMenu) {
  if (node?.id) {
    selectItem?.(node.id, { openMobileSheet: false });
    return;
  }
  closeMenu?.();
}

/**
 * Spatial React Flow stage for Universe (Galaxy cards) and Galaxy (Star system cards).
 * Cards are freely movable (cosmetic localStorage layout per universe); connections
 * are intentionally disabled on outer levels.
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
  systemCountsByGalaxy = null,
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
  const universeId = universe?.id ?? null;
  const scopeKey = isGalaxyLevel ? "systems" : "galaxies";
  const levelKey = isGalaxyLevel
    ? `galaxy:${activeGalaxy?.id ?? "none"}`
    : `universe:${universeId ?? "root"}`;
  const levelLabel = isGalaxyLevel
    ? `GALAXY · ${activeGalaxy?.name ?? "Galaxy"}`
    : `UNIVERSE · ${universe?.name ?? "Universe"}`;

  const wrapRef = useRef(null);
  const [layout, setLayout] = useState(() => loadCosmosLayout(universeId));
  const [dragPositions, setDragPositions] = useState({});
  const [measurements, setMeasurements] = useState({});
  const [menu, setMenu] = useState(null);
  const [fitSignal, setFitSignal] = useState(0);

  useEffect(() => {
    setLayout(loadCosmosLayout(universeId));
    setDragPositions({});
  }, [universeId]);

  useEffect(() => {
    setDragPositions({});
    setMeasurements({});
    setMenu(null);
  }, [levelKey]);

  useEffect(() => {
    if (!menu) return undefined;
    const handlePointerDown = (event) => {
      if (event.target.closest?.(".ctx-menu")) return;
      setMenu(null);
    };
    const handleKeyDown = (event) => {
      if (event.key === "Escape") setMenu(null);
    };
    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [menu]);

  const countSystemsFor = useCallback((galaxy) => {
    if (typeof systemCountsByGalaxy?.[galaxy.id] === "number") {
      return systemCountsByGalaxy[galaxy.id];
    }
    if (Array.isArray(galaxy.systems)) return galaxy.systems.length;
    return systems.filter((sys) => sys.galaxyId === galaxy.id).length;
  }, [systemCountsByGalaxy, systems]);

  const countStarsFor = useCallback((galaxy) => {
    if (typeof starCountsByGalaxy?.[galaxy.id] === "number") {
      return starCountsByGalaxy[galaxy.id];
    }
    if (Array.isArray(galaxy.systems)) {
      return galaxy.systems.reduce((sum, sys) => {
        if (Array.isArray(sys.stars)) return sum + sys.stars.length;
        return sum + (starCountsBySystem?.[sys.id] ?? 0);
      }, 0);
    }
    if (starCountsBySystem) {
      return systems
        .filter((sys) => sys.galaxyId === galaxy.id)
        .reduce((sum, sys) => sum + (starCountsBySystem[sys.id] ?? 0), 0);
    }
    return null;
  }, [starCountsByGalaxy, starCountsBySystem, systems]);

  const handleSelectItem = useCallback((id, options) => {
    setMenu(null);
    if (isGalaxyLevel) onSelectSystem?.(id, options);
    else onSelectGalaxy?.(id, options);
  }, [isGalaxyLevel, onSelectGalaxy, onSelectSystem]);

  const handleEnterItem = useCallback((id, origin) => {
    setMenu(null);
    if (isGalaxyLevel) onEnterSystem?.(id, origin);
    else onEnterGalaxy?.(id, origin);
  }, [isGalaxyLevel, onEnterGalaxy, onEnterSystem]);

  const items = isGalaxyLevel ? systems : galaxies;

  const nodes = useMemo(() => {
    const savedScope = layout[scopeKey] ?? {};
    return items.map((item, index) => {
      const position = dragPositions[item.id]
        ?? savedScope[item.id]
        ?? getDefaultCosmosPosition(index, items.length);

      if (isGalaxyLevel) {
        const starCount =
          typeof starCountsBySystem?.[item.id] === "number"
            ? starCountsBySystem[item.id]
            : Array.isArray(item.stars)
              ? item.stars.length
              : null;
        const linkCount =
          typeof linkCountsBySystem?.[item.id] === "number"
            ? linkCountsBySystem[item.id]
            : Array.isArray(item.connections)
              ? item.connections.length
              : Array.isArray(item.links)
                ? item.links.length
                : null;
        const revision =
          typeof revisionsBySystem?.[item.id] === "number"
            ? revisionsBySystem[item.id]
            : typeof item.revision === "number"
              ? item.revision
              : typeof item.rev === "number"
                ? item.rev
                : null;
        const metaParts = [];
        if (starCount !== null) metaParts.push(`${starCount} ${starCount === 1 ? "star" : "stars"}`);
        if (linkCount !== null) metaParts.push(`${linkCount} ${linkCount === 1 ? "link" : "links"}`);
        const metaText = metaParts.join(" · ") || "Empty";
        const isSelected = item.id === selectedSystemId;

        return {
          id: item.id,
          type: "cosmos",
          position,
          selected: isSelected,
          ariaLabel: `Star system ${item.name}, ${metaText}. Drag to rearrange locally, double-click or press Enter to open.`,
          domAttributes: { "data-cosmos-id": item.id },
          style: COSMOS_CARD_STYLE,
          measured: measurements[item.id],
          data: {
            kind: "system",
            index,
            title: item.name,
            color: item.color,
            isDefault: Boolean(item.isDefault),
            revision,
            metaText,
            isSelected,
            onSelect: handleSelectItem,
            onEnter: handleEnterItem,
          },
        };
      }

      const systemCount = countSystemsFor(item);
      const starCount = countStarsFor(item);
      const metaText = starCount === null
        ? `${systemCount} sys`
        : `${systemCount} sys · ${starCount} ${starCount === 1 ? "star" : "stars"}`;
      const isSelected = item.id === selectedGalaxyId;

      return {
        id: item.id,
        type: "cosmos",
        position,
        selected: isSelected,
        ariaLabel: `Galaxy ${item.name}, ${metaText}. Drag to rearrange locally, double-click or press Enter to open.`,
        domAttributes: { "data-cosmos-id": item.id },
        style: COSMOS_CARD_STYLE,
        measured: measurements[item.id],
        data: {
          kind: "galaxy",
          index,
          title: item.name,
          color: item.color,
          metaText,
          isSelected,
          onSelect: handleSelectItem,
          onEnter: handleEnterItem,
        },
      };
    });
  }, [
    countStarsFor,
    countSystemsFor,
    dragPositions,
    handleEnterItem,
    handleSelectItem,
    isGalaxyLevel,
    items,
    layout,
    linkCountsBySystem,
    measurements,
    revisionsBySystem,
    scopeKey,
    selectedGalaxyId,
    selectedSystemId,
    starCountsBySystem,
  ]);

  const handleNodesChange = useCallback((changes) => {
    setMeasurements((current) => updateMeasurements(current, changes));
    const positionChanges = changes.filter((change) => change.type === "position" && change.position);
    if (!positionChanges.length) return;
    setDragPositions((current) => {
      const next = { ...current };
      for (const change of positionChanges) {
        next[change.id] = { x: change.position.x, y: change.position.y };
      }
      return next;
    });
  }, []);

  const handleNodeDragStop = useCallback((_, node) => {
    if (!node?.id || !node?.position) return;
    const rounded = { x: Math.round(node.position.x), y: Math.round(node.position.y) };
    setLayout((current) => {
      const next = {
        ...current,
        [scopeKey]: {
          ...current[scopeKey],
          [node.id]: rounded,
        },
      };
      saveCosmosLayout(universeId, next);
      return next;
    });
    setDragPositions((current) => {
      if (!(node.id in current)) return current;
      const next = { ...current };
      delete next[node.id];
      return next;
    });
  }, [scopeKey, universeId]);

  const handleResetLayout = useCallback(() => {
    setMenu(null);
    const ids = items.map((item) => item.id);
    setDragPositions({});
    setLayout((current) => {
      const next = resetCosmosLayoutScope(current, canvasLevel, ids);
      saveCosmosLayout(universeId, next);
      return next;
    });
    setFitSignal((n) => n + 1);
  }, [canvasLevel, items, universeId]);

  function handlePaneContextMenu(event) {
    if (event.target.closest?.(OVERLAY_GUARD_SELECTOR)) return;
    event.preventDefault();
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect) return;
    setMenu({
      x: Math.max(8, Math.min(event.clientX - rect.left, Math.max(8, rect.width - 216))),
      y: Math.max(8, Math.min(event.clientY - rect.top, Math.max(8, rect.height - 140))),
    });
  }

  function handleKeyDownCapture(event) {
    if (event.defaultPrevented || (event.key !== "Enter" && event.key !== " ")) return;
    const cosmosId = event.target?.getAttribute?.("data-cosmos-id");
    if (!cosmosId) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    if (event.key === "Enter") {
      handleEnterItem(cosmosId, getElementOrigin(event.target));
    } else {
      handleSelectItem(cosmosId);
    }
  }

  const flowContent = (
    <ReactFlow
      key={levelKey}
      nodes={nodes}
      edges={EMPTY_EDGES}
      nodeTypes={cosmosNodeTypes}
      onNodesChange={handleNodesChange}
      onNodeClick={(_, node) => handleSelectItem(node.id)}
      onNodeDragStart={(_, node) => selectDraggedCosmosNode(node, handleSelectItem, () => setMenu(null))}
      onNodeDragStop={handleNodeDragStop}
      onPaneClick={() => {
        setMenu(null);
        onClearSelection?.();
      }}
      onPaneContextMenu={handlePaneContextMenu}
      onMoveStart={() => setMenu(null)}
      nodesDraggable
      nodesConnectable={false}
      edgesReconnectable={false}
      deleteKeyCode={null}
      elevateNodesOnSelect={false}
      colorMode="dark"
      fitView
      fitViewOptions={FIT_VIEW_OPTIONS}
      minZoom={0.35}
      maxZoom={2}
    >
      <CosmosZoomBar fitSignal={fitSignal} />
    </ReactFlow>
  );

  return (
    <div
      ref={wrapRef}
      className="canvas-wrap"
      aria-label={isGalaxyLevel ? `${activeGalaxy?.name ?? "Galaxy"} star systems` : `${universe?.name ?? "Universe"} galaxies`}
      onKeyDownCapture={handleKeyDownCapture}
      onPointerDownCapture={(event) => {
        if (event.target.closest?.(OVERLAY_GUARD_SELECTOR)) {
          event.stopPropagation();
        }
      }}
    >
      <CosmosBackdrop />

      {!hideLevelHint && <span className="level-hint">{levelLabel}</span>}

      {disableInnerWarp ? flowContent : (
        <ZoomWarpLayer levelKey={levelKey} direction={warpDirection} origin={warpOrigin}>
          {flowContent}
        </ZoomWarpLayer>
      )}

      {menu && (
        <div
          className="ctx-menu"
          role="menu"
          aria-label={isGalaxyLevel ? "Galaxy actions" : "Universe actions"}
          style={{ left: menu.x, top: menu.y }}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
        >
          {canEdit && (isGalaxyLevel ? onAddSystem : onAddGalaxy) && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenu(null);
                if (isGalaxyLevel) onAddSystem?.();
                else onAddGalaxy?.();
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: "7px" }}>
                <Plus size={13} strokeWidth={1.5} aria-hidden="true" />
                <span>{isGalaxyLevel ? "Add star system" : "Add galaxy"}</span>
              </span>
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenu(null);
              setFitSignal((n) => n + 1);
            }}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: "7px" }}>
              <Maximize2 size={13} strokeWidth={1.5} aria-hidden="true" />
              <span>Fit view</span>
            </span>
          </button>
          <button type="button" role="menuitem" onClick={handleResetLayout}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "7px" }}>
              <LayoutGrid size={13} strokeWidth={1.5} aria-hidden="true" />
              <span>Reset layout</span>
            </span>
          </button>
          {isGalaxyLevel && onZoomOutToUniverse && (
            <>
              <div className="ctx-sep" role="separator" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenu(null);
                  onZoomOutToUniverse();
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: "7px" }}>
                  <ArrowUp size={13} strokeWidth={1.5} aria-hidden="true" />
                  <span>Zoom out to universe</span>
                </span>
              </button>
            </>
          )}
        </div>
      )}

      {overlayChildren}
    </div>
  );
}
