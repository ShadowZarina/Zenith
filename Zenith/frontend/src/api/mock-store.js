// @ts-check

import {
  DOMAIN_ID_PATTERN,
  LIMITS,
  buildSavePayload,
  estimateUniverseMetrics,
  isValidDomainId,
  normalizeRoomCode,
  utf8ByteLength,
} from "./limits.js";
import { ApiClientError, STAR_COLORS, permissionsForRole } from "./types.js";

/** @type {ReadonlySet<string>} */
const VALID_STAR_COLORS = new Set(STAR_COLORS);

const SAMPLE_ROOM_CODE = "4F9A2C11B807";
// Static 43-character unpadded base64url demo samples (matching B2.1.1 credentials.js).
const SAMPLE_OWNER_KEY = "bW9jay1vd25lci1rZXktMDAwMDAwMDAwMDAwMDAwMDE";
const SAMPLE_VIEWER_KEY = "bW9jay12aWV3ZXIta2V5LTAwMDAwMDAwMDAwMDAwMDI";
const SAMPLE_RECOVERY_CODE = "bW9jay1yZWNvdmVyeS1jb2RlLTAwMDAwMDAwMDAwMDM";
const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * @template T
 * @param {T} value
 * @returns {T}
 */
function clone(value) {
  if (typeof structuredClone === "function") {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value));
}

/**
 * Generates a unique UUIDv4 string.
 * @returns {string}
 */
function randomUuid() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = randomBytes(16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * @param {number} count
 * @returns {Uint8Array}
 */
function randomBytes(count) {
  const bytes = new Uint8Array(count);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
    return bytes;
  }
  for (let i = 0; i < count; i += 1) {
    bytes[i] = Math.floor(Math.random() * 256);
  }
  return bytes;
}

/**
 * Generates a 12-character uppercase hex room code from 6 random bytes.
 * @returns {string}
 */
