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

export function createApiProxy(fetchUpstream = fetch) {
  return async function proxyApiRequest(request) {
    const incomingUrl = new URL(request.url);
    const upstreamUrl = new URL(stagingApi);
    upstreamUrl.pathname = incomingUrl.pathname;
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
      return new Response(upstream.body, {
        status: upstream.status,
        statusText: upstream.statusText,
        headers: endToEndHeaders(upstream.headers),
      });
    } catch {
      return Response.json({
        error: { code: "API_UNAVAILABLE", message: "The staging API is unreachable. Check the SSH tunnel." },
      }, { status: 502, headers: { "Cache-Control": "no-store" } });
    }
  };
}
