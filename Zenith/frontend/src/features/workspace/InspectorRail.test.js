import { describe, expect, test } from "bun:test";
import { resolveInspectorSelection } from "./InspectorRail.jsx";

const galaxyA = { id: "gal-a", name: "Core" };
const galaxyB = { id: "gal-b", name: "Outer" };
const sysA = { id: "sys-a", name: "General", galaxyId: "gal-a" };
const sysB = { id: "sys-b", name: "Lab", galaxyId: "gal-a" };
const star1 = { id: "star-1", name: "Polaris" };
const edge1 = { id: "edge-1", source: "star-1", target: "star-2" };

describe("resolveInspectorSelection", () => {
  test("shows summary state on universe level with no card selected", () => {
    expect(resolveInspectorSelection({
      canvasLevel: "universe",
      activeGalaxy: null,
      activeSystem: null,
    })).toEqual({
      showSelectedGalaxyCard: false,
      showSelectedSystemCard: false,
      hasSelection: false,
      headerTitle: "Inspector",
    });
  });

  test("shows selected galaxy card on universe level", () => {
    expect(resolveInspectorSelection({
      canvasLevel: "universe",
      activeGalaxy: null,
      activeSystem: null,
      selectedGalaxy: galaxyA,
    })).toEqual({
      showSelectedGalaxyCard: true,
      showSelectedSystemCard: false,
      hasSelection: true,
      headerTitle: "Core",
    });
  });

  test("hides galaxy card when already inside that galaxy", () => {
    expect(resolveInspectorSelection({
      canvasLevel: "galaxy",
      activeGalaxy: galaxyA,
      activeSystem: null,
      selectedGalaxy: galaxyA,
    })).toEqual({
      showSelectedGalaxyCard: false,
      showSelectedSystemCard: false,
      hasSelection: false,
      headerTitle: "Inspector",
    });
  });

  test("shows selected star system card inside a galaxy even if selectedGalaxy matches activeGalaxy", () => {
    expect(resolveInspectorSelection({
      canvasLevel: "galaxy",
      activeGalaxy: galaxyA,
      activeSystem: null,
      selectedGalaxy: galaxyA,
      selectedSystem: sysB,
    })).toEqual({
      showSelectedGalaxyCard: false,
      showSelectedSystemCard: true,
      hasSelection: true,
      headerTitle: "Lab",
    });
  });

  test("hides both galaxy and system cards when already inside that star system", () => {
    expect(resolveInspectorSelection({
      canvasLevel: "system",
      activeGalaxy: galaxyA,
      activeSystem: sysA,
      selectedGalaxy: galaxyA,
      selectedSystem: sysA,
    })).toEqual({
      showSelectedGalaxyCard: false,
      showSelectedSystemCard: false,
      hasSelection: false,
      headerTitle: "Inspector",
    });
  });

  test("still allows inspecting a different galaxy or system if explicitly selected", () => {
    expect(resolveInspectorSelection({
      canvasLevel: "galaxy",
      activeGalaxy: galaxyA,
      selectedGalaxy: galaxyB,
    })).toEqual({
      showSelectedGalaxyCard: true,
      showSelectedSystemCard: false,
      hasSelection: true,
      headerTitle: "Outer",
    });
    expect(resolveInspectorSelection({
      canvasLevel: "system",
      activeGalaxy: galaxyA,
      activeSystem: sysA,
      selectedSystem: sysB,
    })).toEqual({
      showSelectedGalaxyCard: false,
      showSelectedSystemCard: true,
      hasSelection: true,
      headerTitle: "Lab",
    });
  });

  test("prioritizes star and connection selections over card selections", () => {
    expect(resolveInspectorSelection({
      canvasLevel: "system",
      activeGalaxy: galaxyA,
      activeSystem: sysA,
      selectedGalaxy: galaxyB,
      selectedSystem: sysB,
      selectedStar: star1,
    })).toEqual({
      showSelectedGalaxyCard: false,
      showSelectedSystemCard: false,
      hasSelection: true,
      headerTitle: "Polaris",
    });
    expect(resolveInspectorSelection({
      canvasLevel: "system",
      activeGalaxy: galaxyA,
      activeSystem: sysA,
      selectedGalaxy: galaxyB,
      selectedSystem: sysB,
      selectedConnection: edge1,
    })).toEqual({
      showSelectedGalaxyCard: false,
      showSelectedSystemCard: false,
      hasSelection: true,
      headerTitle: "Connection",
    });
  });
});
