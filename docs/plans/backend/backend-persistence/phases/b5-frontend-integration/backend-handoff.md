# Backend handoff for the frontend agent

**Start with the local walkthrough fixes and contract alignment.** The B2–B4 HTTP handlers are implemented in the current local `main` checkout. The frontend still uses the mock for all product operations. Keep that boundary during the walkthrough fixes and use the existing handlers as the reference for B5.

This is a handoff for planning and review. The product owner still decides when to apply changes and run verification.

## What is available

| Area | Evidence and current status |
| --- | --- |
| B1 foundation | The original storage and index checks passed locally and on the isolated MongoDB target. Those checks predate the new HTTP routes. [B1 report](../b1-backend-foundation/handoff.md) |
| B2 access | Creation, join, current session, authorized universe read and logout are wired. The B2 checkpoint passed 104 local backend tests. [B2 handoff](../b2-universe-access/handoff.md) |
| B3 lifecycle | Recovery, viewer rotation and revocation, and owner deletion are wired. The B3 checkpoint passed 112 local tests. [B3 handoff](../b3-access-lifecycle/handoff.md) |
| B4 persistence | Galaxy and system creation, snapshot reads and revision-aware graph saves are wired. The latest full backend run passed **124 tests, 1,221 assertions across 23 files** on Bun 1.4.5. These are cumulative counts. [B4 handoff](../b4-graph-persistence/handoff.md) |
| Frontend | `createZenithApi` currently routes access, hierarchy and graph operations to `createMockBackend`. Health can use the live proxy. [Frontend adapter](../../../../../../Zenith/frontend/src/api/index.js) |

The backend additions are uncommitted in this checkout. Use the working tree as the integration reference. A separate clone or a checkout of the last commit may lack these modules. The [mounted HTTP tests](../../../../../../Zenith/backend/api.test.js) exercise real `Request` and `Response` objects with a memory-backed collection and simulated cookies. They cover separate owner and viewer sessions, stale writes, revocation and deletion during a save.

