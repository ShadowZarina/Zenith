import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Clock,
  GitCompareArrows,
  Plus,
  RefreshCw,
  WifiOff,
} from "lucide-react";
import { Button } from "../../components/ui/index.js";
import { ERROR_CODE_META, LIMIT_MODE_META } from "./constants.js";

const SKELETON_NODES = [
  { left: "24%", top: "36%" },
  { left: "44%", top: "28%" },
  { left: "62%", top: "48%" },
  { left: "36%", top: "64%" },
  { left: "74%", top: "32%" },
];

export function StateOverlays({
  backendState = "ready",
  errorCode = "503",
  retryAfter = 15,
  limitMode = "409",
  canEdit = false,
  canvasLevel = "system",
  onAddFirstStar,
  onRetry,
  onReturnToEntry,
  onOpenConflict,
  onReconcile,
  onDismissLimit,
}) {
  const [countdown, setCountdown] = useState(retryAfter);

  useEffect(() => {
    if (backendState !== "error" || errorCode !== "429") {
      setCountdown(retryAfter);
      return undefined;
    }
    setCountdown(Math.max(1, Number(retryAfter) || 15));
    const timer = setInterval(() => {
      setCountdown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [backendState, errorCode, retryAfter]);

  if (backendState === "ready") return null;

  if (backendState === "loading") {
    return (
      <div className="canvas-state-overlay" role="status" aria-live="polite" aria-label="Loading constellation">
        {SKELETON_NODES.map((pos, idx) => (
          <div key={idx} className="skel-node" style={{ left: pos.left, top: pos.top }} aria-hidden="true" />
        ))}
        <div className="frame state-card" style={{ maxWidth: 340 }}>
          <div className="frame-inner state-card-inner" style={{ gap: 10 }}>
            <div className="skel-bar" style={{ width: "44%" }} />
            <div className="skel-bar" style={{ width: "86%" }} />
            <div className="skel-bar" style={{ width: "68%" }} />
            <p style={{ marginTop: 4, fontSize: 12 }}>Loading snapshot…</p>
          </div>
        </div>
      </div>
    );
  }

  if (backendState === "empty") {
    const emptyTitle = canvasLevel === "universe"
      ? "No galaxies yet"
      : canvasLevel === "galaxy"
        ? "No star systems yet"
        : "An open sky";
    const emptyCopy = canEdit
      ? "Place your first star to start mapping connections and constellations."
      : "This star system has no stars yet. The universe owner can add stars.";

    return (
      <div className="canvas-state-overlay">
        <div className="frame state-card">
          <div className="frame-inner state-card-inner">
            <h2>{emptyTitle}</h2>
            <p>{emptyCopy}</p>
            {canEdit ? (
              <div>
                <Button variant="primary" size="sm" onClick={onAddFirstStar}>
                  <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
                  <span>Place first star</span>
                </Button>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  if (backendState === "error") {
    const meta = ERROR_CODE_META[errorCode] ?? ERROR_CODE_META["503"];
    if (errorCode === "401") {
      return (
        <div className="canvas-state-overlay" role="alert">
          <div className="frame state-card">
            <div className="frame-inner state-card-inner">
              <div style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--accent-rose)" }}>
                <AlertTriangle size={17} strokeWidth={1.5} aria-hidden="true" />
                <span className="mono" style={{ fontSize: 11 }}>{meta.apiCode}</span>
              </div>
              <h2>{meta.title}</h2>
              <p>{meta.message}</p>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <Button variant="primary" size="sm" onClick={onReturnToEntry}>
                  Return to Entry
                </Button>
                <Button size="sm" onClick={onRetry}>
                  Retry
                </Button>
              </div>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="canvas-banner is-rose" role="alert">
        <div className="canvas-banner-text">
          {errorCode === "429" ? (
            <Clock size={16} strokeWidth={1.5} style={{ color: "var(--accent-rose)", flexShrink: 0 }} aria-hidden="true" />
          ) : (
            <AlertTriangle size={16} strokeWidth={1.5} style={{ color: "var(--accent-rose)", flexShrink: 0 }} aria-hidden="true" />
          )}
          <div>
            <strong style={{ color: "var(--ink-primary)", marginRight: 6 }}>{meta.title}</strong>
            <span style={{ color: "var(--ink-muted)" }}>{meta.message}</span>
            {errorCode === "429" && countdown > 0 ? (
              <span className="mono" style={{ marginLeft: 8, fontSize: 11.5, color: "var(--accent-rose)" }}>
                Retry-After {countdown}s
              </span>
            ) : null}
          </div>
        </div>
        <div className="canvas-banner-actions">
          <Button
            size="sm"
            onClick={onRetry}
            disabled={errorCode === "429" && countdown > 0}
          >
            <RefreshCw size={13} strokeWidth={1.5} aria-hidden="true" />
            <span>{errorCode === "429" && countdown > 0 ? `Retry in ${countdown}s` : "Retry"}</span>
          </Button>
        </div>
      </div>
    );
  }

  if (backendState === "conflict") {
    return (
      <div className="canvas-banner" role="alert">
        <div className="canvas-banner-text">
          <GitCompareArrows size={16} strokeWidth={1.5} style={{ color: "var(--accent-amber)", flexShrink: 0 }} aria-hidden="true" />
          <div>
            <strong style={{ color: "var(--ink-primary)", marginRight: 6 }}>409 REVISION_CONFLICT</strong>
            <span style={{ color: "var(--ink-muted)" }}>
              A newer revision exists on the server. Your local edits are still safe.
            </span>
          </div>
        </div>
        <div className="canvas-banner-actions">
          <Button variant="primary" size="sm" onClick={onOpenConflict}>
            Review diff
          </Button>
        </div>
      </div>
    );
  }

  if (backendState === "limit") {
    const meta = LIMIT_MODE_META[limitMode] ?? LIMIT_MODE_META["409"];
    return (
      <div className="canvas-banner is-rose" role="alert">
        <div className="canvas-banner-text">
          <AlertTriangle size={16} strokeWidth={1.5} style={{ color: "var(--accent-rose)", flexShrink: 0 }} aria-hidden="true" />
          <div>
            <strong style={{ color: "var(--ink-primary)", marginRight: 6 }}>{meta.title}</strong>
            <span style={{ color: "var(--ink-muted)" }}>{meta.message}</span>
          </div>
        </div>
        {onDismissLimit ? (
          <div className="canvas-banner-actions">
            <Button size="sm" onClick={onDismissLimit}>Dismiss</Button>
          </div>
        ) : null}
      </div>
    );
  }

  if (backendState === "lost") {
    return (
      <div className="canvas-banner is-rose" role="alert">
        <div className="canvas-banner-text">
          <WifiOff size={16} strokeWidth={1.5} style={{ color: "var(--accent-rose)", flexShrink: 0 }} aria-hidden="true" />
          <div>
            <strong style={{ color: "var(--ink-primary)", marginRight: 6 }}>Response lost</strong>
            <span style={{ color: "var(--ink-muted)" }}>
              Response lost — save may already have committed. Reconcile before retrying.
            </span>
          </div>
        </div>
        <div className="canvas-banner-actions">
          <Button variant="primary" size="sm" onClick={onReconcile}>
            Reconcile snapshot
          </Button>
        </div>
      </div>
    );
  }

  return null;
}
