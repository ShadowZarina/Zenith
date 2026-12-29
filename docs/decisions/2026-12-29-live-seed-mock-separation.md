# Decision: Separate live API, Sandbox seed data, and contract mock

**Date**: 2026-12-29
**Status**: Active
**Scope**: frontend, adapter, bundle-hygiene
**Source**: B5 planning interview and Track A implementation (`docs/plans/backend/backend-persistence/phases/b5-frontend-integration/implementation-spec.md`)

## Decision

Keep Zenith's live HTTP adapter, offline Sandbox starter data, and test-only contract mock in three separate modules with a strict one-way import boundary:

- `Zenith/frontend/src/api/http-client.js` — exports `createLiveApi({ fetchImpl = fetch } = {})` returning `{ access, hierarchy, graph }` over real same-origin HTTP calls to all 12 B2–B4 routes.
- `Zenith/frontend/src/api/index.js` — exports live-only `createZenithApi(options = {})` wired strictly to `checkHealth` + `createLiveApi({ fetchImpl: options.fetchImpl })`. It does not accept `seed` or `initialSession`, does not expose `getGrantsSummary` or `getRawHierarchy`, and does not import or re-export `mock-store.js`.
- `Zenith/frontend/src/api/seed-data.js` — exports `createSeedUniverseRecord()` (with its static `SAMPLE_*` constants kept module-local). **Sandbox** (`Explore Sandbox`) runs purely in React state seeded from this module with zero HTTP mutations.
- `Zenith/frontend/src/api/mock-store.js` — exports `createMockBackend()` and imports/re-exports `createSeedUniverseRecord` from `./seed-data.js`. Strictly test-only (imported only by `Zenith/frontend/src/api/api.test.js` and `Zenith/frontend/src/features/access/RecoverAccessDialog.test.js`).

Live HTTP requests must never silently fall back to `mock-store.js` or `seed-data.js`. All requests use `credentials: "same-origin"`, `Accept: "application/json"`, and `encodeURIComponent` on every dynamic `:id`. `createJsonRequest` in `Zenith/frontend/src/api/health.js` sends `X-Zenith-Request: 1` only on non-`GET`/`HEAD` methods and omits `Content-Type` with `body: undefined` for bodyless requests (`GET /api/sessions/current`, `DELETE /api/sessions/current`, `DELETE /api/universes/:id`). `toApiClientError` requires a non-empty string `Retry-After` header that parses to a finite number `>= 0`.

## Why

- Removes ~1,400 lines of fake-backend logic (`mock-store.js`) from production bundles while preserving a clean DAG with zero circular imports.
- Keeps **Sandbox** (a permanent offline product feature) distinct from the **contract mock** (a temporary dev/test double), matching `docs/references/domain-glossary.md`.
- Guarantees outages (`503`, `502 API_UNAVAILABLE`, network drops) surface honestly instead of letting users unknowingly edit disposable fake data.
- Creation, join, recovery, viewer access changes and graph saves throw `ApiClientError` with `uncertain: true` on network failure, abort, HTTP 5xx or an invalid success envelope. A database acknowledgement can be lost after commit. Creation, recovery, sharing and graph saves also check their expected result fields. `GET /api/sessions/current` maps `401` to `null` and reports read failures with `uncertain: false`.
- Keep the same creation attempt ID through dialog close and reopen while the outcome is uncertain. Clear password fields on close. Offer **Check current session** after uncertain creation or recovery. The session read can identify a signed-in universe but cannot retrieve lost keys.

## Applies To

- `Zenith/frontend/src/api/index.js`, `http-client.js`, `health.js`, `seed-data.js`, `mock-store.js`
- `Zenith/frontend/src/app/App.jsx`, `session-state.js`
- `Zenith/frontend/src/api/api.test.js`, `http-client.test.js`, `Zenith/frontend/src/features/access/RecoverAccessDialog.test.js`
- Any future frontend API additions (B6 WebSocket live viewing and later phases)

## Do Not Do

- Do not re-add `mode: "mock"`, `createMockBackend`, `getGrantsSummary`, `getRawHierarchy`, or any static `mock-store.js` import to `api/index.js`, `http-client.js`, `health.js`, `seed-data.js`, `session-state.js`, or `App.jsx`.
- Do not catch live HTTP failures by returning mock or seed data.
- Do not send `body: null`, `body: ""`, or `Content-Type` on bodyless `DELETE /api/sessions/current` or `DELETE /api/universes/:id`.
- Do not swallow `503`/`502`/network errors on `GET /api/sessions/current` as `null` (only `401` means signed out).

## Revisit When

- A standalone offline mock CLI or component-harness is explicitly requested — import `mock-store.js` only inside that harness, never inside `api/index.js` or runtime app code.
- The backend adds a real session-list or grants endpoint (would replace the omission of `getGrantsSummary` via `http-client.js`).
