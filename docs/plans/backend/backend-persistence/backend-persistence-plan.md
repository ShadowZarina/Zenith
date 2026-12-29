# Zenith Backend and Persistence Plan

> **Status:** Proposed implementation plan for Home and Xiaohua to review. The [roadmap](../../../prd/roadmap/roadmap.md) governs phase order. The phase links below give the implementation sequence. The B1 contracts govern the API and storage model.

## Goal

Turn the existing canvas prototype into a persistent, accountless universe that an owner can edit across devices and a viewer can watch update through WebSockets.

The first demonstration should answer three questions: can we reliably save a constellation, safely reopen or share it, and show a committed change on another device without reloading the page?

The scope follows the [product brief](../../../prd/README.md), [architecture](../../../prd/architecture.md), [technical features](../../../prd/technical-features.md), and [DCISM staging quickstart](../../../setup-and-deployment/DCISM-STAGING-QUICKSTART.md). The [P0 canvas handoff](../../../prd/phases/p0-frontend-shell/handoff.md) remains the starting point for graph interactions.

## 1. Architecture overview

```mermaid
flowchart LR
    O[Owner canvas] -->|HTTP: load and save| B[Bun API]
    V[Viewer canvas] -->|HTTP: load latest state| B
    B -->|Validated reads and writes| M[(MongoDB)]
    B -->|Committed revision via WebSocket| V
    B -. Optional future cache .-> R[(Redis)]
```

| Layer | Responsibility |
| --- | --- |
| React and React Flow | Immediate canvas interactions, editing draft, selection, save status and viewer rendering |
| Bun backend | HTTP API, room access, permission checks, validation, persistence orchestration and WebSocket subscriptions |
| MongoDB | Authoritative universe data, credentials, sessions and graph revisions |
| Redis | Optional future caching, temporary-data storage or cross-instance event distribution |

Start with one Bun backend process per environment and the official MongoDB JavaScript driver, subject to checking compatibility with the Bun and MongoDB versions we actually deploy. Native `Bun.serve()` provides HTTP and WebSocket handling. A single process can distribute live notifications to its own connected viewers. This avoids introducing a separate broker or collaboration library for the first demonstration.

The current `src/features/canvas-prototype/graph/graph.js` already contains the connection policy, reducer and constellation calculation. Reuse those pure rules where appropriate, and add server-side validation for all persisted input. The existing `usePrototypeGraph.js` and `CanvasPrototype.jsx` are the initial frontend integration points. They support seeded stars, movement and connection edits today. Persistent universe access, hierarchy navigation, and creating/editing/removing stars need new work. Preserve the resettable sandbox as an independent mode.

## 2. Proposed data and integration contracts

### Persistent records

| Record | Contents |
| --- | --- |
| Universe | Stable ID, unique room code, name, lifecycle state, access/recovery credential verifiers and credential versions |
| Galaxy | Stable ID, universe ID and name |
| Star system | Stable ID, universe and galaxy IDs, name, graph revision, stars and connections |
| Session | Opaque token verifier, universe ID, role, credential version and expiry |

Store one bounded document per universe, embedding galaxies, star systems with their graphs, and session grants. Index room codes, creation attempts and token verifiers uniquely. Check session expiry on each request and prune stale grants when issuing new ones. A TTL index on embedded grants could delete the entire universe. The [B1 contracts](phases/b1-backend-foundation/contracts.md) define the 12 MiB budget and record limits. Review actual size and write costs before expanding them.

### Access and recovery

