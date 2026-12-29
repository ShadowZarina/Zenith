import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { ApiError } from "../contracts/errors.js";
import { isRevision, roles, ROOM_CODE_ALPHABET, viewerAccessModes } from "../contracts/model.js";

const passwordOptions = { algorithm: "argon2id", memoryCost: 19 * 1024, timeCost: 2 };
// Issue new password verifiers only with the approved memory and CPU costs.
const passwordProfile = `$argon2id$v=19$m=${passwordOptions.memoryCost},t=${passwordOptions.timeCost},p=1$`;
// Accept bounded Argon2id v=19 PHC profiles on verify so cost upgrades stay compatible.
const passwordVerifierPattern = /^\$argon2id\$v=19\$m=([1-9]\d*),t=([1-9]\d*),p=([1-9]\d*)\$[^$]+\$[^$]+$/;

function isSupportedPasswordVerifier(verifier) {
  const match = typeof verifier === "string" ? passwordVerifierPattern.exec(verifier) : null;
  if (!match) return false;
  const [, memoryCost, timeCost, parallelism] = match.map(Number);
  return Number.isSafeInteger(memoryCost) && memoryCost >= 1024 && memoryCost <= 262_144
    && Number.isSafeInteger(timeCost) && timeCost >= 1 && timeCost <= 16
    && Number.isSafeInteger(parallelism) && parallelism >= 1 && parallelism <= 8;
}

export function generateRoomCode() {
  const bytes = randomBytes(6);
  let code = "";
  for (const byte of bytes) code += ROOM_CODE_ALPHABET[byte & 31];
  return code;
}

// Bind each digest to its purpose, even if two stored verifiers are exchanged.
function secretDigest(purpose, secret) {
  return createHash("sha256").update(`${purpose}:${secret}`).digest();
}

function issueSecret(purpose) {
  const secret = randomBytes(16).toString("base64url");
  const verifier = secretDigest(purpose, secret).toString("hex");
  return { secret, credential: { verifier, version: 1 } };
}

export function isValidAccessKey(secret) {
  return typeof secret === "string" && /^[A-Za-z0-9_-]{22}$/.test(secret);
}

export function isValidSessionToken(token) {
  return typeof token === "string" && /^[A-Za-z0-9_-]{43}$/.test(token);
}

function matchesSecret(purpose, secret, verifier) {
  if (!isValidAccessKey(secret)) return false;
  if (!/^[a-f0-9]{64}$/.test(verifier)) return false;
  return timingSafeEqual(secretDigest(purpose, secret), Buffer.from(verifier, "hex"));
}

export function hasFields(value, ...fields) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === fields.length
    && fields.every((field) => Object.hasOwn(value, field));
}

function isPasswordRecovery(recovery) {
  if (recovery?.kind !== "password" || !hasFields(recovery, "kind", "password")) return false;
  const { password } = recovery;
  return typeof password === "string" && password.length >= 12 && password.length <= 128 && password.isWellFormed();
}

export function isRecoverySetup(recovery) {
  return (recovery?.kind === "code" && hasFields(recovery, "kind")) || isPasswordRecovery(recovery);
}

export function isRecoveryProof(recovery) {
  return (recovery?.kind === "code" && hasFields(recovery, "kind", "code") && isValidAccessKey(recovery.code))
    || isPasswordRecovery(recovery);
}

async function issueRecovery(recovery) {
  if (!isRecoverySetup(recovery)) throw new ApiError("INVALID_REQUEST", { field: "recovery" });
  if (recovery.kind === "code") {
    const { secret, credential } = issueSecret("recovery");
    return { credential: { kind: "code", ...credential }, issuance: { kind: "code", code: secret } };
  }
  const verifier = await Bun.password.hash(recovery.password, passwordOptions);
  if (!verifier.startsWith(passwordProfile)) throw new ApiError("INTERNAL_ERROR");
  return { credential: { kind: "password", verifier, version: 1 }, issuance: { kind: "password" } };
}

export async function issueCredentials(recovery, viewerAccess = viewerAccessModes.key) {
  if (viewerAccess !== viewerAccessModes.key && viewerAccess !== viewerAccessModes.public) {
    throw new ApiError("INVALID_REQUEST", { field: "viewerAccess" });
  }
  const recoveryResult = await issueRecovery(recovery);
  const owner = issueSecret(roles.owner);
  const viewer = viewerAccess === viewerAccessModes.key ? issueSecret(roles.viewer) : null;
  return {
    record: {
      roomCode: generateRoomCode(),
      viewerAccess,
      credentials: {
        [roles.owner]: owner.credential,
        [roles.viewer]: viewer ? viewer.credential : { verifier: null, version: 1 },
        recovery: recoveryResult.credential,
      },
    },
    issuance: {
      ownerKey: owner.secret,
      viewerKey: viewer ? viewer.secret : null,
      recovery: recoveryResult.issuance,
    },
  };
}

function hasVerifier(credential) {
  return isRevision(credential?.version) && credential.version > 0 && typeof credential.verifier === "string";
}

export function nextCredentialVersion(credential) {
  const version = credential?.version;
  if (!Number.isSafeInteger(version) || version < 1 || version === Number.MAX_SAFE_INTEGER) {
    throw new ApiError("CONFLICT");
  }
  return version + 1;
}

export async function replaceOwnerCredentials(current, recovery) {
  const ownerVersion = nextCredentialVersion(current.owner);
  const recoveryVersion = nextCredentialVersion(current.recovery);
  const replacement = await issueRecovery(recovery);
  const owner = issueSecret(roles.owner);
  return {
    credentials: {
      ...current,
      owner: { ...owner.credential, version: ownerVersion },
      recovery: { ...replacement.credential, version: recoveryVersion },
    },
    issuance: { ownerKey: owner.secret, recovery: replacement.issuance },
  };
}

export function replaceViewerCredential(current, action) {
  const version = nextCredentialVersion(current);
  if (action === "revoke") {
    return { viewerAccess: viewerAccessModes.off, credential: { verifier: null, version } };
  }
  if (action === "public") {
    return { viewerAccess: viewerAccessModes.public, credential: { verifier: null, version } };
  }
  if (action !== "rotate") throw new ApiError("INVALID_REQUEST");
  const viewer = issueSecret(roles.viewer);
  return {
    viewerAccess: viewerAccessModes.key,
    credential: { ...viewer.credential, version },
    issuance: { viewerKey: viewer.secret },
  };
}

export function verifyAccessKey(credentials, role, key) {
  if (role !== roles.owner && role !== roles.viewer) return false;
  const credential = credentials?.[role];
  return hasVerifier(credential) && matchesSecret(role, key, credential.verifier);
}

export async function verifyRecoveryCredential(credentials, recovery) {
  const stored = credentials?.recovery;
  if (!hasVerifier(stored) || stored.kind !== recovery?.kind || !isRecoveryProof(recovery)) return false;
  if (stored.kind === "code") {
    return matchesSecret("recovery", recovery.code, stored.verifier);
  }
  if (!isSupportedPasswordVerifier(stored.verifier)) return false;

  try {
    return await Bun.password.verify(recovery.password, stored.verifier, passwordOptions.algorithm);
  } catch {
    // Bun can reject a malformed PHC string before comparing the password.
    return false;
  }
}
