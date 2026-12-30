import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  SharingDrawer,
  PUBLIC_ACCESS_WARNING,
  getDrawerResetState,
  getSharingPanelModel,
  isLiveSharingMode,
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
    expect(state.confirmation).toBeNull();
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

describe("isLiveSharingMode", () => {
  test("returns true only for live owner and viewer modes", () => {
    expect(isLiveSharingMode("owner")).toBe(true);
    expect(isLiveSharingMode("viewer")).toBe(true);
    expect(isLiveSharingMode("sandbox")).toBe(false);
    expect(isLiveSharingMode(undefined)).toBe(false);
  });
});

describe("getSharingPanelModel", () => {
  const sampleGrants = [
    { id: "owner-1", role: "owner", label: "Owner session", key: "sample-owner-key", revoked: false },
    { id: "viewer-1", role: "viewer", label: "Viewer session", key: "sample-viewer-key", revoked: false },
  ];

  test("omits mock grant preview and counts in live owner mode while showing honest live copy", () => {
    const model = getSharingPanelModel({
      mode: "owner",
      grants: sampleGrants,
      canManageAccess: true,
      hasUnsavedChanges: false,
    });

    expect(model.isLiveMode).toBe(true);
    expect(model.showMockGrantPreview).toBe(false);
    expect(model.sessionSummary).toEqual({
      activeSessions: [],
      activeCount: 0,
      viewerCount: 0,
    });
    expect(model.liveNotice).toContain("Stored keys and active sessions aren't listed after creation.");
    expect(model.liveNotice).toContain("rotate or revoke the viewer key");
    expect(model.liveNotice).toContain("Editor (owner)");
    expect(model.liveNotice).not.toContain("Mock preview");
    expect(model.liveNotice).not.toContain("0 / 64");
    expect(model.description).not.toContain("active 7-day browser sessions");
    expect(model.viewerAccess).toBe("key");
    expect(model.viewerAccessLabel).toBe("Key required");
    expect(model.publicInviteUrl).toBe("");
    expect(model.deleteUnsavedWarning).toBe("");
  });

  test("omits mock grant preview and counts in live viewer mode with read-only copy", () => {
    const model = getSharingPanelModel({
      mode: "viewer",
      grants: sampleGrants,
      canManageAccess: false,
    });

    expect(model.isLiveMode).toBe(true);
    expect(model.showMockGrantPreview).toBe(false);
    expect(model.sessionSummary).toEqual({
      activeSessions: [],
      activeCount: 0,
      viewerCount: 0,
    });
    expect(model.liveNotice).toContain("Stored keys and active sessions aren't listed after creation.");
    expect(model.liveNotice).toContain("Only the Editor (owner) can change viewer access.");
    expect(model.liveNotice).not.toContain("Mock preview");
    expect(model.description).toBe("Read-only universe access summary.");
  });

  test("reports viewerAccess labels and public invite URL for key, public, and off modes", () => {
    const keyed = getSharingPanelModel({
      mode: "owner",
      canManageAccess: true,
      viewerAccess: "key",
      roomCode: "K4M9PT",
    });
    expect(keyed.viewerAccess).toBe("key");
    expect(keyed.viewerAccessLabel).toBe("Key required");
    expect(keyed.publicInviteUrl).toBe("");

    const pub = getSharingPanelModel({
      mode: "owner",
      canManageAccess: true,
      viewerAccess: "public",
      roomCode: "K4M9PT",
    });
    expect(pub.viewerAccess).toBe("public");
    expect(pub.viewerAccessLabel).toBe("Public read-only");
    expect(pub.publicInviteUrl).toContain("K4M9PT");

    const off = getSharingPanelModel({
      mode: "owner",
      canManageAccess: true,
      viewerAccess: "off",
      roomCode: "K4M9PT",
    });
    expect(off.viewerAccess).toBe("off");
    expect(off.viewerAccessLabel).toBe("Off (revoked)");
    expect(off.publicInviteUrl).toBe("");
  });

  test("withholds links while the server's viewer mode is unknown", () => {
    const model = getSharingPanelModel({ mode: "owner", viewerAccess: "unknown", roomCode: "K4M9PT" });
    expect(model.viewerAccessLabel).toBe("Access unconfirmed");
    expect(model.publicInviteUrl).toBe("");
  });

  test("public confirmation explains who gains access and which sessions end", () => {
    expect(PUBLIC_ACCESS_WARNING).toContain("Anyone with the room code");
    expect(PUBLIC_ACCESS_WARNING).toContain("Previously shared codes");
    expect(PUBLIC_ACCESS_WARNING).toContain("All current viewer sessions will end");
  });

  test("keeps mock grant preview and active session counts in sandbox mode", () => {
    const model = getSharingPanelModel({
      mode: "sandbox",
      grants: sampleGrants,
      canManageAccess: true,
    });

    expect(model.isLiveMode).toBe(false);
    expect(model.showMockGrantPreview).toBe(true);
    expect(model.sessionSummary.activeCount).toBe(2);
    expect(model.sessionSummary.viewerCount).toBe(1);
    expect(model.description).toContain("reusable room key rotation");
    expect(model.liveNotice).toBe("");
  });

  test("surfaces an unsaved-edits delete warning only when hasUnsavedChanges is true", () => {
    const clean = getSharingPanelModel({ mode: "owner", canManageAccess: true, hasUnsavedChanges: false });
    const dirty = getSharingPanelModel({ mode: "owner", canManageAccess: true, hasUnsavedChanges: true });

    expect(clean.deleteUnsavedWarning).toBe("");
    expect(dirty.deleteUnsavedWarning).toContain("Unsaved local edits");
    expect(dirty.deleteUnsavedWarning).toContain("will be lost when this universe is deleted");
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
          universe: { name: "Test Universe", roomCode: "K4M9PT", viewerAccess: "key" },
          grants,
          mode: "sandbox",
          canManageAccess: true,
        }),
      );
    }).not.toThrow();
    expect(typeof html).toBe("string");
  });

  test("renders live owner and viewer modes via renderToStaticMarkup without throwing", () => {
    const fakeGrants = [
      { id: "fake-1", role: "owner", label: "Fake Owner", key: "sample-owner", revoked: false },
      { id: "fake-2", role: "viewer", label: "Fake Viewer", key: "sample-viewer", revoked: false },
    ];

    for (const [mode, canManageAccess, hasUnsavedChanges] of [
      ["owner", true, false],
      ["owner", true, true],
      ["viewer", false, false],
    ]) {
      let html = "";
      expect(() => {
        html = renderToStaticMarkup(
          createElement(SharingDrawer, {
            open: true,
            universe: { name: "Live Universe", roomCode: "K4M9PT", viewerAccess: "public" },
            grants: fakeGrants,
            mode,
            canManageAccess,
            hasUnsavedChanges,
          }),
        );
      }).not.toThrow();
      // Base UI Drawer portals are not emitted by renderToStaticMarkup; verify live-vs-sandbox copy via getSharingPanelModel above.
      expect(typeof html).toBe("string");
    }
  });
});
