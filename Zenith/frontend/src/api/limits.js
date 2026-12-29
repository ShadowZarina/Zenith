// @ts-check

import { STAR_COLORS } from "./types.js";

/**
 * B1–B4 contract limits, room-code helpers, canonical save payload builder,
 * and approximate BSON/UTF-8 universe capacity estimators.
 */

export const LIMITS = Object.freeze({
  MAX_GALAXIES: 16,
  MAX_SYSTEMS: 64,
  MAX_STARS_PER_SYSTEM: 500,
  MAX_CONNECTIONS_PER_SYSTEM: 2000,
  MAX_GRANTS: 64,
  MAX_VIEWERS: 63,
  MAX_GRAPH_SAVE_BYTES: 1048576, // 1 MiB
  MAX_BSON_TOTAL_BYTES: 12 * 1024 * 1024, // 12 MiB
  MAX_BSON_CONTENT_BYTES: 12451840, // 11.875 MiB
  MAX_BSON_META_BYTES: 128 * 1024, // 128 KiB
  MAX_NAME_LENGTH: 120,
  MAX_DESCRIPTION_LENGTH: 2000,
  MAX_TAG_LENGTH: 40,
  MAX_TAGS: 12,
  MAX_COORD: 1000000,
  PASSWORD_MIN_LENGTH: 12,
  PASSWORD_MAX_LENGTH: 128,
});

export const DOMAIN_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/;
export const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const ROOM_CODE_LENGTH = 6;
export const ACCESS_KEY_LENGTH = 22;
const ROOM_CODE_STRICT_PATTERN = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/;
const ROOM_CODE_STRIP_PATTERN = /[^ABCDEFGHJKLMNPQRSTUVWXYZ23456789]/g;
const ROOM_CODE_CHAR_CLASS = `[${ROOM_CODE_ALPHABET}]`;
const LABELED_ROOM_CODE_PATTERN = new RegExp(
  `^[\\t ]*room\\s+code[\\t ]*:[\\t ]*(${ROOM_CODE_CHAR_CLASS}{3}[\\t -]?${ROOM_CODE_CHAR_CLASS}{3})(?![A-Za-z0-9_-])`,
  "im",
);
const SEPARATED_ROOM_CODE_PATTERN = new RegExp(
  `(?<![A-Za-z0-9_-])(${ROOM_CODE_CHAR_CLASS}{3}[\\t -]${ROOM_CODE_CHAR_CLASS}{3})(?![A-Za-z0-9_-])`,
  "gi",
);
const DIGIT_TOKEN_ROOM_CODE_PATTERN = new RegExp(
  `(?<![A-Za-z0-9_-])(${ROOM_CODE_CHAR_CLASS}{6})(?![A-Za-z0-9_-])`,
  "gi",
);
const HYPHEN_ROOM_CODE_PATTERN = new RegExp(
  `(?<![A-Za-z0-9_-])(${ROOM_CODE_CHAR_CLASS}{3}-${ROOM_CODE_CHAR_CLASS}{3})(?![A-Za-z0-9_-])`,
  "i",
);
const ACCESS_KEY_PATTERN = /^[A-Za-z0-9_-]{22}$/;
/** @type {ReadonlySet<string>} */
const VALID_STAR_COLORS = new Set(STAR_COLORS);
const utf8Encoder = new TextEncoder();

/**
 * @param {string} value
 * @returns {number}
 */
export function utf8ByteLength(value) {
  return utf8Encoder.encode(value).byteLength;
}

/**
 * UI-only mask helper: trims, uppercases, and strips every character not in
 * `ROOM_CODE_ALPHABET` (spaces, dashes, `0/O/1/I`, and symbols).
 * @param {string | null | undefined} input
 * @returns {string}
 */
export function stripRoomCodeMask(input) {
  return String(input ?? "").trim().toUpperCase().replace(ROOM_CODE_STRIP_PATTERN, "");
}

