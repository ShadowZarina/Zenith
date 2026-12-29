# B1 / P1 — Backend foundation slices

> **Status:** The [B1 handoff](handoff.md) records 52 passing local tests and two passing standalone MongoDB integration tests. The [contracts](contracts.md) are ready for B2.

> Source paths beginning with `backend/` are relative to the repository's `Zenith/` application directory. Run current B1 unit checks from the repository root with `bun --no-env-file scripts/workspace.js test:backend`. Use the separate integration command only for an approved isolated database.

Sources: [roadmap](../../../../../prd/roadmap/roadmap.md), [backend plan](../../backend-persistence-plan.md), [PRD architecture](../../../../../prd/architecture.md), [staging quickstart](../../../../../setup-and-deployment/DCISM-STAGING-QUICKSTART.md), and [P0 slices](../../../../../prd/phases/p0-frontend-shell/slices.md).

## Phase outcome

A separately runnable Bun backend exposes a small HTTP API, connects to an isolated MongoDB database, and supplies stable response, data and test contracts for B2 and the later persistence and live-view implementations. The fixture frontend remains independently usable.

## Proposed technical decisions

| Decision | Recommended starting point |
| --- | --- |
| Runtime and language | Native `Bun.serve()` with JavaScript/ES modules, consistent with the current repository. HTTP and WebSocket entry points will share the backend in B6. |
| Database driver | Official `mongodb` JavaScript driver. Confirm compatibility with the selected Bun runtime and database deployment before pinning versions. |
| Service configuration | Server-only `MONGODB_URI`, database name, port, environment and authorized frontend origins. Separate staging, production and test configuration. |
| HTTP contract | Same-origin `/api` routes, consistent JSON responses, scoped sessions and machine-readable errors. |
| Data design | One bounded universe document embeds galaxies, systems with graph revisions, and session grants. A conditional replacement guards every coordinated mutation. |
| Testing | Bun tests for pure contracts and HTTP behavior, plus separately approved MongoDB integration checks in an isolated test database. |

**Before implementation:** confirm actual P0 handoff, proposed backend location (`backend/`), selected driver/runtime compatibility and test database options. DCISM connectivity is a later hosting gate. Keep the API route shape, session and graph contracts fixed for downstream agents. Any package/lockfile changes have a single owner. Creating install artifacts or running checks follows the human-review workflow.

## Slice map

| Slice | Outcome | Dependencies | Type |
| --- | --- | --- | --- |
| B1.1.1 | Bun API shell, configuration and health route | P0 interface | AFK |
| B1.2.1 | MongoDB connection and readiness boundary | B1.1.1, compatible driver/runtime | AFK code / HITL database access |
| B1.3.1 | Define shared API, access and graph contracts | B1.1.1, P0 handoff | AFK once contract reviewed |
| B1.3.2 | Validated graph input and hierarchy rules | B1.3.1 | AFK |
| B1.4.1 | Index/bootstrap and isolated test harness | B1.2.1, B1.3.1 | AFK code / HITL MongoDB execution |
| B1.4.2 | Foundation integration and handoff | All prior slices | HITL verification |

B1.2.1 and B1.3.1 can be developed independently after the HTTP/environment foundation. B1.4.1 depends on the agreed models. The integration owner composes shared server entry points and package scripts.

## B1.1.1 — Start the API and report service status

**Behavior:** The backend has one documented entry point and a minimal health endpoint. Invalid environment configuration fails predictably.

**Proposed ownership:** `backend/server.js`, `backend/config.js`, `backend/http.js`, `backend/config.test.js`, `backend/http.test.js`. Integrator owns `package.json`, lockfile, `.gitignore` and environment example changes.

**Scope:** Establish native Bun HTTP routing, a consistent JSON error response, health status and server-only environment validation. Isolate server startup from testable request handling. Keep frontend HMR and static build scripts intact. Do not expose connection strings or stack traces.

**Acceptance criteria:**

- [ ] `/api/health` returns a minimal status; unknown routes and malformed requests have predictable errors.
- [ ] Invalid or missing required runtime configuration prevents normal startup without leaking secret values.
- [ ] The canvas sandbox retains its independent Bun development and build path.

**Verification after approval:** `bun --no-env-file test Zenith/backend/config.test.js Zenith/backend/http.test.js`; start the backend against explicitly authorized test configuration and exercise `/api/health`. Confirm the backend script is separate from `bun run dev`.

## B1.2.1 — Connect to MongoDB

**Behavior:** One configured database connection supports backend reads and writes, with explicit readiness and failure handling.

**Proposed ownership:** `backend/db/client.js`, `backend/db/client.test.js`; integrator wires readiness into `backend/server.js` and dependency manifest.

**Scope:** Create one process-level MongoDB client and clean shutdown boundary. Expose a database accessor and ping/readiness operation. Configure timeouts and least-privilege connection settings appropriate to the selected provider. Use environment-specific configuration. Keep all connection material server-side.

**Acceptance criteria:**

- [ ] A valid approved test connection becomes ready and can execute a ping.
- [ ] Failed or unavailable connections yield a safe failure and do not report the database ready.
- [ ] Test code requires an explicit isolated database configuration and rejects production/staging credentials or ambiguous database targets.

**Verification after approval:** Run the targeted client tests. Perform a real connection/ping only after approving the isolated database target and configuration. Record the actual MongoDB and Bun versions and compatibility result.

## B1.3.1 — Freeze shared API and record contracts

