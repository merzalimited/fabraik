---
description: Build the documentation site on your own machine, publish an update to the hosted site, confirm it and recover a failed publication.
---

# Build and publish the docs site

Use this page to build the docs site locally, publish an update and recover the hosting, so readers see
current documents. [The documentation site](DOCS-SITE.md) explains how the site is built and what it holds.
[Manage the publishing credential](DOCS-CREDENTIAL.md) covers the token.

## Build and read

This section builds Fabraik's own site. To open or publish the site in a repository that installed Fabraik, follow [Open or publish your docs site](INSTALL-DOCS-SITE.md).

For a local preview, use the repository's declared Node version:

```sh title="Terminal"
npm run docs:preview
```

The command copies your working files to one temporary folder, composes the installed layout from `src/` there with
`scripts/gates/candidate.mjs`, installs the lockfile dependencies, then builds and serves the site from it. To check only that
the site builds, run `npm run docs:build`. It works in a temporary copy the same way and keeps no output.

To keep the built site in `docs-site/build/`, install the dependencies and build in your own checkout:

```sh title="Terminal"
npm ci --ignore-scripts
npm ci --ignore-scripts --prefix docs-site
npm --prefix docs-site run docs:build
```

A local build needs no GitHub account or credential. It reads no published release, so its pages name only the
commit they were built from and link no release site or hosted page. To build with the release facts a published site
shows, set `FABRAIK_DOCS_PUBLISHED` to a JSON list of release tags, as the publishing workflow does. With that set, a
clone that lacks the tag of a published release stops the build, which names each missing tag. Run `git fetch --tags`,
then build again. A shallow clone also stops it. `FABRAIK_DOCS_RELEASE`, which builds a release site, is refused
without `FABRAIK_DOCS_PUBLISHED`.

`docs:preview` serves on a free local port the system assigns once the build is done. When it is listening,
it prints the address to open: `Serving <folder> at http://127.0.0.1:<port>/`. It does not rebuild; stop it and run it
again after changing an input. Previews from different worktrees each get their own port and run side by side. So a job's plan
[declares no exclusive resource](../.agents/skills/resume/references/pre-approved-run.md) for its preview. Ctrl+C stops
the preview and removes its temporary folder. It takes no arguments and exits with status 2 when given one. Build uses installed packages and local
files and reads nothing from GitHub. Installation obtains the pinned dependencies from the registry. These commands supply no hosting or remote publication.

The build reads the values that belong to this repository from `.agents/docs-site.json`. They are the site's name and address, and the GitHub repository its source links and release list name. They also include the brand folder with its logo and icons, and the documents it renders. Last come the sidebar and the sidebar groups that open with the agents note. No file under `docs-site/` holds any of
them, so another repository builds its own site from the same files and its own `.agents/docs-site.json`.