The [isolated MongoDB run](../b4-graph-persistence/handoff.md#isolated-mongodb-results) passed **6 tests with 100 assertions** on December 28, 2026. The in-process HTTP handler used real MongoDB storage for creation, recovery, key exchange, competing saves, reopening, revocation and deletion. Cleanup resumed after a simulated interruption and left zero records. The last documented staging checks covered health. Independent review, real browser cookies, proxy behavior and staging acceptance are still open. A successful health ping confirms database connectivity at that moment. Product requests also check the required indexes and can return 503. [API entry point](../../../../../../Zenith/backend/api.js) · [Index checks](../../../../../../Zenith/backend/db/indexes.js)

## Group 1 — Walkthrough fixes

| Finding | Expected behavior |
| --- | --- |
| Duplicate autosave | Use a single autosave effect. The current `App.jsx` has two effects keyed by `saveRequest` and `persistSystemGraph`, near lines 427 and 868. One completed owner edit should trigger one save. Even an identical accepted graph advances its revision. [App.jsx](../../../../../../Zenith/frontend/src/app/App.jsx) |
| Failed overwrite and lost response | Only an acknowledged save may mark an owner draft saved. Preserve the draft if overwrite fails. A failed snapshot refresh must leave the conflict open and offer retry. The current fallback can treat the local graph as the server graph or report successful reconciliation after a failed read. Keep any simulated acknowledgement inside sandbox mode. |
| Lab state | Keep observed save outcomes separate from `labConfig.backendState`. An actual conflict, capacity error or uncertain response must leave future requests free to succeed. Lab controls can still inject those cases deliberately. |
| Label and tag edits | A label-only patch should keep existing tags. An explicit `tags: []` clears them. Full save payloads require a tags array on every connection. Apply the same validation in the quick card and inspector. Each tag is trimmed, nonempty, unique with case preserved, and at most 40 UTF-16 code units. Maximum 12 tags. [Graph validator](../../../../../../Zenith/backend/graph/validate.js) |
| Canvas, navigation and mobile | Use the 120-code-unit name limit for inline rename. Trace drag and quick-card commits separately and ensure each action schedules one save. Enforce `canEdit` in reducer mutations. Returning to `#` should clear private workspace state and pending saves. Check where the mobile overlays mount before changing the preview frame. A portal outside the shell needs a target inside the frame. |
| Frontend runner | The current frontend filter omits `src/api`. Include its tests and any new frontend suites. The root scripts invoke `node` and the workspace runner uses `process.execPath` for child processes. Diagnose the executable path separately from the missing test filter. Preserve the explicit backend unit list and separate integration command. [Root scripts](../../../../../../package.json) · [Workspace runner](../../../../../../scripts/workspace.js) |

For the runner, the direct Bun workspace invocation succeeded for the backend. After frontend verification approval, compare the direct frontend invocation with the package script. The cause of the frontend command failure remains unconfirmed.

```powershell
bun --no-env-file scripts/workspace.js test:frontend
bun run test:frontend
bun --no-env-file scripts/workspace.js build
```

## Group 2 — Align the mock with the implemented contracts

- **Room codes.** The server trims surrounding whitespace, uppercases and accepts exactly 12 hexadecimal characters. Use a UI-only mask helper for partial input and formatted groups. When someone pastes a backup, extract the value from the `Room code:` line first. `Room code: 4F9A-2C11-B807` should submit as `4F9A2C11B807`. Avoid collecting hex characters from the label, other lines or secrets. Update the existing test that accepts `4f9a! 2c11-b807` to distinguish UI parsing from strict validation. [Server normalization](../../../../../../Zenith/backend/contracts/model.js) · [Current frontend tests](../../../../../../Zenith/frontend/src/api/api.test.js)
- **Credentials.** Owner keys, viewer keys and generated recovery codes are independent 32-byte values encoded as 43 unpadded base64url characters. The mock generator already uses this shape. Update its static samples, placeholders and dependent tests. Keep the values explicitly marked as demo data. Passwords preserve case and spaces and require 12–128 well-formed UTF-16 code units. Creation uses a UUIDv4 `creationAttemptId`, normalized to lowercase. [Credential helpers](../../../../../../Zenith/backend/access/credentials.js) · [Request validation](../../../../../../Zenith/backend/access/request-security.js)
- **Capacity.** Use 409 `UNIVERSE_LIMIT` with `details.field` and `details.limit`. Change `universe.contentBytes` to `hierarchy` and `sessions.viewers` to `viewerSessions`. The other fields are `metadata`, `galaxies`, `systems` and `sessions`. Check candidate metadata as well as content before committing a mock change. The frontend already estimates `sizes.metaBytes`. The server measures BSON and has the final say. [Storage boundary](../../../../../../Zenith/backend/db/universes.js) · [Frontend estimates](../../../../../../Zenith/frontend/src/api/limits.js)
- **Exact limits.** The hierarchy budget is 12,451,840 bytes and metadata gets 131,072 bytes. The universe allows 16 galaxies, 64 systems and 64 current sessions, including at most 63 viewers. Each graph allows 500 stars and 2,000 connections. The JSON save limit is 1,048,576 bytes. A 413 `PAYLOAD_TOO_LARGE` can arrive without `details`. Keep a separate path for 400 `INVALID_GRAPH` and 409 `REVISION_CONFLICT`.

## Group 3 — Keep the mock lightweight and use the live routes in B5

The backend already implements session scoping, version checks and fenced writes. The mock can stay lightweight. Preserve the P0 fixtures and tests. Keep the existing font bundle outside this pass. The [B5 slice plan](slices.md) assigns the following work.

| Slice | Live adapter contract |
| --- | --- |
| B5.1.1 | `POST /api/universes` with `{ creationAttemptId, name, recovery }` returns 201, an owner cookie and one-time credentials. A new universe starts empty. Preserve the attempt ID after an uncertain response and avoid blind retries. |
| B5.1.2 | `POST /api/sessions` with `{ roomCode, role, key }` exchanges a key. `GET /api/sessions/current` restores the current session. `DELETE /api/sessions/current` clears it. Use the returned permissions. The opaque `zenith_session` cookie is HttpOnly, `SameSite=Strict`, scoped to `/api` and valid for seven days from issuance. |
| B5.2.1 | `POST /api/universes/recovery` accepts `{ roomCode, recovery, newRecovery }`. It replaces owner access and preserves viewer access. `POST /api/universes/:id/keys/rotate` accepts `{ role: "viewer", action: "rotate" }` or `"revoke"` as the action. Only rotation returns a new viewer key. Both actions invalidate earlier viewer sessions. |
| B5.3.1 | `GET /api/universes/:id` returns the access projection, galaxies and systems. Load the chosen graph with `GET /api/systems/:id` and ignore stale navigation responses. `POST /api/universes/:id/galaxies` creates a galaxy and its General system. `POST /api/galaxies/:id/systems` creates an additional system. Both take `{ name }`. |
| B5.4.1 and B5.5.1 | `PUT /api/systems/:id/graph` accepts only `{ expectedRevision, stars, connections }`. Use `systemId` in the URL. Serialize saves per system and preserve edits made while a response is pending. Reconcile uncertain writes and conflicts against a fresh snapshot. A confirmed deletion must survive overwrite. |
| B5.2.2 | `DELETE /api/universes/:id` returns 202 with `{ state: "deleting" }`. Cancel queued saves, clear the workspace and ignore late responses once accepted. |

**Sharing drawer.** A clear “Mock preview” label is appropriate for fixture keys. The live API has no grant-summary or raw-hierarchy route. Keep `getGrantsSummary` and `getRawHierarchy` confined to the mock. Live reads expose no keys, verifiers, grants or write fence. Show secrets only from the appropriate issuance response and clear them on dismissal. An authenticated owner replacing a recovery code before losing access remains a product decision. The current endpoint requires the existing recovery credential. [B3 decision](../b3-access-lifecycle/handoff.md#recovery-and-sharing)

**Transport.** Reuse `createJsonRequest` and `toApiClientError` from [health.js](../../../../../../Zenith/frontend/src/api/health.js). Unwrap `data` on success. All mutations require the exact configured browser origin and `X-Zenith-Request: 1`, including bodyless DELETE. Keep cookies browser-managed. A 401 on a protected read means the session is invalid. A 401 on join or recovery means the exchange failed. Handle 403 for forbidden operations and 404 for unrelated resources. Respect 429 `Retry-After`. A shared proxy can put several users under the same quota.

The [development server](../../../../../../Zenith/frontend/scripts/dev.js) uses `http://127.0.0.1:3000` and proxies to port 4300. The [example configuration](../../../../../../Zenith/backend/.env.example) lists the exact frontend origin. Confirm actual staging configuration during B7. The backend exposes an acknowledged-save hook for B6. WebSocket upgrades at `/api/live` still need implementation and hosting verification.

## Review boundary

Suggested order for the next frontend pass is Group 1, Group 2 and the mock preview label. Pause for human review after edits. General verification requires **“Human review approved; run verification.”** The browser walkthrough, real database integration, remote checks and deployment each require separate approval. For an invited-user test, complete the B5 flow and approved staging readiness checks first. [Roadmap checkpoint](../../../../../prd/roadmap/roadmap.md#end-user-testing-checkpoints)
