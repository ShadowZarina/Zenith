import { LIMITS, normalizeTags } from "../api/limits.js";
import { createSeedUniverseRecord } from "../api/seed-data.js";
import { STAR_COLORS } from "../api/types.js";
import { canConnect, graphReducer } from "../features/canvas-prototype/graph/graph.js";
import { entryNavigation, getNavigationContext, navigate } from "./navigation.js";

const VALID_COLORS = new Set(STAR_COLORS);
const VALID_LOAD_STATES = new Set(["idle", "loading", "loaded", "error"]);

function countsFromGraph(graph) {
  return {
    starCount: Array.isArray(graph?.stars) ? graph.stars.length : 0,
    connectionCount: Array.isArray(graph?.connections) ? graph.connections.length : 0,
  };
}

function normalizeLoadError(error) {
  if (!error) return { message: "Could not load star system." };
  const normalized = {
    message: String(error.message ?? "Could not load star system."),
  };
  if (error.status !== undefined) normalized.status = error.status;
  if (error.code !== undefined) normalized.code = error.code;
  return normalized;
}

function isSystemLoadedForEdit(state, systemId) {
  const loadState = state?.systemLoadState?.[systemId];
  return loadState === undefined || loadState === "loaded";
}

function clone(value) {
  if (typeof structuredClone === "function") {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value));
}

function generateId(prefix) {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const suffix = Math.random().toString(16).slice(2, 10);
  return `${prefix}-${Date.now().toString(16)}-${suffix}`;
}

export function permissionsForMode(mode) {
  if (mode === "owner") return { canEdit: true, canManageAccess: true };
  if (mode === "sandbox") return { canEdit: true, canManageAccess: false };
  return { canEdit: false, canManageAccess: false };
}

export function isLiveWorkspaceMode(mode) {
  return mode === "owner" || mode === "viewer";
}

export function evaluateLiveSnapshot(state, { systemId, revision } = {}) {
  if (!state || !systemId || !(systemId in (state.revisions ?? {}))) {
    return { outcome: "ignore", reason: "unknown-system" };
  }
  if (!Number.isInteger(revision)) {
    return { outcome: "ignore", reason: "invalid-revision" };
  }
  const currentRevision = state.revisions[systemId] ?? 0;
  const isLoaded = state.systemLoadState?.[systemId] === "loaded";
  if (isLoaded ? revision <= currentRevision : revision < currentRevision) {
    return { outcome: "ignore", reason: "stale-revision", currentRevision };
  }
  if (state.dirtySystems?.[systemId]) {
    return {
      outcome: "conflict",
      reason: "dirty-draft",
      baseRevision: currentRevision,
      currentRevision: revision,
    };
  }
  return {
    outcome: "apply",
    currentRevision,
    nextRevision: revision,
  };
}

function sanitizeCanonicalStar(star) {
  const canonical = {
    id: star.id,
    name: star.name,
    galaxyId: star.galaxyId,
    systemId: star.systemId,
    position: { x: star.position.x, y: star.position.y },
  };
  if (typeof star.description === "string" && star.description.length > 0) {
    canonical.description = star.description;
  }
  if (Array.isArray(star.tags) && star.tags.length > 0) {
    canonical.tags = normalizeTags(star.tags);
  }
  return canonical;
}

function extractGraphsAndColors(rawGraphs = {}, existingColors = {}) {
  const graphs = {};
  const starColors = { ...existingColors };
  for (const [systemId, graph] of Object.entries(rawGraphs)) {
    const stars = Array.isArray(graph?.stars)
      ? graph.stars.map((star) => {
        if (star.color && VALID_COLORS.has(star.color)) {
          starColors[star.id] = star.color;
        }
        return sanitizeCanonicalStar(star);
      })
      : [];
    const connections = Array.isArray(graph?.connections)
      ? graph.connections.map((edge) => {
        const clean = {
          id: edge.id,
          source: edge.source,
          target: edge.target,
          tags: normalizeTags(edge.tags),
        };
        if (typeof edge.label === "string" && edge.label.trim().length > 0) {
          clean.label = edge.label.trim();
        }
        return clean;
      })
      : [];
    graphs[systemId] = { stars, connections };
  }
  return { graphs, starColors };
}

