# Zenith Design System & Frontend Implementation Handoff

> **Status:** **Locked direction** (December 26, 2026) — approved from the 5-library bake-off and refined into the standalone reference mock at [docs/mocks/zenith-hybrid/index.html](../../mocks/zenith-hybrid/index.html).
> **Scope:** Design decisions, locked tokens, library stack, space-travel hierarchy rules, backend contract checkpoints, and kickoff packet for a separate implementation conversation. **No `Zenith/frontend/` code or dependencies have been modified yet.**

## 1. Visual & Product Direction — *Quiet Spatial Atelier*

| Dimension | Locked Decision |
| --- | --- |
| **Product mood** | **Figma / Notion — "playfully productive"**, mindmap first, interstellar simulation second. Built for Obsidian / Notion Plus / Ali Abdaal-style thinkers who love calm speed, clean structure, and occasional Kahoot-like moments of awe during room join, creation, zoom-warps, and link formation. |
| **Atmosphere** | Deep **twilight slate-indigo charcoal** (never `#000000`, never flat grey wireframe, never neon cyberpunk), brushed with subtle static **aurora borealis** diagonal silk veils (sea-glass teal → astral cerulean → smoky amethyst → whisper of garnet-crimson) and a delicate `26px` dot grid. |
| **Signature motifs** | Etched astrolabe geometry (`« Zenith »` masthead, corner degree arcs, quiet astronomer margin labels `CYG-04` / `HEX-07`), a **`1px` aurora-to-scarlet hairline edge** on the Join card, and **Scarlet-Nexus** (`#c96b7c`) reserved sparingly for selected connection threads and delicate focus diamonds. |
| **Artist boundary** | All canvas entities (**Galaxies**, **Star systems**, **Stars**) stay **explicit rounded-square template cards** (`data-sprite-slot="star" | "medallion" | "backdrop"`) awaiting Xiaohua's final artwork. **No robotic corner reticles** or fake final-art circles. |
| **Motion** | Restrained, tactile CSS `transform`/`opacity` transitions — **zero continuous idle pulse or bounce** on static dots. Origin-pinned **space-travel zoom-warp** between `Universe ⇄ Galaxy ⇄ Star System`, one-shot ripples on star/link creation, and gentle shake on invalid/blocked actions. All gated by `prefers-reduced-motion: reduce`. |

### What Won From Each Bake-Off Contender

| Source Mock | Kept | Scratched |
| --- | --- | --- |
| **`coss-ui`** (*Quiet Atelier*) | Overall calm spacing, concentric `Frame` wells, 1px hairlines, static dots, and **`Newsreader` + `Inter` + `JetBrains Mono`** | Over-quiet flat charcoal tone |
| **`dice-ui`** (*Command Workbench*) | Subtle **dotted painterly gradient background** and slim **`48px` top-right metadata/navigation** layout | Floating bottom `ActionBar` & dense multi-step workbench cards on Page 1 |
| **`xyflow-ui`** (*Spatial Studio*) | Compact centered **Page 1 with margin constellations**, and contextual **`<NodeToolbar />`** above selected stars | Bottom canvas toolbar, bottom `DevTools` panel, and pinned bottom Bake-off bar |
| **`intent-ui`** (*Accessible Instrument*) | Figma-like **3-column rails** (`Wayfinder` tree left, `Inspector` right), keyboard roving focus, dual-ring `:focus-visible` | Oversized rounded pills and topbar panel-toggle crowding |
| **`base-ui`** (*Celestial Notebook*) | Bespoke `@base-ui/react` primitive layer, tactile press states, mobile swipeable inspector sheet | Heavy custom focus-trap boilerplate (real `@base-ui/react` handles it natively) |

## 2. Locked Tokens & Typography

### Typography (self-hosted via Fontsource — zero external CDN dependency on staging)

| Role | Font Family | Package | Notes |
| --- | --- | --- | --- |
| **Display / Headings** | `Newsreader` | `@fontsource-variable/newsreader` | Optical-size serif (`400`/`500`, restrained italic). Used for `« Zenith »`, galaxy/system card titles, modal headers. |
| **UI / Body** | `Inter` | `@fontsource-variable/inter` | `400`/`500`/`600` across buttons, forms, tree rail, and inspector prose. |
| **Codes / Counts / Revisions** | `JetBrains Mono` | `@fontsource-variable/jetbrains-mono` | Always pair with `font-variant-numeric: tabular-nums` for room codes, revisions, counters, and capacity meters. |

