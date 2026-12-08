// job-history.test.mjs — the v1 job history codec and recorder: what a reader takes from a history file, what a writer
// may emit, and where and how the recorder stores a line under the trusted state root.
// Every expected record and line below is written out by hand from the v1 contract, never derived from the golden
// fixture's bytes or the serializer; the fixture beside this file holds the contract's seventeen lines, nine valid and
// eight each breaking one rule.
// Run: node --test scripts/lib/job-history.test.mjs   (or `npm run test:scripts`)
// Price tag: one read of the golden fixture, a few temporary Git checkouts, and about 1 s for the concurrency test's
// eight child processes, the one cost that proves appends from separate processes never interleave.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { JOB_HISTORY_SCHEMA, parseJobHistory, recordJobEvent, serializeJobRecord } from './job-history.mjs';
import { gitExecutable } from './posix-shell.mjs';

const MODULE = join(dirname(fileURLToPath(import.meta.url)), 'job-history.mjs');
const GOLDEN = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'job-history.golden.jsonl'), 'utf8');

// Golden lines 1 to 9, in order.
const VALID = [
  {
    schema: 1,
    event: { value: 'claim', source: 'observed' },
    at: { value: '2026-01-05T09:00:00.000Z', source: 'observed' },
    repository: { value: 'example-owner/example-repo', source: 'declared' },
    issue: { value: 42, source: 'declared' },
    parent: { value: 40, source: 'observed' },
    runtime: { value: 'claude', source: 'observed' },
    session: { value: '3f2b8c1e-7d4a-4e6b-9a1c-5d8e2f7b6a90', source: 'observed' },
  },
  {
    schema: 1,
    event: { value: 'start', source: 'observed' },
    phase: { value: 'plan', source: 'observed' },
    at: { value: '2026-01-05T09:05:00.000Z', source: 'observed' },
    repository: { value: 'example-owner/example-repo', source: 'observed' },
    issue: { value: 42, source: 'declared' },
    runtime: { value: 'claude', source: 'observed' },
    session: { value: '3f2b8c1e-7d4a-4e6b-9a1c-5d8e2f7b6a90', source: 'observed' },
  },
  {
    schema: 1,
    event: { value: 'build', source: 'observed' },
    phase: { value: 'build', source: 'observed' },
    at: { value: '2026-01-05T10:00:00.000Z', source: 'observed' },
    repository: { value: 'example-owner/example-repo', source: 'observed' },
    issue: { value: 42, source: 'observed' },
    runtime: { value: 'codex', source: 'observed' },
    session: { value: '019b2c3d-4e5f-7a6b-8c9d-0e1f2a3b4c5d', source: 'observed' },
  },
  {
    schema: 1,
    event: { value: 'verify', source: 'observed' },
    phase: { value: 'verify', source: 'observed' },
    at: { value: '2026-01-05T10:20:00.000Z', source: 'observed' },
    repository: { value: 'example-owner/example-repo', source: 'observed' },
    issue: { value: 42, source: 'observed' },
  },
  {
    schema: 1,
    event: { value: 'review', source: 'observed' },
    phase: { value: 'review', source: 'observed' },
    at: { value: '2026-01-05T11:00:00.000Z', source: 'observed' },
    repository: { value: 'example-owner/example-repo', source: 'observed' },
    issue: { value: 42, source: 'observed' },
  },
  {
    schema: 1,
    event: { value: 'deliver', source: 'observed' },
    phase: { value: 'deliver', source: 'observed' },
    at: { value: '2026-01-05T11:30:00.000Z', source: 'observed' },
    repository: { value: 'example-owner/example-repo', source: 'observed' },
    issue: { value: 42, source: 'declared' },
    pr: { value: 57, source: 'observed' },
  },
  {
    schema: 1,
    event: { value: 'merge', source: 'observed' },
    at: { value: '2026-01-05T11:45:00.000Z', source: 'observed' },
    repository: { value: 'example-owner/example-repo', source: 'observed' },
    issue: { value: 42, source: 'declared' },
    pr: { value: 57, source: 'observed' },
  },
  {
    schema: 1,
    event: { value: 'closeout', source: 'observed' },
    at: { value: '2026-01-05T12:00:00.000Z', source: 'observed' },
    repository: { value: 'example-owner/example-repo', source: 'observed' },
    issue: { value: 42, source: 'declared' },
  },
  {
    schema: 1,
    event: { value: 'check', source: 'observed' },
    at: { value: '2026-01-05T10:25:00.000Z', source: 'observed' },
    repository: { value: 'example-owner/example-repo', source: 'observed' },
    issue: { value: 42, source: 'observed' },
    check: {
      value: {
        started: '2026-01-05T10:24:58.500Z',
        elapsedMs: 1500,
        command: 0,
        receipt: 1,
        tests: { pass: 12, skip: 1, todo: 0, cancelled: 0, fail: 0 },
        head: '0123456789abcdef0123456789abcdef01234567',
        diff: 'none',
        evidence: '89abcdef01234567',
      },
      source: 'observed',
    },
  },
];

