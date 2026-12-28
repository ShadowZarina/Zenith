import { currentSessionGrants } from "../contracts/model.js";
import { successResponse } from "../http.js";
import { updateUniverse } from "../universes/repository.js";
import { findSession } from "./authorization.js";
import { sessionCookie } from "./session-service.js";

export async function logoutSession(database, request) {
  await updateUniverse(database, () => findSession(database, request), ({ universe, session }) => {
    const now = new Date();
    return {
      candidate: {
        ...universe,
        sessions: currentSessionGrants(universe, now).filter((grant) => grant._id !== session._id),
      },
    };
  });
  return successResponse({ loggedOut: true }, { headers: { "Set-Cookie": sessionCookie(request) } });
}
