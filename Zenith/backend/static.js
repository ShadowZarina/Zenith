import { lstatSync, realpathSync } from "node:fs";
import { isAbsolute, posix, relative, resolve, sep } from "node:path";
import { ConfigurationError } from "./config.js";
import { ApiError } from "./contracts/errors.js";
import { errorResponse } from "./http.js";

export const STATIC_CONTENT_TYPES = new Map([
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".mjs", "text/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".svg", "image/svg+xml"],
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".webp", "image/webp"],
  [".gif", "image/gif"],
  [".ico", "image/x-icon"],
  [".woff", "font/woff"],
  [".woff2", "font/woff2"],
  [".ttf", "font/ttf"],
  [".webmanifest", "application/manifest+json; charset=utf-8"],
]);

const STATIC_CONFIG_ERROR = "point to an existing directory containing index.html";
const ENCODED_UNSAFE_PATH = /%2f|%5c|%00/i;

function isPathInside(rootDir, candidatePath) {
  const rel = relative(rootDir, candidatePath);
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
}

function hasHiddenSegment(segments) {
  return segments.some((segment) => segment.startsWith("."));
}

function staticResponse(filePath, contentType, size, method) {
  const cacheControl = contentType.startsWith("text/html;") ? "no-store" : "no-cache";
  const headers = {
    "Content-Type": contentType,
    "Content-Length": String(size),
    "Cache-Control": cacheControl,
    "X-Content-Type-Options": "nosniff",
  };
  return new Response(method === "HEAD" ? null : Bun.file(filePath), { status: 200, headers });
}

export function createStaticHandler(
  staticDir,
  { realpath = realpathSync, lstat = lstatSync } = {},
) {
  if (typeof staticDir !== "string" || !staticDir.trim() || staticDir.includes("\0")) {
    throw new ConfigurationError("ZENITH_STATIC_DIR", STATIC_CONFIG_ERROR);
  }

  let rootDir;
  let indexPath;
  try {
    rootDir = realpath(resolve(staticDir.trim()));
    if (!lstat(rootDir).isDirectory()) throw new Error("Not a directory");
    indexPath = realpath(resolve(rootDir, "index.html"));
    if (!isPathInside(rootDir, indexPath) || !lstat(indexPath).isFile()) {
      throw new Error("Missing index.html");
    }
  } catch {
    throw new ConfigurationError("ZENITH_STATIC_DIR", STATIC_CONFIG_ERROR);
  }

  return function handleStatic(request) {
    const { method } = request;
    if (method !== "GET" && method !== "HEAD") {
      return errorResponse(new ApiError("METHOD_NOT_ALLOWED"), { Allow: "GET, HEAD" });
    }

    let pathname;
    try {
      ({ pathname } = new URL(request.url));
    } catch {
      return errorResponse(new ApiError("INVALID_REQUEST"));
    }

    if (ENCODED_UNSAFE_PATH.test(pathname)) {
      return errorResponse(new ApiError("NOT_FOUND"));
    }

    let decoded;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      return errorResponse(new ApiError("INVALID_REQUEST"));
    }

    if (!decoded.startsWith("/") || decoded.includes("\0") || decoded.includes("\\")) {
      return errorResponse(new ApiError("NOT_FOUND"));
    }

    if (decoded === "/") {
      try {
        const stat = lstat(indexPath);
        if (!stat.isFile()) return errorResponse(new ApiError("NOT_FOUND"));
        return staticResponse(indexPath, STATIC_CONTENT_TYPES.get(".html"), stat.size, method);
      } catch {
        return errorResponse(new ApiError("NOT_FOUND"));
      }
    }

    const segments = decoded.slice(1).split("/");
    if (segments.some((segment) => segment === "" || segment === "." || segment === ".." || segment.startsWith("."))) {
      return errorResponse(new ApiError("NOT_FOUND"));
    }

    const requestedExt = posix.extname(segments[segments.length - 1]).toLowerCase();
    if (!STATIC_CONTENT_TYPES.has(requestedExt)) {
      return errorResponse(new ApiError("NOT_FOUND"));
    }

    let realCandidate;
    let stat;
    try {
      realCandidate = realpath(resolve(rootDir, ...segments));
      if (!isPathInside(rootDir, realCandidate)) {
        return errorResponse(new ApiError("NOT_FOUND"));
      }
      const realSegments = relative(rootDir, realCandidate).split(sep);
      if (hasHiddenSegment(realSegments)) {
        return errorResponse(new ApiError("NOT_FOUND"));
      }
      const realExt = posix.extname(realSegments[realSegments.length - 1]).toLowerCase();
      const contentType = STATIC_CONTENT_TYPES.get(realExt);
      if (!contentType) {
        return errorResponse(new ApiError("NOT_FOUND"));
      }
      stat = lstat(realCandidate);
      if (!stat.isFile()) {
        return errorResponse(new ApiError("NOT_FOUND"));
      }
      return staticResponse(realCandidate, contentType, stat.size, method);
    } catch {
      return errorResponse(new ApiError("NOT_FOUND"));
    }
  };
}
