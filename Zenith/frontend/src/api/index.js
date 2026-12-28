// @ts-check

import { checkApiHealth, createJsonRequest } from "./health.js";
import {
  LIMITS,
  buildSavePayload,
  estimateUniverseMetrics,
  extractRoomCodeFromText,
  formatRoomCode,
  isValidRoomCode,
  jsonBytesForSystem,
  normalizeRoomCode,
  stripRoomCodeMask,
} from "./limits.js";
import { createMockBackend, createSeedUniverseRecord } from "./mock-store.js";
import { ApiClientError, LAB_STATES, STAR_COLORS, STAR_COLOR_HEX } from "./types.js";

/**
 * Narrow API adapter boundary for Zenith's frontend.
 * Today: live `GET /api/health` + contract-true mock adapters for B2–B4.
 * As B2/B3/B4 endpoints land, swap individual groups without touching UI code.
 *
 * @param {object} [options]
 * @param {ReturnType<typeof createSeedUniverseRecord>} [options.seed]
 * @param {() => import("./types.js").LabConfig} [options.getLabConfig]
 * @param {typeof fetch} [options.fetchImpl]
 * @param {{ universeId: string, role: import("./types.js").Role } | null} [options.initialSession]
 */
export function createZenithApi(options = {}) {
  const getLabConfig = options.getLabConfig ?? (() => ({ backendState: "ready", healthMode: "live" }));
  const mock = createMockBackend({
    seed: options.seed,
    getLabConfig,
    initialSession: options.initialSession ?? null,
  });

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

    access: {
      createUniverse: mock.createUniverse,
      joinSession: mock.joinSession,
      getCurrentSession: mock.getCurrentSession,
      logoutSession: mock.logoutSession,
      getUniverse: mock.getUniverse,
      recoverAccess: mock.recoverAccess,
      rotateViewerKey: mock.rotateViewerKey,
      deleteUniverse: mock.deleteUniverse,
      getGrantsSummary: mock.getGrantsSummary,
    },

    hierarchy: {
      createGalaxy: mock.createGalaxy,
      createSystem: mock.createSystem,
      getRawHierarchy: mock.getRawHierarchy,
    },

    graph: {
      getSystemSnapshot: mock.getSystemSnapshot,
      saveSystemGraph: mock.saveSystemGraph,
    },

    limits: LIMITS,

    utils: {
      estimateUniverseMetrics,
      jsonBytesForSystem,
      extractRoomCodeFromText,
      stripRoomCodeMask,
      normalizeRoomCode,
      formatRoomCode,
      isValidRoomCode,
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
  estimateUniverseMetrics,
  jsonBytesForSystem,
  extractRoomCodeFromText,
  stripRoomCodeMask,
  normalizeRoomCode,
  formatRoomCode,
  isValidRoomCode,
  buildSavePayload,
  createSeedUniverseRecord,
  createMockBackend,
  checkApiHealth,
  createJsonRequest,
};
