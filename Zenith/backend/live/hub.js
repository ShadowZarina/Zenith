import { MAX_WS_PAYLOAD_BYTES, WS_IDLE_TIMEOUT_SEC } from "./constants.js";
import { createLiveLifecycle } from "./lifecycle.js";
import { createPublishHandler } from "./publish.js";
import { createLiveRegistry, createSubscriptionHandler } from "./subscriptions.js";
import { createUpgradeHandler } from "./upgrade.js";

export function createLiveHub({
  allowedOrigins,
  getDatabase,
  getProductDatabase,
  isDatabaseReady = () => true,
  getNow = () => new Date(),
}) {
  const registry = createLiveRegistry();
  const lifecycle = createLiveLifecycle({ registry, getNow });
  const upgrade = createUpgradeHandler({ allowedOrigins, getDatabase, getProductDatabase, isDatabaseReady, registry });
  const subscriptions = createSubscriptionHandler({ getDatabase, registry, lifecycle, getNow });
  const publish = createPublishHandler({ getDatabase, registry, lifecycle, getNow });

  const websocket = {
    maxPayloadLength: MAX_WS_PAYLOAD_BYTES,
    idleTimeout: WS_IDLE_TIMEOUT_SEC,
    sendPings: true,
    open(ws) {
      if (!registry.register(ws)) {
        try {
          ws.close(1013, "Server busy");
        } catch {
          // Socket may already be closed.
        }
      }
    },
    message(ws, message) {
      void subscriptions.handleMessage(ws, message);
    },
    close(ws) {
      subscriptions.handleClose(ws);
    },
  };

  return {
    upgrade,
    websocket,
    onSystemUpdated: publish.onSystemUpdated,
    onHierarchyUpdated: publish.onHierarchyUpdated,
    closeSession: lifecycle.closeSession,
    closeViewerSessions: lifecycle.closeViewerSessions,
    closeOwnerSessionsBelowVersion: lifecycle.closeOwnerSessionsBelowVersion,
    closeUniverse: lifecycle.closeUniverse,
    sweepExpired: lifecycle.sweepExpired,
    startExpirySweep: lifecycle.startExpirySweep,
    closeAll: lifecycle.closeAll,
    counts: registry.counts,
  };
}
