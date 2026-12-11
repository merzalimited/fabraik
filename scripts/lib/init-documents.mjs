// init-documents.mjs — the documents `fabraik init` writes for the customer, each a pure function returning its text.
//
// A starter is a short page: its title, STARTER_MARKER, one sentence saying it is a starter, and the headings the
// installed workflow reads, each with a prompt that begins "Starter:". A file is still blank while it holds the marker.
// The index, the pointer page and the no-interface page are true as written, so they carry no marker. The one rule
// copied in as if written by the customer is the trust perimeter in the Surfaces table of manualTail(), so a blank
// row never lets a change to the installed guards through at a light review tier.

import { lstatSync } from 'node:fs';
import { join, posix } from 'node:path';
import { KIND_LABELS, ROUTING_OPTIONS } from './board-config.mjs';

export const STARTER_MARKER = '<!-- fabraik-starter:blank -->';

const text = (lines) => `${lines.join('\n')}\n`;

const SWEEP_SURFACES = ", the documentation sweep and triage manuals' scope table, landing rule, stop rules and permitted-actions lists";

export function manualTail({ docSweep } = /** @type {{ docSweep?: boolean }} */ ({})) {
  return text([
    '## Product',
    '',
    STARTER_MARKER,
    'Everything below the shared workflow section is starter text written by `fabraik init`. Replace each line',
    'that begins "Starter:" with what is true of this project, then delete this note and the marker line above it.',
    '',
    'Starter: what this project is and who it is for, in two or three sentences.',
    '',
    '## Hard constraints',
    '',
    '- A guard keeps its outcome as guarantee 1 defines it: a change that lets through what a guard must refuse is',
    '  a sign-off change with a named test.',
    '- A shared workflow file, one that `.agents/factory-manifest.json` lists, is never edited here: its change is',
    '  made in the canonical repository and arrives whole.',
    '- Starter: the rules of this project that no change may break, each with the test or hook that enforces it.',
    '',
    '## Architecture seams',
    '',
    'Starter: the boundaries a change must not cross without a plan: the modules, the data stores, the external',
    'services.',
    '',
    '## Surfaces',
    '',
    '| Surface | This project |',
    '|---|---|',
    '| plan-first | The trust perimeter of the installed workflow. Starter: the parts of the product a change must plan before touching |',
    '| owner-directed | Starter: none named yet |',
    '| sign-off | The trust perimeter of the installed workflow |',
    '| security review | The trust perimeter of the installed workflow: the git guards and runtime hooks, the permission allow list, workflow triggers and token permissions, the manifest and its fingerprints, secret custody' + (docSweep ? SWEEP_SURFACES : '') + '; the guide: [Guard and capability activation](.agents/skills/shared-files/SKILL.md#guard-and-capability-activation). Starter: the security surfaces of the product |',
    '| hard to undo | A GitHub setting or ruleset; a secret once it has reached a commit, a pull request, a log or a URL. Starter: releases, data migrations and anything else a later commit cannot put right |',
    '| wide reach | This file outside its shared section, this table included; `.agents/REPOSITORY.md`; the shared workflow files. Starter: the widely read files of the product |',
    '',
    'The standing security guarantees, in order of blast radius:',
    '',
    '1. **Guard outcomes**: a boundary, which an agent cannot reword its way past, refuses all it refuses: a ruleset',
    '   or required check, install and release fingerprints, the push gate on the remote\'s `main`, and a rule bounding',
    '   a command the permission list runs unprompted. Any other hook or permission rule is an accident-catcher: it',
    '   refuses the plainly written forms of the harm it names, and a spelling it does not read is a known limit, one',
    '   line in its comment, never a finding or a reason to parse more. These harms stay strict: overwriting or deleting',
    '   `main`, merging without required checks, losing uncommitted work, rewriting history, a leaked secret, a',
    '   corrupted release. Letting through what a guard must refuse is a finding unless the owner approved it.',
    '2. **Secret custody**: no token or credential in the repository or a URL.',
  ]);
}

