# B4 graph persistence handoff

The mounted HTTP handlers cover the [B1 hierarchy and graph contract](../b1-backend-foundation/contracts.md#6-write-coordination-deletion-and-graph-saves-b3b4). The [B2 handoff](../b2-universe-access/handoff.md) covers sessions and the [B3 handoff](../b3-access-lifecycle/handoff.md) covers recovery, sharing and deletion.

## Frontend integration

Use the server's IDs and scoped cookie on each request. Mutations require `X-Zenith-Request: 1` and the configured exact browser origin.

| Route | Input | Success data |
| --- | --- | --- |
| `GET /api/universes/:id` | Cookie | `{ universe, role, permissions, galaxies, systems }` with public metadata |
| `POST /api/universes/:id/galaxies` | `{ name }` | 201 with `{ galaxy, system }` and one default General system |
| `POST /api/galaxies/:id/systems` | `{ name }` | 201 with `{ system }` for a non-default system |
| `GET /api/systems/:id` | Cookie | `{ system, revision, graph: { stars, connections } }` |
| `PUT /api/systems/:id/graph` | `{ expectedRevision, stars, connections }` | 200 with the committed snapshot and new revision |

A new universe starts empty. A new system opens at revision zero with empty arrays. Names are trimmed, nonempty and at most 120 UTF-16 code units. Hierarchy creation accepts up to 1 KiB of JSON. The graph request limit is 1 MiB. The aggregate allows 16 galaxies, 64 systems, 500 stars and 2,000 connections per system, subject to the 12 MiB universe budget.

Submit the full canonical graph for the selected system. Preserve stable IDs, derive parent IDs from the authorized system, and omit canvas-only state. A successful save advances the revision by one, including an identical snapshot. For 409 `REVISION_CONFLICT`, preserve the local draft and reload the current snapshot using the reported `details.currentRevision` as a hint. Reconcile an uncertain save with a fresh read before retrying. A 409 `UNIVERSE_LIMIT` leaves the current draft available for editing.

Owners can write. Viewers can read the same committed graph. Invalid sessions return 401, viewer writes return 403, and missing or unrelated targets return 404. Invalid graph fields return 400 `INVALID_GRAPH` and excessive payloads return 413. The [B1 graph example](../b1-backend-foundation/contracts.md#snapshot-validation) lists the allowed fields.

## Implementation and verification

`hierarchy/create-galaxy.js` commits a galaxy and its General system in one replacement. `hierarchy/create-system.js` adds a non-default system under an authorized parent. `hierarchy/read-hierarchy.js` projects public metadata and verifies system membership.

`graph/prepare-save.js` resolves the parent from the authorized snapshot, validates the draft and checks the original expected revision on every retry. `graph/save-system.js` commits through the B2 repository. The optional `onSystemUpdated` callback on `createApiHandler` receives `{ type: "system.updated", universeId, systemId, revision }` only after an acknowledged save. B6 owns delivery and subscription checks.

Bun 1.4.5 passed **26 targeted hierarchy, graph, request-security and read tests with 514 assertions**. The first attempt exposed reused request bodies in two test fixtures. Fresh requests fixed the failures. All seven mounted API tests passed with 75 assertions. The final `bun --no-env-file scripts/workspace.js test:backend` run passed **124 tests with 1,221 assertions across 23 files**.

The mounted tests used in-memory collections and simulated cookies. A fresh owner and viewer saw the saved graph. A viewer write failed. Same-revision saves yielded one success and one conflict. An interrupted cleanup resumed, and a save that lost to deletion could neither commit nor recreate the universe. A second universe remained accessible.

## Isolated MongoDB results

On December 28, 2026 (Philippine time), the [isolated MongoDB suite](../../../../../../Zenith/backend/testing/mongodb.integration.test.js) passed **6 tests with 100 assertions and zero failures**. The [B2 report](../b2-universe-access/handoff.md#isolated-mongodb-results) records the command and target checks.

The HTTP case returned 403 for a viewer save. Two owner saves from revision zero produced one 200 and one 409. A fresh owner session and the viewer both reopened the stored graph at revision one with the expected star. After viewer revocation and owner deletion, the old sessions received 401. Direct cleanup removed the marked fixture. The separate storage case rejected stale replacements after the deletion marker and after removal. The final inspection found zero remaining universe records and five indexes, with no TTL indexes.

The interrupted cleanup case created a galaxy and its General system via HTTP. After owner deletion, the test simulated an interruption at the first delete call. MongoDB retained the `deleting` marker, galaxy and system with no active grants. The old owner received 401. A fresh `resumeDeletions` pass removed the marked universe and a second pass completed safely. The sibling fixture remained active until its teardown. The independent post-run check confirmed zero fixtures and zero other records.

## Pending acceptance

The isolated cleanup test called the worker function directly. The in-memory HTTP tests covered a save paused during deletion. Scheduled cleanup on a running service, independent review and hosted proxy checks remain open. See [B4.5.1](slices.md#b451--verify-persistence-and-deletion) and [B7 staging acceptance](../b7-staging-acceptance/slices.md).

The next frontend work is [B5](../b5-frontend-integration/slices.md). Connect the live access, lifecycle, hierarchy and graph adapters, then verify the persistent two-device journey with the approved staging target. The [roadmap](../../../../../prd/roadmap/roadmap.md) places invited-user testing after B5.
