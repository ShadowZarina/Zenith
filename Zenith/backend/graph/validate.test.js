import { expect, test } from "bun:test";
import { limits } from "../contracts/model.js";
import { validateGraphSave, validateGraphSnapshot } from "./validate.js";

const parent = { universeId: "demo-universe", galaxyId: "school", systemId: "school-general" };

function star(id) {
  return { id, name: `Star ${id}`, galaxyId: parent.galaxyId, systemId: parent.systemId, position: { x: 12.25, y: -5 } };
}

function edge(id, source, target) {
  return { id, source, target, tags: [] };
}

function validGraph() {
  return { stars: [star("a"), star("b"), star("c")], connections: [edge("ab", "a", "b"), edge("ac", "a", "c")] };
}

test("accepts P0-shaped graphs, shared endpoints and empty snapshots", () => {
  const graph = validGraph();
  expect(validateGraphSnapshot(graph, parent)).toEqual(graph);
  expect(validateGraphSnapshot({ stars: [], connections: [] }, parent)).toEqual({ stars: [], connections: [] });
  expect(validateGraphSave({ expectedRevision: 0, ...graph }, parent)).toEqual({ expectedRevision: 0, ...graph });
});

test("metadata is bounded and normalized without mutating a draft", () => {
  const graph = validGraph();
  graph.stars[0].description = "Longer detail";
  graph.stars[0].tags = [" organization "];
  graph.connections[0].label = " partnership ";
  const validated = validateGraphSnapshot(graph, parent);
  expect(validated.stars[0].tags).toEqual(["organization"]);
  expect(validated.stars[0].description).toBe("Longer detail");
  expect(validated.connections[0].label).toBe("partnership");
  expect(graph.connections[0].label).toBe(" partnership ");
});

test("invalid hierarchy, endpoint and pair combinations are rejected", () => {
  const graph = validGraph();
  const invalid = [
    { ...graph, stars: [star("a"), star("a")] },
    { ...graph, stars: [{ ...star("a"), galaxyId: "wrong" }] },
    { ...graph, stars: [{ ...star("a"), systemId: "wrong" }] },
    { ...graph, stars: graph.stars.slice(1) },
    { ...graph, connections: [edge("self", "a", "a")] },
    { ...graph, connections: [...graph.connections, edge("reverse", "b", "a")] },
    { ...graph, connections: [...graph.connections, edge("duplicate", "a", "b")] },
    { ...graph, connections: [...graph.connections, edge("ab", "b", "c")] },
    { ...graph, connections: [edge("missing", "a", "other")] },
  ];
  for (const input of invalid) expect(() => validateGraphSnapshot(input, parent)).toThrow();
});

test("only the complete snapshot may remove a star and its incident edges", () => {
  const graph = validGraph();
  expect(() => validateGraphSnapshot({ ...graph, stars: [star("a"), star("b")] }, parent)).toThrow();
  expect(validateGraphSnapshot({ stars: [star("a"), star("b")], connections: [edge("ab", "a", "b")] }, parent).connections).toHaveLength(1);
});

test("malformed, oversized, and untrusted fields fail validation", () => {
  const graph = validGraph();
  const invalid = [null, { stars: {}, connections: [] }, { ...graph, role: "owner" },
    { stars: [{ ...star("a"), position: { x: NaN, y: 0 } }], connections: [] },
    { stars: [{ ...star("a"), position: { x: limits.coordinate + 1, y: 0 } }], connections: [] },
    { stars: [{ ...star("a"), position: { x: 0, y: 0, width: 12 } }], connections: [] },
    { stars: [{ ...star("a"), selected: true }], connections: [] },
    { stars: [{ ...star("a"), name: "" }], connections: [] },
    { ...graph, connections: [{ ...edge("ab", "a", "b"), tags: ["two", " two "] }] },
    { ...graph, connections: [{ ...edge("ab", "a", "b"), tags: null }] },
    { stars: Array.from({ length: limits.stars + 1 }, (_, index) => star(`star-${index}`)), connections: [] },
    { ...graph, connections: Array(limits.connections + 1).fill(edge("ab", "a", "b")) },
  ];
  for (const input of invalid) expect(() => validateGraphSnapshot(input, parent)).toThrow();
  for (const expectedRevision of [-1, 0.1, "0", Number.MAX_SAFE_INTEGER]) {
    expect(() => validateGraphSave({ expectedRevision, ...graph }, parent)).toThrow();
  }
  expect(() => validateGraphSave({ expectedRevision: 0, ...graph, universeId: "other" }, parent)).toThrow();
  const bigGraph = { stars: Array.from({ length: limits.stars }, (_, index) => ({ ...star(`s-${index}`), description: "🌟".repeat(1000) })), connections: [] };
  expect(() => validateGraphSave({ expectedRevision: 0, ...bigGraph }, parent)).toThrow("size limit");
});
