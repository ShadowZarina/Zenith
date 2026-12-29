// @ts-check

/**
 * Shared JSDoc types and runtime constants aligned with
 * `docs/plans/backend/backend-persistence/phases/b1-backend-foundation/contracts.md`.
 */

/** @typedef {"owner" | "viewer"} Role */
/** @typedef {"owner" | "viewer" | "sandbox"} WorkspaceMode */
/** @typedef {"key" | "public" | "off"} ViewerAccessMode */

/**
 * @typedef {object} Permissions
 * @property {boolean} canEdit
 * @property {boolean} canManageAccess
 */

/**
 * @typedef {"INVALID_REQUEST"
 *   | "INVALID_GRAPH"
 *   | "UNAUTHORIZED"
 *   | "FORBIDDEN"
 *   | "NOT_FOUND"
 *   | "METHOD_NOT_ALLOWED"
 *   | "REVISION_CONFLICT"
 *   | "CONFLICT"
 *   | "UNIVERSE_LIMIT"
 *   | "PAYLOAD_TOO_LARGE"
 *   | "UNSUPPORTED_MEDIA_TYPE"
 *   | "RATE_LIMITED"
 *   | "INTERNAL_ERROR"
 *   | "DATABASE_UNAVAILABLE"
 *   | "API_UNAVAILABLE"
 *   | "NETWORK_LOST"} ApiErrorCode
 */

/**
 * @typedef {object} ApiErrorPayload
 * @property {ApiErrorCode} code
 * @property {string} message
 * @property {Record<string, unknown>} [details]
 */

/**
 * @typedef {object} UniverseProjection
 * @property {string} id
 * @property {string} name
 * @property {string} roomCode
 * @property {ViewerAccessMode} viewerAccess
 */

/**
 * @typedef {object} GalaxyProjection
 * @property {string} id
 * @property {string} name
 * @property {string} universeId
 */

/**
 * @typedef {object} SystemProjection
 * @property {string} id
 * @property {string} name
 * @property {string} universeId
 * @property {string} galaxyId
 * @property {boolean} isDefault
 */

/** @typedef {"iris" | "sky" | "rose" | "sage" | "gold"} StarColor */

/**
 * @typedef {object} StarPosition
 * @property {number} x
 * @property {number} y
 */

/**
 * Canonical persisted star record (`color` is an optional persisted `StarColor`;
 * UI defaults omitted `color` to `"iris"`).
 * @typedef {object} StarRecord
 * @property {string} id
 * @property {string} name
 * @property {string} galaxyId
 * @property {string} systemId
 * @property {StarPosition} position
 * @property {StarColor} [color]
 * @property {string} [description]
 * @property {string[]} [tags]
 */

/**
 * Canonical persisted connection record.
 * @typedef {object} ConnectionRecord
 * @property {string} id
 * @property {string} source
 * @property {string} target
 * @property {string} [label]
 * @property {string[]} tags
 */

/**
 * @typedef {object} SystemGraph
 * @property {StarRecord[]} stars
 * @property {ConnectionRecord[]} connections
 */

/**
 * @typedef {object} SystemSnapshot
 * @property {SystemProjection} system
 * @property {number} revision
 * @property {SystemGraph} graph
 */

/**
 * Simulated grant metadata for Sharing & Keys UI.
 * Real backends never return credential verifiers.
 * @typedef {object} SessionGrantSummary
 * @property {string} id
 * @property {Role} role
 * @property {string} label
 * @property {string} [key]
 * @property {string} createdAt
 * @property {string} lastUsed
 * @property {boolean} [revoked]
 * @property {boolean} [simulated]
 */

/**
 * @typedef {object} HierarchyData
 * @property {UniverseProjection} universe
 * @property {GalaxyProjection[]} galaxies
 * @property {SystemProjection[]} systems
 */

/**
 * @typedef {object} HealthResult
 * @property {"ready" | "degraded" | "unreachable"} status
 * @property {"live" | "simulated"} source
 * @property {number | null} httpStatus
 * @property {string} [code]
 * @property {string} [message]
 * @property {number | null} latencyMs
 * @property {string} checkedAt
 * @property {boolean} [aborted]
 */

/** @typedef {"ready" | "loading" | "empty" | "error" | "conflict" | "limit" | "lost"} LabBackendState */

/**
 * @typedef {object} LabConfig
 * @property {LabBackendState} [backendState]
 * @property {"401" | "429" | "503"} [errorCode]
 * @property {number} [retryAfter]
 * @property {"409" | "413"} [limitMode]
 * @property {WorkspaceMode} [role]
 * @property {"live" | "simulated" | "degraded"} [healthMode]
 * @property {number} [simulatedLatencyMs]
 */

/**
 * @typedef {{ kind: "code" } | { kind: "password", password: string }} RecoverySetupInput
 */

/**
 * @typedef {{ kind: "code", code: string } | { kind: "password", password: string }} RecoveryVerifyInput
 */

/**
 * @typedef {object} CreateUniverseInput
 * @property {string} creationAttemptId
 * @property {string} name
 * @property {RecoverySetupInput} recovery
 * @property {"key" | "public"} [viewerAccess]
 */

/**
 * @typedef {object} CreateUniverseResult
 * @property {UniverseProjection} universe
 * @property {"owner"} role
 * @property {Permissions} permissions
 * @property {{
 *   ownerKey: string,
 *   viewerKey: string | null,
 *   recovery: { kind: "code", code: string } | { kind: "password" }
 * }} credentials
 */

/**
 * @typedef {object} JoinSessionInput
 * @property {string} roomCode
 * @property {Role} role
 * @property {string} [key]
 */