**Behavior:** Backend and frontend agents can implement against one agreed contract without guessing field names or permission semantics.

**Proposed ownership:** `backend/contracts/model.js`, `backend/contracts/errors.js`, `backend/contracts/contracts.test.js`, `docs/plans/backend/backend-persistence/phases/b1-backend-foundation/contracts.md`.

**Scope:** Define the agreed Universe, Galaxy, StarSystem, Star, Connection and Session representations, stable serialized IDs, error codes, graph revision semantics, accountless roles and session expiry/revocation expectations. Record explicit request/response examples for B2–B6. Reconcile P0 fixture names and graph structure. Include a future system update event shape scoped by universe/system/revision. Establish practical size/count/field limits and the lifecycle contract for deletion and recovery before dependent assignments.

**Acceptance criteria:**

- [ ] B2 and later agents have consistent room code, key, session, domain-ID and graph-revision semantics.
- [ ] Public API response projections exclude all credential verifiers, private session records and internal database configuration.
- [ ] Stable graph data and UI-only React Flow state are distinct, and all expected error shapes are documented.
- [ ] The contract identifies how B3 revocation/deletion and B4 writes will coordinate, including the required behavior for in-flight saves.

**Verification after approval:** Contract tests and read-only interface review against the P0 handoff, PRD and backend plan. Confirm clients can unambiguously distinguish successful, unauthorized, invalid and conflicting responses.

## B1.3.2 — Validate graph snapshots

**Behavior:** Untrusted graph input can be rejected before it reaches persistence.

**Proposed ownership:** `backend/graph/validate.js`, `backend/graph/validate.test.js`. Existing frontend graph modules are read-only references. If extracting shared pure rules, assign the extraction and all affected imports to one integrator.

**Scope:** Validate bounded star and connection collections, stable unique identifiers, finite positions, metadata shape, same-system endpoints, self-link prohibition and unordered-pair uniqueness. Verify against server-derived parent identifiers. Reuse `canConnect` or an agreed pure policy where it preserves performance and correctness. Treat deleting a star with incident edges consistently with the B4 snapshot contract.

**Acceptance criteria:**

- [ ] Valid fixture-shaped graphs are accepted, including multiple links on one star.
- [ ] Missing endpoints, duplicate/reversed pairs, self-links, mismatched parent IDs and invalid fields are rejected.
- [ ] Oversized/malformed submissions fail safely, and untrusted extra fields cannot change ownership, revision or access rights.

**Verification after approval:** `bun --no-env-file test Zenith/backend/graph/validate.test.js` and the existing graph regression suite when shared logic is touched.

## B1.4.1 — Prepare indexes and isolated backend tests

**Behavior:** The agreed collections have predictable index setup, and downstream tests target disposable data only.

**Proposed ownership:** `backend/db/indexes.js`, `backend/db/indexes.test.js`, `backend/testing/fixtures.js`, `backend/testing/fixture-safety.test.js`; integrator owns test scripts/configuration.

**Scope:** Provide explicit additive indexing for unique room codes, creation attempts and embedded token verifiers, plus a deletion-state lookup. Validate aggregate boundaries and enforce expiry in application logic. Keep embedded grants out of TTL indexes so that universe data stays durable. Use a single namespaced fixture per isolated test.

**Acceptance criteria:**

- [ ] Re-running index initialization is safe; room codes are unique and relevant queries have defined indexes.
- [ ] Temporary sessions can expire while durable universe data is unaffected.
- [ ] Test fixtures are distinguishable from real data and cleanup is narrowly scoped to those fixtures.
- [ ] Missing test credentials clearly report integration checks unavailable, with no fallback to live data.

**Verification after approval:** Use `bun --no-env-file scripts/workspace.js test:backend`. Verify actual indexes, fixture cleanup and concurrent writes only with separate isolated integration approval.

## B1.4.2 — Integrate the foundation and hand off

**Behavior:** One reviewable backend foundation supplies the contracts, configuration and test seams needed by B2–B7.

**Proposed ownership:** designated integration agent for `backend/server.js`, manifest/lockfile, environment example, and `docs/plans/backend/backend-persistence/phases/b1-backend-foundation/handoff.md`.

**Acceptance criteria:**

- [ ] Handoff documents actual exports, routes, record shapes, role/session contracts, connection configuration, project scripts and all changed files.
- [ ] Independent review covers environment isolation, validation, server-side secrets and API/data compatibility.
- [ ] After approval, unit tests and authorized integration checks pass, or precise unresolved environment blockers are recorded.

**Verification after approval:** `bun --no-env-file scripts/workspace.js test:backend`, existing frontend regression tests and `bun run build` if shared frontend code changes. Confirm readiness and document which database checks were actually performed.

## References and execution boundary

- [Bun HTTP server](https://bun.com/docs/runtime/http/server)
- [MongoDB JavaScript driver](https://www.mongodb.com/docs/drivers/node/current/), [modeling](https://www.mongodb.com/docs/manual/data-modeling/) and [atomic writes](https://www.mongodb.com/docs/manual/core/write-operations-atomicity/)
- [MongoDB atomic writes](https://www.mongodb.com/docs/manual/core/write-operations-atomicity/)

The exact owned files and implementation dependencies are proposed. The orchestrator finalizes each assignment before dispatch. Write tests with implementation, then stop for human review. Tests, builds, dev servers, dependency setup and runtime verification require the user's explicit approval. Browser/E2E and remote access need their separate required authorization.
