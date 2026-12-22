import { describe, expect, test } from "bun:test";
import { getDemoPermissions } from "./demo-permissions.js";
import { createDemoSession, demoSessionReducer } from "./demo-graphs.js";

function openSystem() {
  let state = createDemoSession();
  for (const destination of [{ type: "enter" }, { type: "open-galaxy", id: "school" }, { type: "open-system", id: "school-general" }]) {
    state = demoSessionReducer(state, { type: "navigate", destination });
  }
  return state;
}

const setMode = (state, mode) => demoSessionReducer(state, { type: "set-mode", mode });
const edit = (state, graphAction, mode = state.mode) => demoSessionReducer(state, {
  type: "graph", systemId: state.navigation.systemId, mode, graphAction,
});

describe("simulated demo permissions", () => {
  test("sandbox and simulated owner can edit; only simulated owner has access management", () => {
    expect(getDemoPermissions("sandbox")).toEqual({ canEdit: true, canManageAccess: false });
    expect(getDemoPermissions("owner")).toEqual({ canEdit: true, canManageAccess: true });
    expect(getDemoPermissions("viewer")).toEqual({ canEdit: false, canManageAccess: false });
    expect(getDemoPermissions("missing").canEdit).toBe(false);
    for (const mode of ["sandbox", "owner"]) {
      let state = setMode(openSystem(), mode);
      const [source, target] = state.graphs["school-general"].stars;
      state = edit(state, { type: "connect", id: "link", source: source.id, target: target.id });
      expect(state.graphs["school-general"].connections).toHaveLength(1);
      state = edit(state, { type: "update-connection", id: "link", label: "Team", tags: ["demo"] });
      expect(state.graphs["school-general"].connections[0]).toMatchObject({ label: "Team", tags: ["demo"] });
      state = edit(state, { type: "move", positions: [{ id: source.id, position: { x: 19, y: 20 } }] });
      expect(state.graphs["school-general"].stars[0].position).toEqual({ x: 19, y: 20 });
      state = edit(state, { type: "remove-connection", id: "link" });
      expect(state.graphs["school-general"].connections).toEqual([]);
    }
  });

  test("viewer rejects all graph mutation actions including stale owner dispatch", () => {
    let state = setMode(openSystem(), "owner");
    const [source, target, other] = state.graphs["school-general"].stars;
    state = edit(state, { type: "connect", id: "existing-link", source: source.id, target: target.id });
    const ownerGraphs = state.graphs;
    state = setMode(state, "viewer");
    expect(state.graphs).toBe(ownerGraphs);
    expect(state.navigation.systemId).toBe("school-general");
    for (const action of [
      { type: "connect", id: "new-link", source: source.id, target: other.id },
      { type: "move", positions: [{ id: source.id, position: { x: 99, y: 100 } }] },
      { type: "update-connection", id: "existing-link", label: "Changed", tags: [] },
      { type: "remove-connection", id: "existing-link" },
    ]) {
      expect(edit(state, action)).toBe(state);
      expect(edit(state, action, "owner")).toBe(state);
    }
    expect(setMode(state, "missing")).toBe(state);
    const owner = setMode(state, "owner");
    expect(owner.graphs).toBe(ownerGraphs);
    expect(edit(owner, { type: "remove-connection", id: "existing-link" }, "viewer")).toBe(owner);
    expect(edit(owner, { type: "remove-connection", id: "existing-link" }).graphs["school-general"].connections).toEqual([]);
  });
});
