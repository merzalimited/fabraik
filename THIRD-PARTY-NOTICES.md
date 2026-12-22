# Third-party notices

The root [Apache License 2.0](LICENSE) applies to first-party Fabraik in the public distribution.
[Fabraik's copyright notice](COPYRIGHT) identifies its copyright holder. Private customer agreements are separate.

Fabraik bundles skills, a library and adapted themes from the sources listed here. Each upstream licence applies to its own
material. Vendored trees under `.agents/upstream/` retain their licence and credit files.

| Upstream and pinned source | Bundled material | Retained licence and credit |
|---|---|---|
| [mattpocock/skills at 24fe0ef](https://github.com/mattpocock/skills/tree/24fe0ef7737efae15c87225755e9f6f5965e4888) | Skills, including `pr` | [MIT licence](src/.agents/upstream/mattpocock-skills/LICENSE), Copyright (c) 2026 Matt Pocock; [`pr` credits](src/.agents/upstream/mattpocock-skills/pr/CREDITS.md) attribute the summary visuals and placement guidance to Dex Horthy's HumanLayer `show-me` skill. The [installed credit](src/.agents/skills/pr/CREDITS.md) and [Claude copy](src/.agents/skills/pr/CREDITS.md) retain that attribution. |
| [humanlayer/skills at 4d69d20](https://github.com/humanlayer/skills/tree/4d69d20f6e9b57b4fcf0d501ccfb1be961f0f329) | `show-me` guidance credited in the vendored `pr` skill | [MIT licence](src/.agents/upstream/humanlayer-skills/LICENSE), Copyright (c) 2026 HumanLayer. |
| [anthropics/claude-plugins-official at 44490cc](https://github.com/anthropics/claude-plugins-official/tree/44490cccaf6d9f82fdeec9416fbf7c9bd72575dc) | `frontend-design` | [Apache License 2.0](src/.agents/upstream/anthropics-claude-plugins-official/frontend-design/LICENSE.txt) |
| [anthropics/knowledge-work-plugins at 2d6f7e2](https://github.com/anthropics/knowledge-work-plugins/tree/2d6f7e22dd25593f0f748010430ef86f19659735) | `accessibility-review` | [Repository-root Apache License 2.0](src/.agents/upstream/anthropics-knowledge-work-plugins/LICENSE) |
| [smol-toml 1.9.1 on npm](https://www.npmjs.com/package/smol-toml/v/1.9.1), from [squirrelchat/smol-toml](https://github.com/squirrelchat/smol-toml) | The TOML parser's CommonJS build, `dist/index.cjs`, which closeout cleanup loads to read Codex's settings | [BSD 3-Clause licence](src/.agents/upstream/squirrelchat-smol-toml/LICENSE), Copyright (c) Squirrel Chat et al., All rights reserved. |
| [prism-react-renderer 2.4.1 at 67c7fbc](https://github.com/FormidableLabs/prism-react-renderer/tree/67c7fbc1cd759fc12142470fc928a6fb3765f5df) | The adapted `vsLight` and `oceanicNext` themes in `docs-site/docusaurus.config.mjs` | [Upstream MIT licence](https://github.com/FormidableLabs/prism-react-renderer/blob/67c7fbc1cd759fc12142470fc928a6fb3765f5df/LICENSE); [exact shipped notice](src/.agents/licenses/fabraik/prism-react-renderer-2.4.1.LICENSE). |
| [cursor/plugins at c49b37a](https://github.com/cursor/plugins/tree/c49b37a2c0e7bede60a71ad7322e3f12c337a3da/pstack/skills/create-verification-skill) | `create-verification-skill`, adapted from pstack | [MIT licence](src/.agents/skills/create-verification-skill/LICENSE), Copyright (c) 2026 Lauren Tan. |

## Notices by distribution path

| Path | Licence, copyright and credit files it carries |
|---|---|
| Complete source checkout | Root `LICENSE`, `COPYRIGHT` and `THIRD-PARTY-NOTICES.md`, all the upstream files listed here and their installed copies, and the authored and installed Fabraik notice files. |
| `fabraik-release.json` | The manifest carries the Fabraik `LICENSE`, `COPYRIGHT`, pinned `prism-react-renderer` notice and scoped `.gitattributes` under `.agents/licenses/fabraik/`, alongside the six other upstream licences, vendored `pr` credit and the `.agents/skills/` and `.claude/skills/` copies of the `frontend-design` and `create-verification-skill` licences and `pr` credit. The [knowledge-work-plugins licence](src/.agents/upstream/anthropics-knowledge-work-plugins/LICENSE) contains the full Apache 2.0 text, byte for byte with root `LICENSE`. The three root files stay in the source checkout. |
| Installed or updated workflow | The manifest's Fabraik notice files under `.agents/licenses/fabraik/` and upstream licence and credit files. The installed `.agents/skills/` copies keep their accompanying files. The matching `.claude/skills/` copies accompany a Claude Code install. Customer root legal files remain their own. |
| Standalone `docs TAG` extraction | The version 2 builder carries `LICENSE`, `COPYRIGHT`, the pinned `prism-react-renderer` notice and its scoped `.gitattributes` in the versioned folder. Version 1 has no licence, copyright or credit file. |

For a public release, use the [matching tagged checkout](docs/INSTALL-WORKFLOW.md#2-obtain-the-fixed-distribution)
to read the root licence and notices. [Standalone setup](docs/INSTALL-DOCS-SITE.md#set-up-a-standalone-site) describes
extractor compatibility and the versioned file sets.

- [The runtime guide](workflow/AI-WORKFLOW-runtimes.md#how-it-works) describes the pinned trees and installed copies.
- [Public publication](docs/INSTALL-RELEASE-REFERENCE.md#public-publication) gives the operator's release checks.
