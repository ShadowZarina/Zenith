import { expect, test } from "bun:test";
import { ApiError } from "../contracts/errors.js";
import { limits, MAX_JSON_BYTES, starColors } from "../contracts/model.js";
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
  graph.stars[0].color = "sage";
  graph.stars[0].description = "Longer detail";
  graph.stars[0].tags = [" organization "];
  graph.connections[0].label = " partnership ";
  const validated = validateGraphSnapshot(graph, parent);
  expect(validated.stars[0].color).toBe("sage");
  expect("color" in validated.stars[1]).toBe(false);
  expect(validated.stars[0].tags).toEqual(["organization"]);
  expect(validated.stars[0].description).toBe("Longer detail");
  expect(validated.connections[0].label).toBe("partnership");
  expect(graph.connections[0].label).toBe(" partnership ");
});

test("star.color accepts all valid palette enums, allows omission, and rejects invalid values with stars[i].color", () => {
  const coloredStars = starColors.map((color, index) => ({ ...star(`s-${index}`), color }));
  const legacyStar = star("s-legacy");
  const saved = validateGraphSave({
    expectedRevision: 1,
    stars: [...coloredStars, legacyStar],
    connections: [],
  }, parent);
  expect(saved.stars.slice(0, starColors.length).map((s) => s.color)).toEqual([...starColors]);
  expect("color" in saved.stars[starColors.length]).toBe(false);

  for (const badColor of ["", "violet", "IRIS", " iris ", null, 123, {}, ["iris"]]) {
    let caught = null;
    try {
      validateGraphSave({
        expectedRevision: 0,
        stars: [star("a"), { ...star("b"), color: badColor }],
        connections: [],
      }, parent);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ApiError);
    expect(caught).toMatchObject({
      status: 400,
      code: "INVALID_GRAPH",
      details: { field: "stars[1].color" },
    });
  }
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
  const expectedBytes = new TextEncoder().encode(JSON.stringify({ expectedRevision: 0, ...bigGraph })).byteLength;
  let overflow = null;
  try {
    validateGraphSave({ expectedRevision: 0, ...bigGraph }, parent);
  } catch (error) {
    overflow = error;
  }
  expect(overflow).toBeInstanceOf(ApiError);
  expect(overflow).toMatchObject({
    status: 413,
    code: "PAYLOAD_TOO_LARGE",
    message: "The request exceeds the size limit.",
    details: { field: "graph", limit: MAX_JSON_BYTES, bytes: expectedBytes },
  });
});

test("trimmed lengths, empty star metadata omission, and unpaired surrogates match contract", () => {
  const paddedName = `  ${"a".repeat(limits.name)}  `;
  const paddedTag = `  ${"t".repeat(limits.tagLength)}  `;
  const paddedLabel = `  ${"l".repeat(limits.label)}  `;
  const validated = validateGraphSnapshot({
    stars: [
      { ...star("a"), name: paddedName, description: "", tags: [] },
      { ...star("b"), tags: [paddedTag], description: "   " },
    ],
    connections: [{ ...edge("ab", "a", "b"), label: paddedLabel }],
  }, parent);

  expect(validated.stars[0].name).toHaveLength(limits.name);
  expect("description" in validated.stars[0]).toBe(false);
  expect("tags" in validated.stars[0]).toBe(false);
  expect(validated.stars[1].tags).toEqual(["t".repeat(limits.tagLength)]);
  expect(validated.stars[1].description).toBe("   ");
  expect(validated.connections[0].label).toHaveLength(limits.label);
  expect(validated.connections[0].tags).toEqual([]);

  const invalidCases = [
    ["stars[0].name", { stars: [{ ...star("a"), name: "a".repeat(limits.name + 1) }], connections: [] }],
    ["stars[0].description", { stars: [{ ...star("a"), description: ` ${"d".repeat(limits.description)}` }], connections: [] }],
    ["stars[0].tags[0]", { stars: [{ ...star("a"), tags: ["t".repeat(limits.tagLength + 1)] }], connections: [] }],
    ["connections[0].label", { stars: [star("a"), star("b")], connections: [{ ...edge("ab", "a", "b"), label: "l".repeat(limits.label + 1) }] }],
    ["stars[0].name", { stars: [{ ...star("a"), name: "bad\ud800" }], connections: [] }],
    ["stars[0].description", { stars: [{ ...star("a"), description: "bad\udc00" }], connections: [] }],
    ["stars[0].tags[0]", { stars: [{ ...star("a"), tags: ["bad\ud800"] }], connections: [] }],
    ["connections[0].label", { stars: [star("a"), star("b")], connections: [{ ...edge("ab", "a", "b"), label: "bad\ud800" }] }],
    ["connections[0].tags[0]", { stars: [star("a"), star("b")], connections: [{ ...edge("ab", "a", "b"), tags: ["bad\udc00"] }] }],
  ];
  for (const [field, input] of invalidCases) {
    let caught = null;
    try {
      validateGraphSnapshot(input, parent);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ApiError);
    expect(caught).toMatchObject({ status: 400, code: "INVALID_GRAPH", details: { field } });
  }
});
