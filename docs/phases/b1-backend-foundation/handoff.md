# Handoff — B1 backend foundation

**Workspace:** `C:\Users\Peace\Documents\vscode\Personal Projects\Zenith`

**Current status:** B1 / P1 local verification completed on December 23, 2026 (Philippine time) before the workspace restructuring. The historical report below records 30 backend unit tests, 19 frontend tests and the static build. The workspace refactor into `Zenith/frontend/` and `Zenith/backend/` and account-prefixed test-name correction are source-complete and await human review. The workspace lockfile and new verification remain pending. See the [layout handoff](../../repository-layout-handoff.md) for current commands. Real MongoDB integration, listener verification and browser acceptance remain pending.

Historical references to `backend/` and `src/` below correspond to `Zenith/backend/` and `Zenith/frontend/src/` in the current checkout. The recorded verification commands describe the layout used at the time.

## Current state

P0.1.1–P0.5.1 implementation and pure-state tests are present in the local working tree. The [P0 handoff](../p0-frontend-shell/handoff.md) records the actual frontend interfaces. Independent review, test execution, build and browser acceptance of P0 remain pending. The B1 backend foundation is now written. MongoDB connectivity and runtime behavior still require verification. The initial static sandbox retains its independent entry point.

## Agreed direction for B1

- Implement the backend as a separate Bun HTTP service in `backend/`, using JavaScript/ES modules and the official MongoDB driver, subject to runtime/driver compatibility. Keep the frontend Bun HMR and build commands working independently.
- Use server-only environment configuration with separate test, staging and production credentials. The planned DCISM hosting topology has local and hosted staging frontends sharing one staging backend through HTTP/SSH proxying, and an isolated production backend. MongoDB hosting and proxy capabilities remain unconfirmed.
- MongoDB is the authoritative store. Leave Redis optional. Use bounded star-system graph documents, atomic expected-revision saves and separate expiring scoped sessions. B1 establishes the contracts and validation. Later slices implement access, lifecycle and graph writes.
- Accountless universes have a room code, independent owner/viewer credentials, and a recovery password or recommended high-entropy single-use recovery code. The editor role is reserved for later. Universes persist until explicit owner deletion. The approved B6 proof of concept uses WebSockets for live viewing of committed changes.

## Actual P0 interface to preserve

| Interface | Observed contract |
| --- | --- |
| `src/app/demo-fixtures.js` | `demoHierarchy = { universe, galaxies, systems }`. Universe has `id`, `name`; Galaxy has `id`, `name`, `universeId`; System has `id`, `name`, `galaxyId`. |
| `src/app/demo-graphs.js` | Owns in-session drafts indexed by system ID. `reduceSystemGraph()` forwards actions to the existing pure `graphReducer`. |
| `src/app/navigation.js` | `getNavigationContext(hierarchy, navigation)` and `navigate(hierarchy, navigation, action)` consume the above hierarchy shape. |
| `src/app/demo-permissions.js` | `getDemoPermissions(mode)` returns `canEdit` and `canManageAccess`; the role selector is simulated and must never authorize server access. |
| `src/features/canvas-prototype/CanvasPrototype.jsx` | Accepts `{ graph, dispatchGraph, system, navigationContext, canEdit, renderStarInspector }`. `navigationContext` contains `universe` and `galaxy`. |
| `src/features/canvas-prototype/graph/graph.js` | `canConnect`, `graphReducer`, `getConstellations` provide existing pure graph behavior. Actions are `move`, `connect`, `update-connection`, `remove-connection`. |

The canvas graph is `{ stars, connections }`. Stars currently use `id`, `name`, `galaxyId`, `systemId` and `position: { x, y }`. Connections use `id`, `source`, `target`, optional `label`, and `tags`. Treat stable serialized IDs as the integration boundary. Future persistent star-system records additionally carry a `universeId` and a graph revision. B1 must document how those fields map to the P0 hierarchy and graph without importing frontend fixtures or requiring a frontend rewrite. Future star description/tag fields are permitted when their contract is defined. React Flow measurement, viewport and selection state remain frontend concerns.

## Implementation scope

Follow the [B1 slice packet](slices.md) in dependency order. It defines the six assignments, proposed file ownership and acceptance criteria:

