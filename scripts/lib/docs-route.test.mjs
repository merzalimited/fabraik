// docs-route.test.mjs — the documentation check, which admits qualifying documentation or media, a setting-only seat
// change and a Tier 2 settings save, and the product gate that admits a push to main only as a settings save or a
// setting-only seat change: the pure
// allowlist, the seat, source and manifest rules that judge changed lines, and the real wire through git.
//
// The seat and manifest fixtures are hand-written, never read from the real seat files or the real
// manifest: they are the oracle, and the real files sit outside the Windows hook lane's reach pattern.
//
// The wire tests push from a scratch clone to a scratch bare remote with the REAL .githooks/pre-push,
// scripts/gates/pre-push-main and docs-route.mjs copied in. Git's global and system config and every
// inherited GIT_* variable are shut out; the hook finds a fixture ESLint executable and fake npm, and runs no script suite. The
// gate and classifier the hook runs are the copies committed to the scratch remote's main.
//
// The five fake-git tests run the gate outside any repository, because the failure each one needs
// cannot be staged through a real git.
//
// The seat wire test makes one real push, then commits index entries of a chosen mode and runs the gate
// script on the two commits, because a file's mode and type reach the gate only through the commits it
// reads.
//
// Recurring cost, over two runs of this file: about 0.6 seconds for the seat wire test, which is one
// admitted push and six gate runs, 0.7 to 0.8 seconds together for the six other scratch-push tests,
// whose admitted pushes, settings saves, run no lint and whose refused pushes stop at the gate,
// 0.10 to 0.11 seconds for the refused push of the rewritten-gate test, 0.12 to 0.13 seconds
// for the three gate runs of the clean-tree test and, for the five fake-git gate runs, 0.07 to 0.08
// seconds together for the three earlier ones and 0.07 seconds together for the two new ones, measured
// on Linux with Node 26. Over one run on the same machine: 0.58 seconds for the test of the cancelling
// documentation commits, one gate run and one push, 0.72 seconds
// for the setting-only mark test's three gate runs and merge, 0.29 seconds for the test of the
// setting-only push that skips lint, one admitted push that runs no lint,
// and under 0.01 seconds together for the two pure setting-only verdict tests. The merge scratch-push
// test, one admitted push and one refused push, is not measured alone. Over one run on the same machine: 0.46 seconds
// for the seven gate runs of the settings refusal test; the settings admission test, the documentation refusal test
// and the fifteen gate runs of the corrupt-settings test are not yet measured whole.
// Removal condition: remove with scripts/gates/pre-push-main.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { docsRouteRefusals, settingOnlySeatChange } from './docs-route.mjs';
import { fixtureShell } from './posix-shell.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SHELL = fixtureShell();
const NO_SHELL = 'a POSIX shell is required: install Git for Windows';

const REASON = {
  location: /outside the documentation locations/,
  fileType: /not a documentation or media file type/,
  instruction: /an instruction document/,
  shared: /a shared factory file/,
  seat: /a seat file changed beyond its setting lines/,
  source: /a seat file whose source and installed copy differ/,
  agentCheck: /a seat file scripts\/lib\/check-agents\.mjs refuses/,
  manifest: /a manifest change beyond the hashes of setting-only seat files/,
};

// A fabricated manifest list, so the shared-file rule is proven to follow its argument.
const MANIFEST = ['AGENTS.md', 'docs/shared-guide.md', 'scripts/board.mjs'];

const QUALIFYING = [
  'docs/note.md',
  'docs/samples/x.mp4',
  'docs/img/Diagram.PNG',
  'docs/guide.txt',
  'docs/deck.pdf',
  'docs/clips/intro.webm',
  'README.md',
  'GLOSSARY.md',
];

function refusalReason(path) {
  const refusals = docsRouteRefusals([path], MANIFEST);
  assert.equal(refusals.length, 1, `${path} must be refused exactly once`);
  assert.equal(refusals[0].path, path);
  return refusals[0].reason;
}

test('qualifying documentation and media paths are admitted', () => {
  assert.deepEqual(docsRouteRefusals(QUALIFYING, MANIFEST), []);
});

test('a path outside the documentation locations is refused for its location', () => {
  for (const path of ['AGENTS.md', 'CLAUDE.md', 'LICENSE', '.github/workflows/x.yml', 'src/x.md', 'src/docs/AI-WORKFLOW.md', 'scripts/x.mjs', 'docsx/note.md']) {
    assert.match(refusalReason(path), REASON.location, path);
  }
});

test('a documentation path of a non-documentation type is refused for its file type', () => {
  for (const path of ['docs/x.js', 'docs/data.csv', 'docs/page.html', 'docs/noextension']) {
    assert.match(refusalReason(path), REASON.fileType, path);
  }
});

test('an instruction document is refused as one', () => {
  for (const path of ['docs/CODING-STANDARDS.md', 'docs/TESTING-STRATEGY.md', 'docs/DESIGN-SYSTEM.md', 'docs/DESIGN-SYSTEM-SITE.md', 'docs/DESIGN-SYSTEM-HERDR.md', 'docs/DESIGN-SYSTEM-VIEWS.md', 'docs/ISSUE-TRACKER.md', 'docs/DOC-SWEEP.md', 'docs/SWEEP-TRIAGE.md', 'docs/LOCAL-CI.md', 'docs/DOCS-CREDENTIAL.md']) {
    assert.match(refusalReason(path), REASON.instruction, path);
  }
});

test('a documentation path listed in the manifest is refused as a shared factory file', () => {
  assert.match(refusalReason('docs/shared-guide.md'), REASON.shared);
  assert.deepEqual(docsRouteRefusals(['docs/shared-guide.md'], []), [], 'the rule follows the manifest argument');
});

test('every refused path in a mixed list is named', () => {
  assert.deepEqual(docsRouteRefusals(['docs/note.md', 'src/x.js', 'docs/shared-guide.md'], MANIFEST).map(({ path }) => path), ['src/x.js', 'docs/shared-guide.md']);
});

const MANIFEST_PATH = '.agents/factory-manifest.json';
const SOURCE_ROOT = 'src/';
const CLAUDE_SEAT = '.claude/agents/explorer.md';
const CODEX_SEAT = '.codex/agents/explorer.toml';

// Each seat repeats a setting line outside its settings block, where it is instruction text.
const CLAUDE = [
  '---',
  'name: explorer',
  'description: Locates code and judges nothing.',
  'model: sonnet',
  'effort: low',
  'maxTurns: 20',
  'permissionMode: plan',
  'tools: Read, Glob, Grep',
  'color: blue',
  '---',
  'Locate the code; judge nothing.',
  'model: sonnet',
  '',
];
const CLAUDE_BODY = CLAUDE.indexOf('---', 1);
const CODEX = [
  'name = "explorer"',
  'description = "Locates code and judges nothing."',
  'model = "gpt-6-luna"',
  'model_reasoning_effort = "high"',
  'sandbox_mode = "read-only"',
  'developer_instructions = """',
  'Locate the code; judge nothing.',
  'model = "gpt-6-luna"',
  '"""',
  '',
];
const CODEX_BODY = CODEX.indexOf('developer_instructions = """');

const text = (lines) => lines.join('\n');

/** `lines` with the first `line` at or after `from` replaced by `replacement`; none removes it. */
function edited(lines, line, replacement = [], from = 0) {
  const at = lines.indexOf(line, from);
  assert.notEqual(at, -1, `the fixture has no line ${JSON.stringify(line)}`);
  return lines.toSpliced(at, 1, ...replacement);
}

const CLAUDE_RETUNED = edited(CLAUDE, 'maxTurns: 20', ['maxTurns: 40']);
const CODEX_RETUNED = edited(CODEX, 'model = "gpt-6-luna"', ['model = "gpt-6-sol"']);

