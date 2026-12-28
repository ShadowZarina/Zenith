import { describe, expect, test } from "bun:test";
import { demoHierarchy } from "./demo-fixtures.js";
import { formatNavigationHash, parseNavigationHash } from "./hash-sync.js";
import { entryNavigation, navigate } from "./navigation.js";

const go = (navigation, type, id) => navigate(demoHierarchy, navigation, { type, id });

describe("hash-sync", () => {
  test("round-trips all four navigation screens", () => {
    const entry = entryNavigation();
    const universe = go(entry, "enter");
    const galaxy = go(universe, "open-galaxy", "school");
    const system = go(galaxy, "open-system", "school-general");

    expect(formatNavigationHash(entry)).toBe("");
    expect(parseNavigationHash("", demoHierarchy)).toEqual(entry);
    expect(parseNavigationHash("#/", demoHierarchy)).toEqual(entry);

    expect(formatNavigationHash(universe)).toBe("#/u/demo-universe");
    expect(parseNavigationHash("#/u/demo-universe", demoHierarchy)).toEqual(universe);

    expect(formatNavigationHash(galaxy)).toBe("#/u/demo-universe/g/school");
    expect(parseNavigationHash("#/u/demo-universe/g/school", demoHierarchy)).toEqual(galaxy);

    expect(formatNavigationHash(system)).toBe("#/u/demo-universe/g/school/s/school-general");
    expect(parseNavigationHash("#/u/demo-universe/g/school/s/school-general", demoHierarchy)).toEqual(system);
  });

  test("falls back safely on malformed URI encoding and invalid or cross-parent IDs", () => {
    const entry = entryNavigation();
    const universe = go(entry, "enter");
    const school = go(universe, "open-galaxy", "school");

    expect(parseNavigationHash("#/u/%E0%A4%A", demoHierarchy)).toEqual(entry);
    expect(parseNavigationHash("#/u/demo-universe/g/%E0%A4%A", demoHierarchy)).toEqual(universe);
    expect(parseNavigationHash("#/u/demo-universe/g/school/s/%E0%A4%A", demoHierarchy)).toEqual(school);
    expect(parseNavigationHash("#/unknown/path", demoHierarchy)).toEqual(entry);
    expect(parseNavigationHash("#/u/other-universe/g/school", demoHierarchy)).toEqual(entry);
    expect(parseNavigationHash("#/u/demo-universe/g/missing", demoHierarchy)).toEqual(universe);
    expect(parseNavigationHash("#/u/demo-universe/g/school/s/personal-general", demoHierarchy)).toEqual(school);
    expect(parseNavigationHash("#/u/demo-universe/g/school/s/missing", demoHierarchy)).toEqual(school);
  });
});
