import { describe, expect, test } from "bun:test";
import {
  getDefaultCosmosPosition,
  loadCosmosLayout,
  resetCosmosLayoutScope,
  saveCosmosLayout,
} from "./cosmos-layout.js";

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
  };
}

describe("cosmos local cosmetic layout", () => {
  test("saves and loads finite galaxy and system card positions per universe", () => {
    const storage = createMemoryStorage();
    const saved = saveCosmosLayout("uni-1", {
      galaxies: { "gal-a": { x: 120, y: -40 }, "gal-bad": { x: Number.NaN, y: 0 } },
      systems: { "sys-a": { x: 24, y: 88 } },
    }, storage);

    expect(saved).toBe(true);
    expect(loadCosmosLayout("uni-1", storage)).toEqual({
      galaxies: { "gal-a": { x: 120, y: -40 } },
      systems: { "sys-a": { x: 24, y: 88 } },
    });
    expect(loadCosmosLayout("uni-2", storage)).toEqual({ galaxies: {}, systems: {} });
  });

  test("falls back to empty layout on corrupt JSON", () => {
    const storage = createMemoryStorage();
    storage.setItem("zenith.cosmos-layout.v1:uni-corrupt", "{not-valid-json");
    expect(loadCosmosLayout("uni-corrupt", storage)).toEqual({ galaxies: {}, systems: {} });
  });

  test("resets only targeted level IDs without wiping the other scope", () => {
    const initial = {
      galaxies: { "gal-1": { x: 10, y: 20 } },
      systems: { "sys-1": { x: 30, y: 40 }, "sys-2": { x: 50, y: 60 } },
    };
    expect(resetCosmosLayoutScope(initial, "galaxy", ["sys-1"])).toEqual({
      galaxies: { "gal-1": { x: 10, y: 20 } },
      systems: { "sys-2": { x: 50, y: 60 } },
    });
    expect(resetCosmosLayoutScope(initial, "universe")).toEqual({
      galaxies: {},
      systems: { "sys-1": { x: 30, y: 40 }, "sys-2": { x: 50, y: 60 } },
    });
  });

  test("produces finite distinct default positions", () => {
    const positions = [0, 1, 2].map((index) => getDefaultCosmosPosition(index, 3));
    expect(positions.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
    expect(new Set(positions.map((p) => `${p.x},${p.y}`)).size).toBe(3);
  });
});
