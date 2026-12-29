import { describe, expect, test } from "bun:test";
import { ApiClientError, createSeedUniverseRecord } from "../api/index.js";
import { getLiveStatusLabel } from "../features/workspace/Topbar.jsx";
import {
  captureKickOutContext,
  createLiveSyncController,
  resolveActiveNotice,
} from "./App.jsx";
import {
  createWorkspaceState,
  evaluateLiveSnapshot,
  getStarColor,
  isLiveWorkspaceMode,
  workspaceReducer,
} from "./session-state.js";

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function flushMicrotasks() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function createLiveWorkspaceFixture({ mode = "owner" } = {}) {
  return workspaceReducer(createWorkspaceState(), {
    type: "load-universe",
    mode,
    universe: {
      id: "u-live",
      name: "Observatory",
      roomCode: "K4M9PT",
      viewerAccess: "key",
    },
    galaxies: [
      { id: "gal-1", name: "Core", universeId: "u-live" },
    ],
    systems: [
      {
        id: "sys-1",
        name: "Alpha",
        universeId: "u-live",
        galaxyId: "gal-1",
        isDefault: true,
        revision: 2,
        starCount: 1,
        connectionCount: 0,
      },
      {
        id: "sys-2",
        name: "Beta",
        universeId: "u-live",
        galaxyId: "gal-1",
        isDefault: false,
        revision: 1,
        starCount: 0,
        connectionCount: 0,
      },
    ],
    navigation: {
      screen: "system",
      universeId: "u-live",
      galaxyId: "gal-1",
      systemId: "sys-1",
    },
  });
}

function createMockLiveClient(initialStatus = "connected") {
  let status = initialStatus;
  let activeSystemId = null;
  let disconnected = false;
  const events = [];

  return {
    events,
    setStatus(next) {
      status = next;
    },
    isDisconnected() {
      return disconnected;
    },
    subscribe(systemId) {
      activeSystemId = systemId ?? null;
      events.push({ type: "subscribe", systemId: activeSystemId });
    },
    disconnect() {
      disconnected = true;
      status = "disconnected";
      events.push({ type: "disconnect" });
    },
    getStatus() {
      return status;
    },
    getActiveSystemId() {
      return activeSystemId;
    },
  };
}

describe("session-state live snapshot guards", () => {
  test("isLiveWorkspaceMode identifies owner and viewer only", () => {
    expect(isLiveWorkspaceMode("owner")).toBe(true);
    expect(isLiveWorkspaceMode("viewer")).toBe(true);
    expect(isLiveWorkspaceMode("sandbox")).toBe(false);
    expect(isLiveWorkspaceMode(null)).toBe(false);
  });

  test("apply-live-snapshot hydrates unloaded systems, applies newer clean revisions, and rejects rollbacks or dirty overwrites", () => {
    let state = createLiveWorkspaceFixture({ mode: "owner" });
    expect(state.systemLoadState["sys-1"]).toBe("idle");

    // Initial hydration at current metadata revision (rev 2) transitions idle -> loaded.
    state = workspaceReducer(state, {
      type: "apply-live-snapshot",
      systemId: "sys-1",
      revision: 2,
      graph: {
        stars: [
          {
            id: "st-1",
            name: "Vega",
            galaxyId: "gal-1",
            systemId: "sys-1",
            position: { x: 20, y: 30 },
            color: "sky",
          },
        ],
        connections: [],
      },
    });
    expect(state.systemLoadState["sys-1"]).toBe("loaded");
    expect(state.revisions["sys-1"]).toBe(2);
    expect(state.graphs["sys-1"].stars[0].name).toBe("Vega");
    expect(getStarColor(state, "st-1")).toBe("sky");

    // Same or older revision is ignored once loaded.
    const sameRev = workspaceReducer(state, {
      type: "apply-live-snapshot",
      systemId: "sys-1",
      revision: 2,
      graph: { stars: [], connections: [] },
    });
    expect(sameRev).toBe(state);

    const olderRev = workspaceReducer(state, {
      type: "apply-live-snapshot",
      systemId: "sys-1",
      revision: 1,
      graph: { stars: [], connections: [] },
    });
    expect(olderRev).toBe(state);

    // Clean tab automatically applies newer revision 3.
    state = workspaceReducer(state, {
      type: "apply-live-snapshot",
      systemId: "sys-1",
      revision: 3,
      graph: {
        stars: [
          {
            id: "st-1",
            name: "Vega Prime",
            galaxyId: "gal-1",
            systemId: "sys-1",
            position: { x: 40, y: 50 },
            color: "gold",
          },
        ],
        connections: [],
      },
    });
    expect(state.revisions["sys-1"]).toBe(3);
    expect(state.graphs["sys-1"].stars[0].name).toBe("Vega Prime");
    expect(getStarColor(state, "st-1")).toBe("gold");

    // Dirty owner draft is NEVER overwritten by an incoming newer live snapshot.
    state = workspaceReducer(state, {
      type: "update-star",
      systemId: "sys-1",
      starId: "st-1",
      name: "Unsaved Owner Draft",
      color: "rose",
    });
    expect(state.dirtySystems["sys-1"]).toBe(true);

    const incomingAtRev4 = {
      stars: [
        {
          id: "st-1",
          name: "Remote Tab Commit",
          galaxyId: "gal-1",
          systemId: "sys-1",
          position: { x: 90, y: 90 },
          color: "sage",
        },
      ],
      connections: [],
    };
    expect(evaluateLiveSnapshot(state, { systemId: "sys-1", revision: 4 })).toEqual({
      outcome: "conflict",
      reason: "dirty-draft",
      baseRevision: 3,
      currentRevision: 4,
    });

    const afterDirtyLive = workspaceReducer(state, {
      type: "apply-live-snapshot",
      systemId: "sys-1",
      revision: 4,
      graph: incomingAtRev4,
    });
    expect(afterDirtyLive).toBe(state);
    expect(afterDirtyLive.revisions["sys-1"]).toBe(3);
    expect(afterDirtyLive.graphs["sys-1"].stars[0].name).toBe("Unsaved Owner Draft");
    expect(getStarColor(afterDirtyLive, "st-1")).toBe("rose");
  });
});

