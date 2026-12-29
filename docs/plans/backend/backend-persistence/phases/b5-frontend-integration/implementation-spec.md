# B5 Implementation Specification — Live Frontend-to-Backend Wiring

> **Plan status** — B5.7 implementation is under human review. The acceptance criteria below govern verification after approval.

**Created:** 2026-12-29
**Persona:** Kairou (Architect)
**Constitution:** Compliant with `.agent/personas/CONSTITUTION.md`
**Phase Docs:** [slices.md](slices.md) | [frontend-integration-plan.md](../../../../frontend/frontend-integration-plan.md) | [contracts.md](../b1-backend-foundation/contracts.md) | [domain-glossary.md](../../../../references/domain-glossary.md)

---

## 1. Mission & Baseline

Replace Zenith's temporary in-memory contract mock (`mock-store.js`) inside the live application with real same-origin HTTP calls to the completed B2–B4 backend endpoints, while keeping **Sandbox** mode fully local and independent.

**Verified Baseline (prior to B5):**
- `bun run test && bun run build` passed (exit code 0): 74 frontend tests (14 files, 587 assertions), 145 backend tests (24 files, 1,430 assertions), clean `Zenith/frontend/dist/`.
- Backend (`Zenith/backend/`): 1 standalone MongoDB 8.0.38 document per universe (`schemaVersion: 2`), `METADATA_ONLY_PROJECTION` on `GET /api/sessions/current`, `HIERARCHY_METADATA_PROJECTION` on `GET /api/universes/:id` returning `revision`, `starCount`, and `connectionCount` without `stars`/`connections` arrays (plus one legacy fallback if a `revision > 0` system lacks stored counts), atomic single-document `updateOne` graph saves, optional `star.color` enum (`"iris" | "sky" | "rose" | "sage" | "gold"`), and sanitized JSON error logging.
- Local dev proxy: `Zenith/frontend/scripts/api-proxy.js` forwards `/api/*` to `http://127.0.0.1:4300` (SSH tunnel to DCISM staging), strips forwarding headers, preserves `Origin` and `Cookie`, and returns `502 API_UNAVAILABLE` if the upstream tunnel/server is unreachable.

---

## 2. Locked Decisions (from `/interview`)

| Decision | Choice | Why |
| --- | --- | --- |
| **B5.5.1 remote-deleted star handling** ("Orion was deleted on another device") | **Split into follow-up B5.5b** | Keeps B5 focused on live wiring, lazy loading, and existing `serverFetchFailed` conflict safety so end-to-end persistence ships faster with a smaller review diff. |
| **`createZenithApi` vs `mock-store.js` separation** | **Live-only `createZenithApi()` + `seed-data.js` + test-only `mock-store.js`** | Removes ~1,400 lines of fake-backend code from production bundles, decouples Sandbox starter data from mock server logic, and makes silent fallback to mock impossible. |
| **Lazy `GET /api/systems/:id` loading** | **On-demand fetch + keep loaded systems in memory** | Eliminates the 64× parallel fetch burst on universe open using server-provided `starCount`/`connectionCount`/`revision`, while preserving instant back-switching and per-system unsaved drafts. |
| **Entry screen sample keys & boot error** | **Hide sample-key buttons in live mode + honest boot error with Retry** | Prevents testers from clicking mock keys that always `401` on MongoDB, and ensures `503`/`502`/network boot errors never masquerade as "signed out" or fall back into Sandbox. |
| **`LabDrawer` during a live session** | **Disable role & simulated-state toggles + explicitly show Live API mode** | Prevents fake error overlays or role flips from masking real server state; Sandbox keeps the full simulator, while live keeps `/api/health`, mobile preview, sprite slots, and capacity meters (noting unloaded systems). |
| **Delete warning & `CreateEntityDialog`** | **Inline unsaved-edits warning + keep dialog open on async error** | Keeps typing the exact universe name as the single delete gate while warning when dirty drafts exist; galaxy/system creation waits for `201` and displays errors inline instead of closing blindly. |
| **Target test environment & backend scope** | **Locally hosted frontend over SSH tunnel to DCISM staging; B5 stays frontend-only** | Matches the existing `api-proxy.js` workflow (`127.0.0.1:4300`). Backend files and `mongodb.integration.test.js` remain untouched during B5. |
| **Blueprint destination** | `docs/plans/backend/backend-persistence/phases/b5-frontend-integration/implementation-spec.md` | Keeps phase documentation co-located with `slices.md`. |

