import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { normalizeRoomCode, roles } from "../contracts/model.js";
import { generateRoomCode, isValidAccessKey, isValidSessionToken, issueCredentials, replaceViewerCredential, verifyAccessKey, verifyRecoveryCredential } from "./credentials.js";

const codeRecovery = { kind: "code" };

function expectedVerifier(purpose, secret) {
  return createHash("sha256").update(purpose + ":" + secret).digest("hex");
}

test("issuance generates fresh 6-char unambiguous room codes and independent 16-byte secrets", async () => {
  const { record, issuance } = await issueCredentials(codeRecovery);
  const second = await issueCredentials(codeRecovery);
  for (let i = 0; i < 64; i++) {
    const code = generateRoomCode();
    expect(code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
    expect(/[0O1I]/.test(code)).toBe(false);
  }
  expect(record.roomCode).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
  expect(normalizeRoomCode(" " + record.roomCode.toLowerCase() + " ")).toBe(record.roomCode);
  expect(second.record.roomCode).not.toBe(record.roomCode);

  const secrets = [issuance.ownerKey, issuance.viewerKey, issuance.recovery.code];
  const allSecrets = [...secrets, second.issuance.ownerKey, second.issuance.viewerKey, second.issuance.recovery.code];
  expect(new Set(allSecrets).size).toBe(allSecrets.length);
  for (const secret of allSecrets) {
    expect(secret).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(isValidAccessKey(secret)).toBe(true);
    expect(isValidSessionToken(secret)).toBe(false);
    const bytes = Buffer.from(secret, "base64url");
    expect(bytes.length).toBe(16);
    expect(bytes.toString("base64url")).toBe(secret);
  }
  expect(isValidSessionToken("X".repeat(43))).toBe(true);
  expect(isValidAccessKey("X".repeat(43))).toBe(false);
  expect(record).toEqual({
    roomCode: record.roomCode,
    viewerAccess: "key",
    credentials: {
      owner: { verifier: expectedVerifier("owner", issuance.ownerKey), version: 1 },
      viewer: { verifier: expectedVerifier("viewer", issuance.viewerKey), version: 1 },
      recovery: { kind: "code", verifier: expectedVerifier("recovery", issuance.recovery.code), version: 1 },
    },
  });
  for (const secret of secrets) expect(JSON.stringify(record)).not.toContain(secret);
});

test("public viewer issuance omits viewerKey and viewer credential transitions increment versions", async () => {
  const { record, issuance } = await issueCredentials(codeRecovery, "public");
  expect(record.viewerAccess).toBe("public");
  expect(record.credentials.viewer).toEqual({ verifier: null, version: 1 });
  expect(issuance.viewerKey).toBeNull();
  for (const bad of ["off", "invalid", null]) {
    await expect(issueCredentials(codeRecovery, bad)).rejects.toMatchObject({
      code: "INVALID_REQUEST", details: { field: "viewerAccess" },
    });
  }
  const rotated = replaceViewerCredential(record.credentials.viewer, "rotate");
  expect(rotated.viewerAccess).toBe("key");
  expect(rotated.credential.version).toBe(2);
  expect(rotated.issuance.viewerKey).toMatch(/^[A-Za-z0-9_-]{22}$/);
  const madePublic = replaceViewerCredential(rotated.credential, "public");
  expect(madePublic).toEqual({ viewerAccess: "public", credential: { verifier: null, version: 3 } });
  const revoked = replaceViewerCredential(madePublic.credential, "revoke");
  expect(revoked).toEqual({ viewerAccess: "off", credential: { verifier: null, version: 4 } });
  expect(() => replaceViewerCredential(revoked.credential, "unknown")).toThrow("The request is invalid.");
});

test("each key verifies only for its own role and universe", async () => {
  const { record: { credentials }, issuance } = await issueCredentials(codeRecovery);
  const other = await issueCredentials(codeRecovery);
  expect(verifyAccessKey(credentials, roles.owner, issuance.ownerKey)).toBe(true);
  expect(verifyAccessKey(credentials, roles.viewer, issuance.viewerKey)).toBe(true);
  expect(verifyAccessKey(credentials, roles.owner, issuance.viewerKey)).toBe(false);
  expect(verifyAccessKey(credentials, roles.viewer, issuance.ownerKey)).toBe(false);
  expect(verifyAccessKey(other.record.credentials, roles.owner, issuance.ownerKey)).toBe(false);
  expect(verifyAccessKey(other.record.credentials, roles.viewer, issuance.viewerKey)).toBe(false);
  for (const role of ["editor", "recovery", "constructor", "__proto__", null]) {
    expect(verifyAccessKey(credentials, role, issuance.ownerKey)).toBe(false);
  }
});

test("swapping verifier records cannot transfer a secret to another purpose", async () => {
  const { record: { credentials }, issuance } = await issueCredentials(codeRecovery);
  const swapped = {
    owner: credentials.viewer,
    viewer: credentials.recovery,
    recovery: { kind: "code", ...credentials.owner },
  };
  expect(verifyAccessKey(swapped, roles.owner, issuance.viewerKey)).toBe(false);
  expect(verifyAccessKey(swapped, roles.viewer, issuance.recovery.code)).toBe(false);
  expect(await verifyRecoveryCredential(swapped, { kind: "code", code: issuance.ownerKey })).toBe(false);
});

test("malformed keys, invalid versions and revoked verifiers fail closed", async () => {
  const { record: { credentials, roomCode }, issuance: { viewerKey } } = await issueCredentials(codeRecovery);
  for (const key of [undefined, null, 42, {}, "", roomCode, viewerKey.slice(1), viewerKey + "=", " " + viewerKey]) {
    expect(verifyAccessKey(credentials, roles.viewer, key)).toBe(false);
  }
  for (const verifier of [null, undefined, "", "ab", "g".repeat(64), "0".repeat(64)]) {
    expect(verifyAccessKey({ viewer: { verifier, version: 2 } }, roles.viewer, viewerKey)).toBe(false);
  }
  for (const version of [undefined, 0, -1, 1.5, "1", Number.MAX_SAFE_INTEGER + 1]) {
    const viewer = { ...credentials.viewer, version };
    expect(verifyAccessKey({ viewer }, roles.viewer, viewerKey)).toBe(false);
  }
});

test("recovery codes verify separately from access keys and passwords", async () => {
  const { record: { credentials }, issuance } = await issueCredentials(codeRecovery);
  const { code } = issuance.recovery;
  expect(await verifyRecoveryCredential(credentials, issuance.recovery)).toBe(true);
  for (const role of [roles.owner, roles.viewer]) {
    expect(verifyAccessKey(credentials, role, code)).toBe(false);
  }
  for (const candidate of [issuance.ownerKey, issuance.viewerKey, code.slice(1), null]) {
    expect(await verifyRecoveryCredential(credentials, { kind: "code", code: candidate })).toBe(false);
  }
  expect(await verifyRecoveryCredential(credentials, { kind: "password", password: code })).toBe(false);
  expect(await verifyRecoveryCredential(credentials, { kind: "code", code, password: code })).toBe(false);
  expect(await verifyRecoveryCredential({ recovery: { ...credentials.recovery, verifier: null } }, issuance.recovery)).toBe(false);
});

test("password recovery uses salted Argon2id and keeps the password out of storage and issuance", async () => {
  const password = "  test password 🔭  ";
  const recovery = { kind: "password", password };
  const { record, issuance } = await issueCredentials(recovery);
  const second = await issueCredentials(recovery);
  const { credentials } = record;
  const { verifier } = credentials.recovery;
  expect(verifier).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$[^$]+\$[^$]+$/);
  expect(second.record.credentials.recovery.verifier).not.toBe(verifier);
  expect(credentials.recovery).toEqual({ kind: "password", verifier, version: 1 });
  expect(issuance.recovery).toEqual({ kind: "password" });
  expect(JSON.stringify(record)).not.toContain(password);
  expect(JSON.stringify(issuance)).not.toContain(password);
  expect(JSON.stringify(issuance)).not.toContain(verifier);
  expect(await verifyRecoveryCredential(credentials, recovery)).toBe(true);
  expect(await verifyRecoveryCredential(credentials, { kind: "password", password: password.trim() })).toBe(false);
  expect(await verifyRecoveryCredential(credentials, { kind: "code", code: password })).toBe(false);
  for (const role of [roles.owner, roles.viewer]) {
    expect(verifyAccessKey(credentials, role, password)).toBe(false);
  }
});

