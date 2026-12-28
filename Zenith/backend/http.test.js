import { expect, test } from "bun:test";
import { ApiError } from "./contracts/errors.js";
import { createRequestHandler, errorResponse, readJson, successResponse } from "./http.js";

const healthURL = "http://localhost/api/health";

test("health responds with current readiness and safe failure", async () => {
  let ready = true;
  const handle = createRequestHandler({ isDatabaseReady: () => ready });
  const response = await handle(new Request(healthURL));
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ data: { status: "ready" } });
  ready = false;
  const unavailable = await handle(new Request(healthURL));
  expect(unavailable.status).toBe(503);
  expect((await unavailable.json()).error.code).toBe("DATABASE_UNAVAILABLE");
});

test("unknown routes and methods use predictable errors", async () => {
  const handle = createRequestHandler({ isDatabaseReady: () => true });
  const missing = await handle(new Request("http://localhost/api/unknown"));
  expect(missing.status).toBe(404);
  expect((await missing.json()).error.code).toBe("NOT_FOUND");
  const wrongMethod = await handle(new Request(healthURL, { method: "POST" }));
  expect(wrongMethod.status).toBe(405);
  expect(wrongMethod.headers.get("allow")).toBe("GET");
});

test("unknown exceptions and headers cannot expose internal errors or enable caching", async () => {
  const response = errorResponse(new Error("secret URI"));
  expect(response.status).toBe(500);
  expect(await response.text()).not.toContain("secret URI");
  const created = successResponse({ id: "test" }, { status: 201, headers: { "Cache-Control": "public" } });
  expect(created.status).toBe(201);
  expect(created.headers.get("cache-control")).toBe("no-store");
});

function jsonRequest(body, headers = { "Content-Type": "application/json" }) {
  return new Request("http://localhost/api/example", { method: "POST", headers, body });
}

test("JSON parsing accepts valid JSON and rejects invalid or non-JSON bodies", async () => {
  expect(await readJson(jsonRequest('{"name":"test"}'))).toEqual({ name: "test" });
  await expect(readJson(jsonRequest("{"))).rejects.toMatchObject({ code: "INVALID_REQUEST" });
  await expect(readJson(jsonRequest("{}", { "Content-Type": "text/plain" }))).rejects.toMatchObject({ code: "UNSUPPORTED_MEDIA_TYPE" });
});

test("JSON body limits cover declared size and streamed UTF-8 bytes", async () => {
  await expect(readJson(jsonRequest("{}", { "Content-Type": "application/json", "Content-Length": "100" }), 5))
    .rejects.toMatchObject({
      status: 413,
      code: "PAYLOAD_TOO_LARGE",
      details: { field: "body", limit: 5, bytes: 100 },
    });
  let hugeHeaderError = null;
  try {
    await readJson(jsonRequest("{}", { "Content-Type": "application/json", "Content-Length": "9".repeat(400) }), 5);
  } catch (error) {
    hugeHeaderError = error;
  }
  expect(hugeHeaderError).toMatchObject({
    status: 413,
    code: "PAYLOAD_TOO_LARGE",
    details: { field: "body", limit: 5 },
  });
  expect("bytes" in hugeHeaderError.details).toBe(false);
  await expect(readJson(jsonRequest('"🌟"'), 5))
    .rejects.toMatchObject({
      status: 413,
      code: "PAYLOAD_TOO_LARGE",
      details: { field: "body", limit: 5, bytes: 6 },
    });
});

test("500 and 503 responses emit sanitized single-line http.error JSON logs", async () => {
  const logged = [];
  const originalError = console.error;
  console.error = (...args) => { logged.push(args); };
  try {
    const throwingHandle = createRequestHandler({
      isDatabaseReady: () => true,
      async handleProductRequest() {
        throw new Error("secret database password at mongodb://user:pass@host");
      },
    });
    const serverError = await throwingHandle(new Request(
      "http://localhost/api/universes/room-secret?token=query-secret",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer header-secret",
          Cookie: "session=cookie-secret",
        },
        body: JSON.stringify({ secret: "body-secret" }),
      },
    ));
    expect(serverError.status).toBe(500);
    expect((await serverError.json()).error.code).toBe("INTERNAL_ERROR");
    expect(logged).toEqual([
      [JSON.stringify({ event: "http.error", method: "POST", status: 500, code: "INTERNAL_ERROR" })],
    ]);
    const entry = logged[0][0];
    for (const leaked of [
      "secret",
      "password",
      "mongodb",
      "room-secret",
      "query-secret",
      "header-secret",
      "cookie-secret",
      "body-secret",
      "universes",
      "\n",
    ]) {
      expect(entry).not.toContain(leaked);
    }

    logged.length = 0;
    const healthHandle = createRequestHandler({ isDatabaseReady: () => false });
    const unavailableHealth = await healthHandle(new Request(healthURL));
    expect(unavailableHealth.status).toBe(503);
    expect((await unavailableHealth.json()).error.code).toBe("DATABASE_UNAVAILABLE");
    expect(logged).toEqual([
      [JSON.stringify({ event: "http.error", method: "GET", status: 503, code: "DATABASE_UNAVAILABLE" })],
    ]);

    logged.length = 0;
    const unavailableHandle = createRequestHandler({
      isDatabaseReady: () => true,
      async handleProductRequest() {
        throw new ApiError("DATABASE_UNAVAILABLE");
      },
    });
    const unavailableRoute = await unavailableHandle(
      new Request("http://localhost/api/universes/id-secret", { method: "DELETE" }),
    );
    expect(unavailableRoute.status).toBe(503);
    expect((await unavailableRoute.json()).error.code).toBe("DATABASE_UNAVAILABLE");
    expect(logged).toEqual([
      [JSON.stringify({ event: "http.error", method: "DELETE", status: 503, code: "DATABASE_UNAVAILABLE" })],
    ]);
  } finally {
    console.error = originalError;
  }
});

test("404, 400, and 401 responses do not emit http.error logs", async () => {
  const logged = [];
  const originalError = console.error;
  console.error = (...args) => { logged.push(args); };
  try {
    const missingHandle = createRequestHandler({ isDatabaseReady: () => true });
    expect((await missingHandle(new Request("http://localhost/api/unknown"))).status).toBe(404);

    const badRequestHandle = createRequestHandler({
      isDatabaseReady: () => true,
      async handleProductRequest() { throw new ApiError("INVALID_REQUEST"); },
    });
    expect((await badRequestHandle(new Request("http://localhost/api/example"))).status).toBe(400);

    const unauthorizedHandle = createRequestHandler({
      isDatabaseReady: () => true,
      async handleProductRequest() { throw new ApiError("UNAUTHORIZED"); },
    });
    expect((await unauthorizedHandle(new Request("http://localhost/api/example"))).status).toBe(401);

    expect(logged).toEqual([]);
  } finally {
    console.error = originalError;
  }
});
