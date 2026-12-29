import { LAB_STATES, STAR_COLORS, STAR_COLOR_HEX } from "../../api/index.js";

export const BACKEND_STATE_LIST = [
  { ...LAB_STATES.ready, buttonLabel: "Ready" },
  { ...LAB_STATES.loading, buttonLabel: "Loading" },
  { ...LAB_STATES.empty, buttonLabel: "Empty" },
  { ...LAB_STATES.error, buttonLabel: "Error (401/429/503)" },
  { ...LAB_STATES.conflict, buttonLabel: "409 Conflict" },
  { ...LAB_STATES.limit, buttonLabel: "409 Limit / 413" },
  { ...LAB_STATES.lost, buttonLabel: "Lost Response" },
];

export const BACKEND_STATE_SHORT_LABELS = Object.freeze({
  ready: LAB_STATES.ready.shortLabel,
  loading: LAB_STATES.loading.shortLabel,
  empty: LAB_STATES.empty.shortLabel,
  error: LAB_STATES.error.shortLabel,
  conflict: LAB_STATES.conflict.shortLabel,
  limit: LAB_STATES.limit.shortLabel,
  lost: LAB_STATES.lost.shortLabel,
});

export const ROLE_LABELS = Object.freeze({
  owner: "Editor (owner)",
  viewer: "Viewer",
  sandbox: "Sandbox",
});

const SWATCH_LABEL_MAP = Object.freeze({
  iris: "Iris",
  sky: "Sky",
  rose: "Rose",
  sage: "Sage",
  gold: "Champagne",
});

export const SWATCH_META = STAR_COLORS.map((id) => ({
  id,
  label: SWATCH_LABEL_MAP[id] ?? id,
  hex: STAR_COLOR_HEX[id] ?? "#b9b0e4",
}));

export const SHORTCUT_LEGEND = [
  { keys: "⌘K", label: "Command palette" },
  { keys: "N", label: "New star" },
  { keys: "Esc", label: "Clear selection" },
  { keys: "Del", label: "Delete link" },
];

export const ERROR_CODE_META = Object.freeze({
  "401": {
    code: "401",
    apiCode: "UNAUTHORIZED",
    title: "Session expired or invalid (401)",
    message: "Your room session is no longer active. Return to Entry to sign back in with your room code and key.",
  },
  "429": {
    code: "429",
    apiCode: "RATE_LIMITED",
    title: "Too many requests (429)",
    message: "Requests are temporarily paused to protect this universe. Local edits stay intact while you wait.",
  },
  "503": {
    code: "503",
    apiCode: "DATABASE_UNAVAILABLE",
    title: "Database unavailable (503)",
    message: "The server cannot reach storage right now. Your draft remains open on screen.",
  },
});

export const LIMIT_MODE_META = Object.freeze({
  "409": {
    code: "409",
    apiCode: "UNIVERSE_LIMIT",
    title: "Universe limit reached (409)",
    message: "This universe has reached a B1–B4 count or 12 MiB BSON cap. Unsaved drafts are preserved locally.",
  },
  "413": {
    code: "413",
    apiCode: "PAYLOAD_TOO_LARGE",
    title: "Save payload too large (413)",
    message: "This star system graph exceeds the 1 MiB save ceiling. Unsaved drafts are preserved locally — split stars into another system or trim descriptions.",
  },
});

export function formatBytes(bytes) {
  const safe = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  if (safe >= 1024 * 1024) {
    return `${(safe / (1024 * 1024)).toFixed(2)} MiB`;
  }
  if (safe >= 1024) {
    return `${(safe / 1024).toFixed(1)} KiB`;
  }
  return `${Math.round(safe)} B`;
}

export function collectUniverseTags(graphs = {}) {
  const unique = new Set();
  for (const graph of Object.values(graphs)) {
    for (const star of graph?.stars ?? []) {
      for (const tag of star?.tags ?? []) {
        if (typeof tag === "string" && tag.trim()) unique.add(tag.trim());
      }
    }
    for (const edge of graph?.connections ?? []) {
      for (const tag of edge?.tags ?? []) {
        if (typeof tag === "string" && tag.trim()) unique.add(tag.trim());
      }
    }
  }
  return Array.from(unique).sort((a, b) => a.localeCompare(b));
}

export function computeStarDegrees(graph) {
  const degrees = new Map();
  for (const star of graph?.stars ?? []) {
    degrees.set(star.id, 0);
  }
  for (const edge of graph?.connections ?? []) {
    if (degrees.has(edge.source)) degrees.set(edge.source, degrees.get(edge.source) + 1);
    if (degrees.has(edge.target)) degrees.set(edge.target, degrees.get(edge.target) + 1);
  }
  return degrees;
}