For what a build produces and checks, read [How a build works](DOCS-SITE.md#how-a-build-works).

## Publish and verify an update

The production entry is [Fabraik documentation](https://fabraik-docs.pages.dev/).
Ask the site operator for the private hosting records covering observed configuration, operations and evidence gaps.
This section and [Manage the publishing credential](DOCS-CREDENTIAL.md) define the publishing route. Their presence
does not establish activation or successful reading. Obtain the required settings sign-off before the first
publication.

Edit the repository documents, build and preview them as [Build and read](#build-and-read) says, and follow the
approved repository publication route. The [local hosting authority](../AGENTS.md#architecture-seams) and
[credential exception](../AGENTS.md#surfaces) authorize only
[fabraik-docs-deploy.yml](../.github/workflows/fabraik-docs-deploy.yml)'s trusted-main inventory and upload steps. They preserve the
shared rules.

The publisher runs on pushes to `main` in public `merzalimited/fabraik`. It can redeploy the site
after a repository document changes. A failed deployment does not block a merge because it runs after the push.
Direct pushes still skip pull-request checks.

For the workflow's jobs and what the deploy job refuses, read
[How deployment works](DOCS-SITE.md#how-deployment-works). For what each job may reach, read
[What the credential can reach](DOCS-SITE.md#what-the-credential-can-reach).

## Confirm the update

1. Open GitHub Actions > documentation deployment and inspect the run's build and upload results.
   The upload log names the full built source commit as `Publishing documentation built from <SHA>`; SHA means
   Secure Hash Algorithm. Here the logged value identifies the checked-out Git commit.
2. In Cloudflare Workers & Pages > `fabraik-docs` > Deployments, open the current production deployment and compare
   its recorded source commit with that log. The workflow sets this metadata from `git rev-parse HEAD`.
3. Confirm the deployed site through the production link in a signed-out browser. Open one page under a
   dot folder, such as `/.agents/skills/resume/SKILL/`, because this check observes production serving of those
   routes. Record the deployment identifier, source commit and bounded reading observations in the
   private hosting records.
   A local build or configured workflow alone does not establish this external result.

## Release addresses

When a public release is available, read its documentation in the [selected tag's checkout](INSTALL-WORKFLOW.md#2-obtain-the-fixed-distribution).
[Public publication](INSTALL-RELEASE-REFERENCE.md#public-publication) gives the operator's checks for that checkout
and the matching GitHub release.

Release sites use `https://<alias>.fabraik-docs.pages.dev`. The alias is the tag in lowercase, with each character
that is not a letter or digit written as a dash. Tag `v1.2.3`, for example, gives `https://v1-2-3.fabraik-docs.pages.dev`.
Ask the site operator for the private configuration read-back.

To read the documentation of the release you installed, open the Releases menu on any page of the main site and choose
that release. The release notice on each document page links the menu. A release missing from the menu has no site. The
releases made before the site existed have none. A release published since the last deployment run gets its site at the
next run. Until then, the main site keeps the release facts of its last deployment.

Publishing a release starts no deployment run. The next push to `main` builds the release site.
To build it sooner after publication, use Re-run all jobs on the newest `main` run of documentation deployment in
GitHub Actions. Then open the release's address and read its identity line, which names the release. The main site's
Releases menu also lists it. If the address asks you to sign in, the host still gates it and a rerun cannot change
that, so check the private hosting records. If it does not open or the line names another release, read the failed job
in the run, then use Re-run all jobs again.

A rerun reads the release list and the inventory again. It builds only the release sites the host still lacks, as
[the recovery steps](#recover-a-failed-publication) describe. The deploy job checks every built release against
the published list and refuses one that is absent from it. It also refuses a built release whose address the host
already serves, and then production stays as it was. A rerun alone cannot clear that refusal. If the site at that
address is wrong, delete every deployment the host serves at that address under your own Cloudflare login. Run
`wrangler pages deployment delete {{DEPLOYMENT_ID}} --project-name=fabraik-docs --force` once for each of them.
Replace `{{DEPLOYMENT_ID}}` with the deployment's identifier from the Id column of
`wrangler pages deployment list --project-name=fabraik-docs`. Cloudflare refuses to delete a branch's most recent
deployment without `--force`. If Cloudflare still refuses, upload the correct release site to that branch at the tag's
commit instead. Then use Re-run all jobs, never the deploy job alone, because the deploy job checks only against its
own run's inventory and release list. This recovery follows Cloudflare's documentation, and nobody has tried it against
the project. If a release tree can no longer build, the build job fails and the run shows it. The deploy job
does not run, so production keeps its last site until you fix the cause.

## Recover a failed publication

A later push to `main` redeploys current `main`, so the next push retries a failed deployment. After correcting the
cause, to retry sooner, open GitHub Actions > documentation deployment, select an existing eligible main run
and use Re-run all jobs. The checkout still builds current `main`, as
[How deployment works](DOCS-SITE.md#how-deployment-works) explains.
[GitHub permits reruns](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs)
for 30 days after the initial run, with a maximum of 50 reruns. If no eligible run remains available, report the
recovery gap and publish an approved correction through the normal publication route; its push redeploys. Verify the
built commit and production result through [the publication checks](#confirm-the-update).

A failed install or build prevents upload and leaves the last successful hosted site in place. Fix the named build
error through the authoring/review route, then rerun the main workflow. Local tests prove the build's refusals. One refuses a malformed release-facts hand-off, and another a search index that left out a page. Others refuse a built page that fails the page checks of its sidebar link, "On this page" list and code blocks.
Consult the private hosting records for observed retention and recovery.
A failed status lookup after upload may mean the site already changed, so inspect the native deployment before treating
that run as a failed publication.

| Workflow result | Next step |
|---|---|
| Environment rule rejects the job | Inspect `fabraik-docs-production` and restore its approved sole Branch `main` rule through the sign-off route; keep tags and other patterns absent. A rule-mismatched job must not execute. |
| `Repository variable DOCS_SITE_ENVIRONMENT must name the protected environment` or `Environment <name> does not admit deployments from the sole Branch main rule` | The job's first step found no valid environment name, or an environment that admits more than the sole Branch `main` rule. Read back the variables and the environment's rule as [environment credential setup](DOCS-CREDENTIAL.md#configure-the-publishing-credential) says, restore them through the sign-off route, then rerun the main workflow. |
| `Repository variable CLOUDFLARE_ACCOUNT_ID` or `CLOUDFLARE_PAGES_PROJECT` refused | Set the named variable to the value [environment credential setup](DOCS-CREDENTIAL.md#configure-the-publishing-credential) gives, read it back, then rerun the main workflow. |
| Missing `CLOUDFLARE_API_TOKEN` | Follow [environment credential setup](DOCS-CREDENTIAL.md#configure-the-publishing-credential), set the approved environment secret privately and confirm repository-secret absence, then rerun the main workflow. |
| Upload command failure | Inspect its diagnostic and the native deployment inventory; correct the reported credential or upload problem before rerunning. |
| `Deployment status is unverified` | Inspect the current production deployment and source commit in Cloudflare, resolve the reported state, then rerun the main workflow. Do not record an uncertain publication as successful. |

Never rerun the deploy job alone. It keeps the inventory and build outputs of its first attempt, so its checks no
longer match what the host serves. Use Re-run all jobs.

If the publishing token may be compromised, revoke it first, as
[Replace or revoke the credential](DOCS-CREDENTIAL.md#replace-or-revoke-the-credential) says.

For content recovery, use Cloudflare Workers & Pages > `fabraik-docs` > Deployments > All deployments. Choose only a
successful production deployment whose source commit is on `merzalimited/fabraik` `main`, since an earlier deployment
can hold the site built while it was private; where none qualifies, correct source through the normal publication route
instead. Preview deployments cannot be rollback targets. Open the chosen deployment's three-dot menu, select Rollback to
this deployment and confirm the target. Verify the production content and record the resulting deployment. A rollback
changes serving state, not repository source, and the next main deployment can replace it. Correct source through the
normal publication route for a lasting repair. [Cloudflare's rollback
procedure](https://developers.cloudflare.com/pages/configuration/rollbacks/) grounds this recovery route. Record the
observed result in the private hosting records.

## Where to go next

- [Open or publish your docs site](INSTALL-DOCS-SITE.md) sets up the site in a repository that installed Fabraik.
- [The documentation site](DOCS-SITE.md) explains which file owns each part of the site, how a build and a deployment
  work and what its tests prove.
- [Manage the publishing credential](DOCS-CREDENTIAL.md) configures, replaces or revokes the token that publishes the
  site.
- [The design system](DESIGN-SYSTEM.md) holds the tokens and component patterns the site uses.
- [The documentation standard](DOCUMENTATION-STANDARD.md) says how the documents the site renders are written.
- [The Fabraik documentation addition](../.agents/DOCUMENTATION.md) adds this repository's writing and page rules.
- [AGENTS.md](../AGENTS.md) owns the workflow rules.
- [The repository profile's conventions](../.agents/REPOSITORY.md#conventions) describe visual verification.
- [The coding standards](CODING-STANDARDS.md) govern how the implementation is written.
