import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import {
  ApiClientError,
  buildSavePayload,
  createSeedUniverseRecord,
  createZenithApi,
} from "../api/index.js";
import { ToastViewport, useToastManager } from "../components/ui/index.js";
import { CustodyModal, EntryScreen } from "../features/access/index.js";
import { CanvasPrototype } from "../features/canvas-prototype/CanvasPrototype.jsx";
import { CosmosStage } from "../features/cosmos/index.js";
import {
  CommandPalette,
  ConflictDialog,
  CreateEntityDialog,
  InspectorRail,
  LabDrawer,
  SharingDrawer,
  StateOverlays,
  Topbar,
  WayfinderRail,
} from "../features/workspace/index.js";
import {
  parseNavigationHash,
  subscribeNavigationHash,
  syncWindowHash,
} from "./hash-sync.js";
import { entryNavigation, getNavigationContext } from "./navigation.js";
import {
  buildHierarchyFromState,
  createWorkspaceState,
  getActiveGraph,
  getStarColor,
  workspaceReducer,
} from "./session-state.js";

const LEVEL_RANK = { entry: 0, universe: 1, galaxy: 2, system: 3 };
const WARP_LEAVE_IN_MS = 190;
const WARP_LEAVE_OUT_MS = 180;
const WARP_ENTER_MS = 260;

