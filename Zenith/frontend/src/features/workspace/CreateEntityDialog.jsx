import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { LIMITS } from "../../api/index.js";
import { Button, Dialog, DialogPopup } from "../../components/ui/index.js";
import { SWATCH_META } from "./constants.js";

export function CreateEntityDialog({
  open = false,
  kind = "star",
  onOpenChange,
  galaxies = [],
  activeGalaxyId = null,
  counts = null,
  onSubmit,
  portalContainer,
}) {
  const [name, setName] = useState("");
  const [galaxyId, setGalaxyId] = useState(activeGalaxyId ?? galaxies[0]?.id ?? "");
  const [color, setColor] = useState("iris");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const openGenRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      openGenRef.current += 1;
    };
  }, []);

  useEffect(() => {
    openGenRef.current += 1;
    setSubmitting(false);
    if (open) {
      setName("");
      setGalaxyId(activeGalaxyId ?? galaxies[0]?.id ?? "");
      setColor("iris");
      setError("");
    }
    // Reset only when dialog opens or switches entity kind so background activeGalaxyId or parent array churn never wipes drafts or resets submitting.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, kind]);

  const effectiveKind = kind ?? "star";
  const title = effectiveKind === "galaxy"
    ? "Create galaxy"
    : effectiveKind === "system"
      ? "Create star system"
      : "Add star";

  const description = effectiveKind === "galaxy"
    ? "Creates a default General star system (rev 0) automatically."
    : effectiveKind === "system"
      ? "Adds an empty star system (rev 0) inside the selected galaxy."
      : "Places a new star inside the active star system.";

  const limitMessage = (() => {
    if (!counts) return "";
    if (effectiveKind === "galaxy") {
      if (counts.galaxies >= LIMITS.MAX_GALAXIES) {
        return `Galaxy limit reached (${counts.galaxies} / ${LIMITS.MAX_GALAXIES}).`;
      }
      if (counts.systems >= LIMITS.MAX_SYSTEMS) {
        return `System limit reached (${counts.systems} / ${LIMITS.MAX_SYSTEMS}) — a new galaxy needs 1 slot for General.`;
      }
    }
    if (effectiveKind === "system" && counts.systems >= LIMITS.MAX_SYSTEMS) {
      return `Star system limit reached (${counts.systems} / ${LIMITS.MAX_SYSTEMS}).`;
    }
    if (effectiveKind === "star" && counts.starsInActiveSystem >= LIMITS.MAX_STARS_PER_SYSTEM) {
      return `Star limit reached for this system (${counts.starsInActiveSystem} / ${LIMITS.MAX_STARS_PER_SYSTEM}).`;
    }
    return "";
  })();

  function handleDialogOpenChange(nextOpen) {
    if (!nextOpen && submitting) return;
    onOpenChange?.(nextOpen);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting) return;
    if (limitMessage) {
      setError(limitMessage);
      return;
    }
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Enter a name before creating.");
      return;
    }
    if (trimmed.length > LIMITS.MAX_NAME_LENGTH) {
      setError(`Name must be ${LIMITS.MAX_NAME_LENGTH} characters or fewer.`);
      return;
    }
    if (effectiveKind === "system" && !galaxyId) {
      setError("Choose a parent galaxy.");
      return;
    }

    const payload = effectiveKind === "galaxy"
      ? { kind: "galaxy", name: trimmed }
      : effectiveKind === "system"
        ? { kind: "system", name: trimmed, galaxyId }
        : { kind: "star", name: trimmed, color };

    const requestGen = openGenRef.current;
    setError("");
    setSubmitting(true);
    try {
      await onSubmit?.(payload);
      if (!mountedRef.current || requestGen !== openGenRef.current) return;
      setSubmitting(false);
      onOpenChange?.(false);
    } catch (err) {
      if (!mountedRef.current || requestGen !== openGenRef.current) return;
      setSubmitting(false);
      setError(err?.message || "Could not create. Please try again.");
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
      <DialogPopup
        title={title}
        description={description}
        showClose={!submitting}
        container={portalContainer}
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
              form="create-entity-form"
              disabled={Boolean(limitMessage) || submitting}
            >
              {submitting ? "Creating…" : title}
            </Button>
          </>
        )}
      >
        <form
          id="create-entity-form"
          onSubmit={handleSubmit}
          style={{ display: "flex", flexDirection: "column", gap: 14 }}
        >
          {limitMessage ? (
            <p className="entry-error" role="alert" style={{ margin: 0 }}>{limitMessage}</p>
          ) : null}

          <div>
            <div className="field-label">
              <label htmlFor="create-entity-name">Name</label>
              <span className="mono" style={{ fontSize: 10.5, color: "var(--ink-caption)" }}>
                {name.trim().length}/{LIMITS.MAX_NAME_LENGTH}
              </span>
            </div>
            <input
              id="create-entity-name"
              className="input"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (error) setError("");
              }}
              maxLength={LIMITS.MAX_NAME_LENGTH}
              disabled={submitting}
              placeholder={
                effectiveKind === "galaxy"
                  ? "e.g., Research labs"
                  : effectiveKind === "system"
                    ? "e.g., Optics notes"
                    : "e.g., First draft"
              }
              autoFocus
            />
            {error ? <p className="inline-err" role="alert">{error}</p> : null}
          </div>

          {effectiveKind === "system" ? (
            <div>
              <div className="field-label">
                <label htmlFor="create-entity-galaxy">Parent galaxy</label>
              </div>
              <select
                id="create-entity-galaxy"
                className="input"
                value={galaxyId}
                disabled={submitting}
                onChange={(event) => setGalaxyId(event.target.value)}
              >
                {galaxies.map((galaxy) => (
                  <option key={galaxy.id} value={galaxy.id}>
                    {galaxy.name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          {effectiveKind === "star" ? (
            <div>
              <div className="field-label">
                <span>Initial swatch</span>
                <span className="mono" style={{ fontSize: 10.5, color: "var(--ink-caption)" }}>
                  {color}
                </span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                {SWATCH_META.map((swatch) => {
                  const isSelected = color === swatch.id;
                  return (
                    <button
                      key={swatch.id}
                      type="button"
                      className="color-swatch-box"
                      aria-pressed={isSelected}
                      aria-label={`${swatch.label} swatch`}
                      disabled={submitting}
                      onClick={() => setColor(swatch.id)}
                      style={{
                        background: swatch.hex,
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        border: isSelected
                          ? "1.5px solid var(--ink-primary)"
                          : "1px solid rgba(255, 255, 255, 0.16)",
                        boxShadow: isSelected ? "0 0 0 2px var(--bg-elevated), 0 0 0 3.5px var(--accent-iris)" : "none",
                        opacity: submitting ? 0.6 : 1,
                        cursor: submitting ? "not-allowed" : "pointer",
                      }}
                    >
                      {isSelected ? (
                        <Check size={12} strokeWidth={2.5} color="#141520" aria-hidden="true" />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </form>
      </DialogPopup>
    </Dialog>
  );
}
