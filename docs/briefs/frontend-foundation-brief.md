# Frontend foundation & backend-testing shape brief

> **Status:** **Locked direction** (December 26, 2026) — validated via the 5-library bake-off and captured in [design-system-and-handoff.md](../plans/frontend/design-system-and-handoff.md) and [zenith-hybrid/index.html](../mocks/zenith-hybrid/index.html).
> **Hand To:** Separate frontend implementation conversation using [design-system-and-handoff.md](../plans/frontend/design-system-and-handoff.md). No `Zenith/frontend/` code or dependencies modified yet.

## Impeccable Shape Brief

**Feature:** Zenith frontend foundation (navigation, core UX flows, design tokens, and backend-testing contract layer)

**Purpose:** Replace the barebones grey P0 shell with a calm, navigable, sprite-ready interface that already reflects Zenith's intended user experience *and* lets Home and invited testers exercise every real backend contract (today's B1 health check, plus the upcoming B2–B4 access, hierarchy, graph, revision-conflict, and limit flows) without redesigning screens later.

**User:** Home (testing architecture and backend behavior as slices land), Xiaohua (evaluating layout, navigation feel, and eventually dropping in final star/galaxy/background artwork), and later invited testers — specifically **"Obsidian heads" / Notion Plus / Ali Abdaal-style productivity thinkers** who appreciate crisp, fast, well-crafted spatial tools, clean keyboard workflows, and thoughtful visual polish on both desktop and phone/tablet viewports. State of mind: curious, playfully productive, and energized — expecting a **quick, shareable mindmap first** that delivers **Kahoot-like moments of awe and dynamism** without tipping into chaotic noise during deep mapping.

**Content & Data Ranges (from [B1 contracts](../plans/backend/backend-persistence/phases/b1-backend-foundation/contracts.md)):**

- **Hierarchy:** `Universe → Galaxy → Star system → Star` (plus derived constellations).
  - Caps: up to 16 galaxies, 64 systems total, 12 MiB universe BSON (11.875 MiB content + 128 KiB metadata), 64 session grants (max 63 viewers).
  - Each new galaxy starts with a default `General` system (`isDefault: true`).
- **Graph per system:** 0–500 stars, 0–2,000 undirected connections, max 1 MiB JSON per save.
  - Star: `id`, `name` (1–120), `galaxyId`, `systemId`, `position { x, y }`, optional `description` (0–2,000), optional `tags` (0–12, unique case-sensitive).
  - Connection: `id`, `source`, `target`, optional `label` (0–120), `tags` (0–12).
- **Access & Lifecycle:**
  - Room code (12 uppercase hex chars).
  - Independent `ownerKey`, `viewerKey`, and recovery credential (`code` recommended single-use OTP, or `password` 12–128 chars).
  - Roles: `owner` (`canEdit`, `canManageAccess`), `viewer` (read-only), plus local `sandbox` (no backend required).
  - Explicit states: ready, loading, saving, saved, unsaved draft, stale `REVISION_CONFLICT (409)`, `UNIVERSE_LIMIT (409)`, `PAYLOAD_TOO_LARGE (413)`, `UNAUTHORIZED (401)`, `FORBIDDEN (403)`, `RATE_LIMITED (429)`, `DATABASE_UNAVAILABLE (503)`, and uncertain lost-response outcomes for create/recovery/save.

**Feeling:** **Figma / Notion — "playfully productive"**, with **mindmap first, interstellar simulation second**. Calm charcoal clarity as the working spine, paired with **Kahoot-like awe and dynamism** in high-energy moments (joining via room code, creating a universe, placing/connecting stars, forming a constellation, syncing live). Quiet enough for deep thinking, lively enough to feel memorable and fun to share.

**Constraints:**

- Stack: React 19.2 + JavaScript/JSX + Tailwind CSS v4 + `@xyflow/react` 12.9 + Bun custom build (`Zenith/frontend`). No TypeScript/Vite/Next.js migration required.
- Accessibility: Keyboard navigation for all chrome, drawers, dialogs, star creation, connection canceling, and link editing; visible focus rings; never rely on color alone for selection, roles, errors, or conflicts; respect `prefers-reduced-motion`.
- Security boundary: Never store access keys, recovery codes, or session tokens in client storage or URLs. Same-origin API requests only, with `X-Zenith-Request: 1` for mutations. Treat UI role gating strictly as UX — the server remains authoritative.
- Sprite-swap boundary: Final painted artwork (stars, galaxy medallions, system backgrounds, empty-state art) belongs to Xiaohua and must drop into isolated visual slots without changing state, IDs, or React Flow geometry.
- Preservation: Keep existing pure graph policy (`graph.js`), `flow-nodes.js` centered-handle geometry, `navigation.js` fallback guarantees, and standalone Sandbox mode intact.

