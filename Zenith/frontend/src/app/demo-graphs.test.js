import { describe, expect, test } from "bun:test";
import { demoHierarchy } from "./demo-fixtures.js";
import { createDemoGraphs, createDemoSession, demoSessionReducer, reduceSystemGraph } from "./demo-graphs.js";

const go = (state, type, id) => demoSessionReducer(state, { type: "navigate", destination: { type, id } });
const edit = (state, systemId, graphAction) => demoSessionReducer(state, { type: "graph", systemId, mode: state.mode, graphAction });

describe("system fixture graphs", () => {
  test("assigns unique stars to every fixture system and creates independent records", () => {
    const graphs = createDemoGraphs();
    const anotherSession = createDemoGraphs();
    const ids = new Set();
    for (const system of demoHierarchy.systems) {
      const graph = graphs[system.id];
      expect(graph.stars.length).toBeGreaterThan(1);
      expect(graph.stars[0].position).not.toBe(anotherSession[system.id].stars[0].position);
      for (const star of graph.stars) {
        expect(star.systemId).toBe(system.id);
        expect(star.galaxyId).toBe(system.galaxyId);
        expect(ids.has(star.id)).toBe(false);
        ids.add(star.id);
      }
    }
    expect(graphs["school-general"].stars[0].position).not.toBe(graphs["personal-general"].stars[0].position);
    expect(graphs["school-general"].stars[0].name).not.toBe(graphs["personal-general"].stars[0].name);
  });

  test("preserves system edits when switching systems and resets on new entry", () => {
    let state = go(go(go(createDemoSession(), "enter"), "open-galaxy", "school"), "open-system", "school-general");
    const seed = state.graphs;
    const [source, target] = seed["school-general"].stars;
    state = edit(state, "school-general", { type: "move", positions: [{ id: source.id, position: { x: 19, y: 22 } }] });
    state = edit(state, "school-general", { type: "connect", id: "test-link", source: source.id, target: target.id });
    expect(state.graphs["school-general"].stars[0].position).toEqual({ x: 19, y: 22 });
    expect(state.graphs["school-general"].connections).toHaveLength(1);
    expect(seed["school-general"].connections).toEqual([]);
    expect(seed["school-general"].stars[0].position).toEqual({ x: 60, y: 80 });
    expect(state.graphs["school-curricular"]).toBe(seed["school-curricular"]);

    const edited = state.graphs["school-general"];
    state = go(go(state, "back"), "open-system", "school-curricular");
    expect(state.graphs[state.navigation.systemId]).toBe(seed["school-curricular"]);
    expect(edit(state, "school-general", { type: "remove-connection", id: "test-link" })).toBe(state);
    expect(edit(state, "missing", { type: "remove-connection", id: "test-link" })).toBe(state);
    const curricularStar = state.graphs["school-curricular"].stars[0];
    state = edit(state, "school-curricular", { type: "move", positions: [{ id: curricularStar.id, position: { x: 130, y: 160 } }] });
    const editedCurricular = state.graphs["school-curricular"];
    expect(editedCurricular.stars[0].position).toEqual({ x: 130, y: 160 });
    state = go(go(state, "back"), "open-system", "school-general");
    expect(state.graphs[state.navigation.systemId]).toBe(edited);
    expect(state.graphs["school-curricular"]).toBe(editedCurricular);

    state = go(go(go(state, "back"), "back"), "back");
    state = go(state, "enter");
    expect(state.graphs).toEqual(seed);
    expect(state.graphs["school-general"]).not.toBe(seed["school-general"]);
  });

  test("rejects invalid system IDs and cross-system connection endpoints", () => {
    const graphs = createDemoGraphs();
    const source = graphs["school-general"].stars[0].id;
    for (const systemId of ["school-curricular", "personal-general"]) {
      const target = graphs[systemId].stars[0].id;
      expect(reduceSystemGraph(graphs, "school-general", { type: "connect", id: "cross-link", source, target })).toBe(graphs);
    }
    for (const systemId of ["missing", "__proto__", "constructor"]) {
      expect(reduceSystemGraph(graphs, systemId, { type: "remove-connection", id: "missing" })).toBe(graphs);
    }
  });
});
