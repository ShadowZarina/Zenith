import { useState } from "react";
import {
  ChevronDown,
  ChevronLeft,
  FlaskConical,
  KeyRound,
  Pencil,
  Search,
} from "lucide-react";
import {
  Button,
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "../../components/ui/index.js";
import { BACKEND_STATE_SHORT_LABELS, ROLE_LABELS } from "./constants.js";

function getStatusDotTone({ backendState, health, isDirty }) {
  if (backendState === "error" || backendState === "lost" || health?.status === "unreachable") {
    return "rose";
  }
  if (backendState === "conflict" || backendState === "limit" || health?.status === "degraded") {
    return "amber";
  }
  if (backendState === "loading") return "sky";
  if (backendState === "empty") return "muted";
  if (isDirty) return "amber";
  return "sage";
}

function getSimTagClass(backendState) {
  if (backendState === "error" || backendState === "lost") return "sim-tag is-error";
  if (backendState === "loading") return "sim-tag is-loading";
  return "sim-tag";
}

export function getLiveStatusLabel({
  mode, activeSystem, backendState, liveStatus, isGraphCurrent, isSaving, isDirty, refreshFailed,
}) {
  if (mode === "sandbox") return null;
  if (backendState === "conflict") return "Conflict";
  if (backendState === "lost") return "Check save";
  if (backendState === "limit") return "Limit reached";
  if (backendState === "error") return "Error";
  if (liveStatus === "reconnecting" || liveStatus === "disconnected" || refreshFailed) {
    return "Live paused";
  }
  if (!activeSystem) return null;
  if (isSaving) return "Saving…";
  if (isDirty) return "Unsaved";
  if (mode === "owner") return backendState === "loading" ? "Loading…" : "Saved";
  return liveStatus === "connected" && isGraphCurrent ? "Up to date" : "Refreshing…";
}

function getHealthStatusText(health, backendState, errorCode) {
  if (backendState === "error" && errorCode === "503") return "degraded (503)";
  if (health?.status === "degraded") return `degraded (${health.httpStatus ?? 503})`;
  if (health?.status === "unreachable") return "unreachable";
  if (health?.status === "ready") return `ok (${health.httpStatus ?? 200})`;
  return "pending";
}

export function Topbar({
  onBack,
  onGoHome,
  onNavigateLevel,
  onOpenCommand,
  onOpenSharing,
  onToggleLab,
  labOpen = false,
  health = null,
  healthChecking = false,
  onRecheckHealth,
  backendState = "ready",
  errorCode = "503",
  limitMode = "409",
  mode = "sandbox",
  liveStatus = "idle",
  isGraphCurrent = false,
  isSaving = false,
  refreshFailed = false,
  onRetryLiveRefresh,
  activeRevision = 0,
  isDirty = false,
  universe = null,
  galaxies = [],
  systems = [],
  activeGalaxy = null,
  activeSystem = null,
  canvasLevel = "universe",
  canEdit = false,
  onRenameEntity,
  portalContainer,
}) {
  const [jumpOpen, setJumpOpen] = useState(false);
  const [healthOpen, setHealthOpen] = useState(false);
  const showRename = Boolean(canEdit && typeof onRenameEntity === "function");

  const universeLabel = universe?.name || "Universe";
  const backLabel = canvasLevel === "system"
    ? (activeGalaxy?.name || "Galaxy")
    : canvasLevel === "galaxy"
      ? "Home"
      : "Entry";

  const roleLabel = ROLE_LABELS[mode] ?? "Sandbox";
  const liveLabel = getLiveStatusLabel({
    mode, activeSystem, backendState, liveStatus, isGraphCurrent, isSaving, isDirty, refreshFailed,
  });
  const livePaused = liveStatus === "reconnecting" || liveStatus === "disconnected" || refreshFailed;
  const refreshing = mode === "viewer" && activeSystem && (liveStatus !== "connected" || !isGraphCurrent);
  const dotTone = getStatusDotTone({
    backendState: refreshing && backendState === "ready" ? "loading" : backendState,
    health,
    isDirty,
  });
  const healthStatusText = getHealthStatusText(health, backendState, errorCode);
  const isHealthHealthy = health?.status === "ready" && !(backendState === "error" && errorCode === "503");

  const simShort = backendState === "error"
    ? `${errorCode} Error`
    : backendState === "limit"
      ? (limitMode === "413" ? "413 Size" : "409 Limit")
      : (BACKEND_STATE_SHORT_LABELS[backendState] ?? backendState);

  function handleJump(target) {
    setJumpOpen(false);
    onNavigateLevel?.(target);
  }

  function handleRename(target) {
    setJumpOpen(false);
    onRenameEntity?.(target);
  }

  function handleBackClick() {
    if (canvasLevel === "universe") {
      (onGoHome ?? onBack)?.();
      return;
    }
    onBack?.();
  }

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button
          type="button"
          className="back-link"
          onClick={handleBackClick}
          aria-label={canvasLevel === "universe" ? "Back to Entry" : `Back to ${backLabel}`}
        >
          <ChevronLeft size={15} strokeWidth={1.5} aria-hidden="true" />
          <span>{backLabel}</span>
        </button>

        <span className="topbar-divider hide-mobile" aria-hidden="true" />

        <nav className="crumb-nav" aria-label="Workspace location" style={{ display: "inline-flex", alignItems: "center", gap: 2, minWidth: 0 }}>
          <button
            type="button"
            className="crumb-trigger"
            onClick={() => onNavigateLevel?.({ level: "universe", galaxyId: null, systemId: null })}
            style={{ padding: "0 6px" }}
            aria-current={canvasLevel === "universe" ? "page" : undefined}
          >
            <span className={`crumb-seg ${canvasLevel === "universe" ? "current" : ""}`}>
              {universeLabel}
            </span>
          </button>

          {activeGalaxy && (canvasLevel === "galaxy" || canvasLevel === "system") ? (
            <>
              <span className="crumb-sep hide-mobile" aria-hidden="true">/</span>
              <button
                type="button"
                className="crumb-trigger hide-mobile"
                onClick={() => onNavigateLevel?.({ level: "galaxy", galaxyId: activeGalaxy.id, systemId: null })}
                style={{ padding: "0 6px" }}
                aria-current={canvasLevel === "galaxy" ? "page" : undefined}
              >
                <span className={`crumb-seg ${canvasLevel === "galaxy" ? "current" : ""}`}>
                  {activeGalaxy.name}
                </span>
              </button>
            </>
          ) : null}

          {activeSystem && canvasLevel === "system" ? (
            <>
              <span className="crumb-sep hide-mobile" aria-hidden="true">/</span>
              <button
                type="button"
                className="crumb-trigger"
                onClick={() => onNavigateLevel?.({
                  level: "system",
                  galaxyId: activeSystem.galaxyId,
                  systemId: activeSystem.id,
                })}
                style={{ padding: "0 6px" }}
                aria-current="page"
              >
                <span className="crumb-seg current">{activeSystem.name}</span>
              </button>
            </>
          ) : null}

          <Popover open={jumpOpen} onOpenChange={setJumpOpen}>
            <PopoverTrigger
              className="btn btn-ghost btn-icon"
              style={{ width: 26, height: 26 }}
              aria-label="Quick jump to galaxy or star system"
            >
              <ChevronDown size={14} strokeWidth={1.5} aria-hidden="true" />
            </PopoverTrigger>
            <PopoverContent
              side="bottom"
              align="start"
              className="crumb-popover"
              container={portalContainer}
            >
              <PopoverTitle>Jump to destination</PopoverTitle>
              <div className="pop-list">
                <div className="pop-item-row">
                  <button
                    type="button"
                    className={`pop-item ${canvasLevel === "universe" ? "is-active" : ""}`}
                    onClick={() => handleJump({ level: "universe", galaxyId: null, systemId: null })}
                  >
                    <span className="pop-item-label">{universeLabel}</span>
                    <span className="mono" style={{ fontSize: 10.5, color: "var(--ink-caption)", flexShrink: 0 }}>
                      Universe
                    </span>
                  </button>
                  {showRename ? (
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <button
                            type="button"
                            className="pop-item-action"
                            aria-label={`Rename ${universeLabel}`}
                            onClick={() => handleRename({
                              kind: "universe",
                              id: universe?.id ?? null,
                              name: universeLabel,
                            })}
                          >
                            <Pencil size={12.5} strokeWidth={1.6} aria-hidden="true" />
                          </button>
                        }
                      />
                      <TooltipContent container={portalContainer}>Rename</TooltipContent>
                    </Tooltip>
                  ) : null}
                </div>

                {galaxies.map((galaxy) => {
                  const childSystems = systems.filter((sys) => sys.galaxyId === galaxy.id);
                  const isGalaxyCurrent = canvasLevel === "galaxy" && activeGalaxy?.id === galaxy.id;
                  return (
                    <div key={galaxy.id}>
                      <div className="pop-sep" style={{ margin: "6px 0" }} />
                      <div className="pop-item-row">
                        <button
                          type="button"
                          className={`pop-item ${isGalaxyCurrent ? "is-active" : ""}`}
                          onClick={() => handleJump({ level: "galaxy", galaxyId: galaxy.id, systemId: null })}
                        >
                          <span className="pop-item-label" style={{ fontWeight: 500 }}>{galaxy.name}</span>
                          <span className="mono" style={{ fontSize: 10.5, color: "var(--ink-caption)", flexShrink: 0 }}>
                            {childSystems.length} sys
                          </span>
                        </button>
                        {showRename ? (
                          <Tooltip>
                            <TooltipTrigger
                              render={
                                <button
                                  type="button"
                                  className="pop-item-action"
                                  aria-label={`Rename ${galaxy.name}`}
                                  onClick={() => handleRename({
                                    kind: "galaxy",
                                    id: galaxy.id,
                                    name: galaxy.name,
                                  })}
                                >
                                  <Pencil size={12.5} strokeWidth={1.6} aria-hidden="true" />
                                </button>
                              }
                            />
                            <TooltipContent container={portalContainer}>Rename</TooltipContent>
                          </Tooltip>
                        ) : null}
                      </div>
                      {childSystems.map((sys) => {
                        const isSysCurrent = canvasLevel === "system" && activeSystem?.id === sys.id;
                        return (
                          <div key={sys.id} className="pop-item-row">
                            <button
                              type="button"
                              className={`pop-item ${isSysCurrent ? "is-active" : ""}`}
                              style={{ paddingLeft: 20 }}
                              onClick={() => handleJump({ level: "system", galaxyId: galaxy.id, systemId: sys.id })}
                            >
                              <span className="pop-item-label">{sys.name}</span>
                              {sys.isDefault ? (
                                <span className="tree-badge">Default</span>
                              ) : (
                                <span className="mono" style={{ fontSize: 10.5, color: "var(--ink-caption)", flexShrink: 0 }}>
                                  System
                                </span>
                              )}
                            </button>
                            {showRename ? (
                              <Tooltip>
                                <TooltipTrigger
                                  render={
                                    <button
                                      type="button"
                                      className="pop-item-action"
                                      aria-label={`Rename ${sys.name}`}
                                      onClick={() => handleRename({
                                        kind: "system",
                                        id: sys.id,
                                        name: sys.name,
                                      })}
                                    >
                                      <Pencil size={12.5} strokeWidth={1.6} aria-hidden="true" />
                                    </button>
                                  }
                                />
                                <TooltipContent container={portalContainer}>Rename</TooltipContent>
                              </Tooltip>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </PopoverContent>
          </Popover>
        </nav>
      </div>

      <div className="topbar-right">
        <button
          type="button"
          className="cmd-trigger"
          onClick={onOpenCommand}
          aria-label="Open search and commands"
        >
          <Search size={14} strokeWidth={1.5} aria-hidden="true" />
          <span className="cmd-label hide-mobile">Search</span>
          <kbd className="kbd hide-mobile">⌘K</kbd>
        </button>

        <Popover open={healthOpen} onOpenChange={setHealthOpen}>
          <div className="status-strip" role="group" aria-label="Session and sync status">
            <PopoverTrigger
              className="status-seg"
              aria-label={liveLabel ? `${roleLabel}, ${liveLabel}. View sync details` : "View API health and sync details"}
            >
              <span className={`pill-dot ${livePaused ? "amber" : dotTone}`} aria-hidden="true" />
              <span className={liveLabel ? "hide-mobile" : undefined}>{roleLabel}</span>
              {liveLabel ? (
                <span role="status" style={{ color: livePaused ? "var(--accent-amber)" : undefined }}>
                  {liveLabel}
                </span>
              ) : null}
              <span className="hide-mobile" style={{ color: "var(--border-strong)" }} aria-hidden="true">|</span>
              <span className="mono hide-mobile" style={{ fontSize: 11.5 }}>
                rev {activeRevision}
              </span>
              {mode === "sandbox" && isDirty ? (
                <span className="hide-mobile" style={{ fontSize: 11, color: "var(--accent-amber)" }}>
                  unsaved
                </span>
              ) : null}
              {mode === "sandbox" && backendState !== "ready" ? (
                <span className={getSimTagClass(backendState)}>
                  Sim · {simShort}
                </span>
              ) : null}
            </PopoverTrigger>
          </div>

          <PopoverContent
            side="bottom"
            align="end"
            className="health-popover"
            container={portalContainer}
          >
            <PopoverTitle>/api/health &amp; Sync</PopoverTitle>
            <div style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: 12.5 }}>
              {liveStatus === "reconnecting" ? <span>Reconnecting to live updates…</span> : null}
              {liveStatus === "disconnected" ? <span>Live updates paused. Check the connection.</span> : null}
              {onRetryLiveRefresh ? (
                <Button size="sm" onClick={onRetryLiveRefresh}>Retry graph refresh</Button>
              ) : null}
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                <span style={{ color: "var(--ink-muted)" }}>API Status</span>
                <span
                  className="mono"
                  style={{ color: isHealthHealthy ? "var(--accent-sage)" : "var(--accent-amber)" }}
                >
                  {healthStatusText}
                </span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                <span style={{ color: "var(--ink-muted)" }}>Source</span>
                <span className="mono">{health?.source ?? "live"}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                <span style={{ color: "var(--ink-muted)" }}>Latency</span>
                <span className="mono">
                  {health?.status === "degraded" || health?.status === "unreachable"
                    ? "timeout"
                    : (typeof health?.latencyMs === "number" ? `${health.latencyMs} ms` : "—")}
                </span>
              </div>
              {activeSystem ? (
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <span style={{ color: "var(--ink-muted)" }}>Active rev</span>
                  <span className="mono">
                    rev {activeRevision}{isDirty ? " (unsaved)" : ""}
                  </span>
                </div>
              ) : null}
              {mode === "sandbox" || liveLabel ? (
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <span style={{ color: "var(--ink-muted)" }}>{mode === "sandbox" ? "Simulated state" : "Sync"}</span>
                  <span className="mono">{mode === "sandbox" ? simShort : liveLabel}</span>
                </div>
              ) : null}
              <div className="pop-sep" style={{ margin: "4px 0" }} />
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <span style={{ color: "var(--ink-muted)" }}>Role</span>
                <span className="mono" style={{ color: "var(--accent-gold)" }}>{roleLabel}</span>
              </div>
              <Button
                size="sm"
                style={{ marginTop: 4, width: "100%" }}
                disabled={healthChecking}
                onClick={onRecheckHealth}
              >
                {healthChecking ? "Checking…" : "Re-check health"}
              </Button>
            </div>
          </PopoverContent>
        </Popover>

        <div className="tool-group" role="group" aria-label="Workspace tools">
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={onOpenSharing}
                  aria-label="Sharing and keys"
                >
                  <KeyRound size={15} strokeWidth={1.5} aria-hidden="true" />
                </Button>
              }
            />
            <TooltipContent container={portalContainer}>Sharing &amp; Keys</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  active={labOpen}
                  aria-expanded={labOpen}
                  aria-label="Lab testbench"
                  onClick={onToggleLab}
                >
                  <FlaskConical size={15} strokeWidth={1.5} aria-hidden="true" />
                </Button>
              }
            />
            <TooltipContent container={portalContainer}>Lab testbench</TooltipContent>
          </Tooltip>
        </div>
      </div>
    </header>
  );
}
