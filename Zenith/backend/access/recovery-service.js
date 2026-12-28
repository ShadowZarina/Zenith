import { ApiError } from "../contracts/errors.js";
import { roles } from "../contracts/model.js";
import { findActiveRoom, updateUniverse } from "../universes/repository.js";
import { replaceOwnerCredentials, verifyRecoveryCredential } from "./credentials.js";
import { issueSession } from "./session-service.js";

export async function recoverOwner(database, { roomCode, recovery, newRecovery }) {
  return updateUniverse(database, async () => {
    const universe = await findActiveRoom(database, roomCode);
    if (!await verifyRecoveryCredential(universe?.credentials, recovery)) throw new ApiError("UNAUTHORIZED");
    return { universe };
  }, async ({ universe }) => {
    if (recovery.kind === "password" && newRecovery.kind === "password" && recovery.password === newRecovery.password) {
      throw new ApiError("INVALID_REQUEST", { field: "newRecovery" });
    }
    const { credentials, issuance } = await replaceOwnerCredentials(universe.credentials, newRecovery);
    const { candidate, token } = issueSession({ ...universe, credentials }, roles.owner);
    return { candidate, result: { token, issuance } };
  });
}
