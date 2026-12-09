---
description: The theme mapping and component patterns of the repository documents site.
---

# Design system: documentation site

## Repository documents site

These patterns govern the generated pages that show the repository's own documents. Those pages are the README as the
front page, `AGENTS.md`, the glossary, the guide pages, the manuals, the skills and the seats. They take the
[tokens](DESIGN-SYSTEM.md#tokens). Their text is set in Instrument Sans, the typeface of the brand's wordmark, served by the site itself
from the `@fontsource-variable/instrument-sans` package, so no page asks another site for a font. The implementation
lives in `docs-site/src/css/custom.css` and `docs-site/docusaurus.config.mjs`. The reference menu is in
`docs-site/docusaurus.config.js`, and reference table styling is in `docs-site/src/css/fabraik-reference.css`. This
repository's sidebar, logo and icons are in `.agents/docs-site.json`. The three-column layout has a sidebar,
the document and an "On this page" list. The menu collapses at phone width.

### Theme mapping

Light values sit under `:root` and dark values under `:root[data-theme="dark"]`, which outranks the generator's own dark theme, each equal to the token of the same name.
The heading variables are the exception: they are set on the headings themselves, as the type scale pattern below
says.

| Generator variable | Token |
|---|---|
| every `--ifm-color-primary*` shade | `link` |
| `--ifm-background-color`, `--ifm-navbar-background-color` | `paper` |
| `--ifm-font-color-base` | `ink` |
| `--ifm-color-emphasis-700` | `muted` |
| `--ifm-font-family-base` | `font-text` |
| `--ifm-font-family-monospace` | `font-code` |
| `--ifm-line-height-base` | the body line height, 1.65 |
| `--ifm-h1-font-size`, set on h1 | `text-h1`, and `text-hero` on the landing page |
| `--ifm-h2-font-size`, set on h2 | `text-h2` |
| `--ifm-h3-font-size`, set on h3 | `text-h3` |
| `--ifm-heading-font-weight`, set on h2 and h3 | `weight-heading` |
| `--ifm-heading-line-height`, set on h1 | the h1 line height, 1.15, and 1.05 on the landing page |

The two custom properties `--rule-banner-panel` and `--rule-banner-checkpoint` carry the light and dark `panel` and
`checkpoint` values for the patterns that follow.

### Component patterns

- The top bar holds the logo, the item Guides and a Reference menu of the three reference pages. The search item sits
  at its right end. The logo and Guides link to `/`.
- The top bar has no shadow (`--ifm-navbar-shadow: none`) and a `border` rule in `panel` along its bottom, in both
  modes.
- The sidebar is one list in `.agents/docs-site.json`, and pagination follows its order. It places most pages by hand and
  reads the release notes and unplaced pages from their folders. Its groups are Start here, The workflow guide, Install
  and update, Rules for agents, Card trackers, Operations, Skills, Seats, Templates, Reference and Records.
  - Start here and The workflow guide start expanded; the other groups start collapsed.
  - Skills, Seats and Templates list their folders' pages as the generator finds them; Templates also places the pull
    request template from `.github/`. Each skill takes its folder's name: one item for a lone `SKILL.md`, or a category
    linked to it that holds the skill's other pages. Previous and Next also name a vendored skill's `SKILL.md` by its
    folder, through a label the site adds at build time. A vendored file is never edited and may open without a heading.
  - Records ends with the release notes, listed newest version first from `docs/releases` with no edit to the sidebar.
  - Reference lists the three reference pages in the Reference menu's order.
  - A new top-level `docs/` page with no hand-placed item shows under "Other documents" until someone places it.
  - Labels are distinct among siblings, and no hand-written label repeats another. An item whose page title would
    repeat a label takes a label of its own.
  - The docs site test fails when a document the site renders has no place in the sidebar, or has two.
  - The current page's item has `panel` background and `link` text, in the sidebar and in the phone menu. The
    background is set on the menus only, so the phone "On this page" button keeps the generator's look.
- A colour swatch, shown only on the site, precedes each inline-code hex colour (`#rgb` or `#rrggbb`): a `1em` circle
  (`50%` radius), inline-block and `middle`-aligned, with a 1px `border` in `muted` and `space-1` after it. It is filled
  with the value as written in both modes and is decorative (`aria-hidden`); the written value is its label. The swatch
  and its value sit in one span that does not wrap, so a line never breaks between them. GitHub shows the value as code.
- Paragraphs, lists and block quotes placed directly in a document's text are at most `prose-width` wide. Tables, code
  blocks and diagrams keep the full column.
- The type scale holds at every width. Body text is `font-text` at the browser's 16px with the body line height.
  - h1 is `text-h1` at weight 700, with line height 1.15 and letter spacing `-0.01em`.
  - h2 is `text-h2` and h3 is `text-h3`, both at `weight-heading` with line height 1.25.
  - The generator sets its heading size variables on the headings themselves, and the build's minifier places its
    narrow-width sizes after `custom.css`, so the scale's selectors outrank the generator's instead of following them.
  - Text is in sentence case, with no all-caps labels, no labels above headings and no arrows added to links.
- Every link, button, summary, markdown table and code block shows a solid outline in `link`, `focus-width` wide at
  `focus-offset`, when it has keyboard focus, in both modes.
- Links in a document's text are underlined, so colour is not the only sign of a link. Heading anchors are the
  exception. The top bar, sidebar, breadcrumbs, "On this page" list and footer keep their own link styles.
- A markdown table takes keyboard focus like a code block, so one wider than its column can be scrolled from the
  keyboard.
- The phone menu's close button is at least `1.5rem` wide and tall.
- Code blocks use prism-react-renderer's vsLight theme in light mode and its oceanicNext theme in dark mode. Their
  colours are the library's values, written into `docs-site/docusaurus.config.mjs`, and are tolerated library values.
  - Two values differ, to reach 4.5:1: vsLight's attribute-name red is `#ee0000`, darker than the library's `#ff0000`,
    and oceanicNext's namespace tokens are not dimmed with `opacity: 0.7`.
  - The docs site test holds the plain colour and every token colour at 4.5:1 or more against its theme's background.
- Diagrams are Mermaid blocks, drawn with Mermaid's `neutral` theme in light mode and its `dark` theme in dark mode.
  - Their text is in `font-text`. The site config test checks that the diagram font equals the `font-text` token.
  - In dark mode an edge label's text is the body text colour, `ink` in its dark value, so it keeps 4.5:1 on Mermaid's
    label background.
  - Each first-party diagram has an `accTitle` line naming it and an `accDescr` line of one sentence, taken from the
    text beneath it. Mermaid turns them into the drawing's accessible name and description.
  - A vendored skill's diagram is never edited. The site adds its title, description and a one-sentence text
    equivalent beneath it at build time, through `markdown.preprocessor` in `docs-site/docusaurus.config.mjs`. The build
    fails if the vendored diagram changes, so the added text is revisited rather than lost.
- The logo shows the full logo `logo-height` tall. The navbar title gives its link the accessible name Fabraik
  documentation. The title is visually clipped and remains available to assistive technology. The decorative images are
  `logo-on-light.svg` in light mode and `logo-on-dark.svg` under `data-theme="dark"`. The 24px floor is the brand's
  smallest full-logo size. The logo keeps the artwork's colours: never recolour it or draw it with the semantic tokens.
  Choose the version made for the mode, as [the brand rules](brand/README.md#rules) say.
- Every page head links the brand icons in this order:
  - `favicon.svg` as `rel="icon"` with `type="image/svg+xml"` and no `sizes`;
  - `favicon-light-32.png` as `rel="icon"` with `type="image/png"` and `sizes="32x32"`, the fallback where SVG icons
    are unsupported;
  - `icon-180.png` as `rel="apple-touch-icon"` with `sizes="180x180"`.

  The SVG switches colours with the browser's own light or dark preference, not the page's `data-theme`. The browser
  draws the tab strip it sits in.
- The site serves the whole [docs/brand/](brand/README.md) folder at its root, so `/favicon.svg` is
  `docs/brand/favicon.svg`. The head tags and the logo use five of its files: `favicon.svg`, `favicon-light-32.png`,
  `icon-180.png`, `logo-on-light.svg` and `logo-on-dark.svg`. The site config test checks that each of these names a
  file in `docs/brand/`. The folder owns the artwork and its rules.
- One rule-source banner opens every page of the Rules for agents, Skills, Seats and Templates groups, before its title
  and after the release notice a main build shows, and no other page. The docs site test fails when it would open a
  page outside those groups or miss one inside them. It names the paths agents read the page from, each followed by
  its runtime in parentheses where there are two, and the original to edit. Each path links to its file on GitHub as
  it was at the build. On a release site that is the release tag, and otherwise the build's commit. The banner has no
  label and no icon. It uses:
  - `panel` background, a `checkpoint-rule` left rule in `checkpoint`, and `radius`;
  - `ink` text at `text-small`, with paths in `font-code`;
  - `space-3` vertical and `space-4` horizontal padding, `space-6` bottom margin, and its two paragraphs `space-1`
    apart;
  - the `link` colour for links, which show the site-wide focus outline.
- Every other document page ends with one source line after its text and before Previous and Next: "This page’s source
  file is {path}." A vendored skill page, whose banner links no file, shows that line too. The path is in `font-code` at
  the line's size and links to its file on GitHub at the banner's release tag or commit. It uses:
  - `muted` text at `text-small`, with no background, rule, label or icon;
  - `space-8` above it and no margin below;
  - an underlined link in `link`, which shows the site-wide focus outline;
  - wrapping at any character, so a long path never widens the page.
- On workflow sites, the pull request template page shows each of the template's HTML comments, which GitHub hides,
  as a guidance block in the comment's place. The site adds the blocks at build time, through
  `markdown.preprocessor` in `docs-site/docusaurus.config.mjs`, so the template keeps its comments and no other page
  has the blocks. A guidance block uses:
  - a dashed `border` rule in `muted` with `radius` and no background, which marks text the published pull request does not show and reads apart from the banner and the release notice;
  - a first line, "Guidance, hidden on GitHub", in `muted` at `weight-heading`, in sentence case with no icon, `space-2` above the guidance;
  - `ink` text at `text-small`, its paragraphs and lists at most `prose-width` wide and its tables and code blocks the block's full width;
  - `space-3` vertical and `space-4` horizontal padding, `space-4` above and below, and no margin after its last element.
- The search item is Pagefind's component UI, one trigger and one modal, loaded from `/pagefind/`. No search code is
  ours. Pagefind's variables take the values of the theme mapping, with `panel` as `--rule-banner-panel`. The site sets
  them on Pagefind's own elements, so the mapping wins whichever stylesheet loads last. Dark mode comes from the token
  pairs.
  - The trigger uses `control-size` minimum height and width, a `border` rule in `muted`, `radius` and `panel`
    background. Its text is `muted` in `font-text`, and its focus outline is `link` at `focus-width` and `focus-offset`.
  - The trigger opens the modal on click, Enter or Space, and on Ctrl+K or Cmd+K, Pagefind's default shortcut.
  - The modal uses `paper` background, `ink` text, `muted` secondary text and borders, `panel` hover and `radius`.
    Its focused border and outline use `link`.
  - The modal's input is `control-size` tall at `text-table`. Result titles use `text-table`; excerpts and the summary
    use `text-small`.
  - Tolerated library values stay at Pagefind's defaults: the modal's 560px width, its backdrop and shadows, and its
    12px dialog corners.
  - Pagefind indexes only each document page's content, which carries `data-pagefind-body`, so the 404 page and the top
    bar, sidebar and footer stay out of the index. An empty marker opens that content with `data-pagefind-title` set to
    the page title, so a match in the opening text names the page title as its section. A link to the marker lands
    `space-2` below the top bar, as a heading anchor does.

  The search trigger shows at every width and stays at the right of the top bar when it collapses on narrow screens.
- A release notice opens every document page of a main build, the reference pages included; a release site shows none.
  Its first sentence says what the site describes:
  - With no published release: "This site describes the main branch, which has no published release yet.";
  - At the newest published release's commit, where that release has a site: "This site describes the main branch at its
    newest published release, {tag}.";
  - Any other build: "This site describes the main branch, which is newer than its newest published release, {tag}."
  - A local build, which reads no published release: "This local build reads no published release, so it links no
    release site or hosted page." It has no second sentence.

  After a published release, a second sentence follows. Where a release has a site, "The Releases menu lists each
  release that has its own documentation site." It links "The Releases menu" to the Releases disclosure. Otherwise it
  reads "No release has its own documentation site yet." Search leaves the notice out of its index. The notice has no
  label, icon or bold text. It uses:
  - a `border` outline in `checkpoint`, `radius` and no fill, so it reads apart from the rule-source banner;
  - `ink` text at `text-small` with the body line height;
  - `space-3` vertical and `space-4` horizontal padding, and a `space-4` bottom margin;
  - underlined links in `link`, which show the site-wide focus outline.
- Every page ends with a build footer inside the generator's page container. It uses a `border` top rule in `muted`,
  and `muted` text at `text-small` with 1.5 line height. Its top margin and bottom padding are `space-8`, and its top
  padding is `space-4`.
  - Its identity line names the build, with `space-2` after it:
    - a release site: "Release {tag}, built from commit {hash}.";
    - a build of `main` with no published release: "Main branch, built from commit {hash}, before any published
      release.";
    - a build of `main` at its newest published release's commit: "Main branch at release {tag}, built from commit
      {hash}.";
    - any other build of `main`: "Main branch, built from commit {hash}, newer than its newest published release,
      {tag}.";
    - a local build: "Local build of this checkout, based on commit {hash}. Uncommitted changes show here but not in
      source links."

    The hash is the commit's first 12 characters in `font-code` at the footer's size. It links to the commit on
    GitHub.
  - A native disclosure labelled Releases follows, closed at first, with the id `release-menu` that the release notice
    links. Its list holds Main branch, then each published release with a site, newest first. Each entry links to that
    site. When no release has a site, a paragraph after the list reads "No release has its own documentation site yet."
    The paragraph has `space-3` vertical and `space-4` horizontal padding. A local build shows no Releases disclosure,
    since it links no hosted site.
  - The summary and the entries use `control-size` minimum height and `space-3` vertical padding. Entries are
    block-level, with `space-4` horizontal padding and `radius`.
  - The current site's entry uses `aria-current="true"`, bold ink and panel background.
  - Links show the site-wide focus outline.
- Each reference page is a document page in the layout above. It opens with a sentence naming its defining file,
  linked at the same release tag or commit the banner uses, then shows one table under each h2 section: one per runtime
  on What ships and Seat models, and Keys on Settings keys. Header cells use `panel` background and carry
  `scope="col"`, and each table takes keyboard focus like a markdown table.
- The landing page is the README, styled on the site only through the `docs-doc-id-README` class the generator sets
  on that page's `<html>`. The README itself stays plain Markdown that reads correctly on GitHub.
  - Its h1 is the page's one bold element: `text-hero` at weight 700, with line height 1.05, letter spacing `-0.02em`
    and `ink` text.
  - The paragraph after the h1 is the lead: `text-lead` with line height 1.5, `ink` text and at most `prose-width`
    wide.
  - The table after the Start here heading is a ruled index that keeps its table semantics. It fills the column, with
    no header row fill, cell borders, striping, background, shadow, radius or icon. A `border` rule in `panel` sits
    between rows, the cells have `space-4` vertical padding, and the header cells are at `weight-heading` and
    left-aligned.
  - At the generator's desktop breakpoint, 997px and wider, the goal column is `reader-column` wide, its cells at
    `weight-heading` in `ink`. The link column takes the rest.
  - Below that breakpoint both columns size to their text and wrap it, and the page never scrolls sideways.


## Where to go next

- [The design system](DESIGN-SYSTEM.md) holds the tokens and indexes the design system page of each surface.