function generateRoomCode() {
  return Array.from(randomBytes(6), (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}

/**
 * Generates a 43-character unpadded base64url credential from 32 random bytes.
 * @returns {string}
 */
function generateSecretKey() {
  const bytes = randomBytes(32);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64 = typeof btoa === "function"
    ? btoa(binary)
    : Buffer.from(bytes).toString("base64");
  return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

/**
 * Validates that an object only contains allowed keys.
 * @param {Record<string, unknown>} obj
 * @param {Set<string>} allowed
 * @param {string} field
 */
function assertAllowedKeys(obj, allowed, field) {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      throw new ApiClientError({
        status: 400,
        code: "INVALID_GRAPH",
        message: `Unexpected field "${key}".`,
        details: { field: `${field}.${key}` },
      });
    }
  }
}

/**
 * Creates a fresh seed universe record mirroring `docs/mocks/zenith-hybrid/index.html`
 * with canonical B1 star/connection shapes (including optional persisted `star.color`).
 */
export function createSeedUniverseRecord() {
  /** @type {import("./types.js").UniverseProjection} */
  const universe = {
    id: "uni-home-xiaohua",
    name: "Home & Xiaohua",
    roomCode: SAMPLE_ROOM_CODE,
  };

  /** @type {import("./types.js").GalaxyProjection[]} */
  const galaxies = [
    { id: "gal-school", name: "School organizations", universeId: universe.id },
    { id: "gal-friends", name: "Friends", universeId: universe.id },
    { id: "gal-projects", name: "Side projects", universeId: universe.id },
  ];

  /** @type {import("./types.js").SystemProjection[]} */
  const systems = [
    { id: "sys-curricular", name: "Curricular", universeId: universe.id, galaxyId: "gal-school", isDefault: false },
    { id: "sys-general", name: "General", universeId: universe.id, galaxyId: "gal-school", isDefault: true },
    { id: "sys-extra", name: "Extracurricular", universeId: universe.id, galaxyId: "gal-school", isDefault: false },
    { id: "sys-friends-gen", name: "General", universeId: universe.id, galaxyId: "gal-friends", isDefault: true },
    { id: "sys-proj-gen", name: "General", universeId: universe.id, galaxyId: "gal-projects", isDefault: true },
  ];

  /** @type {Record<string, number>} */
  const revisions = {
    "sys-curricular": 3,
    "sys-general": 0,
    "sys-extra": 1,
    "sys-friends-gen": 1,
    "sys-proj-gen": 2,
  };

  /** @type {Record<string, import("./types.js").SystemGraph>} */
  const graphs = {
    "sys-curricular": {
      stars: [
        {
          id: "st-tech-council",
          name: "Tech council",
          galaxyId: "gal-school",
          systemId: "sys-curricular",
          position: { x: 390, y: 230 },
          color: "iris",
          description: "Student umbrella board coordinating funding requests, room reservations, and cross-club engineering showcases.",
          tags: ["governance", "board"],
        },
        {
          id: "st-cs-society",
          name: "CS Society",
          galaxyId: "gal-school",
          systemId: "sys-curricular",
          position: { x: 565, y: 195 },
          color: "sky",
          description: "Weekly algorithm workshops, peer code reviews, and faculty lightning talks for computing majors.",
          tags: ["tech", "workshops"],
        },
        {
          id: "st-design-guild",
          name: "Design guild",
          galaxyId: "gal-school",
          systemId: "sys-curricular",
          position: { x: 268, y: 358 },
          color: "rose",
          description: "Systems typography, poster critiques, and product prototyping shared across campus showcases.",
          tags: ["design", "critique"],
        },
        {
          id: "st-debate-union",
          name: "Debate union",
          galaxyId: "gal-school",
          systemId: "sys-curricular",
          position: { x: 215, y: 170 },
          color: "gold",
          description: "Parliamentary rounds and policy research nights — currently operating independently from tech showcases.",
          tags: ["policy", "speaking"],
        },
        {
          id: "st-hackathon-crew",
          name: "Hackathon crew",
          galaxyId: "gal-school",
          systemId: "sys-curricular",
          position: { x: 685, y: 342 },
          color: "sage",
          description: "Organizers for the annual 36-hour campus build weekend, sponsor outreach, and judging rubrics.",
          tags: ["events", "builders"],
        },
        {
          id: "st-robotics-lab",
          name: "Robotics lab",
          galaxyId: "gal-school",
          systemId: "sys-curricular",
          position: { x: 530, y: 455 },
          color: "sky",
          description: "Open bench space maintaining rover kits, 3D printers, and safety sign-offs for student teams.",
          tags: ["hardware", "lab"],
        },
      ],
      connections: [
        { id: "lk-1", source: "st-tech-council", target: "st-cs-society", tags: ["events"] },
        { id: "lk-2", source: "st-cs-society", target: "st-hackathon-crew", tags: ["tech"] },
        { id: "lk-3", source: "st-design-guild", target: "st-tech-council", tags: ["design"] },
        { id: "lk-4", source: "st-robotics-lab", target: "st-hackathon-crew", tags: ["partner"] },
      ],
    },
    "sys-general": {
      stars: [],
      connections: [],
    },
    "sys-extra": {
      stars: [
        {
          id: "st-ex-choir",
          name: "Chamber choir",
          galaxyId: "gal-school",
          systemId: "sys-extra",
          position: { x: 360, y: 270 },
          color: "rose",
          description: "Evening rehearsal group.",
          tags: ["music"],
        },
        {
          id: "st-ex-film",
          name: "Film circle",
          galaxyId: "gal-school",
          systemId: "sys-extra",
          position: { x: 560, y: 290 },
          color: "iris",
          description: "Monthly 16mm screenings.",
          tags: ["cinema"],
        },
      ],
      connections: [
        { id: "lk-ex-1", source: "st-ex-choir", target: "st-ex-film", tags: ["collab"] },
      ],
    },
    "sys-friends-gen": {
      stars: [
        {
          id: "st-fr-dinner",
          name: "Sunday dinners",
          galaxyId: "gal-friends",
          systemId: "sys-friends-gen",
          position: { x: 430, y: 280 },
          color: "gold",
          description: "Rotating potluck menu notes.",
          tags: ["home"],
        },
      ],
      connections: [],
    },
    "sys-proj-gen": {
      stars: [
        {
          id: "st-pr-zenith",
          name: "Zenith notes",
          galaxyId: "gal-projects",
          systemId: "sys-proj-gen",
          position: { x: 390, y: 260 },
          color: "sky",
          description: "Accountless spatial thought mapper.",
          tags: ["app"],
        },
        {
          id: "st-pr-type",
          name: "Atelier tokens",
          galaxyId: "gal-projects",
          systemId: "sys-proj-gen",
          position: { x: 575, y: 295 },
          color: "sage",
          description: "Warm charcoal design system spec.",
          tags: ["design"],
        },
      ],
      connections: [
        { id: "lk-pr-1", source: "st-pr-zenith", target: "st-pr-type", tags: ["ui"] },
      ],
    },
  };

  /** @type {Record<string, import("./types.js").StarColor>} */
  const starColors = {
    "st-tech-council": "iris",
    "st-cs-society": "sky",
    "st-design-guild": "rose",
    "st-debate-union": "gold",
    "st-hackathon-crew": "sage",
    "st-robotics-lab": "sky",
    "st-ex-choir": "rose",
    "st-ex-film": "iris",
    "st-fr-dinner": "gold",
    "st-pr-zenith": "sky",
    "st-pr-type": "sage",
  };

  /** @type {import("./types.js").SessionGrantSummary[]} */
  const grants = [
    {
      id: "grant-owner-1",
      role: "owner",
      label: "Primary Owner",
      key: SAMPLE_OWNER_KEY,
      createdAt: "2026-11-04",
      lastUsed: "Just now",
      simulated: true,
    },
    {
      id: "grant-viewer-1",
      role: "viewer",
      label: "Officer Read-Only Link",
      key: SAMPLE_VIEWER_KEY,
      createdAt: "2026-11-18",
      lastUsed: "2h ago",
      simulated: true,
    },
  ];

  return {
    universe,
    galaxies,
    systems,
    revisions,
    graphs,
    starColors,
    grants,
    credentials: {
      ownerKey: SAMPLE_OWNER_KEY,
      viewerKey: SAMPLE_VIEWER_KEY,
      recovery: { kind: "code", value: SAMPLE_RECOVERY_CODE },
    },
    state: /** @type {"active" | "deleting"} */ ("active"),
    writeFence: 0,
    creationAttemptId: "00000000-0000-4000-8000-000000000001",
    createdAt: "2026-11-04",
  };
}

/**
 * Validates and canonicalizes a graph snapshot matching B1 `validateGraphSnapshot`.
 * @param {{ expectedRevision: unknown, stars: unknown, connections: unknown }} body
 * @param {{ universeId: string, galaxyId: string, systemId: string }} parent
 */
function validateSaveBody(body, parent) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ApiClientError({ status: 400, code: "INVALID_GRAPH", message: "Save body must be an object." });
  }
  assertAllowedKeys(
    /** @type {Record<string, unknown>} */ (body),
    new Set(["expectedRevision", "stars", "connections"]),
    "body",
  );

  const { expectedRevision, stars, connections } = body;
  if (
    typeof expectedRevision !== "number"
    || !Number.isInteger(expectedRevision)
    || expectedRevision < 0
    || expectedRevision >= Number.MAX_SAFE_INTEGER
  ) {
    throw new ApiClientError({
      status: 400,
      code: "INVALID_GRAPH",
      message: "Expected revision must be a non-negative safe integer.",
      details: { field: "expectedRevision" },
    });
  }
  if (!Array.isArray(stars)) {
    throw new ApiClientError({
      status: 400,
      code: "INVALID_GRAPH",
      message: "Stars must be an array.",
      details: { field: "stars" },
    });
  }
  if (!Array.isArray(connections)) {
    throw new ApiClientError({
      status: 400,
      code: "INVALID_GRAPH",
      message: "Connections must be an array.",
      details: { field: "connections" },
    });
  }
  if (stars.length > LIMITS.MAX_STARS_PER_SYSTEM) {
    throw new ApiClientError({
      status: 400,
      code: "INVALID_GRAPH",
      message: `A star system may hold at most ${LIMITS.MAX_STARS_PER_SYSTEM} stars.`,
      details: { field: "stars", limit: LIMITS.MAX_STARS_PER_SYSTEM },
    });
  }
  if (connections.length > LIMITS.MAX_CONNECTIONS_PER_SYSTEM) {
    throw new ApiClientError({
      status: 400,
      code: "INVALID_GRAPH",
      message: `A star system may hold at most ${LIMITS.MAX_CONNECTIONS_PER_SYSTEM} connections.`,
      details: { field: "connections", limit: LIMITS.MAX_CONNECTIONS_PER_SYSTEM },
    });
  }

  const starAllowed = new Set(["id", "name", "galaxyId", "systemId", "position", "color", "description", "tags"]);
  const posAllowed = new Set(["x", "y"]);
  const edgeAllowed = new Set(["id", "source", "target", "label", "tags"]);

  /** @type {Set<string>} */
  const starIds = new Set();
  /** @type {import("./types.js").StarRecord[]} */
  const canonicalStars = [];

  for (let i = 0; i < stars.length; i += 1) {
    const raw = stars[i];
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new ApiClientError({ status: 400, code: "INVALID_GRAPH", message: "Invalid star record.", details: { field: `stars[${i}]` } });
    }
    assertAllowedKeys(raw, starAllowed, `stars[${i}]`);

    if (!isValidDomainId(raw.id) || starIds.has(raw.id)) {
      throw new ApiClientError({ status: 400, code: "INVALID_GRAPH", message: "Star ID must be valid and unique.", details: { field: `stars[${i}].id` } });
    }
    starIds.add(raw.id);

    if (typeof raw.name !== "string" || !raw.name.isWellFormed()) {
      throw new ApiClientError({ status: 400, code: "INVALID_GRAPH", message: "Star name must be 1–120 characters.", details: { field: `stars[${i}].name` } });
    }
    const name = raw.name.trim();
    if (!name || name.length > LIMITS.MAX_NAME_LENGTH) {
      throw new ApiClientError({ status: 400, code: "INVALID_GRAPH", message: "Star name must be 1–120 characters.", details: { field: `stars[${i}].name` } });
    }

    if (raw.galaxyId !== parent.galaxyId || raw.systemId !== parent.systemId) {
      throw new ApiClientError({ status: 400, code: "INVALID_GRAPH", message: "Star parent mismatch.", details: { field: `stars[${i}].systemId` } });
    }

    if (!raw.position || typeof raw.position !== "object" || Array.isArray(raw.position)) {
      throw new ApiClientError({ status: 400, code: "INVALID_GRAPH", message: "Star position must have x and y.", details: { field: `stars[${i}].position` } });
    }
    assertAllowedKeys(raw.position, posAllowed, `stars[${i}].position`);
    const { x, y } = raw.position;
    if (
      typeof x !== "number" || typeof y !== "number"
      || !Number.isFinite(x) || !Number.isFinite(y)
      || Math.abs(x) > LIMITS.MAX_COORD || Math.abs(y) > LIMITS.MAX_COORD
    ) {
      throw new ApiClientError({ status: 400, code: "INVALID_GRAPH", message: "Star position is out of bounds.", details: { field: `stars[${i}].position` } });
    }

    /** @type {import("./types.js").StarRecord} */
    const star = { id: raw.id, name, galaxyId: parent.galaxyId, systemId: parent.systemId, position: { x, y } };

    if (raw.color !== undefined) {
      if (typeof raw.color !== "string" || !VALID_STAR_COLORS.has(raw.color)) {
        throw new ApiClientError({
          status: 400,
          code: "INVALID_GRAPH",
          message: `Star color must be one of: ${STAR_COLORS.join(", ")}.`,
          details: { field: `stars[${i}].color` },
        });
      }
      star.color = /** @type {import("./types.js").StarColor} */ (raw.color);
    }

    if (raw.description !== undefined) {
      if (typeof raw.description !== "string" || !raw.description.isWellFormed() || raw.description.length > LIMITS.MAX_DESCRIPTION_LENGTH) {
        throw new ApiClientError({ status: 400, code: "INVALID_GRAPH", message: "Description must be at most 2,000 characters.", details: { field: `stars[${i}].description` } });
      }
      if (raw.description.length > 0) star.description = raw.description;
    }

    if (raw.tags !== undefined) {
      const starTags = validateTagList(raw.tags, `stars[${i}].tags`);
      if (starTags.length > 0) star.tags = starTags;
    }

    canonicalStars.push(star);
  }

  /** @type {Set<string>} */
  const edgeIds = new Set();
  /** @type {Set<string>} */
  const pairKeys = new Set();
  /** @type {import("./types.js").ConnectionRecord[]} */
  const canonicalConnections = [];

  for (let i = 0; i < connections.length; i += 1) {
    const raw = connections[i];
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new ApiClientError({ status: 400, code: "INVALID_GRAPH", message: "Invalid connection record.", details: { field: `connections[${i}]` } });
    }
    assertAllowedKeys(raw, edgeAllowed, `connections[${i}]`);

    if (!isValidDomainId(raw.id) || edgeIds.has(raw.id)) {
      throw new ApiClientError({ status: 400, code: "INVALID_GRAPH", message: "Connection ID must be valid and unique.", details: { field: `connections[${i}].id` } });
    }
    edgeIds.add(raw.id);

    if (typeof raw.source !== "string" || typeof raw.target !== "string" || raw.source === raw.target) {
      throw new ApiClientError({ status: 400, code: "INVALID_GRAPH", message: "Connections require two distinct stars.", details: { field: `connections[${i}]` } });
    }
    if (!starIds.has(raw.source) || !starIds.has(raw.target)) {
      throw new ApiClientError({ status: 400, code: "INVALID_GRAPH", message: "Connection references a missing star.", details: { field: `connections[${i}]` } });
    }

    const pair = raw.source < raw.target ? `${raw.source}\0${raw.target}` : `${raw.target}\0${raw.source}`;
    if (pairKeys.has(pair)) {
      throw new ApiClientError({ status: 400, code: "INVALID_GRAPH", message: "Duplicate connection between these stars.", details: { field: `connections[${i}]` } });
    }
    pairKeys.add(pair);

    if (!Array.isArray(raw.tags)) {
      throw new ApiClientError({ status: 400, code: "INVALID_GRAPH", message: "Connection tags must be an array.", details: { field: `connections[${i}].tags` } });
    }
    const tags = validateTagList(raw.tags, `connections[${i}].tags`);

    /** @type {import("./types.js").ConnectionRecord} */
    const edge = { id: raw.id, source: raw.source, target: raw.target, tags };

    if (raw.label !== undefined) {
      if (typeof raw.label !== "string" || !raw.label.isWellFormed()) {
        throw new ApiClientError({ status: 400, code: "INVALID_GRAPH", message: "Connection label must be a string.", details: { field: `connections[${i}].label` } });
      }
      const trimmed = raw.label.trim();
      if (trimmed.length > LIMITS.MAX_NAME_LENGTH) {
        throw new ApiClientError({ status: 400, code: "INVALID_GRAPH", message: "Connection label must be at most 120 characters.", details: { field: `connections[${i}].label` } });
      }
      if (trimmed.length > 0) edge.label = trimmed;
    }

    canonicalConnections.push(edge);
  }

  const envelopeBytes = utf8ByteLength(JSON.stringify({
    expectedRevision,
    stars: canonicalStars,
    connections: canonicalConnections,
  }));
  if (envelopeBytes > LIMITS.MAX_GRAPH_SAVE_BYTES) {
    throw new ApiClientError({
      status: 413,
      code: "PAYLOAD_TOO_LARGE",
      message: "This graph exceeds the 1 MiB save limit.",
      details: { field: "graph", limit: LIMITS.MAX_GRAPH_SAVE_BYTES, bytes: envelopeBytes },
    });
  }

  return {
    expectedRevision,
    stars: canonicalStars,
    connections: canonicalConnections,
  };
}

