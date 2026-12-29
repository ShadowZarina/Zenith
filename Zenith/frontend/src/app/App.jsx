import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import {
  ApiClientError,
  LIVE_CLOSE_ACCESS_ENDED,
  LIVE_CLOSE_UNIVERSE_DELETED,
  buildSavePayload,
  createLiveClient,
  createSeedUniverseRecord,
  createZenithApi,
  normalizeRoomCode,
  stripRoomCodeMask,
} from "../api/index.js";
import { Button, ToastViewport, useToastManager } from "../components/ui/index.js";
import { AccessEndedDialog } from "../features/access/AccessEndedDialog.jsx";
import { CustodyModal, EntryScreen, ViewerJoinDialog } from "../features/access/index.js";
import { CanvasPrototype } from "../features/canvas-prototype/CanvasPrototype.jsx";
import { CosmosStage } from "../features/cosmos/index.js";
import {
  CommandPalette,
  ConflictDialog,
  CreateEntityDialog,
  InspectorRail,
  LabDrawer,
  LiveSyncPill,
  RenameEntityDialog,
  SharingDrawer,
  StateOverlays,
  Topbar,
  WayfinderRail,
} from "../features/workspace/index.js";
import {
  clearWindowHash,
  parseInviteHash,
  parseNavigationHash,
  syncWindowHash,
} from "./hash-sync.js";
import { entryNavigation, getNavigationContext } from "./navigation.js";
import {
  buildHierarchyFromState,
  createWorkspaceState,
  evaluateLiveSnapshot,
  getActiveGraph,
  getStarColor,
  getSystemCounts,
  isLiveWorkspaceMode,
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
    viewerAccess: result.universe.viewerAccess ?? "key",
    ownerKey: result.credentials.ownerKey,
    viewerKey: result.credentials.viewerKey,
    recovery: result.credentials.recovery,
    isRecovery,
  };
}

export function resolveActiveNotice(runtimeNotice, activeSystemId) {
  if (!runtimeNotice) return null;
  if (runtimeNotice.session) return runtimeNotice.session;
  if (!activeSystemId) return null;
  return runtimeNotice.bySystem?.[activeSystemId] ?? null;
}

export function resolveWorkspaceCardSelection(selection, galaxies = [], systems = []) {
  const selectedGalaxy = selection?.type === "galaxy"
    ? galaxies.find((g) => g.id === selection.id) ?? null
    : null;
  const selectedSystem = selection?.type === "system"
    ? systems.find((s) => s.id === selection.id) ?? null
    : null;
  return { selectedGalaxy, selectedSystem };
}

export async function readViewerAccess(access, universeId) {
  const current = await access.getCurrentSession();
  if (current?.role !== "owner" || current.universe?.id !== universeId) {
    throw new ApiClientError({ status: 401, code: "UNAUTHORIZED", message: "Your owner session has changed." });
  }
  const { viewerAccess } = current.universe;
  if (!["key", "public", "off"].includes(viewerAccess)) {
    throw new ApiClientError({ code: "INTERNAL_ERROR", message: "The server did not confirm viewer access." });
  }
  return { viewerAccess };
}

export async function requestJoin(access, input, confirmedOwnerId, isCurrent) {
  if (input.role === "viewer") {
    const current = await access.getCurrentSession();
    if (!isCurrent()) return null;
    if (current?.role === "owner" && current.universe.id !== confirmedOwnerId) {
      return { ownerSession: current };
    }
  }
  return { session: await access.joinSession(input) };
}

export async function executeEntityRename({
  mode,
  canEdit = false,
  kind,
  targetId,
  name,
  hierarchyApi,
  isCurrent = () => true,
  dispatch,
  onUnauthorized,
  onRenamed,
}) {
  if (!canEdit || mode === "viewer") return null;
  const trimmed = typeof name === "string" ? name.trim() : "";
  if (!trimmed || !targetId) return null;
  if (kind !== "universe" && kind !== "galaxy" && kind !== "system") return null;

  if (mode === "owner") {
    try {
      if (kind === "universe") {
        const res = await hierarchyApi.renameUniverse(targetId, trimmed);
        if (!isCurrent()) return null;
        const confirmedId = res?.universe?.id ?? targetId;
        const confirmedName = res?.universe?.name ?? trimmed;
        dispatch({ type: "rename-universe", id: confirmedId, name: confirmedName });
        onRenamed?.({ kind, id: confirmedId, name: confirmedName });
        return { kind, id: confirmedId, name: confirmedName };
      }
      if (kind === "galaxy") {
        const res = await hierarchyApi.renameGalaxy(targetId, trimmed);
        if (!isCurrent()) return null;
        const confirmedId = res?.galaxy?.id ?? targetId;
        const confirmedName = res?.galaxy?.name ?? trimmed;
        dispatch({ type: "rename-galaxy", id: confirmedId, name: confirmedName });
        onRenamed?.({ kind, id: confirmedId, name: confirmedName });
        return { kind, id: confirmedId, name: confirmedName };
      }
      const res = await hierarchyApi.renameSystem(targetId, trimmed);
      if (!isCurrent()) return null;
      const confirmedId = res?.system?.id ?? targetId;
      const confirmedName = res?.system?.name ?? trimmed;
      dispatch({ type: "rename-system", id: confirmedId, name: confirmedName });
      onRenamed?.({ kind, id: confirmedId, name: confirmedName });
      return { kind, id: confirmedId, name: confirmedName };
    } catch (error) {
      const isUnauthorized = (
        error instanceof ApiClientError
        && (error.status === 401 || error.code === "UNAUTHORIZED")
      ) || error?.status === 401 || error?.code === "UNAUTHORIZED";
      if (isUnauthorized) {
        if (isCurrent()) {
          onUnauthorized?.({ code: LIVE_CLOSE_ACCESS_ENDED });
        }
        return null;
      }
      throw error;
    }
  }

  if (kind === "universe") {
    dispatch({ type: "rename-universe", id: targetId, name: trimmed });
  } else if (kind === "galaxy") {
    dispatch({ type: "rename-galaxy", id: targetId, name: trimmed });
  } else {
    dispatch({ type: "rename-system", id: targetId, name: trimmed });
  }
  onRenamed?.({ kind, id: targetId, name: trimmed });
  return { kind, id: targetId, name: trimmed };
}

