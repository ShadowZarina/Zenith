# Zenith implementation roadmap

> **Status:** Phase structure and slice plans for review. This is the orchestration and verification blueprint.

## Mission

Build a persistent, accountless Zenith universe that can be opened across devices, edited by its owner and viewed live by authorized guests. Begin with a functional frontend shell so each backend capability has a place to integrate and demonstrate its behavior. Home owns the functional and technical architecture. Xiaohua owns visual direction and the final frontend presentation.

## Planning documents

| Document | Role |
| --- | --- |
| [PRD](../README.md) | Product behavior and agreed scope |
| [Backend and persistence plan](../../plans/backend/backend-persistence/backend-persistence-plan.md) | Backend architecture, API/data contracts and backend phases |
| [Frontend shell plan](../../plans/frontend/frontend-shell-plan.md) | Initial application structure, navigation, fixture-backed placeholders and integration points |
| P0 implementation slices (removed; shell code lives in `Zenith/frontend/`) | Historical shell delegation packet (archived/removed) |
| [B1 Backend foundation](../../plans/backend/backend-persistence/phases/b1-backend-foundation/slices.md) | Bun API, MongoDB and shared contracts |
| [B1 implementation handoff](../../plans/backend/backend-persistence/phases/b1-backend-foundation/handoff.md) | P0's actual integration interfaces and B1 continuation packet |
| [B2 Universe access](../../plans/backend/backend-persistence/phases/b2-universe-access/slices.md) | Credentials, scoped sessions and authorized reads |
| [B3 Access lifecycle](../../plans/backend/backend-persistence/phases/b3-access-lifecycle/slices.md) | Recovery, revocation and deletion |
| [B4 Graph persistence](../../plans/backend/backend-persistence/phases/b4-graph-persistence/slices.md) | Hierarchy, graph saves and revision conflicts |
| [B5 Frontend integration](../../plans/backend/backend-persistence/phases/b5-frontend-integration/slices.md) | Frontend integration and the first invited-user checkpoint |
| [B6 Live viewing](../../plans/backend/backend-persistence/phases/b6-live-viewing/slices.md) | Authenticated subscriptions, committed updates and reconnects |
| [B7 Staging acceptance](../../plans/backend/backend-persistence/phases/b7-staging-acceptance/slices.md) | DCISM readiness, two-device acceptance and handoff |
| [Frontend feature integration plan](../../plans/frontend/frontend-integration-plan.md) | Later frontend work incorporating backend capabilities |
| [DCISM staging quickstart](../../setup-and-deployment/DCISM-STAGING-QUICKSTART.md) | Staging startup, SSH tunnel, and local proxy workflow |
| [Slice planning and handoff template](slice-template.md) | Format for individual implementation and review assignments |
| [Domain glossary](../../references/domain-glossary.md) | Shared Zenith vocabulary and retired wording |

## Phase overview

Each phase is a capability boundary. Sub-segments are candidate work areas that will be decomposed into independently demonstrable slices. Exact slice dependencies, files, tests and agent assignments are established when a phase is prepared for implementation.

| Phase | Primary workstream | Outcome | Depends on |
| --- | --- | --- | --- |
| P0. Frontend shell | Frontend foundation | Navigate a fixture universe and reach the existing canvas inside the application shell | Existing canvas prototype |
| P1. Backend foundation | Backend | Establish Bun API, MongoDB connectivity and shared integration contracts | P0 shell interface agreed |
| P2. Universe access | Backend | Create a persistent universe and join with owner/viewer access keys | P1 |
| P3. Recovery and access lifecycle | Backend | Recover, revoke, rotate and delete safely | P2 |
| P4. Galaxy and graph persistence | Backend | Manage hierarchy, load/save graphs and reject invalid or stale writes | P1, P2 |
| P5. Frontend feature integration | Frontend | Complete create/join, browsing, graph editing and revision-aware autosave | P0; P2–P4 by feature |
| P6. WebSocket live viewing | Backend + frontend integration | One owner edits and authorized viewers see committed changes automatically | P3–P5 |
| P7. Staging integration and acceptance | Orchestration/verification + deployment | Confirm the complete two-device flow using the shared DCISM staging backend | P1–P6; hosting prerequisites |

