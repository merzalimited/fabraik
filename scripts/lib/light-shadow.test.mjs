// Tests for the Light shadow sample (`scripts/light-shadow.mjs`, `scripts/lib/light-shadow.mjs`): matching Full and
// Light findings, the shadow line a pull request body carries, and the catch-rate report over merged pull requests.
// Repo-only: the report CLI is run against a fake `gh` on a prepended PATH.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { compareFindings, parseShadowLine, shadowLine, summarise } from './light-shadow.mjs';
import { main } from '../light-shadow.mjs';

const SCRIPT = fileURLToPath(new URL('../light-shadow.mjs', import.meta.url));
const scratch = mkdtempSync(join(tmpdir(), 'light-shadow-'));
after(() => rmSync(scratch, { recursive: true, force: true }));

const HEAD = 'a'.repeat(40);
const line = (fields) => `Light shadow: head=${HEAD} runtime=${fields.runtime} model=${fields.model} full=${fields.full} light=${fields.light} caught=${fields.caught}`;

// new behaviour
test('light-shadow: findings match one to one by file and nearby line, so an unrelated finding in the same file is not a catch', () => {
  const full = [{ file: 'a.mjs', line: 3 }, { file: 'a.mjs', line: 3 }, { file: 'a.mjs', line: 40 }];
  const light = [{ file: 'A.mjs', line: 5 }];
  assert.deepEqual(compareFindings(full, light), { full: 2, light: 1, caught: 1 });

  const at = (lineNumber) => ({ file: 'a.mjs', line: lineNumber });
  assert.deepEqual(compareFindings([at(3)], [at(20)]), { full: 1, light: 1, caught: 0 });
  assert.deepEqual(compareFindings([at(3)], [at(6)]), { full: 1, light: 1, caught: 1 });
  assert.deepEqual(compareFindings([at(3)], [at(7)]), { full: 1, light: 1, caught: 0 });
  assert.deepEqual(compareFindings([at(10)], [at(10), at(11)]), { full: 1, light: 2, caught: 1 });
});

// new behaviour
test('light-shadow: the shadow line round-trips and hostile lines are refused', () => {
  const measured = { head: HEAD, runtime: 'claude', model: 'sonnet', full: 4, light: 3, caught: 3 };
  assert.equal(shadowLine(measured), line(measured));
  assert.deepEqual(parseShadowLine(shadowLine(measured)), measured);
  const sha256 = { ...measured, head: 'b'.repeat(64), runtime: 'codex', model: 'gpt-6.1-terra' };
  assert.deepEqual(parseShadowLine(shadowLine(sha256)), sha256);

  const notRun = { state: 'not run' };
  assert.equal(shadowLine(notRun), 'Light shadow: not run');
  assert.deepEqual(parseShadowLine('Light shadow: not run'), notRun);
  for (const cause of ['no Full attempt on the light head', 'light seat invalid', 'model not the pin']) {
    const unavailable = { state: 'unavailable', cause };
    assert.equal(shadowLine(unavailable), `Light shadow: unavailable (${cause})`);
    assert.deepEqual(parseShadowLine(`Light shadow: unavailable (${cause})`), unavailable);
  }

  const base = { runtime: 'claude', model: 'sonnet', full: 2, light: 2, caught: 2 };
  for (const hostile of [
    line({ ...base, caught: 5 }),
    line({ ...base, full: '1e3' }),
    `${line(base)} extra=1`,
    line({ ...base, runtime: 'antigravity' }),
  ]) assert.equal(parseShadowLine(hostile), null, hostile);
});

/** Writes a fake `gh` that answers `pr list` with the given merged pull requests, and returns its folder. */
function fakeGh(name, pulls) {
  const dir = join(scratch, name);
  const bin = join(dir, 'bin');
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(dir, 'pulls.json'), JSON.stringify(pulls));
  writeFileSync(join(bin, 'gh'), `#!/usr/bin/env node
const args = process.argv.slice(2);
const want = ['pr', 'list', '--state', 'merged', '--limit', '200', '--json', 'number,body'];
if (args.join(' ') !== want.join(' ')) { console.error('unexpected gh call: ' + args.join(' ')); process.exit(1); }
process.stdout.write(require('node:fs').readFileSync(${JSON.stringify(join(dir, 'pulls.json'))}, 'utf8'));
`, { mode: 0o755 });
  return bin;
}

