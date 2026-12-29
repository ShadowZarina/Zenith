import { roles } from "../contracts/model.js";
import { WS_CLOSE_CODES, WS_CLOSE_REASONS, WS_EXPIRY_SWEEP_MS } from "./constants.js";

const SHUTDOWN_CLOSE_CODE = 1001;
const SHUTDOWN_CLOSE_REASON = "Server shutting down";

export function createLiveLifecycle({ registry, getNow = () => new Date() }) {
  let activeSweepTimer;

  function closeSocket(socket, code, reason) {
    registry.unregister(socket);
    try {
      socket.close(code, reason);
    } catch {
      // Socket may already be closed or closing.
    }
  }

  function closeSession(sessionId) {
    const targets = registry.getSessionSockets(sessionId);
    for (const socket of targets) {
      closeSocket(socket, WS_CLOSE_CODES.ACCESS_ENDED, WS_CLOSE_REASONS.ACCESS_ENDED);
    }
    return targets.length;
  }

  function closeViewerSessions(universeId) {
    let closed = 0;
    for (const socket of registry.getUniverseSockets(universeId)) {
      if (socket.data.role === roles.viewer) {
        closeSocket(socket, WS_CLOSE_CODES.ACCESS_ENDED, WS_CLOSE_REASONS.ACCESS_ENDED);
        closed++;
      }
    }
    return closed;
  }

  function closeOwnerSessionsBelowVersion(universeId, minVersion) {
    let closed = 0;
    for (const socket of registry.getUniverseSockets(universeId)) {
      if (socket.data.role === roles.owner && socket.data.credentialVersion < minVersion) {
        closeSocket(socket, WS_CLOSE_CODES.ACCESS_ENDED, WS_CLOSE_REASONS.ACCESS_ENDED);
        closed++;
      }
    }
    return closed;
  }

  function closeUniverse(
    universeId,
    code = WS_CLOSE_CODES.UNIVERSE_DELETED,
    reason = WS_CLOSE_REASONS.UNIVERSE_DELETED,
  ) {
    const targets = registry.getUniverseSockets(universeId);
    for (const socket of targets) {
      closeSocket(socket, code, reason);
    }
    return targets.length;
  }

  function sweepExpired(now = getNow()) {
    let closed = 0;
    for (const socket of registry.getAllSockets()) {
      const expiresAt = socket.data.expiresAt;
      if (!(expiresAt instanceof Date) || expiresAt <= now) {
        closeSocket(socket, WS_CLOSE_CODES.ACCESS_ENDED, WS_CLOSE_REASONS.ACCESS_ENDED);
        closed++;
      }
    }
    return closed;
  }

  function startExpirySweep(intervalMs = WS_EXPIRY_SWEEP_MS) {
    if (activeSweepTimer !== undefined) {
      clearInterval(activeSweepTimer);
    }
    const timer = setInterval(() => {
      sweepExpired();
    }, intervalMs);
    timer.unref?.();
    activeSweepTimer = timer;
    return () => {
      if (activeSweepTimer === timer) {
        activeSweepTimer = undefined;
      }
      clearInterval(timer);
    };
  }

  function closeAll(code = SHUTDOWN_CLOSE_CODE, reason = SHUTDOWN_CLOSE_REASON) {
    const targets = registry.getAllSockets();
    for (const socket of targets) {
      closeSocket(socket, code, reason);
    }
    return targets.length;
  }

  return {
    closeSocket,
    closeSession,
    closeViewerSessions,
    closeOwnerSessionsBelowVersion,
    closeUniverse,
    sweepExpired,
    startExpirySweep,
    closeAll,
  };
}
