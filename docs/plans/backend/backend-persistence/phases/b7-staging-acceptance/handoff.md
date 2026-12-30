# Phase B7 — Staging Integration and Acceptance Handoff

**Date:** 2026-12-31 (Philippine time / UTC+8)
**Status:** **Accepted for staging (polish + handoff commit pushed on top of `d3756c0`).** Core staging integration verified; `409` Vega collision check deferred to B8.1, exact `4401`/`4404` wire close-code inspection optional.
**Decision:** **Staging accepted by Home (2026-12-31).** Production promotion requires its own separate approval.

## 1. Environments & Revisions

| Item | Value |
| --- | --- |
| Public staging | `https://zenith-staging.dcism.org` (Apache `2.4.72 (Debian)`, Custom App port `20366`, Force TLS `301` redirect enabled) |
| Deployed staging SHA | `d3756c0` (rollback targets: `429cc09`, `ab31a71`) |
| Staging checkout | `/data/users/s24103175/zenith-staging.dcism.org/zenith` (branch `main`) |
| Staging process | Detached `nohup` Bun `1.4.5`, PID `1862715`, private env `~/.config/zenith/staging.env` (`600`), dir `~/.config/zenith` (`700`) |
| Static serving | `ZENITH_STATIC_DIR=/data/users/s24103175/zenith-staging.dcism.org/zenith/Zenith/frontend/dist` |
| Staging database | `s24103175_zenith_staging` (isolated from test and production; `universeCount: 3` before B7 test rooms) |
| Local tunnel & dev | `ssh -L 127.0.0.1:4300:127.0.0.1:20366` + `bun --no-env-file scripts/workspace.js dev` (`http://127.0.0.1:3000`) |
| Unstaged local files left untouched | `Zenith/frontend/src/features/access/JoinCard.jsx`, `docs/setup-and-deployment/DCISM-STAGING-DB-RESET.md` |

## 2. Slice Results

