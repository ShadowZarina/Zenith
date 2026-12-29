# B7 / P7 — Staging integration and acceptance

> **Status:** Proposed slices for review. File ownership is provisional. AFK means an agent can write the assigned changes independently. HITL requires human decisions or supervised checks.

## Phase outcome

Confirm that local development and hosted staging use the same DCISM backend. Demonstrate a complete two-device workflow and record the evidence for a release decision.

Use the [staging quickstart](../../../../../setup-and-deployment/DCISM-STAGING-QUICKSTART.md), [restart runbook](../../../../../setup-and-deployment/DCISM-STAGING-RESTART-RUNBOOK.md) and [MongoDB setup](../../../../../setup-and-deployment/DCISM-MONGODB-SETUP.md). The earlier health-only checks establish a baseline. Recheck the actual release candidate. The deployment operator owns remote changes. Home approves the target, test data and each verification activity. B7.1 can start early. B7.2.1 follows B5 implementation and precedes the hosted B5.6.1 demonstration. B7.2.2 follows B6. Final acceptance needs B1–B6.

## Slice map

| Slice | Outcome | Depends on | Type |
| --- | --- | --- | --- |
| B7.1.1 | Confirm HTTP and database readiness | B1 and an approved staging target | HITL |
| B7.1.2 | Establish WebSocket hosting requirements | B7.1.1 and the B1 live contract | HITL |
| B7.2.1 | Connect hosted and local clients over HTTP | B7.1.1, B3.4.1, B4.5.1 and B5.1.1–B5.5.1 plus B5.2.2 | HITL |
| B7.2.2 | Verify live upgrades through both routes | B7.1.2, B7.2.1 and B6.4.1 | HITL |
| B7.3.1 | Verify ownership and access lifecycle | B7.2.1 and B5.6.1 | HITL |
| B7.3.2 | Verify persistence, conflicts and live recovery | B7.2.2 and B7.3.1 | HITL |
| B7.4.1 | Record the release decision and remaining risks | B7.3.1 and B7.3.2, including any blocked results | HITL |

## B7.1.1 — Confirm HTTP and database readiness

**Dependencies and ownership** — B1 and an approved staging target. The operator owns the staging environment. The reviewer records results in the B7 handoff.

Confirm the Custom App checkout, revision, Bun version, loopback port 20366, private configuration and separate staging database. Review existing records and index compatibility before any bootstrap. Check public HTTPS, the API tunnel on 4300 and the local proxy on 3000.

**Acceptance criteria**

- [ ] The intended revision answers all three health requests with HTTP 200 and `ready`.
- [ ] The staging process uses its own credentials and database. Test and production remain isolated.
- [ ] The operator can recover a stopped process using the documented procedure. Record whether automatic restart is available.

**Verification after approval** — With separate remote approval, use the quickstart probes and record the target revision and timestamps. Keep credentials out of evidence. Require separate database approval for index inspection or initialization.

## B7.1.2 — Establish WebSocket hosting requirements

**Dependencies and ownership** — B7.1.1 and the B1 live contract. The hosting operator and B6 integrator own the proxy requirements and fallback decision.

Confirm whether the Custom App forwards WebSocket upgrades, origin and cookies on `/api/live`. Establish the public WSS route, local tunnel path and idle timeout. Document any provider restrictions before B6.3.2.

**Acceptance criteria**

- [ ] The deployment notes identify both routes, their trust boundaries and the expected upgrade behavior.
- [ ] Missing support or an unknown timeout has an owner and a follow-up check. A successful HTTP ping alone leaves WSS unverified.

**Verification after approval** — Inspect approved hosting settings and record the provider evidence. Reserve the live upgrade check for B7.2.2 when the endpoint exists.

## B7.2.1 — Connect hosted and local clients over HTTP

**Dependencies and ownership** — B7.1.1, B3.4.1, B4.5.1 and the B5 implementation slices. The deployment integrator owns the staging release and static asset routing.

Prepare a reviewed build and explicit routing for the generated frontend and API. Serve only the built assets. Use the local HMR proxy and public HTTPS against the same staging backend. This checkpoint supports the first B5 invited-user test.

**Acceptance criteria**

- [ ] Both clients load the approved frontend and can open the same disposable universe with independent sessions.
- [ ] An owner save from one client is visible after a fresh read from the other. Role checks and secure cookie behavior hold on both origins.
- [ ] A failed request shows a real error. Source files and environment files are inaccessible through public routes.

