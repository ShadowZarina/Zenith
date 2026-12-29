# Scratch Fixes Plan (`docs/scratch.txt`)

**Created**: 2026-12-29  
**Persona**: Kairou (Architect)  
**Status**: Approved plan — ready for implementation (do not run tests/builds until human review approves verification)  
**Source**: `docs/scratch.txt`  
**Constitution**: Compliant with `.agent/personas/CONSTITUTION.md`

---

## 1. Scope & Status Overview

This blueprint resolves the five items in `docs/scratch.txt`:

| # | Scratch Item | Disposition | Target Layer |
| --- | --- | --- | --- |
| 1 | Dragging a galaxy or star system card should highlight it (plus star parity) | **In scope** | Frontend (`CosmosStage.jsx`, `CanvasPrototype.jsx`, `App.jsx`) |
| 2 | Right-hand Inspector stays stuck showing "Enter galaxy" after entering a galaxy/system | **In scope** | Frontend (`App.jsx`, `InspectorRail.jsx`) |
| 3 | Top-left metadata (`.level-hint`) collides with the collapsed Wayfinder toggle (`.edge-tab.is-left`) | **Moved to bottom-left (`atelier.css`)** | Mirrors `.zoom-pill` on desktop, mobile, and `mobilePreview` with ellipsis truncation |
| 4 | Kahoot-style `[Adjective] [Noun]` session names + live "who is moving that thing" pill | **Deferred to B6 (WebSocket live viewing)** | See `docs/plans/backend/backend-persistence/phases/b6-live-viewing/slices.md` |
| 5 | Sidebars minimized by default + lightweight 4–5 step spotlight navigation guide | **In scope** | Frontend (`App.jsx`, new guide module/component, `CommandPalette.jsx`, `atelier.css`) |

### Clarified Decisions (2026-12-29)

- **Item 4 deferred to B6 (WebSockets, not webhooks):** Zenith's live phase (`B6`) uses persistent two-way WebSockets (`GET /api/live`), not one-way HTTP webhooks. Both the random `[Adjective] [Noun]` session identity and the live dragging pill are deferred to B6 planning.
- **Item 5 guide & defaults:** Option A — a lightweight 4–5 step spotlight walkthrough built with existing `@base-ui/react` / CSS tokens (zero new packages). Desktop rails default closed (`leftRailOpen: false`, `inspectorOpen: false`), mobile bottom sheet defaults `"collapsed"`, and dragging a card/star highlights it without popping the mobile sheet open mid-drag.
- **Item 1 + Item 2 extras approved:** Include star drag-highlight parity in `CanvasPrototype.jsx` and clear initial `galaxies[0]` auto-selection on all universe-entry paths in `App.jsx`.
- **Plan location:** `docs/plans/frontend/scratch-fixes-plan.md`.

### Vocabulary Alignment

Follow `docs/references/domain-glossary.md`:
- Use **universe** (never "room" for the entity), **galaxy**, **star system**, **star** (use **node** only for React Flow wrapper objects), **connection**, **label**.
- UI-facing wording stays plain and short.

---

## 2. Dependency Warning: Item 3 Before Shipping Item 5

In `Zenith/frontend/src/styles/atelier.css`:
- `.edge-tab.is-left` (lines 614–677): `position: absolute; top: 12px; left: 0; height: 32px; z-index: var(--z-canvas-ui);`
- `.level-hint` (lines 1754–1771): `position: absolute; top: 12px; left: 12px; z-index: var(--z-canvas-ui);`

Both render at `top: 12px` along the left edge whenever Wayfinder is collapsed. Right now, **Item 5 collapses Wayfinder by default**, which makes the **Item 3** collision visible immediately on first load.

**Release sequencing rule:**
- Code for Items 1, 2, and 5 can be written cleanly now.
- Hold off on treating Item 5's collapsed-by-default UX as ready for user testing until **Item 3** is resolved in its own conversation (e.g., move `.level-hint`, merge with the edge tab, or remove `.level-hint` since Topbar breadcrumbs already show the location).
- Do not touch `.level-hint` or `.edge-tab.is-left` positioning during this task.

