# Decision: `"Editor (owner)"` UI label, blank room-code inputs, and secret-safe dev proxy logs

**Date**: 2026-12-29
**Status**: Active
**Scope**: frontend, dev-tooling, vocabulary
**Source**: B5 UX testing (sections 1–3) and B5.7 decision gates (2026-12-29)

## Decision

- Keep the internal database/API role string as `"owner"` while labeling it **`"Editor (owner)"`** in UI copy (`ROLE_LABELS.owner`, `JoinCard`, `CustodyModal`, `SharingDrawer`).
- Leave room-code entry inputs completely blank by default (`PIN_PLACEHOLDERS = ["", ""]` across the 2×3 `XXX-XXX` inputs).
- Add an optional `onLog` hook to `Zenith/frontend/scripts/api-proxy.js` (wired to `console.log` in `dev.js`, omitted in tests to keep output quiet). Log one line per request: `[api] <METHOD> <pathname> -> <status> (<ms>ms)`, appending `origin=<value|(none)>` only on `401`/`403`/`>=400`, and `502 (<ms>ms) tunnel unreachable` on upstream failure.
- Describe universe deletion in `SharingDrawer` in plain everyday language (states permanently deleting the universe and all galaxies, star systems, stars, and connections inside it, and signing out every device; exact universe name remains the single gate).

## Why

- UI-only relabeling avoids a risky 20+ file backend/DB rename while preserving the distinction from a future non-owner `editor` role.
- Blank placeholders prevent users from confusing example characters with prefilled input.
- Compact proxy logs expose `Origin` mismatches (like `localhost:3000` vs `127.0.0.1:3000` returning `403 FORBIDDEN`) in the terminal immediately without leaking secrets.

## Applies To

- `Zenith/frontend/src/features/workspace/constants.js`, `SharingDrawer.jsx`
- `Zenith/frontend/src/features/access/JoinCard.jsx`, `CustodyModal.jsx`
- `Zenith/frontend/scripts/api-proxy.js`, `dev.js`, `api-proxy.test.js`

## Do Not Do

- Do not rename the internal backend/DB role `"owner"` to `"editor"`.
- Do not log query strings, cookies, `Authorization`, room keys, recovery credentials, or request/response bodies in `api-proxy.js`.
- Do not let logging exceptions break proxied HTTP responses.

## Revisit When

- A separate non-owner `editor` role is introduced (split `"Editor (owner)"` back to `"Owner"` and `"Editor"`).
- Hosting adds structured production request logging outside the local dev proxy.
