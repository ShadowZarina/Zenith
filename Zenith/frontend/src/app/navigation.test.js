import { describe, expect, test } from "bun:test";
import { demoHierarchy } from "./demo-fixtures.js";
import { entryNavigation, getNavigationContext, navigate } from "./navigation.js";

const go = (navigation, type, id) => navigate(demoHierarchy, navigation, { type, id });
const universe = go(entryNavigation(), "enter");

describe("fixture hierarchy navigation", () => {
  test("enters the universe and opens only systems belonging to the selected galaxy", () => {
    expect(universe).toMatchObject({ screen: "universe", universeId: "demo-universe", galaxyId: null, systemId: null });
    expect(getNavigationContext(demoHierarchy, universe).galaxies.map((galaxy) => galaxy.id)).toEqual(["school", "personal"]);
    expect(getNavigationContext(demoHierarchy, universe).systems).toEqual([]);
    for (const galaxy of demoHierarchy.galaxies) {
      const destination = go(universe, "open-galaxy", galaxy.id);
      const { systems } = getNavigationContext(demoHierarchy, destination);
      expect(destination.screen).toBe("galaxy");
      expect(systems.length).toBeGreaterThan(1);
      expect(systems.every((system) => system.galaxyId === galaxy.id)).toBe(true);
      expect(systems.some((system) => system.name === "General")).toBe(true);
      for (const system of systems) {
        const selected = go(destination, "open-system", system.id);
        expect(selected).toMatchObject({ screen: "system", galaxyId: galaxy.id, systemId: system.id });
        expect(getNavigationContext(demoHierarchy, selected).system).toBe(system);
        expect(go(selected, "back")).toEqual(destination);
      }
      expect(go(destination, "back")).toEqual(universe);
    }
    expect(go(universe, "back")).toEqual(entryNavigation());
  });

  test("invalid or cross-parent destinations fall back to a valid ancestor", () => {
    const school = go(universe, "open-galaxy", "school");
    const selected = go(school, "open-system", "school-general");
    expect(go(selected, "open-system", "personal-general")).toEqual(school);
    expect(go(selected, "open-system", "missing")).toEqual(school);
    expect(go(school, "open-galaxy", "missing")).toEqual(universe);
    expect(go(universe, "open-system", "school-general")).toEqual(universe);
    expect(go(entryNavigation(), "open-galaxy", "school")).toEqual(entryNavigation());
    expect(go({ ...selected, universeId: "missing" }, "back")).toEqual(entryNavigation());
  });
});
