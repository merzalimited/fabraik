---
description: "This page holds the documentation's tokens and indexes the component patterns of each surface: the documentation site and the Herdr add-on."
---

# Design system

This page holds the documentation's tokens and indexes the component patterns of each surface: the documentation site and the Herdr add-on.

## Documentation identity

These tokens define the documentation's identity, which [the repository documents site](DESIGN-SYSTEM-SITE.md#repository-documents-site)
takes. The [documentation standard](../src/docs/DOCUMENTATION-STANDARD.md), with [its Fabraik addition](../.agents/DOCUMENTATION.md), owns content; these tokens and the site's patterns own its presentation.

### Tokens

Root rem units use the browser’s 16px default.

| Token | Value |
|---|---|
| `paper` | `#ffffff` |
| `panel` | `#eef3f8` |
| `ink` | `#182638` |
| `muted` | `#44576d` |
| `link` | `#155a75` |
| `checkpoint` | `#9b4d13` |
| `font-text` | `"Instrument Sans Variable", "Trebuchet MS", Arial, sans-serif` |
| `font-code` | `ui-monospace, monospace` |
| `text-small` | `.875rem` |
| `text-table` | `1rem` |
| `text-hero` | `clamp(2.5rem, 1.75rem + 3vw, 3.5rem)` |
| `text-lead` | `1.25rem` |
| `text-h1` | `2.25rem` |
| `text-h2` | `1.625rem` |
| `text-h3` | `1.25rem` |
| `weight-heading` | `600` |
| `space-1` | `.25rem` |
| `space-2` | `.5rem` |
| `space-3` | `.75rem` |
| `space-4` | `1rem` |
| `space-6` | `1.5rem` |
| `space-8` | `2rem` |
| `prose-width` | `68ch` |
| `reader-column` | `14rem` |
| `border` | `1px` |
| `checkpoint-rule` | `4px` |
| `focus-width` | `3px` |
| `focus-offset` | `3px` |
| `radius` | `.5rem` |
| `control-size` | `2.75rem` |
| `logo-height` | `max(1.5rem, 24px)` |

Each semantic colour has a dark value, which applies under `data-theme="dark"`:

| Token | Dark value |
|---|---|
| `paper` | `#182638` |
| `panel` | `#24364b` |
| `ink` | `#eef3f8` |
| `muted` | `#bccbda` |
| `link` | `#8bd5ef` |
| `checkpoint` | `#f4b477` |

The body line height is 1.65, and the build footer and the landing page's lead use 1.5. Headings use line height 1.15
for h1 and 1.25 for h2 and h3, and the landing page's h1 uses 1.05. Letter spacing is `-0.01em` on h1 and `-0.02em` on
the landing page's h1. Zero, font weight 700, the colour swatch's `1em` size, `50%` radius and `middle` alignment, the landing table's `100%` width, the generator's `997px` desktop
breakpoint, `1.5rem` (the WCAG 2.5.8 minimum target size), the visually hidden
box's `1px` size and `inset(50%)` clip, and these line heights and letter spacings are structural literals.

## Surfaces

Start at the page for the surface you change, and follow its links to any other page whose rules govern that change.

| Surface | Page |
|---|---|
| The repository documents site: theme mapping and component patterns | [DESIGN-SYSTEM-SITE.md](DESIGN-SYSTEM-SITE.md) |
| The Herdr add-on's Agents delivery controls, queue panel and spaces list, and the queue panel's per-theme palette | [DESIGN-SYSTEM-HERDR.md](DESIGN-SYSTEM-HERDR.md) |
| The Decisions, Floor, Board and Settings views over the Herdr window, their shared header and the Board's Also waiting strip | [DESIGN-SYSTEM-VIEWS.md](DESIGN-SYSTEM-VIEWS.md), the [Floor](DESIGN-SYSTEM-VIEWS.md#floor-view), [shared side sheet](DESIGN-SYSTEM-VIEWS.md#shared-side-sheet) and [Board](DESIGN-SYSTEM-VIEWS.md#board-view) |

## Where to go next

- [The brand rules](BRAND.md) own the logo and icon artwork and how to use it.
- [Build and publish the docs site](HTML-RENDERING.md) says how to build, publish and recover the site.
- [The documentation site](DOCS-SITE.md) explains which file owns each part of the site and what its tests prove.
- [The documentation standard](../src/docs/DOCUMENTATION-STANDARD.md) says how the documents the site shows are written.
