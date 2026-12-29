import { Fragment, useEffect, useId, useRef, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Button } from "../../components/ui/index.js";
import {
  ApiClientError,
  ROOM_CODE_LENGTH,
  extractRoomCodeFromText,
  formatRoomCode,
  isValidRoomCode,
  normalizeRoomCode,
  stripRoomCodeMask,
} from "../../api/index.js";

const PIN_PLACEHOLDERS = ["XXX", "XXX"];
const SEGMENT_LENGTH = 3;
const SEGMENT_COUNT = 2;

function splitRoomCode(raw) {
  const clean = stripRoomCodeMask(raw).slice(0, ROOM_CODE_LENGTH);
  return [
    clean.slice(0, SEGMENT_LENGTH),
    clean.slice(SEGMENT_LENGTH, ROOM_CODE_LENGTH),
  ];
}

export function RoomCodeInput({
  segments,
  onChange,
  disabled = false,
  idPrefix,
  describedBy,
  label = "Two-part room code",
  inputRefs,
}) {
  const generatedId = useId();
  const baseId = idPrefix ?? generatedId;
  const fallbackRefs = useRef([null, null]);
  const refs = inputRefs ?? fallbackRefs;

  function focusSegment(index, caret = "end") {
    const el = refs.current[index];
    if (!el) return;
    el.focus();
    const pos = caret === "start" ? 0 : el.value.length;
    try {
      el.setSelectionRange(pos, pos);
    } catch {
      // Ignore if input does not support selection range.
    }
  }

  function handleChange(index, rawValue) {
    const cleaned = stripRoomCodeMask(rawValue);
    if (cleaned.length > SEGMENT_LENGTH) {
      const merged = [
        ...segments.slice(0, index),
        cleaned,
        ...segments.slice(index + 1),
      ].join("");
      const next = splitRoomCode(merged);
      onChange(next);
      const targetIndex = Math.min(
        SEGMENT_COUNT - 1,
        Math.floor(
          Math.max(0, stripRoomCodeMask(merged).length - 1) / SEGMENT_LENGTH,
        ),
      );
      requestAnimationFrame(() => focusSegment(targetIndex, "end"));
      return;
    }

    const next = [...segments];
    next[index] = cleaned.slice(0, SEGMENT_LENGTH);
    onChange(next);

    if (cleaned.length === SEGMENT_LENGTH && index < SEGMENT_COUNT - 1) {
      requestAnimationFrame(() => focusSegment(index + 1, "start"));
    }
  }

  function handlePaste(index, event) {
    const pasted = event.clipboardData?.getData("text") ?? "";
    const cleaned = extractRoomCodeFromText(pasted);
    if (!cleaned) return;
    event.preventDefault();

    let next;
    let focusIdx;
    if (cleaned.length > SEGMENT_LENGTH || index === 0) {
      next = splitRoomCode(cleaned);
      const filledLen = next.join("").length;
      focusIdx =
        filledLen >= ROOM_CODE_LENGTH
          ? SEGMENT_COUNT - 1
          : Math.min(SEGMENT_COUNT - 1, Math.floor(filledLen / SEGMENT_LENGTH));
    } else {
      next = [...segments];
      next[index] = cleaned.slice(0, SEGMENT_LENGTH);
      focusIdx =
        cleaned.length === SEGMENT_LENGTH && index < SEGMENT_COUNT - 1
          ? index + 1
          : index;
    }
    onChange(next);
    const focusCaret =
      cleaned.length === SEGMENT_LENGTH && index < SEGMENT_COUNT - 1
        ? "start"
        : "end";
    requestAnimationFrame(() => focusSegment(focusIdx, focusCaret));
  }

  function handleKeyDown(index, event) {
    const input = event.currentTarget;
    if (event.key === "Backspace" && !segments[index] && index > 0) {
      event.preventDefault();
      focusSegment(index - 1, "end");
      return;
    }
    if (
      event.key === "ArrowLeft" &&
      input.selectionStart === 0 &&
      input.selectionEnd === 0 &&
      index > 0
    ) {
      event.preventDefault();
      focusSegment(index - 1, "end");
      return;
    }
    if (
      event.key === "ArrowRight" &&
      input.selectionStart === input.value.length &&
      input.selectionEnd === input.value.length &&
      index < SEGMENT_COUNT - 1
    ) {
      event.preventDefault();
      focusSegment(index + 1, "start");
    }
  }

  return (
    <div className="pin-group" role="group" aria-label={label}>
      {[0, 1].map((index) => (
        <Fragment key={index}>
          <input
            ref={(el) => {
              refs.current[index] = el;
            }}
            id={`${baseId}-pin-${index}`}
            className="input pin-input"
            type="text"
            inputMode="text"
            autoComplete="off"
            spellCheck={false}
            disabled={disabled}
            placeholder={PIN_PLACEHOLDERS[index]}
            value={segments[index]}
            onChange={(event) => handleChange(index, event.target.value)}
            onPaste={(event) => handlePaste(index, event)}
            onKeyDown={(event) => handleKeyDown(index, event)}
            aria-label={`Room code part ${index + 1} of 2`}
            aria-describedby={describedBy}
          />
          {index < SEGMENT_COUNT - 1 ? (
            <span className="pin-dash" aria-hidden="true">
              -
            </span>
          ) : null}
        </Fragment>
      ))}
    </div>
  );
}

