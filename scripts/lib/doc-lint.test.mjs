// doc-lint.test.mjs — mutation-proof unit tests for the doc-prose lint gate.
// Run: node --test scripts/lib/doc-lint.test.mjs   (or `npm run test:scripts`)
//
// Guards dangling paths, dead Markdown links, phantom manual citations,
// illegal disabled-skill invocations and advisory date-stamps through the
// detectors, the shared verdict and the command boundary.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  extractPathRefs,
  checkPathRefs,
  parseSkillMeta,
  findIllegalInvocations,
  findDateStamps,
  buildTrackedSet,
  pathExists,
  blankFencedBlocks,
  KNOWN_UNTRACKED,
  OPTIONAL_SEAMS,
  classifyDocLintPath,
  vendoredSkillNames,
} from './doc-lint.mjs';

import { docLintVerdict } from './doc-lint-verdict.mjs';
import { readSettingsHeader, treeSettings } from './runtimes.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('extractPathRefs: a known-root backtick token is extracted with its line number', () => {
  const md = 'See `docs/FIXTURES.md` for the fixtures and `workflow/AI-WORKFLOW.md` for the guide.';
  assert.deepEqual(extractPathRefs(md), [
    { path: 'docs/FIXTURES.md', line: 1 },
    { path: 'workflow/AI-WORKFLOW.md', line: 1 },
  ]);
});

test('extractPathRefs + checkPathRefs: a dangling ref (path that does not exist) IS caught', () => {
  const md = 'Read `docs/NOPE-does-not-exist.md` first.';
  const refs = extractPathRefs(md);
  const violations = checkPathRefs(refs, (p) => p === 'docs/FIXTURES.md'); // only this one "exists"
  assert.deepEqual(violations, [{ path: 'docs/NOPE-does-not-exist.md', line: 1 }]);
});

test('checkPathRefs: KEY mutation guard — a ref that DOES exist is never flagged', () => {
  const md = 'Read `docs/FIXTURES.md` first.';
  const refs = extractPathRefs(md);
  const violations = checkPathRefs(refs, (p) => p === 'docs/FIXTURES.md');
  assert.deepEqual(violations, []);
});

test('extractPathRefs: a line containing "(git history)" is skipped entirely', () => {
  const md = 'the deleted `REVIEW-csv-import.md` (git history) — read before re-running.';
  assert.deepEqual(extractPathRefs(md), []);
});

test('extractPathRefs: glob/placeholder tokens are legal prose, not refs', () => {
  const md = [
    'Everything else lives under `docs/**`.',
    'Ordered stage pieces: `src/script/NN-*.js`.',
  ].join('\n');
  assert.deepEqual(extractPathRefs(md), []);
});

test('extractPathRefs: a trailing " §N" section suffix is stripped before checking', () => {
  const md = 'See `docs/ADMIN.md §9` for the Workers detail.';
  assert.deepEqual(extractPathRefs(md), [{ path: 'docs/ADMIN.md', line: 1 }]);
});

test('extractPathRefs: a trailing ":NNN" line suffix is stripped before checking', () => {
  const md = 'The bug is at `scripts/lib/board.mjs:42`.';
  assert.deepEqual(extractPathRefs(md), [{ path: 'scripts/lib/board.mjs', line: 1 }]);
});

test('extractPathRefs: a bare root-level allowlisted file matches by exact name', () => {
  const md = 'Root allowlist includes `CLAUDE.md` and `package.json`.';
  assert.deepEqual(extractPathRefs(md), [
    { path: 'CLAUDE.md', line: 1 },
    { path: 'package.json', line: 1 },
  ]);
});

test('extractPathRefs + checkPathRefs: dangling Codex-root references are extracted and rejected', () => {
  const refs = extractPathRefs([
    'Read `AGENTS.md` first.',
    'Then use `.agents/skills/missing/SKILL.md`.',
    'The handoff lives at `.codex/agents/missing.toml`.',
  ].join('\n'));
  const violations = checkPathRefs(refs, () => false);
  assert.deepEqual(violations, [
    { path: 'AGENTS.md', line: 1 },
    { path: '.agents/skills/missing/SKILL.md', line: 2 },
    { path: '.codex/agents/missing.toml', line: 3 },
  ]);
});

test('classifyDocLintPath: Codex prose surfaces join path/date scans; a skill body also joins the invocation scan', () => {
  assert.deepEqual(classifyDocLintPath('AGENTS.md'), {
    pathRefs: true,
    dateStamps: true,
    illegalInvocations: false,
    skillMeta: false,
  });
  assert.deepEqual(classifyDocLintPath('.agents/REPOSITORY.md'), {
    pathRefs: true,
    dateStamps: true,
    illegalInvocations: false,
    skillMeta: false,
  });
  assert.deepEqual(classifyDocLintPath('.agents/skills/tdd/SKILL.md'), {
    pathRefs: true,
    dateStamps: true,
    illegalInvocations: true,
    skillMeta: true,
  });
  assert.deepEqual(classifyDocLintPath('.codex/agents/builder.toml'), {
    pathRefs: true,
    dateStamps: true,
    illegalInvocations: false,
    skillMeta: false,
  });
  assert.equal(classifyDocLintPath('.agents/skills/example/SKILL.md').illegalInvocations, true);
  assert.deepEqual(classifyDocLintPath('workflow/AI-WORKFLOW.md'), {
    pathRefs: true,
    dateStamps: false,
    illegalInvocations: false,
    skillMeta: false,
  });
});

