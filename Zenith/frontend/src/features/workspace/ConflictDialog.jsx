import { useMemo } from "react";
import { Button, Dialog, DialogPopup } from "../../components/ui/index.js";

export function summarizeDiff(localGraph, serverGraph) {
  if (!serverGraph) {
    return { localChanges: [], serverChanges: [] };
  }
  const localStars = localGraph?.stars ?? [];
  const serverStars = serverGraph?.stars ?? [];
  const localById = new Map(localStars.map((star) => [star.id, star]));
  const serverById = new Map(serverStars.map((star) => [star.id, star]));

  const localChanges = [];
  const serverChanges = [];

  for (const star of localStars) {
    const match = serverById.get(star.id);
    if (!match) {
      localChanges.push(`Added: ${star.name}`);
      continue;
    }
    if (match.name !== star.name) {
      localChanges.push(`Renamed: ${star.name}`);
    } else if ((match.description ?? "") !== (star.description ?? "")) {
      localChanges.push(`Edited description: ${star.name}`);
    } else if (
      Math.round(match.position?.x ?? 0) !== Math.round(star.position?.x ?? 0)
      || Math.round(match.position?.y ?? 0) !== Math.round(star.position?.y ?? 0)
    ) {
      localChanges.push(`Moved: ${star.name}`);
    }
  }

  for (const star of serverStars) {
    const match = localById.get(star.id);
    if (!match) {
      serverChanges.push(`Added: ${star.name}`);
      continue;
    }
    if (match.name !== star.name) {
      serverChanges.push(`Renamed: ${star.name}`);
    } else if ((match.description ?? "") !== (star.description ?? "")) {
      serverChanges.push(`Edited description: ${star.name}`);
    } else if (
      Math.round(match.position?.x ?? 0) !== Math.round(star.position?.x ?? 0)
      || Math.round(match.position?.y ?? 0) !== Math.round(star.position?.y ?? 0)
    ) {
      serverChanges.push(`Moved: ${star.name}`);
    }
  }

  return { localChanges, serverChanges };
}

export function canOverwriteConflict({
  canEdit = false,
  serverFetchFailed = false,
  serverGraph = null,
} = {}) {
  return Boolean(canEdit && !serverFetchFailed && serverGraph);
}

export function ConflictDialog({
  open = false,
  onOpenChange,
  systemName = "Star system",
  baseRevision = 0,
  currentRevision = 1,
  localGraph = { stars: [], connections: [] },
  serverGraph = { stars: [], connections: [] },
  serverFetchFailed = false,
  canEdit = false,
  busy = false,
  onReloadServer,
  onOverwriteServer,
  onKeepOffline,
  portalContainer,
}) {
  const serverUnavailable = Boolean(serverFetchFailed || !serverGraph);
  const overwriteAllowed = canOverwriteConflict({
    canEdit,
    serverFetchFailed,
    serverGraph,
  });

  const { localChanges, serverChanges } = useMemo(
    () => (serverUnavailable
      ? { localChanges: [], serverChanges: [] }
      : summarizeDiff(localGraph, serverGraph)),
    [localGraph, serverGraph, serverUnavailable],
  );

  function handleKeepOffline() {
    onKeepOffline?.();
    onOpenChange?.(false);
  }

  function handleOverwriteClick() {
    if (!overwriteAllowed || busy) return;
    onOverwriteServer?.();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup
        wide
        title="Revision conflict (409)"
        description={`${systemName} changed on the server (rev ${currentRevision}) while you held unsaved edits based on rev ${baseRevision}.`}
        container={portalContainer}
        footer={(
          <>
            <Button size="sm" variant="ghost" onClick={handleKeepOffline} disabled={busy}>
              Keep draft offline
            </Button>
            <Button size="sm" onClick={onReloadServer} disabled={busy}>
              Reload server snapshot
            </Button>
            {canEdit ? (
              <Button
                size="sm"
                variant="primary"
                onClick={handleOverwriteClick}
                disabled={busy || !overwriteAllowed}
              >
                {busy ? "Saving…" : `Save draft over rev ${currentRevision}`}
              </Button>
            ) : null}
          </>
        )}
      >
        <div className="diff-grid">
          <div className="diff-col is-local">
            <h3>Your local draft</h3>
            <div className="mono" style={{ fontSize: 11.5, color: "var(--accent-amber)" }}>
              base rev {baseRevision}
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
              <span style={{ color: "var(--ink-muted)" }}>Stars</span>
              <span className="mono">{localGraph?.stars?.length ?? 0}</span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
              <span style={{ color: "var(--ink-muted)" }}>Connections</span>
              <span className="mono">{localGraph?.connections?.length ?? 0}</span>
            </div>
            <div className="pop-sep" style={{ margin: "2px 0" }} />
            {serverUnavailable ? (
              <p className="inline-hint" style={{ marginTop: 0 }}>
                Comparison unavailable until the latest server snapshot is loaded.
              </p>
            ) : localChanges.length === 0 ? (
              <p className="inline-hint" style={{ marginTop: 0 }}>
                No structural star differences detected (tags or links may differ).
              </p>
            ) : (
              <ul style={{ margin: 0, paddingLeft: 16, display: "flex", flexDirection: "column", gap: 4 }}>
                {localChanges.slice(0, 6).map((line) => (
                  <li key={line}>{line}</li>
                ))}
                {localChanges.length > 6 ? (
                  <li style={{ color: "var(--ink-caption)" }}>+{localChanges.length - 6} more changes</li>
                ) : null}
              </ul>
            )}
          </div>

          <div className="diff-col is-server">
            <h3>Latest server snapshot</h3>
            <div className="mono" style={{ fontSize: 11.5, color: "var(--accent-sky)" }}>
              rev {currentRevision}
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
              <span style={{ color: "var(--ink-muted)" }}>Stars</span>
              <span className="mono">{serverUnavailable ? "—" : (serverGraph?.stars?.length ?? 0)}</span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
              <span style={{ color: "var(--ink-muted)" }}>Connections</span>
              <span className="mono">{serverUnavailable ? "—" : (serverGraph?.connections?.length ?? 0)}</span>
            </div>
            <div className="pop-sep" style={{ margin: "2px 0" }} />
            {serverUnavailable ? (
              <p className="inline-hint" role="alert" style={{ marginTop: 0, color: "var(--accent-rose)" }}>
                Could not load the latest server snapshot. Overwriting is disabled so unknown server changes are not lost — retry loading the snapshot or keep your draft offline.
              </p>
            ) : serverChanges.length === 0 ? (
              <p className="inline-hint" style={{ marginTop: 0 }}>
                No structural star differences detected (tags or links may differ).
              </p>
            ) : (
              <ul style={{ margin: 0, paddingLeft: 16, display: "flex", flexDirection: "column", gap: 4 }}>
                {serverChanges.slice(0, 6).map((line) => (
                  <li key={line}>{line}</li>
                ))}
                {serverChanges.length > 6 ? (
                  <li style={{ color: "var(--ink-caption)" }}>+{serverChanges.length - 6} more changes</li>
                ) : null}
              </ul>
            )}
          </div>
        </div>
      </DialogPopup>
    </Dialog>
  );
}