/** @type {(hashes?: Record<string, string>, edit?: (manifest: { canonical: string, adopters: string[], entries: { path: string, sha256: string, executable?: boolean }[] }) => void) => string} */
function manifestText(hashes = {}, edit = () => {}) {
  const manifest = {
    canonical: 'owner/canonical',
    adopters: ['owner/adopter'],
    entries: [
      { path: CLAUDE_SEAT, sha256: hashes[CLAUDE_SEAT] ?? 'a'.repeat(64) },
      { path: CODEX_SEAT, sha256: hashes[CODEX_SEAT] ?? 'b'.repeat(64) },
      { path: 'docs/shared-guide.md', sha256: hashes['docs/shared-guide.md'] ?? 'c'.repeat(64) },
    ],
  };
  edit(manifest);
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

const CLAUDE_REHASHED = manifestText({ [CLAUDE_SEAT]: 'd'.repeat(64) });
const BOTH_REHASHED = manifestText({ [CLAUDE_SEAT]: 'd'.repeat(64), [CODEX_SEAT]: 'e'.repeat(64) });

// The manifest's own hash definition, over ASCII fixtures.
const sha256 = (content) => createHash('sha256').update(content).digest('hex');

/** Index entries for the Claude seat and its source set to `lines`, with the manifest recording their hash. */
function recordedSeat(lines) {
  return [
    { path: CLAUDE_SEAT, mode: '100644', content: text(lines) },
    { path: `${SOURCE_ROOT}${CLAUDE_SEAT}`, mode: '100644', content: text(lines) },
    { path: MANIFEST_PATH, mode: '100644', content: manifestText({ [CLAUDE_SEAT]: sha256(text(lines)) }) },
  ];
}

/**
 * The injected blob reader: each path's text at the two commits, `null` where it is not a regular file.
 * A seat's source mirrors its installed copy unless `files` names the source itself.
 */
function blobsOf(files) {
  return (path) => {
    const [before, after] = files[path] ?? files[path.slice(SOURCE_ROOT.length)];
    return { before, after };
  };
}

function seatReason(path, before, after, label) {
  const refusals = docsRouteRefusals([path], MANIFEST, blobsOf({ [path]: [before, after] }));
  assert.equal(refusals.length, 1, `${label} must be refused exactly once`);
  assert.equal(refusals[0].path, path, label);
  return refusals[0].reason;
}

/** The refusals for the manifest pushed beside the Claude seat, which is setting-only unless `seat` says otherwise. */
function manifestRefusals(before, after, { seat = [text(CLAUDE), text(CLAUDE_RETUNED)], paths = [CLAUDE_SEAT, MANIFEST_PATH] } = {}) {
  return docsRouteRefusals(paths, MANIFEST, blobsOf({
    [CLAUDE_SEAT]: seat,
    [CODEX_SEAT]: [text(CODEX), text(CODEX_RETUNED)],
    [MANIFEST_PATH]: [before, after],
  }));
}

test('a seat file changed only in setting lines is admitted with its source and manifest hashes', () => {
  const claudeValues = edited(edited(CLAUDE_RETUNED, 'model: sonnet', ['model: opus']), 'effort: low', ['effort: high']);
  const codexValues = edited(CODEX_RETUNED, 'model_reasoning_effort = "high"', ['model_reasoning_effort = "low"']);
  assert.deepEqual(docsRouteRefusals([CLAUDE_SEAT, `${SOURCE_ROOT}${CLAUDE_SEAT}`, CODEX_SEAT, `${SOURCE_ROOT}${CODEX_SEAT}`, MANIFEST_PATH], MANIFEST, blobsOf({
    [CLAUDE_SEAT]: [text(CLAUDE), text(claudeValues)],
    [CODEX_SEAT]: [text(CODEX), text(codexValues)],
    [MANIFEST_PATH]: [manifestText(), BOTH_REHASHED],
  })), [], 'every setting value on both runtimes');

  const withoutTurns = edited(CLAUDE, 'maxTurns: 20');
  const cases = [
    ['Claude maxTurns removed', CLAUDE_SEAT, CLAUDE, withoutTurns],
    ['Claude model removed', CLAUDE_SEAT, CLAUDE, edited(CLAUDE, 'model: sonnet')],
    ['maxTurns added to a seat lacking it', CLAUDE_SEAT, withoutTurns, CLAUDE],
    ['a setting line moved within the block', CLAUDE_SEAT, CLAUDE, edited(edited(CLAUDE, 'effort: low'), 'color: blue', ['color: blue', 'effort: low'])],
  ];
  for (const [label, path, before, after] of cases) {
    assert.deepEqual(docsRouteRefusals([path, MANIFEST_PATH], MANIFEST, blobsOf({
      [path]: [text(before), text(after)],
      [MANIFEST_PATH]: [manifestText(), manifestText({ [path]: 'd'.repeat(64) })],
    })), [], label);
  }
});

test('a seat change beyond a setting line is refused', () => {
  const noClosingFence = edited(CLAUDE, '---', [], 1);
  const claude = [
    ['a body line', edited(CLAUDE, 'Locate the code; judge nothing.', ['Judge the code.'])],
    ['tools', edited(CLAUDE, 'tools: Read, Glob, Grep', ['tools: Read, Glob, Grep, Bash'])],
    ['permissionMode', edited(CLAUDE, 'permissionMode: plan', ['permissionMode: acceptEdits'])],
    ['name', edited(CLAUDE, 'name: explorer', ['name: scout'])],
    ['description', edited(CLAUDE, 'description: Locates code and judges nothing.', ['description: Judges code.'])],
    ['color', edited(CLAUDE, 'color: blue', ['color: green'])],
    ['permissionMode swapped with the closing fence', edited(edited(noClosingFence, 'permissionMode: plan', ['---']), 'color: blue', ['color: blue', 'permissionMode: plan'])],
    ['effort rewritten as a second model', edited(CLAUDE, 'effort: low', ['model: opus'])],
    ['an instruction line appended at the end', CLAUDE.toSpliced(-1, 0, 'Judge it too.')],
    ['a setting line moved below the fence', edited(edited(CLAUDE, 'maxTurns: 20'), '---', ['---', 'maxTurns: 20'], 1)],
    ['the fence moved down past a body line', edited(noClosingFence, 'Locate the code; judge nothing.', ['Locate the code; judge nothing.', '---'])],
    ['the fence moved up above tools', edited(noClosingFence, 'tools: Read, Glob, Grep', ['---', 'tools: Read, Glob, Grep'])],
    ['an extra fence inserted in the block', edited(CLAUDE, 'effort: low', ['---', 'effort: low'])],
  ];
  for (const [label, after] of claude) {
    assert.match(seatReason(CLAUDE_SEAT, text(CLAUDE), text(after), label), REASON.seat, label);
  }
  const codex = [
    ['Codex sandbox_mode', edited(CODEX, 'sandbox_mode = "read-only"', ['sandbox_mode = "workspace-write"'])],
    ['Codex description', edited(CODEX, 'description = "Locates code and judges nothing."', ['description = "Judges code."'])],
    ['a Codex instructions line', edited(CODEX, 'Locate the code; judge nothing.', ['Judge the code.'])],
    ['a Codex setting line moved within the preamble', edited(edited(CODEX, 'model = "gpt-6-luna"'), 'sandbox_mode = "read-only"', ['sandbox_mode = "read-only"', 'model = "gpt-6-luna"'])],
    ['Codex model removed', edited(CODEX, 'model = "gpt-6-luna"')],
    ['Codex model_reasoning_effort removed', edited(CODEX, 'model_reasoning_effort = "high"')],
    ['a Codex setting line moved inside developer_instructions', edited(edited(CODEX, 'model_reasoning_effort = "high"'), 'Locate the code; judge nothing.', ['Locate the code; judge nothing.', 'model_reasoning_effort = "high"'])],
  ];
  for (const [label, after] of codex) {
    assert.match(seatReason(CODEX_SEAT, text(CODEX), text(after), label), REASON.seat, label);
  }
});

test('a setting-shaped line outside the settings block is refused', () => {
  const noFence = CLAUDE.slice(1);
  const noInstructions = CODEX.slice(0, CODEX_BODY);
  const cases = [
    ['the Claude body copy changed', CLAUDE_SEAT, CLAUDE, edited(CLAUDE, 'model: sonnet', ['model: opus'], CLAUDE_BODY)],
    ['the Claude body copy removed', CLAUDE_SEAT, CLAUDE, edited(CLAUDE, 'model: sonnet', [], CLAUDE_BODY)],
    ['a Claude body copy added', CLAUDE_SEAT, CLAUDE, edited(CLAUDE, 'model: sonnet', ['model: sonnet', 'effort: high'], CLAUDE_BODY)],
    ['the Codex instructions copy changed', CODEX_SEAT, CODEX, edited(CODEX, 'model = "gpt-6-luna"', ['model = "gpt-6-sol"'], CODEX_BODY)],
    ['the Codex instructions copy removed', CODEX_SEAT, CODEX, edited(CODEX, 'model = "gpt-6-luna"', [], CODEX_BODY)],
    ['a Codex instructions copy added', CODEX_SEAT, CODEX, edited(CODEX, 'model = "gpt-6-luna"', ['model = "gpt-6-luna"', 'model_reasoning_effort = "low"'], CODEX_BODY)],
    ['a Claude file with no opening fence', CLAUDE_SEAT, noFence, edited(noFence, 'maxTurns: 20', ['maxTurns: 40'])],
    ['a Codex file with no developer_instructions line', CODEX_SEAT, noInstructions, edited(noInstructions, 'model = "gpt-6-luna"', ['model = "gpt-6-sol"'])],
  ];
  for (const [label, path, before, after] of cases) {
    assert.match(seatReason(path, text(before), text(after), label), REASON.seat, label);
  }
});

test('a setting value that is quoted, spaced, commented or carriage-return terminated is refused', () => {
  const claude = [
    ...['model: "opus', 'model: opus # x', 'model: opus fable', 'model: -', 'model: opus\r'].map((line) => [line, text(edited(CLAUDE, 'model: sonnet', [line]))]),
    ['maxTurns: 040', text(edited(CLAUDE, 'maxTurns: 20', ['maxTurns: 040']))],
    ['whole-file CRLF', CLAUDE_RETUNED.join('\r\n')],
  ];
  for (const [label, after] of claude) {
    assert.match(seatReason(CLAUDE_SEAT, text(CLAUDE), after, JSON.stringify(label)), REASON.seat, JSON.stringify(label));
  }
  for (const line of ['model = gpt-6-sol', "model = 'gpt-6-sol'", 'model = """gpt-6-sol"""', 'model = "gpt-6-sol" # x']) {
    assert.match(seatReason(CODEX_SEAT, text(CODEX), text(edited(CODEX, 'model = "gpt-6-luna"', [line])), line), REASON.seat, line);
  }
});

test('a seat file with two lines for one setting is refused', () => {
  assert.match(seatReason(CLAUDE_SEAT, text(CLAUDE), text(edited(CLAUDE, 'maxTurns: 20', ['maxTurns: 20', 'maxTurns: 40'])), 'a second maxTurns line'), REASON.seat);
  // Two spaces keep the first line out of the setting pattern, so only the added line is a setting line.
  const spaced = edited(CLAUDE, 'maxTurns: 20', ['maxTurns:  20']);
  assert.match(seatReason(CLAUDE_SEAT, text(spaced), text(edited(spaced, 'maxTurns:  20', ['maxTurns:  20', 'maxTurns: 40'])), 'a maxTurns line beside a spaced one'), REASON.seat);
});

test('a seat file absent at either commit or byte-identical at both is refused', () => {
  assert.match(seatReason(CLAUDE_SEAT, null, text(CLAUDE_RETUNED), 'absent before'), REASON.seat);
  assert.match(seatReason(CLAUDE_SEAT, text(CLAUDE), null, 'absent after'), REASON.seat);
  assert.match(seatReason(CLAUDE_SEAT, text(CLAUDE), text(CLAUDE), 'byte-identical'), REASON.seat);
});

test('a manifest change other than the hash of a setting-only seat is refused', () => {
  assert.deepEqual(manifestRefusals(manifestText(), CLAUDE_REHASHED), [], 'the control: only the admitted seat hash changed');
  assert.deepEqual(manifestRefusals(manifestText(), BOTH_REHASHED, { paths: [CLAUDE_SEAT, CODEX_SEAT, MANIFEST_PATH] }), [], 'the control: both admitted seat hashes changed');

  const rehashed = (edit) => manifestText({ [CLAUDE_SEAT]: 'd'.repeat(64) }, edit);
  const hashLine = `"sha256": "${'d'.repeat(64)}"`;
  const cases = /** @type {[string, string | null, string | null][]} */ ([
    ['a non-seat hash', manifestText(), manifestText({ [CLAUDE_SEAT]: 'd'.repeat(64), 'docs/shared-guide.md': 'e'.repeat(64) })],
    ['a seat hash with that seat absent from the paths', manifestText(), BOTH_REHASHED],
    ['canonical', manifestText(), rehashed((manifest) => { manifest.canonical = 'owner/other'; })],
    ['an adopter added', manifestText(), rehashed((manifest) => { manifest.adopters.push('owner/second'); })],
    ['a path line', manifestText(), rehashed((manifest) => { manifest.entries[2].path = 'docs/other-guide.md'; })],
    ['an entry added', manifestText(), rehashed((manifest) => { manifest.entries.push({ path: 'docs/new.md', sha256: 'f'.repeat(64) }); })],
    ['an entry removed', manifestText(), rehashed((manifest) => { manifest.entries.pop(); })],
    ['"executable": true added', manifestText(), rehashed((manifest) => { manifest.entries[0].executable = true; })],
    ['a hash line carrying a second key', manifestText(), CLAUDE_REHASHED.replace(hashLine, `${hashLine}, "executable": true`)],
    ['an upper-case hash', manifestText(), manifestText({ [CLAUDE_SEAT]: 'D'.repeat(64) })],
    ['a 63-digit hash', manifestText(), manifestText({ [CLAUDE_SEAT]: 'd'.repeat(63) })],
    ['the manifest absent before', null, CLAUDE_REHASHED],
    ['the manifest absent after', manifestText(), null],
    ['the manifest byte-identical', manifestText(), manifestText()],
  ]);
  for (const [label, before, after] of cases) {
    const refusals = manifestRefusals(before, after);
    assert.equal(refusals.length, 1, label);
    assert.equal(refusals[0].path, MANIFEST_PATH, label);
    assert.match(refusals[0].reason, REASON.manifest, label);
  }

  const refusedSeat = manifestRefusals(manifestText(), CLAUDE_REHASHED, { seat: [text(CLAUDE), text(edited(CLAUDE_RETUNED, 'Locate the code; judge nothing.', ['Judge the code.']))] });
  assert.deepEqual(refusedSeat.map(({ path }) => path), [CLAUDE_SEAT, MANIFEST_PATH], 'a seat hash whose seat is refused in the same diff');
  assert.match(refusedSeat[0].reason, REASON.seat);
  assert.match(refusedSeat[1].reason, REASON.manifest);
});

test('a setting-only seat change beside other paths leaves each path to its own rule', () => {
  const beside = (path) => manifestRefusals(manifestText(), CLAUDE_REHASHED, { paths: [CLAUDE_SEAT, MANIFEST_PATH, path] });
  assert.deepEqual(beside('docs/note.md'), []);
  for (const other of ['src/x.js', `${SOURCE_ROOT}${SOURCE_ROOT}${CLAUDE_SEAT}`, '.claude/agents/sub/explorer.md']) {
    const refusals = beside(other);
    assert.deepEqual(refusals.map(({ path }) => path), [other]);
    assert.match(refusals[0].reason, REASON.location, other);
  }
});

test('a seat file the agent check refuses is refused', () => {
  const blockScalar = [
    '---',
    'name: explorer',
    'description: |',
    '  Locates code',
    '  and judges nothing.',
    'model: sonnet',
    '---',
    'Locate the code; judge nothing.',
    '',
  ];
  const cases = [
    ['Codex model = "gpt-9"', CODEX_SEAT, CODEX, edited(CODEX, 'model = "gpt-6-luna"', ['model = "gpt-9"'])],
    ['Claude model: gpt', CLAUDE_SEAT, CLAUDE, edited(CLAUDE, 'model: sonnet', ['model: gpt'])],
    ['effort inserted inside a block scalar', CLAUDE_SEAT, blockScalar, edited(blockScalar, '  Locates code', ['  Locates code', 'effort: low'])],
  ];
  for (const [label, path, before, after] of cases) {
    assert.match(seatReason(path, text(before), text(after), label), REASON.agentCheck, label);
  }
});

test('a seat file whose source and installed copy differ is refused', () => {
  const source = `${SOURCE_ROOT}${CLAUDE_SEAT}`;
  const retuned = [text(CLAUDE), text(CLAUDE_RETUNED)];
  const otherValue = text(edited(CLAUDE, 'maxTurns: 20', ['maxTurns: 60']));
  const pairRefusals = (paths, copy, sourceSides) => docsRouteRefusals(paths, MANIFEST, blobsOf({
    [CLAUDE_SEAT]: copy,
    [source]: sourceSides,
    [MANIFEST_PATH]: [manifestText(), CLAUDE_REHASHED],
  }));
  assert.deepEqual(pairRefusals([CLAUDE_SEAT, source, MANIFEST_PATH], retuned, retuned), [], 'the control: the source retuned as the installed copy was');

  const cases = /** @type {[string, (string | null)[]][]} */ ([
    ['the source unchanged', [text(CLAUDE), text(CLAUDE)]],
    ['the source retuned to another value', [text(CLAUDE), otherValue]],
    ['the source differing at the base commit', [otherValue, text(CLAUDE_RETUNED)]],
    ['the source absent', [null, null]],
  ]);
  for (const [label, sourceSides] of cases) {
    const refusals = pairRefusals([CLAUDE_SEAT, source, MANIFEST_PATH], retuned, sourceSides);
    assert.deepEqual(refusals.map(({ path }) => path), [CLAUDE_SEAT, source, MANIFEST_PATH], label);
    assert.match(refusals[0].reason, REASON.source, label);
    assert.match(refusals[1].reason, REASON.source, label);
    assert.match(refusals[2].reason, REASON.manifest, label);
  }

  const alone = /** @type {[string, (string | null)[]][]} */ ([
    ['only the source changed', [text(CLAUDE), text(CLAUDE)]],
    ['a source with no installed seat', [null, null]],
  ]);
  for (const [label, copy] of alone) {
    const refusals = pairRefusals([source], copy, retuned);
    assert.deepEqual(refusals.map(({ path }) => path), [source], label);
    assert.match(refusals[0].reason, REASON.source, label);
  }
});

const CLAUDE_PAIR = [CLAUDE_SEAT, `${SOURCE_ROOT}${CLAUDE_SEAT}`];
const CODEX_PAIR = [CODEX_SEAT, `${SOURCE_ROOT}${CODEX_SEAT}`];
// The files that judge a push to main, none of which a setting-only push may carry.
const GATE_FILES = ['scripts/gates/pre-push-main', 'scripts/lib/docs-route.mjs', '.githooks/pre-push', 'src/.githooks/pre-push'];

/** @typedef {{ claude?: string[], codex?: string[], manifest?: string | null }} SettingOnlySides */

/**
 * The setting-only verdict on `paths`, each seat retuned to `claude` or `codex` and the pushed manifest
 * `manifest`, by default recording both seats' new hashes; a default fills only an absent value, so null passes.
 * @type {(paths: string[], sides?: SettingOnlySides) => boolean}
 */
function settingOnly(paths, {
  claude = CLAUDE_RETUNED,
  codex = CODEX_RETUNED,
  manifest = manifestText({ [CLAUDE_SEAT]: sha256(text(claude)), [CODEX_SEAT]: sha256(text(codex)) }),
} = {}) {
  return settingOnlySeatChange(paths, blobsOf({
    [CLAUDE_SEAT]: [text(CLAUDE), text(claude)],
    [CODEX_SEAT]: [text(CODEX), text(codex)],
    [MANIFEST_PATH]: [manifestText(), manifest],
    ...Object.fromEntries(['docs/note.md', ...GATE_FILES].map((path) => [path, [`${path}\n`, 'edited\n']])),
  }));
}

test('a setting-only verdict needs every path to be a seat, its source or the manifest, each seat within the seat policy and the pushed manifest recording its new bytes', () => {
  assert.equal(settingOnly([...CLAUDE_PAIR, MANIFEST_PATH]), true, 'the Claude seat recorded with its new hash');
  assert.equal(settingOnly([...CLAUDE_PAIR, ...CODEX_PAIR, MANIFEST_PATH]), true, 'both runtimes recorded with their new hashes');
  assert.equal(settingOnly([...CLAUDE_PAIR, MANIFEST_PATH], { claude: edited(CLAUDE, 'model: sonnet', ['model: fable']) }), true, 'the explorer on the costliest Claude model');
  assert.equal(settingOnly([...CODEX_PAIR, MANIFEST_PATH], { codex: edited(CODEX, 'model = "gpt-6-luna"', ['model = "gpt-6-astra"']) }), true, 'the Codex explorer on the costliest Codex model');

  const cases = /** @type {[string, string[], SettingOnlySides?][]} */ ([
    ['beside a document', [...CLAUDE_PAIR, MANIFEST_PATH, 'docs/note.md']],
    ...GATE_FILES.map((path) => [`beside ${path}`, [...CLAUDE_PAIR, MANIFEST_PATH, path]]),
    ['a document alone', ['docs/note.md']],
    ['a stale recorded hash', [...CLAUDE_PAIR, MANIFEST_PATH], { manifest: CLAUDE_REHASHED }],
    ['the manifest absent from the paths, keeping the old hash', CLAUDE_PAIR, { manifest: manifestText() }],
  ]);
  for (const [label, paths, sides] of cases) {
    assert.equal(settingOnly(paths, sides), false, label);
  }
});

// The cap is written out here, never imported. The seat carries its own name and the manifest re-records an entry it
// already held, so the gate admits the lowered limit and the turn limit alone decides the verdict. Mutation: drop the
// seat policy from settingOnlySeatChange and the raised limit is admitted.
test('a setting-only verdict refuses an oracle turn limit above 90', () => {
  const oracle = '.claude/agents/oracle.md';
  const paths = [oracle, `${SOURCE_ROOT}${oracle}`, MANIFEST_PATH];
  const capped = edited(edited(CLAUDE, 'name: explorer', ['name: oracle']), 'maxTurns: 20', ['maxTurns: 90']);
  const recorded = (content) => manifestText({}, (manifest) => manifest.entries.push({ path: oracle, sha256: sha256(content) }));
  const pushed = (limit) => {
    const after = text(edited(capped, 'maxTurns: 90', [limit]));
    return blobsOf({ [oracle]: [text(capped), after], [MANIFEST_PATH]: [recorded(text(capped)), recorded(after)] });
  };
  assert.deepEqual(docsRouteRefusals(paths, MANIFEST, pushed('maxTurns: 80')), [], 'the gate admits a lowered limit');
  assert.equal(settingOnlySeatChange(paths, pushed('maxTurns: 80')), true, 'a lowered limit');
  assert.equal(settingOnlySeatChange(paths, pushed('maxTurns: 91')), false, 'a limit above the cap');
});

test('a pushed manifest that is missing, unparsable or holds no entry list gives no setting-only verdict and throws nothing', () => {
  for (const manifest of [null, '{', 'null', '{"entries":{}}', '{"entries":[null]}']) {
    assert.equal(settingOnly([...CLAUDE_PAIR, MANIFEST_PATH], { manifest }), false, JSON.stringify(manifest));
  }
});

test('a setting-only verdict needs each changed seat to keep every setting exactly once in the plain form, with maxTurns a safe integer', () => {
  assert.equal(settingOnly([...CLAUDE_PAIR, MANIFEST_PATH], { claude: CLAUDE_RETUNED }), true, 'a maxTurns changed in place');

  const cases = /** @type {[string, string[], SettingOnlySides?][]} */ ([
    ['the Claude maxTurns line removed', [...CLAUDE_PAIR, MANIFEST_PATH], { claude: edited(CLAUDE, 'maxTurns: 20') }],
    ['the Claude model line removed', [...CLAUDE_PAIR, MANIFEST_PATH], { claude: edited(CLAUDE, 'model: sonnet') }],
    ['the Claude effort line removed', [...CLAUDE_PAIR, MANIFEST_PATH], { claude: edited(CLAUDE, 'effort: low') }],
    ['the Claude maxTurns too large to be a safe integer', [...CLAUDE_PAIR, MANIFEST_PATH], { claude: edited(CLAUDE, 'maxTurns: 20', ['maxTurns: 99999999999999999999']) }],
    ['the Codex model_reasoning_effort line removed', [...CODEX_PAIR, MANIFEST_PATH], { codex: edited(CODEX, 'model_reasoning_effort = "high"') }],
  ]);
  for (const [label, paths, sides] of cases) {
    assert.equal(settingOnly(paths, sides), false, label);
  }
});

function executable(path, source) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, source);
  chmodSync(path, 0o755);
}

