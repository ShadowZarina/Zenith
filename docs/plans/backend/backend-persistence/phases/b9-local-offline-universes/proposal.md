# B9 / B10 Proposal — Local-Only Offline Universes (Personal Scratchpad)

**Status:** Future proposal (candidate **B9** or **B10**, after B7 staging acceptance and B8 collaborative editing). Not part of B6 or B7.

## Core Idea

Instead of caching **shared, MongoDB-backed** universes on disk (which creates revoked-viewer privacy risks after `4401` / `4404` and conflict-merge complexity), give Zenith **local-only, unshareable universes** stored directly on the user's device.

- **No room code, no access key, no login, no internet required.**
- **Strictly unshareable by design:** Never uploaded to MongoDB, never connected to `/api/live`, and clearly labeled **Local only (this device)** so nobody mistakes it for a synced universe.
- Eliminates both problems with caching live rooms:
  1. **Security / revocation leak:** Nothing from a shared universe ever lands on disk, so rotating or revoking a viewer key leaves zero stale private data behind on a shared PC.
  2. **Conflict / merge complexity:** Single-device scratchpad data has no concurrent writers and needs zero 3-way merging.

## Why IndexedDB (Not `localStorage`)

- `localStorage` is synchronous and capped around ~5 MB, which is smaller than Zenith's 12 MiB universe limit.
- **IndexedDB** is asynchronous, handles larger graphs comfortably, and avoids blocking rendering when saving big star systems.
- Wrap every read/write in safe error handling for private browsing, quota exhaustion, or cleared browser storage.
- Keep the existing **Sandbox** fixture either as a disposable demo or as the first seeded local-only template (with a clear **Reset sandbox** control).

## Candidate Capabilities (When Scoped)

1. **Create / open / rename / delete local universes** directly from the Entry screen without contacting `/api/*`.
2. **Same canvas & editor:** Reuse the existing `session-state.js` graph reducer, galaxies, systems, stars, connections, and validation rules.
3. **Clear data-durability warning:** Remind users that browser-stored local universes live only in this browser profile and can be cleared by browser cleanup tools.
4. **Optional JSON export / import:** One-click download/restore backup file so users can move a local scratchpad between devices or protect it before clearing browser data.
5. **Optional one-way "Publish to shared universe" (later):** Copy a finished local scratchpad into a **new** shared MongoDB universe (issuing a fresh room code and owner/viewer keys), without converting the local copy silently.

## Also Tracked as Future Backlog (Outside B6/B7)

- **Shared vs. personal galaxy and star system card positions:** Today `zenith.cosmos-layout.v1:<universeId>` stays in per-device `localStorage`. Moving overview positions to MongoDB requires schema additions (`position: { x, y }` on `galaxies[]` and `systems[]`), validation, save routes, and live layout broadcasts — defer until a dedicated future phase after B8.

## Decisions to Make Before Building

- **Storage engine & backup:** IndexedDB + JSON export/import vs. `localStorage` for small scratchpads only.
- **Multiple local universes:** One persistent Sandbox slot vs. a list of named local-only universes on the Entry screen.
- **Upgrade path:** Whether "Publish to shared universe" ships in the same phase or stays a separate follow-up.
- **Live-universe offline drafts (separate question):** If offline editing of **shared** universes is ever wanted later, design it strictly on top of B8's 3-way merge and explicit sign-out/kick-out clearing rules — never reuse the unshareable scratchpad path for live rooms.
