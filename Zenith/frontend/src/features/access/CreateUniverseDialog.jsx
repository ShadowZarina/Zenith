import { useEffect, useId, useRef, useState } from "react";
import { AlertTriangle, Eye, EyeOff } from "lucide-react";
import { Button, Dialog, DialogPopup } from "../../components/ui/index.js";
import { ApiClientError, LIMITS } from "../../api/index.js";

function createAttemptId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function formatCreateError(err) {
  if (err instanceof ApiClientError) {
    if (err.status === 429) {
      if (err.retryAfter != null && err.retryAfter > 0) {
        return `Too many attempts. Try again in ${err.retryAfter} seconds.`;
      }
      return err.message || "Too many attempts. Please wait a moment before trying again.";
    }
    return err.message || "Could not create this universe. Please try again.";
  }
  return err?.message || "Could not create this universe. Please try again.";
}

export function CreateUniverseDialog({
  open,
  onOpenChange,
  onCreateUniverse,
  portalContainer,
}) {
  const idPrefix = useId();
  const formId = `${idPrefix}-form`;
  const nameId = `${idPrefix}-name`;
  const nameHintId = `${idPrefix}-name-hint`;
  const modeLabelId = `${idPrefix}-mode-label`;
  const passwordId = `${idPrefix}-password`;
  const passwordHintId = `${idPrefix}-password-hint`;
  const confirmId = `${idPrefix}-confirm`;
  const errorId = `${idPrefix}-error`;

  const prevOpenRef = useRef(false);

  const [attemptId, setAttemptId] = useState(() => createAttemptId());
  const [name, setName] = useState("");
  const [recoveryKind, setRecoveryKind] = useState("code");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [revealPassword, setRevealPassword] = useState(false);
  const [revealConfirm, setRevealConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [uncertain, setUncertain] = useState(false);

  useEffect(() => {
    if (open && !prevOpenRef.current) {
      setAttemptId(createAttemptId());
      setName("");
      setRecoveryKind("code");
      setPassword("");
      setConfirmPassword("");
      setRevealPassword(false);
      setRevealConfirm(false);
      setSubmitting(false);
      setError("");
      setUncertain(false);
    }
    prevOpenRef.current = open;
  }, [open]);

  function startNewAttempt() {
    setAttemptId(createAttemptId());
    setUncertain(false);
    setError("");
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting) return;

    const trimmedName = name.trim();
    if (!trimmedName || trimmedName.length > LIMITS.MAX_NAME_LENGTH) {
      setError(`Enter a universe name between 1 and ${LIMITS.MAX_NAME_LENGTH} characters.`);
      return;
    }

    let recovery = { kind: "code" };
    if (recoveryKind === "password") {
      // Never trim or silently truncate passwords; measure UTF-16 code units directly.
      if (
        password.length < LIMITS.PASSWORD_MIN_LENGTH
        || password.length > LIMITS.PASSWORD_MAX_LENGTH
      ) {
        setError(
          `Recovery password must be ${LIMITS.PASSWORD_MIN_LENGTH}–${LIMITS.PASSWORD_MAX_LENGTH} characters (currently ${password.length}).`,
        );
        return;
      }
      if (password !== confirmPassword) {
        setError("Recovery passwords do not match.");
        return;
      }
      recovery = { kind: "password", password };
    }

    setError("");
    setSubmitting(true);
    try {
      await onCreateUniverse?.({
        creationAttemptId: attemptId,
        name: trimmedName,
        recovery,
      });
    } catch (err) {
      if (err instanceof ApiClientError && err.uncertain) {
        setUncertain(true);
        setError(
          err.message
          || "The response was lost after submitting. Your universe may already exist — do not start a new attempt automatically.",
        );
      } else {
        setError(formatCreateError(err));
      }
    } finally {
      setSubmitting(false);
    }
  }

  const trimmedLen = name.trim().length;
  const passwordOutOfRange = recoveryKind === "password"
    && password.length > 0
    && (password.length < LIMITS.PASSWORD_MIN_LENGTH || password.length > LIMITS.PASSWORD_MAX_LENGTH);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup
        title="Create a universe"
        description="No account needed. Your room code, owner key, viewer key, and recovery details appear once on the next step."
        container={portalContainer}
        footer={(
          <>
            <Button
              variant="ghost"
              disabled={submitting}
              onClick={() => onOpenChange?.(false)}
            >
              Cancel
            </Button>
            {uncertain ? (
              <Button
                variant="default"
                disabled={submitting}
                onClick={startNewAttempt}
              >
                Start a new attempt
              </Button>
            ) : null}
            <Button
              type="submit"
              form={formId}
              variant="primary"
              disabled={submitting}
            >
              {submitting ? "Creating…" : uncertain ? "Retry same attempt" : "Create universe"}
            </Button>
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
              <label htmlFor={nameId}>Universe name</label>
              <span id={nameHintId} className="mono" style={{ color: "var(--ink-caption)" }}>
                {trimmedLen}/{LIMITS.MAX_NAME_LENGTH}
              </span>
            </div>
            <input
              id={nameId}
              className="input"
              type="text"
              autoComplete="off"
              disabled={submitting}
              placeholder="e.g. Autumn study atlas"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (error && !uncertain) setError("");
              }}
              aria-describedby={nameHintId}
            />
          </div>

          <div>
            <div className="field-label">
              <span id={modeLabelId}>Recovery method</span>
            </div>
            <div className="segmented" role="group" aria-labelledby={modeLabelId}>
              <button
                type="button"
                aria-pressed={recoveryKind === "code"}
                disabled={submitting}
                onClick={() => {
                  setRecoveryKind("code");
                  if (error && !uncertain) setError("");
                }}
              >
                Generated code
              </button>
              <button
                type="button"
                aria-pressed={recoveryKind === "password"}
                disabled={submitting}
                onClick={() => {
                  setRecoveryKind("password");
                  if (error && !uncertain) setError("");
                }}
              >
                Recovery password
              </button>
            </div>
          </div>

          {recoveryKind === "code" ? (
            <p className="inline-hint" style={{ margin: 0, lineHeight: 1.5, color: "var(--ink-muted)" }}>
              We will generate a one-time recovery code alongside your room keys so you can regain owner access later if needed.
            </p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              <div>
                <div className="field-label">
                  <label htmlFor={passwordId}>Recovery password</label>
                  <span
                    id={passwordHintId}
                    className="mono"
                    style={{ color: passwordOutOfRange ? "var(--accent-rose)" : "var(--ink-caption)" }}
                  >
                    {password.length} / {LIMITS.PASSWORD_MIN_LENGTH}–{LIMITS.PASSWORD_MAX_LENGTH}
                  </span>
                </div>
                <div className="secret-wrap">
                  <input
                    id={passwordId}
                    className="input"
                    type={revealPassword ? "text" : "password"}
                    autoComplete="new-password"
                    spellCheck={false}
                    disabled={submitting}
                    placeholder="At least 12 characters"
                    value={password}
                    onChange={(event) => {
                      setPassword(event.target.value);
                      if (error && !uncertain) setError("");
                    }}
                    aria-describedby={passwordHintId}
                  />
                  <button
                    type="button"
                    className="secret-toggle"
                    onClick={() => setRevealPassword((prev) => !prev)}
                    aria-label={revealPassword ? "Hide recovery password" : "Reveal recovery password"}
                    aria-pressed={revealPassword}
                    disabled={submitting}
                  >
                    {revealPassword ? (
                      <EyeOff size={15} strokeWidth={1.5} aria-hidden="true" />
                    ) : (
                      <Eye size={15} strokeWidth={1.5} aria-hidden="true" />
                    )}
                  </button>
                </div>
                <p className="inline-hint">
                  Spaces and symbols are kept exactly as entered.
                </p>
              </div>

              <div>
                <div className="field-label">
                  <label htmlFor={confirmId}>Confirm recovery password</label>
                </div>
                <div className="secret-wrap">
                  <input
                    id={confirmId}
                    className="input"
                    type={revealConfirm ? "text" : "password"}
                    autoComplete="new-password"
                    spellCheck={false}
                    disabled={submitting}
                    placeholder="Repeat recovery password"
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
                  Retrying keeps the same attempt ID so a duplicate room is not silently created. Choose &ldquo;Start a new attempt&rdquo; only if you want a separate universe.
                </span>
                <span className="mono" style={{ fontSize: "10.5px", color: "var(--ink-muted)" }}>
                  Attempt ID: {attemptId}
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
