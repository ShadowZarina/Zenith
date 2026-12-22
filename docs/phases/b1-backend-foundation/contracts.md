# B1 shared backend contracts

**Status:** Source implementation and contract ready for independent review. The product routes in sections 3–7 are the agreed implementation boundary proposed for B2–B6. B1 implements health, configuration, database access, response helpers, model projections, graph validation, indexes and fixture helpers. Runtime, driver, topology, hosting and contract acceptance are pending review and verification.

## 1. Runtime and configuration

The API is a standalone Bun ES module service (`Zenith/backend/server.js`) using the official MongoDB driver `mongodb@6.22.0`. The workspace declares Bun `>=1.4.5`. Confirm the actual local and DCISM runtime and driver support before enabling the backend. The 6.22 release fixes a connection-pool security issue and deprecates the experimental `timeoutMS` option. The client uses finite connect, server selection, socket and pool checkout timeouts (4, 5, 10 and 5 seconds respectively), a maximum pool of 10 connections, primary reads and majority write acknowledgement. The deployment must support transactions for access and graph mutations described below. MongoDB Server compatibility and the service's actual topology remain open.

| Variable | Contract |
| --- | --- |
| `ZENITH_ENV` | Required, exactly `test`, `staging` or `production`. |
| `ZENITH_PORT` | Required integer 1–65535. Independent of the frontend port. |
| `ZENITH_HOST` | Optional bind host, default `127.0.0.1`. Externally reachable binding requires the hosting design. |
| `ZENITH_ALLOWED_ORIGINS` | Required comma-separated exact origins, no path, wildcard, trailing slash or user information. HTTPS for hosted origins. Loopback HTTP is permitted in staging/test only. B2/B6 consume this allowlist for request and upgrade security. |
| `MONGODB_URI`, `MONGODB_DB` | Required in staging/production. Use separate restricted database users and databases ending `_staging` or `_production`. |
| `ZENITH_TEST_MONGODB_URI`, `ZENITH_TEST_MONGODB_DB` | Required in test mode. Leave both normal MongoDB variables unset. Use `zenith_test_<suffix>` or DCISM's `<account>_zenith_test_<suffix>`, such as `<account>_zenith_test_b1`. The lowercase suffix is at most 40 characters with alphanumeric segments separated by single underscores. The full name is at most 63 characters. Use a separate user restricted to this database. |
| `ZENITH_RUN_DB_TESTS` | Set explicitly to `1` only when running the approved isolated integration suite. It never substitutes for test database configuration. |

If a MongoDB URI contains a default database, it must match the explicit database name. If provider authentication uses a different database, use the URI `authSource` parameter. The driver parses the full URI and the application always selects the configured database with `client.db(name)`. Database name restrictions are a local safeguard. Credential privileges, network reachability, TLS and environment separation must be confirmed independently before connection. Provide TLS-secured MongoDB transport in hosted environments; preserve certificate and hostname verification.

The test-name guard rejects names ending in `staging` or `production` as suffix segments. Deployment configuration rejects names containing `zenith_test_`. An optional DCISM account prefix begins with a lowercase letter and contains lowercase alphanumeric segments separated by single underscores. These checks apply to both the test API configuration and the integration fixture helper.

Use `Zenith/backend/.env.example` for the variable names. The API start/index scripts disable automatic `.env` loading. Supply actual credentials in the backend process environment or an explicitly loaded private environment file outside public document roots. Never put backend variables in frontend build environments, repository files, URLs or static output. Configure the same-origin HTTP proxy and WebSocket upgrade separately in deployment.

`createDatabaseConnection(config.database)` owns one `MongoClient` per backend instance and exposes `getDatabase()`, `startSession()`, `isReady()` and `close()`. Readiness sends a fresh database ping, sharing concurrent pings only while they are pending. An unavailable database yields 503 and can recover without a listener restart. A configuration or bind error prevents normal startup and produces a sanitized error. The service stops accepting new requests before closing the driver. Index bootstrap is a deliberate separate command; a ping alone does not prove indexes, transaction support or application permissions.

