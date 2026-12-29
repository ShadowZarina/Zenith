import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LiveSyncPill, getLiveSyncPillModel } from "./LiveSyncPill.jsx";

describe("getLiveSyncPillModel", () => {
  test("returns null in sandbox mode regardless of connection or failure flags", () => {
    expect(getLiveSyncPillModel({
      mode: "sandbox",
      liveStatus: "reconnecting",
      refreshFailed: true,
      hierarchyRefreshFailed: true,
    })).toBeNull();
    expect(getLiveSyncPillModel({
      mode: "sandbox",
      liveStatus: "disconnected",
    })).toBeNull();
  });

  test("returns null on initial idle/connecting boot, healthy connected state, and revoked teardown", () => {
    for (const mode of ["owner", "viewer"]) {
      for (const liveStatus of ["idle", "connecting", "connected", "revoked"]) {
        expect(getLiveSyncPillModel({
          mode,
          liveStatus,
          refreshFailed: false,
          hierarchyRefreshFailed: false,
        })).toBeNull();
      }
    }
  });

  test("maps reconnecting, disconnected, graph refresh failure, and hierarchy refresh failure states", () => {
    expect(getLiveSyncPillModel({
      mode: "viewer",
      liveStatus: "reconnecting",
    })).toEqual({
      kind: "reconnecting",
      message: "Reconnecting to live updates…",
      actionLabel: "Retry now",
      actionKind: "reconnect",
      busy: false,
    });

    expect(getLiveSyncPillModel({
      mode: "owner",
      liveStatus: "disconnected",
    })).toEqual({
      kind: "disconnected",
      message: "Live updates paused",
      actionLabel: "Reconnect",
      actionKind: "reconnect",
      busy: false,
    });

    expect(getLiveSyncPillModel({
      mode: "viewer",
      liveStatus: "connected",
      refreshFailed: true,
    })).toEqual({
      kind: "refresh-failed",
      message: "Graph may be out of date",
      actionLabel: "Refresh graph",
      actionKind: "refresh-graph",
      busy: false,
    });

    expect(getLiveSyncPillModel({
      mode: "viewer",
      liveStatus: "connected",
      hierarchyRefreshFailed: true,
    })).toEqual({
      kind: "hierarchy-refresh-failed",
      message: "Universe list may be out of date",
      actionLabel: "Refresh list",
      actionKind: "refresh-hierarchy",
      busy: false,
    });
  });

  test("returns busy labels when retrying or refreshing and suppresses sandbox/revoked even if busy", () => {
    expect(getLiveSyncPillModel({
      mode: "viewer",
      liveStatus: "reconnecting",
      busy: true,
    })?.actionLabel).toBe("Retrying…");

    expect(getLiveSyncPillModel({
      mode: "owner",
      liveStatus: "disconnected",
      busy: true,
    })).toMatchObject({
      message: "Reconnecting to live updates…",
      actionLabel: "Reconnecting…",
      busy: true,
    });

    expect(getLiveSyncPillModel({
      mode: "viewer",
      liveStatus: "connected",
      refreshFailed: true,
      busy: true,
    })).toMatchObject({
      message: "Refreshing graph…",
      actionLabel: "Refreshing…",
      busy: true,
    });

    expect(getLiveSyncPillModel({
      mode: "viewer",
      liveStatus: "connected",
      hierarchyRefreshFailed: true,
      busy: true,
    })).toMatchObject({
      message: "Refreshing universe list…",
      actionLabel: "Refreshing…",
      busy: true,
    });

    expect(getLiveSyncPillModel({
      mode: "sandbox",
      liveStatus: "disconnected",
      busy: true,
    })).toBeNull();

    expect(getLiveSyncPillModel({
      mode: "viewer",
      liveStatus: "revoked",
      busy: true,
    })).toBeNull();
  });

  test("prioritizes transport recovery before stale graph or stale hierarchy notices", () => {
    expect(getLiveSyncPillModel({
      mode: "viewer",
      liveStatus: "reconnecting",
      refreshFailed: true,
      hierarchyRefreshFailed: true,
    })?.actionKind).toBe("reconnect");

    expect(getLiveSyncPillModel({
      mode: "owner",
      liveStatus: "connected",
      refreshFailed: true,
      hierarchyRefreshFailed: true,
    })?.actionKind).toBe("refresh-graph");
  });
});

describe("LiveSyncPill headless render", () => {
  test("renders nothing when healthy or in sandbox mode", () => {
    expect(renderToStaticMarkup(createElement(LiveSyncPill, {
      mode: "sandbox",
      liveStatus: "reconnecting",
    }))).toBe("");

    expect(renderToStaticMarkup(createElement(LiveSyncPill, {
      mode: "viewer",
      liveStatus: "connecting",
    }))).toBe("");

    expect(renderToStaticMarkup(createElement(LiveSyncPill, {
      mode: "owner",
      liveStatus: "connected",
    }))).toBe("");
  });

  test("renders polite status pill markup and action label for each recovery state", () => {
    const reconnectingHtml = renderToStaticMarkup(createElement(LiveSyncPill, {
      mode: "viewer",
      liveStatus: "reconnecting",
    }));
    expect(reconnectingHtml).toContain('role="status"');
    expect(reconnectingHtml).toContain('aria-live="polite"');
    expect(reconnectingHtml).toContain('aria-atomic="true"');
    expect(reconnectingHtml).toContain("live-sync-pill__message");
    expect(reconnectingHtml).toContain("live-sync-pill__action");
    expect(reconnectingHtml).not.toContain("style=");
    expect(reconnectingHtml).toContain("Reconnecting to live updates…");
    expect(reconnectingHtml).toContain("Retry now");

    const disconnectedHtml = renderToStaticMarkup(createElement(LiveSyncPill, {
      mode: "owner",
      liveStatus: "disconnected",
    }));
    expect(disconnectedHtml).toContain("Live updates paused");
    expect(disconnectedHtml).toContain("Reconnect");

    const graphFailedHtml = renderToStaticMarkup(createElement(LiveSyncPill, {
      mode: "viewer",
      liveStatus: "connected",
      refreshFailed: true,
    }));
    expect(graphFailedHtml).toContain("Graph may be out of date");
    expect(graphFailedHtml).toContain("Refresh graph");

    const hierarchyFailedHtml = renderToStaticMarkup(createElement(LiveSyncPill, {
      mode: "viewer",
      liveStatus: "connected",
      hierarchyRefreshFailed: true,
    }));
    expect(hierarchyFailedHtml).toContain("Universe list may be out of date");
    expect(hierarchyFailedHtml).toContain("Refresh list");

    const busyGraphHtml = renderToStaticMarkup(createElement(LiveSyncPill, {
      mode: "viewer",
      liveStatus: "connected",
      refreshFailed: true,
      isBusy: true,
    }));
    expect(busyGraphHtml).toContain('aria-busy="true"');
    expect(busyGraphHtml).toContain("disabled");
    expect(busyGraphHtml).toContain("live-sync-spinner");
    expect(busyGraphHtml).toContain("Refreshing graph…");
    expect(reconnectingHtml).toContain("live-sync-spinner");
  });
});
