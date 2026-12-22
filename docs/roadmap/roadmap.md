# Zenith implementation roadmap

> **Status:** Proposed phase structure for review and subsequent slice breakdown. This is the orchestration and verification blueprint.

## Mission

Build a persistent, accountless Zenith universe that can be opened across devices, edited by its owner and viewed live by authorized guests. Begin with a functional frontend shell so each backend capability has a place to integrate and demonstrate its behavior. Home owns the functional and technical architecture. Xiaohua owns visual direction and the final frontend presentation.

## Planning documents

| Document | Role |
| --- | --- |
| [PRD](../prd/README.md) | Product behavior and agreed scope |
| [Backend and persistence plan](../backend-persistence/backend-persistence-plan.md) | Backend architecture, API/data contracts and backend phases |
| [Frontend shell plan](../frontend/frontend-shell-plan.md) | Initial application structure, navigation, fixture-backed placeholders and integration points |
| [P0 implementation slices](../phases/p0-frontend-shell/slices.md) | Delegation packets, dependencies, ownership and acceptance criteria for the shell |
| [B1 / P1 backend foundation slices](../phases/b1-backend-foundation/slices.md) | Proposed API, configuration, MongoDB and integration contracts |
| [B1 implementation handoff](../phases/b1-backend-foundation/handoff.md) | P0's actual integration interfaces and B1 continuation packet |
| [B2 / P2 universe access slices](../phases/b2-universe-access/slices.md) | Proposed credentials, scoped sessions and authorized reads |
| [B3 / P3 access lifecycle slices](../phases/b3-access-lifecycle/slices.md) | Proposed recovery, revocation and deletion handoff to B4 |
| [Frontend feature integration plan](../frontend/frontend-integration-plan.md) | Later frontend work incorporating backend capabilities |
| [DCISM deployment](../DCISM-DEPLOYMENT.md) | Local/staging/production configuration and hosting work |
| [Slice planning and handoff template](slice-template.md) | Format for individual implementation and review assignments |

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

Home refers to backend work assignments as B1–B7. These map to the existing roadmap phases P1–P7, including the frontend integration and staging interfaces in P5–P7. This orchestration conversation prepares B1/P1 to B3/P3. Home will arrange separate agents for B4/P4 onward.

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

**Recommended first stop for end-user testing: B5.** B1–B4 establish internal infrastructure and behavior. At B5, users can evaluate whether Zenith is useful for actual organization and relationship mapping. Pause for feedback before expanding live collaboration. Invite testers only after B3/B4 lifecycle and security checks, B5 integration, and approved HTTP staging readiness where the test uses hosted staging. Those staging checks are part of B7 and can be scheduled early for the B5 test. Use consenting testers and synthetic or non-sensitive examples. Capture task completion, access-key comprehension, saving/reopen confidence, and friction in navigation and graph editing. B6/B7 then provide a second product checkpoint for live viewing and release readiness.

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

Update these statuses with evidence as work progresses. The P0 implementation conversation produced code and a handoff, with review and verification pending. B1 has been dispatched to a separate implementation conversation. B2–B3 have draft slice packets for subsequent review and dispatch.

| Phase | Implementation | Independent review | Verification | Integration |
| --- | --- | --- | --- | --- |
| P0 | Code written | Pending | Pending | Pending |
| P1 | Dispatched | Pending | Pending | Pending |
| P2 | Pending | Pending | Pending | Pending |
| P3 | Pending | Pending | Pending | Pending |
| P4 | Pending | Pending | Pending | Pending |
| P5 | Pending | Pending | Pending | Pending |
| P6 | Pending | Pending | Pending | Pending |
| P7 | Pending | Pending | Pending | Pending |

Human review is mandatory before agent-run tests, builds, linting, development servers or other execution. Browser/E2E testing requires separate explicit approval. The exact instruction for general verification is **“Human review approved; run verification.”**
