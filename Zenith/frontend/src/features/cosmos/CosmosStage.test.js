import { describe, expect, test } from "bun:test";
import { selectDraggedCosmosNode } from "./CosmosStage.jsx";

describe("selectDraggedCosmosNode", () => {
  test("selects the dragged card without opening the mobile sheet", () => {
    const calls = [];
    selectDraggedCosmosNode(
      { id: "gal-1" },
      (id, options) => calls.push(["select", id, options]),
      () => calls.push(["close"]),
    );

    expect(calls).toEqual([["select", "gal-1", { openMobileSheet: false }]]);
  });

  test("only closes the context menu when node or node.id is missing", () => {
    const calls = [];
    const onSelect = (id, options) => calls.push(["select", id, options]);
    const onClose = () => calls.push(["close"]);

    selectDraggedCosmosNode(null, onSelect, onClose);
    selectDraggedCosmosNode({}, onSelect, onClose);

    expect(calls).toEqual([["close"], ["close"]]);
  });
});