function applySystemStarColors(prevColors, previousStars, nextGraph) {
  const nextColors = { ...(prevColors ?? {}) };
  for (const star of previousStars ?? []) {
    if (star?.id) delete nextColors[star.id];
  }
  for (const star of nextGraph?.stars ?? []) {
    if (star?.id && star.color && VALID_COLORS.has(star.color)) {
      nextColors[star.id] = star.color;
    }
  }
  return nextColors;
}

function resolveInitialNavigation(hierarchy, startNavigation) {
  if (!startNavigation) return entryNavigation();
  const context = getNavigationContext(hierarchy, startNavigation);
  if (!context.universe) return entryNavigation();
  let nav = navigate(hierarchy, entryNavigation(), { type: "enter" });
  if (context.galaxy) {
    nav = navigate(hierarchy, nav, { type: "open-galaxy", id: context.galaxy.id });
  }
  if (context.system) {
    nav = navigate(hierarchy, nav, { type: "open-system", id: context.system.id });
  }
  return nav;
}

export function buildHierarchyFromState(state) {
  return {
    universe: state.universe,
    galaxies: state.galaxies,
    systems: state.systems,
  };
}

export function getStarColor(state, starId) {
  return state?.starColors?.[starId] ?? "iris";
}

export function getActiveGraph(state, systemId) {
  return state?.graphs?.[systemId] ?? { stars: [], connections: [] };
}

export function getSystemCounts(state, systemId) {
  const loadState = state?.systemLoadState?.[systemId];
  const isLoaded = loadState === "loaded"
    || (state?.systemLoadState === undefined && Boolean(state?.graphs?.[systemId]));
  if (isLoaded) {
    return {
      ...countsFromGraph(state?.graphs?.[systemId]),
      isLoaded: true,
    };
  }
  const meta = state?.systemMeta?.[systemId];
  return {
    starCount: Number.isFinite(meta?.starCount) ? meta.starCount : 0,
    connectionCount: Number.isFinite(meta?.connectionCount) ? meta.connectionCount : 0,
    isLoaded: false,
  };
}

export function createWorkspaceState({ seedRecord, mode = "sandbox", startNavigation } = {}) {
  const source = clone(seedRecord ?? createSeedUniverseRecord());
  const normalizedMode = mode === "owner" || mode === "viewer" ? mode : "sandbox";
  const { graphs, starColors } = extractGraphsAndColors(source.graphs, source.starColors);

  const universe = clone(source.universe);
  const galaxies = clone(source.galaxies ?? []);
  const systems = clone(source.systems ?? []);
  const revisions = {};
  const systemMeta = {};
  const systemLoadState = {};
  const systemLoadErrors = {};
  for (const system of systems) {
    revisions[system.id] = Number.isInteger(source.revisions?.[system.id])
      ? source.revisions[system.id]
      : 0;
    if (!graphs[system.id]) {
      graphs[system.id] = { stars: [], connections: [] };
    }
    systemMeta[system.id] = countsFromGraph(graphs[system.id]);
    systemLoadState[system.id] = "loaded";
    systemLoadErrors[system.id] = null;
  }

  const hierarchy = { universe, galaxies, systems };
  const editVersions = {};
  for (const system of systems) {
    editVersions[system.id] = 0;
  }
  return {
    mode: normalizedMode,
    permissions: permissionsForMode(normalizedMode),
    universe,
    galaxies,
    systems,
    graphs,
    revisions,
    systemMeta,
    systemLoadState,
    systemLoadErrors,
    editVersions,
    dirtySystems: {},
    starColors,
    grants: clone(source.grants ?? []),
    navigation: resolveInitialNavigation(hierarchy, startNavigation),
  };
}

function isValidTagList(tags) {
  if (tags.length > LIMITS.MAX_TAGS) return false;
  return tags.every((tag) => tag.length > 0 && tag.length <= LIMITS.MAX_TAG_LENGTH);
}

function isValidCoord(value) {
  return typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= LIMITS.MAX_COORD;
}