test('classifyDocLintPath: Claude prose surfaces join the path and date scans only', () => {
  assert.deepEqual(classifyDocLintPath('CLAUDE.md'), {
    pathRefs: true,
    dateStamps: true,
    illegalInvocations: false,
    skillMeta: false,
  });
  for (const rel of ['.claude/rules/stats-and-metrics.md', '.claude/agents/reviewer.md']) {
    assert.deepEqual(classifyDocLintPath(rel), {
      pathRefs: true,
      dateStamps: true,
      illegalInvocations: false,
      skillMeta: false,
    });
  }
  // The retired commands directory and the .claude/skills copies classify as nothing: each copy's
  // source under .agents/skills/ is the one that is linted.
  for (const rel of ['.claude/commands/example.md', '.claude/skills/resume/SKILL.md', '.claude/skills/resume']) {
    assert.deepEqual(classifyDocLintPath(rel), {
      pathRefs: false,
      dateStamps: false,
      illegalInvocations: false,
      skillMeta: false,
    });
  }
});

test('classifyDocLintPath: a skill body joins every scan; its reference modules skip the invocation scan', () => {
  assert.deepEqual(classifyDocLintPath('.agents/skills/resume/SKILL.md'), {
    pathRefs: true,
    dateStamps: true,
    illegalInvocations: true,
    skillMeta: true,
  });
  assert.deepEqual(classifyDocLintPath('.agents/skills/resume/references/work-execution.md'), {
    pathRefs: true,
    dateStamps: true,
    illegalInvocations: false,
    skillMeta: false,
  });
  assert.deepEqual(classifyDocLintPath('.agents/skills/resume/notes.md'), {
    pathRefs: false,
    dateStamps: false,
    illegalInvocations: false,
    skillMeta: false,
  });
  assert.equal(classifyDocLintPath('.agents/skills/resume/references/future.txt').dateStamps, false);
});

test('classifyDocLintPath: a vendored upstream skill body feeds only the disabled-skill metadata, never a scan', () => {
  assert.deepEqual(classifyDocLintPath('.agents/upstream/mattpocock-skills/to-spec/SKILL.md'), {
    pathRefs: false,
    dateStamps: false,
    illegalInvocations: false,
    skillMeta: true,
  });
  // Only the skill body itself: its sibling modules and the licence classify as nothing.
  for (const rel of [
    '.agents/upstream/mattpocock-skills/codebase-design/DEEPENING.md',
    '.agents/upstream/mattpocock-skills/LICENSE',
    '.agents/upstream/mattpocock-skills/codebase-design/agents/openai.yaml',
  ]) {
    assert.deepEqual(classifyDocLintPath(rel), {
      pathRefs: false,
      dateStamps: false,
      illegalInvocations: false,
      skillMeta: false,
    });
  }
});

test('classifyDocLintPath: a vendored skill\'s copy under .agents/skills/ is classified like its upstream source', () => {
  const vendored = new Set(['grilling']);
  assert.deepEqual(classifyDocLintPath('.agents/skills/grilling/SKILL.md', vendored), {
    pathRefs: false,
    dateStamps: false,
    illegalInvocations: false,
    skillMeta: true,
  });
  // A first-party skill, and a vendored name with no set passed, keep the first-party classification.
  const firstParty = { pathRefs: true, dateStamps: true, illegalInvocations: true, skillMeta: true };
  assert.deepEqual(classifyDocLintPath('.agents/skills/resume/SKILL.md', vendored), firstParty);
  assert.deepEqual(classifyDocLintPath('.agents/skills/grilling/SKILL.md'), firstParty);
});

test('vendoredSkillNames: derives the Set of <name> from every upstream SKILL.md path, ignoring siblings and non-vendored skills', () => {
  const names = vendoredSkillNames([
    '.agents/upstream/src/grilling/SKILL.md',
    '.agents/upstream/src/grilling/other.md',
    '.agents/skills/resume/SKILL.md',
  ]);
  assert.deepEqual(names, new Set(['grilling']));
});

test('extractPathRefs: a backtick token with no known root is not a path ref', () => {
  const md = 'Use exactly: module, `interface`, `implementation`, depth.';
  assert.deepEqual(extractPathRefs(md), []);
});

// --- Tracked-set resolution (the PR #405 fix: existence is git-tracked-only, --
// --- never a filesystem check, so local and a fresh CI checkout agree) --------

test('buildTrackedSet: a tracked file resolves, and so does every directory prefix it implies', () => {
  const set = buildTrackedSet(['docs/archive/x.md', 'CLAUDE.md']);
  assert.ok(set.has('docs/archive/x.md'));
  assert.ok(set.has('docs/'));
  assert.ok(set.has('docs/archive/'));
  assert.ok(set.has('CLAUDE.md'));
  assert.ok(!set.has('docs/archive')); // no trailing slash — pathExists handles that variant, not the raw set
});

