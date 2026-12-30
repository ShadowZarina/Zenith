import { useEffect, useRef, useState } from "react";
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  Globe,
  Link2,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { LIMITS, formatRoomCode } from "../../api/index.js";
import { buildViewerInviteUrl } from "../../app/hash-sync.js";
import { Button, Drawer, DrawerPopup, Tooltip, TooltipContent, TooltipTrigger } from "../../components/ui/index.js";

const VIEWER_ACCESS_LABELS = Object.freeze({
  key: "Key required",
  public: "Public read-only",
  off: "Off (revoked)",
  unknown: "Access unconfirmed",
});

export const PUBLIC_ACCESS_WARNING = "Anyone with the room code can read this universe. Previously shared codes and public links will work again. All current viewer sessions will end and the old viewer key will stop working.";

function makeViewerInviteUrl(roomCode, viewerKey = "") {
  if (!roomCode) return "";
  const origin = typeof window !== "undefined" ? window.location.origin : undefined;
  const pathname = typeof window !== "undefined" ? window.location.pathname : undefined;
  return buildViewerInviteUrl({ roomCode, viewerKey, origin, pathname });
}

function maskSecret(value) {
  if (!value) return "••••••••••••";
  return `${value.slice(0, 6)}${"•".repeat(Math.max(8, value.length - 6))}`;
}

export function getDrawerResetState() {
  return {
    revealedIds: new Set(),
    copiedId: null,
    rotatedKey: "",
    confirmation: null,
    deleteConfirmName: "",
    actionError: "",
  };
}

export function summarizeActiveSessions(grants = []) {
  const list = Array.isArray(grants) ? grants : [];
  const activeSessions = list.filter((grant) => Boolean(grant) && !grant.revoked);
  const viewerCount = activeSessions.filter((grant) => grant?.role === "viewer").length;
  return {
    activeSessions,
    activeCount: activeSessions.length,
    viewerCount,
  };
}

export function isLiveSharingMode(mode) {
  return mode === "owner" || mode === "viewer";
}

export function getSharingPanelModel({
  mode = "sandbox",
  grants = [],
  canManageAccess = false,
  hasUnsavedChanges = false,
  viewerAccess = "key",
  roomCode = "",
} = {}) {
  const isLiveMode = isLiveSharingMode(mode);
  const showMockGrantPreview = !isLiveMode;
  const sessionSummary = isLiveMode
    ? { activeSessions: [], activeCount: 0, viewerCount: 0 }
    : summarizeActiveSessions(grants);
  const resolvedViewerAccess = Object.hasOwn(VIEWER_ACCESS_LABELS, viewerAccess) ? viewerAccess : "unknown";
  const viewerAccessLabel = VIEWER_ACCESS_LABELS[resolvedViewerAccess];
  const publicInviteUrl = resolvedViewerAccess === "public" && roomCode
    ? makeViewerInviteUrl(roomCode, "")
    : "";

  const description = canManageAccess
    ? isLiveMode
      ? "Room code, reusable viewer room key controls, and deletion controls."
      : "Room code, active 7-day browser sessions, reusable room key rotation, and deletion controls."
    : "Read-only universe access summary.";

  const liveNotice = canManageAccess
    ? "Stored keys and active sessions aren't listed after creation. Keep your Editor (owner) key safe; you can rotate or revoke the viewer key below."
    : "Stored keys and active sessions aren't listed after creation. Only the Editor (owner) can change viewer access.";

  const deleteUnsavedWarning = hasUnsavedChanges
    ? "Unsaved local edits in one or more star systems will be lost when this universe is deleted."
    : "";

  return {
    isLiveMode,
    showMockGrantPreview,
    sessionSummary,
    viewerAccess: resolvedViewerAccess,
    viewerAccessLabel,
    publicInviteUrl,
    description,
    liveNotice: isLiveMode ? liveNotice : "",
    deleteUnsavedWarning,
  };
}