---

## 3. Detailed Technical Specification

### Item 1 — Highlight on Drag Start (Galaxies, Star Systems, and Stars)

#### Root Cause
- `Zenith/frontend/src/features/cosmos/CosmosStage.jsx:440`: `onNodeDragStart={() => setMenu(null)}` does not select the dragged card. React Flow does not fire `onNodeClick` for drags, so dragging an unselected galaxy or star system card never updates `selectedGalaxyId` / `selectedSystemId` or applies `.is-selected`.
- `Zenith/frontend/src/features/canvas-prototype/CanvasPrototype.jsx:445`: `onNodeDragStart={() => setMenu(null)}` has the exact same gap for stars.
- `GalaxyCardGrid.jsx` and `SystemCardGrid.jsx` are exported from `cosmos/index.js` but unused by `App.jsx`. Leave them unchanged.

#### Exact Changes
1. **Separate click-selection from drag-selection mobile sheet behavior (`App.jsx`):**
   - Pass an optional `{ openMobileSheet = true }` option (or keep selection handlers accepting `(id, options)` where `openMobileSheet` defaults to `true`) on:
     - `CosmosStage`'s `onSelectGalaxy` (around line 2207) and `onSelectSystem` (around line 2215)
     - `CanvasPrototype`'s `onSelectStar` (around line 2161)
   - When called from a normal click/keyboard selection, keep `if (isMobileLayout && openMobileSheet) setMobileSheet("peek")`.
   - When called from `onNodeDragStart`, pass `{ openMobileSheet: false }` so the card/star highlights immediately without sliding the mobile Inspector sheet up mid-drag.
2. **`CosmosStage.jsx`:**
   - Update `handleSelectItem = useCallback((id, options) => { setMenu(null); if (isGalaxyLevel) onSelectSystem?.(id, options); else onSelectGalaxy?.(id, options); }, [...])`.
   - Update line 440 from:
     `onNodeDragStart={() => setMenu(null)}`
     to:
     `onNodeDragStart={(_, node) => { if (node?.id) handleSelectItem(node.id, { openMobileSheet: false }); else setMenu(null); }}`.
   - Leave `onNodeClick` calling `handleSelectItem(node.id)` (default opens mobile peek sheet on narrow viewports).
3. **`CanvasPrototype.jsx`:**
   - Check `usePrototypeGraph.js` (`state.selectStar`) to confirm whether `selectStar(id, options)` forwards a second argument to `onSelectStar`; if it only accepts `(id)`, either forward `options` cleanly in `usePrototypeGraph.js` or handle the mobile sheet toggle explicitly via `onNodeDragStart` / a separate `onSelectStarFromDrag` prop — pick the smallest change with no duplicated selection logic.
   - Update line 445 (`onNodeDragStart`) to close the menu and select the dragged star (only when `node?.id` is present) with `openMobileSheet: false`.
   - Note: `nodesDraggable={canEdit}` stays unchanged for stars (viewers can still click stars, not drag them). On `CosmosStage`, cards remain locally draggable for both roles (cosmetic `localStorage` layout), and dragging highlights them in both roles.

#### Edge Cases & Anti-Patterns
- Do not change `node.position` handling or `dragPositions` logic in `CosmosStage.jsx`.
- Verify `onNodeDragStart` does not reset or cancel the active React Flow drag when `selected` / `data.isSelected` toggles on the dragged node.
- Do not mutate `GalaxyCardGrid.jsx` or `SystemCardGrid.jsx` (dead exports).

---

### Item 2 — Dynamic Right-Hand Inspector Across Universe / Galaxy / Star System

#### Root Cause
- `Zenith/frontend/src/app/App.jsx:1893-1898`:
  ```jsx
  const selectedGalaxy = selection.type === "galaxy"
    ? state.galaxies.find((g) => g.id === selection.id) ?? null
    : activeGalaxy;
  const selectedSystem = selection.type === "system"
    ? state.systems.find((s) => s.id === selection.id) ?? null
    : activeSystem;
  ```
  Falling back to `activeGalaxy` / `activeSystem` keeps `selectedGalaxy` truthy everywhere inside a galaxy or star system — even when a star system card is selected or selection is cleared.