1. Bun API, environment validation, health and common responses.
2. MongoDB connection lifecycle and readiness.
3. Shared record, session, error, revision and event contracts reconciled with P0.
4. Server-side validation of bounded graph snapshots and connection rules.
5. Index bootstrap and safely isolated test fixtures.
6. Integration and handoff to B2, B3 and the later backend/frontend agents.

The B1 shared contracts document is `docs/phases/b1-backend-foundation/contracts.md`. Specify the concrete lifecycle coordination rules for B3 deletion and B4 graph writes before dependent agents rely on them. Keep exact model/field/error choices in that document. Assign manifest/lockfile and shared backend entry-point changes to one integrator. Leave real routes for universe creation, sessions, recovery, graph saves and live subscriptions to their respective phases.

## Read first

- [P0 implementation handoff](../p0-frontend-shell/handoff.md) and actual source modules above.
- [B1 slices](slices.md), [backend and persistence plan](../../backend-persistence/backend-persistence-plan.md), and [PRD architecture](../../prd/architecture.md).
- [Roadmap](../../roadmap/roadmap.md), including the end-user testing checkpoints.
- [DCISM deployment guide](../../DCISM-DEPLOYMENT.md), especially the proposed backend topology.
- The repository's `AGENTS.md` and applicable project skills/workflows. Use official Bun and MongoDB documentation to check APIs and version requirements.

## Verification and review

- P0 has tests written, no confirmed test/build/browser result. Preserve its existing source and regression tests. Pending approved commands: `bun test src/app src/features/canvas-prototype` and `bun run build`.
- B1 writes its own tests and documents expected readiness, validation, isolation and index behavior. A mocked test alone cannot establish actual MongoDB connectivity or driver compatibility. Real integration checks require an explicitly approved isolated database target.
- The existing `package.json` test script targets prototype tests. Add or document appropriate backend test entry points without silently excluding P0 tests. A dependency lockfile that needs regeneration remains pending until dependency setup is approved.
- No setup, tests, builds, linting, type checks, development servers, remote/database execution or other verification until Home gives the applicable explicit approval. General verification requires **“Human review approved; run verification.”** Browser/E2E and remote integration checks require separate authorization. No commits, pushes or deployment as part of this handoff.

## Open items and risk

- Confirm the installed/local and intended DCISM Bun versions plus the MongoDB topology, driver compatibility and isolated database access before claiming runtime support.
- P0's canvas geometry, role restrictions and shell navigation still need independent review and verification. B1's implementation can start using the documented interface. Record any contract mismatch discovered during B1 in the handoff for orchestration review rather than silently changing P0.
- Preserve unrelated edits in the shared working tree. Credential values and connection strings stay out of documents, source and logs.

## First move

The implementation followed this sequence: inspect the P0 handoff and frontend, build the HTTP/configuration boundary, establish MongoDB access, reconcile contracts, validate graphs, prepare isolated tests and indexes, and integrate the entry points and handoff. Independent review is now the next gate.

## B1 completion report

### Implementation status

All six B1 slice implementations are written. B1.4.2 integration is source-complete and awaits the independent human review and verification gate. The [contracts document](contracts.md) records the concrete record fields, permissions, error codes, endpoint examples, graph limits, lifecycle/write coordination, and isolation expectations for downstream agents. The existing P0 source and tests were preserved. The backend has no frontend imports. P0's fixture IDs and graph fields match the accepted snapshot shape; a persistent system additionally has `universeId`, `isDefault` and a separate graph revision. No mismatch requiring a P0 change was found during implementation planning.