function withScratchRemote(fn) {
  // realpathSync(tmpdir()): on macOS os.tmpdir() is a symlink, and the CLI's run-directly check
  // compares its own resolved URL with the path it was invoked by.
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'docs-route-'));
  try {
    const bin = join(root, 'bin');
    executable(join(bin, 'npm'), '#!/bin/sh\nexit 0\n');
    executable(join(root, 'node_modules', '.bin', 'eslint'), '#!/bin/sh\nexit 0\n');
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(GIT_.*|NODE_TEST_CONTEXT|PATH)$/i.test(key)));
    Object.assign(env, {
      PATH: `${bin}${delimiter}${process.env.PATH}`,
      HOME: root,
      GIT_CONFIG_GLOBAL: join(root, 'gitconfig'),
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@test.dev',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@test.dev',
    });
    const remote = join(root, 'remote.git');
    const repo = join(root, 'repo');
    const git = (cwd, args, input) => spawnSync('git', args, { cwd, encoding: 'utf8', env, input });
    const ok = (cwd, args, input) => {
      const result = git(cwd, args, input);
      assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
      return result.stdout.trim();
    };

    ok(root, ['init', '-q', '--bare', '-b', 'main', remote]);
    ok(root, ['init', '-q', '-b', 'main', repo]);
    executable(join(repo, '.githooks/pre-push'), readFileSync(join(ROOT, '.githooks/pre-push'), 'utf8'));
    executable(join(repo, 'scripts/gates/pre-push-main'), readFileSync(join(ROOT, 'scripts/gates/pre-push-main'), 'utf8'));
    mkdirSync(join(repo, 'scripts/lib/lane'), { recursive: true });
    for (const module of ['scripts/lib/docs-route.mjs', 'scripts/lib/check-agents.mjs', 'scripts/lib/runtimes.mjs', 'scripts/lib/seat-settings.mjs', 'scripts/lib/factory-sync.mjs', 'scripts/lib/posix-shell.mjs', 'scripts/lib/lane/settings.mjs']) {
      writeFileSync(join(repo, module), readFileSync(join(ROOT, module), 'utf8'));
    }
    // A fixture manifest: the real one sits outside the Windows hook lane's reach pattern.
    mkdirSync(join(repo, '.agents'));
    writeFileSync(join(repo, MANIFEST_PATH), manifestText());
    for (const seat of [CLAUDE_SEAT, `${SOURCE_ROOT}${CLAUDE_SEAT}`]) {
      mkdirSync(join(repo, dirname(seat)), { recursive: true });
      writeFileSync(join(repo, seat), text(CLAUDE));
    }
    ok(repo, ['add', '-A']);
    ok(repo, ['commit', '-q', '-m', 'seed']);
    ok(repo, ['remote', 'add', 'origin', remote]);
    // Seeded before the hook is armed: creating main is never the gate's route.
    ok(repo, ['push', '-q', 'origin', 'HEAD:main']);
    ok(repo, ['config', 'core.hooksPath', '.githooks']);

    const commit = (paths) => {
      for (const path of paths) {
        mkdirSync(dirname(join(repo, path)), { recursive: true });
        writeFileSync(join(repo, path), `${path}\n`);
      }
      ok(repo, ['add', '-A']);
      ok(repo, ['commit', '-q', '-m', paths.join(' ')]);
      return ok(repo, ['rev-parse', 'HEAD']);
    };
    // Entries go straight into the index, so a mode the platform cannot create on disk still commits; a null content
    // deletes the path.
    const commitEntries = (entries) => {
      for (const { path, mode, content } of entries) {
        if (content === null) {
          ok(repo, ['update-index', '--force-remove', path]);
          continue;
        }
        const oid = ok(repo, ['hash-object', '-w', '--stdin'], content);
        ok(repo, ['update-index', '--add', '--cacheinfo', `${mode},${oid},${path}`]);
      }
      ok(repo, ['commit', '-q', '-m', entries.map(({ path }) => path).join(' ')]);
      return ok(repo, ['rev-parse', 'HEAD']);
    };
    fn({
      commit,
      commitEntries,
      // Stops before committing, so the next commit() records the merge.
      merge: (...args) => ok(repo, ['merge', '-q', '--no-ff', '--no-commit', ...args]),
      gate: (before, after) => {
        assert.ok(SHELL, NO_SHELL);
        return spawnSync(SHELL, ['scripts/gates/pre-push-main', before, after], { cwd: repo, encoding: 'utf8', env });
      },
      push: (...flags) => git(repo, ['push', ...flags, 'origin', 'HEAD:main']),
      remoteMain: () => ok(remote, ['rev-parse', 'main']),
      repo,
      reset: (ref) => ok(repo, ['reset', '-q', '--hard', ref]),
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/**
 * The gate's result outside any repository, over a fake git that admits the fast-forward, names one
 * pushed commit for `rev-list` and its parent for `rev-parse --verify`, prints one path (`path`) for
 * `log` and exits `listStatus`, prints it again for `diff-tree` and exits `effectStatus`, and fails every other call. With `showSignature` the
 * fake `log` first prints a signature line, as a machine whose `log.showSignature` is on does, unless
 * the call carries `--no-show-signature`.
 */
function gateOverFakeGit({ listStatus, effectStatus = 0, manifest, path = 'docs/note.md', showSignature = false }) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'docs-route-'));
  try {
    const bin = join(root, 'bin');
    executable(join(bin, 'git'), [
      '#!/bin/sh',
      'for arg in "$@"; do case $arg in (--no-show-signature) quiet=1 ;; esac; done',
      'for arg in "$@"; do case $arg in',
      '  (merge-base) exit 0 ;;',
      `  (rev-list) echo ${'2'.repeat(40)}; exit 0 ;;`,
      `  (--verify) echo ${'1'.repeat(40)}; exit 0 ;;`,
      `  (log) ${showSignature ? '[ -n "$quiet" ] || echo "gpg: Signature made"; ' : ''}echo ${path}; exit ${listStatus} ;;`,
      `  (diff-tree) echo ${path}; exit ${effectStatus} ;;`,
      'esac; done',
      'exit 2',
      '',
    ].join('\n'));
    executable(join(root, 'scripts/gates/pre-push-main'), readFileSync(join(ROOT, 'scripts/gates/pre-push-main'), 'utf8'));
    mkdirSync(join(root, 'scripts/lib/lane'), { recursive: true });
    for (const module of ['scripts/lib/docs-route.mjs', 'scripts/lib/check-agents.mjs', 'scripts/lib/runtimes.mjs', 'scripts/lib/seat-settings.mjs', 'scripts/lib/factory-sync.mjs', 'scripts/lib/posix-shell.mjs', 'scripts/lib/lane/settings.mjs']) {
      writeFileSync(join(root, module), readFileSync(join(ROOT, module), 'utf8'));
    }
    mkdirSync(join(root, '.agents'));
    writeFileSync(join(root, '.agents/factory-manifest.json'), manifest);
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(GIT_.*|NODE_TEST_CONTEXT|PATH)$/i.test(key)));
    env.PATH = `${bin}${delimiter}${process.env.PATH}`;
    assert.ok(SHELL, NO_SHELL);
    return spawnSync(SHELL, ['scripts/gates/pre-push-main', '1'.repeat(40), '2'.repeat(40)], { cwd: root, encoding: 'utf8', env });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('the gate refuses when listing the changed paths fails', () => {
  // The listing prints a qualifying path before it fails, so a gate that trusted a partial listing
  // would admit the push.
  const result = gateOverFakeGit({ listStatus: 1, manifest: JSON.stringify({ entries: [] }) });
  assert.notEqual(result.status, 0, result.stderr);
  assert.match(result.stderr, /listing the changed paths failed/);
});

