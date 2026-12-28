# Workflow-health assessment

This file is part of the `resume` skill: a section number or quoted heading in it names a section of
[its SKILL.md](../SKILL.md).

## 4. Plan: workflow-health assessment

- **Workflow-health assessment.** Intake does not measure tooling growth. When the owner asks for a workflow-health
  assessment, report in one line, with no threshold, the size of the workflow tooling (scripts, tools and hooks, their
  tests counted apart) and its time-limit declarations, each a test or suite setting its own time limit on one line,
  at the fetched `origin/main` commit and at the newest `main` commit at least 30 days old,
  `git rev-list -1 --before=30.days.ago origin/main`. For each of the two commits `<rev>`, size prints tooling files,
  tooling lines, test files and test lines:
  `git grep -c -e '^' <rev> -- scripts tools .claude/hooks .codex/hooks .githooks | awk -F: '{ if ($(NF-1) ~ /\.test\./) { tf++; tl+=$NF } else { f++; l+=$NF } } END { print f+0, l+0, tf+0, tl+0 }'`
  and the declaration count is
  `git grep -c -E 'test\.setTimeout\(|test\.slow\(|[Ii]nfo(\(\))?\.(setTimeout|slow)\(|describe\.configure\(\{[^}]*timeout|^[[:space:]]*(test|it|describe)\([^;]*\{[[:space:]]*timeout:' <rev> -- tests scripts tools | awk -F: '{ s+=$NF } END { print s+0 }'`.
  A directory absent from a tree counts zero. When `rev-list` prints nothing or `git cat-file -e <rev>` fails, that
  commit's half is reported unavailable, never as zero.