## 2. HTTP and error conventions

All normal successes use `{ "data": ... }`. Errors use `{ "error": { "code": "...", "message": "...", "details": ... } }`; `details` is omitted unless necessary. Every application JSON response is `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`. `successResponse(data, { status, headers })` and `errorResponse(error, headers)` are the shared response helpers. Throw `new ApiError(code, details)` with a code below and only approved server-controlled details. Never include a raw exception, connection string, credential, request body, role of another room, or stack trace.

| HTTP | Code | Meaning |
| --- | --- | --- |
| 400 | `INVALID_REQUEST` | Malformed JSON, invalid ordinary input. Optional `details.field` names a fixed schema path. |
| 400 | `INVALID_GRAPH` | Invalid graph snapshot, revision input or graph field. `details.field` names a schema path, possibly with an array index. |
| 401 | `UNAUTHORIZED` | Invalid room/key/recovery exchange or absent, expired, revoked or outdated session. Uniform message. |
| 403 | `FORBIDDEN` | Origin/CSRF failure or authenticated role lacks permission within its authorized universe. |
| 404 | `NOT_FOUND` | Unknown route or missing/unrelated resource after session authorization. Never disclose whether an unrelated resource exists. |
| 405 | `METHOD_NOT_ALLOWED` | Known route with unsupported method. Include `Allow`. |
| 409 | `REVISION_CONFLICT` | Authorized save based on a stale revision. `details.currentRevision` is the current authorized system revision. |
| 409 | `CONFLICT` | Other state conflict, e.g. repeated creation attempt or exhausted revision counter. |
| 413 | `PAYLOAD_TOO_LARGE` | Body or canonical snapshot exceeds its byte limit. |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | JSON body requires `Content-Type: application/json` (charset permitted). |
| 429 | `RATE_LIMITED` | B2/B3 limiter blocks an attempt. Include `Retry-After` in seconds. |
| 500 | `INTERNAL_ERROR` | Unexpected application exception, sanitized. |
| 503 | `DATABASE_UNAVAILABLE` | Database unavailable or dependent storage operation temporarily cannot complete. |

Example revision conflict (`409`):

```json
{"error":{"code":"REVISION_CONFLICT","message":"The graph has changed. Reload its latest revision.","details":{"currentRevision":4}}}
```

B1 exposes only `GET /api/health`. It returns `200 {"data":{"status":"ready"}}` on successful ping, or `503` with `DATABASE_UNAVAILABLE`. Unknown routes are 404 and other methods on health are 405. The backend has no CORS headers. `readJson(request, maxBytes)` enforces JSON content type, UTF-8, parsing and both declared and actual byte limits. The global HTTP and graph-save limit is 1 MiB (1,048,576 bytes). Set smaller limits for access and hierarchy requests in their phases. Bun or the reverse proxy may reject malformed/oversized transport requests before the application handler runs and return its own 400/413 or close the connection. Consumers must tolerate such transport failures.

## 3. Records, IDs and projections

Use separate MongoDB collections. Domain IDs are opaque case-sensitive strings, represented as MongoDB `_id` for top-level records and `id` in API projections. Generate globally unique UUID strings for new universes, galaxies, systems and sessions. Graph items use stable client-generated UUID strings for new records and retain them across edits. The valid domain ID syntax is 1–96 ASCII characters, starting with an alphanumeric character and continuing with alphanumerics, `_` or `-`. This admits P0's IDs. Graph item uniqueness is per kind within a system. Never parse a domain ID for authorization or hierarchy. Never reuse a top-level ID after deletion.

All timestamps are BSON `Date` fields (UTC), not ISO strings in storage. Public timestamps, if introduced later, serialize as ISO UTC. Names are trimmed, nonempty, at most 120 UTF-16 code units. Counters begin at zero (revisions, write fence) or one (credential versions) and are safe integers. Never wrap a counter.

