# B2 universe access handoff

The [B1 contracts](../b1-backend-foundation/contracts.md) govern the HTTP and storage boundaries. The [B2 slices](slices.md) describe the proposed limits. Paths below are relative to `Zenith/backend`.

## Local verification

Bun 1.4.5 passed the targeted checks and the full local suite at the B2 checkpoint. The tests exercise the mounted handler with an in-memory collection and real request and response objects.

| Slice | Tests | Result |
| --- | --- | --- |
| B2.1.1 and B2.4.1 | Credentials, rate limits and request security | 27 passed, 711 assertions |
| B2.2.1 | Session service and authorization | 9 passed, 50 assertions |
| B2.1.2 | Creation | 4 passed, 30 assertions |
| B2.2.2 and B2.3.1 | Join, logout and reads | 8 passed, 35 assertions |
| B2.4.2 | API, HTTP and indexes | 10 passed, 68 assertions |

The full `bun --no-env-file scripts/workspace.js test:backend` run passed **104 tests with 1,089 assertions across 18 files**. The full suite includes the targeted tests. Windows required access to the installed MongoDB dependencies outside the restricted shell.

## Frontend integration

Use same-origin requests with browser-managed cookies. Every mutation needs the configured exact origin and `X-Zenith-Request: 1`. JSON requests need `Content-Type: application/json`. Success data is wrapped in `data`. [B1 access contract](../b1-backend-foundation/contracts.md#4-accountless-access-b2)

| Route | Input | Success data |
| --- | --- | --- |
| `POST /api/universes` | `{ creationAttemptId, name, recovery: { kind: "code" } }` or a password setup | 201 with `universe`, `role`, `permissions`, and one-time `credentials` |
| `POST /api/sessions` | `{ roomCode, role, key }` | 200 with `universe`, `role`, `permissions` |
| `GET /api/sessions/current` | Cookie | 200 with the current access projection |
| `GET /api/universes/:id` | Cookie | 200 with the access projection, `galaxies` and `systems` |
| `DELETE /api/sessions/current` | Cookie and mutation headers, empty body | 200 with `{ loggedOut: true }` and an expired cookie |

The universe projection is `{ id, name, roomCode }`. An owner receives both permission flags. A viewer receives both flags set to false. Creation returns `ownerKey`, `viewerKey` and `recovery` inside `credentials`. Password mode returns only `{ kind: "password" }` for recovery. Code mode returns `{ kind: "code", code }`. Keep these values in memory only until the custody dialog is dismissed.

Creation and join issue the host-only `zenith_session` cookie with `Path=/api`, `HttpOnly`, `SameSite=Strict` and `Max-Age=604800`. The validated browser origin determines `Secure` behind a proxy. Only a configured loopback HTTP origin in test or staging can omit it. Logout uses the same attributes with zero age. A read never extends the expiry. [OWASP session cookies](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html#cookies)

A repeated creation attempt ID gives a generic 409. A lost response or uncertain write can leave a committed universe whose credentials were never received. Preserve the original attempt ID and communicate the uncertain outcome. Avoid automatic retries and issuing a fresh attempt ID. Only a confirmed duplicate `roomCode` index error retries in the backend, up to three insert attempts. [MongoDB duplicate key](https://www.mongodb.com/docs/manual/reference/error-codes/)

Handle 401 by clearing private session state, 403 as a rejected mutation, 404 for unrelated resources, 409 for conflicts or limits, and 429 using `Retry-After`. An unavailable database or missing product indexes yields 503. A join denial gives the same 401 for an invalid key, wrong role or missing room.

## Backend interfaces

- `api.js` creates one shared security instance and dispatches the routes. `server.js` supplies the Bun socket peer. The first product request checks the required unique indexes. A failed check can recover on a later request. Health remains a database ping.
- `access/session-service.js` issues a fresh 32-byte token and stores a purpose-bound SHA-256 verifier. `issueSession(universe, role, now)` returns `{ candidate, token }`. Publish the cookie only after acknowledgement. The aggregate boundary enforces 64 grants and at most 63 viewers.
- `access/authorization.js` exposes `requireSession(database, request, { universeId, owner })` returning `{ universe, session }`. A missing or invalid grant yields 401. A different universe yields 404. An in-scope viewer attempting an owner operation yields 403. B6 can reuse this guard after checking the exact WebSocket origin.
- `universes/repository.js` provides `findActiveRoom` and `updateUniverse(database, load, prepare)`. The loader reauthorizes on each attempt. The preparer returns `{ candidate, result }`. A successful write returns the committed `universe` and the corresponding `result`. Only a confirmed fence miss retries, with three attempts total. [MongoDB atomic writes](https://www.mongodb.com/docs/manual/core/write-operations-atomicity/) · [Partial indexes](https://www.mongodb.com/docs/manual/core/index-partial/)

## Isolated MongoDB results

On December 28, 2026 (Philippine time), the expanded [isolated integration suite](../../../../../../Zenith/backend/testing/mongodb.integration.test.js) passed **6 tests with 100 assertions and zero failures** in 8.47 seconds on Bun 1.4.5. This is the shared B2–B4 result. The run used the dedicated `zenith_test_b1` database through the loopback SSH tunnel. The HTTP handler ran in process with simulated cookies and real MongoDB reads and writes.

```powershell
bun --no-env-file --env-file=Zenith/backend/.env.b1-test scripts/workspace.js test:backend:integration
```

The creation case sent `POST /api/universes` and verified one empty universe at fence zero with a current owner grant. The stored verifier matched the issued cookie, and the stored document contained none of the issued plaintext credentials or token. `GET /api/sessions/current` restored owner access. Repeating the attempt ID in uppercase with a different name returned 409 without a new cookie. The original record remained unchanged.

The separate seeded case exchanged viewer and owner keys through `POST /api/sessions`. Both roles read the same saved graph. The storage cases confirmed unique room codes and token verifiers, isolated fixture cleanup and stale-write rejection after logout. Session expiry and the HTTP logout path have local unit coverage.

Independent collection checks before and after the suite found **zero fixture documents, zero other universe records, five indexes and zero TTL indexes**. The new cases scoped writes and cleanup by universe ID, fixture marker and creation attempt ID. The [B3](../b3-access-lifecycle/handoff.md#verification) and [B4](../b4-graph-persistence/handoff.md#isolated-mongodb-results) reports describe the same run.

## Pending acceptance

Actual browser cookie handling, the DCISM proxy trust boundary and independent security review remain open. Confirm the staging schema, indexes, proxy behavior and separate approvals before exposing the routes. The [B2.4.1 handoff](slices.md#b241--protect-public-access-and-recovery-endpoints) explains the shared peer quota.
