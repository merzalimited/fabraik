---
description: Configure, replace or revoke the token that publishes the private documentation site.
---

# Manage the publishing credential

Use this page to configure, replace or revoke `CLOUDFLARE_API_TOKEN`, the token that lets the deployment workflow
publish the private documentation site. You configure it once, then replace it in a planned rotation or revoke it at
once if it is compromised. [What the credential can reach](DOCS-SITE.md#what-the-credential-can-reach) lists which jobs and steps
receive it.

## The credential boundary

Whenever present, `CLOUDFLARE_API_TOKEN` is an environment secret in `fabraik-docs-production`. That is the
environment the repository variable `DOCS_SITE_ENVIRONMENT` names, restricted to the sole Branch `main` rule. Only
`.github/workflows/fabraik-docs-deploy.yml`'s trusted-main inventory and upload steps use it. They run only after their
job confirms that rule. The token is scoped to Account / Cloudflare Pages / Edit in the account the repository
variable `CLOUDFLARE_ACCOUNT_ID` names. It stays absent from repository secrets. The rest of this page owns its setup
and recovery.

## Configure the publishing credential

This section applies [the one-time publishing steps](INSTALL-DOCS-SITE.md#publish-it-online) to Fabraik's own environment, account and project, under Fabraik's sign-off route.

Environment setup requires the owner's explicit sign-off of the planned GitHub settings. Verify the environment
inventory and account plan against the operator's private hosting records.

After that sign-off and the planned rule-mismatch denial observation, configure repository Settings > Environments >
`fabraik-docs-production`. Select Selected branches and tags, and retain exactly one rule: Ref type Branch, pattern
`main`. There must be no Tag rule or other pattern. Read back the persisted rules before credential entry.
[GitHub's environment procedure](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)
supports this boundary for private repositories on GitHub Pro. Verify applicable plan support before setup. It gates
a job and its environment secrets on the configured rules. Required reviewers and wait timers are not part of this
configuration.

The owner creates the approved token privately and enters it as `CLOUDFLARE_API_TOKEN` under this environment's
Environment secrets. While its value is visible, pause automation; confirm only the resulting secret name. Keep
repository Settings > Secrets and variables > Actions free of a repository secret with that name. A repository-wide
secret would expose the credential to other repository workflows, as [GitHub's security guidance](https://docs.github.com/en/actions/reference/security/secure-use#use-secrets-for-sensitive-information)
explains. Confirm environment-secret presence, repository-secret absence and the unchanged sole Branch `main` rule
before rerunning publication. Never record the token value.

Then set the workflow's three repository variables in repository Settings > Secrets and variables > Actions >
Variables, in the order
[Read back the setup](#read-back-the-setup) gives:
`CLOUDFLARE_ACCOUNT_ID` to the account ID the Cloudflare dashboard shows and `CLOUDFLARE_PAGES_PROJECT` to `fabraik-docs` first,
and `DOCS_SITE_ENVIRONMENT` to `fabraik-docs-production` last, so no step receives the token before all three are set.
Read the three back with `gh variable list`, which shows each variable's name and value. Record only their names in
the private hosting records. Repeat the read-back whenever the token, its environment, the variables, the Pages
project, its domains or its readers change.

## Read back the setup

`.github/workflows/fabraik-docs-deploy.yml` reads the token `CLOUDFLARE_API_TOKEN` only in the two jobs that run in the environment the
repository variable `DOCS_SITE_ENVIRONMENT` names. Each job's first step confirms that this environment admits
deployments only from the sole Branch `main` rule and fails the job otherwise, so no step receives the token until
that variable names such an environment. Each step that receives the token then refuses a missing or malformed
`CLOUDFLARE_ACCOUNT_ID` or `CLOUDFLARE_PAGES_PROJECT` variable before it sends any request. The site profile and its
brand folder, the environment with its secret, the variables and the Cloudflare Pages project and sign-in are the
repository's own, which no install or update writes.

Before publishing starts, and again whenever the token, its environment, the variables, the destination, its domains
or its readers change, read back names and settings only, never a value, in this order. The environment holds the
secret `CLOUDFLARE_API_TOKEN` and admits deployments only from the sole Branch `main` rule. Neither the repository's
own Actions secrets nor the organization secrets shared with it hold a secret of that name, which the workflow cannot
tell apart and would read whenever the environment lacks its own. No variable named `CLOUDFLARE_ACCOUNT_ID`,
`CLOUDFLARE_PAGES_PROJECT` or `DOCS_SITE_ENVIRONMENT` is defined on the environment or shared by an organization, since
either would stand in for the repository's own. The Pages project named for publishing exists in the account named for
it, with `main` as its production branch. The profile's `url` is the project's own address, `https://` and the project's
subdomain, whenever the repository has a published release, since each release site's address is built from it;
otherwise it may also be one of the project's custom domains. A Cloudflare Access sign-in admits only the approved
readers' emails on the project's address, every address under it and every custom domain. A publishing run checks the
environment's rule, the secret's presence, the variables' form and that the Pages project answers the token. It cannot
see the project's production branch, the profile's address or the Access sign-in, so only this read-back checks them.
Only then set the repository variables, `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_PAGES_PROJECT` first and
`DOCS_SITE_ENVIRONMENT` last, so no step receives the token before all three are set.

## Replace or revoke the credential

For planned credential replacement, create a replacement with the same approved account and Pages Edit scope using
[the native token form](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/). In repository
Settings > Environments > `fabraik-docs-production` > Environment secrets, replace `CLOUDFLARE_API_TOKEN` privately.
Read back the sole Branch `main` rule, no tags or other patterns, repository-secret absence and the three repository
variables. Rerun the workflow and
verify its production/source-commit result, then revoke the old token in Cloudflare's token-management page. For a
compromised token, revoke it immediately before replacing it. If you suspend publishing, remove the stale secret from
the same Environment secrets view, and keep the environment and its restriction.
Removing a GitHub secret alone does not invalidate a Cloudflare token. Cloudflare's
[token rotation guidance](https://developers.cloudflare.com/fundamentals/account/account-security/secure-a-compromised-account/#api-tokens)
explains that rolling a token invalidates its old value while retaining permissions. Keep token values out of files,
commands, logs, chat, screenshots and URLs.

## Confirm and troubleshoot

The credential works when the next publication run uploads the site and
[Confirm the update](HTML-RENDERING.md#confirm-the-update) finds the deployed source commit matches the built one. If
the run fails with a missing token or a refused variable,
[Recover a failed publication](HTML-RENDERING.md#recover-a-failed-publication) gives the next step for each result.

## What the credential can reach

[What the credential can reach](DOCS-SITE.md#what-the-credential-can-reach) explains which jobs and steps receive the token.

## Where to go next

Ask the site operator for the private hosting records to confirm the observed environment, its rule and the secret's
storage location.

- [Confirm the update](HTML-RENDERING.md#confirm-the-update) checks that a publication run reached production from the
  commit it built.
- [Recover a failed publication](HTML-RENDERING.md#recover-a-failed-publication) gives the next step for each failed
  workflow result, a missing token among them.