---

## 3. Product Requirements

### Target Users & First Test Setup
- **Home (architect & tester)** verifying persistent creation, editing, reloading, recovery, viewer access, and deletion using a locally hosted frontend connected over an SSH tunnel to the DCISM staging backend.
- **Invited tester / viewer** exploring saved galaxies and systems read-only without edit controls or access-management buttons.

### Core User Stories & Acceptance Criteria

1. **Create a universe and save keys (B5.1.1)**
   - [ ] `POST /api/universes` sends `{ creationAttemptId, name, recovery, viewerAccess }` with `X-Zenith-Request: 1` and `credentials: "same-origin"`. Public creation returns a null viewer key.
   - [ ] Both `"code"` and `"password"` modes display one-time custody instructions; password mode never echoes the password.
   - [ ] Dismissing custody clears issued values from React state before opening the workspace.
   - [ ] An uncertain result keeps the attempt ID across dialog close and reopen. **Check current session** reads the session without creating a second universe.

2. **Join, resume, boot, and leave (B5.1.2)**
   - [ ] Entry screen hides mock sample-key buttons in live mode.
   - [ ] `GET /api/sessions/current` runs on boot: `200` restores session and honors `#/u/...` deep links; `401` means signed out (no error banner); `503`/`502`/network failure stays on Entry with an honest error notice, **Retry**, and **Explore Sandbox** still accessible.
   - [ ] `POST /api/sessions` joins as owner or viewer with server-returned permissions. Invalid credentials show a neutral error.
   - [ ] Scrub viewer invites immediately on boot or hash change. Keep drafts and saves in the open workspace. **Keep working** cancels the switch. Explicitly discard any remaining drafts before switching.
   - [ ] Check the current session before a viewer exchange. Name the owner's universe and require confirmation before replacing its session. A failed join retains the invite. If the exchange succeeds and the hierarchy read fails, offer **Resume** for the new session.
   - [ ] `DELETE /api/sessions/current` sends no body with `X-Zenith-Request: 1`, wipes local private state synchronously, and returns to Entry.
   - [ ] Non-destructive Back to Entry keeps a **Resume** button that re-validates `GET /api/sessions/current`.
   - [ ] **Explore Sandbox** stays purely local in React memory with zero backend mutations.

3. **Recover access & manage viewer sharing (B5.2.1)**
   - [ ] `POST /api/universes/recovery` sends `{ roomCode, recovery, newRecovery }` and opens custody once for replacement keys. An uncertain response offers **Check current session** before another recovery.
   - [ ] `POST /api/universes/:id/keys/rotate` sends `{ role: "viewer", action: "rotate" | "revoke" | "public" }`, displays a newly rotated key once, and clears secrets on close. Switching to public requires confirmation of the wider access and the end of existing viewer sessions.
   - [ ] An uncertain sharing change hides stale keys and reads the same owner's current session. Failed reads leave **Access unconfirmed** and block further changes until **Check viewer access** succeeds. Preserve graphs and drafts.
   - [ ] `SharingDrawer` in live mode (`owner` or `viewer`) never renders fake mock grants, plaintext stored keys, or a misleading `0 / 64` live session meter. It explains clearly that the live API never returns stored keys, verifiers, or a session list after one-time issuance/rotation.
   - [ ] `handleRotateViewerKey` guards state updates with `sessionGenRef` after `await`.

4. **Confirm and complete universe deletion (B5.2.2)**
   - [ ] `DELETE /api/universes/:id` sends no body with `X-Zenith-Request: 1`.
   - [ ] Delete section warns explicitly when any system has unsaved local edits (`hasUnsavedChanges`). Typing the exact universe name remains the single confirmation gate.
   - [ ] On `202`, cancel queued saves, bump `sessionGenRef`, wipe local private state, and return to Entry so late save responses cannot reopen the workspace.
   - [ ] Failed delete leaves the workspace open, shows the error inline, and guards post-`await` updates with `sessionGenRef`.