describe("live topbar status", () => {
  const viewer = {
    mode: "viewer",
    activeSystem: { id: "sys-1" },
    backendState: "ready",
    liveStatus: "connected",
    isGraphCurrent: true,
  };

  test("only a connected viewer with a current graph sees Up to date", () => {
    expect(getLiveStatusLabel(viewer)).toBe("Up to date");
    expect(getLiveStatusLabel({ ...viewer, isGraphCurrent: false })).toBe("Refreshing…");
    expect(getLiveStatusLabel({ ...viewer, liveStatus: "reconnecting" })).toBe("Live paused");
    expect(getLiveStatusLabel({ ...viewer, refreshFailed: true })).toBe("Live paused");
    expect(getLiveStatusLabel({ ...viewer, activeSystem: null })).toBeNull();
    expect(getLiveStatusLabel({ ...viewer, mode: "sandbox" })).toBeNull();
  });

  test("owner status distinguishes an in-flight save from an unsaved draft", () => {
    const owner = { ...viewer, mode: "owner" };
    expect(getLiveStatusLabel({ ...owner, isSaving: true, isDirty: true })).toBe("Saving…");
    expect(getLiveStatusLabel({ ...owner, isDirty: true })).toBe("Unsaved");
    expect(getLiveStatusLabel({ ...owner, backendState: "lost" })).toBe("Check save");
    expect(getLiveStatusLabel({ ...owner, isGraphCurrent: false })).toBe("Saved");
    expect(getLiveStatusLabel({ ...owner, backendState: "loading" })).toBe("Loading…");
  });
});