function prefersReducedMotion() {
  return (
    typeof window !== "undefined"
    && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function createInitialState(seedRecord) {
  return createWorkspaceState({
    seedRecord,
    mode: "sandbox",
    startNavigation: entryNavigation(),
  });
}

function pickStarColorsForGraph(graph, starColors) {
  const picked = {};
  if (!starColors || !Array.isArray(graph?.stars)) return picked;
  for (const star of graph.stars) {
    if (star?.id && starColors[star.id]) {
      picked[star.id] = starColors[star.id];
    }
  }
  return picked;
}

function withStarColors(graph, starColors) {
  const next = cloneSafe(graph);
  if (starColors && Array.isArray(next?.stars)) {
    for (const star of next.stars) {
      const color = starColors[star.id];
      if (color) star.color = color;
    }
  }
  return next;
}

function toCustodyPayload(result, isRecovery) {
  if (!result?.universe || !result?.credentials?.ownerKey) return null;
  return {
    universeName: result.universe.name,
    roomCode: result.universe.roomCode,
    ownerKey: result.credentials.ownerKey,
    viewerKey: result.credentials.viewerKey,
    recovery: result.credentials.recovery,
    isRecovery,
  };
}

function buildSystemMetricsMaps(galaxies, systems, graphs, revisions) {
  const starCountsBySystem = {};
  const linkCountsBySystem = {};
  const revisionsBySystem = {};
  const starCountsByGalaxy = {};
  const systemCountsByGalaxy = {};

  for (const galaxy of galaxies) {
    starCountsByGalaxy[galaxy.id] = 0;
    systemCountsByGalaxy[galaxy.id] = 0;
  }
  for (const system of systems) {
    const graph = graphs[system.id] ?? { stars: [], connections: [] };
    const starCount = graph.stars.length;
    starCountsBySystem[system.id] = starCount;
    linkCountsBySystem[system.id] = graph.connections.length;
    revisionsBySystem[system.id] = revisions[system.id] ?? 0;
    starCountsByGalaxy[system.galaxyId] = (starCountsByGalaxy[system.galaxyId] ?? 0) + starCount;
    systemCountsByGalaxy[system.galaxyId] = (systemCountsByGalaxy[system.galaxyId] ?? 0) + 1;
  }
  return {
    starCountsByGalaxy,
    systemCountsByGalaxy,
    starCountsBySystem,
    linkCountsBySystem,
    revisionsBySystem,
  };
}

function buildUniversePayloadFromSnapshots(universeResult, api) {
  const graphs = {};
  const revisions = {};
  return Promise.all(
    (universeResult.systems ?? []).map(async (system) => {
      try {
        const snapshot = await api.graph.getSystemSnapshot(system.id);
        graphs[system.id] = snapshot.graph;
        revisions[system.id] = snapshot.revision;
      } catch {
        graphs[system.id] = { stars: [], connections: [] };
        revisions[system.id] = 0;
      }
    }),
  ).then(() => ({ graphs, revisions }));
}

function cloneSafe(value) {
  if (typeof structuredClone === "function") return structuredClone(value);
  return JSON.parse(JSON.stringify(value));
}

export function App() {
  const toastManager = useToastManager();
  const seedRef = useRef(null);
  if (!seedRef.current) {
    seedRef.current = createSeedUniverseRecord();
  }

  const [labConfig, setLabConfig] = useState({
    backendState: "ready",
    errorCode: "503",
    retryAfter: 15,
    limitMode: "409",
    healthMode: "live",
    simulatedLatencyMs: 42,
  });
  const labConfigRef = useRef(labConfig);
  labConfigRef.current = labConfig;

  const apiRef = useRef(null);
  if (!apiRef.current) {
    apiRef.current = createZenithApi({
      seed: seedRef.current,
      getLabConfig: () => labConfigRef.current,
    });
  }
  const api = apiRef.current;

  const [state, dispatch] = useReducer(workspaceReducer, seedRef.current, createInitialState);
  const stateRef = useRef(state);
  stateRef.current = state;
  const initialHashRef = useRef(typeof window !== "undefined" ? window.location.hash : "");
  const [sessionBootDone, setSessionBootDone] = useState(false);
  const [resumableSession, setResumableSession] = useState(null);

  const shellRef = useRef(null);
  const [mobilePreview, setMobilePreview] = useState(false);
  const [showSpriteSlots, setShowSpriteSlots] = useState(false);
  const [isNarrowViewport, setIsNarrowViewport] = useState(() => (
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(max-width: 768px)").matches
      : false
  ));
  const isMobileLayout = mobilePreview || isNarrowViewport;
  const portalContainer = mobilePreview ? shellRef.current ?? undefined : undefined;

  const [health, setHealth] = useState(null);
  const [healthChecking, setHealthChecking] = useState(false);
  const [labOpen, setLabOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [sharingOpen, setSharingOpen] = useState(false);
  const [createDialog, setCreateDialog] = useState({ open: false, kind: "star" });
  const [pendingCustody, setPendingCustody] = useState(null);
  const [pendingEntryResult, setPendingEntryResult] = useState(null);

  const [leftRailOpen, setLeftRailOpen] = useState(true);
  const [leftRailMobileOpen, setLeftRailMobileOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [mobileSheet, setMobileSheet] = useState("peek");

  const [selection, setSelection] = useState({ type: null, id: null });
  const [warp, setWarp] = useState({ phase: "idle", direction: null, origin: null });
  const warpLeaveTimerRef = useRef(null);
  const warpEnterTimerRef = useRef(null);
  const [fitViewSignal, setFitViewSignal] = useState(0);
  const [connectRequest, setConnectRequest] = useState(null);
  const [conflictState, setConflictState] = useState(null);
  const [conflictOpen, setConflictOpen] = useState(false);
  const [conflictBusy, setConflictBusy] = useState(false);
  const [saveInFlight, setSaveInFlight] = useState(false);
  const [saveTick, setSaveTick] = useState(0);
  const [runtimeNotice, setRuntimeNotice] = useState(null);
  const mountedRef = useRef(true);
  const sessionGenRef = useRef(0);
  const sessionExpiredRef = useRef(false);
  const saveSeqRef = useRef(0);
  const saveTimersRef = useRef(new Map());
  const queuedSaveSystemsRef = useRef(new Set());
  const inFlightSystemsRef = useRef(new Map());
  const pendingSavesRef = useRef(new Map());

  const cancelSystemSave = useCallback((systemId) => {
    const timer = saveTimersRef.current.get(systemId);
    if (timer) {
      clearTimeout(timer);
      saveTimersRef.current.delete(systemId);
    }
    pendingSavesRef.current.delete(systemId);
    queuedSaveSystemsRef.current.delete(systemId);
  }, []);

  const clearSaveTimersAndQueues = useCallback(() => {
    for (const timer of saveTimersRef.current.values()) {
      clearTimeout(timer);
    }
    saveTimersRef.current.clear();
    pendingSavesRef.current.clear();
    queuedSaveSystemsRef.current.clear();
  }, []);

  const resetSaveState = useCallback(() => {
    sessionGenRef.current += 1;
    sessionExpiredRef.current = false;
    clearSaveTimersAndQueues();
    inFlightSystemsRef.current.clear();
    if (mountedRef.current) {
      setSaveInFlight(false);
    }
  }, [clearSaveTimersAndQueues]);

  const hierarchy = useMemo(() => buildHierarchyFromState(state), [
    state.universe,
    state.galaxies,
    state.systems,
  ]);
  const navContext = useMemo(() => getNavigationContext(hierarchy, state.navigation), [
    hierarchy,
    state.navigation,
  ]);
  const { universe, galaxies, galaxy: activeGalaxy, systems: activeGalaxySystems, system: activeSystem } = navContext;
  const isEntry = !universe;
  const canvasLevel = activeSystem ? "system" : activeGalaxy ? "galaxy" : "universe";
  const activeRevision = activeSystem ? (state.revisions[activeSystem.id] ?? 0) : 0;
  const activeIsDirty = activeSystem ? Boolean(state.dirtySystems[activeSystem.id]) : false;
  const activeGraph = useMemo(
    () => (activeSystem ? getActiveGraph(state, activeSystem.id) : { stars: [], connections: [] }),
    [activeSystem, state.graphs],
  );
  const canEdit = state.permissions.canEdit;
  const canManageAccess = state.permissions.canManageAccess;

  const notify = useCallback((description, type = "default", title = undefined) => {
    toastManager.add({ type, title, description });
  }, [toastManager]);

  // Keep viewport breakpoint, preview classes, and debug outlines synced.
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return undefined;
    const mq = window.matchMedia("(max-width: 768px)");
    const onChange = (event) => setIsNarrowViewport(event.matches);
    setIsNarrowViewport(mq.matches);
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") return undefined;
    document.body.classList.toggle("is-mobile-preview", mobilePreview);
    return () => document.body.classList.remove("is-mobile-preview");
  }, [mobilePreview]);

  useEffect(() => {
    if (typeof document === "undefined") return undefined;
    document.body.classList.toggle("show-sprite-slots", showSpriteSlots);
    return () => document.body.classList.remove("show-sprite-slots");
  }, [showSpriteSlots]);

  const wipeToEntryWorkspace = useCallback(({ keepResumableSession = false } = {}) => {
    const current = stateRef.current;
    if (keepResumableSession && current.mode !== "sandbox" && current.universe?.id) {
      setResumableSession({
        universe: {
          id: current.universe.id,
          name: current.universe.name,
          roomCode: current.universe.roomCode,
        },
        role: current.mode,
        permissions: current.permissions,
      });
    } else {
      setResumableSession(null);
    }
    resetSaveState();
    setConflictState(null);
    setConflictOpen(false);
    setConflictBusy(false);
    setRuntimeNotice(null);
    setSelection({ type: null, id: null });
    setPendingCustody(null);
    setPendingEntryResult(null);
    setSharingOpen(false);
    setCommandOpen(false);
    setLabOpen(false);
    setCreateDialog({ open: false, kind: "star" });
    dispatch({ type: "reset-workspace", seedRecord: createSeedUniverseRecord() });
  }, [resetSaveState]);

  // Sync URL hash (#/u/...) through navigation.js without modifying navigation.js.
  useEffect(() => {
    if (!sessionBootDone) return;
    syncWindowHash(state.navigation);
  }, [sessionBootDone, state.navigation]);

  const clearWarpTimers = useCallback(() => {
    if (warpLeaveTimerRef.current) {
      window.clearTimeout(warpLeaveTimerRef.current);
      warpLeaveTimerRef.current = null;
    }
    if (warpEnterTimerRef.current) {
      window.clearTimeout(warpEnterTimerRef.current);
      warpEnterTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearWarpTimers, [clearWarpTimers]);

  const triggerWarpEnter = useCallback((direction) => {
    clearWarpTimers();
    if (prefersReducedMotion()) {
      setWarp({ phase: "idle", direction: null, origin: null });
      return;
    }
    setWarp({ phase: "enter", direction, origin: null });
    warpEnterTimerRef.current = window.setTimeout(() => {
      warpEnterTimerRef.current = null;
      setWarp({ phase: "idle", direction: null, origin: null });
    }, WARP_ENTER_MS);
  }, [clearWarpTimers]);

  const runWarpTransition = useCallback((direction, origin, commit) => {
    clearWarpTimers();
    if (prefersReducedMotion()) {
      commit();
      setWarp({ phase: "idle", direction: null, origin: null });
      return;
    }
    setWarp({ phase: "leave", direction, origin });
    const leaveMs = direction === "in" ? WARP_LEAVE_IN_MS : WARP_LEAVE_OUT_MS;
    warpLeaveTimerRef.current = window.setTimeout(() => {
      warpLeaveTimerRef.current = null;
      commit();
      setWarp({ phase: "enter", direction, origin: null });
      warpEnterTimerRef.current = window.setTimeout(() => {
        warpEnterTimerRef.current = null;
        setWarp({ phase: "idle", direction: null, origin: null });
      }, WARP_ENTER_MS);
    }, leaveMs);
  }, [clearWarpTimers]);

  useEffect(() => {
    return subscribeNavigationHash(hierarchy, (nextNavigation) => {
      const prevRank = LEVEL_RANK[stateRef.current.navigation.screen] ?? 0;
      const nextRank = LEVEL_RANK[nextNavigation.screen] ?? 0;
      if (nextNavigation.screen === "entry") {
        clearWarpTimers();
        setWarp({ phase: "idle", direction: null, origin: null });
        if (stateRef.current.navigation.screen === "entry") return;
        wipeToEntryWorkspace({ keepResumableSession: stateRef.current.mode !== "sandbox" });
        return;
      }
      if (nextRank !== prevRank) {
        triggerWarpEnter(nextRank > prevRank ? "in" : "out");
      }
      dispatch({ type: "navigate", destination: { type: "enter" } });
      if (nextNavigation.galaxyId) {
        dispatch({ type: "navigate", destination: { type: "open-galaxy", id: nextNavigation.galaxyId } });
      }
      if (nextNavigation.systemId) {
        dispatch({ type: "navigate", destination: { type: "open-system", id: nextNavigation.systemId } });
      }
    });
  }, [clearWarpTimers, hierarchy, triggerWarpEnter, wipeToEntryWorkspace]);

  // Real GET /api/health check (respects Lab preset when switched away from Live).
  const healthAbortRef = useRef(null);
  const runHealthCheck = useCallback(async () => {
    healthAbortRef.current?.abort();
    const controller = new AbortController();
    healthAbortRef.current = controller;
    setHealthChecking(true);
    try {
      const result = await api.checkHealth({ signal: controller.signal });
      if (!controller.signal.aborted) {
        setHealth(result);
      }
    } catch {
      if (!controller.signal.aborted) {
        setHealth({
          status: "unreachable",
          source: labConfigRef.current.healthMode,
          httpStatus: null,
          latencyMs: null,
          message: "Could not reach /api/health.",
          checkedAt: new Date().toISOString(),
        });
      }
    } finally {
      if (!controller.signal.aborted) {
        setHealthChecking(false);
      }
    }
  }, [api]);

  useEffect(() => {
    runHealthCheck();
    return () => healthAbortRef.current?.abort();
  }, [labConfig.healthMode, labConfig.simulatedLatencyMs, runHealthCheck]);

  // Global keyboard shortcuts (Cmd/Ctrl+K command palette, Escape closes Lab).
  useEffect(() => {
    function handleKeyDown(event) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        if (isEntry) return;
        event.preventDefault();
        setLabOpen(false);
        setCommandOpen((prev) => !prev);
        return;
      }
      if (event.key === "Escape" && labOpen) {
        event.preventDefault();
        setLabOpen(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isEntry, labOpen]);

  // Close transient overlays on navigation level changes.
  useEffect(() => {
    setLeftRailMobileOpen(false);
    setConnectRequest(null);
  }, [state.navigation.screen, state.navigation.galaxyId, state.navigation.systemId]);

  const sampleCredentials = useMemo(() => {
    const raw = seedRef.current;
    if (!raw?.credentials) return null;
    return {
      roomCode: raw.universe.roomCode,
      ownerKey: raw.credentials.ownerKey,
      viewerKey: raw.credentials.viewerKey,
    };
  }, []);

  const scheduleSave = useCallback((systemId, delayMs = 0) => {
    if (!systemId || stateRef.current.mode !== "owner" || sessionExpiredRef.current) return;
    cancelSystemSave(systemId);
    if (delayMs > 0) {
      const timer = setTimeout(() => {
        saveTimersRef.current.delete(systemId);
        if (!mountedRef.current || stateRef.current.mode !== "owner" || sessionExpiredRef.current) return;
        queuedSaveSystemsRef.current.add(systemId);
        setSaveTick((n) => n + 1);
      }, delayMs);
      saveTimersRef.current.set(systemId, timer);
    } else {
      queuedSaveSystemsRef.current.add(systemId);
      setSaveTick((n) => n + 1);
    }
  }, [cancelSystemSave]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      sessionGenRef.current += 1;
      clearSaveTimersAndQueues();
      inFlightSystemsRef.current.clear();
    };
  }, [clearSaveTimersAndQueues]);

  const persistSystemGraph = useCallback(async (
    systemId,
    overrideGraph = null,
    overrideRevision = null,
    overrideEditVersion = null,
    overrideStarColors = null,
  ) => {
    const current = stateRef.current;
    if (current.mode !== "owner" || !systemId || sessionExpiredRef.current) return null;
    const graphToSave = overrideGraph ?? current.graphs[systemId];
    if (!graphToSave) return null;

    if (inFlightSystemsRef.current.has(systemId) && overrideGraph === null && overrideRevision === null) {
      pendingSavesRef.current.set(systemId, true);
      return null;
    }

    const requestGen = sessionGenRef.current;
    const savedEditVersion = overrideEditVersion ?? (current.editVersions?.[systemId] ?? 0);
    const expectedRevision = overrideRevision ?? (current.revisions[systemId] ?? 0);
    const effectiveStarColors = overrideStarColors ?? current.starColors;
    const payload = buildSavePayload({ id: systemId, ...graphToSave, starColors: effectiveStarColors }, expectedRevision);
    const requestId = ++saveSeqRef.current;

    inFlightSystemsRef.current.set(systemId, requestId);
    setSaveInFlight(true);
    let result = null;
    let shouldRetryPending = false;
    try {
      const saved = await api.graph.saveSystemGraph({
        systemId,
        expectedRevision: payload.expectedRevision,
        stars: payload.stars,
        connections: payload.connections,
      });
      if (!mountedRef.current || requestGen !== sessionGenRef.current) return null;
      dispatch({
        type: "mark-saved",
        systemId,
        revision: saved.revision,
        graph: saved.graph,
        savedEditVersion,
      });
      setConflictState((prev) => (prev?.systemId === systemId ? null : prev));
      setRuntimeNotice((prev) => (prev?.systemId === systemId ? null : prev));
      result = saved;
      shouldRetryPending = true;
    } catch (error) {
      if (!mountedRef.current || requestGen !== sessionGenRef.current) return null;
      if (error instanceof ApiClientError) {
        const isAuthLoss = error.status === 401
          || error.status === 403
          || error.code === "UNAUTHORIZED"
          || error.code === "FORBIDDEN";
        if (isAuthLoss) {
          sessionExpiredRef.current = true;
          clearSaveTimersAndQueues();
          if (error.status === 401 || error.code === "UNAUTHORIZED") {
            setRuntimeNotice({ backendState: "error", errorCode: "401", systemId });
            notify("Session expired (401). Your local draft is preserved — return to Entry to sign back in.", "error");
          } else {
            notify("Access denied (403). Autosave is paused and your local draft is preserved.", "error");
          }
        } else if (error.code === "REVISION_CONFLICT") {
          cancelSystemSave(systemId);
          let serverGraph = null;
          let currentRevision = error.details?.currentRevision ?? (expectedRevision + 1);
          try {
            const latest = await api.graph.getSystemSnapshot(systemId);
            if (!mountedRef.current || requestGen !== sessionGenRef.current) return null;
            serverGraph = latest.graph;
            currentRevision = latest.revision;
          } catch (snapError) {
            if (!mountedRef.current || requestGen !== sessionGenRef.current) return null;
            if (
              snapError instanceof ApiClientError
              && (snapError.status === 401
                || snapError.status === 403
                || snapError.code === "UNAUTHORIZED"
                || snapError.code === "FORBIDDEN")
            ) {
              sessionExpiredRef.current = true;
              clearSaveTimersAndQueues();
              if (snapError.status === 401 || snapError.code === "UNAUTHORIZED") {
                setRuntimeNotice({ backendState: "error", errorCode: "401", systemId });
                notify("Session expired (401). Your local draft is preserved — return to Entry to sign back in.", "error");
              } else {
                notify("Access denied (403). Autosave is paused and your local draft is preserved.", "error");
              }
              return null;
            }
            // Leave serverGraph null so ConflictDialog knows the fetch failed.
          }
          setConflictState({
            systemId,
            systemName: current.systems.find((s) => s.id === systemId)?.name ?? "Star system",
            baseRevision: expectedRevision,
            currentRevision,
            localGraph: cloneSafe(graphToSave),
            localStarColors: pickStarColorsForGraph(graphToSave, effectiveStarColors),
            localEditVersion: savedEditVersion,
            serverGraph,
            serverFetchFailed: serverGraph === null,
          });
          setRuntimeNotice({ backendState: "conflict", systemId });
          notify("Revision conflict (409). Your draft is preserved.", "warn");
        } else if (error.code === "UNIVERSE_LIMIT" || error.code === "PAYLOAD_TOO_LARGE") {
          cancelSystemSave(systemId);
          setRuntimeNotice({
            backendState: "limit",
            limitMode: error.status === 413 ? "413" : "409",
            systemId,
          });
          notify(error.message || "Limit reached. Draft preserved.", "error");
        } else if (error.uncertain) {
          cancelSystemSave(systemId);
          setRuntimeNotice({ backendState: "lost", systemId });
          notify("Write response lost. Reconcile before retrying.", "warn");
        } else {
          const hadPending = pendingSavesRef.current.delete(systemId);
          const retryDelayMs = Number.isFinite(error.retryAfter) && error.retryAfter > 0
            ? Math.min(error.retryAfter * 1000, 30000)
            : 1500;
          if (hadPending && !sessionExpiredRef.current && stateRef.current.mode === "owner") {
            scheduleSave(systemId, retryDelayMs);
            notify(`${error.message || "Could not save changes."} Newer edits remain queued for retry.`, "error");
          } else {
            notify(`${error.message || "Could not save changes."} Changes remain unsaved.`, "error");
          }
        }
      } else {
        const hadPending = pendingSavesRef.current.delete(systemId);
        if (hadPending && !sessionExpiredRef.current && stateRef.current.mode === "owner") {
          scheduleSave(systemId, 1500);
          notify("Could not save changes. Newer edits remain queued for retry.", "error");
        } else {
          notify("Could not save changes. Changes remain unsaved.", "error");
        }
      }
    } finally {
      if (inFlightSystemsRef.current.get(systemId) === requestId) {
        inFlightSystemsRef.current.delete(systemId);
      }
      if (mountedRef.current && requestGen === sessionGenRef.current) {
        setSaveInFlight(inFlightSystemsRef.current.size > 0);
      }
    }

    if (
      shouldRetryPending
      && mountedRef.current
      && requestGen === sessionGenRef.current
      && !sessionExpiredRef.current
      && pendingSavesRef.current.delete(systemId)
      && stateRef.current.mode === "owner"
    ) {
      queuedSaveSystemsRef.current.add(systemId);
      setSaveTick((n) => n + 1);
    }
    return result;
  }, [api, cancelSystemSave, clearSaveTimersAndQueues, notify, scheduleSave]);

  // Run queued saves after React commits updated state into stateRef.
  useEffect(() => {
    if (saveTick === 0 || queuedSaveSystemsRef.current.size === 0) return;
    const systemIds = Array.from(queuedSaveSystemsRef.current);
    queuedSaveSystemsRef.current.clear();
    for (const systemId of systemIds) {
      persistSystemGraph(systemId);
    }
  }, [saveTick, persistSystemGraph]);

  const navigateLevel = useCallback(({ level, galaxyId, systemId, starId, origin = null }) => {
    const currentNav = stateRef.current.navigation;
    const prevRank = LEVEL_RANK[currentNav.screen] ?? 0;
    const nextRank = LEVEL_RANK[level] ?? 0;

    if (level === "entry") {
      clearWarpTimers();
      setWarp({ phase: "idle", direction: null, origin: null });
      if (currentNav.screen !== "entry") {
        wipeToEntryWorkspace({ keepResumableSession: stateRef.current.mode !== "sandbox" });
      }
      setSelection({ type: null, id: null });
      return;
    }

    const commit = () => {
      dispatch({ type: "navigate", destination: { type: "enter" } });
      if ((level === "galaxy" || level === "system") && galaxyId) {
        dispatch({ type: "navigate", destination: { type: "open-galaxy", id: galaxyId } });
      }
      if (level === "system" && systemId) {
        dispatch({ type: "navigate", destination: { type: "open-system", id: systemId } });
      }

      if (starId) {
        setSelection({ type: "star", id: starId });
      } else if (level === "galaxy" && systemId) {
        setSelection({ type: "system", id: systemId });
      } else if (level === "universe" && galaxyId) {
        setSelection({ type: "galaxy", id: galaxyId });
      } else {
        setSelection({ type: null, id: null });
      }
    };

    const viewChanged = (
      level !== currentNav.screen
      || (level === "galaxy" && galaxyId && galaxyId !== currentNav.galaxyId)
      || (level === "system" && systemId && systemId !== currentNav.systemId)
    );

    if (currentNav.screen === "entry") {
      commit();
      triggerWarpEnter("in");
      return;
    }

    if (viewChanged) {
      const direction = nextRank < prevRank ? "out" : "in";
      runWarpTransition(direction, origin, commit);
      return;
    }

    commit();
  }, [clearWarpTimers, runWarpTransition, triggerWarpEnter, wipeToEntryWorkspace]);

  const handleBack = useCallback(() => {
    if (stateRef.current.navigation.screen === "universe") {
      clearWarpTimers();
      setWarp({ phase: "idle", direction: null, origin: null });
      wipeToEntryWorkspace({ keepResumableSession: stateRef.current.mode !== "sandbox" });
      return;
    }
    runWarpTransition("out", null, () => {
      setSelection({ type: null, id: null });
      dispatch({ type: "navigate", destination: { type: "back" } });
    });
  }, [clearWarpTimers, runWarpTransition, wipeToEntryWorkspace]);

  const handleGoEntry = useCallback(async () => {
    const wasPrivate = stateRef.current.mode !== "sandbox";
    wipeToEntryWorkspace({ keepResumableSession: false });
    setSessionBootDone(true);
    if (wasPrivate) {
      try {
        await api.access.logoutSession();
      } catch {
        // Already cleanly wiped locally.
      }
    }
  }, [api, wipeToEntryWorkspace]);

  const handleExploreSandbox = useCallback(() => {
    resetSaveState();
    setResumableSession(null);
    const freshSeed = createSeedUniverseRecord();
    dispatch({
      type: "load-universe",
      mode: "sandbox",
      universe: freshSeed.universe,
      galaxies: freshSeed.galaxies,
      systems: freshSeed.systems,
      graphs: freshSeed.graphs,
      revisions: freshSeed.revisions,
      starColors: freshSeed.starColors,
      grants: freshSeed.grants,
      navigation: {
        screen: "universe",
        universeId: freshSeed.universe.id,
        galaxyId: null,
        systemId: null,
      },
    });
    setSelection({ type: "galaxy", id: freshSeed.galaxies[0]?.id ?? null });
    triggerWarpEnter("in");
    setRuntimeNotice(null);
    setSessionBootDone(true);
    notify("Entered local sandbox. Edits reset when you refresh.", "ok");
  }, [notify, resetSaveState, triggerWarpEnter]);

  const loadAuthorizedUniverse = useCallback(async (
    sessionResult,
    { starColors = null, grants = null, initialHash = "" } = {},
  ) => {
    resetSaveState();
    const requestGen = sessionGenRef.current;
    const uni = await api.access.getUniverse(sessionResult.universe.id);
    if (!mountedRef.current || requestGen !== sessionGenRef.current) return;
    const { graphs, revisions } = await buildUniversePayloadFromSnapshots(uni, api);
    if (!mountedRef.current || requestGen !== sessionGenRef.current) return;
    const resolvedGrants = grants ?? (await api.access.getGrantsSummary?.()) ?? [];
    if (!mountedRef.current || requestGen !== sessionGenRef.current) return;
    const nextHierarchy = {
      universe: uni.universe,
      galaxies: uni.galaxies,
      systems: uni.systems,
    };
    let nextNav = {
      screen: "universe",
      universeId: uni.universe.id,
      galaxyId: null,
      systemId: null,
    };
    if (initialHash) {
      const parsed = parseNavigationHash(initialHash, nextHierarchy);
      if (parsed.screen !== "entry") {
        nextNav = parsed;
      }
    }
    setResumableSession(null);
    dispatch({
      type: "load-universe",
      mode: sessionResult.role,
      universe: uni.universe,
      galaxies: uni.galaxies,
      systems: uni.systems,
      graphs,
      revisions,
      starColors: starColors ?? {},
      grants: resolvedGrants,
      navigation: nextNav,
    });
    setSelection(
      nextNav.screen === "universe"
        ? { type: "galaxy", id: uni.galaxies[0]?.id ?? null }
        : { type: null, id: null },
    );
    triggerWarpEnter("in");
    setRuntimeNotice(null);
    setSessionBootDone(true);
  }, [api, resetSaveState, triggerWarpEnter]);

  // Session-first deep-link boot so `#/u/...` is never clobbered before checking the cookie.
  useEffect(() => {
    const bootGen = sessionGenRef.current;
    const initialHash = initialHashRef.current;
    let cancelled = false;

    (async () => {
      let session = null;
      try {
        session = await api.access.getCurrentSession();
      } catch {
        session = null;
      }
      if (cancelled || !mountedRef.current || sessionGenRef.current !== bootGen) {
        return;
      }
      if (session?.universe?.id) {
        try {
          await loadAuthorizedUniverse(session, { initialHash });
          return;
        } catch {
          if (!cancelled && mountedRef.current) {
            setSessionBootDone(true);
          }
          return;
        }
      }
      if (cancelled || !mountedRef.current || sessionGenRef.current !== bootGen) {
        return;
      }
      if (initialHash) {
        const seedHierarchy = {
          universe: seedRef.current.universe,
          galaxies: seedRef.current.galaxies,
          systems: seedRef.current.systems,
        };
        const parsed = parseNavigationHash(initialHash, seedHierarchy);
        if (parsed.screen !== "entry") {
          dispatch({ type: "navigate", destination: { type: "enter" } });
          if (parsed.galaxyId) {
            dispatch({ type: "navigate", destination: { type: "open-galaxy", id: parsed.galaxyId } });
          }
          if (parsed.systemId) {
            dispatch({ type: "navigate", destination: { type: "open-system", id: parsed.systemId } });
          }
          if (parsed.screen === "universe" && seedRef.current.galaxies[0]) {
            setSelection({ type: "galaxy", id: seedRef.current.galaxies[0].id });
          }
        }
      }
      setSessionBootDone(true);
    })();

    return () => {
      cancelled = true;
    };
  }, [api, loadAuthorizedUniverse]);

  const handleResumeSession = useCallback(async () => {
    if (!resumableSession) return;
    try {
      const current = await api.access.getCurrentSession();
      if (!current?.universe?.id) {
        setResumableSession(null);
        notify("Session expired. Rejoin with your room code and key.", "warn");
        return;
      }
      await loadAuthorizedUniverse(current);
      notify(`Resumed ${current.universe.name} as ${current.role}.`, "ok");
    } catch (error) {
      if (error instanceof ApiClientError && (error.status === 401 || error.code === "UNAUTHORIZED")) {
        setResumableSession(null);
        notify("Session expired. Rejoin with your room code and key.", "warn");
      } else {
        notify(error?.message || "Could not resume session.", "error");
      }
    }
  }, [api, loadAuthorizedUniverse, notify, resumableSession]);

  const handleJoin = useCallback(async (input) => {
    const session = await api.access.joinSession(input);
    await loadAuthorizedUniverse(session);
    notify(`Joined ${session.universe.name} as ${session.role}.`, "ok");
    return session;
  }, [api, loadAuthorizedUniverse, notify]);

  const handleCreateUniverse = useCallback(async (input) => {
    return api.access.createUniverse(input);
  }, [api]);

  const handleRecoverAccess = useCallback(async (input) => {
    return api.access.recoverAccess(input);
  }, [api]);

  const handleCreateSuccess = useCallback((result) => {
    const custody = toCustodyPayload(result, false);
    if (custody) {
      setPendingEntryResult(result);
      setPendingCustody(custody);
    }
  }, []);

  const handleRecoverSuccess = useCallback((result) => {
    const custody = toCustodyPayload(result, true);
    if (custody) {
      setPendingEntryResult(result);
      setPendingCustody(custody);
    }
  }, []);

  const handleAcknowledgeCustody = useCallback(async () => {
    const result = pendingEntryResult;
    setPendingCustody(null);
    setPendingEntryResult(null);
    if (!result) return;
    try {
      await loadAuthorizedUniverse(result);
      notify(
        result.universe?.name ? `Opened ${result.universe.name}.` : "Universe ready.",
        "ok",
      );
    } catch (error) {
      notify(error?.message || "Could not open universe.", "error");
    }
  }, [loadAuthorizedUniverse, notify, pendingEntryResult]);

  // Hierarchy & star CRUD helpers (using additive session-state.js actions + mock autosave).
  const handleCreateEntity = useCallback(async (payload) => {
    if (!canEdit) return;
    if (payload.kind === "galaxy") {
      if (stateRef.current.mode === "owner") {
        try {
          const created = await api.hierarchy.createGalaxy({
            universeId: stateRef.current.universe.id,
            name: payload.name,
          });
          dispatch({
            type: "add-galaxy",
            id: created.galaxy.id,
            defaultSystemId: created.system.id,
            name: created.galaxy.name,
          });
          setSelection({ type: "galaxy", id: created.galaxy.id });
          notify(`Created galaxy "${created.galaxy.name}" with General.`, "ok");
        } catch (error) {
          notify(error?.message || "Could not create galaxy.", "error");
        }
        return;
      }
      dispatch({ type: "add-galaxy", name: payload.name });
      notify(`Added galaxy "${payload.name}" with General.`, "ok");
      return;
    }

    if (payload.kind === "system") {
      if (stateRef.current.mode === "owner") {
        try {
          const created = await api.hierarchy.createSystem({
            galaxyId: payload.galaxyId,
            name: payload.name,
          });
          dispatch({
            type: "add-system",
            id: created.system.id,
            galaxyId: created.system.galaxyId,
            name: created.system.name,
          });
          setSelection({ type: "system", id: created.system.id });
          notify(`Created star system "${created.system.name}".`, "ok");
        } catch (error) {
          notify(error?.message || "Could not create star system.", "error");
        }
        return;
      }
      dispatch({ type: "add-system", galaxyId: payload.galaxyId, name: payload.name });
      notify(`Added star system "${payload.name}".`, "ok");
      return;
    }

    if (payload.kind === "star" && activeSystem) {
      const id = crypto.randomUUID();
      const count = activeGraph.stars.length;
      const position = {
        x: 180 + (count % 4) * 150,
        y: 120 + Math.floor(count / 4) * 115,
      };
      dispatch({
        type: "add-star",
        systemId: activeSystem.id,
        id,
        name: payload.name,
        color: payload.color,
        position,
      });
      setSelection({ type: "star", id });
      scheduleSave(activeSystem.id);
      notify(`Placed "${payload.name}".`, "ok");
    }
  }, [activeGraph.stars.length, activeSystem, api, canEdit, notify, scheduleSave]);

  const handleAddStarAt = useCallback(({ position }) => {
    if (!canEdit || !activeSystem) return;
    const id = crypto.randomUUID();
    const index = activeGraph.stars.length + 1;
    const name = `Star ${index}`;
    dispatch({
      type: "add-star",
      systemId: activeSystem.id,
      id,
      name,
      color: "iris",
      position,
    });
    setSelection({ type: "star", id });
    if (isMobileLayout) setMobileSheet("peek");
    scheduleSave(activeSystem.id);
    notify(`Added "${name}".`, "ok");
  }, [activeGraph.stars.length, activeSystem, canEdit, isMobileLayout, notify, scheduleSave]);

  const handleUpdateStar = useCallback((starId, patch) => {
    if (!canEdit || !activeSystem) return;
    dispatch({
      type: "update-star",
      systemId: activeSystem.id,
      starId,
      ...patch,
    });
    const shouldSave = "name" in patch || "description" in patch || "tags" in patch || "color" in patch;
    if (shouldSave) {
      scheduleSave(activeSystem.id, 350);
    }
  }, [activeSystem, canEdit, scheduleSave]);

  const handleRenameStar = useCallback(({ id, name }) => {
    handleUpdateStar(id, { name });
  }, [handleUpdateStar]);

  const handleDeleteStar = useCallback((starId) => {
    if (!canEdit || !activeSystem) return;
    const starName = activeGraph.stars.find((s) => s.id === starId)?.name ?? "Star";
    dispatch({ type: "remove-star", systemId: activeSystem.id, starId });
    setSelection((prev) => (prev.type === "star" && prev.id === starId ? { type: null, id: null } : prev));
    scheduleSave(activeSystem.id);
    notify(`Removed "${starName}" and its links.`, "default");
  }, [activeGraph.stars, activeSystem, canEdit, notify, scheduleSave]);

  const handleDispatchGraph = useCallback((graphAction) => {
    if (!activeSystem) return;
    dispatch({ type: "graph", systemId: activeSystem.id, graphAction });
    if (graphAction.type !== "move") {
      scheduleSave(activeSystem.id);
    }
  }, [activeSystem, scheduleSave]);

  const handleMoveCommit = useCallback(() => {
    if (activeSystem) {
      scheduleSave(activeSystem.id);
    }
  }, [activeSystem, scheduleSave]);

  const handleUpdateConnection = useCallback((connectionId, patch) => {
    if (!canEdit || !activeSystem) return;
    const existing = activeGraph.connections.find((edge) => edge.id === connectionId);
    if (!existing) return;
    const nextLabel = patch?.label !== undefined ? patch.label : (existing.label ?? "");
    const nextTags = patch?.tags !== undefined ? patch.tags : (existing.tags ?? []);
    dispatch({
      type: "graph",
      systemId: activeSystem.id,
      graphAction: { type: "update-connection", id: connectionId, label: nextLabel, tags: nextTags },
    });
    scheduleSave(activeSystem.id, 350);
  }, [activeGraph.connections, activeSystem, canEdit, scheduleSave]);

  const handleDeleteConnection = useCallback((connectionId) => {
    if (!canEdit || !activeSystem) return;
    dispatch({
      type: "graph",
      systemId: activeSystem.id,
      graphAction: { type: "remove-connection", id: connectionId },
    });
    setSelection((prev) => (prev.type === "edge" && prev.id === connectionId ? { type: null, id: null } : prev));
    scheduleSave(activeSystem.id);
    notify("Connection removed.", "default");
  }, [activeSystem, canEdit, notify, scheduleSave]);

  const handleOpenConflict = useCallback(() => {
    if (!conflictState && activeSystem) {
      const firstStar = activeGraph.stars[0];
      const serverGraph = withStarColors(activeGraph, stateRef.current.starColors);
      if (firstStar && serverGraph.stars[0]) {
        serverGraph.stars[0].description = `${firstStar.description ?? ""} (Updated in another tab.)`.trim();
      }
      setConflictState({
        systemId: activeSystem.id,
        systemName: activeSystem.name,
        baseRevision: activeRevision,
        currentRevision: activeRevision + 1,
        localGraph: cloneSafe(activeGraph),
        localStarColors: pickStarColorsForGraph(activeGraph, stateRef.current.starColors),
        localEditVersion: stateRef.current.editVersions?.[activeSystem.id] ?? 0,
        serverGraph,
        serverFetchFailed: false,
      });
    }
    setConflictOpen(true);
  }, [activeGraph, activeRevision, activeSystem, conflictState]);

  const handleReloadServerSnapshot = useCallback(async () => {
    if (!conflictState) return;
    const requestGen = sessionGenRef.current;
    setConflictBusy(true);
    try {
      if (stateRef.current.mode === "owner") {
        try {
          const latest = await api.graph.getSystemSnapshot(conflictState.systemId);
          if (!mountedRef.current || requestGen !== sessionGenRef.current) return;
          dispatch({
            type: "restore-snapshot",
            systemId: conflictState.systemId,
            graph: latest.graph,
            revision: latest.revision,
          });
          setConflictState(null);
          setConflictOpen(false);
          setRuntimeNotice((prev) => (prev?.systemId === conflictState.systemId ? null : prev));
          notify(`Reloaded rev ${latest.revision}.`, "ok");
        } catch (error) {
          if (!mountedRef.current || requestGen !== sessionGenRef.current) return;
          notify(error?.message || "Could not refresh server snapshot. Conflict kept open.", "error");
        }
        return;
      }

      if (!conflictState.serverGraph) {
        notify("No server snapshot available to reload.", "error");
        return;
      }

      dispatch({
        type: "restore-snapshot",
        systemId: conflictState.systemId,
        graph: conflictState.serverGraph,
        revision: conflictState.currentRevision,
      });
      setConflictState(null);
      setConflictOpen(false);
      setRuntimeNotice(null);
      setLabConfig((prev) => (prev.backendState === "conflict" ? { ...prev, backendState: "ready" } : prev));
      notify(`Reloaded rev ${conflictState.currentRevision} (sandbox preview).`, "ok");
    } finally {
      if (mountedRef.current && requestGen === sessionGenRef.current) {
        setConflictBusy(false);
      }
    }
  }, [api, conflictState, notify]);

  const handleOverwriteServer = useCallback(async () => {
    if (!conflictState || !canEdit || conflictState.serverFetchFailed || !conflictState.serverGraph) return;
    setConflictBusy(true);
    try {
      if (stateRef.current.mode === "owner") {
        const next = await persistSystemGraph(
          conflictState.systemId,
          conflictState.localGraph,
          conflictState.currentRevision,
          conflictState.localEditVersion ?? null,
          conflictState.localStarColors ?? null,
        );
        if (next) {
          setConflictOpen(false);
          setRuntimeNotice((prev) => (prev?.systemId === conflictState.systemId ? null : prev));
          notify(`Saved over rev ${conflictState.currentRevision} (now rev ${next.revision}).`, "ok");
        }
        return;
      }

      const localGraphWithColors = withStarColors(conflictState.localGraph, conflictState.localStarColors);
      dispatch({
        type: "mark-saved",
        systemId: conflictState.systemId,
        revision: conflictState.currentRevision + 1,
        graph: localGraphWithColors,
        savedEditVersion: conflictState.localEditVersion,
      });
      setConflictState(null);
      setConflictOpen(false);
      setRuntimeNotice(null);
      setLabConfig((prev) => (prev.backendState === "conflict" ? { ...prev, backendState: "ready" } : prev));
      notify(`Draft saved as rev ${conflictState.currentRevision + 1} (sandbox preview).`, "ok");
    } finally {
      setConflictBusy(false);
    }
  }, [canEdit, conflictState, notify, persistSystemGraph]);

  const handleReconcileLost = useCallback(async () => {
    if (stateRef.current.mode === "owner") {
      if (!activeSystem) return;
      const requestGen = sessionGenRef.current;
      try {
        const snapshot = await api.graph.getSystemSnapshot(activeSystem.id);
        if (!mountedRef.current || requestGen !== sessionGenRef.current) return;
        const localGraph = stateRef.current.graphs[activeSystem.id] ?? { stars: [], connections: [] };
        const localColors = stateRef.current.starColors;
        const isDirty = Boolean(stateRef.current.dirtySystems[activeSystem.id]);
        const localPayload = JSON.stringify(buildSavePayload({ id: activeSystem.id, ...localGraph, starColors: localColors }, 0));
        const serverPayload = JSON.stringify(buildSavePayload({ id: activeSystem.id, ...snapshot.graph }, 0));
        setRuntimeNotice((prev) => (prev?.systemId === activeSystem.id ? null : prev));
        if (isDirty && localPayload !== serverPayload) {
          setConflictState({
            systemId: activeSystem.id,
            systemName: activeSystem.name,
            baseRevision: stateRef.current.revisions[activeSystem.id] ?? 0,
            currentRevision: snapshot.revision,
            localGraph: cloneSafe(localGraph),
            localStarColors: pickStarColorsForGraph(localGraph, localColors),
            localEditVersion: stateRef.current.editVersions?.[activeSystem.id] ?? 0,
            serverGraph: snapshot.graph,
            serverFetchFailed: false,
          });
          setConflictOpen(true);
          notify(`Server is at rev ${snapshot.revision}. Review differences before saving.`, "warn");
          return;
        }
        dispatch({
          type: "restore-snapshot",
          systemId: activeSystem.id,
          graph: snapshot.graph,
          revision: snapshot.revision,
        });
        notify(`Reconciled to rev ${snapshot.revision}.`, "ok");
      } catch (error) {
        if (!mountedRef.current || requestGen !== sessionGenRef.current) return;
        notify(error?.message || "Could not reconcile snapshot. Draft preserved.", "error");
      }
      return;
    }

    setRuntimeNotice(null);
    setLabConfig((prev) => (prev.backendState === "lost" ? { ...prev, backendState: "ready" } : prev));
    notify("Snapshot reconciled (sandbox preview).", "ok");
  }, [activeSystem, api, notify]);

  const handleRotateViewerKey = useCallback(async (action) => {
    const result = await api.access.rotateViewerKey({
      universeId: stateRef.current.universe.id,
      action,
    });
    const updatedGrants = await api.access.getGrantsSummary?.();
    if (updatedGrants) {
      dispatch({ type: "set-grants", grants: updatedGrants });
    }
    notify(
      action === "rotate" ? "Viewer key rotated." : "Viewer access revoked.",
      action === "rotate" ? "ok" : "warn",
    );
    return result;
  }, [api, notify]);

  const handleDeleteUniverse = useCallback(async () => {
    await api.access.deleteUniverse(stateRef.current.universe.id);
    wipeToEntryWorkspace({ keepResumableSession: false });
    setSessionBootDone(true);
    notify("Universe marked for deletion (202).", "warn");
  }, [api, notify, wipeToEntryWorkspace]);

  const handleLabChangePage = useCallback((nextPage) => {
    if (nextPage === "entry") {
      navigateLevel({ level: "entry" });
      return;
    }
    if (isEntry) {
      dispatch({ type: "navigate", destination: { type: "enter" } });
      if (stateRef.current.galaxies[0]) {
        setSelection({ type: "galaxy", id: stateRef.current.galaxies[0].id });
      }
    }
  }, [isEntry, navigateLevel]);

  const handleLabChangeLevel = useCallback((level) => {
    const fallbackGalaxy = activeGalaxy ?? stateRef.current.galaxies[0] ?? null;
    const fallbackSystem = activeSystem
      ?? stateRef.current.systems.find((s) => s.galaxyId === fallbackGalaxy?.id)
      ?? stateRef.current.systems[0]
      ?? null;
    navigateLevel({
      level,
      galaxyId: fallbackGalaxy?.id ?? null,
      systemId: level === "system" ? fallbackSystem?.id ?? null : null,
    });
  }, [activeGalaxy, activeSystem, navigateLevel]);

  const handleLabChangeHealthPreset = useCallback((preset) => {
    if (preset === "live") {
      setLabConfig((prev) => ({ ...prev, healthMode: "live" }));
    } else if (preset === "degraded") {
      setLabConfig((prev) => ({ ...prev, healthMode: "degraded" }));
    } else {
      setLabConfig((prev) => ({
        ...prev,
        healthMode: "simulated",
        simulatedLatencyMs: Number(preset) || 42,
      }));
    }
  }, []);

  const handleLabChangeBackendState = useCallback((nextState) => {
    setLabConfig((prev) => ({ ...prev, backendState: nextState }));
    if (nextState === "conflict" && activeSystem) {
      const firstStar = activeGraph.stars[0];
      const serverGraph = withStarColors(activeGraph, stateRef.current.starColors);
      if (firstStar && serverGraph.stars[0]) {
        serverGraph.stars[0].description = `${firstStar.description ?? ""} (Server rev updated externally.)`.trim();
      }
      setConflictState({
        systemId: activeSystem.id,
        systemName: activeSystem.name,
        baseRevision: activeRevision,
        currentRevision: activeRevision + 1,
        localGraph: cloneSafe(activeGraph),
        localStarColors: pickStarColorsForGraph(activeGraph, stateRef.current.starColors),
        localEditVersion: stateRef.current.editVersions?.[activeSystem.id] ?? 0,
        serverGraph,
        serverFetchFailed: false,
      });
    }
  }, [activeGraph, activeRevision, activeSystem]);

  const counts = useMemo(() => ({
    galaxies: state.galaxies.length,
    systems: state.systems.length,
    starsInActiveSystem: activeGraph.stars.length,
  }), [activeGraph.stars.length, state.galaxies.length, state.systems.length]);

  const cosmosMetrics = useMemo(
    () => buildSystemMetricsMaps(state.galaxies, state.systems, state.graphs, state.revisions),
    [state.galaxies, state.graphs, state.revisions, state.systems],
  );

  const selectedStar = selection.type === "star"
    ? activeGraph.stars.find((s) => s.id === selection.id) ?? null
    : null;
  const selectedConnection = selection.type === "edge"
    ? activeGraph.connections.find((c) => c.id === selection.id) ?? null
    : null;
  const selectedGalaxy = selection.type === "galaxy"
    ? state.galaxies.find((g) => g.id === selection.id) ?? null
    : activeGalaxy;
  const selectedSystem = selection.type === "system"
    ? state.systems.find((s) => s.id === selection.id) ?? null
    : activeSystem;

  const universeDataForLab = useMemo(() => ({
    universe: state.universe,
    galaxies: state.galaxies,
    systems: state.systems,
    graphs: state.graphs,
    revisions: state.revisions,
    starColors: state.starColors,
    grants: state.grants,
  }), [state.galaxies, state.grants, state.graphs, state.revisions, state.starColors, state.systems, state.universe]);

  const showInspectInToolbar = isMobileLayout || !inspectorOpen;
  const activeBackendState = labConfig.backendState !== "ready"
    ? labConfig.backendState
    : (runtimeNotice?.backendState ?? "ready");
  const activeErrorCode = labConfig.backendState === "error"
    ? labConfig.errorCode
    : (runtimeNotice?.errorCode ?? labConfig.errorCode);
  const activeLimitMode = labConfig.backendState === "limit"
    ? labConfig.limitMode
    : (runtimeNotice?.limitMode ?? labConfig.limitMode);
  const effectiveBackendState = activeBackendState === "ready" && saveInFlight
    ? "loading"
    : activeBackendState;

  const stateOverlayNode = (
    <StateOverlays
      backendState={activeBackendState}
      errorCode={activeErrorCode}
      retryAfter={labConfig.retryAfter}
      limitMode={activeLimitMode}
      canEdit={canEdit}
      canvasLevel={canvasLevel}
      onAddFirstStar={() => setCreateDialog({ open: true, kind: "star" })}
      onRetry={() => {
        setRuntimeNotice(null);
        setLabConfig((prev) => ({ ...prev, backendState: "ready" }));
        runHealthCheck();
      }}
      onReturnToEntry={handleGoEntry}
      onOpenConflict={handleOpenConflict}
      onReconcile={handleReconcileLost}
      onDismissLimit={() => {
        setRuntimeNotice(null);
        setLabConfig((prev) => ({ ...prev, backendState: "ready" }));
      }}
    />
  );

  return (
    <div className="stage">
      <div
        ref={shellRef}
        className={`app-shell${mobilePreview ? " is-mobile-preview" : ""}${showSpriteSlots ? " show-sprite-slots" : ""}`}
      >
        {isEntry ? (
          <EntryScreen
            health={health}
            healthChecking={healthChecking}
            onRecheckHealth={runHealthCheck}
            onToggleLab={() => setLabOpen((prev) => !prev)}
            labOpen={labOpen}
            onExploreSandbox={handleExploreSandbox}
            onJoin={handleJoin}
            onCreateUniverse={handleCreateUniverse}
            onRecoverAccess={handleRecoverAccess}
            onCreateSuccess={handleCreateSuccess}
            onRecoverSuccess={handleRecoverSuccess}
            resumableSession={resumableSession}
            onResumeSession={handleResumeSession}
            sampleCredentials={sampleCredentials}
            portalContainer={portalContainer}
            backendState={labConfig.backendState}
          />
        ) : (
          <>
            <Topbar
              onBack={handleBack}
              onGoHome={handleGoEntry}
              onNavigateLevel={navigateLevel}
              onOpenCommand={() => {
                setLabOpen(false);
                setCommandOpen(true);
              }}
              onOpenSharing={() => {
                setLabOpen(false);
                setSharingOpen(true);
              }}
              onToggleLab={() => setLabOpen((prev) => !prev)}
              labOpen={labOpen}
              health={health}
              healthChecking={healthChecking}
              onRecheckHealth={runHealthCheck}
              backendState={effectiveBackendState}
              errorCode={activeErrorCode}
              limitMode={activeLimitMode}
              mode={state.mode}
              activeRevision={activeRevision}
              isDirty={activeIsDirty}
              universe={universe}
              galaxies={galaxies}
              systems={state.systems}
              activeGalaxy={activeGalaxy}
              activeSystem={activeSystem}
              canvasLevel={canvasLevel}
              portalContainer={portalContainer}
            />

            <div className="workspace" aria-label="Zenith workspace">
              <WayfinderRail
                open={leftRailOpen}
                mobileOpen={leftRailMobileOpen}
                mobilePreview={mobilePreview}
                onOpen={() => {
                  if (isMobileLayout) setLeftRailMobileOpen(true);
                  else setLeftRailOpen(true);
                }}
                onClose={() => {
                  if (isMobileLayout) setLeftRailMobileOpen(false);
                  else setLeftRailOpen(false);
                }}
                universe={universe}
                galaxies={galaxies}
                systems={state.systems}
                graphs={state.graphs}
                revisions={state.revisions}
                starColors={state.starColors}
                canvasLevel={canvasLevel}
                activeGalaxyId={activeGalaxy?.id ?? null}
                activeSystemId={activeSystem?.id ?? null}
                selectedStarId={selection.type === "star" ? selection.id : null}
                selectedGalaxyId={selection.type === "galaxy" ? selection.id : null}
                selectedSystemId={selection.type === "system" ? selection.id : null}
                canEdit={canEdit}
                onSelectUniverse={() => navigateLevel({ level: "universe" })}
                onSelectGalaxy={(galaxyId) => {
                  navigateLevel({ level: "galaxy", galaxyId });
                }}
                onSelectSystem={(systemId, galaxyId) => {
                  navigateLevel({ level: "system", galaxyId, systemId });
                }}
                onSelectStar={(starId, systemId, galaxyId) => {
                  navigateLevel({ level: "system", galaxyId, systemId, starId });
                }}
                onNavigateLevel={navigateLevel}
                onAddEntity={(kind) => setCreateDialog({ open: true, kind })}
              />

              <div className="canvas-warp-host">
                <div
                  className={
                    warp.phase === "leave"
                      ? `canvas-warp-layer ${warp.direction === "out" ? "warp-leave-out" : "warp-leave-in"}`
                      : warp.phase === "enter"
                        ? `canvas-warp-layer ${warp.direction === "out" ? "warp-enter-out" : "warp-enter-in"}`
                        : "canvas-warp-layer"
                  }
                  style={{
                    "--warp-ox": typeof warp.origin?.xPct === "number" ? `${warp.origin.xPct.toFixed(1)}%` : "50%",
                    "--warp-oy": typeof warp.origin?.yPct === "number" ? `${warp.origin.yPct.toFixed(1)}%` : "50%",
                  }}
                >
                  {canvasLevel === "system" && activeSystem ? (
                    <CanvasPrototype
                      key={`${activeSystem.id}:${state.mode}`}
                      graph={activeGraph}
                      dispatchGraph={handleDispatchGraph}
                      system={activeSystem}
                      navigationContext={{ universe, galaxy: activeGalaxy }}
                      canEdit={canEdit}
                      minimalChrome
                      selectedStar={selection.type === "star" ? selection.id : null}
                      onSelectStar={(id) => {
                        setSelection({ type: "star", id });
                        if (isMobileLayout) setMobileSheet("peek");
                      }}
                      selectedEdge={selection.type === "edge" ? selection.id : null}
                      onSelectEdge={(id) => {
                        setSelection({ type: "edge", id });
                        if (isMobileLayout) setMobileSheet("peek");
                      }}
                      onClearSelection={() => setSelection({ type: null, id: null })}
                      onAddStar={handleAddStarAt}
                      onRenameStar={handleRenameStar}
                      onRemoveStar={handleDeleteStar}
                      onInspectEntity={(type, id) => {
                        setSelection({ type, id });
                        if (isMobileLayout) setMobileSheet("full");
                        else setInspectorOpen(true);
                      }}
                      getStarColor={(id) => getStarColor(state, id)}
                      showInspectInToolbar={showInspectInToolbar}
                      hideLevelHint={activeBackendState !== "ready"}
                      openEdgeCardOnSelect={!inspectorOpen || isMobileLayout}
                      onMoveCommit={handleMoveCommit}
                      onZoomOut={handleBack}
                      zoomOutLabel={activeGalaxy?.name ?? "galaxy"}
                      fitViewSignal={fitViewSignal}
                      connectRequest={connectRequest}
                      overlayChildren={stateOverlayNode}
                    />
                  ) : (
                    <CosmosStage
                      canvasLevel={canvasLevel}
                      universe={universe}
                      galaxies={galaxies}
                      activeGalaxy={activeGalaxy}
                      systems={activeGalaxySystems}
                      selectedGalaxyId={selection.type === "galaxy" ? selection.id : null}
                      selectedSystemId={selection.type === "system" ? selection.id : null}
                      starCountsByGalaxy={cosmosMetrics.starCountsByGalaxy}
                      systemCountsByGalaxy={cosmosMetrics.systemCountsByGalaxy}
                      starCountsBySystem={cosmosMetrics.starCountsBySystem}
                      linkCountsBySystem={cosmosMetrics.linkCountsBySystem}
                      revisionsBySystem={cosmosMetrics.revisionsBySystem}
                      disableInnerWarp
                      canEdit={canEdit}
                      hideLevelHint={activeBackendState !== "ready"}
                      onSelectGalaxy={(galaxyId) => {
                        setSelection({ type: "galaxy", id: galaxyId });
                        if (isMobileLayout) setMobileSheet("peek");
                      }}
                      onEnterGalaxy={(galaxyId, origin) => {
                        navigateLevel({ level: "galaxy", galaxyId, origin });
                      }}
                      onAddGalaxy={() => setCreateDialog({ open: true, kind: "galaxy" })}
                      onSelectSystem={(systemId) => {
                        setSelection({ type: "system", id: systemId });
                        if (isMobileLayout) setMobileSheet("peek");
                      }}
                      onEnterSystem={(systemId, origin) => {
                        navigateLevel({
                          level: "system",
                          galaxyId: activeGalaxy?.id,
                          systemId,
                          origin,
                        });
                      }}
                      onAddSystem={() => setCreateDialog({ open: true, kind: "system" })}
                      onZoomOutToUniverse={() => navigateLevel({ level: "universe" })}
                      onClearSelection={() => setSelection({ type: null, id: null })}
                      overlayChildren={stateOverlayNode}
                    />
                  )}
                </div>
              </div>

              <InspectorRail
                open={inspectorOpen}
                mobileSheet={mobileSheet}
                mobilePreview={mobilePreview}
                onOpen={() => setInspectorOpen(true)}
                onClose={() => setInspectorOpen(false)}
                onMobileSheetChange={setMobileSheet}
                onCycleMobileSheet={() => {
                  setMobileSheet((prev) => (prev === "collapsed" ? "peek" : prev === "peek" ? "full" : "peek"));
                }}
                canvasLevel={canvasLevel}
                universe={universe}
                galaxies={galaxies}
                systems={state.systems}
                graphs={state.graphs}
                revisions={state.revisions}
                starColors={state.starColors}
                activeGalaxy={activeGalaxy}
                activeSystem={activeSystem}
                selectedStar={selectedStar}
                selectedConnection={selectedConnection}
                selectedGalaxy={selectedGalaxy}
                selectedSystem={selectedSystem}
                canEdit={canEdit}
                onClearSelection={() => setSelection({ type: null, id: null })}
                onUpdateStar={handleUpdateStar}
                onDeleteStar={handleDeleteStar}
                onStartConnect={(starId) => {
                  setConnectRequest({ starId, nonce: Date.now() });
                  if (isMobileLayout) setMobileSheet("collapsed");
                }}
                onSelectConnection={(connectionId) => setSelection({ type: "edge", id: connectionId })}
                onUpdateConnection={handleUpdateConnection}
                onDeleteConnection={handleDeleteConnection}
                onEnterGalaxy={(galaxyId) => navigateLevel({ level: "galaxy", galaxyId })}
                onOpenSystem={(systemId) => {
                  const targetSystem = state.systems.find((s) => s.id === systemId);
                  if (targetSystem) {
                    navigateLevel({ level: "system", galaxyId: targetSystem.galaxyId, systemId });
                  }
                }}
                portalContainer={portalContainer}
              />
            </div>

            <CommandPalette
              open={commandOpen}
              onOpenChange={setCommandOpen}
              galaxies={galaxies}
              systems={state.systems}
              graphs={state.graphs}
              revisions={state.revisions}
              canEdit={canEdit}
              onAddStar={() => setCreateDialog({ open: true, kind: "star" })}
              onCreateGalaxy={() => setCreateDialog({ open: true, kind: "galaxy" })}
              onCreateSystem={() => setCreateDialog({ open: true, kind: "system" })}
              onFitView={() => setFitViewSignal((n) => n + 1)}
              onZoomOutLevel={handleBack}
              onToggleWayfinder={() => {
                if (isMobileLayout) setLeftRailMobileOpen((v) => !v);
                else setLeftRailOpen((v) => !v);
              }}
              onToggleInspector={() => setInspectorOpen((v) => !v)}
              onOpenSharing={() => setSharingOpen(true)}
              onOpenLab={() => setLabOpen(true)}
              onGoEntry={handleGoEntry}
              onNavigateLevel={navigateLevel}
              portalContainer={portalContainer}
            />

            <SharingDrawer
              open={sharingOpen}
              onOpenChange={setSharingOpen}
              universe={universe}
              grants={state.grants}
              mode={state.mode}
              canManageAccess={canManageAccess}
              onRotateViewerKey={handleRotateViewerKey}
              onDeleteUniverse={handleDeleteUniverse}
              portalContainer={portalContainer}
            />

            <CreateEntityDialog
              open={createDialog.open}
              kind={createDialog.kind}
              onOpenChange={(open) => setCreateDialog((prev) => ({ ...prev, open }))}
              galaxies={galaxies}
              activeGalaxyId={activeGalaxy?.id ?? null}
              counts={counts}
              onSubmit={handleCreateEntity}
              portalContainer={portalContainer}
            />

            <ConflictDialog
              open={conflictOpen}
              onOpenChange={setConflictOpen}
              systemName={conflictState?.systemName ?? activeSystem?.name ?? "Star system"}
              baseRevision={conflictState?.baseRevision ?? activeRevision}
              currentRevision={conflictState?.currentRevision ?? activeRevision + 1}
              localGraph={conflictState?.localGraph ?? activeGraph}
              serverGraph={conflictState ? conflictState.serverGraph : activeGraph}
              serverFetchFailed={Boolean(conflictState?.serverFetchFailed)}
              canEdit={canEdit}
              busy={conflictBusy}
              onReloadServer={handleReloadServerSnapshot}
              onOverwriteServer={handleOverwriteServer}
              onKeepOffline={() => setConflictOpen(false)}
              portalContainer={portalContainer}
            />
          </>
        )}

        <LabDrawer
          open={labOpen}
          onClose={() => setLabOpen(false)}
          page={isEntry ? "entry" : "workspace"}
          onChangePage={handleLabChangePage}
          canvasLevel={canvasLevel}
          onChangeLevel={handleLabChangeLevel}
          backendState={labConfig.backendState}
          onChangeBackendState={handleLabChangeBackendState}
          errorCode={labConfig.errorCode}
          onChangeErrorCode={(errorCode) => setLabConfig((prev) => ({ ...prev, errorCode }))}
          limitMode={labConfig.limitMode}
          onChangeLimitMode={(limitMode) => setLabConfig((prev) => ({ ...prev, limitMode }))}
          role={state.mode}
          onChangeRole={(role) => dispatch({ type: "set-mode", mode: role })}
          mobilePreview={mobilePreview}
          onChangeMobilePreview={setMobilePreview}
          healthMode={labConfig.healthMode}
          simulatedLatencyMs={labConfig.simulatedLatencyMs}
          onChangeHealthPreset={handleLabChangeHealthPreset}
          showSpriteSlots={showSpriteSlots}
          onToggleSpriteSlots={setShowSpriteSlots}
          universeData={universeDataForLab}
          activeSystemId={activeSystem?.id ?? null}
        />

        <CustodyModal
          open={Boolean(pendingCustody)}
          custody={pendingCustody}
          onAcknowledge={handleAcknowledgeCustody}
          portalContainer={portalContainer}
        />

        <ToastViewport container={portalContainer} />
      </div>
    </div>
  );
}
