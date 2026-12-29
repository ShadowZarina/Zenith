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
  if (length !== null) {
    if (!/^\d+$/.test(length)) throw new ApiError("INVALID_REQUEST");
    const bytes = Number(length);
    if (bytes > maxBytes) {
      const details = Number.isSafeInteger(bytes)
        ? { field: "body", limit: maxBytes, bytes }
        : { field: "body", limit: maxBytes };
      throw new ApiError("PAYLOAD_TOO_LARGE", details);
    }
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
        throw new ApiError("PAYLOAD_TOO_LARGE", { field: "body", limit: maxBytes, bytes });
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

export function logServerError(method, error) {
  const safe = error instanceof ApiError ? error : new ApiError("INTERNAL_ERROR");
  if (safe.status >= 500) {
    console.error(JSON.stringify({ event: "http.error", method, status: safe.status, code: safe.code }));
  }
  return safe;
}

export function logDatabaseError(op, error) {
  const entry = {
    event: "db.error",
    op,
    errorName: typeof error?.name === "string" ? error.name : "UnknownError",
  };
  if (typeof error?.code === "number") entry.mongoCode = error.code;
  if (typeof error?.codeName === "string") entry.codeName = error.codeName;
  if (error instanceof TypeError) entry.invariant = error.message;
  console.error(JSON.stringify(entry));
}

export function createRequestHandler({ isDatabaseReady, handleProductRequest }) {
  return async function handleRequest(request, peerAddress) {
    try {
      const { pathname } = new URL(request.url);
      if (pathname !== "/api/health") {
        if (!handleProductRequest) throw new ApiError("NOT_FOUND");
        return await handleProductRequest(request, pathname, peerAddress);
      }
      if (request.method !== "GET") {
        return errorResponse(new ApiError("METHOD_NOT_ALLOWED"), { Allow: "GET" });
      }
      if (!(await isDatabaseReady())) throw new ApiError("DATABASE_UNAVAILABLE");
      return successResponse({ status: "ready" });
    } catch (error) {
      return errorResponse(logServerError(request.method, error));
    }
  };
}