test('the gate refuses when listing the paths the whole push changes on main fails', () => {
  // The listing prints a qualifying path before it fails, so a gate that trusted a partial listing
  // would admit the push.
  const result = gateOverFakeGit({ listStatus: 0, effectStatus: 1, manifest: '{"entries":[]}' });
  assert.notEqual(result.status, 0, result.stderr);
  assert.match(result.stderr, /listing the paths the whole push changes on main failed/);
  assert.doesNotMatch(result.stderr, /not the checked-out content/, 'the failed listing must stop the gate');
});

test('the gate refuses when the manifest cannot be read', () => {
  // The one listed path qualifies, so a classifier that read a broken manifest as an empty list
  // would admit it.
  const result = gateOverFakeGit({ listStatus: 0, manifest: '{' });
  assert.notEqual(result.status, 0, result.stderr);
  assert.match(result.stderr, /\.agents\/factory-manifest\.json/);
  assert.match(result.stderr, /pull request route/);
  // The fake git fails the gate's next step too, so the status alone would not show who refused.
  assert.doesNotMatch(result.stderr, /not the checked-out content/, 'the classifier must stop the gate');
});

test('a seat file the gate cannot read is refused for the failed read', () => {
  // Node may reach the fake git or, on Windows, another git. Every route fails the read, so the cause stays unpinned.
  const result = gateOverFakeGit({ listStatus: 0, manifest: '{"entries":[]}', path: CLAUDE_SEAT });
  assert.notEqual(result.status, 0, result.stderr);
  assert.match(result.stderr, /cannot read \.claude\/agents\/explorer\.md at 1{40} \(/);
  assert.doesNotMatch(result.stderr, REASON.seat, 'a failed read is not a change to the seat');
});

test('a documentation push is listed by its paths alone when the machine shows commit signatures', () => {
  const result = gateOverFakeGit({ listStatus: 0, manifest: JSON.stringify({ entries: [] }), showSignature: true });
  // The fake git fails the gate's next step, so reaching it is what shows the classifier admitted the listing.
  assert.doesNotMatch(result.stderr, /refused/, 'a signature line in the listing is read as a path');
  assert.match(result.stderr, /not the checked-out content/, result.stderr);
});

// The seed holds no settings file, so waitForOwner already reads as always and turning plan approval on is a Tier 2
// tightening; `settings` adds further keys.
const settingsSave = (settings = {}) => settingsEntry(settingsText({ waitForOwner: 'always', planApproval: true, ...settings }));

test('a docs-only push to main is refused with main unchanged', () => {
  withScratchRemote(({ commit, push, remoteMain }) => {
    const before = remoteMain();
    commit(['docs/samples/x.mp4', 'docs/note.md']);
    const result = push();
    assert.notEqual(result.status, 0, result.stderr);
    assert.match(result.stderr, /public Fabraik takes only a settings save directly/);
    assert.equal(remoteMain(), before);
  });
});

test('a push whose documentation commits cancel out is refused, and so is one that adds a settings save after them although the whole push is that save alone', () => {
  withScratchRemote(({ commit, commitEntries, gate, push, remoteMain, reset }) => {
    commit(['docs/note.md']);
    // Main already holds the document, and how it got there is not under test.
    assert.equal(push('--no-verify').status, 0);
    const before = remoteMain();
    const note = (content) => commitEntries([{ path: 'docs/note.md', mode: '100644', content }]);
    note('edited\n');
    // The second commit restores the bytes commit() wrote, so the two ends of the push do not differ.
    const restored = note('docs/note.md\n');
    // The entries reached the index only, and the gate admits a push only from its checked-out tree.
    reset(restored);
    const cancelled = gate(before, restored);
    assert.notEqual(cancelled.status, 0, 'commits that cancel out are never a settings save');
    assert.equal(cancelled.stdout, '');

    // The whole push is now a settings save, while its documentation commits are not.
    const head = commitEntries([settingsSave()]);
    reset(head);
    const result = push();
    assert.notEqual(result.status, 0, result.stderr);
    assert.match(result.stderr, /public Fabraik takes only a settings save directly/);
    assert.equal(remoteMain(), before);
  });
});

test('a mixed docs and code push to main is refused', () => {
  withScratchRemote(({ commit, push, remoteMain }) => {
    const before = remoteMain();
    commit(['docs/note.md', 'src/x.js', 'docs/shared-guide.md']);
    const result = push();
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /src\/x\.js/);
    assert.match(result.stderr, /docs\/shared-guide\.md: a shared factory file/);
    assert.doesNotMatch(result.stderr, /docs\/note\.md/);
    assert.match(result.stderr, /pull request route/);
    assert.equal(remoteMain(), before);
  });
});

