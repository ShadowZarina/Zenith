import { expect, test } from "bun:test";
import { accessFixture, apiRequest, sessionCookiePair } from "../testing/access-fixtures.js";
import { requireSession } from "./authorization.js";
import { joinUniverse } from "./join.js";
import { logoutSession } from "./logout.js";

test("logout removes only the current grant, clears its cookie and tolerates repeat requests", async () => {
  const { database, request, credentials, universe, cookie } = await accessFixture();
  const joined = await joinUniverse(database, request, {
    roomCode: universe.roomCode, role: "viewer", key: credentials.viewerKey,
  });
  const viewer = apiRequest("/api/sessions/current", { cookie: sessionCookiePair(joined) });
  const owner = apiRequest("/api/sessions/current", { method: "DELETE", cookie });
  for (const incoming of [owner, owner, apiRequest("/api/sessions/current", { method: "DELETE" })]) {
    const response = await logoutSession(database, incoming);
    expect(await response.json()).toEqual({ data: { loggedOut: true } });
    expect(response.headers.get("set-cookie")).toBe("zenith_session=; Path=/api; HttpOnly; SameSite=Strict; Max-Age=0; Secure");
  }
  await expect(requireSession(database, owner)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  expect((await requireSession(database, viewer)).session.role).toBe("viewer");
  expect(database.records.get(universe.id).writeFence).toBe(2);
});

test("logout prunes stale grants alongside the current grant", async () => {
  const { database, request, credentials, universe, cookie } = await accessFixture();
  const joined = await joinUniverse(database, request, {
    roomCode: universe.roomCode, role: "viewer", key: credentials.viewerKey,
  });
  const stored = database.records.get(universe.id);
  stored.sessions.push({
    ...stored.sessions[0],
    _id: "expired-grant",
    tokenVerifier: "e".repeat(64),
    expiresAt: new Date(0),
  });
  const response = await logoutSession(database, apiRequest("/api/sessions/current", { method: "DELETE", cookie }));
  expect(response.status).toBe(200);
  expect(database.records.get(universe.id).sessions).toHaveLength(1);
  expect((await requireSession(database, apiRequest("/api/sessions/current", { cookie: sessionCookiePair(joined) }))).session.role)
    .toBe("viewer");
});

test("failed storage cannot report a successful logout", async () => {
  const { database, cookie } = await accessFixture();
  database.universes.replaceOne = async () => { throw new Error("private"); };
  const incoming = apiRequest("/api/sessions/current", { method: "DELETE", cookie });
  await expect(logoutSession(database, incoming)).rejects.toMatchObject({ code: "DATABASE_UNAVAILABLE" });
  expect((await requireSession(database, incoming)).session.role).toBe("owner");
});
