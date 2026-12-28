# B4 / P4 — Hierarchy and graph persistence

> **Status:** B4 hierarchy and graph routes are implemented. The [B4 handoff](handoff.md) covers the frontend contract, 124 local tests, 6 passing isolated MongoDB tests and remaining acceptance checks.

## Phase outcome

An owner creates a galaxy, opens a system, saves a graph and reopens it on another device. A viewer can read the same committed snapshot.

Use the [B1 contracts](../b1-backend-foundation/contracts.md#6-write-coordination-deletion-and-graph-saves-b3b4), [B2 access](../b2-universe-access/slices.md) and [B3 lifecycle](../b3-access-lifecycle/slices.md). Backend paths are relative to `Zenith/backend/`. Build each replacement from the authorized universe snapshot. Use the existing `db/universes.js` storage helpers and `graph/validate.js`. The integrator mounts routes in `http.js` and `server.js` only when their guards are ready. B4.3.1 and B4.4.1 ship together.

## Slice map

| Slice | Outcome | Depends on | Type |
| --- | --- | --- | --- |
| B4.1.1 | Create a galaxy with General | B2.4.2 and B1 storage | AFK |
| B4.2.1 | Create and list additional systems | B4.1.1 and B2.3.1 | AFK |
| B4.2.2 | Load an authorized system snapshot | B4.2.1 | AFK |
| B4.3.1 | Validate an owner’s graph draft | B4.2.2 and B2.4.1 | AFK |
| B4.4.1 | Commit a revision-aware save | B4.3.1 and B3.3.1 | AFK |
| B4.5.1 | Verify persistence and deletion | B4.1.1–B4.4.1 and B3.3.1 | HITL |

## B4.1.1 — Create a galaxy with General

**Dependencies and ownership** — B2.4.2 and B1 storage. Own `hierarchy/create-galaxy.js` and its tests.

Handle `POST /api/universes/:id/galaxies` for the owner. Validate the name, generate IDs and include the galaxy and its empty default system in one fenced replacement. Return the two public projections after acknowledgement.

**Acceptance criteria**

- [x] Every successful creation returns 201 with exactly one `General` system at revision zero.
- [x] A failed write leaves neither record behind. A stale fence requires fresh authorization before a bounded retry.
- [x] Viewers receive 403. Unrelated universe IDs receive 404. Capacity failures return `UNIVERSE_LIMIT`.

**Verification after approval** — Exercise successful creation, invalid names, concurrent creates and a failed replacement with a fake repository. Inspect the resulting hierarchy for orphaned or duplicate defaults.

## B4.2.1 — Create and list additional systems

**Dependencies and ownership** — B4.1.1 and B2.3.1. Own `hierarchy/create-system.js`, `hierarchy/read-hierarchy.js` and their tests. Coordinate the B2 universe-read handler with the integrator.

Create an empty non-default system with `POST /api/galaxies/:id/systems`. Resolve its parent from the authorized universe. Populate `GET /api/universes/:id` with projected galaxies and systems.

**Acceptance criteria**

- [x] An owner can create a second system while General remains the sole default.
- [x] Both roles see only the selected universe’s hierarchy. Responses omit graph data, credentials and grants.
- [x] Unknown or unrelated parents return 404. Invalid input and viewer writes leave the hierarchy intact.

**Verification after approval** — Create two galaxies and multiple systems. Compare owner and viewer results and attempt to use a galaxy ID from a second universe.

## B4.2.2 — Load an authorized system snapshot

**Dependencies and ownership** — B4.2.1. Own `graph/read-system.js` and its tests.

Serve `GET /api/systems/:id` by resolving the system and parent within the current grant’s universe. Return `projectSystemSnapshot` from one read.

**Acceptance criteria**

- [x] Both roles receive the same system, revision and canonical graph.
- [x] A missing or unrelated system returns 404. Invalid sessions return 401.
- [x] A newly created system opens with empty arrays and revision zero.

**Verification after approval** — Read empty and populated snapshots with owner, viewer and unrelated sessions. Check that private and transient fields stay out of the response.

## B4.3.1 — Validate an owner’s graph draft

**Dependencies and ownership** — B4.2.2 and B2.4.1. Own `graph/prepare-save.js` and its tests.

Prepare the `PUT /api/systems/:id/graph` request using the shared request guards and `validateGraphSave`. Derive parent IDs from the authorized system. Pass a canonical snapshot and the original expected revision to B4.4.1.

**Acceptance criteria**

- [x] A valid draft preserves stable IDs, positions, descriptions, tags and connection metadata.
- [x] Reject foreign parents, duplicate or reversed links, dangling endpoints, transient fields and oversized payloads before storage.
- [x] Removing a star succeeds only when the draft omits all incident links.

**Verification after approval** — Run graph and request tests with malformed JSON, invalid roles, mismatched parents and a complete star deletion. Assert zero writes for rejected inputs.

## B4.4.1 — Commit a revision-aware save

**Dependencies and ownership** — B4.3.1 and B3.3.1. Own `graph/save-system.js` and its tests. Provide an acknowledged-save hook for B6.2.1.

Compare the user’s expected revision with the authorized system. Replace only its graph and advance its revision through `commitUniverseMutation`. Reload and reauthorize after a fence miss. Keep the original expected revision on every retry.

**Acceptance criteria**

- [x] A successful save returns the committed snapshot and increments the revision once, even for an identical draft.
- [x] Competing saves from the same revision yield one success and an authorized 409 `REVISION_CONFLICT` with the current revision.
- [x] An unrelated mutation can trigger a bounded retry. Revocation or deletion blocks the stale write.
- [x] Only acknowledged saves reach the notification hook. Uncertain outcomes require a fresh read before another save.

**Verification after approval** — Simulate races on the same and different systems, logout during a save and a lost acknowledgement. Verify the original draft and other systems remain intact.

## B4.5.1 — Verify persistence and deletion

**Dependencies and ownership** — B4.1.1–B4.4.1 and B3.3.1. The integrator owns route composition, the isolated graph integration suite and the B3.3.2 deletion handoff.

Exercise the mounted HTTP path using disposable universes. Resume cleanup for a marked universe through the B3 worker and `completeUniverseDeletion`. Record the results for both phases.

**Acceptance criteria**

- [x] Reopening after a fresh session returns the saved graph and revision. A viewer can read it and cannot write it.
- [x] A stale save cannot overwrite a newer edit or recreate a deleted universe.
- [x] Direct cleanup removed the marked test universe. The post-run inspection found no remaining records.
- [x] The isolated test interrupted the first delete call, resumed cleanup through `resumeDeletions` and confirmed the sibling fixture survived.
- [ ] Verify scheduled cleanup after interruption on a running service.

**Verification after approval** — Run `bun --no-env-file scripts/workspace.js test:backend` from the repository root. With separate approval, run the isolated suite against `zenith_test_b1` via the [test tunnel](../../../../../setup-and-deployment/DCISM-MONGODB-SETUP.md). Control the save/deletion order and inspect the surviving fixture.

## Exit and handoff

Hand B5 the route examples, authorization errors, size limits and conflict behavior. Hand B6 the committed revision hook. Close B3.3.2 only after the combined deletion test passes.

Record changed files, interfaces, review findings, executed checks and outstanding risks in the phase handoff. The integrator owns shared entry points and the test runner. Follow the [slice template](../../../../../prd/roadmap/slice-template.md) for assignments. Stop after writing code and tests for human review. General execution requires **“Human review approved; run verification.”** Browser/E2E, database integration, remote operations and deployment require separate explicit approvals.