| Collection | Persisted fields |
| --- | --- |
| `universes` | `_id`, `creationAttemptId` (client-generated UUID per create attempt), `roomCode`, `name`, `state: "active" \| "deleting"`, `writeFence`, `credentials`, `createdAt`, `updatedAt`; `deletionStartedAt` once deleting. |
| `galaxies` | `_id`, `universeId`, `name`, `createdAt`, `updatedAt`. |
| `starSystems` | `_id`, `universeId`, `galaxyId`, `name`, `isDefault` (boolean), `revision`, `stars`, `connections`, `createdAt`, `updatedAt`. |
| `sessions` | `_id`, `tokenVerifier`, `universeId`, `role: "owner" \| "viewer"`, `credentialVersion`, `createdAt`, `expiresAt`, `revokedAt` (`null` initially). |

Universe `credentials` is private and embedded in the universe for atomic rotation/recovery. Its shape is `{ owner: { verifier, version }, viewer: { verifier, version }, recovery: { kind, verifier, version } }`, with `kind: "code" | "password"`. An active owner and active recovery method have nonempty verifiers. A revoked viewer has `verifier: null` and an incremented version. Credential verifiers are never sent to clients. Expiry belongs to the session; universes remain durable until deletion.

Public projections from `Zenith/backend/contracts/model.js` use explicit allowlists:

- `projectUniverse(record)` → `{ id, name, roomCode }` for authorized users only.
- `projectGalaxy(record)` → `{ id, name, universeId }`.
- `projectSystem(record)` → `{ id, name, universeId, galaxyId, isDefault }`.
- `projectSystemSnapshot(record)` → `{ system, revision, graph: { stars, connections } }`.
- `permissionsForRole(role)` → `{ canEdit, canManageAccess }`. Both true for owner, both false for viewer or an unrecognized role. These flags describe capabilities only after authorization; they do not authorize a request.

P0's `getNavigationContext` consumes `{ universe, galaxies, systems }` directly. Systems gain `universeId` and `isDefault` as additive properties. The graph remains exactly the P0 canvas object, while revision and persistent hierarchy metadata belong to the API/application state. No frontend fixture, viewport, selected node, measured dimensions, React Flow data, constellation records or simulated roles belong in MongoDB.

Each galaxy is created with exactly one default system named `General`, at revision 0 with empty graph. The unique partial index prevents multiple default records, and B4 must create the galaxy/default system atomically. Additional systems are `isDefault: false`; hierarchy queries always constrain `universeId` and the relevant parent. Galaxy/system ownership is immutable in this version.

## 4. Accountless access (B2)

Room codes are 12 uppercase hexadecimal characters generated from six cryptographically random bytes. `normalizeRoomCode` trims and uppercases input. A room code locates a room only. Generate independent 32-byte random owner keys, viewer keys, generated recovery codes and opaque session tokens encoded as 43-character unpadded base64url strings. Store SHA-256 hexadecimal verifiers for high-entropy values and compare securely. Store user-chosen recovery passwords as Argon2id PHC verifiers; B2 selects and reviews concrete cost parameters. Passwords are 12–128 code units, never trimmed or silently truncated. Credentials are purpose-specific. The editor role is reserved and unsupported.

Sessions are fixed-duration (seven days from issuance, no sliding extension in B2) and scoped to one universe/role/version. A cookie named `zenith_session` contains only the opaque token, `HttpOnly`, `SameSite=Strict`, `Path=/api`, no `Domain`, `Max-Age=604800`. Use `Secure` for HTTPS; only an explicitly allowed loopback HTTP origin in test/staging can omit `Secure`. Clear the cookie using identical path and security attributes, `Max-Age=0`. A browser origin holds one current Zenith session. Two devices or origins establish separate sessions. The cookie is included for the same-origin HTTP API and WebSocket handshake; session tokens never appear in JSON, URLs or client storage.

Every protected request looks up the token verifier, then the current universe and credential version. `isSessionCurrent(session, universe, now)` checks active universe, matching scope, recognized role, current non-null credential verifier and positive version, non-revoked session and future BSON expiry. TTL is eventual removal, so expiry is enforced immediately in application logic. Protected reads scope all resource queries by authenticated universe and return `NOT_FOUND` for absent or unrelated children. Owners alone may edit/manage access. Revalidate authority within mutation coordination (section 6).