**Verification after approval** — With separate release and browser approvals, compare the two clients using synthetic data. Record the frontend and backend revisions, response status and saved graph revision.

## B7.2.2 — Verify live upgrades through both routes

**Dependencies and ownership** — B7.1.2, B7.2.1 and B6.4.1. The operator and live-view integrator own the approved staging candidate and proxy checks.

Check the public WSS upgrade and the local development upgrade through the SSH tunnel. Use valid and invalid sessions. Compare the committed revision observed on each path.

**Acceptance criteria**

- [ ] Both paths deliver authorized revision events for the same system. Rejected origins and expired sessions receive no data.
- [ ] A dropped tunnel or idle connection has a visible recovery path. Reconnect retrieves the current graph.
- [ ] A blocked upgrade is documented with the affected route and the provider decision needed for acceptance.

**Verification after approval** — With separate remote and browser approval, observe the handshake, scoped event and recovery on both paths. Record sanitized status and timing only.

## B7.3.1 — Verify ownership and access lifecycle

**Dependencies and ownership** — B7.2.1 and B5.6.1. The acceptance lead coordinates two consenting testers and disposable rooms.

Create separate rooms for password and code recovery. Join with an owner and a viewer. Test invalid credentials, recovery, logout, rotation, revocation and deletion. Keep the live demonstration room separate.

**Acceptance criteria**

- [ ] The old owner key and sessions fail after recovery. A used recovery code cannot be replayed.
- [ ] A rotated or revoked viewer loses access. Unauthorized writes and cross-room reads fail safely.
- [ ] Owner deletion closes access and cleanup can finish without affecting the other room.

**Verification after approval** — Obtain explicit E2E and staging authorization. Use synthetic credentials, separate browser profiles and approved disposable data. Record the expected and observed outcome for each role.

## B7.3.2 — Verify persistence, conflicts and live recovery

**Dependencies and ownership** — B7.2.2 and B7.3.1. The acceptance lead and frontend reviewer own the two-device demonstration.

Create a galaxy and another system. Add, move and remove stars, edit links and reopen the graph. Race two owner sessions from one revision. Observe the viewer through a disconnect, reconnect and revocation.

**Acceptance criteria**

- [ ] Saved changes survive reopening. Removing a star removes its links. The stale owner retains the draft and sees the current revision.
- [ ] The viewer sees committed changes without refreshing and receives no event for rejected writes. Reconnect catches up to the latest revision.
- [ ] The viewer cannot write. Revocation ends delivery. Record observed save-to-display latency and the number of samples.

**Verification after approval** — With separate E2E and staging approval, capture sanitized revision sequences and elapsed times from both devices. Record failures and user feedback. Use an agreed latency target if one exists.

## B7.4.1 — Record the release decision and remaining risks

**Dependencies and ownership** — B7.3.1 and B7.3.2, including any blocked results. The orchestration owner prepares `handoff.md` in this phase folder. Home decides readiness.

Reconcile review findings, the approved candidate, environment checks, user feedback and cleanup evidence. Record the rollback revision and the operator’s recovery procedure.

**Acceptance criteria**

- [ ] The report identifies exact revisions, environments, test dates and pass, fail, blocked or skipped outcomes.
- [ ] Every unresolved issue has an owner, impact and next check. Missing evidence remains visible.
- [ ] The report states whether staging is ready and records Home’s decision. Production promotion has its own approval.

**Verification after approval** — Review the evidence against the [roadmap](../../../../../prd/roadmap/roadmap.md) and the phase exit criteria. Confirm that the report contains no keys, tokens or personal data.

## Exit and handoff

B7 closes the planned sequence. Complete acceptance requires the real two-device workflow, protected access, durable saves, live updates and reconnects. A blocked hosting capability keeps the affected acceptance criterion open. Record the decision and outstanding work in the roadmap.

Record changed files, interfaces, review findings, executed checks and outstanding risks in the phase handoff. The integrator owns shared entry points and the test runner. Follow the [slice template](../../../../../prd/roadmap/slice-template.md) for assignments. Stop after writing code and tests for human review. General execution requires **“Human review approved; run verification.”** Browser/E2E, database integration, remote operations and deployment require separate explicit approvals.