const WEB_VERIFICATION = 'Starter: a changed interaction is driven in a browser with Playwright and a current screenshot displayed inline, under [AGENTS.md](../AGENTS.md#review-and-visual-verification). Name the command that starts the preview and the command that runs the browser. Generate this repository\'s verification skill and feature map with [create-verification-skill](skills/create-verification-skill/SKILL.md), drive every feature page, and name the skill here.';
const CODEX_BROWSER_SENTENCE = 'Codex prompts before a browser run through `.codex/rules/playwright.rules`.';
const OTHER_INTERFACE_VERIFICATION = 'Starter: say how a changed screen is driven and how its screenshot is taken. No browser guidance is installed, because the interface is not a web interface. Generate this repository\'s verification skill and feature map with [create-verification-skill](skills/create-verification-skill/SKILL.md), drive every feature page, and name the skill here.';
const NO_INTERFACE_VERIFICATION = 'None: this project has no user interface.';

function visualVerification({ userInterface, webInterface, runtimes }) {
  if (!userInterface) return NO_INTERFACE_VERIFICATION;
  if (!webInterface) return OTHER_INTERFACE_VERIFICATION;
  return runtimes.includes('codex') ? `${WEB_VERIFICATION} ${CODEX_BROWSER_SENTENCE}` : WEB_VERIFICATION;
}

const SWEEP_ROUTINES = '| documentation routines | Starter: the settings file turns the documentation sweep on, and its manuals are `docs/DOC-SWEEP.md` and `docs/SWEEP-TRIAGE.md`. No routine runs until the owner creates the sweep and its day-after triage as weekly cloud routines, as each manual says under "Routine configuration"; name each routine\'s schedule and environment here, or "Inactive" until then |';

export function starterProfile(answers) {
  return text([
    `# ${answers.board.repository} repository profile`,
    '',
    STARTER_MARKER,
    'Starter page written by `fabraik init`: what is true of this repository alone. `AGENTS.md` holds the rules',
    'every session needs and points here; skills and seats read the Conventions table below by row name. Replace',
    'each line that begins "Starter:", then delete this note and the marker line above it.',
    '',
    '## Product',
    '',
    'Starter: what the product is, and which folders hold it.',
    '',
    '## Architecture seams',
    '',
    'The facts of this repository live outside the shared workflow files: `scripts/lib/board-config.mjs` (board),',
    'the constants in `scripts/lib/doc-lint.mjs` (document lint policy) and `package.json` (commands). Starter: the',
    'seams of the product itself.',
    '',
    'If present, `scripts/gates/pre-push-main` and any helper it invokes are customer-owned files outside',
    'the shared manifest. Their presence and content govern direct pushes to `main`; the installation answer',
    'does not establish the route. An absent gate refuses it, and declining the default preserves an existing gate.',
    'Starter: inspect any gate and helper and describe their actual policy, exclusions and GitHub bypass requirements.',
    '',
    '## Grounding',
    '',
    'Starter: the authorities a plan reads before it proposes a change: the framework and provider documentation',
    'this product is built on, and any settled research `docs/README.md` indexes.',
    '',
    '## Conventions',
    '',
    '| Convention | This project |',
    '|---|---|',
    '| generated artifacts | The shared workflow files `.agents/factory-manifest.json` lists, which an install or release update writes and no job edits. Starter: the generated files of the product and the command that regenerates each |',
    `| visual verification | ${visualVerification(answers)} |`,
    '| fixtures | Starter: where test fixtures live, or "None" |',
    answers.docSweep ? SWEEP_ROUTINES : '| documentation routines | Inactive: the settings file turns the documentation sweep off and no routine is scheduled |',
    '| before ready | Starter: the step a session takes just before a pull request is marked ready, or "None" |',
  ]);
}