/** Runs the report CLI with a fake `gh` that answers `pr list` with the given merged pull requests. */
function runReport(name, pulls) {
  const bin = fakeGh(name, pulls);
  return spawnSync(process.execPath, [SCRIPT, 'report'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` },
  });
}

// new behaviour
test('light-shadow: the report counts one well-formed line per merged pull request and says unavailable with no Full findings', () => {
  const claude = line({ runtime: 'claude', model: 'sonnet', full: 4, light: 3, caught: 3 });
  const codex = line({ runtime: 'codex', model: 'gpt-6.1-terra', full: 4, light: 2, caught: 1 });
  const positive = runReport('positive', [
    { number: 11, body: `Summary.\n\n${claude}\n` },
    { number: 12, body: `${codex}\n` },
    { number: 13, body: `${claude}\n${claude}\n` },
    { number: 14, body: 'Light shadow: head=xyz runtime=claude model=sonnet full=1 light=1 caught=1\n' },
    { number: 15, body: 'No shadow here.\n' },
  ]);
  assert.equal(positive.status, 0, positive.stderr);
  assert.match(positive.stdout, /^Light shadow catch rate: 4\/8 Full findings matched by file and line within 3 \(50%\) over 2 shadowed pull requests, models .*sonnet.*gpt-6\.1-terra|^Light shadow catch rate: 4\/8 Full findings matched by file and line within 3 \(50%\) over 2 shadowed pull requests, models .*gpt-6\.1-terra.*sonnet/m);
  assert.match(positive.stdout, /^Missed: .*#11.*#12/m);
  assert.match(positive.stdout, /^Skipped: 2$/m);
  assert.match(positive.stdout, /^Body lines are trusted as published \(D2\)\.$/m);

  const none = line({ runtime: 'claude', model: 'sonnet', full: 0, light: 1, caught: 0 });
  const negative = runReport('negative', [{ number: 21, body: `${none}\n` }, { number: 22, body: `${none}\n` }]);
  assert.equal(negative.status, 3, negative.stderr);
  assert.match(negative.stdout, /unavailable \(no Full findings across 2 shadowed pull requests\)/);
  assert.doesNotMatch(negative.stdout, /catch rate: \d/);
});

// new behaviour: card #352 repair: one Light finding catches at most one Full finding, so caught never exceeds full or light.
test('light-shadow: a line whose caught count exceeds its full or light count is refused and skipped by the report', () => {
  const overLight = line({ runtime: 'claude', model: 'claude-sonnet-5-5', full: 4, light: 0, caught: 4 });
  const overFull = line({ runtime: 'claude', model: 'claude-sonnet-5-5', full: 2, light: 5, caught: 3 });
  for (const text of [overLight, overFull]) assert.equal(parseShadowLine(text), null, text);
  const summary = summarise([{ number: 41, body: `${overLight}\n` }]);
  assert.equal(summary.skipped, 1);
  assert.equal(summary.shadowed, 0);
});

// new behaviour: card #352 repair: a reviewer may give a finding's line as a range, an `L`-labelled line or prose.
test('light-shadow: line ranges and labelled lines match by interval, and unparsed lines only by equal text', () => {
  const at = (lineValue) => ({ file: 'src/a.mjs', line: lineValue });
  const caught = (fullLine, lightLine) => compareFindings([at(fullLine)], [at(lightLine)]).caught;
  assert.equal(caught('42-48', 42), 1, "Full '42-48' against Light 42");
  assert.equal(caught('L42', '40-41'), 1, "Full 'L42' against Light '40-41'");
  assert.equal(caught('top of file', ' top of file '), 1, "Full 'top of file' against Light ' top of file '");
  assert.equal(caught('42-48', 52), 0, "Full '42-48' against Light 52");
  assert.equal(caught('top of file', 'end of file'), 0, "Full 'top of file' against Light 'end of file'");
  assert.equal(caught('top of file', 1), 0, "Full 'top of file' against Light 1");
  assert.equal(compareFindings([at('42-48'), at('42-48')], []).full, 1, 'two Full findings on the same range are one');
  assert.equal(caught('0', 1), 0, "Full '0' against Light 1");
  assert.equal(caught('44-42', 43), 0, "Full '44-42' against Light 43");
  assert.equal(caught('44-42', '44-42'), 1, "Full '44-42' against Light '44-42'");
  assert.equal(caught('9007199254740993', '9007199254740992'), 0, "Full '9007199254740993' against Light '9007199254740992'");
  assert.equal(caught('42-9007199254740993', 43), 0, "Full '42-9007199254740993' against Light 43");
  assert.deepEqual(compareFindings([at(42), at('L42')], [at(42)]), { full: 1, light: 1, caught: 1 }, "Full [42, 'L42'] against Light [42]");
  assert.deepEqual(compareFindings([{ file: 'src/button.ts', line: '12:42-42' }, { file: 'src/button.ts:12', line: 'L42' }],
    [{ file: 'src/button.ts', line: '12:42-42' }]), { full: 2, light: 1, caught: 1 },
  "Full [src/button.ts '12:42-42', src/button.ts:12 'L42'] against Light [src/button.ts '12:42-42']");
});

// new behaviour: card #352 repair: Node's spawnSync refuses output past 1 MiB by default, and merged bodies exceed it.
test('light-shadow: the report reads a merged pull request response larger than 1 MiB', (t) => {
  const measured = line({ runtime: 'claude', model: 'claude-sonnet-5-5', full: 2, light: 1, caught: 1 });
  const bin = fakeGh('large', [{ number: 31, body: `${'filler\n'.repeat(Math.ceil((1.5 * 1024 * 1024) / 7) + 1)}${measured}\n` }]);
  const printed = [];
  t.mock.method(console, 'log', (text) => printed.push(text));
  t.mock.method(console, 'error', (text) => printed.push(text));
  const path = process.env.PATH;
  process.env.PATH = `${bin}${delimiter}${path}`;
  let status;
  try {
    status = main(['report']);
  } finally {
    process.env.PATH = path;
  }
  assert.equal(status, 0, printed.join('\n'));
  assert.match(printed.join('\n'), /^Light shadow catch rate: 1\/2/m);
});