test('a push whose commits change code and then restore it is refused', () => {
  withScratchRemote(({ commit, push, remoteMain, repo }) => {
    const before = remoteMain();
    commit(['src/x.js']);
    rmSync(join(repo, 'src/x.js'));
    // The second commit stages the removal too, so the two ends of the push differ only in docs/note.md.
    commit(['docs/note.md']);
    const result = push();
    assert.notEqual(result.status, 0, result.stderr);
    assert.equal(result.stderr.split('refused src/x.js:').length - 1, 1, result.stderr);
    assert.match(result.stderr, /pull request route/);
    assert.equal(remoteMain(), before);
  });
});

test('a push of a merge that drops main\'s code update is refused with main unchanged, and a merge that keeps it is admitted', () => {
  withScratchRemote(({ commit, commitEntries, merge, push, remoteMain, reset }) => {
    const seed = remoteMain();
    const update = commit(['src/app.js']);
    // Main gains code by the pull request route, which the hook does not judge.
    assert.equal(push('--no-verify').status, 0);
    reset(seed);
    const side = commitEntries([settingsSave()]);
    reset(side);
    merge('-s', 'ours', update);
    // The merge records a second Tier 2 change, so it too is a settings save against its first parent.
    const further = settingsSave({ supplementalReviewer: { runtime: 'antigravity' } });
    // The entries reached the index only, and the gate admits a push only from its checked-out tree.
    reset(commitEntries([further]));
    // Both commits qualify against their first parent, yet the merge keeps the side's tree and drops main's code.
    const dropped = push();
    assert.notEqual(dropped.status, 0, dropped.stderr);
    assert.ok(dropped.stderr.includes('refused src/app.js: outside the documentation locations.'), dropped.stderr);
    assert.doesNotMatch(dropped.stderr, /refused \.agents\/factory-settings\.json/);
    assert.equal(remoteMain(), update);
    reset(update);
    merge(side);
    const kept = commitEntries([further]);
    reset(kept);
    const admitted = push();
    assert.equal(admitted.status, 0, admitted.stderr);
    assert.equal(remoteMain(), kept);
  });
});

