# Phase B6: WebSocket Live Viewing — Verification & Review Agent Handoff

**Date:** 2026-12-30
**Status:** **Phase B6 complete & ready to commit/push for B7.** Final verification passed (`395/395` unit tests + frontend production build exit `0`), including live viewing (`system.updated` + `hierarchy.updated`), owner-only live renames (including default `"General"` systems), Sparks-audited `LiveSyncPill`, and `4401` / `4404` instant kick-outs. Stale-revision `PUT` conflict (`409`) check and DCISM public WSS (`B7.1.2` / `B7.2.2`) move to **B7**.

## 1. Reference Specs

- Locked scope & limits: [implementation-spec.md](implementation-spec.md)
- Slice breakdown: [slices.md](slices.md)
- Shared backend contract (Section 7): [contracts.md](../b1-backend-foundation/contracts.md#7-live-viewing-contract-b6)
- Honest live-mode UI decision: [2026-12-29-honest-live-mode-ui.md](../../../../decisions/2026-12-29-honest-live-mode-ui.md)

## 2. Verification Results (2026-12-29, Bun v1.4.5)

Commands run after `"Human review approved; run verification."`:

1. `bun --no-env-file scripts/workspace.js test` — **Exit `1`** (`174 pass`, `1 fail`, `1270 expect()` calls across 24 files, 5.44s)
   - Passing: `scripts/api-proxy.test.js`, `scripts/live-proxy.test.js` (11/11), `scripts/workspace-config.test.js` (3/3), `src/api/live-client.test.js`, `src/features/access/AccessEndedDialog.test.js`, all existing B1–B5 backend & frontend suites.
   - **Failing (1 timeout):** `Zenith/frontend/src/app/live-sync.test.js`
     - Test: `createLiveSyncController > triggers one automatic follow-up refetch if system.updated announces a higher revision than an in-flight GET returns`
     - Error: `timed out after 5000ms` (exact cause in Section 3, Item 2).
2. `bun --no-env-file test live` (from `Zenith/backend/`) — **Exit `0`** (`24 pass`, `0 fail`, `170 expect()` calls across 4 files, 358ms)
   - Passing: `live/lifecycle.test.js` (4), `live/publish.test.js` (6), `live/subscriptions.test.js` (6), `live/upgrade.test.js` (8).
   - **Note:** These 24 tests were **not** executed by `scripts/workspace.js test` (see Section 3, Item 1).

Not run (separate approvals required):
- Two-session browser demo (`B6.4.1`)
- Local dev server live smoke test (`dev.js` + SSH tunnel on `4300`)
- DCISM public WSS probe (`B7.1.2` / `B7.2.2`)
- Isolated MongoDB integration tests

## 3. Findings from the first run

The line numbers and proposed fixes below refer to the initial implementation.

### Must fix (blocking clean green verification)

1. **Test-runner drift — `scripts/workspace.js` skips `Zenith/backend/live`:**
   - [scripts/workspace.js](../../../../../../scripts/workspace.js#L6-L15) explicitly enumerates backend test paths and omits `"live"`.
   - `bun --no-env-file scripts/workspace.js test` therefore skips all 4 new backend live test files (24 tests).
   - **Fix:** Add `"live"` to `backendTest.args` in `scripts/workspace.js` and double-check whether any test asserts the exact `backendTest` list.

2. **Test deadlock — `live-sync.test.js` awaits a coalesced live refetch promise:**
   - In [App.jsx](../../../../../../Zenith/frontend/src/app/App.jsx#L253-L261), `runFetch` coalesces concurrent `"live"` fetches and returns `existing.promise` (the unresolved `firstFetch.promise`).
   - In [live-sync.test.js](../../../../../../Zenith/frontend/src/app/live-sync.test.js), the test calls `await controller.handleSystemUpdated(...)` while intentionally holding `firstFetch` unresolved, so `firstFetch.resolve(...)` is never reached and the test times out at `5000ms`.
   - **Fix:** Capture `const updatePromise = controller.handleSystemUpdated(...)` without awaiting it before `firstFetch.resolve(...)`, then await both `selectPromise` and `updatePromise` after `secondFetch.resolve(...)`. Also verify whether `updatePromise` should settle cleanly or whether returning the follow-up promise vs `existing.promise` matters for callers.

### Should review / decide (small gaps & minor inconsistencies)

3. **DB index guard asymmetry on `/api/live`:**
   - HTTP product routes in `Zenith/backend/api.js` run `requireProductIndexes(db)` before querying MongoDB; [server.js](../../../../../../Zenith/backend/server.js#L82-L88) and [upgrade.js](../../../../../../Zenith/backend/live/upgrade.js#L31-L36) check `connection.isReady()` only.
   - Low risk normally (HTTP hits `/api/sessions/current` first), **but** if a fresh server restarts against an unindexed DB and a reconnecting WS hits `/api/live` first, upgrade wouldn't fail fast on missing indexes.
   - **Review task:** Either also await `requireProductIndexes(db)` before upgrading `/api/live` or document why `/api/live` relies on HTTP readiness.

4. **Trailing bare `?` behavior differs between direct backend and `live-proxy.js`:**
   - [upgrade.js](../../../../../../Zenith/backend/live/upgrade.js#L8-L13) rejects bare `/api/live?` with `400 INVALID_REQUEST`.
   - [live-proxy.js](../../../../../../Zenith/frontend/scripts/live-proxy.js#L164-L167) copies `incomingUrl.search`, which is `""` for a bare trailing `?`, silently turning `/api/live?` into `/api/live` through the local dev proxy.
   - **Review task:** Preserve raw trailing `?` if strict parity with direct backend behavior is desired, or accept and note it as benign.

5. **`Upgrade` vs `Connection: upgrade` header validation parity:**
   - `live-proxy.js` checks both `Upgrade: websocket` and `Connection` containing `upgrade` (RFC 6455 §4.1); `upgrade.js` checks `Upgrade: websocket` only and delegates `Connection: upgrade` rejection to `server.upgrade`. Benign, but worth keeping in mind if writing mock-server tests.

6. **Minor spec/doc sync gaps (`contracts.md` Section 7 & `implementation-spec.md`):**
   - [contracts.md](../b1-backend-foundation/contracts.md#7-live-viewing-contract-b6) does not yet record the locked B6 limits (`512` global / `128` per universe / `8` per session / `4096` byte frames / `60s` idle + `sendPings: true` / `60s` expiry sweep), `WS_RETRY_AFTER_SEC = 5`, close codes `4401` (`"Access ended"`) and `4404` (`"Universe deleted"`), burst-guard close `1013` (`"Server busy"`), or the `±20%` jitter rule (capped at `15s`).
   - **Fix:** Update `contracts.md` Section 7 (or link cleanly to `implementation-spec.md`) so B7 and future agents have one authoritative spec.

7. **Unspecified / unverified UI & runtime edges to inspect closely:**
   - **Owner `4401` -> "Join again" prefill (`App.jsx` lines 1513–1530):** Uses a one-commit `pendingInvite` pulse (then clears it in `useEffect`) to avoid editing `JoinCard.jsx`. Verify there is no lingering `"Public viewer invite loaded..."` banner flicker and that `"Editor (owner)"` role selection + key focus settle cleanly.
   - **Self-delete suppression (`deletingUniverseRef`, `App.jsx` line 1488):** Suppresses the `4404` kick-out modal on the owner tab initiating `DELETE /api/universes/:id` while other open tabs still receive `4404`. Verify the ref always resets on error/abort as well as success.
   - **Self-save WS echo deferral (`App.jsx` lines 274–281, 449–452, 464–485):** Double-check what happens if a `PUT` fails with `409 REVISION_CONFLICT` or network drop while a WS echo was deferred — confirm `notifySaveSettled` still triggers cleanly or the conflict dialog surfaces.
   - **Bun `>=1.4.5` runtime checks (not yet exercised live):**
     - `server.js`: `async fetch` awaiting `requireSession` before calling `server.upgrade(request, { data })` and returning `undefined`.
     - `dev.js`: `routes: { "/api/live": ..., "/api/*": ... }` + `websocket` + `development: { hmr: true, console: true }` coexisting cleanly on Bun v1.4.5.
     - `live-proxy.js`: `new WebSocket(url, { headers })` passing `Origin` and `Cookie` to `ws://127.0.0.1:4300/api/live` and preserving `4401` / `4404` close codes end-to-end.

8. **Explicitly out of scope / unspecified for Lean B6 (do not treat as bugs):**
   - **Hierarchy changes while live:** Adding a galaxy or star system does not emit a WebSocket event; viewers see new galaxies/systems on universe refresh/re-open.
   - **`viewerAccess` badge sync on a second open owner tab:** Turning viewer access to `public` or `off` kicks out viewers immediately (`4401`), while a second owner tab refreshes its `viewerAccess` display on opening Sharing or reloading.
   - **Item 4 deferred:** Accountless `[Adjective] [Noun]` session display names and live "who is moving that star" drag presence frames remain deferred past B6.
   - **DCISM public WSS (`B7.1.2` / `B7.2.2`):** Whether `https://zenith-staging.dcism.org` forwards `wss://.../api/live`, `Origin`, `Cookie`, and its proxy idle timeout remain unverified until B7.

## 4. Changed & New Files Inventory

### Backend (`Zenith/backend/`)
- New: `live/constants.js`, `live/upgrade.js`, `live/subscriptions.js`, `live/publish.js`, `live/lifecycle.js`, `live/hub.js`
- New tests: `live/upgrade.test.js`, `live/subscriptions.test.js`, `live/publish.test.js`, `live/lifecycle.test.js`
- Modified: `contracts/model.js`, `access/logout.js`, `access/sharing.js`, `access/recover.js`, `universes/deletion-service.js`, `api.js`, `server.js`

### Local Dev Proxy (`Zenith/frontend/scripts/`)
- New: `live-proxy.js`, `live-proxy.test.js`
- Modified: `dev.js` (`api-proxy.js` untouched)

### Frontend (`Zenith/frontend/src/`)
- New: `api/live-client.js`, `api/live-client.test.js`, `features/access/AccessEndedDialog.jsx`, `features/access/AccessEndedDialog.test.js`, `app/live-sync.test.js`
- Modified: `api/index.js`, `app/session-state.js`, `app/App.jsx`

### Docs (`docs/plans/backend/backend-persistence/phases/b6-live-viewing/`)
- New: `implementation-spec.md`, `handoff.md` (this file)
- Modified: `slices.md`

## 5. Review changes awaiting verification

| Slice | Change | Review files |
| --- | --- | --- |
| Workspace | Include `live` in the backend suite. The workspace runner stops on the first failed suite, so the earlier frontend timeout also prevented backend execution. | `scripts/workspace.js` |
| B6.1.1 | Share the cached product index check. Retry a failed check on the next request. Require both upgrade headers. | `backend/db/indexes.js`, `api.js`, `server.js`, `live/hub.js`, `live/upgrade.js`, `live/upgrade.test.js` |
| B6.1.2 and B6.2.1 | Handle a dropped Bun send (`0`) and a thrown send. Keep queued messages (`-1`). A failed grant lookup after commit closes affected subscriptions so reconnect can catch up. | `backend/live/subscriptions.js`, `publish.js`, `publish.test.js` |
| B6.3.1 | Pass rejoin details directly to the form. An initiating tab that receives `4404` clears its workspace immediately, including when the DELETE response is lost. Other tabs show the deletion dialog. | `frontend/src/app/App.jsx`, `features/access/EntryScreen.jsx`, `JoinCard.jsx` |
| B6.3.2 | Reject query strings at the proxy, including a bare `?`. Close both ends after failed delivery. | `frontend/scripts/live-proxy.js`, `live-proxy.test.js` |
| P6-F.1 | Resolve the controlled GET before awaiting its coalesced callers. Refresh on every matching acknowledgement, including the first. Keep the lost-write reconciliation action after an echo. Show paused updates and allow retry of a failed graph refresh. Check the HTTP session after a disconnect and retry transient subscription failures. | `frontend/src/app/App.jsx`, `live-sync.test.js`, `api/live-client.js`, `live-client.test.js`, `features/workspace/Topbar.jsx` |
| Contract | Record limits, close codes, retry timing and catch-up behavior. | [Shared contract](../b1-backend-foundation/contracts.md#7-live-viewing-contract-b6), [implementation spec](implementation-spec.md) |

The first GET can finish while MongoDB is still checking the subscription. A save in that interval has no registered recipient. A second GET after `subscribed` covers that interval at the cost of an extra snapshot read on open. A newer notification and an acknowledgement during the same GET share one follow-up.

### Remaining checks

1. [ ] After **“Human review approved; run verification.”**, run `bun --no-env-file scripts/workspace.js test` and record both suites.
2. [ ] With separate browser and environment approval, run B6.4.1. Check the initial subscription, save, conflict, offline catch-up, revocation and deletion. Inspect Join again for both roles, key focus, the paused indicator, recovery from a failed refresh and the initiating tab's deletion outcome.
3. [ ] With separate approval, check the Bun development bridge and HMR, then the DCISM public WSS path in B7.1.2 and B7.2.2. Record actual upgrade behavior, headers, close codes and idle timeouts.

## 6. B6.4.1 Manual Two-Session Check Results (2026-12-30)

**Environment:** Local B6 backend (`127.0.0.1:4300`, isolated test DB via `.env.b1-test` + MongoDB SSH tunnel `27018 -> 27017`) + local `dev.js` proxy (`127.0.0.1:3000`). Two separate browser contexts (Browser A = Owner with two tabs; Browser B = Viewer). Zero changes to DCISM staging.

| Check | Result | Notes |
| --- | --- | --- |
| Live star edits across Owner tabs & Viewer | **Pass** | Moves/edits across two Owner tabs synced live without reload. Browser B (Viewer) saw both tabs' committed changes live and could not edit. |
| Failed / stale `PUT` graph conflict (`409`) | **Partial / variant** | Tested creating two galaxies from two Owner tabs instead of a stale-revision `PUT /api/systems/:id/graph` conflict; both tabs needed a reload to see each other's new galaxy (expected for Lean B6). Keep stale-revision `PUT` conflict check open for `B7.3.2` / Experiment 1. |
| Disconnect & reconnect (`Live paused` + catch-up) | **Pass (with UX note)** | **Live paused** appeared when the backend stopped. Returning from temporary offline synced graph changes again without page reload. Reloading the whole page while backend is down correctly returned to Entry with the tunnel-unreachable banner. |
| Rotate viewer key (`4401`) + **Join again** | **Pass** | Instant kick-out modal, room code prefilled, prompted for the new viewer key. |
| Switch to `public` (`4401`) + room-code rejoin + Revoke (`off`) | **Pass** | Worked as prescribed. |
| Delete universe (`4404`) | **Pass** | Worked as expected on both Viewer and initiating Owner. |

### Follow-up product ideas captured from testing (not B6 bugs)

1. **Live hierarchy updates (`universe.updated` / `hierarchy.updated`):** Adding a galaxy or star system currently requires reload because Lean B6 only emits `system.updated` for the subscribed system. The backend already tracks sockets by `universeId`, so adding a small hierarchy-changed ping is a straightforward follow-up slice (with pop-in animation deferred to visual polish).
2. **In-canvas reconnect / behind-revision pill:** Keep the top-right forced graph refresh fallback, and consider a floating pill on the canvas when coming back online or when a background refresh fails so users never feel tempted to reload the whole page (which resets to Entry when the API is unreachable). Also trigger an immediate reconnect attempt on the browser `online` event instead of waiting out backoff.
3. **Hardcoded tunnel message in `api-proxy.js`:** Shows *"Check the SSH tunnel"* even when testing against a local backend on port `4300`.
4. **Shareable edit links (`editor` role, Google-Docs style):** Do **not** place `ownerKey` in `#/join/...` URL fragments (it grants key rotation and permanent universe deletion). Support shareable edit links safely by introducing the separately revocable **`editor` role** (`editorKey` via fragment-only `#/join/<CODE>/<editorKey>`, scrubbed with `history.replaceState`, no access-management or delete permissions), after Experiment 1 validates 3-way field merging with two trusted owners. When `editor` arrives, rename `"Editor (owner)"` UI labels to `Owner` / `Editor` / `Viewer`. *(Tracked in [B8 proposal](../b8-collaborative-editing/proposal.md).)*
5. **Post-B7/B8 backlog logged in [B8 proposal](../b8-collaborative-editing/proposal.md#additional-backlog-items-noted-during-b6-testing-2026-12-30):** Personal vs. shared galaxy/system card positions (`localStorage` today), `PATCH` rename routes for universes/galaxies/systems reusing `hierarchy.updated`, and optional `localStorage` persistence for **Sandbox** mode only (keeping live universes online-first).
