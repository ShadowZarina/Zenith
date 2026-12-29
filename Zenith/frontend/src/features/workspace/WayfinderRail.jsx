import { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronRight,
  Globe,
  Orbit,
  PanelLeftClose,
  Pencil,
  Plus,
  Search,
  Sparkles,
} from "lucide-react";
import { STAR_COLOR_HEX } from "../../api/index.js";
import {
  Button,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "../../components/ui/index.js";
import { getConstellations } from "../canvas-prototype/graph/graph.js";
import { getSystemCounts } from "../../app/session-state.js";
import { computeStarDegrees } from "./constants.js";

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

export function WayfinderRail({
  open = true,
  mobileOpen = false,
  mobilePreview = false,
  onOpen,
  onClose,
  universe = null,
  galaxies = [],
  systems = [],
  graphs = {},
  revisions = {},
  systemMeta = {},
  systemLoadState = {},
  starColors = {},
  canvasLevel = "universe",
  activeGalaxyId = null,
  activeSystemId = null,
  selectedStarId = null,
  selectedGalaxyId = null,
  selectedSystemId = null,
  canEdit = false,
  canRename,
  onSelectUniverse,
  onSelectGalaxy,
  onSelectSystem,
  onSelectStar,
  onNavigateLevel,
  onAddEntity,
  onRenameEntity,
  portalContainer,
}) {
  const isMobile = useIsMobileViewport(mobilePreview);
  const allowRename = Boolean((canRename ?? canEdit) && typeof onRenameEntity === "function");
  const [filter, setFilter] = useState("");
  const [expanded, setExpanded] = useState(() => {
    const initial = { universe: true };
    if (activeGalaxyId) initial[`galaxy:${activeGalaxyId}`] = true;
    if (activeSystemId) initial[`system:${activeSystemId}`] = true;
    return initial;
  });
  const [focusedId, setFocusedId] = useState(null);
  const rowRefs = useRef(new Map());

  useEffect(() => {
    setExpanded((prev) => {
      const next = { ...prev, universe: true };
      let changed = !prev.universe;
      if (activeGalaxyId && !prev[`galaxy:${activeGalaxyId}`]) {
        next[`galaxy:${activeGalaxyId}`] = true;
        changed = true;
      }
      if (activeSystemId && !prev[`system:${activeSystemId}`]) {
        next[`system:${activeSystemId}`] = true;
        changed = true;
      }
      return changed ? next : prev;
    });
  }, [activeGalaxyId, activeSystemId]);

  const query = filter.trim().toLowerCase();
  const countState = useMemo(
    () => ({
      graphs,
      systemMeta,
      systemLoadState: Object.keys(systemLoadState).length > 0 ? systemLoadState : undefined,
    }),
    [graphs, systemMeta, systemLoadState],
  );

  const { rows, rowIndexById } = useMemo(() => {
    const degreesMap = new Map();
    for (const sys of systems) {
      if (getSystemCounts(countState, sys.id).isLoaded) {
        degreesMap.set(sys.id, computeStarDegrees(graphs[sys.id]));
      }
    }

    const built = [];
    const universeName = universe?.name || "Universe";
    const universeKey = `universe:${universe?.id ?? "root"}`;
    const isUniverseExpanded = Boolean(query) || expanded.universe !== false;

    built.push({
      key: universeKey,
      kind: "universe",
      id: universe?.id ?? null,
      label: universeName,
      depth: 0,
      parentKey: null,
      expandKey: "universe",
      isBranch: galaxies.length > 0,
      isExpanded: isUniverseExpanded,
      meta: `${galaxies.length}`,
      selected: canvasLevel === "universe" && !selectedGalaxyId,
    });

    if (isUniverseExpanded) {
      for (const galaxy of galaxies) {
        const galaxySystems = systems.filter((sys) => sys.galaxyId === galaxy.id);
        const galaxyMatch = !query || galaxy.name.toLowerCase().includes(query);

        const matchingSystems = galaxySystems.filter((sys) => {
          if (!query || galaxyMatch) return true;
          if (sys.name.toLowerCase().includes(query)) return true;
          if (!getSystemCounts(countState, sys.id).isLoaded) return false;
          const sysStars = graphs[sys.id]?.stars ?? [];
          return sysStars.some((star) => star.name.toLowerCase().includes(query));
        });

        if (query && !galaxyMatch && matchingSystems.length === 0) continue;

        const gExpandKey = `galaxy:${galaxy.id}`;
        const gKey = `galaxy:${galaxy.id}`;
        const isGalaxyExpanded = Boolean(query) || Boolean(expanded[gExpandKey]);

        built.push({
          key: gKey,
          kind: "galaxy",
          id: galaxy.id,
          label: galaxy.name,
          depth: 1,
          parentKey: universeKey,
          expandKey: gExpandKey,
          isBranch: galaxySystems.length > 0,
          isExpanded: isGalaxyExpanded,
          meta: `${galaxySystems.length}`,
          selected: (canvasLevel === "universe" && selectedGalaxyId === galaxy.id)
            || (canvasLevel === "galaxy" && activeGalaxyId === galaxy.id && !selectedSystemId),
        });

        if (isGalaxyExpanded) {
          for (const sys of matchingSystems) {
            const counts = getSystemCounts(countState, sys.id);
            const isLoaded = counts.isLoaded;
            const sysStars = isLoaded ? (graphs[sys.id]?.stars ?? []) : [];
            const sysMatch = !query || galaxyMatch || sys.name.toLowerCase().includes(query);
            const matchingStars = sysStars.filter(
              (star) => sysMatch || star.name.toLowerCase().includes(query),
            );
            const sExpandKey = `system:${sys.id}`;
            const sKey = `system:${sys.id}`;
            const isSystemExpanded = isLoaded && (Boolean(query) || Boolean(expanded[sExpandKey]));
            const rev = revisions[sys.id] ?? 0;
            const unloadedStarCount = counts.starCount;
            const meta = !isLoaded && unloadedStarCount > 0
              ? `r${rev} · ${unloadedStarCount}`
              : `r${rev}`;
            const metaTitle = !isLoaded
              ? (unloadedStarCount > 0
                ? `${unloadedStarCount} ${unloadedStarCount === 1 ? "star" : "stars"} (not loaded yet)`
                : "Not loaded yet")
              : undefined;

            built.push({
              key: sKey,
              kind: "system",
              id: sys.id,
              galaxyId: galaxy.id,
              label: sys.name,
              isDefault: Boolean(sys.isDefault),
              depth: 2,
              parentKey: gKey,
              expandKey: sExpandKey,
              isBranch: isLoaded && sysStars.length > 0,
              isExpanded: isSystemExpanded,
              meta,
              metaTitle,
              selected: (canvasLevel === "galaxy" && selectedSystemId === sys.id)
                || (canvasLevel === "system" && activeSystemId === sys.id && !selectedStarId),
            });

            if (isSystemExpanded) {
              const degs = degreesMap.get(sys.id);
              for (const star of matchingStars) {
                const isolated = (degs?.get(star.id) ?? 0) === 0;
                built.push({
                  key: `star:${star.id}`,
                  kind: "star",
                  id: star.id,
                  systemId: sys.id,
                  galaxyId: galaxy.id,
                  label: star.name,
                  depth: 3,
                  parentKey: sKey,
                  isBranch: false,
                  isExpanded: false,
                  isolated,
                  colorHex: STAR_COLOR_HEX[starColors[star.id] ?? "iris"] ?? STAR_COLOR_HEX.iris,
                  selected: canvasLevel === "system"
                    && activeSystemId === sys.id
                    && selectedStarId === star.id,
                });
              }
            }
          }
        }
      }
    }

    const indexMap = new Map();
    built.forEach((row, index) => indexMap.set(row.key, index));
    return { rows: built, rowIndexById: indexMap };
  }, [
    universe,
    galaxies,
    systems,
    graphs,
    revisions,
    countState,
    starColors,
    expanded,
    query,
    canvasLevel,
    activeGalaxyId,
    activeSystemId,
    selectedStarId,
    selectedGalaxyId,
    selectedSystemId,
  ]);

  const footerCounts = useMemo(() => {
    const scopeSystems = canvasLevel === "system" && activeSystemId
      ? systems.filter((sys) => sys.id === activeSystemId)
      : canvasLevel === "galaxy" && activeGalaxyId
        ? systems.filter((sys) => sys.galaxyId === activeGalaxyId)
        : systems;

    let starCount = 0;
    let linkCount = 0;
    let constellationCount = 0;
    let loadedCount = 0;
    let unloadedCount = 0;
    for (const sys of scopeSystems) {
      const counts = getSystemCounts(countState, sys.id);
      starCount += counts.starCount;
      linkCount += counts.connectionCount;
      if (counts.isLoaded) {
        loadedCount += 1;
        const graph = graphs[sys.id] ?? { stars: [], connections: [] };
        constellationCount += getConstellations(graph).length;
      } else {
        unloadedCount += 1;
      }
    }
    return { starCount, linkCount, constellationCount, loadedCount, unloadedCount };
  }, [canvasLevel, activeSystemId, activeGalaxyId, systems, graphs, countState]);

  const activeTabKey = useMemo(() => {
    if (focusedId && rowIndexById.has(focusedId)) return focusedId;
    const selectedRow = rows.find((row) => row.selected);
    return selectedRow?.key ?? rows[0]?.key ?? null;
  }, [focusedId, rowIndexById, rows]);

  function focusRow(key) {
    setFocusedId(key);
    requestAnimationFrame(() => {
      rowRefs.current.get(key)?.focus();
    });
  }

  function toggleExpand(expandKey) {
    setExpanded((prev) => ({ ...prev, [expandKey]: !prev[expandKey] }));
  }

  function activateRow(row) {
    if (row.kind === "universe") {
      if (onSelectUniverse) onSelectUniverse();
      else onNavigateLevel?.({ level: "universe", galaxyId: null, systemId: null });
      return;
    }
    if (row.kind === "galaxy") {
      setExpanded((prev) => ({ ...prev, [row.expandKey]: true }));
      if (onSelectGalaxy) onSelectGalaxy(row.id);
      else onNavigateLevel?.({ level: "galaxy", galaxyId: row.id, systemId: null });
      return;
    }
    if (row.kind === "system") {
      setExpanded((prev) => ({
        ...prev,
        [`galaxy:${row.galaxyId}`]: true,
        [row.expandKey]: true,
      }));
      if (onSelectSystem) onSelectSystem(row.id, row.galaxyId);
      else onNavigateLevel?.({ level: "system", galaxyId: row.galaxyId, systemId: row.id });
      return;
    }
    if (row.kind === "star") {
      if (onSelectStar) onSelectStar(row.id, row.systemId, row.galaxyId);
      else onNavigateLevel?.({ level: "system", galaxyId: row.galaxyId, systemId: row.systemId, starId: row.id });
    }
  }

  function handleTreeKeyDown(event, row, index) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      const next = rows[index + 1];
      if (next) focusRow(next.key);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      const prev = rows[index - 1];
      if (prev) focusRow(prev.key);
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      if (rows[0]) focusRow(rows[0].key);
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      if (rows[rows.length - 1]) focusRow(rows[rows.length - 1].key);
      return;
    }
    if (event.key === "ArrowRight") {
      event.preventDefault();
      if (row.isBranch && !row.isExpanded) {
        toggleExpand(row.expandKey);
      } else if (row.isBranch && row.isExpanded) {
        const next = rows[index + 1];
        if (next && next.parentKey === row.key) focusRow(next.key);
      }
      return;
    }
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      if (row.isBranch && row.isExpanded && !query) {
        toggleExpand(row.expandKey);
      } else if (row.parentKey && rowIndexById.has(row.parentKey)) {
        focusRow(row.parentKey);
      }
      return;
    }
    if (event.key === "F2") {
      if (allowRename && (row.kind === "universe" || row.kind === "galaxy" || row.kind === "system")) {
        event.preventDefault();
        onRenameEntity({ kind: row.kind, id: row.id, name: row.label });
      }
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      activateRow(row);
    }
  }

  const addKind = canvasLevel === "universe"
    ? "galaxy"
    : canvasLevel === "galaxy"
      ? "system"
      : "star";
  const addLabel = addKind === "galaxy"
    ? "Galaxy"
    : addKind === "system"
      ? "System"
      : "Star";

  const showEdgeTab = isMobile ? !mobileOpen : !open;
  const railClasses = [
    "left-rail",
    !open && !isMobile ? "is-collapsed" : "",
    mobileOpen ? "is-mobile-open" : "",
  ].filter(Boolean).join(" ");

  return (
    <>
      {mobileOpen && isMobile ? (
        <div
          aria-hidden="true"
          onClick={onClose}
          style={{
            position: "absolute",
            inset: 0,
            zIndex: "calc(var(--z-rails) - 1)",
            background: "rgba(12, 13, 15, 0.56)",
          }}
        />
      ) : null}

      {showEdgeTab ? (
        <button
          type="button"
          className="edge-tab is-left"
          aria-label="Open Wayfinder"
          onPointerDown={stopCanvasPointer}
          onMouseDown={stopCanvasPointer}
          onClick={(event) => {
            event.stopPropagation();
            onOpen?.();
          }}
        >
          <Globe size={15} strokeWidth={1.5} aria-hidden="true" />
          <span className="edge-tab-label">Wayfinder</span>
        </button>
      ) : null}

      <aside className={railClasses} aria-label="Wayfinder navigation">
        <div className="rail-head">
          <div className="rail-title-row">
            <span className="rail-kicker">Wayfinder</span>
            <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              {canEdit ? (
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => onAddEntity?.(addKind)}
                  aria-label={`Add ${addLabel}`}
                >
                  <Plus size={13} strokeWidth={1.75} aria-hidden="true" />
                  <span>{addLabel}</span>
                </Button>
              ) : null}
              <Button
                variant="ghost"
                size="icon"
                onClick={onClose}
                aria-label="Collapse Wayfinder"
                style={{ width: 28, height: 28 }}
              >
                <PanelLeftClose size={15} strokeWidth={1.5} aria-hidden="true" />
              </Button>
            </div>
          </div>

          <div className="rail-filter-wrap">
            <Search size={13} strokeWidth={1.5} aria-hidden="true" />
            <input
              type="search"
              className="input rail-filter"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              placeholder="Filter galaxies, systems, stars…"
              aria-label="Filter wayfinder tree"
            />
          </div>
        </div>

        <div className="tree-scroll">
          <div
            role="tree"
            aria-label="Universe hierarchy"
            className="tree-list"
          >
            {rows.length === 0 ? (
              <p className="inline-hint" style={{ padding: "8px 10px" }}>
                No matching destinations.
              </p>
            ) : (
              rows.map((row, index) => {
                const paddingLeft = 8 + row.depth * 14;
                const isTabStop = row.key === activeTabKey;
                return (
                  <div
                    key={row.key}
                    ref={(el) => {
                      if (el) rowRefs.current.set(row.key, el);
                      else rowRefs.current.delete(row.key);
                    }}
                    role="treeitem"
                    tabIndex={isTabStop ? 0 : -1}
                    aria-level={row.depth + 1}
                    aria-selected={row.selected}
                    aria-expanded={row.isBranch ? row.isExpanded : undefined}
                    className={`tree-row ${row.isolated ? "is-star-isolated" : ""}`}
                    style={{ paddingLeft, cursor: "pointer" }}
                    onFocus={() => setFocusedId(row.key)}
                    onKeyDown={(event) => handleTreeKeyDown(event, row, index)}
                    onClick={() => activateRow(row)}
                  >
                    {row.isBranch ? (
                      <button
                        type="button"
                        tabIndex={-1}
                        className={`tree-caret ${row.isExpanded ? "is-open" : ""}`}
                        aria-label={row.isExpanded ? `Collapse ${row.label}` : `Expand ${row.label}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          toggleExpand(row.expandKey);
                        }}
                      >
                        <ChevronRight size={12} strokeWidth={1.75} aria-hidden="true" />
                      </button>
                    ) : (
                      <span style={{ width: 14, flexShrink: 0 }} aria-hidden="true" />
                    )}

                    {row.kind === "universe" ? (
                      <Globe size={13} strokeWidth={1.5} style={{ color: "var(--accent-aurora)", flexShrink: 0 }} aria-hidden="true" />
                    ) : row.kind === "galaxy" ? (
                      <Orbit size={13} strokeWidth={1.5} style={{ color: "var(--accent-iris)", flexShrink: 0 }} aria-hidden="true" />
                    ) : row.kind === "system" ? (
                      <Sparkles size={12} strokeWidth={1.5} style={{ color: "var(--accent-sky)", flexShrink: 0 }} aria-hidden="true" />
                    ) : (
                      <span
                        className="tree-dot"
                        aria-hidden="true"
                        style={row.isolated ? undefined : { background: row.colorHex }}
                      />
                    )}

                    <span className="tree-label">{row.label}</span>

                    {row.isDefault ? (
                      <span className="tree-badge">Default</span>
                    ) : null}

                    {row.isolated ? (
                      <span className="sr-only">(isolated)</span>
                    ) : null}

                    {row.meta ? (
                      <span className="tree-meta" title={row.metaTitle}>{row.meta}</span>
                    ) : null}

                    {allowRename && (row.kind === "universe" || row.kind === "galaxy" || row.kind === "system") ? (
                      <Tooltip>
                        <TooltipTrigger
                          render={
                            <button
                              type="button"
                              tabIndex={isTabStop ? 0 : -1}
                              className="tree-row-action"
                              aria-label={`Rename ${row.label}`}
                              onKeyDown={(event) => {
                                if (event.key === "Enter" || event.key === " ") {
                                  event.stopPropagation();
                                }
                              }}
                              onClick={(event) => {
                                event.stopPropagation();
                                onRenameEntity({ kind: row.kind, id: row.id, name: row.label });
                              }}
                            >
                              <Pencil size={11.5} strokeWidth={1.6} aria-hidden="true" />
                            </button>
                          }
                        />
                        <TooltipContent container={portalContainer}>Rename</TooltipContent>
                      </Tooltip>
                    ) : null}
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="rail-foot">
          <span className="rail-summary">
            {footerCounts.starCount} {footerCounts.starCount === 1 ? "star" : "stars"}
            {" · "}
            {footerCounts.linkCount} {footerCounts.linkCount === 1 ? "link" : "links"}
            {" · "}
            {footerCounts.unloadedCount > 0 && footerCounts.loadedCount === 0
              ? "not loaded"
              : (
                <>
                  {footerCounts.constellationCount}{" "}
                  {footerCounts.constellationCount === 1 ? "constellation" : "constellations"}
                  {footerCounts.unloadedCount > 0 ? " loaded" : ""}
                </>
              )}
          </span>
        </div>
      </aside>
    </>
  );
}
