# Item 5 Plan: Minimized Sidebars & Spotlight Navigation Guide

**Created**: 2026-12-29  
**Persona**: Kairou (Architect)  
**Parent Plan**: [scratch-fixes-plan.md](file:///c:/Users/Peace/Documents/vscode/Personal%20Projects/Zenith/docs/plans/frontend/scratch-fixes-plan.md)  
**Source**: [scratch.txt](file:///c:/Users/Peace/Documents/vscode/Personal%20Projects/Zenith/docs/scratch.txt)  
**Status**: Execution-ready specification — awaiting confirmation on open visual/interaction details before code edits  
**Constitution**: Compliant with `.agent/personas/CONSTITUTION.md`

---

## 1. Scope & Coordination Boundaries

This plan refines **Item 5** from `docs/plans/frontend/scratch-fixes-plan.md` into an execution-ready blueprint:

1. **Collapsed defaults on workspace load (`App.jsx`):**
   - `leftRailOpen`: `false` (Wayfinder collapsed to `.edge-tab.is-left`)
   - `inspectorOpen`: `false` (Inspector collapsed to `.edge-tab.is-right`)
   - `mobileSheet`: `"collapsed"` (mobile Inspector bottom sheet collapsed to `50px` / `52px` handle bar)
2. **Lightweight 5-step spotlight navigation guide (zero new packages):**
   - `Zenith/frontend/src/features/workspace/onboarding-guide.js` (steps + `localStorage` persistence + pure positioning math)
   - `Zenith/frontend/src/features/workspace/NavigationGuide.jsx` (spotlight overlay + anchored step card using existing `Button`, `lucide-react`, and `atelier.css` tokens)
   - `Zenith/frontend/src/features/workspace/CommandPalette.jsx` (`"Show navigation guide"` action)
   - `Zenith/frontend/src/features/workspace/index.js` (exports)
   - `Zenith/frontend/src/styles.css` + `Zenith/frontend/src/styles/atelier.css` (`--z-guide` token + `.guide-*` styles + `prefers-reduced-motion`)

### Coordination with Parallel Items

- **Items 1 & 2 (parent conversation):** Currently active in `App.jsx`, `CosmosStage.jsx`, `CanvasPrototype.jsx`, `usePrototypeGraph.js`, and `InspectorRail.jsx`. All standalone Item 5 files (`onboarding-guide.js`, `NavigationGuide.jsx`, `CommandPalette.jsx`, `workspace/index.js`, `styles.css`, `atelier.css`, and new test files) have **zero overlap** with Items 1 & 2. The `App.jsx` integration hunk in Section 5 is isolated so it can be applied cleanly once `App.jsx` is clear.
- **Item 3 (`.edge-tab.is-left` vs. `.level-hint` overlap):** Resolved in the parent conversation by moving `.level-hint` to the bottom-left corner (`bottom: 14px; left: 14px;` on desktop, `left: 10px; bottom: 72px;` on mobile `<= 768px`, `left: 10px; bottom: 68px;` in `mobilePreview`, with ellipsis truncation matching `.zoom-pill`). Do not move `.level-hint` or `.edge-tab.is-left` back to conflicting spots.
- **Mobile bottom-bar spacing check (added 2026-12-29):** Because Item 5 defaults `mobileSheet` to `"collapsed"` (`50px` / `52px` handle bar vs. `"peek"`), verify whether `.zoom-pill` and `.level-hint` should stay at `bottom: 68px`–`72px` or drop lower/adjust dynamically when the mobile bottom sheet is collapsed (and leave room for React Flow's attribution badge if kept visible).
- **Item 4 (`[Adjective] [Noun]` session names + live drag pill):** Deferred to B6 (`docs/plans/backend/backend-persistence/phases/b6-live-viewing/slices.md`).
- **Verification rule (BALAI OS Rule #7):** Do not run `bun test`, builds, dev servers, or browser checks until explicit user approval (`"Human review approved; run verification."`).

---

## 2. Verified Visual & CSS Layering Details

### Exact `--z-*` Stack (`Zenith/frontend/src/styles.css`)

Existing layering tokens observed in `Zenith/frontend/src/styles.css`:

| Token | Value | Used By |
| --- | --- | --- |
| `--z-canvas` | `1` | `.canvas-world` |
| `--z-canvas-ui` | `12` | `.edge-tab`, `.level-hint`, `.zoom-pill` |
| `--z-toolbar` | `20` | `.react-flow__node-toolbar` |
| `--z-rails` | `30` | `.left-rail`, `.inspector` |
| `--z-header` | `40` | `.topbar` |
| **`--z-guide` (new)** | **`45`** | **`.guide-layer` (spotlight + popover card)** |
| `--z-popover` | `55` | `.lab-popover`, `.crumb-popover`, `.health-popover`, Base UI popovers/menus |
| `--z-drawer` | `65` | `SharingDrawer` (`+ 1` viewport) |
| `--z-dialog` | `75` | `CommandPalette`, `CustodyModal`, `ConflictDialog`, `CreateEntityDialog`, `ViewerJoinDialog` (`+ 1` viewport) |
| `--z-toast` | `90` | `.toast-region` |

**Why `--z-guide: 45`:**
- Step 5 highlights `.cmd-trigger` inside `.topbar` (`z-index: 40`), and Steps 2 & 4 may highlight open rails (`z-index: 30`), so the guide must sit above `--z-header` (`40`).
- Popovers (`55`, including `LabDrawer`), drawers (`65`), modals (`75`), and toasts (`90`) remain above the guide so users can still inspect Lab (`mobilePreview`) or receive error/sync toasts without being obscured.

### Scoping Inside `.app-shell` & 390px `mobilePreview` Frame

Verified in `Zenith/frontend/src/styles/atelier.css`:
- `.app-shell` has `position: relative; width: 100%; height: 100%; overflow: hidden;`.
- `.app-shell.is-mobile-preview` has `width: 390px; max-width: 100%; height: min(820px, calc(100dvh - 32px)); border-radius: 24px; transform: translateZ(0); contain: layout paint;`.

Therefore:
- `<NavigationGuide>` MUST render **inside `.app-shell`** (not via `document.body` portal) with `position: absolute; inset: 0;`.
- Target coordinates MUST be computed relative to `shellRef.current.getBoundingClientRect()`:
  ```js
  {
    left: targetRect.left - shellRect.left,
    top: targetRect.top - shellRect.top,
    width: targetRect.width,
    height: targetRect.height,
  }
  ```
- This single coordinate system works identically for full-bleed desktop, narrow mobile (`<= 768px`), and the centered 390px `mobilePreview` frame.

### Off-Screen Collapsed Rail Guard (Critical CSS Catch)

Verified in `WayfinderRail.jsx` and `InspectorRail.jsx`:
- On desktop (`!isMobileLayout`), `.left-rail.is-collapsed` stays in the DOM shifted off-screen (`margin-left: -252px`), and `.inspector.is-collapsed` stays in the DOM shifted off-screen (`margin-right: -320px`).
- On mobile (`isMobileLayout`), `.edge-tab.is-right` is **not rendered**; instead `.inspector` sits along the bottom edge (`height: 50px` in `mobilePreview`, `52px` at `<= 768px`) with `.sheet-handle-bar` inside it.

**Resolution rule:**
- Every step uses an ordered `targetSelectors` array.
- `resolveVisibleTarget(shellEl, selectors)` queries each selector in order and accepts the first element whose `getBoundingClientRect()` has `width > 0 && height > 0` **and** overlaps the visible `shellRect` (`rect.right > shellRect.left && rect.left < shellRect.right && rect.bottom > shellRect.top && rect.top < shellRect.bottom`).
- This guarantees collapsed off-screen desktop rails are skipped, while mobile Step 4 skips the absent `.edge-tab.is-right` and cleanly highlights the collapsed `.inspector` bottom bar.

---

## 3. File-by-File Specification

### A. `Zenith/frontend/src/features/workspace/onboarding-guide.js`

Pure module (zero DOM side effects at import time, easy to test under `bun:test`):

1. **Constants:**
   - `ONBOARDING_STORAGE_KEY = "zenith.onboarding-guide.v1:dismissed"`
   - `GUIDE_STEPS` (5 steps):
     1. `{ id: "canvas", title: "Your workspace map", body: "Zenith organizes ideas in three zoom levels: Universe → Galaxy → Star system. Every star and link lives inside a star system.", targetSelectors: [], placement: "center" }` *(centered floating card without an awkward full-screen cutout)*
     2. `{ id: "wayfinder", title: "Wayfinder", body: "Open the Wayfinder tab to jump between galaxies, star systems, and stars, or filter by name.", targetSelectors: [".edge-tab.is-left", ".left-rail"], placement: "right", fallbackPlacement: "bottom" }`
     3. `{ id: "cosmos-card", title: "Explore & arrange", body: "Single-click or drag a card to highlight and move it. Double-click (or press Enter) to dive inside.", targetSelectors: [".cosmos-card", ".star-sprite", ".canvas-wrap"], placement: "bottom", fallbackPlacement: "center" }`
     4. `{ id: "inspector", title: "Inspector", body: "Open the Inspector tab to view details for what you select, or edit star names, colors, notes, and tags.", targetSelectors: [".edge-tab.is-right", ".inspector"], placement: "left", fallbackPlacement: "top" }`
     5. `{ id: "topbar", title: "Quick search & sharing", body: "Press ⌘K (or tap Search) to jump anywhere or replay this guide. Use the key icon to manage access and invite links.", targetSelectors: [".cmd-trigger", ".topbar-right"], placement: "bottom", fallbackPlacement: "bottom" }`

2. **Storage helpers (`try/catch`, matching `cosmos-layout.js`):**
   - `hasDismissedGuide(storage = getDefaultStorage())` -> `boolean` (`storage?.getItem(ONBOARDING_STORAGE_KEY) === "1"`, returns `false` if unavailable or throws).
   - `dismissGuide(storage = getDefaultStorage())` -> `boolean` (sets `"1"`, never throws).
   - `resetGuide(storage = getDefaultStorage())` -> `boolean` (removes key, never throws).

3. **Pure layout math helpers (unit-tested without DOM):**
   - `isRectVisibleWithinShell(rect, shellRect)` -> `boolean`.
   - `computeSpotlightBox(targetBox, shellSize, padding = 6)` -> clamped `{ left, top, width, height, radius }` inside `shellSize` (or `null` when centered).
   - `computeGuideCardPosition({ targetBox, shellSize, cardSize, placement, isMobile })`:
     - On desktop (`!isMobile && shellSize.width > 480`): places card adjacent to `targetBox` using preferred `placement` (`right`, `left`, `bottom`, `top`), flipping or falling back cleanly if space is tight, and clamping within `12px` inset from all shell edges (`top >= 56px` so Topbar stays clear unless targeting Topbar itself).
     - On mobile (`isMobile || shellSize.width <= 480`): uses a single-column card (`width = min(336, shellSize.width - 24)`) centered horizontally (`left = (shellSize.width - cardWidth) / 2`) and placed either below `targetBox` (when target is in the upper half) or above `targetBox` (when target is in the lower half, e.g., mobile `.inspector` bottom sheet), clamped within `[56px .. shellSize.height - 64px]` so it never overflows the 390px frame or hides its own controls.

### B. `Zenith/frontend/src/features/workspace/NavigationGuide.jsx`

- Props: `{ open = false, shellRef, canvasLevel = "universe", isMobileLayout = false, onDismiss }`
- State:
  - `stepIndex` (`0 .. GUIDE_STEPS.length - 1`), resets to `0` whenever `open` transitions from `false` to `true`.
  - `layout` (`{ spotlight, cardStyle, centered }`) measured via `useLayoutEffect` / `requestAnimationFrame` on `open`, `stepIndex`, `canvasLevel`, `isMobileLayout`, window `resize`, and `ResizeObserver` on `shellRef.current`.
- Accessibility & keyboard handling:
  - Container `.guide-layer` (`aria-hidden={!open}`) renders `.guide-scrim` (visual dim when centered, or `.guide-spotlight` cutout `box-shadow: 0 0 0 9999px rgba(10, 12, 18, 0.56)` when targeting an element) + `.guide-card` (`role="dialog"`, `aria-modal="false"`, `aria-labelledby="guide-step-title"`, `aria-describedby="guide-step-body"`, `tabIndex={-1}`).
  - Focus moves to `.guide-card` when `open` becomes `true` (`focus({ preventScroll: true })`).
  - Window `keydown` listener while `open`:
    - `Escape`: calls `onDismiss?.()`
    - `ArrowRight`: advances step (or ignores on last step; Enter/button finishes)
    - `ArrowLeft`: goes back one step (when `stepIndex > 0`)
    - Ignores `ArrowLeft`/`ArrowRight` if `event.target` is an `input`, `textarea`, `select`, or `[contenteditable="true"]`.
- Card anatomy (calm Atelier styling):
  - Header row: kicker (`GUIDE · 1 / 5`) + compact close `X` icon button (`aria-label="Close navigation guide"`).
  - Title (`h2#guide-step-title`) + concise body (`p#guide-step-body`).
  - Footer row: subtle step dots + **Skip** (`Button variant="ghost" size="sm"`), **Back** (`Button size="sm"`, shown on steps 2–5), and **Next** / **Done** (`Button variant="primary" size="sm"`).

### C. `Zenith/frontend/src/features/workspace/CommandPalette.jsx` & `index.js`

- `CommandPalette.jsx`:
  - Add `onOpenGuide` prop.
  - Add action item in `Actions` group (near `Toggle Wayfinder` / `Toggle Inspector`):
    `{ id: "act-guide", group: "Actions", label: "Show navigation guide", meta: "Guide", run: () => onOpenGuide?.() }`
  - Include `onOpenGuide` in `useMemo` dependency array.
- `workspace/index.js`:
  - Export `NavigationGuide` from `./NavigationGuide.jsx`.
  - Export `GUIDE_STEPS`, `ONBOARDING_STORAGE_KEY`, `hasDismissedGuide`, `dismissGuide`, `resetGuide` from `./onboarding-guide.js`.

### D. `Zenith/frontend/src/styles.css` & `Zenith/frontend/src/styles/atelier.css`

- `styles.css`: add `--z-guide: 45;` between `--z-header: 40;` and `--z-popover: 55;`. (Note: global `@media (prefers-reduced-motion: reduce)` already exists at `styles.css:357-365`, collapsing all durations to `0.01ms`.)
- `atelier.css`: add a focused `.guide-*` section:
  - `.guide-layer`: `position: absolute; inset: 0; z-index: var(--z-guide); pointer-events: none;` (or `.guide-scrim` catching clicks — see Open Confirmations below).
  - `.guide-scrim`: full-bleed dim layer (`rgba(10, 12, 18, 0.56)`) used when no spotlight box is active (Step 1 / centered fallback).
  - `.guide-spotlight`: `position: absolute; border-radius: var(--radius-md); border: 1.5px solid var(--accent-iris-line); box-shadow: 0 0 0 9999px rgba(10, 12, 18, 0.56), 0 0 0 4px rgba(185, 176, 228, 0.14); pointer-events: none; transition: left 180ms var(--ease-out), top 180ms var(--ease-out), width 180ms var(--ease-out), height 180ms var(--ease-out);`
  - `.guide-card`: `position: absolute; width: 320px; max-width: calc(100% - 24px); pointer-events: auto; background: var(--bg-elevated); border: 1px solid var(--border-strong); border-radius: var(--radius-lg); box-shadow: var(--shadow-lg); padding: 14px 16px; display: flex; flex-direction: column; gap: 10px;` plus explicit `@media (prefers-reduced-motion: reduce)` transition override (`transition: none`) so spotlight reposition is instant when reduced motion is enabled.
  - Mobile rules (`@media (max-width: 768px)` and `.app-shell.is-mobile-preview`): `.guide-card { width: min(336px, calc(100% - 24px)); padding: 13px 14px; }`.

---

## 4. Ordered Implementation Steps (Test-First — Article VI)

1. **Write unit tests first (`bun:test`, pure module tests without DOM dependency):**
   - `Zenith/frontend/src/features/workspace/onboarding-guide.test.js`:
     - `GUIDE_STEPS` has 5 items with unique `id`s, non-empty `title`, `body`, and valid `targetSelectors` arrays.
     - `hasDismissedGuide`, `dismissGuide`, `resetGuide` round-trip with in-memory storage and safely return `false` when `storage` is `null` or throws `SecurityError`.
     - `isRectVisibleWithinShell` rejects off-screen collapsed rails (`right <= shell.left` or `left >= shell.right`) and zero-area rects.
     - `computeSpotlightBox` pads and clamps within `shellSize`.
     - `computeGuideCardPosition` keeps `.guide-card` strictly inside both `1280×800` desktop bounds and `390×820` `mobilePreview` bounds for every step placement.
2. **Implement standalone Item 5 files (no conflict with Items 1 & 2):**
   - `Zenith/frontend/src/features/workspace/onboarding-guide.js`
   - `Zenith/frontend/src/features/workspace/NavigationGuide.jsx`
   - `Zenith/frontend/src/features/workspace/CommandPalette.jsx`
   - `Zenith/frontend/src/features/workspace/index.js`
   - `Zenith/frontend/src/styles.css` (`--z-guide: 45;`)
   - `Zenith/frontend/src/styles/atelier.css` (`.guide-*` styles + reduced-motion rule)
3. **Apply `App.jsx` integration hunk (after Items 1 & 2 in `App.jsx` are settled):**
   - See exact hunk in Section 5 below.
4. **Stop for human review.** Do not run `bun test`, builds, dev servers, or browser checks until the user explicitly approves (`"Human review approved; run verification."`).

---

## 5. Exact `App.jsx` Integration Hunk

Designed to apply cleanly with zero conflict against Items 1 & 2:

```diff
--- a/Zenith/frontend/src/app/App.jsx
+++ b/Zenith/frontend/src/app/App.jsx
@@ imports (add to ../features/workspace/index.js import)
+  NavigationGuide,
+  dismissGuide,
+  hasDismissedGuide,
+  resetGuide,
```

```jsx
// Around lines 240–244 (collapsed defaults + guide state)
  const [leftRailOpen, setLeftRailOpen] = useState(false);
  const [leftRailMobileOpen, setLeftRailMobileOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [mobileSheet, setMobileSheet] = useState("collapsed");
  const [guideOpen, setGuideOpen] = useState(false);
  const hasAutoOpenedGuideRef = useRef(false);
```

```jsx
// Inside wipeToEntryWorkspace (around line 448)
    setCreateDialog({ open: false, kind: "star" });
    setGuideOpen(false);
```

```jsx
// Near derived flags (around line 1912)
  const canShowGuide = !isEntry
    && sessionBootDone
    && !bootError
    && !pendingCustody
    && !viewerPrompt
    && !conflictOpen
    && !commandOpen
    && !sharingOpen
    && !createDialog.open;

  useEffect(() => {
    if (!canShowGuide || hasAutoOpenedGuideRef.current) return;
    if (hasDismissedGuide()) {
      hasAutoOpenedGuideRef.current = true;
      return;
    }
    hasAutoOpenedGuideRef.current = true;
    setGuideOpen(true);
  }, [canShowGuide]);

  const handleDismissGuide = useCallback(() => {
    dismissGuide();
    setGuideOpen(false);
  }, []);

  const handleReplayGuide = useCallback(() => {
    resetGuide();
    setLabOpen(false);
    setGuideOpen(true);
  }, []);
```

```jsx
// Inside <CommandPalette ... /> (around line 2300)
              onToggleInspector={() => setInspectorOpen((v) => !v)}
              onOpenSharing={() => setSharingOpen(true)}
              onOpenGuide={handleReplayGuide}
              onOpenLab={() => setLabOpen(true)}
```

```jsx
// Inside .app-shell right after the {!isEntry ? (...) : ...} block (before <LabDrawer />)
        <NavigationGuide
          open={guideOpen && canShowGuide}
          shellRef={shellRef}
          canvasLevel={canvasLevel}
          isMobileLayout={isMobileLayout}
          onDismiss={handleDismissGuide}
        />
```

> **Note on `CustodyModal` timing:** Putting `!pendingCustody` in `canShowGuide` and only setting `hasAutoOpenedGuideRef.current = true` inside the `if (canShowGuide)` branch ensures a user creating a brand-new universe saves their owner key first, and sees the 5-step guide immediately after closing `CustodyModal`.

---

## 6. Open Visual / UX Details to Confirm Before Coding

1. **Backdrop click behavior while the guide is open:**
   - **Option A (Recommended):** Dim scrim blocks clicks behind the guide (`pointer-events: auto`) so users don't accidentally drag cards or leave the current view mid-tour, and clicking the scrim either does nothing or dismisses — confirm whether clicking outside the card should **dismiss** or **stay open until Skip / Done / Esc**.
   - **Option B:** Dim scrim lets clicks pass through (`pointer-events: none` except on `.guide-card`) so users can try opening Wayfinder or Inspector while reading each step.
2. **Step 1 (`Your workspace map`) visual treatment:**
   - **Option A (Recommended):** Centered welcome card over the dimmed workspace with **no** spotlight cutout box (avoids an awkward outline hugging the topbar/canvas edges).
   - **Option B:** Spotlight cutout around `.canvas-wrap` inset by `8px`.
3. **Standalone files now vs. waiting for Items 1 & 2:**
   - **Option A (Recommended):** Implement the standalone Item 5 files first (`onboarding-guide.js`, `NavigationGuide.jsx`, `CommandPalette.jsx`, `workspace/index.js`, `styles.css`, `atelier.css`, and unit tests) without touching `App.jsx`, then apply the `App.jsx` hunk once Items 1 & 2 land.
   - **Option B:** Hold all Item 5 edits until Items 1 & 2 land so everything lands in one pass.
4. **Mobile bottom-bar offset (`.zoom-pill` & `.level-hint`) when `mobileSheet === "collapsed"`:**
   - Confirm whether both stay fixed at `bottom: 68px`–`72px` (always clear of the `50px`–`52px` collapsed handle bar) or shift slightly closer to the handle bar when collapsed (leaving room for React Flow's attribution badge if it remains visible).

---

## 7. Constitution Compliance

- **Article II (Knowledge-First):** Verified `--z-*` tokens in `styles.css`, `.app-shell.is-mobile-preview` containment and off-screen rail CSS in `atelier.css`, and mobile sheet rendering in `WayfinderRail.jsx` / `InspectorRail.jsx`.
- **Article III (SOLID):** Pure step definitions, storage, and layout geometry live in `onboarding-guide.js`; DOM measurement and rendering live in `NavigationGuide.jsx`; `App.jsx` only coordinates open/dismiss/replay state.
- **Article IV (DRY):** Reuses `Button`, `atelier.css` surface/shadow/iris tokens, `prefers-reduced-motion` conventions, and `cosmos-layout.js`'s `try/catch` storage pattern.
- **Article V (KISS):** Zero external tour libraries; ~150 lines for geometry + storage and a single React component.
- **Article VI (Test-First):** `onboarding-guide.test.js` covers storage safety, step schema, off-screen rail filtering, and desktop/390px clamping before implementation.
- **Article IX (Security by Default):** Fixed literal `"1"` flag under versioned key; no user-supplied HTML or external network calls.
- **Article XI (Parallel Safety):** Zero file overlap with active Items 1 & 2 (`CosmosStage.jsx`, `CanvasPrototype.jsx`, `usePrototypeGraph.js`, `InspectorRail.jsx`, `App.jsx` deferred).
