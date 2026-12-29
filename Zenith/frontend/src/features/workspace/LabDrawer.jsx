import { useEffect, useMemo } from "react";
import { X } from "lucide-react";
import { LIMITS, estimateUniverseMetrics } from "../../api/index.js";
import { Button, Switch } from "../../components/ui/index.js";
import { BACKEND_STATE_LIST, formatBytes } from "./constants.js";

const HEALTH_PRESETS = [
  { id: "live", label: "Live" },
  { id: 42, label: "42ms" },
  { id: 180, label: "180ms" },
  { id: 850, label: "850ms" },
  { id: "degraded", label: "Degraded" },
];

export function LabDrawer({
  open = false,
  onClose,
  page = "workspace",
  onChangePage,
  canvasLevel = "universe",
  onChangeLevel,
  backendState = "ready",
  onChangeBackendState,
  errorCode = "503",
  onChangeErrorCode,
  limitMode = "409",
  onChangeLimitMode,
  role = "sandbox",
  onChangeRole,
  mobilePreview = false,
  onChangeMobilePreview,
  healthMode = "live",
  simulatedLatencyMs = 42,
  onChangeHealthPreset,
  showSpriteSlots = false,
  onToggleSpriteSlots,
  universeData = null,
  activeSystemId = null,
  isLiveSession = false,
  loadedSystemsCount = null,
  totalSystemsCount = null,
}) {
  useEffect(() => {
    if (!open) return undefined;
    function handleKeyDown(event) {
      if (event.key === "Escape") {
        onClose?.();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  const metrics = useMemo(
    () => (open ? estimateUniverseMetrics(universeData ?? {}, activeSystemId) : null),
    [open, universeData, activeSystemId],
  );

  if (!open || !metrics) return null;

  const activeHealthPreset = healthMode === "live"
    ? "live"
    : healthMode === "degraded"
      ? "degraded"
      : simulatedLatencyMs;

  const liveDisabledStyle = isLiveSession
    ? { opacity: 0.45, cursor: "not-allowed" }
    : undefined;

  const showLoadedSystemsNote = Boolean(
    isLiveSession
    && loadedSystemsCount != null
    && totalSystemsCount != null
    && loadedSystemsCount < totalSystemsCount,
  );

  return (
    <div
      className="popover lab-popover"
      role="dialog"
      aria-label="Lab testbench controls"
      style={{
        position: "absolute",
        top: "calc(var(--topbar-h) + 8px)",
        right: 10,
        zIndex: "var(--z-popover)",
      }}
    >
      <div className="popover-title">
        <span>Lab &amp; Testbench</span>
        <Button
          variant="ghost"
          size="icon"
          onClick={onClose}
          aria-label="Close Lab"
          style={{ width: 24, height: 24 }}
        >
          <X size={14} strokeWidth={1.5} aria-hidden="true" />
        </Button>
      </div>

      {isLiveSession ? (
        <div
          role="status"
          className="secret-box"
          style={{
            padding: "8px 10px",
            gap: 4,
            marginBottom: 4,
            borderColor: "var(--accent-sage-line)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 600, color: "var(--accent-sage)" }}>
            <span className="pill-dot sage" aria-hidden="true" />
            <span>Live API mode</span>
          </div>
          <p className="inline-hint" style={{ margin: 0, lineHeight: 1.4 }}>
            Connected to the real backend. Role and simulated backend states apply in <strong>Sandbox</strong> only.
          </p>
        </div>
      ) : null}

      <div className="lab-section">
        <div className="field-label"><span>Page</span></div>
        <div className="segmented">
          <button
            type="button"
            aria-pressed={page === "entry"}
            onClick={() => onChangePage?.("entry")}
          >
            Page 1: Access
          </button>
          <button
            type="button"
            aria-pressed={page === "workspace"}
            onClick={() => onChangePage?.("workspace")}
          >
            Page 2: Workspace
          </button>
        </div>
      </div>

      <div className="lab-section">
        <div className="field-label"><span>Canvas Zoom Level</span></div>
        <div className="segmented">
          <button
            type="button"
            aria-pressed={canvasLevel === "universe"}
            onClick={() => onChangeLevel?.("universe")}
          >
            Universe
          </button>
          <button
            type="button"
            aria-pressed={canvasLevel === "galaxy"}
            onClick={() => onChangeLevel?.("galaxy")}
          >
            Galaxy
          </button>
          <button
            type="button"
            aria-pressed={canvasLevel === "system"}
            onClick={() => onChangeLevel?.("system")}
          >
            System
          </button>
        </div>
      </div>

      <div className="lab-section">
        <div className="field-label"><span>Simulated Backend State</span></div>
        <div className="lab-grid-states">
          {BACKEND_STATE_LIST.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              className={`lab-state-btn ${idx === 6 ? "span-2" : ""}`}
              aria-pressed={backendState === item.id}
              disabled={isLiveSession}
              style={liveDisabledStyle}
              onClick={() => {
                if (!isLiveSession) onChangeBackendState?.(item.id);
              }}
            >
              <span className={`pill-dot ${item.tone}`} aria-hidden="true" />
              <span>{item.buttonLabel}</span>
            </button>
          ))}
        </div>

        {backendState === "error" ? (
          <div style={{ marginTop: 8 }}>
            <div className="field-label"><span>HTTP Error Code</span></div>
            <div className="segmented">
              {["401", "429", "503"].map((code) => (
                <button
                  key={code}
                  type="button"
                  aria-pressed={errorCode === code}
                  disabled={isLiveSession}
                  style={liveDisabledStyle}
                  onClick={() => {
                    if (!isLiveSession) onChangeErrorCode?.(code);
                  }}
                >
                  {code}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {backendState === "limit" ? (
          <div style={{ marginTop: 8 }}>
            <div className="field-label"><span>Limit Mode</span></div>
            <div className="segmented">
              <button
                type="button"
                aria-pressed={limitMode === "409"}
                disabled={isLiveSession}
                style={liveDisabledStyle}
                onClick={() => {
                  if (!isLiveSession) onChangeLimitMode?.("409");
                }}
              >
                409 Limit
              </button>
              <button
                type="button"
                aria-pressed={limitMode === "413"}
                disabled={isLiveSession}
                style={liveDisabledStyle}
                onClick={() => {
                  if (!isLiveSession) onChangeLimitMode?.("413");
                }}
              >
                413 Size
              </button>
            </div>
          </div>
        ) : null}
      </div>

      <div className="lab-section">
        <div className="field-label"><span>Role</span></div>
        <div className="segmented">
          <button
            type="button"
            aria-pressed={role === "owner"}
            disabled={isLiveSession}
            style={liveDisabledStyle}
            onClick={() => {
              if (!isLiveSession) onChangeRole?.("owner");
            }}
          >
            Editor (owner)
          </button>
          <button
            type="button"
            aria-pressed={role === "viewer"}
            disabled={isLiveSession}
            style={liveDisabledStyle}
            onClick={() => {
              if (!isLiveSession) onChangeRole?.("viewer");
            }}
          >
            Viewer
          </button>
          <button
            type="button"
            aria-pressed={role === "sandbox"}
            disabled={isLiveSession}
            style={liveDisabledStyle}
            onClick={() => {
              if (!isLiveSession) onChangeRole?.("sandbox");
            }}
          >
            Sandbox
          </button>
        </div>
      </div>

      <div className="lab-section">
        <div className="field-label"><span>Viewport Preview</span></div>
        <div className="segmented">
          <button
            type="button"
            aria-pressed={!mobilePreview}
            onClick={() => onChangeMobilePreview?.(false)}
          >
            Full
          </button>
          <button
            type="button"
            aria-pressed={mobilePreview}
            onClick={() => onChangeMobilePreview?.(true)}
          >
            Mobile (390px)
          </button>
        </div>
      </div>

      <div className="pop-sep" />

      <div className="lab-section">
        <div className="popover-title"><span>B1–B4 Capacity Meters</span></div>
        {showLoadedSystemsNote ? (
          <p className="inline-hint" style={{ margin: "0 0 8px", lineHeight: 1.4 }}>
            {`Includes loaded systems only (${loadedSystemsCount} / ${totalSystemsCount} loaded).`}
          </p>
        ) : null}
        <div className="meter-list">
          <div className="meter-row">
            <div className="meter-head">
              <span>galaxies</span>
              <span className="mono">{metrics.counts.galaxies} / {LIMITS.MAX_GALAXIES}</span>
            </div>
            <div className="meter-track">
              <div className="meter-fill" style={{ width: `${metrics.percents.galaxies}%` }} />
            </div>
          </div>

          <div className="meter-row">
            <div className="meter-head">
              <span>systems</span>
              <span className="mono">{metrics.counts.systems} / {LIMITS.MAX_SYSTEMS}</span>
            </div>
            <div className="meter-track">
              <div className="meter-fill" style={{ width: `${metrics.percents.systems}%` }} />
            </div>
          </div>

          <div className="meter-row">
            <div className="meter-head">
              <span>stars (active system)</span>
              <span className="mono">{metrics.counts.activeStars} / {LIMITS.MAX_STARS_PER_SYSTEM}</span>
            </div>
            <div className="meter-track">
              <div className="meter-fill sky" style={{ width: `${Math.max(1.5, metrics.percents.activeStars)}%` }} />
            </div>
          </div>

          <div className="meter-row">
            <div className="meter-head">
              <span>links (active system)</span>
              <span className="mono">{metrics.counts.activeConnections} / {LIMITS.MAX_CONNECTIONS_PER_SYSTEM.toLocaleString()}</span>
            </div>
            <div className="meter-track">
              <div className="meter-fill sky" style={{ width: `${Math.max(1, metrics.percents.activeConnections)}%` }} />
            </div>
          </div>

          <div className="meter-row">
            <div className="meter-head">
              <span>grants (max 63 viewers)</span>
              <span className="mono">
                {isLiveSession
                  ? "Not exposed by live API"
                  : `${metrics.counts.grants} / ${LIMITS.MAX_GRANTS} (${metrics.counts.viewers}v)`}
              </span>
            </div>
            <div className="meter-track">
              <div
                className="meter-fill sage"
                style={{ width: isLiveSession ? "0%" : `${metrics.percents.grants}%` }}
              />
            </div>
          </div>

          <div className="meter-row">
            <div className="meter-head">
              <span>BSON content</span>
              <span className="mono">{formatBytes(metrics.sizes.contentBytes)} / 11.875 MiB</span>
            </div>
            <div className="meter-track">
              <div className="meter-fill" style={{ width: `${Math.max(2, metrics.percents.contentBytes)}%` }} />
            </div>
          </div>

          <div className="meter-row">
            <div className="meter-head">
              <span>metadata reserve</span>
              <span className="mono">{formatBytes(metrics.sizes.metaBytes)} / 128 KiB</span>
            </div>
            <div className="meter-track">
              <div className="meter-fill sage" style={{ width: `${Math.max(2, metrics.percents.metaBytes)}%` }} />
            </div>
          </div>
        </div>
      </div>

      <div className="pop-sep" />

      <div className="lab-section">
        <div className="field-label"><span>/api/health source &amp; latency</span></div>
        <div className="segmented">
          {HEALTH_PRESETS.map((preset) => (
            <button
              key={String(preset.id)}
              type="button"
              aria-pressed={activeHealthPreset === preset.id}
              onClick={() => onChangeHealthPreset?.(preset.id)}
              style={{ padding: "0 5px", fontSize: 11 }}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      <div className="toggle-row">
        <span>Show sprite slots</span>
        <Switch
          checked={showSpriteSlots}
          onCheckedChange={onToggleSpriteSlots}
          aria-label="Show sprite slot debug outlines"
        />
      </div>
    </div>
  );
}
