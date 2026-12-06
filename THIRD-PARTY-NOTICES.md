# Third-party notices

The root [Apache License 2.0](LICENSE) applies to first-party Fabraik in the public distribution.
[Fabraik's copyright notice](COPYRIGHT) identifies its copyright holder. Private customer agreements are separate.

Fabraik bundles skills and one library from the sources listed here. Each upstream licence applies to its own
material. Vendored trees under `.agents/upstream/` retain their licence and credit files.

| Upstream and pinned source | Bundled material | Retained licence and credit |
|---|---|---|
| [mattpocock/skills at 24fe0ef](https://github.com/mattpocock/skills/tree/24fe0ef7737efae15c87225755e9f6f5965e4888) | Skills, including `pr` | [MIT licence](.agents/upstream/mattpocock-skills/LICENSE), Copyright (c) 2026 Matt Pocock; [`pr` credits](.agents/upstream/mattpocock-skills/pr/CREDITS.md) attribute the summary visuals and placement guidance to Dex Horthy's HumanLayer `show-me` skill. The [installed credit](.agents/skills/pr/CREDITS.md) and [Claude copy](.claude/skills/pr/CREDITS.md) retain that attribution. |
| [humanlayer/skills at 4d69d20](https://github.com/humanlayer/skills/tree/4d69d20f6e9b57b4fcf0d501ccfb1be961f0f329) | `show-me` guidance credited in the vendored `pr` skill | [MIT licence](.agents/upstream/humanlayer-skills/LICENSE), Copyright (c) 2026 HumanLayer. |
| [anthropics/claude-plugins-official at 44490cc](https://github.com/anthropics/claude-plugins-official/tree/44490cccaf6d9f82fdeec9416fbf7c9bd72575dc) | `frontend-design` | [Apache License 2.0](.agents/upstream/anthropics-claude-plugins-official/frontend-design/LICENSE.txt) |
| [anthropics/knowledge-work-plugins at 2d6f7e2](https://github.com/anthropics/knowledge-work-plugins/tree/2d6f7e22dd25593f0f748010430ef86f19659735) | `accessibility-review` | [Repository-root Apache License 2.0](.agents/upstream/anthropics-knowledge-work-plugins/LICENSE) |
| [smol-toml 1.9.1 on npm](https://www.npmjs.com/package/smol-toml/v/1.9.1), from [squirrelchat/smol-toml](https://github.com/squirrelchat/smol-toml) | The TOML parser's CommonJS build, `dist/index.cjs`, which closeout cleanup loads to read Codex's settings | [BSD 3-Clause licence](.agents/upstream/squirrelchat-smol-toml/LICENSE), Copyright (c) Squirrel Chat et al., All rights reserved. |

## Notices by distribution path

| Path | Licence, copyright and credit files it carries |
|---|---|
| Complete source checkout | Root `LICENSE`, `COPYRIGHT` and `THIRD-PARTY-NOTICES.md`, all the upstream files listed here and their installed copies. |
| `fabraik-release.json` | All five upstream licence files listed here, the vendored `pr` credit and the `.agents/skills/` and `.claude/skills/` copies of the `frontend-design` licence and `pr` credit. The [knowledge-work-plugins licence](.agents/upstream/anthropics-knowledge-work-plugins/LICENSE) contains the full Apache 2.0 text, byte for byte with root `LICENSE`. The three root files stay in the source checkout. |
| Installed or updated workflow | The upstream licence and credit files from the manifest. The installed `.agents/skills/` copies keep their accompanying files. The matching `.claude/skills/` copies accompany a Claude Code install. The three root files stay in the source checkout. |
| Standalone `docs TAG` extraction | The [fixed docs builder file set](scripts/lib/fabraik-docs.mjs) has no licence, copyright or credit file. |

For a public release, use the [matching tagged checkout](docs/INSTALL-WORKFLOW.md#2-obtain-the-fixed-distribution)
to read the root licence and notices. Before public publication, confirm how the release asset, installed workflow and
standalone extraction meet their notice obligations. The standalone extraction's notice coverage still needs that review.

- [The runtime guide](workflow/AI-WORKFLOW-runtimes.md#how-it-works) describes the pinned trees and installed copies.
- [Public publication](docs/INSTALL-RELEASE-REFERENCE.md#public-publication) gives the operator's release checks.