test('golden fixture parses to its nine records and eight numbered problems', () => {
  assert.equal(JOB_HISTORY_SCHEMA, 1);
  const { records, problems } = parseJobHistory(GOLDEN);
  assert.deepEqual(records, VALID);
  assert.deepEqual(problems, [
    { line: 10, kind: 'malformed' },
    { line: 11, kind: 'unsupported-schema' },
    { line: 12, kind: 'invalid' },
    { line: 13, kind: 'invalid' },
    { line: 14, kind: 'invalid' },
    { line: 15, kind: 'noncanonical' },
    { line: 16, kind: 'oversize' },
    { line: 17, kind: 'unterminated' },
  ]);
});

test('each valid golden line serializes back to its exact bytes', () => {
  const lines = GOLDEN.split('\n');
  VALID.forEach((record, index) => {
    assert.equal(serializeJobRecord(record), `${lines[index]}\n`, `golden line ${index + 1}`);
  });
});

test('an empty line between records is skipped and keeps the line numbers of the rest', () => {
  const lines = GOLDEN.split('\n');
  const { records, problems } = parseJobHistory(`${lines[0]}\n\n{\n${lines[1]}\n`);
  assert.deepEqual(records, [VALID[0], VALID[1]]);
  assert.deepEqual(problems, [{ line: 3, kind: 'malformed' }]);
});

test('serializer refuses a free-text key, a path-shaped repository, a session of the wrong runtime form and a session without its runtime', () => {
  const variant = (change, base = 0) => {
    const record = structuredClone(VALID[base]);
    change(record);
    return record;
  };
  assert.doesNotThrow(() => serializeJobRecord(variant(() => {})));
  const refused = {
    'a free-text key': variant((record) => { record.title = { value: 'x', source: 'declared' }; }),
    'a path-shaped repository': variant((record) => { record.repository.value = '/home/someone/repo'; }),
    'a claude session that is not an ID': variant((record) => { record.session.value = 'confidential-project-name'; }),
    'a claude session holding a UUID v7': variant((record) => { record.session.value = '019b2c3d-4e5f-7a6b-8c9d-0e1f2a3b4c5d'; }),
    'a session without its runtime': variant((record) => { delete record.runtime; }),
  };
  for (const [name, record] of Object.entries(refused)) {
    assert.throws(() => serializeJobRecord(record), Error, name);
  }
});

test('serializer refuses a phase on the wrong event, a declared timestamp and a codex session of the wrong variant', () => {
  const variant = (change, base = 0) => {
    const record = structuredClone(VALID[base]);
    change(record);
    return record;
  };
  assert.doesNotThrow(() => serializeJobRecord(variant(() => {})));
  assert.doesNotThrow(() => serializeJobRecord(variant(() => {}, 2)));
  const refused = {
    'a phase on an event that opens none': variant((record) => { record.phase = { value: 'plan', source: 'observed' }; }),
    'a phase-opening event without its phase': variant((record) => { delete record.phase; }, 1),
    'a phase-opening event with the wrong phase': variant((record) => { record.phase.value = 'build'; }, 1),
    'a declared timestamp': variant((record) => { record.at.source = 'declared'; }),
    'a codex session of the wrong variant': variant((record) => { record.session.value = '019b2c3d-4e5f-7a6b-cc9d-0e1f2a3b4c5d'; }, 2),
  };
  for (const [name, record] of Object.entries(refused)) {
    assert.throws(() => serializeJobRecord(record), Error, name);
  }
});

test('serializer and reader refuse a timestamp that is no calendar instant', () => {
  for (const at of ['2026-02-30T00:00:00.000Z', '2026-99-99T99:99:99.999Z']) {
    const record = structuredClone(VALID[0]);
    record.at.value = at;
    assert.throws(() => serializeJobRecord(record), Error, at);
    const line = serializeJobRecord(VALID[0]).replace(VALID[0].at.value, at);
    assert.deepEqual(parseJobHistory(line), { records: [], problems: [{ line: 1, kind: 'invalid' }] }, at);
  }
});

