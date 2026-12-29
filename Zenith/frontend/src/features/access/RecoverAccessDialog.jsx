import { useEffect, useId, useRef, useState } from "react";
import { AlertTriangle, Eye, EyeOff } from "lucide-react";
import { Button, Dialog, DialogPopup } from "../../components/ui/index.js";
import { ApiClientError, LIMITS, ROOM_CODE_ALPHABET, isValidRoomCode, normalizeRoomCode } from "../../api/index.js";
import { RoomCodeInput } from "./JoinCard.jsx";

export function formatRecoverError(err) {
  if (err instanceof ApiClientError) {
    if (err.status === 429) {
      if (err.retryAfter != null && err.retryAfter > 0) {
        return `Too many attempts. Try again in ${err.retryAfter} seconds.`;
      }
      return err.message || "Too many attempts. Please wait a moment before trying again.";
    }
    if (err.status === 401) {
      return err.message || "Invalid room code or recovery credential.";
    }
    if (err.status === 400) {
      return err.message || "Please check your new recovery settings and try again.";
    }
    if (err.status === 503) {
      return err.message || "Service temporarily unavailable. Please try again shortly.";
    }
    return err.message || "Unable to recover access. Please try again.";
  }
  return err?.message || "Unable to recover access. Please try again.";
}

export function resolveRecoverFailure(err) {
  if (err instanceof ApiClientError && err.uncertain) {
    return {
      uncertain: true,
      error: err.message || "Recovery response was lost after submitting.",
    };
  }
  return {
    uncertain: false,
    error: formatRecoverError(err),
  };
}

const ROOM_CODE_SEGMENT_PATTERN = new RegExp(`^[${ROOM_CODE_ALPHABET}]{3}$`);

export function buildRecoverSubmission({
  segments = ["", ""],
  currentKind = "code",
  currentSecret = "",
  newKind = "code",
  newPassword = "",
  confirmPassword = "",
} = {}) {
  const safeSegments = Array.isArray(segments) ? segments : ["", ""];
  const roomCode = normalizeRoomCode(safeSegments.join(""));
  const firstInvalid = safeSegments.length === 2
    ? safeSegments.findIndex(
      (part) => typeof part !== "string" || !ROOM_CODE_SEGMENT_PATTERN.test(part.toUpperCase()),
    )
    : 0;
  if (!isValidRoomCode(roomCode) || firstInvalid !== -1) {
    return {
      ok: false,
      error: "Enter all 6 characters of your room code (XXX-XXX).",
      focusSegmentIndex: firstInvalid === -1 ? 0 : firstInvalid,
    };
  }

  const missingCurrentSecret = currentKind === "code"
    ? !currentSecret || !currentSecret.trim()
    : !currentSecret;
  if (missingCurrentSecret) {
    return {
      ok: false,
      error: `Enter your current ${currentKind === "code" ? "recovery code" : "recovery password"}.`,
    };
  }

  const recovery = currentKind === "code"
    ? { kind: "code", code: currentSecret }
    : { kind: "password", password: currentSecret };

  let newRecovery = { kind: "code" };
  if (newKind === "password") {
    if (
      newPassword.length < LIMITS.PASSWORD_MIN_LENGTH
      || newPassword.length > LIMITS.PASSWORD_MAX_LENGTH
    ) {
      return {
        ok: false,
        error: `New recovery password must be ${LIMITS.PASSWORD_MIN_LENGTH}–${LIMITS.PASSWORD_MAX_LENGTH} characters (currently ${newPassword.length}).`,
      };
    }
    if (newPassword !== confirmPassword) {
      return {
        ok: false,
        error: "New recovery passwords do not match.",
      };
    }
    if (currentKind === "password" && newPassword === currentSecret) {
      return {
        ok: false,
        error: "Choose a new recovery password different from the current one.",
      };
    }
    newRecovery = { kind: "password", password: newPassword };
  }

  return {
    ok: true,
    payload: { roomCode, recovery, newRecovery },
  };
}

