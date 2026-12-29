import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { verifyAccessKey, verifyRecoveryCredential } from "../access/credentials.js";
import { readSessionVerifier } from "../access/session-service.js";
import { findCurrentSession } from "../contracts/model.js";
import { memoryDatabase } from "../testing/memory-database.js";
import { createUniverse } from "./create.js";

const request = new Request("https://zenith.example/api/universes", { headers: { Origin: "https://zenith.example" } });
const input = { name: "Orion", creationAttemptId: randomUUID(), recovery: { kind: "code" } };

test("creation commits a single empty universe with an owner grant and issues secrets once", async () => {
  const database = memoryDatabase();
  const response = await createUniverse(database, request, input);
  expect(response.status).toBe(201);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const { data } = await response.json();
  const stored = database.records.get(data.universe.id);
  expect(stored).toMatchObject({ name: input.name, creationAttemptId: input.creationAttemptId, writeFence: 0, galaxies: [], systems: [] });
  expect(stored.sessions).toHaveLength(1);
  const cookie = response.headers.get("set-cookie").split(";")[0];
  const verifier = readSessionVerifier(new Request(request.url, { headers: { Cookie: cookie } }));
  expect(findCurrentSession(stored, verifier).role).toBe("owner");
  expect(data).toMatchObject({ role: "owner", permissions: { canEdit: true, canManageAccess: true } });
  expect(data.universe).toEqual({ id: stored._id, name: input.name, roomCode: stored.roomCode, viewerAccess: "key" });
  const { ownerKey, viewerKey, recovery } = data.credentials;
  expect(verifyAccessKey(stored.credentials, "owner", ownerKey)).toBe(true);
  expect(verifyAccessKey(stored.credentials, "viewer", viewerKey)).toBe(true);
  expect(await verifyRecoveryCredential(stored.credentials, recovery)).toBe(true);
  for (const secret of [ownerKey, viewerKey, recovery.code, cookie.slice("zenith_session=".length)]) {
    expect(JSON.stringify(stored)).not.toContain(secret);
  }
  await expect(createUniverse(database, request, { ...input, name: "Different" })).rejects.toMatchObject({ code: "CONFLICT" });
  expect(database.records.size).toBe(1);
});

test("password recovery never echoes the password or stores it in plaintext", async () => {
  const database = memoryDatabase();
  const password = "   fixture password   ";
  const recovery = { kind: "password", password };
  const response = await createUniverse(database, request, { ...input, recovery });
  const { data } = await response.json();
  const stored = database.records.get(data.universe.id);
  expect(data.credentials.recovery).toEqual({ kind: "password" });
  expect(JSON.stringify(stored)).not.toContain(password);
  expect(await verifyRecoveryCredential(stored.credentials, recovery)).toBe(true);
});

test("only a confirmed room collision retries and only the room code changes", async () => {
  const database = memoryDatabase();
  const insert = database.universes.insertOne;
  const attempts = [];
  database.universes.insertOne = async (record) => {
    attempts.push(structuredClone(record));
    if (attempts.length === 1) throw { code: 11000, keyPattern: { roomCode: 1 } };
    return insert(record);
  };
  const response = await createUniverse(database, request, input);
  expect(response.status).toBe(201);
  expect(attempts).toHaveLength(2);
  expect(attempts[1].roomCode).not.toBe(attempts[0].roomCode);
  expect(attempts[1]).toEqual({ ...attempts[0], roomCode: attempts[1].roomCode });
  expect(database.records.size).toBe(1);
});

test("collisions are bounded and lost acknowledgements never reissue credentials", async () => {
  const database = memoryDatabase();
  let calls = 0;
  database.universes.insertOne = async () => {
    calls++;
    throw { code: 11000, keyPattern: { roomCode: 1 } };
  };
  await expect(createUniverse(database, request, input)).rejects.toMatchObject({ code: "CONFLICT" });
  expect(calls).toBe(3);
  const uncertain = memoryDatabase();
  const insert = uncertain.universes.insertOne;
  uncertain.universes.insertOne = async (record) => {
    await insert(record);
    throw new Error("Lost acknowledgement");
  };
  await expect(createUniverse(uncertain, request, input)).rejects.toMatchObject({ code: "DATABASE_UNAVAILABLE" });
  expect(uncertain.records.size).toBe(1);
  await expect(createUniverse(uncertain, request, input)).rejects.toMatchObject({ code: "CONFLICT" });
  expect(uncertain.records.size).toBe(1);
});

test("creating a universe with public viewer access persists null verifier and returns null viewerKey", async () => {
  const database = memoryDatabase();
  const response = await createUniverse(database, request, {
    name: "Open", creationAttemptId: randomUUID(), recovery: { kind: "code" }, viewerAccess: "public",
  });
  expect(response.status).toBe(201);
  const { data } = await response.json();
  const stored = database.records.get(data.universe.id);
  expect(stored.viewerAccess).toBe("public");
  expect(stored.credentials.viewer).toEqual({ verifier: null, version: 1 });
  expect(data.universe.viewerAccess).toBe("public");
  expect(data.credentials.viewerKey).toBeNull();
  expect(data.credentials.ownerKey).toMatch(/^[A-Za-z0-9_-]{22}$/);
  expect(data.credentials.recovery.code).toMatch(/^[A-Za-z0-9_-]{22}$/);
});
