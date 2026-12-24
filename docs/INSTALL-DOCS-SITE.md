---
description: Open your docs site on your computer, or build it on pushes to main and publish it on a host you choose, with Cloudflare Pages as a worked example.
---

# Open or publish your docs site

Open your repository's docs site on your computer, or build it on pushes to `main` and publish it on a host you
choose. The site builds and publishes only your own product documentation: Fabraik’s guides and reference pages
appear only on Fabraik’s own site, and a build refuses to publish the skills, charters and other files the Fabraik
workflow installs in your repository. For a standalone product site, follow [Set up a standalone site](#set-up-a-standalone-site).
To build on pushes without committing a builder, follow
[Build on push with the central workflow](#build-on-push-with-the-central-workflow). With the Fabraik workflow, your
settings file's `docsSite` key chooses the mode. `local` installs the site.
`online` also installs its build workflow, which keeps the finished site as a build output.
[Settings chosen at install](INSTALL-UPDATE.md#settings-chosen-at-install) says how to change it.

## Set up a standalone site

Use this route to build product documentation without installing the Fabraik workflow. You need Git, Node.js 26.15.1
and the GitHub command-line tool `gh`, signed in with access to the Fabraik release. A private release requires
repository Contents read permission. Start in your product Git worktree root.

1. **Write your profile and pages.** Create `docs-site.json` at the worktree root.

   ```json title="docs-site.json"
   {
     "title": "Widget handbook",
     "url": "https://widgets-docs.example.org",
     "repository": "octocat/widgets",
     "brand": {
       "folder": "handbook/brand",
       "logo": { "light": "mark 1.svg", "dark": "mark 1.svg" },
       "icons": [{ "rel": "icon", "file": "mark 1.svg", "type": "image/svg+xml" }]
     },
     "documents": ["README.md", "handbook/**/*.md"],
     "sidebar": [
       { "type": "category", "label": "Start", "collapsed": false, "items": [{ "type": "doc", "id": "README", "label": "Widgets" }, "handbook/guide"] },
       { "type": "unplaced", "dirName": "handbook", "label": "More pages" }
     ]
   }
   ```

   Replace the values with your own. Create `README.md`, `handbook/guide.md` and `handbook/brand/mark 1.svg`,
   or change the profile to name your own files. Keep the branding folder and selected Markdown inside your worktree.
   Include every Markdown page your selected pages link to.
   [The site profile](DOCS-SITE.md#the-site-profile) explains the fields and which branding links the build accepts.
2. **Extract a version.** Follow [Obtain the fixed distribution](INSTALL-WORKFLOW.md#2-obtain-the-fixed-distribution)
   for your selected release tag. Set the variables to that fixed checkout's path, the tag and your product worktree
   root. Keep the distribution unchanged.

   ```sh title="Terminal"
   distribution="/path/to/fabraik"
   tag="v0.0.0"
   product_root="/path/to/product"
   cd "$product_root"
   node "$distribution/scripts/fabraik.mjs" docs "$tag" --target "$product_root"
   ```

   The command verifies the release and extracts its builder into `fabraik-docs-<TAG>/`. It needs `gh` access for
   extraction. Each compatible release carries the builder in its release asset.

   The extractor supports standalone package versions 1, 2 and 3. An older extractor refuses a package version it does
   not support before writing; use a distribution whose extractor supports that version. Version 1 contains 23 fixed
   builder files, with `package.json` written last.

   Version 2 adds four pinned files: `LICENSE`, `COPYRIGHT`, `prism-react-renderer-2.4.1.LICENSE` and
   `.gitattributes`. Its scoped `-text` rule preserves the upstream notice's carriage return and line feed (CRLF)
   bytes under stock root Git attributes.

   Version 3 is the builder the [central workflow](#build-on-push-with-the-central-workflow) and
   [`fabraik docs preview`](#preview-with-fabraik-docs-preview) use, and it builds a product that commits no builder.
3. **Commit and build.** In the product root, append `/fabraik-docs-*/** -text` to `.gitattributes` after broader text
   rules. If the file is absent, create it with that line. This rule keeps the extracted bytes identical across Git
   checkouts by disabling line-ending conversion for the versioned builder files.

   Commit the Git attributes, profile, pages, branding and extracted builder to pin them in Git. Use the same `tag`
   variable throughout.

   ```sh title="Terminal"
   git add .gitattributes docs-site.json README.md handbook "fabraik-docs-$tag"
   git commit -m "Add product documentation site"
   npm ci --ignore-scripts --prefix "fabraik-docs-$tag"
   npm --prefix "fabraik-docs-$tag" run docs:build
   ```

   The static site is in `fabraik-docs-<TAG>/build/`. The build uses local Git facts and needs no account.
   It includes your selected pages, shared styling, search and link validation. The Fabraik workflow guides and
   reference pages are not part of this standalone setup.

To adopt a newer compatible release, repeat step 2 with a fresh fixed distribution for the newer tag. Run the
`npm ci` and `docs:build` commands from step 3 with its `fabraik-docs-$tag` prefix. Check the result and commit the
new folder. When you choose to adopt it, point your product's build command at that prefix. Each product keeps its
own pin, and earlier version folders remain in place.

## Build on push with the central workflow

Use this route to build a product site when a push to `main` changes a file the site is built from, while committing no
builder files. The build is a reusable workflow in the Fabraik repository, which a small workflow of your own calls. It
builds your commit with the builder from the Fabraik commit you pin, and keeps the result as the build output
`docs-site`, as [Publish it online](#publish-it-online) describes. It takes no input and no secret.

1. **Write your profile and pages.** Do step 1 of [Set up a standalone site](#set-up-a-standalone-site). Do not extract
   or commit a builder: steps 2 and 3 there are not part of this route.
2. **Add the calling workflow.** Create this file, replace `{{FABRAIK_COMMIT}}` as the next paragraph says, and commit
   it to `main`:

   ```yaml title=".github/workflows/docs-build.yml"
   name: documentation build

   on:
     push:
       branches: [main]
       paths:
         - docs-site.json
         - README.md
         - 'handbook/**'
         - .agents/factory-manifest.json
         - .github/workflows/docs-build.yml
     workflow_dispatch:

   permissions: {}

   concurrency:
     group: docs-site-build
     cancel-in-progress: false
     queue: max

   jobs:
     build:
       permissions:
         contents: read
       uses: merzalimited/fabraik/.github/workflows/docs-site-product-build.yml@{{FABRAIK_COMMIT}}
   ```

   `{{FABRAIK_COMMIT}}` is a full 40-character commit on Fabraik's `main` branch, never a tag or a branch name. The
   build takes its builder from exactly that commit, so advance it only through your own reviewed commit that changes
   the line. Never add `secrets:` to the call: the build needs none and is given none.

   `paths` decides which pushes start a build. Keep it in step with your profile. List the profile itself, every
   `documents` entry, the brand folder as `<folder>/**`, any other repository file your pages link to or import, and
   this workflow. Where one of these is a symbolic link, also list the file or folder it points to, since a push that
   changes only the target does not match the link's own path. The list above fits the example profile, whose brand
   folder is inside `handbook`. Keep `.agents/factory-manifest.json` too: where the Fabraik workflow is installed, the
   build reads it to refuse publishing the workflow's own files, and elsewhere the line does nothing. A push that
   changes only unlisted files starts no build, so a missing entry leaves the site out of date.

   To build without a push, open `documentation build` in the Actions tab, select Run workflow and keep the branch
   `main`; a run on any other branch or tag builds nothing. A manual run keeps its output for download, but the
   publishing workflow in step 3 publishes only a build started by a push. If a manual run on `main` is skipped, the
   Fabraik commit you pinned does not support manual runs: pin a newer one.
3. **Publish the output.** The build publishes nothing itself. Publishing is the workflow in
   [Phase 2, step 5](#phase-2-hand-the-workflow-its-token) of the Cloudflare example, unchanged: it follows the run
   named `documentation build`, which is why the calling workflow carries that name. If you added that publishing workflow
   before your build had a manual trigger, first copy its current `concurrency` block, so a manual build cannot replace an
   upload that is waiting.

## Open the site on your computer

1. **Write the site profile.** Create `.agents/docs-site.json`. This starting profile builds a site from your
   `README.md` and a `handbook` folder:

   ```json title=".agents/docs-site.json"
   {
     "title": "Widget handbook",
     "url": "https://widgets-docs.example.org",
     "repository": "octocat/widgets",
     "brand": {
       "folder": "handbook/brand",
       "logo": { "light": "mark 1.svg", "dark": "mark 1.svg" },
       "icons": [{ "rel": "icon", "file": "mark 1.svg", "type": "image/svg+xml" }]
     },
     "documents": ["README.md", "handbook/**/*.md"],
     "sidebar": [
       { "type": "category", "label": "Start", "collapsed": false, "items": [{ "type": "doc", "id": "README", "label": "Widgets" }, "handbook/guide"] },
       { "type": "unplaced", "dirName": "handbook", "label": "More pages" }
     ]
   }
   ```

   Replace each value with your repository's own, and keep every key. Before you build, create the files the profile
   names: `README.md` and `handbook/guide.md`, which the Start group lists, and the brand folder `handbook/brand`,
   holding the logo and icon file `mark 1.svg`. The profile selects your product Markdown. List only
   your product’s own pages in `documents`.

   The build links a repository file that `documents` leaves out to its copy on GitHub at the build's commit or release tag, and stops at a link to a file that does not exist there. [The site profile](DOCS-SITE.md#the-site-profile) says what each key holds and what the
   build refuses.
2. **Build and open the site.** From the repository root, run:

   ```sh title="Terminal"
   npm --prefix docs-site run docs:open
   ```

   It installs the site's packages and builds the site. It prints `Serving`, the built folder and a local address,
   then opens your browser there. The build needs no account.

## Preview with `fabraik docs preview`

Use this to preview a product's docs on your computer when the product's worktree sits inside a Fabraik
[Home](INSTALL-INIT-REFERENCE.md#set-up-a-home), a repository that holds a release lock and no installed workflow.
The preview builds the product's pages on your computer with your permissions, and an MDX page runs code as it
builds, so preview only a product whose pages you trust. Run it from inside the Home, launching the command line as
[Obtain the fixed distribution](INSTALL-WORKFLOW.md#2-obtain-the-fixed-distribution) and the install steps do, with
`product_root` set to the product's worktree root:

```sh title="Terminal"
node "$distribution/scripts/fabraik.mjs" docs preview --target "$product_root"
```

It needs a product with a commit checked out, a Home release whose builder is package version 3, a Home lock committed
at `HEAD` and `gh` signed in. It refuses, creates nothing and exits 1 where the lock is not committed, the Home's
release cannot be verified or its cached copy does not verify, or the release's builder is older than version 3. In that
last case run `fabraik update` in the Home to a release that carries version 3. Where Git cannot be run or cannot read
the Home's lock, it says why, creates nothing and exits 4.

Each run builds in a fresh folder of its own, under `fabraik/docs-preview/` in your cache folder beside the release
cache, from the Home's verified builder. It builds your profile and pages, serves the site at a local address and opens
your browser. Stop it with Ctrl-C. The run then removes its own folder and no other. It exits 0 when the preview ends
and 1 when the build fails, with its output above. If the folder cannot be removed, it names the folder, asks you to
remove it yourself and exits 4.

## Publish it online

With `docsSite` set to `online`, each push to `main` runs the `documentation build` workflow. It builds the site and
keeps it for seven days as the build output `docs-site`, a file attached to the run that GitHub calls an artifact.
The output is the main branch's site: it names the highest-numbered published immutable release whose commit the build's own commit contains, not a draft, and links no release site ([the release rule](DOCS-SITE.md#how-deployment-works) says which tags count). Any host can serve it
from the root of the `https` address your profile's `url` names, since the site's links start at that root. The build
publishes nothing itself: download the output from the run's page in the Actions tab, or publish it with a workflow of
your own.

### Example: Cloudflare Pages

This example publishes the output to Cloudflare Pages behind an email sign-in, so only readers you approve can read
it. Phase 1 proves the email sign-in on a harmless page before anything private is uploaded. Phase 2 adds the workflow
that uploads each new build, and nothing is uploaded before its step 5.

You need a Cloudflare account, and `gh` signed in as an administrator of the repository. You also need the site
profile and every file it names, which your route's profile step writes: [Set up a standalone site](#set-up-a-standalone-site),
step 1, for a product, or [Open the site on your computer](#open-the-site-on-your-computer), step 1, for a workflow
install. For a product on the central route, [the build](#build-on-push-with-the-central-workflow) is the calling
workflow named `documentation build`. Replace each placeholder with your own value:

- `{{OWNER}}/{{REPOSITORY}}`: your repository's owner and name. Each `gh` command names it with `--repo` or in its
  path, so it acts on that repository from any folder, never on a fork's parent.
- `{{PROJECT_NAME}}`: the Pages project's name, which you choose in phase 1, step 1.
- `{{ACCOUNT_ID}}`: your Cloudflare account ID, which phase 1, step 1 prints.
- `{{PAGES_ADDRESS}}`: the project's production host, which phase 1, step 2 shows.
- `{{ENVIRONMENT_NAME}}`: the GitHub environment that holds the token, which phase 2, step 2 creates.
- `{{BRAND_FOLDER}}`: the brand folder your profile names, such as `handbook/brand`.
- `{{PROFILE_PATH}}`: your profile's path, `docs-site.json` for a product or `.agents/docs-site.json` for a workflow
  install.

#### Phase 1: Prove the sign-in on a harmless page

1. **Create the Pages project.** Sign in to Cloudflare, read your account ID and create the project. Stay signed in
   until step 6:

   ```sh title="Terminal"
   npx --yes wrangler@4.149.0 login
   npx --yes wrangler@4.149.0 whoami
   npx --yes wrangler@4.149.0 pages project create {{PROJECT_NAME}} --production-branch=main
   ```

   `whoami` prints your account name and account ID.
2. **Upload a harmless page.** In a new folder outside your repository, so nothing else is uploaded, run:

   ```sh title="Terminal"
   mkdir privacy-check
   printf '<p>Harmless privacy check. No private documentation.</p>\n' > privacy-check/index.html
   npx --yes wrangler@4.149.0 pages deploy privacy-check --project-name={{PROJECT_NAME}} --branch=main
   npx --yes wrangler@4.149.0 pages deploy privacy-check --project-name={{PROJECT_NAME}} --branch=privacy-check
   ```

   In the Cloudflare dashboard, open Workers & Pages > `{{PROJECT_NAME}}` > Deployments and note every address it shows. These are the production address, each deployment's own address and the `privacy-check`
   address. The production
   address is the one Cloudflare chose and can differ from the project name, such as `widgets-docs-x1.pages.dev`; its
   host is `{{PAGES_ADDRESS}}`. Set the profile's `url` to `https://{{PAGES_ADDRESS}}`. At this point each address
   shows the harmless page with no sign-in.
3. **Require an email sign-in.** Cloudflare Access then asks every visitor for an email, and sends a one-time code
   only to readers you allow.
   1. In Zero Trust > Integrations > Identity providers, select Add new identity provider, then One-time PIN.
   2. In Workers & Pages > `{{PROJECT_NAME}}` > Settings > General, select Enable access policy.
   3. Select Manage on that policy, then Configure. Under Public hostname, delete the `*` from the Subdomain field
      and select Save. If Cloudflare reports a name clash, rename the application first.
   4. In Settings > General, select Enable access policy again. This creates the second application.
   5. In Zero Trust > Access controls > Applications, open each application. One must cover exactly
      `{{PAGES_ADDRESS}}` and the other exactly `*.{{PAGES_ADDRESS}}`, each with an empty Path, so it covers every
      page and file. Make each Allow policy include only Emails, listing your readers, with One-time PIN as its login
      method.

   [Cloudflare's known issues for Pages](https://developers.cloudflare.com/pages/platform/known-issues/) gives the
   same steps.
4. **Optional: add a custom domain.** Add one only here, while the project serves the harmless page. This page
   has no procedure for adding one after the real site is published. In Zero Trust > Access controls > Applications,
   select Create new application > Self-hosted and private. Enter the custom domain as its exact hostname, leave its
   Path empty and give it the same Allow policy. Only then add the domain in Workers & Pages > `{{PROJECT_NAME}}` >
   Custom domains, and note it with the other addresses.
5. **Prove the sign-in on every address.** Open each address you noted in a private browser window. Each must show
   Cloudflare's sign-in page, not the harmless page. Enter an email that is not a reader: Cloudflare says it sent a
   code, but none arrives, as
   [Cloudflare's troubleshooting](https://developers.cloudflare.com/cloudflare-one/access-controls/troubleshooting/#otp-email-not-received)
   explains. Then enter a reader's email: a code arrives, and after you enter it the harmless page shows. If any
   address shows the harmless page without a sign-in, fix step 3 or 4. If a code reaches an email that is
   not a reader, do the same. Then check every address again. Go on only when every address passes.
6. **Sign Wrangler out.**

   ```sh title="Terminal"
   npx --yes wrangler@4.149.0 logout
   ```

   Afterwards `npx --yes wrangler@4.149.0 whoami` reports that you are not signed in.

#### Phase 2: Hand the workflow its token

The token lives only in an environment that admits `main` alone, and the workflow uploads only a build of a commit already on `main`.

1. **Create the publishing token.** In the Cloudflare dashboard, open My Profile > API Tokens, select Create Token and
   choose a custom token. Give it one permission, Account > Cloudflare Pages > Edit, and include only this account.
   Cloudflare shows the token once. Keep it on screen for step 2, and never paste it into a chat, a file or a commit.
2. **Keep the token in a GitHub environment.** In the repository's Settings > Environments, create an environment,
   such as `docs-production`. Its name uses letters, digits, `.`, `_` or `-`, and starts with a letter or digit.
   Under Deployment branches and tags, choose Selected branches and tags. Add one rule: Ref type Branch, pattern
   `main`. Then add an environment secret named `CLOUDFLARE_API_TOKEN` that holds the token, and no repository or
   organization secret of that name. On a private repository, environment rules and secrets need GitHub Pro, Team or
   Enterprise.
3. **Read the setup back.** Check names and settings only, never a value:

   ```sh title="Terminal"
   gh api repos/{{OWNER}}/{{REPOSITORY}}/environments/{{ENVIRONMENT_NAME}}/deployment-branch-policies --jq '.branch_policies[] | "\(.type) \(.name)"'
   gh secret list --env {{ENVIRONMENT_NAME}} --repo {{OWNER}}/{{REPOSITORY}}
   gh secret list --repo {{OWNER}}/{{REPOSITORY}}
   gh api repos/{{OWNER}}/{{REPOSITORY}}/actions/organization-secrets --jq '.secrets[].name'
   ```

   The first command prints only `branch main`. The second lists `CLOUDFLARE_API_TOKEN`, and the third and fourth do
   not. Where no organization owns the repository, the fourth lists nothing or answers `Validation Failed (HTTP 422)`;
   either passes. In the Cloudflare dashboard, confirm the project's production branch is `main` and each Access
   policy lists only your readers.
4. **Check the profile on `main`.** The build reads the profile and its brand files from `main`, with no catalog job
   required, so merge them there first. Then run these, naming `docs-site.json` for a product route or
   `.agents/docs-site.json` for a workflow install:

   ```sh title="Terminal"
   gh api 'repos/{{OWNER}}/{{REPOSITORY}}/contents/{{PROFILE_PATH}}?ref=main' -H 'Accept: application/vnd.github.raw+json'
   gh api 'repos/{{OWNER}}/{{REPOSITORY}}/contents/{{BRAND_FOLDER}}?ref=main' --jq '.[].name'
   ```

   The first prints your profile, whose `url` must be exactly `https://{{PAGES_ADDRESS}}`. The second lists the logo
   and icon files the profile names.
5. **Add the publishing workflow.** A workflow is a file under `.github/workflows/` that tells GitHub Actions what to
   run and when. Create this one, replace `{{ENVIRONMENT_NAME}}`, `{{ACCOUNT_ID}}` and `{{PROJECT_NAME}}` with your
   values, and commit it to `main`:

   ```yaml title=".github/workflows/docs-site-publish.yml"
   name: documentation publish

   on:
     workflow_run:
       workflows: [documentation build]
       types: [completed]
       branches: [main]

   permissions: {}

   # One upload at a time; a newer finished build replaces one still waiting, so the newest site is uploaded last.
   # Builds that are never published wait in a group of their own, so they cannot replace a waiting upload.
   concurrency:
     group: ${{ github.event.workflow_run.conclusion == 'success' && github.event.workflow_run.event == 'push' && 'docs-site-publish' || 'docs-site-publish-unpublished' }}
     cancel-in-progress: false

   jobs:
     confirm:
       if: github.event.workflow_run.conclusion == 'success' && github.event.workflow_run.event == 'push' && github.event.workflow_run.head_repository.full_name == github.repository
       runs-on: ubuntu-latest
       timeout-minutes: 5
       permissions:
         contents: read
       steps:
         # Checks the branch, never a tag of the same name.
         - name: Confirm the build's commit is on main
           shell: bash --noprofile --norc -e -o pipefail {0}
           env:
             GH_TOKEN: ${{ github.token }}
             SOURCE_SHA: ${{ github.event.workflow_run.head_sha }}
           run: |
             status=$(gh api "repos/$GITHUB_REPOSITORY/compare/refs/heads/main...$SOURCE_SHA" --jq .status)
             if [[ "$status" != identical && "$status" != behind ]]; then
               echo "The build's commit is not on main, so nothing was published." >&2
               exit 1
             fi
     publish:
       needs: confirm
       permissions:
         actions: read
       if: github.event.workflow_run.conclusion == 'success' && github.event.workflow_run.event == 'push' && github.event.workflow_run.head_repository.full_name == github.repository
       environment: '{{ENVIRONMENT_NAME}}'
       runs-on: ubuntu-latest
       timeout-minutes: 15
       steps:
         - uses: actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38 # v6
           with:
             node-version: '26.15.1'
         # Outside the working folder; nothing from the build output is run.
         - uses: actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333 # v8.0.2
           with:
             name: docs-site
             run-id: ${{ github.event.workflow_run.id }}
             github-token: ${{ github.token }}
             path: ${{ runner.temp }}/site
         # Installs Wrangler before the token step.
         - run: npx --yes wrangler@4.149.0 --version
         - name: Upload to Cloudflare Pages
           working-directory: ${{ runner.temp }}
           shell: bash --noprofile --norc -e -o pipefail {0}
           env:
             CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}
             CLOUDFLARE_ACCOUNT_ID: '{{ACCOUNT_ID}}'
             SOURCE_SHA: ${{ github.event.workflow_run.head_sha }}
           run: |
             if [[ -e site/_worker.js ]]; then
               echo "site/_worker.js is not part of the static site, so nothing was published." >&2
               exit 1
             fi
             npx --offline --yes wrangler@4.149.0 pages deploy site --project-name='{{PROJECT_NAME}}' --branch=main --commit-hash="$SOURCE_SHA" --commit-dirty=false
   ```

   It runs each time a `documentation build` run finishes, and its jobs go ahead only when that build succeeded
   for a push to `main` in this repository. A separate job, which holds the run token with read access to the
   repository's files and no Cloudflare token, first confirms the build's commit is on the `main` branch. It compares
   against `refs/heads/main`, so a tag named `main` cannot stand in for the branch. The publish job runs only after
   that job succeeds, and its run token reads only Actions data. The publish job checks out none of your files. It
   downloads the build's output into a folder outside its working folder and runs nothing from it. The check is the
   publisher's own. What keeps a tag's build out is the build's own push to the `main` branch: the product's calling
   workflow on the central route, and the installed build workflow otherwise. Wrangler is
   installed in a step without the token, and the upload step runs it offline. It refuses an output that holds a `_worker.js`
   file, which Cloudflare would run as code rather than serve as a page, and otherwise uploads the output as the
   project's production site. Only that upload step reads the token. From then on, each successful
   build started by a push to `main` publishes the real site.

## Check every address after an upload

After the first publication, and after any `documentation publish` run that failed once its upload step had started,
check every address. Such a run may have changed what the project serves, so check before any rerun.

To start the first publication, push a change to `main` that starts a build: on the central route, one that changes a
file [its `paths` list](#build-on-push-with-the-central-workflow) covers. Or open the newest `documentation build` run
started by a push to `main` in the Actions tab and select Re-run all jobs. When the `documentation publish` run it
starts ends, open Workers & Pages > `{{PROJECT_NAME}}` > Deployments and list every address the project serves. These
are the production address, each deployment's own address and each custom domain. Check every one as phase 1, step 5
says. A run cannot see the sign-in, so only this check confirms it.

If an address shows a page without the sign-in, first block it at Cloudflare. In Zero Trust > Access controls >
Applications, make an application cover that exact address with an empty Path and the same Allow policy. Then check
the address as phase 1, step 5 says until it passes. To stop new uploads while you fix it, turn the publishing
workflow off, then list any `documentation publish` run that is queued, waiting or running:

```sh title="Terminal"
gh workflow disable docs-site-publish.yml --repo {{OWNER}}/{{REPOSITORY}}
gh run list --workflow docs-site-publish.yml --status queued --repo {{OWNER}}/{{REPOSITORY}}
gh run list --workflow docs-site-publish.yml --status pending --repo {{OWNER}}/{{REPOSITORY}}
gh run list --workflow docs-site-publish.yml --status in_progress --repo {{OWNER}}/{{REPOSITORY}}
```

Cancel each run the three lists show, with its ID in place of `<id>`:

```sh title="Terminal"
gh run cancel <id> --repo {{OWNER}}/{{REPOSITORY}}
```

A build that finishes while the workflow is off starts no upload. Only once every address passes, turn the workflow
back on, then push a change to `main` that starts a build, or re-run the newest `documentation build` run started by a
push:

```sh title="Terminal"
gh workflow enable docs-site-publish.yml --repo {{OWNER}}/{{REPOSITORY}}
```

## When a run stops

If a `documentation publish` run failed once its upload step had started, first check every address, as
[Check every address after an upload](#check-every-address-after-an-upload) says. After each fix, re-run the newest
`documentation build` run for a push to the `main` branch in the Actions tab, selecting Re-run all jobs (its branch column shows `main` and its event is `push`, not a tag), or push a change to `main` that starts a build. Never re-run an
older `documentation publish` run: it downloads the build it followed by run ID, so it would upload that older build
over a newer site.

| The run shows | Do this |
|---|---|
| The `documentation publish` job was skipped | The build it followed failed or was not started by a push to `main`; a manual run is never published. If the build failed, open that `documentation build` run and fix what stopped it. |
| The download step fails | The build output expired after seven days, or the build no longer names its output `docs-site`. Re-run the newest `documentation build` run started by a push, which keeps a fresh output. |
| `The build's commit is not on main, so nothing was published.` | The build ran for a commit that is not on `main`: a tag named `main`, or a branch build whose commit a rewritten `main` no longer holds. Nothing was uploaded. Delete any tag named `main` and push a change to `main` that starts a build. |
| `site/_worker.js is not part of the static site, so nothing was published.` | The build output holds that file. Find what in your repository writes it into the site, and push a fix to `main`. |
| Wrangler reports no API token, or an authentication error | Create the token and keep it in the environment, as phase 2, steps 1 and 2 say. |
| The job says `main` may not deploy to the environment | Give the environment its one Branch `main` rule, as phase 2, step 2 says. |

## Where to go next

- [The site profile](DOCS-SITE.md#the-site-profile) lists each profile key and what the build refuses.
- [Update to a named release](INSTALL-UPDATE.md) changes a setting chosen at install.
