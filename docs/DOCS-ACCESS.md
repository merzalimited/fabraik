---
description: Protect every address that serves the private documentation site, add or remove readers and collect live privacy evidence.
---

# Control who reads the docs site

Use this page to protect every serving address, add or remove readers and collect privacy evidence,
so only approved people read the docs.

Cloudflare Access must admit only the owner and explicitly approved reader emails through an emailed one-time PIN
(personal identification number). Enter the code directly on the provider login page.
An explicitly approved reader can open hosted pages without GitHub access;
links to governing files in the private GitHub repository still require repository permission. Access to the site
does not grant that permission.

## Protect every serving address

Ask the site operator for the private hosting records. Use the application read-back in those records to verify
the approved identity, separate production and preview applications, and 24-hour sessions.

Retain two separate applications with separate Allow policies: `fabraik-docs production` must cover exactly
`fabraik-docs.pages.dev`; `fabraik-docs - Cloudflare Pages` must cover `*.fabraik-docs.pages.dev`. Their empty paths
must cover all page, asset and Markdown
source routes. The wildcard does not cover its parent hostname, as
[Cloudflare's application-path contract](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/app-paths/)
explains. Retain both bindings and protect all historical deployment hash addresses and branch aliases, not only the
current production address.
[Preview addresses remain available](https://developers.cloudflare.com/pages/configuration/preview-deployments/)
when a branch alias advances. Check each address the inventory gains against both applications before serving private
content there. Consult the private hosting records for observed addresses and custom domain configuration. Verify
protection for any custom domain before it serves private content.

## Add a reader

Adding a reader requires explicit owner authorization for that email. Apply an approved email addition to each
application's Emails selector and read back both persisted policies. Keep the one-time PIN provider and the absence of
Bypass, Service Auth, Everyone, domain-wide or account-member grants. The generated policy name Allow Members does
not mean that Cloudflare account membership grants reading access.

## Remove a reader

To remove a reader, in Zero Trust > Access controls > Applications configure each recorded application and remove
that email from its Allow policy. If removing the sole owner would leave an unsupported empty selector, retain the
applications and use a temporary Block Everyone policy to deny all readers. For **both** applications,
select Revoke existing tokens, then check denial in the already signed-in session and a fresh login. Policy removal
prevents renewed permission; revocation terminates existing application sessions. Revoking only one application leaves
the other's sessions unaffected.
[Cloudflare's session-management procedure](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/#revoke-user-sessions)
provides the native controls. When you complete the bounded revocation proof, restore owner-only Allow and verify
access. Record the revocation observations and their limits in the private hosting records. Login challenges alone
do not establish rejection of a completed fresh login or an explicit Access denied verdict.

## Collect live privacy evidence

Run the live privacy probe to show that every serving address challenges anonymous and malformed sessions.
For live privacy evidence, set `FABRAIK_DOC_HOSTS` to an independently inventoried JSON array of every serving
hostname, including retained deployments and branch aliases. Set `FABRAIK_ACCESS_ORIGIN` to the observed exact HTTPS
Access team origin. Build successfully from the source commit being verified immediately before the probe, with no
intervening source changes:

```sh title="Terminal"
node scripts/run-log.mjs privacy current-build -- npm run docs:build
node scripts/run-log.mjs privacy boundary -- node --test --test-name-pattern="^every serving address challenges anonymous and malformed sessions$" scripts/lib/docs-hosting.test.mjs
```

`run-log` records each command's exit code in the worklog. A passing probe exits 0, with one test passed and none
skipped.

The configured probe refuses missing `docs-site/build/` output with a build remedy and enumerates every generated file and page
route. Directory existence cannot detect stale or mismatched output, so the successful current-source build remains
required. A skipped or unconfigured run supplies no privacy evidence.

## Confirm and troubleshoot

A passing probe shows a trusted Access challenge for every host in `FABRAIK_DOC_HOSTS` and every built path, for
anonymous and malformed-session requests. It shows nothing for an address the inventory leaves out, so keep that
inventory complete.
If the run reports the test as skipped, `FABRAIK_DOC_HOSTS` and `FABRAIK_ACCESS_ORIGIN` are unset, so set both and run
it again. If it refuses missing `docs-site/build/` output, run the build command, then the probe. If an address answers
with a page instead of an Access challenge, check it against both applications as
[Protect every serving address](#protect-every-serving-address) says.

## Where to go next

Use the operator's private address inventory to check every serving address. The private hosting records also hold
the privacy and revocation observations and what they leave unproven.

- [Build and publish the docs site](HTML-RENDERING.md) builds, publishes and recovers the site these readers open.