Before accepting any create, join, recovery, logout or other mutation, B2 must require an exact `Origin` from `allowedOrigins` and custom `X-Zenith-Request: 1` header, including bodyless DELETE. This is the same-origin CSRF strategy. Do not grant cross-origin CORS. Trust client IP forwarding headers only through a separately confirmed trusted proxy. Apply bounded, expiring per-client and per-room attempt limits before password hashing/exchange, plus a global creation limit. B2 finalizes concrete rate windows and proxy identity; B3 reuses those protections. No credential values in logs or limiter keys.

Examples below show request bodies and `data` contents (the shared response wrapper applies). Tokens and keys shown as placeholders only.

| Route | Request | Success `data` |
| --- | --- | --- |
| `POST /api/universes` (201) | `{ creationAttemptId, name, recovery: { kind: "code" } }` or recovery `{ kind: "password", password }` | `{ universe, role: "owner", permissions, credentials: { ownerKey, viewerKey, recovery: { kind: "code", code } } }`; password mode returns recovery `{ kind: "password" }` only. Sets owner cookie. |
| `POST /api/sessions` (200) | `{ roomCode, role: "owner" \| "viewer", key }` | `{ universe, role, permissions }`; sets scoped cookie. |
| `GET /api/sessions/current` (200) | No body | `{ universe, role, permissions }` for a valid current session. |
| `DELETE /api/sessions/current` (200) | No body | `{ loggedOut: true }`; clears cookie. Revoke current valid session only; absent/expired sessions can clear an invalid cookie idempotently. |
| `GET /api/universes/:id` (200) | No body | `{ universe, galaxies: [], systems: [], role, permissions }`. B2 initially returns empty hierarchy; B4 replaces arrays with authorized projections. |

Create records and initial owner session atomically in a transaction. The creation attempt ID is a client-generated UUIDv4 reused for a given attempt, indexed uniquely while that universe exists. Creation cannot insert another universe on a repeat of the same ID; return generic 409 without secrets, even if the repeated request differs. A room-code collision is handled by a bounded regeneration retry. Only the successful issuance response may contain plaintext keys and generated recovery code. If a response is lost after commit, show uncertain creation status and never automatically submit a new attempt ID. A configured recovery password can be used with a known room code. A fully lost issuance response can leave an inaccessible durable room because plaintext is deliberately unrecoverable; B2 must explicitly review issuance UX and reconciliation before public exposure. No automatic room expiry. Do not reuse attempt IDs after intentional deletion.

## 5. Key rotation and recovery (B3)

| Route | Request | Success `data` |
| --- | --- | --- |
| `POST /api/universes/recovery` (200) | `{ roomCode, recovery: { kind: "code", code } \| { kind: "password", password }, newRecovery: { kind: "code" } \| { kind: "password", password } }` | `{ universe, role: "owner", permissions, credentials: { ownerKey, recovery: { kind: "code", code } \| { kind: "password" } } }`; sets new owner cookie. |
| `POST /api/universes/:id/keys/rotate` (200) | `{ role: "viewer", action: "rotate" \| "revoke" }` | `{ role: "viewer", action: "rotate", viewerKey }` or `{ role: "viewer", action: "revoke" }`. |
| `DELETE /api/universes/:id` (202) | No body | `{ state: "deleting" }`; clears session cookie when transition committed. Cleanup then proceeds idempotently. |

The recovery request requires the current recovery verifier and version. Replacing it, incrementing the owner credential version and replacing the owner key, and creating the replacement owner session must commit together. Any competing recovery attempt using an old version is denied. In password mode the supplied new password must differ from the previous password. Viewer credentials remain independent. Viewer rotation/revocation increments only the viewer version, invalidating all earlier viewer sessions. Old owner and viewer keys and sessions are invalid immediately following their respective committed change, regardless of lazy session cleanup. Issuance responses are one-time and non-cacheable. If a generated replacement code was lost after a committed recovery, do not retry the old code; surface the uncertain recovery outcome.

