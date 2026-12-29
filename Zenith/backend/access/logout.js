import { currentSessionGrants } from "../contracts/model.js";
import { successResponse } from "../http.js";
import { updateUniverse } from "../universes/repository.js";
import { findSession } from "./authorization.js";
import { sessionCookie } from "./session-service.js";

export async function logoutSession(database, request, onSessionClosed) {
  const updated = await updateUniverse(database, () => findSession(database, request), ({ universe, session }) => {
    const now = new Date();
    return {
      candidate: {
        ...universe,
        sessions: currentSessionGrants(universe, now).filter((grant) => grant._id !== session._id),
      },
      result: { universeId: universe._id, sessionId: session._id },
    };
  });
  if (updated && onSessionClosed) {
    try {
      await onSessionClosed(updated.result);
    } catch {
      console.error("Zenith session close notification failed.");
    }
  }
  return successResponse({ loggedOut: true }, { headers: { "Set-Cookie": sessionCookie(request) } });
}