5. **Browse & create hierarchy lazily (B5.3.1)**
   - [ ] `GET /api/universes/:id` returns hierarchy metadata (`revision`, `starCount`, `connectionCount`) with zero eager `GET /api/systems/:id` calls.
   - [ ] Cosmos cards, Wayfinder rail, and Inspector rail show server-reported `starCount`/`connectionCount`/`revision` for unloaded systems and switch to live `graphs[id]` counts once loaded or edited.
   - [ ] `CreateEntityDialog` awaits async `onSubmit`, disables controls while pending, closes only on success, and shows server errors (`409 UNIVERSE_LIMIT`, `503`, `403`, etc.) inline without losing the current selection.
   - [ ] Newly created galaxies (with default `General` system) and new systems from live `201` responses are immediately marked `loaded` at `rev 0` with empty graphs.

6. **Lazy snapshot load, editing, autosave & conflict safety (B5.4.1 / B5.5.1 core)**
   - [ ] Opening a system (click, deep link, `hashchange`, Command Palette, or Reconcile) triggers `GET /api/systems/:id` only if not already `loaded` (or explicitly refreshed/reconciled).
   - [ ] Per-system request sequence numbers + `sessionGenRef` ensure stale delayed responses never overwrite a newer selection, edit, or saved graph.
   - [ ] While a system's `loadState` is `"loading"` or `"error"`, editing/adding stars/autosaving is blocked for that system; `"error"` displays an honest error overlay with **Retry** and **Back to galaxy** (never an empty `rev 0` graph).
   - [ ] `PUT /api/systems/:id/graph` sends canonical `{ expectedRevision, stars, connections }` (via `buildSavePayload`), guards mid-save edits with `editVersions`, marks `uncertain: true` on drop, abort, 5xx or an invalid receipt, and preserves `ConflictDialog`'s `serverFetchFailed` protection.
   - [ ] `runtimeNotice` banners (`conflict`, `limit`, `lost`) are stored per `systemId` so switching systems shows only the active system's notice (plus session-wide `401`).
   - [ ] `LabDrawer` shows **Live API mode** during real sessions, disables role and simulated-state toggles, keeps `/api/health`, mobile preview and sprite slots, and notes when capacity meters reflect only loaded systems. Sandbox role previews change local permissions only.

---

## 4. Technical Specification

### Architecture & Module Split (Why This Shape)

Separating **transport (`http-client.js`)**, **Sandbox starter data (`seed-data.js`)**, and **test fake backend (`mock-store.js`)** gives three clean benefits:
1. **Zero fake-backend code in production bundles** — `api/index.js`, `App.jsx`, and `session-state.js` never statically import `mock-store.js`.
2. **Impossible silent fallback** — `createZenithApi()` only speaks HTTP. If staging is down, users see an honest error instead of quietly editing fake data.
3. **Clear learning mental model** — One small file owns HTTP request/error rules (`http-client.js`), one tiny file owns Sandbox starter data (`seed-data.js`), and `App.jsx` coordinates session lifecycle and lazy loading.

```mermaid
flowchart LR
    UI["Entry / Workspace / Drawers"] --> App["App.jsx (sessionGenRef, lazy load, autosave queue)"]
    App -->|Live universe actions| Api["api/index.js -> createZenithApi()"]
    Api --> Http["api/http-client.js (same-origin JSON + X-Zenith-Request)"]
    Http --> Proxy["scripts/api-proxy.js (/api/* -> 127.0.0.1:4300)"]
    Proxy --> SSH["SSH tunnel -> DCISM staging API -> MongoDB"]
    App -->|Explore Sandbox| Seed["api/seed-data.js (local React state only)"]
    Tests["Unit tests"] --> Mock["api/mock-store.js (test-only contract mock)"]
```

### Live API Contract Map (`Zenith/frontend/src/api/http-client.js`)