test('a push whose commits change a seat file\'s instructions and then restore them is refused', () => {
  withScratchRemote(({ commitEntries, push, remoteMain, reset }) => {
    const before = remoteMain();
    const pushed = (seat, manifest) => commitEntries([
      { path: CLAUDE_SEAT, mode: '100644', content: seat },
      { path: `${SOURCE_ROOT}${CLAUDE_SEAT}`, mode: '100644', content: seat },
      { path: MANIFEST_PATH, mode: '100644', content: manifest },
    ]);
    pushed(text(edited(CLAUDE, 'Locate the code; judge nothing.', ['Judge the code.'])), manifestText({ [CLAUDE_SEAT]: 'e'.repeat(64) }));
    // The second commit restores the instruction line, so the two ends of the push differ only in the
    // seat's model line and the manifest hash that follows it.
    const head = pushed(text(edited(CLAUDE, 'model: sonnet', ['model: opus'])), CLAUDE_REHASHED);
    // The entries reached the index only, and the gate admits a push only from its checked-out tree.
    reset(head);
    const result = push();
    assert.notEqual(result.status, 0, result.stderr);
    assert.ok(result.stderr.includes(`refused ${CLAUDE_SEAT}: a seat file changed beyond its setting lines.`), result.stderr);
    assert.match(result.stderr, /pull request route/);
    assert.equal(remoteMain(), before);
  });
});

test('a push whose commits rewrite the gate and the classifier to admit everything and mark it setting-only is refused by the gate on main', () => {
  withScratchRemote(({ commitEntries, push, remoteMain, reset }) => {
    const before = remoteMain();
    const rewritten = commitEntries([
      { path: 'scripts/gates/pre-push-main', mode: '100755', content: '#!/bin/sh\necho setting-only\nexit 0\n' },
      { path: 'scripts/lib/docs-route.mjs', mode: '100644', content: "console.log('setting-only');\n" },
      { path: MANIFEST_PATH, mode: '100644', content: '{"entries":[]}\n' },
      { path: 'src/x.js', mode: '100644', content: 'src/x.js\n' },
    ]);
    // The entries reached the index only; the pushed checkout must carry the admitting gate too.
    reset(rewritten);
    const result = push();
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /refused scripts\/gates\/pre-push-main: outside the documentation locations/);
    assert.ok(!(result.stdout + result.stderr).includes('so lint is skipped'), result.stdout + result.stderr);
    assert.equal(remoteMain(), before);
  });
});

