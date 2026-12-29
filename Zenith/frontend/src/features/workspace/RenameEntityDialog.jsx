import { useEffect, useRef, useState } from "react";
import { LIMITS } from "../../api/index.js";
import { Button, Dialog, DialogPopup } from "../../components/ui/index.js";

export const RENAME_CHAR_COUNT_THRESHOLD = 100;

function prefersReducedMotion() {
  return (
    typeof window !== "undefined"
    && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Computes derived labels, validation feedback, character-counter visibility,
 * and submit button state for `RenameEntityDialog`.
 *
 * @param {object} [input]
 * @param {"universe" | "galaxy" | "system"} [input.kind]
 * @param {string} [input.currentName]
 * @param {string} [input.draftName]
 * @param {boolean} [input.submitting]
 * @param {string} [input.serverError]
 */
export function getRenameEntityDialogModel({
  kind = "galaxy",
  currentName = "",
  draftName = "",
  submitting = false,
  serverError = "",
} = {}) {
  const effectiveKind = kind === "universe" || kind === "system" ? kind : "galaxy";
  const title = effectiveKind === "universe"
    ? "Rename universe"
    : effectiveKind === "system"
      ? "Rename star system"
      : "Rename galaxy";

  const description = effectiveKind === "universe"
    ? "Updates the universe name shown in the header and Wayfinder."
    : effectiveKind === "system"
      ? "Updates this star system’s name while keeping its stars, links, and revision intact."
      : "Updates this galaxy’s name without changing its star systems.";

  const placeholder = effectiveKind === "universe"
    ? "e.g., Field observatory"
    : effectiveKind === "system"
      ? "e.g., Optics notes"
      : "e.g., Research labs";

  const initialTrimmed = typeof currentName === "string" ? currentName.trim() : "";
  const rawDraft = typeof draftName === "string" ? draftName : "";
  const trimmedName = rawDraft.trim();
  const trimmedLength = trimmedName.length;
  const isEmpty = trimmedLength === 0;
  const isWhitespaceOnly = rawDraft.length > 0 && isEmpty;
  const isTooLong = trimmedLength > LIMITS.MAX_NAME_LENGTH;
  const isUnchanged = !isEmpty && trimmedName === initialTrimmed;

  const validationError = isTooLong
    ? `Name must be ${LIMITS.MAX_NAME_LENGTH} characters or fewer.`
    : isWhitespaceOnly
      ? "Enter a name before saving."
      : "";

  const activeError = serverError || validationError;
  const showCharCount = trimmedLength >= RENAME_CHAR_COUNT_THRESHOLD
    || rawDraft.length >= RENAME_CHAR_COUNT_THRESHOLD;
  const charCountTone = isTooLong
    ? "var(--accent-rose)"
    : trimmedLength >= LIMITS.MAX_NAME_LENGTH - 10
      ? "var(--accent-amber)"
      : "var(--ink-caption)";

  const canSubmit = !submitting && !isEmpty && !isTooLong && !isUnchanged;

  return {
    kind: effectiveKind,
    title,
    description,
    placeholder,
    initialTrimmed,
    trimmedName,
    trimmedLength,
    isEmpty,
    isTooLong,
    isUnchanged,
    showCharCount,
    charCountText: `${trimmedLength}/${LIMITS.MAX_NAME_LENGTH}`,
    charCountTone,
    activeError,
    canSubmit,
    submitLabel: submitting ? "Saving…" : "Save",
    ariaBusy: Boolean(submitting),
  };
}

export function RenameEntityDialog({
  open = false,
  kind = "galaxy",
  entityId = null,
  currentName = "",
  onOpenChange,
  onSubmit,
  portalContainer,
}) {
  const [name, setName] = useState(() => (typeof currentName === "string" ? currentName.trim() : ""));
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [shaking, setShaking] = useState(false);
  const inputRef = useRef(null);
  const shakeTimerRef = useRef(null);
  const openGenRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      openGenRef.current += 1;
      if (shakeTimerRef.current) clearTimeout(shakeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    openGenRef.current += 1;
    setSubmitting(false);
    setShaking(false);
    if (open) {
      const prefilled = typeof currentName === "string" ? currentName.trim() : "";
      setName(prefilled);
      setError("");
      const frame = requestAnimationFrame(() => {
        if (!mountedRef.current) return;
        inputRef.current?.focus();
        inputRef.current?.select?.();
      });
      return () => cancelAnimationFrame(frame);
    }
    return undefined;
    // Reset only when dialog opens or switches target entity so live background echoes never clobber an active draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, kind, entityId]);

  function triggerShake() {
    if (prefersReducedMotion()) return;
    if (shakeTimerRef.current) clearTimeout(shakeTimerRef.current);
    setShaking(false);
    requestAnimationFrame(() => {
      if (!mountedRef.current) return;
      setShaking(true);
      shakeTimerRef.current = setTimeout(() => {
        if (mountedRef.current) setShaking(false);
      }, 340);
    });
  }

  const model = getRenameEntityDialogModel({
    kind,
    currentName,
    draftName: name,
    submitting,
    serverError: error,
  });

  function handleDialogOpenChange(nextOpen) {
    if (!nextOpen && submitting) {
      triggerShake();
      return;
    }
    onOpenChange?.(nextOpen);
  }

  function handleInputKeyDown(event) {
    if (event.key !== "Enter" || submitting) return;
    if (model.isEmpty) {
      event.preventDefault();
      setError("Enter a name before saving.");
      triggerShake();
      return;
    }
    if (model.isTooLong) {
      event.preventDefault();
      setError(`Name must be ${LIMITS.MAX_NAME_LENGTH} characters or fewer.`);
      triggerShake();
      return;
    }
    if (model.isUnchanged) {
      event.preventDefault();
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting) return;
    if (model.isEmpty) {
      setError("Enter a name before saving.");
      triggerShake();
      return;
    }
    if (model.isTooLong) {
      setError(`Name must be ${LIMITS.MAX_NAME_LENGTH} characters or fewer.`);
      triggerShake();
      return;
    }
    if (model.isUnchanged) {
      return;
    }

    const requestGen = openGenRef.current;
    setError("");
    setSubmitting(true);
    try {
      await onSubmit?.(model.trimmedName);
      if (!mountedRef.current || requestGen !== openGenRef.current) return;
      setSubmitting(false);
      onOpenChange?.(false);
    } catch (err) {
      if (!mountedRef.current || requestGen !== openGenRef.current) return;
      setSubmitting(false);
      setError(err?.message || "Could not rename. Please try again.");
      triggerShake();
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
      <DialogPopup
        title={model.title}
        description={model.description}
        showClose={!submitting}
        initialFocus={inputRef}
        container={portalContainer}
        className={shaking ? "is-shaking" : ""}
        aria-busy={model.ariaBusy ? "true" : undefined}
        footer={(
          <>
            <Button
              size="sm"
              variant="ghost"
              disabled={submitting}
              onClick={() => handleDialogOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              type="submit"
              form="rename-entity-form"
              disabled={!model.canSubmit}
            >
              {model.submitLabel}
            </Button>
          </>
        )}
      >
        <form
          id="rename-entity-form"
          onSubmit={handleSubmit}
          aria-busy={model.ariaBusy ? "true" : undefined}
          style={{ display: "flex", flexDirection: "column", gap: 14 }}
        >
          <div>
            <div className="field-label">
              <label htmlFor="rename-entity-name">Name</label>
              {model.showCharCount ? (
                <span className="mono" style={{ fontSize: 10.5, color: model.charCountTone }}>
                  {model.charCountText}
                </span>
              ) : null}
            </div>
            <input
              ref={inputRef}
              id="rename-entity-name"
              className="input"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (error) setError("");
              }}
              onKeyDown={handleInputKeyDown}
              disabled={submitting}
              placeholder={model.placeholder}
              aria-invalid={model.activeError ? true : undefined}
              aria-describedby={model.activeError ? "rename-entity-error" : undefined}
              autoComplete="off"
            />
            {model.activeError ? (
              <p id="rename-entity-error" className="inline-err" role="alert">
                {model.activeError}
              </p>
            ) : null}
          </div>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