## 6. Write coordination, deletion and graph saves (B3/B4)

The foundation fixes a shared write gate on the universe document. A graph update's revision predicate alone cannot exclude cross-document lifecycle changes. Require MongoDB transaction support for the protected mutation path; if the deployment lacks it, B2–B4 cannot expose those operations until a replacement coordination design is reviewed. No process-local check-then-write fallback.

1. A mutation uses a primary MongoDB session transaction with snapshot read concern and majority write concern. Every transaction that issues/revokes a session, rotates/replaces access credentials, creates a child, saves a graph, or initiates deletion must write the same universe document. Perform a conditional update on `_id` and `state: "active"` that increments `writeFence`; include the expected credential version for an authenticated role (or expected credential/recovery version for exchange). For rotation/recovery/deletion the guarded universe update can also apply the relevant credential or lifecycle change. No upserts. Guard failure means deny access or return the appropriate conflict.
2. Within that same transaction, re-read and validate the scoped session, current credential/lifecycle and expiry before accepting its operation. For credential-based exchanges, recheck the validated verifier/version under the transaction. If a transition changes the credential/lifecycle, authorize with the previous state inside the same transaction before applying the transition. A failed check aborts the entire transaction. Session-specific logout writes the gate and sets `revokedAt` on the current session, so it conflicts with in-flight mutations from that session. TTL cleanup remains separate; session expiry is evaluated against the current clock at transactional authorization, with short transaction duration and fresh checks on every retry. An already-authorized, unrevoked mutation can complete if its authorization preceded natural clock expiry; future requests must fail.
3. B4 updates only the authorized system document by `{ _id: systemId, universeId, galaxyId, revision: expectedRevision }`, sets validated `stars`, `connections`, `updatedAt` and increments `revision`. The parent IDs come from authorized persisted records. If no revision match, abort the transaction and return `REVISION_CONFLICT` only after confirming current authorization and resource scope. Read current revision from the authorized system. No upsert or blind retry with a new expected revision.
4. Concurrent mutations serialize via the common universe write. Use the driver's transaction retry mechanism for transient conflicts and unknown commit results, with fresh checks on each retried transaction body. Never send responses, issue externally visible credentials or broadcast from inside a transaction callback. Publish only on acknowledged commit. A graph save either commits before revocation/deletion's gate transition, or retries and fails the now-stale session/active-state predicate. It cannot commit after that transition. The same applies to child creation and session issuance. Do not expose graph writes until this behavior has been tested with controlled concurrent mutations.
5. Owner deletion changes `state` to `deleting`, records `deletionStartedAt`, increments `writeFence` and invalidates owner/viewer/recovery verifiers and versions in the guarded commit. New session exchanges, recovery, reads, graph and hierarchy mutations are denied once the transition is committed. B6 disconnects matching sockets and checks state/session before subsequent notifications. Any mutation that already committed before deletion is included in cleanup. No transition to `active` from `deleting`.
6. The durable deleting record is the cleanup work item. Repeated cleanup queries by universe ID, verifies `state: deleting`, deletes sessions, star systems and galaxies with exact `universeId` filters, and deletes the root universe with `{ _id, state: "deleting" }` last. Resume remaining deleting records on backend recovery in B3/B4. Cleanup may be repeated or interrupted; no new children can be created once state is deleting. The root is hard-deleted only after all dependent deletes acknowledge. A retry of the public delete request without current access receives the usual unauthorized/not-found response; internal cleanup retries do not require a user session. Never reuse deleted domain IDs. No TTL index on durable records.

Transactions require a supported replica-set or sharded MongoDB topology. This introduces contention on one universe document, which is appropriate for the single-owner first release and provides cross-document safety even if another process accesses the same database. B1 exposes the driver session boundary only; B2–B4 must implement the transaction gate, retry semantics and deletion worker using this contract.

### Hierarchy and graph endpoints

