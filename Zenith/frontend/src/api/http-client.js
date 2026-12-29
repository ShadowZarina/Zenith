// @ts-check

import { createJsonRequest, readJsonSafe, toApiClientError } from "./health.js";
import { isValidAccessKey, isValidRoomCode, normalizeRoomCode } from "./limits.js";
import { ApiClientError } from "./types.js";

/**
 * Checks whether a parsed 2xx JSON body matches the `{ data }` envelope contract.
 * @param {unknown} payload
 * @returns {payload is { data: NonNullable<any> }}
 */
function hasDataEnvelope(payload) {
  return (
    typeof payload === "object"
    && payload !== null
    && !Array.isArray(payload)
    && "data" in payload
    && payload.data != null
  );
}

// A successful HTTP status alone cannot prove that the one-time credentials arrived.
function hasOwnerIssuance(data, recoveryKind) {
  const { universe, credentials } = data;
  if (data.role !== "owner" || !universe?.id || !isValidRoomCode(universe.roomCode)
    || !["key", "public", "off"].includes(universe.viewerAccess)
    || !isValidAccessKey(credentials?.ownerKey) || credentials.recovery?.kind !== recoveryKind) {
    return false;
  }
  return recoveryKind === "password" || isValidAccessKey(credentials.recovery.code);
}

function hasViewerChange(data, action) {
  if (data.role !== "viewer" || data.action !== action) return false;
  if (action === "rotate") return data.viewerAccess === "key" && isValidAccessKey(data.viewerKey);
  return data.viewerAccess === (action === "public" ? "public" : "off") && data.viewerKey === undefined;
}

/**
 * Live same-origin HTTP client for Zenith B2–B4 endpoints.
 *
 * @param {object} [options]
 * @param {typeof fetch} [options.fetchImpl]
 */
