import { describe, expect, test } from "bun:test";
import {
  buildSystemMetricsMaps,
  readViewerAccess,
  requestJoin,
  resolveActiveNotice,
  resolveWorkspaceCardSelection,
} from "./App.jsx";
import { getViewerJoinMessage } from "../features/access/ViewerJoinDialog.jsx";

describe("viewer switches", () => {
  test("checks the current owner before exchanging a viewer invitation", async () => {
    const input = { role: "viewer", roomCode: "K4M9PT", key: "" };
    const ownerSession = { role: "owner", universe: { id: "u1", name: "Original" } };
    const viewer = { role: "viewer", universe: { id: "u2", name: "Shared" } };
    const joins = [];
    const access = {
      getCurrentSession: () => ownerSession,
      joinSession: (payload) => {
        joins.push(payload);
        return viewer;
      },
    };
    const isCurrent = () => true;
    expect(await requestJoin(access, input, null, isCurrent)).toEqual({ ownerSession });
    expect(await requestJoin(access, input, "another-owner", isCurrent)).toEqual({ ownerSession });
    expect(await requestJoin(access, input, "u1", () => false)).toBeNull();
    expect(joins).toEqual([]);
    expect(await requestJoin(access, input, "u1", isCurrent)).toEqual({ session: viewer });
    expect(joins).toEqual([input]);
  });

  test("does not send a viewer exchange if the session check fails", async () => {
    let joined = false;
    const access = {
      getCurrentSession: async () => { throw new Error("Unavailable"); },
      joinSession: () => { joined = true; },
    };
    await expect(requestJoin(access, { role: "viewer", roomCode: "K4M9PT" }, null, () => true))
      .rejects.toThrow("Unavailable");
    expect(joined).toBe(false);
  });

  test("warns about owner replacement and requires explicit discard until all drafts are saved", () => {
    const owner = { id: "u1", name: "My universe" };
    const dirty = getViewerJoinMessage({ owner, hasUnsavedChanges: true });
    expect(dirty.ownerWarning).toContain(owner.name);
    expect(dirty.ownerWarning).toContain("owner key or recovery credential");
    expect(dirty.confirmLabel).toBe("Discard drafts and join as Viewer");
    const saving = getViewerJoinMessage({ owner, hasUnsavedChanges: true, saving: true });
    expect(saving.draftWarning).toContain("Wait for the save");
    const saved = getViewerJoinMessage({ owner, hasUnsavedChanges: false });
    expect(saved.draftWarning).toBe("");
    expect(saved.confirmLabel).toBe("Join as Viewer");
    expect(getViewerJoinMessage({ owner: null }).ownerWarning).toBe("");
  });
});

describe("reconciling a sharing change", () => {
  test("reads only current owner metadata and never retries a mutation", async () => {
    const calls = [];
    const access = {
      getCurrentSession() {
        calls.push("current");
        return { role: "owner", universe: { id: "u1", viewerAccess: "public" } };
      },
    };
    expect(await readViewerAccess(access, "u1")).toEqual({ viewerAccess: "public" });
    expect(calls).toEqual(["current"]);
  });

  test("rejects a different session or incomplete access metadata", async () => {
    for (const session of [
      null,
      { role: "viewer", universe: { id: "u1", viewerAccess: "public" } },
      { role: "owner", universe: { id: "u2", viewerAccess: "public" } },
    ]) {
      await expect(readViewerAccess({ getCurrentSession: () => session }, "u1"))
        .rejects.toMatchObject({ status: 401 });
    }
    await expect(readViewerAccess({
      getCurrentSession: () => ({ role: "owner", universe: { id: "u1" } }),
    }, "u1")).rejects.toMatchObject({ code: "INTERNAL_ERROR" });
  });
});

