# P0 — Frontend shell plan

> **Status:** P0 shell implemented; visual/UX direction for the next pass is now locked in [design-system-and-handoff.md](design-system-and-handoff.md) (reference mock: [zenith-hybrid/index.html](../../mocks/zenith-hybrid/index.html)). Final illustrated assets remain Xiaohua's.

## Goal

Create a minimal working application shell that can navigate through a fixture universe, galaxy and star system and host the existing canvas. Every later backend feature should have an obvious integration point in the UI.

The app currently mounts `CanvasPrototype` directly from `src/main.jsx`. Its fixture graph supports star movement and connections. The shell should make that prototype reachable while providing screen containers for the persistent product.

## Functional screen map

```mermaid
flowchart TD
    E[Zenith entry] --> S[Sandbox]
    E --> C[Create universe placeholder]
    E --> J[Join universe placeholder]
    E --> R[Recover access placeholder]
    S --> U[Universe: galaxies]
    U --> G[Galaxy: star systems]
    G --> T[Star system: canvas]
    T --> I[Star / connection inspector]
    U --> A[Owner access management slot]
```

| Area | P0 functionality |
| --- | --- |
| Entry | Create, join, recover access and sandbox entry actions. Persistent actions are labeled as placeholders until integrated. |
| Universe | Fixture galaxies and a location for later galaxy creation and access management. |
| Galaxy | Fixture star systems, including `General`. Return to the universe. |
| Star system | Mount the existing React Flow canvas with clearly defined parent IDs and navigation path. |
| Inspector | Preserve the existing connection quick card and reserve space for later star details. |
| Shared status | Display the mode (sandbox/demo), role preview and slots for loading, saving, conflict and live-connection feedback. |

Navigation is a functional scaffold. A small React navigation state or hash-based routes are reasonable options for P0. Choose the specific approach when dispatching the shell slice, accounting for the current static DCISM hosting. Avoid introducing a routing framework unless the shell needs it.

## Candidate sub-segments

| ID | Sub-segment | Demonstration | Dependencies |
| --- | --- | --- | --- |
| P0.1 | Application container and navigation | Entry, Universe, Galaxy and Star system views render and navigate in the agreed hierarchy. | Existing frontend shell entry point |
| P0.2 | Deterministic fixtures | Labeled demo universes, galaxies and systems populate the views. Opening a system shows only its own fixture graph. | P0.1 navigation/data shape |
| P0.3 | Canvas mounting and interaction boundary | Existing connection/deletion/dragging behavior works inside the shell and each system uses its own graph state. | P0.1, P0.2 |
| P0.4 | Access and status placeholders | Entry flow, owner/viewer UI affordances, inspector slot and save/live feedback locations are demonstrable with explicitly labeled fixtures. | P0.1–P0.3 |
| P0.5 | Shell handoff | Document the screen/data/control interfaces for later backend integrations and identify shared files that need one owner. | P0.1–P0.4 |

These sub-segments are proposed planning units. Each can be split further into vertical slices once the navigation and state boundaries are reviewed.

## Integration contract

- Reuse React with JavaScript/JSX, Tailwind, Bun and the existing React Flow canvas. Respect the current code's conventions.
- Keep a clear boundary between persistent graph records and transient React Flow measurements, viewport, selection and connection preview state.
- Place fixture navigation data and graph state behind a clearly identified demo boundary so later features can consume real API responses. Avoid seeding a persistent universe every time a screen mounts.
- Use stable fixture IDs and distinguish sandbox mode from demo owner/viewer states. A mock role demonstrates UI affordances only. Real authorization will be enforced by the backend.
- Add UI locations for create/join/recovery, hierarchy controls, owner sharing settings, graph inspector, save state and viewer connection state. Their behavior and requests will be added in later frontend slices.
- Keep a path for the local sandbox independent of backend access.

## Visual and asset handoff

Xiaohua owns the visual reference, layout refinement, final star/galaxy/universe visual assets, typography, colors and motion. For the shell use the existing neutral prototype treatment and plain labeled placeholders for entities. Placeholders should be removable without changing the hierarchy, IDs or graph behavior. Standard text controls and focus states are sufficient for functional review. Existing connection interactions and access affordances should remain understandable with a keyboard.

## Candidate areas of code ownership

The first shell assignment will likely own `src/main.jsx`, a new application container and navigation modules, fixture modules and any shell-specific styles. Canvas integration changes may touch `src/features/canvas-prototype/CanvasPrototype.jsx`, `usePrototypeGraph.js` and its fixture adapter. The integrator will assign exact exclusive file ownership before implementation. Existing graph policy tests and canvas geometry remain regression references.

## Exit criteria

- [ ] Entry and hierarchy navigation demonstrate the Universe → Galaxy → Star system flow.
- [ ] A sandbox remains accessible without credentials or an API.
- [ ] Multiple fixture systems keep separate graphs while navigating.
- [ ] Existing star positioning and connection behavior still works in the shell.
- [ ] Access and status placeholders are obvious, labeled and ready for later integration.
- [ ] Handoff documents the component and state boundaries so backend and frontend agents can work against the same contracts.

Implementation agents must stop for human code review before verification. The orchestration chat coordinates the independent review and any subsequently approved checks.