All paths encode dynamic IDs with `encodeURIComponent(id)`. All requests use `credentials: "same-origin"`, `Accept: "application/json"`. All mutations send `X-Zenith-Request: 1` (including bodyless `DELETE`s). JSON bodies set `Content-Type: application/json`; bodyless requests send `body: undefined` (never `null` or `""`) and omit `Content-Type`.

| Method & Path | Adapter Call | Body | Success `data` | Special Error Handling |
| --- | --- | --- | --- | --- |
| `POST /api/universes` | `api.access.createUniverse(input)` | `{ creationAttemptId, name, recovery, viewerAccess? }` | `{ universe, role, permissions, credentials }` (201) | Preserve attempt ID on uncertainty |
| `POST /api/sessions` | `api.access.joinSession(input)` | `{ roomCode, role, key }` | `{ universe, role, permissions }` (200) | Map `401`/`429` + `Retry-After`. Check session on uncertainty |
| `GET /api/sessions/current` | `api.access.getCurrentSession()` | none | `{ universe, role, permissions }` (200) | `401` -> returns `null`; `503`/`502`/network throws |
| `DELETE /api/sessions/current` | `api.access.logoutSession()` | none (`X-Zenith-Request: 1`) | `{ loggedOut: true }` (200) | Standard `ApiClientError` |
| `GET /api/universes/:id` | `api.access.getUniverse(id)` | none | `{ universe, role, permissions, galaxies, systems }` (200) | Systems contain `revision`, `starCount`, `connectionCount` (no arrays) |
| `POST /api/universes/recovery` | `api.access.recoverAccess(input)` | `{ roomCode, recovery, newRecovery }` | `{ universe, role, permissions, credentials }` (200) | Check session on uncertainty |
| `POST /api/universes/:id/keys/rotate` | `api.access.rotateViewerKey({ universeId, action })` | `{ role: "viewer", action }` | `{ role: "viewer", action, viewerAccess, viewerKey? }` (200) | Refresh viewer access on uncertainty |
| `DELETE /api/universes/:id` | `api.access.deleteUniverse(id)` | none (`X-Zenith-Request: 1`) | `{ state: "deleting" }` (202) | Standard `ApiClientError` |
| `POST /api/universes/:id/galaxies` | `api.hierarchy.createGalaxy({ universeId, name })` | `{ name }` | `{ galaxy, system }` (201) | Standard `ApiClientError` |
| `POST /api/galaxies/:id/systems` | `api.hierarchy.createSystem({ galaxyId, name })` | `{ name }` | `{ system }` (201) | Standard `ApiClientError` |
| `GET /api/systems/:id` | `api.graph.getSystemSnapshot(systemId)` | none | `{ system, revision, graph }` (200) | Standard `ApiClientError` (never coerced to empty `rev 0`) |
| `PUT /api/systems/:id/graph` | `api.graph.saveSystemGraph(input)` | `{ expectedRevision, stars, connections }` | `{ system, revision, graph }` (200) | Reconcile the snapshot on uncertainty |

`createZenithApi` removes `getGrantsSummary` and `getRawHierarchy` from the live adapter (no backend endpoint exists).

### Error & `Retry-After` Rules (`api/health.js` + `api/http-client.js`)
- Fix `toApiClientError` in `health.js` so `Retry-After` requires `retryHeader.trim() !== ""` and a finite value `>= 0` (prevents `Number("") === 0`).
- Only `createJsonRequest` adds `X-Zenith-Request: 1` when `method !== "GET" && method !== "HEAD"` (or keep mutations explicit via a helper flag).
- For `createUniverse`, `joinSession`, `recoverAccess`, `rotateViewerKey` and `saveSystemGraph`:
  - Network throw / `AbortError` -> `ApiClientError({ status: 0, code: "NETWORK_LOST", uncertain: true })`.
  - HTTP 5xx -> `ApiClientError` with `uncertain: true`. A 503 may follow a committed database write.
  - HTTP 4xx JSON `{ error: { code, message, details } }` -> `ApiClientError` via `toApiClientError`.
  - Malformed / missing `{ data }` on a `2xx` write -> treat as `uncertain: true` on non-idempotent writes (or `INTERNAL_ERROR` on reads), never returning `undefined` silently.