| Slice | Result | Evidence |
| --- | --- | --- |
| **B7.1.1** HTTP & DB readiness | **Pass** | Pulled `ab31a71` → `429cc09`, verified Bun `1.4.5`, no `bun.lock` or `indexes.js` drift, verified all 4 required indexes (`unique_room_code`, `unique_creation_attempt`, `universe_state`, `unique_universe_session_token` with partial `$exists: true`, `hasTTL: false` everywhere). All three health probes (public HTTPS, tunnel `4300`, local proxy `3000`) returned HTTP `200` `ready`. Panel exposes **no auto-restart**; recovery is manual `nohup` using PID verification. |
| **B7.1.2** WebSocket hosting requirements | **Pass (with close-code follow-up)** | Unauthenticated HTTP/1.1 upgrade probes through Apache `2.4.72` returned `401` JSON for valid `Origin` and `403` JSON for `https://example.com`, proving `Upgrade`, `Connection`, and unmodified `Origin` forward to port `20366`. Panel shows whole-domain reverse proxy to `20366` with no WS toggle or timeout field. Live `wss://` handshake stayed open past 90 s idle (1 WS row remained). Exact `4401` / `4404` close codes through Apache are queued in B7.3.1 below. |
| **B7.2.1** Hosted & local HTTP clients | **Pass** | Added opt-in `ZENITH_STATIC_DIR` serving to `Zenith/backend/server.js`, deployed as `d3756c0`. Verified `403/403` unit tests + clean `dist/` build before push. Staging returned `HEAD /` `200` (`text/html; charset=utf-8`, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`), `/api/health` `200 ready`, `/.env` `403` (Apache), `/Zenith/backend/server.js` & `/api/missing` `404` JSON, and `http://zenith-staging.dcism.org/` `301` → `https://`. `zenith_session` cookie on HTTPS confirmed `HostOnly: true`, `HttpOnly: true`, `Path: /api`, `SameSite: Strict`, `Secure: true`. Both origins opened the same disposable room (`B7 Staging Check`) with independent sessions. |
| **B7.2.2** Live upgrades on both routes | **Pass** | Firefox DevTools confirmed `101 Switching Protocols` on both `wss://zenith-staging.dcism.org/api/live` (`176 ms`) and `ws://127.0.0.1:3000/api/live` (`1 ms`, coexisting with `hmr` `101`). Live star edits synced without refresh, viewer remained read-only, SSH tunnel drop showed `Live paused`, and restart caught up cleanly. `wss://` remained open (1 row) past 90 s idle. |
| **B7.3.1** Ownership & access lifecycle | **Pass on UX — wire close code uninspected** | Basic lifecycle checks worked as expected. Screen recording `2026-12-31 025825` confirmed Viewer immediately displayed **`Access ended`** (prefilled room code, no reload) within ~2 s of Owner clicking **Rotate key** on `https://zenith-staging.dcism.org`. Firefox's WS `Response` tab showed `No messages for this request` (it does not display close frames), so whether Apache passed verbatim `4401` or `live-client.js`'s `checkSessionAfterDisconnect()` caught `401` was not separately distinguished. Separate password/code recovery replay and cross-room `404` notes were not pasted item-by-item. |
| **B7.3.2** Persistence, conflicts & live recovery | **Deferred / partial** | Live edits, viewer read-only, tunnel drop (`Live paused`), and reconnect catch-up passed in B7.2.2. Home deferred the carried-over stale-revision `PUT /api/systems/:id/graph` (`409`) conflict check (two Owner tabs can run it without a second device when ready), plus explicit logs for star-removal link cleanup, reload persistence, and latency samples. |
| **B7.4.1** Release decision & risks | **Accepted for staging** | Home accepted staging on `2026-12-31` (with `409` Vega collision deferred to **B8.1** and raw `4401`/`4404` wire close codes optional). Polish + handoff commit pushed right after `d3756c0`; pull/rebuild/restart on DCISM completes the rollout. Production promotion requires its own separate approval. |

## 3. Code Changes Made During B7

### Deployed on staging (`d3756c0`)
- `Zenith/backend/config.js`, `Zenith/backend/config.test.js` — optional `ZENITH_STATIC_DIR` validation (`null` when unset; rejects empty/whitespace/`\0`).
- `Zenith/backend/static.js`, `Zenith/backend/static.test.js` — strict `realpath`-validated static handler (`GET`/`HEAD` only, `index.html` `no-store`, allowlisted built assets `no-cache`, `nosniff`, blocks dotfiles, traversal, encoded unsafe paths, disallowed extensions, and symlink escapes).
- `Zenith/backend/server.js`, `Zenith/backend/server.test.js` — exports `isApiPath`, validates `staticDir` before DB connection, routes `/api/live` and `/api/*` strictly before static files.
- `scripts/workspace.js` — added `static.test.js` to `backendTest.args`.

### Local polish pass verified (`403/403` tests + `dist/` build); pushed for staging pull/rebuild
- `Zenith/frontend/index.html` — updated `<meta name="description">` to `"Zenith — Map out connections."` (matching `<title>`) and trimmed dev-setup instructions from `#root` fallback.
- `Zenith/frontend/src/features/access/EntryScreen.jsx` — simplified subtitle to `"Map out connections — no account required."`.
- `Zenith/frontend/src/features/workspace/SharingDrawer.jsx`, `Zenith/frontend/src/features/workspace/SharingDrawer.test.js` — wrapped **Delete universe** in a `<form onSubmit>` (`type="submit"`) so pressing **Enter** after typing the exact name submits cleanly; moved focus safely to **Cancel** (with `Escape` cancelling and restoring focus to the trigger button) when opening **Make public** / **Revoke viewer access** confirmations; shortened `liveNotice` copy.

## 4. Open Risks & Follow-Up Notes

| Item | Owner | Impact | Next check |
| --- | --- | --- | --- |
| Exact `4401` / `4404` wire close codes on Apache `wss://` | Acceptance lead | Viewer kick-out UX (`Access ended`) already verified end-to-end; exact wire code only matters to distinguish verbatim `4401`/`4404` from the `checkSessionAfterDisconnect()` HTTP `401` fallback. | Optional 10-second `WebSocket` `close` listener check in DevTools Console (`e.code`, `e.reason`). |
| Stale-revision `PUT /api/systems/:id/graph` (`409`) | Acceptance lead | Carried over from B6.4.1; deferred by Home during B7. Verifies conflict retention and no viewer broadcast on rejected write. | Run later with two Owner tabs (no second device required) + optional Viewer tab. |
| No auto-restart in DCISM Custom App panel | Hosting operator | A crash or host reboot stops port `20366` until manually restarted. | Documented in quickstart/runbook; investigate supervisor options separately if needed. |
| Polish commit pull/rebuild on DCISM | Hosting operator (Home) | Verified locally (`403/403` tests + clean `dist/` build) and pushed on top of `d3756c0`. Until pulled, `d3756c0` serves the older title/description/copy and lacks `SharingDrawer` Enter/focus fixes. | Pull `origin/main`, rebuild `dist/`, and restart port `20366` (rollback: `d3756c0`). |
| Earlier `503 DATABASE_UNAVAILABLE` line in `staging-api.log` | Hosting operator | Predated the `429cc09` / `d3756c0` restarts; all 4 indexes verified intact afterward. | Monitor `staging-api.log` only if any unexpected `503` recurs. |
| Firefox font probing warnings (`"Roboto"`, `"JetBrains Mono"`) | Frontend reviewer | Benign Enhanced Tracking Protection / fingerprinting warnings in DevTools; UI still usable. | Optional check later on CSS font-family name vs bundled `@fontsource-variable` family name. |
| `NS_BINDING_ABORTED` on duplicate `GET /api/health` | Frontend reviewer | Harmless cancelled request during load; subsequent `/api/health` returned `200`. | Optional cleanup only if noisy. |

## 5. Rollback & Recovery Procedure

1. Rollback targets on `origin/main`: `429cc09` (no static serving; remove `ZENITH_STATIC_DIR` from `staging.env` if rolling back to `429cc09` or `ab31a71`) or `ab31a71`.
2. Stop only the PID verified via `ps -ww -fp "$(cat ~/.config/zenith/staging-api.pid)"` (`Zenith/backend/server.js`), wait for port `20366` to clear, start detached via `nohup` using `~/.config/zenith/staging.env`, and confirm HTTP `200 ready` on `127.0.0.1:20366`, `https://zenith-staging.dcism.org`, `127.0.0.1:4300`, and `127.0.0.1:3000`.
3. Never commit `.env` files, URIs, tokens, or keys. This report contains no credentials or personal data.
