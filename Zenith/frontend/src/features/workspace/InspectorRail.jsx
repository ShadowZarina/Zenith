import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Check,
  Link2,
  PanelRightClose,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { LIMITS } from "../../api/index.js";
import { Button, TagCombobox } from "../../components/ui/index.js";
import { getConstellations } from "../canvas-prototype/graph/graph.js";
import { getSystemCounts } from "../../app/session-state.js";
import {
  SHORTCUT_LEGEND,
  SWATCH_META,
  collectUniverseTags,
} from "./constants.js";

function useIsMobileViewport(mobilePreview) {
  const [matches, setMatches] = useState(() => {
    if (typeof window === "undefined" || !window.matchMedia) return false;
    return window.matchMedia("(max-width: 768px)").matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return undefined;
    const mq = window.matchMedia("(max-width: 768px)");
    const onChange = (event) => setMatches(event.matches);
    setMatches(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  return Boolean(mobilePreview || matches);
}

function stopCanvasPointer(event) {
  event.stopPropagation();
}

function getUnloadedSystemHint(loadState, isViewingActiveSystem) {
  if (isViewingActiveSystem && loadState === "loading") {
    return "Loading stars and connections…";
  }
  if (isViewingActiveSystem && loadState === "error") {
    return "Could not load this star system yet — use Retry on the canvas to try again.";
  }
  return "Snapshot not loaded yet — open this system to load its stars and connections.";
}

export function resolveInspectorSelection({
  canvasLevel = "universe",
  activeGalaxy = null,
  activeSystem = null,
  selectedStar = null,
  selectedConnection = null,
  selectedGalaxy = null,
  selectedSystem = null,
} = {}) {
  const isViewingSelectedGalaxy = Boolean(
    selectedGalaxy
    && (canvasLevel === "galaxy" || canvasLevel === "system")
    && selectedGalaxy.id === activeGalaxy?.id,
  );
  const isViewingSelectedSystem = Boolean(
    selectedSystem
    && canvasLevel === "system"
    && selectedSystem.id === activeSystem?.id,
  );
  const showSelectedGalaxyCard = Boolean(
    !selectedStar && !selectedConnection && selectedGalaxy && !isViewingSelectedGalaxy,
  );
  const showSelectedSystemCard = Boolean(
    !selectedStar && !selectedConnection && !showSelectedGalaxyCard && selectedSystem && !isViewingSelectedSystem,
  );
  const hasSelection = Boolean(
    selectedStar || selectedConnection || showSelectedGalaxyCard || showSelectedSystemCard,
  );
  const headerTitle = selectedStar
    ? selectedStar.name
    : selectedConnection
      ? "Connection"
      : showSelectedGalaxyCard
        ? selectedGalaxy.name
        : showSelectedSystemCard
          ? selectedSystem.name
          : "Inspector";

  return {
    showSelectedGalaxyCard,
    showSelectedSystemCard,
    hasSelection,
    headerTitle,
  };
}

export function InspectorRail({
  open = true,
  mobileSheet = "peek",
  mobilePreview = false,
  onOpen,
  onClose,
  onCycleMobileSheet,
  onMobileSheetChange,
  canvasLevel = "universe",
  universe = null,
  galaxies = [],
  systems = [],
  graphs = {},
  revisions = {},
  systemMeta = {},
  systemLoadState = {},
  starColors = {},
  activeGalaxy = null,
  activeSystem = null,
  selectedStar = null,
  selectedConnection = null,
  selectedGalaxy = null,
  selectedSystem = null,
  canEdit = false,
  allTags,
  onClearSelection,
  onUpdateStar,
  onDeleteStar,
  onStartConnect,
  onSelectConnection,
  onUpdateConnection,
  onDeleteConnection,
  onEnterGalaxy,
  onOpenSystem,
  portalContainer,
}) {
  const isMobile = useIsMobileViewport(mobilePreview);

  const [starNameDraft, setStarNameDraft] = useState("");
  const [starNameError, setStarNameError] = useState("");
  const [edgeLabelDraft, setEdgeLabelDraft] = useState("");
  const [edgeLabelError, setEdgeLabelError] = useState("");

  useEffect(() => {
    setStarNameDraft(selectedStar?.name ?? "");
    setStarNameError("");
  }, [selectedStar?.id, selectedStar?.name]);

  useEffect(() => {
    setEdgeLabelDraft(selectedConnection?.label ?? "");
    setEdgeLabelError("");
  }, [selectedConnection?.id, selectedConnection?.label]);

  const tagSuggestions = useMemo(
    () => (Array.isArray(allTags) ? allTags : collectUniverseTags(graphs)),
    [allTags, graphs],
  );

  const activeGraph = activeSystem ? (graphs[activeSystem.id] ?? { stars: [], connections: [] }) : { stars: [], connections: [] };
  const starById = useMemo(
    () => new Map((activeGraph.stars ?? []).map((star) => [star.id, star])),
    [activeGraph.stars],
  );

  const incidentConnections = useMemo(() => {
    if (!selectedStar) return [];
    return (activeGraph.connections ?? [])
      .filter((edge) => edge.source === selectedStar.id || edge.target === selectedStar.id)
      .map((edge) => {
        const peerId = edge.source === selectedStar.id ? edge.target : edge.source;
        const peer = starById.get(peerId);
        return {
          ...edge,
          peerName: peer?.name ?? "Unknown star",
        };
      });
  }, [selectedStar, activeGraph.connections, starById]);

  const targetGalaxy = selectedGalaxy ?? (canvasLevel === "galaxy" ? activeGalaxy : null);
  const targetSystem = selectedSystem ?? (canvasLevel === "system" && !selectedStar && !selectedConnection ? activeSystem : null);

  const countState = useMemo(
    () => ({
      graphs,
      systemMeta,
      systemLoadState: Object.keys(systemLoadState).length > 0 ? systemLoadState : undefined,
    }),
    [graphs, systemMeta, systemLoadState],
  );

  const galaxyStats = useMemo(() => {
    if (!targetGalaxy) return null;
    const childSystems = systems.filter((sys) => sys.galaxyId === targetGalaxy.id);
    const hasDefault = childSystems.some((sys) => sys.isDefault);
    let totalStars = 0;
    let totalLinks = 0;
    for (const sys of childSystems) {
      const counts = getSystemCounts(countState, sys.id);
      totalStars += counts.starCount;
      totalLinks += counts.connectionCount;
    }
    return {
      systemCount: childSystems.length,
      hasDefault,
      totalStars,
      totalLinks,
    };
  }, [targetGalaxy, systems, countState]);

  const systemStats = useMemo(() => {
    if (!targetSystem) return null;
    const counts = getSystemCounts(countState, targetSystem.id);
    const loadState = systemLoadState[targetSystem.id] ?? (counts.isLoaded ? "loaded" : "idle");
    if (counts.isLoaded) {
      const graph = graphs[targetSystem.id] ?? { stars: [], connections: [] };
      return {
        revision: revisions[targetSystem.id] ?? 0,
        starCount: counts.starCount,
        linkCount: counts.connectionCount,
        constellationCount: getConstellations(graph).length,
        isLoaded: true,
        loadState: "loaded",
      };
    }
    return {
      revision: revisions[targetSystem.id] ?? 0,
      starCount: counts.starCount,
      linkCount: counts.connectionCount,
      constellationCount: null,
      isLoaded: false,
      loadState,
    };
  }, [targetSystem, graphs, revisions, countState, systemLoadState]);

  const {
    showSelectedGalaxyCard,
    showSelectedSystemCard,
    hasSelection,
    headerTitle,
  } = resolveInspectorSelection({
    canvasLevel,
    activeGalaxy,
    activeSystem,
    selectedStar,
    selectedConnection,
    selectedGalaxy,
    selectedSystem,
  });

  function handleStarNameChange(value) {
    setStarNameDraft(value);
    const trimmed = value.trim();
    if (!trimmed) {
      setStarNameError("Name is required.");
      return;
    }
    if (trimmed.length > LIMITS.MAX_NAME_LENGTH) {
      setStarNameError(`Max ${LIMITS.MAX_NAME_LENGTH} characters.`);
      return;
    }
    setStarNameError("");
    if (selectedStar && trimmed !== selectedStar.name) {
      onUpdateStar?.(selectedStar.id, { name: trimmed });
    }
  }

  function handleStarNameBlur() {
    if (!selectedStar) return;
    if (!starNameDraft.trim()) {
      setStarNameDraft(selectedStar.name);
      setStarNameError("");
    }
  }

  function handleEdgeLabelChange(value) {
    setEdgeLabelDraft(value);
    if (value.trim().length > LIMITS.MAX_NAME_LENGTH) {
      setEdgeLabelError(`Max ${LIMITS.MAX_NAME_LENGTH} characters.`);
      return;
    }
    setEdgeLabelError("");
    if (selectedConnection) {
      onUpdateConnection?.(selectedConnection.id, {
        label: value,
        tags: selectedConnection.tags ?? [],
      });
    }
  }

  function handleCycleSheet() {
    if (onCycleMobileSheet) {
      onCycleMobileSheet();
      return;
    }
    const next = mobileSheet === "collapsed"
      ? "peek"
      : mobileSheet === "peek"
        ? "full"
        : "peek";
    onMobileSheetChange?.(next);
  }

  const sheetClass = isMobile
    ? mobileSheet === "full"
      ? "is-sheet-full"
      : mobileSheet === "peek"
        ? "is-sheet-peek"
        : "is-collapsed"
    : !open
      ? "is-collapsed"
      : "";

  const showEdgeTab = !isMobile && !open;

  return (
    <>
      {showEdgeTab ? (
        <button
          type="button"
          className="edge-tab is-right"
          aria-label="Open Inspector"
          onPointerDown={stopCanvasPointer}
          onMouseDown={stopCanvasPointer}
          onClick={(event) => {
            event.stopPropagation();
            onOpen?.();
          }}
        >
          <span className="edge-tab-label">Inspector</span>
          <SlidersHorizontal size={15} strokeWidth={1.5} aria-hidden="true" />
        </button>
      ) : null}

      <aside className={`inspector ${sheetClass}`} aria-label="Inspector">
        <button
          type="button"
          className="sheet-handle-bar"
          onClick={handleCycleSheet}
          aria-label={`Resize inspector sheet (currently ${mobileSheet})`}
        >
          <span className="sheet-handle-pill" />
        </button>

        <div className="inspector-head">
          <h2>{headerTitle}</h2>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
            {hasSelection ? (
              <Button
                variant="ghost"
                size="icon"
                aria-label="Clear selection"
                onClick={onClearSelection}
                style={{ width: 26, height: 26 }}
              >
                <X size={14} strokeWidth={1.5} aria-hidden="true" />
              </Button>
            ) : null}
            <Button
              variant="ghost"
              size="icon"
              aria-label={isMobile ? "Collapse inspector sheet" : "Collapse Inspector"}
              onClick={isMobile ? handleCycleSheet : onClose}
              style={{ width: 26, height: 26 }}
            >
              <PanelRightClose size={15} strokeWidth={1.5} aria-hidden="true" />
            </Button>
          </div>
        </div>

        <div className="inspector-body">
          {selectedStar ? (
            <>
              <div>
                <div className="field-label">
                  <label htmlFor="inspector-star-name">Name</label>
                  <span className="mono" style={{ fontSize: 10.5, color: "var(--ink-caption)" }}>
                    {starNameDraft.trim().length}/{LIMITS.MAX_NAME_LENGTH}
                  </span>
                </div>
                <input
                  id="inspector-star-name"
                  className="input"
                  value={starNameDraft}
                  readOnly={!canEdit}
                  maxLength={LIMITS.MAX_NAME_LENGTH}
                  onChange={(event) => handleStarNameChange(event.target.value)}
                  onBlur={handleStarNameBlur}
                  aria-invalid={starNameError ? true : undefined}
                />
                {starNameError ? <p className="inline-err" role="alert">{starNameError}</p> : null}
              </div>

              <div>
                <div className="field-label">
                  <span>Color swatch</span>
                  <span className="mono" style={{ fontSize: 10.5, color: "var(--ink-caption)" }}>
                    {starColors[selectedStar.id] ?? "iris"}
                  </span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  {SWATCH_META.map((swatch) => {
                    const currentColor = starColors[selectedStar.id] ?? "iris";
                    const isSelected = currentColor === swatch.id;
                    return (
                      <button
                        key={swatch.id}
                        type="button"
                        className="color-swatch-box"
                        disabled={!canEdit}
                        aria-pressed={isSelected}
                        aria-label={`${swatch.label} swatch`}
                        onClick={() => onUpdateStar?.(selectedStar.id, { color: swatch.id })}
                        style={{
                          background: swatch.hex,
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          border: isSelected
                            ? "1.5px solid var(--ink-primary)"
                            : "1px solid rgba(255, 255, 255, 0.16)",
                          boxShadow: isSelected ? "0 0 0 2px var(--bg-elevated), 0 0 0 3.5px var(--accent-iris)" : "none",
                          cursor: canEdit ? "pointer" : "default",
                        }}
                      >
                        {isSelected ? (
                          <Check size={12} strokeWidth={2.5} color="#141520" aria-hidden="true" />
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="field-label">
                  <label htmlFor="inspector-star-desc">Description</label>
                  <span className="mono" style={{ fontSize: 10.5, color: "var(--ink-caption)" }}>
                    {(selectedStar.description ?? "").length.toLocaleString()} / {LIMITS.MAX_DESCRIPTION_LENGTH.toLocaleString()}
                  </span>
                </div>
                <textarea
                  id="inspector-star-desc"
                  className="textarea"
                  value={selectedStar.description ?? ""}
                  readOnly={!canEdit}
                  maxLength={LIMITS.MAX_DESCRIPTION_LENGTH}
                  placeholder={canEdit ? "Add notes, references, or context…" : "No description"}
                  onChange={(event) => onUpdateStar?.(selectedStar.id, { description: event.target.value })}
                />
              </div>

              <div>
                <div className="field-label">
                  <label htmlFor="inspector-star-tags">Tags</label>
                  <span className="mono" style={{ fontSize: 10.5, color: "var(--ink-caption)" }}>
                    {(selectedStar.tags ?? []).length} / {LIMITS.MAX_TAGS}
                  </span>
                </div>
                <TagCombobox
                  id="inspector-star-tags"
                  value={selectedStar.tags ?? []}
                  onChange={(nextTags) => onUpdateStar?.(selectedStar.id, { tags: nextTags })}
                  suggestions={tagSuggestions}
                  maxTags={LIMITS.MAX_TAGS}
                  maxLength={LIMITS.MAX_TAG_LENGTH}
                  placeholder="Add tag…"
                  ariaLabel="Star tags"
                  readOnly={!canEdit}
                  container={portalContainer}
                />
              </div>

              <div>
                <div className="field-label">
                  <span>Incident connections</span>
                  <span className="mono" style={{ fontSize: 10.5, color: "var(--ink-caption)" }}>
                    {incidentConnections.length}
                  </span>
                </div>
                {incidentConnections.length === 0 ? (
                  <p className="inline-hint" style={{ marginTop: 0 }}>
                    Isolated star — connect it to form a constellation.
                  </p>
                ) : (
                  <div className="incident-list">
                    {incidentConnections.map((edge) => (
                      <div key={edge.id} className="incident-row">
                        <button
                          type="button"
                          className="incident-info"
                          style={{ textAlign: "left", background: "transparent", border: "none", padding: 0, cursor: "pointer" }}
                          onClick={() => onSelectConnection?.(edge.id)}
                        >
                          <div className="incident-peer">{edge.peerName}</div>
                          <div className="incident-label">
                            {edge.label ? edge.label : "unlabeled"}
                          </div>
                        </button>
                        {canEdit ? (
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Delete link to ${edge.peerName}`}
                            onClick={() => onDeleteConnection?.(edge.id)}
                            style={{ width: 26, height: 26 }}
                          >
                            <Trash2 size={13} strokeWidth={1.5} aria-hidden="true" />
                          </Button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <p className="inline-hint" style={{ marginTop: "auto" }}>
                {canEdit
                  ? "Edits update locally and save on release or save. Press Esc to clear."
                  : "Read-only viewer mode."}
              </p>
            </>
          ) : selectedConnection ? (
            <>
              <div className="secret-box">
                <span className="rail-kicker">Connection thread</span>
                <div style={{ fontSize: 13.5, fontWeight: 500, color: "var(--ink-primary)" }}>
                  {starById.get(selectedConnection.source)?.name ?? "Unknown"}
                  <span style={{ color: "var(--ink-caption)", margin: "0 6px" }}>—</span>
                  {starById.get(selectedConnection.target)?.name ?? "Unknown"}
                </div>
              </div>

              <div>
                <div className="field-label">
                  <label htmlFor="inspector-edge-label">Label (optional)</label>
                  <span className="mono" style={{ fontSize: 10.5, color: "var(--ink-caption)" }}>
                    {edgeLabelDraft.trim().length}/{LIMITS.MAX_NAME_LENGTH}
                  </span>
                </div>
                <input
                  id="inspector-edge-label"
                  className="input"
                  value={edgeLabelDraft}
                  readOnly={!canEdit}
                  maxLength={LIMITS.MAX_NAME_LENGTH}
                  placeholder={canEdit ? "Blank = unlabeled hairline edge" : "Unlabeled"}
                  onChange={(event) => handleEdgeLabelChange(event.target.value)}
                  aria-invalid={edgeLabelError ? true : undefined}
                />
                {edgeLabelError ? <p className="inline-err" role="alert">{edgeLabelError}</p> : null}
              </div>

              <div>
                <div className="field-label">
                  <label htmlFor="inspector-edge-tags">Tags</label>
                  <span className="mono" style={{ fontSize: 10.5, color: "var(--ink-caption)" }}>
                    {(selectedConnection.tags ?? []).length} / {LIMITS.MAX_TAGS}
                  </span>
                </div>
                <TagCombobox
                  id="inspector-edge-tags"
                  value={selectedConnection.tags ?? []}
                  onChange={(nextTags) => onUpdateConnection?.(selectedConnection.id, {
                    label: edgeLabelDraft,
                    tags: nextTags,
                  })}
                  suggestions={tagSuggestions}
                  maxTags={LIMITS.MAX_TAGS}
                  maxLength={LIMITS.MAX_TAG_LENGTH}
                  placeholder="Add tag…"
                  ariaLabel="Connection tags"
                  readOnly={!canEdit}
                  container={portalContainer}
                />
              </div>
            </>
          ) : showSelectedGalaxyCard && galaxyStats ? (
            <div className="inspector-empty">
              <div>
                <span className="rail-kicker">Galaxy</span>
                <h3 style={{ marginTop: 4 }}>{selectedGalaxy.name}</h3>
              </div>
              <div className="secret-box" style={{ gap: 8 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5 }}>
                  <span style={{ color: "var(--ink-muted)" }}>Star systems</span>
                  <span className="mono">{galaxyStats.systemCount}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5 }}>
                  <span style={{ color: "var(--ink-muted)" }}>Default General</span>
                  <span className="mono" style={{ color: galaxyStats.hasDefault ? "var(--accent-sage)" : "var(--ink-caption)" }}>
                    {galaxyStats.hasDefault ? "Present" : "Missing"}
                  </span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5 }}>
                  <span style={{ color: "var(--ink-muted)" }}>Total stars</span>
                  <span className="mono">{galaxyStats.totalStars}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5 }}>
                  <span style={{ color: "var(--ink-muted)" }}>Total links</span>
                  <span className="mono">{galaxyStats.totalLinks}</span>
                </div>
              </div>
              <Button
                variant="primary"
                onClick={() => onEnterGalaxy?.(selectedGalaxy.id)}
              >
                <span>Enter galaxy</span>
                <ArrowRight size={14} strokeWidth={1.75} aria-hidden="true" />
              </Button>
              <p className="inline-hint" style={{ marginTop: 0 }}>
                Card position is cosmetic and saved on this device. Galaxies cannot be connected.
              </p>
            </div>
          ) : showSelectedSystemCard && systemStats ? (
            <div className="inspector-empty">
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span className="rail-kicker">Star system</span>
                  {selectedSystem.isDefault ? <span className="tree-badge">Default</span> : null}
                </div>
                <h3 style={{ marginTop: 4 }}>{selectedSystem.name}</h3>
              </div>
              <div className="secret-box" style={{ gap: 8 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5 }}>
                  <span style={{ color: "var(--ink-muted)" }}>Revision</span>
                  <span className="mono">rev {systemStats.revision}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5 }}>
                  <span style={{ color: "var(--ink-muted)" }}>Stars</span>
                  <span className="mono">{systemStats.starCount}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5 }}>
                  <span style={{ color: "var(--ink-muted)" }}>Links</span>
                  <span className="mono">{systemStats.linkCount}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5 }}>
                  <span style={{ color: "var(--ink-muted)" }}>Constellations</span>
                  <span className="mono">{systemStats.constellationCount === null ? "—" : systemStats.constellationCount}</span>
                </div>
              </div>
              {!systemStats.isLoaded ? (
                <p className="inline-hint" style={{ marginTop: 0 }}>
                  {getUnloadedSystemHint(
                    systemStats.loadState,
                    canvasLevel === "system" && activeSystem?.id === selectedSystem.id,
                  )}
                </p>
              ) : null}
              <Button
                variant="primary"
                onClick={() => onOpenSystem?.(selectedSystem.id)}
              >
                <span>Open star system</span>
                <ArrowRight size={14} strokeWidth={1.75} aria-hidden="true" />
              </Button>
              <p className="inline-hint" style={{ marginTop: 0 }}>
                Card position is cosmetic and saved on this device. Connections live inside star systems.
              </p>
            </div>
          ) : (
            <div className="inspector-empty">
              <div>
                <span className="rail-kicker">
                  {canvasLevel === "universe"
                    ? "Universe"
                    : canvasLevel === "galaxy"
                      ? "Galaxy"
                      : "Star system"}
                </span>
                <h3 style={{ marginTop: 4 }}>
                  {canvasLevel === "system" && activeSystem
                    ? activeSystem.name
                    : canvasLevel === "galaxy" && activeGalaxy
                      ? activeGalaxy.name
                      : (universe?.name || "Zenith")}
                </h3>
                <p className="inline-hint" style={{ marginTop: 6, lineHeight: 1.5 }}>
                  {canvasLevel === "universe"
                    ? `${galaxies.length} ${galaxies.length === 1 ? "galaxy" : "galaxies"} across ${systems.length} star systems. Select a galaxy card to inspect or double-click to enter.`
                    : canvasLevel === "galaxy" && activeGalaxy && galaxyStats
                      ? `${galaxyStats.systemCount} star systems · ${galaxyStats.totalStars} stars · ${galaxyStats.totalLinks} links.`
                      : activeSystem && systemStats
                        ? systemStats.isLoaded
                          ? `rev ${systemStats.revision} · ${systemStats.starCount} stars · ${systemStats.linkCount} links · ${systemStats.constellationCount} constellations.`
                          : `rev ${systemStats.revision} · ${systemStats.starCount} stars · ${systemStats.linkCount} links · — constellations. ${getUnloadedSystemHint(systemStats.loadState, canvasLevel === "system")}`
                        : "Select a star or connection to edit its details."}
                </p>
              </div>

              <div>
                <div className="field-label"><span>Shortcuts</span></div>
                <div className="shortcut-grid">
                  {SHORTCUT_LEGEND.map((row) => (
                    <div key={row.keys} style={{ display: "contents" }}>
                      <kbd className="kbd">{row.keys}</kbd>
                      <span>{row.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {selectedStar && canEdit ? (
          <div className="inspector-foot">
            <Button
              size="sm"
              onClick={() => onStartConnect?.(selectedStar.id)}
            >
              <Link2 size={13} strokeWidth={1.5} aria-hidden="true" />
              <span>Connect from star</span>
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => onDeleteStar?.(selectedStar.id)}
            >
              <Trash2 size={13} strokeWidth={1.5} aria-hidden="true" />
              <span>Delete star</span>
            </Button>
          </div>
        ) : selectedConnection && canEdit ? (
          <div className="inspector-foot" style={{ justifyContent: "flex-end" }}>
            <Button
              variant="danger"
              size="sm"
              onClick={() => onDeleteConnection?.(selectedConnection.id)}
            >
              <Trash2 size={13} strokeWidth={1.5} aria-hidden="true" />
              <span>Delete link</span>
            </Button>
          </div>
        ) : null}
      </aside>
    </>
  );
}
