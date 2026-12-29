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

test("onLog emits secret-safe status/timing, includes origin on 403, and logs 502 tunnel unreachable", async () => {
  const logs = [];
  const proxy = createApiProxy(async (url) => {
    if (url.pathname === "/api/sessions") {
      return Response.json({ error: { code: "FORBIDDEN" } }, { status: 403 });
    }
    throw new Error("ECONNREFUSED secret");
  }, { onLog: (line) => logs.push(line) });

  const forbidden = await proxy(new Request("http://127.0.0.1:3000/api/sessions?token=supersecret", {
    method: "POST",
    headers: {
      Origin: "http://127.0.0.1:3000",
      Cookie: "zenith_session=secretcookie",
    },
    body: JSON.stringify({ key: "viewr_mock_key_0000002" }),
  }));
  expect(forbidden.status).toBe(403);

  const down = await proxy(new Request("http://127.0.0.1:3000/api/health?key=anothersecret"));
  expect(down.status).toBe(502);

  expect(logs).toHaveLength(2);
  expect(logs[0]).toMatch(/^\[api\] POST \/api\/sessions -> 403 \(\d+ms\) origin=http:\/\/127\.0\.0\.1:3000$/);
  expect(logs[1]).toMatch(/^\[api\] GET \/api\/health -> 502 \(\d+ms\) tunnel unreachable$/);
  const combined = logs.join("\n");
  expect(combined).not.toContain("supersecret");
  expect(combined).not.toContain("secretcookie");
  expect(combined).not.toContain("viewr_mock_key_0000002");
  expect(combined).not.toContain("anothersecret");
  expect(combined).not.toContain("?");
});

test("onLog omits origin on 200 and ignores logger errors without breaking the response", async () => {
  const logs = [];
  const okProxy = createApiProxy(
    async () => Response.json({ data: { status: "ready" } }, { status: 200 }),
    { onLog: (line) => logs.push(line) },
  );
  const okResponse = await okProxy(new Request("http://127.0.0.1:3000/api/health", {
    headers: { Origin: "http://127.0.0.1:3000" },
  }));
  expect(okResponse.status).toBe(200);
  expect(logs).toHaveLength(1);
  expect(logs[0]).toMatch(/^\[api\] GET \/api\/health -> 200 \(\d+ms\)$/);
  expect(logs[0]).not.toContain("origin=");

  const throwingProxy = createApiProxy(
    async () => Response.json({ data: { status: "ready" } }, { status: 200 }),
    { onLog: () => { throw new Error("log sink failed"); } },
  );
  const resilientResponse = await throwingProxy(new Request("http://127.0.0.1:3000/api/health"));
  expect(resilientResponse.status).toBe(200);
  expect(await resilientResponse.json()).toEqual({ data: { status: "ready" } });
});