- Room codes locate universes. Separate secret keys grant owner or viewer access. Reserve the editor role for later.
- Owner sessions can edit, manage sharing, recover or delete the universe. Viewer sessions allow reading and live subscriptions.
- Generate secure random keys, store verifiers only, and exchange access keys for expiring, universe-scoped sessions. Use same-origin HTTP requests and protected session cookies with CSRF protection for writes. Rate-limit creation, join and recovery attempts.
- Support either a user-chosen recovery password or a server-generated, high-entropy, single-use recovery code. **Recommend the generated code** and show it once for safekeeping. This is an offline recovery credential obtained during setup, rather than an emailed or time-based OTP. Hash passwords securely. Recovering ownership atomically consumes a one-time code, rotates owner access and invalidates old owner sessions. Issue a replacement recovery credential during the flow.
- Owners can rotate or revoke sharing credentials. Sessions and open sockets must respect revocation, expiration and deletion. Require owner authorization for destructive operations and ensure that recovery credentials and session tokens never appear in URLs, normal logs or graph payloads.

### HTTP contract (proposed for the initial slices)

| Route | Behavior |
| --- | --- |
| `GET /api/health` | Service readiness without exposing secrets |
| `POST /api/universes` | Create a universe, issue owner access and recovery credentials |
| `POST /api/sessions` | Join using room code and owner or viewer key |
| `DELETE /api/sessions/current` | Revoke the current session |
| `POST /api/universes/recovery` | Recover owner access using a room code and valid recovery credential |
| `POST /api/universes/:id/keys/rotate` | Rotate or revoke access keys (owner only) |
| `GET /api/universes/:id` | Read the authorized universe and available hierarchy |
| `POST /api/universes/:id/galaxies` | Create a galaxy with its default `General` system (owner only) |
| `POST /api/galaxies/:id/systems` | Create an additional star system (owner only) |
| `GET /api/systems/:id` | Load the current graph and revision |
| `PUT /api/systems/:id/graph` | Validate and save the graph against the expected revision (owner only) |
| `DELETE /api/universes/:id` | Delete the universe and revoke access (owner only) |
| `GET /api/live` (WebSocket upgrade) | Authorize a connection and subscribe it to a star system |

The first graph save sends a bounded snapshot and its expected revision, for example `{ expectedRevision, stars, connections }`. The server derives the permitted universe and role from the session, verifies the system belongs to that universe, and checks valid record fields, unique IDs, in-system endpoints, and absence of duplicate unordered pairs or self-links. Removing a star also removes its incident connections in the same graph update. The server applies one conditional MongoDB update and increments the revision. A successful response returns the committed revision and graph. A stale revision returns `409 Conflict` and the current revision. The owner retains their draft and can explicitly choose how to resolve the conflict. If the response is lost, the client retrieves the latest revision before deciding whether a retry is safe.

Use one consistent JSON error shape with a machine-readable code and readable message. Unauthorized requests must receive no private data. The later foundation slice will finalize endpoint naming, response schemas, limits and error codes before dependent work begins.

### Live-update contract

```mermaid
sequenceDiagram
    participant O as Owner
    participant B as Bun API
    participant M as MongoDB
    participant V as Viewer
    V->>B: Authenticate and subscribe to system
    V->>B: Load latest graph
    O->>O: Move a star or connect two stars
    O->>B: Save graph with expected revision
    B->>M: Validate revision and commit graph
    M-->>B: Committed revision
    B-->>O: Saved revision
    B-->>V: system.updated + system ID + revision
    V->>B: Fetch latest graph
    B-->>V: Authorized committed graph
```

Send revision notifications only after acknowledged writes. Viewers fetch the latest authorized graph when subscribed, whenever a newer revision is announced, and after reconnecting. Subscribe before the initial refresh and reconcile any events arriving during the fetch. Ignore stale responses, coalesce redundant refreshes and never replace a dirty owner draft with a server update. Event loss can be corrected by reconnecting and fetching the latest persisted state. Validate the WebSocket origin and session, scope subscriptions to the permitted universe, and disconnect revoked or expired sessions.

This approach demonstrates near-real-time viewing of completed changes, including deletion. Drag previews, per-keystroke updates, live cursors and simultaneous editing are future experiments.

## 3. Phase plans and dependencies

