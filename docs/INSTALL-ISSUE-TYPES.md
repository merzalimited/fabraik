---
description: Make each card's kind a native GitHub issue type instead of a label, so the board tools read the kind from the type. Make this choice after installation.
---

# Record kind as an issue type

Make each card's kind a native GitHub issue type instead of a label, so the board tools read the kind from the type.
Make this choice after installation.

These steps apply only to a GitHub tracker whose owner is an organisation. A personal account has no issue types.
`fabraik init` refuses a configuration file that holds `KIND_TYPES`, and no update touches
`scripts/lib/board-config.mjs`.

## Move the kind to issue types

A project may declare its card kinds in `.agents/card-kinds.json`, which its `scripts/lib/board-config.mjs` reads, and a
home that coordinates it reads that file from the clone's fetched `origin/main`. A card is an epic by its native type or by its
epic label. Make the change below in one project pull request. After it merges, refresh the clone's `origin/main` and
pass `node scripts/coordinator.mjs check-enrollment --project {{NAME}}`, run from the home, where `{{NAME}}` is the
project's name in the home's project list, before relying on native-only epics or removing legacy epic labels. An entry's `cardKinds` in the home's project list is a fallback only, used where fetched main holds no
such file.

Take these steps in order:

1. Have an organisation administrator create each missing type once, with
   `gh api -X POST orgs/{{ORG}}/issue-types -f name="{{TYPE}}" -F is_enabled=true`. Replace `{{ORG}}` with the
   organisation's login and `{{TYPE}}` with the type name. A type name of two words stays inside the quotes. The
   command prints the type it created. GitHub's defaults are Task, Bug and Feature, so the administrator creates
   the map's other type names.
2. Set the type on every existing issue, closed ones included, with `gh issue edit {{NUMBER}} --type "{{TYPE}}"`.
   Replace `{{NUMBER}}` with the issue number, and keep a two-word type name inside the quotes. The command prints the
   issue's address. Until step 6 deletes the labels, the epic rules also recognise an epic by its epic label; after
   that, they do not recognise an untyped epic.
3. Check every filing route the repository runs besides `to-tickets`. These are its scheduled routines, including
   the documentation sweep, its day-after triage and the weekly retro, and any other automation that files issues.
   These routes file with labels, so adapt each to file with `--type` or stop it before step 5.
4. Check every reader that depends on the kind labels, such as a dashboard that groups issues by label. Adapt it to
   read the type or stop it before step 5. Once step 6 removes the labels, a reader still using them shows no kind.
5. Add the map. Where the project declares its kinds in `.agents/card-kinds.json`, add it there as `types`. A
   project a home coordinates declares its kinds in that file, in this pull request if it does not yet, because the
   home reads only that file and never the export. Otherwise export `KIND_TYPES` from
   `scripts/lib/board-config.mjs`. Either way keep `KIND_LABELS`, which then names the labels an issue must not
   carry. The map has exactly the keys `epic`, `feature`, `task`, `bug` and `docs`, each with a unique,
   non-empty type name:

   ```js title="scripts/lib/board-config.mjs"
   export const KIND_TYPES = { epic: 'Epic', feature: 'Feature', task: 'Task', bug: 'Bug', docs: 'Documentation' };
   ```

   With the map, the board tools read each issue's kind from its type. Then edit
   [docs/ISSUE-TRACKER.md](ISSUE-TRACKER.md) to say that issues carry a native type.
6. Once every issue carries its type, delete the kind labels. Deleting a label removes it from every issue.

## Confirm the change

Every issue, closed ones included, carries its type, and the kind labels are gone. If something fails, find what you
see in this table:

| What you see | Cause and fix |
|---|---|
| The board tools refuse `KIND_TYPES` before they make a request | The board's owner is not an organisation |
| The epic rules no longer recognise an epic | It has no type: set it as step 2 says |
| A dashboard or other reader shows no kind | It still reads the labels step 6 removed: adapt it as step 4 says |

## Next steps

- [Check an install](INSTALL-CHECK.md) explains each category of the report and each exit code.
- [Update to a named release](INSTALL-UPDATE.md) moves your install to a later release.