- `Zenith/frontend/src/features/workspace/InspectorRail.jsx`:
  - Renders `selectedGalaxy && galaxyStats` (line 526, with the **"Enter galaxy"** button at line 556) **before** `selectedSystem && systemStats` (line 563, **"Open star system"** at line 602) and **before** the already-implemented dynamic Universe / Galaxy / Star System summary fallback (lines 609–646).
  - Note: the button text in code is **"Enter galaxy"** (there is no `"Show galaxy"` string in `Zenith/frontend/src`).

#### Exact Changes
1. **`App.jsx:1893-1898`:**
   - Replace `: activeGalaxy` with `: null`.
   - Replace `: activeSystem` with `: null`.
2. **`App.jsx` initial universe-entry auto-selection:**
   Clear the hardcoded `galaxies[0]` auto-selection in all four entry paths so landing in a universe starts clean and shows the Universe summary in Inspector when opened:
   - `handleExploreSandbox` (`App.jsx:942`) -> `setSelection({ type: null, id: null });`
   - `loadAuthorizedUniverse` (`App.jsx:1020`) -> `setSelection({ type: null, id: null });`
   - `runSessionBoot` deep-link seed fallback (`App.jsx:1203`) -> `setSelection({ type: null, id: null });`
   - `handleLabChangePage` entry-to-workspace switch (`App.jsx:1788`) -> `setSelection({ type: null, id: null });`
3. **`InspectorRail.jsx` defensive guards:**
   - Derive two explicit display flags (single source of truth for header title, clear-selection button, and body branch):
     ```jsx
     const showSelectedGalaxyCard = Boolean(
       selectedGalaxy && !(canvasLevel === "galaxy" && selectedGalaxy.id === activeGalaxy?.id)
     );
     const showSelectedSystemCard = Boolean(
       selectedSystem && !(canvasLevel === "system" && selectedSystem.id === activeSystem?.id)
     );
     ```
   - Use `showSelectedGalaxyCard` and `showSelectedSystemCard` consistently in:
     - `hasSelection` (line 187)
     - `headerTitle` (lines 193–196)
     - Branch conditions (lines 526 and 563)
   - Keep `targetGalaxy` / `targetSystem` (lines 131–132) computing stats for `activeGalaxy` / `activeSystem` when no card is selected so the default level summary branch (lines 609–646) stays populated with accurate counts.
   - Expected Inspector behavior in every state:
     - Universe level, nothing selected -> **Universe** summary (name, galaxy count, system count)
     - Universe level, galaxy card selected/dragged -> Galaxy stats + **"Enter galaxy"**
     - Galaxy level, nothing selected -> **Galaxy** summary (`activeGalaxy.name`, system/star/link counts, no "Enter galaxy" button)
     - Galaxy level, star system card selected/dragged -> Star system stats + **"Open star system"**
     - Star system level, nothing selected -> **Star system** summary (`activeSystem.name`, rev/stars/links/constellations, unloaded hint if lazy-loading, no "Open star system" or "Enter galaxy" button)
     - Star system level, star or connection selected -> Star or Connection editor (unchanged)

#### Edge Cases & Anti-Patterns
- Verify clicking an item in `WayfinderRail` still navigates cleanly and clears stale card selections via `navigateLevel` (`App.jsx:858-866`).
- Do not change `selectedStar` or `selectedConnection` behavior.

---

### Item 5 — Sidebars Minimized by Default + First-Visit Spotlight Navigation Guide

#### Default Rail State (`App.jsx:240-243`)
- Change:
  - `useState(true)` -> `useState(false)` for `leftRailOpen`
  - `useState(true)` -> `useState(false)` for `inspectorOpen`
  - `useState("peek")` -> `useState("collapsed")` for `mobileSheet`
- Existing integration already supports collapsed Inspector cleanly (`CanvasPrototype.jsx` already receives `showInspectInToolbar={isMobileLayout || !inspectorOpen}` and `openEdgeCardOnSelect={!inspectorOpen || isMobileLayout}`).
- Verify clicking `"Inspect"` inside a star's floating toolbar or edge quick card still opens the Inspector (`setInspectorOpen(true)` on desktop, `setMobileSheet("full")` on mobile).