test('serializer accepts a check summary and refuses one carrying a free-text field, a reason string, a path or a check on another event', () => {
  const variant = (change, base = 8) => {
    const record = structuredClone(VALID[base]);
    change(record);
    return record;
  };
  assert.doesNotThrow(() => serializeJobRecord(variant(() => {})));
  const refused = {
    'a free-text label inside the check': variant((record) => { record.check.value.label = 'npm test'; }),
    'a reason string as the command outcome': variant((record) => { record.check.value.command = 'spawn failed (ENOENT)'; }),
    'a path as the evidence': variant((record) => { record.check.value.evidence = '/home/someone/x'; }),
    'a check on another event': variant((record) => { record.check = structuredClone(VALID[8].check); }, 3),
    'a check event without its check': variant((record) => { delete record.check; }),
    'a check without its receipt': variant((record) => { delete record.check.value.receipt; }),
    'a check without its command': variant((record) => { delete record.check.value.command; }),
    'evidence beside a receipt that was not written': variant((record) => { record.check.value.receipt = 'not-written'; }),
    'a pull request on a check': variant((record) => { record.pr = { value: 57, source: 'observed' }; }),
    'a free-text receipt outcome': variant((record) => { record.check.value.receipt = 'failed'; }),
    'a head that is not a commit': variant((record) => { record.check.value.head = 'abc'; }),
    'a diff that is not a fingerprint': variant((record) => { record.check.value.diff = 'abc'; }),
    'a head held in an array': variant((record) => { record.check.value.head = [record.check.value.head]; }),
    'a diff given as a number': variant((record) => { record.check.value.diff = 1234567890123456; }),
    'an event name held in an array': variant((record) => { record.event.value = ['check']; delete record.check; }),
    'a check key holding undefined': variant((record) => { record.check.value.tests = undefined; }),
  };
  for (const [name, record] of Object.entries(refused)) {
    assert.throws(() => serializeJobRecord(record), /outside the v1 contract/, name);
  }
});

test('the reader reports a check whose head or diff is not a string as invalid and keeps the records around it', () => { // new behaviour
  const lines = GOLDEN.split('\n');
  const check = lines[8];
  const head = '"head":"0123456789abcdef0123456789abcdef01234567"';
  const diff = '"diff":"none"';
  assert.ok(check.includes(head) && check.includes(diff));
  const text = [
    lines[0],
    check.replace(head, '"head":["0123456789abcdef0123456789abcdef01234567"]'),
    check.replace(diff, '"diff":1234567890123456'),
    lines[1],
    '',
  ].join('\n');
  assert.deepEqual(parseJobHistory(text), {
    records: [VALID[0], VALID[1]],
    problems: [{ line: 2, kind: 'invalid' }, { line: 3, kind: 'invalid' }],
  });
});

test('the largest valid check record fits in one 1024-byte line', () => {
  const segment = 'a'.repeat(100);
  const record = {
    schema: 1,
    event: { value: 'check', source: 'observed' },
    at: { value: '2026-01-05T10:25:00.000Z', source: 'observed' },
    repository: { value: `${segment}/${segment}`, source: 'declared' },
    issue: { value: Number.MAX_SAFE_INTEGER, source: 'declared' },
    runtime: { value: 'claude', source: 'observed' },
    session: { value: '3f2b8c1e-7d4a-4e6b-9a1c-5d8e2f7b6a90', source: 'observed' },
    check: {
      value: {
        started: '2026-01-05T10:24:58.500Z',
        elapsedMs: Number.MAX_SAFE_INTEGER,
        command: 4294967295,
        receipt: 4294967295,
        tests: { pass: Number.MAX_SAFE_INTEGER, skip: Number.MAX_SAFE_INTEGER, todo: Number.MAX_SAFE_INTEGER, cancelled: Number.MAX_SAFE_INTEGER, fail: Number.MAX_SAFE_INTEGER },
        head: '0123456789abcdef0123456789abcdef01234567',
        diff: '0123456789abcdef',
        evidence: '89abcdef01234567',
      },
      source: 'observed',
    },
  };
  let line = '';
  assert.doesNotThrow(() => { line = serializeJobRecord(record); });
  assert.ok(Buffer.byteLength(line) <= 1024, `${Buffer.byteLength(line)} bytes`);
});