test('pathExists: a tracked file or tracked directory prefix (with or without trailing slash) resolves', () => {
  const set = buildTrackedSet(['docs/archive/x.md']);
  assert.equal(pathExists(set, 'docs/archive/x.md'), true);
  assert.equal(pathExists(set, 'docs/archive/'), true);
  assert.equal(pathExists(set, 'docs/archive'), true); // no trailing slash still resolves
});

test('pathExists: KEY mutation guard — an untracked, non-allowlisted path does NOT resolve', () => {
  const set = buildTrackedSet(['docs/FIXTURES.md']);
  assert.equal(pathExists(set, 'docs/NOPE-does-not-exist.md'), false);
});

test('pathExists: every KNOWN_UNTRACKED entry resolves even with an EMPTY tracked set', () => {
  const set = buildTrackedSet([]);
  for (const known of KNOWN_UNTRACKED) {
    assert.equal(pathExists(set, known), true, `${known} must resolve`);
  }
});

test('pathExists: a path NESTED under a KNOWN_UNTRACKED directory resolves', () => {
  const set = buildTrackedSet([]);
  assert.equal(pathExists(set, '.claude/worktrees/job-1/AGENTS.md'), true);
  assert.equal(pathExists(set, 'node_modules/eslint/package.json'), true);
});

test('pathExists: KEY mutation guard — a similarly-NAMED but different path is not swallowed by prefix matching', () => {
  const set = buildTrackedSet([]);
  // Must be slash-bounded: ".claude/worktreesX" is not inside ".claude/worktrees/".
  assert.equal(pathExists(set, '.claude/worktreesX/x.md'), false);
});

test('pathExists: an optional seam resolves as the exact path only, never a path beside or beneath it', () => {
  const set = buildTrackedSet([]);
  for (const seam of OPTIONAL_SEAMS) {
    const bare = seam.replace(/\/$/, '');
    assert.equal(pathExists(set, bare), true, `${bare} must resolve`);
    assert.equal(pathExists(set, `${bare}/`), true, `${bare}/ must resolve`);
    assert.equal(pathExists(set, `${bare}X`), false, `${bare}X is beside the seam`);
    assert.equal(pathExists(set, `${bare}/missing.mjs`), false, `${bare}/missing.mjs is beneath the seam`);
  }
  assert.equal(pathExists(set, 'src/missing.mjs'), false);
  assert.equal(pathExists(set, 'scripts/gates/other'), false);
});

test('pathExists + checkPathRefs: fabricate a dangling ref through the REAL resolver (not a fake existsFn) — still red-capable', () => {
  const set = buildTrackedSet(['docs/FIXTURES.md']);
  const refs = extractPathRefs('Read `docs/TOTALLY-MADE-UP.md` first, see `docs/FIXTURES.md` too.');
  const violations = checkPathRefs(refs, (p) => pathExists(set, p));
  assert.deepEqual(violations, [{ path: 'docs/TOTALLY-MADE-UP.md', line: 1 }]);
});

// --- blankFencedBlocks ---------------------------------------------------------

test('blankFencedBlocks: blanks a backtick-fenced block, preserving line count and content outside it', () => {
  const md = ['before', '```', 'inside line 1', 'inside line 2', '```', 'after'].join('\n');
  const blanked = blankFencedBlocks(md).split('\n');
  assert.deepEqual(blanked, ['before', '', '', '', '', 'after']);
});

test('blankFencedBlocks: a tilde fence is blanked too', () => {
  const md = ['before', '~~~', 'inside', '~~~', 'after'].join('\n');
  assert.deepEqual(blankFencedBlocks(md).split('\n'), ['before', '', '', '', 'after']);
});

test('blankFencedBlocks: KEY mutation guard — a fence closes only on a marker at least as long as the opener', () => {
  const md = ['````', '```', 'still inside (3 backticks did not close a 4-backtick fence)', '````', 'after'].join('\n');
  const blanked = blankFencedBlocks(md).split('\n');
  assert.deepEqual(blanked, ['', '', '', '', 'after']);
});

test('blankFencedBlocks: KEY mutation guard — a tilde line does not close a backtick fence', () => {
  const md = ['```', '~~~', 'still inside', '```', 'after'].join('\n');
  assert.deepEqual(blankFencedBlocks(md).split('\n'), ['', '', '', '', 'after']);
});

test('blankFencedBlocks: KEY mutation guard — a marker+content line does not close a fence (closing is marker-only)', () => {
  const md = ['```', '```js example — content, not a close', 'still inside', '```', 'after'].join('\n');
  assert.deepEqual(blankFencedBlocks(md).split('\n'), ['', '', '', '', 'after']);
});

test('blankFencedBlocks: a line opening with an inline code span opens no fence, and a tilde fence may carry backticks in its info string', () => {
  const inline = ['```npm test``` runs it.', '## Heading', 'after'];
  assert.deepEqual(blankFencedBlocks(inline.join('\n')).split('\n'), inline);
  assert.deepEqual(blankFencedBlocks(['~~~ `x`', 'inside', '~~~', 'after'].join('\n')).split('\n'), ['', '', '', 'after']);
});