### Lazy System State Shape (`app/session-state.js`)
Add three small flat maps to workspace state alongside `graphs` and `revisions`:
- `systemMeta`: `{ [systemId]: { starCount: number, connectionCount: number } }` — populated from `GET /api/universes/:id` (and updated whenever a snapshot loads, saves, or is edited locally).
- `systemLoadState`: `{ [systemId]: "idle" | "loading" | "loaded" | "error" }` — initialized to `"loaded"` for Sandbox/seed and live-created `rev 0` systems; `"idle"` for live systems returned by `GET /api/universes/:id`.
- `systemLoadErrors`: `{ [systemId]: { status?: number, code?: string, message: string } | null }`.

Additive reducer actions:
- `set-system-loading` (`systemId`)
- `set-system-load-error` (`systemId`, `error`)
- `hydrate-system-snapshot` (`systemId`, `revision`, `graph`) — sets `graphs[systemId]`, `revisions[systemId]`, `starColors`, `systemMeta[systemId]`, `systemLoadState[systemId] = "loaded"`, clears `systemLoadErrors[systemId]`, and leaves `dirtySystems[systemId]` untouched/false unless caller already owns unsaved edits (guarded before dispatch in `App.jsx` so background/stale loads never overwrite dirty drafts!).

Helper selectors (shared by `App.jsx`, `WayfinderRail.jsx`, `InspectorRail.jsx`):
- `getSystemCounts(state, systemId)` — returns `{ starCount, connectionCount, isLoaded }` preferring `state.graphs[systemId]` when `systemLoadState[systemId] === "loaded"`, else falling back to `state.systemMeta[systemId] ?? { starCount: 0, connectionCount: 0 }`.

### Security & Hygiene Checks
- Only a viewer invitation may contain a viewer key in its URL fragment. Exclude live secrets from query strings, browser storage, logs and client bundles.
- `credentials: "same-origin"` only; no cross-origin calls.
- All dynamic route IDs encoded with `encodeURIComponent`.
- `sessionGenRef` checked after every `await` in `App.jsx` (`loadAuthorizedUniverse`, boot, `handleResumeSession`, `handleJoin`, `handleAcknowledgeCustody`, `handleCreateEntity`, `persistSystemGraph`, `handleReloadServerSnapshot`, `handleOverwriteServer`, `handleReconcileLost`, `handleRotateViewerKey`, `handleDeleteUniverse`, and lazy `ensureSystemLoaded`).
- `runtimeNotice` stored as `{ session: notice | null, bySystem: { [systemId]: notice } }` so notices from System A never bleed onto System B.

---

## 5. Parallel Execution Tracks & Exclusive File Locks

Implemented with **Gemini Helium (High)** Fixer + independent Checker pairs. No two tracks edit the same file. Run **Tracks A, B, and C in parallel** first, then **Track D** (integrator) once A–C pass Checker review.

