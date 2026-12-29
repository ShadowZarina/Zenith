import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ReactFlow,
  ViewportPortal,
  useReactFlow,
  useViewport,
} from "@xyflow/react";
import { ArrowUp, Link2, Maximize2, Minus, Plus, Trash2 } from "lucide-react";
import { CanvasActions } from "./canvas-context.js";
import { ConnectionEdge } from "./ConnectionEdge.jsx";
import { EdgeQuickCard } from "./EdgeQuickCard.jsx";
import { StarNode } from "./StarNode.jsx";
import { usePrototypeGraph } from "./usePrototypeGraph.js";
import {
  STAR_HEIGHT,
  STAR_WIDTH,
  createFlowNodes,
  getStarCenter,
  updateMeasurements,
} from "./flow-nodes.js";
import { getCanvasAriaLabels, handleStarKeyboardActivation } from "./canvas-accessibility.js";

const nodeTypes = { star: StarNode };
const edgeTypes = { connection: ConnectionEdge };

const OVERLAY_GUARD_SELECTOR =
  ".edge-tab, .zoom-pill, .node-toolbar, .ctx-menu, .edge-menu, .connect-chip, .edge-card, .canvas-banner, .canvas-state-overlay";

function SystemBackdrop() {
  return (
    <div className="canvas-backdrop-layer" data-sprite-slot="backdrop" aria-hidden="true">
      <svg
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
        style={{ width: "100%", height: "100%", display: "block" }}
      >
        <defs>
          <radialGradient id="sys-astrolabe-wash" cx="8%" cy="10%" r="42%">
            <stop offset="0%" stopColor="rgba(124,192,181,0.10)" />
            <stop offset="48%" stopColor="rgba(146,102,186,0.065)" />
            <stop offset="100%" stopColor="rgba(19,21,32,0)" />
          </radialGradient>
          <radialGradient id="sys-nexus-wash" cx="92%" cy="84%" r="36%">
            <stop offset="0%" stopColor="rgba(201,107,124,0.09)" />
            <stop offset="55%" stopColor="rgba(96,134,206,0.045)" />
            <stop offset="100%" stopColor="rgba(19,21,32,0)" />
          </radialGradient>
        </defs>
        <rect width="1440" height="900" fill="url(#sys-astrolabe-wash)" />
        <rect width="1440" height="900" fill="url(#sys-nexus-wash)" />
        <circle cx="-10" cy="-20" r="290" fill="none" stroke="rgba(186,198,232,0.07)" strokeWidth="1" />
        <circle cx="-10" cy="-20" r="322" fill="none" stroke="rgba(124,192,181,0.055)" strokeWidth="0.9" strokeDasharray="3 9" />
        <circle cx="1460" cy="910" r="330" fill="none" stroke="rgba(201,107,124,0.07)" strokeWidth="1" />
        <g fontFamily="JetBrains Mono, ui-monospace, monospace" fontSize="9.5" letterSpacing="0.09em" fill="rgba(196,204,230,0.18)">
          <text x="165" y="114">CYG-04</text>
          <text x="1266" y="106">HEX-07</text>
        </g>
      </svg>
    </div>
  );
}

function CanvasZoomBar({ fitViewSignal = 0 }) {
  const { zoomIn, zoomOut, zoomTo, fitView } = useReactFlow();
  const { zoom } = useViewport();
  const lastSignal = useRef(fitViewSignal);

  useEffect(() => {
    if (fitViewSignal && fitViewSignal !== lastSignal.current) {
      lastSignal.current = fitViewSignal;
      fitView({ padding: 0.25, duration: 220 });
    }
  }, [fitViewSignal, fitView]);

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
        title="Reset zoom"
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
        onClick={() => fitView({ padding: 0.25, duration: 220 })}
      >
        <Maximize2 size={11} strokeWidth={1.5} aria-hidden="true" />
      </button>
    </div>
  );
}

export function selectDraggedStarNode(node, selectStar, closeMenu, { isConnecting = false } = {}) {
  closeMenu?.();
  if (!isConnecting && node?.id) {
    selectStar?.(node.id, { openMobileSheet: false });
  }
}