- [B1 Backend foundation](phases/b1-backend-foundation/slices.md) — Verified backend foundation
- [B2 Universe access](phases/b2-universe-access/slices.md) — Credentials verified. Request protection comes next
- [B3 Access lifecycle](phases/b3-access-lifecycle/slices.md) — Recovery, viewer access and deletion
- [B4 Graph persistence](phases/b4-graph-persistence/slices.md) — Hierarchy, graph validation and revision-aware saves
- [B5 Frontend integration](phases/b5-frontend-integration/slices.md) — Frontend integration and first invited-user test
- [B6 Live viewing](phases/b6-live-viewing/slices.md) — Live notifications and viewer resynchronization
- [B7 Staging acceptance](phases/b7-staging-acceptance/slices.md) — Staging, two-device acceptance and release evidence

P0 establishes the [frontend shell](../../frontend/frontend-shell-plan.md) first. P5 owns [frontend feature integration](../../frontend/frontend-integration-plan.md). This backend plan governs P1–P4 and the server-side work in P6, with P7 covering shared staging acceptance. Each linked phase lists its slice dependencies, ownership, acceptance checks and handoff.

| Segment | Scope and demonstration | Depends on |
| --- | --- | --- |
| P1. Backend foundation and shared contracts | Bun API shell, environment configuration, MongoDB connection, version/health checks, common error and graph contracts, initial data validation. Demonstrate a test database connection and documented API shape. | 52 local tests and 2 DCISM integration tests passed. Ready for P2. |
| P2. Universe creation and private access | Create a universe, issue owner and viewer credentials, establish scoped sessions, reopen it from another device, deny invalid or unrelated access. | P1 |
| P3. Recovery and access lifecycle | Recover ownership, rotate or revoke keys, expire/logout sessions and delete universes safely. Demonstrate an old key or session becoming unusable after rotation. | P2 |
| P4. Galaxy and star-system persistence | Create a galaxy with `General`, create and read additional systems, enforce hierarchy boundaries, persist and retrieve bounded graph snapshots with atomic revision checks. Demonstrate durable round trips and rejected invalid/stale writes. | P1, P2 |
| P6. WebSocket-powered live viewing (server) | Authenticate a read-only subscription, publish committed revision notifications, handle disconnects and enforce revocation. Integrate with the viewer frontend to demonstrate live viewing. | P3–P5 for integrated demonstration |
| P7. Staging integration and acceptance | Wire localhost and hosted staging to the same staging API, verify HTTP and WebSocket proxy behavior, database isolation, credential lifecycle and the complete two-device demonstration. Record observed latency. | P1–P6 and hosting availability |

### P1 — Backend foundation

| ID | Sub-segment | Exit behavior |
| --- | --- | --- |
| P1.1 | Runtime and configuration | A Bun API entry point responds to a health request and validates mandatory environment settings. |
| P1.2 | MongoDB connectivity and indexes | Backend obtains a database connection, uses an isolated test database, and establishes the initial index/bootstrap strategy. |
| P1.3 | Shared API and graph contracts | Agree payloads, validation errors, role/session representation, revision semantics and graph limits. Reuse existing pure graph rules where appropriate. |
| P1.4 | Test and integration seam | Establish isolated backend fixtures and an approved test entry point that later slices can use without live credentials. |

Use the [B1 contracts](phases/b1-backend-foundation/contracts.md) for the verified runtime, storage model, route shapes and test isolation. The B2 credential helpers passed local verification. Protect public requests before mounting create and join.

### P2 — Universe access

| ID | Sub-segment | Exit behavior |
| --- | --- | --- |
| P2.1 | Persistent universe creation | Create a universe with a unique room code, owner/viewer access, and configured recovery credential. |
| P2.2 | Key exchange and session lifecycle | Accept a valid room/key combination, issue a scoped session, expire or log out a session. |
| P2.3 | Authorization and universe loading | Owners and viewers load permitted universe data; wrong role, wrong universe and invalid keys are denied. |
| P2.4 | Abuse and credential protection | Apply input validation, credential hashing/verifiers, rate limits and non-sensitive errors to creation and join paths. |

