---
description: How a repository's documents are written and reviewed, in three tiers. Read it before you write or review one.
---

# Documentation standard

This standard says how to write and review a repository's documents. Find the document's kind, follow the rules of its
tier, then follow the rules for every tier.

An agent instruction or a skill still decides who reviews a change, what may be published and what an agent may do. This
standard decides what a documentation review looks for. Where the project has a user interface,
[the design system](DESIGN-SYSTEM.md) decides how pages look.

## Kinds and tiers

[The document index](../docs/README.md) gives each document one kind, and the kind sets the tier:

| Kind | What it does | Tier |
|---|---|---|
| **explanation** | A guide that helps a person understand something or get it done | 1 |
| **reference** | Holds exact facts to look up, or problems and their fixes | 2 |
| **instruction** | Tells an agent or a maintainer what to do | 3 |
| **record** | Keeps a decision, a measurement or a release as it was | 2 when written for users, such as release notes; otherwise 3 |

The workflow reads these names. A link in an **explanation** or **record** row does not make its page an agent
instruction, so never give either kind to a page that agents must follow.

An index that lists only **explanation**, **instruction** and **record** still works. Leave its kinds as they are, and
pick a document's tier by what the document is for.

## Tier 1: public guides for people

- **Show the common path only.** Start with what the reader gets, then give the steps most people take. Put rare cases,
  exact detail and troubleshooting on a reference page and link it. A guide needs no list of empty, failure or recovery
  states, and no note about what it leaves out.
- **Warn before a hazard.** Put a short warning right before a step that can lose data, expose a secret or cost money.
- **Keep paragraphs short.** About four lines on the page is the ceiling.
- **Write plain English.** Say "Run the command", not "Where the condition holds, the command may be run unless
  otherwise stated". Leave standard acronyms such as JSON, API and URL as they are.
- **Use everyday words freely.** "Now" and "new" are fine. Never promise future work with words such as "coming soon"
  or "in a later release".
- **Show the screen first.** Put an annotated screenshot before the steps of an interface walkthrough. Use made-up data,
  and give the picture alternative text that says what to notice.
- **Keep one subject together.** Split a page when its readers want different things, not because it is long.

**Review: a fact check only.** Report a statement that is wrong, a command or link that does not work, and a hazard with
no warning. Never report a rare edge case the guide leaves out.

## Tier 2: reference and troubleshooting

- **Use tables people can scan.** Give each command flag, settings key and exit code its own row, with what it accepts,
  its default and what it does.
- **Cover the edges here.** Limits, refusals, empty results and failures belong on these pages.
- **Start troubleshooting from the symptom.** Give what the reader sees, then the cause, then the fix.
- **Change it with the code.** The change that alters a flag, key or exit code updates its row.

**Review: facts and edge cases.** Check each value against the code that defines it, and look for a missing limit,
refusal or failure.

## Tier 3: internal agent rules and governance

These are the files that agents and maintainers work from: `AGENTS.md`, skills, seat charters, standards, maintainer
manuals and internal records.

- **Keep them in the repository.** Never add one to the pages a public documentation site publishes, so users do not
  mistake agent rules for product help. A public page may link to one.
- **Give each rule one home.** Everywhere else, link to that home and do not repeat the rule, even in other words. Two
  wordings drift apart, and an agent cannot tell which one governs.
- **State the exact condition.** An agent follows what the sentence says, so name when the rule applies and when it
  stops.

**Review: facts and edge cases.** Look for two rules that conflict, a case no rule covers and a sentence an agent could
read two ways.

## Every tier

- **Start from the source.** Read the code, setting or decision before you describe it, and never rely on another
  document's summary. Code shows what happens, not why. If you infer a reason or cannot confirm a fact, say so.
- **Describe the system as it is.** Leave out dates, backstory and replaced behaviour, because version control keeps the
  history. A record is the exception: it keeps its dates and stays as written.
- **Use the active voice.** Name who or what acts, and lead with the answer.
- **Use the project's terms.** [The glossary](../GLOSSARY.md) holds the words with a fixed meaning.
- **Make commands ready to copy.** Each one runs as shown. Write a value the reader supplies as a placeholder, such as
  `{{PROJECT_NAME}}`, and keep a command's output in a separate block.
- **Link by relative path.** Every link and anchor resolves. Use a full web address for something outside the
  repository, for a claim that depends on a fixed tag, commit or receipt, or where a site build rejects a relative link
  to a file the site does not publish.
- **Give a diagram a name, a description and a takeaway.** Draw it as a Mermaid block with an `accTitle` line and a
  one-sentence `accDescr` line. Follow it with one or two sentences saying what to notice, not a full retelling.
- **Update it with the change.** The change that alters a behaviour updates the pages, pictures and diagrams that show
  it.

Before a page ships on a documentation site, the site build passes with every link and anchor resolved, the page has one
top-level heading, and its text has a contrast ratio of at least 4.5:1 against its background.

## Where to go next

- [The testing strategy](TESTING-STRATEGY.md) says what evidence a documentation change needs.
- [The glossary](../GLOSSARY.md) defines the project's fixed terms.
