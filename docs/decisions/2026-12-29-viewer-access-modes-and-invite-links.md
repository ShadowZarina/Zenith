# Decision: Explicit `viewerAccess` modes and fragment-only viewer invite links

**Date**: 2026-12-29
**Status**: Active
**Scope**: backend, frontend, security, contracts, design
**Source**: B5 UX testing feedback and B5.7 decision gates (2026-12-29)

## Decision

Model viewer access with an explicit `viewerAccess: "key" | "public" | "off"` field on each universe aggregate and in `projectUniverse`, instead of overloading `credentials.viewer.verifier === null`:

- `"key"` requires a 64-hex `credentials.viewer.verifier` and a matching 22-char viewer key on join.
- `"public"` requires `credentials.viewer.verifier === null`, allows viewer join only with omitted/`""` `key` (rejecting non-empty stale keys uniformly with `401 UNAUTHORIZED`), and still issues a normal 7-day viewer cookie session under the existing 63-viewer cap.
- `"off"` (revoked or deleting) requires `credentials.viewer.verifier === null` and rejects all viewer joins and grants.
- Every transition (`rotate`, `revoke`, `public`) increments `credentials.viewer.version` and prunes stale sessions via `currentSessionGrants`. `POST /api/universes` accepts optional `viewerAccess` (`"key" | "public"`, default `"key"`).
- Require **Confirm public access** before changing an existing universe to public. Explain that anyone with the room code can read it, previously shared codes and public links work again, and current viewer sessions end.
- On an uncertain sharing result, hide the previous key and read `GET /api/sessions/current` for the same owner and universe. Show the returned mode without reloading the graph. If the read fails, show **Access unconfirmed** and require **Check viewer access** before another change. Only an acknowledged rotation can supply a new key.

Allow **viewer-only fragment invite links** (`#/join/<CODE>/<viewerKey>` for keyed universes, `#/join/<CODE>` for public universes) as an explicit documented exception in `contracts.md`:

- Fragment (`#`) only — never query strings (`?key=...`), never owner keys or recovery secrets.
- On boot and `hashchange`, parse via `parseInviteHash` and immediately scrub the URL bar via `clearWindowHash()` (`history.replaceState`). On Entry, preserve Resume and prefill `JoinCard` in Viewer mode. Wait for an explicit **Join as Viewer** click.
- Over an open workspace, show `ViewerJoinDialog` without resetting the workspace or cancelling autosave. Wait for in-flight saves to settle. If drafts remain, offer **Keep working** and **Discard drafts and join as Viewer**. A rejected join preserves the drafts.
- Before a viewer exchange, check the current browser session. If it belongs to an owner, name that universe and require confirmation that joining replaces the owner session. Returning as owner requires the owner key or recovery credential. If the join succeeds but the hierarchy read fails, offer **Resume** for the new session.

## Why

- Separating `"public"` from `"off"` prevents a revoked viewer verifier (`null`) from ever granting unintended public access.
- Fragment links stay client-side (not transmitted in HTTP requests or server access logs), and immediate URL scrubbing limits exposure in history and screenshots.
- An explicit confirmation lets the owner decide whether to replace the browser session and discard unsaved work.

## Applies To

- `Zenith/backend/contracts/model.js`, `db/universes.js`, `access/credentials.js`, `access/session-service.js`, `access/request-security.js`, `access/join.js`, `access/sharing.js`, `universes/create.js`, `universes/deletion-service.js`
- `Zenith/frontend/src/app/hash-sync.js`, `App.jsx`
- `Zenith/frontend/src/api/http-client.js`, `mock-store.js`, `types.js`
- `Zenith/frontend/src/features/access/CreateUniverseDialog.jsx`, `CustodyModal.jsx`, `EntryScreen.jsx`, `JoinCard.jsx`, `features/workspace/SharingDrawer.jsx`
- `docs/plans/backend/backend-persistence/phases/b1-backend-foundation/contracts.md`

## Do Not Do

- Do not overload `credentials.viewer.verifier === null` to infer `"public"` without checking `universe.viewerAccess`.
- Do not put owner keys, recovery codes, recovery passwords, or session tokens in invite URLs, and never move viewer keys into query strings.
- Do not auto-join on `#/join/...` load or skip `clearWindowHash()`.
- Do not reveal whether a room code is `"public"` on failed unauthenticated joins (keep `401 UNAUTHORIZED` uniform).

## Revisit When

- Public universes regularly exceed the 63 active viewer session cap (would require a separate stateless public-read design).
- A dedicated non-owner `editor` role is added.