export function createLiveApi({ fetchImpl = fetch } = {}) {
  /**
   * Executes a JSON request, strictly unwraps `{ data }`, and normalizes errors
   * into `ApiClientError`. Marks non-idempotent writes as `uncertain: true` when
   * commit outcome cannot be confirmed.
   *
   * @param {string} url
   * @param {object} [reqOptions]
   * @param {string} [reqOptions.method]
   * @param {unknown} [reqOptions.body]
   * @param {boolean} [reqOptions.uncertainOnFailure]
   * @param {(data: any) => boolean} [reqOptions.acceptData]
   * @param {boolean} [reqOptions.allowNotAuthenticatedNull]
   * @returns {Promise<any>}
   */
  async function requestData(url, reqOptions = {}) {
    const {
      method = "GET",
      body,
      uncertainOnFailure = false,
      acceptData,
      allowNotAuthenticatedNull = false,
    } = reqOptions;

    /** @type {Response} */
    let response;
    try {
      response = await createJsonRequest(url, {
        method,
        body,
        fetchImpl,
      });
    } catch (error) {
      if (uncertainOnFailure) {
        const isAbort = Boolean(
          error && typeof error === "object" && "name" in error && error.name === "AbortError",
        );
        throw new ApiClientError({
          status: 0,
          code: "NETWORK_LOST",
          message: isAbort
            ? "Request was aborted before receiving a response. Verify the latest state before retrying."
            : "Network connection was lost before receiving a response. Verify the latest state before retrying.",
          uncertain: true,
        });
      }
      throw new ApiClientError({
        status: 0,
        code: "API_UNAVAILABLE",
        message: "Could not reach the Zenith API.",
        uncertain: false,
      });
    }

    if (allowNotAuthenticatedNull && response.status === 401) {
      return null;
    }

    if (!response.ok) {
      const apiError = await toApiClientError(response);
      if (uncertainOnFailure && response.status >= 500) {
        throw new ApiClientError({
          status: apiError.status,
          code: apiError.code,
          message: apiError.message,
          details: apiError.details,
          retryAfter: apiError.retryAfter,
          uncertain: true,
        });
      }
      throw apiError;
    }

    const payload = await readJsonSafe(response);
    if (!hasDataEnvelope(payload) || (acceptData && !acceptData(payload.data))) {
      throw new ApiClientError({
        status: response.status,
        code: "INTERNAL_ERROR",
        message: uncertainOnFailure
          ? "Received an invalid response after submitting changes. Verify the latest state before retrying."
          : "Received an invalid response from the Zenith API.",
        uncertain: uncertainOnFailure,
      });
    }

    return payload.data;
  }

  return {
    access: {
      /**
       * @param {import("./types.js").CreateUniverseInput} input
       * @returns {Promise<import("./types.js").CreateUniverseResult>}
       */
      createUniverse({ creationAttemptId, name, recovery, viewerAccess }) {
        return requestData("/api/universes", {
          method: "POST",
          body: {
            creationAttemptId,
            name,
            recovery,
            ...(viewerAccess !== undefined ? { viewerAccess } : {}),
          },
          uncertainOnFailure: true,
          acceptData: (data) => hasOwnerIssuance(data, recovery.kind)
            && data.universe.viewerAccess === (viewerAccess ?? "key")
            && (data.universe.viewerAccess === "public"
              ? data.credentials.viewerKey === null
              : isValidAccessKey(data.credentials.viewerKey)),
        });
      },

      /**
       * @param {import("./types.js").JoinSessionInput} input
       * @returns {Promise<import("./types.js").SessionResult>}
       */
      joinSession({ roomCode, role, key }) {
        return requestData("/api/sessions", {
          method: "POST",
          body: { roomCode, role, key: key ?? "" },
          uncertainOnFailure: true,
          acceptData: (data) => data.role === role && Boolean(data.universe?.id)
            && data.universe.roomCode === normalizeRoomCode(roomCode)
            && ["key", "public", "off"].includes(data.universe.viewerAccess),
        });
      },

      /**
       * @returns {Promise<import("./types.js").SessionResult | null>}
       */
      getCurrentSession() {
        return requestData("/api/sessions/current", {
          method: "GET",
          allowNotAuthenticatedNull: true,
        });
      },

      /**
       * @returns {Promise<{ loggedOut: true }>}
       */
      logoutSession() {
        return requestData("/api/sessions/current", {
          method: "DELETE",
        });
      },

      /**
       * @param {string} universeId
       * @returns {Promise<{
       *   universe: import("./types.js").UniverseProjection,
       *   role: import("./types.js").Role,
       *   permissions: import("./types.js").Permissions,
       *   galaxies: import("./types.js").GalaxyProjection[],
       *   systems: Array<import("./types.js").SystemProjection & {
       *     revision?: number,
       *     starCount?: number,
       *     connectionCount?: number,
       *   }>
       * }>}
       */
      getUniverse(universeId) {
        return requestData(`/api/universes/${encodeURIComponent(universeId)}`, {
          method: "GET",
        });
      },

      /**
       * @param {import("./types.js").RecoverAccessInput} input
       * @returns {Promise<import("./types.js").RecoverAccessResult>}
       */
      recoverAccess({ roomCode, recovery, newRecovery }) {
        return requestData("/api/universes/recovery", {
          method: "POST",
          body: { roomCode, recovery, newRecovery },
          uncertainOnFailure: true,
          acceptData: (data) => hasOwnerIssuance(data, newRecovery.kind)
            && data.universe.roomCode === normalizeRoomCode(roomCode)
            && data.credentials.viewerKey === undefined,
        });
      },

      /**
       * @param {{ universeId: string, action: "rotate" | "revoke" | "public" }} input
       * @returns {Promise<import("./types.js").RotateViewerResult>}
       */
      rotateViewerKey({ universeId, action }) {
        return requestData(`/api/universes/${encodeURIComponent(universeId)}/keys/rotate`, {
          method: "POST",
          body: { role: "viewer", action },
          uncertainOnFailure: true,
          acceptData: (data) => hasViewerChange(data, action),
        });
      },

      /**
       * @param {string} universeId
       * @returns {Promise<{ state: "deleting" }>}
       */
      deleteUniverse(universeId) {
        return requestData(`/api/universes/${encodeURIComponent(universeId)}`, {
          method: "DELETE",
        });
      },
    },

    hierarchy: {
      /**
       * @param {{ universeId: string, name: string }} input
       * @returns {Promise<{
       *   galaxy: import("./types.js").GalaxyProjection,
       *   system: import("./types.js").SystemProjection
       * }>}
       */
      createGalaxy({ universeId, name }) {
        return requestData(`/api/universes/${encodeURIComponent(universeId)}/galaxies`, {
          method: "POST",
          body: { name },
        });
      },

      /**
       * @param {{ galaxyId: string, name: string }} input
       * @returns {Promise<{ system: import("./types.js").SystemProjection }>}
       */
      createSystem({ galaxyId, name }) {
        return requestData(`/api/galaxies/${encodeURIComponent(galaxyId)}/systems`, {
          method: "POST",
          body: { name },
        });
      },

      /**
       * @param {string} universeId
       * @param {string} name
       * @returns {Promise<{ universe: import("./types.js").UniverseProjection }>}
       */
      renameUniverse(universeId, name) {
        return requestData(`/api/universes/${encodeURIComponent(universeId)}`, {
          method: "PATCH",
          body: { name },
        });
      },

      /**
       * @param {string} galaxyId
       * @param {string} name
       * @returns {Promise<{ galaxy: import("./types.js").GalaxyProjection }>}
       */
      renameGalaxy(galaxyId, name) {
        return requestData(`/api/galaxies/${encodeURIComponent(galaxyId)}`, {
          method: "PATCH",
          body: { name },
        });
      },

      /**
       * @param {string} systemId
       * @param {string} name
       * @returns {Promise<{ system: import("./types.js").SystemProjection }>}
       */
      renameSystem(systemId, name) {
        return requestData(`/api/systems/${encodeURIComponent(systemId)}`, {
          method: "PATCH",
          body: { name },
        });
      },
    },

    graph: {
      /**
       * @param {string} systemId
       * @returns {Promise<import("./types.js").SystemSnapshot>}
       */
      getSystemSnapshot(systemId) {
        return requestData(`/api/systems/${encodeURIComponent(systemId)}`, {
          method: "GET",
        });
      },

      /**
       * @param {import("./types.js").SaveGraphInput} input
       * @returns {Promise<import("./types.js").SystemSnapshot>}
       */
      saveSystemGraph({ systemId, expectedRevision, stars, connections }) {
        return requestData(`/api/systems/${encodeURIComponent(systemId)}/graph`, {
          method: "PUT",
          body: { expectedRevision, stars, connections },
          uncertainOnFailure: true,
          acceptData: (data) => data.system?.id === systemId && data.revision === expectedRevision + 1
            && Array.isArray(data.graph?.stars) && Array.isArray(data.graph?.connections),
        });
      },
    },
  };
}