export function starterGlossary() {
  return text([
    '# Glossary',
    '',
    STARTER_MARKER,
    'Starter page written by `fabraik init`: one line per term this project uses with a fixed meaning, so plans,',
    'code and reviews use the same word for the same thing. Add the terms, then delete this note and the marker',
    'line above it.',
    '',
    '## Language',
    '',
    'Starter: a term, what it means here, and the word it replaces.',
  ]);
}

const SWEEP_INDEX_ROWS = [
  '| [ARCHITECTURE.md](ARCHITECTURE.md) | explanation | How this project is built: its goals, context, parts, interfaces and decisions. |',
  '| [TOURS.md](TOURS.md) | explanation | Plain-language walks through what the project does, step by step. |',
  '| [DIAGRAMS.md](DIAGRAMS.md) | explanation | The project\'s diagrams, each with its text equivalent. |',
  '| [DOCUMENTATION-STANDARD.md](DOCUMENTATION-STANDARD.md) | instruction | How human-facing documentation is written and reviewed here. |',
  '| [DOC-SWEEP.md](DOC-SWEEP.md) | instruction | The manual the weekly documentation sweep routine follows. |',
  '| [SWEEP-TRIAGE.md](SWEEP-TRIAGE.md) | instruction | The manual the day-after triage routine follows. |',
];

// The five packs in their fixed order, each with the work before which a session reads its page.
export const PACKS = Object.freeze([
  ['cli-infra', 'work on a command-line tool, a script or infrastructure automation'],
  ['ui-web', 'work on the web interface'],
  ['api-data', 'work on an API, a data store, a migration or a payment flow'],
  ['typescript', 'writing or changing TypeScript or JavaScript'],
  ['python', 'writing or changing Python'],
].map(([name, trigger]) => Object.freeze({ name, trigger })));

const MARKDOWN_INDEX_ROW = '| [MARKDOWN-CARDS.md](MARKDOWN-CARDS.md) | instruction | How a Markdown card is written and what each card step becomes where cards are files. |';
const LINEAR_INDEX_ROW = '| [LINEAR-CARDS.md](LINEAR-CARDS.md) | instruction | How cards live in a Linear team and what each card step becomes there. |';
const JIRA_INDEX_ROW = '| [JIRA-CARDS.md](JIRA-CARDS.md) | instruction | How cards live in a Jira project and what each card step becomes there. |';
const AZURE_INDEX_ROW = '| [AZURE-CARDS.md](AZURE-CARDS.md) | instruction | How cards live in an Azure Boards project and what each card step becomes there. |';

export function starterIndex(answers) {
  const designSystem = answers.userInterface ? 'How the user interface is built.' : 'Records that this project has no user interface.';
  return text([
    '# Document index',
    '',
    'One line per document, so a reader or agent can find the right one without opening several.',
    '',
    'Kinds: **explanation** describes the system as built; **instruction** tells an agent what to do; **record**',
    'captures a decision or measurement.',
    '',
    '| Document | Kind | What it is |',
    '|---|---|---|',
    '| [AGENTS.md](../AGENTS.md) | instruction | The index every agent loads: the shared workflow section, then the product, constraints, seams and surfaces of this project. |',
    '| [.agents/REPOSITORY.md](../.agents/REPOSITORY.md) | instruction | The profile of this repository: its product, where its own facts live, its grounding authorities and its Conventions table. |',
    '| [GLOSSARY.md](../GLOSSARY.md) | instruction | The terms this project uses with a fixed meaning. |',
    '| [CODING-STANDARDS.md](CODING-STANDARDS.md) | instruction | How first-party code is written; whatever it holds, it keeps at least: edits limited to code being written or next touched, comments that keep the reason for a choice, and refusals narrowed to the harm they name. |',
    '| [TESTING-STRATEGY.md](TESTING-STRATEGY.md) | instruction | The evidence every claim needs; whatever it holds, it keeps at least: an evidence route per kind of claim with its Ceiling, what its observer does not prove, and no test-count or coverage target. |',
    `| [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md) | instruction | ${designSystem} |`,
    '| [ISSUE-TRACKER.md](ISSUE-TRACKER.md) | instruction | The tracker, the board and the triage vocabulary. |',
    ...(answers.board.tracker === 'markdown' ? [MARKDOWN_INDEX_ROW] : []),
    ...(answers.board.tracker === 'linear' ? [LINEAR_INDEX_ROW] : []),
    ...(answers.board.tracker === 'jira' ? [JIRA_INDEX_ROW] : []),
    ...(answers.board.tracker === 'azure' ? [AZURE_INDEX_ROW] : []),
    ...(answers.docSweep ? SWEEP_INDEX_ROWS : []),
    ...PACKS.filter(({ name }) => answers.packs?.includes(name)).map(({ name, trigger }) => `| [packs/${name}.md](packs/${name}.md) | instruction | Read before ${trigger}. |`),
  ]);
}