All externally reachable access paths must satisfy P2.4's protections. An integrator should establish the common permission guard and credential/session interface before parallelizing protected endpoints.

### P3 — Recovery and access lifecycle

| ID | Sub-segment | Exit behavior |
| --- | --- | --- |
| P3.1 | Recovery credential exchange | Recover through a password or generated single-use code. Credential and session rotation prevents previous owner access. |
| P3.2 | Owner-managed sharing keys | Rotate or revoke viewer access and invalidate affected sessions. |
| P3.3 | Universe deletion | Disable access and clean up associated universe data reliably, including safe handling of retries and in-flight saves. |
| P3.4 | Lifecycle contract verification | Validate expiration, replay protection, revocation and cross-universe isolation, including later WebSocket consumers. |

P3.3 requires P4's agreed record relationships and deletion contract. That contract belongs in P1/P4 planning and must be coordinated before P3.3 implementation. Full deletion acceptance requires the P4 hierarchy persistence to exist. Other P3 sub-segments can proceed in parallel with P4 once P2 has been integrated.

### P4 — Hierarchy and graph persistence

| ID | Sub-segment | Exit behavior |
| --- | --- | --- |
| P4.1 | Galaxy and default system | An owner creates a galaxy and receives exactly one `General` star system. |
| P4.2 | Star-system management and loading | Create additional systems and retrieve only authorized system data. |
| P4.3 | Validated graph writes | Save stars, positions and connection metadata with validated hierarchy and pair constraints. |
| P4.4 | Revision-aware saving | Perform atomic expected-revision updates, reject stale submissions and return current revision for conflict resolution. |
| P4.5 | Persistence and integrity tests | Reopen a saved graph, verify connection/deletion invariants and confirm authorization and concurrency behavior. |

P4.3 and P4.4 form one safe save contract. They may be decomposed into validation and persistence slices, but integration must expose them together. P3.3 and P4 coordinate on lifecycle state so a revoked or deleted universe cannot receive new graph writes.

### P5 — Frontend integration

The [B5 slices](phases/b5-frontend-integration/slices.md) connect the frontend adapter to B2–B4. The frontend team owns create/join, access controls, navigation, editing and autosave. The first invited-user checkpoint follows B5 integration and the approved HTTP readiness and shared staging checks in B7.1.1 and B7.2.1.

### P6 — WebSocket live viewing (backend)

| ID | Sub-segment | Exit behavior |
| --- | --- | --- |
| P6.1 | Authenticated WebSocket subscriptions | An authorized session subscribes to an allowed system; unrelated or invalid requests are denied. |
| P6.2 | Committed revision notifications | A successful graph save emits a scoped event. Failed or rejected writes emit none. |
| P6.3 | Connection lifecycle | Apply expiry, revocation, disconnect and resubscription behavior; clients can retrieve the current authorized graph. |
| P6.4 | Live-view integration | The backend event contract works with the separately planned viewer client. An owner action appears on a viewer's screen. |

P6.1 can be planned after the P2 session contract is ready. P6.2 depends on P4's graph save contract. P6.3 depends on P3's revocation behavior. The integrated live-view demonstration also requires P5 and the separate frontend P6-F.1 assignment.

### P7 — Staging integration and verification

| ID | Sub-segment | Exit behavior |
| --- | --- | --- |
| P7.1 | Environment readiness | Confirm the planned DCISM API, MongoDB connectivity, isolation and HTTP/WSS proxy support. |
| P7.2 | Shared staging integration | Local HMR and hosted staging use the same staging API/data, with equivalent access and live-view behavior. |
| P7.3 | End-to-end acceptance | Verify accountless access, recovery, graph persistence, conflict rejection, live viewer updates and reconnect behavior using approved test data. |
| P7.4 | Integration handoff | Record exact revisions, review results, executed checks, observed synchronization latency and unresolved hosting issues. |

Actual staging operations belong to the deployment workstream and require its existing authorization. P7 acceptance is a separate approval-controlled verification activity.

### Implementation handoffs

