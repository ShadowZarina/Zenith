import { useEffect, useRef, useState } from "react";
import { ArrowRight, ArrowUp, Plus } from "lucide-react";
import { STAR_COLORS, STAR_COLOR_HEX } from "../../api/types.js";

function resolveColorHex(value, index) {
  if (typeof value === "string") {
    return STAR_COLOR_HEX[value] ?? value;
  }
  const fallbackKey = STAR_COLORS[(index + 1) % STAR_COLORS.length];
  return STAR_COLOR_HEX[fallbackKey];
}

function getCardOrigin(element, container) {
  const host = container?.closest(".canvas-wrap") ?? container;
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
 * Spatial grid of Star System template cards for the active Galaxy canvas level.
 */
export function SystemCardGrid({
  galaxy = null,
  systems = [],
  selectedSystemId = null,
  starCountsBySystem = null,
  linkCountsBySystem = null,
  revisionsBySystem = null,
  canEdit = false,
  onSelectSystem,
  onEnterSystem,
  onAddSystem,
  onZoomOutToUniverse,
}) {
  const rootRef = useRef(null);
  const [menu, setMenu] = useState(null);

  useEffect(() => {
    if (!menu) return undefined;
    const handlePointerDown = (event) => {
      if (event.target.closest?.(".ctx-menu")) return;
      setMenu(null);
    };
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setMenu(null);
      }
    };
    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [menu]);

  function handleContextMenu(event) {
    if (event.target.closest?.(".cosmos-card, .ctx-menu, button")) return;
    event.preventDefault();
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect) return;
    setMenu({
      x: Math.max(8, Math.min(event.clientX - rect.left, Math.max(8, rect.width - 212))) + rootRef.current.scrollLeft,
      y: Math.max(8, Math.min(event.clientY - rect.top, Math.max(8, rect.height - 104))) + rootRef.current.scrollTop,
    });
  }

  function handleEnter(event, systemId, cardElement) {
    event.stopPropagation();
    setMenu(null);
    const origin = getCardOrigin(cardElement, rootRef.current);
    onEnterSystem?.(systemId, origin);
  }

  return (
    <div
      ref={rootRef}
      className="cosmos-stage-scroll"
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        overflowY: "auto",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "64px 24px 40px",
      }}
      onContextMenu={handleContextMenu}
    >
      <div
        className="cosmos-grid"
        role="list"
        aria-label={galaxy ? `Star systems in ${galaxy.name}` : "Star systems"}
        style={{
          width: "100%",
          maxWidth: "820px",
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(200px, 232px))",
          gap: "18px",
          justifyContent: "center",
          alignContent: "center",
          margin: "auto 0",
        }}
      >
        {systems.map((system, index) => {
          const isSelected = system.id === selectedSystemId;
          const starCount =
            typeof starCountsBySystem?.[system.id] === "number"
              ? starCountsBySystem[system.id]
              : Array.isArray(system.stars)
                ? system.stars.length
                : null;
          const linkCount =
            typeof linkCountsBySystem?.[system.id] === "number"
              ? linkCountsBySystem[system.id]
              : Array.isArray(system.connections)
                ? system.connections.length
                : Array.isArray(system.links)
                  ? system.links.length
                  : null;
          const rev =
            typeof revisionsBySystem?.[system.id] === "number"
              ? revisionsBySystem[system.id]
              : typeof system.revision === "number"
                ? system.revision
                : typeof system.rev === "number"
                  ? system.rev
                  : null;
          const colorHex = resolveColorHex(system.color, index);
          const metaParts = [];
          if (starCount !== null) metaParts.push(`${starCount} ${starCount === 1 ? "star" : "stars"}`);
          if (linkCount !== null) metaParts.push(`${linkCount} ${linkCount === 1 ? "link" : "links"}`);
          if (rev !== null) metaParts.push(`rev ${rev}`);
          const metaText = metaParts.join(" · ") || "System";

          return (
            <div
              key={system.id}
              role="listitem"
              style={{ display: "flex", justifyContent: "center" }}
            >
              <div
                className={`cosmos-card is-flow-card${isSelected ? " is-selected" : ""}`}
                style={{ width: "100%", maxWidth: "232px" }}
                data-sprite-slot="medallion"
                data-system-card={system.id}
                role="button"
                tabIndex={0}
                aria-pressed={isSelected}
                aria-label={`Star system ${system.name}, ${metaText}. Double-click or press Enter to open.`}
                onClick={(event) => {
                  event.stopPropagation();
                  setMenu(null);
                  onSelectSystem?.(system.id);
                }}
                onDoubleClick={(event) => handleEnter(event, system.id, event.currentTarget)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    handleEnter(event, system.id, event.currentTarget);
                  } else if (event.key === " ") {
                    event.preventDefault();
                    onSelectSystem?.(system.id);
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
                    {system.isDefault && <span className="cosmos-kind">DEFAULT</span>}
                    {!system.isDefault && <span className="cosmos-kind">SYSTEM</span>}
                    {rev !== null && (
                      <span
                        className="mono"
                        style={{ fontSize: "9.5px", color: "var(--ink-caption)" }}
                      >
                        rev {rev}
                      </span>
                    )}
                  </div>
                </div>
                <h3 className="cosmos-title">{system.name}</h3>
                <div className="cosmos-meta">
                  <span className="tnum">
                    {starCount !== null ? `${starCount} ${starCount === 1 ? "star" : "stars"}` : "—"}
                    {linkCount !== null ? ` · ${linkCount} ${linkCount === 1 ? "link" : "links"}` : ""}
                  </span>
                  <button
                    type="button"
                    className="cosmos-enter"
                    onClick={(event) => {
                      const card = event.currentTarget.closest(".cosmos-card");
                      handleEnter(event, system.id, card);
                    }}
                  >
                    <span>Open</span>
                    <ArrowRight size={12} strokeWidth={1.5} aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {menu && (
        <div
          className="ctx-menu"
          role="menu"
          aria-label="Galaxy actions"
          style={{ position: "absolute", left: menu.x, top: menu.y, zIndex: "var(--z-popover)" }}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
        >
          {canEdit && onAddSystem && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenu(null);
                onAddSystem();
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: "7px" }}>
                <Plus size={13} strokeWidth={1.5} aria-hidden="true" />
                <span>Add star system</span>
              </span>
            </button>
          )}
          {onZoomOutToUniverse && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenu(null);
                onZoomOutToUniverse();
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: "7px" }}>
                <ArrowUp size={13} strokeWidth={1.5} aria-hidden="true" />
                <span>Zoom out to universe</span>
              </span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