describe("createLiveSyncController", () => {
  test("subscribes BEFORE fetching on system open and does not block fetch while socket is offline/connecting", async () => {
    let state = createLiveWorkspaceFixture({ mode: "viewer" });
    const liveClient = createMockLiveClient("connecting");
    const callOrder = [];
    let refresh;

    const origSubscribe = liveClient.subscribe.bind(liveClient);
    liveClient.subscribe = (sysId) => {
      callOrder.push(`subscribe:${sysId}`);
      origSubscribe(sysId);
    };

    const controller = createLiveSyncController({
      liveClient,
      onRefreshStateChange: (next) => { refresh = next; },
      fetchSystemSnapshot: async (sysId) => {
        callOrder.push(`fetch:${sysId}`);
        return {
          systemId: sysId,
          revision: 2,
          graph: {
            stars: [{ id: "st-1", name: "Rigel", galaxyId: "gal-1", systemId: sysId, position: { x: 10, y: 15 } }],
            connections: [],
          },
        };
      },
      getState: () => state,
      dispatch: (action) => {
        state = workspaceReducer(state, action);
      },
    });

    await controller.selectSystem("sys-1");
    expect(callOrder).toEqual(["subscribe:sys-1", "fetch:sys-1"]);
    expect(state.systemLoadState["sys-1"]).toBe("loaded");
    expect(state.graphs["sys-1"].stars[0].name).toBe("Rigel");
    expect(refresh.status).toBe("refreshing");

    // When the connecting socket later finishes subscribing, it performs a catch-up refetch.
    liveClient.setStatus("connected");
    await controller.handleSubscribed({ universeId: "u-live", systemId: "sys-1" });
    expect(callOrder).toEqual(["subscribe:sys-1", "fetch:sys-1", "fetch:sys-1"]);
    expect(refresh).toEqual({ systemId: "sys-1", status: "current", revision: 2 });
  });

  test("catches a save between the first GET and registration on an already open socket", async () => {
    let state = createLiveWorkspaceFixture({ mode: "viewer" });
    let revision = 2;
    const controller = createLiveSyncController({
      liveClient: createMockLiveClient("connected"),
      fetchSystemSnapshot: async () => ({ revision, graph: { stars: [], connections: [] } }),
      getState: () => state,
      dispatch: (action) => { state = workspaceReducer(state, action); },
    });
    await controller.selectSystem("sys-1");
    expect(state.revisions["sys-1"]).toBe(2);
    // The owner saves before this viewer is registered, so there is no system.updated.
    revision = 3;
    await controller.handleSubscribed({ universeId: "u-live", systemId: "sys-1" });
    expect(state.revisions["sys-1"]).toBe(3);
  });

  test("triggers one automatic follow-up refetch if system.updated announces a higher revision than an in-flight GET returns", async () => {
    let state = createLiveWorkspaceFixture({ mode: "viewer" });
    const liveClient = createMockLiveClient("connected");
    const firstFetch = createDeferred();
    const secondFetch = createDeferred();
    const fetches = [];
    const refreshes = [];

    const controller = createLiveSyncController({
      liveClient,
      onRefreshStateChange: (next) => refreshes.push(next),
      fetchSystemSnapshot: (sysId) => {
        fetches.push(sysId);
        return fetches.length === 1 ? firstFetch.promise : secondFetch.promise;
      },
      getState: () => state,
      dispatch: (action) => {
        state = workspaceReducer(state, action);
      },
    });

    const selectPromise = controller.selectSystem("sys-1");
    expect(fetches).toEqual(["sys-1"]);

    // Both callbacks join GET #1. Resolve the controlled response before awaiting them.
    const ackPromise = controller.handleSubscribed({ universeId: "u-live", systemId: "sys-1" });
    const updatePromise = controller.handleSystemUpdated({ universeId: "u-live", systemId: "sys-1", revision: 4 });
    expect(ackPromise).toBe(selectPromise);
    expect(updatePromise).toBe(selectPromise);
    expect(fetches).toEqual(["sys-1"]);

    // GET #1 resolves with stale revision 3 (< announced 4) -> triggers exactly ONE follow-up refetch.
    firstFetch.resolve({
      systemId: "sys-1",
      revision: 3,
      graph: {
        stars: [{ id: "st-1", name: "Rev 3 Star", galaxyId: "gal-1", systemId: "sys-1", position: { x: 0, y: 0 } }],
        connections: [],
      },
    });
    await Promise.all([selectPromise, ackPromise, updatePromise]);

    expect(state.revisions["sys-1"]).toBe(3);
    expect(fetches).toEqual(["sys-1", "sys-1"]);
    expect(refreshes.every((refresh) => refresh.status === "refreshing")).toBe(true);

    // Re-selecting the same system joins the existing follow-up without starting another GET.
    const followUp = controller.selectSystem("sys-1");
    secondFetch.resolve({
      systemId: "sys-1",
      revision: 4,
      graph: {
        stars: [{ id: "st-1", name: "Rev 4 Star", galaxyId: "gal-1", systemId: "sys-1", position: { x: 5, y: 5 } }],
        connections: [],
      },
    });
    await followUp;

    expect(state.revisions["sys-1"]).toBe(4);
    expect(state.graphs["sys-1"].stars[0].name).toBe("Rev 4 Star");
    expect(fetches).toEqual(["sys-1", "sys-1"]);
    expect(refreshes.at(-1)).toEqual({ systemId: "sys-1", status: "current", revision: 4 });
  });

  test("keeps the last loaded graph and reports a failed refresh until retry succeeds", async () => {
    let state = createLiveWorkspaceFixture({ mode: "viewer" });
    let offline = false;
    let revision = 2;
    let refresh;
    const controller = createLiveSyncController({
      liveClient: createMockLiveClient(),
      fetchSystemSnapshot: async () => {
        if (offline) throw new ApiClientError({ status: 503, code: "DATABASE_UNAVAILABLE" });
        return { revision, graph: { stars: [], connections: [] } };
      },
      getState: () => state,
      dispatch: (action) => { state = workspaceReducer(state, action); },
      onRefreshStateChange: (next) => { refresh = next; },
    });
    await controller.selectSystem("sys-1");
    await controller.handleSubscribed({ universeId: "u-live", systemId: "sys-1" });
    offline = true;
    await controller.handleSystemUpdated({ universeId: "u-live", systemId: "sys-1", revision: 3 });
    expect(state.revisions["sys-1"]).toBe(2);
    expect(state.systemLoadState["sys-1"]).toBe("loaded");
    expect(refresh).toEqual({ systemId: "sys-1", status: "failed" });
    offline = false;
    revision = 3;
    const retry = controller.selectSystem("sys-1", { force: true });
    expect(refresh.status).toBe("refreshing");
    await controller.handleSubscribed({ universeId: "u-live", systemId: "sys-1" });
    await retry;
    await controller.selectSystem("sys-1");
    expect(state.revisions["sys-1"]).toBe(3);
    expect(refresh).toEqual({ systemId: "sys-1", status: "current", revision: 3 });
  });

  test("ignores late snapshot responses from a previously selected system", async () => {
    let state = createLiveWorkspaceFixture({ mode: "viewer" });
    const liveClient = createMockLiveClient("connected");
    const sys1Deferred = createDeferred();
    const sys2Deferred = createDeferred();
    let refresh;

    const controller = createLiveSyncController({
      liveClient,
      onRefreshStateChange: (next) => { refresh = next; },
      fetchSystemSnapshot: (sysId) => (sysId === "sys-1" ? sys1Deferred.promise : sys2Deferred.promise),
      getState: () => state,
      dispatch: (action) => {
        state = workspaceReducer(state, action);
      },
    });

    const p1 = controller.selectSystem("sys-1");
    const p2 = controller.selectSystem("sys-2");
    expect(controller.getActiveSystemId()).toBe("sys-2");
    controller.handleSubscribed({ universeId: "u-live", systemId: "sys-2" });

    // Resolve sys-2 first.
    sys2Deferred.resolve({
      systemId: "sys-2",
      revision: 1,
      graph: {
        stars: [{ id: "st-b", name: "Beta Star", galaxyId: "gal-1", systemId: "sys-2", position: { x: 1, y: 2 } }],
        connections: [],
      },
    });
    await p2;
    await controller.selectSystem("sys-2");

    // Late response from sys-1 arrives after user already switched to sys-2 — must be ignored!
    sys1Deferred.resolve({
      systemId: "sys-1",
      revision: 9,
      graph: {
        stars: [{ id: "st-a", name: "Stale Alpha", galaxyId: "gal-1", systemId: "sys-1", position: { x: 9, y: 9 } }],
        connections: [],
      },
    });
    await p1;
    await flushMicrotasks();

    expect(state.graphs["sys-2"].stars[0].name).toBe("Beta Star");
    expect(state.revisions["sys-1"]).toBe(2);
    expect(state.graphs["sys-1"].stars).toEqual([]);
    expect(refresh).toEqual({ systemId: "sys-2", status: "current", revision: 1 });
  });

  test("refetches snapshot on reconnect subscribed event to catch changes missed while offline", async () => {
    let state = createLiveWorkspaceFixture({ mode: "viewer" });
    const liveClient = createMockLiveClient("connected");
    let serverRevision = 2;
    const catchUp = createDeferred();
    let refresh;

    const controller = createLiveSyncController({
      liveClient,
      onRefreshStateChange: (next) => { refresh = next; },
      fetchSystemSnapshot: async (sysId) => ({
        systemId: sysId,
        revision: serverRevision === 5 ? await catchUp.promise : serverRevision,
        graph: {
          stars: [
            {
              id: "st-1",
              name: `Star rev ${serverRevision}`,
              galaxyId: "gal-1",
              systemId: sysId,
              position: { x: 10, y: 20 },
            },
          ],
          connections: [],
        },
      }),
      getState: () => state,
      dispatch: (action) => {
        state = workspaceReducer(state, action);
      },
    });

    await controller.selectSystem("sys-1");
    await controller.handleSubscribed({ universeId: "u-live", systemId: "sys-1" });
    expect(state.revisions["sys-1"]).toBe(2);

    // A connected socket and a subscription acknowledgement both precede the new graph.
    controller.handleConnectionLost();
    expect(refresh).toBeNull();
    serverRevision = 5;
    const reconnect = controller.handleSubscribed({ universeId: "u-live", systemId: "sys-1" });
    expect(refresh.status).toBe("refreshing");
    expect(state.revisions["sys-1"]).toBe(2);
    catchUp.resolve(5);
    await reconnect;
    expect(state.revisions["sys-1"]).toBe(5);
    expect(state.graphs["sys-1"].stars[0].name).toBe("Star rev 5");
    expect(refresh).toEqual({ systemId: "sys-1", status: "current", revision: 5 });
  });

  test("preserves dirty owner draft and raises system-scoped conflict notice when a newer live revision arrives", async () => {
    let state = createLiveWorkspaceFixture({ mode: "owner" });
    let runtimeNotice = { session: null, bySystem: {} };
    const conflicts = [];
    const liveClient = createMockLiveClient("connected");
    let serverRevision = 2;
    let serverStarName = "Initial Star";

    const controller = createLiveSyncController({
      liveClient,
      fetchSystemSnapshot: async (sysId) => ({
        systemId: sysId,
        revision: serverRevision,
        graph: {
          stars: [
            {
              id: "st-1",
              name: serverStarName,
              galaxyId: "gal-1",
              systemId: sysId,
              position: { x: 10, y: 20 },
            },
          ],
          connections: [],
        },
      }),
      getState: () => state,
      dispatch: (action) => {
        state = workspaceReducer(state, action);
      },
      onDirtyConflict: (conflict) => {
        conflicts.push(conflict);
        runtimeNotice = {
          ...runtimeNotice,
          bySystem: {
            ...runtimeNotice.bySystem,
            [conflict.systemId]: {
              backendState: "conflict",
              currentRevision: conflict.currentRevision,
            },
          },
        };
      },
    });

    await controller.selectSystem("sys-1");
    await controller.handleSubscribed({ universeId: "u-live", systemId: "sys-1" });

    // Owner edits star locally without saving yet.
    state = workspaceReducer(state, {
      type: "update-star",
      systemId: "sys-1",
      starId: "st-1",
      name: "My Unsaved Draft",
    });
    expect(state.dirtySystems["sys-1"]).toBe(true);

    // Another owner tab commits revision 3.
    serverRevision = 3;
    serverStarName = "Other Owner Commit";
    await controller.handleSystemUpdated({ universeId: "u-live", systemId: "sys-1", revision: 3 });

    // Draft stays intact, base revision stays 2, and system-scoped conflict notice is raised for sys-1 only.
    expect(state.graphs["sys-1"].stars[0].name).toBe("My Unsaved Draft");
    expect(state.revisions["sys-1"]).toBe(2);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({
      systemId: "sys-1",
      baseRevision: 2,
      currentRevision: 3,
    });
    expect(resolveActiveNotice(runtimeNotice, "sys-1")).toEqual({
      backendState: "conflict",
      currentRevision: 3,
    });
    expect(resolveActiveNotice(runtimeNotice, "sys-2")).toBeNull();
  });

  test("defers self-save WebSocket echo while PUT is in flight so owner saves do not self-conflict", async () => {
    let state = createLiveWorkspaceFixture({ mode: "owner" });
    const liveClient = createMockLiveClient("connected");
    let saveInFlight = false;
    let fetchCount = 0;
    const conflicts = [];

    const controller = createLiveSyncController({
      liveClient,
      fetchSystemSnapshot: async (sysId) => {
        fetchCount += 1;
        return {
          systemId: sysId,
          revision: 2,
          graph: {
            stars: [{ id: "st-1", name: "Base", galaxyId: "gal-1", systemId: sysId, position: { x: 0, y: 0 } }],
            connections: [],
          },
        };
      },
      getState: () => state,
      dispatch: (action) => {
        state = workspaceReducer(state, action);
      },
      isSaveInFlight: () => saveInFlight,
      onDirtyConflict: (conflict) => conflicts.push(conflict),
    });

    await controller.selectSystem("sys-1");
    expect(fetchCount).toBe(1);

    // Owner edits and starts PUT save (rev 2 -> rev 3).
    state = workspaceReducer(state, {
      type: "update-star",
      systemId: "sys-1",
      starId: "st-1",
      name: "Saved Locally",
    });
    const savedEditVersion = state.editVersions["sys-1"];
    saveInFlight = true;

    // WS echo for rev 3 arrives BEFORE HTTP 200 response from PUT.
    await controller.handleSystemUpdated({ universeId: "u-live", systemId: "sys-1", revision: 3 });
    expect(conflicts).toEqual([]);
    expect(fetchCount).toBe(1);

    // PUT finishes and commits mark-saved at rev 3.
    saveInFlight = false;
    state = workspaceReducer(state, {
      type: "mark-saved",
      systemId: "sys-1",
      revision: 3,
      savedEditVersion,
    });
    await controller.notifySaveSettled("sys-1", 3);

    expect(conflicts).toEqual([]);
    expect(fetchCount).toBe(1);
    expect(state.revisions["sys-1"]).toBe(3);
  });

  test("a failed PUT reconciles a deferred update without overwriting the dirty draft", async () => {
    let state = createLiveWorkspaceFixture({ mode: "owner" });
    let saving = false;
    let revision = 2;
    const conflicts = [];
    const controller = createLiveSyncController({
      liveClient: createMockLiveClient(),
      fetchSystemSnapshot: async () => ({ revision, graph: { stars: [], connections: [] } }),
      getState: () => state,
      dispatch: (action) => { state = workspaceReducer(state, action); },
      isSaveInFlight: () => saving,
      onDirtyConflict: (conflict) => conflicts.push(conflict),
    });
    await controller.selectSystem("sys-1");
    state = { ...state, dirtySystems: { "sys-1": true } };
    saving = true;
    revision = 3;
    await controller.handleSystemUpdated({ universeId: "u-live", systemId: "sys-1", revision });
    expect(conflicts).toHaveLength(0);
    saving = false;
    await controller.notifySaveSettled("sys-1", null);
    expect(conflicts[0]).toMatchObject({ baseRevision: 2, currentRevision: 3 });
    expect(state.dirtySystems["sys-1"]).toBe(true);
    expect(state.revisions["sys-1"]).toBe(2);
  });

  test("treats a 401 HTTP error during live GET /api/systems/:id refetch as 4401 access ended and wipes private state", async () => {
    let state = createLiveWorkspaceFixture({ mode: "viewer" });
    const liveClient = createMockLiveClient("connected");
    let shouldFailUnauthorized = false;
    let kickOutModal = null;

    const controller = createLiveSyncController({
      liveClient,
      fetchSystemSnapshot: async (sysId) => {
        if (shouldFailUnauthorized) {
          throw new ApiClientError({ status: 401, code: "UNAUTHORIZED", message: "Viewer session revoked." });
        }
        return {
          systemId: sysId,
          revision: 2,
          graph: {
            stars: [{ id: "st-secret", name: "Confidential Star", galaxyId: "gal-1", systemId: sysId, position: { x: 1, y: 1 } }],
            connections: [],
          },
        };
      },
      getState: () => state,
      dispatch: (action) => {
        state = workspaceReducer(state, action);
      },
      onAccessEnded: ({ code }) => {
        kickOutModal = captureKickOutContext(state, code);
        state = workspaceReducer(state, {
          type: "reset-workspace",
          seedRecord: createSeedUniverseRecord(),
        });
      },
    });

    await controller.selectSystem("sys-1");
    expect(state.graphs["sys-1"].stars[0].name).toBe("Confidential Star");

    // Next live-triggered refetch hits 401 UNAUTHORIZED.
    shouldFailUnauthorized = true;
    await controller.handleSystemUpdated({ universeId: "u-live", systemId: "sys-1", revision: 3 });

    expect(liveClient.isDisconnected()).toBe(true);
    expect(kickOutModal).toEqual({
      code: 4401,
      role: "viewer",
      roomCode: "K4M9PT",
    });

    // Private universe and graph data are completely wiped back to Entry.
    expect(state.mode).toBe("sandbox");
    expect(state.navigation).toEqual({
      screen: "entry",
      universeId: null,
      galaxyId: null,
      systemId: null,
    });
    expect(state.universe.id).not.toBe("u-live");
    expect(state.graphs["sys-1"]).toBeUndefined();
    expect(captureKickOutContext(state, 4401)).toBeNull();
  });
});
