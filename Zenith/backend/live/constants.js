export const MAX_WS_CONNECTIONS = 512;
export const MAX_WS_PER_UNIVERSE = 128;
export const MAX_WS_PER_SESSION = 8;
export const MAX_WS_PAYLOAD_BYTES = 4096;
export const WS_IDLE_TIMEOUT_SEC = 60;
export const WS_EXPIRY_SWEEP_MS = 60_000;
export const WS_RETRY_AFTER_SEC = 5;

export const WS_CLOSE_CODES = Object.freeze({
  ACCESS_ENDED: 4401,
  UNIVERSE_DELETED: 4404,
});

export const WS_CLOSE_REASONS = Object.freeze({
  ACCESS_ENDED: "Access ended",
  UNIVERSE_DELETED: "Universe deleted",
});
