# Decision: Short 6-char room codes, 22-char access keys, and 43-char session tokens

**Date**: 2026-12-29
**Status**: Active
**Scope**: backend, frontend, security, contracts
**Source**: B5 UX testing (sections 1–3) and B5.7 decision gates (2026-12-29)

## Decision

Standardize Zenith on one new identifier and secret format with no backwards-compatibility shims for legacy 12-hex room codes or 43-char access keys:

- **Room code**: 6 uppercase characters from the 32-char unambiguous alphabet `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (no `0`, `O`, `1`, `I`). Stored canonically as 6 chars without dashes, displayed as `XXX-XXX`, and generated without modulo bias (`randomBytes(6)` mapped via `byte & 31`).
- **Owner key, viewer key, and generated recovery code**: 22-char unpadded base64url (`randomBytes(16)` — 128-bit entropy), validated with `isValidAccessKey`.
- **Opaque session cookie token (`zenith_session`)**: remains 43-char unpadded base64url (`randomBytes(32)` — 256-bit entropy), validated separately with `isValidSessionToken`.

`isValidSecret` is removed so access keys and session tokens cannot drift back onto one shared length check.

## Why

- 6-char `XXX-XXX` codes (~1.07 billion space) are far easier to read and share than 12-hex codes while avoiding the collision and scanning risks of 4-char (~1M) codes, especially with optional public viewing.
- 22-char keys cut typing roughly in half while keeping 128-bit cryptographic strength; session tokens stay 256-bit because they never need to be typed.
- Old staging test universes can be deleted and recreated, keeping validation simple with a single format.

## Applies To

- `Zenith/backend/contracts/model.js`, `access/credentials.js`, `access/session-service.js`, `access/request-security.js`, `testing/fixtures.js`
- `Zenith/frontend/src/api/limits.js`, `index.js`, `seed-data.js`, `mock-store.js`
- `Zenith/frontend/src/features/access/JoinCard.jsx`, `RecoverAccessDialog.jsx`, `CustodyModal.jsx`
- `docs/plans/backend/backend-persistence/phases/b1-backend-foundation/contracts.md`

## Do Not Do

- Do not reintroduce `isValidSecret` or couple access-key length to session-token length.
- Do not shorten owner keys or session tokens to Kahoot-style lengths.
- Do not accept dashes or `0`/`O`/`1`/`I` in strict `normalizeRoomCode` (strip/group only in UI input masking).
- Do not silently keep fallback validators for old 12-hex / 43-char access keys unless explicitly migrating real user data.

## Revisit When

- Room count approaches collision-retry pressure (consider 7–8 chars from the same alphabet).
- Pre-existing production universes ever need in-place migration before a format change.
