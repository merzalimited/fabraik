@AGENTS.md

## Claude Code

- Skills, first-party and vendored upstream alike, are invoked as `/<name>`.
- When the owner asks for a screenshot, display it inline in chat; a subagent cannot.
- In a job worktree each shell call is one plain command, run from the worktree with no `git -C`, `--git-dir` or
  leading `cd`. Claude Code's worktree check reads the letters `git` anywhere in a command, `github` and file paths
  included, as a git command it must verify.
- Write text you author, such as a plan, a note or a pull request or comment body, with the Write tool, never a shell
  heredoc, and pass a body to `gh` with `--body-file`; a procedure a skill or charter names that captures a command's
  output to a file keeps its own form. Run a git sequence as separate plain calls. A scratch script never contains
  `git` or `gh`, because a command inside a script is hidden from the git guard; the one exception is the `tester`
  seat's script in its private clone folder, which its charter governs.