// Golden lines 4 and 5, copied from the v1 contract's fixture text.
const LINE_4 = '{"schema":1,"event":{"value":"verify","source":"observed"},"phase":{"value":"verify","source":"observed"},"at":{"value":"2026-01-05T10:20:00.000Z","source":"observed"},"repository":{"value":"example-owner/example-repo","source":"observed"},"issue":{"value":42,"source":"observed"}}';
const LINE_5 = '{"schema":1,"event":{"value":"review","source":"observed"},"phase":{"value":"review","source":"observed"},"at":{"value":"2026-01-05T11:00:00.000Z","source":"observed"},"repository":{"value":"example-owner/example-repo","source":"observed"},"issue":{"value":42,"source":"observed"}}';
const AT_4 = () => new Date('2026-01-05T10:20:00.000Z');
const AT_5 = () => new Date('2026-01-05T11:00:00.000Z');
const EVENTS = ['claim', 'start', 'build', 'verify', 'review', 'deliver', 'merge', 'closeout'];
const ON = '{"version":1,"seats":{},"jobHistory":true}';
const REPOSITORY_FOLDER = ['fabraik', 'job-history', 'github.com', 'example-owner', 'example-repo'];
const GIT = gitExecutable();
const COMMIT = ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty'];
// Every cause the contract admits, so a line can be checked against the vocabulary without naming which one applies.
const FAILURE_LINE = /^job history: not recorded \((claim|start|build|verify|review|deliver|merge|closeout)\): (settings-unreadable|not-a-github-origin|state-root-in-checkout|redirected-folder|not-a-regular-file|(read-failed|write-failed|short-write)( E[A-Z0-9]{1,15})?|module-unavailable)$/;

/**
 * A temporary folder holding a state root and any number of Git checkouts of the example origin, removed after the
 * test. The recorder's environment drops the caller's session variables so no runtime or session reaches a line.
 */
function fixture(t) {
  const base = mkdtempSync(join(tmpdir(), 'job-history-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  assert.ok(GIT, 'job history fixtures need Git: gitExecutable() found none on PATH');
  const state = join(base, 'state');
  mkdirSync(state);
  /** @type {NodeJS.ProcessEnv} */
  const gitEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith('GIT_')
    && !['CLAUDE_CODE_SESSION_ID', 'CODEX_THREAD_ID'].includes(name)));
  Object.assign(gitEnv, { GIT_CONFIG_GLOBAL: join(base, 'no-global-config'), GIT_CONFIG_NOSYSTEM: '1' });
  const git = (cwd, ...args) => execFileSync(/** @type {string} */ (GIT), args, { cwd, env: gitEnv, stdio: ['ignore', 'pipe', 'pipe'] });
  /** @param {string} name @param {{ branch?: string, settings?: string | null }} [options] null leaves no settings file */
  const checkout = (name, { branch = 'job/42', settings = ON } = {}) => {
    const root = join(base, name);
    git(base, 'init', '-q', '-b', branch, root);
    git(root, ...COMMIT, '-m', 'first');
    git(root, 'remote', 'add', 'origin', 'https://github.com/example-owner/example-repo.git');
    if (settings !== null) {
      mkdirSync(join(root, '.agents'));
      writeFileSync(join(root, '.agents', 'factory-settings.json'), settings);
    }
    return root;
  };
  const env = (stateRoot = state) => ({ ...gitEnv, XDG_STATE_HOME: stateRoot });
  const historyFile = (stateRoot = state, issue = 42) => join(stateRoot, ...REPOSITORY_FOLDER, `${issue}.jsonl`);
  return { base, state, checkout, env, historyFile };
}

/** @typedef {{ event: { value: string }, pr?: { value: number } }} StoredRecord the fields these tests read from a parsed record */

// The failure lines a recorder printed, one string per line without its LF.
function capture() {
  /** @type {string[]} */
  const lines = [];
  return { lines, output: (/** @type {string} */ line) => { lines.push(line); } };
}

// recordJobEvent's outcome, with a throw escaping it failing the test as an assertion rather than an error.
function recordWithoutThrow(/** @type {Parameters<typeof recordJobEvent>} */ ...args) {
  /** @type {ReturnType<typeof recordJobEvent> | undefined} */
  let result;
  assert.doesNotThrow(() => { result = recordJobEvent(...args); });
  return result?.outcome;
}

