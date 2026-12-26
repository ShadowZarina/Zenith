export const errors = Object.freeze({
  INVALID_REQUEST: { status: 400, message: "The request is invalid." },
  INVALID_GRAPH: { status: 400, message: "The graph is invalid." },
  UNAUTHORIZED: { status: 401, message: "Valid access is required." },
  FORBIDDEN: { status: 403, message: "This operation is not permitted." },
  NOT_FOUND: { status: 404, message: "The requested resource was not found." },
  METHOD_NOT_ALLOWED: { status: 405, message: "This HTTP method is not supported." },
  REVISION_CONFLICT: { status: 409, message: "The graph has changed. Reload its latest revision." },
  CONFLICT: { status: 409, message: "The operation conflicts with the current state." },
  UNIVERSE_LIMIT: { status: 409, message: "This universe has reached a storage or record limit." },
  PAYLOAD_TOO_LARGE: { status: 413, message: "The request exceeds the size limit." },
  UNSUPPORTED_MEDIA_TYPE: { status: 415, message: "A JSON request body is required." },
  RATE_LIMITED: { status: 429, message: "Too many requests. Try again later." },
  INTERNAL_ERROR: { status: 500, message: "The request could not be completed." },
  DATABASE_UNAVAILABLE: { status: 503, message: "The database is currently unavailable." },
});

export class ApiError extends Error {
  constructor(code, details) {
    if (!Object.hasOwn(errors, code)) throw new TypeError("Unknown API error code.");
    super(errors[code].message);
    this.name = "ApiError";
    this.code = code;
    this.status = errors[code].status;
    // Only server-generated field paths or a verified current revision are public.
    this.details = details;
  }
}
