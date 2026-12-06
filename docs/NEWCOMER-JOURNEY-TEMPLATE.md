---
description: The card you copy before a big release to check that the docs site alone takes a newcomer from install to an update.
---

# Newcomer journey card template

Use this template before a big release. It checks that the docs site alone takes a newcomer from installing Fabraik to
shipping a first card and updating. Copy the block into a new card and file it as
[the to-tickets skill](../.agents/skills/to-tickets/SKILL.md) says. Before the card goes to Ready, replace every
placeholder:

- `{{JOURNEY_REPOSITORY}}` with the throwaway repository's full name, such as `zaingulel/fabraik-journey-` followed
  by the card's own number. It must not exist yet.
- `{{START_TAG}}` with the release the reader installs. Its own site must open: on the hosted site, choose it in the
  Releases menu and open its Ship your first Fabraik card page. A release missing from the menu has no site.
- `{{TARGET_TAG}}` with a different, later release the reader updates to.

Both releases must be published, immutable and not drafts, as [the release](INSTALL-RELEASE-REFERENCE.md#the-release)
says. To check the coming release itself, use a published prerelease of it as `{{TARGET_TAG}}`. Then, before the card
goes to Ready, confirm its site opens from the Releases menu too.

---

```markdown title="Card body"
## Problem

Nobody has checked that the docs site alone takes a newcomer from installing Fabraik {{START_TAG}} to a first shipped card and an update to {{TARGET_TAG}}.

## What to build

A reader session the owner starts runs the newcomer journey from the hosted docs site. It installs Fabraik {{START_TAG}} into a new private throwaway repository, `{{JOURNEY_REPOSITORY}}`, ships a first card there and updates it to {{TARGET_TAG}}. It follows only what the site says: it reads no repository file the site does not send it to, no earlier record and no memory of the workflow. Where the site sends it to release notes, it reads them on the site's own release pages when the site has them. It drives the owner's desktop and browser itself for every step a newcomer does, including workspace trust, trusting hooks, permission prompts and the installer's questions.

Some steps only a person can do. The owner does each by hand when the reader asks, and the reader never does them itself:

- Signing in to the private docs site with the one-time code Cloudflare emails.
- Approving a GitHub sign-in in the browser, which `gh auth login` starts when the GitHub command-line tool is signed out and `gh auth refresh` starts when a scope is missing.
- Answering GitHub's "Confirm access" passkey prompt, if the site sends the reader to GitHub's web screens.

The owner answers every real account or authorization prompt, such as a sign-in, a passkey or a permission the GitHub account grants. For each, the record names who answered it, what was granted or refused, and what happened. It never holds a one-time code, password, token or other sign-in value, and no screenshot or filed card shows one. The reader answers the tutorial's own questions in `{{JOURNEY_REPOSITORY}}` as a newcomer would. The record keeps the owner's answers apart from the reader's own choices.

When a step cannot be done from the site, the reader records where it stopped and any help it took, and goes on only with that help named. A leg it cannot finish is recorded as blocked, never as passed. Every gap, blocked leg and help taken is filed as a card on Fabraik's own board, never on the throwaway repository's board.

## Acceptance criteria

- [ ] Following only the hosted site, the reader installs {{START_TAG}} into `{{JOURNEY_REPOSITORY}}`, ships a first card and updates to {{TARGET_TAG}}, or the record names each blocked leg and where it stopped.
- [ ] For each step, the record says what the site said, what the reader did and what happened.
- [ ] The record marks each step only a person can do as done by hand, and names who did it.
- [ ] The record lists the owner's answers to account and authorization prompts apart from the reader's own choices, each with who answered, what was granted or refused and what happened.
- [ ] No record, screenshot or filed card holds a one-time code, password, token or other sign-in value, or a screen that shows one.
- [ ] The record names every help taken from outside the site.
- [ ] Every gap, blocked leg and help taken is filed as a card on Fabraik's own board, and the record lists those cards.
- [ ] The record names `{{JOURNEY_REPOSITORY}}` and the GitHub Project its install created, by account and number.
- [ ] The record is committed with this card.
- [ ] After the record is committed, `{{JOURNEY_REPOSITORY}}` is deleted, and the GitHub Project is deleted only once the owner answers yes to a question naming its account and number.

## Required capabilities

Creating the private throwaway repository `{{JOURNEY_REPOSITORY}}` and deleting it after the record is committed; deleting the GitHub Project its install creates, only on the owner's answer naming it; Actions minutes on the account that owns `{{JOURNEY_REPOSITORY}}`; driving the owner's desktop and browser by screen control; the owner at hand for the steps only a person can do; documentation review.

## Documentation impact

No documentation change: this card checks the site, and its gaps become their own cards.
```

## Where to go next

- [Ship your first Fabraik card](GETTING-STARTED.md) is the path the reader follows.
- [Update to a named release](INSTALL-UPDATE.md) is the update the reader runs.
- [Release protocol reference](INSTALL-RELEASE-REFERENCE.md) says what a release and its records mean.
