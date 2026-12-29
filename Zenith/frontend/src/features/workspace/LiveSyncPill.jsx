import { useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { isLiveWorkspaceMode } from "../../app/session-state.js";

export const LIVE_SYNC_BUSY_MIN_MS = 450;

/**
 * Computes the visible message and action model for the floating in-canvas live sync pill.
 * Returns `null` in Sandbox mode, during normal initial connection boot, after permanent
 * revocation (where the kick-out dialog takes over), or when live sync is healthy.
 *
 * @param {object} [input]
 * @param {string} [input.mode]
 * @param {string} [input.liveStatus]
 * @param {boolean} [input.refreshFailed]
 * @param {boolean} [input.hierarchyRefreshFailed]
 * @param {boolean} [input.busy]
 * @returns {{
 *   kind: "reconnecting" | "disconnected" | "refresh-failed" | "hierarchy-refresh-failed",
 *   message: string,
 *   actionLabel: string,
 *   actionKind: "reconnect" | "refresh-graph" | "refresh-hierarchy",
 *   busy: boolean,
 * } | null}
 */
export function getLiveSyncPillModel({
  mode = "sandbox",
  liveStatus = "idle",
  refreshFailed = false,
  hierarchyRefreshFailed = false,
  busy = false,
} = {}) {
  if (!isLiveWorkspaceMode(mode)) return null;
  if (liveStatus === "revoked") return null;

  if (liveStatus === "reconnecting") {
    return {
      kind: "reconnecting",
      message: "Reconnecting to live updates…",
      actionLabel: busy ? "Retrying…" : "Retry now",
      actionKind: "reconnect",
      busy: Boolean(busy),
    };
  }

  if (liveStatus === "disconnected") {
    return {
      kind: "disconnected",
      message: busy ? "Reconnecting to live updates…" : "Live updates paused",
      actionLabel: busy ? "Reconnecting…" : "Reconnect",
      actionKind: "reconnect",
      busy: Boolean(busy),
    };
  }

  if (refreshFailed) {
    return {
      kind: "refresh-failed",
      message: busy ? "Refreshing graph…" : "Graph may be out of date",
      actionLabel: busy ? "Refreshing…" : "Refresh graph",
      actionKind: "refresh-graph",
      busy: Boolean(busy),
    };
  }

  if (hierarchyRefreshFailed) {
    return {
      kind: "hierarchy-refresh-failed",
      message: busy ? "Refreshing universe list…" : "Universe list may be out of date",
      actionLabel: busy ? "Refreshing…" : "Refresh list",
      actionKind: "refresh-hierarchy",
      busy: Boolean(busy),
    };
  }

  return null;
}

function busyModelFromAction(kind, actionKind) {
  if (actionKind === "refresh-graph") {
    return { kind, message: "Refreshing graph…", actionLabel: "Refreshing…", actionKind, busy: true };
  }
  if (actionKind === "refresh-hierarchy") {
    return { kind, message: "Refreshing universe list…", actionLabel: "Refreshing…", actionKind, busy: true };
  }
  return { kind, message: "Reconnecting to live updates…", actionLabel: "Reconnecting…", actionKind, busy: true };
}

export function LiveSyncPill({
  mode = "sandbox",
  liveStatus = "idle",
  refreshFailed = false,
  hierarchyRefreshFailed = false,
  isBusy = false,
  onReconnect,
  onRefreshGraph,
  onRefreshHierarchy,
}) {
  const [holdModel, setHoldModel] = useState(null);
  const timerRef = useRef(null);

  const canShow = isLiveWorkspaceMode(mode) && liveStatus !== "revoked";
  const rawLiveModel = getLiveSyncPillModel({
    mode,
    liveStatus,
    refreshFailed,
    hierarchyRefreshFailed,
    busy: false,
  });
  const holdMatchesCurrent = Boolean(
    holdModel && (!rawLiveModel || rawLiveModel.actionKind === holdModel.actionKind),
  );
  const busy = Boolean(isBusy || holdMatchesCurrent);
  const liveModel = rawLiveModel
    ? getLiveSyncPillModel({
      mode,
      liveStatus,
      refreshFailed,
      hierarchyRefreshFailed,
      busy,
    })
    : null;

  useEffect(() => {
    if (!canShow && holdModel) {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      setHoldModel(null);
    }
  }, [canShow, holdModel]);

  useEffect(() => () => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  if (!canShow) return null;

  const model = liveModel ?? holdModel;
  if (!model) return null;

  const handleAction = model.actionKind === "reconnect"
    ? onReconnect
    : model.actionKind === "refresh-graph"
      ? onRefreshGraph
      : onRefreshHierarchy;
  const spinning = Boolean(model.busy || model.kind === "reconnecting");

  function onClickAction() {
    if (model.busy) return;
    setHoldModel(busyModelFromAction(model.kind, model.actionKind));
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
    }
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      setHoldModel(null);
    }, LIVE_SYNC_BUSY_MIN_MS);
    handleAction?.();
  }

  return (
    <div
      className="live-sync-pill nodrag nopan nowheel"
      role="status"
      aria-live="polite"
      aria-atomic="true"
      aria-busy={model.busy ? "true" : undefined}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      <span className="pill-dot amber" aria-hidden="true" />
      <span className="live-sync-pill__message">{model.message}</span>
      <button
        type="button"
        className="btn btn-sm live-sync-pill__action"
        disabled={model.busy}
        onClick={onClickAction}
      >
        <RefreshCw
          size={11.5}
          strokeWidth={1.6}
          aria-hidden="true"
          className={spinning ? "live-sync-spinner" : undefined}
        />
        <span>{model.actionLabel}</span>
      </button>
    </div>
  );
}