test('off writes and prints nothing', (t) => {
  const { state, checkout, env } = fixture(t);
  for (const [name, settings] of Object.entries({ 'no-file': null, 'no-key': '{"version":1,"seats":{}}', false: '{"version":1,"seats":{},"jobHistory":false}' })) {
    const { lines, output } = capture();
    const result = recordJobEvent('verify', { root: checkout(name, { settings }) }, { env: env(), output, now: AT_4 });
    assert.equal(result.outcome, 'off', name);
    assert.deepEqual(lines, [], name);
  }
  assert.equal(existsSync(join(state, 'fabraik')), false, 'nothing is created under the state root');
});

test('two checkouts of one origin append to one file under the repository key', (t) => {
  const { checkout, env, historyFile } = fixture(t);
  const { lines, output } = capture();
  const first = recordJobEvent('verify', { root: checkout('one') }, { env: env(), output, now: AT_4 });
  assert.equal(first.outcome, 'written');
  assert.equal(readFileSync(historyFile(), 'utf8'), `${LINE_4}\n`);
  const second = recordJobEvent('review', { root: checkout('two') }, { env: env(), output, now: AT_5 });
  assert.equal(second.outcome, 'written');
  assert.equal(readFileSync(historyFile(), 'utf8'), `${LINE_4}\n${LINE_5}\n`);
  assert.deepEqual(lines, []);
});

test('an event already recorded for the job is not appended again', (t) => {
  const { checkout, env, historyFile } = fixture(t);
  const root = checkout('one');
  const { lines, output } = capture();
  const record = (event, facts = {}) => recordJobEvent(event, { root, ...facts }, { env: env(), output, now: AT_4 }).outcome;
  assert.equal(record('verify'), 'written');
  assert.equal(record('verify'), 'present');
  assert.equal(readFileSync(historyFile(), 'utf8'), `${LINE_4}\n`);
  // A deliver or merge record counts as present only for the same pull request.
  assert.equal(record('deliver', { pr: 57 }), 'written');
  assert.equal(record('deliver', { pr: 57 }), 'present');
  assert.equal(record('deliver', { pr: 58 }), 'written');
  assert.equal(record('merge', { pr: 57 }), 'written');
  assert.equal(record('merge', { pr: 57 }), 'present');
  const { records, problems } = parseJobHistory(readFileSync(historyFile(), 'utf8'));
  assert.deepEqual(problems, []);
  assert.deepEqual(/** @type {StoredRecord[]} */ (records).map((entry) => [entry.event.value, entry.pr?.value]), [['verify', undefined], ['deliver', 57], ['deliver', 58], ['merge', 57]]);
  assert.deepEqual(lines, []);
});

test('a check record is appended on every call while every other event stays once', (t) => {
  const { checkout, env, historyFile } = fixture(t);
  const root = checkout('one');
  const { lines, output } = capture();
  const check = { started: '2026-01-05T10:24:58.500Z', elapsedMs: 1500, command: 0, receipt: 0, evidence: '89abcdef01234567' };
  const record = (event, facts = {}) => recordJobEvent(event, { root, ...facts }, { env: env(), output, now: AT_4 }).outcome;
  assert.equal(record('check', { check }), 'written');
  assert.equal(record('check', { check }), 'written');
  assert.equal(record('verify'), 'written');
  assert.equal(record('verify'), 'present');
  assert.equal(record('check', { check }), 'written');
  const { records, problems } = parseJobHistory(readFileSync(historyFile(), 'utf8'));
  assert.deepEqual(problems, []);
  assert.deepEqual(/** @type {StoredRecord[]} */ (records).map((entry) => entry.event.value), ['check', 'check', 'verify', 'check']);
  assert.deepEqual(lines, []);
});

test('a state root inside a checkout is refused before any read or write', (t) => {
  const { checkout, env, historyFile } = fixture(t);
  const root = checkout('one');
  const refusal = 'job history: not recorded (verify): state-root-in-checkout';

  // The checkout itself as the state root: no folder is created in it.
  const atRoot = capture();
  assert.equal(recordWithoutThrow('verify', { root }, { env: env(root), output: atRoot.output, now: AT_4 }), 'failed');
  assert.deepEqual(atRoot.lines, [refusal]);
  assert.equal(existsSync(join(root, 'fabraik')), false);

  // A state root below the checkout already holding the event: the refusal comes before the read that would find it.
  const nested = join(root, 'nested', 'state');
  mkdirSync(join(nested, ...REPOSITORY_FOLDER), { recursive: true });
  writeFileSync(historyFile(nested), `${LINE_4}\n`);
  const below = capture();
  assert.equal(recordJobEvent('verify', { root }, { env: env(nested), output: below.output, now: AT_4 }).outcome, 'failed');
  assert.deepEqual(below.lines, [refusal]);
  assert.equal(readFileSync(historyFile(nested), 'utf8'), `${LINE_4}\n`);
});