- Agree and freeze shared contracts before dispatching implementation agents. Each later slice gets its own scope, dependency list, likely files, exclusive write ownership, acceptance checks and handoff report. Use the [slice template](../../../prd/roadmap/slice-template.md).
- Use isolated branches/worktrees for independent code changes. Give shared entry points, package/lock changes, and schema/bootstrap changes one designated owner or integrator. Consumers can use the agreed contracts before providers are integrated.
- Pair implementation slices with independent reviewers. Reviews should check the slice's behavior, security boundaries, integration assumptions and test coverage. Integration agents reconcile shared contracts and perform approved merge/review work in dependency order.
- Keep implementation, code review, runtime verification and deployment status distinct. A slice with code written is implementation-complete for human review, even while verification is pending.

## 4. Hosting and practical safeguards

| Environment | Frontend | Backend and data |
| --- | --- | --- |
| Local development | Bun HMR on localhost | DCISM staging API through the SSH tunnel, including WebSocket forwarding |
| Hosted staging | DCISM staging frontend | Same staging API and MongoDB as localhost |
| Production | DCISM production frontend | Separate API, MongoDB data, credentials and runtime settings |

The local development proxy must support both HTTP and WebSocket upgrades. Hosted staging will need the corresponding HTTPS/WSS proxy support. Keep connection strings and keys on the backend and use scoped credentials for each environment. Confirm MongoDB availability, server topology and Bun driver compatibility, plus hosted WebSocket upgrade/timeout behavior with the deployment workstream before staging integration.

Use the same conditional universe replacement for each coordinated change. A galaxy and its General system are created together. A graph save checks the system revision and the universe write fence. If logout, revocation or deletion commits first, an in-flight save loses its fence and must reauthorize. Deletion marks the universe and invalidates access before the cleanup worker removes the aggregate. See [write coordination](phases/b1-backend-foundation/contracts.md#6-write-coordination-deletion-and-graph-saves-b3b4).

Redis may later be added behind a focused session or cache interface, using configuration to switch providers. The initial backend requires only MongoDB. Concurrent editor sharing, Yjs/CRDTs, offline synchronization, automatic merges, durable event replay and multi-instance broadcasting are outside this proof of concept.

## 5. Acceptance demonstration and review gate

- [ ] The anonymous sandbox still works without a backend session.
- [ ] An owner can create a persistent universe, create a galaxy and edit its default system. A second device can open the same universe and retrieve its saved state.
- [ ] A viewer can read and watch the universe but cannot modify it through either HTTP or WebSockets. Invalid, revoked or cross-universe access is denied.
- [ ] A generated recovery code or configured recovery password restores owner access. A used one-time code cannot be reused, and previous owner credentials/sessions lose access.
- [ ] Invalid graph links are rejected, and a stale revision cannot overwrite newer data. The unsaved draft survives rejection or connection failure.
- [ ] An authorized viewer sees the owner move a star, connect or remove a link without manually refreshing. Reconnecting catches up to the current MongoDB revision.
- [ ] Staging and production credentials/data are isolated, and localhost and hosted staging use the same staging backend.
- [ ] The owner can delete their universe. Its sessions/sockets lose access and associated records are cleaned up according to the agreed deletion policy.

Write relevant tests as part of each implementation slice. After code changes, present the modified files for human review and wait for **“Human review approved; run verification.”** Browser automation and end-to-end testing require separate explicit approval. Remote provisioning and production releases remain deployment work.

## Reference documentation

- [Bun HTTP and WebSockets](https://bun.com/docs/runtime/http/websockets)
- [MongoDB document modeling](https://www.mongodb.com/docs/manual/data-modeling/) and [atomic updates](https://www.mongodb.com/docs/manual/core/write-operations-atomicity/)
- [MongoDB JavaScript driver](https://www.mongodb.com/docs/drivers/node/current/) and [embedded data](https://www.mongodb.com/docs/manual/data-modeling/embedding/)
- [OWASP password storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html), [sessions](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) and [WebSockets](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html)