#### Guide Storage Helper (New small module: `Zenith/frontend/src/features/workspace/onboarding-guide.js`)
Follow the exact `try/catch` storage pattern from `cosmos-layout.js`:
- Storage key: `"zenith.onboarding-guide.v1:dismissed"`
- Export pure helpers (easy to unit test without DOM):
  - `ONBOARDING_STORAGE_KEY`
  - `GUIDE_STEPS` (ordered array of 5 concise steps; each has `id`, `title`, `body`, `targetSelector`, `placement`, `fallbackPlacement`)
  - `hasDismissedGuide(storage)` -> returns `boolean` (defaults to `false` if storage unavailable or throws)
  - `dismissGuide(storage)` -> writes `"1"`, returns `boolean` success (never throws)
  - `resetGuide(storage)` -> removes key, returns `boolean` success (never throws)

#### Proposed 5 Steps (Plain, Concise Copy)
1. **Your workspace map (`canvas`)** — "Zenith organizes ideas in three zoom levels: Universe → Galaxy → Star system. Every star and link lives inside a star system."
   - Target: `.canvas-wrap` (centered floating card, no clipped cutout)
2. **Wayfinder (`wayfinder`)** — "Open the Wayfinder tab to jump between galaxies, star systems, and stars, or filter by name."
   - Target: `.edge-tab.is-left` (fallback: `.left-rail` if the user opened it)
3. **Explore & arrange (`cosmos-card`)** — "Single-click or drag a card to highlight and move it. Double-click (or press Enter) to dive inside."
   - Target: first visible `.cosmos-card` (fallback: `.canvas-wrap` if a universe is empty or user is already in a star system)
4. **Inspector (`inspector`)** — "Open the Inspector tab to view details for whatever is selected, or edit star names, colors, descriptions, and tags."
   - Target: `.edge-tab.is-right` (fallback: `.inspector` if open; on mobile, `.sheet-handle-bar` or `.topbar`)
5. **Quick search & sharing (`topbar`)** — "Press `⌘K` (or click Search) to jump anywhere or replay this guide. Use the key icon to manage access and invite links."
   - Target: `.cmd-trigger` (fallback: `.topbar-right`)

> **Check for mobile (`<= 768px` or `mobilePreview`):** Keep the spotlight card anchored neatly near the bottom/top inside the `app-shell` bounds so it never overflows the 390px preview frame or covers its own **Next / Skip** buttons.

#### Guide Component (`Zenith/frontend/src/features/workspace/NavigationGuide.jsx`)
- **Zero new dependencies** — React + existing `lucide-react` icons + existing `Button` component + `atelier.css` tokens (`--bg-elevated`, `--border-strong`, `--accent-iris`, `--shadow-lg`, `--ease-out`).
- **Rendering rules:**
  - Only mounts when `!isEntry && guideOpen && sessionBootDone && !bootError && !pendingCustody && !viewerPrompt && !conflictOpen && !commandOpen && !sharingOpen && !createDialog.open`. (Never stacks on top of Custody, Viewer Join, Conflict, or Command Palette dialogs.)
  - Computes target element rect inside `shellRef.current` (so `mobilePreview` 390px frame coordinates work properly, not just full viewport coordinates!).
  - Re-measures on window resize, scroll, and step change via `ResizeObserver` / `resize` listener with graceful fallback to a centered card if the target selector is missing or zero-sized.
  - Renders a crisp spotlight highlight ring (subtle iris border + `box-shadow` dim scrim around the cutout, `pointer-events: none` on the ring itself) + a compact anchored popover card (`role="dialog"`, `aria-modal="false"`, `aria-labelledby`, `aria-describedby`).
  - Controls: Step counter (`1 / 5`), **Skip** (dismisses & persists), **Back** (hidden/disabled on step 1), **Next** / **Done** (finishes & persists).
  - Keyboard support: `Escape` dismisses, `ArrowRight` advances, `ArrowLeft` goes back (when focus is not inside a text input).
  - Respects `prefers-reduced-motion: reduce` (no transition animations on ring movement or card entry).
  - Focus moves cleanly to the guide card when opened and returns to a sensible control (or stays unobtrusive) when dismissed.

