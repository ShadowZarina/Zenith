# Zenith design guide

> **Updated December 26, 2026:** The visual and layout direction is now locked as **Quiet Spatial Atelier**. See [design-system-and-handoff.md](../plans/frontend/design-system-and-handoff.md) for exact tokens, library choices, interaction rules, and implementation mapping, and [zenith-hybrid/index.html](../mocks/zenith-hybrid/index.html) for the interactive reference mock.

## Purpose

Zenith should feel **playfully productive** (Figma / Notion energy) with **mindmap clarity first, interstellar simulation second**. Deep twilight calm during thinking, paired with subtle aurora borealis mystique and brief, tactile moments of awe when joining a room, zooming between cosmic layers, or forming a constellation. It should never feel like a game HUD, cyberpunk dashboard, or stock SaaS template.

## Cosmic Zoom Hierarchy

Zenith is one continuous zoomable map (`Universe ⇄ Galaxy ⇄ Star system → Stars`):

| Level | What the canvas displays | Primary navigation |
| --- | --- | --- |
| **Entry** | Compact centered `« Zenith »` masthead, room-code join, sandbox entry, create/custody & recover dialogs | Margin constellations frame the doorway |
| **Universe** | Galaxy template cards | Click to inspect; double-click / `Enter →` / Wayfinder tree / breadcrumb to zoom-warp into a galaxy |
| **Galaxy** | Star system template cards (`General` default + custom systems) | Click to inspect; double-click / `Open →` / Wayfinder tree / breadcrumb to zoom-warp into a system |
| **Star system** | Editable star template tiles & opt-in hairline connections | Drag stars, connect, inspect, edit details/tags/optional labels |

## Workspace Layout (3-Column, Zero Bottom Clutter)

```text
Slim 48px topbar: Home / Universe / Galaxy / System  |  Search ⌘K  |  Role · rev  |  Keys · Lab
┌──────────────┬─────────────────────────────────────────┬──────────────────┐
│ Wayfinder    │ Dotted aurora-twilight canvas           │ Inspector        │
│ + Galaxy/    │                                         │ Selected entity  │
│   System/Star│  [box template cards / star tiles]      │ Name, swatches,  │
│ Filter       │  contextual NodeToolbar above selected  │ description,     │
│ Tree (keys)  │  unlabeled hairline links by default    │ tags, links      │
│ single-line  │                            [− 100% + F] │                  │
└──────────────┴─────────────────────────────────────────┴──────────────────┘
```

- When collapsed, `Wayfinder` and `Inspector` tuck into sleek **icon-only edge-seam reopen tabs** that reveal their name on hover/focus.
- On mobile (`<= 768px`), `Wayfinder` becomes a slide-over drawer and `Inspector` becomes a peekable bottom sheet (`collapsed / peek / full`).

## Interaction Rules

- **Adding stars:** Left `Wayfinder` header button, **right-click empty canvas** context menu, double-click empty canvas, `N`, or `⌘K`. Never clutter the canvas with floating bottom toolbars.
- **Connections:** Hairline edges are **unlabeled by default**; adding a label in the Inspector or inline popover displays a crisp `5px`-radius midpoint tag. Cross-system and cross-galaxy links are prohibited.
- **Selection:** Calm single border + soft wash highlight — **no robotic corner brackets or targeting reticles**. Never rely on color alone for selection, isolated stars, or connect-source states.
- **Motion:** Origin-pinned space-travel zoom between levels, one-shot ripples on creation, and gentle shake on invalid/blocked actions. Zero idle pulses or bounce. Always honor `prefers-reduced-motion`.

## Template Slots & Asset Direction for Xiaohua

Until final art arrives, all entities render as **explicit rounded-square template cards/tiles** (`data-sprite-slot="star" | "medallion" | "backdrop"`) with matching rounded-square color swatches so sprites drop straight in with zero layout shift:

| Slot | Job |
| --- | --- |
| `star` | Normal, selected, isolated, and connect-source states inside a star system |
| `medallion` | Universe/galaxy emblem and outer-layer template cards |
| `backdrop` | Aurora/nebula corner washes and etched astrolabe arcs |
| Empty state art | Calm invitation before the first star is placed |
| Icons | `lucide-react` (`strokeWidth={1.5}`) supporting actions without replacing clear labels |

## Style Limits

- Deep twilight slate-indigo charcoal (`#161822`–`#202331`) with restrained aurora teal (`#7cc0b5`), twilight iris (`#b9b0e4`), astral blue (`#9ac0ec`), and sparse scarlet-nexus garnet (`#c96b7c`). No neon purple-to-blue gradients.
- Architectural `4px–8px` radii across chrome; full circles reserved strictly for status dots and the astrolabe medallion.
- WCAG AA (`>= 4.5:1`) contrast over every surface and background wash.
- Use `@base-ui/react` primitives (with `cosscom/ui`-style thin wrappers) and `Newsreader` + `Inter` + `JetBrains Mono` bundled via Fontsource — never accept generic default component styling.

## Later Visual Work (Xiaohua)

- Replace `star`, `medallion`, and `backdrop` template slots with final painted sprites and subtle surface textures.
- Fine-tune aurora wash intensity, constellation naming, and optional visual flair after core B2–B4 backend integration lands.