### Core Color Tokens (`:root` / Tailwind v4 `@theme`)

```css
/* Twilight charcoal surfaces */
--bg-stage: #101219;
--bg-canvas: #161822;
--bg-canvas-end: #1b1d29;
--bg-recessed: #12141c;
--bg-elevated: #1c1f2b;
--bg-surface: #202331;
--bg-surface-2: #272b3b;
--bg-surface-3: #303548;

/* Cool silver-mist 1px hairlines */
--border-subtle: rgba(218, 224, 240, 0.08);
--border-default: rgba(218, 224, 240, 0.13);
--border-strong: rgba(218, 224, 240, 0.23);

/* Inks (WCAG AA >= 4.5:1 on charcoal surfaces) */
--ink-primary: #eceef6;
--ink-secondary: #c5c9d9;
--ink-muted: #adb2c4;
--ink-caption: #969cb2;

/* Cosmic mystique accents (restrained, meaningful) */
--accent-iris: #b9b0e4;       /* selection, focus ring, primary cosmic cue */
--accent-iris-ink: #141520;
--accent-aurora: #7cc0b5;     /* boreal teal: connect mode, preview wire, incident edge */
--accent-nexus: #c96b7c;      /* scarlet-nexus garnet: selected edge thread, subtle diamond */
--accent-sky: #9ac0ec;        /* viewer / info / loading */
--accent-sage: #9fcbb8;       /* saved / healthy / ready */
--accent-rose: #df9da8;       /* error / destructive / rate limit */
--accent-amber: #dfc49e;      /* degraded / conflict / draft warning */
--accent-warm: #e4d4b7;       /* rare warm champagne star counterpoint */
```

### Radius Rules (Anti-Pill-Soup)

- **Concentric containers:** `14px` outer dialogs/drawers, `10px` `Frame` well (`4px` padding) wrapping `7px` inner panel.
- **Architectural controls (`4px–8px`):** buttons, inputs, unified `.status-strip`, unified `.tool-group`, zoom bar, connection midpoint labels (`5px`), tag chips (`5px`), tree badges (`4px`), edge-seam reopen tabs (`6px` inner corners).
- **Template nodes & swatches:** `12px` galaxy/system cards, `10px` star template tiles (`52×52px`), `5px` square color swatches (`20×20px`).
- **Full circles (`50%`) strictly reserved for:** status dots (`6px`) and the Page 1 astrolabe medallion.

## 3. Locked Layout, Navigation & Interaction Rules

### Page 1 — Accountless Access (`Entry / Join / Create / Custody / Recover`)
- Compact centered layout over the aurora dotted sky with **subtle margin constellations** (`CYG-04`, `LYR-02`, `HEX-07`, `NUX-11`).
- **`« Zenith »`** masthead + plain human subtitle (no SaaS eyebrow + italic-buzzword hero formula).
- **Join card** with `1px` aurora-to-scarlet top hairline: 3-segment room code (`XXXX - XXXX - XXXX`), `Owner` / `Viewer` toggle, revealable key input, kinetic unlock confirmation.
- Actions: **`Explore Sandbox`**, **`Create Universe`** (dialog → **One-Time Key Custody** modal with per-secret copy, `.txt` download backup, mandatory `"I saved these safely"` gate), and **`Recover Access`** modal.
- Top-right holds `/api/health` readiness pill + collapsible **`Lab`** testbench icon. Zero bottom bar.

### Page 2 — Zoomable 3-Column Cosmic Workspace (`Universe ⇄ Galaxy ⇄ Star System`)
- **Slim `48px` topbar (zero panel-toggle clutter):**
  - Left: back/home link + **clickable per-level breadcrumb** (`Home & Xiaohua / School organizations / Curricular`) + quick-jump popover chevron.
  - Right: `Search ⌘K` command trigger + **one unified `.status-strip`** (`● Role | rev N` + quiet `Sim · <State>` tag when simulated) + **one unified `.tool-group`** (`Sharing & Keys` + `Lab` testbench).
