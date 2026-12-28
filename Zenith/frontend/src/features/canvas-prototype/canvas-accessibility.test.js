import { describe, expect, test } from "bun:test";
import { getCanvasAriaLabels, handleStarKeyboardActivation } from "./canvas-accessibility.js";

function keyboardEvent(key, starId = null, repeat = false) {
  return {
    key, repeat, defaultPrevented: false, stopped: false,
    target: { getAttribute: (name) => name === "data-zenith-star-id" ? starId : null },
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { this.stopped = true; },
  };
}

describe("keyboard star activation", () => {
  test("Enter and Space activate the marked star wrapper exactly once", () => {
    for (const key of ["Enter", " "]) {
      const event = keyboardEvent(key, "star-a");
      const selected = [];
      expect(handleStarKeyboardActivation(event, (id) => selected.push(id))).toBe(true);
      expect(selected).toEqual(["star-a"]);
      expect(event.defaultPrevented).toBe(true);
      expect(event.stopped).toBe(true);
    }
  });

  test("held activation keys do not activate a star again", () => {
    const event = keyboardEvent("Enter", "star-a", true);
    const selected = [];
    expect(handleStarKeyboardActivation(event, (id) => selected.push(id))).toBe(true);
    expect(selected).toEqual([]);
    expect(event.defaultPrevented).toBe(true);
    expect(event.stopped).toBe(true);
  });

  test("leaves nested controls and other keyboard commands alone", () => {
    for (const event of [keyboardEvent("Enter"), keyboardEvent(" "), keyboardEvent("ArrowRight", "star-a"), keyboardEvent("Escape", "star-a")]) {
      const selected = [];
      expect(handleStarKeyboardActivation(event, (id) => selected.push(id))).toBe(false);
      expect(selected).toEqual([]);
      expect(event.defaultPrevented).toBe(false);
      expect(event.stopped).toBe(false);
    }
  });
});

describe("role-aware canvas instructions", () => {
  test("viewer instructions describe selection without mutation shortcuts", () => {
    const labels = getCanvasAriaLabels(false);
    for (const key of ["node.a11yDescription.default", "node.a11yDescription.keyboardDisabled", "edge.a11yDescription.default"]) {
      expect(labels[key]).toMatch(/inspect/i);
      expect(labels[key]).not.toMatch(/delete|backspace|arrow keys/i);
    }
  });

  test("editable instructions describe moving stars and deleting links only", () => {
    const labels = getCanvasAriaLabels(true);
    for (const key of ["node.a11yDescription.default", "node.a11yDescription.keyboardDisabled"]) {
      expect(labels[key]).toMatch(/arrow keys/i);
      expect(labels[key]).not.toMatch(/delete|backspace/i);
    }
    expect(labels["edge.a11yDescription.default"]).toMatch(/Delete or Backspace/);
  });
});
