import { describe, expect, test } from "bun:test";
import { createSeedUniverseRecord } from "../api/mock-store.js";
import {
  buildHierarchyFromState,
  createWorkspaceState,
  getStarColor,
  workspaceReducer,
} from "./session-state.js";

describe("workspaceReducer", () => {
  test("creates isolated sandbox state and keeps star color outside canonical star records", () => {
    const seed = createSeedUniverseRecord();
    let state = createWorkspaceState({ seedRecord: seed, mode: "sandbox" });
    expect(state.permissions).toEqual({ canEdit: true, canManageAccess: false });

    const initialStar = state.graphs["sys-curricular"].stars[0];
    expect("color" in initialStar).toBe(false);
    expect(getStarColor(state, initialStar.id)).toBe("iris");

    state = workspaceReducer(state, {
      type: "add-star",
      systemId: "sys-general",
      id: "star-new",
      name: "  Atelier  ",
      position: { x: 100, y: 120 },
      color: "sage",
      description: "First note",
      tags: [" design ", "design", "spec"],
    });

    const added = state.graphs["sys-general"].stars[0];
    expect(added).toEqual({
      id: "star-new",
      name: "Atelier",
      galaxyId: "gal-school",
      systemId: "sys-general",
      position: { x: 100, y: 120 },
      description: "First note",
      tags: ["design", "spec"],
    });
    expect("color" in added).toBe(false);
    expect(getStarColor(state, "star-new")).toBe("sage");
    expect(state.dirtySystems["sys-general"]).toBe(true);
    // Original seed record remains untouched.
    expect(seed.graphs["sys-general"].stars).toEqual([]);
  });

  test("add-galaxy creates a default General system at revision 0", () => {
    const initial = createWorkspaceState();
    const next = workspaceReducer(initial, {
      type: "add-galaxy",
      id: "gal-music",
      defaultSystemId: "sys-music-gen",
      name: "  Music  ",
    });
    expect(next.galaxies.some((g) => g.id === "gal-music" && g.name === "Music")).toBe(true);
    expect(next.systems.find((s) => s.id === "sys-music-gen")).toEqual({
      id: "sys-music-gen",
      name: "General",
      universeId: initial.universe.id,
      galaxyId: "gal-music",
      isDefault: true,
    });
    expect(next.revisions["sys-music-gen"]).toBe(0);
    expect(next.graphs["sys-music-gen"]).toEqual({ stars: [], connections: [] });
  });

  test("update-star enforces bounds, dirties graph and bumps editVersions on color edits, and deduplicates tags", () => {
    let state = createWorkspaceState();
    state = workspaceReducer(state, {
      type: "mark-saved",
      systemId: "sys-curricular",
      revision: 3,
    });
    const beforeColorVersion = state.editVersions["sys-curricular"];

    // Color-only change dirties the system and increments editVersions so it persists.
    state = workspaceReducer(state, {
      type: "update-star",
      systemId: "sys-curricular",
      starId: "st-tech-council",
      color: "gold",
    });
    expect(getStarColor(state, "st-tech-council")).toBe("gold");
    expect(state.dirtySystems["sys-curricular"]).toBe(true);
    expect(state.editVersions["sys-curricular"]).toBe(beforeColorVersion + 1);

    // Invalid empty name and >2000 description are rejected.
    expect(workspaceReducer(state, {
      type: "update-star",
      systemId: "sys-curricular",
      starId: "st-tech-council",
      name: "   ",
    })).toBe(state);
    expect(workspaceReducer(state, {
      type: "update-star",
      systemId: "sys-curricular",
      starId: "st-tech-council",
      description: "x".repeat(2001),
    })).toBe(state);

    // Valid canonical edit marks system dirty and deduplicates tags.
    state = workspaceReducer(state, {
      type: "update-star",
      systemId: "sys-curricular",
      starId: "st-tech-council",
      name: "Council Board",
      tags: [" board ", "board", "policy"],
    });
    const updated = state.graphs["sys-curricular"].stars.find((s) => s.id === "st-tech-council");
    expect(updated.name).toBe("Council Board");
    expect(updated.tags).toEqual(["board", "policy"]);
    expect("color" in updated).toBe(false);
    expect(state.dirtySystems["sys-curricular"]).toBe(true);
    expect(state.editVersions["sys-curricular"]).toBe(beforeColorVersion + 2);
  });

  test("remove-star deletes incident connections in the same snapshot", () => {
    const initial = createWorkspaceState();
    const next = workspaceReducer(initial, {
      type: "remove-star",
      systemId: "sys-curricular",
      starId: "st-tech-council",
    });
    const graph = next.graphs["sys-curricular"];
    expect(graph.stars.some((s) => s.id === "st-tech-council")).toBe(false);
    expect(graph.connections.some((e) => e.source === "st-tech-council" || e.target === "st-tech-council")).toBe(false);
    expect(next.dirtySystems["sys-curricular"]).toBe(true);
  });

  test("delegates connect and move through graphReducer and navigates via navigation.js", () => {
    let state = createWorkspaceState();
    state = workspaceReducer(state, {
      type: "graph",
      systemId: "sys-curricular",
      graphAction: {
        type: "connect",
        id: "lk-debate-design",
        source: "st-debate-union",
        target: "st-design-guild",
      },
    });
    expect(state.graphs["sys-curricular"].connections.some((e) => e.id === "lk-debate-design")).toBe(true);

    // Duplicate reversed connection is rejected by canConnect / graphReducer.
    const unchanged = workspaceReducer(state, {
      type: "graph",
      systemId: "sys-curricular",
      graphAction: {
        type: "connect",
        id: "lk-dup",
        source: "st-design-guild",
        target: "st-debate-union",
      },
    });
    expect(unchanged).toBe(state);

    state = workspaceReducer(state, {
      type: "graph",
      systemId: "sys-curricular",
      graphAction: {
        type: "move",
        positions: [{ id: "st-debate-union", position: { x: 250, y: 190 } }],
      },
    });
    const moved = state.graphs["sys-curricular"].stars.find((s) => s.id === "st-debate-union");
    expect(moved.position).toEqual({ x: 250, y: 190 });

    state = workspaceReducer(state, { type: "navigate", destination: { type: "enter" } });
    expect(state.navigation.screen).toBe("universe");
    expect(buildHierarchyFromState(state).galaxies).toHaveLength(3);
  });

  test("ignores mutation actions when mode is viewer (canEdit is false)", () => {
    const viewerState = createWorkspaceState({ mode: "viewer" });
    expect(viewerState.permissions.canEdit).toBe(false);
    expect(workspaceReducer(viewerState, { type: "add-galaxy", name: "Blocked" })).toBe(viewerState);
    expect(workspaceReducer(viewerState, { type: "add-system", galaxyId: "gal-school", name: "Blocked" })).toBe(viewerState);
    expect(workspaceReducer(viewerState, { type: "add-star", systemId: "sys-general", name: "Blocked", position: { x: 0, y: 0 } })).toBe(viewerState);
    expect(workspaceReducer(viewerState, { type: "update-star", systemId: "sys-curricular", starId: "st-tech-council", name: "Blocked" })).toBe(viewerState);
    expect(workspaceReducer(viewerState, { type: "remove-star", systemId: "sys-curricular", starId: "st-tech-council" })).toBe(viewerState);
    expect(workspaceReducer(viewerState, { type: "graph", systemId: "sys-curricular", graphAction: { type: "remove-connection", id: "lk-1" } })).toBe(viewerState);
  });

  test("tracks editVersions across canonical mutations, no-ops, and resets", () => {
    let state = createWorkspaceState();
    expect(state.editVersions["sys-general"]).toBe(0);
    expect(state.editVersions["sys-curricular"]).toBe(0);

    // Color-only change increments editVersions so color persistence is tracked.
    state = workspaceReducer(state, {
      type: "update-star",
      systemId: "sys-curricular",
      starId: "st-tech-council",
      color: "sage",
    });
    expect(state.editVersions["sys-curricular"]).toBe(1);

    // Rejected/no-op canonical mutations do not increment editVersions.
    state = workspaceReducer(state, {
      type: "update-star",
      systemId: "sys-curricular",
      starId: "st-tech-council",
      name: "   ",
    });
    expect(state.editVersions["sys-curricular"]).toBe(1);

    // add-star increments editVersions.
    state = workspaceReducer(state, {
      type: "add-star",
      systemId: "sys-general",
      id: "star-v1",
      name: "One",
      position: { x: 10, y: 20 },
    });
    expect(state.editVersions["sys-general"]).toBe(1);

    // Canonical update-star increments editVersions.
    state = workspaceReducer(state, {
      type: "update-star",
      systemId: "sys-general",
      starId: "star-v1",
      name: "One Updated",
    });
    expect(state.editVersions["sys-general"]).toBe(2);

    // graph move increments editVersions.
    state = workspaceReducer(state, {
      type: "graph",
      systemId: "sys-general",
      graphAction: {
        type: "move",
        positions: [{ id: "star-v1", position: { x: 30, y: 40 } }],
      },
    });
    expect(state.editVersions["sys-general"]).toBe(3);

    // Rejected graph connect (self-loop) leaves editVersions unchanged.
    state = workspaceReducer(state, {
      type: "graph",
      systemId: "sys-general",
      graphAction: {
        type: "connect",
        source: "star-v1",
        target: "star-v1",
      },
    });
    expect(state.editVersions["sys-general"]).toBe(3);

    // remove-star increments editVersions.
    state = workspaceReducer(state, {
      type: "remove-star",
      systemId: "sys-general",
      starId: "star-v1",
    });
    expect(state.editVersions["sys-general"]).toBe(4);

    // add-galaxy and add-system initialize editVersions at 0.
    state = workspaceReducer(state, {
      type: "add-galaxy",
      id: "gal-v",
      defaultSystemId: "sys-v-gen",
      name: "Galaxy V",
    });
    expect(state.editVersions["sys-v-gen"]).toBe(0);

    state = workspaceReducer(state, {
      type: "add-system",
      id: "sys-v-extra",
      galaxyId: "gal-v",
      name: "Extra",
    });
    expect(state.editVersions["sys-v-extra"]).toBe(0);

    // restore-snapshot resets editVersions to 0.
    state = workspaceReducer(state, {
      type: "restore-snapshot",
      systemId: "sys-general",
      revision: 5,
      graph: { stars: [], connections: [] },
    });
    expect(state.editVersions["sys-general"]).toBe(0);
    expect(state.dirtySystems["sys-general"]).toBe(false);

    // load-universe resets editVersions to 0.
    state = workspaceReducer(state, {
      type: "add-star",
      systemId: "sys-general",
      id: "star-before-load",
      name: "Before Load",
      position: { x: 1, y: 2 },
    });
    expect(state.editVersions["sys-general"]).toBe(1);
    state = workspaceReducer(state, {
      type: "load-universe",
      mode: "owner",
      universe: state.universe,
      galaxies: state.galaxies,
      systems: state.systems,
      graphs: state.graphs,
      revisions: state.revisions,
    });
    expect(state.editVersions["sys-general"]).toBe(0);
    expect(state.dirtySystems["sys-general"]).toBeUndefined();
  });

  test("mark-saved preserves newer local edits when savedEditVersion is stale and updates revision", () => {
    let state = createWorkspaceState();
    state = workspaceReducer(state, {
      type: "add-star",
      systemId: "sys-general",
      id: "star-in-flight",
      name: "Saved v1",
      position: { x: 10, y: 10 },
    });
    const savedEditVersion = state.editVersions["sys-general"];
    const serverGraphFromV1 = {
      stars: [
        {
          id: "star-in-flight",
          name: "Saved v1",
          galaxyId: "gal-school",
          systemId: "sys-general",
          position: { x: 10, y: 10 },
        },
      ],
      connections: [],
    };

    // Newer local edit occurs while save is in flight.
    state = workspaceReducer(state, {
      type: "update-star",
      systemId: "sys-general",
      starId: "star-in-flight",
      name: "Local v2",
    });
    expect(state.editVersions["sys-general"]).toBe(savedEditVersion + 1);

    // Stale save response arrives.
    state = workspaceReducer(state, {
      type: "mark-saved",
      systemId: "sys-general",
      revision: 7,
      graph: serverGraphFromV1,
      savedEditVersion,
    });
    expect(state.revisions["sys-general"]).toBe(7);
    expect(state.dirtySystems["sys-general"]).toBe(true);
    expect(state.graphs["sys-general"].stars[0].name).toBe("Local v2");
  });

  test("mark-saved applies server graph and clears dirty when savedEditVersion matches or is omitted", () => {
    let state = createWorkspaceState();
    state = workspaceReducer(state, {
      type: "add-star",
      systemId: "sys-general",
      id: "star-match",
      name: "Draft",
      position: { x: 0, y: 0 },
    });
    const serverGraph = {
      stars: [
        {
          id: "star-match",
          name: "Canonical",
          galaxyId: "gal-school",
          systemId: "sys-general",
          position: { x: 5, y: 5 },
        },
      ],
      connections: [],
    };

    state = workspaceReducer(state, {
      type: "mark-saved",
      systemId: "sys-general",
      revision: 2,
      graph: serverGraph,
      savedEditVersion: state.editVersions["sys-general"],
    });
    expect(state.revisions["sys-general"]).toBe(2);
    expect(state.dirtySystems["sys-general"]).toBe(false);
    expect(state.graphs["sys-general"].stars[0].name).toBe("Canonical");

    // Subsequent edit + legacy mark-saved with omitted savedEditVersion still clears dirty.
    state = workspaceReducer(state, {
      type: "update-star",
      systemId: "sys-general",
      starId: "star-match",
      name: "Draft 2",
    });
    expect(state.dirtySystems["sys-general"]).toBe(true);
    state = workspaceReducer(state, {
      type: "mark-saved",
      systemId: "sys-general",
      revision: 3,
      graph: serverGraph,
    });
    expect(state.revisions["sys-general"]).toBe(3);
    expect(state.dirtySystems["sys-general"]).toBe(false);
    expect(state.graphs["sys-general"].stars[0].name).toBe("Canonical");
  });

  test("star.color on a loaded graph takes precedence over stale existingColors in load-universe", () => {
    const initial = createWorkspaceState();
    const next = workspaceReducer(initial, {
      type: "load-universe",
      mode: "owner",
      universe: { id: "u-live", name: "Live", roomCode: "ABCDEF123456" },
      galaxies: [{ id: "g-1", name: "Alpha", universeId: "u-live" }],
      systems: [{ id: "s-1", name: "Core", universeId: "u-live", galaxyId: "g-1", isDefault: true }],
      graphs: {
        "s-1": {
          stars: [
            {
              id: "st-1",
              name: "Beacon",
              galaxyId: "g-1",
              systemId: "s-1",
              position: { x: 10, y: 20 },
              color: "rose",
            },
            {
              id: "st-2",
              name: "Relay",
              galaxyId: "g-1",
              systemId: "s-1",
              position: { x: 40, y: 50 },
            },
          ],
          connections: [],
        },
      },
      revisions: { "s-1": 2 },
      starColors: { "st-1": "iris", "st-2": "gold" },
    });

    expect(getStarColor(next, "st-1")).toBe("rose");
    expect(getStarColor(next, "st-2")).toBe("gold");
    expect("color" in next.graphs["s-1"].stars[0]).toBe(false);
  });

  test("mark-saved updates starColors on matching editVersion and clears omitted colors only for that system", () => {
    let state = createWorkspaceState();
    const otherStarId = "st-ex-choir";
    expect(getStarColor(state, otherStarId)).toBe("rose");
    expect(getStarColor(state, "st-cs-society")).toBe("sky");

    state = workspaceReducer(state, {
      type: "update-star",
      systemId: "sys-curricular",
      starId: "st-tech-council",
      color: "gold",
    });

    const serverGraph = {
      stars: [
        {
          id: "st-tech-council",
          name: "Tech council",
          galaxyId: "gal-school",
          systemId: "sys-curricular",
          position: { x: 390, y: 230 },
          color: "sage",
        },
        {
          id: "st-cs-society",
          name: "CS Society",
          galaxyId: "gal-school",
          systemId: "sys-curricular",
          position: { x: 565, y: 195 },
        },
      ],
      connections: [],
    };

    state = workspaceReducer(state, {
      type: "mark-saved",
      systemId: "sys-curricular",
      revision: 4,
      graph: serverGraph,
      savedEditVersion: state.editVersions["sys-curricular"],
    });

    expect(getStarColor(state, "st-tech-council")).toBe("sage");
    expect(state.starColors["st-cs-society"]).toBeUndefined();
    expect(getStarColor(state, "st-cs-society")).toBe("iris");
    expect(getStarColor(state, otherStarId)).toBe("rose");
    expect(state.dirtySystems["sys-curricular"]).toBe(false);
  });

  test("mark-saved preserves local starColors alongside local graph when savedEditVersion is stale", () => {
    let state = createWorkspaceState();
    state = workspaceReducer(state, {
      type: "add-star",
      systemId: "sys-general",
      id: "star-color-race",
      name: "Initial",
      position: { x: 10, y: 10 },
      color: "sky",
    });
    const savedEditVersion = state.editVersions["sys-general"];

    state = workspaceReducer(state, {
      type: "update-star",
      systemId: "sys-general",
      starId: "star-color-race",
      color: "rose",
    });
    expect(state.editVersions["sys-general"]).toBe(savedEditVersion + 1);

    state = workspaceReducer(state, {
      type: "mark-saved",
      systemId: "sys-general",
      revision: 8,
      graph: {
        stars: [
          {
            id: "star-color-race",
            name: "Server Name",
            galaxyId: "gal-school",
            systemId: "sys-general",
            position: { x: 10, y: 10 },
            color: "sky",
          },
        ],
        connections: [],
      },
      savedEditVersion,
    });

    expect(state.revisions["sys-general"]).toBe(8);
    expect(state.dirtySystems["sys-general"]).toBe(true);
    expect(state.graphs["sys-general"].stars[0].name).toBe("Initial");
    expect(getStarColor(state, "star-color-race")).toBe("rose");
  });

  test("restore-snapshot updates starColors for the restored system and clears omitted colors", () => {
    let state = createWorkspaceState();
    expect(getStarColor(state, "st-ex-choir")).toBe("rose");

    state = workspaceReducer(state, {
      type: "restore-snapshot",
      systemId: "sys-curricular",
      revision: 9,
      graph: {
        stars: [
          {
            id: "st-tech-council",
            name: "Tech council",
            galaxyId: "gal-school",
            systemId: "sys-curricular",
            position: { x: 390, y: 230 },
            color: "gold",
          },
          {
            id: "st-cs-society",
            name: "CS Society",
            galaxyId: "gal-school",
            systemId: "sys-curricular",
            position: { x: 565, y: 195 },
          },
        ],
        connections: [],
      },
    });

    expect(getStarColor(state, "st-tech-council")).toBe("gold");
    expect(state.starColors["st-cs-society"]).toBeUndefined();
    expect(getStarColor(state, "st-cs-society")).toBe("iris");
    expect(state.starColors["st-debate-union"]).toBeUndefined();
    expect(getStarColor(state, "st-ex-choir")).toBe("rose");
    expect(state.editVersions["sys-curricular"]).toBe(0);
    expect(state.dirtySystems["sys-curricular"]).toBe(false);
  });

  test("reset-workspace wipes all private universe data back to a clean sandbox entry state", () => {
    const privateState = workspaceReducer(createWorkspaceState(), {
      type: "load-universe",
      mode: "owner",
      universe: { id: "u-secret", name: "Secret Vault", roomCode: "DEADBEEF0123" },
      galaxies: [{ id: "gal-secret", name: "Hidden", universeId: "u-secret" }],
      systems: [{ id: "sys-secret", name: "Core", universeId: "u-secret", galaxyId: "gal-secret", isDefault: true }],
      graphs: {
        "sys-secret": {
          stars: [
            {
              id: "st-secret",
              name: "Private note",
              galaxyId: "gal-secret",
              systemId: "sys-secret",
              position: { x: 50, y: 60 },
              color: "rose",
            },
          ],
          connections: [],
        },
      },
      revisions: { "sys-secret": 5 },
      grants: [{ id: "grant-secret", role: "owner", label: "Owner", key: "secret-key" }],
      navigation: { screen: "system", universeId: "u-secret", galaxyId: "gal-secret", systemId: "sys-secret" },
    });

    const freshSeed = createSeedUniverseRecord();
    const reset = workspaceReducer(privateState, { type: "reset-workspace", seedRecord: freshSeed });

    expect(reset.mode).toBe("sandbox");
    expect(reset.permissions).toEqual({ canEdit: true, canManageAccess: false });
    expect(reset.navigation).toEqual({ screen: "entry", universeId: null, galaxyId: null, systemId: null });
    expect(reset.universe.id).toBe(freshSeed.universe.id);
    expect(reset.universe.id).not.toBe("u-secret");
    expect(reset.galaxies.some((g) => g.id === "gal-secret")).toBe(false);
    expect(reset.systems.some((s) => s.id === "sys-secret")).toBe(false);
    expect(reset.graphs["sys-secret"]).toBeUndefined();
    expect(reset.revisions["sys-secret"]).toBeUndefined();
    expect(reset.editVersions["sys-secret"]).toBeUndefined();
    expect(reset.dirtySystems).toEqual({});
    expect(reset.starColors["st-secret"]).toBeUndefined();
    expect(reset.grants.some((g) => g.id === "grant-secret")).toBe(false);
  });
});
