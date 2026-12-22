# B3 / P3 — Recovery and access lifecycle slices

> **Status:** Proposed implementation packets. Dispatch after B2 access/session contracts are integrated. Universe deletion requires coordination with B4 and cannot be fully verified until real hierarchy records exist.

> Source paths beginning with `backend/` are relative to the repository's `Zenith/` application directory.

Sources: [backend plan](../../backend-persistence/backend-persistence-plan.md), [PRD recovery decisions](../../prd/README.md), [B1 slices](../b1-backend-foundation/slices.md), [B2 slices](../b2-universe-access/slices.md), and [roadmap](../../roadmap/roadmap.md).

## Phase outcome

Owners recover access, rotate or revoke sharing keys and delete their universe. The system reliably rejects revoked, expired or superseded sessions. Durable universes remain available until an owner explicitly deletes them. P5 adds the actual frontend controls, and B6 enforces the same rules for live sockets.

## Contract to preserve

- Use the B2 room code and credential model. The recommended recovery method is a high-entropy, single-use code securely stored by the owner at creation. The other supported method is a separately configured recovery password. Recovery uses a previously established credential and does not depend on email or accounts.
- Change recovery verifier and owner credential version atomically in the universe record. A consumed one-time code cannot be accepted again, including concurrent attempts. Owner recovery issues replacement owner and recovery credentials with a new owner session when appropriate. Older owner keys and sessions become invalid.
- Owner-managed viewer-key rotation/revocation affects viewer privileges only. Every authorization check remains scoped to the correct universe and credential version. Later sockets must revalidate or be closed on revocation.
- Agree a concrete lifecycle state machine with B4. An owner-initiated deletion permanently prevents further access and new writes before the associated graph data is cleaned up. The operation must be recoverable/retry-safe if cleanup is interrupted. No automatic expiry of durable universes.

## Slice map

| Slice | Outcome | Dependencies | Type |
| --- | --- | --- | --- |
| B3.1.1 | Atomic owner recovery grant and credential rotation | B2 credentials and repository/session contracts | AFK |
| B3.1.2 | Recovery endpoint and replacement session | B3.1.1, B2 protections | AFK |
| B3.2.1 | Owner-controlled access-key rotation/revocation | B2 authorization and credential contract | AFK |
| B3.3.1 | Delete lifecycle gate and durable cleanup boundary | B2; agreed B4 lifecycle/model contract | AFK code / HITL deletion acceptance |
| B3.3.2 | Coordinated hierarchy cleanup and write exclusion | B3.3.1 and B4 hierarchy/persistence contract | HANDOFF to B4 agent / HITL verification |
| B3.4.1 | Lifecycle integration, security review and handoff | B3.1–B3.3; B4 for full deletion acceptance | HITL verification |

B3.1.1 and B3.2.1 can be authored separately after B2 is integrated if the repository's atomic credential operations are assigned to one integrator. The B3.3.2 cleanup integration belongs to the B4 implementation agent because it depends on the concrete graph/hierarchy implementation. B3's review report must explicitly distinguish lifecycle-gate completion from full universe deletion acceptance. The B6 agent owns open-socket implementation and verification against these lifecycle rules.

## B3.1.1 — Recover owner access atomically

**Behavior:** The owner can recover access using their configured password or generated single-use recovery code, and previous owner credentials no longer grant access.

**Proposed ownership:** `backend/access/recovery-service.js`, `backend/access/recovery-service.test.js`. Integrator owns any needed credential-CAS operation in the common universe repository.

**Scope:** Verify a previously configured recovery credential, then perform a conditional atomic universe update tied to the expected credential version/verifier. Consume a generated code exactly once; rotate owner credentials and the recovery credential as required. Produce replacement credentials without storing plaintext. Prevent recovery of a deleted or deleting universe. Agree behavior for password-mode recovery and replacement/reconfirmation before dispatch.

**Acceptance criteria:**

- [ ] Both approved recovery modes can restore owner access, with a distinct replacement recovery credential and owner key.
- [ ] A single-use recovery code cannot be replayed, including concurrent valid attempts. An outdated verifier/version cannot authorize rotation.
- [ ] Previous owner keys and sessions fail access following successful recovery. Viewer access remains according to its existing policy.
- [ ] Invalid credentials or unavailable universes fail with no partial credential rotation or private disclosure.

**Verification after approval:** Targeted recovery service tests and approved isolated MongoDB concurrent-update tests. Record that only one same-code attempt succeeds and prior owner access fails.

## B3.1.2 — Expose the recovery endpoint

**Behavior:** An unauthenticated owner who knows the room code and recovery credential can recover and receive a new owner session securely.

**Proposed ownership:** `backend/access/recover.js`, `backend/access/recover.test.js`; integrator mounts `POST /api/universes/recovery`.

**Scope:** Call the recovery service through the B2 public request protections. Return replacement credentials only in the issuance response and create a fresh scoped owner session. Define an interruption/failure response that avoids silently claiming recovery succeeded or reusing a consumed code. Keep credentials out of caches, URLs and logs. Recovery works without an existing session.