test('a push whose commit adds a gitlink the working tree marks ignored is refused by its path', () => {
  withScratchRemote(({ commitEntries, push, remoteMain, repo }) => {
    const before = remoteMain();
    commitEntries([
      { path: 'src/sub', mode: '160000', content: 'a gitlink entry\n' },
      { path: 'docs/note.md', mode: '100644', content: 'docs/note.md\n' },
    ]);
    // Untracked, so only the pushing working tree carries it: git reads it for submodule-ignore settings.
    writeFileSync(join(repo, '.gitmodules'), '[submodule "sub"]\n\tpath = src/sub\n\turl = ./sub\n\tignore = all\n');
    const result = push();
    assert.notEqual(result.status, 0, result.stderr);
    assert.match(result.stderr, /refused src\/sub/);
    assert.equal(remoteMain(), before);
  });
});

test('a non-fast-forward push to main is refused by the gate', () => {
  withScratchRemote(({ commit, commitEntries, push, remoteMain, reset }) => {
    const seed = remoteMain();
    const admitted = commitEntries([settingsSave()]);
    // The entries reached the index only, and the gate admits a push only from its checked-out tree.
    reset(admitted);
    assert.equal(push().status, 0);
    reset(seed);
    commit(['docs/second.md']);
    // --force gets past git's own non-fast-forward check, so the gate is what refuses.
    const result = push('--force');
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /fast-forward/);
    assert.match(result.stderr, /pull request route/);
    assert.equal(remoteMain(), admitted);
  });
});

test('a settings save with a setting-only seat update reaches main, and seat pushes are judged by the pushed commits and their file modes', () => {
  withScratchRemote(({ commitEntries, gate, push, remoteMain, reset }) => {
    const seed = remoteMain();
    const source = `${SOURCE_ROOT}${CLAUDE_SEAT}`;
    const seat = (mode, content = text(CLAUDE_RETUNED)) => ({ path: CLAUDE_SEAT, mode, content });
    const sourceOf = (mode, content = text(CLAUDE_RETUNED)) => ({ path: source, mode, content });
    const pair = (mode, content) => [seat(mode, content), sourceOf(mode, content)];
    const manifest = (mode) => ({ path: MANIFEST_PATH, mode, content: CLAUDE_REHASHED });
    const refusedPair = (result, reason, label) => {
      assert.notEqual(result.status, 0, label);
      for (const path of [CLAUDE_SEAT, source]) {
        assert.ok(result.stderr.includes(`refused ${path}: ${reason}.`), `${label}: ${path} in ${result.stderr}`);
      }
      assert.match(result.stderr, /pull request route/, label);
    };
    const beyondSettings = 'a seat file changed beyond its setting lines';

    // A settings save admits a seat update only where the manifest records the seat's new hash.
    const retuned = commitEntries([...recordedSeat(CLAUDE_RETUNED), settingsSave()]);
    // The entries reached the index only, and the gate admits a push only from its checked-out tree.
    reset(retuned);
    const admitted = push();
    assert.equal(admitted.status, 0, admitted.stderr);
    assert.equal(remoteMain(), retuned);

    reset(seed);
    refusedPair(gate(seed, commitEntries(pair('100644', text(edited(CLAUDE_RETUNED, 'Locate the code; judge nothing.', ['Judge the code.']))))), beyondSettings, 'an instruction line changed in both');

    reset(seed);
    refusedPair(gate(seed, commitEntries(pair('100755'))), beyondSettings, 'an executable seat and source');

    reset(seed);
    refusedPair(gate(seed, commitEntries(pair('120000'))), beyondSettings, 'symlinks whose target text is the retuned seat');

    reset(seed);
    const executableBase = commitEntries(pair('100755', text(CLAUDE)));
    refusedPair(gate(executableBase, commitEntries(pair('100644'))), beyondSettings, 'a seat and source that were executable at the base commit');

    reset(seed);
    refusedPair(gate(seed, commitEntries([seat('100644'), sourceOf('120000')])), 'a seat file whose source and installed copy differ', 'a source that is a symlink whose target text is the retuned seat');

    reset(seed);
    const executableManifest = gate(seed, commitEntries([...pair('100644'), manifest('100755')]));
    assert.notEqual(executableManifest.status, 0);
    assert.match(executableManifest.stderr, /refused \.agents\/factory-manifest\.json: a manifest change beyond the hashes of setting-only seat files/);
    assert.doesNotMatch(executableManifest.stderr, /explorer\.md/);
  });
});

test('the gate on main prints setting-only only when every pushed commit and the whole push are settings saves, refusing one beside a document or a merge whose whole push drops one', () => {
  withScratchRemote(({ commit, commitEntries, gate, merge, remoteMain, reset }) => {
    const seed = remoteMain();
    const saved = commitEntries([settingsSave(), ...recordedSeat(CLAUDE_RETUNED)]);
    // The entries reached the index only, and the gate admits a push only from its checked-out tree.
    reset(saved);
    const marked = gate(seed, saved);
    assert.equal(marked.status, 0, marked.stderr);
    assert.equal(marked.stdout, 'setting-only\n', 'a settings save with a recorded seat update');

    reset(seed);
    const mixed = commitEntries([settingsSave(), ...recordedSeat(CLAUDE_RETUNED), { path: 'docs/note.md', mode: '100644', content: 'docs/note.md\n' }]);
    reset(mixed);
    const beside = gate(seed, mixed);
    assert.notEqual(beside.status, 0, 'a settings save beside a document');
    assert.equal(beside.stdout, '');

    reset(seed);
    const update = commit(['docs/a.md']);
    reset(seed);
    reset(commitEntries([settingsSave(), ...recordedSeat(CLAUDE_RETUNED)]));
    merge('-s', 'ours', update);
    // The merge keeps its first parent's tree, so each commit is a settings save while the whole push also deletes
    // main's docs/a.md.
    const merged = commitEntries([settingsSave({ supplementalReviewer: { runtime: 'antigravity' } }), ...recordedSeat(edited(CLAUDE, 'maxTurns: 20', ['maxTurns: 60']))]);
    reset(merged);
    const dropped = gate(update, merged);
    assert.notEqual(dropped.status, 0, 'a merge whose commits are settings saves and whose whole push drops a document');
    assert.match(dropped.stderr, /refused docs\/a\.md/);
    assert.equal(dropped.stdout, '');
  });
});

test('a settings save with a recorded seat update reaches main without lint', () => {
  withScratchRemote(({ commitEntries, push, remoteMain, reset }) => {
    const head = commitEntries([settingsSave(), ...recordedSeat(CLAUDE_RETUNED)]);
    // The entries reached the index only, and the gate admits a push only from its checked-out tree.
    reset(head);
    const result = push();
    assert.equal(result.status, 0, result.stderr);
    assert.equal(remoteMain(), head);
    const output = result.stdout + result.stderr;
    assert.ok(output.includes('so lint is skipped'), output);
    assert.ok(!output.includes('pre-push: npm run lint'), output);
  });
});

const SETTINGS_PATH = '.agents/factory-settings.json';

// Hand-written settings texts. The base waits at on-screen with plan approval off, so always or plan approval on is a
// Tier 2 tightening and when-needed a Tier 3 loosening.
const settingsText = (settings = {}) => `${JSON.stringify({ version: 1, seats: {}, waitForOwner: 'on-screen', planApproval: false, ...settings }, null, 2)}\n`;
const settingsEntry = (content) => ({ path: SETTINGS_PATH, mode: '100644', content });