| Slice | Files and actual exports |
| --- | --- |
| B1.1.1 | `backend/config.js` — `ConfigurationError`, `isTestDatabaseName`, `readTestDatabaseConfig`, `readConfig`. `backend/http.js` — `MAX_JSON_BYTES`, `successResponse`, `errorResponse`, `readJson`, `createRequestHandler`. `backend/server.js` — async `startServer(config?)` returning `{ server, connection, stop }` with entry guarded by `import.meta.main`. Tests in `backend/config.test.js`, `backend/http.test.js`. |
| B1.2.1 | `backend/db/client.js` — `createDatabaseConnection(databaseConfig, Client?)`, exposing `getDatabase`, `startSession`, `isReady`, `close`. `backend/db/client.test.js`. |
| B1.3.1 | `backend/contracts/model.js` — `collections`, `roles`, `universeStates`, `SESSION_TTL_MS`, `MAX_JSON_BYTES`, `limits`, `isDomainId`, `normalizeRoomCode`, `isRevision`, `permissionsForRole`, `isSessionCurrent`, `projectUniverse`, `projectGalaxy`, `projectSystem`, `projectSystemSnapshot`, `systemUpdatedEvent`. `backend/contracts/errors.js` — `errors`, `ApiError`. `backend/contracts/contracts.test.js` and `contracts.md`. |
| B1.3.2 | `backend/graph/validate.js` — `validateGraphSnapshot(graph, parent)`, `validateGraphSave(body, parent)`. `backend/graph/validate.test.js`. |
| B1.4.1 | `backend/db/indexes.js` — `initializeIndexes(database)` and explicit CLI entry. `backend/testing/fixtures.js` — `readIntegrationConfig`, `createFixtureRecords`, `withTestFixtures`. Tests in `backend/db/indexes.test.js`, `backend/testing/fixture-safety.test.js`, `backend/testing/mongodb.integration.test.js`. |
| B1.4.2 | `package.json` (backend start/index/test scripts, P0 test coverage, `mongodb@6.22.0`), `.gitignore` (environment secret files), `backend/.env.example` (variable names), composed `backend/server.js`, this completion report. |

B1's only live route is `GET /api/health`. The handler tests use in-memory Fetch `Request` objects; no listener required. A ping-success response is `200 {"data":{"status":"ready"}}`. A failed ping returns `503 DATABASE_UNAVAILABLE`. Unknown routes return 404 and unsupported methods on health return 405. Invalid startup config or a rejected driver URI produces a sanitized failure; a temporarily unreachable database leaves the listener available for readiness checks. Route handlers and responses are prepared for B2 mounting. Index initialization is an explicit operator step.

### Decisions requiring orchestration review

- Pin the official driver's 6.22.0 release in the manifest, with per-stage timeouts. Its [release notes](https://www.mongodb.com/docs/drivers/node/v6.x/reference/release-notes/) specify a fix for CVE-2026-119179 and deprecate `timeoutMS`. Bun and server compatibility are pending. The driver requires a supported MongoDB server; the older 4.0 server line is unsupported by this driver series.
- The public ID is a string mapped from MongoDB `_id`. Separate top-level document collections, explicit public projections, independent role credential versions and a seven-day scoped session TTL allow B2 and B3 implementations to share one model. Use a unique creation attempt ID to reject repeat creates while the room exists, without storing plaintext issuance secrets. The contracts document specifies uncertain response behavior that B2 must review with the issuance UX.
- The shared universe write gate uses a `writeFence` increment inside a MongoDB transaction for every protected mutation and credential-based session issuance. Revocation, logout and deletion serialize against graph/hierarchy writes. Durable `deleting` records allow retryable cleanup and are removed last. This requires transaction support. If DCISM only provides standalone MongoDB, the write coordination design requires explicit review before B2–B4 routes can be exposed. The transaction capability test source is included, but no transaction has been executed.
- Validation rejects unknown graph fields, preserves the P0 data shape, allows optional star description/tags, and applies practical field/count/byte limits. It follows the P0 undirected connection rules using ID and pair sets to avoid repeated array scans. The graph's server-derived parent IDs are mandatory. No P0 module was edited to share backend code.
- Exact database name conventions and distinct test-only credential variables provide isolation checks before connection. Actual least-privilege credentials and TLS endpoints remain operator-confirmed prerequisites. An explicit test integration switch prevents accidental database execution during ordinary unit runs. Index setup is additive, with unique room/creation/token indexes, hierarchy lookups, a unique default-system partial index and a TTL index on sessions only.

### Configuration and commands for the review packet

