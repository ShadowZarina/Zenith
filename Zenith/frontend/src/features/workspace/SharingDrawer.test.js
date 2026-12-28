import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  SharingDrawer,
  getDrawerResetState,
  summarizeActiveSessions,
} from "./SharingDrawer.jsx";

describe("summarizeActiveSessions", () => {
  test("filters out revoked sessions and counts only active viewers", () => {
    const grants = [
      { id: "owner-1", role: "owner", revoked: false },
      { id: "viewer-1", role: "viewer" },
      { id: "viewer-2", role: "viewer", revoked: false },
      { id: "viewer-revoked", role: "viewer", revoked: true },
      { id: "owner-revoked", role: "owner", revoked: true },
    ];

    const summary = summarizeActiveSessions(grants);

    expect(summary.activeSessions.map((g) => g.id)).toEqual([
      "owner-1",
      "viewer-1",
      "viewer-2",
    ]);
    expect(summary.activeCount).toBe(3);
    expect(summary.viewerCount).toBe(2);
  });

  test("ignores null and undefined entries in grants array", () => {
    const summary = summarizeActiveSessions([null, undefined, { id: "1", role: "viewer" }]);

    expect(summary).toEqual({
      activeSessions: [{ id: "1", role: "viewer" }],
      activeCount: 1,
      viewerCount: 1,
    });
  });

  test("handles empty and non-array inputs safely", () => {
    expect(summarizeActiveSessions([])).toEqual({
      activeSessions: [],
      activeCount: 0,
      viewerCount: 0,
    });
    expect(summarizeActiveSessions(null)).toEqual({
      activeSessions: [],
      activeCount: 0,
      viewerCount: 0,
    });
    expect(summarizeActiveSessions(undefined)).toEqual({
      activeSessions: [],
      activeCount: 0,
      viewerCount: 0,
    });
  });
});

describe("getDrawerResetState", () => {
  test("clears rotatedKey and all transient drawer state", () => {
    const state = getDrawerResetState();

    expect(state.rotatedKey).toBe("");
    expect(state.revealedIds).toBeInstanceOf(Set);
    expect(state.revealedIds.size).toBe(0);
    expect(state.copiedId).toBeNull();
    expect(state.confirmRevoke).toBe(false);
    expect(state.deleteConfirmName).toBe("");
    expect(state.actionError).toBe("");
  });

  test("returns a fresh Set instance on each call", () => {
    const first = getDrawerResetState();
    const second = getDrawerResetState();

    first.revealedIds.add("grant-1");
    expect(second.revealedIds.size).toBe(0);
  });
});

describe("SharingDrawer headless render safety", () => {
  test("renders open={false} via renderToStaticMarkup without throwing", () => {
    let html = "";
    expect(() => {
      html = renderToStaticMarkup(createElement(SharingDrawer, { open: false }));
    }).not.toThrow();
    expect(typeof html).toBe("string");
  });

  test("renders open={true} via renderToStaticMarkup without throwing", () => {
    const grants = [
      { id: "owner-1", role: "owner", label: "Owner session", createdAt: "2026-01-01", lastUsed: "2026-01-02" },
      { id: "viewer-1", role: "viewer", label: "Viewer session", revoked: false, createdAt: "2026-01-01", lastUsed: "2026-01-03" },
      { id: "viewer-2", role: "viewer", label: "Revoked viewer", revoked: true, createdAt: "2026-01-01", lastUsed: "2026-01-01" },
    ];

    let html = "";
    expect(() => {
      html = renderToStaticMarkup(
        createElement(SharingDrawer, {
          open: true,
          universe: { name: "Test Universe", roomCode: "ABCDEF123456" },
          grants,
          mode: "sandbox",
          canManageAccess: true,
        }),
      );
    }).not.toThrow();
    expect(typeof html).toBe("string");
  });
});