**Design Authority:**

1. Product rules & accessibility ([design.md](../prd/design.md), [PRD](../prd/README.md)) and backend contracts ([contracts.md](../plans/backend/backend-persistence/phases/b1-backend-foundation/contracts.md)).
2. Approved visual direction from `docs/references/` ([aACMCnlO.jpg](../references/aACMCnlO.jpg), [aPcMaqNi.jpg](../references/aPcMaqNi.jpg)) — matte charcoal ground, subtle warm/cool celestial hues, delicate hairline links, calm engraved/editorial title tone, and framed/lined inspector card.
3. Component polish and UX craft for navigation, forms, states, and feedback (this brief).

**Human Character:** Grounded, **playfully productive** Figma/Notion craft on matte charcoal with subtle celestial warmth — crisp structural signifiers (`Universe / Galaxy / System` breadcrumb trail, clear role badge, tactile Kahoot-style kinetic room-code/connection moments), and respectful handling of high-stakes backend states (one-time key custody, uncertain network responses, and unsaved draft preservation on conflicts).

**Personal Preferences:** Focus engineering effort on **navigation components, layout structure, form ergonomics, status/error clarity, and UX flows** — art/sprites remain swappable placeholders styled cleanly with CSS/SVG.

**Intentional Exceptions:**

- A subtle, compact **Backend Status / Dev Testbench** drawer (collapsed by default) is intentional during development so Home can check live `GET /api/health`, inspect contract payloads/capacity budgets, and simulate `409 REVISION_CONFLICT`, `409 UNIVERSE_LIMIT`, `401`, `429`, `503`, and lost-response states without polluting the calm main user view.

**References:**

- [aACMCnlO.jpg](../references/aACMCnlO.jpg) — Matte charcoal cosmic backdrop, dusty rose/terracotta, plum, soft sky blue, warm cream-gold core, delicate white star glints.
- [aPcMaqNi.jpg](../references/aPcMaqNi.jpg) — Engraved/editorial header treatment, soft-halo pastel-tinted circular stars, thin crisp connection hairlines, lined/framed star inspector card.
- [design.md](../prd/design.md) — Calm, readable mapping principles and style limits.

**Anti-References:**

- Pitch-black neon sci-fi HUDs, glowing cyberpunk borders, animated starfields, heavy blur/glow soup, or game-like chrome.
- Unstyled default wireframe boxes (current P0 grey rectangles) or generic stock `shadcn/ui` SaaS dashboard look.
- Silent failures, discarded user drafts on `409` conflict, or automatic retries on uncertain create/recovery responses.
- Modal overload that hides the canvas when inspecting a single star or editing a connection.

## Design Direction

- **Authority:** [design.md](../prd/design.md) + [contracts.md](../plans/backend/backend-persistence/phases/b1-backend-foundation/contracts.md) + `docs/references/`.
- **Human Character:** Calm, personal celestial notebook on matte charcoal — warm editorial hierarchy around clean, uncluttered canvas navigation.
- **Personal Preferences:** Prioritizes navigation chrome, UX flows, and backend-testing clarity over bespoke illustration.
- **Slop Signals:** Guard against generic neon gradients, pulsing static status dots, and cookie-cutter dashboard cards. Replace rectangular `.star-node` boxes with soft-halo circular CSS/SVG nodes (with crisp visible rings for focus/selection/source states, never relying on color alone).
- **Motion Intent:** Snappy, tactile `transform`/`opacity` CSS transitions that give a hint of Kahoot-style energy on key interactions (joining a room, connecting two stars, completing a constellation, opening the inspector, gentle shake on blocked/invalid actions) while keeping the resting canvas completely calm — all disabled under `prefers-reduced-motion`. No continuous idle bounce or pulsing static chrome.

## Navigation & Core UX Architecture