test("recovery passwords preserve all 12 to 128 UTF-16 code units", async () => {
  for (const password of ["🔭".repeat(6), "a".repeat(127) + "b"]) {
    const recovery = { kind: "password", password };
    const { record } = await issueCredentials(recovery);
    expect(await verifyRecoveryCredential(record.credentials, recovery)).toBe(true);
    const changed = password.slice(0, -2) + "xy";
    expect(await verifyRecoveryCredential(record.credentials, { kind: "password", password: changed })).toBe(false);
  }
});

test("invalid or ambiguous recovery configurations are rejected without echoing input", async () => {
  const invalid = [
    undefined, null, {}, { kind: "other" }, { kind: "code", code: "client-supplied" },
    { kind: "code", password: "fixture-password" }, { kind: "password", password: "fixture-password", code: "extra" },
    ...[undefined, null, 123, "a".repeat(11), "a".repeat(129), "a".repeat(12) + "\ud800"]
      .map((password) => ({ kind: "password", password })),
  ];
  for (const input of invalid) {
    await expect(issueCredentials(input)).rejects.toMatchObject({
      code: "INVALID_REQUEST", message: "The request is invalid.", details: { field: "recovery" },
    });
  }
});

test("unsupported or malformed password verifiers fail closed", async () => {
  const recovery = { kind: "password", password: "fixture-password" };
  const unsupported = [
    null,
    "a".repeat(64),
    "$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy",
    "$argon2i$v=19$m=19456,t=2,p=1$c2FsdHNhbHQ$aGFzaGhhc2g",
    "$argon2id$v=18$m=19456,t=2,p=1$c2FsdHNhbHQ$aGFzaGhhc2g",
    "$argon2id$v=19$m=19456,t=2,p=1$bad",
    "$argon2id$v=19$m=19456,t=2,p=1$c2FsdHNhbHQ$aGFzaGhhc2g$extra",
    "$argon2id$v=19$m=019456,t=2,p=1$c2FsdHNhbHQ$aGFzaGhhc2g",
    "$argon2id$v=19$m=1023,t=2,p=1$c2FsdHNhbHQ$aGFzaGhhc2g",
    "$argon2id$v=19$m=262145,t=2,p=1$c2FsdHNhbHQ$aGFzaGhhc2g",
    "$argon2id$v=19$m=19456,t=0,p=1$c2FsdHNhbHQ$aGFzaGhhc2g",
    "$argon2id$v=19$m=19456,t=17,p=1$c2FsdHNhbHQ$aGFzaGhhc2g",
    "$argon2id$v=19$m=19456,t=2,p=0$c2FsdHNhbHQ$aGFzaGhhc2g",
    "$argon2id$v=19$m=19456,t=2,p=9$c2FsdHNhbHQ$aGFzaGhhc2g",
    "$argon2id$v=19$m=abc,t=2,p=1$c2FsdHNhbHQ$aGFzaGhhc2g",
  ];
  for (const verifier of unsupported) {
    const credentials = { recovery: { kind: "password", verifier, version: 1 } };
    expect(await verifyRecoveryCredential(credentials, recovery)).toBe(false);
  }
});

test("password recovery accepts legacy and future bounded Argon2id cost profiles", async () => {
  const password = "fixture-password-profile";
  const recovery = { kind: "password", password };
  const profiles = [
    { algorithm: "argon2id", memoryCost: 8192, timeCost: 1 },
    { algorithm: "argon2id", memoryCost: 32768, timeCost: 3 },
  ];
  for (const options of profiles) {
    const verifier = await Bun.password.hash(password, options);
    const credentials = { recovery: { kind: "password", verifier, version: 1 } };
    expect(await verifyRecoveryCredential(credentials, recovery)).toBe(true);
    expect(await verifyRecoveryCredential(credentials, { kind: "password", password: "wrong-password-1" })).toBe(false);
  }
});