export function buildSystemMetricsMaps(
  galaxies,
  systems,
  graphs,
  revisions,
  systemMeta = {},
  systemLoadState,
) {
  const starCountsBySystem = {};
  const linkCountsBySystem = {};
  const revisionsBySystem = {};
  const starCountsByGalaxy = {};
  const systemCountsByGalaxy = {};

  for (const galaxy of galaxies) {
    starCountsByGalaxy[galaxy.id] = 0;
    systemCountsByGalaxy[galaxy.id] = 0;
  }
  const countsState = systemLoadState === undefined
    ? { graphs, systemMeta }
    : { graphs, systemMeta, systemLoadState };
  for (const system of systems) {
    const { starCount, connectionCount } = getSystemCounts(countsState, system.id);
    starCountsBySystem[system.id] = starCount;
    linkCountsBySystem[system.id] = connectionCount;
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

function createBootErrorPayload(error, fallbackMessage) {
  const payload = {
    message: error?.message || fallbackMessage,
  };
  if (error?.code) {
    payload.code = error.code;
  }
  return payload;
}

function cloneSafe(value) {
  if (typeof structuredClone === "function") return structuredClone(value);
  return JSON.parse(JSON.stringify(value));
}

export function captureKickOutContext(state, code) {
  if (!state || !isLiveWorkspaceMode(state.mode)) return null;
  return {
    code: code === LIVE_CLOSE_UNIVERSE_DELETED ? LIVE_CLOSE_UNIVERSE_DELETED : LIVE_CLOSE_ACCESS_ENDED,
    role: state.mode,
    roomCode: normalizeRoomCode(stripRoomCodeMask(state.universe?.roomCode ?? "")) || "",
  };
}

export function createLiveSyncController({
  liveClient,
  fetchSystemSnapshot,
  fetchUniverse,
  getState,
  dispatch,
  isSaveInFlight = () => false,
  onSnapshotApplied,
  onRefreshStateChange,
  onHierarchyRefreshStateChange,
  onDirtyConflict,
  onAccessEnded,
}) {
  let disposed = false;
  let activeSystemId = null;
  let subscriptionConfirmed = false;
  let hasConnected = false;
  let sawConnectionDrop = false;
  let requestSeq = 0;
  let hierarchySeq = 0;
  let inFlightHierarchy = null;

  const inFlightBySystem = new Map();
  const announcedRevisionBySystem = new Map();
  const followUpAttemptedRevisionBySystem = new Map();
  const deferredAfterSaveSystems = new Map();

  function dispose() {
    if (disposed) return;
    disposed = true;
    activeSystemId = null;
    subscriptionConfirmed = false;
    hasConnected = false;
    sawConnectionDrop = false;
    inFlightHierarchy = null;
    inFlightBySystem.clear();
    deferredAfterSaveSystems.clear();
    liveClient?.disconnect?.();
  }

  function handleAccessEnded({ code, reason } = {}) {
    if (disposed) return;
    const normalizedCode = code === LIVE_CLOSE_UNIVERSE_DELETED
      ? LIVE_CLOSE_UNIVERSE_DELETED
      : LIVE_CLOSE_ACCESS_ENDED;
    const normalizedReason = normalizedCode === LIVE_CLOSE_UNIVERSE_DELETED
      ? "universe-deleted"
      : (reason || "access-ended");
    dispose();
    onAccessEnded?.({ code: normalizedCode, reason: normalizedReason });
  }

  function runFetch(systemId, { source = "live", isCatchUp = false } = {}) {
    if (disposed || !systemId) return Promise.resolve(null);

    const existing = inFlightBySystem.get(systemId);
    if (existing && source === "live") {
      if (isCatchUp) {
        existing.needsCatchUpRefetch = true;
      }
      return existing.promise;
    }

    const requestId = ++requestSeq;
    const entry = {
      requestId,
      source,
      needsCatchUpRefetch: false,
      promise: null,
    };
    inFlightBySystem.set(systemId, entry);
    onRefreshStateChange?.({ systemId, status: "refreshing" });

    const promise = (async () => {
      try {
        const snapshot = await fetchSystemSnapshot(systemId);
        if (disposed || activeSystemId !== systemId) return null;
        const activeEntry = inFlightBySystem.get(systemId);
        if (!activeEntry || activeEntry.requestId !== requestId) return null;
        inFlightBySystem.delete(systemId);

        const currentState = getState();
        if (!currentState || !isLiveWorkspaceMode(currentState.mode)) return null;
        if (isSaveInFlight(systemId)) {
          const prevAnnounced = announcedRevisionBySystem.get(systemId) ?? 0;
          if (Number.isInteger(snapshot?.revision) && snapshot.revision > prevAnnounced) {
            announcedRevisionBySystem.set(systemId, snapshot.revision);
          }
          const needsCatchUp = isCatchUp || activeEntry.needsCatchUpRefetch;
          deferredAfterSaveSystems.set(systemId, needsCatchUp || deferredAfterSaveSystems.get(systemId) === true);
          return null;
        }

        const decision = evaluateLiveSnapshot(currentState, {
          systemId,
          revision: snapshot?.revision,
        });
        if (decision.outcome === "apply") {
          dispatch({
            type: "apply-live-snapshot",
            systemId,
            revision: snapshot.revision,
            graph: snapshot.graph,
          });
          onSnapshotApplied?.({
            systemId,
            revision: snapshot.revision,
            graph: snapshot.graph,
          });
        } else if (decision.outcome === "conflict") {
          onDirtyConflict?.({
            systemId,
            baseRevision: decision.baseRevision,
            currentRevision: snapshot.revision,
            serverGraph: snapshot.graph,
          });
        }

        const highestAnnounced = announcedRevisionBySystem.get(systemId) ?? 0;
        const lastAttempted = followUpAttemptedRevisionBySystem.get(systemId) ?? 0;
        const behind = Number.isInteger(snapshot?.revision) && highestAnnounced > snapshot.revision;
        if (behind && highestAnnounced > lastAttempted) {
          followUpAttemptedRevisionBySystem.set(systemId, highestAnnounced);
          void runFetch(systemId, { source: "live" });
        } else if (activeEntry.needsCatchUpRefetch) {
          void runFetch(systemId, { source: "live" });
        } else if (behind || (decision.outcome === "ignore" && snapshot?.revision !== decision.currentRevision)) {
          // A stale follow-up must leave a retry available without starting an endless loop.
          onRefreshStateChange?.({ systemId, status: "failed" });
        } else if (subscriptionConfirmed && decision.outcome !== "conflict") {
          onRefreshStateChange?.({ systemId, status: "current", revision: snapshot.revision });
        }

        return snapshot;
      } catch (error) {
        if (disposed || activeSystemId !== systemId) return null;
        const activeEntry = inFlightBySystem.get(systemId);
        if (!activeEntry || activeEntry.requestId !== requestId) return null;
        inFlightBySystem.delete(systemId);

        const isUnauthorized = (
          error instanceof ApiClientError
          && (error.status === 401 || error.code === "UNAUTHORIZED")
        ) || error?.status === 401 || error?.code === "UNAUTHORIZED";

        if (isUnauthorized) {
          handleAccessEnded({ code: LIVE_CLOSE_ACCESS_ENDED, reason: "access-ended" });
          return null;
        }

        const currentState = getState();
        if (activeEntry.needsCatchUpRefetch) {
          return runFetch(systemId, { isCatchUp: true });
        }
        onRefreshStateChange?.({ systemId, status: "failed" });
        if (currentState && currentState.systemLoadState?.[systemId] !== "loaded") {
          dispatch({
            type: "set-system-load-error",
            systemId,
            error: {
              status: error?.status,
              code: error?.code,
              message: error?.message || "Could not load this star system.",
            },
          });
        }
        return null;
      }
    })();

    entry.promise = promise;
    return promise;
  }

  function refreshHierarchy(requestedUniverseId = null) {
    if (disposed || typeof fetchUniverse !== "function") {
      return Promise.resolve(null);
    }
    const currentState = getState();
    if (!currentState || !isLiveWorkspaceMode(currentState.mode) || !currentState.universe?.id) {
      return Promise.resolve(null);
    }
    const universeId = currentState.universe.id;
    if (requestedUniverseId && requestedUniverseId !== universeId) {
      return Promise.resolve(null);
    }

    if (inFlightHierarchy && inFlightHierarchy.universeId === universeId) {
      inFlightHierarchy.needsFollowUp = true;
      return inFlightHierarchy.promise;
    }

    const entry = {
      requestId: ++hierarchySeq,
      universeId,
      needsFollowUp: false,
      promise: null,
    };
    inFlightHierarchy = entry;
    onHierarchyRefreshStateChange?.({ universeId, status: "refreshing" });

    const promise = (async () => {
      try {
        const uni = await fetchUniverse(universeId);
        if (disposed || inFlightHierarchy !== entry) return null;
        inFlightHierarchy = null;

        const latestState = getState();
        if (
          !latestState
          || !isLiveWorkspaceMode(latestState.mode)
          || latestState.universe?.id !== universeId
        ) {
          return null;
        }
        if (!uni?.universe?.id || uni.universe.id !== universeId) {
          onHierarchyRefreshStateChange?.({ universeId, status: "failed" });
          return null;
        }

        dispatch({
          type: "merge-hierarchy",
          universe: uni.universe,
          galaxies: uni.galaxies,
          systems: uni.systems,
        });

        if (entry.needsFollowUp) {
          return refreshHierarchy(universeId);
        }
        onHierarchyRefreshStateChange?.({ universeId, status: "current" });
        return uni;
      } catch (error) {
        if (disposed || inFlightHierarchy !== entry) return null;
        inFlightHierarchy = null;

        const latestState = getState();
        if (
          !latestState
          || !isLiveWorkspaceMode(latestState.mode)
          || latestState.universe?.id !== universeId
        ) {
          return null;
        }

        const isUnauthorized = (
          error instanceof ApiClientError
          && (error.status === 401 || error.code === "UNAUTHORIZED")
        ) || error?.status === 401 || error?.code === "UNAUTHORIZED";

        if (isUnauthorized) {
          handleAccessEnded({ code: LIVE_CLOSE_ACCESS_ENDED, reason: "access-ended" });
          return null;
        }

        if (entry.needsFollowUp) {
          return refreshHierarchy(universeId);
        }
        onHierarchyRefreshStateChange?.({ universeId, status: "failed" });
        return null;
      }
    })();

    entry.promise = promise;
    return promise;
  }

  return {
    selectSystem(systemId, { force = false } = {}) {
      if (disposed) return Promise.resolve(null);
      const nextId = typeof systemId === "string" && systemId.trim().length > 0
        ? systemId.trim()
        : null;
      if (!nextId) {
        if (activeSystemId) {
          inFlightBySystem.delete(activeSystemId);
        }
        activeSystemId = null;
        subscriptionConfirmed = false;
        onRefreshStateChange?.(null);
        liveClient?.subscribe?.(null);
        return Promise.resolve(null);
      }
      if (nextId === activeSystemId && !force) {
        return inFlightBySystem.get(nextId)?.promise ?? Promise.resolve(null);
      }
      if (activeSystemId && activeSystemId !== nextId) {
        inFlightBySystem.delete(activeSystemId);
      }

      activeSystemId = nextId;
      subscriptionConfirmed = false;
      // Load immediately while the server authorizes the subscription.
      liveClient?.subscribe?.(nextId);

      const currentState = getState();
      if (!currentState || !isLiveWorkspaceMode(currentState.mode)) {
        return Promise.resolve(null);
      }
      if (!currentState.systems?.some((sys) => sys.id === nextId)) {
        return Promise.resolve(null);
      }

      const isAlreadyLoaded = currentState.systemLoadState?.[nextId] === "loaded";
      if (!isAlreadyLoaded) {
        dispatch({ type: "set-system-loading", systemId: nextId });
        return runFetch(nextId, { source: force ? "manual-retry" : "open" });
      }
      return runFetch(nextId, { source: "live" });
    },

    handleConnected() {
      if (disposed) return Promise.resolve(null);
      const shouldCatchUpHierarchy = sawConnectionDrop;
      hasConnected = true;
      sawConnectionDrop = false;
      if (shouldCatchUpHierarchy) {
        return refreshHierarchy();
      }
      return Promise.resolve(null);
    },

    handleConnectionLost(nextStatus = null) {
      if (disposed) return;
      subscriptionConfirmed = false;
      if (hasConnected || nextStatus === "reconnecting" || nextStatus === "disconnected") {
        sawConnectionDrop = true;
      }
      onRefreshStateChange?.(null);
    },

    handleHierarchyUpdated({ universeId } = {}) {
      if (disposed || typeof universeId !== "string" || universeId.length === 0) {
        return Promise.resolve(null);
      }
      return refreshHierarchy(universeId);
    },

    refreshHierarchy,

    handleSubscribed({ universeId, systemId } = {}) {
      if (disposed) return Promise.resolve(null);
      const currentState = getState();
      if (!currentState || !isLiveWorkspaceMode(currentState.mode)) {
        return Promise.resolve(null);
      }
      if (currentState.universe?.id && universeId !== currentState.universe.id) {
        return Promise.resolve(null);
      }
      if (!activeSystemId || systemId !== activeSystemId) {
        return Promise.resolve(null);
      }
      // Even on an open socket, a save can land between the first GET and registration.
      subscriptionConfirmed = true;
      return runFetch(systemId, { source: "live", isCatchUp: true });
    },

    handleSystemUpdated({ universeId, systemId, revision } = {}) {
      if (disposed) return Promise.resolve(null);
      const currentState = getState();
      if (!currentState || !isLiveWorkspaceMode(currentState.mode)) {
        return Promise.resolve(null);
      }
      if (currentState.universe?.id && universeId !== currentState.universe.id) {
        return Promise.resolve(null);
      }
      if (!activeSystemId || systemId !== activeSystemId || !Number.isInteger(revision)) {
        return Promise.resolve(null);
      }

      const prevAnnounced = announcedRevisionBySystem.get(systemId) ?? 0;
      if (revision > prevAnnounced) {
        announcedRevisionBySystem.set(systemId, revision);
      }

      if (isSaveInFlight(systemId)) {
        if (!deferredAfterSaveSystems.has(systemId)) deferredAfterSaveSystems.set(systemId, false);
        return Promise.resolve(null);
      }

      const currentRevision = currentState.revisions?.[systemId] ?? 0;
      const isLoaded = currentState.systemLoadState?.[systemId] === "loaded";
      if (isLoaded && revision <= currentRevision) {
        return Promise.resolve(null);
      }
      return runFetch(systemId, { source: "live" });
    },

    handleAccessEnded,

    notifySaveSettled(systemId, observedRevision = null) {
      if (disposed || !systemId || !deferredAfterSaveSystems.has(systemId)) {
        return Promise.resolve(null);
      }
      const needsCatchUp = deferredAfterSaveSystems.get(systemId);
      deferredAfterSaveSystems.delete(systemId);
      if (activeSystemId !== systemId) {
        return Promise.resolve(null);
      }
      const currentState = getState();
      if (!currentState || !isLiveWorkspaceMode(currentState.mode)) {
        return Promise.resolve(null);
      }
      const stateRevision = currentState.revisions?.[systemId] ?? 0;
      const currentRevision = Number.isInteger(observedRevision)
        ? Math.max(stateRevision, observedRevision)
        : stateRevision;
      const highestAnnounced = announcedRevisionBySystem.get(systemId) ?? 0;
      if (needsCatchUp || highestAnnounced > currentRevision) {
        return runFetch(systemId, { source: "live" });
      }
      return Promise.resolve(null);
    },

    getActiveSystemId() {
      return activeSystemId;
    },

    dispose,
  };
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
      getLabConfig: () => labConfigRef.current,
    });
  }
  const api = apiRef.current;

  const [state, dispatch] = useReducer(workspaceReducer, seedRef.current, createInitialState);
  const stateRef = useRef(state);
  stateRef.current = state;
  const initialHashRef = useRef(typeof window !== "undefined" ? window.location.hash : "");
  const initialInviteRef = useRef(null);
  const [sessionBootDone, setSessionBootDone] = useState(false);
  const [bootError, setBootError] = useState(null);
  const [bootRetrying, setBootRetrying] = useState(false);
  const [resumableSession, setResumableSession] = useState(null);
  const [pendingInvite, setPendingInvite] = useState(null);
  const [viewerSwitch, setViewerSwitch] = useState(null);
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState("");
  const [viewerAccessOverride, setViewerAccessOverride] = useState(null);
  const [accessEnded, setAccessEnded] = useState(null);
  const [liveStatus, setLiveStatus] = useState("idle");
  const [liveRefresh, setLiveRefresh] = useState(null);
  const [hierarchyRefreshFailed, setHierarchyRefreshFailed] = useState(false);
  const [rejoinPrefill, setRejoinPrefill] = useState(null);
  const [entryCreateOpen, setEntryCreateOpen] = useState(false);
  const [entryRecoverOpen, setEntryRecoverOpen] = useState(false);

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
  const [renameDialog, setRenameDialog] = useState({
    open: false,
    kind: "galaxy",
    entityId: null,
    currentName: "",
  });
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
  const [savingSystemIds, setSavingSystemIds] = useState([]);
  const saveInFlight = savingSystemIds.length > 0;
  const [saveTick, setSaveTick] = useState(0);
  const [runtimeNotice, setRuntimeNotice] = useState({ session: null, bySystem: {} });
  const mountedRef = useRef(true);
  const bootSeqRef = useRef(0);
  const sessionGenRef = useRef(0);
  const sessionExpiredRef = useRef(false);
  const saveSeqRef = useRef(0);
  const saveTimersRef = useRef(new Map());
  const queuedSaveSystemsRef = useRef(new Set());
  const inFlightSystemsRef = useRef(new Map());
  const pendingSavesRef = useRef(new Map());
  const systemLoadSeqRef = useRef(new Map());
  const inFlightLoadSystemsRef = useRef(new Map());
  const liveClientRef = useRef(null);
  const liveSyncRef = useRef(null);
  const deletingUniverseRef = useRef(null);
  const liveConflictNotifiedRef = useRef(new Map());

  const disposeLiveSession = useCallback(() => {
    const sync = liveSyncRef.current;
    const client = liveClientRef.current;
    liveSyncRef.current = null;
    liveClientRef.current = null;
    liveConflictNotifiedRef.current.clear();
    setLiveRefresh(null);
    setHierarchyRefreshFailed(false);
    sync?.dispose();
    client?.disconnect();
    setLiveStatus("idle");
  }, []);

  const setSessionNotice = useCallback((notice) => {
    setRuntimeNotice((prev) => ({
      session: notice,
      bySystem: prev?.bySystem ?? {},
    }));
  }, []);

  const setSystemNotice = useCallback((systemId, notice) => {
    if (!systemId) return;
    setRuntimeNotice((prev) => ({
      session: prev?.session ?? null,
      bySystem: {
        ...(prev?.bySystem ?? {}),
        [systemId]: notice,
      },
    }));
  }, []);

  const clearSystemNotice = useCallback((systemId) => {
    if (!systemId) return;
    setRuntimeNotice((prev) => {
      if (!prev?.bySystem || !(systemId in prev.bySystem)) return prev;
      const nextBySystem = { ...prev.bySystem };
      delete nextBySystem[systemId];
      return {
        session: prev.session ?? null,
        bySystem: nextBySystem,
      };
    });
  }, []);

  const clearAllNotices = useCallback(() => {
    setRuntimeNotice({ session: null, bySystem: {} });
  }, []);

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
    systemLoadSeqRef.current.clear();
    inFlightLoadSystemsRef.current.clear();
    if (mountedRef.current) {
      setSavingSystemIds([]);
    }
  }, [clearSaveTimersAndQueues]);

  const isSystemLoadedForMutation = useCallback((systemId) => {
    if (!systemId) return false;
    if (stateRef.current.mode === "sandbox") return true;
    return stateRef.current.systemLoadState?.[systemId] === "loaded";
  }, []);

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
  const effectiveViewerAccess = viewerAccessOverride ?? universe?.viewerAccess ?? "key";
  const sharingUniverse = useMemo(
    () => (universe ? { ...universe, viewerAccess: effectiveViewerAccess } : null),
    [effectiveViewerAccess, universe],
  );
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

  const triggerSessionExpiredIfUnauthorized = useCallback((error) => {
    const isUnauthorized = error instanceof ApiClientError
      && (error.status === 401 || error.code === "UNAUTHORIZED");
    if (!isUnauthorized) return false;
    sessionExpiredRef.current = true;
    clearSaveTimersAndQueues();
    setSessionNotice({ backendState: "error", errorCode: "401" });
    notify("Session expired (401). Your local draft is preserved — return to Entry to sign back in.", "error");
    return true;
  }, [clearSaveTimersAndQueues, notify, setSessionNotice]);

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

  const clearPendingInvite = useCallback(() => {
    initialInviteRef.current = null;
    setPendingInvite(null);
    setRejoinPrefill(null);
    setViewerSwitch(null);
    setJoinError("");
  }, []);

  const wipeToEntryWorkspace = useCallback(({ keepResumableSession = false, keepPendingInvite = false } = {}) => {
    disposeLiveSession();
    const current = stateRef.current;
    if (keepResumableSession && current.mode !== "sandbox" && current.universe?.id) {
      setResumableSession({
        universe: {
          id: current.universe.id,
          name: current.universe.name,
          roomCode: current.universe.roomCode,
          viewerAccess: current.universe.viewerAccess ?? "key",
        },
        role: current.mode,
        permissions: current.permissions,
      });
    } else {
      setResumableSession(null);
    }
    if (!keepPendingInvite) {
      clearPendingInvite();
    }
    setJoining(false);
    setViewerAccessOverride(null);
    bootSeqRef.current += 1;
    resetSaveState();
    setBootError(null);
    setBootRetrying(false);
    setConflictState(null);
    setConflictOpen(false);
    setConflictBusy(false);
    clearAllNotices();
    setSelection({ type: null, id: null });
    setConnectRequest(null);
    setLeftRailMobileOpen(false);
    setPendingCustody(null);
    setPendingEntryResult(null);
    setSharingOpen(false);
    setCommandOpen(false);
    setLabOpen(false);
    setCreateDialog({ open: false, kind: "star" });
    setRenameDialog({ open: false, kind: "galaxy", entityId: null, currentName: "" });
    dispatch({ type: "reset-workspace", seedRecord: createSeedUniverseRecord() });
  }, [clearAllNotices, clearPendingInvite, disposeLiveSession, resetSaveState]);

  // Sync URL hash (#/u/...) through navigation.js without modifying navigation.js.
  useEffect(() => {
    if (!sessionBootDone || bootError) return;
    syncWindowHash(state.navigation);
  }, [bootError, sessionBootDone, state.navigation]);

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
    if (typeof window === "undefined" || typeof window.addEventListener !== "function") return undefined;
    function handleHashChange() {
      const invite = parseInviteHash(window.location.hash);
      if (invite) {
        clearWindowHash();
        initialHashRef.current = "";
        initialInviteRef.current = invite;
        setPendingInvite(invite);
        setViewerSwitch(null);
        setJoinError("");
        clearWarpTimers();
        setWarp({ phase: "idle", direction: null, origin: null });
        // Leave the workspace and every scheduled save intact until the viewer confirms.
        return;
      }
      const nextNavigation = parseNavigationHash(window.location.hash, hierarchy);
      const prevRank = LEVEL_RANK[stateRef.current.navigation.screen] ?? 0;
      const nextRank = LEVEL_RANK[nextNavigation.screen] ?? 0;
      if (nextNavigation.screen === "entry") {
        clearWarpTimers();
        setWarp({ phase: "idle", direction: null, origin: null });
        if (stateRef.current.navigation.screen === "entry") return;
        wipeToEntryWorkspace({
          keepResumableSession: stateRef.current.mode !== "sandbox",
          keepPendingInvite: Boolean(initialInviteRef.current),
        });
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
    }
    window.addEventListener("hashchange", handleHashChange);
    return () => {
      window.removeEventListener("hashchange", handleHashChange);
    };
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

  const scheduleSave = useCallback((systemId, delayMs = 0) => {
    if (
      !systemId
      || stateRef.current.mode !== "owner"
      || sessionExpiredRef.current
      || !isSystemLoadedForMutation(systemId)
    ) {
      return;
    }
    cancelSystemSave(systemId);
    if (delayMs > 0) {
      const timer = setTimeout(() => {
        saveTimersRef.current.delete(systemId);
        if (
          !mountedRef.current
          || stateRef.current.mode !== "owner"
          || sessionExpiredRef.current
          || !isSystemLoadedForMutation(systemId)
        ) {
          return;
        }
        queuedSaveSystemsRef.current.add(systemId);
        setSaveTick((n) => n + 1);
      }, delayMs);
      saveTimersRef.current.set(systemId, timer);
    } else {
      queuedSaveSystemsRef.current.add(systemId);
      setSaveTick((n) => n + 1);
    }
  }, [cancelSystemSave, isSystemLoadedForMutation]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      bootSeqRef.current += 1;
      sessionGenRef.current += 1;
      disposeLiveSession();
      clearSaveTimersAndQueues();
      inFlightSystemsRef.current.clear();
      systemLoadSeqRef.current.clear();
      inFlightLoadSystemsRef.current.clear();
    };
  }, [clearSaveTimersAndQueues, disposeLiveSession]);

  const persistSystemGraph = useCallback(async (
    systemId,
    overrideGraph = null,
    overrideRevision = null,
    overrideEditVersion = null,
    overrideStarColors = null,
  ) => {
    const current = stateRef.current;
    if (
      current.mode !== "owner"
      || !systemId
      || sessionExpiredRef.current
      || !isSystemLoadedForMutation(systemId)
    ) {
      return null;
    }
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
    setSavingSystemIds([...inFlightSystemsRef.current.keys()]);
    let result = null;
    let observedRevision = null;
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
      clearSystemNotice(systemId);
      result = saved;
      observedRevision = saved.revision;
      shouldRetryPending = true;
    } catch (error) {
      if (!mountedRef.current || requestGen !== sessionGenRef.current) return null;
      if (error instanceof ApiClientError) {
        const isUnauthorized = error.status === 401 || error.code === "UNAUTHORIZED";
        const isForbidden = error.status === 403 || error.code === "FORBIDDEN";
        if (isUnauthorized) {
          triggerSessionExpiredIfUnauthorized(error);
        } else if (isForbidden) {
          sessionExpiredRef.current = true;
          clearSaveTimersAndQueues();
          notify("Access denied (403). Autosave is paused and your local draft is preserved.", "error");
        } else if (error.code === "REVISION_CONFLICT") {
          cancelSystemSave(systemId);
          let serverGraph = null;
          let currentRevision = error.details?.currentRevision ?? (expectedRevision + 1);
          try {
            const latest = await api.graph.getSystemSnapshot(systemId);
            if (!mountedRef.current || requestGen !== sessionGenRef.current) return null;
            serverGraph = latest.graph;
            currentRevision = latest.revision;
            observedRevision = latest.revision;
          } catch (snapError) {
            if (!mountedRef.current || requestGen !== sessionGenRef.current) return null;
            if (triggerSessionExpiredIfUnauthorized(snapError)) {
              return null;
            }
            if (
              snapError instanceof ApiClientError
              && (snapError.status === 403 || snapError.code === "FORBIDDEN")
            ) {
              sessionExpiredRef.current = true;
              clearSaveTimersAndQueues();
              notify("Access denied (403). Autosave is paused and your local draft is preserved.", "error");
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
          setSystemNotice(systemId, { backendState: "conflict" });
          notify("Revision conflict (409). Your draft is preserved.", "warn");
        } else if (error.code === "UNIVERSE_LIMIT" || error.code === "PAYLOAD_TOO_LARGE") {
          cancelSystemSave(systemId);
          setSystemNotice(systemId, {
            backendState: "limit",
            limitMode: error.status === 413 ? "413" : "409",
          });
          notify(error.message || "Limit reached. Draft preserved.", "error");
        } else if (error.uncertain) {
          cancelSystemSave(systemId);
          setSystemNotice(systemId, { backendState: "lost" });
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
        setSavingSystemIds([...inFlightSystemsRef.current.keys()]);
        if (!inFlightSystemsRef.current.has(systemId)) {
          setTimeout(() => {
            if (mountedRef.current && requestGen === sessionGenRef.current) {
              void liveSyncRef.current?.notifySaveSettled(systemId, observedRevision);
            }
          }, 0);
        }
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
  }, [
    api,
    cancelSystemSave,
    clearSaveTimersAndQueues,
    clearSystemNotice,
    isSystemLoadedForMutation,
    notify,
    scheduleSave,
    setSystemNotice,
    triggerSessionExpiredIfUnauthorized,
  ]);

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
    disposeLiveSession();
    setAccessEnded(null);
    setRejoinPrefill(null);
    bootSeqRef.current += 1;
    resetSaveState();
    setBootError(null);
    setBootRetrying(false);
    setResumableSession(null);
    clearPendingInvite();
    setViewerAccessOverride(null);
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
    setSelection({ type: null, id: null });
    triggerWarpEnter("in");
    clearAllNotices();
    setSessionBootDone(true);
    notify("Entered local sandbox. Edits reset when you refresh.", "ok");
  }, [clearAllNotices, clearPendingInvite, notify, resetSaveState, triggerWarpEnter]);

  const loadAuthorizedUniverse = useCallback(async (
    sessionResult,
    { starColors = null, grants = null, initialHash = "", expectedBootSeq = null, duringBoot = false } = {},
  ) => {
    if (expectedBootSeq !== null && bootSeqRef.current !== expectedBootSeq) return false;
    const requestGen = sessionGenRef.current;
    const uni = await api.access.getUniverse(sessionResult.universe.id);
    if (
      !mountedRef.current
      || requestGen !== sessionGenRef.current
      || (expectedBootSeq !== null && bootSeqRef.current !== expectedBootSeq)
    ) {
      return false;
    }

    if (duringBoot && initialInviteRef.current) {
      setResumableSession(sessionResult);
      setSessionBootDone(true);
      return false;
    }
    resetSaveState();
    const systemMeta = {};
    const systemLoadState = {};
    const systemLoadErrors = {};
    const revisions = {};
    for (const sys of uni.systems ?? []) {
      revisions[sys.id] = Number.isInteger(sys.revision) ? sys.revision : 0;
      systemMeta[sys.id] = {
        starCount: Number.isFinite(sys.starCount) ? sys.starCount : 0,
        connectionCount: Number.isFinite(sys.connectionCount) ? sys.connectionCount : 0,
      };
      systemLoadState[sys.id] = "idle";
      systemLoadErrors[sys.id] = null;
    }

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
    setAccessEnded(null);
    setRejoinPrefill(null);
    setViewerAccessOverride(null);
    setBootError(null);
    setBootRetrying(false);
    dispatch({
      type: "load-universe",
      mode: uni.role,
      universe: uni.universe,
      galaxies: uni.galaxies,
      systems: uni.systems,
      graphs: {},
      revisions,
      systemMeta,
      systemLoadState,
      systemLoadErrors,
      starColors: starColors ?? {},
      grants: grants ?? [],
      navigation: nextNav,
    });
    setSelection({ type: null, id: null });
    triggerWarpEnter("in");
    clearAllNotices();
    setSessionBootDone(true);
    return true;
  }, [api, clearAllNotices, resetSaveState, triggerWarpEnter]);

  const ensureSystemLoaded = useCallback(async (systemId, { force = false } = {}) => {
    const current = stateRef.current;
    if (!systemId || current.mode === "sandbox") return;
    if (!current.systems.some((sys) => sys.id === systemId)) return;
    if (!force) {
      if (current.systemLoadState?.[systemId] === "loaded") return;
      if (inFlightLoadSystemsRef.current.has(systemId)) return;
    }

    const loadId = (systemLoadSeqRef.current.get(systemId) ?? 0) + 1;
    systemLoadSeqRef.current.set(systemId, loadId);
    inFlightLoadSystemsRef.current.set(systemId, loadId);
    const requestGen = sessionGenRef.current;

    dispatch({ type: "set-system-loading", systemId });
    try {
      const snapshot = await api.graph.getSystemSnapshot(systemId);
      if (
        !mountedRef.current
        || requestGen !== sessionGenRef.current
        || systemLoadSeqRef.current.get(systemId) !== loadId
      ) {
        return;
      }
      if (!force && stateRef.current.dirtySystems?.[systemId]) {
        return;
      }
      dispatch({
        type: "hydrate-system-snapshot",
        systemId,
        revision: snapshot.revision,
        graph: snapshot.graph,
      });
    } catch (error) {
      if (
        !mountedRef.current
        || requestGen !== sessionGenRef.current
        || systemLoadSeqRef.current.get(systemId) !== loadId
      ) {
        return;
      }
      if (triggerSessionExpiredIfUnauthorized(error)) {
        dispatch({
          type: "set-system-load-error",
          systemId,
          error: {
            status: error?.status ?? 401,
            code: error?.code ?? "UNAUTHORIZED",
            message: error?.message || "Session expired.",
          },
        });
        return;
      }
      dispatch({
        type: "set-system-load-error",
        systemId,
        error: {
          status: error?.status,
          code: error?.code,
          message: error?.message || "Could not load this star system.",
        },
      });
    } finally {
      if (inFlightLoadSystemsRef.current.get(systemId) === loadId) {
        inFlightLoadSystemsRef.current.delete(systemId);
      }
    }
  }, [api, triggerSessionExpiredIfUnauthorized]);

  const handleLiveSnapshotApplied = useCallback(({ systemId, graph }) => {
    liveConflictNotifiedRef.current.delete(systemId);
    setSelection((prev) => {
      if (!prev.type || !prev.id) return prev;
      if (stateRef.current.navigation.systemId !== systemId) return prev;
      if (prev.type === "star" && !graph?.stars?.some((s) => s.id === prev.id)) {
        return { type: null, id: null };
      }
      if (prev.type === "edge" && !graph?.connections?.some((c) => c.id === prev.id)) {
        return { type: null, id: null };
      }
      return prev;
    });
  }, []);

  const handleDirtyLiveConflict = useCallback(({ systemId, baseRevision, currentRevision, serverGraph }) => {
    const current = stateRef.current;
    if (!isLiveWorkspaceMode(current.mode) || !current.dirtySystems?.[systemId]) return;
    cancelSystemSave(systemId);
    const localGraph = current.graphs[systemId] ?? { stars: [], connections: [] };
    setConflictState({
      systemId,
      systemName: current.systems.find((s) => s.id === systemId)?.name ?? "Star system",
      baseRevision,
      currentRevision,
      localGraph: cloneSafe(localGraph),
      localStarColors: pickStarColorsForGraph(localGraph, current.starColors),
      localEditVersion: current.editVersions?.[systemId] ?? 0,
      serverGraph: serverGraph ? cloneSafe(serverGraph) : null,
      serverFetchFailed: !serverGraph,
    });
    // A lost PUT response needs explicit reconciliation even if its own echo arrives.
    setRuntimeNotice((prev) => {
      if (prev.bySystem[systemId]?.backendState === "lost") return prev;
      return {
        ...prev,
        bySystem: { ...prev.bySystem, [systemId]: { backendState: "conflict", currentRevision } },
      };
    });
    if (liveConflictNotifiedRef.current.get(systemId) !== currentRevision) {
      liveConflictNotifiedRef.current.set(systemId, currentRevision);
      notify(
        `A newer committed revision (rev ${currentRevision}) exists on the server. Your unsaved draft is preserved.`,
        "warn",
      );
    }
  }, [cancelSystemSave, notify]);

  const handleLiveAccessEnded = useCallback(({ code } = {}) => {
    const deletion = deletingUniverseRef.current;
    const ownDeletion = code === LIVE_CLOSE_UNIVERSE_DELETED && deletion?.generation === sessionGenRef.current;
    const captured = captureKickOutContext(stateRef.current, code);
    if (!captured) {
      disposeLiveSession();
      return;
    }
    disposeLiveSession();
    clearWarpTimers();
    setWarp({ phase: "idle", direction: null, origin: null });
    clearWindowHash();
    wipeToEntryWorkspace({ keepResumableSession: false, keepPendingInvite: false });
    setEntryCreateOpen(false);
    setEntryRecoverOpen(false);
    setSessionBootDone(true);
    if (ownDeletion) {
      // The committed deletion can close the socket before the DELETE response arrives.
      deletion.confirmed = true;
      notify("Universe marked for deletion.", "warn");
    } else {
      setAccessEnded(captured);
    }
  }, [clearWarpTimers, disposeLiveSession, notify, wipeToEntryWorkspace]);

  const handleAccessEndedBackToEntry = useCallback(() => {
    setAccessEnded(null);
    setRejoinPrefill(null);
  }, []);

  const handleAccessEndedJoinAgain = useCallback((prefill) => {
    const roomCode = normalizeRoomCode(stripRoomCodeMask(prefill?.roomCode ?? "")) || "";
    const role = prefill?.role === "owner" ? "owner" : "viewer";
    setAccessEnded(null);
    setEntryCreateOpen(false);
    setEntryRecoverOpen(false);
    setLabOpen(false);
    clearWindowHash();
    if (roomCode) setRejoinPrefill({ roomCode, role });
  }, []);

  const liveCallbacksRef = useRef({
    onSnapshotApplied: handleLiveSnapshotApplied,
    onDirtyConflict: handleDirtyLiveConflict,
    onAccessEnded: handleLiveAccessEnded,
  });
  liveCallbacksRef.current = {
    onSnapshotApplied: handleLiveSnapshotApplied,
    onDirtyConflict: handleDirtyLiveConflict,
    onAccessEnded: handleLiveAccessEnded,
  };

  const retrySystemLoad = useCallback((systemId) => {
    if (!systemId) return;
    if (liveSyncRef.current) {
      void liveSyncRef.current.selectSystem(systemId, { force: true });
      return;
    }
    void ensureSystemLoaded(systemId, { force: true });
  }, [ensureSystemLoaded]);

  const handleRetryLiveRefresh = useCallback(() => {
    if (!activeSystem?.id) return;
    retrySystemLoad(activeSystem.id);
  }, [activeSystem?.id, retrySystemLoad]);

  const handleRefreshHierarchy = useCallback(() => {
    void liveSyncRef.current?.refreshHierarchy();
  }, []);

  const handleReconnectLive = useCallback(() => {
    const client = liveClientRef.current;
    if (!client) return;
    if (client.getStatus() === "connected") {
      setLiveStatus("connected");
      if (activeSystem?.id) {
        retrySystemLoad(activeSystem.id);
      }
      void liveSyncRef.current?.refreshHierarchy();
      return;
    }
    client.reconnectNow();
  }, [activeSystem?.id, retrySystemLoad]);

  useEffect(() => {
    if (!sessionBootDone || !isLiveWorkspaceMode(state.mode) || !state.universe?.id) {
      disposeLiveSession();
      return undefined;
    }

    let syncController = null;
    const client = createLiveClient({
      universeId: state.universe.id,
      onStatusChange(status) {
        if (status === "connected") {
          void syncController?.handleConnected();
        } else {
          syncController?.handleConnectionLost(status);
        }
        setLiveStatus(status);
      },
      async isSessionCurrent() {
        const current = await api.access.getCurrentSession();
        return current?.universe?.id === state.universe.id && current.role === state.mode;
      },
      onError() {
        syncController?.handleConnectionLost("disconnected");
        setLiveStatus("disconnected");
      },
      onSubscribed(event) {
        setLiveStatus("connected");
        void syncController?.handleSubscribed(event);
      },
      onSystemUpdated(event) {
        void syncController?.handleSystemUpdated(event);
      },
      onHierarchyUpdated(event) {
        void syncController?.handleHierarchyUpdated(event);
      },
      onAccessEnded(event) {
        syncController?.handleAccessEnded(event);
      },
    });

    syncController = createLiveSyncController({
      liveClient: client,
      fetchSystemSnapshot: (sysId) => api.graph.getSystemSnapshot(sysId),
      fetchUniverse: (universeId) => api.access.getUniverse(universeId),
      getState: () => stateRef.current,
      dispatch,
      isSaveInFlight: (sysId) => inFlightSystemsRef.current.has(sysId),
      onRefreshStateChange: setLiveRefresh,
      onHierarchyRefreshStateChange: (next) => {
        if (!next || next.status === "current") {
          setHierarchyRefreshFailed(false);
        } else if (next.status === "failed") {
          setHierarchyRefreshFailed(true);
        }
      },
      onSnapshotApplied: (payload) => liveCallbacksRef.current.onSnapshotApplied(payload),
      onDirtyConflict: (payload) => liveCallbacksRef.current.onDirtyConflict(payload),
      onAccessEnded: (payload) => liveCallbacksRef.current.onAccessEnded(payload),
    });

    liveClientRef.current = client;
    liveSyncRef.current = syncController;
    client.connect();

    const currentNav = stateRef.current.navigation;
    if (currentNav.screen === "system" && currentNav.systemId) {
      void syncController.selectSystem(currentNav.systemId);
    }

    return () => {
      if (liveSyncRef.current === syncController) {
        liveSyncRef.current = null;
      }
      if (liveClientRef.current === client) {
        liveClientRef.current = null;
      }
      syncController.dispose();
      client.disconnect();
    };
  }, [api, disposeLiveSession, sessionBootDone, state.mode, state.universe?.id]);

  useEffect(() => {
    if (!sessionBootDone || !isLiveWorkspaceMode(state.mode)) return;
    const syncController = liveSyncRef.current;
    if (!syncController) return;
    if (state.navigation.screen === "system" && state.navigation.systemId) {
      void syncController.selectSystem(state.navigation.systemId);
    } else {
      void syncController.selectSystem(null);
    }
  }, [
    sessionBootDone,
    state.mode,
    state.universe?.id,
    state.navigation.screen,
    state.navigation.systemId,
  ]);

  const runSessionBoot = useCallback(async ({ initialHash = "" } = {}) => {
    const bootSeq = bootSeqRef.current + 1;
    bootSeqRef.current = bootSeq;
    const bootGen = sessionGenRef.current;
    const isStale = () => (
      !mountedRef.current
      || bootSeqRef.current !== bootSeq
      || sessionGenRef.current !== bootGen
    );

    setBootRetrying(true);
    const initialInvite = initialInviteRef.current ?? (initialHash ? parseInviteHash(initialHash) : null);
    if (initialInvite) {
      initialHashRef.current = "";
      initialInviteRef.current = initialInvite;
      clearWindowHash();
      setPendingInvite(initialInvite);
    }
    let session = null;
    try {
      session = await api.access.getCurrentSession();
    } catch (error) {
      if (isStale()) return;
      setBootError(createBootErrorPayload(
        error,
        "Could not check your current session with the live API.",
      ));
      setBootRetrying(false);
      setSessionBootDone(true);
      return;
    }
    if (isStale()) return;

    if (initialInviteRef.current) {
      setResumableSession(session);
      setBootError(null);
      setBootRetrying(false);
      setSessionBootDone(true);
      return;
    }

    if (session?.universe?.id) {
      try {
        await loadAuthorizedUniverse(session, { initialHash, expectedBootSeq: bootSeq, duringBoot: true });
        if (!mountedRef.current || bootSeqRef.current !== bootSeq) return;
        setBootError(null);
        setBootRetrying(false);
      } catch (error) {
        if (!mountedRef.current || bootSeqRef.current !== bootSeq) return;
        const isUnauthorized = error instanceof ApiClientError
          && (error.status === 401 || error.code === "UNAUTHORIZED");
        if (isUnauthorized) {
          setBootError(null);
        } else {
          setBootError(createBootErrorPayload(
            error,
            "Could not load your authorized universe from the live API.",
          ));
        }
        setBootRetrying(false);
        setSessionBootDone(true);
      }
      return;
    }

    setBootError(null);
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
        setSelection({ type: null, id: null });
      }
    }
    setBootRetrying(false);
    setSessionBootDone(true);
  }, [api, loadAuthorizedUniverse]);

  // Session-first deep-link boot so `#/u/...` is never clobbered before checking the cookie.
  useEffect(() => {
    runSessionBoot({ initialHash: initialHashRef.current });
    return () => {
      bootSeqRef.current += 1;
    };
  }, [runSessionBoot]);

  const handleRetryBoot = useCallback(() => {
    runSessionBoot({ initialHash: initialHashRef.current });
  }, [runSessionBoot]);

  const handleCheckSession = useCallback(async () => {
    const actionBootSeq = ++bootSeqRef.current;
    setBootRetrying(true);
    try {
      const current = await api.access.getCurrentSession();
      if (!mountedRef.current || actionBootSeq !== bootSeqRef.current) return;
      setResumableSession(current);
      setBootError(null);
      notify(current ? "Review the current session below before continuing." : "No current session found.", "warn");
    } catch (error) {
      if (!mountedRef.current || actionBootSeq !== bootSeqRef.current) return;
      setBootError(createBootErrorPayload(error, "Could not check your current session."));
    } finally {
      if (mountedRef.current && actionBootSeq === bootSeqRef.current) setBootRetrying(false);
    }
  }, [api, notify]);

  const handleResumeSession = useCallback(async () => {
    if (!resumableSession) return;
    const actionBootSeq = bootSeqRef.current + 1;
    bootSeqRef.current = actionBootSeq;
    const requestGen = sessionGenRef.current;
    try {
      const current = await api.access.getCurrentSession();
      if (
        !mountedRef.current
        || bootSeqRef.current !== actionBootSeq
        || requestGen !== sessionGenRef.current
      ) {
        return;
      }
      if (!current?.universe?.id) {
        setResumableSession(null);
        notify("Session expired. Rejoin with your room code and key.", "warn");
        return;
      }
      const loaded = await loadAuthorizedUniverse(current);
      if (!loaded || !mountedRef.current || bootSeqRef.current !== actionBootSeq) return;
      clearPendingInvite();
      notify(`Resumed ${current.universe.name} as ${current.role === "owner" ? "Editor (owner)" : "Viewer"}.`, "ok");
    } catch (error) {
      if (!mountedRef.current || bootSeqRef.current !== actionBootSeq) return;
      if (error instanceof ApiClientError && (error.status === 401 || error.code === "UNAUTHORIZED")) {
        setResumableSession(null);
        notify("Session expired. Rejoin with your room code and key.", "warn");
      } else {
        notify(error?.message || "Could not resume session.", "error");
      }
    }
  }, [api, clearPendingInvite, loadAuthorizedUniverse, notify, resumableSession]);

  const handleJoin = useCallback(async (input, confirmedOwnerId = null) => {
    if (joining) return null;
    const actionBootSeq = ++bootSeqRef.current;
    const requestGen = sessionGenRef.current;
    const isCurrent = () => mountedRef.current && bootSeqRef.current === actionBootSeq
      && sessionGenRef.current === requestGen;
    setJoining(true);
    setJoinError("");
    try {
      const result = await requestJoin(api.access, input, confirmedOwnerId, isCurrent);
      if (!isCurrent() || !result) return null;
      if (result.ownerSession) {
        setViewerSwitch({ input, owner: result.ownerSession.universe });
        if (stateRef.current.navigation.screen === "entry") setResumableSession(result.ownerSession);
        return null;
      }
      const { session } = result;
      setBootError(null);
      setBootRetrying(false);
      try {
        const loaded = await loadAuthorizedUniverse(session, { expectedBootSeq: actionBootSeq });
        if (!loaded || !mountedRef.current || bootSeqRef.current !== actionBootSeq) return null;
      } catch (error) {
        if (!isCurrent()) return null;
        // The POST already replaced the cookie. Resume the new session without issuing another grant.
        wipeToEntryWorkspace();
        setResumableSession(session);
        setSessionBootDone(true);
        setBootError({ code: error?.code, message: "Signed in, but the universe could not load. Use Resume to try again." });
        return null;
      }
      clearPendingInvite();
      notify(`Joined ${session.universe.name} as ${session.role === "owner" ? "Editor (owner)" : "Viewer"}.`, "ok");
      return session;
    } finally {
      if (mountedRef.current && bootSeqRef.current === actionBootSeq) setJoining(false);
    }
  }, [api, clearPendingInvite, joining, loadAuthorizedUniverse, notify, wipeToEntryWorkspace]);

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
    const actionBootSeq = bootSeqRef.current + 1;
    bootSeqRef.current = actionBootSeq;
    try {
      const loaded = await loadAuthorizedUniverse(result);
      if (!loaded || !mountedRef.current || bootSeqRef.current !== actionBootSeq) return;
      clearPendingInvite();
      notify(
        result.universe?.name ? `Opened ${result.universe.name}.` : "Universe ready.",
        "ok",
      );
    } catch (error) {
      if (!mountedRef.current || bootSeqRef.current !== actionBootSeq) return;
      notify(error?.message || "Could not open universe.", "error");
    }
  }, [clearPendingInvite, loadAuthorizedUniverse, notify, pendingEntryResult]);

  // Hierarchy & star CRUD helpers (live API for owner galaxy/system creation; guarded for lazy loading).
  const handleCreateEntity = useCallback(async (payload) => {
    if (!canEdit) return;
    if (payload.kind === "galaxy") {
      if (stateRef.current.mode === "owner") {
        const requestGen = sessionGenRef.current;
        try {
          const created = await api.hierarchy.createGalaxy({
            universeId: stateRef.current.universe.id,
            name: payload.name,
          });
          if (!mountedRef.current || requestGen !== sessionGenRef.current) return;
          dispatch({
            type: "add-galaxy",
            id: created.galaxy.id,
            defaultSystemId: created.system.id,
            name: created.galaxy.name,
          });
          setSelection({ type: "galaxy", id: created.galaxy.id });
          notify(`Created galaxy "${created.galaxy.name}" with General.`, "ok");
        } catch (error) {
          if (mountedRef.current && requestGen === sessionGenRef.current) {
            triggerSessionExpiredIfUnauthorized(error);
          }
          throw error;
        }
        return;
      }
      dispatch({ type: "add-galaxy", name: payload.name });
      notify(`Added galaxy "${payload.name}" with General.`, "ok");
      return;
    }

    if (payload.kind === "system") {
      if (stateRef.current.mode === "owner") {
        const requestGen = sessionGenRef.current;
        try {
          const created = await api.hierarchy.createSystem({
            galaxyId: payload.galaxyId,
            name: payload.name,
          });
          if (!mountedRef.current || requestGen !== sessionGenRef.current) return;
          dispatch({
            type: "add-system",
            id: created.system.id,
            galaxyId: created.system.galaxyId,
            name: created.system.name,
          });
          setSelection({ type: "system", id: created.system.id });
          notify(`Created star system "${created.system.name}".`, "ok");
        } catch (error) {
          if (mountedRef.current && requestGen === sessionGenRef.current) {
            triggerSessionExpiredIfUnauthorized(error);
          }
          throw error;
        }
        return;
      }
      dispatch({ type: "add-system", galaxyId: payload.galaxyId, name: payload.name });
      notify(`Added star system "${payload.name}".`, "ok");
      return;
    }

    if (payload.kind === "star" && activeSystem) {
      if (!isSystemLoadedForMutation(activeSystem.id)) return;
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
  }, [
    activeGraph.stars.length,
    activeSystem,
    api,
    canEdit,
    isSystemLoadedForMutation,
    notify,
    scheduleSave,
    triggerSessionExpiredIfUnauthorized,
  ]);

  useEffect(() => {
    if (!canEdit && renameDialog.open) {
      setRenameDialog((prev) => ({ ...prev, open: false }));
    }
  }, [canEdit, renameDialog.open]);

  const handleOpenRenameEntity = useCallback(({ kind, id, name }) => {
    const current = stateRef.current;
    if (!current.permissions?.canEdit || current.mode === "viewer") return;
    if (kind !== "universe" && kind !== "galaxy" && kind !== "system") return;
    const resolvedId = kind === "universe"
      ? (id ?? current.universe?.id ?? null)
      : (id ?? null);
    const resolvedName = kind === "universe"
      ? (current.universe?.name ?? name ?? "")
      : kind === "galaxy"
        ? (current.galaxies.find((g) => g.id === resolvedId)?.name ?? name ?? "")
        : (current.systems.find((s) => s.id === resolvedId)?.name ?? name ?? "");
    setRenameDialog({
      open: true,
      kind,
      entityId: resolvedId,
      currentName: resolvedName,
    });
  }, []);

  const handleRenameEntity = useCallback(async (nextName) => {
    const current = stateRef.current;
    const { kind, entityId } = renameDialog;
    const targetId = kind === "universe"
      ? (entityId ?? current.universe?.id ?? null)
      : entityId;
    const requestGen = sessionGenRef.current;

    await executeEntityRename({
      mode: current.mode,
      canEdit: Boolean(current.permissions?.canEdit),
      kind,
      targetId,
      name: nextName,
      hierarchyApi: api.hierarchy,
      isCurrent: () => mountedRef.current && requestGen === sessionGenRef.current,
      dispatch,
      onUnauthorized: ({ code }) => {
        handleLiveAccessEnded({ code });
      },
      onRenamed: ({ kind: renamedKind, id: renamedId, name: confirmedName }) => {
        if (renamedKind === "system") {
          setConflictState((prev) => (
            prev?.systemId === renamedId ? { ...prev, systemName: confirmedName } : prev
          ));
        }
        notify(`Renamed to "${confirmedName}".`, "ok");
      },
    });
  }, [api.hierarchy, handleLiveAccessEnded, notify, renameDialog]);

  const handleAddStarAt = useCallback(({ position }) => {
    if (!canEdit || !activeSystem || !isSystemLoadedForMutation(activeSystem.id)) return;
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
  }, [activeGraph.stars.length, activeSystem, canEdit, isMobileLayout, isSystemLoadedForMutation, notify, scheduleSave]);

  const handleUpdateStar = useCallback((starId, patch) => {
    if (!canEdit || !activeSystem || !isSystemLoadedForMutation(activeSystem.id)) return;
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
  }, [activeSystem, canEdit, isSystemLoadedForMutation, scheduleSave]);

  const handleRenameStar = useCallback(({ id, name }) => {
    handleUpdateStar(id, { name });
  }, [handleUpdateStar]);

  const handleDeleteStar = useCallback((starId) => {
    if (!canEdit || !activeSystem || !isSystemLoadedForMutation(activeSystem.id)) return;
    const starName = activeGraph.stars.find((s) => s.id === starId)?.name ?? "Star";
    dispatch({ type: "remove-star", systemId: activeSystem.id, starId });
    setSelection((prev) => (prev.type === "star" && prev.id === starId ? { type: null, id: null } : prev));
    scheduleSave(activeSystem.id);
    notify(`Removed "${starName}" and its links.`, "default");
  }, [activeGraph.stars, activeSystem, canEdit, isSystemLoadedForMutation, notify, scheduleSave]);

  const handleDispatchGraph = useCallback((graphAction) => {
    if (!canEdit || !activeSystem || !isSystemLoadedForMutation(activeSystem.id)) return;
    dispatch({ type: "graph", systemId: activeSystem.id, graphAction });
    if (graphAction.type !== "move") {
      scheduleSave(activeSystem.id);
    }
  }, [activeSystem, canEdit, isSystemLoadedForMutation, scheduleSave]);

  const handleMoveCommit = useCallback(() => {
    if (activeSystem && isSystemLoadedForMutation(activeSystem.id)) {
      scheduleSave(activeSystem.id);
    }
  }, [activeSystem, isSystemLoadedForMutation, scheduleSave]);

  const handleUpdateConnection = useCallback((connectionId, patch) => {
    if (!canEdit || !activeSystem || !isSystemLoadedForMutation(activeSystem.id)) return;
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
  }, [activeGraph.connections, activeSystem, canEdit, isSystemLoadedForMutation, scheduleSave]);

  const handleDeleteConnection = useCallback((connectionId) => {
    if (!canEdit || !activeSystem || !isSystemLoadedForMutation(activeSystem.id)) return;
    dispatch({
      type: "graph",
      systemId: activeSystem.id,
      graphAction: { type: "remove-connection", id: connectionId },
    });
    setSelection((prev) => (prev.type === "edge" && prev.id === connectionId ? { type: null, id: null } : prev));
    scheduleSave(activeSystem.id);
    notify("Connection removed.", "default");
  }, [activeSystem, canEdit, isSystemLoadedForMutation, notify, scheduleSave]);

  const handleOpenConflict = useCallback(() => {
    if (!conflictState) {
      if (stateRef.current.mode !== "sandbox") return;
      if (activeSystem) {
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
    } else if (
      isLiveWorkspaceMode(stateRef.current.mode)
      && stateRef.current.dirtySystems?.[conflictState.systemId]
    ) {
      const current = stateRef.current;
      const latestLocal = current.graphs[conflictState.systemId] ?? { stars: [], connections: [] };
      setConflictState((prev) => (prev ? {
        ...prev,
        baseRevision: current.revisions[prev.systemId] ?? prev.baseRevision,
        localGraph: cloneSafe(latestLocal),
        localStarColors: pickStarColorsForGraph(latestLocal, current.starColors),
        localEditVersion: current.editVersions?.[prev.systemId] ?? prev.localEditVersion,
      } : prev));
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
          clearSystemNotice(conflictState.systemId);
          notify(`Reloaded rev ${latest.revision}.`, "ok");
        } catch (error) {
          if (!mountedRef.current || requestGen !== sessionGenRef.current) return;
          if (triggerSessionExpiredIfUnauthorized(error)) return;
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
      clearAllNotices();
      setLabConfig((prev) => (prev.backendState === "conflict" ? { ...prev, backendState: "ready" } : prev));
      notify(`Reloaded rev ${conflictState.currentRevision} (sandbox preview).`, "ok");
    } finally {
      if (mountedRef.current && requestGen === sessionGenRef.current) {
        setConflictBusy(false);
      }
    }
  }, [api, clearAllNotices, clearSystemNotice, conflictState, notify, triggerSessionExpiredIfUnauthorized]);

  const handleOverwriteServer = useCallback(async () => {
    if (!conflictState || !canEdit || conflictState.serverFetchFailed || !conflictState.serverGraph) return;
    const requestGen = sessionGenRef.current;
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
        if (!mountedRef.current || requestGen !== sessionGenRef.current) return;
        if (next) {
          setConflictOpen(false);
          clearSystemNotice(conflictState.systemId);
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
      clearAllNotices();
      setLabConfig((prev) => (prev.backendState === "conflict" ? { ...prev, backendState: "ready" } : prev));
      notify(`Draft saved as rev ${conflictState.currentRevision + 1} (sandbox preview).`, "ok");
    } finally {
      if (mountedRef.current && requestGen === sessionGenRef.current) {
        setConflictBusy(false);
      }
    }
  }, [canEdit, clearAllNotices, clearSystemNotice, conflictState, notify, persistSystemGraph]);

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
        clearSystemNotice(activeSystem.id);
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
        if (triggerSessionExpiredIfUnauthorized(error)) return;
        notify(error?.message || "Could not reconcile snapshot. Draft preserved.", "error");
      }
      return;
    }

    clearAllNotices();
    setLabConfig((prev) => (prev.backendState === "lost" ? { ...prev, backendState: "ready" } : prev));
    notify("Snapshot reconciled (sandbox preview).", "ok");
  }, [activeSystem, api, clearAllNotices, clearSystemNotice, notify, triggerSessionExpiredIfUnauthorized]);

  const refreshViewerAccess = useCallback(async () => {
    const { mode, universe } = stateRef.current;
    if (mode !== "owner" || !universe?.id) return null;
    const requestGen = sessionGenRef.current;
    try {
      const result = await readViewerAccess(api.access, universe.id);
      if (!mountedRef.current || requestGen !== sessionGenRef.current) return null;
      setViewerAccessOverride(result.viewerAccess);
      return result;
    } catch (error) {
      if (!mountedRef.current || requestGen !== sessionGenRef.current) return null;
      triggerSessionExpiredIfUnauthorized(error);
      throw error;
    }
  }, [api, triggerSessionExpiredIfUnauthorized]);

  const handleRotateViewerKey = useCallback(async (action) => {
    if (stateRef.current.mode !== "owner") return null;
    const currentUniverseId = stateRef.current.universe?.id;
    if (!currentUniverseId) return null;
    const requestGen = sessionGenRef.current;
    try {
      const result = await api.access.rotateViewerKey({
        universeId: currentUniverseId,
        action,
      });
      if (!mountedRef.current || requestGen !== sessionGenRef.current) return null;
      if (result?.viewerAccess) {
        setViewerAccessOverride(result.viewerAccess);
      }
      const toastMessage = action === "rotate"
        ? "Viewer room key rotated."
        : action === "public"
          ? "Viewer access set to public read-only."
          : "Viewer access revoked.";
      notify(toastMessage, action === "rotate" ? "ok" : "warn");
      return result;
    } catch (error) {
      if (!mountedRef.current || requestGen !== sessionGenRef.current) return null;
      if (!error?.uncertain) {
        triggerSessionExpiredIfUnauthorized(error);
        throw error;
      }
      // A lost reply may have invalidated the displayed key, even if the mode is still "key".
      setViewerAccessOverride("unknown");
      const refreshed = await refreshViewerAccess().catch(() => null);
      if (!mountedRef.current || requestGen !== sessionGenRef.current) return null;
      throw new ApiClientError({
        status: error.status,
        code: error.code,
        uncertain: true,
        message: refreshed
          ? "The change may have succeeded. The current mode is shown above. Any newly issued key was lost. Rotate again if you need a working key."
          : "The change may have succeeded. Check viewer access before making another change.",
      });
    }
  }, [api, notify, refreshViewerAccess, triggerSessionExpiredIfUnauthorized]);

  const handleDeleteUniverse = useCallback(async () => {
    const currentUniverseId = stateRef.current.universe?.id;
    if (!currentUniverseId) return;
    const requestGen = sessionGenRef.current;
    const deletion = { generation: requestGen, confirmed: false };
    deletingUniverseRef.current = deletion;
    try {
      await api.access.deleteUniverse(currentUniverseId);
      if (!mountedRef.current || requestGen !== sessionGenRef.current) return;
      wipeToEntryWorkspace({ keepResumableSession: false });
      setSessionBootDone(true);
      notify("Universe marked for deletion (202).", "warn");
    } catch (error) {
      if (deletion.confirmed) return;
      if (mountedRef.current && requestGen === sessionGenRef.current) {
        triggerSessionExpiredIfUnauthorized(error);
      }
      throw error;
    } finally {
      if (deletingUniverseRef.current === deletion) deletingUniverseRef.current = null;
    }
  }, [api, notify, triggerSessionExpiredIfUnauthorized, wipeToEntryWorkspace]);

  const handleLabChangePage = useCallback((nextPage) => {
    if (nextPage === "entry") {
      navigateLevel({ level: "entry" });
      return;
    }
    if (isEntry) {
      dispatch({ type: "navigate", destination: { type: "enter" } });
      setSelection({ type: null, id: null });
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
    if (stateRef.current.mode !== "sandbox") return;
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
    () => buildSystemMetricsMaps(
      state.galaxies,
      state.systems,
      state.graphs,
      state.revisions,
      state.systemMeta,
      state.systemLoadState,
    ),
    [state.galaxies, state.graphs, state.revisions, state.systemLoadState, state.systemMeta, state.systems],
  );

  const isLiveMode = state.mode !== "sandbox";
  const activeSystemLoadState = activeSystem
    ? (state.systemLoadState?.[activeSystem.id] ?? "loaded")
    : "loaded";
  const activeSystemLoadError = activeSystem
    ? (state.systemLoadErrors?.[activeSystem.id] ?? null)
    : null;
  const isActiveSystemLoaded = !activeSystem
    || !isLiveMode
    || activeSystemLoadState === "loaded";
  const isActiveSystemSaving = Boolean(activeSystem && savingSystemIds.includes(activeSystem.id));
  const activeRefresh = activeSystem && liveRefresh?.systemId === activeSystem.id ? liveRefresh : null;
  const isGraphCurrent = isActiveSystemLoaded
    && activeRefresh?.status === "current"
    && activeRefresh.revision === activeRevision;
  const effectiveCanEdit = canEdit && (canvasLevel !== "system" || isActiveSystemLoaded);
  const hasUnsavedChanges = useMemo(
    () => Object.values(state.dirtySystems ?? {}).some(Boolean),
    [state.dirtySystems],
  );
  const viewerPrompt = viewerSwitch ?? (!isEntry && pendingInvite ? {
    input: { roomCode: pendingInvite.roomCode, role: "viewer", key: pendingInvite.viewerKey },
    owner: state.mode === "owner" ? universe : null,
  } : null);
  const loadedSystemsCount = useMemo(
    () => state.systems.filter((sys) => (
      !isLiveMode || state.systemLoadState?.[sys.id] === "loaded"
    )).length,
    [isLiveMode, state.systemLoadState, state.systems],
  );

  const selectedStar = selection.type === "star"
    ? activeGraph.stars.find((s) => s.id === selection.id) ?? null
    : null;
  const selectedConnection = selection.type === "edge"
    ? activeGraph.connections.find((c) => c.id === selection.id) ?? null
    : null;
  const { selectedGalaxy, selectedSystem } = resolveWorkspaceCardSelection(
    selection,
    state.galaxies,
    state.systems,
  );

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
  const activeRuntimeNotice = useMemo(
    () => resolveActiveNotice(runtimeNotice, activeSystem?.id ?? null),
    [activeSystem?.id, runtimeNotice],
  );
  const activeBackendState = isLiveMode
    ? (activeRuntimeNotice?.backendState ?? "ready")
    : (labConfig.backendState !== "ready"
      ? labConfig.backendState
      : (activeRuntimeNotice?.backendState ?? "ready"));
  const activeErrorCode = isLiveMode
    ? (activeRuntimeNotice?.errorCode ?? "503")
    : (labConfig.backendState === "error"
      ? labConfig.errorCode
      : (activeRuntimeNotice?.errorCode ?? labConfig.errorCode));
  const activeLimitMode = isLiveMode
    ? (activeRuntimeNotice?.limitMode ?? "409")
    : (labConfig.backendState === "limit"
      ? labConfig.limitMode
      : (activeRuntimeNotice?.limitMode ?? labConfig.limitMode));
  const showSystemLoadOverlay = Boolean(
    !runtimeNotice.session
    && canvasLevel === "system"
    && activeSystem
    && isLiveMode
    && (activeSystemLoadState === "idle" || activeSystemLoadState === "loading" || activeSystemLoadState === "error"),
  );
  const effectiveBackendState = activeBackendState === "ready"
    && (isActiveSystemSaving || (showSystemLoadOverlay && activeSystemLoadState !== "error"))
    ? "loading"
    : activeBackendState;

  const stateOverlayNode = (
    <StateOverlays
      backendState={activeBackendState}
      errorCode={activeErrorCode}
      retryAfter={labConfig.retryAfter}
      limitMode={activeLimitMode}
      canEdit={effectiveCanEdit}
      canvasLevel={canvasLevel}
      onAddFirstStar={() => setCreateDialog({ open: true, kind: "star" })}
      onRetry={() => {
        if (isLiveMode && runtimeNotice.session?.errorCode === "401") {
          handleGoEntry();
          return;
        }
        if (isLiveMode) {
          if (activeSystem?.id) clearSystemNotice(activeSystem.id);
        } else {
          clearAllNotices();
          setLabConfig((prev) => ({ ...prev, backendState: "ready" }));
        }
        runHealthCheck();
      }}
      onReturnToEntry={handleGoEntry}
      onOpenConflict={handleOpenConflict}
      onReconcile={handleReconcileLost}
      onDismissLimit={() => {
        if (isLiveMode) {
          if (activeSystem?.id) clearSystemNotice(activeSystem.id);
        } else {
          clearAllNotices();
          setLabConfig((prev) => ({ ...prev, backendState: "ready" }));
        }
      }}
    />
  );

  const systemLoadOverlayNode = showSystemLoadOverlay ? (
    activeSystemLoadState === "error" ? (
      <div className="canvas-state-overlay" role="alert">
        <div className="frame state-card" style={{ maxWidth: 380 }}>
          <div className="frame-inner state-card-inner">
            <div style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--accent-rose)" }}>
              <AlertTriangle size={17} strokeWidth={1.5} aria-hidden="true" />
              <span className="mono" style={{ fontSize: 11 }}>
                {activeSystemLoadError?.code || "LOAD_ERROR"}
              </span>
            </div>
            <h2>Could not load {activeSystem.name}</h2>
            <p>{activeSystemLoadError?.message || "Could not load this star system."}</p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Button
                variant="primary"
                size="sm"
                onClick={() => retrySystemLoad(activeSystem.id)}
              >
                <RefreshCw size={13} strokeWidth={1.5} aria-hidden="true" />
                <span>Retry</span>
              </Button>
              <Button size="sm" onClick={handleBack}>
                Back to galaxy
              </Button>
            </div>
          </div>
        </div>
      </div>
    ) : (
      <div
        className="canvas-state-overlay"
        role="status"
        aria-live="polite"
        aria-label={`Loading ${activeSystem.name}`}
      >
        <div className="frame state-card" style={{ maxWidth: 340 }}>
          <div className="frame-inner state-card-inner" style={{ gap: 10 }}>
            <div className="skel-bar" style={{ width: "44%" }} />
            <div className="skel-bar" style={{ width: "86%" }} />
            <div className="skel-bar" style={{ width: "68%" }} />
            <p style={{ marginTop: 4, fontSize: 12 }}>
              Loading {activeSystem.name}…
            </p>
          </div>
        </div>
      </div>
    )
  ) : null;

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
            joining={joining}
            onCreateUniverse={handleCreateUniverse}
            onRecoverAccess={handleRecoverAccess}
            onCreateSuccess={handleCreateSuccess}
            onRecoverSuccess={handleRecoverSuccess}
            resumableSession={resumableSession}
            onResumeSession={handleResumeSession}
            onCheckSession={handleCheckSession}
            pendingInvite={pendingInvite}
            rejoinPrefill={rejoinPrefill}
            onClearInvite={clearPendingInvite}
            createOpen={entryCreateOpen}
            onCreateOpenChange={setEntryCreateOpen}
            recoverOpen={entryRecoverOpen}
            onRecoverOpenChange={setEntryRecoverOpen}
            sampleCredentials={null}
            bootError={bootError}
            bootRetrying={bootRetrying}
            onRetryBoot={handleRetryBoot}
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
              liveStatus={isLiveMode ? liveStatus : "idle"}
              isGraphCurrent={isGraphCurrent}
              isSaving={isActiveSystemSaving}
              refreshFailed={activeRefresh?.status === "failed"}
              onRetryLiveRefresh={activeRefresh?.status === "failed" && isActiveSystemLoaded
                ? handleRetryLiveRefresh
                : undefined}
              activeRevision={activeRevision}
              isDirty={activeIsDirty}
              universe={universe}
              galaxies={galaxies}
              systems={state.systems}
              activeGalaxy={activeGalaxy}
              activeSystem={activeSystem}
              canvasLevel={canvasLevel}
              canEdit={canEdit}
              onRenameEntity={handleOpenRenameEntity}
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
                systemMeta={state.systemMeta}
                systemLoadState={state.systemLoadState}
                starColors={state.starColors}
                canvasLevel={canvasLevel}
                activeGalaxyId={activeGalaxy?.id ?? null}
                activeSystemId={activeSystem?.id ?? null}
                selectedStarId={selection.type === "star" ? selection.id : null}
                selectedGalaxyId={selection.type === "galaxy" ? selection.id : null}
                selectedSystemId={selection.type === "system" ? selection.id : null}
                canEdit={effectiveCanEdit}
                canRename={canEdit}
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
                onRenameEntity={handleOpenRenameEntity}
                portalContainer={portalContainer}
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
                      canEdit={effectiveCanEdit}
                      minimalChrome
                      selectedStar={selection.type === "star" ? selection.id : null}
                      onSelectStar={(id, options) => {
                        setSelection({ type: "star", id });
                        if (isMobileLayout && options?.openMobileSheet !== false) setMobileSheet("peek");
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
                      hideLevelHint={activeBackendState !== "ready" || showSystemLoadOverlay}
                      openEdgeCardOnSelect={!inspectorOpen || isMobileLayout}
                      onMoveCommit={handleMoveCommit}
                      onZoomOut={handleBack}
                      zoomOutLabel={activeGalaxy?.name ?? "galaxy"}
                      fitViewSignal={fitViewSignal}
                      connectRequest={connectRequest}
                      overlayChildren={systemLoadOverlayNode ?? stateOverlayNode}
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
                      onSelectGalaxy={(galaxyId, options) => {
                        setSelection({ type: "galaxy", id: galaxyId });
                        if (isMobileLayout && options?.openMobileSheet !== false) setMobileSheet("peek");
                      }}
                      onEnterGalaxy={(galaxyId, origin) => {
                        navigateLevel({ level: "galaxy", galaxyId, origin });
                      }}
                      onAddGalaxy={() => setCreateDialog({ open: true, kind: "galaxy" })}
                      onSelectSystem={(systemId, options) => {
                        setSelection({ type: "system", id: systemId });
                        if (isMobileLayout && options?.openMobileSheet !== false) setMobileSheet("peek");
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

                {isLiveWorkspaceMode(state.mode) ? (
                  <LiveSyncPill
                    mode={state.mode}
                    liveStatus={liveStatus}
                    refreshFailed={Boolean(activeSystem && isActiveSystemLoaded && activeRefresh?.status === "failed")}
                    hierarchyRefreshFailed={hierarchyRefreshFailed}
                    onReconnect={handleReconnectLive}
                    onRefreshGraph={handleRetryLiveRefresh}
                    onRefreshHierarchy={handleRefreshHierarchy}
                  />
                ) : null}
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
                systemMeta={state.systemMeta}
                systemLoadState={state.systemLoadState}
                starColors={state.starColors}
                activeGalaxy={activeGalaxy}
                activeSystem={activeSystem}
                selectedStar={selectedStar}
                selectedConnection={selectedConnection}
                selectedGalaxy={selectedGalaxy}
                selectedSystem={selectedSystem}
                canEdit={effectiveCanEdit}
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
              canEdit={effectiveCanEdit}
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
              universe={sharingUniverse}
              grants={state.grants}
              mode={state.mode}
              canManageAccess={canManageAccess}
              hasUnsavedChanges={hasUnsavedChanges}
              onRotateViewerKey={handleRotateViewerKey}
              onRefreshViewerAccess={refreshViewerAccess}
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

            <RenameEntityDialog
              open={renameDialog.open}
              kind={renameDialog.kind}
              entityId={renameDialog.entityId}
              currentName={renameDialog.currentName}
              onOpenChange={(open) => setRenameDialog((prev) => ({ ...prev, open }))}
              onSubmit={handleRenameEntity}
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
          onChangeErrorCode={(errorCode) => {
            if (stateRef.current.mode !== "sandbox") return;
            setLabConfig((prev) => ({ ...prev, errorCode }));
          }}
          limitMode={labConfig.limitMode}
          onChangeLimitMode={(limitMode) => {
            if (stateRef.current.mode !== "sandbox") return;
            setLabConfig((prev) => ({ ...prev, limitMode }));
          }}
          role={state.simulatedRole ?? state.mode}
          onChangeRole={(role) => {
            if (stateRef.current.mode !== "sandbox") return;
            dispatch({ type: "set-sandbox-role", role });
          }}
          mobilePreview={mobilePreview}
          onChangeMobilePreview={setMobilePreview}
          healthMode={labConfig.healthMode}
          simulatedLatencyMs={labConfig.simulatedLatencyMs}
          onChangeHealthPreset={handleLabChangeHealthPreset}
          showSpriteSlots={showSpriteSlots}
          onToggleSpriteSlots={setShowSpriteSlots}
          universeData={universeDataForLab}
          activeSystemId={activeSystem?.id ?? null}
          isLiveSession={isLiveMode}
          loadedSystemsCount={loadedSystemsCount}
          totalSystemsCount={state.systems.length}
        />

        <CustodyModal
          open={Boolean(pendingCustody)}
          custody={pendingCustody}
          onAcknowledge={handleAcknowledgeCustody}
          portalContainer={portalContainer}
        />

        <ViewerJoinDialog
          prompt={viewerPrompt}
          hasUnsavedChanges={!isEntry && hasUnsavedChanges}
          saving={saveInFlight}
          joining={joining}
          error={joinError}
          portalContainer={portalContainer}
          onCancel={() => {
            if (isEntry) {
              setViewerSwitch(null);
              setJoinError("");
            } else {
              clearPendingInvite();
            }
          }}
          onConfirm={async () => {
            try {
              await handleJoin(viewerPrompt.input, viewerPrompt.owner?.id);
            } catch (error) {
              setJoinError(error?.uncertain
                ? "The join may have succeeded. Check your current session before trying again."
                : error?.message || "Could not join this universe.");
            }
          }}
        />

        <AccessEndedDialog
          notice={accessEnded}
          onBackToEntry={handleAccessEndedBackToEntry}
          onJoinAgain={handleAccessEndedJoinAgain}
          portalContainer={portalContainer}
        />

        <ToastViewport container={portalContainer} />
      </div>
    </div>
  );
}