**Acceptance criteria:**

- [ ] Valid recovery returns the agreed one-time credential response and fresh owner session.
- [ ] Invalid/replayed attempts receive neutral errors and are throttled through B2's common protection.
- [ ] Recovery responses and operational logging do not expose verifiers or unrelated universe data.

**Verification after approval:** Recovery HTTP tests using the actual B2 session contract. Confirm correct session issuance, invalid prior access and failed/repeated recovery handling.

## B3.2.1 — Rotate or revoke sharing access

**Behavior:** An owner can change or revoke a viewer access key and previously granted viewer access is rejected.

**Proposed ownership:** `backend/access/sharing.js`, `backend/access/sharing.test.js`. Integrator owns shared universe credential update operations and route registration.

**Scope:** Implement the agreed owner-only key-rotation/revocation endpoint. Atomically change the appropriate role version/verifier. Support distinct owner and viewer credential actions where specified by the approved B1 contract. Ensure affected session checks fail immediately on reauthorization. Document the revocation signal or lookup contract B6 will use for active sockets.

**Acceptance criteria:**

- [ ] Owners may rotate/revoke the designated credentials for their own universe; viewers and unrelated owners may not.
- [ ] Revoked keys and stale-version sessions fail future authorization, even if stored session documents still exist.
- [ ] Rotating viewer access leaves unrelated owner access intact; issued new keys appear only in the explicit rotation response.

**Verification after approval:** Targeted sharing and authorization tests. Use separate owner/viewer sessions before and after rotation; confirm unrelated universe access is unaffected.

## B3.3.1 — Establish the universe deletion lifecycle gate

**Behavior:** An explicitly authorized owner can begin deletion; the lifecycle state then denies new access and writes and provides a durable cleanup boundary.

**Proposed ownership:** `backend/universes/deletion-service.js`, `backend/universes/deletion-service.test.js`; integrator coordinates authorization and universe repository changes.

**Scope:** Finalize the lifecycle state transition, expected revision/version checks, revocation behavior and idempotent cleanup contract. The design should permit authorized deletion only, stop new operations immediately and handle ongoing operations consistently. Establish the B4 interface for graph/hierarchy cleanup and write exclusion, including whether deployment supports multi-document transactions or an alternative recoverable strategy. Do not expose a successful full-delete response until the required cleanup implementation is integrated. No destructive database commands on real data as part of this assignment.

**Acceptance criteria:**

- [ ] Only an owner of the target universe may initiate deletion. Other roles/universes are rejected.
- [ ] Lifecycle transition reliably revokes access and rejects new operations; deleting and deleted states cannot be recovered as active rooms.
- [ ] Cleanup continuation and write-exclusion contract are defined, retry-safe and available to B4.

**Verification after approval:** Pure lifecycle/authorization tests and approved isolated database state-transition tests. Full deletion acceptance stays pending until B3.3.2.

## B3.3.2 — Handoff to B4 for full hierarchy deletion

**Behavior:** After B4 persistence exists, deletion makes every linked galaxy/star system inaccessible and cleans up the associated data without allowing in-flight graph writes to recreate it.

**Ownership:** B4 graph/hierarchy implementation and B3/B4 integration agent. Exact files assigned by B4's slice plan using B3.3.1's established lifecycle contract.

**Acceptance criteria:**

- [ ] An owner-initiated deletion reliably excludes future commits and reconciles in-flight operations.
- [ ] Associated hierarchy, graph and session data are cleaned up according to the agreed lifecycle policy. Interrupted cleanup can resume safely.
- [ ] A deleted universe cannot be reopened or recovered by a previously valid credential.

**Verification after approval:** Use an isolated test universe with galaxies, star systems, active owner/viewer sessions and a controlled in-flight save. Verify deletion and retry/concurrency behavior. No user data or hosted production operations.

## B3.4.1 — Integrate, review and hand off

**Proposed ownership:** designated integrator for route composition, lifecycle test fixtures and `docs/phases/b3-access-lifecycle/handoff.md`.

**Acceptance criteria:**

- [ ] Independent review examines recovery replay protection, atomic credential updates, session expiry/revocation, authorization and the universe deletion/write-exclusion contract.
- [ ] Handoff documents the actual lifecycle and authorization interfaces for B4, B5 and B6 consumers.
- [ ] Approved tests record successful recovery/rotation behavior and clearly separate B4-dependent deletion and B6-dependent open-socket verification.

**Verification after approval:** Run the recovery, sharing, authorization and deletion lifecycle tests in a properly isolated environment. Record B4/B6 integration prerequisites as pending until their specific acceptance scenarios pass.

## Execution boundary

These packets are proposed for later allocation. No phase is considered fully verified from implementation or a written test alone. Follow the existing human-review gate, obtain explicit approval for verification, and reserve browser/remote execution for separately authorized checks.