| Track | Role & Scope | Exclusive Write Locks |
| --- | --- | --- |
| **Track A** | Extract `seed-data.js`, create `http-client.js`, harden `toApiClientError` + mutation header in `health.js`, make `api/index.js` live-only, keep `mock-store.js` test-only (importing `createSeedUniverseRecord` from `./seed-data.js`), update API & recovery tests to import mock/seed directly, add `http-client.test.js`. | `Zenith/frontend/src/api/seed-data.js` (new), `Zenith/frontend/src/api/http-client.js` (new), `Zenith/frontend/src/api/http-client.test.js` (new), `Zenith/frontend/src/api/health.js`, `Zenith/frontend/src/api/index.js`, `Zenith/frontend/src/api/mock-store.js`, `Zenith/frontend/src/api/api.test.js`, `Zenith/frontend/src/features/access/RecoverAccessDialog.test.js` |
| **Track B** | Add `systemMeta`, `systemLoadState`, `systemLoadErrors`, additive actions, and `getSystemCounts` helper in `session-state.js` (importing `createSeedUniverseRecord` from `../api/seed-data.js`); display accurate unloaded counts & subtle unloaded indicators in `WayfinderRail.jsx` and `InspectorRail.jsx`; update `session-state.test.js`. | `Zenith/frontend/src/app/session-state.js`, `Zenith/frontend/src/app/session-state.test.js`, `Zenith/frontend/src/features/workspace/WayfinderRail.jsx`, `Zenith/frontend/src/features/workspace/InspectorRail.jsx` |
| **Track C** | Live `SharingDrawer.jsx` honesty (no fake grants / no `0 / 64` live meter + inline unsaved-edits warning on Delete Universe), `EntryScreen.jsx` boot error notice with Retry (keeping Sandbox button visible), `CreateEntityDialog.jsx` async submit & inline error retention, `LabDrawer.jsx` explicit Live API mode indicator + disabled role/simulated-state toggles + loaded-systems meter note, plus component tests. | `Zenith/frontend/src/features/workspace/SharingDrawer.jsx`, `Zenith/frontend/src/features/workspace/SharingDrawer.test.js`, `Zenith/frontend/src/features/access/EntryScreen.jsx`, `Zenith/frontend/src/features/workspace/CreateEntityDialog.jsx`, `Zenith/frontend/src/features/workspace/LabDrawer.jsx` |
| **Track D** | Integrator wiring in `App.jsx`: remove `buildUniversePayloadFromSnapshots` 64× burst, remove `sampleCredentials` mock keys on live Entry, add honest boot error state, add lazy `ensureSystemLoaded(systemId)` with per-system seq guard + loading/error overlays (blocking edits until `loaded`), mark live-created galaxy/system `loaded` at `rev 0`, add `sessionGenRef` guards after `await` in `handleRotateViewerKey` + lifecycle handlers, scope `runtimeNotice` by `systemId` + session `401`, pass `hasUnsavedChanges` to `SharingDrawer`, pass live-mode props to `LabDrawer`, and add targeted integration tests if needed. | `Zenith/frontend/src/app/App.jsx` (and optional new `Zenith/frontend/src/app/live-wiring.test.js`) |

*Read-only note:* `JoinCard.jsx` already hides the sample-key footer when `sampleCredentials` is `null`, so Track C doesn't need to touch `JoinCard.jsx`. `CosmosStage.jsx` already reads precomputed count maps from `App.jsx`, so it remains untouched. `Zenith/backend/*` remains untouched.

### Checkers (One Per Track, Read-Only Audit)
Each Checker independently inspects the track's diff against:
1. This spec and `contracts.md` (routes, HTTP methods, headers, `{ data }` / `{ error }` shapes, `uncertain: true` rules).
2. Zero static imports of `mock-store.js` from production app files (`api/index.js`, `App.jsx`, `session-state.js`).
3. No secret exposure, no swallowed live errors, no stale post-`await` writes missing `sessionGenRef` or sequence checks.
4. Strict exclusive file-lock compliance (Article XI).

---

## 6. Anti-Patterns to Avoid

- Falling back to `mock-store.js` or seed data when a live request fails (`503`, `502`, network drop).
- Treating `401` on `GET /api/sessions/current` as a scary crash banner, OR treating `503`/`502` on boot as "logged out".
- Turning a failed `GET /api/systems/:id` into an empty `rev 0` graph (causes silent data loss on next save).
- Sending `Content-Type` or `body: null` on bodyless `DELETE /api/sessions/current` or `DELETE /api/universes/:id`.
- Showing `mock-store.js` sample keys, fake grant cards, or a `0 / 64` live session meter in live mode.
- Closing `CreateEntityDialog` before `POST` succeeds.
- Clearing a system's `dirtySystems` flag or overwriting local edits when a delayed `GET /api/systems/:id` arrives.
- Re-using a single global `runtimeNotice` slot across different systems.

---

## 7. Constitution Compliance