/**
 * Extracts a 6-character room code from pasted text (such as a downloaded backup file).
 * Checks in order:
 * 1. Explicit `Room code:` label on the same line (never crosses newlines).
 * 2. Standalone separator-grouped token (`XXX-XXX` or `XXX XXX`) containing at least one digit (`2-9`).
 * 3. Standalone 6-character token containing at least one digit (`2-9`).
 * 4. Standalone hyphenated token (`XXX-XXX`), supporting rare all-letter codes.
 * Falls back to stripping disallowed chars only for short single-line inputs with no `:`.
 * @param {string | null | undefined} text
 * @returns {string}
 */
export function extractRoomCodeFromText(text) {
  const raw = String(text ?? "");
  const labeledMatch = LABELED_ROOM_CODE_PATTERN.exec(raw);
  if (labeledMatch) {
    return labeledMatch[1].replace(/[\s-]+/g, "").toUpperCase();
  }
  for (const match of raw.matchAll(SEPARATED_ROOM_CODE_PATTERN)) {
    if (/[2-9]/.test(match[1])) {
      return match[1].replace(/[\s-]+/g, "").toUpperCase();
    }
  }
  for (const match of raw.matchAll(DIGIT_TOKEN_ROOM_CODE_PATTERN)) {
    if (/[2-9]/.test(match[1])) {
      return match[1].toUpperCase();
    }
  }
  const hyphenMatch = HYPHEN_ROOM_CODE_PATTERN.exec(raw);
  if (hyphenMatch) {
    return hyphenMatch[1].replace(/-/g, "").toUpperCase();
  }
  const trimmed = raw.trim();
  if (!/[\r\n:]/.test(trimmed) && trimmed.length <= 12) {
    return stripRoomCodeMask(raw).slice(0, ROOM_CODE_LENGTH);
  }
  return "";
}

/**
 * Strict server-matching normalization: trims surrounding whitespace, uppercases,
 * and returns the value only when it is exactly 6 characters from `ROOM_CODE_ALPHABET`
 * (no dashes, spaces, `0/O/1/I`, or extra symbols).
 * @param {string | null | undefined} input
 * @returns {string}
 */
export function normalizeRoomCode(input) {
  const normalized = String(input ?? "").trim().toUpperCase();
  return ROOM_CODE_STRICT_PATTERN.test(normalized) ? normalized : "";
}

/**
 * Formats a 6-character room code as `XXX-XXX`.
 * Partial strings are grouped cleanly in chunks of three for masked inputs.
 * @param {string | null | undefined} raw
 * @returns {string}
 */
export function formatRoomCode(raw) {
  const clean = stripRoomCodeMask(raw).slice(0, ROOM_CODE_LENGTH);
  const groups = clean.match(/.{1,3}/g);
  return groups ? groups.join("-") : "";
}

/**
 * Strict validation matching the backend contract: exactly 6 characters from
 * `ROOM_CODE_ALPHABET` after trimming surrounding whitespace and uppercasing.
 * @param {string | null | undefined} value
 * @returns {boolean}
 */
export function isValidRoomCode(value) {
  return normalizeRoomCode(value).length === ROOM_CODE_LENGTH;
}

/**
 * Strict validation for 22-character unpadded base64url access keys / recovery codes.
 * @param {unknown} value
 * @returns {boolean}
 */
export function isValidAccessKey(value) {
  return typeof value === "string" && ACCESS_KEY_PATTERN.test(value);
}

/**
 * @param {string} value
 * @returns {boolean}
 */
export function isValidDomainId(value) {
  return typeof value === "string" && DOMAIN_ID_PATTERN.test(value);
}

/**
 * Deduplicates trimmed non-empty tags in order (case-sensitive).
 * @param {unknown} rawTags
 * @returns {string[]}
 */