export function SharingDrawer({
  open = false,
  onOpenChange,
  universe = null,
  grants = [],
  mode = "sandbox",
  canManageAccess = false,
  hasUnsavedChanges = false,
  onRotateViewerKey,
  onRefreshViewerAccess,
  onDeleteUniverse,
  onCopy,
  portalContainer,
}) {
  const [revealedIds, setRevealedIds] = useState(() => new Set());
  const [copiedId, setCopiedId] = useState(null);
  const [rotatedKey, setRotatedKey] = useState("");
  const [pendingAction, setPendingAction] = useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const [statusMessage, setStatusMessage] = useState("");
  const [deleteConfirmName, setDeleteConfirmName] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState("");
  const copyTimerRef = useRef(null);
  const openGenRef = useRef(0);
  const mountedRef = useRef(true);
  const cancelConfirmRef = useRef(null);
  const makePublicBtnRef = useRef(null);
  const revokeBtnRef = useRef(null);
  const restoreFocusRef = useRef(null);

  function clearCopyTimer() {
    if (copyTimerRef.current !== null) {
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      openGenRef.current += 1;
      clearCopyTimer();
    };
  }, []);

  useEffect(() => {
    if (!open) {
      openGenRef.current += 1;
      clearCopyTimer();
      const reset = getDrawerResetState();
      setRevealedIds(reset.revealedIds);
      setCopiedId(reset.copiedId);
      setRotatedKey(reset.rotatedKey);
      setConfirmation(reset.confirmation);
      setPendingAction(null);
      setStatusMessage("");
      setDeleteConfirmName(reset.deleteConfirmName);
      setActionError(reset.actionError);
      setDeleting(false);
    }
  }, [open]);

  useEffect(() => {
    if (confirmation) {
      cancelConfirmRef.current?.focus();
    } else if (restoreFocusRef.current) {
      const target = restoreFocusRef.current === "public" ? makePublicBtnRef.current : revokeBtnRef.current;
      restoreFocusRef.current = null;
      target?.focus();
    }
  }, [confirmation]);

  function cancelConfirmation() {
    restoreFocusRef.current = confirmation;
    setConfirmation(null);
  }

  const viewerAccess = universe?.viewerAccess ?? "key";
  const {
    isLiveMode,
    showMockGrantPreview,
    sessionSummary,
    viewerAccess: resolvedViewerAccess,
    viewerAccessLabel,
    publicInviteUrl,
    description,
    liveNotice,
    deleteUnsavedWarning,
  } = getSharingPanelModel({
    mode,
    grants,
    canManageAccess,
    hasUnsavedChanges,
    viewerAccess,
    roomCode: universe?.roomCode ?? "",
  });
  const { activeCount, viewerCount } = sessionSummary;
  const formattedRoomCode = formatRoomCode(universe?.roomCode);
  const universeName = universe?.name ?? "";
  const rotatedInviteUrl = rotatedKey ? makeViewerInviteUrl(universe?.roomCode, rotatedKey) : "";
  const busy = Boolean(pendingAction || deleting);
  const canChangeAccess = canManageAccess && !busy && resolvedViewerAccess !== "unknown";
  const canDelete = Boolean(canManageAccess && universeName && deleteConfirmName === universeName && !busy);

  async function copyValue(value, id, label) {
    if (!value) return;
    const requestGen = openGenRef.current;
    try {
      if (onCopy) {
        await onCopy(value, label);
      } else {
        await navigator.clipboard.writeText(value);
      }
      if (!mountedRef.current || requestGen !== openGenRef.current) return;
      setCopiedId(id);
      clearCopyTimer();
      copyTimerRef.current = setTimeout(() => {
        copyTimerRef.current = null;
        if (!mountedRef.current || requestGen !== openGenRef.current) return;
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 1600);
    } catch {
      if (!mountedRef.current || requestGen !== openGenRef.current) return;
      setActionError("Could not access clipboard. Select and copy the text manually.");
    }
  }

  function toggleReveal(id) {
    setRevealedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleViewerAction(action) {
    if (!canManageAccess || busy) return;
    if (action !== "refresh" && resolvedViewerAccess === "unknown") return;
    if (action === "public" && resolvedViewerAccess === "public") return;
    const requestGen = openGenRef.current;
    setActionError("");
    setStatusMessage("");
    restoreFocusRef.current = null;
    setConfirmation(null);
    setPendingAction(action);
    try {
      const result = action === "refresh"
        ? await onRefreshViewerAccess()
        : await onRotateViewerKey(action);
      if (!mountedRef.current || requestGen !== openGenRef.current || !result) return;
      setRotatedKey(result.viewerKey ?? "");
      setStatusMessage({
        rotate: "New viewer room key issued.",
        public: "Viewer access is now public read-only.",
        revoke: "Viewer access revoked.",
        refresh: "Viewer access checked. Only a newly issued key can be shown here.",
      }[action]);
    } catch (error) {
      if (!mountedRef.current || requestGen !== openGenRef.current) return;
      if (error?.uncertain) setRotatedKey("");
      setActionError(error?.message || "Could not update viewer access.");
    } finally {
      if (mountedRef.current && requestGen === openGenRef.current) setPendingAction(null);
    }
  }

  async function handleDelete() {
    if (!canDelete) return;
    const requestGen = openGenRef.current;
    setActionError("");
    setDeleting(true);
    try {
      await onDeleteUniverse?.();
    } catch (error) {
      if (mountedRef.current && requestGen === openGenRef.current) {
        setActionError(error?.message || "Could not schedule universe deletion.");
      }
      if (mountedRef.current) {
        setDeleting(false);
      }
    }
  }

  return (
    <Drawer open={open} onOpenChange={(nextOpen, eventDetails) => {
      if (busy && !nextOpen) {
        eventDetails?.cancel?.();
        return;
      }
      onOpenChange?.(nextOpen);
    }}>
      <DrawerPopup
        side="right"
        title="Sharing & Keys"
        description={description}
        container={portalContainer}
        className="sharing-drawer"
        bodyClassName="sharing-drawer-body"
      >
        <div className="secret-box sharing-card">
          <div className="sharing-card-head">
            <span className="sharing-label">Room code</span>
            <span className="sharing-pill is-neutral">
              {mode === "owner" ? "Editor (owner)" : mode}
            </span>
          </div>
          <div className="secret-box-row">
            <code className="secret-value sharing-room-code">
              {formattedRoomCode || "—"}
            </code>
            <div className="secret-box-actions">
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon"
                      className="secret-action-btn"
                      active={copiedId === "room-code"}
                      onClick={() => copyValue(formattedRoomCode, "room-code", "Room code")}
                      disabled={!formattedRoomCode}
                      aria-label={copiedId === "room-code" ? "Room code copied" : "Copy room code"}
                    >
                      {copiedId === "room-code" ? (
                        <Check size={15} strokeWidth={1.5} aria-hidden="true" />
                      ) : (
                        <Copy size={15} strokeWidth={1.5} aria-hidden="true" />
                      )}
                    </Button>
                  }
                />
                <TooltipContent container={portalContainer}>
                  {copiedId === "room-code" ? "Copied" : "Copy room code"}
                </TooltipContent>
              </Tooltip>
            </div>
          </div>
        </div>

        {!pendingAction && resolvedViewerAccess === "public" && publicInviteUrl ? (
          <div className="secret-box sharing-card is-sky-accent">
            <div className="sharing-card-head">
              <span className="sharing-label" style={{ color: "var(--accent-sky)" }}>
                Public viewer invite link
              </span>
            </div>
            <div className="secret-box-row">
              <code className="secret-value secret-value-link" title={publicInviteUrl}>
                {publicInviteUrl}
              </code>
              <div className="secret-box-actions">
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="icon"
                        className="secret-action-btn"
                        active={copiedId === "public-invite"}
                        onClick={() => copyValue(publicInviteUrl, "public-invite", "Public viewer invite link")}
                        aria-label={copiedId === "public-invite" ? "Public viewer invite link copied" : "Copy public viewer invite link"}
                      >
                        {copiedId === "public-invite" ? (
                          <Check size={15} strokeWidth={1.5} aria-hidden="true" />
                        ) : (
                          <Link2 size={15} strokeWidth={1.5} aria-hidden="true" />
                        )}
                      </Button>
                    }
                  />
                  <TooltipContent container={portalContainer}>
                    {copiedId === "public-invite" ? "Invite link copied" : "Copy invite link"}
                  </TooltipContent>
                </Tooltip>
              </div>
            </div>
            <p className="sharing-note">
              Anyone with the room code can view this universe read-only.
            </p>
          </div>
        ) : null}

        {!pendingAction && resolvedViewerAccess === "key" && rotatedKey ? (
          <div className="secret-box sharing-card is-sage-accent">
            <div className="sharing-card-head">
              <span className="sharing-label" style={{ color: "var(--accent-sage)" }}>
                New reusable viewer room key
              </span>
            </div>
            <div className="secret-box-row">
              <code className="secret-value secret-value-link" title={rotatedKey}>
                {rotatedKey}
              </code>
              <div className="secret-box-actions">
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="icon"
                        className="secret-action-btn"
                        active={copiedId === "rotated-viewer"}
                        onClick={() => copyValue(rotatedKey, "rotated-viewer", "New viewer room key")}
                        aria-label={copiedId === "rotated-viewer" ? "New viewer room key copied" : "Copy new viewer room key"}
                      >
                        {copiedId === "rotated-viewer" ? (
                          <Check size={15} strokeWidth={1.5} aria-hidden="true" />
                        ) : (
                          <Copy size={15} strokeWidth={1.5} aria-hidden="true" />
                        )}
                      </Button>
                    }
                  />
                  <TooltipContent container={portalContainer}>
                    {copiedId === "rotated-viewer" ? "Copied" : "Copy key"}
                  </TooltipContent>
                </Tooltip>
                {rotatedInviteUrl ? (
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          variant="ghost"
                          size="icon"
                          className="secret-action-btn"
                          active={copiedId === "rotated-viewer-invite"}
                          onClick={() => copyValue(rotatedInviteUrl, "rotated-viewer-invite", "Viewer invite link")}
                          aria-label={copiedId === "rotated-viewer-invite" ? "Viewer invite link copied" : "Copy viewer invite link"}
                        >
                          {copiedId === "rotated-viewer-invite" ? (
                            <Check size={15} strokeWidth={1.5} aria-hidden="true" />
                          ) : (
                            <Link2 size={15} strokeWidth={1.5} aria-hidden="true" />
                          )}
                        </Button>
                      }
                    />
                    <TooltipContent container={portalContainer}>
                      {copiedId === "rotated-viewer-invite" ? "Invite link copied" : "Copy invite link"}
                    </TooltipContent>
                  </Tooltip>
                ) : null}
              </div>
            </div>
            <p className="sharing-note">
              Shown once — save this key now. Older viewer keys and active viewer sessions stop working immediately.
            </p>
          </div>
        ) : null}

        {isLiveMode ? (
          <div className="sharing-status-block">
            <div className="sharing-card-head">
              <span className="sharing-label">Viewer access</span>
              <span
                className={`sharing-pill ${
                  resolvedViewerAccess === "public"
                    ? "is-sky"
                    : resolvedViewerAccess === "off"
                      ? "is-rose"
                      : resolvedViewerAccess === "unknown"
                        ? "is-amber"
                        : "is-sage"
                }`}
              >
                {viewerAccessLabel}
              </span>
            </div>
            <p className="sharing-note is-muted">
              {liveNotice}
            </p>
          </div>
        ) : showMockGrantPreview ? (
          <div>
            <div className="field-label">
              <span>Active browser sessions (7-day)</span>
              <span className="mono" style={{ fontSize: 10.5, color: "var(--ink-caption)" }}>
                {activeCount} / {LIMITS.MAX_GRANTS} · {viewerCount} / {LIMITS.MAX_VIEWERS} viewers
              </span>
            </div>
            <p className="inline-hint" style={{ marginTop: 0, marginBottom: 10 }}>
              Mock preview of 7-day expiring browser sessions (sample room keys shown only in sandbox). The live API never returns stored keys, verifiers, or a session list after one-time issuance or rotation.
            </p>
            <div className="meter-track" style={{ marginBottom: 12 }}>
              <div
                className="meter-fill sage"
                style={{ width: `${Math.min(100, (activeCount / LIMITS.MAX_GRANTS) * 100)}%` }}
              />
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {grants.length === 0 ? (
                <p className="inline-hint" style={{ marginTop: 0 }}>No browser session records loaded.</p>
              ) : (
                grants.map((grant) => {
                  const isRevealed = revealedIds.has(grant.id);
                  const isRevoked = Boolean(grant.revoked);
                  const sessionLabel = grant.label || (grant.role === "owner" ? "Editor (owner) session" : "Viewer session");
                  return (
                    <div
                      key={grant.id}
                      className="grant-card"
                      style={isRevoked ? { opacity: 0.62 } : undefined}
                    >
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                          <span className={`pill-dot ${grant.role === "owner" ? "iris" : "sky"}`} aria-hidden="true" />
                          <span style={{ fontSize: 12.5, fontWeight: 500, color: "var(--ink-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {sessionLabel}
                          </span>
                        </div>
                        <span className="tree-badge">
                          {isRevoked ? "Revoked" : grant.role === "owner" ? "Editor (owner)" : "Viewer"}
                        </span>
                      </div>

                      {grant.key ? (
                        <div className="secret-box-row">
                          <span className="mono" style={{ fontSize: 11.5, color: "var(--ink-secondary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}>
                            {isRevealed ? grant.key : maskSecret(grant.key)}
                          </span>
                          <div style={{ display: "inline-flex", gap: 4 }}>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={isRevealed ? `Hide sandbox sample room key for ${sessionLabel}` : `Reveal sandbox sample room key for ${sessionLabel}`}
                              onClick={() => toggleReveal(grant.id)}
                              style={{ width: 26, height: 26 }}
                            >
                              {isRevealed ? (
                                <EyeOff size={13} strokeWidth={1.5} aria-hidden="true" />
                              ) : (
                                <Eye size={13} strokeWidth={1.5} aria-hidden="true" />
                              )}
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Copy sandbox sample room key for ${sessionLabel}`}
                              onClick={() => copyValue(grant.key, `grant-${grant.id}`, "Sandbox sample room key")}
                              style={{ width: 26, height: 26 }}
                            >
                              {copiedId === `grant-${grant.id}` ? (
                                <Check size={13} strokeWidth={1.75} aria-hidden="true" />
                              ) : (
                                <Copy size={13} strokeWidth={1.5} aria-hidden="true" />
                              )}
                            </Button>
                          </div>
                        </div>
                      ) : null}

                      <div className="mono" style={{ fontSize: 10.5, color: "var(--ink-caption)" }}>
                        Created {grant.createdAt || "—"} · Last used {grant.lastUsed || "—"}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        ) : null}

        {statusMessage ? (
          <p className="sharing-feedback is-ok" role="status">
            {statusMessage}
          </p>
        ) : null}

        {actionError ? (
          <p className="entry-error" role="alert" style={{ margin: 0 }}>{actionError}</p>
        ) : null}

        {canManageAccess ? (
          <>
            <div className="pop-sep sharing-sep" />

            <div className="sharing-section">
              <span className="rail-kicker">Viewer access controls</span>
              {resolvedViewerAccess === "unknown" ? (
                <Button size="sm" className="sharing-full-btn" disabled={busy} onClick={() => handleViewerAction("refresh")}>
                  {pendingAction === "refresh" ? "Checking…" : "Check viewer access"}
                </Button>
              ) : null}
              <div className="sharing-action-grid">
                <Button
                  size="sm"
                  className="sharing-grid-btn"
                  onClick={() => handleViewerAction("rotate")}
                  disabled={!canChangeAccess || Boolean(confirmation)}
                >
                  <RefreshCw size={13} strokeWidth={1.5} aria-hidden="true" />
                  <span>{pendingAction === "rotate" ? "Rotating…" : "Rotate key"}</span>
                </Button>

                <Button
                  ref={makePublicBtnRef}
                  size="sm"
                  className="sharing-grid-btn"
                  onClick={() => setConfirmation("public")}
                  disabled={!canChangeAccess || Boolean(confirmation) || resolvedViewerAccess === "public"}
                >
                  <Globe size={13} strokeWidth={1.5} aria-hidden="true" />
                  <span>{pendingAction === "public" ? "Updating…" : "Make public"}</span>
                </Button>
              </div>

              <Button
                ref={revokeBtnRef}
                variant="danger"
                size="sm"
                className="sharing-full-btn"
                onClick={() => setConfirmation("revoke")}
                disabled={!canChangeAccess || Boolean(confirmation)}
              >
                {pendingAction === "revoke" ? "Revoking…" : "Revoke viewer access"}
              </Button>

              {confirmation ? (
                <div
                  className="secret-box sharing-confirm-box"
                  role="group"
                  aria-label="Confirm viewer access change"
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      event.preventDefault();
                      event.stopPropagation();
                      cancelConfirmation();
                    }
                  }}
                >
                  <p role="alert" className="sharing-note">
                    {confirmation === "public"
                      ? PUBLIC_ACCESS_WARNING
                      : "All viewer sessions will end and existing viewer links will stop working."}
                  </p>
                  <div className="sharing-confirm-actions">
                    <Button ref={cancelConfirmRef} size="sm" variant="ghost" onClick={cancelConfirmation}>Cancel</Button>
                    <Button size="sm" variant="danger" onClick={() => handleViewerAction(confirmation)}>
                      {confirmation === "public" ? "Confirm public access" : "Confirm revoke"}
                    </Button>
                  </div>
                </div>
              ) : null}

              <p className="sharing-footnote">
                Changing viewer access ends all current viewer sessions. Lost your Editor (owner) key? Use <strong>Recover Access</strong> on the Entry screen.
              </p>
            </div>

            <div className="pop-sep sharing-sep" />

            <div className="secret-box sharing-card is-danger-zone">
              <div className="sharing-danger-head">
                <ShieldAlert size={15} strokeWidth={1.5} aria-hidden="true" />
                <span>Danger zone — Delete universe</span>
              </div>
              {deleteUnsavedWarning ? (
                <p className="entry-error" role="status" style={{ margin: 0 }}>
                  {deleteUnsavedWarning}
                </p>
              ) : null}
              <p className="sharing-note">
                Permanently deletes this universe and all galaxies, star systems, stars, and connections inside it, and signs out every device. Type{" "}
                <strong style={{ color: "var(--ink-primary)" }}>{universeName}</strong> to confirm.
              </p>
              <form
                className="sharing-danger-controls"
                onSubmit={(event) => {
                  event.preventDefault();
                  handleDelete();
                }}
              >
                <input
                  className="input"
                  value={deleteConfirmName}
                  onChange={(event) => setDeleteConfirmName(event.target.value)}
                  placeholder={universeName}
                  aria-label="Type universe name to confirm deletion"
                />
                <Button
                  type="submit"
                  variant="danger"
                  size="sm"
                  className="sharing-full-btn"
                  disabled={!canDelete}
                >
                  <Trash2 size={13} strokeWidth={1.5} aria-hidden="true" />
                  <span>{deleting ? "Deleting…" : "Delete universe"}</span>
                </Button>
              </form>
            </div>
          </>
        ) : (
          <div className="sharing-status-block">
            <p className="sharing-note is-muted">
              Only the Editor (owner) can rotate the viewer room key, change viewer access, or delete this universe.
            </p>
          </div>
        )}
      </DrawerPopup>
    </Drawer>
  );
}
