---
description: This page holds the tokens and component patterns of the documentation site and Herdr add-on.
---

# Design system

This page holds the tokens and component patterns of the documentation site and Herdr add-on.

## Documentation identity

These tokens define the documentation's identity, which [the repository documents site](#repository-documents-site)
takes. The [documentation standard](DOCUMENTATION-STANDARD.md), with [its Fabraik addition](../.agents/DOCUMENTATION.md), owns content; these tokens and the site's patterns own its presentation.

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
the landing page's h1. Zero, font weight 700, the landing table's `100%` width, the generator's `997px` desktop
breakpoint, `1.5rem` (the WCAG 2.5.8 minimum target size), and these line heights and letter spacings are structural
literals.

## Repository documents site

These patterns govern the generated pages that show the repository's own documents. Those pages are the README as the
front page, `AGENTS.md`, the glossary, the guide pages, the manuals, the skills and the seats. They take the
[tokens](#tokens). Their text is set in Instrument Sans, the typeface of the brand's wordmark, served by the site itself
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
- The logo shows the full logo `logo-height` tall, with the alternative text Fabraik documentation. It uses
  `logo-on-light.svg` in light mode and `logo-on-dark.svg` under `data-theme="dark"`. Its 24px floor is the brand's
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

## Agents delivery controls

The derived Agents list keeps Herdr's typeface, groups, row actions and selected and hover surfaces. Each job's
delivery control sits before its stock status. The compact rail stacks the control above that status and puts each
state word below its glyph. A verified pending Codex question uses Herdr's compact `!` status with the blocked
  theme role and accessible name `Needs you` in the rail, expanded row and nested row status slots.

| Herdr role or dimension | Where it goes |
|---|---|
| `ansi2`, green | Supplementary `git-compare.svg` glyph for Open |
| `ansi5`, purple | Supplementary `git-compare.svg` glyph for confirmed Merged |
| `foreground` | State words, waiting and stopped reasons, and keyboard focus outline |
| `selected` and `hover` | The stock row's own surfaces |
| 24 by 24 minimum, 14 px glyph | Native delivery control and its glyph |
| 10 px in the rail, 11 px in the expanded list | Delivery words in Herdr's interface font |
| 4 px control radius, 1 px outline | The outline is transparent at rest and takes `foreground` on keyboard focus |
| 4 px gap and horizontal padding | Expanded pull request control |
| 2 px horizontal and vertical padding | Compact row with delivery state |
| 8 px horizontal padding and row radius | Expanded reason line uses the stock row's inset and surface |

Open and Merged remain readable in words. The glyphs reach 3:1 on the resting, selected and hover surfaces in
Graphite, Ink, Moss, Paper and Atom One Dark. Win98's optional green falls below 3:1, so the foreground state words
and keyboard outline carry the information and focus there too.

Waiting and stopped reasons appear beneath the job name. The rail shows Waiting or Stopped with the full reason in
its named tooltip. Activating a reason shows it in Herdr's notification. Malformed delivery data displays Pull
request state unavailable, with the full wording in the rail tooltip. Herdr's `pane.go left` reaches the list.
Up and Down follow visible delivery controls in row order, Enter or Space activates, and Escape returns to the pane.

## Queue panel

These patterns govern the Herdr add-on's queue panel, the Inbox, whose implementation lives in
[main.js](../src/.agents/herdr/fabraik-queue/main.js). The Decisions, Floor and Board [views over the
window](#views-over-the-window) are drawn by the same mod. Herdr's theme roles, read through its `theme()`, stand in for
tokens, so the panel follows the owner's light or dark Herdr theme and adds no colour value of its own. It uses
Herdr's interface font throughout and sets only sizes and weights.

### Theme roles

| Role | Use |
|---|---|
| `surface` | Panel background; the outline of a digest line at rest |
| `foreground` | Text, including every problem line, which its label leads, a kind chip's label and an enabled send control's icon; the state word of a coordinator line; the outline of a focused outlined control and of a focused digest line |
| `muted` | Secondary text: the read time, the fetch age, the "<n> need you" count, a Needs you card's project and tab line, a Running line, "Nobody needs you. <n> running.", the label of a coordinator line, a stop or failure reason, a receipt's title and its no-Undo line, "No visual change", the empty-digest line, the "<folder> card <n>" text and its wait time, and a handled item's chip |
| `dim` | A disabled control, a disabled send control's icon included |
| `raised` | Background of a Needs you card and of a card drawn whole |
| `popover` | Background of a card's response footer, and of a digest line under the pointer |
| `chrome` | The Inbox button at rest, as Herdr draws its own panel buttons; the shade over a view behind a merge's sheet, with a 60 percent alpha appended |
| `selected` | The Inbox button while the Inbox is open |
| `border` | Outline of a Needs you card, a card drawn whole, a receipt, the digest box, the footer's top edge, the send control and the Decisions, Floor, Open, Refresh, Close, Clear, Open Decisions and Undo controls |
| `accent` | The outline and the base of the 15 percent fill of a suggested card's chip and of the New chip on an unseen merge; a focused main answer's background and outline |
| `accent_foreground` | A focused main answer's text |
| `blocked` | A Needs you card's marker bar; the outline and the base of the 15 percent fill of a merge's, a question's, a waiting menu's and a failure's chip |
| `working` | A Running line's dot; the outline and the base of the 15 percent fill of a usage-limit stop's chip; the send control's spinner |
| `solid`, `solid_foreground` | The main answer's background and its outline at rest, and its text |
| `input`, `background` | Outline and background of an answer box |
| `hover` | Background of an outlined or send control under the pointer |
| `done` | The digest's marker bar |

A chip's fill is its role with a 15 percent alpha appended, and its outline is the role itself. Chip text and card references are held to 4.5:1, so the role colour carries the kind through the outline and fill rather than the text. Herdr gives a mod no focus ring, so focus changes colour: a focused outlined control's outline turns `foreground`, and a focused main answer turns `accent` with `accent_foreground` text, since `solid` and `foreground` are the same colour in Herdr's reference themes. The tolerated literals are the spacing, the sizes, the window overlay's share of the window and the
screenshot height cap. Spacing: 12 horizontal and 10 vertical header padding; the list's 10 sides, 12 below and 16
between sections; 8 between a section's heading and its cards and between cards; a Needs you card's 12 by 10 padding and
6 between its lines; 8 between a Running line's dot, text and control; a card drawn whole's 16 sides, 14 above its head,
12 above and below its body and 14 below its footer, with 8 between their parts; 6 between buttons; the digest box's 12
by 10 padding and 8 between its parts; 4 between digest lines, whose own padding is 6 at the sides with a 24 minimum
height, and between a receipt's rows and 8 before a marker bar's 3 width. Shapes: a 3 wide marker bar, a 6 Running dot of
3 radius, 10 card and digest-box radius, 6 control, box and send-control radius, 5 chip radius, a 20 high chip with 7
horizontal padding, a solid button of at least 28 high with 12 horizontal padding, a box at least 28 high with 8
horizontal padding, a send control 28 wide with a 14 icon, and the outlined controls' 24 minimum height and width with 8
horizontal padding. Sizes: 11 for the "<folder> card <n>" text and its wait time, 11.5 for the chip, 12 for a Needs you card's project and
tab line and the fetch age, 13 for the solid button, 13.5 for the header's "Inbox" and a Needs you card's program name,
and 16 for the title of a card drawn whole. A 360 cap bounds a screenshot's height. The window overlay is 0.94 of the
window wide and 0.9 high, centred.

### Component patterns

- The Inbox is one scrolling column under a fixed header. The header reads "Inbox" in semibold, then "<n> need you" in
  `muted`, and at its other end holds the outlined controls "Decisions" and "Floor", each at least 24 by 24. The Inbox
  reads Herdr's live agent list and never the tracker, so it shows no read time and has no Refresh. "Needs you" draws
  each blocked session and each working Codex session or Antigravity Coordinator with a verified pending question once. "Running" draws the
  other working sessions. Both headings are semibold. The header count, empty state and Herdr's next and previous
  agent use the same classification and drawn order. A session in neither group is not drawn. An unreadable session
  counts in "Herdr reported <n> sessions this panel cannot read". With such a session and no known Needs you item, the
  header's count and the Needs you section are hidden, since that session may need the owner.
- The Inbox button is Herdr's own panel button beside Files in the tab bar the install derives: `selected` while the
  Inbox is open and `chrome` at rest, with the icon and the label "Inbox" and no count.
- A Needs you card is a `raised` box with a `border` outline and a 3 wide `blocked` marker bar at its left. It shows the
  session's program name, under it "<space>, <tab>" in `muted`, an outlined "Open" control named "Open <program> in
  <space>, <tab>" at the right, and under them the session's waiting menu as the patterns below draw it, or the muted
  line "Answer in its tab" where the session has asked no menu. Open selects the session's space, tab and pane. With no
  Needs you item the section holds the muted line "Nobody needs you. <n> running."
- A Running line is a 6 `working` dot, the text "<program>, <space>, <tab>" in `muted` cut when too long, and the same
  Open control. When a Codex question is handled, its session returns to its Running row with the handoff receipt.
  A Running section with no session is not drawn.
- Decisions, Floor and Board open over the window in Herdr's one window overlay, 0.94 of the window wide and 0.9 high,
  and a view opened while another shows takes its place. The Inbox's Decisions and Floor controls, the Board strip's
  "<n> more" control and a project's Open board control open one. Each view's header ends with the time of its read,
  "Read at 14:02", or "Read 18 Nov, 14:02" for a read from another day, then the outlined controls "Refresh", which is
  off while a read runs, and "Close". Esc ends a drag, else closes the open sheet, else closes the overlay, as Close
  does. Inbox Open selects the agent's space, tab and pane. A runtime press in Decisions uses the project's locked
  Coordinator opener, which can open a space or replace a stopped Coordinator tab. See
  [views over the window](#views-over-the-window).
- Answering, receipts, Undo and the merged-in-the-last-day box with its Clear live in the Decisions view, which draws
  every item whole. The Inbox draws the waiting menu and the Running row receipt as above.
- An item is a card drawn whole, with a `border` outline and no Close control: the kind chip with "<folder> card <n>"
  beside it, followed by its wait time: ", waiting since 14:02", with the date for another day, ", wait time not recorded" for any item but a waiting menu, or ", wait time unreadable" where the menu's ask time is not a readable past time; then the title, then the item's detail: a merge's reasons as a muted line, then its decision card as Markdown
  and each screenshot at the view's width, at most 360 high, or "No visual change"; a question as plain text; a stop or
  failure reason; a suggested card's scope as Markdown under its reason. Below it a footer on the popover role, under
  a border, holds the item's answers. A usage-limit stop has none, so it draws no footer.
  - A handled card is a receipt: the chip in the muted role, "<folder> card <n>, <title>" cut with an ellipsis, and Undo
    where the answer can be taken back, on one row, with what was done under it, wrapping inside the card. A sent merge
    answer's receipt reads "Sent to your coordinator chat"; a question's reads "Answer recorded on the card; the queue
    confirms on its next read". Undo on "Dismiss" runs nothing. Undo on "Put aside", "Accept card" or "Reject" runs queue.mjs undo, reads "Working" while
    it runs, and takes the answer back only while the card is as the answer left it; a refusal keeps the receipt with
    "Undo failed: <reason>" naming what moved. Undo opens the card again. A receipt whose answer cannot be taken back
    says why in one muted line, last: "No Undo: your coordinator may already have read this answer, so correct it in
    chat" for a sent answer, and "No Undo: <folder>'s queue reader predates it" where the reader printed no undo
    record.
- The footer's main answer is the one solid button, first in the row, where the card has one; the other answers are
  outlined controls, all in one wrapping row. The answer box is one box spanning the footer's width with a square send
  control flush at its right end, as high as the box and 28 wide, outlined in `border`, with the chevron-right icon at
  14 from Herdr's workspace-chrome icons and no text arrow. The control is labelled "Send answer for card <n>", is off
  and in `dim` while the box is empty or a command of the card runs, and shows the spinner while the answer is sent;
  Enter in the box presses it. A complete merge has that box on every tracker, labelled "Answer to card <n>", with the
  placeholder "Your answer: yes, what to change, or no", and under it a `muted` line: "Your coordinator chat gets this
  answer and carries it to the job." A merge's other answer is "Put aside". A merge whose project and card have a waiting menu has neither the box nor "Put aside",
  and says in `muted` "Answer this card at its waiting menu, where the job waits for your answer". A merge missing its
  proof has no box and says, under its missing fact, "The panel cannot read this card's waiting version, so answer in
  your coordinator chat." An answerable question has the same box
  with the placeholder "Your answer for <folder>", labelled "Answer to card <n>". Any other question offers
  nothing and says, in `muted`, "This question is waiting on <machine>. Answer it in chat." Where that computer
  could not be read it says "Answer this question in chat. The holding computer could not be read." A suggested card
  with a scope offers "Accept card" and "Reject"; without one it says Accept needs its What to build and acceptance
  criteria and offers "Reject". A failure offers "Dismiss".
- A weekly retro is a suggested item that carries card drafts. Its chip and every place that
  names its kind in full read "Weekly retro", in the suggested card's role.
  - Its card shows the reason, "<p> proposals and <w> places I think you were wrong" or "Nothing to report this week",
    as a muted line, then the write-up as Markdown with no link handler. A write-up
    carried as plain text is drawn as the report's plain field is: the muted note "Shown as written, without
    formatting or links." and then its lines.
  - Under the write-up, the heading "Cards you can make" at 13 in semibold, the muted line "Each card is shown exactly
    as it will be filed, without formatting or links.", then each draft as plain `foreground` lines, never through the
    Markdown view: "Proposal <k> for <repository>", "Title: <title>", "Label: <label>" or "Type: <type>", "Workstream:
    <value>" where it has one, then "Problem", "What to build" and "Acceptance criteria", each a muted line over its
    text, one line per criterion, with 6 between lines and 12 between drafts. A retro with no draft shows the one muted
    line "No card can be made from this retro." in place of the section.
  - Its footer has no solid button, because no answer is the main one. It holds one outlined "Make proposal <k> a
    card" per draft not yet made a card, in proposal order, each with the accessible name "Make proposal <k> a card:
    <title>", then "Close retro" last. Above the row, one muted line per made proposal reads "Proposal <k> is now
    <folder> card <n>", the folder being the last part of the repository's name.
  - A made card keeps the retro open: its control gives way at once to the muted line "Proposal <k> is being made a
    card; the queue confirms on its next read", and the panel refreshes. It has no Undo. "Close retro" leaves the
    receipt "Closed; the queue confirms on its next read", with Undo.
- A waiting menu is a Decisions card in the `blocked` role. Its chip reads "Waiting at a menu", with "card <n>" beside
  it for a job or the repository and "Coordinator" for a cardless question. Use that same reference in the answer
  controls' labels. The Inbox draws the detail and answers under the session's Needs you card without the chip.
  A Claude Code job's deliver menu offers "Yes, deliver" in one single-select question and shows "Awaiting your yes".
  Codex and cardless Coordinator questions always use ordinary question controls, even with that label. A choice
  or free text in an ordinary question answers the question alone. A deliver question shows the decision card and
  screenshots of the merge item of its own project and card as that item shows them, or the muted line "No
  decision card is shown here for card <n>", which goes on ": its project could not be read: <cause>" where the job's
  project was not read; for a permission prompt the tool and its command or path in one muted line, and, where the panel
  does not show the call whole, the muted line "The panel does not show this call whole, so it cannot allow it: deny it
  here, or answer in the job's tab"; for a plan the plan as Markdown; for a question its text with each option's
  description in a muted line.
  - A menu of one single-select question has each choice as a button in the footer's row. The first option is solid
    for a Codex or cardless Coordinator question. A Claude Code job menu gives precedence to "Yes, deliver", "Allow
    once" or "Approve plan" when offered. The other choices use outlined controls at least 24 by 24. Name each
    choice "<choice> for <reference>" and put the answer box and its send control above the row.
    Its placeholder is "Or type your own answer", with "Other answer for <reference>" as its label above the box.
    A permission prompt the panel does not show whole offers no "Allow once". A deliver question offers "Yes, deliver"
    and the answer box only where the version its job asked about is the version of the decision card it shows; the
    Inbox takes that card from the saved queue, so a saved queue that holds no card for the job, or an older one, is the
    same case. Otherwise a menu of one single-select question offers each of its choices but "Yes, deliver", and any
    other menu offers no control to answer, under the muted line "The job could not read the version it asked
    about:
    <cause>" where the job could not read it, or "The decision card shown is not the version the job asked about" where
    a decision card is shown. In the Inbox that case also offers the outlined control "Read it in Decisions", which
    opens the Decisions view, whose read gives the card. A choice sends at once; typed
    words send as the answer.
  - A menu of several questions, or of a multi-select question, draws for each question its text, its options'
    descriptions in muted lines, for a multi-select question the muted line "You may pick more than one", a wrapping row
    of Toggles (the Show me first switch's pattern, each named "<choice> for <reference>") and its own answer box with no
    send control, placeholder "Or type your own answer", labelled "Other answer to <header>", that name shown as a line
    above the box; a single-select question keeps one pick, and a pick and typed words take each other's place. One solid
    "Send answers" button ends the footer, off until every question has a choice or words, and Enter in any box presses
    it. The press runs one `queue.mjs answer-menu`, keyed by Codex's native question IDs, the Antigravity hook's `q<n>` IDs or Claude Code's question text.
  - Under the answers, the muted Codex and Antigravity line "Answer queued" records the initial answer write and takes away the
    controls. "Sent to Codex" and "Sent to Antigravity" record the hook's successful output write. It confirms that write alone. For Claude
    Code, "Sent; waiting for the job to take it" takes away the controls, and "Delivered to the job" requires a
    Claude-confirmed handoff. The receipt carries "No Undo: the job may already have acted, so correct it in its tab"
    in `muted`. A failed handoff shows "Not delivered: <cause>. Your answer: <words>. Answer in the <session>'s tab
    or send again." with an outlined "Dismiss". Panel answers go through the relay without typing into a terminal.
- A pressed text answer that runs a command reads "Working" while it runs and its card's other controls are off. A
  refused one leaves the card open and a problem line "<button> failed: <reason>" in its footer, a refused send naming
  "Send answer". A sent answer is checked first: an empty answer, or one over 500 characters, runs nothing and says so
  in the same form; a sent one leaves its receipt, as above. A draft kept for a question the
  queue has changed reads "This question changed; your draft was cleared." above the new box.
- Colour never carries meaning alone. A problem line starts with its label, "Problem:", "Proof missing:", "Refresh
  failed:", "Clear failed:", "Waiting menus unread:", "<button> failed:", "Queue cache unreadable:",
  "<folder> card <number> cannot be read:", "Merges not read for" or "Not read:", and says the cause and, where there is
  one, the next step.
- The digest is a bordered box. Its heading "Merged in the last day" is followed by a muted note on how stale the digest
  may be, such as "Fetched at 11:40", from the oldest time the repositories were last fetched, or "last fetch unknown" where that
  time is not known; like the read time it is a clock time that stays true with no timer. "Clear (c)", an
  outlined control at least 24 by 24, sits at the end of the heading only while the digest has a line, and the key `c`
  does the same while no box holds the keyboard and no sheet is open. A digest line reads "<repository folder>:
  <subject>, <hh:mm>", newest first, under the marker bar. Each line is a button, at least 24 high with 6 at its sides
  and a 6 radius, outlined in `surface` at rest and `foreground` when focused, on `popover` under the pointer, that
  opens its merge's sheet: the [Floor's side sheet](#floor-view), in the Floor's roles, over a shade on the view. A
  merge the owner has not seen carries the New chip first on its line, 6 before the text: the chip pattern, "New" in
  `foreground` on a 15 percent fill of `accent`, outlined in `accent`. The Floor's merged tiles and the Decisions view's
  digest lines carry it the same way, on their first row; a Board merged entry carries it first on its bottom line. It
  clears once the merge's report has loaded in its open sheet, or on Mark as seen, which a report that failed to load
  still offers, or on a Board merged entry's Mark as seen or the Merged column's Mark all seen; the sheet's footer then
  shows the word "Seen" in `muted` in place of Mark as seen. The marks are kept by Herdr, not by the panel, so every
  view and a restarted copy share them, and a mark is dropped after 48 hours. Where the stored marks cannot be read,
  each view shows "Seen merges not read: <cause>" as a problem line and every merge shows as New. While the sheet is
  open every control beneath it, an answer box included, takes no press and no Tab, and no key reaches the panel. Where
  a repository's digest was not read, the digest shows it as a problem line naming the repository folders: "Merges not
  read for <folders>" in place of the empty-digest line, or "Not read: <folders>" after the digest lines.
- Motion is the merge sheet's slide, as on the Floor.
- No all-caps labels, eyebrows, middle-dot meta strings, arrow suffixes or monospace text.

### States

| State | Shows |
|---|---|
| No Needs you item | "Nobody needs you. <n> running." under "Needs you", unless a session the panel cannot read is reported |
| A blocked session with no waiting menu | The card with "Answer in its tab" |
| A deliver menu whose asked version is not the saved card's | Each choice but "Yes, deliver", or no answer control where the menu has several questions, under the muted line "The decision card shown is not the version the job asked about" or "The job could not read the version it asked about: <cause>", and the control "Read it in Decisions" |
| Waiting menus that could not be read | "Waiting menus unread: <cause>" as a problem line (its label leads it), first, with the sessions still shown |
| A saved queue it cannot read | "Queue cache unreadable: <cause>" as a problem line, with the sessions still shown |
| Sessions Herdr reports that the panel cannot read | "Herdr reported <n> sessions this panel cannot read" as a problem line |
| An opened item it cannot draw | "<folder> card <number> cannot be read: <cause>" as a problem line in its place, and the rest of the view drawn |
| An item the owner handled | Its receipt, until the next read confirms it or Undo takes it back and opens the card |
| An Undo refused | The receipt stays with "Undo failed: <reason>" naming what moved |
| An answer refused | The card stays with "<button> failed: <reason>" in its footer |
| A retro proposal made a card, before the next read | The retro stays open with "Proposal <k> is being made a card; the queue confirms on its next read" in place of its control |
| A retro proposal the queue read as a card | "Proposal <k> is now <folder> card <n>" above the footer's controls |
| A retro with no card draft | "No card can be made from this retro." and "Close retro" alone |
| No digest line | "Nothing new merged in the last day", with no Clear |
| No digest line and a digest not read | "Merges not read for <folders>" as a problem line (its label leads it), with no Clear |
| Digest lines and a digest not read | The digest lines, then "Not read: <folders>" as a problem line (its label leads it) |
| Fetch time not known | "last fetch unknown" beside the digest heading |
| The stored seen marks not readable | "Seen merges not read: <cause>" as a problem line (its label leads it) above the groups, and every merge with the New chip |
| A failed Refresh or Clear press | Its problem line above the queue last read, whose time the header keeps showing |

## Spaces list

The install derives the spaces list from Herdr's own, and a repository's logo takes the letter tile's slot in its row.
Herdr's row geometry is kept.

| Part | Value |
|---|---|
| Logo slot | 18 by 18, radius 5, `flex_none`, the letter tile's own size and radius, which are Herdr's own and tolerated literals |
| Drawing | `image(...)`, full colour; never `svg(...)`, which tints |
| Fill behind it | None; the artwork's own ground shows |
| Artwork | A square with its own background, so it reads on light and dark themes and on a selected row |
| Without a logo | Herdr's letter tile unchanged: the space colour with the white bold first letter |

A worktree's child rows keep the branch glyph, the narrow rail keeps its index numbers, and a space on another machine
keeps the letter tile. The logo is the only element added.

## Views over the window

These patterns govern the three views the queue panel's mod draws over the window: Decisions, Floor and a project's
Board. A view is drawn when the mod is opened as a window overlay with the props `{ view: "decisions" }`,
`{ view: "floor" }` or `{ view: "board", repository }`, where `repository` is the project's folder; the Inbox's Decisions
and Floor controls, the Board strip's "<n> more" control and the Floor's Open board control open them. Any other props
draw the [Inbox](#queue-panel). Each view reads the saved queue as the Inbox's deliver menus do and the tracker once as it
opens and at each Refresh, and takes the [panel's theme roles](#queue-panel), so it follows the owner's Herdr theme and
adds no colour value of its own. Each uses Herdr's interface font throughout and sets only sizes and weights.

### Decisions view

#### Theme roles

| Role | Use |
|---|---|
| `surface` | View background |
| `foreground` | Text, including every problem line, which its label leads, a kind chip's label and an enabled send control's icon; the outline of a focused outlined control |
| `muted` | Secondary text: the read time, tile counts, Coordinator lines, saved defaults and runtime status, group counts, a receipt's title, an agent's name, "Agent unknown", a tinted agent icon, the fetch age, "No visual change", the empty block's note and a handled item's chip |
| `dim` | A disabled control, a disabled send control's icon included |
| `raised` | Background of a tile, a card and the empty block |
| `popover` | Background of a card's response footer |
| `border` | The header's lower edge; the outline of a tile, a card, a receipt and the digest box; the footer's top edge; the send control and the outlined controls |
| `blocked` | The outline of a tile whose Coordinator waits on the owner; the outline and the base of the 15 percent fill of a merge's, a question's, a waiting menu's and a failure's chip |
| `working`, `accent` | The outline and the base of the 15 percent fill of a chip: a usage-limit stop's (`working`), and a suggested card's and the New chip's (`accent`); also the send control's spinner (`working`) |
| `solid`, `solid_foreground` | The main answer's background and its outline at rest, and its text; focused, it takes `accent` and `accent_foreground`, as in the panel |
| `input`, `background`, `hover` | An answer box, and an outlined or send control under the pointer, as in the panel |
| `selected` | The progress track |
| `done` | The progress fill and the digest's marker bar |

The tolerated literals are the spacing, the sizes and the screenshot height cap. Spacing: the header's 20 sides, 12
above and below and 20 between its two ends; 6 between the progress block's lines; the column's 16 above, 20 sides, 32
below and 24 between blocks; 10 between tiles, a tile's 12 by 10 padding, 6 between its rows and 8 between the parts of
its first; 10 between a group's heading and its cards and between its cards, and 8 between the heading and its count;
the empty block's 18 by 16 padding and 8 between its lines. A card, a receipt and the digest box take the
[queue panel's spacing](#queue-panel): a card's head is 16 at the sides and 14 above, its body 16 by 12 and its footer
16 at the sides, 12 above and 14 below, with 8 between their parts. A card's title row puts its agent mark 8 before the title: an 18 icon with its name as an 11 word 4 after it, or the 11 word alone. Shapes: a 10 radius for a tile, a card, a receipt,
the digest box and the empty block, a 200 tile basis that grows and shrinks with no minimum width, a 760 width cap on
the column, a 420 width cap on the progress block, and a 4 high progress track with a 2 radius. Sizes: 12 for the read
age and a tile's count, Coordinator line, saved default and runtime status. The column's text and the progress block use 13.
A tile's name uses 14, a card's title 16 and the empty block's title 18. The column's line height is 1.45 and a card's
title uses 1.3. A
360 cap bounds a screenshot's height, as in the panel, and the progress fill's width changes over 200 milliseconds.

#### Component patterns

- A fixed header above one scrolling column, drawn whenever a cache is shown and, in the overlay, before it is read. The
  header holds the progress block, at most 420 wide, and at its other end the read time, "Read at 14:02", then the
  outlined controls "Refresh" and "Close". The column is at most 760 wide and centred in the tab; its text is
  left-aligned.
- The progress block reads "<n> waiting, <m> handled", or "Nothing left waiting on you" when none is waiting and no
  problem line shows, and a thin bar fills to the handled share while any card is counted. Waiting counts the cards
  with no mark. Handled counts the cards the owner handled in this view today, those the queue has since confirmed
  included, so the count never falls back until the date changes; Undo takes a card out of it. A problem line keeps
  "Nothing left waiting on you" from showing, because the problem may hide cards.
- When no card is waiting and no problem line shows, an empty block leads the column. It reads "Nothing waiting on
  you" in semibold and, once the owner has handled a card today, "You handled <n> cards today. Cards answered in chat
  leave when the queue next confirms them.", with "card" in the singular for one.
- A project tile for each project, in a row that wraps. Its first row holds the project's folder name in semibold and
  a muted count at the other end, "<n> need you" or "Nothing for you", counting the project's cards with no mark. Its
  second row is the project's Coordinator line, in muted text:
  - "Coordinator working", "Coordinator waiting on you", "Coordinator done", "Coordinator idle" or "Coordinator
    starting" for the agent in its Coordinator tab, "Coordinator not running" where that tab has no agent, "No
    Coordinator tab in this project's space" or "No Herdr space for this project";
  - "Coordinator state unread: <cause>" where Herdr's layout is loading or unavailable or two spaces open the folder;
  - "Coordinator state not in this read" when the read has no entry for the project. A board entry the view cannot
    read never stops the rest of the view from drawing.

  Below the Coordinator line, a GitHub project with readable runtime settings shows its saved default in muted text, then
  "Choose for this session". The left-aligned row of outlined controls wraps with a 6 gap. Each control has a 24 by 24
  minimum target and 8 horizontal padding. The label names its installed runtime, "Open Claude Code once" or "Open
  Codex once", and "Open Antigravity once" where the saved default is `antigravity` and Herdr lists it installed;
  where the saved default is `antigravity` and Herdr does not list it installed, muted text reads
  "Antigravity is not installed on this machine.", or "Antigravity availability not read: <cause>" where Herdr's
  program list cannot be read. The locked opener handles the request. Every control on the row is disabled during
  "Opening…" and when a Coordinator is already open or the layout is unreadable. The tile names an unread layout or
  settings and a saved default that is unavailable. It shows a successful open or an already-open result in muted
  text and a refusal as a problem line.

  The tile itself is noninteractive. Its outline is `blocked` while its Coordinator waits on the owner and `border`
  otherwise.
- A group for each project that has a waiting card, after the tiles: the projects the read lists in its order, then
  any other in the order of its first card. A project with no waiting card has its tile and no group. Waiting menus
  whose project could not be read follow in a last group headed "Project not read", with no tile. A group's heading is
  the folder name in semibold with a muted count, "<n> left" or "all handled", counting the cards with no mark.
- A card is drawn whole, as the panel's card is, so it is never closed: the kind chip with "<folder> card <n>", the title in semibold led by its agent mark: Herdr's icon for the runtime its card's newest claim names with the program's name as a word after it, the icon itself unnamed, or the name alone where Herdr gives no icon, the item's detail,
  then the response footer on `popover`. Its detail, footer, answers and refusal line are the panel's, and
  so are the commands its answers run.
- A handled card becomes its receipt in the place it stood, as in the panel, until the queue confirms it or Undo
  restores it.
- The digest is the panel's bordered box, after the groups, with its "Merged in the last day" heading, fetch age,
  "Clear (c)" control, marker bar and problem lines. Each digest line is a button that opens its merge's sheet and
  carries the New chip while its merge is unseen, as in the panel.
- A problem line starts with its label: "Problem:" for the queue's own problems, and the panel's labels for a failed
  Refresh or Clear press, each above the rest of the column.
- Motion is the progress fill's width transition and the merge sheet's slide, as on the Floor.
- No all-caps labels, eyebrows, middle-dot meta strings, arrow suffixes or monospace text.

#### States

| State | Shows |
|---|---|
| Before the cache is first read | "Reading the queue", with a header holding only Refresh and Close |
| No cache | "No queue read yet", with a header holding only Refresh and Close |
| A cache it cannot read | "Queue cache unreadable: <cause>", with a header holding only Refresh and Close |
| A card it cannot draw | "<folder> card <number> cannot be read: <cause>" as a problem line in its place, and the rest of the view drawn |
| A card whose read gives no claimed runtime | "Agent unknown" in place of its agent mark, with the card drawn whole |
| Problems in the cache | One "Problem:" line each, first |
| No waiting card and no problem | The empty block, and "Nothing left waiting on you" in the header, with no bar while no card is counted |
| Every counted card handled | "Nothing left waiting on you" above a full bar |
| A project with no waiting card | Its tile reading "Nothing for you", and no group |
| A group with every card handled | "all handled" after its heading |
| A card the owner handled | Its receipt in the card's place, until the next read confirms it or Undo restores it |
| An answer refused | The card stays with "<button> failed: <reason>" in its footer |
| A Coordinator waiting on the owner | The project's tile outlined in `blocked` |
| A board entry the view cannot read | The rest of the view drawn |
| No digest line, or a digest not read | As in the panel |
| A failed Refresh or Clear press | Its problem line above the queue last read, whose time the header keeps showing |

### Floor view

The Floor is a grid of every project's open cards: a row for each project, a column for each stage.
Each card's tile is a button that opens the card's side sheet, and each merged tile one that opens its merge's sheet; Esc, Close or a press outside closes it; each project's cell carries an Open board control that opens the project's Board in place of the Floor, and nothing else in the view, beyond the header's Refresh and Close, is a control or takes a key.

#### Theme roles

| Role | Use |
|---|---|
| `surface` | View background and the side sheet's background |
| `foreground` | Text on a lit tile and the kind line; a count line of "<n> need you"; every problem line, which its label leads; the outline of a focused tile; in the side sheet, its heading and the card's title, outcome, stage, blockers and what it waits on |
| `muted` | Secondary text: the top bar's sentence and the read time, "Nothing for you", a Coordinator line's label, and on a tile that is not lit its reference, an agent's name where it has no icon, "Merging", its state line, its blocked note and a merged tile's time; in the side sheet, the read time, a merge's "merged at <hh:mm>" line, "No visual change", the reading line, the note that the card text goes on, "No What to build section in the card text", the agent line, "No open blockers" and "Nothing here waits on you" |
| `raised` | Background of a tile that is not lit and of a merged tile |
| `border` | The top bar's lower edge; the lines between cells and rows; the outline of a tile that is not lit; the side sheet's left edge and its header's lower edge; a merge sheet's footer's upper edge; the outline of its Close control, of the header's Refresh and Close controls and of a project cell's Open board control |
| `chrome` | The shade over the Floor behind the side sheet, with a 60 percent alpha appended |
| `idle` | The rule at the left of a blocked note, on a tile and in the side sheet |
| `accent` | A lit tile's outline and the base of its 12 percent fill for a suggested card; the outline and the base of the 15 percent fill of the New chip on an unseen merged tile; the dot and underline of the Suggested stage |
| `ansi5` | The dot and underline of the Ready to build stage |
| `working` | A lit tile's outline and fill base for a usage-limit stop; the dot and underline of the Building stage; the spinner |
| `blocked` | A lit tile's outline and fill base for a merge awaiting a yes, a blocking question, a failed run or an agent waiting on the owner; the dot and underline of the Awaiting your yes stage; the outline and the base of the 15 percent fill of a merge report's chip for a merge whose record does not add up |
| `done` | The dot and underline of the Merged today stage; the outline and the base of the 15 percent fill of a merge report's chip for a merge that needed nothing or waited |

A lit tile has a 1 px outline in its role and a fill of that role with a 12 percent alpha appended, and all its text is
`foreground`; the kind line and the outline carry the kind, so colour never carries it alone. `muted` is held to 4.5:1
on `raised`, and `dim` is never used. A merged tile is never lit. A tinted agent icon takes the colour of the line it
sits in.

In the side sheet, what the card waits on has a 2 wide rule at its left in the role that lights its tile, and a card
waiting on the owner shows the Decisions view's card, in the Decisions view's roles.

The tolerated literals are the spacing, the sizes, the widths and the motion. Spacing: the top bar's 20 sides, 12 above
and below and 20 between its two ends; the body's 20 sides, 12 above and 8 between its lines; a project cell's and a
stage cell's 6 sides, 10 above and below and 6 between lines; a stage name's 6 sides, 9 above and below and 7 between
its dot and its name; a tile's 9 sides, 7 above and below and 4 between its lines; 4 between a mark and a reference,
and between the spinner and its words; a blocked note's 6 inset beside its 2 wide rule. Shapes: an 8 radius for a tile,
a 7 wide dot with a 4 radius, a 2 high underline below a stage name, 1 wide lines between cells and rows, a 144 wide
project column, stage columns that share the rest equally with no minimum width, a 51 high cap on a tile's title,
which is three lines of 17, a 13 agent mark, a 12 spinner and a fill alpha of `1F`. Sizes: 11 for a reference, an
agent's name, "Merging", a state line, a blocked note, a kind line and a merged tile's time; 12 for the read time and a
cell's lines; 12.5 for a stage name and a tile's title; 13 for the top bar's sentence and the body; 14 for a project's
name; with weight 600 for a kind line, a stage name and a project's name, and a 1.35 line height except the title's 17.
Side sheet: 420 wide, at most 92 percent of the view, full height at its right edge; a header of 16 sides and 12 above and below, with 8 between its parts and 2 between its heading and the read time; a body of 16 sides and 12 above and below, with 12 between its groups, 6 between its facts and 8 between a report's screenshots; a merge sheet's footer below the body, of 16 sides and 12 above and below with 6 between its controls, holding its Try again, Seen or Mark as seen and pull request controls so they stay in view while the body scrolls; 14 for its heading, 12 for the read time and the note that the card text goes on, 16 for the card's title at a 1.3 line height and 13 for the body at 1.45, with weight 600 for the heading, the title and a report group's heading; and a shade alpha of 99.
Motion: the spinner turns once in 900 milliseconds, and the side sheet slides in over 150 milliseconds, ease-out, after a 32 millisecond first draw off the edge.

#### Component patterns

- A fixed top bar, drawn whenever a cache is shown and, in the overlay, before it is read, with a `border` lower edge. It
  reads "Coloured cards need you." at its left and at its other end the read time, "Read at 14:02", then the outlined
  controls "Refresh" and "Close". Any refresh failure line comes next, then the cache's problem lines, then
  the grid. Each problem line starts with its label.
- The grid is a table labelled "Floor" with six columns. It fits the pane's width and never scrolls sideways, so the
  project column stays in view, which Herdr's lack of a sticky position makes the way to keep it. Its header is fixed
  and only the body scrolls, vertically. The first head is labelled "Project" for a screen reader and draws no text;
  each other head names a stage in text, with a dot and an underline in the stage's role.
- A row for each project, in the order of the read. Each stage cell holds that stage's tiles in board order; a stage
  with no card is an empty cell.

  | Board card | Cell |
  |---|---|
  | Title starts "Proposed: ", whatever its column | Suggested, the title shown without the prefix |
  | Column Ready | Ready to build |
  | Column In progress | Building |
  | Column In review | Building, with "Merging" under its title |
  | Column Awaiting push | Awaiting your yes |
  | Column Backlog or none | Not drawn |
  | Any other column | Not drawn; the project cell says "Card <ref> is in <column>, which has no stage here" |
  | A merge dated on today's local date | Merged today |

  A reference is "#<n>" for a number and the key as written for a string.
- A project cell starts with the project's folder name at 14 in semibold, cut when too long, with a tooltip holding the
  whole name. Then come, in order:
  - the Coordinator line, only where the Coordinator waits on the owner or its state was not read: the Decisions view's
    text, in `muted`. Any other project has none, and the line never has an agent icon or a spinner;
  - the count line, the number of lit tiles in the row, each card counted once whatever lights it: "<n> need you" in
    `foreground`, "Nothing for you" in `muted`, and "At least <n> need you" where something the count rests on was not
    read, with no line at all where that count is none, since a card may need the owner. Not read means a card's
    details, what cards wait on or an agent's state, which the lines below name. A row that cannot be read has no count;
  - a problem line for each part of the board the read could not give;
  - an outlined "Open board" control, named "Open the <folder> board", that opens the project's [Board](#board-view) over the window,
    in place of the Floor. It takes no press while the side sheet is open.
- A tile is a rounded `raised` box with an id and a tooltip holding the reference, the full title and, where the card is
  blocked, why. It shows, in order: its kind line where it is lit, the head row, the title, "Merging" on a card in
  review, its agent's state line, and its blocked note. A merged tile is the same box with its time and its subject, with no mark and no state line.
  - The kind line names what lights the tile: the card's own kind, or "Agent waiting on you" where its agent alone
    lights it. A card its own kind already lights keeps that kind and role, so a merge awaiting push stays lit and
    counted until it merges.
  - The head row is the agent mark, then the reference. A title is capped at three lines with no ellipsis, the tooltip
    holding the rest. A blocked note reads "Blocked: waits for <cards>", with a 2 wide `idle` rule at its left.
- An agent shows on the cards of Ready to build, Building and Awaiting your yes, never on a Suggested or a merged tile.
  Herdr's agent terminals on this computer tie to a card, the first rule that holds winning: a card session's name and
  the project's folder, then the terminal's live folder in the card's job worktree, then its launch folder there. Where
  several terminals tie to one card, the most urgent state wins: waiting on you, working, done, idle, error, none
  reported.
  - The mark is Herdr's own icon for the terminal's program, 13 wide: a one-colour glyph in its line's colour, or a
    picture, each named for a screen reader by the program's name. A program with no icon shows its name as an 11 word.
  - A card with no tied terminal shows the program its claim names, with no state line, and a card whose claim names no
    runtime, or whose details were not read, shows no mark.
  - The state line is the spinner and "Building now" for an agent working now. Otherwise it reads "Agent done",
    "Agent idle", "Agent state unknown" or "Agent state not reported", and none where the kind line already says the
    agent waits.
  - An agent waiting on the owner lights its card in `blocked`, and the card counts once however many things light it.
- A Merged today cell holds the merges the read lists that fall on today's local date, each as a tile with its time in
  `muted` and its subject. A merge the owner has not seen has the New chip before its time, 6 apart, as in the panel's digest.
- A card's tile and a merged tile are buttons. A click, Enter or Space opens the side sheet of its card or merge, Tab
  reaches each tile in the order the grid draws them, and each is named by its kind line, where it is lit, and its
  tooltip. A focused tile's outline turns `foreground`, and a tile has no hover style.
- The side sheet is drawn by the Floor at its right edge, over a `chrome` shade covering the rest of the view; while it
  is open the tiles beneath take no press and no Tab. It is a dialog named "<folder> card <ref>" for a card, or
  "<folder> merge <sha>" for a merge, with the first seven characters of its merge commit, and takes focus when it
  opens. Tab and Shift+Tab move through its controls, Close first, and wrap at either end, so focus stays in the sheet
  while it is open. Every press in its card, and every read that changes or removes its card's answers, gives focus back
  to the sheet itself, as when it opened, unless Close holds it. Its header holds that name, then the read time for a
  card or "merged at <hh:mm>" for a merge, and Close. Its body scrolls. A card's shows, in order, the card's title; its
  outcome, the first paragraph of the card's What to build section; its stage, blockers, Coordinator line, agent and what it waits
  on; and, where it waits on the owner, the Decisions view's card with the same answers, sent through the queue and
  refused by name where the card moved. Opening a card's sheet reads every project again, and the sheet counts a read as
  current only when the queue cache records that the read began at or after the sheet opened; until then a line above
  the earlier read says why. Opening a merge's sheet reads no project. A report the queue kept from an earlier read, by
  any view or by the Board's own reading of its merges, shows at once with no reading line. The queue keeps a report for
  a day unless a part of it could read differently later, such as a screenshot whose download failed. Otherwise the
  sheet runs the queue's report of that merge, `queue.mjs report <repository>@<sha>`, or waits on the read of it already
  running; while that runs the body reads "Reading this merge's report", and a run that fails shows "Report not read:
  <cause>" with Try again, which reads it again, and Mark as seen. Only the latest opening's reply is drawn. Esc, Close
  or a press outside closes the sheet at once and gives focus back to the tile that opened it, or to the Floor where
  that tile is no longer drawn.
- A merge's report reads, in this order, as groups with 12 between them:
  - The outcome chip, the kind chip's pattern in `done` for "Merged, nothing needed you" and "Merged after it waited
    for you", and in `blocked` for "Merged, but its record does not add up". Where the reasons could not be read, no
    chip says how the merge went.
  - The title, the card's, or the pull request's where the card was not read.
  - "What changed" with the pull request's summary as markdown. A summary that holds anything Herdr could draw as
    an image or as HTML, which includes a less-than sign before a letter such as a command placeholder in backticks,
    is drawn as plain text instead: every line as written under the muted note "Shown as written, without formatting
    or links.", with no markdown and no links. A link in a markdown summary opens only through the system opener's
    http/https guard. HTML comments are left out, as GitHub leaves them out, one written inside backticks included.
  - "Why it did not wait", or "Why it waited" for a merge that waited, in lines. A merge that needed nothing says
    which level its project merges at ("This project merges finished work on its evidence unless something needs you."
    or "...unless it changes what you see."), whether it says it has no visual change or shows its screenshots, and that
    its checks passed with nothing failed or untested and its review settled every finding, that it finished everything
    its card asked, that it needed no sign-off and is easy to undo, and that its card had no Show me first label when it
    merged. A merge that waited shows the "Waiting for you:" line as recorded. A merge whose record does not add up reads
    "Not known: its write-up holds <holds> and its card has no Waiting for you comment."
  - The screenshots, each under its "Screenshot <k>" and 8 apart, at the body's measured width and the height their own proportions give, at most 360 high, so no empty band is drawn above or below one; a taller one is scaled down whole, never cropped, with empty space beside it. Before the body's width is first measured, a screenshot's box spans the body's width and is at most 360 high; or, where the change says it has no
    visual change, "No visual change" in `muted`, then "Test results" with the card's Passed, Failed and Untested lines.
    A merge with neither reads "Screenshots not read: it shows no screenshot, and its Evidence section has no line saying no visual change".
  - Mark as seen, or the word "Seen" in `muted` once the merge is seen, and "Open pull request #<n>", which opens the pull
    request in the system's browser, both as outlined controls. A report that loads into the open sheet is seen at
    once, and one that lands after the sheet closed is not; Mark as seen is offered where it is not seen, and pressing
    it clears the merge's New chip in every view.

  A field the reader could not read is a problem line, "<group> not read: <cause>", in the place of its group, and
  never an empty group; so is a screenshot that could not be fetched, "Screenshot <k> not read: <cause>", with the
  others still drawn. A change that went to main with no pull request reads "No report: this change went to main
  without a pull request." above Mark as seen or Seen, and a report the panel cannot read reads "Report not read: the queue
  printed a report this panel cannot read", with Try again and Mark as seen.
- Motion is the spinner, on a card an agent is building now and nowhere else, and the side sheet, which slides in from
  the right over 150 milliseconds, ease-out, by its panel's left offset after a 32 millisecond first draw off the edge,
  and closes at once. Herdr gives a mod no signal that the owner wants less motion, so the spinner's words, "Building
  now", carry its meaning without the motion, and the slide cannot be turned off.
- Herdr gives a mod no sticky position, no line clamp with an ellipsis and no reduced-motion signal. The fit-width grid,
  the height cap with its tooltip and the words each answer one.
- No all-caps labels, eyebrows, middle-dot meta strings, arrow suffixes or monospace text.

#### States

| State | Shows |
|---|---|
| Before the cache is first read | "Reading the queue", with a top bar holding only Refresh and Close |
| No cache | "No queue read yet", with a top bar holding only Refresh and Close |
| A cache it cannot read | "Queue cache unreadable: <cause>", with a top bar holding only Refresh and Close |
| Problems in the cache | One "Problem:" line each, above the grid |
| A read with no projects | "No projects in this read" |
| A read with no list of boards | "Problem: this read has no boards this view can read", and no grid |
| A board entry that names no project | "Problem: board entry <n> is not one this view can read", with no row for it |
| A project whose board it cannot read | Its row, the name, its Open board control and one cell reading "Board unreadable: <cause>", never an empty row |
| A card in a column with no stage | "Card <ref> is in <column>, which has no stage here" in its project cell |
| Card order, what cards wait on or card details not read | "Order not read: <cause>", "What cards wait on not read: <parts>" or "Details not read: cards <refs>" in its project cell, and the count a floor |
| Herdr's terminal list not read | "Agent state not read: <cause>" above the grid, every card showing its claim's program and no state line, and the counts a floor |
| Herdr's program table not read | "Agent icons not read: <cause>" above the grid, each claim showing its runtime's name |
| Job worktrees not read | "Agents in job worktrees not matched to cards: the worktree list was not read", or "its queue reader's release predates worktree reading", in its project cell, and the count a floor |
| A Coordinator waiting on the owner, or its state not read | Its Coordinator line in the project cell |
| An agent waiting on the owner | The card lit in `blocked`, counted once |
| An agent building now | The spinner and "Building now" on its card |
| A project's merges not read | "Merges not read", "Merges not in this read" or "Merges unreadable: an entry is not one this view can read" in its Merged today cell |
| A read from an earlier day | "Not read today" in each Merged today cell |
| A failed refresh | Its problem line above the grid, the top bar keeping the time of the read drawn |
| A side sheet opening | "Reading this card's current state. Until that read lands, this is the earlier read." above the earlier read |
| A side sheet whose read failed | "Current state not read: <cause>. This is the earlier read." above the earlier read |
| A side sheet whose read was replaced by one begun before it opened | "Current state not read: a read begun before this sheet opened finished last. Reopen the sheet to read again; this is the earlier read." above the earlier read |
| A side sheet over a cache with no read time it can trust | "Current state not confirmed: this read gives no start time the panel can trust." above the read |
| A side sheet's card moved off the Floor | "Not on the Floor now: the card is in <column>", or "Not on the Floor now: the card has no column", in place of its stage |
| A side sheet's card gone from the read | "Not on the board now: this read lists no open card <ref> in <folder>, so it has closed or left the board", and nothing else |
| A side sheet whose card cannot be shown | Its "Card not shown: <cause>" line, or its board's unreadable line, and nothing else |
| A merge sheet reading its report | "Reading this merge's report" in `muted`, with no control but Close |
| A merge sheet whose report was not read | "Report not read: <cause>" as a problem line, with Try again and Mark as seen |
| A merge sheet whose report is not one the panel can read | "Report not read: the queue printed a report this panel cannot read", with Try again and Mark as seen |
| A merge sheet's report | Its groups in order, a field not read named in its group's place, and "Seen" with the pull request link |
| A merge sheet of a change with no pull request | "No report: this change went to main without a pull request." with "Seen" |
| A merge the owner has not seen | The New chip on its tile, line or entry, until its report loads or Mark as seen is pressed |
| The stored seen marks not readable | "Seen merges not read: <cause>" as a problem line above the grid, and every merge with the New chip |
| A side sheet's outcome not read or absent | "Outcome not read: <cause>" or "No What to build section in the card text" |
| A side sheet's agent not matched | "Agent not matched: <cause>" or "Agent state not read: <cause>", and no "Nothing here waits on you" |
| An answer refused in the side sheet | "<button> failed: <reason>", as in the queue |

### Board view

The Board is one project's steering board: five columns, Needs you, Backlog, Ready to build, In progress and Merged. It
says what is approved and in which order the coordinator builds it. Each card's title is a button that opens the card's side
sheet, the Floor's sheet; a Needs you entry, a blocker that is on the board and a strip chip open theirs the same way; a
Merged entry's title opens its merge's sheet; and on a GitHub board a card's move controls, or dragging the card,
change its column or its place, and its Show me first switch sets or removes its show-me-first marker.

#### Theme roles

| Role | Use |
|---|---|
| `surface` | View background |
| `canvas` | A column's background |
| `raised` | A card's, a Needs you entry's, a merged entry's and a strip chip's background |
| `popover` | A Needs you entry under the pointer |
| `border` | The header's lower edge and the strip's; the outline of a column, a card, a Needs you entry, a merged entry and a strip chip |
| `foreground` | Text, including every problem line, which its label leads; the "Next" label and a blocker link's text; the outline of a focused title, link, entry, chip, move control, Merged column control or Show me first switch |
| `muted` | Secondary text: the read time, a Coordinator line's label, a column's count and note, a card's line, a rank label other than the first, the line explaining why the rank 1 card is skipped, a merged entry's text and an empty column's line, a line saying moves, Show me first or dragging within Ready to build are not offered and the line under an In review card's switch; the outline of the Show me first switch while it is off |
| `blocked` | The Needs you column's dot and strip; the Also waiting strip's fill, with an 8 percent alpha appended |
| `idle` | The Backlog column's dot and strip; the rule at the left of a blocked note |
| `ansi5` | The Ready to build column's dot and strip |
| `working` | The In progress column's dot and strip |
| `done` | The Merged column's dot and strip |
| `accent`, `accent_foreground` | The rank 1 badge's background and its number; `accent` also the outline and the base of the 15 percent fill of the New chip on an unseen merged entry; `accent` also the outline of the Show me first switch while it is on and the base of its 15 percent fill; `accent` also the outline of a column a dragged card would land in, the base of the 8 percent fill of that column's list, and the 2 high mark where the card would go in Ready to build |
| `selected` | The background of a badge of any other rank |
| `input` | The outline of the "Blocked" pill |

The side sheet takes the Floor's roles. The tolerated literals are the spacing, the sizes and the shapes. Spacing: the
header's 16 sides and 12 above and below; the strip's 16 sides and 8 between its parts; the columns' 12 sides, 12 above
and below and 10 between columns; the lines above the columns' 16 sides, 12 above and 8 between lines; a column header's
12 sides and 8 between its parts, 8 between it and the column's note, its note's and notice's 12 sides and 8 below, and
its list's 8 sides, 8 below and 8 between cards; a card's 10 sides, 8 above and below and 6 between its parts and
between its move controls and switch, which wrap; a Needs you entry's and a merged entry's 10 sides and 8 above and
below, with 6 between a merged entry's title and its bottom line and between the bottom line's parts, which wrap; a
blocked note's 8 inset beside its 2 wide rule. Shapes: a 40 high strip and column header, a 280 wide column of 10
radius, an 8 dot and a 2 high strip below the column header, in the column's role, an 8 radius card, Needs you entry and
merged entry, a 20 by 20 badge of 5 radius, a "Blocked" pill of 4 radius, a 24 high strip chip of 6 radius, a 24 high
Show me first switch of 6 radius and at least 24 wide, the Merged column's outlined controls at least 24 by 24 of 6
radius, a 4 radius focus outline on a title and a link, and a 2 high drop mark inset 8 from each side of a card. Each
column takes the full height of the row, and its list scrolls inside it. Sizes: 16 for the folder name; 13.5 for a column's title, a card's title, a Needs you entry's title
and a merged entry's subject; 12.5 for the Coordinator line and a blocked note; 12 for the read time, a Needs you entry's
summary, a card's line, a move's or Show me first's success, refusal or not-read line and the line under an In review
card's switch and a merged entry's time; 11.5 for a column's note and notice, a badge and its label; 11 for a card
reference and the "Blocked" pill; with weight 600 for the folder name, a column's title, a card's title, a merged
entry's subject, a rank label and the strip's count, and a 1.4 line height on a blocked note. Motion: the side sheet's
slide, as on the Floor. Opacity: 60 percent on a dragged card while a column would take it, as on a disabled button.

#### Component patterns

- A fixed header on a `border` lower edge: the project's folder name in semibold, its Coordinator line beside it, and
  at the right the read time, "Read at 14:02", then the outlined controls "Refresh" and "Close". It has no agent icon. The
  Coordinator line is the one the Decisions view's tiles show, and the header draws none where the read has no entry
  for the project. The strip is drawn
  only once a cache has been read. Under them, above the columns, come the failure lines, the project's own problem
  lines, the lines of the whole machine, never another project's, and, in `muted`, the lines saying moves, Show me first or dragging within Ready to build are not
  offered.
- A strip under the header, drawn only while other projects have items waiting on the owner that are not handled. It
  reads "Also waiting on you <n>" and then up to three chips, "<folder>: <kind> card <n>", where the kind is merge,
  question, stopped, suggested or failed run. A chip's tooltip holds the kind's full name, the card and its title, and a press opens that card's side
  sheet in place. An outlined "<n> more" control opens the Decisions view over the window in place of the Board.
- Five columns side by side, in this order, with a horizontal scroll where the pane is narrower than they are; each
  column scrolls its cards vertically, and a column's header holds a dot in its role, its title and a `muted` count.

  | Column | Role | Holds |
  |---|---|---|
  | Needs you | `blocked` | This project's items waiting on the owner, each a button that opens the card's sheet; with no count and the notice "Not every card was read, so more may be waiting on you" where a card's details or a source were not read |
  | Backlog | `idle` | Cards in Backlog, cards with no column and cards titled "Proposed: ", whatever their column |
  | Ready to build | `ansi5` | Cards in Ready, in build order |
  | In progress | `working` | Cards in In progress, In review and Awaiting push |
  | Merged | `done` | The project's merges of the last day, newest first: the newest three and every merge whose record does not add up until "Show all <n> merges" is pressed; its count reads "<n> new" |

  Any other column is not drawn; the Board says "Card <ref> is in <column>, which has no column here" above the
  columns, one line for each such card.
- A Needs you entry shows the kind chip, "card <n>", the title in semibold at a card title's line height and a `muted`
  summary cut with an ellipsis. Its name is "<kind>, card <n>, <title>". An entry the owner has handled shows its
  receipt in the panel's form.
- A card is a rounded `raised` box. Its parts come in this order: a Ready card's rank badge and label, the title button,
  the move controls, a refusal line, a success line, the card's line and the blocked note. A proposal's title is shown
  without its "Proposed: " prefix.
  - The rank is the card's place among the Ready cards whose titles do not start "Proposed: ", in board order. Rank 1 is
    a badge in `accent` with `accent_foreground`, labelled "Next, card <n>" in `foreground`; every other rank is a
    `selected` badge with `foreground` digits, labelled "Card <n>" in `muted`. A blocked card shows a "Blocked" pill after the label,
    where a badge is drawn; a blocked card with no badge shows its blocked note and no pill.
  - A badge is drawn only where the order is read. The order is read where the cache does not mark it unread, every
    card's `order` is a positive whole number, and each column's cards, the column of no name included, carry 1, 2, 3
    and on with no gap and no repeat, in the order the cache lists them. Otherwise the Ready column's note is followed
    by "Order not read: <cause>", and no badge is drawn.
  - The title button opens the side sheet. Its outline shows only on focus, when it turns `foreground`, the title is cut
    at three lines with the tooltip holding all of it, and its name is "<ref> <title>. <blocked line>". It takes no
    press while the sheet is open.
  - The card's line is "Suggested card: accept or reject it in Needs you" on a proposal, "Merging" on a card in review,
    and "Awaiting your yes" on a card awaiting push.
  - A blocked note has a 2 wide `idle` rule at its left and one line for each blocker: "Blocked: waits for card <n>,
    <title> to merge first." A blocker on this board is an underlined `foreground` link that opens its own sheet; it is
    never wider than the note, and a name longer than the note wraps onto further lines inside the card at the note's
    line height. A blocker that is not on this board reads "card <n>, not on this board, so the panel cannot open it"
    and is no control, because the read keeps a blocker's number and not its project. The rank 1 card adds
    "Skipped until these blockers merge."
- A column's note and its empty line. Backlog reads "Moving a card to Ready approves it to be built." and, empty,
  "Nothing in the backlog"; Ready to build reads "Cards start from the top." and, empty, "Nothing ready to
  build"; Needs you, empty, reads "Nothing waiting on you", and nothing where some cards or sources were not read; In
  progress, "Nothing in progress"; Merged, "Nothing merged in the last day". Where the project's merges were not read
  the Merged column shows the Floor's merge lines, with no count and no Mark all seen.
- A merged entry is a rounded `raised` box. Its title button holds the subject at the box's full width, wrapping at a
  card title's line height and cut at three lines with the tooltip holding all of it; it opens the merge's sheet, is
  named "<subject>, merged at <hh:mm>", led by "New, " while the merge is unseen, and shows its outline only on focus,
  when it turns `foreground`. Under it the bottom line holds the New chip while the merge is unseen, "merged at
  <hh:mm>" and, while unseen, an outlined "Mark as seen" control at the line's end, named "Mark <subject> as seen".
  Mark as seen marks the merge seen without opening its sheet and moves focus to its title button.
- The Merged column's header ends with an outlined "Mark all seen" control while any of its merges is unseen. It marks
  every merge the column lists seen at once, hidden ones included, without opening a sheet, and moves focus to the
  newest merge's title button.
- With more than three merges the Merged column shows the newest three and every merge whose report says its record does
  not add up, in the column's order, then an outlined "Show all <n> merges" control naming the whole count. Pressed, the
  column shows every merge and the control reads "Show fewer"; the control keeps the keyboard. The Board reads its
  merges' reports itself, one at a time and newest first after each queue read, so it knows which merges do not add up.
  While a hidden merge's report has not been read, or could not say how the merge went, the column's notice reads "Not
  every hidden merge has been checked, so one whose record does not add up may be among them".
- Move controls, on a GitHub board only, sit in a row under a card's title button and never inside it, on a card that is
  not a proposal and whose version the read gives:
  - Backlog, and a card with no column, which is drawn there: "Move to Ready", named "Move card <n> to Ready". It approves the card to be built and places it last in
    the build order.
  - Ready to build: "Back to Backlog", named "Move card <n> back to Backlog", and, from rank 2, "Move up", named "Move
    card <n> up to place <k>", where <k> is the place above it. Move up is the only control that sets the order; dragging
    sets it too.
  - Where the order is not read, Ready to build offers no Move up and Backlog no Move to Ready; Back to Backlog stays. A
    card the read marks unread offers no control.
  - A move runs `queue.mjs move`, which the reader refuses unless the board read again still holds the card as the
    Board drew it. The pressed control reads "Working", and every move control is off while a move runs, while its
    success line shows and while the side sheet is open. Focus moves at the press to the card's title button.
  - A success line, "Moved to Ready; the board confirms on its next read", "Moved back to Backlog; the board confirms on
    its next read" or "Moved up; the board confirms on its next read", shows on the card until a read that began at or
    after the move ended lands or a refresh fails. A refusal shows "<control> failed: <reason>" on the card until that card's
    next move. When a move ends, a refresh starts.
- Dragging, on a GitHub board only, takes a card while it offers a move control that is on, and shows the grab pointer
  over it. A press on one of the card's buttons is that button's and starts no drag. A Backlog card dropped on Ready to
  build runs its Move to Ready, a Ready to build card dropped on Backlog runs its Back to Backlog, and, where the order
  is read, a Ready to build card dropped among the others takes the place it is dropped at, through `queue.mjs move`
  with the `place` move. While the card is over a column that would take it, that column takes an `accent` outline and
  an 8 percent `accent` fill on its list, the card is drawn at 60 percent opacity where it stands, and Ready to build
  shows a 2 high `accent` mark along the top edge of the card it would go before, or along the bottom edge of the last
  card where it would go last, as a card from Backlog does. Over its own place or anywhere else nothing is marked. A
  drop on the marked column runs that move as its control would, the control reading "Working" while it runs; a place,
  which has no control, shows "Moved to place <k>; the board confirms on its next read" or "Move to place <k> failed:
  <reason>". A release anywhere else or Esc ends the drag with no move, and after a release outside the panel the next
  press ends it with no move. The move controls stay the keyboard route.
- The Show me first switch, on a GitHub board only, sits last in a Ready to build or In progress card's control row, on a
  card that is not a proposal and whose read gives its marker, and in that card's side sheet under the stage line. It
  reads "Show me first: on" or "Show me first: off", the state word in semibold, and is named "Show me first for card
  <n>", announced as a toggle button, pressed while on. Off is a `muted` outline with no fill; on is an `accent` outline on a 15
  percent `accent` fill, so the word and the fill carry the state, never colour alone. A press runs
  `queue.mjs show-first` with the state pressed, which the reader writes only on a card still in Ready to build or In
  progress. The switch reads "Working" while it runs. It and every move control are off while a move or switch runs,
  while a success line shows and, on the Board, while the side sheet is open. Focus moves at a Board press to the card's
  title button, and stays in the sheet at a sheet press. "Show me first turned on; the board confirms on its next read"
  or "Show me first turned off; the board confirms on its next read" shows, with the switch drawing the written state,
  until a read that began at or after the write ended lands or a refresh fails. A refusal shows "Show me first failed:
  <reason>" until that card's next press. An In review card adds "If its merge is already queued, Show me first does not
  stop it: use Disable auto-merge on its pull request".
- The side sheet is the Floor's, a card's with the stage line "Column: <column>", or "Column: none" where the card has
  none, and a merge's as on the Floor. Esc, Close or a press outside gives focus back to the element that opened it
  while that element, and for a card its card, are still drawn, and to the Board otherwise, as where a Needs you entry
  has become a receipt. While the sheet is open, every control that opens a sheet, and every Merged column control,
  takes no press and no Tab.
- Colour never carries meaning alone: a problem line starts with its label, and the badge, the kind chip and the
  "Blocked" pill each say it in words. Herdr gives a mod no focus ring, so focus changes an outline's colour.
- No all-caps labels, eyebrows, middle-dot meta strings, arrow suffixes or monospace text.

#### States

| State | Shows |
|---|---|
| Before the cache is first read | "Reading the queue", with the folder name, Refresh and Close in the header and no strip |
| No cache | "No queue read yet", with the folder name, Refresh and Close in the header and no strip |
| A cache it cannot read | "Queue cache unreadable: <cause>", with the folder name, Refresh and Close in the header and no strip |
| Problems of the project or the whole machine | One "Problem:" line each, under the header; another project's problem is not shown |
| A failed refresh | "Refresh failed: <cause>" above the columns, the header keeping the time of the read drawn |
| A tab that names no project | "Board not shown: this tab names no project" under the header, and no columns |
| A read with no board for the project | "No board read for this project" under the header, followed by the whole machine's problem lines that explain it, and no columns |
| A board the view cannot read | Its cause as a problem line under the header, and no columns |
| A card in a column with no place | "Card <ref> is in <column>, which has no column here" above the columns |
| Build order not read | "Order not read: <cause>" under the Ready column's note, where the cause is the cache's own or "the cache's build order is malformed", with no badge, no Move up, no Move to Ready and no drag into or within Ready to build |
| No other project waiting on the owner | No strip |
| A project's merges not read | The Floor's merge line in the Merged column, with no count and no Mark all seen |
| The stored seen marks not readable | "Seen merges not read: <cause>" as a problem line with the notes above the columns, and every merged entry with the New chip and Mark as seen |
| An unseen merge | The New chip and Mark as seen on its entry's bottom line, and Mark all seen at the end of the Merged header |
| More than three merges | The newest three and every merge whose record does not add up, then "Show all <n> merges"; every merge and "Show fewer" once pressed |
| A hidden merge not checked | "Not every hidden merge has been checked, so one whose record does not add up may be among them" under the Merged header while the column shows fewer |
| A card's details or a source not read | "Not every card was read, so more may be waiting on you" under the Needs you header, with no count and no "Nothing waiting on you"; its waiting items still draw |
| A tracker that offers no moves | "Moves and Show me first not offered: the panel changes cards only on a GitHub board; change them in your tracker" once above the columns, in `muted`, and no move control or switch |
| A reader that predates moves | "Moves and Show me first not offered: this project's queue reader predates them" once above the columns, in `muted`, and no move control or switch |
| A blocked Ready card with no order read | Its blocked note, with no badge and no "Blocked" pill |
| A move running | "Working" on the pressed control, and every move control off |
| A move done | Its success line on the card, every move control off, until a read that began at or after the move ended lands or a refresh fails |
| A move refused | "<control> failed: <reason>" on the card until that card's next move |
| A card dragged over a column that would take it | That column's `accent` outline and list fill, the card at 60 percent opacity and, in Ready to build, the mark where it would go |
| A card dragged anywhere else | Nothing marked; a release runs no move |
| A reader that predates dragging within Ready | "Dragging a card within Ready to build not offered: this project's queue reader predates it" once above the columns, in `muted`; a Ready to build card drags only to Backlog |
| A reader that predates Show me first | "Show me first not offered: this project's queue reader predates it" once above the columns, in `muted`, and no switch |
| A card whose marker was not read | "Show me first not read: <cause>" as a problem line in place of its switch, never the switch drawn off |
| A Show me first write running | "Working" on the pressed switch, and every move control and switch off |
| A Show me first write done | Its success line on the card, the switch drawing the written state, every move control and switch off, until a read that began at or after the write ended lands or a refresh fails |
| A Show me first write refused | "Show me first failed: <reason>" on the card until that card's next press |
| A side sheet | As on the Floor, with "Column: <column>", and every move control and Board switch off |

## Where to go next

- [The brand rules](brand/README.md) own the logo and icon artwork and how to use it.
- [Build and publish the docs site](HTML-RENDERING.md) says how to build, publish and recover the site.
- [The documentation site](DOCS-SITE.md) explains which file owns each part of the site and what its tests prove.
- [The documentation standard](DOCUMENTATION-STANDARD.md) says how the documents the site shows are written.
