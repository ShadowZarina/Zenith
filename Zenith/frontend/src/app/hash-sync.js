// @ts-check

import { isValidAccessKey, normalizeRoomCode } from "../api/limits.js";
import { entryNavigation, getNavigationContext, navigate } from "./navigation.js";

const HASH_ROUTE_PATTERN = /^\/u\/([^/]+)(?:\/g\/([^/]+)(?:\/s\/([^/]+))?)?\/?$/;
const INVITE_HASH_PATTERN = /^#?\/join\/([^/]+)(?:\/([^/]+))?\/?$/;

/**
 * Safely decodes one URI path segment. Returns `null` on malformed `%` sequences.
 * @param {string} segment
 * @returns {string | null}
 */
function safeDecodeSegment(segment) {
  try {
    const decoded = decodeURIComponent(segment);
    return decoded.length > 0 ? decoded : null;
  } catch {
    return null;
  }
}

/**
 * Formats a `NavigationState` into a URL hash string.
 * Returns `""` for the entry screen.
 * @param {import("../api/types.js").NavigationState | null | undefined} navigation
 * @returns {string}
 */
export function formatNavigationHash(navigation) {
  if (!navigation || navigation.screen === "entry" || !navigation.universeId) {
    return "";
  }
  const u = encodeURIComponent(navigation.universeId);
  if (navigation.screen === "universe" || !navigation.galaxyId) {
    return `#/u/${u}`;
  }
  const g = encodeURIComponent(navigation.galaxyId);
  if (navigation.screen === "galaxy" || !navigation.systemId) {
    return `#/u/${u}/g/${g}`;
  }
  const s = encodeURIComponent(navigation.systemId);
  return `#/u/${u}/g/${g}/s/${s}`;
}

/**
 * Parses a URL hash into a validated `NavigationState` using `navigation.js`.
 * Invalid encodings, mismatched universes, or cross-parent IDs always fall back
 * to the nearest valid ancestor (or entry).
 *
 * @param {string | null | undefined} hash
 * @param {import("../api/types.js").HierarchyData | null | undefined} hierarchy
 * @returns {import("../api/types.js").NavigationState}
 */
export function parseNavigationHash(hash, hierarchy) {
  if (!hierarchy || !hierarchy.universe) {
    return entryNavigation();
  }
  const raw = typeof hash === "string" ? hash.replace(/^#/, "") : "";
  if (!raw || raw === "/") {
    return entryNavigation();
  }
  const match = HASH_ROUTE_PATTERN.exec(raw);
  if (!match) {
    return entryNavigation();
  }

  const universeId = safeDecodeSegment(match[1]);
  if (!universeId) {
    return entryNavigation();
  }

  // `navigate({ type: "enter" })` always selects `hierarchy.universe.id`, so confirm
  // the hash references the currently loaded universe before entering.
  const universeContext = getNavigationContext(hierarchy, {
    screen: "universe",
    universeId,
    galaxyId: null,
    systemId: null,
  });
  if (!universeContext.universe) {
    return entryNavigation();
  }

  let current = navigate(hierarchy, entryNavigation(), { type: "enter" });

  if (match[2] !== undefined) {
    const galaxyId = safeDecodeSegment(match[2]);
    if (!galaxyId) return current;
    current = navigate(hierarchy, current, { type: "open-galaxy", id: galaxyId });

    if (match[3] !== undefined && current.screen === "galaxy") {
      const systemId = safeDecodeSegment(match[3]);
      if (!systemId) return current;
      current = navigate(hierarchy, current, { type: "open-system", id: systemId });
    }
  }

  return current;
}

/**
 * Writes the navigation hash to `window.location` (no-op in non-browser runtimes
 * or when the hash already matches).
 *
 * @param {import("../api/types.js").NavigationState} navigation
 * @param {{ replace?: boolean }} [options]
 */
export function syncWindowHash(navigation, { replace = false } = {}) {
  if (typeof window === "undefined" || !window.location) return;
  const nextHash = formatNavigationHash(navigation);
  const currentHash = window.location.hash === "#" ? "" : window.location.hash;
  if (currentHash === nextHash) return;

  if ((replace || nextHash === "") && window.history && typeof window.history.replaceState === "function") {
    const nextUrl = `${window.location.pathname}${window.location.search}${nextHash}`;
    window.history.replaceState(null, "", nextUrl);
    return;
  }
  window.location.hash = nextHash;
}

/**
 * Subscribes to `hashchange` events and delivers validated `NavigationState` values.
 * Returns an unsubscribe callback.
 *
 * @param {import("../api/types.js").HierarchyData} hierarchy
 * @param {(nextNavigation: import("../api/types.js").NavigationState) => void} onNavigate
 * @returns {() => void}
 */
export function subscribeNavigationHash(hierarchy, onNavigate) {
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") {
    return () => {};
  }
  function handleHashChange() {
    onNavigate(parseNavigationHash(window.location.hash, hierarchy));
  }
  window.addEventListener("hashchange", handleHashChange);
  return () => {
    window.removeEventListener("hashchange", handleHashChange);
  };
}

/**
 * Builds a shareable viewer invite URL (`#/join/CODE` for public access or
 * `#/join/CODE/KEY` for key-protected access). Returns `""` on invalid input.
 *
 * @param {object} params
 * @param {string} params.roomCode
 * @param {string} [params.viewerKey]
 * @param {string} [params.origin]
 * @param {string} [params.pathname]
 * @returns {string}
 */
export function buildViewerInviteUrl({ roomCode, viewerKey = "", origin, pathname } = {}) {
  const cleanCode = normalizeRoomCode(roomCode);
  if (!cleanCode) return "";

  const hasWindow = typeof window !== "undefined" && Boolean(window.location);
  const resolvedOrigin = origin !== undefined ? origin : (hasWindow ? window.location.origin : "");
  const resolvedPathname = pathname !== undefined ? pathname : (hasWindow ? window.location.pathname : "");

  if (viewerKey) {
    if (!isValidAccessKey(viewerKey)) return "";
    return `${resolvedOrigin}${resolvedPathname}#/join/${cleanCode}/${viewerKey}`;
  }
  return `${resolvedOrigin}${resolvedPathname}#/join/${cleanCode}`;
}

/**
 * Parses a viewer invite hash (`#/join/CODE` or `#/join/CODE/KEY`).
 * Returns `null` when the hash is malformed or carries an invalid code or key.
 *
 * @param {string | null | undefined} hash
 * @returns {{ roomCode: string, viewerKey: string } | null}
 */
export function parseInviteHash(hash) {
  if (typeof hash !== "string" || !hash) return null;
  const match = INVITE_HASH_PATTERN.exec(hash);
  if (!match) return null;

  const decodedCode = safeDecodeSegment(match[1]);
  const cleanCode = normalizeRoomCode(decodedCode);
  if (!cleanCode) return null;

  if (match[2] !== undefined) {
    const decodedKey = safeDecodeSegment(match[2]);
    if (!decodedKey || !isValidAccessKey(decodedKey)) return null;
    return { roomCode: cleanCode, viewerKey: decodedKey };
  }
  return { roomCode: cleanCode, viewerKey: "" };
}

/**
 * Immediately removes the URL hash while keeping pathname and query intact.
 */
export function clearWindowHash() {
  if (typeof window === "undefined" || !window.location) return;
  if (!window.history || typeof window.history.replaceState !== "function") return;
  window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
}