- **Left Rail — `Wayfinder` (`252px`, collapsible, slide-over drawer on mobile):**
  - Header holds **`+ Galaxy` / `+ System` / `+ Star`** (level-aware!) + in-panel collapse button.
  - Keyboard-navigable `role="tree"` (`↑`/`↓`/`←`/`→`/`Enter`/`Space`) synced live with the canvas.
  - Single-line tabular footer summary (`N stars · N links · N constellations`).
  - When collapsed: **icon-only left edge-seam reopen tab** (globe icon, reveals **`Wayfinder`** on hover/focus). Make sure the canvas pointer handler ignores `.edge-tab` so clicks never get swallowed by pan/pointer-capture!
- **Center Canvas (full-bleed dotted aurora sky, zero bottom bars):**
  - **Universe level:** displays **Galaxy** template cards (`School organizations`, `Friends`, `Side projects`).
  - **Galaxy level:** displays **Star system** template cards (`Curricular`, `General` *default*, `Extracurricular`).
  - **Star system level:** displays **Star** template tiles (`52×52px`) connected by **unlabeled hairline edges by default**.
  - **Space-travel zoom-warp:** zooming in expands/fades from the clicked card's position toward the inner layer; zooming out reverses. Identical animation from canvas double-click/`Enter →`, `Wayfinder` tree, breadcrumb, or `⌘K`.
  - **Adding stars:** ONLY via the **Wayfinder** header button, **right-click empty canvas** context menu (`Add star here`, `Connect mode`, `Fit view`), double-click empty canvas, `N`, or `⌘K`.
  - **Connection labels:** **hidden/empty by default**. Typing an optional label in the right Inspector (or inline popover) shows a crisp `5px` midpoint tag live; clearing removes it. Edge hit target stays generous (`22px`).
  - **Contextual `<NodeToolbar />`** above selected star: **`Connect | Rename | Trash`** on desktop when Inspector is already open (`Inspect` reappears automatically on mobile or when Inspector is collapsed).
  - Tiny quiet **bottom-right zoom bar** (`−  100%  +  |  Fit`), flattened `6px` corners.
- **Right Rail — `Inspector` (`320px`, collapsible, peekable bottom drawer `collapsed / peek / full` on mobile):**
  - Header holds entity title + close selection + in-panel collapse button.
  - Adapts cleanly per level (`Galaxy` details + `Enter galaxy →`, `System` details + `Open star system →`, `Star` name + square swatches + `0/2,000` description + `0/12` tag chips + incident connections, `Connection` optional label + tags + delete).
  - When collapsed on desktop: **icon-only right edge-seam reopen tab** revealing **`Inspector`** on hover/focus.
- **Top-Right `Lab` Drawer (development / testing only):**
  - Page toggle, Canvas zoom level jump, all 7 simulated B1–B4 states (`Ready`, `Loading`, `Empty`, `Error 401/429/503`, `409 Conflict`, `409 Limit / 413`, `Lost Response`), Role switch, `Full / Mobile (390px)` preview, real-cap meters (`16` galaxies, `64` systems, `500` stars, `2,000` links, `64` grants / max `63` viewers, `11.875 MiB` content + `128 KiB` metadata BSON), `/api/health` latency toggle, and `Show sprite slots` outlines.

## 4. Library Stack & Framework Mapping

| Concern | Locked Choice | Notes |
| --- | --- | --- |
| **Headless UI primitives** | `@base-ui/react` | One dependency for `Dialog`, `Drawer` (mobile swipe sheet), `Popover`, `Menu`, `Combobox` (multi-tag chips), `Toast`, and focus trapping. Author thin `src/components/ui/*.jsx` wrappers inspired by `cosscom/ui` recipes — skip the `shadcn` CLI. |
| **Icons** | `lucide-react` | `strokeWidth={1.5}` across all chrome; crisp React 19 ESM tree-shaking, zero emoji icons. |
| **Canvas engine** | `@xyflow/react` *(already installed `12.9`)* | Reuse existing `flow-nodes.js` & `graph.js`; adopt built-in `<NodeToolbar />` for selected-star actions. |
| **Typography** | `@fontsource-variable/newsreader`, `@fontsource-variable/inter`, `@fontsource-variable/jetbrains-mono` | Bundled locally by Bun; zero Google Fonts CDN runtime dependency. |
| **Motion** | CSS transitions + `@starting-style` + `prefers-reduced-motion` | No heavy animation library needed yet. |
| **Routing / state** | Existing pure `navigation.js` + React reducers + `src/api/` adapter | No React Router / Zustand / Redux needed. Optional hash sync (`#/u/...`) is a separate nice-to-have decision. |