From the repository root, frontend `bun run dev`, `bun run start` and `bun run build` retain their previous script bodies. `bun run test` now includes both `src/app` and `src/features/canvas-prototype` tests. Frontend/client builds have no backend entry point. Backend configuration is server-only; see `backend/.env.example` and [contracts](contracts.md#1-runtime-and-configuration). Supply each environment's own credentials through the backend process environment or a private explicitly loaded file. Do not place them in a shared frontend `.env`.

The following commands describe pending checks and must only be executed after the applicable approval:

| Command | Purpose and prerequisites |
| --- | --- |
| `bun install` | First generate the updated lockfile and install the added pinned dependency after dependency setup approval. `bun.lock` deliberately has not been regenerated. Future frozen installs require the reviewed updated lockfile. |
| `bun run test:backend` | Run targeted B1 unit suites without including the MongoDB integration file. The separate integration command requires its explicit database switch. Add later phase test paths as they are implemented. |
| `bun run test` | Run P0 shell and existing prototype graph/flow-node regressions. |
| `bun run build` | Pending P0 build acceptance. |
| `bun run backend:start` | Start the API with explicitly approved environment and DB target. Check `/api/health` against that listener. |
| `bun run backend:indexes` | Add required indexes with explicitly approved target credentials/privileges. |
| `bun run test:backend:integration` | Call the real isolated MongoDB tests only with separate DB execution approval, `ZENITH_ENV=test`, `ZENITH_RUN_DB_TESTS=1`, valid `ZENITH_TEST_MONGODB_URI` and `ZENITH_TEST_MONGODB_DB`, and normal DB variables unset. |

The start/index scripts use `--no-env-file` for process-environment configuration. `bun --no-env-file --env-file=<private-backend-file> backend/server.js` is also an option for explicit configuration once supported CLI behavior is verified on the selected runtime. The manifest uses a single repository dependency lock to preserve the existing Bun workflow; the API process is independent of frontend HMR/build.

### Test sources and review status

| Test source | Cases written | Execution |
| --- | --- | --- |
| `backend/config.test.js` | Required fields, port, origin/scheme, database-name boundaries, URI/default mismatch, no fallback to deployment variables, credential redaction. | Pending |
| `backend/http.test.js` | Ready/unavailable transitions, JSON envelope, unknown route/method, no-store responses, hidden unexpected errors, malformed/content-type and byte-limit handling. | Pending |
| `backend/db/client.test.js` | Fake driver checks one client, explicit DB selection, in-flight shared pings, readiness recovery, idempotent close and sanitized invalid config. | Pending |
| `backend/contracts/contracts.test.js` | IDs, room-code normalization, revision/role checks, expiry/revocation/lifecycle scope, projection fields and event shape. | Pending |
| `backend/graph/validate.test.js` | P0-shaped and empty graphs, canonical metadata, hierarchy, duplicate IDs/pairs, endpoint/self-link rules, star removal, count/field/byte bounds and ownership/transient-field rejection. | Pending |
| `backend/db/indexes.test.js` | Fake additive bootstrap, stable specifications, unique indexes and session-only TTL. | Pending |
| `backend/testing/fixture-safety.test.js` | Required distinct test configuration, no fallback, unique namespace and hierarchy/session scope. | Pending |
| `backend/testing/mongodb.integration.test.js` | Real ping, idempotent index creation, room uniqueness, index metadata, fixture isolation and cleanup, transaction capability. | Pending; isolated target and separate approval required |

### Handoff boundaries and outstanding checks

- **B2:** Consume the documented contracts, HTTP helpers, projections, session fields and universe gate requirements. Implement real key/password hashing, credential issuance, cookie/CSRF, throttling, authorization, session and create/join/read/logout routes. Review the create-attempt lost-response handling before exposing the flow. Establish indexes before serving product routes.
- **B3:** Implement the documented transaction-based recovery, viewer rotation, invalidation and durable deletion transition/worker. B4 owns actual hierarchy/graph behavior and must use the same universe transaction gate. B6 must revalidate/disconnect sockets.
- **B4:** Persist authorized hierarchy and graph snapshots using `validateGraphSave`, the domain projections, conditional revision update and gate. Coordinate transaction/retry and in-flight deletion acceptance with B3.
- **B5/B6/B7:** Use P0-compatible projections, response/error contract and committed-revision events for frontend integration and live viewing. No frontend, proxy, WebSocket, remote or deployment changes were made in B1.
- **Pending:** Independent source review, dependency install/lockfile generation, Bun/driver version confirmation, unit and P0 tests, P0 build, isolated readiness/index/TTL/transaction checks, runtime listener behavior and DCISM database/proxy topology. TTL index creation alone is insufficient to establish actual cleanup timing. No real MongoDB credentials or hosting details were available or verified.

At the original implementation handoff, no dependencies, lockfile updates, verification or deployment had been executed. The following report supersedes that historical status. MongoDB integration, remote execution and browser/E2E still require their respective explicit authorization.

## Latest verification report — December 23, 2026 (Philippine time)

The user explicitly approved dependency installation, lockfile regeneration, local tests and the build. When verification began, the local `main` working tree had already been partially reorganized. The package manifest and its lockfile were at `Zenith/frontend/package.json` and `Zenith/frontend/bun.lock`, frontend source at `Zenith/frontend/src/`, backend at `Zenith/backend/`, and the previously reviewed `scripts/build.js` and `scripts/dev.js` remained at the repository root. These are uncommitted changes. No restructuring or product-source edits were made in this verification turn.

To test the original relative paths without taking ownership of the pending layout refactor, we assembled a temporary copy with the reviewed root layout, copied the actual sources, original entry scripts and regenerated lockfile, and installed frozen dependencies there. P0 tests were executed directly in the actual moved frontend folder as well.

| Approved check | Observed result |
| --- | --- |
| `bun install --no-env-file` in `Zenith/frontend/` | Passed on Bun 1.4.5. Installed 39 packages and regenerated `Zenith/frontend/bun.lock`. Manifest and lock both specify `mongodb@6.22.0`. Existing direct frontend dependency versions remained the same. |
| Frozen dependency install in temporary reviewed-layout copy | Passed on Bun 1.4.5, proving the resulting lockfile is installable in the original layout. |
| `bun test src/app src/features/canvas-prototype` in `Zenith/frontend/` | **19 passed, 0 failed, 179 assertions** with Bun 1.4.5. `bun run test` also succeeded in the normal Windows execution context, using the installed Bun 1.4.3 package shim (same test counts). |
| Targeted backend unit tests in temporary reviewed-layout copy | **30 passed, 0 failed, 158 assertions** across seven files with Bun 1.4.5. Includes fake-driver boundary, graph, config, HTTP, model, index and fixture-safety tests. MongoDB integration file was intentionally excluded. |
| `bun scripts/build.js` in temporary reviewed-layout copy | **Passed** with Bun 1.4.5 in the normal Windows execution context. Output contained `dist/index.html`, `dist/chunk-07qxdtms.css` and `dist/chunk-k9q41kv8.js`. The restricted-shell first attempt received EPERM reading the Tailwind plugin. The normal-context retry succeeded. |

The temporary build proves the original source and package dependencies can build together. It does not establish that the partially moved checkout's root scripts run, because `index.html` and `package.json` are no longer at their original locations. Resolve these script and dependency resolution paths in the separate root-layout workstream, then review and verify its final package layout and lockfile independently. No generated bundle was copied into a public DCISM directory or committed to Git.

### DCISM database and deployment follow-up

- Department MongoDB guide and admin panel screenshots supplied by the user document the server-side connection format, SSH host/port, MongoDB option in the database panel, same-name database/user convention and automatic account prefix. See [MongoDB setup runbook](../../DCISM-MONGODB-SETUP.md) and [staging reset runbook](../../DCISM-STAGING-RESET.md).
- The exact staging name chosen uses the automatic account prefix plus `zenith_staging`, which satisfies the B1 deployment database-name guard. A DCISM test database will use the prefix plus `zenith_test_b1`. The existing `isTestDatabaseName()` currently rejects that prefixed test name. Correct that in the separate layout/configuration workstream with guard regression cases, while preserving independent test credentials, explicit test mode and strict separation from staging/production names.
- No MongoDB environment variables were present in the current verification process. Credentials were not requested or accessed, and no database/SSH connection was attempted. The screenshots do not establish successful provisioning or connectivity. The user should create a separate empty test DB and confirm the server topology, version, index privileges and transaction support with the department. A standalone deployment blocks the planned cross-collection transactional write path.
- Leave real MongoDB readiness, index/TTL and transaction integration, remote backend startup, HTTP/WS proxy checks and browser acceptance pending their respective explicit approvals. No commits, pushes or deployment were performed.
