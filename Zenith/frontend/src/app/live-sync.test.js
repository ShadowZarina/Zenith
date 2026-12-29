import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ApiClientError, createSeedUniverseRecord } from "../api/index.js";
import { getLiveStatusLabel } from "../features/workspace/Topbar.jsx";
import { WayfinderRail } from "../features/workspace/WayfinderRail.jsx";
import {
  captureKickOutContext,
  createLiveSyncController,
  executeEntityRename,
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

  test("merge-hierarchy appends new galaxies/systems while preserving loaded graphs, dirty owner drafts, navigation, and idempotency", () => {
    // Guard: never mutates sandbox mode.
    const sandboxState = createWorkspaceState();
    const afterSandboxMerge = workspaceReducer(sandboxState, {
      type: "merge-hierarchy",
      universe: sandboxState.universe,
      galaxies: [...sandboxState.galaxies, { id: "gal-rogue", name: "Rogue", universeId: sandboxState.universe.id }],
      systems: sandboxState.systems,
    });
    expect(afterSandboxMerge).toBe(sandboxState);

    // Hydrate sys-1 and create a dirty unsaved owner draft on it.
    let state = createLiveWorkspaceFixture({ mode: "owner" });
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
            position: { x: 12, y: 24 },
            color: "sky",
          },
        ],
        connections: [],
      },
    });
    state = workspaceReducer(state, {
      type: "update-star",
      systemId: "sys-1",
      starId: "st-1",
      name: "Owner Dirty Draft",
      color: "gold",
    });
    expect(state.dirtySystems["sys-1"]).toBe(true);
    expect(state.editVersions["sys-1"]).toBe(1);

    // Guard: ignores hierarchy payload for a different universeId.
    const wrongUniverse = workspaceReducer(state, {
      type: "merge-hierarchy",
      universe: { id: "u-other", name: "Other", roomCode: "ZZZZZZ", viewerAccess: "public" },
      galaxies: [],
      systems: [],
    });
    expect(wrongUniverse).toBe(state);

    // Merge incoming hierarchy with an updated universe viewerAccess, renamed galaxy, new galaxy, and new system.
    const merged = workspaceReducer(state, {
      type: "merge-hierarchy",
      universe: {
        id: "u-live",
        name: "Observatory Prime",
        roomCode: "K4M9PT",
        viewerAccess: "public",
      },
      galaxies: [
        { id: "gal-1", name: "Core Prime", universeId: "u-live" },
        { id: "gal-2", name: "Outreach", universeId: "u-live" },
      ],
      systems: [
        {
          id: "sys-1",
          name: "Alpha Renamed",
          universeId: "u-live",
          galaxyId: "gal-1",
          isDefault: true,
          revision: 99,
          starCount: 0,
          connectionCount: 0,
        },
        {
          id: "sys-2",
          name: "Beta",
          universeId: "u-live",
          galaxyId: "gal-1",
          isDefault: false,
          revision: 1,
          starCount: 4,
          connectionCount: 2,
        },
        {
          id: "sys-3",
          name: "General",
          universeId: "u-live",
          galaxyId: "gal-2",
          isDefault: true,
          revision: 0,
          starCount: 1,
          connectionCount: 0,
        },
      ],
    });

    // Universe metadata and galaxy list updated cleanly in order.
    expect(merged.universe.name).toBe("Observatory Prime");
    expect(merged.universe.viewerAccess).toBe("public");
    expect(merged.galaxies.map((g) => ({ id: g.id, name: g.name }))).toEqual([
      { id: "gal-1", name: "Core Prime" },
      { id: "gal-2", name: "Outreach" },
    ]);

    // Existing loaded + dirty system sys-1 keeps its draft graph, revision, loadState, editVersion, dirty flag, and starColors!
    expect(merged.systems.find((s) => s.id === "sys-1")?.name).toBe("Alpha Renamed");
    expect(merged.graphs["sys-1"]).toBe(state.graphs["sys-1"]);
    expect(merged.graphs["sys-1"].stars[0].name).toBe("Owner Dirty Draft");
    expect(merged.revisions["sys-1"]).toBe(2);
    expect(merged.systemLoadState["sys-1"]).toBe("loaded");
    expect(merged.editVersions["sys-1"]).toBe(1);
    expect(merged.dirtySystems["sys-1"]).toBe(true);
    expect(merged.systemMeta["sys-1"]).toEqual({ starCount: 1, connectionCount: 0 });
    expect(getStarColor(merged, "st-1")).toBe("gold");

    // Existing unloaded system sys-2 keeps revision 1 and updates unloaded count metadata.
    expect(merged.systemLoadState["sys-2"]).toBe("idle");
    expect(merged.revisions["sys-2"]).toBe(1);
    expect(merged.systemMeta["sys-2"]).toEqual({ starCount: 4, connectionCount: 2 });

    // Newly discovered system sys-3 is appended in idle state ready for lazy hydration.
    expect(merged.systems.map((s) => s.id)).toEqual(["sys-1", "sys-2", "sys-3"]);
    expect(merged.graphs["sys-3"]).toEqual({ stars: [], connections: [] });
    expect(merged.revisions["sys-3"]).toBe(0);
    expect(merged.systemLoadState["sys-3"]).toBe("idle");
    expect(merged.systemLoadErrors["sys-3"]).toBeNull();
    expect(merged.editVersions["sys-3"]).toBe(0);
    expect(merged.systemMeta["sys-3"]).toEqual({ starCount: 1, connectionCount: 0 });

    // Navigation, mode, and permissions stay completely untouched.
    expect(merged.navigation).toEqual(state.navigation);
    expect(merged.mode).toBe("owner");
    expect(merged.permissions).toEqual(state.permissions);

    // Completely idempotent when receiving a duplicate or self-echo hierarchy snapshot.
    const afterDuplicateEcho = workspaceReducer(merged, {
      type: "merge-hierarchy",
      universe: merged.universe,
      galaxies: merged.galaxies,
      systems: [
        { id: "sys-1", name: "Alpha Renamed", universeId: "u-live", galaxyId: "gal-1", isDefault: true, revision: 99 },
        { id: "sys-2", name: "Beta", universeId: "u-live", galaxyId: "gal-1", isDefault: false, starCount: 4, connectionCount: 2 },
        { id: "sys-3", name: "General", universeId: "u-live", galaxyId: "gal-2", isDefault: true, starCount: 1, connectionCount: 0 },
      ],
    });
    expect(afterDuplicateEcho).toBe(merged);
  });

  test("owner hierarchy creation stays idempotent whether hierarchy.updated echo arrives after or before local add-galaxy/add-system", () => {
    let state = createLiveWorkspaceFixture({ mode: "owner" });

    // Order A: local add-galaxy commits first, then hierarchy.updated echo arrives.
    state = workspaceReducer(state, {
      type: "add-galaxy",
      id: "gal-owner",
      defaultSystemId: "sys-owner-default",
      name: "Andromeda",
    });
    const afterEcho = workspaceReducer(state, {
      type: "merge-hierarchy",
      universe: state.universe,
      galaxies: state.galaxies,
      systems: state.systems,
    });
    expect(afterEcho).toBe(state);

    // Order B: hierarchy.updated merge lands first, then POST callback dispatches add-system.
    const afterMergeFirst = workspaceReducer(state, {
      type: "merge-hierarchy",
      universe: state.universe,
      galaxies: state.galaxies,
      systems: [
        ...state.systems,
        { id: "sys-race", name: "Pulsar", universeId: "u-live", galaxyId: "gal-owner", isDefault: false, revision: 0 },
      ],
    });
    expect(afterMergeFirst.systemLoadState["sys-race"]).toBe("idle");

    const afterAddSecond = workspaceReducer(afterMergeFirst, {
      type: "add-system",
      id: "sys-race",
      galaxyId: "gal-owner",
      name: "Pulsar",
    });
    expect(afterAddSecond.systems.filter((s) => s.id === "sys-race")).toHaveLength(1);
    expect(afterAddSecond.systemLoadState["sys-race"]).toBe("loaded");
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

  test("coalesces overlapping hierarchy.updated fetches, merges new galaxies/systems live on overview screens, and refetches on reconnect after a drop", async () => {
    let state = workspaceReducer(createLiveWorkspaceFixture({ mode: "viewer" }), {
      type: "navigate",
      destination: { type: "back" },
    });
    expect(state.navigation.screen).toBe("galaxy");

    const firstFetch = createDeferred();
    const secondFetch = createDeferred();
    const universeFetches = [];
    const hierarchyStates = [];

    const controller = createLiveSyncController({
      liveClient: createMockLiveClient("connected"),
      fetchSystemSnapshot: async () => ({ revision: 1, graph: { stars: [], connections: [] } }),
      fetchUniverse: (universeId) => {
        universeFetches.push(universeId);
        return universeFetches.length === 1 ? firstFetch.promise : secondFetch.promise;
      },
      getState: () => state,
      dispatch: (action) => {
        state = workspaceReducer(state, action);
      },
      onHierarchyRefreshStateChange: (next) => hierarchyStates.push(next),
    });

    // Initial connection open does NOT trigger a redundant GET /api/universes/:id.
    await controller.handleConnected();
    expect(universeFetches).toEqual([]);

    // Mismatched universeId is ignored without hitting HTTP.
    await controller.handleHierarchyUpdated({ universeId: "u-other" });
    expect(universeFetches).toEqual([]);

    // Three rapid bursts while GET #1 is in flight coalesce into GET #1 + at most ONE follow-up GET #2.
    const p1 = controller.handleHierarchyUpdated({ universeId: "u-live" });
    const p2 = controller.handleHierarchyUpdated({ universeId: "u-live" });
    const p3 = controller.handleHierarchyUpdated({ universeId: "u-live" });
    expect(universeFetches).toEqual(["u-live"]);

    firstFetch.resolve({
      universe: state.universe,
      galaxies: [
        ...state.galaxies,
        { id: "gal-2", name: "Frontier", universeId: "u-live" },
      ],
      systems: [
        ...state.systems,
        { id: "sys-3", name: "General", universeId: "u-live", galaxyId: "gal-2", isDefault: true, revision: 0 },
      ],
    });
    secondFetch.resolve({
      universe: state.universe,
      galaxies: [
        ...state.galaxies,
        { id: "gal-2", name: "Frontier", universeId: "u-live" },
      ],
      systems: [
        ...state.systems,
        { id: "sys-3", name: "General", universeId: "u-live", galaxyId: "gal-2", isDefault: true, revision: 0 },
        { id: "sys-4", name: "Nebula", universeId: "u-live", galaxyId: "gal-1", isDefault: false, revision: 0 },
      ],
    });

    await Promise.all([p1, p2, p3]);
    expect(universeFetches).toEqual(["u-live", "u-live"]);
    expect(state.galaxies.map((g) => g.id)).toEqual(["gal-1", "gal-2"]);
    expect(state.systems.map((s) => s.id)).toEqual(["sys-1", "sys-2", "sys-3", "sys-4"]);
    expect(hierarchyStates.at(-1)).toEqual({ universeId: "u-live", status: "current" });

    // Connection drops and later reconnects -> catches up hierarchy automatically.
    let reconnectCalls = 0;
    const controllerAfterDrop = createLiveSyncController({
      liveClient: createMockLiveClient("connected"),
      fetchSystemSnapshot: async () => ({ revision: 1, graph: { stars: [], connections: [] } }),
      fetchUniverse: async () => {
        reconnectCalls += 1;
        return {
          universe: state.universe,
          galaxies: state.galaxies,
          systems: [
            ...state.systems,
            { id: "sys-5", name: "Offline Created", universeId: "u-live", galaxyId: "gal-1", isDefault: false, revision: 0 },
          ],
        };
      },
      getState: () => state,
      dispatch: (action) => {
        state = workspaceReducer(state, action);
      },
    });

    await controllerAfterDrop.handleConnected();
    expect(reconnectCalls).toBe(0);
    controllerAfterDrop.handleConnectionLost("reconnecting");
    await controllerAfterDrop.handleConnected();
    expect(reconnectCalls).toBe(1);
    expect(state.systems.some((s) => s.id === "sys-5")).toBe(true);
  });

  test("tracks transient hierarchy refresh failure, clears on retry, ignores stale universe switches, and treats 401 as 4401 access ended", async () => {
    let state = createLiveWorkspaceFixture({ mode: "viewer" });
    let mode = "fail-503";
    const hierarchyStates = [];
    let endedPayload = null;

    const controller = createLiveSyncController({
      liveClient: createMockLiveClient("connected"),
      fetchSystemSnapshot: async () => ({ revision: 2, graph: { stars: [], connections: [] } }),
      fetchUniverse: async () => {
        if (mode === "fail-503") {
          throw new ApiClientError({ status: 503, code: "DATABASE_UNAVAILABLE", message: "Temporarily unavailable." });
        }
        if (mode === "fail-401") {
          throw new ApiClientError({ status: 401, code: "UNAUTHORIZED", message: "Session expired." });
        }
        return {
          universe: state.universe,
          galaxies: state.galaxies,
          systems: [
            ...state.systems,
            { id: "sys-recovered", name: "Recovered", universeId: "u-live", galaxyId: "gal-1", isDefault: false },
          ],
        };
      },
      getState: () => state,
      dispatch: (action) => {
        state = workspaceReducer(state, action);
      },
      onHierarchyRefreshStateChange: (next) => hierarchyStates.push(next),
      onAccessEnded: (payload) => { endedPayload = payload; },
    });

    // Transient 503 reports failed without wiping workspace.
    await controller.handleHierarchyUpdated({ universeId: "u-live" });
    expect(hierarchyStates.at(-1)).toEqual({ universeId: "u-live", status: "failed" });
    expect(endedPayload).toBeNull();

    // Manual retry succeeds and clears failure state.
    mode = "ok";
    await controller.refreshHierarchy();
    expect(hierarchyStates.at(-1)).toEqual({ universeId: "u-live", status: "current" });
    expect(state.systems.some((s) => s.id === "sys-recovered")).toBe(true);

    // Stale in-flight response after user switched universe or logged out is ignored.
    const staleDeferred = createDeferred();
    const staleController = createLiveSyncController({
      liveClient: createMockLiveClient("connected"),
      fetchSystemSnapshot: async () => ({ revision: 2, graph: { stars: [], connections: [] } }),
      fetchUniverse: () => staleDeferred.promise,
      getState: () => state,
      dispatch: (action) => {
        state = workspaceReducer(state, action);
      },
    });
    const stalePromise = staleController.handleHierarchyUpdated({ universeId: "u-live" });
    state = createWorkspaceState(); // Logged out to sandbox mid-flight.
    staleDeferred.resolve({
      universe: { id: "u-live", name: "Should Not Apply", roomCode: "K4M9PT", viewerAccess: "key" },
      galaxies: [{ id: "gal-stale", name: "Stale", universeId: "u-live" }],
      systems: [],
    });
    await stalePromise;
    expect(state.mode).toBe("sandbox");
    expect(state.galaxies.some((g) => g.id === "gal-stale")).toBe(false);

    // 401 on live hierarchy GET triggers 4401 access ended.
    state = createLiveWorkspaceFixture({ mode: "viewer" });
    mode = "fail-401";
    await controller.handleHierarchyUpdated({ universeId: "u-live" });
    expect(endedPayload).toEqual({ code: 4401, reason: "access-ended" });
  });
});