export function CanvasPrototype({
  graph,
  dispatchGraph,
  system,
  navigationContext,
  canEdit,
  renderStarInspector,
  minimalChrome = false,
  selectedStar,
  onSelectStar,
  selectedEdge,
  onSelectEdge,
  onClearSelection,
  onAddStar,
  onRenameStar,
  onRemoveStar,
  onInspectEntity,
  getStarColor,
  showInspectInToolbar = false,
  hideNodeToolbar = false,
  hideLevelHint = false,
  openEdgeCardOnSelect,
  onMessage,
  onMoveCommit,
  onZoomOut,
  zoomOutLabel,
  fitViewSignal = 0,
  connectRequest = null,
  onConnectModeChange,
  overlayChildren = null,
}) {
  const [isShaking, setIsShaking] = useState(false);
  const shakeTimerRef = useRef(null);

  const triggerShake = useCallback(() => {
    setIsShaking(false);
    window.clearTimeout(shakeTimerRef.current);
    window.requestAnimationFrame(() => {
      setIsShaking(true);
      shakeTimerRef.current = window.setTimeout(() => setIsShaking(false), 340);
    });
  }, []);

  useEffect(() => () => window.clearTimeout(shakeTimerRef.current), []);

  const state = usePrototypeGraph(graph, dispatchGraph, canEdit, {
    selectedStar,
    onSelectStar,
    selectedEdge,
    onSelectEdge,
    onClearSelection,
    onAddStar,
    onRenameStar,
    onRemoveStar,
    onInspectEntity,
    getStarColor,
    showInspectInToolbar,
    hideNodeToolbar,
    onMessage,
    onBlockedAction: triggerShake,
    onConnectModeChange,
    openEdgeCardOnSelect,
  });

  const flow = useRef(null);
  const canvas = useRef(null);
  const lastConnectNonce = useRef(null);
  const [pointer, setPointer] = useState(null);
  const [menu, setMenu] = useState(null);
  const [ripples, setRipples] = useState([]);
  const [measurements, setMeasurements] = useState({});

  const source = state.graph.stars.find((star) => star.id === state.connectingFrom);
  const sourceCenter = source ? getStarCenter(source, measurements[source.id]) : null;
  const card = state.graph.connections.find((edge) => edge.id === state.cardEdge);
  const cardTarget = state.graph.stars.find((star) => star.id === card?.target);

  useEffect(() => {
    if (!connectRequest?.starId) return;
    const nonce = connectRequest.nonce ?? connectRequest.id ?? connectRequest.starId;
    if (nonce === lastConnectNonce.current) return;
    lastConnectNonce.current = nonce;
    state.actions.startConnection(connectRequest.starId);
  }, [connectRequest, state.actions]);

  useEffect(() => {
    if (!menu) return undefined;
    const handleOutside = (event) => {
      if (event.target.closest?.(".ctx-menu, .edge-menu")) return;
      setMenu(null);
    };
    window.addEventListener("pointerdown", handleOutside);
    return () => window.removeEventListener("pointerdown", handleOutside);
  }, [menu]);

  const nodes = useMemo(
    () => createFlowNodes(
      state.graph.stars,
      measurements,
      state.selectedStar,
      state.connectingFrom,
    ),
    [state.graph.stars, measurements, state.selectedStar, state.connectingFrom],
  );

  const edges = useMemo(() => state.graph.connections.map((edge) => {
    const isIncident = Boolean(
      state.selectedStar && (edge.source === state.selectedStar || edge.target === state.selectedStar),
    );
    return {
      ...edge,
      type: "connection",
      selected: edge.id === state.selectedEdge,
      sourceHandle: "out",
      targetHandle: "in",
      reconnectable: false,
      zIndex: 0,
      data: { isIncident },
      ariaLabel: `${state.graph.stars.find((star) => star.id === edge.source)?.name ?? "Star"} connected to ${state.graph.stars.find((star) => star.id === edge.target)?.name ?? "Star"}`,
    };
  }), [state.graph.connections, state.graph.stars, state.selectedEdge, state.selectedStar]);

  function starName(id) {
    return state.graph.stars.find((star) => star.id === id)?.name ?? "Star";
  }

  function spawnRipple(x, y) {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setRipples((current) => [...current, { id, x, y }]);
  }

  function removeRipple(id) {
    setRipples((current) => current.filter((item) => item.id !== id));
  }

  const handleNodeChanges = useCallback((changes) => {
    setMeasurements((current) => updateMeasurements(current, changes));
    if (!canEdit) return;
    const positions = changes.flatMap((change) =>
      change.type === "position" && change.position
        ? [{ id: change.id, position: change.position }]
        : []);
    if (positions.length) state.dispatch({ type: "move", positions });
  }, [canEdit, state.dispatch]);

  function addStarAtViewportCenter() {
    if (!canEdit || !onAddStar || !flow.current || !canvas.current) return;
    const rect = canvas.current.getBoundingClientRect();
    const center = flow.current.screenToFlowPosition({
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    });
    const position = {
      x: Math.round(center.x - STAR_WIDTH / 2),
      y: Math.round(center.y - STAR_HEIGHT / 2),
    };
    onAddStar({ position });
    spawnRipple(rect.width / 2, rect.height / 2);
  }

  function handleKeys(event) {
    if (event.defaultPrevented) return;
    if (event.key === "Escape") {
      event.preventDefault();
      state.clearSelection();
      setPointer(null);
      setMenu(null);
      canvas.current?.focus();
      return;
    }
    const target = event.target;
    if (target.closest?.("input, textarea, select, button, [contenteditable='true']")) return;
    if (canEdit && (event.key === "Delete" || event.key === "Backspace")) {
      if (state.selectedEdge) {
        event.preventDefault();
        state.actions.removeConnection(state.selectedEdge);
        setMenu(null);
        return;
      }
      if (state.selectedStar && onRemoveStar) {
        event.preventDefault();
        state.actions.removeStar?.(state.selectedStar);
        setMenu(null);
        return;
      }
    }
    if (
      canEdit &&
      onAddStar &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey &&
      (event.key === "n" || event.key === "N")
    ) {
      event.preventDefault();
      addStarAtViewportCenter();
      setMenu(null);
    }
  }

  function handleStarActivation(event) {
    handleStarKeyboardActivation(event, (id) => {
      setMenu(null);
      state.selectStar(id);
    });
  }

  function handlePaneDoubleClick(event) {
    if (
      event.target.closest?.(
        ".star-node, .react-flow__node, .edge-pill, .edge-tab, .node-toolbar, .zoom-pill, .ctx-menu, .edge-menu, .edge-card, .connect-chip, .canvas-banner, .canvas-state-overlay, button",
      )
    ) {
      return;
    }
    if (!canEdit || !onAddStar || !flow.current || !canvas.current) return;
    const rect = canvas.current.getBoundingClientRect();
    const rawPos = flow.current.screenToFlowPosition({ x: event.clientX, y: event.clientY });
    const position = {
      x: Math.round(rawPos.x - STAR_WIDTH / 2),
      y: Math.round(rawPos.y - STAR_HEIGHT / 2),
    };
    onAddStar({ position });
    spawnRipple(event.clientX - rect.left, event.clientY - rect.top);
    setMenu(null);
  }

  function clampMenuCoords(clientX, clientY, menuWidth, menuHeight) {
    const rect = canvas.current?.getBoundingClientRect();
    if (!rect) return null;
    return {
      x: Math.max(8, Math.min(clientX - rect.left, Math.max(8, rect.width - menuWidth))),
      y: Math.max(8, Math.min(clientY - rect.top, Math.max(8, rect.height - menuHeight))),
    };
  }

  const resolvedZoomOutLabel = zoomOutLabel || navigationContext?.galaxy?.name || "galaxy";

  const canvasBody = (
    <CanvasActions.Provider value={state.actions}>
      <div
        ref={canvas}
        className={`${minimalChrome ? "canvas-wrap" : "canvas"}${source ? " is-connecting" : ""}`}
        tabIndex={0}
        aria-label={`${system.name} star system canvas`}
        onKeyDownCapture={minimalChrome ? handleStarActivation : undefined}
        onKeyDown={minimalChrome ? handleKeys : undefined}
        onPointerDown={(event) => {
          if (event.target.closest?.(OVERLAY_GUARD_SELECTOR)) return;
        }}
        onPointerMove={(event) => {
          if (event.target.closest?.(OVERLAY_GUARD_SELECTOR)) return;
          if (source && flow.current) {
            setPointer(flow.current.screenToFlowPosition({ x: event.clientX, y: event.clientY }));
          }
        }}
        onPointerLeave={() => setPointer(null)}
        onDoubleClick={handlePaneDoubleClick}
      >
        <SystemBackdrop />

        {!hideLevelHint && !source && (
          <span className="level-hint">STAR SYSTEM · {system.name}</span>
        )}

        {source && (
          <div className={`connect-chip${isShaking ? " is-shaking" : ""}`} role="status">
            <span className="pill-dot sky" aria-hidden="true" />
            <span>
              Click another star to link from <strong>{source.name}</strong>
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ height: "24px", color: "var(--accent-aurora)" }}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                state.actions.cancelConnection();
                setPointer(null);
              }}
            >
              Cancel
            </button>
          </div>
        )}

        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onInit={(instance) => { flow.current = instance; }}
          onNodesChange={handleNodeChanges}
          onNodeClick={(_, node) => { setMenu(null); state.selectStar(node.id); }}
          onEdgeClick={(_, edge) => { setMenu(null); state.selectEdge(edge.id); }}
          onEdgeDoubleClick={(_, edge) => { setMenu(null); state.openEdgeCard(edge.id); }}
          onEdgesChange={(changes) => {
            const selected = changes.find((change) => change.type === "select" && change.selected);
            if (selected && selected.id !== state.selectedEdge) {
              setMenu(null);
              state.selectEdge(selected.id);
            }
          }}
          onEdgeContextMenu={(event, edge) => {
            event.preventDefault();
            state.selectEdge(edge.id);
            if (!canEdit) return;
            const coords = clampMenuCoords(event.clientX, event.clientY, 180, 52);
            if (coords) setMenu({ kind: "edge", id: edge.id, ...coords });
          }}
          onPaneContextMenu={(event) => {
            event.preventDefault();
            if (!flow.current) return;
            const coords = clampMenuCoords(event.clientX, event.clientY, 212, 148);
            const rawPos = flow.current.screenToFlowPosition({ x: event.clientX, y: event.clientY });
            const flowPosition = {
              x: Math.round(rawPos.x - STAR_WIDTH / 2),
              y: Math.round(rawPos.y - STAR_HEIGHT / 2),
            };
            if (coords) setMenu({ kind: "pane", ...coords, flowPosition });
          }}
          onPaneClick={() => { state.clearSelection(); setMenu(null); }}
          onMoveStart={() => setMenu(null)}
          onNodeDragStart={(_, node) => selectDraggedStarNode(
            node,
            state.selectStar,
            () => setMenu(null),
            { isConnecting: Boolean(source) },
          )}
          onNodeDragStop={() => { if (canEdit) onMoveCommit?.(); }}
          nodesDraggable={canEdit}
          nodesConnectable={false}
          edgesReconnectable={false}
          deleteKeyCode={null}
          zoomOnDoubleClick={!canEdit || !onAddStar}
          ariaLabelConfig={getCanvasAriaLabels(canEdit)}
          elevateEdgesOnSelect={false}
          colorMode="dark"
          fitView
          fitViewOptions={{ padding: 0.25 }}
          minZoom={0.25}
          maxZoom={2}
        >
          <CanvasZoomBar fitViewSignal={fitViewSignal} />

          {sourceCenter && pointer && (
            <ViewportPortal>
              <svg className="connection-preview" aria-hidden="true">
                <line
                  x1={sourceCenter.x}
                  y1={sourceCenter.y}
                  x2={pointer.x}
                  y2={pointer.y}
                />
              </svg>
            </ViewportPortal>
          )}

          {card && cardTarget && (
            <EdgeQuickCard
              key={card.id}
              edge={card}
              sourceName={starName(card.source)}
              targetStar={cardTarget}
              canEdit={canEdit}
              onSave={({ label, tags }) => {
                if (!canEdit) return;
                state.dispatch({ type: "update-connection", id: card.id, label, tags });
                state.closeCard();
                canvas.current?.focus();
              }}
              onClose={() => {
                state.closeCard();
                canvas.current?.focus();
              }}
              onRemove={() => {
                state.actions.removeConnection(card.id);
                setMenu(null);
                canvas.current?.focus();
              }}
            />
          )}
        </ReactFlow>

        {ripples.map((ripple) => (
          <span
            key={ripple.id}
            className="ripple-ring"
            style={{ left: ripple.x, top: ripple.y, zIndex: 10 }}
            aria-hidden="true"
            onAnimationEnd={() => removeRipple(ripple.id)}
          />
        ))}

        {menu?.kind === "edge" && canEdit && (
          <div
            className="ctx-menu"
            role="menu"
            aria-label="Connection actions"
            style={{ position: "absolute", left: menu.x, top: menu.y, zIndex: "var(--z-popover)" }}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              role="menuitem"
              className="is-danger"
              autoFocus
              style={{ color: "var(--accent-rose)" }}
              onClick={() => {
                state.actions.removeConnection(menu.id);
                setMenu(null);
                canvas.current?.focus();
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: "7px" }}>
                <Trash2 size={13} strokeWidth={1.5} aria-hidden="true" />
                <span>Delete link</span>
              </span>
            </button>
          </div>
        )}

        {menu?.kind === "pane" && (
          <div
            className="ctx-menu"
            role="menu"
            aria-label="Canvas actions"
            style={{ position: "absolute", left: menu.x, top: menu.y, zIndex: "var(--z-popover)" }}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
          >
            {canEdit && onAddStar && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const pos = menu.flowPosition;
                  const rx = menu.x;
                  const ry = menu.y;
                  setMenu(null);
                  onAddStar({ position: pos });
                  spawnRipple(rx, ry);
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: "7px" }}>
                  <Plus size={13} strokeWidth={1.5} aria-hidden="true" />
                  <span>Add star here</span>
                </span>
              </button>
            )}

            {canEdit && state.selectedStar && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const starId = state.selectedStar;
                  setMenu(null);
                  state.actions.startConnection(starId);
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: "7px" }}>
                  <Link2 size={13} strokeWidth={1.5} aria-hidden="true" />
                  <span>Connect mode</span>
                </span>
              </button>
            )}

            {((canEdit && onAddStar) || (canEdit && state.selectedStar)) && (
              <div className="ctx-sep" role="separator" />
            )}

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenu(null);
                flow.current?.fitView({ padding: 0.25, duration: 220 });
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: "7px" }}>
                <Maximize2 size={12} strokeWidth={1.5} aria-hidden="true" />
                <span>Fit view</span>
              </span>
            </button>

            {onZoomOut && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenu(null);
                  onZoomOut();
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: "7px" }}>
                  <ArrowUp size={13} strokeWidth={1.5} aria-hidden="true" />
                  <span>Zoom out to {resolvedZoomOutLabel}</span>
                </span>
              </button>
            )}
          </div>
        )}

        {overlayChildren}
      </div>
    </CanvasActions.Provider>
  );

  if (minimalChrome) {
    return canvasBody;
  }

  return (
    <section
      className="prototype-shell"
      aria-label={`${system.name} star system`}
      onKeyDownCapture={handleStarActivation}
      onKeyDown={handleKeys}
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b p-3">
        <div>
          <h2 className="font-semibold">{system.name}</h2>
          <p className="text-sm mt-1">
            {navigationContext.universe.name} / {navigationContext.galaxy.name} / {system.name}
          </p>
        </div>
      </header>
      <div className="flex flex-wrap items-center gap-3 border-b px-3 py-2" aria-label="Canvas information">
        <span>{state.graph.stars.length} stars</span>
        <span>{state.graph.connections.length} links</span>
        <span>{state.constellations.length} constellations</span>
        {source && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => { state.clearSelection(); setPointer(null); }}
          >
            Cancel connection
          </button>
        )}
      </div>
      {canvasBody}
      <footer className="border-t px-3 py-2 text-sm">
        <p role="status" aria-live="polite">{state.message}</p>
        <p className="mt-1">
          {canEdit
            ? "Drag stars to move them. Select a link to edit its name and tags or delete it."
            : "Viewer preview: select stars and links, pan or zoom to explore."}{" "}
          Isolated stars are not constellations.
        </p>
        {renderStarInspector?.(state.graph.stars.find((star) => star.id === state.selectedStar) ?? null)}
      </footer>
    </section>
  );
}