/**
 * @param {unknown} rawTags
 * @param {string} field
 * @returns {string[]}
 */
function validateTagList(rawTags, field) {
  if (!Array.isArray(rawTags)) {
    throw new ApiClientError({ status: 400, code: "INVALID_GRAPH", message: "Tags must be an array.", details: { field } });
  }
  if (rawTags.length > LIMITS.MAX_TAGS) {
    throw new ApiClientError({ status: 400, code: "INVALID_GRAPH", message: `At most ${LIMITS.MAX_TAGS} tags are allowed.`, details: { field, limit: LIMITS.MAX_TAGS } });
  }
  /** @type {Set<string>} */
  const seen = new Set();
  /** @type {string[]} */
  const out = [];
  for (let i = 0; i < rawTags.length; i += 1) {
    const tag = rawTags[i];
    if (typeof tag !== "string" || !tag.isWellFormed()) {
      throw new ApiClientError({ status: 400, code: "INVALID_GRAPH", message: "Each tag must be a string.", details: { field: `${field}[${i}]` } });
    }
    const trimmed = tag.trim();
    if (!trimmed || trimmed.length > LIMITS.MAX_TAG_LENGTH) {
      throw new ApiClientError({ status: 400, code: "INVALID_GRAPH", message: `Tags must be 1–${LIMITS.MAX_TAG_LENGTH} characters.`, details: { field: `${field}[${i}]` } });
    }
    if (seen.has(trimmed)) {
      throw new ApiClientError({ status: 400, code: "INVALID_GRAPH", message: "Tags must be unique.", details: { field } });
    }
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

/**
 * @param {import("./types.js").RecoverySetupInput} recovery
 * @param {string} field
 */
function validateRecoverySetup(recovery, field) {
  if (!recovery || typeof recovery !== "object") {
    throw new ApiClientError({ status: 400, code: "INVALID_REQUEST", message: "Recovery configuration is required.", details: { field } });
  }
  if (recovery.kind === "code") return;
  if (recovery.kind === "password") {
    const pw = recovery.password;
    if (
      typeof pw !== "string"
      || !pw.isWellFormed()
      || pw.length < LIMITS.PASSWORD_MIN_LENGTH
      || pw.length > LIMITS.PASSWORD_MAX_LENGTH
    ) {
      throw new ApiClientError({
        status: 400,
        code: "INVALID_REQUEST",
        message: `Recovery password must be ${LIMITS.PASSWORD_MIN_LENGTH}–${LIMITS.PASSWORD_MAX_LENGTH} characters.`,
        details: { field: `${field}.password` },
      });
    }
    return;
  }
  throw new ApiClientError({ status: 400, code: "INVALID_REQUEST", message: "Unsupported recovery kind.", details: { field: `${field}.kind` } });
}

/**
 * @param {import("./types.js").LabConfig} lab
 */
function throwSimulatedError(lab) {
  const code = lab.errorCode ?? "503";
  if (code === "401") {
    throw new ApiClientError({
      status: 401,
      code: "UNAUTHORIZED",
      message: "Simulated 401 — invalid room code or access key.",
    });
  }
  if (code === "429") {
    const retryAfter = typeof lab.retryAfter === "number" && lab.retryAfter > 0 ? lab.retryAfter : 14;
    throw new ApiClientError({
      status: 429,
      code: "RATE_LIMITED",
      message: `Too many attempts. Try again in ${retryAfter} seconds.`,
      retryAfter,
    });
  }
  throw new ApiClientError({
    status: 503,
    code: "DATABASE_UNAVAILABLE",
    message: "Simulated 503 — database temporarily unavailable.",
  });
}

/**
 * @param {import("./types.js").LabConfig} lab
 */
function throwSimulatedLimit(lab) {
  if (lab.limitMode === "413") {
    throw new ApiClientError({
      status: 413,
      code: "PAYLOAD_TOO_LARGE",
      message: "Simulated 413 — graph save exceeds the 1 MiB limit.",
      details: { field: "body", limit: LIMITS.MAX_GRAPH_SAVE_BYTES },
    });
  }
  throw new ApiClientError({
    status: 409,
    code: "UNIVERSE_LIMIT",
    message: "Simulated 409 — universe storage budget reached.",
    details: { field: "hierarchy", limit: LIMITS.MAX_BSON_CONTENT_BYTES },
  });
}

/**
 * Creates a contract-true in-memory mock backend for B2–B4 endpoints.
 *
 * @param {object} [options]
 * @param {ReturnType<typeof createSeedUniverseRecord>} [options.seed]
 * @param {() => import("./types.js").LabConfig} [options.getLabConfig]
 * @param {{ universeId: string, role: import("./types.js").Role } | null} [options.initialSession]
 */
export function createMockBackend(options = {}) {
  const getLabConfig = options.getLabConfig ?? (() => ({ backendState: "ready" }));
  const seedRecord = clone(options.seed ?? createSeedUniverseRecord());

  /** @type {Map<string, ReturnType<typeof createSeedUniverseRecord>>} */
  const universes = new Map([[seedRecord.universe.id, seedRecord]]);
  /** @type {Map<string, string>} */
  const creationAttempts = new Map([[seedRecord.creationAttemptId, seedRecord.universe.id]]);
  /** @type {{ universeId: string, role: import("./types.js").Role } | null} */
  let currentSession = options.initialSession ? clone(options.initialSession) : null;

  /**
   * @param {string} roomCode
   */
  function findByRoomCode(roomCode) {
    const normalized = normalizeRoomCode(roomCode);
    if (!normalized) return null;
    for (const record of universes.values()) {
      if (record.state === "active" && normalizeRoomCode(record.universe.roomCode) === normalized) {
        return record;
      }
    }
    return null;
  }

  /**
   * @param {ReturnType<typeof createSeedUniverseRecord>} record
   * @param {object} candidate
   * @param {string | null} activeSystemId
   */
  function assertCandidateBudgets(record, candidate, activeSystemId) {
    const metrics = estimateUniverseMetrics(candidate, activeSystemId);
    if (metrics.sizes.contentBytes > LIMITS.MAX_BSON_CONTENT_BYTES) {
      throw new ApiClientError({
        status: 409,
        code: "UNIVERSE_LIMIT",
        message: "This universe has reached its 11.875 MiB content budget.",
        details: { field: "hierarchy", limit: LIMITS.MAX_BSON_CONTENT_BYTES },
      });
    }
    if (metrics.sizes.metaBytes > LIMITS.MAX_BSON_META_BYTES) {
      throw new ApiClientError({
        status: 409,
        code: "UNIVERSE_LIMIT",
        message: "This universe has reached its 128 KiB metadata budget.",
        details: { field: "metadata", limit: LIMITS.MAX_BSON_META_BYTES },
      });
    }
    return record;
  }

  /**
   * @returns {ReturnType<typeof createSeedUniverseRecord>}
   */
  function requireActiveRecord() {
    if (currentSession) {
      const record = universes.get(currentSession.universeId);
      if (record && record.state === "active") return record;
    }
    return seedRecord;
  }

  /**
   * Resolves effective role (Lab override allowed only for simulated testing).
   * @param {import("./types.js").LabConfig} lab
   * @returns {import("./types.js").WorkspaceMode}
   */
  function effectiveMode(lab) {
    if (lab.role) return lab.role;
    if (currentSession) return currentSession.role;
    return "sandbox";
  }

  /**
   * @param {import("./types.js").LabConfig} lab
   */
  function requireSessionOrThrow(lab) {
    if (lab.backendState === "error") throwSimulatedError(lab);
    if (!currentSession) {
      throw new ApiClientError({ status: 401, code: "UNAUTHORIZED", message: "Invalid room code or access key." });
    }
    const record = universes.get(currentSession.universeId);
    if (!record || record.state !== "active") {
      currentSession = null;
      throw new ApiClientError({ status: 401, code: "UNAUTHORIZED", message: "Invalid room code or access key." });
    }
    return { record, session: currentSession };
  }

  /**
   * @param {string} systemId
   */
  function locateSystem(systemId) {
    if (currentSession) {
      const record = universes.get(currentSession.universeId);
      if (record && record.state === "active") {
        const system = record.systems.find((s) => s.id === systemId);
        if (system) return { record, system };
      }
    }
    for (const record of universes.values()) {
      if (record.state !== "active") continue;
      const system = record.systems.find((s) => s.id === systemId);
      if (system) return { record, system };
    }
    return null;
  }

  return {
    /**
     * @param {import("./types.js").CreateUniverseInput} input
     * @returns {Promise<import("./types.js").CreateUniverseResult>}
     */
    async createUniverse(input) {
      const lab = getLabConfig();
      if (lab.backendState === "error") throwSimulatedError(lab);
      if (lab.backendState === "limit") throwSimulatedLimit(lab);

      const rawAttemptId = typeof input?.creationAttemptId === "string" ? input.creationAttemptId.trim() : "";
      if (!UUID_V4_PATTERN.test(rawAttemptId)) {
        throw new ApiClientError({
          status: 400,
          code: "INVALID_REQUEST",
          message: "A valid UUIDv4 creation attempt ID is required.",
          details: { field: "creationAttemptId" },
        });
      }
      const attemptId = rawAttemptId.toLowerCase();
      if (creationAttempts.has(attemptId)) {
        throw new ApiClientError({
          status: 409,
          code: "CONFLICT",
          message: "This creation attempt has already been processed.",
        });
      }

      const name = typeof input?.name === "string" ? input.name.trim() : "";
      if (!name || name.length > LIMITS.MAX_NAME_LENGTH || !name.isWellFormed()) {
        throw new ApiClientError({
          status: 400,
          code: "INVALID_REQUEST",
          message: "Universe name must be 1–120 characters.",
          details: { field: "name" },
        });
      }
      validateRecoverySetup(input.recovery, "recovery");

      const universeId = randomUuid();
      let roomCode = generateRoomCode();
      while (findByRoomCode(roomCode)) {
        roomCode = generateRoomCode();
      }
      const ownerKey = generateSecretKey();
      const viewerKey = generateSecretKey();
      const recoveryCode = input.recovery.kind === "code" ? generateSecretKey() : null;
      const createdAt = new Date().toISOString().slice(0, 10);

      const record = {
        universe: { id: universeId, name, roomCode },
        galaxies: [],
        systems: [],
        revisions: {},
        graphs: {},
        starColors: {},
        grants: [
          {
            id: randomUuid(),
            role: /** @type {const} */ ("owner"),
            label: "Primary Owner",
            key: ownerKey,
            createdAt,
            lastUsed: "Just now",
            simulated: true,
          },
        ],
        credentials: {
          ownerKey,
          viewerKey,
          recovery: input.recovery.kind === "code"
            ? { kind: /** @type {const} */ ("code"), value: /** @type {string} */ (recoveryCode) }
            : { kind: /** @type {const} */ ("password"), value: input.recovery.password },
        },
        state: /** @type {"active" | "deleting"} */ ("active"),
        writeFence: 0,
        creationAttemptId: attemptId,
        createdAt,
      };

      universes.set(universeId, record);
      creationAttempts.set(attemptId, universeId);
      currentSession = { universeId, role: "owner" };

      if (lab.backendState === "lost") {
        throw new ApiClientError({
          status: 0,
          code: "NETWORK_LOST",
          message: "Response lost after submitting universe creation. Do not retry automatically with a new attempt ID.",
          uncertain: true,
        });
      }

      return {
        universe: clone(record.universe),
        role: "owner",
        permissions: permissionsForRole("owner"),
        credentials: {
          ownerKey,
          viewerKey,
          recovery: input.recovery.kind === "code"
            ? { kind: "code", code: /** @type {string} */ (recoveryCode) }
            : { kind: "password" },
        },
      };
    },

    /**
     * @param {import("./types.js").JoinSessionInput} input
     * @returns {Promise<import("./types.js").SessionResult>}
     */
    async joinSession(input) {
      const lab = getLabConfig();
      if (lab.backendState === "error") throwSimulatedError(lab);

      const uniformError = () => new ApiClientError({
        status: 401,
        code: "UNAUTHORIZED",
        message: "Invalid room code or access key.",
      });

      const role = input?.role;
      const key = typeof input?.key === "string" ? input.key : "";
      const record = findByRoomCode(input?.roomCode);
      if (!record || (role !== "owner" && role !== "viewer") || !key) {
        throw uniformError();
      }
      const expectedKey = role === "owner" ? record.credentials.ownerKey : record.credentials.viewerKey;
      if (!expectedKey || key !== expectedKey) {
        throw uniformError();
      }

      const activeGrants = record.grants.filter((g) => !g.revoked);
      const activeViewers = activeGrants.filter((g) => g.role === "viewer").length;
      if (activeGrants.length >= LIMITS.MAX_GRANTS) {
        throw new ApiClientError({
          status: 409,
          code: "UNIVERSE_LIMIT",
          message: "Maximum session grants reached for this universe.",
          details: { field: "sessions", limit: LIMITS.MAX_GRANTS },
        });
      }
      if (role === "viewer" && activeViewers >= LIMITS.MAX_VIEWERS) {
        throw new ApiClientError({
          status: 409,
          code: "UNIVERSE_LIMIT",
          message: "Maximum viewer sessions reached for this universe.",
          details: { field: "viewerSessions", limit: LIMITS.MAX_VIEWERS },
        });
      }

      record.writeFence += 1;
      currentSession = { universeId: record.universe.id, role };
      return {
        universe: clone(record.universe),
        role,
        permissions: permissionsForRole(role),
      };
    },

    /**
     * @returns {Promise<import("./types.js").SessionResult | null>}
     */
    async getCurrentSession() {
      const lab = getLabConfig();
      if (lab.backendState === "error") throwSimulatedError(lab);
      if (!currentSession) return null;
      const record = universes.get(currentSession.universeId);
      if (!record || record.state !== "active") {
        currentSession = null;
        return null;
      }
      return {
        universe: clone(record.universe),
        role: currentSession.role,
        permissions: permissionsForRole(currentSession.role),
      };
    },

    /**
     * @returns {Promise<{ loggedOut: true }>}
     */
    async logoutSession() {
      currentSession = null;
      return { loggedOut: true };
    },

    /**
     * @param {string} universeId
     */
    async getUniverse(universeId) {
      const lab = getLabConfig();
      const { record, session } = requireSessionOrThrow(lab);
      if (record.universe.id !== universeId) {
        throw new ApiClientError({ status: 404, code: "NOT_FOUND", message: "Universe not found." });
      }
      return {
        universe: clone(record.universe),
        galaxies: clone(record.galaxies),
        systems: clone(record.systems),
        role: session.role,
        permissions: permissionsForRole(session.role),
      };
    },

    /**
     * @param {import("./types.js").RecoverAccessInput} input
     * @returns {Promise<import("./types.js").RecoverAccessResult>}
     */
    async recoverAccess(input) {
      const lab = getLabConfig();
      if (lab.backendState === "error") throwSimulatedError(lab);

      const record = findByRoomCode(input?.roomCode);
      const uniformError = () => new ApiClientError({
        status: 401,
        code: "UNAUTHORIZED",
        message: "Invalid room code or recovery credential.",
      });
      if (!record || !input?.recovery) throw uniformError();

      const currentRec = record.credentials.recovery;
      if (input.recovery.kind !== currentRec.kind) throw uniformError();
      const submittedSecret = input.recovery.kind === "code" ? input.recovery.code : input.recovery.password;
      if (submittedSecret !== currentRec.value) throw uniformError();

      validateRecoverySetup(input.newRecovery, "newRecovery");
      if (
        currentRec.kind === "password"
        && input.newRecovery.kind === "password"
        && input.newRecovery.password === currentRec.value
      ) {
        throw new ApiClientError({
          status: 400,
          code: "INVALID_REQUEST",
          message: "Choose a new recovery password different from the current one.",
          details: { field: "newRecovery" },
        });
      }

      const ownerKey = generateSecretKey();
      const nextRecoveryCode = input.newRecovery.kind === "code" ? generateSecretKey() : null;
      record.credentials.ownerKey = ownerKey;
      record.credentials.recovery = input.newRecovery.kind === "code"
        ? { kind: "code", value: /** @type {string} */ (nextRecoveryCode) }
        : { kind: "password", value: input.newRecovery.password };
      record.writeFence += 1;

      // Update mock owner grant summary cleanly.
      record.grants = record.grants.map((grant) => (
        grant.role === "owner" ? { ...grant, key: ownerKey, lastUsed: "Just now" } : grant
      ));
      currentSession = { universeId: record.universe.id, role: "owner" };

      if (lab.backendState === "lost") {
        throw new ApiClientError({
          status: 0,
          code: "NETWORK_LOST",
          message: "Recovery response was lost after commit. Do not retry with the old recovery credential.",
          uncertain: true,
        });
      }

      return {
        universe: clone(record.universe),
        role: "owner",
        permissions: permissionsForRole("owner"),
        credentials: {
          ownerKey,
          recovery: input.newRecovery.kind === "code"
            ? { kind: "code", code: /** @type {string} */ (nextRecoveryCode) }
            : { kind: "password" },
        },
      };
    },

    /**
     * @param {{ universeId: string, action: "rotate" | "revoke" }} input
     * @returns {Promise<import("./types.js").RotateViewerResult>}
     */
    async rotateViewerKey(input) {
      const lab = getLabConfig();
      if (lab.backendState === "error") throwSimulatedError(lab);
      const mode = effectiveMode(lab);
      if (mode !== "owner") {
        throw new ApiClientError({
          status: 403,
          code: "FORBIDDEN",
          message: "Only owners can rotate or revoke viewer access.",
        });
      }
      const record = universes.get(input.universeId);
      if (!record || record.state !== "active") {
        throw new ApiClientError({ status: 404, code: "NOT_FOUND", message: "Universe not found." });
      }
      record.writeFence += 1;

      if (input.action === "revoke") {
        record.credentials.viewerKey = null;
        record.grants = record.grants.map((grant) => (
          grant.role === "viewer" ? { ...grant, revoked: true, key: undefined } : grant
        ));
        return { role: "viewer", action: "revoke" };
      }

      const viewerKey = generateSecretKey();
      record.credentials.viewerKey = viewerKey;
      const hasViewer = record.grants.some((grant) => grant.role === "viewer");
      if (hasViewer) {
        record.grants = record.grants.map((grant) => (
          grant.role === "viewer"
            ? { ...grant, key: viewerKey, revoked: false, lastUsed: "Rotated just now" }
            : grant
        ));
      } else {
        record.grants.push({
          id: randomUuid(),
          role: "viewer",
          label: "Read-Only Link",
          key: viewerKey,
          createdAt: new Date().toISOString().slice(0, 10),
          lastUsed: "Never",
          revoked: false,
          simulated: true,
        });
      }
      return { role: "viewer", action: "rotate", viewerKey };
    },

    /**
     * @param {string} universeId
     * @returns {Promise<{ state: "deleting" }>}
     */
    async deleteUniverse(universeId) {
      const lab = getLabConfig();
      if (lab.backendState === "error") throwSimulatedError(lab);
      const mode = effectiveMode(lab);
      if (mode !== "owner") {
        throw new ApiClientError({
          status: 403,
          code: "FORBIDDEN",
          message: "Only owners can delete this universe.",
        });
      }
      const record = universes.get(universeId);
      if (!record || record.state !== "active") {
        throw new ApiClientError({ status: 404, code: "NOT_FOUND", message: "Universe not found." });
      }
      record.state = "deleting";
      record.writeFence += 1;
      record.grants = [];
      record.credentials = { ownerKey: null, viewerKey: null, recovery: { kind: "code", value: "" } };
      if (currentSession?.universeId === universeId) currentSession = null;
      return { state: "deleting" };
    },

    /**
     * Creates a galaxy plus its default `General` system at revision 0 atomically.
     * @param {{ universeId: string, name: string }} input
     */
    async createGalaxy(input) {
      const lab = getLabConfig();
      if (lab.backendState === "error") throwSimulatedError(lab);
      if (lab.backendState === "limit") throwSimulatedLimit(lab);
      if (effectiveMode(lab) === "viewer") {
        throw new ApiClientError({ status: 403, code: "FORBIDDEN", message: "Viewers have read-only access." });
      }
      const record = universes.get(input.universeId) ?? requireActiveRecord();
      if (record.state !== "active" || record.universe.id !== input.universeId) {
        throw new ApiClientError({ status: 404, code: "NOT_FOUND", message: "Universe not found." });
      }
      const name = typeof input.name === "string" ? input.name.trim() : "";
      if (!name || name.length > LIMITS.MAX_NAME_LENGTH || !name.isWellFormed()) {
        throw new ApiClientError({ status: 400, code: "INVALID_REQUEST", message: "Galaxy name must be 1–120 characters.", details: { field: "name" } });
      }
      if (record.galaxies.length >= LIMITS.MAX_GALAXIES) {
        throw new ApiClientError({ status: 409, code: "UNIVERSE_LIMIT", message: `Maximum ${LIMITS.MAX_GALAXIES} galaxies reached.`, details: { field: "galaxies", limit: LIMITS.MAX_GALAXIES } });
      }
      if (record.systems.length >= LIMITS.MAX_SYSTEMS) {
        throw new ApiClientError({ status: 409, code: "UNIVERSE_LIMIT", message: `Maximum ${LIMITS.MAX_SYSTEMS} systems reached.`, details: { field: "systems", limit: LIMITS.MAX_SYSTEMS } });
      }

      /** @type {import("./types.js").GalaxyProjection} */
      const galaxy = { id: randomUuid(), name, universeId: record.universe.id };
      /** @type {import("./types.js").SystemProjection} */
      const system = {
        id: randomUuid(),
        name: "General",
        universeId: record.universe.id,
        galaxyId: galaxy.id,
        isDefault: true,
      };
      assertCandidateBudgets(record, {
        universe: record.universe,
        galaxies: [...record.galaxies, galaxy],
        systems: [...record.systems, system],
        graphs: { ...record.graphs, [system.id]: { stars: [], connections: [] } },
        revisions: { ...record.revisions, [system.id]: 0 },
        grants: record.grants,
      }, system.id);
      record.galaxies.push(galaxy);
      record.systems.push(system);
      record.revisions[system.id] = 0;
      record.graphs[system.id] = { stars: [], connections: [] };
      record.writeFence += 1;
      return { galaxy: clone(galaxy), system: clone(system) };
    },

    /**
     * @param {{ galaxyId: string, name: string }} input
     */
    async createSystem(input) {
      const lab = getLabConfig();
      if (lab.backendState === "error") throwSimulatedError(lab);
      if (lab.backendState === "limit") throwSimulatedLimit(lab);
      if (effectiveMode(lab) === "viewer") {
        throw new ApiClientError({ status: 403, code: "FORBIDDEN", message: "Viewers have read-only access." });
      }
      const record = requireActiveRecord();
      const galaxy = record.galaxies.find((g) => g.id === input.galaxyId);
      if (!galaxy) {
        throw new ApiClientError({ status: 404, code: "NOT_FOUND", message: "Galaxy not found." });
      }
      const name = typeof input.name === "string" ? input.name.trim() : "";
      if (!name || name.length > LIMITS.MAX_NAME_LENGTH || !name.isWellFormed()) {
        throw new ApiClientError({ status: 400, code: "INVALID_REQUEST", message: "System name must be 1–120 characters.", details: { field: "name" } });
      }
      if (record.systems.length >= LIMITS.MAX_SYSTEMS) {
        throw new ApiClientError({ status: 409, code: "UNIVERSE_LIMIT", message: `Maximum ${LIMITS.MAX_SYSTEMS} systems reached.`, details: { field: "systems", limit: LIMITS.MAX_SYSTEMS } });
      }

      /** @type {import("./types.js").SystemProjection} */
      const system = {
        id: randomUuid(),
        name,
        universeId: record.universe.id,
        galaxyId: galaxy.id,
        isDefault: false,
      };
      assertCandidateBudgets(record, {
        universe: record.universe,
        galaxies: record.galaxies,
        systems: [...record.systems, system],
        graphs: { ...record.graphs, [system.id]: { stars: [], connections: [] } },
        revisions: { ...record.revisions, [system.id]: 0 },
        grants: record.grants,
      }, system.id);
      record.systems.push(system);
      record.revisions[system.id] = 0;
      record.graphs[system.id] = { stars: [], connections: [] };
      record.writeFence += 1;
      return { system: clone(system) };
    },

    /**
     * @param {string} systemId
     * @returns {Promise<import("./types.js").SystemSnapshot>}
     */
    async getSystemSnapshot(systemId) {
      const lab = getLabConfig();
      if (lab.backendState === "error") throwSimulatedError(lab);
      const found = locateSystem(systemId);
      if (!found) {
        throw new ApiClientError({ status: 404, code: "NOT_FOUND", message: "Star system not found." });
      }
      const { record, system } = found;
      const revision = record.revisions[system.id] ?? 0;
      const graph = lab.backendState === "empty"
        ? { stars: [], connections: [] }
        : clone(record.graphs[system.id] ?? { stars: [], connections: [] });
      return {
        system: clone(system),
        revision,
        graph,
      };
    },

    /**
     * Validates and commits a canonical system graph snapshot with optimistic concurrency.
     * @param {import("./types.js").SaveGraphInput} input
     * @returns {Promise<import("./types.js").SystemSnapshot>}
     */
    async saveSystemGraph(input) {
      const lab = getLabConfig();
      if (lab.backendState === "error") throwSimulatedError(lab);
      if (effectiveMode(lab) === "viewer") {
        throw new ApiClientError({ status: 403, code: "FORBIDDEN", message: "Viewers have read-only access." });
      }
      const found = locateSystem(input.systemId);
      if (!found) {
        throw new ApiClientError({ status: 404, code: "NOT_FOUND", message: "Star system not found." });
      }
      const { record, system } = found;

      if (lab.backendState === "limit") throwSimulatedLimit(lab);

      const { systemId: _ignoredSystemId, ...saveBody } = input;
      const validated = validateSaveBody(saveBody, {
        universeId: record.universe.id,
        galaxyId: system.galaxyId,
        systemId: system.id,
      });

      const currentRevision = record.revisions[system.id] ?? 0;
      if (lab.backendState === "conflict") {
        throw new ApiClientError({
          status: 409,
          code: "REVISION_CONFLICT",
          message: "The graph has changed. Reload its latest revision.",
          details: { currentRevision: currentRevision + 1 },
        });
      }
      if (validated.expectedRevision !== currentRevision) {
        throw new ApiClientError({
          status: 409,
          code: "REVISION_CONFLICT",
          message: "The graph has changed. Reload its latest revision.",
          details: { currentRevision },
        });
      }

      // Enforce aggregate BSON content budget before committing.
      const candidateGraphs = {
        ...record.graphs,
        [system.id]: { stars: validated.stars, connections: validated.connections },
      };
      assertCandidateBudgets(record, {
        universe: record.universe,
        galaxies: record.galaxies,
        systems: record.systems,
        graphs: candidateGraphs,
        revisions: record.revisions,
        grants: record.grants,
      }, system.id);

      const nextRevision = currentRevision + 1;
      const previousStars = record.graphs[system.id]?.stars ?? [];
      for (const prev of previousStars) {
        delete record.starColors[prev.id];
      }
      for (const committedStar of validated.stars) {
        if (committedStar.color !== undefined) {
          record.starColors[committedStar.id] = committedStar.color;
        }
      }
      record.graphs[system.id] = {
        stars: validated.stars,
        connections: validated.connections,
      };
      record.revisions[system.id] = nextRevision;
      record.writeFence += 1;

      if (lab.backendState === "lost") {
        throw new ApiClientError({
          status: 0,
          code: "NETWORK_LOST",
          message: "Save response was lost after commit. Fetch the latest revision before saving again.",
          uncertain: true,
        });
      }

      return {
        system: clone(system),
        revision: nextRevision,
        graph: clone(record.graphs[system.id]),
      };
    },

    /**
     * Returns simulated grant summaries for the Sharing & Keys UI.
     * Real backends never send credential verifiers.
     * @param {string} [universeId]
     * @returns {import("./types.js").SessionGrantSummary[]}
     */
    getGrantsSummary(universeId) {
      const record = universeId ? (universes.get(universeId) ?? requireActiveRecord()) : requireActiveRecord();
      return clone(record.grants);
    },

    /**
     * Returns the raw seeded/mock hierarchy snapshot for initializing UI state and Lab meters.
     * @param {string} [universeId]
     */
    getRawHierarchy(universeId) {
      const record = universeId ? (universes.get(universeId) ?? requireActiveRecord()) : requireActiveRecord();
      return {
        universe: clone(record.universe),
        galaxies: clone(record.galaxies),
        systems: clone(record.systems),
        revisions: clone(record.revisions),
        graphs: clone(record.graphs),
        starColors: clone(record.starColors),
        grants: clone(record.grants),
        state: record.state,
        writeFence: record.writeFence,
        sampleCredentials: record.universe.id === seedRecord.universe.id
          ? {
            roomCode: record.universe.roomCode,
            ownerKey: record.credentials.ownerKey,
            viewerKey: record.credentials.viewerKey,
            recoveryCode: record.credentials.recovery.kind === "code" ? record.credentials.recovery.value : null,
            simulated: true,
          }
          : null,
      };
    },

    /** Helper re-export for canonical payload stripping inside tests/UI. */
    buildSavePayload,
  };
}