describe("buildSystemMetricsMaps", () => {
  test("uses server metadata counts for unloaded systems and live graphs for loaded systems", () => {
    const galaxies = [
      { id: "gal-1", name: "Core" },
      { id: "gal-2", name: "Outer" },
    ];
    const systems = [
      { id: "sys-loaded", name: "Alpha", galaxyId: "gal-1" },
      { id: "sys-idle", name: "Beta", galaxyId: "gal-1" },
      { id: "sys-error", name: "Gamma", galaxyId: "gal-2" },
    ];
    const graphs = {
      "sys-loaded": {
        stars: [{ id: "s1" }, { id: "s2" }],
        connections: [{ id: "c1" }],
      },
      "sys-idle": { stars: [], connections: [] },
      "sys-error": { stars: [], connections: [] },
    };
    const revisions = {
      "sys-loaded": 4,
      "sys-idle": 9,
      "sys-error": 2,
    };
    const systemMeta = {
      "sys-loaded": { starCount: 99, connectionCount: 88 },
      "sys-idle": { starCount: 7, connectionCount: 3 },
      "sys-error": { starCount: 5, connectionCount: 1 },
    };
    const systemLoadState = {
      "sys-loaded": "loaded",
      "sys-idle": "idle",
      "sys-error": "error",
    };

    const metrics = buildSystemMetricsMaps(
      galaxies,
      systems,
      graphs,
      revisions,
      systemMeta,
      systemLoadState,
    );

    expect(metrics.starCountsBySystem).toEqual({
      "sys-loaded": 2,
      "sys-idle": 7,
      "sys-error": 5,
    });
    expect(metrics.linkCountsBySystem).toEqual({
      "sys-loaded": 1,
      "sys-idle": 3,
      "sys-error": 1,
    });
    expect(metrics.revisionsBySystem).toEqual({
      "sys-loaded": 4,
      "sys-idle": 9,
      "sys-error": 2,
    });
    expect(metrics.starCountsByGalaxy).toEqual({
      "gal-1": 9,
      "gal-2": 5,
    });
    expect(metrics.systemCountsByGalaxy).toEqual({
      "gal-1": 2,
      "gal-2": 1,
    });
  });

  test("falls back to zero counts when unloaded metadata is missing", () => {
    const metrics = buildSystemMetricsMaps(
      [{ id: "gal-1", name: "Core" }],
      [{ id: "sys-1", name: "General", galaxyId: "gal-1" }],
      {},
      {},
      {},
      { "sys-1": "idle" },
    );

    expect(metrics.starCountsBySystem["sys-1"]).toBe(0);
    expect(metrics.linkCountsBySystem["sys-1"]).toBe(0);
    expect(metrics.revisionsBySystem["sys-1"]).toBe(0);
    expect(metrics.starCountsByGalaxy["gal-1"]).toBe(0);
  });
});

describe("resolveActiveNotice", () => {
  test("isolates per-system notices to the matching active system", () => {
    const noticeState = {
      session: null,
      bySystem: {
        "sys-a": { backendState: "conflict" },
        "sys-b": { backendState: "limit", limitMode: "413" },
      },
    };

    expect(resolveActiveNotice(noticeState, "sys-a")).toEqual({ backendState: "conflict" });
    expect(resolveActiveNotice(noticeState, "sys-b")).toEqual({ backendState: "limit", limitMode: "413" });
    expect(resolveActiveNotice(noticeState, "sys-c")).toBeNull();
    expect(resolveActiveNotice(noticeState, null)).toBeNull();
  });

  test("gives session-wide 401 notices precedence over per-system notices", () => {
    const sessionNotice = { backendState: "error", errorCode: "401" };
    const noticeState = {
      session: sessionNotice,
      bySystem: {
        "sys-a": { backendState: "lost" },
      },
    };

    expect(resolveActiveNotice(noticeState, "sys-a")).toBe(sessionNotice);
    expect(resolveActiveNotice(noticeState, "sys-other")).toBe(sessionNotice);
    expect(resolveActiveNotice(noticeState, null)).toBe(sessionNotice);
    expect(resolveActiveNotice(null, "sys-a")).toBeNull();
  });
});

describe("resolveWorkspaceCardSelection", () => {
  const galaxies = [{ id: "gal-1", name: "Core" }];
  const systems = [{ id: "sys-1", name: "General", galaxyId: "gal-1" }];

  test("does not fall back to active galaxy or system when no card is selected", () => {
    expect(resolveWorkspaceCardSelection({ type: null, id: null }, galaxies, systems)).toEqual({
      selectedGalaxy: null,
      selectedSystem: null,
    });
    expect(resolveWorkspaceCardSelection({ type: "star", id: "s1" }, galaxies, systems)).toEqual({
      selectedGalaxy: null,
      selectedSystem: null,
    });
    expect(resolveWorkspaceCardSelection({ type: "edge", id: "e1" }, galaxies, systems)).toEqual({
      selectedGalaxy: null,
      selectedSystem: null,
    });
  });

  test("returns matching galaxy or system card when explicitly selected", () => {
    expect(resolveWorkspaceCardSelection({ type: "galaxy", id: "gal-1" }, galaxies, systems)).toEqual({
      selectedGalaxy: galaxies[0],
      selectedSystem: null,
    });
    expect(resolveWorkspaceCardSelection({ type: "system", id: "sys-1" }, galaxies, systems)).toEqual({
      selectedGalaxy: null,
      selectedSystem: systems[0],
    });
    expect(resolveWorkspaceCardSelection({ type: "galaxy", id: "missing" }, galaxies, systems)).toEqual({
      selectedGalaxy: null,
      selectedSystem: null,
    });
  });
});
