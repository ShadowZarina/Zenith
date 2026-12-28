import { ArrowRight } from "lucide-react";
import { STAR_COLORS, STAR_COLOR_HEX } from "../../api/types.js";
import { COSMOS_CARD_WIDTH } from "./cosmos-layout.js";

function resolveColorHex(value, index, offset = 0) {
  if (typeof value === "string") {
    return STAR_COLOR_HEX[value] ?? value;
  }
  const fallbackKey = STAR_COLORS[(index + offset) % STAR_COLORS.length];
  return STAR_COLOR_HEX[fallbackKey];
}

function getCardOrigin(element) {
  const host = element?.closest?.(".canvas-wrap");
  if (!element || !host) return { xPct: 50, yPct: 50 };
  const hostRect = host.getBoundingClientRect();
  const cardRect = element.getBoundingClientRect();
  if (hostRect.width <= 0 || hostRect.height <= 0) return { xPct: 50, yPct: 50 };
  const xPct = ((cardRect.left + cardRect.width / 2 - hostRect.left) / hostRect.width) * 100;
  const yPct = ((cardRect.top + cardRect.height / 2 - hostRect.top) / hostRect.height) * 100;
  return {
    xPct: Math.max(0, Math.min(100, xPct)),
    yPct: Math.max(0, Math.min(100, yPct)),
  };
}

/**
 * Draggable template card node for Universe (Galaxy cards) and Galaxy (Star system cards).
 * Intentionally renders zero connection handles — outer layers are cosmetic-layout only.
 */
export function CosmosCardNode({ id, data, selected }) {
  const isSystem = data.kind === "system";
  const colorHex = resolveColorHex(data.color, data.index ?? 0, isSystem ? 1 : 0);
  const badgeText = isSystem ? (data.isDefault ? "DEFAULT" : "SYSTEM") : "GALAXY";
  const actionLabel = isSystem ? "Open" : "Enter";

  function handleEnter(event) {
    event.stopPropagation();
    const cardEl = event.currentTarget.closest?.(".cosmos-card") ?? event.currentTarget;
    data.onEnter?.(id, getCardOrigin(cardEl));
  }

  return (
    <div
      className={`cosmos-card is-flow-card${selected || data.isSelected ? " is-selected" : ""}`}
      style={{ width: `${COSMOS_CARD_WIDTH}px`, cursor: "grab" }}
      data-sprite-slot="medallion"
      data-galaxy-card={!isSystem ? id : undefined}
      data-system-card={isSystem ? id : undefined}
      onDoubleClick={handleEnter}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          handleEnter(event);
        } else if (event.key === " ") {
          event.preventDefault();
          data.onSelect?.(id);
        }
      }}
    >
      <div className="cosmos-card-top">
        <span
          className="cosmos-swatch"
          style={{ backgroundColor: colorHex }}
          aria-hidden="true"
        />
        <div style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
          <span className="cosmos-kind">{badgeText}</span>
          {isSystem && typeof data.revision === "number" ? (
            <span
              className="mono"
              style={{ fontSize: "9.5px", color: "var(--ink-caption)" }}
            >
              rev {data.revision}
            </span>
          ) : null}
        </div>
      </div>

      <h3 className="cosmos-title">{data.title}</h3>

      <div className="cosmos-meta">
        <span className="tnum">{data.metaText}</span>
        <button
          type="button"
          className="cosmos-enter nodrag nopan"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={handleEnter}
        >
          <span>{actionLabel}</span>
          <ArrowRight size={12} strokeWidth={1.5} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
