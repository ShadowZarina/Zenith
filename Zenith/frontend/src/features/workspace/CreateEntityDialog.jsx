import { useEffect, useState } from "react";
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

  useEffect(() => {
    if (open) {
      setName("");
      setGalaxyId(activeGalaxyId ?? galaxies[0]?.id ?? "");
      setColor("iris");
      setError("");
    }
    // Reset only when dialog opens or switches entity kind so parent array churn never wipes drafts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, kind, activeGalaxyId]);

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

  function handleSubmit(event) {
    event.preventDefault();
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

    onSubmit?.(payload);
    onOpenChange?.(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup
        title={title}
        description={description}
        container={portalContainer}
        footer={(
          <>
            <Button size="sm" variant="ghost" onClick={() => onOpenChange?.(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              type="submit"
              form="create-entity-form"
              disabled={Boolean(limitMessage)}
            >
              {title}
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
                        cursor: "pointer",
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