Detailed frontend presentation and assets are a separate workstream led by Xiaohua. The shell and integration work use coarse labeled placeholders until her components and assets are available. MongoDB is required for persistent operation. Redis, editor sharing, CRDTs, simultaneous editing and offline synchronization remain later decisions.

## Dependency map

```mermaid
flowchart TD
    P0[Front-end shell] --> P1[Backend foundation]
    P0 --> P5[Front-end integration]
    P1 --> P2[Universe access]
    P2 --> P3[Recovery and lifecycle]
    P2 --> P4[Hierarchy and graph persistence]
    P2 --> P5
    P3 --> P5
    P4 --> P5
    P3 --> P6[WebSocket live viewing]
    P4 --> P6
    P5 --> P6
    P6 --> P7[Staging acceptance]
```

P0 is the first implementation assignment. P1 can be planned and its hosting feasibility investigated while the shell is being built. After the access contract is integrated, P3 and P4 can run in parallel with coordinated ownership of shared lifecycle logic. Universe deletion (P3.3) requires the agreed P4 record relationships and can be fully accepted once the hierarchy persistence exists. Frontend feature slices can be developed against agreed fixture contracts before the matching backend endpoints are available. Real integration and acceptance depend on those endpoints.

B1–B7 correspond to P1–P7. B5 is the frontend integration phase. B6 includes the viewer client and B7 coordinates staging acceptance. The phase plans define proposed assignments and dependencies. Home confirms ownership before dispatch.

## Phase-to-slice workflow

1. Review the phase and confirm its scope and exit demonstration.
2. Use `/breakdown-phase` where sub-segments need explicit dependencies, then `/to-slices` to describe demoable vertical assignments. The [slice template](slice-template.md) is the local handoff format. Use the canonical `.agent/templates/dependencies_template.yaml` for actual file-lock assignments.
3. Agree on API shapes, shared modules, expected behavior and agent ownership before allocating work. Assign one integrator to common files and contract changes.
4. Implementation agents deliver their assigned changes and a completion report. Independent reviewers inspect the changes and report findings. The orchestrator coordinates fixes and dependency order.
5. After human approval, execute the planned verification and record actual results. Integration and release work occur under the project's existing review and authorization gates.
6. Record the phase exit status and blockers in this roadmap. Verify the integrated behavior at the phase boundary before using it as a prerequisite for later phases.

## End-user testing checkpoints

| Checkpoint | Audience | What to evaluate |
| --- | --- | --- |
| After P0 | Home, Xiaohua, and optionally a few people using disposable fixtures | Can people navigate and understand making constellations? Test the interaction and identify confusing controls while the interface is still easy to change. |
| After B5 (first invited-user test) | A small group of intended users | A complete persistent workflow: create a universe, access it by key, create a galaxy/system, add and move stars, connect/delete links, save, reopen on another device, and share with a viewer. |
| After B6, integrated at B7 | Invited users on hosted staging | Test the same core journey and whether live viewing feels responsive, handles disconnections and reliably preserves access and data. |

**Recommended first stop for end-user testing: B5.** B1–B4 establish internal infrastructure and behavior. At B5, users can evaluate whether Zenith is useful for actual organization and relationship mapping. Pause for feedback before expanding live collaboration. Invite testers only after B3/B4 lifecycle and security checks, B5 integration, and approved HTTP staging readiness where the test uses hosted staging. Schedule B7.1.1 and B7.2.1 after the required implementation work and before the hosted B5 demonstration. Final B7 acceptance follows B6. Use consenting testers and synthetic or non-sensitive examples. Capture task completion, access-key comprehension, saving/reopen confidence, and friction in navigation and graph editing. B6/B7 then provide a second product checkpoint for live viewing and release readiness.

## Orchestration responsibilities