| Route | Request | Success `data` |
| --- | --- | --- |
| `POST /api/universes/:id/galaxies` (201) | `{ name }` | `{ galaxy, system }` (default `General`) |
| `POST /api/galaxies/:id/systems` (201) | `{ name }` | `{ system }` |
| `GET /api/systems/:id` (200) | No body | `{ system, revision, graph }` |
| `PUT /api/systems/:id/graph` (200) | `{ expectedRevision, stars, connections }` | `{ system, revision, graph }` committed snapshot |

`GET /api/systems/:id` allows owner and viewer. Only owner may perform mutations. A new system starts revision 0 and every acknowledged save increments exactly once, including an identical submitted snapshot. Revisions are nonnegative safe integers; expected revision must be below `Number.MAX_SAFE_INTEGER`. Resolve stale revision conflicts without discarding unsaved client drafts. If a save response was lost, fetch current revision and graph before deciding on another save.

Example save for system `school-general` and galaxy `school` (universe scope comes from the session and stored system):

```json
{
  "expectedRevision": 0,
  "stars": [
    {"id":"s1","name":"School A","galaxyId":"school","systemId":"school-general","position":{"x":12.5,"y":40}},
    {"id":"s2","name":"School B","galaxyId":"school","systemId":"school-general","position":{"x":120,"y":75},"description":"A community","tags":["school"]}
  ],
  "connections": [{"id":"e1","source":"s1","target":"s2","label":"Partners","tags":["collaboration"]}]
}
```

### Snapshot validation

`validateGraphSnapshot(graph, { universeId, galaxyId, systemId })` accepts only a P0-shaped snapshot and returns a fresh canonical `{ stars, connections }`. `validateGraphSave(body, parent)` additionally validates expected revision and canonical JSON byte size. Pass the context derived from the authorized stored system, verifying its galaxy and universe exist and match. No user-provided parent path or payload can establish authority.

| Field | Limits and policy |
| --- | --- |
| `stars` / `connections` | Required arrays. Maximum 500 stars and 2,000 connections. Empty graph is valid. |
| `star.id` / `connection.id` | Required valid domain ID, unique within the respective array. |
| `star.name` | Nonempty after trim, up to 120 code units. |
| `star.galaxyId` / `star.systemId` | Required and equal to the authoritative parent context. |
| `star.position` | Exactly `{ x, y }`; finite numbers with absolute value at most 1,000,000. |
| `star.description` | Optional string, up to 2,000 code units; whitespace preserved. |
| `star.tags` / `connection.tags` | Optional on star, required array on connection (empty accepted). At most 12 tags, each nonempty after trim and at most 40 code units. Unique, case-sensitive after trim. |
| `connection.source` / `target` | Required distinct IDs of stars present in this system's snapshot. |
| `connection.label` | Optional string, up to 120 code units; trim and omit if empty. |
| Graph save bytes | 1 MiB global request and canonical JSON envelope limit. Fixed fields, count and string bounds leave substantial headroom under MongoDB's 16 MiB BSON limit. |

Reject unknown fields at every graph/save level, including React Flow transient fields, internal `_id`, ownership, access, parent reassignment and arbitrary metadata. Reject self-links and duplicate unordered pairs, including reversed pairs. Multiple distinct links on a star are allowed. Removing a star requires omitting all its incident links in the same snapshot; a dangling link is invalid. Derived constellations stay client-side. The server builds sets of IDs and unordered pairs in linear time, following the same rules as P0 `canConnect` without repeatedly scanning arrays or importing frontend fixtures.

## 7. Live viewing contract (B6)

`GET /api/live` upgrades to a WebSocket only after exact allowed origin and current session verification via the cookie. No credentials in query strings or frame payloads. The shared single-process backend may maintain subscriber sets scoped to universe and system. An authorized client sends `{ "type": "subscribe", "systemId": "school-general" }`; verify current session, resource membership and read permission. Reply `{ "type": "subscribed", "universeId": "demo-universe", "systemId": "school-general" }`. A new subscription replaces the previous system subscription for that socket. Reject malformed/unauthorized frames without revealing private data; use the common error object in `{ type: "error", error: { code, message } }`. B6 defines bounded payload and connection limits.

