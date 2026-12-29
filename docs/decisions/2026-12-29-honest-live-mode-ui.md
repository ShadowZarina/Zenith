# Decision: Keep live-mode UI honest about backend capabilities and errors

**Date**: 2026-12-29
**Status**: Active
**Scope**: frontend, design, security
**Source**: B5 planning interview and Track C implementation (`docs/plans/backend/backend-persistence/phases/b5-frontend-integration/implementation-spec.md`; Track D wiring specified in Section 5)

## Decision

When operating against the live API (`mode === "owner" || mode === "viewer"`), every user-facing panel must reflect real backend behavior and limitations instead of mock conveniences:

- **Entry screen (`EntryScreen.jsx`, `JoinCard.jsx`):** Pass `sampleCredentials={null}` in live mode so `"Fill sample owner"` / `"Fill sample viewer"` mock-key buttons never appear. Render `bootError` (`role="alert"`) with a **Retry** button (`bootRetrying`, `onRetryBoot`) for non-`401` `GET /api/sessions/current` failures (`503`, `502`, network drop) while keeping **Explore Sandbox**, **Join**, **Create Universe**, and **Recover Access** accessible. Treat `401` on boot strictly as signed out (no error banner).
- **Sharing drawer (`SharingDrawer.jsx`):** Use `isLiveSharingMode(mode)` (`mode === "owner" || mode === "viewer"`). In live mode, omit the `"Mock preview..."` copy, the `activeCount / LIMITS.MAX_GRANTS` (`0 / 64`) meter bar, `"No browser session records loaded."`, and grant cards; explain honestly that the live API never returns stored keys, verifiers, or a list of active 7-day browser sessions after one-time issuance or rotation. Keep one-time `rotatedKey` display and close-time secret clearing (`openGenRef` + `mountedRef`). In the Delete universe (`202`) danger zone, show an inline unsaved-edits warning when `hasUnsavedChanges` is `true`, keeping exact universe name match (`deleteConfirmName === universeName`) as the single confirmation gate.
- **Lab drawer (`LabDrawer.jsx`):** When `isLiveSession` is `true`, display an explicit `role="status"` **Live API mode** banner, disable and click-guard **Simulated Backend State**, **HTTP Error Code**, **Limit Mode**, and **Role** controls (keeping **Page**, **Canvas Zoom Level**, **Viewport Preview**, `/api/health` presets, and **Show sprite slots** active). Under **B1–B4 Capacity Meters**, show `Includes loaded systems only (X / Y loaded).` whenever `loadedSystemsCount < totalSystemsCount`.
- **Sandbox role preview:** Lab changes `simulatedRole` and local edit permissions only. The workspace stays in `sandbox` mode, access management stays disabled and switching roles preserves local graphs. Only a loaded live session enables persistent operations.
- **Create entity dialog (`CreateEntityDialog.jsx`):** Await `onSubmit(payload)` on submit, disable inputs and block mid-submit dismissal while `submitting`, close only on success, and keep user input intact with an inline `role="alert"` error if live `createGalaxy` / `createSystem` fails (e.g., `409 UNIVERSE_LIMIT`, `403`, `503`).
- **App-level notices (`App.jsx`, per Track D spec):** Store `runtimeNotice` as `{ session, bySystem }` so `conflict`, `limit`, and `lost` banners stay scoped to `activeSystem?.id` while `401` stays session-wide. Ignore `labConfig.backendState`, `errorCode`, and `limitMode` in live sessions, and never fabricate a fake conflict preview in `handleOpenConflict` during live mode.

## Why

- Static sample keys from `seed-data.js` always fail with `401` against MongoDB and confuse testers.
- Treating a downed backend (`503`/`502`) as "signed out" hides real outages and risks letting `#/u/...` fall into local Sandbox data.
- The live backend intentionally never exposes stored keys, verifiers, or active session lists after one-time issuance/rotation (`docs/plans/backend/backend-persistence/phases/b1-backend-foundation/contracts.md`).
- Disabling fake Lab error/role toggles prevents simulated banners from masking real server failures or role permissions during live testing.
- Waiting for `201` before closing `CreateEntityDialog` prevents users from losing typed names when hitting capacity or server errors.

## Applies To

- `Zenith/frontend/src/features/access/EntryScreen.jsx`, `JoinCard.jsx`
- `Zenith/frontend/src/features/workspace/SharingDrawer.jsx`, `SharingDrawer.test.js`, `LabDrawer.jsx`, `CreateEntityDialog.jsx`
- `Zenith/frontend/src/app/App.jsx`
- Follow-up UI polish passes (Xiaohua's visual work) and B6/B7 hosted user testing

## Do Not Do

- Do not pass `sampleCredentials` to `EntryScreen` / `JoinCard` in live mode.
- Do not render fake browser session cards or a `0 / 64` live session meter in `SharingDrawer` when the live API does not return session counts.
- Do not allow `LabDrawer` simulation or role controls to mutate or mask state during a live session.
- Do not close `CreateEntityDialog` before `POST` succeeds or silently swallow live errors into a toast after dismissal.
- Do not reuse one global `runtimeNotice` slot across unrelated star systems.
- Do not use retired glossary terms ("room" for universe, "demo" for sandbox/contract mock, "node" for star).

## Revisit When

- Xiaohua's visual polish pass turns the explicit **Live API mode** banner in `LabDrawer` (and any `Topbar` indicator) into a more discrete treatment.
- Addressing Track C Checker's minor polish note: `LabDrawer`'s `grants (max 63 viewers)` meter currently still displays `0 / 64 (0v)` in live mode because the live API returns no active session counts — hide or replace it with an explicit "not exposed by live API" note when polishing `LabDrawer`, unless a real backend session-count endpoint is added.
- A backend session-listing or count endpoint is intentionally designed and approved.