// The XDG Base Directory specification: a missing destination folder is created with permission 0700.
test('a missing state root is created private outside a checkout and refused inside one', (t) => {
  const { base, checkout, env, historyFile } = fixture(t);
  const root = checkout('one');

  // Outside a checkout: every missing folder from the state root down is created owner-only.
  const fresh = join(base, 'fresh', 'state');
  const outside = capture();
  assert.equal(recordJobEvent('verify', { root }, { env: env(fresh), output: outside.output, now: AT_4 }).outcome, 'written');
  assert.deepEqual(outside.lines, []);
  assert.equal(readFileSync(historyFile(fresh), 'utf8'), `${LINE_4}\n`);
  if (process.platform !== 'win32') {
    const created = [join(base, 'fresh'), fresh];
    for (const name of REPOSITORY_FOLDER) created.push(join(created[created.length - 1], name));
    for (const folder of created) assert.equal(statSync(folder).mode & 0o777, 0o700, folder);
  }

  // Inside a checkout: refused before any folder is created.
  const inside = capture();
  assert.equal(recordJobEvent('verify', { root }, { env: env(join(root, 'missing', 'state')), output: inside.output, now: AT_4 }).outcome, 'failed');
  assert.deepEqual(inside.lines, ['job history: not recorded (verify): state-root-in-checkout']);
  assert.equal(existsSync(join(root, 'missing')), false);

  // A missing folder named .git on the way to the state root is refused although no checkout is above it.
  const plain = join(base, 'plain');
  mkdirSync(plain);
  const named = capture();
  assert.equal(recordJobEvent('verify', { root }, { env: env(join(plain, '.git', 'state')), output: named.output, now: AT_4 }).outcome, 'failed');
  assert.deepEqual(named.lines, ['job history: not recorded (verify): state-root-in-checkout']);
  assert.deepEqual(readdirSync(plain), []);
});

