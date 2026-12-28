import { describe, expect, test } from "bun:test";
import { canOverwriteConflict, summarizeDiff } from "./ConflictDialog.jsx";

describe("ConflictDialog helpers", () => {
  test("summarizeDiff reports added, renamed, edited description, and moved stars", () => {
    const localGraph = {
      stars: [
        { id: "s1", name: "Alpha Local", description: "a", position: { x: 0, y: 0 } },
        { id: "s2", name: "Beta", description: "local desc", position: { x: 10, y: 20 } },
        { id: "s3", name: "Gamma", description: "", position: { x: 100, y: 200 } },
        { id: "s-local", name: "Local Only", description: "", position: { x: 0, y: 0 } },
      ],
      connections: [],
    };
    const serverGraph = {
      stars: [
        { id: "s1", name: "Alpha Server", description: "a", position: { x: 0, y: 0 } },
        { id: "s2", name: "Beta", description: "server desc", position: { x: 10, y: 20 } },
        { id: "s3", name: "Gamma", description: "", position: { x: 300, y: 400 } },
        { id: "s-server", name: "Server Only", description: "", position: { x: 0, y: 0 } },
      ],
      connections: [],
    };

    const diff = summarizeDiff(localGraph, serverGraph);
    expect(diff.localChanges).toEqual([
      "Renamed: Alpha Local",
      "Edited description: Beta",
      "Moved: Gamma",
      "Added: Local Only",
    ]);
    expect(diff.serverChanges).toEqual([
      "Renamed: Alpha Server",
      "Edited description: Beta",
      "Moved: Gamma",
      "Added: Server Only",
    ]);
  });

  test("summarizeDiff returns empty diff safely when serverGraph is null", () => {
    const localGraph = {
      stars: [{ id: "s1", name: "Alpha", description: "", position: { x: 0, y: 0 } }],
      connections: [],
    };

    expect(summarizeDiff(localGraph, null)).toEqual({
      localChanges: [],
      serverChanges: [],
    });
  });

  test("canOverwriteConflict blocks overwrite when serverFetchFailed or serverGraph is missing", () => {
    const graph = { stars: [], connections: [] };
    expect(canOverwriteConflict({ canEdit: true, serverFetchFailed: false, serverGraph: graph })).toBe(true);
    expect(canOverwriteConflict({ canEdit: true, serverFetchFailed: true, serverGraph: graph })).toBe(false);
    expect(canOverwriteConflict({ canEdit: true, serverFetchFailed: false, serverGraph: null })).toBe(false);
    expect(canOverwriteConflict({ canEdit: true, serverFetchFailed: true, serverGraph: null })).toBe(false);
  });

  test("canOverwriteConflict blocks overwrite for viewers", () => {
    const graph = { stars: [], connections: [] };
    expect(canOverwriteConflict({ canEdit: false, serverFetchFailed: false, serverGraph: graph })).toBe(false);
    expect(canOverwriteConflict({ canEdit: false, serverFetchFailed: true, serverGraph: null })).toBe(false);
  });
});
