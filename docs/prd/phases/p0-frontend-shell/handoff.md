# P0 frontend shell implementation handoff

> The source paths in this historical handoff are relative to `Zenith/frontend/`. Use the [B1 verification commands](../../../plans/backend/backend-persistence/phases/b1-backend-foundation/handoff.md#verification-commands) for future approved checks. Earlier verification results are recorded in the [B1 handoff](../../../plans/backend/backend-persistence/phases/b1-backend-foundation/handoff.md).

**Status:** P0.1.1–P0.5.1 code and planned pure-state tests written. Independent code review, test execution, build and browser acceptance are pending. The source implementation is in the current local checkout.

The approved [slice packet](slices.md), [shell plan](../../../plans/frontend/frontend-shell-plan.md), and [canvas implementation](../../../../Zenith/frontend/src/features/canvas-prototype/CanvasPrototype.jsx) govern this work. The master roadmap and backend phase packets are owned by the orchestration conversation.

## Demo flow

1. Open Zenith and select **Enter sandbox**. Create, join and recovery controls show future access actions as disabled placeholders.
2. Open either `School organizations` or `Personal networks`. Each galaxy contains its own `General` system and one additional system.
3. Open a system, select a star, use Connect to choose another star, and optionally save the new link name and tags. Move a star, then use the parent back button to open a different system.
4. Return to the first system. Its draft should contain the previous edits. Every system is initialized independently.
5. Switch between Sandbox, Simulated owner and Simulated viewer using the header. The graph draft should remain the same, and the canvas's transient state should reset. Viewer can inspect stars and link details and navigate the canvas. Owner access controls are visible on the universe screen in the simulated owner mode.
6. Navigate back to the entry and enter a new sandbox, or reload the page, to reset the fixtures.

The shell uses neutral functional placeholders and existing canvas controls. The owner and viewer previews are local simulated modes and accept no access credentials.

## State and integration interfaces

| Module | Exports and responsibility |
| --- | --- |
| `src/app/App.jsx` | `App()` mounts the entry, universe, galaxy and system views. Holds one session reducer and passes the selected graph, mode-derived capability and context to the canvas. Its header centralizes navigation and role-preview controls. |
| `src/app/demo-fixtures.js` | `demoHierarchy` and `demoGraphSpecs` contain deterministic fixture records and per-system seed labels/counts. |
| `src/app/navigation.js` | `entryNavigation()`, `getNavigationContext(hierarchy, navigation)` and `navigate(hierarchy, navigation, action)` implement parent-aware selection and fallback. |
| `src/app/demo-graphs.js` | `createDemoGraphs()`, `reduceSystemGraph(graphs, systemId, action)`, `createDemoSession()` and `demoSessionReducer(state, action)`. Owns the in-session drafts and dispatch validation. Uses the existing graph reducer, which calls `canConnect` for link creation. |
| `src/app/demo-permissions.js` | `demoModeLabels`, `demoModes` and `getDemoPermissions(mode)`, providing `canEdit` and `canManageAccess`. Unknown modes have neither permission. |
| `src/app/HierarchyViews.jsx` | `EntryView({ onEnter, children })`, `UniverseView({ universe, galaxies, onOpenGalaxy, children })`, and `GalaxyView({ universe, galaxy, systems, onOpenSystem, children })`. Children provide access and management locations. |
| `src/app/AccessPlaceholders.jsx` | `EntryAccessPlaceholders()`, `OwnerAccessPlaceholder({ canManageAccess })`, and `HierarchyManagementPlaceholder({ level, canEdit })`. Future persistent actions are disabled, and owner access management is visible only for the simulated owner. |
| `src/app/StatusPlaceholders.jsx` | `SessionStatus({ mode })` and `StarInspector({ star })`. Distinguish session-only fixture changes from future server loading, save, conflict and live feedback. |
| `src/features/canvas-prototype/CanvasPrototype.jsx` | `CanvasPrototype({ graph, dispatchGraph, system, navigationContext, canEdit, renderStarInspector })`. Renders the selected system using the prototype's React Flow adapters. The optional inspector render callback receives the selected star record or `null`. |
| `src/features/canvas-prototype/usePrototypeGraph.js` | `usePrototypeGraph(graph, dispatchGraph, canEdit)`. Owns transient connection mode, selections, messages and quick-card selection. Guards its dispatch and action handlers using `canEdit`. |

### Fixture model

```js
// demoHierarchy
{
  universe: { id, name },
  galaxies: [{ id, name, universeId }],
  systems: [{ id, name, galaxyId }],
}

// Session state
{
  navigation: { screen, universeId, galaxyId, systemId },
  mode: "sandbox", // "owner" or "viewer" are simulated previews
  graphs: {
    [systemId]: {
      stars: [{ id, name, galaxyId, systemId, position: { x, y } }],
      connections: [{ id, source, target, label, tags }],
    },
  },
}
```

The navigation `screen` is `entry`, `universe`, `galaxy` or `system` and IDs are nullable. `getNavigationContext` resolves a universe, its galaxies, the selected galaxy, that galaxy's systems, and the selected system. Invalid child IDs are cleared by `navigate`, yielding the closest valid parent view. Galaxy and system selection is always resolved within the active parent. Star IDs are prefixed with the system ID and the original six-star prototype positions are reused as fixture templates. The four systems start with six, four, five and four stars respectively and no connections. Every session builds fresh graph records and positions.

### Dispatch and transient state

The shell reducer accepts these envelopes.

```js
{ type: "navigate", destination: { type: "enter" | "open-galaxy" | "open-system" | "back", id } }
{ type: "set-mode", mode: "sandbox" | "owner" | "viewer" }
{ type: "graph", systemId, mode, graphAction }
```

`dispatchGraph(graphAction)` is the canvas-facing callback. `App` binds the active system ID and mode to the envelope. The reducer rejects graph actions from a non-system screen, a mismatched system or mode, and a mode without `canEdit`. The graph reducer works against a single system draft, so cross-system endpoints are absent from the current graph and `canConnect` rejects them. The existing graph actions remain `move`, `connect`, `update-connection` and `remove-connection`. Constellations remain derived from the current graph.

The shell keeps graph drafts while navigating. `CanvasPrototype` is mounted with a key composed from the system ID and mode. Changing either remounts the canvas, resetting measurement state, viewport, connection preview, selection, context menu and metadata editing draft. The graph references remain owned by the session state. Re-entering from the entry screen creates a new session with the initial fixtures and sandbox mode.

The canvas receives `system` as its selected system record and `navigationContext` as `{ universe, galaxy }`. It projects the graph through existing `createFlowNodes`, `updateMeasurements` and `getStarCenter`. React Flow's automatic node dragging is disabled for viewer mode. The hook and shell both guard graph actions. Node buttons, edge midpoint delete, right-click delete, keyboard deletion and metadata submission respect `canEdit`; the connection card renders saved name and tags as read-only text for viewers. The canvas handles positive edge-selection changes in addition to edge clicks so keyboard selection can open details. `CanvasActions` retains its existing context module and now receives the hook's `canEdit` flag with the existing handlers.

### Backend integration points

- Replace the fixture hierarchy and `createDemoGraphs()` session initialization at the shell boundary with loaded hierarchy and system drafts. Preserve the explicit parent ID relationships and the canvas graph shape. The navigation helper already takes hierarchy data as an argument.
- Introduce API-backed access operations at `EntryAccessPlaceholders` and `OwnerAccessPlaceholder`, and hierarchy operations at `HierarchyManagementPlaceholder`. The P0 shell passes simulation flags. Later server authorization must determine actual capabilities and validate every write.
- Connect the shell's graph dispatch boundary to validated graph loading, autosave and revision handling in P4/P5. Keep the transient React Flow records in the canvas. The reducer/action interface and `canConnect` remain available for local draft operations.
- Replace status placeholder content with request loading, autosave, conflict and live-viewer connection feedback when those features exist. `renderStarInspector` provides a star record to the inspector without moving transient selection into application state.

## Files changed

| Slice | Files |
| --- | --- |
| P0.1.1 | `index.html`, `src/main.jsx`, `src/app/App.jsx`, `src/app/navigation.js`, `src/app/navigation.test.js`, `src/app/demo-fixtures.js`, `src/app/HierarchyViews.jsx`, `src/app/shell.css` |
| P0.2.1 | `src/app/demo-fixtures.js`, `src/app/demo-graphs.js`, `src/app/demo-graphs.test.js`, `src/app/App.jsx` |
| P0.3.1 | `src/features/canvas-prototype/CanvasPrototype.jsx`, `src/features/canvas-prototype/usePrototypeGraph.js`, `src/app/App.jsx`, `src/app/shell.css` |
| P0.4.1 | `src/app/demo-permissions.js`, `src/app/demo-permissions.test.js`, `src/app/demo-graphs.js`, `src/app/demo-graphs.test.js`, `src/app/App.jsx`, `src/features/canvas-prototype/CanvasPrototype.jsx`, `src/features/canvas-prototype/usePrototypeGraph.js`, `src/features/canvas-prototype/StarNode.jsx`, `src/features/canvas-prototype/ConnectionEdge.jsx`, `src/features/canvas-prototype/EdgeQuickCard.jsx` |
| P0.4.2 | `src/app/AccessPlaceholders.jsx`, `src/app/StatusPlaceholders.jsx` |
| P0.5.1 | `src/app/App.jsx`, `src/app/HierarchyViews.jsx`, `src/app/shell.css`, shared demo labels and tests, inspector render slot in `src/features/canvas-prototype/CanvasPrototype.jsx`, this handoff |

The Bun entry scripts, package manifest, prototype graph policy, flow-node adapter and base stylesheet retain their existing source. No new package or backend dependency was introduced.

## Tests written and checks pending

| Test source | Cases written |
| --- | --- |
| `src/app/navigation.test.js` | Entry, both galaxies and all systems, each parent/back transition, invalid IDs and cross-parent fallback. |
| `src/app/demo-graphs.test.js` | Globally distinct star IDs and correct parents, independent fixture positions and labels, separate drafts and preservation across switches, rejection of stale or invalid system IDs and cross-system endpoints, fresh session reset. |
| `src/app/demo-permissions.test.js` | Sandbox and owner edits including all four graph actions, viewer denial of those actions, rejection of stale mode dispatch, mode validation, role switch preserving existing graph records. |
| Existing `src/features/canvas-prototype/graph/graph.test.js`, `src/features/canvas-prototype/flow-nodes.test.js` | Existing connection policy, metadata normalization, constellation derivation, position changes and measured center geometry regressions remain in the planned test run. |

After independent review and explicit human approval, run the targeted Bun checks from the repository root.

```powershell
bun run test:frontend
bun run build
```

The root `test:frontend` command includes shell and prototype tests. The original implementation handoff did not include execution results. Later approved results are recorded in the B1 handoff.

Separately approved browser/manual acceptance should cover the following before phase exit.

- Entry, both galaxy paths and all system selections, including the back controls and reset on a new sandbox or refresh.
- Editing in sandbox and simulated owner mode, including drag, select/connect, reject invalid target, save/dismiss metadata, multiple links, constellation merge/split, edge delete via midpoint, quick card, context menu, Delete/Backspace and text-field focus.
- Edit one system, independently edit another, return to both, and check graph counts, labels and positions. Switch roles while connecting and while editing metadata, then confirm the transient drafts and selection are cleared while records are retained.
- In viewer mode, try pointer and keyboard dragging, connection creation, edge context menu, Delete/Backspace, midpoint delete, and metadata submission. Confirm selection, pan/zoom and read-only connection/selected-star details work. Return to owner mode and edit the same graph.
- Check accessible control labels, focus indications, disabled entry/access actions, owner-only visibility, accurate local status messaging, and canvas/quick-card layout at small and desktop viewport sizes.

## Known risks and deferred checks

- The underlying prototype handoff still lists unverified runtime behavior for measured handle geometry, centered edges, the reported ResizeObserver loop, anchored quick-card placement and keyboard deletion. The shell preserves those mechanics and their regression test sources. Actual runtime confirmation remains pending, particularly now that the canvas shares viewport space with shell controls and the inspector/status slots.
- Viewer restrictions are a local UI demonstration. Server-side permissions and access credential handling belong to later backend phases. There is no server synchronization, revision conflict handling, or persistent hierarchy management in P0.
- The prototype's use of `crypto.randomUUID()` for new links is retained. Localhost supplies a secure context, and the deployment environment should provide one as well.
- The prototype supports editing the fixture stars and connections. Star creation and full star details remain subsequent feature work.

No dependency setup, code execution, tests, builds, linting, type checks, dev servers, browser automation or other runtime verification were performed during this implementation. Await independent review and the user's explicit **“Human review approved; run verification.”** Browser/E2E execution requires its own separate approval. Final assets and presentation are assigned to Xiaohua.