// Git's own repository discovery: a .git file, or a .git folder holding HEAD, marks a checkout; any other .git does not.
test('only a .git file or a .git folder with HEAD above the state root counts as a checkout', (t) => {
  const { base, checkout, env } = fixture(t);
  const root = checkout('one');

  // An empty .git folder above the state root is not a checkout.
  const folderAbove = join(base, 'git-folder');
  const folderState = join(folderAbove, 'state');
  mkdirSync(join(folderAbove, '.git'), { recursive: true });
  mkdirSync(folderState);
  const empty = capture();
  assert.equal(recordWithoutThrow('verify', { root }, { env: env(folderState), output: empty.output, now: AT_4 }), 'written');
  assert.deepEqual(empty.lines, []);

  // The same folder holding HEAD is.
  writeFileSync(join(folderAbove, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  const withHead = capture();
  assert.equal(recordWithoutThrow('review', { root }, { env: env(folderState), output: withHead.output, now: AT_5 }), 'failed');
  assert.deepEqual(withHead.lines, ['job history: not recorded (review): state-root-in-checkout']);

  // A .git file, as a linked worktree has, is.
  const fileAbove = join(base, 'git-file');
  const fileState = join(fileAbove, 'state');
  mkdirSync(fileState, { recursive: true });
  writeFileSync(join(fileAbove, '.git'), 'gitdir: elsewhere\n');
  const gitFile = capture();
  assert.equal(recordWithoutThrow('verify', { root }, { env: env(fileState), output: gitFile.output, now: AT_4 }), 'failed');
  assert.deepEqual(gitFile.lines, ['job history: not recorded (verify): state-root-in-checkout']);
});

test('a redirected folder below the state root is refused on read and on write', (t) => {
  const { base, state, checkout, env } = fixture(t);
  const root = checkout('one');
  const owner = join(state, 'fabraik', 'job-history', 'github.com', 'example-owner');
  mkdirSync(dirname(owner), { recursive: true });
  const refusal = 'job history: not recorded (verify): redirected-folder';

  // Redirected to a folder holding the event: it neither suppresses the record nor receives one.
  const holding = join(base, 'elsewhere-holding');
  mkdirSync(join(holding, 'example-repo'), { recursive: true });
  writeFileSync(join(holding, 'example-repo', '42.jsonl'), `${LINE_4}\n`);
  symlinkSync(holding, owner, 'junction');
  const onRead = capture();
  assert.equal(recordJobEvent('verify', { root }, { env: env(), output: onRead.output, now: AT_4 }).outcome, 'failed');
  assert.deepEqual(onRead.lines, [refusal]);
  assert.equal(readFileSync(join(holding, 'example-repo', '42.jsonl'), 'utf8'), `${LINE_4}\n`);

  // Redirected to an empty folder: nothing is created through the link.
  rmSync(owner);
  const empty = join(base, 'elsewhere-empty');
  mkdirSync(empty);
  symlinkSync(empty, owner, 'junction');
  const onWrite = capture();
  assert.equal(recordJobEvent('verify', { root }, { env: env(), output: onWrite.output, now: AT_4 }).outcome, 'failed');
  assert.deepEqual(onWrite.lines, [refusal]);
  assert.equal(existsSync(join(empty, 'example-repo')), false);
});

test('a linked history file is refused', (t) => {
  const { base, state, checkout, env, historyFile } = fixture(t);
  const root = checkout('one');
  mkdirSync(join(state, ...REPOSITORY_FOLDER), { recursive: true });
  const refusal = 'job history: not recorded (verify): not-a-regular-file';

  // A hard link to a file outside, holding another event so the read alone cannot settle the record.
  const outside = join(base, 'outside.jsonl');
  writeFileSync(outside, `${LINE_5}\n`);
  linkSync(outside, historyFile());
  const hard = capture();
  assert.equal(recordJobEvent('verify', { root }, { env: env(), output: hard.output, now: AT_4 }).outcome, 'failed');
  assert.deepEqual(hard.lines, [refusal]);
  assert.equal(readFileSync(outside, 'utf8'), `${LINE_5}\n`);

  // A hard link to a file outside holding the event: the link is refused before its record could count as present.
  rmSync(historyFile());
  const holding = join(base, 'holding.jsonl');
  writeFileSync(holding, `${LINE_4}\n`);
  linkSync(holding, historyFile());
  const hardHolding = capture();
  assert.equal(recordJobEvent('verify', { root }, { env: env(), output: hardHolding.output, now: AT_4 }).outcome, 'failed');
  assert.deepEqual(hardHolding.lines, [refusal]);
  assert.equal(readFileSync(holding, 'utf8'), `${LINE_4}\n`);

  // A symbolic link to a file outside holding the event: it neither suppresses the record nor receives one.
  rmSync(historyFile());
  const target = join(base, 'target.jsonl');
  writeFileSync(target, `${LINE_4}\n`);
  try {
    symlinkSync(target, historyFile(), 'file');
  } catch (error) {
    const { code } = /** @type {NodeJS.ErrnoException} */ (error);
    if (code !== 'EPERM') throw error;
    t.skip(`this account cannot create a file symlink (${code})`);
    return;
  }
  const symbolic = capture();
  assert.equal(recordJobEvent('verify', { root }, { env: env(), output: symbolic.output, now: AT_4 }).outcome, 'failed');
  assert.deepEqual(symbolic.lines, [refusal]);
  assert.equal(readFileSync(target, 'utf8'), `${LINE_4}\n`);
});

test('a short write is terminated and the next record still parses', (t) => {
  const { checkout, env, historyFile } = fixture(t);
  const root = checkout('one');
  let calls = 0;
  // The first write puts 10 bytes on disk and then fails as a full disk would; later writes are real.
  const shortWrite = (fd, data, ...rest) => {
    calls += 1;
    if (calls > 1) return writeSync(fd, data, ...rest);
    writeSync(fd, (Buffer.isBuffer(data) ? data : Buffer.from(data)).subarray(0, 10));
    throw Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' });
  };
  const failed = capture();
  assert.equal(recordJobEvent('verify', { root }, { env: env(), output: failed.output, now: AT_4, writeSync: shortWrite }).outcome, 'failed');
  assert.deepEqual(failed.lines, ['job history: not recorded (verify): short-write ENOSPC']);
  // Ended by the recorder that left it, not by the next append's LF prefix.
  assert.equal(readFileSync(historyFile(), 'utf8'), '{"schema":\n');

  const later = capture();
  assert.equal(recordJobEvent('verify', { root }, { env: env(), output: later.output, now: AT_4 }).outcome, 'written');
  assert.deepEqual(later.lines, []);
  const text = readFileSync(historyFile(), 'utf8');
  assert.equal(text, `{"schema":\n${LINE_4}\n`);
  assert.deepEqual(parseJobHistory(text), { records: [VALID[3]], problems: [{ line: 1, kind: 'malformed' }] });
});

test('a history file whose last line lacks its LF gets one before the next record', (t) => {
  const { state, checkout, env, historyFile } = fixture(t);
  const root = checkout('one');
  mkdirSync(join(state, ...REPOSITORY_FOLDER), { recursive: true });
  writeFileSync(historyFile(), LINE_5);
  const { lines, output } = capture();
  assert.equal(recordJobEvent('verify', { root }, { env: env(), output, now: AT_4 }).outcome, 'written');
  assert.deepEqual(lines, []);
  const text = readFileSync(historyFile(), 'utf8');
  assert.equal(text, `${LINE_5}\n${LINE_4}\n`);
  assert.deepEqual(parseJobHistory(text), { records: [VALID[4], VALID[3]], problems: [] });
});

test('failure lines carry no path or setting value', (t) => {
  const { base, checkout, env } = fixture(t);
  const setting = capture();
  const unreadable = checkout('setting', { settings: '{"version":1,"seats":{},"jobHistory":"/home/alice/secret"}' });
  assert.equal(recordWithoutThrow('verify', { root: unreadable }, { env: env(), output: setting.output, now: AT_4 }), 'failed');
  assert.deepEqual(setting.lines, ['job history: not recorded (verify): settings-unreadable']);

  if (process.platform === 'win32' || process.getuid?.() === 0) {
    t.skip(process.platform === 'win32' ? 'a folder mode cannot refuse a write on Windows' : 'root ignores folder modes');
    return;
  }
  const sentinel = join(base, 'secret-sentinel', 'state');
  mkdirSync(sentinel, { recursive: true });
  chmodSync(sentinel, 0o500);
  const unwritable = capture();
  try {
    assert.equal(recordWithoutThrow('verify', { root: checkout('one') }, { env: env(sentinel), output: unwritable.output, now: AT_4 }), 'failed');
  } finally {
    chmodSync(sentinel, 0o700);
  }
  assert.equal(unwritable.lines.length, 1);
  assert.match(unwritable.lines[0], FAILURE_LINE);
  assert.ok(!unwritable.lines[0].includes('secret-sentinel'), unwritable.lines[0]);
});

test('a state root on a missing drive reports read-failed instead of looping', (t) => {
  if (process.platform !== 'win32') {
    t.skip('a missing filesystem root exists only on Windows');
    return;
  }
  const { checkout, env } = fixture(t);
  const letter = [...'ZYXWVUTSRQPONMLKJIHGFED'].find((candidate) => !existsSync(`${candidate}:\\`));
  assert.ok(letter, 'no unused drive letter to probe');
  const missing = capture();
  assert.equal(recordWithoutThrow('verify', { root: checkout('one') }, { env: env(`${letter}:\\state`), output: missing.output, now: AT_4 }), 'failed');
  assert.equal(missing.lines.length, 1);
  assert.match(missing.lines[0], /\(verify\): read-failed/);
});

test('concurrent recorders leave only whole lines', async (t) => {
  const { state, checkout, env, historyFile } = fixture(t);
  const root = checkout('one', { branch: 'main' });
  const script = `import { recordJobEvent } from ${JSON.stringify(pathToFileURL(MODULE).href)};
const root = process.argv[1];
for (let issue = 1; issue <= 50; issue += 1) {
  for (const event of ${JSON.stringify(EVENTS)}) recordJobEvent(event, { root, repository: { value: 'example-owner/example-repo', source: 'declared' }, issue }, { env: process.env });
}
`;
  const recorder = () => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', script, root], { env: env(), stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stderr }));
  });
  const results = await Promise.all(Array.from({ length: 8 }, recorder));
  assert.deepEqual(results, Array.from({ length: 8 }, () => ({ code: 0, stderr: '' })));
  for (let issue = 1; issue <= 50; issue += 1) {
    const { records, problems } = parseJobHistory(readFileSync(historyFile(state, issue), 'utf8'));
    assert.deepEqual(problems, [], `issue ${issue}`);
    assert.deepEqual([...new Set(/** @type {StoredRecord[]} */ (records).map((entry) => entry.event.value))].sort(), [...EVENTS].sort(), `issue ${issue}`);
  }
});
