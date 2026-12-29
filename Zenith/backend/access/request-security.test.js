import { expect, test } from "bun:test";
import { ApiError } from "../contracts/errors.js";
import { successResponse } from "../http.js";
import { createAccessLimiter } from "./rate-limit.js";
import { createRequestSecurity } from "./request-security.js";

const origin = "https://zenith.example";
const localOrigin = "http://localhost:3000";
const allowedOrigins = [origin, localOrigin];
const headers = { Origin: origin, "X-Zenith-Request": "1", "Content-Type": "application/json" };
const address = "192.0.2.1";
const roomCode = "ABCDEF";
const key = "A".repeat(22);
const password = "  test password 🔭  ";
const create = {
  creationAttemptId: "12345678-abcd-4abc-8abc-1234567890ab",
  name: "Orion",
  recovery: { kind: "code" },
};
const createWithDefaultViewer = { ...create, viewerAccess: "key" };
const join = { roomCode, role: "owner", key };
const recover = { roomCode, recovery: { kind: "code", code: key }, newRecovery: { kind: "password", password } };
const accepted = () => successResponse({ accepted: true });

function post(body, overrides = {}) {
  return new Request("http://127.0.0.1:4300/api/example", {
    method: "POST",
    headers: { ...headers, ...overrides },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

async function expectError(response, status, code) {
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  expect(response.headers.get("access-control-allow-origin")).toBeNull();
  const { error } = await response.json();
  expect(error.code).toBe(code);
  return error;
}

test("every mutation requires the exact configured origin and request header", () => {
  const security = createRequestSecurity({ allowedOrigins });
  const invalid = [
    {}, { Origin: origin }, { "X-Zenith-Request": "1" },
    ...["null", origin + "/", origin + ".attacker.example", origin + ":443", "http://zenith.example",
      "http://localhost:3001", origin + ", " + localOrigin].map((Origin) => ({ ...headers, Origin })),
    ...["0", "true", "1, 1"].map((value) => ({ ...headers, "X-Zenith-Request": value })),
  ];
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    for (const invalidHeaders of invalid) {
      const request = new Request(origin, { method, headers: invalidHeaders });
      expect(() => security.requireMutation(request)).toThrow("This operation is not permitted.");
    }
    for (const Origin of allowedOrigins) {
      const request = new Request(origin, { method, headers: { ...headers, Origin } });
      expect(() => security.requireMutation(request)).not.toThrow();
    }
  }
});

test("a bodyless DELETE checks both headers before rejecting unexpected content", () => {
  const security = createRequestSecurity({ allowedOrigins });
  const remove = (requestHeaders, body) => security.requireBodylessMutation(
    new Request(origin, { method: "DELETE", headers: requestHeaders, body }),
  );
  const valid = { Origin: origin, "X-Zenith-Request": "1" };
  expect(() => remove(valid)).not.toThrow();
  expect(() => remove({ ...valid, "Content-Length": "0" })).not.toThrow();
  expect(() => remove({ Origin: origin })).toThrow("This operation is not permitted.");
  expect(() => remove({ "X-Zenith-Request": "1" }, "{}")).toThrow("This operation is not permitted.");
  expect(() => remove(valid, "{}")).toThrow("The request is invalid.");
  expect(() => remove({ ...valid, "Content-Length": "1" })).toThrow("The request is invalid.");
});

test("public operations reject CSRF failures before reading the body or invoking a handler", async () => {
  const security = createRequestSecurity({ allowedOrigins });
  let calls = 0;
  for (const operation of ["create", "join", "recover"]) {
    const request = post("{", { Origin: "https://attacker.example" });
    const response = await security[operation](request, address, () => calls++);
    await expectError(response, 403, "FORBIDDEN");
    expect(request.bodyUsed).toBe(false);
  }
  expect(calls).toBe(0);
});

test("access JSON has a 4 KiB limit on both declared and actual bytes", async () => {
  const security = createRequestSecurity({ allowedOrigins });
  const json = JSON.stringify(create);
  const exact = json.padEnd(4096);
  expect((await security.create(post(exact), address, accepted)).status).toBe(200);
  for (const operation of ["create", "join", "recover"]) {
    const declared = post(json, { "Content-Length": "4097" });
    await expectError(await security[operation](declared, address, accepted), 413, "PAYLOAD_TOO_LARGE");
    expect(declared.bodyUsed).toBe(false);
    const actual = post(exact + " ");
    await expectError(await security[operation](actual, address, accepted), 413, "PAYLOAD_TOO_LARGE");
    await expectError(await security[operation](post("{"), address, accepted), 400, "INVALID_REQUEST");
    const text = post(json, { "Content-Type": "text/plain" });
    await expectError(await security[operation](text, address, accepted), 415, "UNSUPPORTED_MEDIA_TYPE");
  }
});

test("handlers receive canonical identifiers and names with the original credential values", async () => {
  const security = createRequestSecurity({ allowedOrigins });
  const inputs = [];
  const handler = (input) => {
    inputs.push(input);
    return accepted();
  };
  const setup = { kind: "password", password };
  await security.create(post({ ...create, creationAttemptId: create.creationAttemptId.toUpperCase(), name: "  Orion  " }), address, handler);
  await security.create(post({ ...create, recovery: setup, viewerAccess: "public" }), address, handler);
  await security.join(post({ ...join, roomCode: " abcdef " }), address, handler);
  await security.join(post({ ...join, role: "viewer" }), address, handler);
  await security.join(post({ roomCode, role: "viewer" }), address, handler);
  await security.join(post({ roomCode, role: "viewer", key: "" }), address, handler);
  await security.recover(post({ ...recover, roomCode: "abcdef" }), address, handler);
  await security.recover(post({ roomCode, recovery: setup, newRecovery: { kind: "code" } }), address, handler);
  expect(inputs).toEqual([
    createWithDefaultViewer, { ...create, recovery: setup, viewerAccess: "public" }, join, { ...join, role: "viewer" },
    { roomCode, role: "viewer", key: "" }, { roomCode, role: "viewer", key: "" },
    recover, { roomCode, recovery: setup, newRecovery: { kind: "code" } },
  ]);
});

test("strict shapes reject unknown, missing and mixed fields before any work", async () => {
  const security = createRequestSecurity({ allowedOrigins });
  let calls = 0;
  const invalid = [
    ["create", null], ["create", []], ["create", { ...create, ownerKey: key }],
    ["create", { ...create, creationAttemptId: "12345678-abcd-4abc-7abc-1234567890ab" }],
    ["create", { ...create, creationAttemptId: "12345678-abcd-1abc-8abc-1234567890ab" }],
    ["create", { ...create, name: " " }], ["create", { ...create, name: "a".repeat(121) }],
    ["create", { ...create, name: "\ud800" }], ["create", { ...create, recovery: { kind: "code", code: key } }],
    ["create", { ...create, recovery: { kind: "password", password: "a".repeat(11) } }],
    ["create", { ...create, recovery: { kind: "password", password: "a".repeat(129) } }],
    ["create", { ...create, recovery: { kind: "password", password: password + "\ud800" } }],
    ["create", { ...create, viewerAccess: "off" }],
    ["create", { ...create, viewerAccess: "invalid" }],
    ["join", { ...join, extra: key }], ["join", { roomCode, role: "owner" }],
    ["join", { ...join, ["__proto__"]: { key } }],
    ["recover", { ...recover, newRecovery: { kind: "password", password, code: key } }],
    ["recover", { ...recover, newRecovery: { kind: "code", password } }],
    ["recover", { roomCode, recovery: recover.recovery }],
  ];
  for (const [operation, input] of invalid) {
    const response = await security[operation](post(input), address, () => calls++);
    const error = await expectError(response, 400, "INVALID_REQUEST");
    expect(JSON.stringify(error)).not.toContain(key);
    expect(JSON.stringify(error)).not.toContain(password);
  }
  expect(calls).toBe(0);
});

test("invalid credentials, absent rooms and revoked access share a detail-free 401", async () => {
  const security = createRequestSecurity({ allowedOrigins });
  const expected = { code: "UNAUTHORIZED", message: "Valid access is required." };
  for (const input of [
    { ...join, roomCode: "invalid" }, { ...join, roomCode: "0BCDEF" }, { ...join, roomCode: "OBCDEF" },
    { ...join, roomCode: "1BCDEF" }, { ...join, roomCode: "IBCDEF" }, { ...join, role: "editor" },
    { ...join, key: "" }, { ...join, key: "A".repeat(43) },
    { ...join, key: key + "=" }, { ...join, key: null },
    { roomCode, role: "viewer", key: "A".repeat(43) },
    { roomCode, role: "viewer", key: null },
  ]) {
    const response = await security.join(post(input), address, accepted);
    expect(await expectError(response, 401, "UNAUTHORIZED")).toEqual(expected);
  }
  for (const recovery of [
    { kind: "code", code: "wrong" }, { kind: "code", code: key, password },
    { kind: "password", password: "short" }, { kind: "other" },
  ]) {
    const response = await security.recover(post({ ...recover, recovery }), address, accepted);
    expect(await expectError(response, 401, "UNAUTHORIZED")).toEqual(expected);
  }
  for (const reason of ["missing", "revoked", "wrong role", "wrong key", "replayed code"]) {
    const deny = async () => { throw new ApiError("UNAUTHORIZED", { reason, roomCode, key, password }); };
    const response = await security.join(post(join), address, deny);
    expect(await expectError(response, 401, "UNAUTHORIZED")).toEqual(expected);
  }
  const failure = await security.recover(post(recover), address, async () => { throw new Error(password); });
  const error = await expectError(failure, 500, "INTERNAL_ERROR");
  expect(JSON.stringify(error)).not.toContain(password);
});

test("blocked operations return a safe 429 with rounded Retry-After and safe structured log before expensive work", async () => {
  const cases = [["create", create, 5, "2"], ["join", join, 15, "2"], ["recover", recover, 5, "542"]];
  const originalWarn = console.warn;
  const warnings = [];
  console.warn = (...args) => warnings.push(args.map(String).join(" "));
  try {
    for (const [operation, input, limit, retryAfter] of cases) {
      let time = 0;
      const limiter = createAccessLimiter({ now: () => time });
      const security = createRequestSecurity({ allowedOrigins, limiter });
      let calls = 0;
      const handler = () => {
        calls++;
        throw new ApiError("UNAUTHORIZED");
      };
      for (let index = 0; index < limit; index++) {
        expect((await security[operation](post(input), address, handler)).status).toBe(401);
      }
      warnings.length = 0;
      time = 58_999;
      const blocked = await security[operation](post(input), address, handler);
      expect(blocked.headers.get("retry-after")).toBe(retryAfter);
      expect(await expectError(blocked, 429, "RATE_LIMITED")).toEqual({
        code: "RATE_LIMITED", message: "Too many requests. Try again later.",
      });
      expect(calls).toBe(limit);
      expect(warnings).toHaveLength(1);
      expect(JSON.parse(warnings[0])).toEqual({
        event: "access.rate_limited",
        operation,
        retryAfter: Number(retryAfter),
      });
      for (const secret of [roomCode, key, password, password.trim(), address]) {
        expect(warnings[0]).not.toContain(secret);
      }
    }
  } finally {
    console.warn = originalWarn;
  }
});

test("forwarding headers and cookies cannot bypass a shared proxy or unknown-peer limit", async () => {
  for (const peer of ["127.0.0.1", undefined]) {
    const limiter = createAccessLimiter({ now: () => 0 });
    const security = createRequestSecurity({ allowedOrigins, limiter });
    for (let index = 1; index <= 6; index++) {
      const ip = `192.0.2.${index}`;
      const request = post(create, {
        Forwarded: `for=${ip}`, "X-Forwarded-For": ip, "X-Real-IP": ip, Cookie: `zenith_session=${index}`,
      });
      const response = await security.create(request, peer, accepted);
      expect(response.status).toBe(index <= 5 ? 200 : 429);
    }
  }
});