describe("hierarchy rename reducer, live sync idempotency, and role guards", () => {
  test("rename-universe, rename-galaxy, and rename-system preserve graphs, revisions, dirty drafts, starColors, and navigation", () => {
    let state = createLiveWorkspaceFixture({ mode: "owner" });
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
            position: { x: 18, y: 26 },
            color: "sky",
          },
        ],
        connections: [],
      },
    });
    state = workspaceReducer(state, {
      type: "update-star",
      systemId: "sys-1",
      starId: "st-1",
      name: "Unsaved Draft Star",
      color: "gold",
    });

    const beforeGraphs = state.graphs;
    const beforeRevisions = state.revisions;
    const beforeLoadState = state.systemLoadState;
    const beforeEditVersions = state.editVersions;
    const beforeDirtySystems = state.dirtySystems;
    const beforeStarColors = state.starColors;
    const beforeNavigation = state.navigation;

    state = workspaceReducer(state, {
      type: "rename-universe",
      id: "u-live",
      name: "  Observatory North  ",
    });
    state = workspaceReducer(state, {
      type: "rename-galaxy",
      id: "gal-1",
      name: "  Core Research  ",
    });
    state = workspaceReducer(state, {
      type: "rename-system",
      id: "sys-1",
      name: "  Alpha Archive  ",
    });

    expect(state.universe.name).toBe("Observatory North");
    expect(state.galaxies.find((g) => g.id === "gal-1")?.name).toBe("Core Research");
    expect(state.systems.find((s) => s.id === "sys-1")).toMatchObject({
      id: "sys-1",
      name: "Alpha Archive",
      isDefault: true,
      galaxyId: "gal-1",
      universeId: "u-live",
    });

    // Reference equality on all non-hierarchy slices guarantees zero draft or revision loss.
    expect(state.graphs).toBe(beforeGraphs);
    expect(state.revisions).toBe(beforeRevisions);
    expect(state.systemLoadState).toBe(beforeLoadState);
    expect(state.editVersions).toBe(beforeEditVersions);
    expect(state.dirtySystems).toBe(beforeDirtySystems);
    expect(state.starColors).toBe(beforeStarColors);
    expect(state.navigation).toBe(beforeNavigation);

    // Invalid, unchanged, or mismatched-ID renames return exact same state reference.
    for (const invalidAction of [
      { type: "rename-universe", name: "Observatory North" },
      { type: "rename-universe", name: "   " },
      { type: "rename-universe", name: "U".repeat(121) },
      { type: "rename-universe", id: "u-other", name: "Wrong Universe" },
      { type: "rename-galaxy", id: "gal-1", name: "Core Research" },
      { type: "rename-galaxy", id: "gal-missing", name: "Missing" },
      { type: "rename-system", id: "sys-1", name: "Alpha Archive" },
      { type: "rename-system", id: "sys-1", name: "" },
      { type: "rename-system", id: "sys-1", name: "S".repeat(121) },
    ]) {
      expect(workspaceReducer(state, invalidAction)).toBe(state);
    }

    // Incoming hierarchy.updated echo with the same renamed titles is completely idempotent.
    const afterEcho = workspaceReducer(state, {
      type: "merge-hierarchy",
      universe: state.universe,
      galaxies: state.galaxies,
      systems: state.systems,
    });
    expect(afterEcho).toBe(state);
  });

  test("rejects local rename-* for viewers while still applying incoming live merge-hierarchy renames", () => {
    let viewerState = createLiveWorkspaceFixture({ mode: "viewer" });
    expect(viewerState.permissions.canEdit).toBe(false);

    expect(workspaceReducer(viewerState, { type: "rename-universe", name: "Blocked" })).toBe(viewerState);
    expect(workspaceReducer(viewerState, { type: "rename-galaxy", id: "gal-1", name: "Blocked" })).toBe(viewerState);
    expect(workspaceReducer(viewerState, { type: "rename-system", id: "sys-1", name: "Blocked" })).toBe(viewerState);

    // Simulated Sandbox viewer is also blocked.
    const sandboxViewer = workspaceReducer(createWorkspaceState(), {
      type: "set-sandbox-role",
      role: "viewer",
    });
    expect(workspaceReducer(sandboxViewer, { type: "rename-universe", name: "Blocked" })).toBe(sandboxViewer);

    // Live viewer DOES receive owner renames via merge-hierarchy (hierarchy.updated).
    viewerState = workspaceReducer(viewerState, {
      type: "merge-hierarchy",
      universe: { ...viewerState.universe, name: "Live Observatory" },
      galaxies: [{ id: "gal-1", name: "Live Core", universeId: "u-live" }],
      systems: [
        { id: "sys-1", name: "Live Alpha", universeId: "u-live", galaxyId: "gal-1", isDefault: true, revision: 2 },
        { id: "sys-2", name: "Live Beta", universeId: "u-live", galaxyId: "gal-1", isDefault: false, revision: 1 },
      ],
    });
    expect(viewerState.universe.name).toBe("Live Observatory");
    expect(viewerState.galaxies[0].name).toBe("Live Core");
    expect(viewerState.systems.map((s) => s.name)).toEqual(["Live Alpha", "Live Beta"]);
  });

  test("executeEntityRename coordinates live PATCH, 401 kick-out, inline error rethrow, sandbox local rename, and viewer rejection", async () => {
    let state = createLiveWorkspaceFixture({ mode: "owner" });
    const apiCalls = [];
    const renamedEvents = [];
    const unauthorizedEvents = [];

    const hierarchyApi = {
      async renameUniverse(id, name) {
        apiCalls.push(["universe", id, name]);
        return { universe: { ...state.universe, id, name } };
      },
      async renameGalaxy(id, name) {
        apiCalls.push(["galaxy", id, name]);
        return { galaxy: { id, name, universeId: "u-live" } };
      },
      async renameSystem(id, name) {
        apiCalls.push(["system", id, name]);
        if (name === "Trigger 401") {
          throw new ApiClientError({ status: 401, code: "UNAUTHORIZED", message: "Expired." });
        }
        if (name === "Trigger 503") {
          throw new ApiClientError({ status: 503, code: "DATABASE_UNAVAILABLE", message: "Database down." });
        }
        return { system: { id, name, galaxyId: "gal-1", universeId: "u-live", isDefault: true } };
      },
    };

    const dispatch = (action) => {
      state = workspaceReducer(state, action);
    };

    await executeEntityRename({
      mode: "owner",
      canEdit: true,
      kind: "universe",
      targetId: "u-live",
      name: "  Zenith Prime  ",
      hierarchyApi,
      dispatch,
      onRenamed: (evt) => renamedEvents.push(evt),
    });
    await executeEntityRename({
      mode: "owner",
      canEdit: true,
      kind: "galaxy",
      targetId: "gal-1",
      name: "  Deep Core  ",
      hierarchyApi,
      dispatch,
      onRenamed: (evt) => renamedEvents.push(evt),
    });
    await executeEntityRename({
      mode: "owner",
      canEdit: true,
      kind: "system",
      targetId: "sys-1",
      name: "  Alpha Prime  ",
      hierarchyApi,
      dispatch,
      onRenamed: (evt) => renamedEvents.push(evt),
    });

    expect(apiCalls).toEqual([
      ["universe", "u-live", "Zenith Prime"],
      ["galaxy", "gal-1", "Deep Core"],
      ["system", "sys-1", "Alpha Prime"],
    ]);
    expect(state.universe.name).toBe("Zenith Prime");
    expect(state.galaxies[0].name).toBe("Deep Core");
    expect(state.systems[0].name).toBe("Alpha Prime");
    expect(renamedEvents).toHaveLength(3);

    // Non-401 error rethrows so RenameEntityDialog keeps input intact and displays role="alert".
    await expect(executeEntityRename({
      mode: "owner",
      canEdit: true,
      kind: "system",
      targetId: "sys-1",
      name: "Trigger 503",
      hierarchyApi,
      dispatch,
    })).rejects.toMatchObject({ status: 503, code: "DATABASE_UNAVAILABLE" });
    expect(state.systems[0].name).toBe("Alpha Prime");

    // 401 triggers handleLiveAccessEnded({ code: 4401 }) cleanly without throwing an inline form error.
    const authRes = await executeEntityRename({
      mode: "owner",
      canEdit: true,
      kind: "system",
      targetId: "sys-1",
      name: "Trigger 401",
      hierarchyApi,
      dispatch,
      onUnauthorized: (evt) => unauthorizedEvents.push(evt),
    });
    expect(authRes).toBeNull();
    expect(unauthorizedEvents).toEqual([{ code: 4401 }]);

    // Sandbox mode dispatches locally with zero network calls.
    const callCountBeforeSandbox = apiCalls.length;
    let sandboxState = createWorkspaceState();
    await executeEntityRename({
      mode: "sandbox",
      canEdit: true,
      kind: "galaxy",
      targetId: sandboxState.galaxies[0].id,
      name: "Sandbox Galaxy Renamed",
      hierarchyApi,
      dispatch: (action) => {
        sandboxState = workspaceReducer(sandboxState, action);
      },
    });
    expect(apiCalls).toHaveLength(callCountBeforeSandbox);
    expect(sandboxState.galaxies[0].name).toBe("Sandbox Galaxy Renamed");

    // Viewer mode never calls API or dispatches.
    const viewerRes = await executeEntityRename({
      mode: "viewer",
      canEdit: false,
      kind: "universe",
      targetId: "u-live",
      name: "Should Not Run",
      hierarchyApi,
      dispatch,
    });
    expect(viewerRes).toBeNull();
    expect(apiCalls).toHaveLength(callCountBeforeSandbox);
  });

  test("WayfinderRail renders rename buttons only when editable and omits them for viewers", () => {
    const baseProps = {
      universe: { id: "u-1", name: "Observatory" },
      galaxies: [{ id: "gal-1", name: "Core", universeId: "u-1" }],
      systems: [{ id: "sys-1", name: "Alpha", galaxyId: "gal-1", universeId: "u-1", isDefault: true }],
      activeGalaxyId: "gal-1",
      onRenameEntity: () => {},
    };

    const ownerHtml = renderToStaticMarkup(createElement(WayfinderRail, {
      ...baseProps,
      canEdit: true,
    }));
    expect(ownerHtml).toContain('aria-label="Rename Observatory"');
    expect(ownerHtml).toContain('aria-label="Rename Core"');
    expect(ownerHtml).toContain('aria-label="Rename Alpha"');

    const viewerHtml = renderToStaticMarkup(createElement(WayfinderRail, {
      ...baseProps,
      canEdit: false,
    }));
    expect(viewerHtml).not.toContain("tree-row-action");
    expect(viewerHtml).not.toContain('aria-label="Rename ');
  });
});