export function RecoverAccessDialog({
  open,
  onOpenChange,
  onRecoverAccess,
  onCheckSession,
  portalContainer,
}) {
  const idPrefix = useId();
  const formId = `${idPrefix}-form`;
  const currentModeLabelId = `${idPrefix}-current-mode`;
  const currentSecretId = `${idPrefix}-current-secret`;
  const newModeLabelId = `${idPrefix}-new-mode`;
  const newPasswordId = `${idPrefix}-new-password`;
  const newPasswordHintId = `${idPrefix}-new-password-hint`;
  const confirmPasswordId = `${idPrefix}-confirm-password`;
  const errorId = `${idPrefix}-error`;

  const prevOpenRef = useRef(false);
  const pinRefs = useRef([null, null]);

  const [segments, setSegments] = useState(["", ""]);
  const [currentKind, setCurrentKind] = useState("code");
  const [currentSecret, setCurrentSecret] = useState("");
  const [revealCurrent, setRevealCurrent] = useState(false);

  const [newKind, setNewKind] = useState("code");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [revealNew, setRevealNew] = useState(false);
  const [revealConfirm, setRevealConfirm] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [uncertain, setUncertain] = useState(false);

  useEffect(() => {
    if (!open) {
      setCurrentSecret("");
      setNewPassword("");
      setConfirmPassword("");
    }
    if (open && !prevOpenRef.current) {
      setSegments(["", ""]);
      setCurrentKind("code");
      setRevealCurrent(false);
      setNewKind("code");
      setRevealNew(false);
      setRevealConfirm(false);
      setSubmitting(false);
      setError("");
      setUncertain(false);
    }
    prevOpenRef.current = open;
  }, [open]);

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting || uncertain) return;

    const submission = buildRecoverSubmission({
      segments,
      currentKind,
      currentSecret,
      newKind,
      newPassword,
      confirmPassword,
    });
    if (!submission.ok) {
      setUncertain(false);
      setError(submission.error);
      if (submission.focusSegmentIndex !== undefined) {
        pinRefs.current[submission.focusSegmentIndex]?.focus();
      }
      return;
    }

    setUncertain(false);
    setError("");
    setSubmitting(true);
    try {
      await onRecoverAccess?.(submission.payload);
      onOpenChange?.(false);
    } catch (err) {
      const failure = resolveRecoverFailure(err);
      setUncertain(failure.uncertain);
      setError(failure.error);
    } finally {
      setSubmitting(false);
    }
  }

  const newPasswordOutOfRange = newKind === "password"
    && newPassword.length > 0
    && (newPassword.length < LIMITS.PASSWORD_MIN_LENGTH || newPassword.length > LIMITS.PASSWORD_MAX_LENGTH);

  return (
    <Dialog open={open} onOpenChange={(nextOpen, details) => {
      if (!nextOpen && submitting) {
        details?.cancel?.();
        return;
      }
      onOpenChange?.(nextOpen);
    }}>
      <DialogPopup
        title="Recover owner access"
        description="Verify your current recovery credential to issue a fresh owner key and rotate recovery access."
        container={portalContainer}
        showClose={!submitting}
        footer={(
          <>
            <Button
              variant="ghost"
              disabled={submitting}
              onClick={() => onOpenChange?.(false)}
            >
              {uncertain ? "Close" : "Cancel"}
            </Button>
            {uncertain ? (
              <Button variant="primary" onClick={() => {
                onOpenChange?.(false);
                onCheckSession?.();
              }}>
                Check current session
              </Button>
            ) : (
              <Button type="submit" form={formId} variant="primary" disabled={submitting}>
                {submitting ? "Recovering…" : "Recover access"}
              </Button>
            )}
          </>
        )}
      >
        <form
          id={formId}
          onSubmit={handleSubmit}
          noValidate
          style={{ display: "flex", flexDirection: "column", gap: "14px" }}
        >
          <div>
            <div className="field-label">
              <label htmlFor={`${idPrefix}-pin-0`}>Room code</label>
              <span className="mono" style={{ fontSize: "10.5px", color: "var(--ink-caption)" }}>
                6 chars
              </span>
            </div>
            <RoomCodeInput
              segments={segments}
              onChange={(next) => {
                setSegments(next);
                if (error && !uncertain) setError("");
              }}
              disabled={submitting}
              idPrefix={idPrefix}
              inputRefs={pinRefs}
            />
          </div>

          <div>
            <div className="field-label">
              <span id={currentModeLabelId}>Current recovery method</span>
            </div>
            <div className="segmented" role="group" aria-labelledby={currentModeLabelId}>
              <button
                type="button"
                aria-pressed={currentKind === "code"}
                disabled={submitting}
                onClick={() => {
                  setCurrentKind("code");
                  if (error && !uncertain) setError("");
                }}
              >
                Recovery code
              </button>
              <button
                type="button"
                aria-pressed={currentKind === "password"}
                disabled={submitting}
                onClick={() => {
                  setCurrentKind("password");
                  if (error && !uncertain) setError("");
                }}
              >
                Recovery password
              </button>
            </div>
          </div>

          <div>
            <div className="field-label">
              <label htmlFor={currentSecretId}>
                {currentKind === "code" ? "Current recovery code" : "Current recovery password"}
              </label>
            </div>
            <div className="secret-wrap">
              <input
                id={currentSecretId}
                className="input"
                type={revealCurrent ? "text" : "password"}
                autoComplete="off"
                spellCheck={false}
                disabled={submitting}
                placeholder={currentKind === "code" ? "22-character recovery code" : "Enter current password"}
                value={currentSecret}
                onChange={(event) => {
                  setCurrentSecret(event.target.value);
                  if (error && !uncertain) setError("");
                }}
              />
              <button
                type="button"
                className="secret-toggle"
                onClick={() => setRevealCurrent((prev) => !prev)}
                aria-label={revealCurrent ? "Hide current credential" : "Reveal current credential"}
                aria-pressed={revealCurrent}
                disabled={submitting}
              >
                {revealCurrent ? (
                  <EyeOff size={15} strokeWidth={1.5} aria-hidden="true" />
                ) : (
                  <Eye size={15} strokeWidth={1.5} aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <div className="pop-sep" style={{ margin: "2px 0" }} />

          <div>
            <div className="field-label">
              <span id={newModeLabelId}>New recovery method</span>
            </div>
            <div className="segmented" role="group" aria-labelledby={newModeLabelId}>
              <button
                type="button"
                aria-pressed={newKind === "code"}
                disabled={submitting}
                onClick={() => {
                  setNewKind("code");
                  if (error && !uncertain) setError("");
                }}
              >
                Generate new code
              </button>
              <button
                type="button"
                aria-pressed={newKind === "password"}
                disabled={submitting}
                onClick={() => {
                  setNewKind("password");
                  if (error && !uncertain) setError("");
                }}
              >
                Set new password
              </button>
            </div>
          </div>

          {newKind === "password" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              <div>
                <div className="field-label">
                  <label htmlFor={newPasswordId}>New recovery password</label>
                  <span
                    id={newPasswordHintId}
                    className="mono"
                    style={{ color: newPasswordOutOfRange ? "var(--accent-rose)" : "var(--ink-caption)" }}
                  >
                    {newPassword.length} / {LIMITS.PASSWORD_MIN_LENGTH}–{LIMITS.PASSWORD_MAX_LENGTH}
                  </span>
                </div>
                <div className="secret-wrap">
                  <input
                    id={newPasswordId}
                    className="input"
                    type={revealNew ? "text" : "password"}
                    autoComplete="new-password"
                    spellCheck={false}
                    disabled={submitting}
                    placeholder="At least 12 characters"
                    value={newPassword}
                    onChange={(event) => {
                      setNewPassword(event.target.value);
                      if (error && !uncertain) setError("");
                    }}
                    aria-describedby={newPasswordHintId}
                  />
                  <button
                    type="button"
                    className="secret-toggle"
                    onClick={() => setRevealNew((prev) => !prev)}
                    aria-label={revealNew ? "Hide new password" : "Reveal new password"}
                    aria-pressed={revealNew}
                    disabled={submitting}
                  >
                    {revealNew ? (
                      <EyeOff size={15} strokeWidth={1.5} aria-hidden="true" />
                    ) : (
                      <Eye size={15} strokeWidth={1.5} aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <div className="field-label">
                  <label htmlFor={confirmPasswordId}>Confirm new password</label>
                </div>
                <div className="secret-wrap">
                  <input
                    id={confirmPasswordId}
                    className="input"
                    type={revealConfirm ? "text" : "password"}
                    autoComplete="new-password"
                    spellCheck={false}
                    disabled={submitting}
                    placeholder="Repeat new recovery password"
                    value={confirmPassword}
                    onChange={(event) => {
                      setConfirmPassword(event.target.value);
                      if (error && !uncertain) setError("");
                    }}
                  />
                  <button
                    type="button"
                    className="secret-toggle"
                    onClick={() => setRevealConfirm((prev) => !prev)}
                    aria-label={revealConfirm ? "Hide confirmation password" : "Reveal confirmation password"}
                    aria-pressed={revealConfirm}
                    disabled={submitting}
                  >
                    {revealConfirm ? (
                      <EyeOff size={15} strokeWidth={1.5} aria-hidden="true" />
                    ) : (
                      <Eye size={15} strokeWidth={1.5} aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <p className="inline-hint" style={{ margin: 0, lineHeight: 1.5, color: "var(--ink-muted)" }}>
              A new one-time owner key and recovery code will appear on the next step after verification succeeds.
            </p>
          )}

          {uncertain ? (
            <div
              id={errorId}
              role="alert"
              style={{
                display: "flex",
                alignItems: "flex-start",
                gap: "9px",
                padding: "10px 12px",
                borderRadius: "var(--radius-sm)",
                border: "1px solid var(--accent-amber-line)",
                background: "var(--accent-amber-dim)",
                color: "var(--accent-amber)",
                fontSize: "12px",
                lineHeight: 1.5,
              }}
            >
              <AlertTriangle size={15} strokeWidth={1.5} style={{ flexShrink: 0, marginTop: "2px" }} aria-hidden="true" />
              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <span>{error}</span>
                <span style={{ color: "var(--ink-secondary)" }}>
                  Recovery may have succeeded. Check your current session before retrying. If recovery succeeded, the old credential has expired and the new keys cannot be shown again.
                </span>
              </div>
            </div>
          ) : error ? (
            <div id={errorId} className="entry-error" role="alert">
              {error}
            </div>
          ) : null}
        </form>
      </DialogPopup>
    </Dialog>
  );
}
