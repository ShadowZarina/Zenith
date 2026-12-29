# Decision: Load star system snapshots lazily with explicit load state

**Date**: 2026-12-29
**Status**: Active
**Scope**: frontend, backend-contract, state
**Source**: B5 planning interview and Track B implementation (`docs/plans/backend/backend-persistence/phases/b5-frontend-integration/implementation-spec.md`; Track D wiring specified in Section 5)

## Decision

Never eagerly fetch every star system snapshot when opening a universe. Read hierarchy metadata (`revision`, `starCount`, `connectionCount` — no `stars`/`connections` arrays) from `GET /api/universes/:id` (`HIERARCHY_METADATA_PROJECTION` in `Zenith/backend/hierarchy/read-hierarchy.js`), fetch `GET /api/systems/:id` on demand when a system is opened or explicitly refreshed/reconciled, and keep loaded system graphs in memory for the session.

Track load state explicitly in `Zenith/frontend/src/app/session-state.js`:

- `systemMeta`: `{ [systemId]: { starCount, connectionCount } }`
- `systemLoadState`: `{ [systemId]: "idle" | "loading" | "loaded" | "error" }`
- `systemLoadErrors`: `{ [systemId]: { status?, code?, message } | null }`
- Exported selector `getSystemCounts(state, systemId)` → `{ starCount, connectionCount, isLoaded }` (prefers `graphs[id]` when loaded; falls back to `systemMeta[id]`, defaulting to `0, 0`).
- `load-universe` sets metadata-only systems (no `action.graphs[id]` or `sys.graph`) to `"idle"` and keeps `cleanSystems` to `{ id, name, universeId, galaxyId, isDefault }`. `createWorkspaceState`, `add-galaxy`, and `add-system` initialize their systems (`rev 0` for new ones) as `"loaded"`.
- Additive actions: `set-system-loading`, `set-system-load-error`, and `hydrate-system-snapshot` (hydrates `graphs`, `revisions`, `starColors` via `applySystemStarColors`, and `systemMeta`, marks `"loaded"`, clears error, and preserves `dirtySystems[id]` and `editVersions[id]`).
- Edit guards (`isSystemLoadedForEdit`) block `add-star`, `update-star`, `remove-star`, and `graph` mutations whenever `systemLoadState[id]` is defined and `!== "loaded"`.

In `Zenith/frontend/src/app/App.jsx` (per Track D spec), coordinate lazy fetches with per-system `systemLoadSeqRef` (`Map<string, number>`), `inFlightLoadSystemsRef` (`Map<string, number>`), and `sessionGenRef` (cleared on `resetSaveState()` and unmount). Trigger `ensureSystemLoaded(systemId)` from a single effect on `"idle"` systems (covering clicks, initial `#/u/.../g/.../s/...` deep links, `hashchange`, Command Palette, Wayfinder, and Inspector); `"error"` systems stay put until the user clicks **Retry** (`force: true`).

## Why

- Eliminates the 64× parallel `GET /api/systems/:id` burst when opening a universe (up to 64 systems per universe).
- Breaks the ambiguity where `[]` meant both "truly empty system" and "failed to fetch", preventing accidental `rev 0` overwrites of real saved graphs.
- Keeps switching back to already-opened systems instant and preserves per-system unsaved drafts.
- Sequence IDs + `sessionGenRef` stop stale responses from retry #1 or a prior session from overwriting newer state, even when `systemLoadState` is `"loading"`.

## Applies To

- `Zenith/frontend/src/app/session-state.js`, `session-state.test.js`, `App.jsx`
- `Zenith/frontend/src/features/workspace/WayfinderRail.jsx`, `InspectorRail.jsx` (both accept optional `systemMeta` and `systemLoadState`; unloaded systems show `r${rev} · ${starCount}` in Wayfinder and `—` for constellations plus an unloaded hint in Inspector)
- `Zenith/backend/hierarchy/read-hierarchy.js`, `Zenith/backend/universes/read.js`, `Zenith/backend/graph/read-system.js`
- B6 live viewing subscription and reconnect refresh logic

## Do Not Do

- Do not re-introduce `Promise.all(systems.map(getSystemSnapshot))` (such as the retired `buildUniversePayloadFromSnapshots`) when loading a universe.
- Do not catch a failed `GET /api/systems/:id` by storing `{ stars: [], connections: [] }` at `rev 0`.
- Do not allow editing, adding stars, or autosaving on a system whose `systemLoadState` is `"idle"`, `"loading"`, or `"error"`.
- Do not let an unguarded delayed snapshot response overwrite `dirtySystems`, a newer navigation/retry, or a wiped/switched session.
- Do not auto-retry `"error"` systems in an effect loop; require an explicit **Retry** action.

## Revisit When

- Memory usage becomes measurable with many large (~500-star) loaded systems open in one browser session (evaluate LRU eviction for clean, non-dirty systems only).
- Refactoring `WayfinderRail.jsx` or `InspectorRail.jsx` — prefer sharing `getSystemCounts` from `session-state.js` instead of duplicated `isSystemLoaded` helpers so partial `systemLoadState` maps cannot drift.
