// @ts-check

import { checkApiHealth, createJsonRequest } from "./health.js";
import {
  ACCESS_KEY_LENGTH,
  LIMITS,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  buildSavePayload,
  estimateUniverseMetrics,
  extractRoomCodeFromText,
  formatRoomCode,
  isValidAccessKey,
  isValidRoomCode,
  jsonBytesForSystem,
  normalizeRoomCode,
  stripRoomCodeMask,
} from "./limits.js";
import { createLiveApi } from "./http-client.js";
import {
  LIVE_CLOSE_ACCESS_ENDED,
  LIVE_CLOSE_UNIVERSE_DELETED,
  computeReconnectDelay,
  createLiveClient,
  resolveLiveWebSocketUrl,
} from "./live-client.js";
import { createSeedUniverseRecord } from "./seed-data.js";
import { ApiClientError, LAB_STATES, STAR_COLORS, STAR_COLOR_HEX } from "./types.js";

/**
 * Narrow live API adapter boundary for Zenith's frontend.
 * Speaks strictly to same-origin `/api/*` endpoints; Sandbox stays local and
 * never imports `mock-store.js` into production bundles.
 *
 * @param {object} [options]
 * @param {() => import("./types.js").LabConfig} [options.getLabConfig]
 * @param {typeof fetch} [options.fetchImpl]
 */
export function createZenithApi(options = {}) {
  const getLabConfig = options.getLabConfig ?? (() => ({ backendState: "ready", healthMode: "live" }));
  const live = createLiveApi({ fetchImpl: options.fetchImpl });

  return {
    /**
     * @param {{ signal?: AbortSignal }} [checkOptions]
     */
    checkHealth(checkOptions = {}) {
      return checkApiHealth({
        fetchImpl: options.fetchImpl,
        signal: checkOptions.signal,
        labConfig: getLabConfig(),
      });
    },

    access: live.access,

    hierarchy: live.hierarchy,

    graph: live.graph,

    limits: LIMITS,

    utils: {
      estimateUniverseMetrics,
      jsonBytesForSystem,
      extractRoomCodeFromText,
      stripRoomCodeMask,
      normalizeRoomCode,
      formatRoomCode,
      isValidRoomCode,
      isValidAccessKey,
      buildSavePayload,
    },

    request: createJsonRequest,
  };
}

export {
  ApiClientError,
  STAR_COLORS,
  STAR_COLOR_HEX,
  LAB_STATES,
  LIMITS,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  ACCESS_KEY_LENGTH,
  estimateUniverseMetrics,
  jsonBytesForSystem,
  extractRoomCodeFromText,
  stripRoomCodeMask,
  normalizeRoomCode,
  formatRoomCode,
  isValidRoomCode,
  isValidAccessKey,
  buildSavePayload,
  createSeedUniverseRecord,
  createLiveApi,
  createLiveClient,
  computeReconnectDelay,
  resolveLiveWebSocketUrl,
  LIVE_CLOSE_ACCESS_ENDED,
  LIVE_CLOSE_UNIVERSE_DELETED,
  checkApiHealth,
  createJsonRequest,
};