/**
 * @typedef {object} SessionResult
 * @property {UniverseProjection} universe
 * @property {Role} role
 * @property {Permissions} permissions
 */

/**
 * @typedef {object} RecoverAccessInput
 * @property {string} roomCode
 * @property {RecoveryVerifyInput} recovery
 * @property {RecoverySetupInput} newRecovery
 */

/**
 * @typedef {object} RecoverAccessResult
 * @property {UniverseProjection} universe
 * @property {"owner"} role
 * @property {Permissions} permissions
 * @property {{
 *   ownerKey: string,
 *   recovery: { kind: "code", code: string } | { kind: "password" }
 * }} credentials
 */

/**
 * @typedef {{ role: "viewer", action: "rotate", viewerAccess: "key", viewerKey: string }
 *   | { role: "viewer", action: "revoke", viewerAccess: "off" }
 *   | { role: "viewer", action: "public", viewerAccess: "public" }} RotateViewerResult
 */

/**
 * @typedef {object} SaveGraphInput
 * @property {string} systemId
 * @property {number} expectedRevision
 * @property {StarRecord[]} stars
 * @property {ConnectionRecord[]} connections
 */

/**
 * @typedef {object} UniverseMetrics
 * @property {object} counts
 * @property {number} counts.galaxies
 * @property {number} counts.systems
 * @property {number} counts.activeStars
 * @property {number} counts.activeConnections
 * @property {number} counts.totalStars
 * @property {number} counts.totalConnections
 * @property {number} counts.grants
 * @property {number} counts.viewers
 * @property {object} sizes
 * @property {number} sizes.contentBytes
 * @property {number} sizes.metaBytes
 * @property {number} sizes.totalBytes
 * @property {number} sizes.activeSystemJsonBytes
 * @property {object} percents
 * @property {number} percents.galaxies
 * @property {number} percents.systems
 * @property {number} percents.activeStars
 * @property {number} percents.activeConnections
 * @property {number} percents.grants
 * @property {number} percents.viewers
 * @property {number} percents.contentBytes
 * @property {number} percents.metaBytes
 * @property {number} percents.totalBytes
 * @property {number} percents.activeSystemJsonBytes
 */

/**
 * @typedef {object} NavigationState
 * @property {"entry" | "universe" | "galaxy" | "system"} screen
 * @property {string | null} universeId
 * @property {string | null} galaxyId
 * @property {string | null} systemId
 */

/** @type {readonly StarColor[]} */
export const STAR_COLORS = Object.freeze(["iris", "sky", "rose", "sage", "gold"]);

/** @type {Readonly<Record<StarColor, string>>} */
export const STAR_COLOR_HEX = Object.freeze({
  iris: "#b9b0e4",
  sky: "#9ac0ec",
  rose: "#df9da8",
  sage: "#9fcbb8",
  gold: "#e4d4b7",
});

/**
 * @typedef {object} LabStateMeta
 * @property {LabBackendState} id
 * @property {string} label
 * @property {string} shortLabel
 * @property {string} description
 * @property {"sage" | "sky" | "muted" | "rose" | "amber"} tone
 */

/** @type {Readonly<Record<LabBackendState, LabStateMeta>>} */
export const LAB_STATES = Object.freeze({
  ready: {
    id: "ready",
    label: "Ready",
    shortLabel: "Ready",
    description: "Normal contract-true responses.",
    tone: "sage",
  },
  loading: {
    id: "loading",
    label: "Loading",
    shortLabel: "Loading",
    description: "Simulates in-flight requests and skeleton states.",
    tone: "sky",
  },
  empty: {
    id: "empty",
    label: "Empty",
    shortLabel: "Empty",
    description: "Shows zero-star / empty-system onboarding guidance.",
    tone: "muted",
  },
  error: {
    id: "error",
    label: "Error",
    shortLabel: "Error",
    description: "Simulates 401 unauthorized, 429 rate-limited, or 503 unavailable.",
    tone: "rose",
  },
  conflict: {
    id: "conflict",
    label: "Conflict",
    shortLabel: "409 Conflict",
    description: "Simulates 409 REVISION_CONFLICT with a newer server revision.",
    tone: "amber",
  },
  limit: {
    id: "limit",
    label: "Limit",
    shortLabel: "Limit / 413",
    description: "Simulates 409 UNIVERSE_LIMIT or 413 PAYLOAD_TOO_LARGE.",
    tone: "amber",
  },
  lost: {
    id: "lost",
    label: "Lost Response",
    shortLabel: "Lost",
    description: "Simulates a dropped reply after commit so clients reconcile safely.",
    tone: "rose",
  },
});

export class ApiClientError extends Error {
  /**
   * @param {object} params
   * @param {ApiErrorCode} params.code
   * @param {string} params.message
   * @param {number} [params.status]
   * @param {Record<string, unknown>} [params.details]
   * @param {number | null} [params.retryAfter]
   * @param {boolean} [params.uncertain]
   */
  constructor({ code, message, status = 0, details, retryAfter = null, uncertain = false }) {
    super(message);
    this.name = "ApiClientError";
    /** @type {number} */
    this.status = status;
    /** @type {ApiErrorCode} */
    this.code = code;
    /** @type {Record<string, unknown> | undefined} */
    this.details = details;
    /** @type {number | null} */
    this.retryAfter = retryAfter;
    /** @type {boolean} */
    this.uncertain = uncertain;
  }
}

/**
 * Returns capability flags matching B1 `permissionsForRole(role)`.
 * @param {string | null | undefined} role
 * @returns {Permissions}
 */
export function permissionsForRole(role) {
  const isOwner = role === "owner";
  return { canEdit: isOwner, canManageAccess: isOwner };
}
