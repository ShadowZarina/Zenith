# Frontend feature integration plan

> **Status:** Proposed frontend workstream after P0. Design direction, locked libraries, and B1/B2/B4 contract checkpoints are now documented in [design-system-and-handoff.md](design-system-and-handoff.md) (reference mock: [zenith-hybrid/index.html](../../mocks/zenith-hybrid/index.html)). See the [B5 frontend slices](../backend/backend-persistence/phases/b5-frontend-integration/slices.md) and [B6 live viewing slices](../backend/backend-persistence/phases/b6-live-viewing/slices.md) for implementation order and acceptance checks.

## Goal

Replace the shell's labeled fixture actions with actual functionality while preserving its navigation, existing graph interaction and separable visual components.

## Candidate sub-segments

| ID | Frontend capability | Demonstration | Backend prerequisite |
| --- | --- | --- | --- |
| P5.1 | Create and join | Owner creates a universe, viewer joins with room code and key, sandbox remains accessible. | P2 universe and session contracts |
| P5.2 | Recovery and sharing controls | Owner saves a recovery credential, rotates viewer keys, recovers access and manages deletion. | P3 access lifecycle |
| P5.3 | Hierarchy and star-system navigation | Open real galaxies and systems, create a galaxy with `General`, navigate and load the correct graph. | P4 hierarchy API |
| P5.4 | Star and connection editing | Add, inspect, move and remove stars and connections through the canvas. Viewer mode has read-only interactions. | P4 graph contract |
| P5.5 | Autosave and conflict feedback | Completed edits update the server, saved and unsaved states are visible, stale saves preserve drafts and offer explicit resolution. | P4 revision-aware save API |
| P6-F.1 | Live viewer integration | Subscribe, handle revision events, fetch latest authorized graph and resynchronize after disconnect. | P6 WebSocket contract and P5 graph loads |

Frontend agents may start portions using fixture responses once the specific contract is fixed. End-to-end acceptance requires the matching backend capability. Real-time viewing integrates with the backend's committed revision feed, while owner writes continue through HTTP.

## Shared frontend boundaries

- Use one API client and a small session/access boundary. Keep credentials and database connection strings out of browser bundles. Use the agreed same-origin HTTP and WebSocket paths in all environments.
- Keep local graph drafts, committed revisions and view-only states distinct. A failed request must not silently become a successful demo save. Preserve the sandbox as a separately labeled mode.
- Use the same canvas components for edit and view modes. Viewer interaction restrictions are an additional UX layer on top of server-enforced access control.
- Let backend and frontend agents work separately by agreeing the data, error and event formats before dispatch. The integration owner handles shared composition and contract changes.
- Keep all product views visually simple until Xiaohua supplies the approved presentation. Use labeled placeholders or existing neutral components. Asset creation, design-system tokens, final visual polish and motion are owned by Xiaohua's separate frontend work.

## P5 exit criteria

- [ ] Owner and viewer can complete the agreed accountless access flow.
- [ ] A persistent system loads its saved graph and shows the correct role.
- [ ] Owner edits are saved automatically with explicit feedback and conflict handling.
- [ ] Viewer can load and explore the latest saved graph with read-only controls.
- [ ] Sandbox mode continues to work independently.

## P6 frontend exit criteria

- [ ] Viewer sees committed owner changes after WebSocket notifications without manually refreshing.
- [ ] Viewer reconnects and retrieves the latest authorized graph while retaining appropriate read-only controls.
- [ ] When viewer access is rotated, switched to public, revoked, or the universe is deleted, the viewer stops retrying, clears private state, and sees a clear access-ended modal right away.

See the [frontend shell plan](frontend-shell-plan.md), [backend and persistence plan](../backend/backend-persistence/backend-persistence-plan.md), [design guide](../../prd/design.md) and [roadmap](../../prd/roadmap/roadmap.md) for the governing boundaries.
