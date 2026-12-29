# B1 shared backend contracts

**Status:** All 52 local backend tests and both isolated tests on DCISM MongoDB 8.0.38 standalone passed. The [B1 handoff](handoff.md#standalone-verification-results) records the results. The API routes and public payload shapes below guide B2 and later phases.

## 1. Runtime and configuration

The API is a standalone Bun ES module service (`Zenith/backend/server.js`) using the official MongoDB driver `mongodb@6.22.0`. The workspace declares Bun `>=1.4.5`, verified locally and on the DCISM host. The 6.22 release fixes a connection-pool security issue and deprecates the experimental `timeoutMS` option. The client uses finite connect, server selection, socket and pool checkout timeouts (4, 5, 10 and 5 seconds respectively), a maximum pool of 10 connections, primary reads and majority write acknowledgement. All coordinated mutations now use atomic single-document writes compatible with the observed standalone MongoDB 8.0.38 topology.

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

`createDatabaseConnection(config.database)` owns one `MongoClient` per backend instance and exposes `getDatabase()`, `isReady()` and `close()`. Readiness sends a fresh database ping, sharing concurrent pings only while they are pending. An unavailable database yields 503 and can recover without a listener restart. A configuration or bind error prevents normal startup and produces a sanitized error. The service stops accepting new requests before closing the driver. Index bootstrap is a deliberate separate command. The revised integration suite verified ping, index creation and concurrent writes on the dedicated test database.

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
| 409 | `UNIVERSE_LIMIT` | The authorized universe has reached its aggregate byte or record-count limit. `details.field` and `details.limit` identify the limit. |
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

Use the MongoDB `universes` collection, with one authoritative aggregate document per universe. The aggregate embeds separate flat arrays for galaxies, systems (including their graphs) and session grants. Domain IDs are opaque case-sensitive strings, represented as `_id` on stored root and embedded records and `id` in API projections. Generate globally unique UUID strings for new universes, galaxies, systems and sessions. Graph items use stable client-generated UUID strings for new records and retain them across edits. The valid domain ID syntax is 1–96 ASCII characters, starting with an alphanumeric character and continuing with alphanumerics, `_` or `-`. This admits P0's IDs. Graph item uniqueness is per kind within a system. Never parse a domain ID for authorization or hierarchy. Never reuse a domain ID after deletion.

All timestamps are BSON `Date` fields (UTC), not ISO strings in storage. Public timestamps, if introduced later, serialize as ISO UTC. Names are trimmed, nonempty, at most 120 UTF-16 code units. Counters begin at zero (revisions, write fence) or one (credential versions) and are safe integers. Never wrap a counter.

| Document or embedded path | Persisted fields |
| --- | --- |
| `universes` | `_id`, `schemaVersion: 2`, `creationAttemptId` (client-generated UUID per create attempt), `roomCode`, `viewerAccess: "key" \| "public" \| "off"`, `name`, `state: "active" \| "deleting"`, `writeFence`, `credentials`, `galaxies: []`, `systems: []`, `sessions: []`, `createdAt`, `updatedAt`; `deletionStartedAt` once deleting. |
| `galaxies[]` | `_id`, `universeId`, `name`, `createdAt`, `updatedAt`. |
| `systems[]` | `_id`, `universeId`, `galaxyId`, `name`, `isDefault` (boolean), `revision`, `stars`, `connections`, `createdAt`, `updatedAt`. |
| `sessions[]` | `_id`, `tokenVerifier`, `universeId`, `role: "owner" \| "viewer"`, `credentialVersion`, `createdAt`, `expiresAt`, `revokedAt` (`null` initially). |

Universe `credentials` is private and embedded in the universe for atomic rotation/recovery. Its shape is `{ owner: { verifier, version }, viewer: { verifier, version }, recovery: { kind, verifier, version } }`, with `kind: "code" | "password"`. An active owner and active recovery method have nonempty verifiers. `viewerAccess` governs the viewer slot explicitly: `"key"` requires a 64-hex SHA-256 `viewer.verifier`, while `"public"` and `"off"` require `viewer.verifier: null`. A deleting universe requires `viewerAccess: "off"` and null verifiers for owner, viewer and recovery. Credential verifiers are never sent to clients. Expiry belongs to the session; universes remain durable until deletion.

The first release caps each universe at **12 MiB BSON**, 16 galaxies, 64 systems across all galaxies and 64 session grants, of which at most 63 may be viewers. This leaves one slot for an owner when viewers fill the room. Each graph retains its 1 MiB JSON limit and field/count bounds. A universe can hit its storage limit before its system count.

`assertUniverseAggregate` checks identity, hierarchy, defaults, grant uniqueness and count limits before insertion or replacement. It measures BSON for `{ galaxies, systems }` against **11.875 MiB** and for all remaining fields against **128 KiB**. The separate measurements count one extra five-byte BSON envelope, keeping the combined record below the 12 MiB cap. This reserves space for access changes and leaves headroom below MongoDB's [16 MiB document limit](https://www.mongodb.com/docs/manual/data-modeling/embedding/). Exceeding either budget or a count returns 409 `UNIVERSE_LIMIT` with the relevant field and limit. Preserve dirty drafts on a rejected save.

Public projections from `Zenith/backend/contracts/model.js` use explicit allowlists:

- `projectUniverse(record)` → `{ id, name, roomCode, viewerAccess }` for authorized users only.
- `projectGalaxy(record)` → `{ id, name, universeId }`.
- `projectSystem(record)` → `{ id, name, universeId, galaxyId, isDefault }`.
- `projectSystemSnapshot(record)` → `{ system, revision, graph: { stars, connections } }`.
- `permissionsForRole(role)` → `{ canEdit, canManageAccess }`. Both true for owner, both false for viewer or an unrecognized role. These flags describe capabilities only after authorization; they do not authorize a request.

P0's `getNavigationContext` consumes `{ universe, galaxies, systems }` directly. Systems gain `universeId` and `isDefault` as additive properties. The graph remains exactly the P0 canvas object, while revision and persistent hierarchy metadata belong to the API/application state. No frontend fixture, viewport, selected node, measured dimensions, React Flow data, constellation records or simulated roles belong in MongoDB.

Each galaxy is created with exactly one default system named `General`, at revision 0 with empty graph. B4 adds its galaxy and default system in the same guarded aggregate replacement; the aggregate validator rejects missing or duplicated defaults. The owner may rename a default system later while keeping `isDefault: true` unique per galaxy. Additional systems are `isDefault: false`; hierarchy queries use the authorized universe's embedded arrays and constrain the relevant parent. Galaxy/system ownership is immutable in this version.

### Universe capacity and autosave costs

The **12 MiB** universe limit reserves **128 KiB** for credentials, sessions and other metadata. That leaves **11.875 MiB** for all galaxies and graphs combined. Each system also has its own limits of **500 stars**, **2,000 connections** and **1 MiB of JSON** per graph save. A graph can reach its request limit while the universe still has room.

#### What fits in a personal universe?

Imagine four galaxies for school organizations, friends, projects and professional contacts. Each has two systems with 100 stars each. If each star connects to three others on average, each system has 150 connections because every link joins two stars.

| Universe | Stars | Connections | Estimated hierarchy size | Share of 11.875 MiB |
| --- | ---: | ---: | ---: | ---: |
| 4 galaxies, 8 systems with 100 stars each | 800 | 1,200 | 0.51 MiB | 4.3% |
| 4 galaxies, 8 systems with 500 stars each | 4,000 | 6,000 | 2.55 MiB | 21.4% |
| 8 galaxies, 40 systems with 466 stars each | 18,640 | 27,960 | 11.86 MiB | 99.9% |

These are estimates based on the [BSON format](https://bsonspec.org/spec.html) and Zenith's stored fields. Assume 36-byte UUID strings, 20-byte names, two 8-byte tags and a 120-byte description per star. One in four connections has a 12-byte label and an 8-byte tag. With double-precision coordinates, that gives about **401 bytes per star** and **169 bytes per connection** on average, plus array indexes and hierarchy records.

At this density, the graph budget runs out around **18,600 stars and 28,000 connections**. With 1,000-byte descriptions, it runs out around **8,000 stars and 12,000 connections**. Longer notes, additional tags and multibyte characters reduce capacity. The actual BSON size determines whether a save fits.

#### What happens when you move one star?

The planned browser request sends the changed system's graph. The current storage helper uses `replaceOne` for the entire universe, so ten completed moves in a 0.51 MiB universe send roughly 5 MiB of replacement data to MongoDB. Near the limit, the same ten moves send roughly 120 MiB. These estimates exclude reads, retries and compression. Save latency on DCISM remains unmeasured.

For autosave, keep drag updates local and save the final position on release. While a save is in flight, retain the latest pending draft for that system. A viewer joining or an edit to another system can advance the shared `writeFence` and force a retry. Follow the reauthorization and revision checks in [section 6](#6-write-coordination-deletion-and-graph-saves-b3b4).

Before raising the limit, measure save latency and retries with small and near-limit universes. If full replacements slow autosave, evaluate [targeted MongoDB updates](https://www.mongodb.com/docs/manual/reference/operator/update/positional-filtered/) to change one system's graph and both version counters in a single write. Preserve the size checks and the protection against stale saves after logout, revocation or deletion.

## 4. Accountless access (B2)

Room codes are 6 uppercase characters drawn uniformly from the unambiguous 32-character alphabet `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (excluding `0`, `O`, `1` and `I`) using 6 cryptographically random bytes masked with `& 31` (zero modulo bias). Clients display room codes as `XXX-XXX`; `normalizeRoomCode` trims and uppercases input and accepts only the exact 6-character alphabet. A room code locates a room only. Generate independent 16-byte random owner keys, viewer keys and generated recovery codes encoded as 22-character unpadded base64url strings (128-bit entropy), and independent 32-byte random opaque session cookie tokens encoded as 43-character unpadded base64url strings (256-bit entropy). Store SHA-256 hexadecimal verifiers for high-entropy values and compare securely. Store user-chosen recovery passwords as Argon2id PHC verifiers; B2 selects and reviews concrete cost parameters. Passwords are 12–128 code units, never trimmed or silently truncated. Credentials are purpose-specific. The editor role is reserved and unsupported.

As an intentional exception for frictionless read-only sharing, viewer invite links may carry the viewer credential in the URL fragment only: `#/join/<CODE>/<viewerKey>` for keyed rooms (or `#/join/<CODE>` for public rooms). Never place any credential in a query string, never include an owner key or recovery code in any URL, and scrub the fragment immediately via `history.replaceState` after reading it on load.

Sessions are fixed-duration (seven days from issuance, no sliding extension in B2) and scoped to one universe/role/version. A cookie named `zenith_session` contains only the opaque token, `HttpOnly`, `SameSite=Strict`, `Path=/api`, no `Domain`, `Max-Age=604800`. Use `Secure` for HTTPS; only an explicitly allowed loopback HTTP origin in test/staging can omit `Secure`. Clear the cookie using identical path and security attributes, `Max-Age=0`. A browser origin holds one current Zenith session. Two devices or origins establish separate sessions. The cookie is included for the same-origin HTTP API and WebSocket handshake; session tokens never appear in JSON, URLs or client storage.

Every protected request finds a schema-version-2 universe via the unique multikey index on `sessions.tokenVerifier`, with the existence predicate explicit for the partial index, and uses `findCurrentSession(universe, tokenVerifier, now)` to retrieve its current embedded grant. `isSessionCurrent(session, universe, now)` checks current embedded membership, active universe, matching scope, recognized role, current credential version and future BSON expiry. Enforce expiry immediately in application logic. Before issuing another grant, use `currentSessionGrants(universe, now)` to prune expired, revoked and stale-version grants in the same atomic replacement; enforce the overall and viewer grant caps and reject rather than silently evict a valid grant. Logout removes the current grant and clears the cookie. A TTL index on embedded grants would expire the entire universe. Protected reads return `NOT_FOUND` for absent or unrelated children. Owners alone may edit/manage access. Revalidate authority for every new mutation attempt (section 6).

Before accepting any create, join, recovery, logout or other mutation, B2 must require an exact `Origin` from `allowedOrigins` and custom `X-Zenith-Request: 1` header, including bodyless DELETE. This is the same-origin CSRF strategy. Do not grant cross-origin CORS. Trust client IP forwarding headers only through a separately confirmed trusted proxy. Apply bounded, expiring per-client and per-room attempt limits before password hashing/exchange, plus a global creation limit. B2 finalizes concrete rate windows and proxy identity; B3 reuses those protections. No credential values in logs or limiter keys.

Examples below show request bodies and `data` contents (the shared response wrapper applies). Tokens and keys shown as placeholders only.

| Route | Request | Success `data` |
| --- | --- | --- |
| `POST /api/universes` (201) | `{ creationAttemptId, name, recovery: { kind: "code" } }` or recovery `{ kind: "password", password }`; optional `viewerAccess: "key" \| "public"` (default `"key"`, `"off"` rejected) | `{ universe, role: "owner", permissions, credentials: { ownerKey, viewerKey, recovery: { kind: "code", code } } }`; `viewerKey` is `null` in `"public"` mode and password mode returns recovery `{ kind: "password" }` only. Sets owner cookie. |
| `POST /api/sessions` (200) | `{ roomCode, role: "owner" \| "viewer", key }` (for `"viewer"`, `key` may be omitted or `""` to join a `"public"` room; any non-empty key on a `"public"` room or missing/invalid key on a `"key"`/`"off"` room returns uniform `401`) | `{ universe, role, permissions }`; sets scoped cookie. |
| `GET /api/sessions/current` (200) | No body | `{ universe, role, permissions }` for a valid current session. |
| `DELETE /api/sessions/current` (200) | No body | `{ loggedOut: true }`; clears cookie. Revoke current valid session only; absent/expired sessions can clear an invalid cookie idempotently. |
| `GET /api/universes/:id` (200) | No body | `{ universe, galaxies: [], systems: [], role, permissions }`. B2 initially returns empty hierarchy; B4 replaces arrays with authorized projections. |

Create the universe and its initial owner session in a single `insertUniverse` operation with fence zero and empty hierarchy arrays. The creation attempt ID is a client-generated UUIDv4 reused for a given attempt, indexed uniquely while that universe exists. Creation cannot insert another universe on a repeat of the same ID; return generic 409 without secrets, even if the repeated request differs. A room-code collision is handled by a bounded regeneration retry. Only the successful issuance response may contain plaintext keys and generated recovery code. If a response is lost after commit, show uncertain creation status and never automatically submit a new attempt ID. A configured recovery password can be used with a known room code. A fully lost issuance response can leave an inaccessible durable room because plaintext is deliberately unrecoverable; B2 must explicitly review issuance UX and reconciliation before public exposure. No automatic room expiry. Do not reuse attempt IDs after intentional deletion.

## 5. Key rotation and recovery (B3)

| Route | Request | Success `data` |
| --- | --- | --- |
| `POST /api/universes/recovery` (200) | `{ roomCode, recovery: { kind: "code", code } \| { kind: "password", password }, newRecovery: { kind: "code" } \| { kind: "password", password } }` | `{ universe, role: "owner", permissions, credentials: { ownerKey, recovery: { kind: "code", code } \| { kind: "password" } } }`; sets new owner cookie. |
| `POST /api/universes/:id/keys/rotate` (200) | `{ role: "viewer", action: "rotate" \| "revoke" \| "public" }` | `{ role: "viewer", action: "rotate", viewerAccess: "key", viewerKey }`, `{ role: "viewer", action: "public", viewerAccess: "public" }`, or `{ role: "viewer", action: "revoke", viewerAccess: "off" }`. |
| `DELETE /api/universes/:id` (202) | No body | `{ state: "deleting" }`; clears session cookie when transition committed. Cleanup then proceeds idempotently. |

The recovery request requires the current recovery verifier and version. Replacing it, incrementing the owner credential version and replacing the owner key, and creating the replacement owner session must commit together. Any competing recovery attempt using an old version is denied. In password mode the supplied new password must differ from the previous password. Viewer credentials remain independent. Viewer rotation, public switching, or revocation increments only the viewer version, invalidating all earlier viewer sessions. Old owner and viewer keys and sessions are invalid immediately following their respective committed change, regardless of lazy session cleanup. Issuance responses are one-time and non-cacheable. If a generated replacement code was lost after a committed recovery, do not retry the old code; surface the uncertain recovery outcome.

## 6. Write coordination, deletion and graph saves (B3/B4)

All coordinated changes use one [atomic MongoDB document write](https://www.mongodb.com/docs/manual/core/write-operations-atomicity/). The helpers in `Zenith/backend/db/universes.js` enforce the storage boundary. B2–B4 own request authorization, business validation, bounded retries and responses.

1. Load a version-2 active universe by room code or verified session token. Check the credential or current embedded grant, role, expiry and requested resource against that exact snapshot. Build a server-owned copy. Never accept a replacement document from a client.
2. Apply the entire operation to the copy. Session issuance, logout, key rotation, recovery, galaxy creation with its default General system, and graph saves all share the same fence. For a graph save, resolve the embedded system and its parent from the authorized snapshot, call `validateGraphSave` and compare `expectedRevision` to that system's revision. Change only that system's graph, timestamp and revision. Return 409 `REVISION_CONFLICT` with the current revision on an authorized stale save.
3. Call `commitUniverseMutation(database, current, candidate, now)`. It preserves immutable identity and creation time, checks the aggregate, increments `writeFence` and uses `replaceOne` with `{ _id, schemaVersion: 2, state: "active", writeFence: current.writeFence }` and `upsert: false`. A match returns the acknowledged replacement. A miss returns `null`. All writers must use this boundary.
4. On a miss, reload and reauthorize before considering a bounded retry. Reject revoked, expired or stale credentials and inactive universes. Recheck the original graph revision on every attempt. A concurrent change to another system may permit a retry with the same expected revision. Never replay the stale replacement or silently advance the expected revision. If the write outcome is uncertain, reconcile persisted state before retrying. Issue secrets and events only after acknowledgement.
5. For deletion, the authorized owner commits `state: "deleting"`, `viewerAccess: "off"`, `deletionStartedAt`, an empty session list, and null verifiers with incremented versions for owner, viewer and recovery. The storage boundary rejects incomplete deletion markers. Return 202 after the marker commits. Access and further mutations then fail. B6 closes affected sockets. The B3/B4 worker resumes marked records on recovery and calls `completeUniverseDeletion(database, universeId)` with a filter for that exact version-2 deleting universe. A single delete removes the whole hierarchy. A repeated cleanup can safely find zero matches.

The shared fence prevents a save prepared before logout, revocation or deletion from committing after that change. Each write serializes the entire bounded universe, so unrelated system edits can contend and larger graphs increase write cost. Measure those costs in isolated tests before enabling product writes.

### Hierarchy and graph endpoints

| Route | Request | Success `data` |
| --- | --- | --- |
| `POST /api/universes/:id/galaxies` (201) | `{ name }` | `{ galaxy, system }` (default `General`) |
| `POST /api/galaxies/:id/systems` (201) | `{ name }` | `{ system }` |
| `PATCH /api/universes/:id` (200) | `{ name }` | `{ universe }` (owner-only; emits `hierarchy.updated`) |
| `PATCH /api/galaxies/:id` (200) | `{ name }` | `{ galaxy }` (owner-only; emits `hierarchy.updated`) |
| `PATCH /api/systems/:id` (200) | `{ name }` | `{ system }` (owner-only; keeps `revision`/`graph`/`isDefault`; emits `hierarchy.updated`) |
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
| `star.color` | Optional string enum: `"iris" \| "sky" \| "rose" \| "sage" \| "gold"`; omitted when unset (UI defaults omitted `color` to `"iris"`). |
| `star.description` | Optional string, up to 2,000 code units; whitespace preserved. |
| `star.tags` / `connection.tags` | Optional on star, required array on connection (empty accepted). At most 12 tags, each nonempty after trim and at most 40 code units. Unique, case-sensitive after trim. |
| `connection.source` / `target` | Required distinct IDs of stars present in this system's snapshot. |
| `connection.label` | Optional string, up to 120 code units; trim and omit if empty. |
| Graph save bytes | 1 MiB global request and canonical JSON envelope limit. Fixed fields, count and string bounds leave substantial headroom under MongoDB's 16 MiB BSON limit. |

Reject unknown fields at every graph/save level, including React Flow transient fields, internal `_id`, ownership, access, parent reassignment and arbitrary metadata. Reject self-links and duplicate unordered pairs, including reversed pairs. Multiple distinct links on a star are allowed. Removing a star requires omitting all its incident links in the same snapshot; a dangling link is invalid. Derived constellations stay client-side. The server builds sets of IDs and unordered pairs in linear time, following the same rules as P0 `canConnect` without repeatedly scanning arrays or importing frontend fixtures.

## 7. Live viewing contract (B6)

`GET /api/live` upgrades to a WebSocket only after exact allowed origin and current session verification via the cookie. No credentials in query strings or frame payloads. The shared single-process backend may maintain subscriber sets scoped to universe and system. An authorized client sends `{ "type": "subscribe", "systemId": "school-general" }`; verify current session, resource membership and read permission. Reply `{ "type": "subscribed", "universeId": "demo-universe", "systemId": "school-general" }`. A new subscription replaces the previous system subscription for that socket. Reject malformed/unauthorized frames without revealing private data; use the common error object in `{ type: "error", error: { code, message } }`. B6 defines bounded payload and connection limits.

The [B6 implementation spec](../b6-live-viewing/implementation-spec.md) defines the wire format and limits. HTTP product requests and upgrades share the product index check. A missing index blocks access with `503` until a later check succeeds.

| Limit or outcome | Behavior |
| --- | --- |
| Connections | 512 per process, 128 per universe, 8 per browser session. Reject excess upgrades with `429` and `Retry-After: 5`. If the limit is reached between upgrade and registration, close with `1013` (Server busy). |
| Payload and liveness | 4,096 bytes per message, 60 seconds of idle time with automatic pings, and a separate 60-second session expiry sweep. |
| Access ends | `4401` (Access ended) or `4404` (Universe deleted) stops retries and clears private workspace state. A live snapshot `401` follows the `4401` path. |
| Temporary failure | Retry after 1, 2, 4, 8 and 15 seconds with ±20% jitter and a hard 15-second ceiling. A failed handshake can hide a `401`, so check the current HTTP session on disconnect. A failed session check leaves the retry scheduled. |

After an acknowledged revision commit emit `systemUpdatedEvent(universeId, systemId, revision)`:

```json
{"type":"system.updated","universeId":"demo-universe","systemId":"school-general","revision":1}
```

After an acknowledged galaxy or star system creation emit `hierarchyUpdatedEvent(universeId)` to all authorized sockets in that universe (including sockets on the Universe or Galaxy screen with no subscribed star system), so clients refetch `GET /api/universes/:id` and merge new galaxies/systems without discarding loaded graphs or unsaved drafts:

```json
{"type":"hierarchy.updated","universeId":"demo-universe"}
```

Keep events scoped to authorized subscribers and revalidate session expiry, revocation, credential version and active universe before delivering. Close affected sockets on logout, rotation/recovery or deletion; close expired sockets even if idle. Never deliver graph data on the socket, publish on a failed save, or allow a viewer to mutate from a frame. Client subscribes before refreshing the authorized GET snapshot, reconciles any announced newer revision during the fetch, refetches on reconnect (and retries immediately on the browser `online` event), and ignores stale responses. The committed graph remains authoritative. No simultaneous editing or cross-instance event delivery in this release.

Sending `subscribe` starts authorization. The client can load the graph immediately, then refreshes on every matching `subscribed` acknowledgement to cover commits before registration. An acknowledgement and a newer revision during the same GET share one follow-up. If delivery drops or the grant lookup fails after a commit, close affected sockets with `1011` so they can resubscribe and catch up. A failed refresh of a loaded graph keeps the last snapshot visible with a retry action.

## 8. Indexes and isolated fixtures

`initializeIndexes(database)` creates named indexes additively and can be called again with identical specifications. Conflicting pre-existing definitions or duplicate data fail the operation. Do not drop/rebuild automatically. The `_id` index is native to each collection.

| Collection | Index keys | Options |
| --- | --- | --- |
| `universes` | `roomCode` | `unique_room_code`, unique |
| `universes` | `creationAttemptId` | `unique_creation_attempt`, unique |
| `universes` | `state` | `universe_state` for deletion recovery |
| `universes` | `sessions.tokenVerifier` | `unique_universe_session_token`, unique multikey, partial on `sessions.tokenVerifier: { $exists: true }` |

The [unique multikey index](https://www.mongodb.com/docs/manual/core/indexes/index-types/index-multikey/) protects tokens across universes. The aggregate validator rejects duplicates within one universe and enforces exactly one default General system per galaxy. The [partial index](https://www.mongodb.com/docs/manual/core/index-partial/) excludes empty grant arrays. Expiry is checked on every authorization and old grants are pruned during issuance. A [TTL index](https://www.mongodb.com/docs/manual/core/index-ttl/) on an embedded expiry could remove the entire universe.

Before enabling product writes, inspect the target for legacy records and conflicting indexes. Version-2 queries must specify the schema version. Existing collections and indexes are left intact. Any legacy data requires a separately reviewed migration plan.

`Zenith/backend/testing/fixtures.js` requires explicit integration enablement, test mode, dedicated test credentials and an actual database name match. `withTestFixtures` checks readiness, initializes indexes and inserts one namespaced aggregate with sentinel verifiers. Its finally block removes only the matching `_id` and `fixtureRunId`. The integration suite tests uniqueness, isolation, racing writes, stale authorization and deletion. Keep fixture operations inside the callback and await them before returning. No collection or database drops. For interrupted cleanup, identify the abandoned marked universe in the independently approved test database.

## References for review

- Bun [HTTP service](https://bun.com/docs/runtime/http/server), [server stop](https://bun.com/reference/bun/Server/stop), [environment loading](https://bun.com/docs/runtime/environment-variables), and [Node compatibility](https://bun.com/docs/runtime/nodejs-compat).
- MongoDB [client lifecycle](https://www.mongodb.com/docs/drivers/node/v6.x/connect/mongoclient/), [connection options](https://www.mongodb.com/docs/drivers/node/v6.x/connect/connection-options/), [operation timeouts](https://www.mongodb.com/docs/drivers/node/v6.x/connect/connection-options/csot/), and [6.x release notes](https://www.mongodb.com/docs/drivers/node/v6.x/reference/release-notes/).
- MongoDB [compatibility tables](https://www.mongodb.com/docs/drivers/compatibility/?driver-language=javascript&javascript-driver-framework=nodejs), [single-document atomicity](https://www.mongodb.com/docs/manual/core/write-operations-atomicity/), [BSON](https://www.mongodb.com/docs/drivers/node/current/data-formats/bson/) and [indexes](https://www.mongodb.com/docs/manual/core/indexes/create-index/).
