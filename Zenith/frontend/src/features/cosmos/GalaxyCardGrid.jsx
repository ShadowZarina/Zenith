import { useEffect, useRef, useState } from "react";
import { ArrowRight, Plus, RotateCcw } from "lucide-react";
import { STAR_COLORS, STAR_COLOR_HEX } from "../../api/types.js";

function resolveColorHex(value, index) {
  if (typeof value === "string") {
    return STAR_COLOR_HEX[value] ?? value;
  }
  const fallbackKey = STAR_COLORS[index % STAR_COLORS.length];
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
 * Spatial grid of Galaxy template cards for the Universe canvas level.
 */
export function GalaxyCardGrid({
  galaxies = [],
  systems = [],
  selectedGalaxyId = null,
  starCountsByGalaxy = null,
  starCountsBySystem = null,
  canEdit = false,
  onSelectGalaxy,
  onEnterGalaxy,
  onAddGalaxy,
  onResetView,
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

  function countSystemsFor(galaxy) {
    if (Array.isArray(galaxy.systems)) return galaxy.systems.length;
    return systems.filter((sys) => sys.galaxyId === galaxy.id).length;
  }

  function countStarsFor(galaxy) {
    if (typeof starCountsByGalaxy?.[galaxy.id] === "number") {
      return starCountsByGalaxy[galaxy.id];
    }
    if (Array.isArray(galaxy.systems)) {
      return galaxy.systems.reduce((sum, sys) => {
        if (Array.isArray(sys.stars)) return sum + sys.stars.length;
        return sum + (starCountsBySystem?.[sys.id] ?? 0);
      }, 0);
    }
    if (starCountsBySystem) {
      return systems
        .filter((sys) => sys.galaxyId === galaxy.id)
        .reduce((sum, sys) => sum + (starCountsBySystem[sys.id] ?? 0), 0);
    }
    return null;
  }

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

  function handleEnter(event, galaxyId, cardElement) {
    event.stopPropagation();
    setMenu(null);
    const origin = getCardOrigin(cardElement, rootRef.current);
    onEnterGalaxy?.(galaxyId, origin);
  }

  function handleReset() {
    setMenu(null);
    if (rootRef.current) {
      rootRef.current.scrollTo({ top: 0, left: 0, behavior: "smooth" });
    }
    onResetView?.();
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
        aria-label="Galaxies"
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
        {galaxies.map((galaxy, index) => {
          const isSelected = galaxy.id === selectedGalaxyId;
          const systemCount = countSystemsFor(galaxy);
          const starCount = countStarsFor(galaxy);
          const colorHex = resolveColorHex(galaxy.color, index);
          const metaText = starCount === null
            ? `${systemCount} sys`
            : `${systemCount} sys · ${starCount} ${starCount === 1 ? "star" : "stars"}`;

          return (
            <div
              key={galaxy.id}
              role="listitem"
              style={{ display: "flex", justifyContent: "center" }}
            >
              <div
                className={`cosmos-card is-flow-card${isSelected ? " is-selected" : ""}`}
                style={{ width: "100%", maxWidth: "232px" }}
                data-sprite-slot="medallion"
                data-galaxy-card={galaxy.id}
                role="button"
                tabIndex={0}
                aria-pressed={isSelected}
                aria-label={`Galaxy ${galaxy.name}, ${metaText}. Double-click or press Enter to open.`}
                onClick={(event) => {
                  event.stopPropagation();
                  setMenu(null);
                  onSelectGalaxy?.(galaxy.id);
                }}
                onDoubleClick={(event) => handleEnter(event, galaxy.id, event.currentTarget)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    handleEnter(event, galaxy.id, event.currentTarget);
                  } else if (event.key === " ") {
                    event.preventDefault();
                    onSelectGalaxy?.(galaxy.id);
                  }
                }}
              >
                <div className="cosmos-card-top">
                  <span
                    className="cosmos-swatch"
                    style={{ backgroundColor: colorHex }}
                    aria-hidden="true"
                  />
                  <span className="cosmos-kind">GALAXY</span>
                </div>
                <h3 className="cosmos-title">{galaxy.name}</h3>
                <div className="cosmos-meta">
                  <span className="tnum">{metaText}</span>
                  <button
                    type="button"
                    className="cosmos-enter"
                    onClick={(event) => {
                      const card = event.currentTarget.closest(".cosmos-card");
                      handleEnter(event, galaxy.id, card);
                    }}
                  >
                    <span>Enter</span>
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
          aria-label="Universe actions"
          style={{ position: "absolute", left: menu.x, top: menu.y, zIndex: "var(--z-popover)" }}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
        >
          {canEdit && onAddGalaxy && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenu(null);
                onAddGalaxy();
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: "7px" }}>
                <Plus size={13} strokeWidth={1.5} aria-hidden="true" />
                <span>Add galaxy</span>
              </span>
            </button>
          )}
          <button type="button" role="menuitem" onClick={handleReset}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "7px" }}>
              <RotateCcw size={13} strokeWidth={1.5} aria-hidden="true" />
              <span>Reset view</span>
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
