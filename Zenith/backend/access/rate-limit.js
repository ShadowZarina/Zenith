import { createHmac, randomBytes } from "node:crypto";
import { isIP } from "node:net";
import { ApiError } from "../contracts/errors.js";
import { normalizeRoomCode } from "../contracts/model.js";

const minute = 60_000;

// Only the server's connection metadata can supply an address. All unknown
// peers share one bucket, including requests arriving over a Unix socket.
function clientKey(address) {
  return typeof address === "string" && address.length <= 45 && isIP(address) ? address : null;
}

function createWindow(limit, durationMs, capacity) {
  const buckets = new Map();

  return function check(key, now) {
    // A fixed duration and a monotonic clock keep insertion order equal to
    // expiry order. A rejected attempt never extends a window.
    for (const [id, bucket] of buckets) {
      if (bucket.expiresAt > now) break;
      buckets.delete(id);
    }

    const bucket = buckets.get(key);
    if (bucket && bucket.count >= limit) return { waitMs: bucket.expiresAt - now };
    if (!bucket && buckets.size >= capacity) {
      // Keep active limits intact when an attacker supplies many distinct IDs.
      return { waitMs: buckets.values().next().value.expiresAt - now };
    }
    return {
      waitMs: 0,
      take() {
        if (bucket) bucket.count++;
        else buckets.set(key, { count: 1, expiresAt: now + durationMs });
      },
    };
  };
}

function reserve(...checks) {
  const waitMs = Math.max(...checks.map((check) => check.waitMs));
  if (waitMs > 0) return Math.ceil(waitMs / 1000);
  for (const check of checks) check.take();
  return 0;
}

// Share one instance across routes. Each check synchronously reserves an
// attempt and returns zero on admission or a Retry-After delay in seconds.
export function createAccessLimiter({ now = () => performance.now(), maxEntries = 2048 } = {}) {
  if (!Number.isSafeInteger(maxEntries) || maxEntries < 1) throw new TypeError("Invalid limiter capacity.");
  const roomKeySecret = randomBytes(32);
  const createByClient = createWindow(5, minute, maxEntries);
  const createGlobal = createWindow(20, minute, 1);
  const joinByClient = createWindow(30, minute, maxEntries);
  const joinByRoom = createWindow(15, minute, maxEntries);
  const recoveryByClient = createWindow(5, minute, maxEntries);
  const recoveryByRoom = createWindow(5, 10 * minute, maxEntries);
  const recoveryGlobal = createWindow(12, minute, 1);

  function roomKey(roomCode) {
    const normalized = normalizeRoomCode(roomCode);
    if (!normalized) throw new ApiError("UNAUTHORIZED");
    return createHmac("sha256", roomKeySecret).update(normalized).digest("hex");
  }

  return {
    checkCreate(address) {
      const time = now();
      return reserve(createByClient(clientKey(address), time), createGlobal(null, time));
    },
    checkJoin(address, roomCode) {
      const time = now();
      return reserve(joinByClient(clientKey(address), time), joinByRoom(roomKey(roomCode), time));
    },
    checkRecovery(address, roomCode) {
      const time = now();
      return reserve(
        recoveryByClient(clientKey(address), time),
        recoveryByRoom(roomKey(roomCode), time),
        recoveryGlobal(null, time),
      );
    },
  };
}
