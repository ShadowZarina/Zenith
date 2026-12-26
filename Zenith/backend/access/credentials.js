import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { ApiError } from "../contracts/errors.js";
import { isRevision, normalizeRoomCode, roles } from "../contracts/model.js";

const passwordOptions = { algorithm: "argon2id", memoryCost: 19 * 1024, timeCost: 2 };
// Only run the password verifier with the approved memory and CPU costs.
const passwordProfile = `$argon2id$v=19$m=${passwordOptions.memoryCost},t=${passwordOptions.timeCost},p=1$`;

export function generateRoomCode() {
  return normalizeRoomCode(randomBytes(6).toString("hex"));
}

// Bind each digest to its purpose, even if two stored verifiers are exchanged.
function secretDigest(purpose, secret) {
  return createHash("sha256").update(`${purpose}:${secret}`).digest();
}

function issueSecret(purpose) {
  const secret = randomBytes(32).toString("base64url");
  const verifier = secretDigest(purpose, secret).toString("hex");
  return { secret, credential: { verifier, version: 1 } };
}

function matchesSecret(purpose, secret, verifier) {
  if (typeof secret !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(secret)) return false;
  if (!/^[a-f0-9]{64}$/.test(verifier)) return false;
  return timingSafeEqual(secretDigest(purpose, secret), Buffer.from(verifier, "hex"));
}

function hasFields(value, ...fields) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === fields.length
    && fields.every((field) => Object.hasOwn(value, field));
}

function isValidPassword(password) {
  return typeof password === "string" && password.length >= 12 && password.length <= 128
    && password.isWellFormed();
}

async function issueRecovery(recovery) {
  if (recovery?.kind === "code" && hasFields(recovery, "kind")) {
    const { secret, credential } = issueSecret("recovery");
    return { credential: { kind: "code", ...credential }, issuance: { kind: "code", code: secret } };
  }
  if (recovery?.kind === "password" && hasFields(recovery, "kind", "password") && isValidPassword(recovery.password)) {
    const verifier = await Bun.password.hash(recovery.password, passwordOptions);
    if (!verifier.startsWith(passwordProfile)) throw new ApiError("INTERNAL_ERROR");
    return { credential: { kind: "password", verifier, version: 1 }, issuance: { kind: "password" } };
  }
  throw new ApiError("INVALID_REQUEST", { field: "recovery" });
}

export async function issueCredentials(recovery) {
  const recoveryResult = await issueRecovery(recovery);
  const owner = issueSecret(roles.owner);
  const viewer = issueSecret(roles.viewer);
  return {
    record: {
      roomCode: generateRoomCode(),
      credentials: {
        [roles.owner]: owner.credential,
        [roles.viewer]: viewer.credential,
        recovery: recoveryResult.credential,
      },
    },
    issuance: { ownerKey: owner.secret, viewerKey: viewer.secret, recovery: recoveryResult.issuance },
  };
}

function hasVerifier(credential) {
  return isRevision(credential?.version) && credential.version > 0 && typeof credential.verifier === "string";
}

export function verifyAccessKey(credentials, role, key) {
  if (role !== roles.owner && role !== roles.viewer) return false;
  const credential = credentials?.[role];
  return hasVerifier(credential) && matchesSecret(role, key, credential.verifier);
}

export async function verifyRecoveryCredential(credentials, recovery) {
  const stored = credentials?.recovery;
  if (!hasVerifier(stored) || stored.kind !== recovery?.kind) return false;
  if (stored.kind === "code") {
    return hasFields(recovery, "kind", "code") && matchesSecret("recovery", recovery.code, stored.verifier);
  }
  if (stored.kind !== "password" || !hasFields(recovery, "kind", "password")
    || !isValidPassword(recovery.password) || !stored.verifier.startsWith(passwordProfile)) return false;

  try {
    return await Bun.password.verify(recovery.password, stored.verifier, passwordOptions.algorithm);
  } catch {
    // Bun can reject a malformed PHC string before comparing the password.
    return false;
  }
}
