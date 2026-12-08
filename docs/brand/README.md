---
description: This folder holds Fabraik's logo files and the rules for using them.
---

# Fabraik logo

This folder holds Fabraik's logo: the FabrAIk wordmark, whose first letter is the F mark. Every file draws the wordmark
as shapes, so none needs the font installed. Use the SVG (Scalable Vector Graphics) file wherever it is accepted and its
PNG (Portable Network Graphics) export elsewhere.

## Files

| File | Use |
|---|---|
| `logo-on-dark.svg` / `.png` | The full logo on a dark background |
| `logo-on-light.svg` / `.png` | The full logo on a white or light background |
| `logo-mono-white.svg` / `.png` | One colour, on a photo or a coloured background |
| `logo-mono-navy.svg` / `.png` | One colour, for print in a single ink |
| `mark-on-dark`, `mark-on-light`, `mark-mono-white`, `mark-mono-navy`, each `.svg` / `.png` | The F alone, where the name already appears or space is tight |
| `icon.svg`, `icon-180.png`, `icon-512.png` | App, home-screen and profile icon: a full navy square that platforms round or crop to a circle themselves |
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

- **Clear space:** keep empty space around the logo at least as wide as the F's upright on every side.
- **Smallest size:** the full logo at 24 pixels tall; below that, use the mark alone. The favicon draws one grid unit
  per pixel at 16 pixels, so its edges land on whole pixels at 16, 32 and 48 pixels.
- **Keep the gap:** the space between the F's upright and its amber top bar is part of the mark; never close it.
- **Don't recolour, stretch, outline or add effects.** Pick the version made for the background instead.

## Colours

| Role | On dark | On light |
|---|---|---|
| F upright and middle bar | `#8BD5EF` sky | `#155A75` teal |
| F top bar and "AI" | `#F4B477` amber | `#B85C14` amber |
| Wordmark | `#EEF3F8` | `#182638` |
| Background | `#111C2A` navy | `#FFFFFF` |

By the WCAG (Web Content Accessibility Guidelines) contrast formula, each light colour is at least 4.5 to 1 on white. Each dark colour is at least 9 to 1 on navy. These are the logo's colours only; the documentation site's own colours
are tokens in [the design system](../DESIGN-SYSTEM.md).

## Type

The letters after the F are Instrument Sans Bold, an open-source typeface under the SIL Open Font Licence. They are set at the F's height with hand spacing. A barred capital I keeps "AI" from reading as "Al" in the one-colour versions. They are
converted to outlines, so the files carry no font.

## Changing the logo

The files are finished artwork: the repository holds no source that regenerates them. So a change to the logo replaces
the whole set with new artwork. The documentation site serves this folder at its root.
[The design system](../DESIGN-SYSTEM-SITE.md#component-patterns) names the five files its pages use, so a replacement keeps
those file names and is the only change needed.

## Where to go next

- [The design system](../DESIGN-SYSTEM-SITE.md#component-patterns) names the five logo files the site's pages use.
- [The documentation site](../DOCS-SITE.md) explains how the site is built and served.
