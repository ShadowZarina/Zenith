import { expect, test } from "bun:test";
import { createApiProxy } from "./api-proxy.js";

test("GET health uses the fixed tunnel address and preserves the backend response", async () => {
  const proxy = createApiProxy(async (url, options) => {
    expect(url.href).toBe("http://127.0.0.1:4300/api/health?check=1");
    expect(options.method).toBe("GET");
    expect(options.redirect).toBe("manual");
    expect(options.body).toBeUndefined();
    return Response.json({ data: { status: "ready" } }, { headers: { "Cache-Control": "no-store" } });
  });

  const response = await proxy(new Request("http://127.0.0.1:3000/api/health?check=1"));
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ data: { status: "ready" } });
});

test("forwards JSON writes, origin, cookies and upstream errors while removing connection headers", async () => {
  const proxy = createApiProxy(async (url, options) => {
    expect(url.origin).toBe("http://127.0.0.1:4300");
    expect(options.method).toBe("PUT");
    expect(options.headers.get("origin")).toBe("http://127.0.0.1:3000");
    expect(options.headers.get("cookie")).toBe("zenith_session=test");
    expect(options.headers.get("content-type")).toBe("application/json");
    expect(options.headers.has("host")).toBe(false);
    expect(options.headers.has("x-forwarded-for")).toBe(false);
    expect(options.headers.has("x-hop")).toBe(false);
    expect(await new Response(options.body).json()).toEqual({ expectedRevision: 2 });
    return Response.json({ error: { code: "REVISION_CONFLICT" } }, { status: 409, headers: { Connection: "close" } });
  });
  const response = await proxy(new Request("http://127.0.0.1:3000/api/systems/test/graph", {
    method: "PUT",
    headers: {
      Origin: "http://127.0.0.1:3000", Cookie: "zenith_session=test", "Content-Type": "application/json",
      Host: "127.0.0.1:3000", "X-Forwarded-For": "untrusted", Connection: "x-hop", "X-Hop": "test",
    },
    body: JSON.stringify({ expectedRevision: 2 }),
  }));
  expect(response.status).toBe(409);
  expect(response.headers.has("connection")).toBe(false);
  expect((await response.json()).error.code).toBe("REVISION_CONFLICT");
});

test("an unreachable API produces a safe tunnel error", async () => {
  const proxy = createApiProxy(async () => { throw new Error("internal connection details"); });
  const response = await proxy(new Request("http://127.0.0.1:3000/api/health"));
  expect(response.status).toBe(502);
  expect((await response.json()).error.code).toBe("API_UNAVAILABLE");
});
