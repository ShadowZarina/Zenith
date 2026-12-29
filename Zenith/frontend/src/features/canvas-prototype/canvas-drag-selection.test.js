import { describe, expect, test } from "bun:test";
import { selectDraggedStarNode } from "./CanvasPrototype.jsx";

describe("selectDraggedStarNode", () => {
  test("closes menu and selects dragged star without opening mobile sheet", () => {
    const calls = [];
    selectDraggedStarNode(
      { id: "star-1" },
      (id, options) => calls.push(["select", id, options]),
      () => calls.push(["close"]),
    );

    expect(calls).toEqual([
      ["close"],
      ["select", "star-1", { openMobileSheet: false }],
    ]);
  });

  test("does not select dragged star while in connect mode", () => {
    const calls = [];
    selectDraggedStarNode(
      { id: "star-2" },
      (id, options) => calls.push(["select", id, options]),
      () => calls.push(["close"]),
      { isConnecting: true },
    );

    expect(calls).toEqual([["close"]]);
  });

  test("only closes menu when node or node.id is missing", () => {
    const calls = [];
    const onSelect = (id, options) => calls.push(["select", id, options]);
    const onClose = () => calls.push(["close"]);

    selectDraggedStarNode(null, onSelect, onClose);
    selectDraggedStarNode({}, onSelect, onClose);

    expect(calls).toEqual([["close"], ["close"]]);
  });
});
