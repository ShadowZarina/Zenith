import { RefreshCw } from "lucide-react";
import { Button, Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "../../components/ui/index.js";

function resolveStatus(health, checking) {
  if (checking) {
    return {
      dot: "sky",
      label: "Checking…",
      detail: "checking…",
      color: "var(--accent-sky)",
    };
  }
  if (health?.status === "ready") {
    const code = health.httpStatus ?? 200;
    return {
      dot: "sage",
      label: "Ready",
      detail: `ok (${code})`,
      color: "var(--accent-sage)",
    };
  }
  if (health?.status === "degraded") {
    const code = health.httpStatus ?? 503;
    return {
      dot: "amber",
      label: "Degraded",
      detail: `degraded (${code})`,
      color: "var(--accent-amber)",
    };
  }
  return {
    dot: "rose",
    label: "Offline",
    detail: health?.httpStatus != null ? `error (${health.httpStatus})` : "unreachable",
    color: "var(--accent-rose)",
  };
}

export function HealthBadge({
  health = null,
  checking = false,
  onRecheck,
  activeRevision = null,
  backendState = "ready",
  role = null,
  portalContainer,
}) {
  const status = resolveStatus(health, checking);
  const sourceLabel = health?.source === "simulated" ? "simulated" : health?.source === "live" ? "live" : "unknown";
  const latencyText = checking
    ? "—"
    : health?.latencyMs != null
      ? `${health.latencyMs} ms`
      : health?.status === "degraded"
        ? "timeout"
        : "—";
  const httpText = checking
    ? "—"
    : health?.httpStatus != null
      ? String(health.httpStatus)
      : "—";

  return (
    <Popover>
      <PopoverTrigger
        type="button"
        className="pill pill-btn"
        aria-label={`API health: ${status.label}`}
      >
        <span className={`pill-dot ${status.dot}`} aria-hidden="true" />
        <span>{status.label}</span>
        {!checking && health?.status === "ready" && health?.latencyMs != null ? (
          <span className="mono hide-mobile" style={{ color: "var(--ink-caption)" }}>
            {health.latencyMs}ms
          </span>
        ) : null}
      </PopoverTrigger>

      <PopoverContent
        className="health-popover"
        side="bottom"
        align="end"
        container={portalContainer}
        aria-label="API health and sync status"
      >
        <PopoverTitle>/api/health &amp; Sync</PopoverTitle>

        <div style={{ display: "flex", flexDirection: "column", gap: "8px", fontSize: "12.5px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
            <span style={{ color: "var(--ink-muted)" }}>Status</span>
            <span className="mono" style={{ color: status.color }}>
              {status.detail}
            </span>
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
            <span style={{ color: "var(--ink-muted)" }}>Source</span>
            <span className="mono" style={{ color: "var(--ink-primary)" }}>
              {sourceLabel}
            </span>
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
            <span style={{ color: "var(--ink-muted)" }}>HTTP status</span>
            <span className="mono" style={{ color: "var(--ink-primary)" }}>
              {httpText}
            </span>
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
            <span style={{ color: "var(--ink-muted)" }}>Latency</span>
            <span className="mono" style={{ color: "var(--ink-primary)" }}>
              {latencyText}
            </span>
          </div>

          {activeRevision !== null && activeRevision !== undefined ? (
            <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
              <span style={{ color: "var(--ink-muted)" }}>Active revision</span>
              <span className="mono" style={{ color: "var(--ink-primary)" }}>
                rev {activeRevision}
              </span>
            </div>
          ) : null}

          {backendState ? (
            <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
              <span style={{ color: "var(--ink-muted)" }}>State</span>
              <span
                className="mono"
                style={{
                  color: backendState === "ready" ? "var(--ink-secondary)" : "var(--accent-amber)",
                }}
              >
                {backendState === "ready" ? "ready" : `simulated · ${backendState}`}
              </span>
            </div>
          ) : null}

          {role ? (
            <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
              <span style={{ color: "var(--ink-muted)" }}>Role</span>
              <span className="mono" style={{ color: "var(--accent-gold)" }}>
                {role}
              </span>
            </div>
          ) : null}

          {health?.message && health?.status !== "ready" && !checking ? (
            <p
              style={{
                margin: "2px 0 0",
                fontSize: "11.5px",
                lineHeight: 1.45,
                color: status.color,
              }}
            >
              {health.message}
            </p>
          ) : null}

          <div className="pop-sep" style={{ margin: "4px 0" }} />

          <Button
            size="sm"
            onClick={onRecheck}
            disabled={checking || !onRecheck}
            style={{ width: "100%" }}
          >
            <RefreshCw size={13} strokeWidth={1.5} aria-hidden="true" />
            {checking ? "Checking…" : "Re-check health"}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