#### Wiring (`App.jsx` & `CommandPalette.jsx` & `workspace/index.js`)
- Export `NavigationGuide` and guide helpers from `Zenith/frontend/src/features/workspace/index.js`.
- In `App.jsx`:
  - State: `const [guideOpen, setGuideOpen] = useState(false);`
  - Auto-open effect: when `!isEntry && sessionBootDone && !bootError && !hasDismissedGuide()`, open the guide once (guarded by a ref so navigating between levels or resetting back to entry/sandbox in the same session doesn't nag repeatedly if already dismissed).
  - Dismiss handler: `dismissGuide(); setGuideOpen(false);`
  - Replay handler: `resetGuide(); setGuideOpen(true);`
  - Wait: if a user opens the guide via Replay from `CommandPalette` while inside a star system (no `.cosmos-card` visible), Step 3 cleanly falls back to `.canvas-wrap` so the guide works at every level.
  - Add `"Show navigation guide"` action in `CommandPalette.jsx` (`meta: "Guide"`, `onOpenGuide`).
- Style additions in `Zenith/frontend/src/styles/atelier.css` (new focused `.guide-*` block using existing tokens and a dedicated z-index above `--z-rails` and below `--z-modal`, e.g., check existing `--z-*` variables first before choosing the exact value).

#### Edge Cases & Anti-Patterns
- Do not install `driver.js`, `intro.js`, `shepherd.js`, or any external tour library (Article V — KISS).
- Do not hardcode `position: fixed` viewport coordinates without offsetting by `shellRef.current.getBoundingClientRect()` (that would break inside the 390px `mobilePreview` frame!).
- Do not mutate `localStorage` without `try/catch` (private browsing / restricted storage).
- Do not show the guide while `CustodyModal`, `ViewerJoinDialog`, or `bootError` is active.
- Do not touch `.edge-tab.is-left` or `.level-hint` CSS positions (reserved for Item 3's separate conversation).

---

## 4. Ordered Implementation Steps

1. **Write failing unit tests first (Article VI):**
   - `Zenith/frontend/src/features/cosmos/CosmosStage.test.js` (or extend existing test file if preferred): verify drag-start triggers selection with `{ openMobileSheet: false }` and closes context menu.
   - `Zenith/frontend/src/features/canvas-prototype/canvas-drag-selection.test.js` (or extend existing `CanvasPrototype` test file): verify star drag-start selects the star with `{ openMobileSheet: false }` when `canEdit` is `true`.
   - `Zenith/frontend/src/features/workspace/InspectorRail.test.js`: verify all 6 Inspector states (Universe empty, Universe + galaxy selected, Galaxy empty with NO "Enter galaxy", Galaxy + system selected, System empty with NO "Enter galaxy"/"Open star system", and defensive guards when `selectedGalaxy.id === activeGalaxy.id` or `selectedSystem.id === activeSystem.id`).
   - `Zenith/frontend/src/features/workspace/onboarding-guide.test.js`: verify `hasDismissedGuide`, `dismissGuide`, `resetGuide` with fake storage and throwing storage, plus `GUIDE_STEPS` integrity (unique IDs, non-empty title/body/selector).
2. **Implement Item 1 & Item 2 (small, isolated bug fixes):**
   - `CosmosStage.jsx`, `CanvasPrototype.jsx` (and `usePrototypeGraph.js` if needed for forwarding `options`)
   - `App.jsx` (`selectedGalaxy`/`selectedSystem` `: null`, clear 4 initial `galaxies[0]` auto-selections, mobile-safe drag selection callback)
   - `InspectorRail.jsx` (`showSelectedGalaxyCard` / `showSelectedSystemCard` defensive guards)
3. **Implement Item 5 (collapsed rail defaults + spotlight guide):**
   - `onboarding-guide.js`
   - `NavigationGuide.jsx`
   - `workspace/index.js`
   - `CommandPalette.jsx` (`"Show navigation guide"`)
   - `App.jsx` (`leftRailOpen: false`, `inspectorOpen: false`, `mobileSheet: "collapsed"`, guide state/handlers/mount)
   - `styles/atelier.css` (`.guide-*` styles + `prefers-reduced-motion`)
4. **Stop for human review.** Do not execute tests, builds, dev servers, or browser checks until the user approves with `"Human review approved; run verification."`.

---

## 5. Constitution Compliance

**Article II (Knowledge-First):**
- Verified every root cause, prop signature, and line number directly against `App.jsx`, `CosmosStage.jsx`, `CanvasPrototype.jsx`, `InspectorRail.jsx`, `CommandPalette.jsx`, `atelier.css`, `b6-live-viewing/slices.md`, and `domain-glossary.md`.
- No unverified external library APIs introduced.

**Article III (SOLID Principles):**
- Storage and step definitions live in pure `onboarding-guide.js`; positioning and rendering live in `NavigationGuide.jsx`; `App.jsx` only coordinates state and callbacks.
- Reuses existing `InspectorRail` summary fallback instead of adding duplicate summary JSX.

**Article IV (DRY):**
- Reuses `Button`, existing CSS variables, and the `cosmos-layout.js` storage pattern.
- Single `showSelectedGalaxyCard` / `showSelectedSystemCard` guards drive header title, clear button, and body rendering in `InspectorRail.jsx`.

**Article V (KISS):**
- Frontend-only changes, **zero new dependencies**.
- Real-time multiplayer presence (Item 4) is explicitly deferred to B6 instead of hacking polling or fake presence onto REST.

**Article VI (Test-First):**
- Focused `bun test` tests authored before implementation code covering drag selection, Inspector state matrix, and guide storage helpers.

**Article IX (Security by Default):**
- No user-supplied HTML or unvalidated storage content; guide reads/writes only a literal `"1"` flag under a fixed key.
- No secrets, credentials, or backend auth surfaces touched.

**Article XI (Parallel Orchestration Safety):**
- If splitting across agents, assign exclusive file locks:
  - Track A (Items 1 + 2): `CosmosStage.jsx`, `CanvasPrototype.jsx`, `usePrototypeGraph.js`, `InspectorRail.jsx`, and their tests.
  - Track B (Item 5 guide module): `onboarding-guide.js`, `NavigationGuide.jsx`, `CommandPalette.jsx`, `workspace/index.js`, `atelier.css`, and `onboarding-guide.test.js`.
  - Integrator (`App.jsx` only): single owner for `App.jsx` changes combining Tracks A and B.

---

## 6. Deferred Items

- **Item 3 (`.level-hint` vs. `.edge-tab.is-left` top-left conflict):** Separate conversation needed before treating Item 5's collapsed default as ready for end-user testing.
- **Item 4 (Kahoot-style `[Adjective] [Noun]` session names + live dragging/editing pill):** Deferred to `docs/plans/backend/backend-persistence/phases/b6-live-viewing/slices.md` (WebSocket live viewing phase).

---

## 7. Definition of Done (After Verification Approval)

- [ ] Clicking **and** dragging any galaxy card, star system card, or star highlights it immediately (and on mobile does not pop the bottom sheet open mid-drag).
- [ ] Entering a galaxy or star system updates the right-hand Inspector dynamically; **"Enter galaxy"** never displays when already inside that galaxy, and **"Open star system"** never displays when already inside that star system.
- [ ] Entering a universe starts with no galaxy pre-selected, Wayfinder collapsed, Inspector collapsed, and mobile bottom sheet `"collapsed"`.
- [ ] First-time visitors see the 5-step spotlight navigation guide once; skipping or finishing persists in `localStorage`; `"Show navigation guide"` in `⌘K` replays it cleanly on both desktop and 390px mobile preview.
- [ ] `bun run test && bun run build` pass (after explicit `"Human review approved; run verification."`).
- [ ] Separate browser check (after separate explicit approval) confirms visual spotlight positioning, drag highlight smoothness, and reduced-motion behavior.