// The shape the standards pages and the format pages share; `sections` are [heading, prompt] pairs.
function standardsPage(title, reader, sections) {
  return text([
    `# ${title}`,
    '',
    STARTER_MARKER,
    `Starter page written by \`fabraik init\`. ${reader}. Fill each section, then delete this note and the marker line above it.`,
    ...sections.flatMap(([heading, prompt]) => ['', `## ${heading}`, '', prompt]),
  ]);
}

export function starterCodingStandards() {
  return standardsPage('Coding standards', 'Every seat that plans, builds or reviews code reads this page before it starts, so an empty section means the seats work without that rule', [
    ['Naming', 'Starter: the names this codebase uses for its main concepts, and the rules new names follow.'],
    ['Structure', 'Starter: where each kind of code lives, what belongs in one module, and how new code matches the idioms and comment density around it.'],
    ['Boundaries and errors', 'Starter: where untrusted input is validated, and how a failure is reported.'],
    ['Scope of these rules', 'Starter: these rules apply to code being written or next touched, never as a reason for a repository-wide rename, comment or restructuring campaign.'],
    ['Comments', 'Starter: what a comment keeps, such as the reason for a non-obvious choice, and what it never holds, such as a restatement of the code beside it or its history.'],
    ['Refusals', 'Starter: how a new refusal, whether a check, a hook or a "never" rule, names the harm it prevents and refuses only the narrowest thing that causes it.'],
    ['Dead code and scope', 'Starter: what a change may and may not leave behind.'],
    ['Design quality', 'Starter: how a design is chosen here, for example that the more robust option wins over one that only saves effort, within the scope asked, and that this governs product design, not how much test tooling is built.'],
    ['Test economics', 'Starter: what a new or extended test or tool may cost to run and keep, and how a plan states that cost.'],
  ]);
}

export function starterTestingStrategy() {
  return standardsPage('Testing strategy', 'The plan, the build and the review take the evidence each claim needs from this page', [
    ['Construction modes', 'Starter: use the evidence-admission proposal in .agents/skills/fabraik-setup/SKILL.md, section 2, to settle strict-tdd, evidence-required and preservation here with explicit owner confirmation, preserving this customer-owned authority and stricter local requirements.'],
    ['Evidence', 'Starter: complete the independent expectations, qualifying red, discrimination and alternative evidence choices from that same fabraik-setup proposal, using the actual observers and commands of this repository.'],
    ['Evidence routes', 'Starter: one row per kind of claim, naming the cheapest observer that can catch its failure and, in the Ceiling column, what that observer does not prove. Test count and coverage percentage are not targets.\n\n| Claim | Cheapest observer | Ceiling |\n|---|---|---|\n| Starter: a kind of claim | Starter: its observer | Starter: what it does not prove |'],
    ['Which suites run where', 'Starter: each test suite, the command that runs it, and whether it runs before a commit, before a push or in continuous integration. ' +
      'Then fill the table below with one row per convergence check, naming the changed paths that make it run again on a commit added after convergence; ' +
      '`.agents/skills/fabraik-setup/SKILL.md`, section 2, proposes its rows for owner confirmation.\n\n' +
      '| Convergence check | What reruns it |\n|---|---|\n| Starter: a check command | Starter: the paths that rerun it |'],
  ]);
}

