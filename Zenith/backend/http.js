import { ApiError } from "./contracts/errors.js";
import { MAX_JSON_BYTES } from "./contracts/model.js";

export { MAX_JSON_BYTES };

function json(body, status, headers) {
  const responseHeaders = new Headers(headers);
  responseHeaders.set("Cache-Control", "no-store");
  responseHeaders.set("X-Content-Type-Options", "nosniff");
  return Response.json(body, { status, headers: responseHeaders });
}

export function successResponse(data, { status = 200, headers } = {}) {
  return json({ data }, status, headers);
}

export function errorResponse(error, headers) {
  const safe = error instanceof ApiError ? error : new ApiError("INTERNAL_ERROR");
  const body = { code: safe.code, message: safe.message };
  if (safe.details !== undefined) body.details = safe.details;
  return json({ error: body }, safe.status, headers);
}

export async function readJson(request, maxBytes = MAX_JSON_BYTES) {
  const contentType = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json") throw new ApiError("UNSUPPORTED_MEDIA_TYPE");
  const length = request.headers.get("content-length");
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > maxBytes)) {
    throw new ApiError(/^\d+$/.test(length) ? "PAYLOAD_TOO_LARGE" : "INVALID_REQUEST");
  }
  if (!request.body) throw new ApiError("INVALID_REQUEST");

  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let body = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new ApiError("PAYLOAD_TOO_LARGE");
      }
      body += decoder.decode(value, { stream: true });
    }
    body += decoder.decode();
    return JSON.parse(body);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError("INVALID_REQUEST");
  } finally {
    reader.releaseLock();
  }
}

export function createRequestHandler({ isDatabaseReady }) {
  return async function handleRequest(request) {
    try {
      if (new URL(request.url).pathname !== "/api/health") {
        throw new ApiError("NOT_FOUND");
      }
      if (request.method !== "GET") {
        return errorResponse(new ApiError("METHOD_NOT_ALLOWED"), { Allow: "GET" });
      }
      if (!(await isDatabaseReady())) throw new ApiError("DATABASE_UNAVAILABLE");
      return successResponse({ status: "ready" });
    } catch (error) {
      return errorResponse(error);
    }
  };
}
