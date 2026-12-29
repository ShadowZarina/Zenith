import {
  collections, hierarchyUpdatedEvent, isDomainId, isRevision, systemUpdatedEvent,
  UNIVERSE_SCHEMA_VERSION, universeStates,
} from "../contracts/model.js";
import { logDatabaseError } from "../http.js";
import { WS_CLOSE_CODES, WS_CLOSE_REASONS } from "./constants.js";
import { isSocketGrantCurrent, sendLiveMessage } from "./subscriptions.js";

const PUBLISH_PROJECTION = Object.freeze({
  galaxies: 0,
  systems: 0,
  "sessions.tokenVerifier": 0,
});

export function createPublishHandler({ getDatabase, registry, lifecycle, getNow = () => new Date() }) {
  async function onSystemUpdated(event) {
    if (!isDomainId(event?.universeId) || !isDomainId(event?.systemId) || !isRevision(event?.revision)) {
      return;
    }

    if (registry.getSystemSubscribers(event.universeId, event.systemId).length === 0) {
      return;
    }

    let universe;
    try {
      universe = await getDatabase().collection(collections.universes).findOne(
        { _id: event.universeId, schemaVersion: UNIVERSE_SCHEMA_VERSION },
        { projection: PUBLISH_PROJECTION },
      );
    } catch (error) {
      logDatabaseError("livePublish", error);
      // A missed final update would leave a healthy-looking socket stale indefinitely.
      for (const socket of registry.getSystemSubscribers(event.universeId, event.systemId)) {
        lifecycle.closeSocket(socket, 1011, "Live refresh required");
      }
      return;
    }

    if (!universe || universe.state === universeStates.deleting) {
      lifecycle.closeUniverse(
        event.universeId,
        WS_CLOSE_CODES.UNIVERSE_DELETED,
        WS_CLOSE_REASONS.UNIVERSE_DELETED,
      );
      return;
    }

    const subscribers = registry.getSystemSubscribers(event.universeId, event.systemId);
    if (subscribers.length === 0) return;

    const now = getNow();
    const payload = JSON.stringify(systemUpdatedEvent(event.universeId, event.systemId, event.revision));
    for (const socket of subscribers) {
      if (!registry.hasSocket(socket)) continue;
      if (!isSocketGrantCurrent(socket.data, universe, now)) {
        lifecycle.closeSocket(socket, WS_CLOSE_CODES.ACCESS_ENDED, WS_CLOSE_REASONS.ACCESS_ENDED);
        continue;
      }
      sendLiveMessage(registry, socket, payload);
    }
  }

  async function onHierarchyUpdated(event) {
    if (!isDomainId(event?.universeId)) {
      return;
    }

    if (registry.getUniverseSockets(event.universeId).length === 0) {
      return;
    }

    let universe;
    try {
      universe = await getDatabase().collection(collections.universes).findOne(
        { _id: event.universeId, schemaVersion: UNIVERSE_SCHEMA_VERSION },
        { projection: PUBLISH_PROJECTION },
      );
    } catch (error) {
      logDatabaseError("livePublishHierarchy", error);
      for (const socket of registry.getUniverseSockets(event.universeId)) {
        lifecycle.closeSocket(socket, 1011, "Live refresh required");
      }
      return;
    }

    if (!universe || universe.state === universeStates.deleting) {
      lifecycle.closeUniverse(
        event.universeId,
        WS_CLOSE_CODES.UNIVERSE_DELETED,
        WS_CLOSE_REASONS.UNIVERSE_DELETED,
      );
      return;
    }

    const sockets = registry.getUniverseSockets(event.universeId);
    if (sockets.length === 0) return;

    const now = getNow();
    const payload = JSON.stringify(hierarchyUpdatedEvent(event.universeId));
    for (const socket of sockets) {
      if (!registry.hasSocket(socket)) continue;
      if (!isSocketGrantCurrent(socket.data, universe, now)) {
        lifecycle.closeSocket(socket, WS_CLOSE_CODES.ACCESS_ENDED, WS_CLOSE_REASONS.ACCESS_ENDED);
        continue;
      }
      sendLiveMessage(registry, socket, payload);
    }
  }

  return { onSystemUpdated, onHierarchyUpdated };
}