> **Language locked:** **JavaScript / JSX** (matches `Zenith/frontend/` and pure-JS backend; no TypeScript migration). Optionally add lightweight JSDoc `@typedef` + `// @ts-check` only on key boundary files (`src/api/`, `src/app/navigation.js`).

## 5. Backend Contract Checkpoints

Authoritative contracts: [docs/plans/backend/backend-persistence/phases/b1-backend-foundation/contracts.md](../backend/backend-persistence/phases/b1-backend-foundation/contracts.md).

| Checkpoint | Backend Ready | Frontend Wiring |
| --- | --- | --- |
| **Now (B1)** | `GET /api/health` | Wire real `/api/health` into the unified status strip & health popover; run B2–B4 UI flows through a contract-true mock adapter toggleable inside the `Lab` drawer. |
| **Checkpoint 1 (B2)** | `POST /universes`, `POST/GET/DELETE /sessions`, `GET /universes/:id` | Flip access adapter to live: real cookies, `Origin` + `X-Zenith-Request: 1` CSRF header, one-time key custody, `401/403/429`, lost-response create safety. |
| **Checkpoint 2 (B4)** | `POST /galaxies`, `POST /systems`, `GET /systems/:id`, `PUT /systems/:id/graph` | Flip hierarchy/graph adapter to live: real MongoDB saves on drag release, `409 REVISION_CONFLICT`, `409 UNIVERSE_LIMIT`, `413`, and save-latency checks on standalone MongoDB 8.0.38. |
| **Follow-up (B3 & B6)** | Recovery, viewer rotate/revoke, `202` deletion, `/api/live` WebSocket | Plug straight into existing Sharing/Keys drawer, Recovery modal, and status strip with zero layout rework. |

## 6. Reference Files & Reusable Prompt

- **Visual reference mock:** [docs/mocks/zenith-hybrid/index.html](../../mocks/zenith-hybrid/index.html)
- **Bake-off comparison hub:** [docs/mocks/index.html](../../mocks/index.html)
- **Design brief:** [docs/briefs/frontend-foundation-brief.md](../../briefs/frontend-foundation-brief.md)
- **Reusable global bake-off prompt:** `C:\Users\Peace\Documents\vscode\Personal Projects\Project Workflows\.agent\prompts\library-bakeoff.prompt.md`
- **Artist mood references:** [aACMCnlO.jpg](../../references/aACMCnlO.jpg), [aPcMaqNi.jpg](../../references/aPcMaqNi.jpg)

## 7. Kickoff Prompt for the Separate Implementation Conversation

> We locked Zenith's frontend design direction as **Quiet Spatial Atelier** (see `docs/plans/frontend/design-system-and-handoff.md` and `docs/mocks/zenith-hybrid/index.html`) and locked **JavaScript / JSX** (with optional JSDoc `@typedef` + `// @ts-check` at the `src/api/` and `src/app/navigation.js` boundaries — no TypeScript migration).
>
> Implement this inside `Zenith/frontend/` directly in this workspace (no separate worktree needed; backend microcommits are already pushed). Preserve `src/app/navigation.js`, `src/features/canvas-prototype/graph/graph.js`, `flow-nodes.js`, and existing tests. Use `@base-ui/react`, `lucide-react`, `@fontsource-variable/newsreader`, `@fontsource-variable/inter`, `@fontsource-variable/jetbrains-mono`, and `@xyflow/react` `<NodeToolbar />` behind one narrow `src/api/` adapter matching `docs/plans/backend/backend-persistence/phases/b1-backend-foundation/contracts.md` (real `GET /api/health` + contract-true mock adapters for B2–B4 until they land).
>
> Before running commands or editing dependencies, confirm: **(1)** approval to install `@base-ui/react`, `lucide-react`, and the three Fontsource packages in `Zenith/frontend/`, and **(2)** whether URL hash syncing (`#/u/...`) is included. Follow human-review gates before running installs, tests, builds, dev servers, or browser checks.