export function starterDesignSystem() {
  return standardsPage('Design system', 'Interface work is planned, built and reviewed against this page', [
    ['Tokens', 'Starter: which values are tokens (colour, spacing, type, radius, motion), and the file each lives in.'],
    ['Tolerated literals', 'Starter: the raw values allowed outside the tokens, and why.'],
    ['Component patterns', 'Starter: the patterns new work reuses, each with the file that implements it.'],
  ]);
}

export function starterArchitecture() {
  return standardsPage('Architecture', 'It explains how this project is built, for a reader who has not read the code, and is written to `docs/DOCUMENTATION-STANDARD.md`', [
    ['Goals and constraints', 'Starter: what the system is for, who uses it, and the constraints every change keeps.'],
    ['Context', 'Starter: the people and outside systems this project exchanges data or control with, and what crosses each boundary.'],
    ['Parts and interfaces', 'Starter: the main parts, what each owns, and the significant interfaces between them with their inputs, outputs and failure states.'],
    ['Runtime scenarios', 'Starter: the one or two flows a reader most needs, step by step, each with its diagram on the diagram page.'],
    ['Deployment', 'Starter: where the system runs and what is deployed where, or why that question does not apply.'],
    ['Decisions, risks and gaps', 'Starter: the accepted decisions that shape the design, the known risks, and each question the sources cannot yet answer, with its consequence.'],
  ]);
}

export function starterTours() {
  return standardsPage('Tours', 'Each tour walks a newcomer through one thing the project does, in plain language, with each step tied to the source that does it, and is written to `docs/DOCUMENTATION-STANDARD.md`', [
    ['First tour', 'Starter: one task done with this project, from a known starting state to its outcome, each step naming the file or command that does it and what the reader sees; say whether the example is real or hypothetical.'],
    ['More tours', 'Starter: one section per further tour, or "None yet".'],
  ]);
}

export function starterDiagrams() {
  return standardsPage('Diagrams', 'Each diagram shows what prose alone obscures, is drawn as a Mermaid block the repository host renders, and has its text equivalent beneath it, written to `docs/DOCUMENTATION-STANDARD.md`', [
    ['System context', 'Starter: the project, the people who use it and the outside systems it talks to, every relationship labelled, followed by one line per relationship.'],
    ['Containers', 'Starter: the deployable parts and data stores, each relationship labelled with what crosses it, followed by one line per relationship, or "Not needed" with the reason.'],
    ['Runtime sequence', 'Starter: the architecture page\'s main runtime scenario as a sequence diagram, followed by its messages in order.'],
  ]);
}

// The three format pages the documentation sweep keeps, each with its starter, written where the answers turn it on.
export const FORMAT_DOCUMENTS = [
  { path: 'docs/ARCHITECTURE.md', starter: starterArchitecture },
  { path: 'docs/TOURS.md', starter: starterTours },
  { path: 'docs/DIAGRAMS.md', starter: starterDiagrams },
];
export const FORMAT_PAGES = FORMAT_DOCUMENTS.map(({ path }) => path);

const STARTERS = ['AGENTS.md', '.agents/REPOSITORY.md', 'GLOSSARY.md', 'docs/ISSUE-TRACKER.md', 'docs/CODING-STANDARDS.md', 'docs/TESTING-STRATEGY.md', 'docs/DESIGN-SYSTEM.md'];

function hasEntryOrUninspectable(root, path) {
  try { return lstatSync(join(root, path), { throwIfNoEntry: false }) !== undefined; } catch { return true; }
}

