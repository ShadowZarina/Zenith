export const COSMOS_CARD_WIDTH = 228;
export const COSMOS_CARD_HEIGHT = 132;

const STORAGE_PREFIX = "zenith.cosmos-layout.v1:";

function getDefaultStorage() {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

function emptyLayout() {
  return { galaxies: {}, systems: {} };
}

function isFinitePoint(value) {
  return (
    value
    && typeof value === "object"
    && typeof value.x === "number"
    && Number.isFinite(value.x)
    && typeof value.y === "number"
    && Number.isFinite(value.y)
  );
}

function sanitizeMap(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const next = {};
  for (const [id, point] of Object.entries(raw)) {
    if (isFinitePoint(point)) {
      next[id] = { x: point.x, y: point.y };
    }
  }
  return next;
}

/**
 * Computes a calm, balanced default starting position for outer-layer cards
 * (used when no custom localStorage position exists yet).
 */
export function getDefaultCosmosPosition(index, total = 1) {
  const safeTotal = Math.max(1, total);
  const cols = safeTotal <= 3 ? safeTotal : Math.min(4, Math.ceil(Math.sqrt(safeTotal)));
  const col = index % cols;
  const row = Math.floor(index / cols);
  const gapX = 276;
  const gapY = 178;
  const rowCount = Math.min(cols, safeTotal - row * cols);
  const rowWidth = (rowCount - 1) * gapX;
  return {
    x: Math.round(col * gapX - rowWidth / 2 - COSMOS_CARD_WIDTH / 2),
    y: Math.round(row * gapY + (col % 2 === 1 && row === 0 && safeTotal >= 2 ? 18 : 0)),
  };
}

export function loadCosmosLayout(universeId, storage = getDefaultStorage()) {
  if (!universeId || !storage) return emptyLayout();
  try {
    const raw = storage.getItem(`${STORAGE_PREFIX}${universeId}`);
    if (!raw) return emptyLayout();
    const parsed = JSON.parse(raw);
    return {
      galaxies: sanitizeMap(parsed?.galaxies),
      systems: sanitizeMap(parsed?.systems),
    };
  } catch {
    return emptyLayout();
  }
}

export function saveCosmosLayout(universeId, layout, storage = getDefaultStorage()) {
  if (!universeId || !storage) return false;
  try {
    const payload = {
      galaxies: sanitizeMap(layout?.galaxies),
      systems: sanitizeMap(layout?.systems),
    };
    storage.setItem(`${STORAGE_PREFIX}${universeId}`, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function resetCosmosLayoutScope(layout, scope, ids = null) {
  const key = scope === "galaxy" ? "systems" : "galaxies";
  const current = layout?.[key] ?? {};
  if (!Array.isArray(ids)) {
    return { ...emptyLayout(), ...layout, [key]: {} };
  }
  const nextScope = { ...current };
  for (const id of ids) {
    delete nextScope[id];
  }
  return { ...emptyLayout(), ...layout, [key]: nextScope };
}
