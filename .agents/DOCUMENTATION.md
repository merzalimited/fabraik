---
description: This page adds Fabraik's documents, examples, sources and maintenance duties to the shared documentation standard. It also holds the quality bar that judges Fabraik's pages.
---

# Local documentation standard

[The shared documentation standard](../docs/DOCUMENTATION-STANDARD.md) governs new Fabraik-local human-facing
documentation. This page adds Fabraik's documents, examples, sources, maintenance duties and quality bar; it changes
no rule of the shared standard. The workflow topic pages keep the format
[their front page](../workflow/AI-WORKFLOW.md#where-to-read-what) lists and the authority assigned by
[AGENTS.md](../AGENTS.md#sources-of-truth). Presentation remains with [the design system](../docs/DESIGN-SYSTEM.md)
and [the documentation site](../docs/DOCS-SITE.md).

## The corpus here

Fabraik's documentation is its repository documents, which the site renders in place. They are the workflow guide pages, from [the guide's front page](../workflow/AI-WORKFLOW.md) through its topic pages, and the Fabraik-local documents
[the document index](../docs/README.md) lists. [`README.md`](../README.md) is the site's root page. Each Markdown file is
its own page, and its diagrams are Mermaid blocks in that file, each with a text description beneath it.

## Reader purposes: Fabraik examples

| Purpose | Fabraik example |
|---|---|
| Learning | Follow one change from work-pick to closeout; a hypothetical journey demonstrates relationships, not an achieved result |
| Task | Start a job or reconcile a merge through the resume or closeout instructions |
| Reference | Board argument modes, receipt fields, review-line syntax, update results |
| Explanation | Why canonical publication leaves a consumer pinned until a release update |

The Review section of [the pull request template](../.github/pull_request_template.md) specifies the review
line; [the review line](../workflow/AI-WORKFLOW.md#the-review-line) explains it inside an explanation page.

## Coverage: what Fabraik explains

For Fabraik, explain the canonical source, installed copies and consumer boundary, and the actors and artifact flow of
a job. Also explain normal and refused release update, board reads and writes, and local controls versus policy.
Explain publication and recovery, and what evidence can justify. Separate local repository facts from the reusable
workflow. [docs/INSTALL.md](../docs/INSTALL.md) covers customer installation, checking and named-release updating,
within the product boundary in [the repository profile](REPOSITORY.md#product). Hosting a customer's install remains
outside that boundary.

For instance, a board intake exit code for incomplete details is different from an empty backlog. A queued merge is
different from a confirmed merge.

## Views: Fabraik choices

A responsibility map can show owner, job, GitHub and checks. A runtime sequence can show who sends approval, evidence,
refusal and recovery messages. A source ownership view can distinguish authored files from installed and pinned copies.

## Sources here

[AGENTS.md's source index](../AGENTS.md#sources-of-truth) and
[the profile's grounding authorities](REPOSITORY.md#grounding) identify the owners.

## Design examples

Use [Show what the reader will see](../docs/DOCUMENTATION-STANDARD.md#show-what-the-reader-will-see) on the landing page
and for the colour references and Queue panel specifications named under [Design: product visuals](#design-product-visuals).

## Evidence and maintenance

[The testing strategy](../docs/TESTING-STRATEGY.md#construction-modes) owns evidence for text-only changes, including
fresh semantic review and mechanical document lint. Document lint's scan does not cover this page's body and its link
check does not validate anchor meaning or external health.

Maintain affected documentation with the behavior-changing job. Recheck answers, diagrams, transcripts, screenshots, exact contracts
and connected links against the changed source. The documentation routines have their own scoped manuals;
this standard grants them no additional permissions.

## Quality bar

A review judges every page this addition governs, and every shared guide page, against the items that follow. It
judges the hosted site against the items marked (site), and the landing items D1 to D5 on
[`README.md`](../README.md), the site's root page. A page passes when it passes every item that applies to it, apart
from the advisory W3. A review records pass or fail per item ID, and a note for W3 where a sentence runs longer.

Rule documents and past release notes are judged only on their links, their correctness and the site layout items marked
(site). The writing items, W1 to K4, do not apply to them. Rule documents are the files an agent follows: `AGENTS.md`,
`CLAUDE.md`, each skill and its references, each seat charter and the instruction documents `scripts/lib/docs-route.mjs`
names. Past release notes are the pages under `docs/releases/`.
The design system pages also follow the product visual items that name them.
[One page, one place](../docs/DOCUMENTATION-STANDARD.md#one-page-one-place) in the shared standard says which pages may
summarise a fact beside its link, and
[Start with the reader's question](../docs/DOCUMENTATION-STANDARD.md#start-with-the-readers-question) says how a page
orders its journey.

Each item names the exemplar it is taken from: Fabraik, Stripe, Tailwind CSS, Supabase, Next.js or the
[Docusaurus showcase](https://docusaurus.io/showcase). Docusaurus showcase items come from the generator's defaults,
which a showcase site keeps unless it changes them, or from Jest, a showcase favourite. D5 comes from the showcase listing itself. Each source is the exemplar
page as read when its item was added; reread it before extending the item.

Tutorial, how-to, reference and explanation are the shared standard's Learning, Task, Reference and Explanation
purposes. Desktop width is a window 1280 pixels wide and 800 tall; one screen is what that window shows without
scrolling. A prose sentence is one outside code, tables, headings and source notes.

Where an item and [the design system](../docs/DESIGN-SYSTEM.md) fix different patterns, the design system's pattern
stands. A page that follows it fails that item until a card changes the design system; no single page departs from
it. The design items judge the result, and the design system still owns how pages are built. A failed item is work
for a planned card; it adds nothing to what the documentation routines may repair.

### Writing: voice

- **W1.** Address the reader as "you". "We" means only Fabraik's maintainers, never the reader. A reference entry is
  imperative or descriptive and does not say "you". Source: Supabase,
  [voice and tone](https://github.com/supabase/supabase/blob/master/apps/docs/style-guide/01-voice-and-tone.md);
  Next.js, [contribution guide](https://nextjs.org/docs/community/contribution-guide).
- **W2.** Write main clauses in the active voice and the present tense: "the gate refuses", not "the push is refused"
  or "the gate will refuse". Source: Next.js,
  [contribution guide](https://nextjs.org/docs/community/contribution-guide); Supabase,
  [voice and tone](https://github.com/supabase/supabase/blob/master/apps/docs/style-guide/01-voice-and-tone.md).
- **W3.** Advisory: keep each prose sentence under 26 words, and split a longer one where the split reads clearly.
  Source: Supabase,
  [voice and tone](https://github.com/supabase/supabase/blob/master/apps/docs/style-guide/01-voice-and-tone.md).
- **W4.** No "easy", "quick", "simple" or "just" describes what the reader has to do, and the page holds no emoji.
  Source: Next.js, [contribution guide](https://nextjs.org/docs/community/contribution-guide).
- **W5.** Use the plain word: "use", not "utilize", and "if", not "in the event that". Use no idiom, such as "piece of
  cake". Source: Next.js, [contribution guide](https://nextjs.org/docs/community/contribution-guide); Supabase,
  [voice and tone](https://github.com/supabase/supabase/blob/master/apps/docs/style-guide/01-voice-and-tone.md).
- **W6.** A page uses none of these words, which date it: `as of this writing`, `currently`, `does not yet`,
  `eventually`, `in the future`, `latest`, `now`, `soon`, `coming soon`, `will be available`. "New" and "existing" never
  describe a feature. Two uses are exempt: a word quoted as a word, and interface text the reader sees or types.
  Examples are a `--latest` flag and a **Latest release** label. Source: Supabase, [page
  structure](https://github.com/supabase/supabase/blob/master/apps/docs/style-guide/03-page-structure.md).
- **W7.** No phrase locates content by its place on the screen, such as "above", "below" or "on the right". Write
  "the preceding diagram", or link the section. Source: Supabase,
  [voice and tone](https://github.com/supabase/supabase/blob/master/apps/docs/style-guide/01-voice-and-tone.md).
- **W8.** An instruction that holds only under a condition states the condition first: "To delete the entire
  document, click **Delete**." Source: Supabase,
  [voice and tone](https://github.com/supabase/supabase/blob/master/apps/docs/style-guide/01-voice-and-tone.md).

### Writing: page length

- **L1.** A page covers one unit: one task, one concept or one reference subject. A section fails if it "has grown its
  own subsections and shares little with the rest of the page beyond the subject word". That section needs its own
  page.
  Source: Supabase,
  [page structure](https://github.com/supabase/supabase/blob/master/apps/docs/style-guide/03-page-structure.md).
- **L2.** A numbered procedure has at most six steps at each level; a longer one groups its steps into named phases. A
  page has fewer than ten h2 headings. Source: Supabase,
  [page structure](https://github.com/supabase/supabase/blob/master/apps/docs/style-guide/03-page-structure.md).
- **L3.** The title has 35 characters or fewer, in sentence case. A tutorial or how-to title starts with an imperative
  verb, such as "Create a table". An explanation title is a noun phrase, such as "Auth architecture". The description
  is one or two sentences. Source: Supabase,
  [page structure](https://github.com/supabase/supabase/blob/master/apps/docs/style-guide/03-page-structure.md);
  Next.js, [contribution guide](https://nextjs.org/docs/community/contribution-guide).

### Writing: examples first

- **E1.** The first paragraph says what the subject is and what the reader uses it for. On a tutorial, how-to or
  reference page, an example, first step or minimal usage comes before the second h2 and before any background.
  Source: Next.js, [contribution guide](https://nextjs.org/docs/community/contribution-guide) and
  [installation](https://nextjs.org/docs/app/getting-started/installation); Docusaurus showcase,
  [Jest](https://jestjs.io/docs/getting-started).
- **E2.** Every example shows what it produces: its output, its response, its rendered result, or a sentence saying
  what the reader sees. Source: Tailwind CSS, [padding](https://tailwindcss.com/docs/padding); Next.js,
  [installation](https://nextjs.org/docs/app/getting-started/installation); Stripe,
  [accept a payment](https://docs.stripe.com/payments/accept-a-payment).

### Writing: page kinds

- **K1. Tutorial.** It holds, in order: a goal title, an opening listing what the reader will do, prerequisites,
  numbered imperative steps and a closing result. Each step is one action with at most one code block. The closing
  step states the result the reader has reached. Source: Supabase,
  [React quickstart](https://supabase.com/docs/guides/getting-started/quickstarts/reactjs); Next.js,
  [installation](https://nextjs.org/docs/app/getting-started/installation); Tailwind CSS,
  [Vite installation](https://tailwindcss.com/docs/installation/using-vite).
- **K2. How-to.** The first sentence names what the reader can do and why it matters. Each step's name states its
  action; the page links background instead of explaining it. After the steps, a section says how to confirm the
  result and what to check when it fails. Where the outcome depends on the input, a table pairs inputs with outcomes.
  Optional work follows the required steps, under titles starting "Optional:". Source: Supabase,
  [page structure](https://github.com/supabase/supabase/blob/master/apps/docs/style-guide/03-page-structure.md);
  Stripe, [accept a payment](https://docs.stripe.com/payments/accept-a-payment).
- **K3. Reference.** It opens with a one-line description, then a minimal usage. A summary table at the top links
  every entry. Each entry gives its type, whether it is required, and its default and limits where they exist, with an
  example. No tutorial or use-case narrative appears. Source: Next.js,
  [Link reference](https://nextjs.org/docs/app/api-reference/components/link) and
  [contribution guide](https://nextjs.org/docs/community/contribution-guide); Tailwind CSS,
  [padding](https://tailwindcss.com/docs/padding); Stripe,
  [create a customer](https://docs.stripe.com/api/customers/create); Supabase,
  [page structure](https://github.com/supabase/supabase/blob/master/apps/docs/style-guide/03-page-structure.md).
- **K4. Explanation.** The opening says what the subject is, why it exists and when it matters. The page gives no
  instructions and links a reader who needs to act to the how-to. Source: Supabase,
  [page structure](https://github.com/supabase/supabase/blob/master/apps/docs/style-guide/03-page-structure.md);
  Next.js, [documentation home](https://nextjs.org/docs).

### Design: landing page

- **D1.** The first screen says what Fabraik is and what it produces in at most three sentences. Source: Next.js,
  [documentation home](https://nextjs.org/docs); Supabase, [documentation home](https://supabase.com/docs).
- **D2.** The page names each section or reading path of the documentation with a one-line purpose. Source: Next.js,
  [documentation home](https://nextjs.org/docs).
- **D3.** The first screen links routes named for reader goals, including a start for a first-time reader, before any
  list organised by component or page. Source: Stripe, [documentation home](https://docs.stripe.com/).
- **D4.** The page states the knowledge it assumes and links where a reader without it starts. Source: Next.js,
  [documentation home](https://nextjs.org/docs).

- **D5.** Once a product built with Fabraik ships publicly, show one such product on the landing page. Name what it does
  and link to its public release. Source: Docusaurus showcase, [sites built with Docusaurus](https://docusaurus.io/showcase).

### Design: navigation

- **N1.** (site) At desktop width the page list shows beside the content, in named groups, without any action.
  Source: Tailwind CSS, [padding](https://tailwindcss.com/docs/padding); Docusaurus showcase,
  [sidebar](https://docusaurus.io/docs/sidebar).
- **N2.** A page whose headings do not all fit on its first screen shows an "On this page" list of its h2 and h3
  headings. Source: Tailwind CSS, [padding](https://tailwindcss.com/docs/padding); Docusaurus showcase,
  [create a doc](https://docusaurus.io/docs/create-doc); Supabase,
  [page structure](https://github.com/supabase/supabase/blob/master/apps/docs/style-guide/03-page-structure.md).
- **N3.** (site) Pages meant to be read in order end with Previous and Next links labelled with the destination titles.
  Source: Docusaurus showcase, [create a doc](https://docusaurus.io/docs/create-doc) and
  [Jest](https://jestjs.io/docs/getting-started).
- **N4.** Every page ends with links to its logical next pages. Source: Next.js,
  [contribution guide](https://nextjs.org/docs/community/contribution-guide); Supabase,
  [React quickstart](https://supabase.com/docs/guides/getting-started/quickstarts/reactjs).
- **N5.** (site) Every page links to the source file it is built from. Source: Docusaurus showcase,
  [create a doc](https://docusaurus.io/docs/create-doc) and [Jest](https://jestjs.io/docs/getting-started).

### Design: typography

- **T1.** (site) At desktop width, body paragraphs are no wider than `prose-width` in
  [the design system's tokens](../docs/DESIGN-SYSTEM.md#tokens). Source: Tailwind CSS,
  [typography plugin](https://github.com/tailwindlabs/tailwindcss-typography).
- **T2.** (site) Body text is at least 16 pixels. Source: Tailwind CSS,
  [typography plugin](https://github.com/tailwindlabs/tailwindcss-typography).
- **T3.** A page has exactly one h1, and it is the page title. Source: Next.js,
  [contribution guide](https://nextjs.org/docs/community/contribution-guide).

### Design: code blocks

- **C1.** Every code example runs as shown from the state the page has set up, so a reader can copy and paste it.
  Source: Next.js, [contribution guide](https://nextjs.org/docs/community/contribution-guide).
- **C2.** Every code block shows a label naming its language, its file or its role: Output for printed output and Usage
  for a command synopsis. A shell command block's label is Terminal. Source: Next.js, [contribution
  guide](https://nextjs.org/docs/community/contribution-guide); Tailwind CSS, [Vite
  installation](https://tailwindcss.com/docs/installation/using-vite).
- **C3.** (site) Every code block has a copy control that copies its text exactly. Source: Docusaurus showcase,
  [code block buttons](https://github.com/facebook/docusaurus/blob/main/packages/docusaurus-theme-classic/src/theme/CodeBlock/Buttons/index.tsx).
- **C4.** A value the reader supplies is a named placeholder in capitals between delimiters, such as `{{PRICE_ID}}`.
  Source: Stripe, [accept a payment](https://docs.stripe.com/payments/accept-a-payment).
- **C5.** Instructions that differ by runtime or platform, such as Claude Code and Codex, appear as labelled
  alternatives, in tabs where the page format allows. Sequential steps and anything every reader needs never sit
  inside tabs. Source: Supabase,
  [elements](https://github.com/supabase/supabase/blob/master/apps/docs/style-guide/02-elements.md); Next.js,
  [contribution guide](https://nextjs.org/docs/community/contribution-guide).

### Design: diagrams

- **G1.** A diagram follows the active colour mode, so a dark page shows no light diagram. Source: Docusaurus
  showcase, [diagrams](https://docusaurus.io/docs/markdown-features/diagrams).
- **G2.** A diagram node that names another documentation page links to it. Source: Stripe,
  [Markdoc article](https://stripe.dev/blog/markdoc).

### Design: product visuals

- **V1.** (site) In the design system's colour references, show a swatch beside each documented hex colour value. Keep
  the exact hex value readable and copyable on the site and on GitHub. Source: Fabraik,
  [design system swatch captures](https://github.com/merzalimited/fabraik/pull/210).
- **V2.** In the [Herdr add-on design system](../docs/DESIGN-SYSTEM-HERDR.md) and
  [view specifications](../docs/DESIGN-SYSTEM-VIEWS.md), put a screenshot of the shipped Queue panel beside each
  specification it helps the reader identify. Show the state described. Source: Fabraik,
  [Board overlay captures](https://github.com/merzalimited/fabraik/pull/233).

### Design: dark mode

- **M1.** (site) A visible switch changes the colour mode. A first visit follows the device preference, and a chosen
  mode persists across pages and reloads. Source: Docusaurus showcase,
  [theme configuration](https://docusaurus.io/docs/api/themes/configuration).
- **M2.** (site) Code blocks use a syntax colour theme made for each mode. Source: Docusaurus showcase,
  [theme configuration](https://docusaurus.io/docs/api/themes/configuration).

### Design: search

- **S1.** (site) Every page header has a search control that Ctrl+K or Cmd+K opens. Source: Tailwind CSS,
  [padding](https://tailwindcss.com/docs/padding); Next.js, [documentation home](https://nextjs.org/docs); Supabase,
  [documentation home](https://supabase.com/docs).
- **S2.** (site) One search covers every page of the hosted site. Source: Next.js,
  [documentation home](https://nextjs.org/docs).
- **S3.** (site) Each search result shows its page and section path. Source: Docusaurus showcase,
  [search](https://docusaurus.io/docs/search) and its DocSearch
  [result breadcrumbs](https://docsearch.algolia.com/docs/record-extractor).

## Where to go next

- [The shared documentation standard](../docs/DOCUMENTATION-STANDARD.md) sets the rules this page adds to.
- [The design system](../docs/DESIGN-SYSTEM.md) owns the tokens and component patterns the site's pages use.
- [The software factory](../workflow/AI-WORKFLOW.md), the guide's front page, leads to the guide pages this bar
  judges.