export function normalizeTags(rawTags) {
  if (!Array.isArray(rawTags)) return [];
  /** @type {Set<string>} */
  const seen = new Set();
  /** @type {string[]} */
  const out = [];
  for (const tag of rawTags) {
    if (typeof tag !== "string") continue;
    const trimmed = tag.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

/**
 * Builds the canonical B1/B4 `PUT /api/systems/:id/graph` request body.
 * Preserves valid persisted `StarColor` values (directly from `star.color` or
 * fallback `system.starColors[star.id]`) while stripping React Flow / transient
 * client-only fields so the payload passes strict unknown-field rejection on the backend.
 *
 * @param {{
 *   id?: string,
 *   galaxyId?: string,
 *   stars?: Array<Record<string, any>>,
 *   connections?: Array<Record<string, any>>,
 *   graph?: { stars?: Array<Record<string, any>>, connections?: Array<Record<string, any>>, starColors?: Record<string, string> },
 *   starColors?: Record<string, string>,
 * }} system
 * @param {number} expectedRevision
 * @returns {{
 *   expectedRevision: number,
 *   stars: import("./types.js").StarRecord[],
 *   connections: import("./types.js").ConnectionRecord[],
 * }}
 */
export function buildSavePayload(system, expectedRevision) {
  const sourceGraph = system && system.graph ? system.graph : system;
  const rawStars = Array.isArray(sourceGraph?.stars) ? sourceGraph.stars : [];
  const rawConnections = Array.isArray(sourceGraph?.connections) ? sourceGraph.connections : [];
  const starColorsMap = system?.starColors ?? sourceGraph?.starColors;

  const stars = rawStars.map((star) => {
    const id = String(star.id);
    /** @type {import("./types.js").StarRecord} */
    const canonical = {
      id,
      name: String(star.name ?? "").trim(),
      galaxyId: String(star.galaxyId ?? system?.galaxyId ?? ""),
      systemId: String(star.systemId ?? system?.id ?? ""),
      position: {
        x: Number(star.position?.x ?? 0),
        y: Number(star.position?.y ?? 0),
      },
    };
    const rawColor = star.color !== undefined ? star.color : starColorsMap?.[id];
    if (typeof rawColor === "string" && VALID_STAR_COLORS.has(rawColor)) {
      canonical.color = /** @type {import("./types.js").StarColor} */ (rawColor);
    }
    if (typeof star.description === "string" && star.description.length > 0) {
      canonical.description = star.description;
    }
    if (Array.isArray(star.tags)) {
      const cleaned = normalizeTags(star.tags);
      if (cleaned.length > 0) {
        canonical.tags = cleaned;
      }
    }
    return canonical;
  });

  const connections = rawConnections.map((edge) => {
    /** @type {import("./types.js").ConnectionRecord} */
    const canonical = {
      id: String(edge.id),
      source: String(edge.source),
      target: String(edge.target),
      tags: normalizeTags(edge.tags),
    };
    if (typeof edge.label === "string") {
      const trimmedLabel = edge.label.trim();
      if (trimmedLabel.length > 0) {
        canonical.label = trimmedLabel;
      }
    }
    return canonical;
  });

  return {
    expectedRevision,
    stars,
    connections,
  };
}

/**
 * Computes UTF-8 byte length of a system's canonical save JSON envelope.
 * @param {Parameters<typeof buildSavePayload>[0]} system
 * @param {number} [expectedRevision]
 * @returns {number}
 */
export function jsonBytesForSystem(system, expectedRevision = 0) {
  return utf8ByteLength(JSON.stringify(buildSavePayload(system, expectedRevision)));
}

/**
 * Approximates the BSON byte size of a JS value per bsonspec.org.
 * @param {unknown} value
 * @returns {number}
 */
export function estimateBsonDocumentBytes(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return 5;
  }
  let size = 4 + 1; // int32 document length + trailing 0x00
  for (const [key, entry] of Object.entries(value)) {
    if (entry === undefined) continue;
    size += 1 + utf8ByteLength(key) + 1; // type byte + cstring key
    size += estimateBsonValueBytes(entry);
  }
  return size;
}

/**
 * @param {unknown} value
 * @returns {number}
 */
function estimateBsonValueBytes(value) {
  if (value === null) return 0;
  if (typeof value === "boolean") return 1;
  if (typeof value === "string") {
    return 4 + utf8ByteLength(value) + 1;
  }
  if (typeof value === "number") {
    if (Number.isInteger(value) && value >= -2147483648 && value <= 2147483647) {
      return 4; // int32
    }
    return 8; // double / int64
  }
  if (value instanceof Date) return 8;
  if (Array.isArray(value)) {
    let size = 4 + 1;
    for (let i = 0; i < value.length; i += 1) {
      const entry = value[i];
      if (entry === undefined) continue;
      size += 1 + utf8ByteLength(String(i)) + 1;
      size += estimateBsonValueBytes(entry);
    }
    return size;
  }
  if (typeof value === "object") {
    return estimateBsonDocumentBytes(value);
  }
  return 0;
}

/**
 * @param {number} value
 * @param {number} limit
 * @returns {number}
 */
function pct(value, limit) {
  if (!limit || limit <= 0) return 0;
  return Math.min(100, Math.round((value / limit) * 1000) / 10);
}

/**
 * Estimates real counts, BSON content/metadata budgets, and active system JSON bytes.
 * Accepts either:
 *  - nested mock-seed shape `{ universe, galaxies: [{ id, name, systems: [...] }], grants }`
 *  - flat workspace shape `{ universe, galaxies, systems, graphs, revisions, grants }`
 *
 * @param {{
 *   universe?: { id?: string, name?: string, roomCode?: string, createdAt?: string },
 *   galaxies?: Array<Record<string, any>>,
 *   systems?: Array<Record<string, any>>,
 *   graphs?: Record<string, { stars?: Array<Record<string, any>>, connections?: Array<Record<string, any>> }>,
 *   revisions?: Record<string, number>,
 *   starColors?: Record<string, string>,
 *   grants?: Array<Record<string, any>>,
 * }} universeData
 * @param {string | null | undefined} activeSystemId
 * @returns {import("./types.js").UniverseMetrics}
 */
export function estimateUniverseMetrics(universeData, activeSystemId) {
  const universe = universeData?.universe ?? { id: "unknown", name: "", roomCode: "" };
  const rawGalaxies = Array.isArray(universeData?.galaxies) ? universeData.galaxies : [];
  const rawGrants = Array.isArray(universeData?.grants) ? universeData.grants : [];
  const hasFlatSystems = Array.isArray(universeData?.systems);
  const graphsMap = universeData?.graphs ?? {};
  const revisionsMap = universeData?.revisions ?? {};
  const starColors = universeData?.starColors;

  const storedGalaxies = rawGalaxies.map((galaxy) => ({
    _id: galaxy.id ?? galaxy._id,
    universeId: galaxy.universeId ?? universe.id,
    name: galaxy.name,
    createdAt: new Date(0),
    updatedAt: new Date(0),
  }));

  /** @type {Array<{ _id: string, universeId: string, galaxyId: string, name: string, isDefault: boolean, revision: number, stars: any[], connections: any[], createdAt: Date, updatedAt: Date }>} */
  const storedSystems = [];

  if (hasFlatSystems) {
    for (const system of universeData.systems ?? []) {
      const id = system.id ?? system._id;
      const graph = system.graph ?? graphsMap[id] ?? { stars: system.stars ?? [], connections: system.connections ?? [] };
      const rev = Number.isInteger(system.revision) ? system.revision : (revisionsMap[id] ?? 0);
      const canonical = buildSavePayload({ id, galaxyId: system.galaxyId, graph, starColors }, rev);
      storedSystems.push({
        _id: id,
        universeId: system.universeId ?? universe.id ?? "",
        galaxyId: system.galaxyId,
        name: system.name,
        isDefault: Boolean(system.isDefault),
        revision: rev,
        stars: canonical.stars,
        connections: canonical.connections,
        createdAt: new Date(0),
        updatedAt: new Date(0),
      });
    }
  } else {
    for (const galaxy of rawGalaxies) {
      const nestedSystems = Array.isArray(galaxy.systems) ? galaxy.systems : [];
      for (const system of nestedSystems) {
        const id = system.id ?? system._id;
        const rev = Number.isInteger(system.revision) ? system.revision : (revisionsMap[id] ?? 0);
        const canonical = buildSavePayload({ id, galaxyId: galaxy.id ?? galaxy._id, graph: system.graph ?? system, starColors }, rev);
        storedSystems.push({
          _id: id,
          universeId: system.universeId ?? universe.id ?? "",
          galaxyId: galaxy.id ?? galaxy._id,
          name: system.name,
          isDefault: Boolean(system.isDefault),
          revision: rev,
          stars: canonical.stars,
          connections: canonical.connections,
          createdAt: new Date(0),
          updatedAt: new Date(0),
        });
      }
    }
  }

  let totalStars = 0;
  let totalConnections = 0;
  let activeSystem = null;
  for (const sys of storedSystems) {
    totalStars += sys.stars.length;
    totalConnections += sys.connections.length;
    if (sys._id === activeSystemId) activeSystem = sys;
  }

  const activeGrants = rawGrants.filter((grant) => !grant?.revoked);
  const viewerCount = activeGrants.filter((grant) => grant?.role === "viewer").length;

  const contentBytes = estimateBsonDocumentBytes({
    galaxies: storedGalaxies,
    systems: storedSystems,
  });

  // Mirror persisted universe metadata envelope (SHA-256 hex verifiers are 64 chars each).
  const verifierPlaceholder = "0".repeat(64);
  const metaEnvelope = {
    _id: universe.id ?? "",
    schemaVersion: 2,
    creationAttemptId: "00000000-0000-4000-8000-000000000000",
    roomCode: normalizeRoomCode(universe.roomCode),
    name: universe.name ?? "",
    state: "active",
    writeFence: 0,
    credentials: {
      owner: { verifier: verifierPlaceholder, version: 1 },
      viewer: { verifier: verifierPlaceholder, version: 1 },
      recovery: { kind: "code", verifier: verifierPlaceholder, version: 1 },
    },
    sessions: activeGrants.map((grant, idx) => ({
      _id: grant.id ?? `grant-${idx}`,
      tokenVerifier: verifierPlaceholder,
      universeId: universe.id ?? "",
      role: grant.role === "owner" ? "owner" : "viewer",
      credentialVersion: 1,
      createdAt: new Date(0),
      expiresAt: new Date(0),
      revokedAt: null,
    })),
    createdAt: new Date(0),
    updatedAt: new Date(0),
  };
  const metaBytes = estimateBsonDocumentBytes(metaEnvelope);
  const totalBytes = contentBytes + metaBytes;

  const activeStars = activeSystem ? activeSystem.stars.length : 0;
  const activeConnections = activeSystem ? activeSystem.connections.length : 0;
  const activeSystemJsonBytes = activeSystem
    ? utf8ByteLength(JSON.stringify({
      expectedRevision: activeSystem.revision,
      stars: activeSystem.stars,
      connections: activeSystem.connections,
    }))
    : 0;

  return {
    counts: {
      galaxies: storedGalaxies.length,
      systems: storedSystems.length,
      activeStars,
      activeConnections,
      totalStars,
      totalConnections,
      grants: activeGrants.length,
      viewers: viewerCount,
    },
    sizes: {
      contentBytes,
      metaBytes,
      totalBytes,
      activeSystemJsonBytes,
    },
    percents: {
      galaxies: pct(storedGalaxies.length, LIMITS.MAX_GALAXIES),
      systems: pct(storedSystems.length, LIMITS.MAX_SYSTEMS),
      activeStars: pct(activeStars, LIMITS.MAX_STARS_PER_SYSTEM),
      activeConnections: pct(activeConnections, LIMITS.MAX_CONNECTIONS_PER_SYSTEM),
      grants: pct(activeGrants.length, LIMITS.MAX_GRANTS),
      viewers: pct(viewerCount, LIMITS.MAX_VIEWERS),
      contentBytes: pct(contentBytes, LIMITS.MAX_BSON_CONTENT_BYTES),
      metaBytes: pct(metaBytes, LIMITS.MAX_BSON_META_BYTES),
      totalBytes: pct(totalBytes, LIMITS.MAX_BSON_TOTAL_BYTES),
      activeSystemJsonBytes: pct(activeSystemJsonBytes, LIMITS.MAX_GRAPH_SAVE_BYTES),
    },
  };
}
