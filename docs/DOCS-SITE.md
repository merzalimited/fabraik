---
description: This page explains which files build the documentation site and how a build and a deployment work. It also covers what hosting costs, why Docusaurus renders the site and what its tests prove, for anyone who maintains or reviews it.
---

# The documentation site

The documentation site renders the repository's own documents as one website, each page from its real file.
This page explains which file owns each part of the site, what hosting costs, why Docusaurus renders it and what its
tests prove. It matters when you change a site file, weigh the hosting cost or judge what a passing site test shows.
To build, publish or recover the site, follow [Build and publish the docs site](HTML-RENDERING.md).
[Manage the publishing credential](DOCS-CREDENTIAL.md) covers the credential.

The shared site also builds standalone product documentation without the Fabraik workflow.
[Set up a standalone site](INSTALL-DOCS-SITE.md#set-up-a-standalone-site) gives the steps.

## Source ownership

| Home | Responsibility |
|---|---|
| [docs-site/docusaurus.config.mjs](../docs-site/docusaurus.config.mjs) | The rendered set (the profile's documents and the exclude list), routes, the site's title and address and the brand folder served at the root, the logo and icons, all from the profile, the Mermaid theme, the search item, the plugin that generates the build facts, the sidebar generator that names each skill by its folder, the front matter label that names each vendored skill's `SKILL.md` by its folder in Previous and Next, the agents-note places read from the profile's sidebar and groups, the light and dark code colour themes, adjusted for contrast, the remark plugin that puts a swatch before each inline-code hex colour, the workflow-only remark plugin that sends a link to a repository file the site does not render to its GitHub copy, and the strict link, anchor and Markdown-link settings that fail the build. |
| [docs-site/sidebars.mjs](../docs-site/sidebars.mjs) and [sidebar-places.mjs](../docs-site/sidebar-places.mjs) | The one sidebar, read from the profile's `sidebar` key: its groups and their order, which pagination follows. Its helpers list a `releaseNotes` item's folder newest first, which is `docs/releases` here, and find each top-level page of an `unplaced` item's folder that no item places. Both leave out a file the profile's `documents` does not select. |
| [docs-site/rule-source.mjs](../docs-site/rule-source.mjs) and [the source notes component](../docs-site/src/theme/DocItem/Content/index.js) | The one mapping from a rendered page to its source notes, and the notes themselves: on the pages of the groups the profile's `agentsNoteGroups` names, which are none here, the banner that opens the page names the paths agents read it from and the original to edit; every other page, and every vendored skill page, ends with a link to its source file, which is its `src/` original where the canonical repository's commit holds the shared file only there. The component only passes in the page, the build's source address and the fields the file's source notes plugin gives it from the rendered pages. |
| [docs-site/docusaurus.config.js](../docs-site/docusaurus.config.js) | Loads the shared configuration for Fabraik's site. It preserves the guide and reference addresses, adds the Reference menu and loads the reference-table data and stylesheet. |
| [docs-site/src/css/custom.css](../docs-site/src/css/custom.css) | Maps the design-system tokens onto the generator theme and Pagefind, loads the self-hosted text font, and styles the type scale, the navbar rule, the sidebar active item, the site-wide focus outline, the prose width, the landing page, the banner, the release notice, the source line, the search control, the search marker's landing offset, the build footer and the colour swatch. |
| `.agents/docs-site.json` and [docs-site/site-profile.mjs](../docs-site/site-profile.mjs) | The values that belong to the repository, and the one reader that checks them and refuses a bad value by field. [The site profile](#the-site-profile) lists each key. |
| [docs-site/build.mjs](../docs-site/build.mjs), [releases.mjs](../docs-site/releases.mjs) and [build-facts.mjs](../docs-site/build-facts.mjs) | `docs:build`: reads the profile, then the release facts, or a local build's commit alone, their checks and display text, the published-release read the catalog step uses, and the release addresses, which extend the profile's site address. It runs the generator, the page checks and the search index in that order. |
| [docs-site/page-checks.mjs](../docs-site/page-checks.mjs) | The check of each built page other than the 404 page: one sidebar link marked current, at the page's own address; the desktop "On this page" links match its h2 and h3 headings in order; and every code block sits inside the theme code-block container. `docs-site/build.mjs` runs it after the generator and before the search index, and `docs-site/search.mjs` counts pages through its `builtPages`. |
| [docs-site/preview.mjs](../docs-site/preview.mjs) | The last step of `docs:preview`, after the build: serves the built `docs-site/build/` through serve-handler, with the options `docusaurus serve` uses for this site, on a free local port assigned at start, and prints the address. |
| [docs-site/build-releases.mjs](../docs-site/build-releases.mjs) and [release-catalog.mjs](../docs-site/release-catalog.mjs) | The workflow's two release steps: build each release site the host lacks, and print the published tags as a job output. |
| [docs-site/search.mjs](../docs-site/search.mjs) and [the search bar component](../docs-site/src/theme/SearchBar/index.js) | The Pagefind index built after the generator over the content [the source notes component](../docs-site/src/theme/DocItem/Content/index.js) marks, which leaves out the release notice and the source line, and which the build refuses unless it holds every page `builtPages` in `docs-site/page-checks.mjs` lists, which is every page but the 404 page, each opening with its titled section, and the search item in the navigation. |
| [docs-site/fabraik-reference-pages.mjs](../docs-site/fabraik-reference-pages.mjs), [the reference documents](../docs-site/fabraik-reference/what-ships.mdx) and [the table component](../docs-site/src/components/FabraikReferenceTable.js) | The three reference tables, read on every build from the files that define them, and the three documents under `docs-site/fabraik-reference/` that show them in the documentation layout. |
| [The release notice](../docs-site/src/components/ReleaseNotice.js) | The notice that opens every document page of a main build, the reference pages included, and links the Releases menu; the source notes component renders it. |
| [The footer wrapper](../docs-site/src/theme/Footer/index.js) | The build identity line, and the Releases menu with its empty state and the id the release notice links, on every generator page. |
| [The Mermaid wrapper](../docs-site/src/theme/Mermaid/index.js) | Mounts each diagram afresh when the colour mode changes, so every diagram renders on a first load in either mode. |
| [The MDX components wrapper](../docs-site/src/theme/MDXComponents.js) | Makes every markdown table keyboard-focusable, so one that scrolls inside its column can be scrolled from the keyboard. |
| [docs-site/package.json](../docs-site/package.json) and its lockfile | Pinned generator dependencies, the self-hosted text font package, overrides, the `build` and `serve` scripts and the browser targets the client build needs. |
| [docs/brand/](BRAND.md) | The folder this repository's profile names as `brand.folder`: the logo and icon files the site serves at its root, and the rules for using them. |
| [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md) and [DESIGN-SYSTEM-SITE.md](DESIGN-SYSTEM-SITE.md) | The tokens, their mapping onto the generator theme and Pagefind, and the navbar, logo, icon, banner, release notice, source line, search, footer, reference table, sidebar, prose-width, type scale, focus outline, code-theme, diagram and landing page patterns. |

[The design system](DESIGN-SYSTEM-SITE.md#component-patterns) owns the appearance and component patterns.

## How a build works

A standalone build runs from its versioned `fabraik-docs-<TAG>/` package and reads the product root profile.
It uses local Git facts, writes to that package’s `build/` folder and needs no account.

A workflow build runs `node docs-site/build.mjs`. It reads `.agents/docs-site.json` first and stops on a value it refuses. With
`FABRAIK_DOCS_PUBLISHED` set, as the publishing workflow sets it, it works out the release facts from those tags and the
clone's own. Without it the build is local: it reads only the commit, needs no account and reads no release. It then runs
the generator project in `docs-site/` with the facts in `FABRAIK_DOCS_FACTS`. That project renders the repository documents into `docs-site/build/`. Then it checks each built page other than the 404 page. A
page fails when it has no sidebar link marked current or has two, or its one marked link points to another address. It also fails when its "On this page" links differ from its h2 and h3 headings. It fails too when it holds a code block outside the theme's code-block container. One error names every failing page. Last, it builds the Pagefind search
index of `docs-site/build/`. A Pagefind error fails the build. So does an index page count that differs from the count of HTML
pages other than the 404 page. So does a page whose first search section is not its opening marker.
[Build and read](HTML-RENDERING.md#build-and-read) gives the commands and what to do when a build stops.

The build sends the browser only the workflow metadata that the agents notes on the pages it renders use: the shared file paths those pages are read from, the runtimes a noted skill or seat page names, the names of the vendored skills among the noted pages, and the canonical repository name only where a note says to change an installed shared file there. A build whose rendered notes use none of them, such as one whose profile leaves `agentsNoteGroups` empty, sends none of the shared file paths, vendored skill names, runtimes or canonical repository name. Page titles, navigation and each page's source line still name the pages it renders, including a vendored skill page's Previous and Next labels.

Git ignores `docs-site/build/` and `docs-site/.docusaurus/`, which hold disposable output: generated routes and copied assets. Tracked
homes are the repository documents themselves, not generated HTML. Existing output does not prove that a failed build
produced a current page. [Testing strategy](TESTING-STRATEGY.md#1-the-decision-path) treats the command's status as
authoritative. The generator fails the build on any link, anchor or Markdown link between rendered documents that does
not resolve.

The site serves every file in the brand folder the profile names, `docs/brand/` here, at its root. It does so because the config sets `staticDirectories` to that folder, and the profile reader refuses a Markdown file in that folder. The logo and icons therefore load
from addresses such as `/favicon.svg`.
[The design system](DESIGN-SYSTEM-SITE.md#component-patterns) names the five files the pages use.

The 13 old topic addresses, such as `/life-of-one-change/`, do not resolve. Neither do the old Markdown copies under
`/source/` or the old stylesheet, script and brand files under `/assets/`. No redirect leads from them. The address
`/` opens the README.

Search covers every page of a built site that the sitemap lists: the rendered documents and the reference pages alike.
Pagefind indexes each page's content, not its top bar, sidebar or footer, and leaves out the 404 page. Every result
names the section it matched in, and a match in a page's opening text names the page title. Every page header holds a
search control. Ctrl+K or Cmd+K, the control's default shortcut, opens it. A release site holds its own index of its own
pages.

Fabraik's three reference pages sit under `/reference` in the documentation layout. The Reference menu and the
sidebar's Reference group link each. Their text lives in `docs-site/fabraik-reference/`, and the build generates their tables
from the repository's files. `/reference/what-ships` comes from `.agents/factory-manifest.json`, and
`/reference/seat-models` from the seat files that manifest lists. `/reference/settings-keys` comes from the key list in
`scripts/lib/runtimes.mjs`. If the manifest or a seat file is damaged, the build stops and names the file. In the
repository that authors the shared files, every listed file links to its source. These reference pages belong to
Fabraik’s own site; adopters receive the shared site tooling for their own pages.

Every document and reference page of a main build opens with a release notice. It says the site describes `main` and how
`main` relates to the newest published release. It then links the Releases menu, or says that no release has its own
site. A release site and a standalone site show no notice. A local workflow build's notice says it reads no published release and links no release
site or hosted page. Every page ends with a build identity line and, except in a local build, the Releases menu. The
identity line names the build, `main`, a release or a local build, and links the commit's first 12 characters to that
commit's page. The menu
opens a list. Its first entry links the main site, and each other entry links a release that has a site. When no release
has a site, the menu says so. The menu marks the current site's entry. Search leaves the notice out of its index. [The
design system](DESIGN-SYSTEM-SITE.md#component-patterns) holds each exact sentence. File links on rendered documents and
reference pages point at the release tag in a release site. In any other build they point at the build's commit.

## What the site publishes

The profile's `documents` list names each page the site renders, file by file, and the release notes from `v0.20.0`
onward that name a stable release. A new file under `docs/` stays unpublished until someone adds it to the list, and a
prerelease note is never published. The sidebar places each page by hand and holds no group for unplaced pages. A link
from a rendered page to another repository file, such as a script, a skill or a record, opens that file on GitHub at the
build's release tag or commit. A link to a file that does not exist there fails the build.

## The site profile

`.agents/docs-site.json` holds the values that belong to one repository, so no file under `docs-site/` names any of them.
A standalone site uses `docs-site.json` at the Git worktree root, with the same fields except `agentsNoteGroups` and `releasesWithoutSite`.
Both profiles are JSON objects with exactly the keys for their mode, all required except `releasesWithoutSite`, which only `.agents/docs-site.json` may hold. The build refuses an absent file, text that is
not JSON, a key not listed and a missing key. A refusal names the profile and the field to fix.

| Key | What it holds | What the build refuses |
|---|---|---|
| `title` | The site's name: the page title and the navbar logo link's accessible name. | An empty or non-text value. |
| `url` | The site's address, which each release site's address extends. | Anything but an `https:` origin: a path, query or credentials, or another scheme. |
| `repository` | The GitHub `owner/name` that source links, commit links and the release list name. | A value that is not `owner/name`, or whose name is `.` or `..`. |
| `brand.folder` | The folder of brand files, served at the site's root. | A path that is not a relative folder of plain segments (no empty, `.` or `..` segment, no backslash, no leading slash), or a folder that is absent or whose real path leaves the repository. It also refuses a folder holding a Markdown file, which the site would publish as a plain file. A standalone build refuses special files under the brand folder. It accepts a symbolic link only if it resolves to a regular file inside the resolved brand folder. |
| `brand.logo` | The logo's `light` and `dark` file names in that folder. | A name that has a slash, `#` or `?` or is `.` or `..`, or a file that is not a regular file inside the folder. |
| `brand.icons` | The icon links of every page head, in the listed order: each has `rel` (`icon` or `apple-touch-icon`) and `file`, and may have `type` and `sizes`. | Another `rel`, a `type` that is not an `image/` media type, `sizes` that are not like `32x32`, a file name that has a slash, `#` or `?` or is `.` or `..`, or a file that is not a regular file inside the folder. |
| `documents` | The globs of the documents the site renders. | An empty list, a repeated glob, or a glob with a leading slash, a backslash or a `..` segment. A standalone build also refuses a match that fails to resolve to a regular file inside the worktree. |
| `sidebar` | The one sidebar, in the generator's item form, with two more item types: `releaseNotes` lists a folder's top-level pages newest release first, and `unplaced` is a collapsed group, with its `label`, of that folder's top-level pages that `documents` selects and no other item places, left out when none remain. Both take a `dirName`. | An entry that is neither a document id nor an item with a type, an `unplaced` item without a label, or a `dirName` that is not an existing folder of plain segments inside the repository. A `releaseNotes` file not named after a release tag fails the build when it reads the folder. |
| `agentsNoteGroups` | The labels of the top-level sidebar groups whose pages open with the agents note. | A repeated label, or one that is not the label of a top-level group of the sidebar. |
| `releasesWithoutSite` | Optional. The published releases that get no release site, each with its `tag` and the `reason` its own tree cannot build one. The build leaves each out of the Releases menu and out of the release sites the deploy job checks; its release notes stay listed. | A value that is not a list, an entry with a key other than `tag` and `reason` or without one of them, a `tag` that is not a release tag, an empty or blank `reason`, or a tag named twice. |

## How another repository gets the site

A product can extract a versioned standalone builder from a compatible verified release without workflow files.
It selects when to adopt a later release. [Set up a standalone site](INSTALL-DOCS-SITE.md#set-up-a-standalone-site)
shows the commands. Standalone pages retain source links and the build identity linked to the local commit.

The manifest lists the shared files in `docs-site/`; Fabraik’s wrapper and reference pages are local to this repository.
A repository chooses whether it receives the shared files with the settings file's `docsSite` key. `off` installs none.
`local` installs the shared site files, and `online` adds the workflow that keeps the finished site as a build output.
[The shared-files skill](../.agents/skills/shared-files/SKILL.md) owns the setting, and
[its docs site reference](../.agents/skills/shared-files/references/docs-site.md) owns what a repository sets up before
it turns the site `online`. A repository with the site `local` runs one command, `npm --prefix docs-site run docs:open`, which [docs-site/open.mjs](../docs-site/open.mjs) answers. It installs the locked packages, builds the site and serves it through [docs-site/serve.mjs](../docs-site/serve.mjs). Its build needs no account and reads no published release. [Open or publish your docs site](INSTALL-DOCS-SITE.md) walks an owner through both.

Two tests keep the delivery honest. The contract test requires the folder, and the workflow where the site is not
`online`, to be absent wherever the setting leaves them out. The name scan in [repo-invariants.test.mjs](../scripts/lib/repo-invariants.test.mjs) admits Cloudflare in no shared file, and an integrity digest only in the site lockfile, since a digest can spell any forbidden name by chance.

## How deployment works

Each job in the publisher requires a push to `main` in the public `merzalimited/fabraik` repository. These job checks keep a fork, another branch, a pull request or a private repository from publishing even if the workflow trigger changes.
[Publisher workflow](../.github/workflows/fabraik-docs-deploy.yml)

The shared workflow runs separately for Fabraik and adopters with the site set to `online`. On a push to `main` it
builds the pushed commit without a publishing credential or deployment environment and uploads the `docs-site`
artifact. [Shared build workflow](../.github/workflows/docs-site-build.yml)

The publisher serializes production jobs without canceling an active run. The inventory job lists the
release sites the host already serves, and the catalog job reads the published releases. When the workflow stays active and the catalog succeeds,
the build job builds and checks the main site even if inventory fails or is skipped. It checks out current `main` with every release tag and records the commit it built. It composes the installed layout from `src/` with `node scripts/gates/candidate.mjs here`, then installs the site's
lockfile dependencies with Node 26.13.1 using `npm ci --ignore-scripts --prefix docs-site` and builds `docs-site/build/`
with `npm --prefix docs-site run docs:build`. Only after the inventory job succeeds does it build each missing release
site into `_releases/`. It then hands both to the deploy job as an artifact kept for one day. The deploy job runs only when
all three jobs before it succeed. The deploy job installs Node and Wrangler 4.149.0
and extracts that artifact into `artifact/`. That keeps everything the build job wrote out of the folder where Wrangler
runs. It uploads each release site as a preview deployment named for its tag, then uploads `artifact/docs-site/build/`
to the Pages project on production branch `main`. It verifies each upload against its recorded commit, and each
release site against its alias under the subdomain the project reports.

The workflow names no environment, account or project of its own. The inventory and deploy jobs run in the
environment the repository variable `DOCS_SITE_ENVIRONMENT` names, with a run token that reads Actions data only.
Each job's first step confirms that this environment admits deployments only from the sole Branch `main` rule. Otherwise that step fails the job, so its token step never runs. The token steps read the account and the Pages project from the
repository variables `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_PAGES_PROJECT`. They refuse a missing or malformed value before any request. [Manage the publishing credential](DOCS-CREDENTIAL.md) sets Fabraik's values. [Open or publish your docs site](INSTALL-DOCS-SITE.md#publish-it-online) gives the shared build setup steps. Rerunning an eligible older publishing workflow checks out and publishes the
current `main`.
[Cloudflare's Direct Upload procedure](https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/)
grounds the native integration.

Suppressing installation lifecycle scripts does not suppress explicitly invoked runtime programs.
The build job runs current-main documents and each release's own tree through the generator and its large third-party
package tree. It holds no
environment and no secret, so code that runs during the build cannot reach the token. It can still change what the
site serves, since the deploy job publishes whatever the build job uploads. Such code can also take over the build
job's later action steps and write entries to the repository's Actions cache on `main`. Later jobs that restore the npm
cache would read those entries. The [test workflow's cache policy](TESTING-STRATEGY.md#6-which-suites-run-where)
prevents those entries from reaching self-hosted test jobs. The deploy job runs no repository code,
but Wrangler and its unpinned transitive dependencies run beside the token there. The inventory job runs no checkout
and no action. Release trees' own code runs in the build job, so the deploy job checks every line of the release lists
before any upload. It refuses a built release whose address the inventory already lists, whatever the commit or
spelling of the tag. It also refuses two built releases sharing an address, and an alias that is not the tag's. It
refuses a `_worker.js` in any folder it would upload, since Wrangler runs that file beside the token.

The repository documents become site input as they reach `main`, including documents under `docs/` that arrive by the
direct route without review. They render as CommonMark, with no MDX. The build keeps only each document's `title` and
`description` front matter. So no document can switch its page to MDX or name a file for the build to load. The build
refuses front matter written in any parser language but YAML, since the parser would run `javascript` front matter as
code. It also refuses any local image or link target holding `!`, written plainly or percent-encoded. The generator
would decode such a target and hand it to webpack as loader syntax. The build refuses any local target with malformed
percent-encoding too. A target counts as local when the generator judges it local. The refusal therefore also covers
targets written with a scheme or starting with `//` that the generator still treats as local. Raw HTML in them reaches
readers' browsers. In a workflow build, a relative Markdown link to a committed file the site does not render opens that file on
GitHub at the build's commit or release tag. A local image target, and every local link in a standalone product build, is
still copied onto the site.

The publisher builds each release site once, from the release's own tree, on the first eligible push after you
publish the release. The inventory job lists the successful preview deployments the host already serves. The build job
builds only the releases that have no deployment at their tag and commit. The deploy job uploads each release site
before production, so production never links to a release site that is not live.

A tag gets an address when all of these hold. The catalog lists it as published, not a draft and immutable. `main`
contains it, and its tree carries `docs-site/build.mjs` with the profile, or, in Fabraik's own repository, the profile with only `src/docs-site/build.mjs`, which the build composes with `npm run compose` first, or the older `site/build.mjs`. The profile's `releasesWithoutSite` does not name it.
The releases made before the site existed lack both files, so they have no address.

`v0.21.0` has no release site: its own tree cannot build one, because `.agents/skills/create-verification-skill/SKILL.md` there links `LICENSE`, a file the site does not render, and the site build refuses broken links. Its release notes stay in the main site's release history. The release site of `v0.22.0`, built from its own tree, still lists `v0.21.0` in its Releases menu, and that link does not resolve. Any other release whose site fails to build fails the run; a release that cannot build is recorded in `releasesWithoutSite` with its reason, never by relaxing the link checks.

The catalog job reads the published
releases with the run token, which only its catalog step receives. It composes the installed layout, runs only `main`'s own modules and hands the list
to the build job as an output.

After upload, the workflow reads the native [Pages project endpoint](https://developers.cloudflare.com/api/resources/pages/subresources/projects/methods/get/).
Success requires the provider's success flag to be true and the canonical deployment to be production. Its deploy
stage must also be successful and its recorded commit equal to the built source commit. It does not accept an upload
command's zero exit status as sufficient proof. An unavailable, malformed, pending, failed or mismatched provider
result exits nonzero with an unverified-status diagnostic.

### What the credential can reach

The GitHub Actions token has only `contents: read` by default, and checkout retains no credentials. The inventory and
deploy jobs run in the environment the repository variable `DOCS_SITE_ENVIRONMENT` names, `fabraik-docs-production`,
and their run token has only `actions: read`. Each of those jobs first confirms, with that run token, that the environment admits deployments only from the sole Branch `main` rule. Otherwise the job fails before any later step.
`CLOUDFLARE_API_TOKEN` reaches only the inventory job's listing step and the deploy job's upload step. Each reads the
account and the Pages project from the repository variables `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_PAGES_PROJECT`
and refuses a missing or malformed value before any request. The token is an environment secret scoped to Account /
Cloudflare Pages / Edit in the account the repository variable `CLOUDFLARE_ACCOUNT_ID` names. The inventory step uses it only to list
deployments. Beyond those environment checks, the run token is handed as `GH_TOKEN` only to the catalog step, which
reads the release list. Each job's actions also receive its own run token. In the catalog and build jobs it reads contents only. In the deploy job, whose actions are setup-node and download-artifact, it reads Actions data only. The Cloudflare token grants Pages editing for that account. The account identifier is ordinary configuration, not a
secret. The credential exception under [AGENTS.md's Surfaces](../AGENTS.md#surfaces) approves this token and fixes
where it lives.

## Hosting cost and evidence

Each successful publisher run incurs one production deployment, even when only a documentation record
changes. The deployment
holds one Actions install of both dependency trees and build, one pinned Wrangler install, one native upload and one
status lookup. GitHub-hosted minutes
are the build duration times the number of pushes, an advisory figure from each run's recorded duration. Cloudflare's
[official limits page](https://developers.cloudflare.com/pages/platform/limits/) does not say whether Direct Upload
deployments count toward the Free plan's 500 builds per month. So whether a month's pushes to `main` stay inside that
limit is unknown.
Each release site is one more Direct Upload deployment, as
[release addresses](HTML-RENDERING.md#release-addresses) explains. Each eligible push adds two short jobs, the inventory and
the catalog, each limited to five minutes. Each release adds one build, one upload and one status lookup, once. A
minute total from those limits is an estimate, not a measurement. Token custody and rotation, provider settings and
pinned Wrangler upkeep remain operating work.
On an eligible push, the shared workflow adds a second hosted build with one catalog job and one site build.
Standard GitHub-hosted runners are free for public repositories.
Consult the operator's private hosting records for the observed plan selection. That observation does not establish
future pricing or billing.

The local hosting tests inspect parsed workflow boundaries and execute the actual upload block with synthetic command
and provider fixtures. The tests do not prove that the served site reads correctly. Ask the site operator for the private hosting
records for activation and served-site observations and gaps.
Mechanical document lint and fresh semantic review supply evidence for this page and the [hosting](HTML-RENDERING.md)
and [credential](DOCS-CREDENTIAL.md) manuals, under [the testing strategy](TESTING-STRATEGY.md#construction-modes).

## Renderer choice

The renderer comparison is a scoped recorded choice. Docusaurus 3.10.2 renders the repository documents in place. A
pilot on the real files checks five things, and the generator meets all five:

- Every hidden-folder rule document gets a page.
- Relative links between folders resolve with and without anchors.
- A broken link or anchor fails the build.
- Mermaid blocks draw as diagrams.
- A Windows build produces the same page count as Linux.

The choice sets no version requirement for the other frameworks the comparison assessed, and it includes no
dependency security assessment.

| Approach assessed | Recorded fit and cost |
|---|---|
| Docusaurus 3.10.2 | Chosen for the repository documents: one docs instance rooted at the repository resolves links between folders natively, its strict settings fail the build on a broken link or anchor, and its Mermaid theme and component wrap cover the diagrams and the banner without a custom plugin. Its package tree is large, and the client build needs the `browserslist` field in `docs-site/package.json`. |
| VitePress | The fallback the pilot defined for a Docusaurus failure; not run, because Docusaurus meets every check. |
| Astro | Native Markdown, layout, build and preview capabilities, plus a component and build layer the bounded pilot did not need. The installation floor the comparison observed is no requirement for this repository. |
| Hand-authored HTML | No renderer tooling, but no regeneration from separate editable Markdown. |
| Extending syntax parsers | Would turn lint/scope parsers into custom rendering machinery instead of using a native generator. |

Docusaurus's
[configuration](https://docusaurus.io/docs/api/docusaurus-config),
[Mermaid diagrams](https://docusaurus.io/docs/markdown-features/diagrams)
and [swizzling](https://docusaurus.io/docs/swizzling) ground the site project.

The comparison cites transitive denial-of-service advisory records for
[braces](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm) and
[sprintf-js](https://github.com/advisories/GHSA-hp3w-g68c-fv3c). No current dependency assessment exists, so this page
claims neither that they are resolved nor that the site is safe from them. Only a separately scoped dependency
assessment can settle that question. The [Astro Markdown](https://docs.astro.build/en/guides/markdown-content/),
[command](https://docs.astro.build/en/reference/cli-reference/) and
[installation](https://docs.astro.build/en/install-and-setup/) sources are comparison references, not requirements for
this repository. Trusted local generation establishes no safety promise for hosted untrusted input.

## Test economics

The `docs-site/` project remains outside the
[lane engine](../scripts/lane.mjs)'s document locations. It follows the code-review route;
the approved hosting workflow runs only after publication to `main`. [Coding standards](CODING-STANDARDS.md) owns test
economics.

[docs-site.test.mjs](../scripts/lib/docs-site.test.mjs) holds the site project's cases, all in process except the two preview cases and the two docs open cases. The config case imports the site config and asserts the strict link, anchor and Markdown-link settings
and the include and exclude lists. The include list is the profile's documents, and the case requires it to be exactly the public document patterns,
with no `.claude/skills` pattern. The exclude list holds only the generator's underscore files. The case also asserts
the Mermaid theme, the brand static directory and the front matter function, which leaves a file without front matter untitled. It
requires each icon and logo path to name a file in the brand folder the profile names, `docs/brand/`. It also requires the Reference menu, the search item,
and the Pagefind script and stylesheet. The swatch case runs the configured remark plugin over a parsed fixture and
asserts each hex colour in inline code is wrapped with a swatch before it, and that the stylesheet keeps the pair on one
line. Four cases cover front matter and link targets. The first gives the front matter
function hostile keys and requires only a string title and description to survive. The second gives it front matter in
`javascript`, `js`, `toml` and other non-YAML languages, with case, spacing, CRLF and a byte order mark varied. It
requires the function to refuse each one, naming the file, before it calls the default parser. Plain, `yaml` and `yml`
front matter still reach that parser. The third requires each vendored skill's `SKILL.md`, and no other page, to take
its folder name as its Previous and Next label. The document's own label never wins. The fourth gives the remark plugin
image, link and definition targets holding `!`, plain or percent-encoded, and a malformed percent-encoding. It requires
the plugin to refuse each one and name the file. A lockfile case requires the overrides and every resolved copy of
tinypool and serialize-javascript to stay at their patched versions. The rule-source cases call the path mapping and
require a damaged manifest to fail. They also walk the real tree and require that every edit path the banner names
exists. Another walks every rendered page. It requires no banner on any page and the source line on each. A third places
an agents note by hand, then builds a rule page, an ordinary page and a vendored skill page with a stand-in for React.
It requires the banner and the source line exactly where those notes say, the source line linking the page's file. Only the build covers the theme component itself. The profile case writes temporary repository roots. It requires the reader to refuse, naming the field, an absent file, text that is not JSON and an unknown or missing key. It also requires a refusal for each hostile value of the keys [The site profile](#the-site-profile) lists. A brand folder that climbs out with `..` or links outside the root counts as one. Three page-check cases write built pages in the generator's own markup
into a temporary folder. The first requires such pages to pass and the 404 page to be left out. The second requires each broken marker to fail its page by address. The broken markers are no current link, a current link at another address and two current links. They also include a missing or misordered "On this page" entry, a list on a page without headings and a bare `pre` in the content. The
third requires one error to name every failing page and no passing one. Further cases cover the release facts, the release builds and the search index's page count against every page but the 404 page. They also cover the reference tables and their sections, and each reference page's place as a document in the sidebar at its menu address. Others cover links from included pages to
GitHub copies of documents the site shows. Two link plugin cases require a link to a repository file or folder the site
does not render to open its GitHub copy at the build's commit or release tag, and a link outside the repository, an
encoded escape, an absolute or schemed link, a missing file and a rendered page to stay as written. Three cases keep
the publication boundary: the rendered set is exactly the public documents and the stable release notes, the profile
has no `unplaced` item and no pattern that matches a new `docs/` file or a prerelease note, and the profile reader refuses a Markdown file in the brand folder. One case requires a workflow site to render the pull request template and every skill as written,
with the generator's own exclude list, no Markdown preprocessor and no template title. Two preview cases run the real `docs-site/preview.mjs` as its own process, each in
a fresh tree. The first starts two previews together and checks that each prints its own address on its own port. A
stand-in serve-handler echoes each request back with the serving options, including its own tree's `docs-site/build/`. The second
case passes an argument and checks for exit status 2, empty stdout and a usage message on stderr.

Six cases cover the sidebar and the code colours:

- `the sidebar places every rendered document exactly once` fails when a rendered document has no sidebar place or
  has two.
- `release notes list newest version first and an unplaced document is found` calls the two helpers in
  `docs-site/sidebar-places.mjs` directly. It also requires a misnamed release file to fail.
- `the sidebar expands release notes and unplaced pages from any folder` calls `expandSidebar` on fake folders. It
  requires each `releaseNotes` and `unplaced` item to expand from the folder it names, and a misnamed release file to
  fail.
- `the sidebar lists the published release notes newest first` compares the Release notes group with the stable notes
  from `v0.20.0` in `docs/releases`.
- `the sidebar names each skill by its folder and leaves other folders as generated` runs the sidebar generator on
  fake folders. It also requires a skill folder without `SKILL.md`, or one already linked to a page, to fail.
- `code colours reach 4.5:1 on their own background in both modes` checks the plain colour and every token colour
  against its theme's background. It also requires the light theme to have the lighter background.

Fakes in the test answer for version control, npm, Pagefind and serve-handler. The test lanes install no generator and
run no site build. Every case but the two preview cases and the two docs open cases costs milliseconds. Those four cases start Node processes.
[docs-site-sample.test.mjs](../scripts/lib/docs-site-sample.test.mjs) is the one test that builds a site. It writes a sample repository with its own documents and `.agents/docs-site.json`. It copies the manifest-listed site files into it. It then links this checkout's `docs-site/node_modules` and runs `npm run docs:build` there. It requires the pages the sample's documents give and no others, and the sample's sidebar groups, links and anchors. It also requires one page's "On this page" list, headings and code block, the search records, and the source notes. No Fabraik name may appear anywhere in the output or the search records. Two more builds use the install guide's starting profile with its handbook glob narrowed to `handbook/*.md`. In the first, its Start group carries the agents note, and the output may hold no shared file path, vendored skill name or canonical repository name, nor the generator's client configuration and global data any workflow field with a value. The second notes only `AGENTS.md` and requires its installed-region note with no canonical repository name in the output. One
run takes about 28 to 29 seconds. The test skips itself, with its reason, where `docs-site/node_modules` is not installed,
which is every test lane. It sets `DOCUSAURUS_NO_PERSISTENT_CACHE`, so it never writes this checkout's build cache.
The hosting test [docs-hosting.test.mjs](../scripts/lib/docs-hosting.test.mjs) parses the workflow and asserts a
branch-only push trigger on `main`, the site install, the build and the upload. The real strict build runs
once per job as convergence evidence and on every deployment, never in the test lanes.

These tests establish native wiring and refusal, not actual CSS rendering, prose accuracy or reader comprehension.
Source-based fresh review and live navigation/diagram/table/theme interaction supply the job's further evidence.
Documentation lint does not validate generated routes, meaningful fragment destinations or external link health. The
strict site build refuses a broken link or anchor between repository documents. The coordinator inspects those links
as a one-job review, without adding a crawler or persistent service.

## Where to go next

- [Build and publish the docs site](HTML-RENDERING.md) gives the steps to build, publish and recover the site.
- [Manage the publishing credential](DOCS-CREDENTIAL.md) gives the steps to configure, replace or revoke the publishing
  token.
- [The design system](DESIGN-SYSTEM.md) holds the tokens and component patterns the site uses.
