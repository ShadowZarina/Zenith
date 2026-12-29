const stagingApi = "http://127.0.0.1:4300";

const connectionHeaders = [
  "connection", "keep-alive", "proxy-connection", "proxy-authenticate",
  "proxy-authorization", "te", "trailer", "transfer-encoding", "upgrade",
];

function endToEndHeaders(original) {
  const headers = new Headers(original);
  const namedHeaders = headers.get("connection")?.split(",").map((name) => name.trim()) ?? [];
  for (const name of [...connectionHeaders, ...namedHeaders]) {
    if (name) headers.delete(name);
  }
  return headers;
}

function nowMs() {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

function safeLog(onLog, line) {
  if (typeof onLog !== "function") return;
  try {
    onLog(line);
  } catch {
    // Logging must never break proxy responses.
  }
}

export function createApiProxy(fetchUpstream = fetch, { onLog } = {}) {
  return async function proxyApiRequest(request) {
    const startedAt = nowMs();
    const incomingUrl = new URL(request.url);
    const pathname = incomingUrl.pathname;
    const upstreamUrl = new URL(stagingApi);
    upstreamUrl.pathname = pathname;
    upstreamUrl.search = incomingUrl.search;

    const headers = endToEndHeaders(request.headers);
    // Fetch determines the upstream host and transfer framing. The browser's
    // Origin and cookies are retained for the API's own authorization checks.
    for (const name of ["host", "content-length", "forwarded", "x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "x-real-ip"]) {
      headers.delete(name);
    }

    try {
      const upstream = await fetchUpstream(upstreamUrl, {
        method: request.method,
        headers,
        body: request.body ?? undefined,
        signal: request.signal,
        redirect: "manual",
        proxy: false,
        decompress: false,
      });
      const durationMs = Math.max(0, Math.round(nowMs() - startedAt));
      let line = `[api] ${request.method} ${pathname} -> ${upstream.status} (${durationMs}ms)`;
      if (upstream.status === 401 || upstream.status === 403 || upstream.status >= 400) {
        line += ` origin=${request.headers.get("origin") || "(none)"}`;
      }
      safeLog(onLog, line);
      return new Response(upstream.body, {
        status: upstream.status,
        statusText: upstream.statusText,
        headers: endToEndHeaders(upstream.headers),
      });
    } catch {
      const durationMs = Math.max(0, Math.round(nowMs() - startedAt));
      safeLog(onLog, `[api] ${request.method} ${pathname} -> 502 (${durationMs}ms) tunnel unreachable`);
      return Response.json({
        error: { code: "API_UNAVAILABLE", message: "The staging API is unreachable. Check the SSH tunnel." },
      }, { status: 502, headers: { "Cache-Control": "no-store" } });
    }
  };
}