test('ANTI-REGRESSION Fabraik gate admits a settings-file-only tightening and a tightening with a valid seat companion', () => {
  withScratchRemote(({ commitEntries, gate, push, remoteMain, reset }) => {
    const base = commitEntries([settingsEntry(settingsText())]);
    reset(base);
    // Main already holds the settings file, and how it got there is not under test.
    assert.equal(push('--no-verify').status, 0);

    const alone = commitEntries([settingsEntry(settingsText({ waitForOwner: 'always' }))]);
    // The entries reached the index only, and the gate admits a push only from its checked-out tree.
    reset(alone);
    const pushed = push();
    assert.equal(pushed.status, 0, `a settings-file-only tightening: ${pushed.stderr}`);
    assert.equal(remoteMain(), alone);
    const output = pushed.stdout + pushed.stderr;
    assert.ok(output.includes('so lint is skipped'), output);
    assert.ok(!output.includes('pre-push: npm run lint'), output);

    reset(base);
    const companion = commitEntries([settingsEntry(settingsText({ planApproval: true })), ...recordedSeat(CLAUDE_RETUNED)]);
    reset(companion);
    const admitted = gate(base, companion);
    assert.equal(admitted.status, 0, `a tightening with a recorded setting-only seat update: ${admitted.stderr}`);
    assert.equal(admitted.stdout, 'setting-only\n');
  });
});

test('ANTI-REGRESSION Fabraik gate refuses an ordinary documentation push and a media push', () => {
  withScratchRemote(({ commit, gate, push, remoteMain, reset }) => {
    const seed = remoteMain();
    const settingsOnly = (result, label) => {
      assert.notEqual(result.status, 0, label);
      assert.ok(result.stderr.includes('public Fabraik takes only a settings save directly'), `${label}: ${result.stderr}`);
      assert.match(result.stderr, /pull request route/, label);
    };
    commit(['docs/note.md']);
    settingsOnly(push(), 'a documentation push');
    assert.equal(remoteMain(), seed);

    reset(seed);
    settingsOnly(gate(seed, commit(['docs/samples/x.mp4'])), 'a media push');
  });
});

test("ANTI-REGRESSION Fabraik gate admits a save that retunes only Fabraik's own seats", () => {
  withScratchRemote(({ commit, commitEntries, gate, push, remoteMain, reset }) => {
    const seed = remoteMain();
    const seat = commitEntries(recordedSeat(CLAUDE_RETUNED));
    // The entries reached the index only, and the gate admits a push only from its checked-out tree.
    reset(seat);
    const admitted = gate(seed, seat);
    assert.equal(admitted.status, 0, `a seat-only retune: ${admitted.stderr}`);
    assert.equal(admitted.stdout, 'setting-only\n');
    const pushed = push();
    assert.equal(pushed.status, 0, pushed.stderr);
    assert.equal(remoteMain(), seat);

    reset(seed);
    const retuned = commitEntries(recordedSeat(CLAUDE_RETUNED));
    reset(retuned);
    const mixed = commit(['docs/note.md']);
    const refused = gate(seed, mixed);
    assert.notEqual(refused.status, 0, 'the same seat retune with a documentation file in the push');
    assert.equal(refused.stdout, '');
  });
});

test('ANTI-REGRESSION Fabraik gate refuses a loosening, an add-on, an untiered key, a seats change or an invalid companion', () => {
  withScratchRemote(({ commitEntries, gate, reset }) => {
    const base = commitEntries([settingsEntry(settingsText())]);
    const tightened = settingsEntry(settingsText({ waitForOwner: 'always' }));
    const cases = /** @type {[string, { path: string, mode: string, content: string }[]][]} */ ([
      ['a loosening', [settingsEntry(settingsText({ waitForOwner: 'when-needed' }))]],
      ['an add-on', [settingsEntry(settingsText({ greptile: true }))]],
      ['an untiered key', [settingsEntry(settingsText({ jobHistory: true }))]],
      ['a seats change', [settingsEntry(settingsText({ seats: { claude: { explorer: { maxTurns: 40 } } } }))]],
      ['a tightening that makes the settings file executable', [{ ...tightened, mode: '100755' }]],
      // The document passes the documentation rules and is no seat change.
      ['a document beside a tightening', [tightened, { path: 'docs/note.md', mode: '100644', content: 'docs/note.md\n' }]],
      // The seat is recorded with its new hash, so only the seat's changed-lines rule refuses it.
      ['a seat changed beyond its setting lines beside a tightening', [tightened, ...recordedSeat(edited(CLAUDE_RETUNED, 'Locate the code; judge nothing.', ['Judge the code.']))]],
    ]);
    for (const [label, entries] of cases) {
      reset(base);
      const after = commitEntries(entries);
      reset(after);
      const result = gate(base, after);
      assert.notEqual(result.status, 0, label);
      assert.match(result.stderr, /pull request route/, label);
      assert.equal(result.stdout, '', label);
    }
  });
});

// The reader's own refusal of each text would quote the sentinel, and a JSON parser quotes the first ten characters of
// the text, so the check looks for the sentinel's first four. Each text but the first three reads, with its fault
// mended, as a Tier 2 change from the base and to the repaired file. Only a pushed file must be the save's own
// serialization and change a tiered key, so the last five are judged on the after side alone; null deletes the file,
// which reads as waitForOwner falling back to always.
const SENTINEL = 'zqxj-sentinel-value';
const SAVED = settingsText({ supplementalReviewer: { runtime: 'antigravity' } });
const CORRUPT_SETTINGS = [
  ['not JSON', `${SENTINEL} {`],
  ['a value the reader refuses', settingsText({ waitForOwner: SENTINEL })],
  ['a key the reader does not know', settingsText({ [SENTINEL]: true })],
  ['a byte-order mark', `\uFEFF${SAVED}`],
  ['seats null', settingsText({ supplementalReviewer: { runtime: 'antigravity' }, seats: null })],
  ['seats missing', `${JSON.stringify({ ...JSON.parse(SAVED), seats: undefined }, null, 2)}\n`],
  ['a duplicate member', SAVED.replace('"version"', `"waitForOwner": "${SENTINEL}",\n  "version"`), 'after'],
  ['a reformatted file', `${JSON.stringify(JSON.parse(SAVED), null, 4)}\n`, 'after'],
  ['a file without its final newline', SAVED.trimEnd(), 'after'],
  ['a canonical file with unchanged effective settings', `${JSON.stringify({ waitForOwner: 'on-screen', ...JSON.parse(settingsText()) }, null, 2)}\n`, 'after'],
  ['a deleted file', null, 'after'],
];

test('ANTI-REGRESSION both gates refuse a corrupt settings file without echoing it', () => {
  withScratchRemote(({ commitEntries, gate, reset }) => {
    const base = commitEntries([settingsEntry(settingsText())]);
    for (const [label, corrupt, only] of CORRUPT_SETTINGS) {
      reset(base);
      const after = commitEntries([settingsEntry(corrupt)]);
      reset(base);
      const before = commitEntries([settingsEntry(corrupt)]);
      const repaired = commitEntries([settingsEntry(settingsText({ waitForOwner: 'always' }))]);
      for (const [side, from, to] of [['after', base, after], ['before', before, repaired]].filter(([side]) => (only ?? side) === side)) {
        reset(to);
        const result = gate(from, to);
        const where = `${label} on the ${side} side`;
        assert.notEqual(result.status, 0, where);
        assert.ok(result.stderr.includes(SETTINGS_PATH), `${where}: ${result.stderr}`);
        assert.match(result.stderr, /pull request route/, where);
        assert.ok(!`${result.stdout}${result.stderr}`.includes(SENTINEL.slice(0, 4)), `${where}: ${result.stderr}`);
      }
    }
  });
});

test('the gate refuses a push whose content is not the clean checked-out tree', () => {
  withScratchRemote(({ commitEntries, gate, remoteMain, repo, reset }) => {
    const seed = remoteMain();
    const head = commitEntries([settingsSave()]);
    // The entries reached the index only, and the gate admits a push only from its checked-out tree.
    reset(head);
    const admitted = gate(seed, head);
    assert.equal(admitted.status, 0, `the control, the same change pushed as clean HEAD: ${admitted.stderr}`);

    writeFileSync(join(repo, SETTINGS_PATH), 'edited after the commit\n');
    const dirty = gate(seed, head);
    assert.notEqual(dirty.status, 0, 'a tracked file modified after the pushed commit');
    assert.match(dirty.stderr, /uncommitted changes/);
    assert.match(dirty.stderr, /pull request route/);

    reset(seed);
    const notCheckedOut = gate(seed, head);
    assert.notEqual(notCheckedOut.status, 0, 'a pushed commit that is not the checked-out one');
    assert.match(notCheckedOut.stderr, /not the checked-out content/);
    assert.match(notCheckedOut.stderr, /pull request route/);
  });
});
