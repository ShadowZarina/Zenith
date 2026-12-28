# B3 access lifecycle handoff

The [B2 session boundary](../b2-universe-access/handoff.md) supplies authorization, cookie handling, and the shared write fence. The [B1 lifecycle contract](../b1-backend-foundation/contracts.md#5-key-rotation-and-recovery-b3) specifies the following routes. All mutations require the configured exact origin and `X-Zenith-Request: 1`.

| Route | Input | Acknowledged result |
| --- | --- | --- |
| `POST /api/universes/recovery` | `{ roomCode, recovery, newRecovery }` | 200 with `universe`, `role`, `permissions`, `credentials: { ownerKey, recovery }` and a new owner cookie |
| `POST /api/universes/:id/keys/rotate` | `{ role: "viewer", action: "rotate" }` | 200 with `{ role: "viewer", action: "rotate", viewerKey }` |
| Same route | `{ role: "viewer", action: "revoke" }` | 200 with `{ role: "viewer", action: "revoke" }` |
| `DELETE /api/universes/:id` | Owner cookie and empty body | 202 with `{ state: "deleting" }` and a cleared cookie |

## Recovery and sharing

`access/recovery-service.js` checks the current proof on every attempt. A proof is `{ kind: "code", code }` or `{ kind: "password", password }`. The replacement is `{ kind: "code" }` or `{ kind: "password", password }`. Password reuse yields 400 only after successful verification. A failed proof or replay yields the same 401. Recovery uses the B2 rate limits and needs no existing session.

The replacement owner and recovery versions advance in the same write that issues the new owner session. Previous owner keys and sessions lose access. Viewer credentials and current viewer grants survive. The frontend should display the replacement secrets once. If the reply is lost, show an uncertain outcome and avoid retrying the consumed code.

`access/sharing.js` changes the viewer verifier and version, pruning stale viewer grants in the same write. A viewer cannot manage sharing. A role failure within the current universe gives 403. A different universe gives 404. The owner keeps their session. B6 should close affected sockets after the committed version change and recheck authority on later requests.

**Product decision for B5.2.1.** The [PRD](../../../../../prd/README.md#owner-recovery) describes replacing a recovery code while signed in. The approved HTTP contract covers replacement during recovery and viewer key management. A separate signed-in replacement needs a decision about whether the owner session alone is sufficient proof and which grants to revoke.

## Deletion and cleanup

`universes/deletion-service.js` changes the state to `deleting`, clears grants, nulls all verifiers and increments all credential versions atomically. Only an acknowledged marker returns 202. The server starts a cleanup pass at startup and repeats every minute, with at most 25 markers per pass. It waits for a pending pass during shutdown. Each delete checks the exact ID, schema version and deleting state. A later pass can resume after interruption. The [B4 handoff](../b4-graph-persistence/handoff.md) records the in-flight save test.

## Verification

The B3 checkpoint passed **21 targeted tests with 203 assertions** across recovery, sharing, deletion, API and credential suites. The full Bun 1.4.5 backend suite passed **112 tests with 1,149 assertions across 21 files**. The in-memory tests covered concurrent code consumption, password replacement, viewer isolation, revoked access and deletion. The combined B4 tests also exercised interrupted cleanup and a stale save.

On December 28, 2026 (Philippine time), the [shared B2–B4 MongoDB run](../b2-universe-access/handoff.md#isolated-mongodb-results) passed **6 tests with 100 assertions and zero failures**. Two concurrent requests with the same recovery code produced one 200 and one 401. The winning write advanced the fence and both owner and recovery versions once. The old owner key, session and recovery code failed. The viewer credential and session remained valid. The test rejected password reuse, then recovered with the new password and issued a replacement code.

The isolated revocation case returned 401 on the viewer's next read. Owner deletion returned 202, the stored universe entered `deleting` with no grants, and the previous owner session received 401 on a subsequent save. A separate cleanup case simulated a failure at the first delete call. A later `resumeDeletions` pass removed the marker and its hierarchy, a repeat pass was safe, and the sibling fixture survived until teardown. The post-run inspection found zero remaining records.

Viewer rotation and a save paused during deletion have local in-memory coverage. Independent security review, the scheduled worker on a running service and B6 socket invalidation remain pending.