| Surface | Primary job | Key components |
| --- | --- | --- |
| **App Header / Breadcrumb Bar** | Always know *where* you are and *what mode* you're in without clutter | Home/Entry link, interactive `Universe / Galaxy / System` path switcher (popover dropdowns for sibling galaxies/systems), compact role pill (`Sandbox`, `Owner`, `Viewer`), compact health/sync pill, optional Dev Testbench toggle |
| **Entry Screen** | Calm doorway into Sandbox or a persistent room | Editorial Zenith header, primary **Explore Sandbox** card, clear **Create Universe**, **Join Universe**, and **Recover Access** actions (opening focused dialogs) |
| **One-Time Credential Custody Dialog** | Prevent accidental loss of room code / keys / recovery code | Copy buttons per secret, clear warning that plaintext is shown once, explicit "I saved these" confirmation checkbox before dismissing, safe state for uncertain lost-response outcomes |
| **Universe Screen** | Browse and manage galaxies + owner access | Visual galaxy grid/list (swappable medallion art slot + system/star counts), **Create galaxy** dialog (`General` auto-created), **Sharing & Lifecycle** drawer for owners (viewer key rotate/revoke, room code copy, recovery status, safe delete universe confirmation with typed/explicit confirm) |
| **Galaxy Screen** | Browse and create star systems | Clear parent context, system cards marking default `General` subtly, **Create star system** dialog, quick jump back to universe or sibling galaxy |
| **Star System Workspace** | Calm canvas-first editing & viewing | Slim top toolbar (**Add star**, Connect hint/cancel, constellation/star/link counts, zoom controls), full-bleed matte charcoal canvas with soft-halo circular stars & hairline edges, inline **Edge Quick Card** (existing anchored card restyled), slide-over **Star Inspector** side sheet (right panel on desktop, bottom drawer on mobile) for name, description, tags (chip combobox), and connections list |
| **Status & Conflict Feedback** | Make persistence, limits, and errors unmistakable without noise | Quiet status pill in header (Local / Synced / Saving… / Unsaved / Offline), non-blocking toast for copy/save/error confirmations, **Conflict Resolution banner/dialog** for `409 REVISION_CONFLICT` that preserves dirty drafts and lets the user compare/reload/retry, clear `409 UNIVERSE_LIMIT` / `413` capacity warning with current usage |
| **Backend Status / Dev Testbench (collapsible)** | Test B1–B4 contracts directly from the UI | Real `GET /api/health` checker with latency & status, adapter toggle (`Live B1` / `Contract Mock` per domain once B2–B4 land), current universe capacity meter (galaxies/16, systems/64, stars/500, links/2,000, grants/64, estimated BSON share), and one-click error injectors (`409`, `413`, `401`, `429`, `503`, lost response) |

## Frontend–Backend Contract Checkpoints

Build the frontend against **one narrow service adapter layer** (`src/api/`) matching [contracts.md](../plans/backend/backend-persistence/phases/b1-backend-foundation/contracts.md) exactly. Each domain switches cleanly from `mock` to `live` as its backend phase ships:

| Checkpoint | Backend ready | What becomes real in the UI | Why this is the right checkpoint |
| --- | --- | --- | --- |
| **Now (B1)** | `GET /api/health` | Live readiness pill, response latency, unreachable/`503` recovery; all B2–B4 UI flows run cleanly on the contract-true mock adapter + optional error injector | Removes the barebones blocker *immediately* while B2–B4 are written in parallel — zero throwaway UI |
| **Checkpoint 1 (B2)** | `POST /universes`, `POST/GET/DELETE /sessions`, `GET /universes/:id` | Real room creation, one-time key custody, cookie + CSRF (`Origin` + `X-Zenith-Request: 1`), `401/403/429` throttling, cross-device join, logout | Auth, cookies, rate limits, and lost-response creation are the hardest behaviors to mock honestly |
| **Checkpoint 2 (B4)** | `POST /galaxies`, `POST /systems`, `GET /systems/:id`, `PUT /systems/:id/graph` | Real MongoDB persistence, star/link autosave on drag release, `REVISION_CONFLICT (409)`, `UNIVERSE_LIMIT (409)`, real save-latency measurement on DCISM MongoDB 8.0.38 | Proves the entire add → describe → move → connect → save → conflict loop end to end |
| **Follow-up (B3 & B6)** | Recovery, viewer rotate/revoke, deletion (`202`), WebSocket `/api/live` | Real recovery replay protection, live viewer invalidation, durable deleting state, automatic viewer updates | Plugs straight into already-built drawers, dialogs, and status pills with no layout rework |

## Recommended Component & Library Stack

Researched for React 19.2 + Tailwind CSS v4 + Bun custom build + JavaScript/JSX:

- **Headless primitives: `@base-ui/react` (v1.0+)** — Built by alumni of Radix, Floating UI, and MUI; officially partnered with Tailwind CSS; now `shadcn/ui`'s default primitive layer. Gives us **Dialog, Drawer (swipe/snap for mobile inspector), Popover, Menu, Combobox (multi-tag chips), and Toast** in one unstyled, Tailwind-v4-native package with zero injected CSS. Use our own thin `src/components/ui/` wrappers tailored to Zenith's tokens instead of fighting the `shadcn` CLI's Vite/TS assumptions.
- **Icons: `lucide-react` (recommended default) *or* `@phosphor-icons/react` (stylistic alternative)** — `lucide-react` is < 1 KB per icon with crisp React 19 ESM tree-shaking (set `strokeWidth={1.5}` for calm lines). `@phosphor-icons/react` offers `thin`/`light`/`duotone` weights that echo the sketchbook feel nicely, at ~4–5 KB per icon.
- **Motion: CSS transitions + Base UI `data-starting-style` / `data-ending-style`** — Covers panel/dialog/toast reveals cleanly while honoring `prefers-reduced-motion` with zero extra JS bundle.
- **No router / no global state library yet:** Extend the existing pure `navigation.js` reducer (optionally syncing view state to URL hash for Back/Forward convenience) and keep state inside focused React reducers + the `src/api/` adapter.

## Proposed Visual Token Starting Point (for Xiaohua to refine)

Derived from `docs/references/` and [design.md](../prd/design.md) — defined as CSS custom properties in Tailwind v4 `@theme` so swapping colors or typography takes one file:

- **Surfaces:** Warm matte charcoal canvas (`#232426`-range, *not* `#000000`), slightly lifted panel surface (`#2b2d30`), subtle recessed input/well (`#1c1d1f`), crisp low-contrast hairline borders.
- **Text:** Warm off-white primary ink (`#efede8`), muted dusty-silver secondary ink (`#b4b0aa`), verifying WCAG AA contrast across every surface and badge.
- **Accents (restrained, meaningful):** Soft parchment/cream-gold (primary focus, selection, owner cue), muted sky-mist blue (info, viewer/live sync cue), dusty rose/terracotta (destructive, conflict, error), calm sage (saved/ready cue).
- **Typography:** Clean readable sans-serif (`Inter` via `@fontsource-variable/inter` or `system-ui` fallback) for UI chrome, forms, and inspector body; pair with a distinctive minimalist serif heading font — **`Fraunces`** (`@fontsource-variable/fraunces`, warm/playfully tactile), **`Instrument Serif`** (`@fontsource/instrument-serif`, sleek/minimal), or **`Newsreader`** (`@fontsource-variable/newsreader`, crisp/literary) — to be tested head-to-head in the library bake-off. Tabular monospace numerals for room codes, revisions, and capacity meters.

## Locked Final Decisions (Post-Bake-Off)

- **Library stack:** `@base-ui/react` (thin `cosscom/ui`-inspired wrappers), `lucide-react` (`strokeWidth={1.5}`), `@xyflow/react` (`<NodeToolbar />`), and self-hosted Fontsource typography.
- **Typography:** `Newsreader` (display/headings), `Inter` (UI/body), `JetBrains Mono` (`tabular-nums` codes/counts/revisions).
- **Palette & mood:** Deep twilight slate-indigo charcoal with static **aurora borealis** diagonal silk veils, soft **twilight iris** (`#b9b0e4`), **boreal teal** (`#7cc0b5`), and sparse **scarlet-nexus** (`#c96b7c`) thread/diamond accents. No neon purple-blue gradients; no robotic corner reticles.
- **Layout & chrome:** Compact centered `« Zenith »` Page 1 with margin constellations; Figma-like 3-column Page 2 (`Wayfinder` left rail with level-aware `+` button, dotted canvas with zero bottom clutter, `Inspector` right sheet / mobile bottom drawer); icon-only edge-seam reopen tabs; unified top-right `.status-strip` and `.tool-group`; architectural `4px–8px` radii (no pill soup).
- **Cosmic zoom hierarchy:** One continuous space-travel zoom canvas (`Universe ⇄ Galaxy ⇄ Star System`), explicit rounded-square template cards/tiles awaiting Xiaohua's art, and **opt-in connection labels hidden by default**.
- **Testbench placement:** All simulated B1–B4 states, capacity meters, health latency, and sprite-slot outlines tucked inside the top-right **`Lab`** drawer.
- **Implementation handoff:** [design-system-and-handoff.md](../plans/frontend/design-system-and-handoff.md). Reference mock: [zenith-hybrid/index.html](../mocks/zenith-hybrid/index.html). Global reusable bake-off prompt: `Project Workflows/.agent/prompts/library-bakeoff.prompt.md`.