// --- parseSkillMeta ----------------------------------------------------------

const fm = (name, disabled) =>
  `---\nname: ${name}\ndescription: test skill.\n${disabled ? 'disable-model-invocation: true\n' : ''}---\n\nbody text.\n`;

test('parseSkillMeta: reads name + disabled flag from frontmatter', () => {
  const meta = parseSkillMeta([
    { path: 'a.md', text: fm('grill-me', true) },
    { path: 'b.md', text: fm('resume', true) },
    { path: 'c.md', text: fm('tdd', false) },
  ]);
  assert.deepEqual(meta.get('grill-me'), { disabled: true });
  assert.deepEqual(meta.get('resume'), { disabled: true });
  assert.deepEqual(meta.get('tdd'), { disabled: false });
});

// --- findIllegalInvocations ---------------------------------------------------

test('findIllegalInvocations: an imperative ref to a disabled skill IS flagged', () => {
  const files = [
    { path: 'a.md', text: fm('grill-me', true) },
    {
      path: 'b.md',
      text: '---\nname: b\ndescription: ok.\n---\n\nRun `/grill-me` now to capture the design.\n',
    },
  ];
  const violations = findIllegalInvocations(files, ['grill-me']);
  assert.equal(violations.length, 1);
  assert.equal(violations[0].path, 'b.md');
  assert.equal(violations[0].line, 6); // frontmatter (4 lines) + the blank line after it, onto the real body line
  assert.match(violations[0].message, /\/grill-me/);
});

test('findIllegalInvocations: a deferral-phrased ref is NOT flagged', () => {
  const files = [
    {
      path: 'b.md',
      text: '---\nname: b\ndescription: ok.\n---\n\nRecommend the owner run `/grill-me` next.\n',
    },
  ];
  assert.deepEqual(findIllegalInvocations(files, ['grill-me']), []);
});

test('findIllegalInvocations: KEY mutation guard — a non-imperative mention is NOT flagged', () => {
  const files = [
    {
      path: 'b.md',
      text: '---\nname: b\ndescription: ok.\n---\n\nDistinct from `/grill-me`, this skill does something else.\n',
    },
  ];
  assert.deepEqual(findIllegalInvocations(files, ['grill-me']), []);
});

test('findIllegalInvocations: a skill referencing ITS OWN name is never flagged', () => {
  const files = [
    {
      path: 'grill-me.md',
      text: '---\nname: grill-me\ndescription: ok.\n---\n\nRun `/grill-me` on the topic.\n',
    },
  ];
  assert.deepEqual(findIllegalInvocations(files, ['grill-me']), []);
});

test('findIllegalInvocations: a path-embedded slash never false-matches as an invocation', () => {
  const files = [
    {
      path: 'b.md',
      text: '---\nname: b\ndescription: ok.\n---\n\nRun `.claude/commands/example.md` through the linter.\n',
    },
  ];
  assert.deepEqual(findIllegalInvocations(files, ['resume']), []);
});

test('findIllegalInvocations: CodeRabbit MUST-FLAG counter-example — "user" alone no longer suppresses an imperative', () => {
  const files = [
    { path: 'a.md', text: fm('grill-me', true) },
    {
      path: 'b.md',
      text: '---\nname: b\ndescription: ok.\n---\n\nRun `/grill-me` to update user documentation.\n',
    },
  ];
  const violations = findIllegalInvocations(files, ['grill-me']);
  assert.equal(violations.length, 1);
  assert.equal(violations[0].path, 'b.md');
});

test('findIllegalInvocations: fence-aware — an imperative INSIDE a fenced example is not flagged', () => {
  const files = [
    { path: 'a.md', text: fm('grill-me', true) },
    {
      path: 'b.md',
      text: '---\nname: b\ndescription: ok.\n---\n\nDo NOT write this:\n```\nRun `/grill-me` now.\n```\n',
    },
  ];
  assert.deepEqual(findIllegalInvocations(files, ['grill-me']), []);
});

test('findIllegalInvocations: KEY mutation guard — fence-blanking never blanks an UNFENCED imperative', () => {
  const files = [
    { path: 'a.md', text: fm('grill-me', true) },
    {
      path: 'b.md',
      text: '---\nname: b\ndescription: ok.\n---\n\n```\ndocumented example, no ref here\n```\n\nRun `/grill-me` now.\n',
    },
  ];
  const violations = findIllegalInvocations(files, ['grill-me']);
  assert.equal(violations.length, 1);
  assert.equal(violations[0].path, 'b.md');
});

// --- findDateStamps ------------------------------------------------------------

test('findDateStamps: matches an ISO date-stamp, ignores near-miss formats', () => {
  const text = [
    'Shipped 2026-07-16 (owner sign-off).', // matches
    'Version 20260716 has no dashes.', // no match
    'Partial 2026-07 is not a full date.', // no match
    'Two on one line: 2026-01-01 and 2026-12-31.', // both match
  ].join('\n');
  const stamps = findDateStamps(text);
  assert.deepEqual(
    stamps.map((s) => s.match),
    ['2026-07-16', '2026-01-01', '2026-12-31'],
  );
  assert.deepEqual(
    stamps.map((s) => s.line),
    [1, 4, 4],
  );
});

