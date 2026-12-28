import { expect, test } from "bun:test";
import { accessFixture, apiRequest, sessionCookiePair } from "../testing/access-fixtures.js";
import { requireSession } from "./authorization.js";
import { verifyAccessKey, verifyRecoveryCredential } from "./credentials.js";
import { joinUniverse } from "./join.js";
import { recoverUniverse } from "./recover.js";
import { recoverOwner } from "./recovery-service.js";

test("recovering a room replaces owner access while preserving the viewer session", async () => {
  const { database, request, credentials, universe, cookie } = await accessFixture();
  const { roomCode } = universe;
  const joined = await joinUniverse(database, request, { roomCode, role: "viewer", key: credentials.viewerKey });
  const input = { roomCode, recovery: credentials.recovery, newRecovery: { kind: "code" } };
  const response = await recoverUniverse(database, request, input);
  const { data } = await response.json();
  expect(data.universe).toEqual(universe);
  expect(data.role).toBe("owner");
  expect(data.credentials.viewerKey).toBeUndefined();
  const stored = database.records.get(universe.id);
  expect(stored.credentials.owner.version).toBe(2);
  expect(stored.credentials.recovery.version).toBe(2);
  expect(stored.credentials.viewer.version).toBe(1);
  expect(verifyAccessKey(stored.credentials, "owner", credentials.ownerKey)).toBe(false);
  expect(verifyAccessKey(stored.credentials, "owner", data.credentials.ownerKey)).toBe(true);
  expect(await verifyRecoveryCredential(stored.credentials, data.credentials.recovery)).toBe(true);
  await expect(recoverOwner(database, input)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  const access = (value) => requireSession(database, apiRequest("/api/sessions/current", { cookie: value }));
  await expect(access(cookie)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  expect((await access(sessionCookiePair(response))).session.role).toBe("owner");
  expect((await access(sessionCookiePair(joined))).session.role).toBe("viewer");
});

test("a concurrent recovery consumes a one-time code only once", async () => {
  const { database, credentials, universe } = await accessFixture();
  const input = { roomCode: universe.roomCode, recovery: credentials.recovery, newRecovery: { kind: "code" } };
  const results = await Promise.allSettled([recoverOwner(database, input), recoverOwner(database, input)]);
  expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  expect(results.find((result) => result.status === "rejected").reason.code).toBe("UNAUTHORIZED");
  expect(database.records.get(universe.id).writeFence).toBe(1);
});

test("password recovery requires a different password after checking the current proof", async () => {
  const { database, credentials, universe, request } = await accessFixture();
  const password = { kind: "password", password: "fixture password" };
  const input = { roomCode: universe.roomCode, recovery: credentials.recovery, newRecovery: password };
  const issued = await recoverUniverse(database, request, input);
  expect((await issued.json()).data.credentials.recovery).toEqual({ kind: "password" });
  await expect(recoverOwner(database, { ...input, recovery: password })).rejects.toMatchObject({ code: "INVALID_REQUEST" });
  const wrong = { kind: "password", password: "another password" };
  await expect(recoverOwner(database, { ...input, recovery: wrong, newRecovery: wrong })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  const replacement = await recoverOwner(database, { ...input, recovery: password, newRecovery: wrong });
  expect(await verifyRecoveryCredential(replacement.universe.credentials, password)).toBe(false);
  expect(await verifyRecoveryCredential(replacement.universe.credentials, wrong)).toBe(true);
});

test("uncertain recovery writes never return replacement secrets or retry", async () => {
  const { database, credentials, universe } = await accessFixture();
  let attempts = 0;
  database.universes.replaceOne = async () => { attempts++; throw new Error("lost reply"); };
  await expect(recoverOwner(database, {
    roomCode: universe.roomCode, recovery: credentials.recovery, newRecovery: { kind: "code" },
  })).rejects.toMatchObject({ code: "DATABASE_UNAVAILABLE" });
  expect(attempts).toBe(1);
});