| Role | Responsibilities |
| --- | --- |
| Orchestration conversation | Maintain this roadmap and the approved slice packets, coordinate agents, reconcile contracts, review evidence and run explicitly authorized verification |
| Implementation agents | Implement their assigned slice inside its agreed scope and files, write tests where needed, report changes and remaining risks |
| Review agents | Independently inspect implementation against the slice plan, security requirements and integration contract, then report specific findings |
| Integration agent | Resolve approved integration changes, coordinate common files and ensure the assembled feature satisfies the shared contracts |
| Home | Approve product scope, slice allocation, code review and verification execution |
| Xiaohua | Approve and implement visual design, assets, component presentation and UX presentation refinements |

The orchestrator may use separate worktrees when explicitly authorized. Each implementation and review assignment should have a clear owner and integration base. Keep credentials, real user data and deployment access out of agent handoff packets.

## Progress tracking

The B2, B3 and B4 handoffs record the earlier backend checkpoints. Prior to B5 live frontend-to-backend wiring, the latest local suite passed **74 frontend tests across 14 files (587 assertions)** and **145 backend tests across 24 files (1,430 assertions)** (`bun run test && bun run build`, exit code 0). The [shared isolated MongoDB suite](../../plans/backend/backend-persistence/phases/b4-graph-persistence/handoff.md#isolated-mongodb-results) passed **6 tests with 100 assertions** on December 28, 2026; a re-run against real MongoDB 8.0.38 is planned after Priority 3 / B5 changes. Both earlier runs used in-process HTTP requests and simulated cookies.

Completed **Priority 1 and Priority 2 hardening rounds** (covered by the local suite above):
- Kept 1 standalone MongoDB 8.0.38 document per universe with `schemaVersion: 2`, field projections, and targeted atomic `updateOne` graph saves with growth-save `writeFence` serialization.
- Added optional persisted `star.color`, per-system autosave queue with `editVersions`, and `ConflictDialog` `serverFetchFailed` safety.
- Added session-first `#/u/...` deep-link boot, non-destructive `#` back navigation, `SharingDrawer` secret hygiene, frontend/backend validation parity, viewer-cap and rate-limit structured logs, and the simpler recovery rotation rule.

**Priority 3 Tier A hardening** (verified in the local suite above): Argon2id future-proofing, resilient deletion sweep, shutdown timeout, `universe_state` startup index check, sanitized 500/503 logs across all mounted routes, and the shared [domain glossary](../../references/domain-glossary.md).

| Phase | Implementation | Independent review | Verification | Integration |
| --- | --- | --- | --- | --- |
| P0 | Code written | Pending | Included in 74 frontend tests (14 files, 587 assertions) prior to B5 | Pending |
| P1 | Complete | Human review approved | 52 local (at B1) and 2 isolated MongoDB tests passed | Storage boundary verified on the test database |
| P2 | [Access routes implemented](../../plans/backend/backend-persistence/phases/b2-universe-access/handoff.md) | B2.1.1 and B2.4.1 approved | 104 local tests at B2; now in 145 backend tests (24 files, 1,430 assertions) | Isolated creation and key exchange passed (Dec 28, 2026). Proxy and browser checks pending |
| P3 | [Lifecycle routes implemented](../../plans/backend/backend-persistence/phases/b3-access-lifecycle/handoff.md) | Pending | 112 local tests at B3; now in 145 backend tests (24 files, 1,430 assertions) | Isolated recovery, revocation and deletion passed (Dec 28, 2026). Scheduled worker and B6 socket checks pending |
| P4 | [Hierarchy and graph routes implemented](../../plans/backend/backend-persistence/phases/b4-graph-persistence/handoff.md) | Pending | 124 local tests at B4; now in 145 backend tests (24 files, 1,430 assertions) | Isolated competing saves, reopening and cleanup resumption passed (Dec 28, 2026). Scheduled cleanup pending |
| P5 (B5) | Pending | Pending | Pending | Pending |
| P6 (B6) | Pending | Pending | Pending | Pending |
| P7 (B7) | Pending | Pending | Pending | Pending |

Human review is mandatory before agent-run tests, builds, linting, development servers or other execution. Browser/E2E testing requires separate explicit approval. The exact instruction for general verification is **“Human review approved; run verification.”**