// The CLI refuses a vacuous run, so a fixture that expects to reach the scan
// must classify at least one file into every scan set.
const SCAN_SET_SEEDS = {
  'CLAUDE.md': 'The seeded operating manual.\n',
  '.agents/skills/seed/SKILL.md': 'The seeded skill.\n',
};

function makeDocLintFixture(files, { withSiteLint = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'doc-lint-'));
  fs.mkdirSync(path.join(root, 'scripts', 'lib'), { recursive: true });
  const commandFiles = ['scripts/doc-lint.mjs', 'scripts/lib/doc-lint.mjs', 'scripts/lib/doc-lint-links.mjs', 'scripts/lib/doc-lint-citations.mjs', 'scripts/lib/doc-lint-verdict.mjs', 'scripts/lib/runtimes.mjs'];
  if (withSiteLint) commandFiles.push('scripts/lib/doc-lint-site.mjs');
  for (const rel of commandFiles) {
    fs.copyFileSync(path.join(ROOT, rel), path.join(root, rel));
  }
  for (const [rel, content] of Object.entries(files)) {
    const target = path.join(root, rel);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '.'], { cwd: root });
  return root;
}

function runDocLintFixture(root, args = []) {
  return spawnSync(process.execPath, ['scripts/doc-lint.mjs', ...args], { cwd: root, encoding: 'utf8' });
}

