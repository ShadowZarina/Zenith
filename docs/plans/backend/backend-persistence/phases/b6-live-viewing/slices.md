# B6 / P6 — WebSocket live viewing

> **Status:** Locked scope (2026-12-29) — see [implementation-spec.md](implementation-spec.md) for concrete limits (`512` global / `128` per universe / `8` per session / `4,096` byte frames / `60s` idle + auto-pings + `60s` expiry sweep), close codes (`4401` access ended, `4404` universe deleted), Lean B6 scope (Item 4 deferred), and local-bridge-now / DCISM-WSS-in-B7 split. File ownership is provisional. AFK means an agent can write the assigned changes independently. HITL requires human decisions or supervised checks.

## Phase outcome

A viewer sees an owner’s committed graph changes without refreshing. A disconnected viewer can catch up safely on reconnect.

Follow the [B1 event contract](../b1-backend-foundation/contracts.md#7-live-viewing-contract-b6), [B4 saves](../b4-graph-persistence/slices.md) and [B5 integration](../b5-frontend-integration/slices.md). Use a single Bun process. HTTP remains authoritative for graph reads and writes. The WebSocket carries subscription messages and revision notifications only. Backend paths are relative to `Zenith/backend/`. The frontend team owns P6-F.1.

## Slice map

| Slice | Outcome | Depends on | Type |
| --- | --- | --- | --- |
| B6.1.1 | Authenticate the WebSocket upgrade | B2.4.2 and agreed connection limits | AFK |
| B6.1.2 | Subscribe to one authorized system | B6.1.1 and B4.2.2 | AFK |
| B6.2.1 | Publish committed revisions | B6.1.2 and B4.4.1 | AFK |
| B6.3.1 | Close expired and revoked connections | B6.1.2, B6.2.1 and B3.4.1 | AFK |
| B6.3.2 | Forward upgrades in local development | B6.1.1 and B7.1.2 proxy requirements | AFK |
| P6-F.1 | Resynchronize the viewer after reconnect | B5.6.1, B6.1.2, B6.2.1 and B6.3.1 | AFK |
| B6.4.1 | Demonstrate live viewing across two sessions | B6.3.2, P6-F.1 and B6.3.1 | HITL |

## B6.1.1 — Authenticate the WebSocket upgrade

**Dependencies and ownership** — B2.4.2 and agreed connection limits. Own `live/upgrade.js` and its tests. The integrator owns Bun server configuration.

Validate `GET /api/live`, the exact allowed origin and the current session cookie before upgrade. Bind the connection to the verified universe and session. Set bounded connection, frame and idle limits with Home before dispatch.

**Acceptance criteria**

- [ ] An allowed origin with a current grant can connect. Missing, expired or revoked sessions are denied.
- [ ] Reject disallowed origins and credentials supplied in URLs. No token appears in the response or logs.
- [ ] Connection limits reject excess clients and release capacity on close.

**Verification after approval** — Use fake upgrade requests for both roles, cross-origin access, expired grants and capacity exhaustion. Confirm rejected requests never register a socket.

## B6.1.2 — Subscribe to one authorized system

**Dependencies and ownership** — B6.1.1 and B4.2.2. Own `live/subscriptions.js` and its tests.

Validate the bounded `subscribe` frame, recheck the session and resolve the system within its universe. Acknowledge with `subscribed` and replace the previous subscription only after authorization. Scope the registry by universe and system.

**Acceptance criteria**

- [ ] A second valid subscription stops delivery for the previous system.
- [ ] Unrelated systems and malformed frames return safe errors with no private data.
- [ ] A frame cannot mutate a graph or change the session role.

**Verification after approval** — Use two universes with overlapping system IDs. Switch subscriptions and send invalid, oversized and mutation frames. Inspect the registry after disconnect.

## B6.2.1 — Publish committed revisions

**Dependencies and ownership** — B6.1.2 and B4.4.1. Own `live/publish.js` and its tests. Coordinate the save hook with the B4 integrator.

Publish `systemUpdatedEvent` only after a visible, acknowledged save. Revalidate each recipient’s current grant and scope before delivering. Isolate delivery failures from the already committed HTTP result.

**Acceptance criteria**

- [ ] Only authorized subscribers to the changed system receive its universe ID, system ID and revision.
- [ ] Rejected, stale and uncertain saves emit nothing. No frame contains graph contents or credentials.
- [ ] A failed delivery leaves the saved revision intact and removes the failed connection.

**Verification after approval** — Use controlled save acknowledgements and fake sockets. Compare successful, conflicting and failed saves with the recorded events.

## B6.3.1 — Close expired and revoked connections

**Dependencies and ownership** — B6.1.2, B6.2.1 and B3.4.1. Own `live/lifecycle.js` and its tests. Coordinate access-change hooks with the B2/B3 integrator.

Close expired sockets even when idle. Handle logout, rotation, recovery and deletion by closing the affected grants and clearing timers and subscriptions. Recheck authority before later notifications.

**Acceptance criteria**

- [ ] Logging out one session leaves unrelated sessions connected. Rotation, switching to public read-only, and recovery invalidate only the affected roles.
- [ ] Deletion closes every socket for that universe. Expiry prevents further delivery even when no edit occurs.
- [ ] Close codes/reasons distinguish authorization termination cleanly (without leaking secrets or room existence) so P6-F.1 can show the instant access-ended modal instead of retrying blindly.
- [ ] Repeated disconnect and shutdown leave no stale subscriptions or timers.

**Verification after approval** — Advance a fake clock and invalidate grants while an event is pending. Check unrelated sessions and the registry after each change.

## B6.3.2 — Forward upgrades in local development

**Dependencies and ownership** — B6.1.1 and B7.1.2 proxy requirements. The development tooling owner handles `Zenith/frontend/scripts/dev.js`, the local proxy and its tests.

Forward `/api/live` through the staging API tunnel on port 4300. Preserve the browser origin and session cookie on the upstream upgrade. Keep Bun HMR separate and forward close and error signals in both directions.

**Acceptance criteria**

- [ ] A local viewer can connect through the same origin as its HTTP session.
- [ ] An unavailable tunnel gives a visible disconnected state and releases both ends of the connection.
- [ ] Hot reload and ordinary HTTP forwarding continue to work.

**Verification after approval** — Use a controlled loopback upstream and simulated upgrade failures. Check the HTTP proxy regression suite. Live DCISM forwarding requires separate approval.

## P6-F.1 — Resynchronize the viewer after reconnect

**Dependencies and ownership** — B5.6.1, B6.1.2, B6.2.1 and B6.3.1. The frontend owner handles `Zenith/frontend/src/api/`, viewer state and reconnect tests.

Subscribe before fetching the latest authorized snapshot. Track the highest announced revision for the active system. Refetch when a newer event arrives during a load. Reconnect with bounded backoff and stop on authorization failure.

**Key UX expectations (emphasized from B5 staging tests)**

- **No manual reload for viewers:** Committed owner edits arrive over `/api/live` as `system.updated` revision pings and automatically refetch the active system snapshot so viewers see updates without refreshing the page.
- **Instant kick-out modal on revoked / rotated / deleted access:** When the server closes a socket for logout, viewer key rotation, switching to public read-only, revocation, or universe deletion (or on an authorization failure during reload), stop reconnect retries immediately, wipe private cached state, return to Entry, and show a clear modal explaining: *"Your viewer access ended — it was rotated, revoked, or changed by the Editor (owner)."* (or a matching message when the universe was deleted). Do not leave stale graph content visible behind the modal.

**Acceptance criteria**

- [ ] A committed change appears without manual reload. Duplicate and older notifications never roll back the graph.
- [ ] A reconnect retrieves changes missed while offline. A late response from a previous system cannot replace the active selection.
- [ ] Revocation, rotation, mode change, or deletion ends retries immediately, clears private content, and displays the clear access-ended modal. A live update never overwrites an owner’s unsaved draft.

**Verification after approval** — Simulate event arrival during initial load, rapid revision changes, switching systems, reconnect and rejected authorization.

## B6.4.1 — Demonstrate live viewing across two sessions

**Dependencies and ownership** — B6.3.2, P6-F.1 and B6.3.1. The integration owner coordinates backend, frontend and live-view checks.

Connect one owner and one viewer with independent sessions. Observe a save, a conflict, a disconnect and reconnect, then revoke the viewer. Record the revision sequence and visible outcome.

**Acceptance criteria**

- [ ] The viewer reaches the latest committed revision and cannot edit.
- [ ] A failed save produces no update. Disconnecting and reconnecting catches up without a manual refresh.
- [ ] Revocation stops delivery and prevents renewed access.

**Verification after approval** — Run the approved backend and frontend unit suites through `scripts/workspace.js`. Obtain separate browser and environment approval for the two-client demonstration. Leave hosted acceptance to B7.

## Deferred feature candidate from B5 UX testing (Item 4)

Recorded from `docs/scratch.txt` and `docs/plans/frontend/scratch-fixes-plan.md` (2026-12-29) for scoping when B6 planning opens — **not yet part of the approved B6.1–B6.4 slice contracts above**:

- **Accountless session display names (`[Adjective] [Noun]` + color dot):** Generate safe, server-assigned display names from curated wordlists on each 7-day browser session grant (and client-side in sandbox) so people in the same universe can tell sessions apart. Expose only the caller's own name (or explicit non-sensitive presence labels) to stay aligned with `docs/decisions/2026-12-29-honest-live-mode-ui.md` — never expose other sessions' tokens, keys, or raw grant lists.
- **Live "who is moving that thing" editing pill:** Requires widening B6's current committed-revision-only WebSocket contract (`GET /api/live`) to carry throttled, in-memory-only ephemeral presence frames (e.g., `star.moving` / `star.editing`, auto-cleared on release, disconnect, or timeout; never persisted to MongoDB).
- **Current architectural notes to decide during B6 scoping:**
  - Only the `owner` role can edit today (`viewer` is read-only; multiple tabs/devices can open the same owner key).
  - Outer galaxy and star system card positions live only in per-device `localStorage` (`zenith.cosmos-layout.v1:<universeId>`), not MongoDB — only **star** positions inside a star system are shared.
  - Re-check `docs/plans/backend/backend-persistence/phases/b1-backend-foundation/contracts.md` and `docs/references/domain-glossary.md` before adding presence frames or display names to the contract.

## Exit and handoff

Hand B7 the upgrade and proxy requirements, actual connection limits, revision evidence and unresolved hosting questions. Record whether the demonstration used local or hosted endpoints.

Record changed files, interfaces, review findings, executed checks and outstanding risks in the phase handoff. The integrator owns shared entry points and the test runner. Follow the [slice template](../../../../../prd/roadmap/slice-template.md) for assignments. Stop after writing code and tests for human review. General execution requires **“Human review approved; run verification.”** Browser/E2E, database integration, remote operations and deployment require separate explicit approvals.