After an acknowledged revision commit emit `systemUpdatedEvent(universeId, systemId, revision)`:

```json
{"type":"system.updated","universeId":"demo-universe","systemId":"school-general","revision":1}
```

Keep events scoped to authorized subscribers and revalidate session expiry, revocation, credential version and active universe before delivering. Close affected sockets on logout, rotation/recovery or deletion; close expired sockets even if idle. Never deliver graph data on the socket, publish on a failed save, or allow a viewer to mutate from a frame. Client subscribes before refreshing the authorized GET snapshot, reconciles any announced newer revision during the fetch, refetches on reconnect, and ignores stale responses. The committed graph remains authoritative. No simultaneous editing or cross-instance event delivery in this release.

## 8. Indexes and isolated fixtures

`initializeIndexes(database)` creates named indexes additively and can be called again with identical specifications. Conflicting pre-existing definitions or duplicate data fail the operation. Do not drop/rebuild automatically. The `_id` index is native to each collection.

| Collection | Index keys | Options |
| --- | --- | --- |
| `universes` | `roomCode` | `unique_room_code`, unique |
| `universes` | `creationAttemptId` | `unique_creation_attempt`, unique |
| `universes` | `state` | `universe_state` for deletion recovery |
| `galaxies` | `universeId` | `galaxy_universe` |
| `starSystems` | `universeId, galaxyId` | `system_hierarchy` |
| `starSystems` | `universeId, galaxyId, isDefault` | `unique_default_system`, unique only for `isDefault: true` |
| `sessions` | `tokenVerifier` | `unique_session_token`, unique |
| `sessions` | `universeId, role` | `session_universe_role` |
| `sessions` | `expiresAt` | `session_expiry`, TTL `expireAfterSeconds: 0` |

Use `Zenith/backend/testing/fixtures.js` via `readIntegrationConfig(env)`, `createFixtureRecords(now?)`, and `withTestFixtures(async ({ database, fixture, connection }) => { ... }, env?)`. The wrapper requires explicit integration enablement, test mode, dedicated test URI/name and an actual database name match. It checks readiness, initializes indexes and creates individually namespaced fixture hierarchy/session records. Sentinel verifiers are for record-level tests. B2 adds actual credential fixtures through its own issuance interfaces. Keep any added descendant records under this fixture universe and await operations before exiting the callback. The finally block removes only its root (matching `_id` and `fixtureRunId`) and descendants under that unique universe ID. No collection/database drops. For interrupted fixture cleanup, identify the abandoned marked universe and remove only that namespace in the separately approved test database. Integration access requires an independently confirmed isolated database and user.

## References for review

- Bun [HTTP service](https://bun.com/docs/runtime/http/server), [server stop](https://bun.com/reference/bun/Server/stop), [environment loading](https://bun.com/docs/runtime/environment-variables), and [Node compatibility](https://bun.com/docs/runtime/nodejs-compat).
- MongoDB [client lifecycle](https://www.mongodb.com/docs/drivers/node/v6.x/connect/mongoclient/), [connection options](https://www.mongodb.com/docs/drivers/node/v6.x/connect/connection-options/), [operation timeouts](https://www.mongodb.com/docs/drivers/node/v6.x/connect/connection-options/csot/), and [6.x release notes](https://www.mongodb.com/docs/drivers/node/v6.x/reference/release-notes/).
- MongoDB [compatibility tables](https://www.mongodb.com/docs/drivers/compatibility/?driver-language=javascript&javascript-driver-framework=nodejs), [transactions](https://www.mongodb.com/docs/drivers/node/v6.x/crud/transactions/), [transaction topology requirements](https://www.mongodb.com/docs/manual/core/transactions-production-consideration/), [indexes](https://www.mongodb.com/docs/manual/core/indexes/create-index/) and [TTL](https://www.mongodb.com/docs/manual/core/index-ttl/).
