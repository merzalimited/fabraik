---
description: This folder holds Fabraik's logo files and the rules for using them.
---

# Fabraik logo

This folder holds Fabraik's brand assets: **The Proof Forge** mark (a faceted steel anvil cradling a forged amber billet) paired with the `Fabraik` wordmark. Every file draws the mark and wordmark as vector paths, so none needs a font installed. Use the SVG (Scalable Vector Graphics) file wherever it is accepted and its PNG (Portable Network Graphics) export elsewhere.

## Files

| File | Use |
|---|---|
| `logo-on-dark.svg` / `.png` | The full lockup (Proof Forge mark and `Fabraik` wordmark) on a dark background |
| `logo-on-light.svg` / `.png` | The full lockup on a white or light background |
| `logo-mono-white.svg` / `.png` | Single-ink white lockup, on a photo or a dark coloured background |
| `logo-mono-navy.svg` / `.png` | Single-ink navy lockup (`#182638`), for print or light monochrome surfaces |
| `mark-on-dark`, `mark-on-light`, `mark-mono-white`, `mark-mono-navy`, each `.svg` / `.png` | The Proof Forge mark alone, where the name already appears or space is tight |
| `icon.svg`, `icon-180.png`, `icon-512.png` | App, home-screen and profile icon: a `#111C2A` navy square with centered padding so platform circle and squircle crops never clip the mark |
| `favicon.svg` | Browser-tab icon that switches colours with the browser's light or dark theme |
| `favicon-dark-16/32/48.png`, `favicon-light-16/32/48.png` | Fallback tab icons for browsers without SVG favicons |

## Favicon, in the page head

These lines assume the files are served beside the page; change the paths to wherever they are served. A PNG fallback cannot follow the browser's theme, so these lines use the light-theme version, which suits the more common light tab. For a site whose readers mostly use dark tabs, use `favicon-dark-32.png` instead.

```html
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<link rel="icon" type="image/png" sizes="32x32" href="favicon-light-32.png">
<link rel="apple-touch-icon" sizes="180x180" href="icon-180.png">
```

The browser then shows `favicon.svg` in the tab, the PNG where it cannot use an SVG icon, and `icon-180.png` as the home-screen icon.

## Rules

- **Clear space:** keep empty space around the logo at least as wide as the amber billet's half-width (one quarter of the mark's width) on every side.
- **Smallest size:** use the full logo at 24 pixels tall or larger; below that, use the standalone Proof Forge mark or favicon.
- **Keep the negative-space channel:** the diagonal gap between the amber billet and the anvil's V-cradle is part of the mark; never close or fill it.
- **Don't recolour, stretch, outline or add effects.** Pick the file made for the background instead.

## Colours

| Role | On dark | On light |
|---|---|---|
| Anvil steel facets | `#E0F5FC` to `#76B6D2` sky, `#85C9E5` to `#39799E` tempered shade | `#227391` to `#0F4C64` teal, `#13516B` to `#0A3447` deep shade |
| Forged billet | `#FFE0AC` to `#E67D43` amber (`#FFD49A` highlight, `#D9733E` shade) | `#B85C14` to `#7C3808` deep amber (`#B85C14` highlight, `#7C3808` shade) |
| Wordmark | `#EEF3F8` | `#182638` |
| Single-ink mono | `#FFFFFF` | `#182638` |
| Background | `#111C2A` navy (icon) / `#182638` dark canvas | `#FFFFFF` |

By the WCAG (Web Content Accessibility Guidelines) contrast formula, every light-mode colour reaches at least 4.5 to 1 on white. These are the logo's colours only; the documentation site's own semantic colours are tokens in [the design system](DESIGN-SYSTEM.md).

## Type

The `Fabraik` wordmark is set in Instrument Sans Bold, an open-source typeface under the SIL Open Font Licence, with hand-tuned spacing and optical alignment against The Proof Forge mark. Every letter is converted to vector path outlines, so the files carry no font dependency.

## Changing the logo

The files are finished artwork: the repository holds no source that regenerates them. So a change to the logo replaces the whole set with new artwork. The documentation site serves this folder at its root. [The design system](DESIGN-SYSTEM-SITE.md#component-patterns) names the five files its pages use, so a replacement keeps those file names and is the only change needed.

## Where to go next

- [The design system](DESIGN-SYSTEM-SITE.md#component-patterns) names the five logo files the site's pages use.
- [The documentation site](DOCS-SITE.md) explains how the site is built and served.