function formatJoinError(err) {
  if (err instanceof ApiClientError) {
    if (err.uncertain)
      return "The join may have succeeded. Check your current session before trying again.";
    if (err.status === 429) {
      if (err.retryAfter != null && err.retryAfter > 0) {
        return `Too many attempts. Try again in ${err.retryAfter} seconds.`;
      }
      return (
        err.message || "Too many attempts. Please wait a moment and try again."
      );
    }
    if (err.status === 401) {
      return "Couldn't join this universe. Double-check the room code and key — or ask the Editor (owner) if viewer access was rotated, revoked, or switched to public.";
    }
    if (err.status === 503) {
      return (
        err.message ||
        "Service temporarily unavailable. Please try again shortly."
      );
    }
    return (
      err.message ||
      "Unable to enter this universe. Please check your credentials."
    );
  }
  return err?.message || "Unable to enter this universe. Please try again.";
}

export function JoinCard({
  onJoin,
  onCheckSession,
  sampleCredentials = null,
  disabled = false,
  pendingInvite = null,
  rejoinPrefill = null,
  onClearInvite,
}) {
  const idPrefix = useId();
  const keyInputId = `${idPrefix}-key`;
  const errorId = `${idPrefix}-error`;
  const roleLabelId = `${idPrefix}-role-label`;

  const pinRefs = useRef([null, null]);
  const keyInputRef = useRef(null);
  const shakeTimerRef = useRef(null);
  const confirmTimerRef = useRef(null);

  const [segments, setSegments] = useState(["", ""]);
  const [role, setRole] = useState("owner");
  const [accessKey, setAccessKey] = useState("");
  const [revealKey, setRevealKey] = useState(false);
  const [error, setError] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [shaking, setShaking] = useState(false);
  const [confirmed, setConfirmed] = useState(false);

  useEffect(() => {
    const prefill = pendingInvite ?? rejoinPrefill;
    if (!prefill?.roomCode) return;
    setRole(pendingInvite ? "viewer" : prefill.role);
    setSegments(splitRoomCode(prefill.roomCode));
    setAccessKey(pendingInvite?.viewerKey || "");
    setRevealKey(false);
    setError("");
    setUncertain(false);
    if (!pendingInvite) keyInputRef.current?.focus();
  }, [pendingInvite, rejoinPrefill]);

  useEffect(() => {
    return () => {
      if (shakeTimerRef.current) clearTimeout(shakeTimerRef.current);
      if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
    };
  }, []);

  function triggerShake() {
    if (shakeTimerRef.current) clearTimeout(shakeTimerRef.current);
    setShaking(false);
    requestAnimationFrame(() => {
      setShaking(true);
      shakeTimerRef.current = setTimeout(() => {
        setShaking(false);
      }, 360);
    });
  }

  function fillSample(targetRole) {
    if (!sampleCredentials?.roomCode) return;
    const keyValue =
      targetRole === "owner"
        ? sampleCredentials.ownerKey
        : sampleCredentials.viewerKey;
    if (!keyValue) return;
    setSegments(splitRoomCode(sampleCredentials.roomCode));
    setRole(targetRole);
    setAccessKey(keyValue);
    setError("");
    requestAnimationFrame(() => keyInputRef.current?.focus());
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting || disabled) return;

    const roomCode = normalizeRoomCode(segments.join(""));
    if (!isValidRoomCode(roomCode)) {
      setError("Enter all 6 characters of your room code (XXX-XXX).");
      triggerShake();
      const firstIncomplete = segments.findIndex(
        (part) => part.length < SEGMENT_LENGTH,
      );
      pinRefs.current[firstIncomplete === -1 ? 0 : firstIncomplete]?.focus();
      return;
    }

    const trimmedKey = typeof accessKey === "string" ? accessKey.trim() : "";
    if (role === "owner" && !trimmedKey) {
      setError("Enter your owner key to continue.");
      triggerShake();
      keyInputRef.current?.focus();
      return;
    }

    setError("");
    setUncertain(false);
    setSubmitting(true);
    try {
      const joinResult = await onJoin?.({
        roomCode,
        role,
        key: role === "viewer" ? (trimmedKey ? accessKey : "") : accessKey,
      });
      if (joinResult === null) return;
      onClearInvite?.();
      setConfirmed(true);
      if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = setTimeout(() => setConfirmed(false), 450);
    } catch (err) {
      setUncertain(Boolean(err?.uncertain));
      setError(formatJoinError(err));
      triggerShake();
    } finally {
      setSubmitting(false);
    }
  }

  const formattedSample = sampleCredentials?.roomCode
    ? formatRoomCode(sampleCredentials.roomCode)
    : null;

  return (
    <div
      className={[
        "frame",
        "join-frame",
        shaking ? "is-shaking" : "",
        confirmed ? "is-join-confirmed" : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <form
        className="frame-inner join-panel"
        onSubmit={handleSubmit}
        noValidate
      >
        {pendingInvite?.roomCode ? (
          <div
            role="status"
            style={{
              padding: "9px 11px",
              borderRadius: "var(--radius-sm)",
              border: "1px solid var(--accent-sky-line, var(--border-subtle))",
              background: "var(--accent-sky-dim, rgba(154, 192, 236, 0.08))",
              color: "var(--ink-primary)",
              fontSize: "12px",
              lineHeight: 1.45,
            }}
          >
            {pendingInvite.viewerKey
              ? "Invite link loaded — review and click Join as Viewer to continue."
              : "Public viewer invite loaded — click Join as Viewer to continue."}
          </div>
        ) : null}

        <div>
          <div className="field-label">
            <label htmlFor={`${idPrefix}-pin-0`}>Room code</label>
            <span
              className="mono"
              style={{ fontSize: "10.5px", color: "var(--ink-caption)" }}
            >
              6 chars
            </span>
          </div>
          <RoomCodeInput
            segments={segments}
            onChange={(next) => {
              setSegments(next);
              if (error) setError("");
            }}
            disabled={submitting || disabled}
            idPrefix={idPrefix}
            describedBy={error ? errorId : undefined}
            inputRefs={pinRefs}
          />
        </div>

        <div>
          <div className="field-label">
            <span id={roleLabelId}>Access role</span>
          </div>
          <div className="segmented" role="group" aria-labelledby={roleLabelId}>
            <button
              type="button"
              aria-pressed={role === "owner"}
              disabled={submitting || disabled}
              onClick={() => {
                setRole("owner");
                if (error) setError("");
              }}
            >
              Editor (owner)
            </button>
            <button
              type="button"
              aria-pressed={role === "viewer"}
              disabled={submitting || disabled}
              onClick={() => {
                setRole("viewer");
                if (error) setError("");
              }}
            >
              Viewer (read-only)
            </button>
          </div>
        </div>

        <div>
          <div className="field-label">
            <label htmlFor={keyInputId}>
              {role === "owner" ? "Owner key" : "Viewer key"}
            </label>
          </div>
          <div className="secret-wrap">
            <input
              ref={keyInputRef}
              id={keyInputId}
              className="input"
              type={revealKey ? "text" : "password"}
              autoComplete="off"
              spellCheck={false}
              disabled={submitting || disabled}
              placeholder={
                role === "owner"
                  ? "22-character owner key"
                  : "Leave blank if the universe allows public viewing."
              }
              value={accessKey}
              onChange={(event) => {
                setAccessKey(event.target.value);
                if (error) setError("");
              }}
              aria-describedby={error ? errorId : undefined}
            />
            <button
              type="button"
              className="secret-toggle"
              onClick={() => setRevealKey((prev) => !prev)}
              aria-label={revealKey ? "Hide access key" : "Reveal access key"}
              aria-pressed={revealKey}
              disabled={submitting || disabled}
            >
              {revealKey ? (
                <EyeOff size={15} strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <Eye size={15} strokeWidth={1.5} aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {error ? (
          <div id={errorId} className="entry-error" role="alert">
            {error}
          </div>
        ) : null}
        {uncertain && onCheckSession ? (
          <Button
            type="button"
            disabled={submitting || disabled}
            onClick={onCheckSession}
          >
            Check current session
          </Button>
        ) : null}

        <Button
          type="submit"
          variant="primary"
          disabled={submitting || disabled}
          style={{ height: "40px", width: "100%", fontSize: "13.5px" }}
        >
          {submitting
            ? "Entering…"
            : confirmed
              ? "Unlocked"
              : pendingInvite?.roomCode && role === "viewer"
                ? "Join as Viewer"
                : "Enter Universe"}
        </Button>

        {formattedSample ? (
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "6px",
              paddingTop: "10px",
              borderTop: "1px solid var(--border-subtle)",
              fontSize: "11.5px",
              color: "var(--ink-caption)",
            }}
          >
            <span>
              Mock sample:{" "}
              <span className="mono" style={{ color: "var(--ink-muted)" }}>
                {formattedSample}
              </span>
            </span>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "4px",
              }}
            >
              {sampleCredentials.ownerKey ? (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={submitting || disabled}
                  onClick={() => fillSample("owner")}
                  style={{
                    height: "24px",
                    padding: "0 7px",
                    fontSize: "11.5px",
                    color: "var(--accent-gold)",
                  }}
                >
                  Fill sample owner
                </Button>
              ) : null}
              {sampleCredentials.viewerKey ? (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={submitting || disabled}
                  onClick={() => fillSample("viewer")}
                  style={{
                    height: "24px",
                    padding: "0 7px",
                    fontSize: "11.5px",
                    color: "var(--accent-sky)",
                  }}
                >
                  Fill sample viewer
                </Button>
              ) : null}
            </span>
          </div>
        ) : null}
      </form>
    </div>
  );
}
