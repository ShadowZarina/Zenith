import { useEffect, useRef, useState } from "react";
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { LIMITS, formatRoomCode } from "../../api/index.js";
import { Button, Drawer, DrawerPopup } from "../../components/ui/index.js";

function maskSecret(value) {
  if (!value) return "••••••••••••";
  return `${value.slice(0, 6)}${"•".repeat(Math.max(8, value.length - 6))}`;
}

export function getDrawerResetState() {
  return {
    revealedIds: new Set(),
    copiedId: null,
    rotatedKey: "",
    confirmRevoke: false,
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

export function SharingDrawer({
  open = false,
  onOpenChange,
  universe = null,
  grants = [],
  mode = "sandbox",
  canManageAccess = false,
  onRotateViewerKey,
  onDeleteUniverse,
  onCopy,
  portalContainer,
}) {
  const [revealedIds, setRevealedIds] = useState(() => new Set());
  const [copiedId, setCopiedId] = useState(null);
  const [rotatedKey, setRotatedKey] = useState("");
  const [rotating, setRotating] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [deleteConfirmName, setDeleteConfirmName] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState("");
  const copyTimerRef = useRef(null);
  const openGenRef = useRef(0);
  const mountedRef = useRef(true);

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
      setConfirmRevoke(reset.confirmRevoke);
      setDeleteConfirmName(reset.deleteConfirmName);
      setActionError(reset.actionError);
    }
  }, [open]);

  const { activeCount, viewerCount } = summarizeActiveSessions(grants);
  const formattedRoomCode = formatRoomCode(universe?.roomCode);
  const universeName = universe?.name ?? "";
  const canDelete = Boolean(canManageAccess && universeName && deleteConfirmName === universeName && !deleting);

  async function copyValue(value, id, label) {
    if (!value) return;
    const requestGen = openGenRef.current;
    try {
      if (onCopy) {
        await onCopy(value, label);
      } else if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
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

  async function handleRotate() {
    if (!canManageAccess || rotating) return;
    const requestGen = openGenRef.current;
    setActionError("");
    setRotating(true);
    try {
      const result = await onRotateViewerKey?.("rotate");
      if (!mountedRef.current || requestGen !== openGenRef.current) return;
      if (result?.viewerKey) {
        setRotatedKey(result.viewerKey);
      }
      setConfirmRevoke(false);
    } catch (error) {
      if (!mountedRef.current || requestGen !== openGenRef.current) return;
      setActionError(error?.message || "Could not rotate viewer key.");
    } finally {
      if (mountedRef.current) {
        setRotating(false);
      }
    }
  }

  async function handleConfirmRevoke() {
    if (!canManageAccess || revoking) return;
    const requestGen = openGenRef.current;
    setActionError("");
    setRevoking(true);
    try {
      await onRotateViewerKey?.("revoke");
      if (!mountedRef.current || requestGen !== openGenRef.current) return;
      setRotatedKey("");
      setConfirmRevoke(false);
    } catch (error) {
      if (!mountedRef.current || requestGen !== openGenRef.current) return;
      setActionError(error?.message || "Could not revoke viewer access.");
    } finally {
      if (mountedRef.current) {
        setRevoking(false);
      }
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
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerPopup
        side="right"
        title="Sharing & Keys"
        description={
          canManageAccess
            ? "Room code, active 7-day browser sessions, reusable key rotation, and deletion controls."
            : "Read-only room access summary."
        }
        container={portalContainer}
      >
        <div className="secret-box">
          <div className="field-label" style={{ marginBottom: 0 }}>
            <span>Room code</span>
            <span className="mono" style={{ fontSize: 10.5, color: "var(--ink-caption)" }}>
              {mode}
            </span>
          </div>
          <div className="secret-box-row">
            <span className="secret-value" style={{ fontSize: 15, letterSpacing: "0.1em" }}>
              {formattedRoomCode || "—"}
            </span>
            <Button
              size="sm"
              onClick={() => copyValue(formattedRoomCode, "room-code", "Room code")}
              disabled={!formattedRoomCode}
            >
              {copiedId === "room-code" ? (
                <>
                  <Check size={13} strokeWidth={1.75} aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy size={13} strokeWidth={1.5} aria-hidden="true" />
                  <span>Copy</span>
                </>
              )}
            </Button>
          </div>
        </div>

        <div>
          <div className="field-label">
            <span>Active browser sessions (7-day)</span>
            <span className="mono" style={{ fontSize: 10.5, color: "var(--ink-caption)" }}>
              {activeCount} / {LIMITS.MAX_GRANTS} · {viewerCount} / {LIMITS.MAX_VIEWERS} viewers
            </span>
          </div>
          <p className="inline-hint" style={{ marginTop: 0, marginBottom: 8 }}>
            Mock preview of 7-day expiring browser sessions (demo room keys shown only in sandbox). The live API never returns stored keys, verifiers, or a session list after one-time issuance or rotation.
          </p>
          <div className="meter-track" style={{ marginBottom: 10 }}>
            <div
              className="meter-fill sage"
              style={{ width: `${Math.min(100, (activeCount / LIMITS.MAX_GRANTS) * 100)}%` }}
            />
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {grants.length === 0 ? (
              <p className="inline-hint" style={{ marginTop: 0 }}>No browser session records loaded.</p>
            ) : (
              grants.map((grant) => {
                const isRevealed = revealedIds.has(grant.id);
                const isRevoked = Boolean(grant.revoked);
                const sessionLabel = grant.label || (grant.role === "owner" ? "Owner session" : "Viewer session");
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
                        {isRevoked ? "Revoked" : grant.role === "owner" ? "Owner" : "Viewer"}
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
                            aria-label={isRevealed ? `Hide mock demo room key for ${sessionLabel}` : `Reveal mock demo room key for ${sessionLabel}`}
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
                            aria-label={`Copy mock demo room key for ${sessionLabel}`}
                            onClick={() => copyValue(grant.key, `grant-${grant.id}`, "Mock demo room key")}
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

        {rotatedKey ? (
          <div className="secret-box" style={{ borderColor: "var(--accent-sage-line)" }}>
            <div className="field-label" style={{ marginBottom: 0 }}>
              <span style={{ color: "var(--accent-sage)" }}>New reusable viewer room key issued</span>
            </div>
            <div className="secret-box-row">
              <span className="secret-value">{rotatedKey}</span>
              <Button
                size="sm"
                onClick={() => copyValue(rotatedKey, "rotated-viewer", "New viewer key")}
              >
                {copiedId === "rotated-viewer" ? "Copied" : "Copy"}
              </Button>
            </div>
            <p className="inline-hint" style={{ marginTop: 0 }}>
              Save this reusable room key now — older viewer keys stop working and all active viewer browser sessions are invalidated immediately.
            </p>
          </div>
        ) : null}

        {actionError ? (
          <p className="entry-error" role="alert" style={{ margin: 0 }}>{actionError}</p>
        ) : null}

        {canManageAccess ? (
          <>
            <div className="pop-sep" style={{ margin: "2px 0" }} />

            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <span className="rail-kicker">Viewer room key controls</span>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                <Button size="sm" onClick={handleRotate} disabled={rotating || revoking}>
                  <RefreshCw size={13} strokeWidth={1.5} aria-hidden="true" />
                  <span>{rotating ? "Rotating…" : "Rotate viewer key"}</span>
                </Button>

                {!confirmRevoke ? (
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => setConfirmRevoke(true)}
                    disabled={rotating || revoking}
                  >
                    Revoke viewer access
                  </Button>
                ) : (
                  <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={handleConfirmRevoke}
                      disabled={revoking}
                    >
                      {revoking ? "Revoking…" : "Confirm revoke"}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setConfirmRevoke(false)}
                      disabled={revoking}
                    >
                      Cancel
                    </Button>
                  </div>
                )}
              </div>

              <p className="inline-hint" style={{ marginTop: 0 }}>
                Rotating or revoking the reusable <strong>viewer room key</strong> immediately invalidates all 7-day viewer browser sessions. Lost the owner room key? Use <strong>Recover Access</strong> on the Entry screen with your recovery code or password.
              </p>
            </div>

            <div className="pop-sep" style={{ margin: "2px 0" }} />

            <div
              className="secret-box"
              style={{ borderColor: "var(--accent-rose-line)", background: "rgba(223, 157, 168, 0.05)", gap: 10 }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 7, color: "var(--accent-rose)" }}>
                <ShieldAlert size={15} strokeWidth={1.5} aria-hidden="true" />
                <span style={{ fontSize: 12.5, fontWeight: 600 }}>Danger zone — Delete universe (202)</span>
              </div>
              <p className="inline-hint" style={{ marginTop: 0, lineHeight: 1.45 }}>
                Schedules permanent asynchronous deletion and ends all active browser sessions. Type{" "}
                <strong style={{ color: "var(--ink-primary)" }}>{universeName}</strong> to confirm.
              </p>
              <input
                className="input"
                value={deleteConfirmName}
                onChange={(event) => setDeleteConfirmName(event.target.value)}
                placeholder={universeName}
                aria-label="Type universe name to confirm deletion"
              />
              <Button
                variant="danger"
                size="sm"
                disabled={!canDelete}
                onClick={handleDelete}
              >
                <Trash2 size={13} strokeWidth={1.5} aria-hidden="true" />
                <span>{deleting ? "Deleting…" : "Delete universe (202)"}</span>
              </Button>
            </div>
          </>
        ) : (
          <div className="secret-box">
            <p className="inline-hint" style={{ marginTop: 0, lineHeight: 1.5, color: "var(--ink-secondary)" }}>
              Only the universe owner can rotate room keys or delete this room.
            </p>
          </div>
        )}
      </DrawerPopup>
    </Drawer>
  );
}