export function workspaceReducer(state, action) {
  if (!action || typeof action !== "object") return state;

  switch (action.type) {
    case "navigate": {
      const nextNav = navigate(buildHierarchyFromState(state), state.navigation, action.destination);
      return { ...state, navigation: nextNav };
    }

    case "set-sandbox-role": {
      if (state.mode !== "sandbox" || !["sandbox", "owner", "viewer"].includes(action.role)) return state;
      return {
        ...state,
        simulatedRole: action.role,
        permissions: { canEdit: action.role !== "viewer", canManageAccess: false },
      };
    }

    case "load-universe": {
      const nextMode = action.mode ?? action.role ?? state.mode;
      const normalizedMode = nextMode === "owner" || nextMode === "viewer" ? nextMode : "sandbox";
      const universe = clone(action.universe);
      const galaxies = clone(action.galaxies ?? []);
      const systems = clone(action.systems ?? []);
      const rawGraphs = action.graphs ? clone(action.graphs) : {};
      const revisions = {};
      const systemMeta = {};
      const systemLoadState = {};
      const systemLoadErrors = {};
      const providedLoadStates = action.systemLoadState ?? {};
      const providedMeta = action.systemMeta ?? {};
      const providedErrors = action.systemLoadErrors ?? {};
      for (const sys of systems) {
        const hasGraph = Boolean(action.graphs?.[sys.id] || sys.graph);
        if (!rawGraphs[sys.id] && sys.graph) {
          rawGraphs[sys.id] = clone(sys.graph);
        }
        revisions[sys.id] = Number.isInteger(action.revisions?.[sys.id])
          ? action.revisions[sys.id]
          : (Number.isInteger(sys.revision) ? sys.revision : 0);

        const explicitState = providedLoadStates[sys.id];
        systemLoadState[sys.id] = VALID_LOAD_STATES.has(explicitState)
          ? explicitState
          : (hasGraph ? "loaded" : "idle");
        systemLoadErrors[sys.id] = providedErrors[sys.id]
          ? normalizeLoadError(providedErrors[sys.id])
          : null;
      }
      const { graphs, starColors } = extractGraphsAndColors(rawGraphs, clone(action.starColors ?? {}));
      for (const sys of systems) {
        if (!graphs[sys.id]) graphs[sys.id] = { stars: [], connections: [] };
        if (systemLoadState[sys.id] === "loaded") {
          systemMeta[sys.id] = countsFromGraph(graphs[sys.id]);
        } else {
          const meta = providedMeta[sys.id];
          systemMeta[sys.id] = {
            starCount: Number.isFinite(meta?.starCount)
              ? meta.starCount
              : (Number.isFinite(sys.starCount) ? sys.starCount : 0),
            connectionCount: Number.isFinite(meta?.connectionCount)
              ? meta.connectionCount
              : (Number.isFinite(sys.connectionCount) ? sys.connectionCount : 0),
          };
        }
      }
      const cleanSystems = systems.map(({ id, name, universeId, galaxyId, isDefault }) => ({
        id,
        name,
        universeId: universeId ?? universe.id,
        galaxyId,
        isDefault: Boolean(isDefault),
      }));
      const hierarchy = { universe, galaxies, systems: cleanSystems };
      const navigation = action.navigation
        ? resolveInitialNavigation(hierarchy, action.navigation)
        : navigate(hierarchy, entryNavigation(), { type: "enter" });

      const editVersions = {};
      for (const sys of cleanSystems) {
        editVersions[sys.id] = 0;
      }
      return {
        mode: normalizedMode,
        permissions: permissionsForMode(normalizedMode),
        universe,
        galaxies,
        systems: cleanSystems,
        graphs,
        revisions,
        systemMeta,
        systemLoadState,
        systemLoadErrors,
        editVersions,
        dirtySystems: {},
        starColors,
        grants: clone(action.grants ?? []),
        navigation,
      };
    }

    case "add-galaxy": {
      if (!state.permissions?.canEdit) return state;
      const name = typeof action.name === "string" ? action.name.trim() : "";
      if (!name || name.length > LIMITS.MAX_NAME_LENGTH) return state;
      if (state.galaxies.length >= LIMITS.MAX_GALAXIES || state.systems.length >= LIMITS.MAX_SYSTEMS) {
        return state;
      }
      const galaxyId = action.id ?? generateId("gal");
      const defaultSystemId = action.defaultSystemId ?? generateId("sys");
      const galaxy = { id: galaxyId, name, universeId: state.universe.id };
      const defaultSystem = {
        id: defaultSystemId,
        name: "General",
        universeId: state.universe.id,
        galaxyId,
        isDefault: true,
      };
      return {
        ...state,
        galaxies: [...state.galaxies, galaxy],
        systems: [...state.systems, defaultSystem],
        graphs: { ...state.graphs, [defaultSystemId]: { stars: [], connections: [] } },
        revisions: { ...state.revisions, [defaultSystemId]: 0 },
        systemMeta: { ...state.systemMeta, [defaultSystemId]: { starCount: 0, connectionCount: 0 } },
        systemLoadState: { ...state.systemLoadState, [defaultSystemId]: "loaded" },
        systemLoadErrors: { ...state.systemLoadErrors, [defaultSystemId]: null },
        editVersions: { ...state.editVersions, [defaultSystemId]: 0 },
      };
    }

    case "add-system": {
      if (!state.permissions?.canEdit) return state;
      const name = typeof action.name === "string" ? action.name.trim() : "";
      if (!name || name.length > LIMITS.MAX_NAME_LENGTH) return state;
      if (!state.galaxies.some((galaxy) => galaxy.id === action.galaxyId)) return state;
      if (state.systems.length >= LIMITS.MAX_SYSTEMS) return state;
      const systemId = action.id ?? generateId("sys");
      const system = {
        id: systemId,
        name,
        universeId: state.universe.id,
        galaxyId: action.galaxyId,
        isDefault: false,
      };
      return {
        ...state,
        systems: [...state.systems, system],
        graphs: { ...state.graphs, [systemId]: { stars: [], connections: [] } },
        revisions: { ...state.revisions, [systemId]: 0 },
        systemMeta: { ...state.systemMeta, [systemId]: { starCount: 0, connectionCount: 0 } },
        systemLoadState: { ...state.systemLoadState, [systemId]: "loaded" },
        systemLoadErrors: { ...state.systemLoadErrors, [systemId]: null },
        editVersions: { ...state.editVersions, [systemId]: 0 },
      };
    }

    case "add-star": {
      if (!state.permissions?.canEdit) return state;
      const system = state.systems.find((record) => record.id === action.systemId);
      if (!system) return state;
      if (!isSystemLoadedForEdit(state, system.id)) return state;
      const currentGraph = state.graphs[system.id] ?? { stars: [], connections: [] };
      if (currentGraph.stars.length >= LIMITS.MAX_STARS_PER_SYSTEM) return state;

      const name = typeof action.name === "string" ? action.name.trim() : "";
      if (!name || name.length > LIMITS.MAX_NAME_LENGTH) return state;

      const x = action.position?.x ?? 0;
      const y = action.position?.y ?? 0;
      if (!isValidCoord(x) || !isValidCoord(y)) return state;

      const starId = action.id ?? generateId("star");
      if (currentGraph.stars.some((star) => star.id === starId)) return state;

      const star = {
        id: starId,
        name,
        galaxyId: system.galaxyId,
        systemId: system.id,
        position: { x, y },
      };
      if (action.description !== undefined) {
        if (typeof action.description !== "string" || action.description.length > LIMITS.MAX_DESCRIPTION_LENGTH) {
          return state;
        }
        if (action.description.length > 0) star.description = action.description;
      }
      if (action.tags !== undefined) {
        if (!Array.isArray(action.tags)) return state;
        const normalized = normalizeTags(action.tags);
        if (!isValidTagList(normalized)) return state;
        if (normalized.length > 0) star.tags = normalized;
      }

      const nextColors = action.color && VALID_COLORS.has(action.color)
        ? { ...state.starColors, [starId]: action.color }
        : state.starColors;
      const nextGraph = {
        ...currentGraph,
        stars: [...currentGraph.stars, star],
      };

      return {
        ...state,
        graphs: {
          ...state.graphs,
          [system.id]: nextGraph,
        },
        systemMeta: {
          ...state.systemMeta,
          [system.id]: countsFromGraph(nextGraph),
        },
        editVersions: {
          ...state.editVersions,
          [system.id]: (state.editVersions?.[system.id] ?? 0) + 1,
        },
        dirtySystems: { ...state.dirtySystems, [system.id]: true },
        starColors: nextColors,
      };
    }

    case "update-star": {
      if (!state.permissions?.canEdit) return state;
      if (!isSystemLoadedForEdit(state, action.systemId)) return state;
      const currentGraph = state.graphs[action.systemId];
      if (!currentGraph) return state;
      const index = currentGraph.stars.findIndex((star) => star.id === action.starId);
      if (index === -1) return state;

      const existing = currentGraph.stars[index];
      const nextStar = { ...existing };
      let canonicalChanged = false;

      if ("name" in action) {
        const trimmed = typeof action.name === "string" ? action.name.trim() : "";
        if (!trimmed || trimmed.length > LIMITS.MAX_NAME_LENGTH) return state;
        if (trimmed !== existing.name) {
          nextStar.name = trimmed;
          canonicalChanged = true;
        }
      }

      if ("description" in action) {
        if (action.description === undefined || action.description === "") {
          if (existing.description !== undefined) {
            delete nextStar.description;
            canonicalChanged = true;
          }
        } else if (
          typeof action.description === "string"
          && action.description.length <= LIMITS.MAX_DESCRIPTION_LENGTH
        ) {
          if (action.description !== existing.description) {
            nextStar.description = action.description;
            canonicalChanged = true;
          }
        } else {
          return state;
        }
      }

      if ("tags" in action) {
        if (action.tags === undefined) {
          if (existing.tags !== undefined) {
            delete nextStar.tags;
            canonicalChanged = true;
          }
        } else if (Array.isArray(action.tags)) {
          const normalized = normalizeTags(action.tags);
          if (!isValidTagList(normalized)) return state;
          const prevTags = existing.tags ?? [];
          const tagsDiffer = normalized.length !== prevTags.length
            || normalized.some((tag, i) => tag !== prevTags[i]);
          if (tagsDiffer) {
            if (normalized.length > 0) {
              nextStar.tags = normalized;
            } else {
              delete nextStar.tags;
            }
            canonicalChanged = true;
          }
        } else {
          return state;
        }
      }

      let nextColors = state.starColors;
      let colorChanged = false;
      if ("color" in action && VALID_COLORS.has(action.color) && state.starColors[action.starId] !== action.color) {
        nextColors = { ...state.starColors, [action.starId]: action.color };
        colorChanged = true;
      }

      if (!canonicalChanged && !colorChanged) return state;

      const nextGraphs = canonicalChanged
        ? {
          ...state.graphs,
          [action.systemId]: {
            ...currentGraph,
            stars: currentGraph.stars.map((star, i) => (i === index ? nextStar : star)),
          },
        }
        : state.graphs;

      return {
        ...state,
        graphs: nextGraphs,
        editVersions: {
          ...state.editVersions,
          [action.systemId]: (state.editVersions?.[action.systemId] ?? 0) + 1,
        },
        dirtySystems: { ...state.dirtySystems, [action.systemId]: true },
        starColors: nextColors,
      };
    }

    case "remove-star": {
      if (!state.permissions?.canEdit) return state;
      if (!isSystemLoadedForEdit(state, action.systemId)) return state;
      const currentGraph = state.graphs[action.systemId];
      if (!currentGraph) return state;
      if (!currentGraph.stars.some((star) => star.id === action.starId)) return state;

      const stars = currentGraph.stars.filter((star) => star.id !== action.starId);
      const connections = currentGraph.connections.filter(
        (edge) => edge.source !== action.starId && edge.target !== action.starId,
      );
      const nextColors = { ...state.starColors };
      delete nextColors[action.starId];
      const nextGraph = { stars, connections };

      return {
        ...state,
        graphs: {
          ...state.graphs,
          [action.systemId]: nextGraph,
        },
        systemMeta: {
          ...state.systemMeta,
          [action.systemId]: countsFromGraph(nextGraph),
        },
        editVersions: {
          ...state.editVersions,
          [action.systemId]: (state.editVersions?.[action.systemId] ?? 0) + 1,
        },
        dirtySystems: { ...state.dirtySystems, [action.systemId]: true },
        starColors: nextColors,
      };
    }

    case "graph": {
      if (!state.permissions?.canEdit) return state;
      if (!isSystemLoadedForEdit(state, action.systemId)) return state;
      const currentGraph = state.graphs[action.systemId];
      const graphAction = action.graphAction;
      if (!currentGraph || !graphAction) return state;

      let resolvedAction = graphAction;
      if (graphAction.type === "connect") {
        if (currentGraph.connections.length >= LIMITS.MAX_CONNECTIONS_PER_SYSTEM) return state;
        if (!canConnect(currentGraph, graphAction.source, graphAction.target).allowed) return state;
        resolvedAction = {
          ...graphAction,
          id: graphAction.id ?? generateId("edge"),
        };
      } else if (graphAction.type === "update-connection") {
        const label = typeof graphAction.label === "string" ? graphAction.label : "";
        if (label.trim().length > LIMITS.MAX_NAME_LENGTH) return state;
        const rawTags = Array.isArray(graphAction.tags) ? graphAction.tags : [];
        const normalized = normalizeTags(rawTags);
        if (!isValidTagList(normalized)) return state;
        resolvedAction = { ...graphAction, label, tags: normalized };
      } else if (graphAction.type === "move") {
        const positions = Array.isArray(graphAction.positions) ? graphAction.positions : [];
        if (positions.some((item) => !isValidCoord(item.position?.x) || !isValidCoord(item.position?.y))) {
          return state;
        }
      }

      const nextGraph = graphReducer(currentGraph, resolvedAction);
      if (nextGraph === currentGraph) return state;

      return {
        ...state,
        graphs: {
          ...state.graphs,
          [action.systemId]: nextGraph,
        },
        systemMeta: {
          ...state.systemMeta,
          [action.systemId]: countsFromGraph(nextGraph),
        },
        editVersions: {
          ...state.editVersions,
          [action.systemId]: (state.editVersions?.[action.systemId] ?? 0) + 1,
        },
        dirtySystems: { ...state.dirtySystems, [action.systemId]: true },
      };
    }

    case "set-system-loading": {
      const exists = (action.systemId in state.revisions)
        || state.systems.some((sys) => sys.id === action.systemId);
      if (!exists) return state;
      return {
        ...state,
        systemLoadState: { ...state.systemLoadState, [action.systemId]: "loading" },
        systemLoadErrors: { ...state.systemLoadErrors, [action.systemId]: null },
      };
    }

    case "set-system-load-error": {
      const exists = (action.systemId in state.revisions)
        || state.systems.some((sys) => sys.id === action.systemId);
      if (!exists) return state;
      return {
        ...state,
        systemLoadState: { ...state.systemLoadState, [action.systemId]: "error" },
        systemLoadErrors: {
          ...state.systemLoadErrors,
          [action.systemId]: normalizeLoadError(action.error),
        },
      };
    }

    case "hydrate-system-snapshot": {
      if (!(action.systemId in state.revisions)) return state;
      if (action.preserveDirty && state.dirtySystems?.[action.systemId]) {
        return state;
      }
      if (
        typeof action.minRevision === "number"
        && Number.isInteger(action.revision)
        && action.revision < action.minRevision
      ) {
        return state;
      }
      const { graphs: hydrated } = extractGraphsAndColors({ [action.systemId]: action.graph });
      const hydratedGraph = hydrated[action.systemId];
      const nextStarColors = applySystemStarColors(
        state.starColors,
        state.graphs[action.systemId]?.stars ?? [],
        action.graph,
      );
      return {
        ...state,
        graphs: { ...state.graphs, [action.systemId]: hydratedGraph },
        starColors: nextStarColors,
        revisions: { ...state.revisions, [action.systemId]: action.revision },
        systemMeta: { ...state.systemMeta, [action.systemId]: countsFromGraph(hydratedGraph) },
        systemLoadState: { ...state.systemLoadState, [action.systemId]: "loaded" },
        systemLoadErrors: { ...state.systemLoadErrors, [action.systemId]: null },
      };
    }

    case "apply-live-snapshot": {
      const decision = evaluateLiveSnapshot(state, {
        systemId: action.systemId,
        revision: action.revision,
      });
      if (decision.outcome !== "apply") {
        return state;
      }
      const { graphs: hydrated } = extractGraphsAndColors({ [action.systemId]: action.graph });
      const hydratedGraph = hydrated[action.systemId];
      const nextStarColors = applySystemStarColors(
        state.starColors,
        state.graphs[action.systemId]?.stars ?? [],
        action.graph,
      );
      return {
        ...state,
        graphs: { ...state.graphs, [action.systemId]: hydratedGraph },
        starColors: nextStarColors,
        revisions: { ...state.revisions, [action.systemId]: action.revision },
        systemMeta: { ...state.systemMeta, [action.systemId]: countsFromGraph(hydratedGraph) },
        systemLoadState: { ...state.systemLoadState, [action.systemId]: "loaded" },
        systemLoadErrors: { ...state.systemLoadErrors, [action.systemId]: null },
      };
    }

    case "mark-saved": {
      if (!(action.systemId in state.revisions)) return state;
      const currentEditVersion = state.editVersions?.[action.systemId] ?? 0;
      const hasStaleEditVersion = typeof action.savedEditVersion === "number"
        && action.savedEditVersion !== currentEditVersion;
      if (hasStaleEditVersion) {
        return {
          ...state,
          revisions: { ...state.revisions, [action.systemId]: action.revision },
          systemMeta: {
            ...state.systemMeta,
            [action.systemId]: countsFromGraph(state.graphs[action.systemId]),
          },
          systemLoadState: { ...state.systemLoadState, [action.systemId]: "loaded" },
          systemLoadErrors: { ...state.systemLoadErrors, [action.systemId]: null },
          dirtySystems: { ...state.dirtySystems, [action.systemId]: true },
        };
      }
      const nextGraph = action.graph
        ? extractGraphsAndColors({ [action.systemId]: action.graph }).graphs[action.systemId]
        : state.graphs[action.systemId];
      const nextGraphs = action.graph
        ? {
          ...state.graphs,
          [action.systemId]: nextGraph,
        }
        : state.graphs;
      const nextStarColors = action.graph
        ? applySystemStarColors(state.starColors, state.graphs[action.systemId]?.stars ?? [], action.graph)
        : state.starColors;
      return {
        ...state,
        graphs: nextGraphs,
        starColors: nextStarColors,
        revisions: { ...state.revisions, [action.systemId]: action.revision },
        systemMeta: {
          ...state.systemMeta,
          [action.systemId]: countsFromGraph(nextGraph),
        },
        systemLoadState: { ...state.systemLoadState, [action.systemId]: "loaded" },
        systemLoadErrors: { ...state.systemLoadErrors, [action.systemId]: null },
        dirtySystems: { ...state.dirtySystems, [action.systemId]: false },
      };
    }

    case "restore-snapshot": {
      if (!(action.systemId in state.revisions)) return state;
      const { graphs: restored } = extractGraphsAndColors({ [action.systemId]: action.graph });
      const restoredGraph = restored[action.systemId];
      const nextStarColors = applySystemStarColors(
        state.starColors,
        state.graphs[action.systemId]?.stars ?? [],
        action.graph,
      );
      return {
        ...state,
        graphs: { ...state.graphs, [action.systemId]: restoredGraph },
        starColors: nextStarColors,
        revisions: { ...state.revisions, [action.systemId]: action.revision },
        systemMeta: { ...state.systemMeta, [action.systemId]: countsFromGraph(restoredGraph) },
        systemLoadState: { ...state.systemLoadState, [action.systemId]: "loaded" },
        systemLoadErrors: { ...state.systemLoadErrors, [action.systemId]: null },
        editVersions: { ...state.editVersions, [action.systemId]: 0 },
        dirtySystems: { ...state.dirtySystems, [action.systemId]: false },
      };
    }

    case "reset-workspace": {
      return createWorkspaceState({
        seedRecord: action.seedRecord,
        mode: "sandbox",
        startNavigation: entryNavigation(),
      });
    }

    case "set-grants": {
      return { ...state, grants: clone(action.grants ?? []) };
    }

    default:
      return state;
  }
}
