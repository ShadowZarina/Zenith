# P0 — Frontend shell implementation slices

> **Status:** Ready for implementation assignment. This is the fixture-backed frontend foundation. Visual assets and final presentation belong to Xiaohua.

> Frontend source paths are relative to `Zenith/frontend/`. Root workspace verification commands are documented under [B1 verification commands](../../../plans/backend/backend-persistence/phases/b1-backend-foundation/handoff.md#verification-commands).

Sources: [frontend shell plan](../../../plans/frontend/frontend-shell-plan.md), [roadmap](../../roadmap/roadmap.md), [P0 canvas handoff](handoff.md), [PRD](../../README.md), and [slice template](../../roadmap/slice-template.md).

## Common contract and boundaries

- Keep React with JavaScript/JSX, Bun, Tailwind and React Flow. Use simple in-memory React navigation state for P0, which works with the present single-page static hosting. Keep navigation centralized so URL routing can be added later if needed.
- The shell owns the active demo mode, selected universe/galaxy/system IDs and graph state indexed by system ID. Fixture records use stable IDs, display names and explicit parent IDs. Fixture graphs use the existing `{ stars, connections }` vocabulary and stable star/system IDs. The system selection determines which graph is rendered.
- The canvas accepts the selected graph, graph dispatch callback, current system identity, permission (`canEdit`) and navigation context through explicit props. The canvas owns transient selection, measurement, viewport, and connection mode state. Reset those when changing systems; keep each system's graph for the current browser session. Reload resets fixtures. No persistence or real API calls.
- Demo owner/viewer roles are clearly marked as simulated. The anonymous sandbox remains immediately usable. Viewers can navigate and inspect but cannot mutate the graph. Actual authorization arrives in later backend phases.
- Use clearly labeled, plain entity placeholders and the existing neutral treatments. No generated visual assets, branding, layout polish or design-system changes. Retain accessible text controls and focus feedback.

## Slice sequence

| Slice | Capability | Depends on | Type |
| --- | --- | --- | --- |
| P0.1.1 | Entry and hierarchy navigation with deterministic fixtures | Existing prototype | AFK |
| P0.2.1 | Persistent-in-session fixture graphs isolated by system | P0.1.1 | AFK |
| P0.3.1 | Mount the existing interactive canvas in the shell | P0.2.1 | AFK |
| P0.4.1 | Role-aware owner/viewer canvas behavior | P0.3.1 | AFK |
| P0.4.2 | Access, inspector and status placeholders | P0.1.1; integrate after P0.4.1 | AFK |
| P0.5.1 | Integrated shell and handoff | All prior slices | HITL for approval and verification |

P0.4.2 may be written in parallel with P0.2.1–P0.4.1 only if its new component file is isolated. P0.5.1 performs final composition. The other slices share shell or canvas entry points, so integrate them sequentially. Exact file ownership is listed below. Any additional shared file requires coordination with the implementation chat's integrator before editing.

## P0.1.1 — Open the shell and navigate the hierarchy

**Behavior:** A visitor opens Zenith and can enter a fixture universe, choose a galaxy, select a star system and return to the appropriate parent.

**Owned files:** `src/main.jsx`, `index.html`, new `src/app/App.jsx`, `src/app/navigation.js`, `src/app/navigation.test.js`, `src/app/demo-fixtures.js`, `src/app/HierarchyViews.jsx`, `src/app/shell.css`.

**Scope:** Render a simple entry, Universe, Galaxy and selected system destination with text placeholders. Provide at least two fixture galaxies and multiple systems (each galaxy has `General`); use IDs distinct across records. Implement valid navigation transitions in a small pure helper so tests cover hierarchy, fallback and back navigation. Update the document title to Zenith. Keep the existing canvas implementation reachable in the integrated P0.3.1 step.

**Acceptance criteria:**

- [ ] Entry offers an immediate sandbox route without requiring a key or backend.
- [ ] The Universe view shows galaxies only, a Galaxy view shows its own systems only, and a selected-system screen identifies the proper path.
- [ ] Back navigation and invalid selections return to an appropriate valid screen without leaking other systems into the selected hierarchy.
- [ ] Existing static Bun dev/build entry points remain usable, with no new routing package.

**Verification after approval:** `bun --no-env-file test Zenith/frontend/src/app/navigation.test.js`, `bun run build`. In the manual shell demo, navigate both galaxies and their systems and return through the path.

## P0.2.1 — Keep fixture graph drafts separate per star system

**Behavior:** A sandbox session stores independent graph drafts for all available systems, so navigating away and back preserves only that system's work.

**Owned files:** `src/app/demo-fixtures.js` (after P0.1.1), new `src/app/demo-graphs.js`, `src/app/demo-graphs.test.js`, `src/app/App.jsx` (sequential).

**Scope:** Reuse the existing fixture shape, with at least two distinct graphs and correctly assigned galaxy/system IDs. Introduce one small shell-owned reducer or equivalent state that routes graph actions to the selected system by ID. Use `graphReducer` and `canConnect` rather than cloning policy. Keep state and fixtures separate, avoid mutating fixture objects, and avoid sharing record references that would allow cross-system changes. Reset only on new sandbox session or page reload.

**Acceptance criteria:**

- [ ] Two systems contain distinct identifiable stars with correct parent IDs.
- [ ] Moving or connecting a star in system A changes only graph A and remains when A is opened again.
- [ ] Cross-system endpoints cannot create edges. Invalid system IDs cannot mutate another system.
- [ ] A fresh sandbox session returns to its original fixtures.

**Verification after approval:** `bun --no-env-file test Zenith/frontend/src/app/demo-graphs.test.js` plus the existing graph tests. Include targeted pure-state tests for switching systems, preserving edits and reset.

## P0.3.1 — Mount the existing interactive canvas

**Behavior:** The selected system displays its own functional canvas with drag, connect, optional edge metadata, deletion and constellation behavior.

**Owned files:** `src/features/canvas-prototype/CanvasPrototype.jsx`, `src/features/canvas-prototype/usePrototypeGraph.js`, `src/app/App.jsx`, `src/app/shell.css` (sequential). Existing graph policy and flow-node modules are read-only unless the integrator authorizes a focused regression fix.

**Scope:** Wire shell-controlled graph and dispatch into the canvas/hook. Replace static path/title/session text with selected context, keep the existing connection mechanics, and size the canvas inside the shell without nesting competing full-page layouts. Key the canvas's transient interaction state by system identity. Preserve graph state when changing screens. Keep React Flow geometry and center-anchor behavior intact.

**Acceptance criteria:**

- [ ] The selected system shows its expected graph, path and counts.
- [ ] Connect, move, edit edge metadata, delete and derive constellations behave as in the prototype.
- [ ] Changing systems clears stale local interaction state and shows a separate graph. Returning restores the prior draft.
- [ ] Canvas controls and container retain usable dimensions and support pan/zoom and keyboard controls.

**Verification after approval:** `bun run test:frontend`, `bun run build`. Manual interaction checks: connect two stars, move a star, set an edge label/tag, switch systems, return, remove an edge, and check no cross-system changes.

## P0.4.1 — Preview owner and viewer behavior

**Behavior:** A fixture-backed demo can show the same canvas as an editable owner or sandbox, and as a read-only viewer. This is a UI capability boundary for future server enforcement.

**Owned files:** `src/app/App.jsx`, `src/features/canvas-prototype/CanvasPrototype.jsx`, `usePrototypeGraph.js`, `StarNode.jsx`, `ConnectionEdge.jsx`, `EdgeQuickCard.jsx`, `canvas-context.js` (all paths under `src/features/canvas-prototype/` except `App.jsx`). New `src/app/demo-permissions.js` and `src/app/demo-permissions.test.js` if needed for shared role behavior.

**Scope:** Use an explicit demo mode/role and pass `canEdit` down to all graph mutation entry points. Viewers can select/inspect entries, pan and zoom but cannot move stars, begin/complete connections, save edge metadata or delete via buttons, context menus or keyboard. Guard dispatch as well as individual controls so an accidental event cannot mutate the viewer graph. Role/system switching clears pending connection and editing state.

**Acceptance criteria:**

- [ ] Demo owner and sandbox retain canvas editing behavior.
- [ ] Viewer mode disables dragging, connection creation and all deletion or metadata-save routes while keeping readable details and navigation.
- [ ] A direct UI dispatch in viewer mode cannot change a graph. Role preview is labeled simulated and stores no credentials.
- [ ] Switching roles clears in-progress edits and stale selection without changing persisted-in-session graph records.

**Verification after approval:** Run relevant app and graph tests. Manual checks must exercise mouse, keyboard, context menu, quick card and drag actions in both modes. Confirm viewer mutations fail and owner can still edit.

## P0.4.2 — Provide access and status placeholders

**Behavior:** Later feature agents can identify where to add room creation, join, recovery, owner access management, star details and save/live status.

**Owned files:** New `src/app/AccessPlaceholders.jsx`, `src/app/StatusPlaceholders.jsx` (isolated from shared `App.jsx`; P0.5.1 mounts them). Keep any needed styles local or ask the integrator to compose shell styles.

**Scope:** Create clearly labeled placeholder components with a simple props contract for active mode/role and contextual availability. Include entry create/join/recovery actions, owner-only sharing/recovery/deletion area, galaxy/system management slots, star inspector location, and distinct local demo versus future save/conflict/live feedback. Persistent actions are disabled or explicitly explain that their backend is pending. Maintain an obvious working sandbox entry. No fake sign-in, credentials, successful persistence, or simulated online connection claims.

**Acceptance criteria:**

- [ ] Entry controls identify create, join and recover without accepting or storing real keys.
- [ ] Owner-only controls are hidden or disabled for viewer previews, and decorative placeholders are distinguishable from interactive controls.
- [ ] The shell labels fixture data and session-only changes accurately, with clear future status/inspector slots.
- [ ] Components can be inserted without changing the graph or permission contract.

**Verification after approval:** Inspect the integrated entry and owner/viewer screens for visible labels, keyboard focus and accurate disabled states. Build the assembled application after P0.5.1.

## P0.5.1 — Integrate and hand off the shell

**Behavior:** The complete placeholder shell provides a demonstrable sandbox and stable frontend integration contract for backend phase B1/P1 and later frontend agents.

**Owned files:** `src/app/App.jsx`, `src/app/HierarchyViews.jsx`, `src/app/shell.css`, `docs/prd/phases/p0-frontend-shell/handoff.md` (new). Other slice files are read-only unless a reviewed integration fix explicitly needs them. Update planning status only with actual evidence; the orchestration chat owns the master roadmap.

**Scope:** Mount the access/status/inspector placeholders; verify composition by source inspection during implementation. Document actual exports, fixture model shape, graph/role state ownership, how to switch to a real data provider, demo flow, changed files and tests written. Send the integrated changes for independent code review. Keep the existing prototype regression tests in scope and explicitly flag any prior unchecked canvas behavior.

**Acceptance criteria:**

- [ ] Every earlier slice is represented in the integrated shell, and no backend or visual asset work was added.
- [ ] Handoff identifies the actual component boundaries, ownership contracts, file changes, pending checks and known risks.
- [ ] After explicit human approval, the targeted tests and build pass, and separately approved browser checks demonstrate the complete shell flow.

**Verification after approval:** `bun run test:frontend`, `bun run build`. Manual or separately approved browser demonstration: enter sandbox → open a galaxy → edit a system → switch system → return → preview viewer → return to editable mode. Check refresh resets fixtures and no frontend request claims to save server-side.

## Review and execution boundaries

All implementation agents write the planned tests but must **stop for human review** before executing tests, builds, lint/type checks, development servers or verification. Only the explicit user instruction **“Human review approved; run verification.”** authorizes those checks. Browser/E2E automation requires separate explicit approval. Keep implementation and review reports separate from observed verification results. Preserve the current working tree's unrelated changes and leave Git commits/pushes/deployment to separately authorized work.
