# Phase B6: WebSocket Live Viewing — Locked Implementation Spec

**Date:** 2026-12-29
**Status:** Approved for implementation (code review gate before any tests, builds, or servers run)
**Follows:** [B1 shared contracts](../b1-backend-foundation/contracts.md#7-live-viewing-contract-b6) and [B6 slices](slices.md)

## 1. Locked Scoping Decisions

1. **Lean B6 only:** Committed-revision live viewing (`system.updated` pings), bounded auto-reconnect, and the instant kick-out modal. Accountless `[Adjective] [Noun]` session names and live star-drag presence frames (Item 4) stay deferred to a follow-up slice after B6 is proven on staging.
2. **Concrete limits (single Bun process):**
   - `512` max concurrent WebSocket connections globally
   - `128` max per universe (leaves headroom for 63 viewers plus multiple owner tabs)
   - `8` max per browser session
   - `4,096` bytes (`maxPayloadLength: 4096`; Bun closes oversized frames with `1009`)
   - `60` seconds `idleTimeout` with `sendPings: true`
   - `60` seconds in-memory expiry sweep (`expiresAt <= now`, even while idle)
3. **Local proxy vs DCISM WSS:** Build the local development `/api/live` WebSocket bridge (`127.0.0.1:3000 -> ws://127.0.0.1:4300/api/live`) in `Zenith/frontend/scripts/dev.js` now. Verify public `wss://zenith-staging.dcism.org/api/live` upgrade forwarding and proxy idle timeouts in **B7** (`B7.1.2` / `B7.2.2`). No speculative HTTP polling fallback yet.
4. **Generic close codes and kick-out modal:**
   - `4401` (`"Access ended"`) — logout, viewer key rotation, switch to public, revoke, owner recovery, or session expiry (never leaks secrets or room existence).
   - `4404` (`"Universe deleted"`) — universe transitioned to `deleting` or missing on recheck.
   - On `4401` or `4404` (or `401` during a live-triggered refetch), stop reconnect retries immediately, clear private cached state, return to Entry with no stale graph behind the modal, and show `AccessEndedDialog`:
     - **`4401` (viewer):** *"Your viewer access ended — it was rotated, revoked, or changed by the Editor (owner)."* Actions: **Back to Entry**, **Join again** (room code prefilled, no key).
     - **`4401` (owner):** *"Your session ended — sign in again with your current owner key."* Actions: **Back to Entry**, **Join again** (room code prefilled, no key).
     - **`4404`:** *"This universe was deleted by the Editor (owner)."* Action: **Back to Entry**.

## 2. Wire Contract

- **Route:** `GET /api/live` (no query params allowed -> `400 INVALID_REQUEST`; non-`GET` -> `405` with `Allow: GET`; disallowed/missing `Origin` -> `403 FORBIDDEN`; missing/expired/revoked `zenith_session` cookie -> `401 UNAUTHORIZED`; cap exceeded -> `429 RATE_LIMITED` with `Retry-After`; non-upgrade -> `400 INVALID_REQUEST`).
- **Client -> Server JSON:** `{"type":"subscribe","systemId":"<domainId>"}` (exact keys `type` and `systemId` only; reject binary, invalid JSON, unknown keys, invalid IDs, and mutation attempts).
- **Server -> Client JSON:**
  - `{"type":"subscribed","universeId":"<id>","systemId":"<id>"}`
  - `{"type":"system.updated","universeId":"<id>","systemId":"<id>","revision":<int>}`
  - `{"type":"hierarchy.updated","universeId":"<id>"}` (added 2026-12-30 after `B6.4.1` testing; sent to all authorized sockets in the universe after `createGalaxy` / `createSystem` commits so clients refetch `GET /api/universes/:id` and merge without discarding loaded graphs or dirty drafts)
  - `{"type":"error","error":{"code":"<code>","message":"<safe message>"}}`
- **Socket state (in memory only, zero secrets):** `{ socketId, universeId, sessionId, role, credentialVersion, expiresAt, subscribedSystemId }`. Never store raw cookies or `tokenVerifier` strings.

### Synchronization and delivery failures

- Send `subscribe` before starting the initial GET. Each matching `subscribed` acknowledgement triggers a catch-up GET, including the first acknowledgement on an open socket. A save may land while the server checks access. If a GET is already running, combine the catch-up and any newer revision announcements into one follow-up.
- A dropped message or a failed publish-time grant lookup closes the affected socket with `1011`, prompting reconnect and catch-up. A failed refresh of a previously loaded graph shows **Live paused** and offers **Retry graph refresh** in the sync details. A floating in-canvas sync pill (`LiveSyncPill.jsx`) also surfaces reconnecting, paused, and failed graph/hierarchy refresh actions right on the canvas while keeping the topbar fallback intact.
- On an unexpected disconnect, check `GET /api/sessions/current` because the browser can hide a rejected upgrade's HTTP status. Stop on a missing or changed session. A temporary HTTP failure keeps the retry scheduled. Use 1, 2, 4, 8 and 15 second delays with ±20% jitter capped at 15 seconds, and retry immediately when the browser fires its `online` event (or when the user clicks the canvas pill action).
- The development proxy rejects query strings, including a bare `?`, before upgrading. Both entry points require `Upgrade: websocket` and the `upgrade` token in `Connection`.

## 3. Implementation Split & Ownership

- **Backend core (`Zenith/backend/live/*`, `server.js`, `api.js`, `contracts/model.js`, access/deletion hooks):** `Gemini Helium (XHigh)`
  - `constants.js`, `upgrade.js`, `subscriptions.js`, `publish.js`, `lifecycle.js`, `hub.js`, plus focused unit tests.
  - Export `isGrantCurrent` from `Zenith/backend/contracts/model.js`.
  - Wire post-commit lifecycle hooks into `logout.js`, `sharing.js`, `recover.js`, and `deletion-service.js` via `api.js`.
- **Local dev proxy (`B6.3.2` — `Zenith/frontend/scripts/live-proxy.js`, `live-proxy.test.js`, `dev.js`):** `Gemini Helium (High)`
  - Add `/api/live` route ahead of `/api/*`; keep `api-proxy.js` HTTP-only and preserve Bun HMR.
- **Frontend live viewing (`P6-F.1` — `Zenith/frontend/src/api/live-client.js`, `AccessEndedDialog.jsx`, `session-state.js`, `App.jsx`, tests):** `Gemini Carbon (Medium)`
  - Subscribe before fetch, guard against stale revisions and `dirtySystems` overwrites, bounded backoff with jitter (`1s -> 2s -> 4s -> 8s -> 15s`), instant kick-out modal with clean state reset.

## 4. Verification Gates

1. Stop after writing code and tests for human review.
2. General unit tests run only after explicit **"Human review approved; run verification."**
3. Two-session browser demo (`B6.4.1`) and remote DCISM WSS checks (`B7.1.2` / `B7.2.2`) require separate explicit approvals.