// The pages a repository may hold as blank starters: `fabraik check` reports those still holding STARTER_MARKER and the
// install's next steps name the same ones. A format page is judged only where the sweep is on and the page has an entry at its path or cannot be inspected, so a dangling link or an unreadable parent is reported under its own path rather than skipped: init writes the pages only on a yes, and an adopter that runs its own sweep may have none.
export function starterPages(root, docSweep) {
  return docSweep ? [...STARTERS, ...FORMAT_PAGES.filter(hasEntryOrUninspectable.bind(null, root))] : STARTERS;
}

export function noInterfacePage() {
  return text([
    '# Design system',
    '',
    'This project has no user interface, so this page governs nothing. The design system lines of the shared',
    'workflow apply only where a project has one. If the project gains a user interface, replace this page with',
    'its design system: the tokens, the tolerated literals and the component patterns.',
  ]);
}

export function pointerPage(title, fixedPath, linkedPath) {
  return text([
    `# ${title}`,
    '',
    `The authority for this is [${linkedPath}](${posix.relative(posix.dirname(fixedPath), linkedPath)}). The shared workflow reads the path of this page,`,
    'so this page only points there.',
  ]);
}

export function starterTracker(board, configuration) {
  const tracker = board.tracker ?? 'github';
  const labels = Object.values(KIND_LABELS).map((label) => `\`${label}\``);
  const kinds = Object.keys(KIND_LABELS).map((kind) => `\`${kind}\``);
  const trackerLines = {
    markdown: [
      'Cards are Markdown files, one per card at `.agents/cards/<N>.md`, read with `node scripts/board.mjs`. Pull requests,',
      `checks and merges still live on GitHub in \`${board.owner}/${board.repository}\`. \`scripts/lib/board-config.mjs\` holds the owner,`,
      'the repository, the Status columns and the Workstream options. [docs/MARKDOWN-CARDS.md](MARKDOWN-CARDS.md) says how a card',
      'is written and what each card step becomes.',
    ],
    linear: [
      `Cards are issues of the Linear team \`${board.team}\`, read with \`node scripts/board.mjs\`. Pull requests, checks and merges`,
      `still live on GitHub in \`${board.owner}/${board.repository}\`. \`scripts/lib/board-config.mjs\` holds the team key and the Linear state`,
      'each Status column maps to. [docs/LINEAR-CARDS.md](LINEAR-CARDS.md) says how the team is set up and what each card step',
      'becomes.',
    ],
    jira: [
      `Cards are issues of Jira project \`${board.jira?.project}\` at \`${board.jira?.site}\`, read with \`node scripts/board.mjs\`.`,
      `Pull requests, checks and merges still live on GitHub in \`${board.owner}/${board.repository}\`.`,
      '`scripts/lib/board-config.mjs` holds the project and native status, issue-type and blocking-link mappings.',
      '[docs/JIRA-CARDS.md](JIRA-CARDS.md) owns project setup and the native commands for each card step.',
    ],
    azure: [
      `Cards are Azure Boards work items of project \`${board.azure?.project}\` in organization \`${board.azure?.organization}\`, read with \`node scripts/board.mjs\`.`,
      `Pull requests, checks and merges still live on GitHub in \`${board.owner}/${board.repository}\`.`,
      '`scripts/lib/board-config.mjs` holds the existing project UUID and native work item type and state mappings.',
      '[docs/AZURE-CARDS.md](AZURE-CARDS.md) owns project setup and the native commands for each card step.',
    ],
    github: [
      `Issues live in GitHub Issues of \`${board.owner}/${board.repository}\`. Planned work is the cards of GitHub Project ${board.project}`,
      `under \`${board.owner}\`, read with \`node scripts/board.mjs\`. \`scripts/lib/board-config.mjs\` holds the owner, the`,
      'project number, the Status columns and the Workstream options.',
    ],
  };
  const labelLines = {
    markdown: [
      `The board tools record the kind of a card in its \`Kind:\` line, one of ${kinds.slice(0, -1).join(', ')}, ${kinds.at(-1)}.`,
      'Starter: any triage labels of your own.',
    ],
    linear: [
      `The board tools record the kind of a card with these labels, kept in the Linear team: ${labels.slice(0, -1).join(', ')},`,
      `${labels.at(-1)}. Create them once in the labels of the team. Starter: any triage labels of your own.`,
    ],
    jira: [
      '`KIND_LABELS` records each card kind with one label, paired with its native issue type in `JIRA_CONFIG`.',
      'Use the configured project mappings as [docs/JIRA-CARDS.md](JIRA-CARDS.md) describes.',
      'Starter: any triage labels of your own.',
    ],
    azure: [
      '`KIND_LABELS` records each card kind with one native tag, paired with its work item type in `AZURE_CONFIG`.',
      'Use the configured project mappings as [docs/AZURE-CARDS.md](AZURE-CARDS.md) describes.',
      'Starter: any triage labels of your own.',
    ],
    github: [
      `The board tools record the kind of an issue with these labels: ${labels.slice(0, -1).join(', ')},`,
      `${labels.at(-1)}. \`epic\` and \`task\` are not GitHub defaults, so create them once in the label settings of the`,
      'repository. Starter: any triage labels of your own.',
    ],
  };
  const configured = tracker === 'github' && configuration !== undefined;
  if (configured) {
    trackerLines.github = [
      `Issues live in GitHub Issues of \`${board.owner}/${board.repository}\`, read with \`node scripts/board.mjs\`.`,
      '`scripts/lib/board-config.mjs` is the authority for the owner, project number, Status columns, routing and parked lane.',
      '`PARKED_LANE`, when present, excludes matching cards from picking while keeping their Status.',
    ];
    labelLines.github = [
      '`KIND_LABELS` in `scripts/lib/board-config.mjs` maps issue kinds to their actual GitHub labels.',
      'The epic kind uses `KIND_LABELS.epic`. Create any missing configured labels in the repository label settings.',
      'Starter: any triage labels of your own.',
    ];
  }
  return text([
    '# Issue tracker',
    '',
    STARTER_MARKER,
    'Starter page written by `fabraik init`: the tracker and triage vocabulary the workflow skills expect. Replace',
    'each line that begins "Starter:", then delete this note and the marker line above it.',
    '',
    '## The tracker',
    '',
    ...trackerLines[tracker],
    '',
    // Linear, Jira, Azure and explicitly unrouted GitHub boards have no routing field to describe.
    ...(tracker === 'linear' || tracker === 'jira' || tracker === 'azure' || (configured && configuration.routingField === null) ? [] : [
      '## Workstream convention',
      '',
      `Starter: which kind of work goes to each Workstream option: ${ROUTING_OPTIONS.join(', ')}.`,
      '',
    ]),
    '## Issue body sections',
    '',
    'Starter: the sections every issue body carries, such as the outcome, the acceptance criteria and the',
    'documentation impact.',
    '',
    '## Triage labels',
    '',
    ...labelLines[tracker],
    '',
    '## When a skill says "publish to the issue tracker"',
    '',
    ...(configured ? [
      configuration.routingField === null
        ? '`node scripts/board-add.mjs <issue#> <Status>` adds an issue to the board.'
        : '`node scripts/board-add.mjs <issue#> <Status> <routing option>` adds an issue to the board.',
      '',
    ] : []),
    ...(tracker === 'jira' ? [
      '`node scripts/jira-card.mjs create` files a card; [docs/JIRA-CARDS.md](JIRA-CARDS.md) lists the required arguments and recovery steps.',
    ] : tracker === 'azure' ? [
      '`node scripts/azure-card.mjs create` files a card; [docs/AZURE-CARDS.md](AZURE-CARDS.md) lists the required arguments and recovery steps.',
    ] : ['Starter: the command or steps that file an issue here and add it to the board.']),
  ]);
}