test('documentation command runs without Fabraik site lint dependencies in a consumer checkout', () => {
  const root = makeDocLintFixture({
    ...SCAN_SET_SEEDS,
    // A consumer can have its own site configuration without Fabraik's scanner.
    'docs-site/docusaurus.config.mjs': `export default {
  presets: [['classic', { docs: {
    path: '..',
    include: ['docs/**/*.md'],
    exclude: [],
  } }]],
};\n`,
    'docs/guide.md': '# Guide\n',
    'docs/overview.md': '# Overview\n\n[Guide](./guide.md)\n',
  });
  try {
    const result = runDocLintFixture(root);
    assert.equal(result.status, 0, result.stderr);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

const siteLintOnly = {
  skip: fs.existsSync(path.join(ROOT, 'src/docs-site/docusaurus.config.mjs'))
    ? false
    : 'Fabraik site lint runs in the canonical checkout',
};

test('documentation command rejects Markdown links outside the docs-site plugin and allows published targets', siteLintOnly, () => {
  const root = makeDocLintFixture({
    ...SCAN_SET_SEEDS,
    'docs-site/docusaurus.config.mjs': `export default {
  presets: [['classic', { docs: {
    path: '..',
    include: ['docs/**/*.md', 'README.md'],
    exclude: ['**/_*.{md,mdx}', '**/_*/**'],
  } }]],
};\n`,
    'README.md': '# Readme\n',
    'NOTICE.md': '# Notice\n',
    'docs/guide.md': '# Guide\n',
    'docs/_partial.md': '# Partial\n',
    'docs/releases/notes.md': [
      '[Guide](../guide.md) and [readme](../../README.md).',
      '```md',
      '[Example](../../NOTICE.md)',
      '```',
      '',
    ].join('\n'),
  }, { withSiteLint: true });
  try {
    fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(root, 'node_modules'), 'junction');
    const valid = runDocLintFixture(root);
    assert.equal(valid.status, 0, valid.stderr);

    fs.appendFileSync(path.join(root, 'docs/releases/notes.md'),
      '[Notice](../../NOTICE.md) and [partial][partial].\n\n[partial]: ../_partial.md\n');
    const invalid = runDocLintFixture(root);
    assert.equal(invalid.status, 1, invalid.stderr);
    assert.match(invalid.stderr, /outside the docs-site plugin.*\.\.\/\.\.\/NOTICE\.md|\.\.\/\.\.\/NOTICE\.md.*outside the docs-site plugin/);
    assert.match(invalid.stderr, /outside the docs-site plugin.*\.\.\/_partial\.md|\.\.\/_partial\.md.*outside the docs-site plugin/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('documentation command rejects an extensionless repository file link from a published page', siteLintOnly, () => {
  const root = makeDocLintFixture({
    ...SCAN_SET_SEEDS,
    // Keep this plugin fixture independent of the frozen Markdown-link case.
    'docs-site/docusaurus.config.mjs': `export default {
  presets: [['classic', { docs: {
    path: '..',
    include: ['docs/**/*.md', 'README.md'],
    exclude: ['**/_*.{md,mdx}', '**/_*/**'],
  } }]],
};\n`,
    'docs/guide.md': '# Guide\n',
    'LICENSE.txt': 'License terms.\n',
    'COPYRIGHT': 'Copyright notice.\n',
    'docs/releases/notes.md': '[Guide](../guide.md) and [license](../../LICENSE.txt).\n',
  }, { withSiteLint: true });
  try {
    fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(root, 'node_modules'), 'junction');
    const valid = runDocLintFixture(root);
    assert.equal(valid.status, 0, valid.stderr);

    fs.appendFileSync(path.join(root, 'docs/releases/notes.md'), '[Copyright](../../COPYRIGHT).\n');
    const invalid = runDocLintFixture(root);
    assert.equal(invalid.status, 1, invalid.stderr);
    assert.match(invalid.stderr, /\.\.\/\.\.\/COPYRIGHT is outside the docs-site plugin/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('documentation command checks links exposed by the docs-site preprocessor', siteLintOnly, () => {
  const root = makeDocLintFixture({
    ...SCAN_SET_SEEDS,
    // Give this fixture its own plugin config so only this case exposes comments.
    'docs-site/docusaurus.config.mjs': `import { basename } from 'node:path';

export default {
  markdown: {
    preprocessor: ({ filePath, fileContent }) => basename(filePath) === 'processed.md'
      ? fileContent.replace(/<!-- (.*?) -->/g, '$1')
      : fileContent,
  },
  presets: [['classic', { docs: {
    path: '..',
    include: ['docs/**/*.md'],
    exclude: [],
  } }]],
};\n`,
    'NOTICE.md': '# Notice\n',
    'docs/guide.md': '# Guide\n',
    'docs/processed.md': '# Processed\n\n<!-- [Guide](./guide.md) -->\n',
    'docs/unchanged.md': '# Unchanged\n\n<!-- [Notice](../NOTICE.md) -->\n',
  }, { withSiteLint: true });
  try {
    fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(root, 'node_modules'), 'junction');
    const valid = runDocLintFixture(root);
    assert.equal(valid.status, 0, valid.stderr);

    fs.appendFileSync(path.join(root, 'docs/processed.md'), '\n<!-- [Notice](../NOTICE.md) -->\n');
    const invalid = runDocLintFixture(root);
    assert.equal(invalid.status, 1, invalid.stderr);
    assert.match(invalid.stderr, /docs\/processed\.md:\d+ .* Markdown link \.\.\/NOTICE\.md is outside the docs-site plugin/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('repository documentation command rejects no published Markdown links', siteLintOnly, () => {
  const result = runDocLintFixture(ROOT);
  assert.ok(result.status === 0 || result.status === 1, result.error?.message ?? result.stderr);
  assert.doesNotMatch(result.stderr, /^doc-lint: failed to scan|:\d+ — Markdown link .* is outside the docs-site plugin$/m);
});

test('documentation command preserves indexed and working content, resolution, printing and status', () => {
  const root = makeDocLintFixture({
    ...SCAN_SET_SEEDS,
    'CLAUDE.md': 'Indexed 2026-01-01.\n',
    'docs/keep.md': 'Read `docs/local.md` and `docs/deleted.md`.\n',
    'docs/deleted.md': 'This deleted document mentions `docs/missing-only-in-deleted.md`.\n',
  });
  try {
    const imported = spawnSync(process.execPath, ['--input-type=module', '-e', "await import('./scripts/doc-lint.mjs')"],
      { cwd: root, encoding: 'utf8', env: { ...process.env, PATH: '' } });
    assert.equal(imported.status, 0, imported.stderr);
    assert.equal(imported.stdout + imported.stderr, '');
    fs.rmSync(path.join(root, 'docs', 'deleted.md'));
    fs.writeFileSync(path.join(root, 'docs', 'local.md'), 'The untracked local document.\n');
    fs.writeFileSync(path.join(root, 'CLAUDE.md'), 'Working 2026-02-02.\n');
    const deleted = runDocLintFixture(root);
    assert.equal(deleted.status, 1, deleted.stderr);
    assert.equal(deleted.stderr, [
      'docs/keep.md:1 — dangling path ref: `docs/deleted.md` does not exist',
      'doc-lint: 1 error(s).',
      '',
    ].join('\n'));
    fs.writeFileSync(path.join(root, 'docs', 'keep.md'), 'Read `docs/local.md`.\n');
    const working = runDocLintFixture(root);
    assert.equal(working.status, 0, working.stderr);
    assert.equal(working.stderr, '');
    assert.equal(working.stdout, '⚠ CLAUDE.md:1 — date-stamp `2026-02-02` (doc-authoring-leanness: strip date-stamps)\n');
    const staged = runDocLintFixture(root, ['--staged']);
    assert.equal(staged.status, 1);
    assert.equal(staged.stdout, '⚠ CLAUDE.md:1 — date-stamp `2026-01-01` (doc-authoring-leanness: strip date-stamps)\n');
    assert.equal(staged.stderr, [
      'docs/deleted.md:1 — dangling path ref: `docs/missing-only-in-deleted.md` does not exist',
      'docs/keep.md:1 — dangling path ref: `docs/local.md` does not exist',
      'doc-lint: 2 error(s).',
      '',
    ].join('\n'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('working-tree CLI fails loudly when an existing tracked document cannot be read', {
  skip: process.getuid?.() === 0
    || (process.platform === 'win32' && 'chmod cannot make a file unreadable on Windows: Node changes only the read-only attribute'),
}, () => {
  const root = makeDocLintFixture({
    ...SCAN_SET_SEEDS,
    'docs/blocked.md': 'A documented path: `docs/blocked.md`.',
  });
  const blocked = path.join(root, 'docs', 'blocked.md');

  try {
    fs.chmodSync(blocked, 0o000);
    const result = runDocLintFixture(root);

    assert.equal(result.status, 1);
    assert.match(result.stderr, /doc-lint: failed to scan .+(?:EACCES|EPERM)/);
  } finally {
    fs.chmodSync(blocked, 0o644);
    fs.rmSync(root, { recursive: true, force: true });
  }
});

function fixtureVerdict(contents, options = {}) {
  return docLintVerdict({
    files: Object.keys(contents),
    read: (rel) => {
      assert.ok(Object.hasOwn(contents, rel), `unexpected read: ${rel}`);
      return contents[rel];
    },
    settings: readSettingsHeader(contents['.agents/factory-settings.json'], '.agents/factory-settings.json'),
    ...options,
  });
}

test('documentation verdict refuses each empty scan set unless explicitly allowed', () => {
  assert.throws(() => fixtureVerdict({ 'docs/notes.txt': 'Not a scanned surface.\n' }),
    { message: 'empty scan set(s): path-ref, date-stamp, illegal-invocation — no files classified' });
  assert.deepEqual(fixtureVerdict({ 'docs/notes.txt': 'Not a scanned surface.\n' }, { allowEmpty: true }),
    { errors: [], advisories: [] });
  assert.throws(() => fixtureVerdict({ 'docs/keep.md': 'A documented path: `docs/keep.md`.\n' }),
    { message: 'empty scan set(s): date-stamp, illegal-invocation — no files classified' });
});

test('documentation verdict preserves runtime resolution and omitted manual reads', () => {
  /** @type {Record<string, string>} */
  const contents = {
    '.agents/factory-settings.json': '{"version":1,"runtimes":["codex"],"seats":{}}\n',
    'AGENTS.md': '# Rules\n\n## Coding standards\n\nSee `CLAUDE.md` and `.claude/skills/` and [settings](.claude/settings.json).\n',
    '.agents/skills/cite/SKILL.md': 'Read AGENTS.md "Coding standards" and CLAUDE.md "Coding standards".\n',
    'docs/codex.md': 'See [hooks](../.codex/hooks.json).\n',
  };
  const reads = [];
  const named = fixtureVerdict(contents, { read: (rel) => { reads.push(rel); return contents[rel]; } });
  assert.deepEqual(named.errors, ['docs/codex.md:1 — dead Markdown link: `../.codex/hooks.json` does not exist']);
  assert.ok(!reads.includes('CLAUDE.md'));
  delete contents['docs/codex.md'];
  assert.deepEqual(fixtureVerdict(contents), { errors: [], advisories: [] });
  delete contents['.agents/factory-settings.json'];
  contents['CLAUDE.md'] = '@AGENTS.md\n';
  assert.deepEqual(fixtureVerdict(contents).errors, [
    'AGENTS.md:5 — dangling path ref: `.claude/skills/` does not exist',
    'AGENTS.md:5 — dead Markdown link: `.claude/settings.json` does not exist',
  ]);
});

test('documentation verdict preserves sweep resolution settings', () => {
  const contents = {
    ...SCAN_SET_SEEDS,
    '.agents/factory-settings.json': '{"version":1,"docSweep":false,"seats":{}}\n',
    'docs/cite.md': 'The sweep runs by `docs/DOC-SWEEP.md` and [triage](SWEEP-TRIAGE.md), checked by `scripts/sweep-scope-check.mjs`.\n',
  };
  assert.deepEqual(fixtureVerdict(contents), { errors: [], advisories: [] });
  contents['.agents/factory-settings.json'] = '{"version":1,"seats":{}}\n';
  assert.deepEqual(fixtureVerdict(contents).errors, [
    'docs/cite.md:1 — dangling path ref: `docs/DOC-SWEEP.md` does not exist',
    'docs/cite.md:1 — dangling path ref: `scripts/sweep-scope-check.mjs` does not exist',
    'docs/cite.md:1 — dead Markdown link: `SWEEP-TRIAGE.md` does not exist',
  ]);
});

test('documentation verdict propagates reader failures', () => {
  const failure = new Error('blocked document');
  assert.throws(() => fixtureVerdict(SCAN_SET_SEEDS, { read: () => { throw failure; } }),
    (error) => error === failure);
});

test('documentation verdict lazily reads cited manuals and refuses missing manuals', () => {
  const contents = { '.agents/skills/cite/SKILL.md': 'An uncited skill.\n' };
  assert.deepEqual(fixtureVerdict(contents), { errors: [], advisories: [] });
  contents['.agents/skills/cite/SKILL.md'] = 'AGENTS.md "Rules".\n';
  const read = (rel) => {
    if (!Object.hasOwn(contents, rel)) throw new Error(`missing manual: ${rel}`);
    return contents[rel];
  };
  assert.throws(() => fixtureVerdict(contents, { read }), { message: 'missing manual: AGENTS.md' });
  contents['AGENTS.md'] = '# Rules\n';
  assert.throws(() => fixtureVerdict(contents, { read }), { message: 'missing manual: CLAUDE.md' });
  contents['CLAUDE.md'] = '@AGENTS.md\n';
  contents['.agents/skills/cite/SKILL.md'] = 'AGENTS.md "Rules".\nCLAUDE.md "Rules".\n';
  const reads = [];
  assert.deepEqual(fixtureVerdict(contents, {
    files: ['.agents/skills/cite/SKILL.md'], resolutionFiles: Object.keys(contents),
    read: (rel) => { reads.push(rel); return read(rel); },
  }), { errors: [], advisories: [] });
  assert.equal(reads.filter((rel) => rel === 'AGENTS.md').length, 1);
  assert.equal(reads.filter((rel) => rel === 'CLAUDE.md').length, 1);
});

test('documentation command refuses malformed working settings in both modes', () => {
  const root = makeDocLintFixture({ ...SCAN_SET_SEEDS,
    '.agents/factory-settings.json': '{"version":1,"seats":{}}\n' });
  try {
    fs.writeFileSync(path.join(root, '.agents', 'factory-settings.json'), '{invalid');
    for (const args of [[], ['--staged']]) {
      const result = runDocLintFixture(root, args);
      assert.equal(result.status, 1);
      assert.equal(result.stderr, 'doc-lint: failed to scan — .agents/factory-settings.json: is not valid JSON\n');
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// The five vendored upstream skills whose frontmatter sets `disable-model-invocation: true`.
const VENDORED_DISABLED = ['to-spec', 'wayfinder', 'grill-me', 'grill-with-docs', 'improve-codebase-architecture'];

test('vendored upstream skills: the verdict uses real metadata and excludes every vendored body', () => {
  const tracked = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
  const caller = '.agents/skills/verdict-caller/SKILL.md';
  const names = VENDORED_DISABLED.concat('grilling');
  const body = names.map((name) => `Run \`/${name}\` now.`).join('\n');
  const upstreamNames = tracked.flatMap((rel) => rel.match(/^\.agents\/upstream\/[^/]+\/([^/]+)\/SKILL\.md$/)?.[1] ?? []);
  const vendoredBodies = tracked.filter((rel) => rel.startsWith('.agents/upstream/') && rel.endsWith('/SKILL.md')
    || upstreamNames.some((name) => rel === `.agents/skills/${name}/SKILL.md`));
  const reads = [];
  const verdict = docLintVerdict({
    files: [...tracked, caller], settings: treeSettings(ROOT),
    read: (rel) => {
      reads.push(rel);
      const text = rel === caller
        ? `---\nname: verdict-caller\ndescription: fires siblings.\n---\n\n${body}\n`
        : fs.readFileSync(path.join(ROOT, rel), 'utf8');
      const vendoredBody = vendoredBodies.includes(rel);
      return vendoredBody ? `${text}\nRead \`docs/missing-vendored.md\` and [missing](missing.md).\nAGENTS.md "Missing vendored heading".\nRun \`/to-spec\` now.\nUpdated 2026-01-01.\n` : text;
    },
  });
  assert.deepEqual(verdict.errors, [
    `${caller}:8 — imperative reference to disabled skill /grill-me`,
    `${caller}:9 — imperative reference to disabled skill /grill-with-docs`,
    `${caller}:10 — imperative reference to disabled skill /improve-codebase-architecture`,
    `${caller}:6 — imperative reference to disabled skill /to-spec`,
    `${caller}:7 — imperative reference to disabled skill /wayfinder`,
  ]);
  assert.ok(verdict.advisories.every((advisory) => !advisory.includes('2026-01-01')));
  for (const rel of vendoredBodies) {
    assert.equal(reads.filter((read) => read === rel).length, 1, `${rel}: metadata only`);
  }
  assert.ok(reads.filter((rel) => rel.startsWith('.agents/upstream/')).every((rel) => rel.endsWith('/SKILL.md')));

});

test('documentation verdict reports every blocking scan and advisory', () => {
  const files = {
    'AGENTS.md': '# Rules\n',
    'CLAUDE.md': '@AGENTS.md\n',
    'docs/report.md': 'Read `docs/missing.md`.\nSee [missing](gone.md).\nAGENTS.md "Missing heading".\n',
    '.agents/skills/disabled/SKILL.md': fm('disabled', true),
    '.agents/skills/caller/SKILL.md': 'Run `/disabled` now.\nUpdated 2026-01-01.\n',
  };
  assert.deepEqual(docLintVerdict({
    files: Object.keys(files), read: (rel) => files[rel],
    settings: { runtimes: ['claude', 'codex'], greptile: false, docSweep: true },
  }), {
    errors: [
      'docs/report.md:1 — dangling path ref: `docs/missing.md` does not exist',
      'docs/report.md:2 — dead Markdown link: `gone.md` does not exist',
      'docs/report.md:3 — phantom AGENTS.md citation: `Missing heading` is not a heading',
      '.agents/skills/caller/SKILL.md:1 — imperative reference to disabled skill /disabled',
    ],
    advisories: [
      '.agents/skills/caller/SKILL.md:2 — date-stamp `2026-01-01` (doc-authoring-leanness: strip date-stamps)',
    ],
  });
});
