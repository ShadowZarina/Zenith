// @ts-check

import { ApiClientError } from "./types.js";

/**
 * Sleeps for `ms` milliseconds unless `signal` aborts first.
 * @param {number} ms
 * @param {AbortSignal | undefined} signal
 * @returns {Promise<boolean>} `true` if aborted early
 */
function delayWithAbort(ms, signal) {
  if (!ms || ms <= 0) return Promise.resolve(Boolean(signal?.aborted));
  if (signal?.aborted) return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve(false);
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      resolve(true);
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Builds a same-origin JSON request helper with CSRF protection headers
 * required by B2–B4 mutations (`X-Zenith-Request: 1`).
 *
 * @param {string} url
 * @param {RequestInit & { body?: unknown, fetchImpl?: typeof fetch }} [options]
 * @returns {Promise<Response>}
 */
export async function createJsonRequest(url, options = {}) {
  const { fetchImpl = fetch, headers: incomingHeaders, body, method = "GET", ...rest } = options;
  const upperMethod = String(method).toUpperCase();
  const headers = new Headers(incomingHeaders);
  headers.set("Accept", "application/json");
  if (upperMethod !== "GET" && upperMethod !== "HEAD") {
    headers.set("X-Zenith-Request", "1");
  }

  /** @type {BodyInit | undefined} */
  let serializedBody;
  if (body !== undefined) {
    if (typeof body === "string") {
      if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
      serializedBody = body;
    } else {
      headers.set("Content-Type", "application/json");
      serializedBody = JSON.stringify(body);
    }
  }

  return fetchImpl(url, {
    ...rest,
    method: upperMethod,
    headers,
    credentials: "same-origin",
    body: serializedBody,
  });
}

/**
 * Safely parses JSON from a Response without crashing on empty/proxy bodies.
 * @param {Response} response
 * @returns {Promise<any>}
 */
export async function readJsonSafe(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/**
 * Checks `GET /api/health` (or returns simulated status when Lab overrides it).
 * Handles B1 `200 ready`, B1 `503 DATABASE_UNAVAILABLE`, dev-proxy `502 API_UNAVAILABLE`,
 * and network/abort failures cleanly.
 *
 * @param {object} [options]
 * @param {typeof fetch} [options.fetchImpl]
 * @param {AbortSignal} [options.signal]
 * @param {import("./types.js").LabConfig} [options.labConfig]
 * @returns {Promise<import("./types.js").HealthResult>}
 */
export async function checkApiHealth(options = {}) {
  const { fetchImpl = fetch, signal, labConfig } = options;
  const checkedAt = new Date().toISOString();

  if (labConfig?.healthMode === "degraded") {
    return {
      status: "degraded",
      source: "simulated",
      httpStatus: 503,
      code: "DATABASE_UNAVAILABLE",
      message: "Simulated 503 database unavailable.",
      latencyMs: null,
      checkedAt,
    };
  }

  if (labConfig?.healthMode === "simulated") {
    const requestedLatency = typeof labConfig.simulatedLatencyMs === "number" && labConfig.simulatedLatencyMs >= 0
      ? Math.round(labConfig.simulatedLatencyMs)
      : 42;
    const aborted = await delayWithAbort(Math.min(requestedLatency, 400), signal);
    if (aborted) {
      return {
        status: "unreachable",
        source: "simulated",
        httpStatus: null,
        message: "Health check was cancelled.",
        latencyMs: null,
        checkedAt,
        aborted: true,
      };
    }
    return {
      status: "ready",
      source: "simulated",
      httpStatus: 200,
      latencyMs: requestedLatency,
      checkedAt,
    };
  }

  const startedAt = typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();

  try {
    const response = await fetchImpl("/api/health", {
      method: "GET",
      credentials: "same-origin",
      headers: { Accept: "application/json" },
      signal,
    });
    const endedAt = typeof performance !== "undefined" && typeof performance.now === "function"
      ? performance.now()
      : Date.now();
    const latencyMs = Math.max(0, Math.round(endedAt - startedAt));
    const payload = await readJsonSafe(response);

    if (response.status === 200 && payload?.data?.status === "ready") {
      return {
        status: "ready",
        source: "live",
        httpStatus: 200,
        latencyMs,
        checkedAt,
      };
    }

    if (response.status === 503) {
      return {
        status: "degraded",
        source: "live",
        httpStatus: 503,
        code: typeof payload?.error?.code === "string" ? payload.error.code : "DATABASE_UNAVAILABLE",
        message: typeof payload?.error?.message === "string"
          ? payload.error.message
          : "The database is temporarily unavailable.",
        latencyMs,
        checkedAt,
      };
    }

    if (response.status === 502) {
      return {
        status: "unreachable",
        source: "live",
        httpStatus: 502,
        code: typeof payload?.error?.code === "string" ? payload.error.code : "API_UNAVAILABLE",
        message: typeof payload?.error?.message === "string"
          ? payload.error.message
          : "The staging API is unreachable. Check the SSH tunnel.",
        latencyMs,
        checkedAt,
      };
    }

    return {
      status: "unreachable",
      source: "live",
      httpStatus: response.status,
      code: typeof payload?.error?.code === "string" ? payload.error.code : "INTERNAL_ERROR",
      message: typeof payload?.error?.message === "string"
        ? payload.error.message
        : `Unexpected health response (${response.status}).`,
      latencyMs,
      checkedAt,
    };
  } catch (error) {
    const aborted = Boolean(
      signal?.aborted
      || (error && typeof error === "object" && "name" in error && error.name === "AbortError"),
    );
    return {
      status: "unreachable",
      source: "live",
      httpStatus: null,
      code: "API_UNAVAILABLE",
      message: aborted ? "Health check was cancelled." : "Could not reach /api/health.",
      latencyMs: null,
      checkedAt,
      aborted,
    };
  }
}

/**
 * Helper to parse a non-OK API response into an `ApiClientError` for future live B2–B4 calls.
 * @param {Response} response
 * @returns {Promise<ApiClientError>}
 */
export async function toApiClientError(response) {
  const payload = await readJsonSafe(response);
  const retryHeader = response.headers?.get?.("Retry-After");
  let retryAfter = null;
  if (typeof retryHeader === "string" && retryHeader.trim() !== "") {
    const parsed = Number(retryHeader);
    if (Number.isFinite(parsed) && parsed >= 0) {
      retryAfter = parsed;
    }
  }
  return new ApiClientError({
    status: response.status,
    code: typeof payload?.error?.code === "string" ? payload.error.code : "INTERNAL_ERROR",
    message: typeof payload?.error?.message === "string"
      ? payload.error.message
      : `Request failed with status ${response.status}.`,
    details: payload?.error?.details && typeof payload.error.details === "object"
      ? payload.error.details
      : undefined,
    retryAfter,
  });
}