- **Article I (Human-First):** Code changes stop for human review before any test, build, dev server, SSH tunnel, or browser verification runs (BALAI OS Rule #7).
- **Article II (Knowledge-First):** Every route, body field, status code, and header was verified directly against `Zenith/backend/api.js`, `request-security.js`, `http.js`, `read.js`, `read-hierarchy.js`, `api-proxy.js`, and `contracts.md`.
- **Article III (SOLID):** Transport (`http-client.js`), seed fixture (`seed-data.js`), test mock (`mock-store.js`), state reducer (`session-state.js`), and UI drawers each have one clear responsibility.
- **Article IV (DRY):** Shared `createJsonRequest`, `toApiClientError`, `buildSavePayload`, and `getSystemCounts` helpers eliminate duplicate fetch/count logic.
- **Article V (KISS):** Keeps existing `App.jsx` reducer architecture, reuses `api-proxy.js` and `ConflictDialog`'s `serverFetchFailed` safety, and defers 3-way remote-deletion merge UI to `B5.5b`.
- **Article VI (Test-First / Coverage):** Track A includes unit tests for `http-client.js` (every route, bodyless `DELETE`, `X-Zenith-Request`, `Retry-After`, `401 -> null` on boot, `uncertain: true` on drop/abort/`502`); Tracks B & C update unit tests for metadata/load-state reducers, live `SharingDrawer`, and async create errors; Track D adds wiring tests if appropriate. No tests are executed until explicitly approved.
- **Article IX (Security by Default):** Same-origin cookies only, `X-Zenith-Request: 1` on mutations, `encodeURIComponent` on IDs, zero plaintext secrets returned or cached in persistent browser storage, strict `sessionGenRef` guards on logout/delete/rotate.
- **Article X (Error Handling):** Live failures surface honestly with `Retry` or `Reconcile`; `uncertain: true` prevents blind retries on non-idempotent writes.
- **Article XI (Parallel Orchestration Safety):** Every track has mutually exclusive write locks in Section 5.

---

## 8. Definition of Done & Verification Plan (After Approval)

**Do not run any command below until the user approves after reviewing the code diff.**

1. **Automated local checks (after human review approval: `"Human review approved; run verification."`):**
   - `bun run test` (frontend + backend suites, including new `http-client.test.js` and updated mock/state/drawer tests).
   - `bun run build` (confirm clean `Zenith/frontend/dist/` and verify `mock-store` is not bundled into production output).
2. **Manual live check — locally hosted frontend over SSH tunnel to DCISM staging (separate explicit approval for dev server / browser / live staging writes):**
   - Open SSH tunnel forwarding local `127.0.0.1:4300` to the DCISM staging API.
   - Start locally hosted frontend with `/api/*` proxied via `scripts/api-proxy.js`.
   - Walk through: boot check (logged out, and simulated stopped tunnel `502`), Create Universe (code & password modes + custody dismissal), reload session persistence, create galaxy (opens `General`) + create system, lazy-load system check in Network tab (confirm zero 64× burst on universe open), add/move/edit/connect stars + autosave + reload from a second session/incognito window as viewer, rotate/revoke viewer key, recover access, and confirm Delete Universe (`202` + unsaved warning + late write blocked).
   - Confirm Sandbox remains fully independent with zero `/api/*` mutation requests when previewing either role.
   - Open an invite during a pending description edit. Exercise cancellation, successful autosave, explicit discard, owner replacement and failed join. Confirm that a lost sharing response refreshes only session metadata and leaves dirty systems intact.

---

## 9. Deferred Follow-Ups (Outside B5)

- **B5.5b — 3-way remote-deleted star merge & Copy-draft notice:** Full `baseGraph` vs local draft vs refreshed server graph ID comparison, automatic editor closure on remote deletion, Overwrite exclusion, and the `"Orion" was deleted on another device` banner with **Copy draft** + manual-select fallback (from [slices.md](slices.md)).
- **Backend integration test helper cleanup:** If adding `saveSystem` coverage inside `withCreatedUniverse` in `Zenith/backend/testing/mongodb.integration.test.js`, update `scopedCollection` so it forwards `findOne` `options` and exposes `updateOne`.
- **Discrete Live API indicator polish:** Refine the explicit Live API label in `LabDrawer` / `Topbar` into a subtler treatment during Xiaohua's visual polish pass.
