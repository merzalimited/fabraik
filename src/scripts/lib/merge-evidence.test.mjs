// merge-evidence.test.mjs — the five wait reasons, the on-screen and show-me-first holds, and the review folder's held reasons
// (scripts/lib/merge-evidence.mjs).
// Run: node --test scripts/lib/merge-evidence.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import childProcess, { spawnSync } from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { EVERY_CARD_WAITS, SETTINGS_READ_TIMEOUT_MS, WAIT_REASONS, defaultRunner, assessReviewBody, hasPublishedReceipt, waitReasons, reviewHolds, withHolds, readCoordinator, readFetchedSettings, settingsOwed, readWaitLevel, reviewFingerprint, testingGapsEligible, approvalReadiness, unverifiedApproval } from './merge-evidence.mjs';
import * as homeProject from './home-project.mjs';
import { settingsChangeTiers } from './runtimes.mjs';

/** @param {number} card @param {string} cwd @param {{ git, exec? }} runners @param {object | undefined} pull @param {{ beforeReady?: boolean, beforeMerge?: number, greptile?: boolean, claudeReviewFallback?: import('./merge-evidence.mjs').ClaudeReviewFallback, autoReviewFallback?: boolean, level: string, marked: boolean, herdr?: boolean }} options */
function heldReasons(card, cwd, runners, pull, options) {
  const { reasons, onScreen } = reviewHolds(card, cwd, runners, pull, options);
  return withHolds(reasons, { ...options, onScreen });
}

// ── the five wait reasons ─────────────────────────────────────────────────────
// `waitReasons(body, screenshots)` is called with write-ups written by hand from the pull request template's grammar,
// one edit of a clear write-up each, and returns the held reasons in WAIT_REASONS order. The private `heldReasons`
// helper composes `reviewHolds` and `withHolds` over saved write-up and screenshot files from a temporary directory,
// with a git fake that answers HEAD and hashes files as `git hash-object --no-filters` does, and a gh fake that
// answers the pull request body; the expected hash is git's own output for the fixed contents.

const REASONS = ['check', 'screenshot', 'beyond-card', 'sign-off', 'hard-to-undo'];
const REVIEW = 'Review: tier=code rounds=1 raised=0 fixed=0 dismissed=0 deferred=0';
const UNDO_EASY = 'Undo: easy, a later commit reverts it.';
// One run-log receipt line, as `scripts/run-log.mjs` wrote it: the proof of tests a clear write-up carries.
const RECEIPT = '- 2026-12-03T10:12:17.181Z | lint | `["npm","run","lint"]` | exit 0 | completed=2026-12-03T10:12:29.362Z | elapsedMs=12180.421109 | rerunReason=`null` | temp=cleared-1 | tests=unread | scope=root | head=b52a05635c722577f3b88e4786182737b665827f tree=dirty diff=6e4fc0cda26a1197';
const CLEAR = [
  '## Not done',
  '',
  'Nothing',
  '',
  '## Merge Danger',
  '',
  UNDO_EASY,
  'Reach: narrow, one file.',
  '',
  '## Evidence',
  '',
  'no visual change',
  '',
  'Passed: focused tests and lint.',
  RECEIPT,
  'Failed: none',
  'Untested: none',
  '',
  '## Review',
  '',
  REVIEW,
  '',
].join('\n');

// The write-up with `from` replaced by `to`; a `from` the write-up does not hold is a mistake in the test.
const edit = (body, from, to) => {
  assert.ok(body.includes(from), `the write-up holds ${from}`);
  return body.replace(from, to);
};
const ON_SCREEN = edit(CLEAR, 'no visual change\n\n', '');
const SHOT_NAME = 'screenshot-1.png';
const UNDO_HARD = 'Undo: hard, a published tag cannot be withdrawn.';
const ONE_FIXED = 'Review: tier=code rounds=1 raised=1 fixed=1 dismissed=0 deferred=0';
const ONE_DISMISSED = 'Review: tier=code rounds=1 raised=1 fixed=0 dismissed=1 deferred=0';

// A temporary review folder of card 7 at HEAD `head`, and the git fake that answers HEAD, hashes its files and answers
// the settings verdict's reads as fetched main and HEAD holding one unchanged settings file.
function reviewFolder(t) {
  const head = '5ca1ab1e'.repeat(5);
  const cwd = mkdtempSync(join(tmpdir(), 'wait-reasons-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const folder = join(cwd, `.claude/worklog/job_7-review-${head}`);
  mkdirSync(folder, { recursive: true });
  const git = (args) => {
    if (args.join(' ') === 'rev-parse HEAD') return `${head}\n`;
    if (args[0] === '--no-replace-objects' && args[1] === 'rev-parse') return `${'a'.repeat(40)}\n`;
    if (args[0] === '--no-replace-objects' && args[1] === 'ls-tree') return `100644 ${'b'.repeat(40)} .agents/factory-settings.json\n`;
    assert.equal(args[0], 'hash-object');
    return args.slice(1).filter((arg) => arg !== '--no-filters' && arg !== '--').map((path) => {
      const bytes = readFileSync(resolve(cwd, path));
      return `${createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex')}\n`;
    }).join('');
  };
  return { head, cwd, folder, git };
}

test('a write-up holding none of the five holds nothing, and held reasons come in WAIT_REASONS order', () => {
  assert.deepEqual(WAIT_REASONS, [...REASONS, 'on-screen', 'settings', 'show-me-first']);
  assert.deepEqual(waitReasons(CLEAR, []), []);
  assert.deepEqual(waitReasons(ON_SCREEN, [SHOT_NAME]), []);

  let all = edit(ON_SCREEN, 'Failed: none', 'Failed: lint, cause unknown');
  all = edit(all, 'Nothing', '- The Windows suite was skipped.');
  all = edit(all, 'tier=code', 'tier=sign-off');
  all = edit(all, UNDO_EASY, UNDO_HARD);
  assert.deepEqual(waitReasons(all, []), REASONS);
});

// new behaviour: the pull request template asks for the run-log receipts, and a write-up whose readable text carries none
// waits on check; a receipt only inside an HTML comment does not count.
test('ANTI-REGRESSION: a write-up without a run-log receipt outside comments and fences waits on check before merge', () => {
  const receiptLess = edit(CLEAR, `${RECEIPT}\n`, '');
  assert.deepEqual(assessReviewBody(receiptLess, []).reasons, ['check'], 'no receipt');
  assert.deepEqual(assessReviewBody(edit(CLEAR, RECEIPT, `<!-- ${RECEIPT} -->`), []).reasons, ['check'], 'a receipt only inside an HTML comment');
  assert.deepEqual(assessReviewBody(CLEAR, []).reasons, [], 'one receipt line');
});

test('ANTI-REGRESSION: a run-log receipt with an empty command holds merge on check', () => {
  const emptyCommand = edit(RECEIPT, '["npm","run","lint"]', '[]');
  const body = edit(CLEAR, RECEIPT, emptyCommand);
  assert.deepEqual(assessReviewBody(body, []).reasons, ['check']);
  assert.equal(hasPublishedReceipt(body), false);
});

// new behaviour: card #467 claim C5, the sign-off widening of the publication guard. A run-log receipt of a Playwright
// --exact-test run publishes only when its `exact` is whole and agrees with its command, its outcomes and its exit.
test('ANTI-REGRESSION: a Playwright exact receipt is a published receipt only when whole and consistent', () => {
  const command = ['npx', 'playwright', 'test', 'a.spec.ts', '--reporter=list', '--grep', 'saves', '--project=chromium'];
  const passed = { pass: 1, skip: 0, todo: 0, cancelled: 0, fail: 0, nested: 1, notPassed: [] };
  const exact = ['a.spec.ts', 'saves', 'A saves', 1, 'chromium', ['A'], 'chromium'];
  // The receipt as run-log writes it: the tests= value percent-encoded JSON with `" , : [ ]` left readable.
  const receipt = ({ argv = command, outcome = 'exit 0', tests = { ...passed, exact } } = {}) => `- 2026-12-20T10:12:17.181Z | playwright | \`${JSON.stringify(argv)}\` | ${outcome} | completed=2026-12-20T10:12:29.362Z | elapsedMs=12180.421109 | rerunReason=\`null\` | temp=cleared-1 | tests=\`${encodeURIComponent(JSON.stringify(tests)).replace(/%(22|2C|3A|5B|5D)/g, (m) => decodeURIComponent(m))}\` | scope=root | head=b52a05635c722577f3b88e4786182737b665827f tree=dirty diff=6e4fc0cda26a1197`;
  const genuine = edit(CLEAR, RECEIPT, receipt());
  assert.equal(hasPublishedReceipt(genuine), true, 'a genuine Playwright exact receipt is published');
  assert.deepEqual(assessReviewBody(genuine, []).reasons, [], 'a genuine Playwright exact receipt holds nothing');

  // A failed run's receipt publishes only under the exit spelling run-log writes, `exit ${status}`.
  // Cast because `receipt` infers its tests type from the passing default, whose notPassed is empty.
  const failed = /** @type {typeof passed & { exact: typeof exact }} */ ({ ...passed, pass: 0, fail: 1, notPassed: [['a.spec.ts', 'saves', 1, 'fail']], exact });
  const failedRun = edit(CLEAR, RECEIPT, receipt({ outcome: 'exit 1', tests: failed }));
  assert.equal(hasPublishedReceipt(failedRun), true, 'a failed Playwright exact receipt is published');
  assert.deepEqual(assessReviewBody(failedRun, []).reasons, [], 'a failed Playwright exact receipt holds nothing');

  const cases = [
    ['two passes beside exact', receipt({ tests: { ...passed, pass: 2, exact } })],
    ['exact naming b.spec.ts under a command naming a.spec.ts', receipt({ tests: { ...passed, exact: ['b.spec.ts', ...exact.slice(1)] } })],
    ['a fullName its suites and name do not join to', receipt({ tests: { ...passed, exact: ['a.spec.ts', 'saves', 'other saves', 1, 'chromium', ['A'], 'chromium'] } })],
    ['a project name firefox under --project=chromium', receipt({ tests: { ...passed, exact: [...exact.slice(0, 6), 'firefox'] } })],
    ['a path reporter in its command', receipt({ argv: command.map((word) => word === '--reporter=list' ? '--reporter=./r.js' : word) })],
    ['an outcome without an exit code', receipt({ outcome: 'killed by SIGTERM' })],
    ['a failed run under exit 00', receipt({ outcome: 'exit 00', tests: failed })],
    ['a failed run under exit -0', receipt({ outcome: 'exit -0', tests: failed })],
  ];
  for (const [name, line] of cases) {
    const body = edit(CLEAR, RECEIPT, line);
    assert.equal(hasPublishedReceipt(body), false, name);
    assert.deepEqual(assessReviewBody(body, []).reasons, ['check'], name);
  }
});

test('#1286 review: an unclosed comment cannot publish a receipt', () => {
  assert.equal(hasPublishedReceipt(`<!--\n${RECEIPT}`), false);
});

test('ANTI-REGRESSION: a failed check, an untested check, a missing, duplicated, incomplete or unsettled review line, or a declared review route holds finished work under check', () => {
  const cases = [
    ['a failed check', edit(CLEAR, 'Failed: none', 'Failed: lint, cause unknown')],
    ['an untested check', edit(CLEAR, 'Untested: none', 'Untested: npm run lint:docs, not rerun on this head')],
    ['no review line', edit(CLEAR, `${REVIEW}\n`, '')],
    ['a review line only inside a fenced block', edit(CLEAR, REVIEW, `\`\`\`text\n${REVIEW}\n\`\`\``)],
    ['a review line only inside an HTML comment', edit(CLEAR, REVIEW, `<!-- ${REVIEW} -->`)],
    ['no review round', edit(CLEAR, 'rounds=1', 'rounds=0')],
    ['a raised finding no field settles', edit(CLEAR, 'raised=0 fixed=0', 'raised=1 fixed=0')],
    ['a deferred finding', edit(CLEAR, 'raised=0 fixed=0 dismissed=0 deferred=0', 'raised=1 fixed=0 dismissed=0 deferred=1')],
    ['two valid review lines', edit(CLEAR, REVIEW, `${REVIEW}\n${REVIEW}`)],
    ['a declared review route', edit(CLEAR, REVIEW, `${REVIEW}\n\nThe code pass ran on the writing family.`)],
    ['external rounds above the rounds', edit(CLEAR, REVIEW, `${REVIEW} greptile_rounds=2 greptile_raised=0 greptile_true=0`)],
    ['external raised above the raised', edit(CLEAR, REVIEW, `${REVIEW} greptile_rounds=1 greptile_raised=1 greptile_true=1`)],
    ['external true above the external raised', edit(CLEAR, REVIEW, `${ONE_FIXED} greptile_rounds=1 greptile_raised=0 greptile_true=1`)],
    ['external true above fixed plus deferred', edit(CLEAR, REVIEW, `${ONE_DISMISSED} greptile_rounds=1 greptile_raised=1 greptile_true=1`)],
    ['external false findings above dismissed', edit(CLEAR, REVIEW, `${ONE_FIXED} greptile_rounds=1 greptile_raised=1 greptile_true=0`)],
    ['external findings with no external round', edit(CLEAR, REVIEW, `${ONE_FIXED} greptile_rounds=0 greptile_raised=1 greptile_true=1`)],
  ];
  for (const [name, body] of cases) assert.deepEqual(waitReasons(body, []), ['check'], name);

  const addOn = edit(CLEAR, REVIEW, `${REVIEW} greptile_rounds=0 greptile_raised=0 greptile_true=0`);
  assert.deepEqual(waitReasons(addOn, []), [], 'a settled add-on form holds nothing');
  const nested = edit(CLEAR, REVIEW, 'Review: tier=code rounds=3 raised=2 fixed=1 dismissed=1 deferred=0 greptile_rounds=1 greptile_raised=2 greptile_true=1');
  assert.deepEqual(waitReasons(nested, []), [], 'an add-on form whose counts nest holds nothing');

  const fencedExample = edit(CLEAR, REVIEW, `\`\`\`text\n${REVIEW}\n\`\`\`\n\n${REVIEW}`);
  assert.deepEqual(waitReasons(fencedExample, []), [], 'a review line quoted in a fenced block before the real one is not counted');
  const commentedExample = edit(CLEAR, REVIEW, `<!--\n${REVIEW}\n-->\n\n${REVIEW}`);
  assert.deepEqual(waitReasons(commentedExample, []), [], 'a review line inside a multi-line HTML comment before the real one is not counted');
});

test('ANTI-REGRESSION: post-ready evidence permits Ready and holds merge until both copies pass on HEAD', (t) => {
  const { head, cwd, folder, git } = reviewFolder(t);
  const staleHead = '1'.repeat(40);
  const origin = 'https://github.com/example/project.git';
  const repository = { id: 'R_project', nameWithOwner: 'example/project', defaultBranchRef: { name: 'main' } };
  const ready = { beforeReady: true };
  const merge = { beforeMerge: 12 };
  const pendingLine = 'Run-before-merge: Windows comparison | pending';
  const receipt = 'https://github.com/example/project/actions/runs/123';
  const passLine = `Run-before-merge: Windows comparison | passed | ${head} | ${receipt}`;
  const failLine = `Run-before-merge: Windows comparison | failed | ${head} | ${receipt}`;
  const writeUp = (record, passed, failed, untested) => edit(CLEAR,
    `Passed: focused tests and lint.\n${RECEIPT}\nFailed: none\nUntested: none`,
    [passed, RECEIPT, failed, `Reviewed commit: ${head}`, untested, record, '', '<details>', '<summary>Decision card</summary>',
      '', '**Checks:**', passed, failed, untested, '', '</details>'].join('\n'));
  const pending = writeUp(pendingLine, 'Passed: focused tests and lint.', 'Failed: none', 'Untested: run-before-merge');
  const passed = writeUp(passLine, 'Passed: focused tests, lint and Windows comparison.', 'Failed: none', 'Untested: none');
  const failed = writeUp(failLine, 'Passed: focused tests and lint.', 'Failed: Windows comparison', 'Untested: none');

  const snapshot = (body, pull = {}, id = repository.id) => JSON.stringify({ data: { repository: {
    id,
    pullRequest: {
      number: 12, body, headRefOid: head, headRefName: 'job/7', baseRefName: 'main', state: 'OPEN', isDraft: false,
      isCrossRepository: false, headRepository: { id: repository.id }, isInMergeQueue: false, autoMergeRequest: null,
      ...pull,
    },
  } } });
  const calls = [];
  const held = (saved, phase, options = {}, reply = /** @type {() => string} */ (() => assert.fail('unexpected pull request read'))) => {
    writeFileSync(join(folder, 'body.md'), saved);
    calls.length = 0;
    const judgment = { level: 'when-needed', marked: false, ...phase, ...options };
    return heldReasons(7, cwd, {
      git: (args) => args[0] === 'remote' ? origin : git(args),
      exec: (args) => {
        if (args.join(' ') === `repo view --json id,nameWithOwner,defaultBranchRef -- ${origin}`) {
          calls.push('origin');
          return JSON.stringify(repository);
        }
        // A Herdr assessment of a body disclosing a Failed line reads the owner's approval: none at HEAD, and one own open
        // pull request at HEAD that was never force pushed.
        if (args[0] === 'api' && STATUS_ENDPOINT.test(args[1])) return statusReply(head, []);
        if (args[0] === 'api' && args[1] === 'graphql' && args.some((arg) => arg.includes('HeadRefForcePushedEvent'))) {
          return JSON.stringify({ data: { repository: { id: repository.id, pullRequests: { nodes: [{ number: 12, url: 'https://github.com/example/project/pull/12',
            baseRefName: 'main', headRefOid: head, isCrossRepository: false, timelineItems: { nodes: [] } }] } } } });
        }
        assert.deepEqual(args.slice(0, 2), ['api', 'graphql']);
        assert.ok(args.some((arg) => /^query=.*pullRequest\s*\(/s.test(arg)));
        assert.ok(args.includes('owner=example') && args.includes('name=project') && args.includes('number=12'));
        calls.push('pull request');
        return reply();
      },
    }, undefined, judgment);
  };

  assert.deepEqual(held(pending, ready), [], 'the declared pending check permits Ready');
  assert.deepEqual(calls, [], 'Ready reads only the saved write-up');
  assert.deepEqual(held(passed, ready, { marked: true }), ['show-me-first'], 'the marker still holds a same-head pass');
  assert.deepEqual(held(passed, ready), [], 'removing the marker lets the same pass permit Ready again');
  assert.deepEqual(calls, [], 'same-head recovery needs no pull request read');

  const badReady = [
    ['ordinary untested check', edit(CLEAR, 'Untested: none', 'Untested: Windows comparison')],
    ['duplicate declaration', edit(pending, pendingLine, `${pendingLine}\n${pendingLine}`)],
    ['malformed declaration', edit(pending, pendingLine, 'Run-before-merge: Windows comparison|pending')],
    ['indented declaration', edit(pending, pendingLine, ` ${pendingLine}`)],
    ['commented declaration', edit(pending, pendingLine, `<!-- ${pendingLine} -->`)],
    ['fenced declaration', edit(pending, pendingLine, `\`\`\`text\n${pendingLine}\n\`\`\``)],
    ['collapsed declaration', edit(pending, pendingLine, `<details>\n\n${pendingLine}\n\n</details>`)],
    ['mismatched summaries', edit(pending, 'Untested: run-before-merge', 'Untested: none')],
  ];
  for (const [label, body] of badReady) assert.deepEqual(held(body, ready), ['check'], label);

  for (const herdr of [false, true]) {
    assert.deepEqual(held(passed, {}, { herdr }), ['check'], 'the bare path cannot clear a declaration');
    assert.deepEqual(held(pending, merge, { herdr }), ['check'], 'no result holds merge');
    assert.deepEqual(held(failed, merge, { herdr }), ['check'], 'a failed result holds merge');
  }

  const erased = edit(passed, `${passLine}\n`, '');
  assert.deepEqual(held(erased, ready), ['check'], 'erased evidence holds Ready');
  assert.deepEqual(held(erased, merge), ['check'], 'erased evidence holds merge without a pull request read');
  assert.deepEqual(calls, []);
  assert.deepEqual(held(pending, merge, {}, () => snapshot(passed)), ['check'], 'a published pass alone cannot clear');
  assert.deepEqual(calls, [], 'a pending saved write-up needs no pull request read');

  for (const [label, published] of [
    ['a saved pass alone cannot clear', pending],
    ['a missing published declaration cannot clear', erased],
    ['different result links cannot clear', edit(passed, receipt, receipt.replace('/123', '/124'))],
    ['a stale reviewed commit cannot clear', edit(passed, `Reviewed commit: ${head}`, `Reviewed commit: ${staleHead}`)],
    ['a stale result commit cannot clear', edit(passed, passLine, passLine.replace(head, staleHead))],
  ]) {
    assert.deepEqual(held(passed, merge, {}, () => snapshot(published)), ['check'], label);
  }

  const ineligible = /** @type {[string, object][]} */ ([
    ['wrong base branch', { baseRefName: 'dev' }],
    ['wrong job branch', { headRefName: 'job/8' }],
    ['stale pull request head', { headRefOid: staleHead }],
    ['closed pull request', { state: 'CLOSED' }],
    ['draft pull request', { isDraft: true }],
    ['cross-repository pull request', { isCrossRepository: true }],
    ['different head repository', { headRepository: { id: 'R_other' } }],
    ['queued pull request', { isInMergeQueue: true }],
    ['auto-merge requested', { autoMergeRequest: { enabledAt: '2026-01-01T00:00:00Z' } }],
  ]);
  for (const [label, override] of ineligible) {
    assert.deepEqual(held(passed, merge, {}, () => snapshot(passed, override)), ['check'], label);
  }

  assert.throws(() => held(passed, merge, {}, () => snapshot(passed, {}, 'R_other')), 'wrong origin reply');
  assert.throws(() => held(passed, merge, {}, () => snapshot(passed, { number: 13 })), 'wrong pull request reply');
  assert.throws(() => held(passed, merge, {}, () => { throw new Error('provider offline'); }), 'unreadable reply');
  assert.throws(() => held(passed, merge, {}, () => 'not JSON'), 'corrupt reply');

  assert.deepEqual(held(passed, merge, {}, () => snapshot(passed)), [], 'only matching passes on HEAD clear merge');
  assert.deepEqual(calls, ['origin', 'pull request'], 'one verified pull request snapshot');
});

// new behaviour: a Home job's saved write-up lives in the Home worklog and its policy on the Home's fetched main, so its wait
// reasons are judged from there, composed as board.mjs --waits composes them.
test("ANTI-REGRESSION: a Home job's wait reasons read its saved review and policy from the Home", (t) => {
  const base = mkdtempSync(join(tmpdir(), 'wait-reasons-home-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const environment = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  const realGit = (cwd, ...args) => {
    const result = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd, encoding: 'utf8', env: environment });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  // A repository whose fetched main holds the settings `settings`.
  const repository = (path, settings) => {
    realGit(base, 'init', '-q', '-b', 'main', path);
    mkdirSync(join(path, '.agents'));
    writeFileSync(join(path, '.agents', 'factory-settings.json'), JSON.stringify({ version: 1, seats: {}, ...settings }));
    realGit(path, 'add', '.agents/factory-settings.json');
    realGit(path, 'commit', '-q', '-m', 'settings');
    realGit(path, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  };
  // The Home waits only when needed; its coordinated clone at projects/enrolled waits for every card.
  const home = join(base, 'home');
  repository(home, { waitForOwner: 'when-needed' });
  const clone = join(home, 'projects', 'enrolled');
  repository(clone, { waitForOwner: 'always' });
  writeFileSync(join(home, '.agents', 'home-projects.json'), JSON.stringify({ projects: [{ name: 'enrolled', path: clone,
    repository: 'enrolled-owner/enrolled', repositoryId: 'R_enrolled', board: { tracker: 'github', owner: 'enrolled-owner', project: 7 }, coordinated: true }] }));
  // Card 7's job worktree of the clone at the Home's worktrees/enrolled/job-7, and its clear saved write-up in the Home worklog.
  const worktree = join(home, 'worktrees', 'enrolled', 'job-7');
  mkdirSync(dirname(worktree), { recursive: true });
  realGit(clone, 'worktree', 'add', '-q', '-b', 'job/7', worktree);
  const head = realGit(worktree, 'rev-parse', 'HEAD');
  const folder = join(home, '.claude', 'worklog', 'enrolled', `job_7-review-${head}`);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'body.md'), CLEAR);

  const { waitForOwner: level, greptile } = homeProject.readJobPolicy({ cwd: worktree });
  assert.equal(level, 'when-needed', "the Home's fetched main sets the job's wait level");
  const git = (args) => realGit(worktree, ...args);
  let reasons;
  assert.doesNotThrow(() => { reasons = heldReasons(7, worktree, { git }, undefined, { level, greptile, marked: false }); },
    'the write-up saved in the Home worklog is read');
  assert.deepEqual(reasons, [], 'the clear write-up saved in the Home worklog holds nothing');
});

// ── owner-deferred findings ──────────────────────────────────────────────────
// The owner's approval of deferred findings is the commit status `fabraik/owner-deferral` on HEAD, whose description
// names the deferred count and the review fingerprint: the SHA-256 of the write-up's disclosed Failed and Untested lines,
// each followed by a line feed, and then the write-up from its one `## Review` line through its last non-empty line, each
// followed by a line feed, line endings read as line feeds; a write-up disclosing nothing hashes its Review suffix alone.
// The gh fake answers `repos/example/project/commits/<sha>/status?per_page=100` per sha, with no status for a sha it holds
// no reply for. Each expected fingerprint is computed here over the disclosed lines written out and the literal suffix
// `REVIEW_OF(section)` the fixture ends with.
const DEFERRAL_CONTEXT = 'fabraik/owner-deferral';
const DEFERRAL_ORIGIN = 'https://github.com/example/project.git';
const DEFERRAL_REPOSITORY = { id: 'R_project', nameWithOwner: 'example/project', defaultBranchRef: { name: 'main' } };
const STATUS_ENDPOINT = /^repos\/example\/project\/commits\/([0-9a-f]{40})\/status\?per_page=100$/;
const DEFERRED_FINDING = '- The retry message names no cause; deferred to #214.';
const OTHER_FINDING = '- The cache key ignores the locale; deferred to #215.';
// The text after the `## Review` heading line of a write-up with `count` deferred findings, listed in its collapsed block.
const deferredSection = (count, findings) => ['', `Review: tier=code rounds=1 raised=${count} fixed=0 dismissed=0 deferred=${count}`, '',
  '<details>', '<summary>Review findings</summary>', '', ...findings, '', '</details>', ''].join('\n');
const DEFERRED_SECTION = deferredSection(1, [DEFERRED_FINDING]);
const DEFERRED = edit(edit(CLEAR, 'Nothing', DEFERRED_FINDING), `## Review\n\n${REVIEW}\n`, `## Review\n${DEFERRED_SECTION}`);
// The literal suffix of a write-up whose Review section, after its heading line, is `section`.
const REVIEW_OF = (section) => `## Review\n${section}`;
const fingerprint = (text) => createHash('sha256').update(text).digest('hex');
const approvalOf = (count, text) => `Owner approved ${count === 1 ? '1 deferred finding' : `${count} deferred findings`} at review ${fingerprint(text)}`;
const deferralStatus = (description, state = 'success', context = DEFERRAL_CONTEXT) => ({ context, state, description, target_url: null });
const CI_STATUS = { context: 'ci/tests', state: 'success', description: 'All tests passed', target_url: null };
const statusReply = (sha, statuses, total = statuses.length) => JSON.stringify({ sha, total_count: total, statuses });

// `body` with the passed or pending form of a declared check at `head`, `record`, and its summaries, the Decision card at
// the end of Evidence as the pull request template places it.
const withEvidence = (head, body, record, passed, untested) => edit(body, `Passed: focused tests and lint.\n${RECEIPT}\nFailed: none\nUntested: none`,
  [passed, RECEIPT, 'Failed: none', `Reviewed commit: ${head}`, untested, record, '', '<details>',
    '<summary>Decision card</summary>', '', '**Checks:**', passed, 'Failed: none', untested, '', '</details>'].join('\n'));
// The reply to the pinned pull request read of #12 at `head`, whose published body is `body`.
const pinnedSnapshot = (head, body) => () => JSON.stringify({ data: { repository: { id: DEFERRAL_REPOSITORY.id, pullRequest: {
  number: 12, body, headRefOid: head, headRefName: 'job/7', baseRefName: 'main', state: 'OPEN', isDraft: false,
  isCrossRepository: false, headRepository: { id: DEFERRAL_REPOSITORY.id }, isInMergeQueue: false, autoMergeRequest: null,
} } } });

// The held reasons of card 7 whose saved write-up is `saved`, in Herdr mode unless `options` says otherwise, where the
// status endpoint answers `replies[sha]`, a sha it holds none for answering no status, and `published` answers the
// pull request snapshot; given `pullBody`, the judgment is of pull request #12 at HEAD, whose published body that is.
// `calls` records each gh read.
function deferralFixture(t) {
  const { head, cwd, folder, git } = reviewFolder(t);
  const calls = [];
  const held = (saved, replies, options = {}, published = /** @type {() => string} */ (() => assert.fail('unexpected pull request read')), pullBody) => {
    writeFileSync(join(folder, 'body.md'), saved);
    calls.length = 0;
    return heldReasons(7, cwd, {
      git: (args) => args[0] === 'remote' ? DEFERRAL_ORIGIN : git(args),
      exec: (args) => {
        if (pullBody !== undefined && args.join(' ') === 'pr view 12 --json body') return JSON.stringify({ body: pullBody });
        if (args.join(' ') === `repo view --json id,nameWithOwner,defaultBranchRef -- ${DEFERRAL_ORIGIN}`) {
          calls.push('origin');
          return JSON.stringify(DEFERRAL_REPOSITORY);
        }
        if (args[0] === 'api' && args[1] === 'graphql' && args.some((arg) => arg.includes('HeadRefForcePushedEvent'))) {
          // The carry read: one own open pull request at HEAD that was never force pushed.
          return JSON.stringify({ data: { repository: { id: DEFERRAL_REPOSITORY.id, pullRequests: { nodes: [{ number: 12, url: 'https://github.com/example/project/pull/12',
            baseRefName: 'main', headRefOid: head, isCrossRepository: false, timelineItems: { nodes: [] } }] } } } });
        }
        if (args[0] === 'api' && args[1] === 'graphql') {
          calls.push('pull request');
          return published();
        }
        const sha = args[0] === 'api' ? args.map((arg) => STATUS_ENDPOINT.exec(arg)?.[1]).find(Boolean) : undefined;
        assert.ok(sha, `unexpected gh call: ${args.join(' ')}`);
        calls.push(`status ${sha}`);
        return replies[sha] ?? statusReply(sha, []);
      },
    }, pullBody === undefined ? undefined : { number: 12, headRefOid: head }, { level: 'when-needed', marked: false, herdr: true, ...options });
  };
  return { head, held, calls };
}

// new behaviour: in a Herdr assessment the owner's approval at HEAD lifts the deferral cause of check, and only where its
// count and fingerprint match the assessed write-up; every other cause of check still holds, and so does an assessment
// outside Herdr mode, which reads no status.
test("ANTI-REGRESSION: an owner-deferred finding holds a Herdr assessment under check until the owner's approval at HEAD covers that exact review", (t) => {
  const { head, held, calls } = deferralFixture(t);
  // new behaviour: the fingerprint is the SHA-256 of the write-up from its one `## Review` line through its last non-empty
  // line, each line followed by a line feed. `covers` checks the write-up ends with the literal suffix, then compares the
  // digest with the one over that suffix with its ending empty lines dropped.
  const covers = (body, section, label) => {
    assert.ok(body.endsWith(REVIEW_OF(section)), `${label}: the write-up ends with its Review section`);
    assert.equal(reviewFingerprint(body, 'the saved write-up'), fingerprint(REVIEW_OF(section).replace(/\n+$/, '\n')), label);
  };
  covers(DEFERRED, DEFERRED_SECTION, 'the fingerprint covers the body from its ## Review line through its last non-empty line');
  const approved = { [head]: statusReply(head, [CI_STATUS, deferralStatus(approvalOf(1, REVIEW_OF(DEFERRED_SECTION)))]) };

  assert.deepEqual(held(DEFERRED, approved), [], 'an approval at HEAD covering the count and the review lifts the deferral');

  const replaced = edit(DEFERRED, DEFERRED_SECTION, deferredSection(1, [OTHER_FINDING]));
  const added = edit(DEFERRED, DEFERRED_SECTION, deferredSection(2, [DEFERRED_FINDING, OTHER_FINDING]));
  const otherHead = '1'.repeat(40);
  const holding = /** @type {[string, string, Record<string, string>][]} */ ([
    ['no approval status', DEFERRED, {}],
    ['an approval that is not success', DEFERRED, { [head]: statusReply(head, [deferralStatus(approvalOf(1, REVIEW_OF(DEFERRED_SECTION)), 'failure')]) }],
    ['an approval on another head only', DEFERRED, { [otherHead]: statusReply(otherHead, [deferralStatus(approvalOf(1, REVIEW_OF(DEFERRED_SECTION)))]) }],
    ['an approval of another count', DEFERRED, { [head]: statusReply(head, [deferralStatus(approvalOf(2, REVIEW_OF(DEFERRED_SECTION)))]) }],
    ['a finding replaced at the same head', replaced, approved],
    ['a finding added at the same head', added, { [head]: statusReply(head, [deferralStatus(approvalOf(2, REVIEW_OF(DEFERRED_SECTION)))]) }],
    ['an approved deferral with a failed check', edit(DEFERRED, 'Failed: none', 'Failed: lint, cause unknown'), approved],
  ]);
  for (const [label, saved, replies] of holding) assert.deepEqual(held(saved, replies), ['check'], label);

  assert.deepEqual(held(DEFERRED, approved, { herdr: false }), ['check', 'beyond-card'], 'without Herdr mode an approved deferral holds as before');
  assert.deepEqual(calls, [], 'without Herdr mode no status is read');

  const passLine = `Run-before-merge: Windows comparison | passed | ${head} | https://github.com/example/project/actions/runs/123`;
  const pendingLine = 'Run-before-merge: Windows comparison | pending';
  const passedSummary = 'Passed: focused tests, lint and Windows comparison.';
  const pendingSummary = 'Passed: focused tests and lint.';
  // The post-ready write-up of the post-ready test above, rebuilt here over a deferred write-up: its declared check
  // `record` and its summaries.
  const mergeReady = (body) => withEvidence(head, body, passLine, passedSummary, 'Untested: none');
  const readyPending = (body) => withEvidence(head, body, pendingLine, pendingSummary, 'Untested: run-before-merge');
  const snapshot = (body) => pinnedSnapshot(head, body);
  const saved = mergeReady(DEFERRED);
  const pending = readyPending(DEFERRED);
  const ready = { beforeReady: true };
  const merge = { beforeMerge: 12 };
  // new behaviour: with the Decision card in Evidence, its pending and passed forms share the one approved fingerprint.
  covers(pending, DEFERRED_SECTION, 'the pending Decision card in Evidence is outside the fingerprint');
  covers(saved, DEFERRED_SECTION, 'the passed Decision card in Evidence is outside the fingerprint');
  assert.deepEqual(held(pending, approved, ready), [], 'at Ready, the approval lifts the deferral of the pending form');
  assert.deepEqual(held(saved, approved, merge, snapshot(saved)), [], 'before merge, the same approval lifts the deferral of the passed form');
  assert.deepEqual(held(saved, approved, merge, snapshot(mergeReady(replaced))), ['check'], 'before merge, a published body whose review differs holds');
  // new behaviour: a finding changed in either copy alone holds before merge.
  const changedFinding = mergeReady(edit(DEFERRED, DEFERRED_SECTION, deferredSection(1, [edit(DEFERRED_FINDING, '#214', '#215')])));
  assert.deepEqual(held(changedFinding, approved, merge, snapshot(saved)), ['check'], 'before merge, a finding changed in the saved copy only holds');
  assert.deepEqual(held(saved, approved, merge, snapshot(changedFinding)), ['check'], 'before merge, a finding changed in the published copy only holds');

  // new behaviour: once either body defers a finding, both must carry the approved count and fingerprint.
  const dropped = mergeReady(edit(DEFERRED, DEFERRED_SECTION, deferredSection(0, [])));

  // new behaviour: whatever shape a Review section takes, a Decision card in it included, every line through its last non-empty
  // line is in the fingerprint, so a changed finding or card summary changes it. Each oracle is the SHA-256 of the literal
  // suffix with its ending empty lines dropped.
  const cardLines = ['<details>', '', '<summary>Decision card</summary>', '', '**Checks:**', passedSummary, 'Failed: none', 'Untested: none', '', '</details>'];
  const findingsBlock = (findings) => ['<details>', '<summary>Review findings</summary>', '', ...findings, '', '</details>'];
  const reviewSection = (...blocks) => ['', 'Review: tier=code rounds=1 raised=1 fixed=0 dismissed=0 deferred=1', '', ...blocks, ''].join('\n');
  const withSection = (section) => edit(edit(DEFERRED, DEFERRED_SECTION, section),
    `Passed: focused tests and lint.\n${RECEIPT}\nFailed: none\nUntested: none`,
    [passedSummary, RECEIPT, 'Failed: none', `Reviewed commit: ${head}`, 'Untested: none', passLine].join('\n'));
  const missingOpenerSection = (findings) => reviewSection(...findingsBlock(findings), '', ...cardLines.slice(1));
  const cardAboveSection = (findings) => reviewSection(...cardLines, '', ...findingsBlock(findings));
  const cardBelowSection = (findings) => reviewSection(...findingsBlock(findings), '', ...cardLines);
  // Each shape: its label and its Review section built over the given findings.
  const shapes = /** @type {[string, (findings: string[]) => string][]} */ ([
    ['a Decision card above the findings', cardAboveSection],
    ['a Decision card below the findings', cardBelowSection],
    ['a Decision card missing its opener', missingOpenerSection],
    ['a second Decision card summary inside the findings above a card', (findings) => reviewSection(...findingsBlock([...findings, '<summary>Decision card</summary>']), '', ...cardLines)],
    ['a card followed by a second Decision card summary inside the findings', (findings) => reviewSection(...cardLines, '', ...findingsBlock([...findings, '<summary>Decision card</summary>']))],
    ['a Decision card indented by four spaces', (findings) => reviewSection(...findingsBlock(findings), '', ...cardLines.map((line) => `    ${line}`))],
    ['a tab before the Decision card opener', (findings) => reviewSection(...findingsBlock(findings), '', `\t${cardLines[0]}`, ...cardLines.slice(1))],
    ...[' ', '  ', '   '].map((indent) => /** @type {[string, (findings: string[]) => string]} */ ([
      `a Decision card opener after ${indent.length} leading spaces`,
      (findings) => reviewSection(...findingsBlock(findings), '', `${indent}${cardLines[0]}`, ...cardLines.slice(1)),
    ])),
    ['a Decision card inside a list-contained code fence', (findings) => reviewSection(...findingsBlock(findings), '', '- The card as drafted:', '',
      '  ```text', ...cardLines.map((line) => (line === '' ? '' : `  ${line}`)), '  ```')],
    ['a Decision card with no closer', (findings) => reviewSection(...findingsBlock(findings), '', ...cardLines.slice(0, -1))],
    ['a Decision card with no closer above a findings block with its own', (findings) => reviewSection(...cardLines.slice(0, -1), '', ...findingsBlock(findings))],
    ['a Review findings opener line followed by the Decision card summary', (findings) => reviewSection('<details><summary>Review findings</summary>',
      '<summary>Decision card</summary>', '', ...findings, '', '</details>')],
  ]);
  const changedFindings = [edit(DEFERRED_FINDING, '#214', '#215')];
  for (const [label, shape] of shapes) {
    covers(withSection(shape([DEFERRED_FINDING])), shape([DEFERRED_FINDING]), `${label}: the fingerprint covers the section through its last non-empty line`);
    assert.notEqual(reviewFingerprint(withSection(shape(changedFindings)), 'the saved write-up'),
      reviewFingerprint(withSection(shape([DEFERRED_FINDING])), 'the saved write-up'), `${label}: a changed finding changes the fingerprint`);
  }
  // new behaviour: a well-formed Decision card left in Review is covered too, so its summaries moving from pending to
  // passed change the fingerprint.
  for (const [label, shape] of /** @type {[string, (findings: string[]) => string][]} */ ([['above the findings', cardAboveSection], ['below the findings', cardBelowSection]])) {
    const passedForm = withSection(shape([DEFERRED_FINDING]));
    const pendingForm = edit(passedForm, `**Checks:**\n${passedSummary}\nFailed: none\nUntested: none`, `**Checks:**\n${pendingSummary}\nFailed: none\nUntested: run-before-merge`);
    assert.notEqual(reviewFingerprint(pendingForm, 'the saved write-up'), reviewFingerprint(passedForm, 'the saved write-up'),
      `a Decision card ${label} whose summaries changed from pending to passed changes the fingerprint`);
  }
  // new behaviour: text the reader skips, an HTML comment or a fenced example, is still covered.
  const annotated = (note, example) => withSection(reviewSection(...findingsBlock([DEFERRED_FINDING]), '', `<!-- ${note} -->`, '', '```text', example, '```'));
  const annotatedPrint = reviewFingerprint(annotated('the reviewer note', 'an example line'), 'the saved write-up');
  assert.notEqual(reviewFingerprint(annotated('another reviewer note', 'an example line'), 'the saved write-up'), annotatedPrint, 'an edit inside an HTML comment changes the fingerprint');
  assert.notEqual(reviewFingerprint(annotated('the reviewer note', 'another example line'), 'the saved write-up'), annotatedPrint, 'an edit inside a fenced example changes the fingerprint');
  // new behaviour: a later heading does not end what is covered.
  const withNotes = (findings) => withSection(`${DEFERRED_SECTION}\n## Notes\n\n${findingsBlock(findings).join('\n')}\n`);
  assert.notEqual(reviewFingerprint(withNotes(changedFindings), 'the saved write-up'), reviewFingerprint(withNotes([DEFERRED_FINDING]), 'the saved write-up'),
    'an edit below a later ## Notes heading changes the fingerprint');
  // regression guard: line endings are read as line feeds.
  assert.equal(reviewFingerprint(DEFERRED.replaceAll('\n', '\r\n'), 'the saved write-up'), fingerprint(REVIEW_OF(DEFERRED_SECTION)), 'a CRLF write-up has the line feed fingerprint');
  // new behaviour: a body without exactly one `## Review` line that is the heading its Review section is read from is
  // refused, so no fenced literal can move the start of what an approval covers.
  const fencedLiteral = `${DEFERRED_SECTION}\n\`\`\`text\n## Review\n\`\`\`\n`;
  const ONE_LINE = /needs exactly one ## Review line/;
  assert.throws(() => reviewFingerprint(withSection(fencedLiteral), 'the saved write-up'), ONE_LINE, 'a second ## Review line inside a fence below the findings');
  assert.throws(() => reviewFingerprint(edit(withSection(fencedLiteral), '## Review\n', '## Review \n'), 'the saved write-up'), ONE_LINE,
    'a ## Review heading with a trailing space above a fenced literal ## Review line');
  assert.throws(() => reviewFingerprint(edit(DEFERRED, '## Review\n', '## Review \n'), 'the saved write-up'), ONE_LINE,
    'a ## Review heading with a trailing space and no literal ## Review line');
  assert.throws(() => reviewFingerprint(edit(withSection(fencedLiteral), '## Review\n', '## Findings\n'), 'the saved write-up'), ONE_LINE,
    'a lone literal ## Review line inside a fence and no Review heading');
  // new behaviour: a link or footnote definition above Review is refused, since it would change what Review shows.
  const DEFINES = /holds `\]:` above its ## Review line/;
  const CARD_LINK = '[card]: https://github.com/o/r/issues/214';
  for (const [label, lines] of /** @type {[string, string][]} */ ([
    ['a link reference definition above Review', CARD_LINK],
    ['a definition inside a block quote above Review', `> ${CARD_LINK}`],
    ['a footnote definition above Review', '[^1]: card 214'],
    ['a definition whose label spans two lines above Review', '[a\nb]: https://github.com/o/r/issues/214'],
  ])) {
    assert.throws(() => reviewFingerprint(edit(DEFERRED, '## Review\n', `${lines}\n\n## Review\n`), 'the saved write-up'), DEFINES, label);
  }
  // new behaviour: the verdict stops as unreadable on such a body, though an approval matches its Review section.
  assert.throws(() => held(edit(DEFERRED, '## Review\n', `${CARD_LINK}\n\n## Review\n`), approved), DEFINES,
    'a definition above Review stops the verdict, though the approval at HEAD matches its Review section');
  const belowReview = (address) => `${DEFERRED}\n[card]: ${address}\n`;
  assert.notEqual(reviewFingerprint(belowReview('https://github.com/o/r/issues/214'), 'the saved write-up'),
    reviewFingerprint(belowReview('https://github.com/o/r/issues/215'), 'the saved write-up'), 'a definition below Review is covered');

  const missingOpener = withSection(missingOpenerSection([DEFERRED_FINDING]));
  const missingOpenerChanged = withSection(missingOpenerSection(changedFindings));
  const wholeMissingOpener = { [head]: statusReply(head, [deferralStatus(approvalOf(1, REVIEW_OF(missingOpenerSection([DEFERRED_FINDING]))))]) };

  // new behaviour: an approval lifts only the ordinary deferred hold; a sign-off fallback needs deferred=0 whatever the
  // approval, as the pull request template and review-routes.md require.
  const declaration = 'Primary review fallback: completed=codex unavailable=claude-code cause=quota evidence=Claude Code reported its usage limit on dispatch.';
  const signOffSection = ['', 'Review: tier=sign-off rounds=1 raised=1 fixed=0 dismissed=0 deferred=1', '', declaration, '',
    '<details>', '<summary>Review findings</summary>', '', DEFERRED_FINDING, '', '</details>', ''].join('\n');
  const signOffDeferred = edit(edit(CLEAR, 'Untested: none', `Untested: none\nReviewed commit: ${head}`), `## Review\n\n${REVIEW}\n`, `## Review\n${signOffSection}`);
  const signOffApproved = { [head]: statusReply(head, [deferralStatus(approvalOf(1, REVIEW_OF(signOffSection)))]) };

  // Each row: its label, the saved write-up, the status replies, the options, the published body and the held reasons.
  const rows = /** @type {[string, string, Record<string, string>, object, (() => string) | undefined, string[]][]} */ ([
    ['before merge, a published body dropping the finding to a balanced deferred=0', saved, approved, merge, snapshot(dropped), ['check']],
    // new behaviour: a Decision card missing its own opener keeps the findings covered.
    ['before merge, a published finding changed at the same head and count beside a Decision card missing its opener', missingOpener, wholeMissingOpener, merge, snapshot(missingOpenerChanged), ['check']],
    // new behaviour: an approval of the whole suffix covers a Decision card missing its opener.
    ['before merge, an unchanged body with a Decision card missing its opener under its whole-section approval', missingOpener, wholeMissingOpener, merge, snapshot(missingOpener), []],
    ['a sign-off fallback deferring a finding under a matching approval', signOffDeferred, signOffApproved, { greptile: false }, undefined, ['check']],
  ]);
  assert.deepEqual(rows.map(([label, body, replies, options, published]) => ({ label, held: held(body, replies, options, published) })),
    rows.map(([label, , , , , expected]) => ({ label, held: expected })));
});

// new behaviour: a status reply the reader cannot trust throws with a one-line reason, so an unreadable approval is
// never read as given or as absent.
test('ANTI-REGRESSION: an unreadable deferral approval reply throws and never reads as approved or absent', (t) => {
  const { head, held } = deferralFixture(t);
  const approval = deferralStatus(approvalOf(1, REVIEW_OF(DEFERRED_SECTION)));
  assert.deepEqual(held(DEFERRED, { [head]: statusReply(head, []) }), ['check'], 'a readable reply with no approval holds');

  const unreadable = /** @type {[string, string][]} */ ([
    ['a reply that is not JSON', 'not JSON'],
    ['a reply for another sha', statusReply('1'.repeat(40), [approval])],
    ['a reply with no total_count', JSON.stringify({ sha: head, statuses: [approval] })],
    ['a total_count of 101', statusReply(head, [approval, ...Array.from({ length: 100 }, (_, at) => ({ ...CI_STATUS, context: `ci/${at}` }))])],
    ['a statuses list shorter than total_count', statusReply(head, [approval], 2)],
    ['two deferral entries', statusReply(head, [approval, deferralStatus(approvalOf(1, REVIEW_OF(DEFERRED_SECTION)), 'success', 'Fabraik/Owner-Deferral')])],
    ['a malformed success description', statusReply(head, [deferralStatus(`Owner approved 1 deferred findings at review ${fingerprint(REVIEW_OF(DEFERRED_SECTION))}`)])],
  ]);
  for (const [label, reply] of unreadable) {
    assert.throws(() => held(DEFERRED, { [head]: reply }), (error) => error instanceof Error && !error.message.includes('\n'), label);
  }
});

// ── a deferral approval that follows a rebase ────────────────────────────────
// The owner's approval of deferred findings is a `fabraik/owner-deferral` status whose `target_url` is the pull request he was
// shown. With no approval at HEAD, the verdict takes the newest force push of that pull request whose earlier head carries
// an approval for this pull request, and carries it only where git shows the identical change. The fixture is one real
// repository built once with `git fast-import`; each case points HEAD and the fetched main at named commits and the gh fake
// answers the one GraphQL read of the pull request's open list and force-push events (its query names
// HeadRefForcePushedEvent): `{ data: { repository: { id, pullRequests: { nodes: [{ number, url, baseRefName, headRefOid,
// isCrossRepository, timelineItems: { nodes: [{ beforeCommit: { oid, status: { context: { state,
// targetUrl } } } }] } }] } } } }`, its events oldest first and a status with no deferral context as `context: null`.
const CARRY_URL = 'https://github.com/example/project/pull/12';
const PASS_LINE = (head) => `Run-before-merge: Windows comparison | passed | ${head} | https://github.com/example/project/actions/runs/123`;
const PENDING_LINE = 'Run-before-merge: Windows comparison | pending';
const PASSED_SUMMARY = 'Passed: focused tests, lint and Windows comparison.';
const PENDING_SUMMARY = 'Passed: focused tests and lint.';
const FINDINGS_OF = (section) => edit(DEFERRED, DEFERRED_SECTION, section);
// The write-up with its Decision card in Evidence, as the pull request template places it, for head `head` and the review
// carried from `carried`.
const carriedEvidence = (body, head, record, passed, untested, carried) => edit(body, `Passed: focused tests and lint.\n${RECEIPT}\nFailed: none\nUntested: none`,
  [passed, RECEIPT, 'Failed: none', `Reviewed commit: ${head}`, `Review carried from: ${carried}`, untested, record, '', '<details>',
    '<summary>Decision card</summary>', '', '**Checks:**', passed, 'Failed: none', untested, '', '</details>'].join('\n'));
/** @param {string | null} [url] @param {string} [description] @param {string} [state] */
const approvalAt = (url = CARRY_URL, description = approvalOf(1, REVIEW_OF(DEFERRED_SECTION)), state = 'success') => ({ ...deferralStatus(description, state), target_url: url });
/** @param {string} oid @param {string} [state] @param {string | number | null} [targetUrl] */
const forced = (oid, state = 'SUCCESS', targetUrl = CARRY_URL) => ({ beforeCommit: { oid, status: { context: { state, targetUrl } } } });
const forcedWithoutApproval = (oid) => ({ beforeCommit: { oid, status: { context: null } } });
/** @param {{ number?: number, url?: string, base?: string, head: string, cross?: boolean, events?: object[] }} node */
const carryNode = ({ number = 12, url = CARRY_URL, base = 'main', head, cross = false, events = [] }) => ({
  number, url, baseRefName: base, headRefOid: head, isCrossRepository: cross, timelineItems: { nodes: events } });
const carryReply = (nodes, id = DEFERRAL_REPOSITORY.id) => JSON.stringify({ data: { repository: { id, pullRequests: { nodes } } } });

// The commits of one repository, each named by `c-<name>` in its refs: M0 and its descendants M1 and M2 (each adding a file),
// M3 and M4 (each changing a line of shared.txt), the job's change C applied to M0 as A, to M1 as R1 and to M2 as R2, and the
// variants the rows need.
function carryWorld(t) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'carry-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const environment = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  const git = (args, input) => {
    const result = spawnSync('git', args, { cwd: base, env: environment, input, encoding: 'utf8' });
    if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr.trim()}`);
    return result.stdout;
  };
  git(['init', '-q', '-b', 'main']);
  const stream = [];
  const marks = {};
  const text = (data, mode = '100644') => ({ mode, data: Buffer.from(data, 'latin1') });
  const lines = (changes = {}) => `${Array.from({ length: 30 }, (_, at) => changes[at + 1] ?? `line ${at + 1}`).join('\n')}\n`;
  // The commit `name` over `parents`, its tree exactly `files`.
  const commit = (name, parents, files) => {
    marks[name] = Object.keys(marks).length + 1;
    const data = (value) => [Buffer.from(`data ${value.length}\n`), value, Buffer.from('\n')];
    stream.push(Buffer.from(`commit refs/heads/c-${name}\nmark :${marks[name]}\nauthor T <t@example.com> 1700000000 +0000\ncommitter T <t@example.com> 1700000000 +0000\n`), ...data(Buffer.from(name)));
    parents.forEach((parent, at) => stream.push(Buffer.from(`${at === 0 ? 'from' : 'merge'} :${marks[parent]}\n`)));
    stream.push(Buffer.from('deleteall\n'));
    for (const [path, { mode, data: bytes }] of Object.entries(files)) stream.push(Buffer.from(`M ${mode} inline `), Buffer.from(path, 'latin1'), Buffer.from('\n'), ...data(bytes));
  };
  const M0 = { 'README.md': text('readme\n'), 'shared.txt': text(lines()), 'tool.sh': text('#!/bin/sh\n'), 'old.txt': text('old\n'), 'dir/keep.txt': text('keep\n') };
  // The job's change: a new file, a changed line, a binary file, a mode change and a deletion.
  const job = (files, { feature = 'feature\n', featureMode = '100644', binary = true } = {}) => {
    const next = { ...files, 'feature.txt': text(feature, featureMode),
      'shared.txt': text(files['shared.txt'].data.toString('latin1').replace(/^(?:main )?line 2$/m, 'job line 2')),
      'tool.sh': text('#!/bin/sh\n', '100755') };
    delete next['old.txt'];
    if (binary) next['bin.dat'] = { mode: '100644', data: Buffer.from([0, 255, 254, 1, 0, 10]) };
    return next;
  };
  const withFile = (files, path, data) => ({ ...files, [path]: text(data) });
  commit('M0', [], M0);
  const M1 = withFile(M0, 'other1.txt', 'one\n');
  commit('M1', ['M0'], M1);
  const M2 = withFile(M1, 'other2.txt', 'two\n');
  commit('M2', ['M1'], M2);
  commit('M3', ['M0'], withFile(M0, 'shared.txt', lines({ 25: 'main line 25' })));
  const M4 = withFile(M0, 'shared.txt', lines({ 2: 'main line 2' }));
  commit('M4', ['M0'], M4);
  commit('A', ['M0'], job(M0));
  commit('R1', ['M1'], job(M1));
  commit('R2', ['M2'], job(M2));
  // The same final tree as R1 as three commits on M1.
  const whole = job(M1);
  const first = { ...M1, 'feature.txt': whole['feature.txt'], 'bin.dat': whole['bin.dat'] };
  const second = { ...first, 'shared.txt': whole['shared.txt'] };
  commit('S1', ['M1'], first);
  commit('S2', ['S1'], second);
  commit('S3', ['S2'], whole);
  commit('CODE', ['M1'], job(M1, { feature: 'feature changed\n' }));
  commit('MODE', ['M1'], job(M1, { featureMode: '100755' }));
  commit('NOBIN', ['M1'], job(M1, { binary: false }));
  commit('RESOLVED', ['M4'], job(M4));
  commit('OVERLAP', ['M3'], job(withFile(M0, 'shared.txt', lines({ 25: 'main line 25' }))));
  // The same blob at a path whose last byte is 0xFF and then 0xFE.
  commit('FF', ['M0'], withFile(M0, 'cafÿ', 'same\n'));
  commit('FE', ['M0'], withFile(M0, 'cafþ', 'same\n'));
  // Two merge bases: X2 and Y2 each merge X1 and Y1.
  const X1 = withFile(M0, 'x1.txt', 'x\n');
  const Y1 = withFile(M0, 'y1.txt', 'y\n');
  const both = { ...X1, ...Y1 };
  commit('X1', ['M0'], X1);
  commit('Y1', ['M0'], Y1);
  commit('X2', ['X1', 'Y1'], both);
  commit('Y2', ['Y1', 'X1'], both);
  commit('XA', ['X2'], job(both));
  commit('YA', ['Y2'], job(both));
  // The same final tree as XA with the single parents X1 and Y1: against Y2 each has one merge base, XA two.
  commit('ZX', ['X1'], job(both));
  commit('ZY', ['Y1'], job(both));
  git(['fast-import', '--quiet'], Buffer.concat(stream));
  const sha = Object.fromEntries(Object.keys(marks).map((name) => [name, git(['rev-parse', `refs/heads/c-${name}`]).trim()]));
  const names = Object.fromEntries(Object.entries(sha).map(([name, id]) => [id, name]));
  return { cwd: base, sha, names, git };
}

// Judges card 7 at the commit `head` with the fetched main at `main`. `statuses` maps a commit name to its deferral approval
// statuses, `graphql` is the reply of the force-push read, `verdict` the saved write-up with its verdict options and `requests`
// collects each gh read but the origin lookup as `status <name>` or `timeline`.
function carryJudge(world, { head, main, statuses = {}, graphql, verdict, requests }) {
  world.git(['update-ref', '--no-deref', 'HEAD', world.sha[head]]);
  world.git(['update-ref', 'refs/remotes/origin/main', world.sha[main]]);
  const folder = join(world.cwd, `.claude/worklog/job_7-review-${world.sha[head]}`);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'body.md'), verdict.saved);
  requests.length = 0;
  return heldReasons(7, world.cwd, {
    git: (args) => (args[0] === 'remote' ? DEFERRAL_ORIGIN : world.git(args)),
    exec: (args) => {
      if (args.join(' ') === `repo view --json id,nameWithOwner,defaultBranchRef -- ${DEFERRAL_ORIGIN}`) return JSON.stringify(DEFERRAL_REPOSITORY);
      if (args[0] === 'api' && args[1] === 'graphql') {
        if (args.some((arg) => arg.includes('HeadRefForcePushedEvent'))) {
          requests.push('timeline');
          return graphql;
        }
        return verdict.published();
      }
      const id = args[0] === 'api' ? args.map((arg) => STATUS_ENDPOINT.exec(arg)?.[1]).find(Boolean) : undefined;
      assert.ok(id, `unexpected gh call: ${args.join(' ')}`);
      const name = world.names[id] ?? id;
      requests.push(`status ${name}`);
      return statusReply(id, statuses[name] ?? []);
    },
  }, undefined, { level: 'when-needed', marked: false, herdr: true, ...verdict.options });
}

// The three verdicts over `body` at commit `head` whose review was carried from `from`: the ordinary one, Ready and before merge.
function carryVerdicts(world, head, from, body = DEFERRED) {
  const at = world.sha[head];
  const carried = world.sha[from];
  const merged = carriedEvidence(body, at, PASS_LINE(at), PASSED_SUMMARY, 'Untested: none', carried);
  const snapshot = (published) => () => JSON.stringify({ data: { repository: { id: DEFERRAL_REPOSITORY.id, pullRequest: {
    number: 12, body: published, headRefOid: at, headRefName: 'job/7', baseRefName: 'main', state: 'OPEN', isDraft: false,
    isCrossRepository: false, headRepository: { id: DEFERRAL_REPOSITORY.id }, isInMergeQueue: false, autoMergeRequest: null,
  } } } });
  return {
    ordinary: { saved: edit(edit(body, 'Passed: focused tests and lint.', 'Passed: focused tests and lint, rerun after the rebase.'), 'Untested: none',
      `Untested: none\nReviewed commit: ${at}\nReview carried from: ${carried}`), options: {} },
    'Ready': { saved: carriedEvidence(body, at, PENDING_LINE, PENDING_SUMMARY, 'Untested: run-before-merge', carried), options: { beforeReady: true } },
    'before merge': { saved: merged, options: { beforeMerge: 12 }, published: snapshot(merged) },
  };
}

// new behaviour: card #393 claim A. Oracle: the owner's answer that the approval follows a rebase when git proves the
// change is identical and it is the same pull request; the identical change is the raw `diff-tree` of the commit against its
// own merge base with the fetched main, unchanged, and the approval's count and review fingerprint are compared as before.
// Card #393's first review, finding R3, and the coding standards' rule that a failure names its cause: a git failure on the approved
// commit that is no missing commit is reported with git's own message, not as an instruction to fetch.
test("ANTI-REGRESSION: an owner's deferral approval follows a rebase only where git shows the identical change", async (t) => {
  const world = carryWorld(t);
  const requests = [];
  const approved = (name) => ({ [name]: [approvalAt()] });
  /** @param {string} label @param {{ head: string, main: string, from?: string, events?: object[], body?: string, kinds?: string[], requestsAre?: string[] }} row @param {string[]} expected */
  const row = async (label, { head, main, from = 'A', events, body, kinds = ['ordinary'], requestsAre }, expected) => {
    const verdicts = carryVerdicts(world, head, from, body);
    for (const kind of kinds) {
      await t.test(`${label}: ${kind}`, () => {
        const graphql = carryReply([carryNode({ head: world.sha[head], events: events ?? [forced(world.sha[from])] })]);
        const held = carryJudge(world, { head, main, statuses: approved(from), graphql, verdict: verdicts[kind], requests });
        assert.deepEqual(held, expected, `A: ${label}, ${kind} verdict`);
        if (requestsAre) assert.deepEqual(requests, requestsAre, `A: ${label} reads only the status at HEAD, one force-push page and the earlier status`);
      });
    }
  };
  const every = ['ordinary', 'Ready', 'before merge'];
  await row('a rebase while main moved on in files the change does not touch', { head: 'R1', main: 'M2', kinds: every }, []);
  await row('a rebase onto the main it sits on', { head: 'R1', main: 'M1', kinds: every }, []);
  await row('two successive rebases', { head: 'R2', main: 'M2', events: [forced(world.sha.A), forcedWithoutApproval(world.sha.R1)],
    requestsAre: ['status R2', 'timeline', 'status A'] }, []);
  await row('a split change squashed into one commit', { head: 'R1', main: 'M1', from: 'S3', events: [forced(world.sha.S3)] }, []);
  await row('a squashed change split into three commits', { head: 'S3', main: 'M1' }, []);

  const replaced = FINDINGS_OF(deferredSection(1, [OTHER_FINDING]));
  const added = FINDINGS_OF(deferredSection(2, [DEFERRED_FINDING, OTHER_FINDING]));
  await row('a code change with the Review section untouched', { head: 'CODE', main: 'M1' }, ['check']);
  await row('a conflict-resolved rebase whose final file equals the approved one', { head: 'RESOLVED', main: 'M4' }, ['check']);
  await row('a clean rebase where main changed another line of a touched file', { head: 'OVERLAP', main: 'M3' }, ['check']);
  await row('a changed file mode', { head: 'MODE', main: 'M1' }, ['check']);
  await row('a dropped file', { head: 'NOBIN', main: 'M1' }, ['check']);
  await row('the same blob at a path whose byte changed from 0xFF to 0xFE', { head: 'FE', main: 'M0', from: 'FF', events: [forced(world.sha.FF)] }, ['check']);
  await row('an approved commit with two merge bases', { head: 'YA', main: 'Y2', from: 'XA', events: [forced(world.sha.XA)] }, ['check']);
  for (const [head, from] of [['ZX', 'XA'], ['ZY', 'XA'], ['XA', 'ZX'], ['XA', 'ZY']]) {
    await row(`one merge base: ${from} approved, head ${head}, whose change from its own base equals the approved one from one of its two`,
      { head, main: 'Y2', from, events: [forced(world.sha[from])] }, ['check']);
  }
  await row('a finding replaced beside an identical change', { head: 'R1', main: 'M1', body: replaced, kinds: ['ordinary', 'before merge'] }, ['check']);
  await row('a finding added beside an identical change', { head: 'R1', main: 'M1', body: added }, ['check']);

  await t.test('the newest approval wins over an older one for another review', () => {
    const older = approvalAt(CARRY_URL, approvalOf(1, REVIEW_OF(deferredSection(1, [OTHER_FINDING]))));
    const graphql = carryReply([carryNode({ head: world.sha.R2, events: [forced(world.sha.A), forced(world.sha.R1)] })]);
    const verdict = carryVerdicts(world, 'R2', 'R1').ordinary;
    const held = carryJudge(world, { head: 'R2', main: 'M2', statuses: { A: [older], R1: [approvalAt()] }, graphql, verdict, requests });
    assert.deepEqual(held, [], 'A: the newest approval, for the review carried now');
    assert.deepEqual(requests, ['status R2', 'timeline', 'status R1'], 'A: only the newest earlier head is read');
  });

  await t.test('an approved commit that is not local throws naming its fetch', () => {
    const missing = '9'.repeat(40);
    const graphql = carryReply([carryNode({ head: world.sha.R1, events: [forced(missing)] })]);
    const verdict = carryVerdicts(world, 'R1', 'A').ordinary;
    assert.throws(() => carryJudge(world, { head: 'R1', main: 'M1', statuses: { [missing]: [approvalAt()] }, graphql, verdict, requests }),
      (error) => error instanceof Error && !error.message.includes('\n') && error.message.includes(`git fetch origin ${missing}`), 'A: an approved commit that is not local');
  });

  await t.test('a git failure on the approved commit names its own cause', () => {
    const timeout = 'spawnSync git ETIMEDOUT';
    const failing = { ...world, git: (args) => {
      if (args.includes('merge-base') && args.at(-1) === world.sha.A) throw Object.assign(new Error(timeout), { status: null });
      return world.git(args);
    } };
    const graphql = carryReply([carryNode({ head: world.sha.R1, events: [forced(world.sha.A)] })]);
    const verdict = carryVerdicts(world, 'R1', 'A').ordinary;
    assert.throws(() => carryJudge(failing, { head: 'R1', main: 'M1', statuses: approved('A'), graphql, verdict, requests }),
      (error) => error instanceof Error && !error.message.includes('\n') && error.message.includes(timeout), 'A: a git failure on the approved commit');
  });
});

// new behaviour: card #393 claim B. Oracle: the plan's "The carry: exact meaning": an approval carries only where it names this
// pull request, the one own open pull request of `job/<card>` on main at HEAD; a replacement pull request, an approval
// without a URL beside a force push, a failed status, a null earlier head and a no-force-push history each hold, and an
// unreadable or ambiguous reply throws one line.
test("ANTI-REGRESSION: an owner's deferral approval counts only for the pull request it names", async (t) => {
  const world = carryWorld(t);
  const requests = [];
  const other = 'https://github.com/example/project/pull/13';
  /** @param {string} label @param {{ head?: string, atHead?: object[], earlier?: object[], nodes: (head: string) => object[], graphql?: string, merge?: boolean, requestsAre?: string[] }} row @param {string[] | RegExp} expected */
  const row = async (label, { head = 'R1', atHead = [], earlier = [approvalAt()], nodes, graphql, merge = false, requestsAre }, expected) => {
    await t.test(label, () => {
      const verdict = carryVerdicts(world, head, 'A')[merge ? 'before merge' : 'ordinary'];
      const reply = graphql ?? carryReply(nodes(world.sha[head]));
      const judge = () => carryJudge(world, { head, main: 'M1', statuses: { A: earlier, [head]: atHead }, graphql: reply, verdict, requests });
      if (Array.isArray(expected)) {
        assert.deepEqual(judge(), expected, `B: ${label}`);
        if (requestsAre) assert.deepEqual(requests, requestsAre, `B: ${label} reads the status at HEAD and one force-push page only`);
      }
      else assert.throws(judge, (error) => error instanceof Error && !error.message.includes('\n') && expected.test(error.message), `B: ${label}`);
    });
  };
  const oneEvent = (head) => [carryNode({ head, events: [forced(world.sha.A)] })];
  const withApproval = [approvalAt()];

  await row('an approval at HEAD naming this pull request', { atHead: withApproval, nodes: (head) => [carryNode({ head })], requestsAre: ['status R1', 'timeline'] }, []);
  await row('an approval at HEAD naming this pull request, before merge', { merge: true, atHead: withApproval, nodes: (head) => [carryNode({ head })], requestsAre: ['status R1', 'timeline'] }, []);
  await row('a pull request from a fork of the same branch is ignored', { atHead: withApproval,
    nodes: (head) => [carryNode({ number: 99, url: other, head, cross: true }), carryNode({ head })] }, []);
  await row('an approval at HEAD naming another pull request', { atHead: [approvalAt(other)], nodes: (head) => [carryNode({ head })] }, ['check']);
  await row('a replacement draft at the approved head', { head: 'A', atHead: [approvalAt()], nodes: (head) => [carryNode({ number: 13, url: other, head })] }, ['check']);
  await row('a replacement draft after its own force push whose earlier head was approved for the first pull request',
    { nodes: (head) => [carryNode({ number: 13, url: other, head, events: [forced(world.sha.A, 'SUCCESS', CARRY_URL)] })] }, ['check']);
  await row('an earlier approval with no pull request URL', { earlier: [approvalAt(null)], nodes: (head) => [carryNode({ head, events: [forced(world.sha.A, 'SUCCESS', null)] })] }, ['check']);
  await row('no force push', { nodes: (head) => [carryNode({ head })] }, ['check']);
  await row('a force push whose earlier head is null', { nodes: (head) => [carryNode({ head, events: [{ beforeCommit: null }] })] }, ['check']);
  await row('an earlier head whose status failed', { nodes: (head) => [carryNode({ head, events: [forced(world.sha.A, 'FAILURE')] })] }, ['check']);
  await row('an earlier head whose approval names another pull request', { nodes: (head) => [carryNode({ head, events: [forced(world.sha.A, 'SUCCESS', other)] })] }, ['check']);

  await row('a malformed earlier head', { nodes: (head) => [carryNode({ head, events: [forced('zz')] })] }, /./);
  await row('a non-text URL', { nodes: (head) => [carryNode({ head, events: [forced(world.sha.A, 'SUCCESS', 12)] })] }, /./);
  await row('a URL with a space', { nodes: (head) => [carryNode({ head, events: [forced(world.sha.A, 'SUCCESS', `${CARRY_URL} x`)] })] }, /./);
  await row('a malformed earlier description', { earlier: [approvalAt(CARRY_URL, 'Owner approved 1 deferred findings at review x')], nodes: oneEvent }, /./);
  await row('an unreadable reply', { nodes: oneEvent, graphql: 'not JSON' }, /./);
  await row("another repository's ID", { nodes: oneEvent, graphql: carryReply(oneEvent(world.sha.R1), 'R_other') }, /./);
  await row('no open pull request', { nodes: () => [] }, /./);
  await row('two own open pull requests', { nodes: (head) => [carryNode({ head }), carryNode({ number: 13, url: other, head })] }, /./);
  await row('a pull request on another base', { nodes: (head) => [carryNode({ head, base: 'develop', events: [forced(world.sha.A)] })] }, /./);
  await row('a pull request at another head', { nodes: () => [carryNode({ head: world.sha.M2, events: [forced(world.sha.A)] })] }, /./);
  await row('a pull request other than the pinned one', { merge: true, nodes: (head) => [carryNode({ number: 13, url: other, head, events: [forced(world.sha.A)] })] }, /./);
});

// new behaviour: card #702. Oracle: the card's second acceptance criterion, that a malformed status at HEAD does not mask a
// valid carried approval, within the boundary of loosening L57: the identical
// change, the same pull request and the same count and review fingerprint. Any other unreadable status still stops at HEAD.
test('ANTI-REGRESSION: a malformed deferral status at HEAD never masks a carried approval and is named where none covers the work', (t) => {
  const world = carryWorld(t);
  const requests = [];
  const other = 'https://github.com/example/project/pull/13';
  const runUrl = 'https://github.com/example/project/actions/runs/123';
  const malformed = approvalAt(CARRY_URL, 'Owner approved 1 deferred findings at review x');
  const nullUrlGaps = approvalAt(null, `Owner accepted disclosed testing gaps at review ${'0'.repeat(64)}`);
  const line = (head, what = 'description') => `the fabraik/owner-deferral status of ${world.sha[head]} has a malformed ${what}`;
  const merge = carryVerdicts(world, 'R1', 'A')['before merge'];
  const editedPublished = () => {
    const reply = JSON.parse(merge.published());
    reply.data.repository.pullRequest.body = edit(reply.data.repository.pullRequest.body, 'rounds=1', 'rounds=2');
    return JSON.stringify(reply);
  };

  // Each row: its label, what differs from head R1 with a malformed description, the approval at A carried through one force
  // push and the ordinary verdict, the held reasons or thrown message, and the gh reads where the row fixes them.
  const rows = /** @type {[string, { head?: string, atHead?: object[], earlier?: object, events?: object[], graphql?: string, verdict?: object }, string[] | string, string[]?][]} */ ([
    ['malformed description', {}, [], ['status R1', 'timeline', 'status A']],
    ['malformed description, before merge', { verdict: merge }, []],
    ['a URL that is a number', { atHead: [{ ...approvalAt(), target_url: 12 }] }, []],
    ['an Actions run URL', { atHead: [approvalAt(runUrl)] }, []],
    ['testing gaps with a null URL', { atHead: [nullUrlGaps] }, []],
    ['malformed description, no force push', { events: [] }, line('R1')],
    ['an Actions run URL, no force push', { atHead: [approvalAt(runUrl)], events: [] }, line('R1', 'URL')],
    ['malformed description, a different change', { head: 'CODE' }, line('CODE')],
    ['malformed description, an earlier approval naming another pull request',
      { earlier: approvalAt(other), events: [forced(world.sha.A, 'SUCCESS', other)] }, line('R1')],
    ['malformed description, an earlier approval of another review',
      { earlier: approvalAt(CARRY_URL, approvalOf(1, REVIEW_OF(deferredSection(1, [OTHER_FINDING])))) }, line('R1')],
    ['malformed description, a published body of another review', { verdict: { ...merge, published: editedPublished } }, line('R1')],
    ['malformed description, an unreadable force-push reply', { graphql: 'not JSON' },
      `${line('R1')}; no earlier approval could be read: the open pull requests of job/7 are unreadable`],
    ['two deferral entries at HEAD', { atHead: [malformed, approvalAt()] },
      `the commit status of ${world.sha.R1} holds more than one fabraik/owner-deferral entry`, ['status R1']],
    ['a deferral entry in an unknown state at HEAD', { atHead: [{ ...approvalAt(), state: 'unknown' }] },
      `the commit status of ${world.sha.R1} is unreadable`, ['status R1']],
    ['an approval at HEAD naming another pull request', { atHead: [approvalAt(other)] }, ['check']],
  ]);
  const actual = {};
  const expected = {};
  for (const [label, { head = 'R1', atHead = [malformed], earlier = approvalAt(), events = [forced(world.sha.A)], graphql, verdict }, outcome, reads] of rows) {
    let held;
    try {
      held = carryJudge(world, { head, main: 'M1', statuses: { A: [earlier], [head]: atHead },
        graphql: graphql ?? carryReply([carryNode({ head: world.sha[head], events })]),
        verdict: verdict ?? carryVerdicts(world, head, 'A').ordinary, requests });
    } catch (error) {
      held = /** @type {Error} */ (error).message;
    }
    actual[label] = reads ? { held, requests: [...requests] } : held;
    expected[label] = reads ? { held: outcome, requests: reads } : outcome;
  }
  assert.deepEqual(actual, expected);
});

// Card #486, acceptance criteria 1 to 3. Oracle: the plan's fixed encoding, where the fingerprint is the SHA-256 of the
// write-up's disclosed Failed and Untested lines, raw and in body order, a `none` value and an `Untested: run-before-merge`
// line left out and a blank value kept, joined by line feeds with the Review suffix. Each expected digest is written out
// here over those literal lines.
test("ANTI-REGRESSION: an owner's deferral approval clears disclosed Failed and Untested lines only where its fingerprint covers them", async (t) => {
  const { head, held } = deferralFixture(t);
  const SAVED = 'the saved write-up';
  const REVIEWED = REVIEW_OF(DEFERRED_SECTION);
  const D = ['Failed: lint flake, passed on rerun', 'Untested: Windows smoke, follow-up #9'];
  const disclosing = (body, failed, untested) => edit(edit(body, 'Failed: none', failed), 'Untested: none', untested);
  const A = disclosing(DEFERRED, ...D);
  // The status replies at HEAD of the owner's approval of one deferred finding over `lines`, naming the pull request `url`.
  const approvedOver = (lines, url = CARRY_URL) => ({ [head]: statusReply(head, [approvalAt(url, approvalOf(1, lines.join('\n')))]) });
  const approvedA = approvedOver([...D, REVIEWED]);

  // existing behaviour: without a covering approval a disclosed line holds, here in Herdr mode with nothing deferred.
  await t.test('C1: a settled body disclosing Failed and Untested lines, in Herdr mode', () => {
    assert.deepEqual(held(disclosing(CLEAR, ...D), {}), ['check']);
  });

  // new behaviour: the approval covering the disclosed lines clears them; one naming another pull request does not.
  await t.test('C2(a): the saved and published write-up disclosing both lines under its covering approval', () => {
    assert.deepEqual(held(A, approvedA, {}, undefined, A), []);
  });
  await t.test('C2(a) control: the same approval naming pull request 13', () => {
    assert.deepEqual(held(A, approvedOver([...D, REVIEWED], 'https://github.com/example/project/pull/13'), {}, undefined, A), ['check']);
  });
  await t.test('C2(b): before merge, a Failed-only disclosure mirrored in the Decision card with a passed record', () => {
    // Test 377's snapshot builder is local to it, so this one is written out again.
    const snapshot = (body) => () => JSON.stringify({ data: { repository: { id: DEFERRAL_REPOSITORY.id, pullRequest: {
      number: 12, body, headRefOid: head, headRefName: 'job/7', baseRefName: 'main', state: 'OPEN', isDraft: false,
      isCrossRepository: false, headRepository: { id: DEFERRAL_REPOSITORY.id }, isInMergeQueue: false, autoMergeRequest: null,
    } } } });
    const failedOnly = edit(DEFERRED, `Passed: focused tests and lint.\n${RECEIPT}\nFailed: none\nUntested: none`,
      [PASSED_SUMMARY, RECEIPT, D[0], `Reviewed commit: ${head}`, 'Untested: none', PASS_LINE(head), '', '<details>',
        '<summary>Decision card</summary>', '', '**Checks:**', PASSED_SUMMARY, D[0], 'Untested: none', '', '</details>'].join('\n'));
    assert.deepEqual(held(failedOnly, approvedOver([D[0], D[0], REVIEWED]), { beforeMerge: 12 }, snapshot(failedOnly)), []);
  });

  // new behaviour: the fingerprint covers the disclosed lines, so an edit to either, or a none becoming a disclosure,
  // changes it.
  await t.test('C3: the fingerprint of a write-up disclosing both lines', () => {
    assert.equal(reviewFingerprint(A, SAVED), fingerprint([...D, REVIEWED].join('\n')));
  });
  await t.test('C3: an edit to the Failed text changes the fingerprint', () => {
    assert.notEqual(reviewFingerprint(edit(A, D[0], 'Failed: lint flake, cause unknown'), SAVED), reviewFingerprint(A, SAVED));
  });
  await t.test('C3: an edit to the Untested text changes the fingerprint', () => {
    assert.notEqual(reviewFingerprint(edit(A, D[1], 'Untested: Windows smoke, follow-up #10'), SAVED), reviewFingerprint(A, SAVED));
  });
  await t.test('C3: an Untested none becoming a disclosure changes the fingerprint', () => {
    assert.notEqual(reviewFingerprint(A, SAVED), reviewFingerprint(edit(A, D[1], 'Untested: none'), SAVED));
  });

  // new behaviour: the published copy is judged with the saved write-up's approval, so dropping the deferral and the
  // disclosed lines there holds, though that body is clear on its own.
  await t.test('C3: a published body dropping the deferral and both disclosed lines', () => {
    const published = edit(edit(edit(A, DEFERRED_SECTION, deferredSection(0, [])), D[0], 'Failed: none'), D[1], 'Untested: none');
    assert.deepEqual(held(published, {}, {}, undefined, published), [], 'the published body is clear on its own');
    assert.deepEqual(held(A, approvedA, {}, undefined, published), ['check']);
  });

  // new behaviour: the run-before-merge sentinel stays out of the fingerprint and is never cleared as an Untested line,
  // while a Failed line reading it is an ordinary disclosure; a blank value is never cleared.
  await t.test('Sentinel: an approved Untested run-before-merge line with no record', () => {
    const sentinel = edit(A, D[1], 'Untested: run-before-merge');
    assert.deepEqual(held(sentinel, approvedOver([D[0], REVIEWED])), ['check']);
  });
  await t.test('Sentinel: an approved Failed run-before-merge line', () => {
    const failedSentinel = edit(A, D[0], 'Failed: run-before-merge');
    assert.deepEqual(held(failedSentinel, approvedOver(['Failed: run-before-merge', D[1], REVIEWED])), []);
  });
  await t.test('Blank: an approved blank Failed line', () => {
    const blank = edit(A, D[0], 'Failed:');
    assert.deepEqual(held(blank, approvedOver(['Failed:', D[1], REVIEWED])), ['check']);
  });
  await t.test('Blank: an approved blank Untested line', () => {
    const blank = edit(A, D[1], 'Untested:');
    assert.deepEqual(held(blank, approvedOver([D[0], 'Untested:', REVIEWED])), ['check']);
  });
  await t.test('Blank: an approved Failed line holding only a no-break space', () => {
    const blank = edit(A, D[0], 'Failed: \u00a0');
    assert.deepEqual(held(blank, approvedOver(['Failed: \u00a0', D[1], REVIEWED])), ['check']);
  });
  await t.test('Blank: an approved Untested line holding only a zero-width space', () => {
    const blank = edit(A, D[1], 'Untested: \u200b');
    assert.deepEqual(held(blank, approvedOver([D[0], 'Untested: \u200b', REVIEWED])), ['check']);
  });

  // new behaviour: a disclosed line an HTML comment changes cannot be approved, even where another body line reads as the
  // masked one does.
  await t.test('Provenance: a Decision card mirror whose Failed line an HTML comment changes', () => {
    const commented = edit(DEFERRED, 'Failed: none\nUntested: none', ['Failed: x    ', 'Untested: none', '', '<details>',
      '<summary>Decision card</summary>', '', 'Failed: x<!--', '-->', 'Untested: none', '', '</details>'].join('\n'));
    assert.throws(() => reviewFingerprint(commented, SAVED),
      { message: 'the saved write-up has a Failed or Untested line an HTML comment changes, which an approval cannot cover' });
  });

  // new behaviour: a Failed or Untested line only the assessor sees, after a Unicode line separator or a lone carriage
  // return on a non-disclosing Evidence line, cannot be approved; a harmless one after such a separator changes nothing.
  const hidden = (separator, line) => edit(A, 'Passed: focused tests and lint.', `Passed: focused tests and lint.${separator}${line}`);
  const UNCOVERED = { message: 'the saved write-up has a Failed or Untested line after a line break other than a line feed, which an approval cannot cover' };
  await t.test('Separator: a Failed line after a Unicode line separator', () => {
    assert.throws(() => reviewFingerprint(hidden('\u2028', 'Failed: hidden'), SAVED), UNCOVERED);
  });
  await t.test('Separator: an Untested line after a lone carriage return', () => {
    assert.throws(() => reviewFingerprint(hidden('\r', 'Untested: hidden'), SAVED), UNCOVERED);
  });
  await t.test('Separator: a Failed none line after a Unicode line separator', () => {
    assert.equal(reviewFingerprint(hidden('\u2028', 'Failed: none'), SAVED), reviewFingerprint(A, SAVED));
  });
});

// existing behaviour: card #532, claim 0. Oracle: the digest of the unmodified saved write-up, which the `covers` assertion
// above pins to its written-out SHA-256; each edited write-up below must differ from it.
test('ANTI-REGRESSION: a review fingerprint still changes for a space or tab ending a line, or a last line holding only a space, a tab or a lone carriage return', () => {
  assert.ok(DEFERRED.endsWith('</details>\n'), 'the write-up ends its Review section with a closing details line and a line feed');
  const saved = reviewFingerprint(DEFERRED, 'the saved write-up');
  for (const edited of [`${DEFERRED.slice(0, -1)} \n`, `${DEFERRED.slice(0, -1)}\t\n`, `${DEFERRED} `, `${DEFERRED}\t`, `${DEFERRED}\r`, `${DEFERRED} \n`]) {
    assert.notEqual(reviewFingerprint(edited, 'the saved write-up'), saved, JSON.stringify(edited.slice(-14)));
  }
});

test('ANTI-REGRESSION: a review fingerprint still changes for a blank line added or removed inside Review', () => {
  assert.ok(DEFERRED.endsWith('</details>\n'), 'the write-up ends its Review section with a closing details line and a line feed');
  const saved = reviewFingerprint(DEFERRED, 'the saved write-up');
  const added = DEFERRED_SECTION.replace('<summary>Review findings</summary>\n', '<summary>Review findings</summary>\n\n');
  const removed = DEFERRED_SECTION.replace('\n\n</details>', '\n</details>');
  for (const section of [added, removed]) {
    assert.notEqual(section, DEFERRED_SECTION, 'the replace changed the section');
    assert.notEqual(reviewFingerprint(edit(DEFERRED, REVIEW_OF(DEFERRED_SECTION), REVIEW_OF(section)), 'the saved write-up'), saved);
  }
});

// new behaviour: card #532, claim 1. Oracle: the SHA-256 written out over the literal Review suffix, which ends in one line
// feed; empty lines ending the write-up, or none, or carriage returns before its line feeds, leave it unchanged.
test('ANTI-REGRESSION: a review fingerprint ignores the empty lines that end a saved write-up', () => {
  assert.ok(DEFERRED.endsWith('</details>\n'), 'the write-up ends its Review section with a closing details line and a line feed');
  const expected = fingerprint(REVIEW_OF(DEFERRED_SECTION));
  for (const body of [`${DEFERRED}\n`, `${DEFERRED}\n\n\n`, DEFERRED.slice(0, -1), `${DEFERRED.replaceAll('\n', '\r\n')}\r\n`]) {
    assert.equal(reviewFingerprint(body, 'the saved write-up'), expected, JSON.stringify(body.slice(-14)));
  }
});

// new behaviour: card #532, claim 1. The published body is judged with the saved write-up's approval, so a body differing
// from it only in its ending empty lines keeps that approval.
test('ANTI-REGRESSION: a published body differing from the saved write-up only in its ending empty lines keeps the owner\'s approval', (t) => {
  const { head, held } = deferralFixture(t);
  // D, disclosing, A and REVIEWED repeat the local fixtures of the disclosed Failed and Untested lines test above.
  const REVIEWED = REVIEW_OF(DEFERRED_SECTION);
  const D = ['Failed: lint flake, passed on rerun', 'Untested: Windows smoke, follow-up #9'];
  const disclosing = (body, failed, untested) => edit(edit(body, 'Failed: none', failed), 'Untested: none', untested);
  const A = disclosing(DEFERRED, ...D);
  assert.ok(A.endsWith('</details>\n'), 'the write-up ends its Review section with a closing details line and a line feed');
  const approved = { [head]: statusReply(head, [approvalAt(CARRY_URL, approvalOf(1, [...D, REVIEWED].join('\n')))]) };
  assert.deepEqual(held(A, approved, {}, undefined, A), [], 'control: the same body');
  assert.deepEqual(held(A, approved, {}, undefined, A.slice(0, -1)), []);
  assert.deepEqual(held(A, approved, {}, undefined, `${A}\n\n`), []);
});

// new behaviour: card #532, claim 1. Oracle: the SHA-256 written out over the disclosed lines and the literal Review suffix.
test('ANTI-REGRESSION: ending empty lines leave the fingerprint of a write-up disclosing Failed and Untested lines unchanged', () => {
  // D, disclosing, A and REVIEWED repeat the local fixtures of the disclosed Failed and Untested lines test above.
  const REVIEWED = REVIEW_OF(DEFERRED_SECTION);
  const D = ['Failed: lint flake, passed on rerun', 'Untested: Windows smoke, follow-up #9'];
  const disclosing = (body, failed, untested) => edit(edit(body, 'Failed: none', failed), 'Untested: none', untested);
  const A = disclosing(DEFERRED, ...D);
  assert.ok(A.endsWith('</details>\n'), 'the write-up ends its Review section with a closing details line and a line feed');
  const expected = fingerprint([...D, REVIEWED].join('\n'));
  assert.equal(reviewFingerprint(A.slice(0, -1), 'the saved write-up'), expected);
  assert.equal(reviewFingerprint(`${A}\n\n`, 'the saved write-up'), expected);
});

// existing behaviour: card #532, tester finding on claim 0. Oracle: the digest of the write-up disclosing Failed and Untested lines unedited; each edit adding a space or tab to the end of one disclosed line must differ from it.
test('ANTI-REGRESSION: a review fingerprint still changes for a space or tab ending a disclosed Failed or Untested line', () => {
  // D, disclosing and A repeat the local fixtures of the disclosed Failed and Untested lines test above.
  const D = ['Failed: lint flake, passed on rerun', 'Untested: Windows smoke, follow-up #9'];
  const disclosing = (body, failed, untested) => edit(edit(body, 'Failed: none', failed), 'Untested: none', untested);
  const A = disclosing(DEFERRED, ...D);
  const saved = reviewFingerprint(A, 'the saved write-up');
  for (const pair of [[`${D[0]} `, D[1]], [`${D[0]}\t`, D[1]], [D[0], `${D[1]} `], [D[0], `${D[1]}\t`]]) {
    const edited = disclosing(DEFERRED, ...pair);
    assert.notEqual(edited, A, 'the edit changed the write-up');
    assert.notEqual(reviewFingerprint(edited, 'the saved write-up'), saved, JSON.stringify(pair));
  }
});

// new behaviour: card #522, claim C1. In Herdr mode the owner's acceptance of the testing gaps a review deferring nothing
// discloses, the status `fabraik/owner-deferral` reading `Owner accepted disclosed testing gaps at review <fingerprint>`,
// clears its disclosed Failed and Untested lines only where it is at HEAD, names pull request 12 and the fingerprint of
// that exact write-up, and the review is a plain settled one: a fallback declaration or a collapsed Review line takes no
// such approval, an approval of a count is not one, an approval naming no pull request is malformed, and none is carried
// from an earlier head. Outside Herdr mode no status is read. Oracle: the card's acceptance criteria, the owner's answer
// leaving fallback reviews out, and each fingerprint written out here over the literal disclosed lines and Review suffix.
test("ANTI-REGRESSION: an owner's approval of a zero-deferred review clears its disclosed Failed and Untested lines only where it covers that pull request, head and review", (t) => {
  const { head, held, calls } = deferralFixture(t);
  const D = ['Failed: lint flake, passed on rerun', 'Untested: Windows smoke, follow-up #9'];
  const disclosing = (body) => edit(edit(body, 'Failed: none', D[0]), 'Untested: none', D[1]);
  const section = `\n${REVIEW}\n`;
  const withSection = (other) => edit(CLEAR, REVIEW_OF(section), REVIEW_OF(other));
  // The owner's acceptance over `lines`, and its status replies at HEAD naming the pull request `url`.
  const accepted = (lines) => `Owner accepted disclosed testing gaps at review ${fingerprint(lines.join('\n'))}`;
  const acceptedAt = (lines, url = CARRY_URL) => ({ [head]: statusReply(head, [approvalAt(url, accepted(lines))]) });
  const fallbackSection = ['', REVIEW, '', 'Primary review fallback: completed=codex unavailable=claude-code cause=quota evidence=Claude Code reported its usage limit on dispatch.', ''].join('\n');
  // The Review line inside a collapsed block, as a collapsed review would carry it.
  const collapsedSection = ['', '<details>', '<summary>Review</summary>', '', REVIEW, '', '<details>', '<summary>Review findings</summary>', '', '</details>', '</details>', ''].join('\n');
  const body = disclosing(CLEAR);
  const original = [...D, REVIEW_OF(section)];
  assert.ok(body.endsWith(REVIEW_OF(section)), 'the disclosing write-up ends with its Review section');

  // Each row: its label, the saved write-up, the status replies and the held reasons, or 'malformed' for a reply the reader refuses.
  const rows = /** @type {[string, string, Record<string, string>, string[] | string][]} */ ([
    ['an approval at HEAD naming pull request 12 and covering the write-up', body, acceptedAt(original), []],
    ['no approval', body, {}, ['check']],
    ['an Untested line edited after the approval', edit(body, D[1], 'Untested: Windows smoke, follow-up #10'), acceptedAt(original), ['check']],
    ['a still-valid Review line edited after the approval', edit(body, REVIEW, REVIEW.replace('rounds=1', 'rounds=2')), acceptedAt(original), ['check']],
    ['a fallback-declared review under an approval of its own fingerprint', disclosing(withSection(fallbackSection)),
      acceptedAt([...D, REVIEW_OF(fallbackSection)]), ['check']],
    ['a collapsed Review line under an approval of its own fingerprint', disclosing(withSection(collapsedSection)),
      acceptedAt([...D, REVIEW_OF(collapsedSection)]), ['check']],
    ['an approval of one deferred finding', body, { [head]: statusReply(head, [approvalAt(CARRY_URL, approvalOf(1, original.join('\n')))]) }, ['check']],
    ['an approval naming pull request 13', body, acceptedAt(original, 'https://github.com/example/project/pull/13'), ['check']],
    ['an approval naming no pull request', body, { [head]: statusReply(head, [deferralStatus(accepted(original))]) }, 'malformed'],
  ]);
  const outcome = (saved, replies, options = {}) => {
    try {
      return held(saved, replies, options);
    } catch (error) {
      return /malformed/.test(/** @type {Error} */ (error).message) ? 'malformed' : /** @type {Error} */ (error).message;
    }
  };
  const actual = /** @type {Record<string, unknown>} */ (Object.fromEntries(rows.map(([label, saved, replies]) => [label, outcome(saved, replies)])));
  const expected = /** @type {Record<string, unknown>} */ (Object.fromEntries(rows.map(([label, , , reasons]) => [label, reasons])));
  actual['outside Herdr mode'] = { held: outcome(body, acceptedAt(original), { herdr: false }), calls: [...calls] };
  expected['outside Herdr mode'] = { held: ['check'], calls: [] };

  // The same write-up rebased from A to R1, the identical change, its approval at A naming pull request 12.
  const world = carryWorld(t);
  const rebased = edit(edit(body, 'Passed: focused tests and lint.', 'Passed: focused tests and lint, rerun after the rebase.'), D[1],
    `${D[1]}\nReviewed commit: ${world.sha.R1}\nReview carried from: ${world.sha.A}`);
  actual['an approval at an earlier head of the identical change'] = carryJudge(world, {
    head: 'R1', main: 'M1', statuses: { A: [approvalAt(CARRY_URL, accepted(original))] },
    graphql: carryReply([carryNode({ head: world.sha.R1, events: [forced(world.sha.A)] })]),
    verdict: { saved: rebased, options: {} }, requests: [],
  });
  expected['an approval at an earlier head of the identical change'] = ['check'];
  assert.deepEqual(actual, expected);
});

const GAPS_UNTESTED = 'Untested: Windows smoke, follow-up #9';

// new behaviour: #490 permits only Untested disclosures, on this pull and head. A hidden skip changes
// eligibility without changing the digest, so a published-only failure cannot pass on a fingerprint check.
test('490 ANTI-REGRESSION: Chief exact review only', (t) => {
  const { head, held } = deferralFixture(t);
  const body = edit(CLEAR, 'Untested: none', GAPS_UNTESTED);
  const section = REVIEW_OF(`\n${REVIEW}\n`);
  const digest = fingerprint(`${GAPS_UNTESTED}\n${section}`);
  const description = (hash) => `Chief accepted disclosed testing gaps at review ${hash}`;
  const approved = approvalAt(CARRY_URL, description(digest));
  const atHead = (status) => ({ [head]: statusReply(head, [status]) });
  const judged = (saved, published, status = approved) => held(saved, atHead(status), {}, undefined, published);
  assert.deepEqual(judged(body, body), [], 'exact Chief approval lifts the testing-gap hold');
  assert.deepEqual(held(body, atHead(approved)), [], 'ordinary assessment looks up the same pull');
  assert.deepEqual(judged(body, body, { ...approved, target_url: CARRY_URL.replace('/12', '/13') }), ['check']);
  assert.deepEqual(judged(body, body, approvalAt(CARRY_URL, description('f'.repeat(64)))), ['check']);
  assert.throws(() => judged(body, body, approvalAt(CARRY_URL, description(digest).replace('Chief', 'Job'))), /malformed/);
  const failed = 'Failed: lint failed on the first run';
  const both = edit(body, 'Failed: none', failed);
  const bothDigest = fingerprint(`${failed}\n${GAPS_UNTESTED}\n${section}`);
  const covering = approvalAt(CARRY_URL, description(bothDigest));
  assert.deepEqual(judged(both, both, covering), ['check']);
  assert.deepEqual(judged(both, both, { ...covering, description: covering.description.replace('Chief', 'Owner') }), []);
  const skipped = edit(body, GAPS_UNTESTED, `${GAPS_UNTESTED}\n<!-- Greptile review: skipped by owner -->`);
  assert.deepEqual(judged(skipped, body), ['check']);
  assert.deepEqual(judged(body, skipped), ['check']);

  const world = carryWorld(t);
  const carry = (verdict, statuses) => carryJudge(world, { head: 'R1', main: 'M1', statuses, requests: [], verdict,
    graphql: carryReply([carryNode({ head: world.sha.R1, events: [forced(world.sha.A)] })]) });
  const rebased = edit(body, GAPS_UNTESTED, `${GAPS_UNTESTED}\nReviewed commit: ${world.sha.R1}\nReview carried from: ${world.sha.A}`);
  assert.deepEqual(carry({ saved: rebased, options: {} }, { A: [approved] }), ['check'], 'no carry over an identical rebase');
  const malformed = approvalAt(CARRY_URL, description('bad'));
  assert.deepEqual(carry(carryVerdicts(world, 'R1', 'A').ordinary, { A: [approvalAt()], R1: [malformed] }), [], 'a valid owner deferral still carries');
  const report = (status, text = body, hash = digest) => unverifiedApproval(
    { number: 12, url: CARRY_URL, headRefOid: head, mergedAt: '2026-06-02T10:00:00Z', body: text },
    { count: 0n, fingerprint: hash }, { repository: DEFERRAL_REPOSITORY, exec: (args) => {
      assert.deepEqual(args, ['api', `repos/example/project/commits/${head}/statuses?per_page=100`]);
      return JSON.stringify([{ ...status, created_at: '2026-06-02T09:00:00Z' }]);
    } });
  assert.match(report(approved)?.cause ?? '', /records an approval/);
  assert.equal(report(covering, both, bothDigest), undefined);
  assert.match(report(malformed)?.cause ?? '', /malformed|unreadable|cannot be read/);
});

// The testing-gaps write-up of the two tests below: CLEAR disclosing a Failed line and GAPS_UNTESTED, its review line
// `review` followed by `later`; and the code-tier one with `line` on an Evidence line of its own after its Untested line.
const gapsWriteUp = (review, later) => edit(edit(edit(CLEAR, 'Failed: none', 'Failed: lint flake, passed on rerun'), 'Untested: none', GAPS_UNTESTED),
  REVIEW, `${review}${later}`);
const inGapsEvidence = (line) => edit(gapsWriteUp(REVIEW, ''), GAPS_UNTESTED, `${GAPS_UNTESTED}\n${line}`);

// new behaviour: card #522, the label-line rule. At any tier a write-up any raw line of which carries the Greptile owner
// skip or a primary-review fallback, in a collapsed block, an HTML comment, fenced code, mid-line or split by a closed
// comment, takes no approval of testing gaps; the same write-up without either does. Oracle: the owner's answer.
test('ANTI-REGRESSION: testing gaps are never approvable where any raw line of the write-up carries a primary-review fallback or the Greptile owner skip, at any tier', () => {
  const source = 'the write-up';
  const SKIP = 'Greptile review: skipped by owner';
  const DECLARATION = 'Primary review fallback: completed=codex unavailable=claude-code cause=quota evidence=Claude Code reported its usage limit on dispatch.';
  const collapsed = (line) => `\n\n<details>\n<summary>Notes</summary>\n\n${line}\n\n</details>`;
  const skip = collapsed(SKIP);
  const fallback = collapsed(DECLARATION);
  const rows = /** @type {[string, string, boolean][]} */ ([]);
  for (const tier of ['code', 'sign-off']) {
    const review = REVIEW.replace('tier=code', `tier=${tier}`);
    rows.push([`${tier}: neither line`, gapsWriteUp(review, ''), true],
      [`${tier}: the owner skip in a collapsed block`, gapsWriteUp(review, skip), false],
      [`${tier}: a fallback line in a collapsed block`, gapsWriteUp(review, fallback), false]);
  }
  rows.push(['code: the fallback line first after the review line, outside any block', gapsWriteUp(REVIEW, `\n\n${DECLARATION}`), false],
    ['code: the owner skip on an Evidence line', inGapsEvidence(SKIP), false],
    ['code: the fallback line on an Evidence line', inGapsEvidence(DECLARATION), false],
    ['code: the fallback line inside a closed comment', inGapsEvidence(`<!-- ${DECLARATION} -->`), false],
    ['code: the owner skip inside a fenced block', inGapsEvidence(`\`\`\`\n${SKIP}\n\`\`\``), false],
    ['code: the owner skip within a prose line', inGapsEvidence(`Note: ${SKIP} was not used`), false],
    ['code: the fallback named within a prose line', inGapsEvidence('Note: no Primary review fallback: was declared'), false],
    ['code: the fallback label split by a closed comment after the review line', gapsWriteUp(REVIEW, `\n\n${DECLARATION.replace('Primary review fallback:', 'Primary review<!-- x --> fallback:')}`), false],
    ['code: the fallback label split by a closed comment on an Evidence line', inGapsEvidence(DECLARATION.replace('Primary review fallback:', 'Primary review<!-- x --> fallback:')), false],
    ['code: the owner skip split by a closed comment in a collapsed block', gapsWriteUp(REVIEW, collapsed(SKIP.replace('skipped by', 'skipped<!-- x --> by'))), false]);
  const actual = Object.fromEntries(rows.map(([label, body]) => [label, testingGapsEligible(body, source)]));
  assert.deepEqual(actual, Object.fromEntries(rows.map(([label, , eligible]) => [label, eligible])));
});

// new behaviour: card #522, the label-line rule. The raw lines beginning a Review, Failed or Untested label, split at every
// line break and read after any leading default-ignorable character, must equal the guard's reading line for line: a
// label line in fenced code, in a closed comment, behind a zero-width space, after a Unicode line separator or a lone
// carriage return, a review label without its space, or a second review line takes no approval of testing gaps, while
// CRLF line breaks, an indented Decision card mirror and other HTML change nothing. Each row records the returned value or
// the thrown message, so one throw cannot hide the later rows. Oracle: the owner's answer.
test("ANTI-REGRESSION: testing gaps are never approvable where a raw Review, Failed or Untested line differs from the guard's reading of the write-up", () => {
  const source = 'the write-up';
  const write = gapsWriteUp(REVIEW, '');
  const rows = /** @type {[string, string, boolean][]} */ ([
    ['the disclosing write-up', write, true],
    ['the same with CRLF line breaks', write.replaceAll('\n', '\r\n'), true],
    ['a Decision card list item mirroring both disclosed lines indented three spaces',
      inGapsEvidence(`\n1. Decision card: the owner accepts these testing gaps.\n   Failed: lint flake, passed on rerun\n   ${GAPS_UNTESTED}`), true],
    ['a <br> line in Evidence', inGapsEvidence('One line<br>and the next.'), true],
    ['Untested: example in a fenced block', inGapsEvidence('\n```\nUntested: example\n```'), false],
    ['Failed: a commented note inside a closed HTML comment spanning three lines', inGapsEvidence('<!--\nFailed: a commented note\n-->'), false],
    ['a zero-width space before Failed: a second note', inGapsEvidence('\u200BFailed: a second note'), false],
    ['Review:tier=code in Evidence', inGapsEvidence('Review:tier=code'), false],
    ['Note: a then U+2028 then Failed: a second note on one line', inGapsEvidence('Note: a\u2028Failed: a second note'), false],
    ['Note: a, a lone carriage return, then a comment and Failed: a second note', inGapsEvidence('Note: a\r<!-- c -->Failed: a second note'), false],
    ['a second copy of the review line in Evidence', inGapsEvidence(REVIEW), false],
  ]);
  const observe = (body) => {
    try {
      return { value: testingGapsEligible(body, source) };
    } catch (error) {
      return { threw: /** @type {Error} */ (error).message };
    }
  };
  const actual = Object.fromEntries(rows.map(([label, body]) => [label, observe(body)]));
  assert.deepEqual(actual, Object.fromEntries(rows.map(([label, , expected]) => [label, { value: expected }])));
});

test('ANTI-REGRESSION: evidenced Codex fallback clears only the routine review hold', (t) => {
  const { head, cwd, folder, git } = reviewFolder(t);
  const held = (saved, published, marked = false) => {
    writeFileSync(join(folder, 'body.md'), saved);
    return heldReasons(7, cwd, {
      git,
      exec: (args) => {
        assert.equal(args.join(' '), 'pr view 12 --json body');
        return JSON.stringify({ body: published });
      },
    }, published === undefined ? undefined : { number: 12, headRefOid: head }, { level: 'when-needed', marked });
  };

  const evidence = 'Claude Code reported its usage limit on dispatch.';
  const declaration = `Primary review fallback: completed=codex unavailable=claude-code cause=quota evidence=${evidence}`;
  const fallback = edit(CLEAR, REVIEW, `${REVIEW}\n\n${declaration}`);
  assert.deepEqual(held(fallback, undefined), [], 'eligible saved-only fallback');

  const explanation = 'A fresh independent Codex reviewer completed the review after Claude Code reported its usage limit.';
  const findings = `<details>\n\n<summary>Review findings</summary>\n\n${explanation}\n\n</details>`;
  const decision = [
    '<details>',
    '',
    '<summary>Decision card</summary>',
    '',
    '**What changes for you:** Finished changes can proceed on a completed review.',
    '**Screenshot:** no visual change',
    `**What a yes accepts:** ${explanation}`,
    '**Risk:**',
    UNDO_EASY,
    'Reach: narrow, one file.',
    '**Checks:**',
    'Passed: focused tests and lint.',
    'Failed: none',
    'Untested: none',
    '',
    '</details>',
  ].join('\n');
  const receipts = `<details>\n\n<summary>Test receipts</summary>\n\nCarried from: none\n\n</details>`;
  const withReceipts = edit(fallback, '## Review', `${receipts}\n\n## Review`);
  const writeUp = `${withReceipts}\n${findings}\n\n${decision}\n`;
  assert.deepEqual(held(writeUp, writeUp), [], 'matching fallback with review findings and decision card');
  assert.deepEqual(held(CLEAR, CLEAR), [], 'two ordinary clear bodies');
  assert.deepEqual(held(fallback, CLEAR), ['check'], 'fallback only in the saved body');
  assert.deepEqual(held(CLEAR, fallback), ['check'], 'fallback only in the published body');
  const different = edit(fallback, evidence, 'Claude Code reported its usage limit when the reviewer started.');
  assert.deepEqual(held(fallback, different), ['check'], 'two valid declarations with different evidence');

  const zeroAddOn = edit(fallback, REVIEW, `${REVIEW} greptile_rounds=0 greptile_raised=0 greptile_true=0`);
  assert.deepEqual(held(zeroAddOn, undefined), [], 'fallback with zero add-on counts');
  const settledAddOn = edit(fallback, REVIEW, `${ONE_FIXED} greptile_rounds=1 greptile_raised=1 greptile_true=1`);
  assert.deepEqual(held(settledAddOn, undefined), ['check'], 'fallback with nonzero settled add-on counts');

  const literalOpener = edit(writeUp, '## Review', 'The example uses `<details>` in prose.\n\n## Review');
  assert.deepEqual(held(literalOpener, literalOpener), [], 'a code span with a literal details opener');
  const multilineSpan = edit(writeUp, '\n\n</details>\n\n## Review', '</details>\n\nThe example uses ``<details>\nand contains a single ` in the span.``\n\n## Review');
  assert.deepEqual(held(multilineSpan, multilineSpan), [], 'a multiline code span after a real inline closing tag');
  const escapedOpener = edit(writeUp, '## Review', 'The example uses \\<details> in prose.\n\n## Review');
  assert.deepEqual(held(escapedOpener, escapedOpener), [], 'an escaped details opener');

  const malformed = [
    ['the collapsed summary and declaration', edit(CLEAR, REVIEW, edit(findings, explanation, `${REVIEW}\n\n${declaration}\n\n<details>\n\n</details>`))],
    ['variation-selector-only evidence', edit(fallback, evidence, '\uFE0F')],
    ['a comment inside the declaration', edit(fallback, 'completed=codex', 'completed=co<!-- note -->dex')],
    ['formatting-only evidence', edit(fallback, evidence, '<br>')],
    ['the summary and declaration below closed findings', edit(CLEAR, REVIEW, `${findings}\n\n${REVIEW}\n\n${declaration}`)],
    ['unclosed test receipts', edit(writeUp, '\n\n</details>\n\n## Review', '\n\n## Review')],
    ['unclosed test receipts with a literal closer', edit(writeUp, '\n\n</details>\n\n## Review', '\n\nThe example uses `</details>` in prose.\n\n## Review'), writeUp],
    ['unclosed compact test receipts', edit(writeUp, receipts, '<details><summary>Test receipts</summary>\n\nCarried from: none'), writeUp],
    ['a details opener after a heading', edit(writeUp, '## Review', 'The example uses `\n### Receipts\nTest receipts <details>`\n\n## Review'), writeUp],
    ['a details opener after a thematic break', edit(writeUp, '## Review', 'The example uses `\n***\nTest receipts <details>`\n\n## Review'), writeUp],
    ['absent summary', edit(fallback, `${REVIEW}\n`, '')],
    ['a deferred finding', edit(fallback, 'raised=0 fixed=0 dismissed=0 deferred=0', 'raised=1 fixed=0 dismissed=0 deferred=1')],
    ['blank evidence', edit(fallback, evidence, '   ')],
    ['control-only evidence', edit(fallback, evidence, '\u0007')],
    ['unrecognized cause', edit(fallback, 'cause=quota', 'cause=skipped')],
    ['duplicate marker', edit(fallback, declaration, `${declaration}\n${declaration}`)],
    ['marker before the summary', edit(CLEAR, REVIEW, `${declaration}\n\n${REVIEW}`)],
    ['marker inside the findings', `${CLEAR}\n${edit(findings, explanation, declaration)}\n`],
    ['an extra declaration', edit(fallback, declaration, `${declaration}\nThe primary review ran on the writing family.`)],
    ['a supplemental exception', edit(fallback, declaration, 'Supplemental review not completed: Claude Code reviewer-supplemental; usage limit; the supplemental cross-family review was not met.')],
    ['a same-family exception', edit(fallback, declaration, 'The code pass ran on the writing family.')],
  ];
  for (const [name, body, saved = CLEAR] of malformed) {
    assert.deepEqual(held(body, undefined), ['check'], `saved body with ${name}`);
    assert.deepEqual(held(saved, body), ['check'], `published body with ${name}`);
  }

  assert.deepEqual(held(edit(fallback, 'Failed: none', 'Failed: lint, cause unknown'), undefined), ['check'], 'a failed check');
  assert.deepEqual(held(edit(fallback, 'Untested: none', 'Untested: the installed suite'), undefined), ['check'], 'an untested check');
  assert.deepEqual(held(edit(fallback, UNDO_EASY, UNDO_HARD), undefined), ['hard-to-undo'], 'a change that is hard to undo');
  assert.deepEqual(held(edit(fallback, 'tier=code', 'tier=document'), undefined), ['check'], 'a document tier');
  assert.deepEqual(held(edit(fallback, 'tier=code', 'tier=sign-off'), undefined), ['check', 'sign-off'], 'a sign-off tier');
  assert.deepEqual(held(fallback, undefined, true), ['show-me-first'], 'a card marked show-me-first');
});

const ANTIGRAVITY_EVIDENCE = 'Claude Code reported its usage limit on dispatch.';
const ANTIGRAVITY_FALLBACK = `Primary review fallback: completed=antigravity model=claude-opus-5-5-high unavailable=claude-code cause=quota evidence=${ANTIGRAVITY_EVIDENCE}`;
const SIGN_OFF_REVIEW = REVIEW.replace('tier=code', 'tier=sign-off');
const SIGN_OFF_WITH_EXTERNAL_ROUND = `${SIGN_OFF_REVIEW.replace('rounds=1', 'rounds=2')} greptile_rounds=1 greptile_raised=0 greptile_true=0`;

const antigravitySettings = (greptile) => readFetchedSettings({ git: fetchedMainGit(JSON.stringify({
  version: 1, runtimes: ['claude', 'codex'], crossFamilyReview: true, greptile,
  claudeReviewFallback: { runtime: 'antigravity', model: 'claude-opus-5-5-high' },
})) });

function antigravityReviewFolder(t) {
  const { head, cwd, folder, git } = reviewFolder(t);
  const held = (saved, published, options) => {
    writeFileSync(join(folder, 'body.md'), saved);
    return heldReasons(7, cwd, {
      git,
      exec: (args) => {
        assert.equal(args.join(' '), 'pr view 12 --json body');
        return JSON.stringify({ body: published });
      },
    }, published === undefined ? undefined : { number: 12, headRefOid: head }, { level: 'when-needed', marked: false, ...options });
  };
  const current = (review) => edit(edit(CLEAR, 'Untested: none', `Untested: none\nReviewed commit: ${head}`), REVIEW, `${review}\n\n${ANTIGRAVITY_FALLBACK}`);
  return { current, held };
}

// new behaviour: the Antigravity Claude declaration counts only where fetched main's claudeReviewFallback names its model.
test('ANTI-REGRESSION: an Antigravity Claude fallback clears only the routine review hold and only for the model fetched main names', (t) => {
  const { current, held } = antigravityReviewFolder(t);
  const configured = (model) => ({ claudeReviewFallback: { runtime: 'antigravity', model } });
  const opus = antigravitySettings(false);
  const declaration = ANTIGRAVITY_FALLBACK;
  const evidence = ANTIGRAVITY_EVIDENCE;
  const codexDeclaration = `Primary review fallback: completed=codex unavailable=claude-code cause=quota evidence=${evidence}`;
  const fallback = edit(CLEAR, REVIEW, `${REVIEW}\n\n${declaration}`);
  const interruptedModel = edit(fallback, 'claude-opus-5-5-high', 'claude-opus-<!-- model note -->5-5-high');
  const greptileOff = current(SIGN_OFF_REVIEW);
  const completedExternal = current(SIGN_OFF_WITH_EXTERNAL_ROUND);
  const formattingOnly = '<br>';
  const formattingOnlyFallback = edit(fallback, evidence, formattingOnly);
  const formattingOnlyExternal = edit(completedExternal, evidence, formattingOnly);
  const formattingOnlyGreptileOff = edit(greptileOff, evidence, formattingOnly);

  /** @type {[string, string, string | undefined, object, string[]][]} */
  const rows = [
    ['code tier, saved only', fallback, undefined, opus, []],
    ['matching saved and published', fallback, fallback, opus, []],
    ['an inline comment interrupts the saved model ID', interruptedModel, fallback, opus, ['check']],
    ['an inline comment interrupts the published model ID', fallback, interruptedModel, opus, ['check']],
    ['identical declarations with an interrupted model ID', interruptedModel, interruptedModel, opus, ['check']],
    ['sign-off pair with Greptile off and the current reviewed commit', greptileOff, greptileOff, opus, ['sign-off']],
    ['sign-off with Greptile on after one primary and one external round', completedExternal, completedExternal, antigravitySettings(true), ['sign-off']],
    ['code tier with formatting-only evidence', formattingOnlyFallback, formattingOnlyFallback, opus, ['check']],
    ['completed-external sign-off with formatting-only evidence', formattingOnlyExternal, formattingOnlyExternal, antigravitySettings(true), ['check', 'sign-off']],
    ['Greptile-off sign-off with formatting-only evidence', formattingOnlyGreptileOff, formattingOnlyGreptileOff, opus, ['check', 'sign-off']],
    ['the setting null', fallback, undefined, { claudeReviewFallback: null }, ['check']],
    ['the setting not supplied', fallback, undefined, {}, ['check']],
    ['the setting naming another admitted model', fallback, undefined, configured('claude-sonnet-5-5-high'), ['check']],
    ['a model off the list, named by the setting too', edit(fallback, 'claude-opus-5-5-high', 'gemini-4-neon-high'), undefined, configured('gemini-4-neon-high'), ['check']],
    ['an unknown Claude model, named by the setting too', edit(fallback, 'claude-opus-5-5-high', 'claude-opus-9-high'), undefined, configured('claude-opus-9-high'), ['check']],
    ['no model field', edit(fallback, ' model=claude-opus-5-5-high', ''), undefined, opus, ['check']],
    ['Codex named unavailable', edit(fallback, 'unavailable=claude-code', 'unavailable=codex'), undefined, opus, ['check']],
    ['the Codex and Antigravity lines together', edit(fallback, declaration, `${codexDeclaration}\n${declaration}`), undefined, opus, ['check']],
    ['a mismatched published declaration', fallback, edit(fallback, evidence, 'Claude Code reported its usage limit when the reviewer started.'), opus, ['check']],
    ['a failed check', edit(fallback, 'Failed: none', 'Failed: lint, cause unknown'), undefined, opus, ['check']],
    ['the completed-external form with an owner skip', edit(completedExternal, declaration, `${declaration}\nGreptile review: skipped by owner`), undefined, antigravitySettings(true), ['check', 'sign-off']],
    ['the Codex line in the completed-external form', edit(completedExternal, declaration, codexDeclaration), undefined, antigravitySettings(true), ['check', 'sign-off']],
  ];
  assert.deepEqual(rows.map(([label, saved, published, options]) => ({ label, held: held(saved, published, options) })),
    rows.map(([label, , , , expected]) => ({ label, held: expected })));
});

// new behaviour: completed external review cannot account for the Antigravity primary round.
test('ANTI-REGRESSION: Antigravity sign-off with a completed external review requires a primary round', (t) => {
  const { current, held } = antigravityReviewFolder(t);
  const settings = antigravitySettings(true);
  const externalOnly = SIGN_OFF_WITH_EXTERNAL_ROUND.replace('rounds=2', 'rounds=1');
  assert.deepEqual(held(current(SIGN_OFF_WITH_EXTERNAL_ROUND), undefined, settings), ['sign-off'], 'one primary and one external round');
  assert.deepEqual(held(current(externalOnly), undefined, settings), ['check', 'sign-off'], 'the external round cannot be the primary round');
  // Below the declaration slot, so only the section-wide marker scan can refuse it.
  const withOwnerSkip = `${current(SIGN_OFF_WITH_EXTERNAL_ROUND)}\n<details>\n\n<summary>Review findings</summary>\n\nGreptile review: skipped by owner\n\n</details>\n`;
  assert.deepEqual(held(withOwnerSkip, withOwnerSkip, settings), ['check', 'sign-off'], 'a Greptile review line in the Review section beside the completed external form');
});

// new behaviour: a matching declaration cannot replace the completed external sign-off form in the published body.
test('ANTI-REGRESSION: Antigravity sign-off with a completed external review requires matching saved and published forms', (t) => {
  const { current, held } = antigravityReviewFolder(t);
  const settings = antigravitySettings(true);
  const saved = current(SIGN_OFF_WITH_EXTERNAL_ROUND);
  const published = current(`${REVIEW} greptile_rounds=0 greptile_raised=0 greptile_true=0`);
  assert.deepEqual(held(published, published, settings), [], 'matching code reviews with zero external rounds');
  assert.deepEqual(held(saved, published, settings), ['check', 'sign-off'], 'published code review with the same Antigravity declaration');
});

const CLAUDE_CODE_FALLBACK_EVIDENCE = 'Codex reported its usage limit on dispatch.';
const CLAUDE_CODE_FALLBACK = `Primary review fallback: completed=claude-code unavailable=codex cause=quota evidence=${CLAUDE_CODE_FALLBACK_EVIDENCE}`;

// new behaviour: a Claude Code primary may stand in for an unavailable Codex primary.
test('ANTI-REGRESSION: an evidenced Claude Code fallback for a Codex outage clears only the routine review hold', (t) => {
  const { current, held } = antigravityReviewFolder(t);
  const declaration = CLAUDE_CODE_FALLBACK;
  const evidence = CLAUDE_CODE_FALLBACK_EVIDENCE;
  const codexDeclaration = `Primary review fallback: completed=codex unavailable=claude-code cause=quota evidence=${evidence}`;
  // The native line reads no claudeReviewFallback, so settings only choose the Greptile mode.
  const greptileOffSettings = antigravitySettings(false);
  const greptileOnSettings = antigravitySettings(true);
  const fallback = edit(CLEAR, REVIEW, `${REVIEW}\n\n${declaration}`);
  const greptileOff = edit(current(SIGN_OFF_REVIEW), ANTIGRAVITY_FALLBACK, declaration);
  const ownerSkip = edit(current(`${SIGN_OFF_REVIEW} greptile_rounds=0 greptile_raised=0 greptile_true=0`), ANTIGRAVITY_FALLBACK, `${declaration}\nGreptile review: skipped by owner`);
  const completedExternal = edit(current(SIGN_OFF_WITH_EXTERNAL_ROUND), ANTIGRAVITY_FALLBACK, declaration);
  const commentSplit = (body) => edit(body, 'completed=claude-code', 'completed=claude-<!-- note -->code');
  const explanation = 'A fresh independent Claude Code reviewer completed the review after Codex reported its usage limit.';
  const findings = `<details>\n\n<summary>Review findings</summary>\n\n${explanation}\n\n</details>`;

  const routes = readFileSync(new URL('../../.agents/skills/resume/references/review-routes.md', import.meta.url), 'utf8');
  const documented = routes.split('\n').filter((line) => line.startsWith('Primary review fallback: completed=claude-code '));
  assert.equal(documented.length, 1, 'review-routes.md holds exactly one Claude Code declaration line');

  /** @type {[string, string, string | undefined, object, string[]][]} */
  const rows = [
    ['A1 code tier, saved only', fallback, undefined, {}, []],
    ['A2 code tier, matching saved and published', fallback, fallback, {}, []],
    ['A3 cause login', edit(fallback, 'cause=quota', 'cause=login'), undefined, {}, []],
    ['A4 cause service', edit(fallback, 'cause=quota', 'cause=service'), undefined, {}, []],
    ['A5 sign-off with Greptile off', greptileOff, greptileOff, greptileOffSettings, ['sign-off']],
    ['A5b sign-off with an owner skip', ownerSkip, ownerSkip, greptileOnSettings, ['sign-off']],
    ['A6 the line review-routes.md documents', edit(fallback, declaration, documented[0]), undefined, {}, []],
    ['R1 codex unavailable and completing', edit(fallback, 'completed=claude-code', 'completed=codex'), undefined, {}, ['check']],
    ['R2 claude-code unavailable and completing', edit(fallback, 'unavailable=codex', 'unavailable=claude-code'), undefined, {}, ['check']],
    ['R3 another completing family', edit(fallback, 'completed=claude-code', 'completed=gemini'), undefined, {}, ['check']],
    ['R4 the Antigravity line naming codex unavailable', edit(fallback, declaration, ANTIGRAVITY_FALLBACK.replace('unavailable=claude-code', 'unavailable=codex')), undefined, greptileOffSettings, ['check']],
    ['R5 an unknown cause', edit(fallback, 'cause=quota', 'cause=skipped'), undefined, {}, ['check']],
    ['R6 empty evidence', edit(fallback, `evidence=${evidence}`, 'evidence='), undefined, {}, ['check']],
    ['R7 variation-selector-only evidence', edit(fallback, evidence, '\uFE0F'), undefined, {}, ['check']],
    ['R8 formatting-only evidence', edit(fallback, evidence, '<br>'), undefined, {}, ['check']],
    ['R8b evidence opening with a default-ignorable letter', edit(fallback, evidence, '\u3164Codex reported its usage limit on dispatch.'), undefined, {}, ['check']],
    ['R9 owner-skip sign-off with formatting-only evidence', edit(ownerSkip, evidence, '<br>'), edit(ownerSkip, evidence, '<br>'), greptileOnSettings, ['check', 'sign-off']],
    ['R10 a zero-width character in the evidence', edit(fallback, evidence, 'Codex\u200B reported'), undefined, {}, ['check']],
    ['R10 a control character in the evidence', edit(fallback, evidence, 'Codex\u0007 reported'), undefined, {}, ['check']],
    ['R10 a Unicode line separator in the evidence', edit(fallback, evidence, 'Codex\u2028 reported'), undefined, {}, ['check']],
    ['R11 a comment inside the saved declaration', commentSplit(fallback), undefined, {}, ['check']],
    ['R12 a comment inside the published sign-off declaration', greptileOff, commentSplit(greptileOff), greptileOffSettings, ['check', 'sign-off']],
    ['R13 a second copy inside the findings', `${fallback}\n${edit(findings, explanation, declaration)}\n`, undefined, {}, ['check']],
    ['R14 published evidence differs from saved', fallback, edit(fallback, evidence, 'Codex reported its usage limit when the reviewer started.'), {}, ['check']],
    ['R15 the completed-external form', completedExternal, completedExternal, greptileOnSettings, ['check', 'sign-off']],
    ['R16 the Codex line beside the new line', edit(fallback, declaration, `${declaration}\n${codexDeclaration}`), undefined, {}, ['check']],
    ['R17 document tier', edit(fallback, 'tier=code', 'tier=document'), undefined, {}, ['check']],
  ];
  assert.deepEqual(rows.map(([label, saved, published, options]) => ({ label, held: held(saved, published, options) })),
    rows.map(([label, , , , expected]) => ({ label, held: expected })));
});

// new behaviour: the owner-approved cause clears the reviewer part of check on the three fallback lines and nothing else.
test('ANTI-REGRESSION: an owner-approved reviewer fallback clears only the routine review hold', (t) => {
  const { current, held } = antigravityReviewFolder(t);
  const codexEvidence = 'Codex refused its own hook files before launch; the owner approved this stand-in.';
  const claudeEvidence = 'Claude Code refused its own hook files before launch; the owner approved this stand-in.';
  const approved = (line, evidence, was) => edit(edit(line, 'cause=quota', 'cause=owner-approved'), was, evidence);
  const claudeCode = approved(CLAUDE_CODE_FALLBACK, codexEvidence, CLAUDE_CODE_FALLBACK_EVIDENCE);
  const codex = approved(`Primary review fallback: completed=codex unavailable=claude-code cause=quota evidence=${ANTIGRAVITY_EVIDENCE}`, claudeEvidence, ANTIGRAVITY_EVIDENCE);
  const antigravity = approved(ANTIGRAVITY_FALLBACK, claudeEvidence, ANTIGRAVITY_EVIDENCE);
  const opus = antigravitySettings(false);
  const withLine = (line) => edit(CLEAR, REVIEW, `${REVIEW}\n\n${line}`);
  const fallback = withLine(claudeCode);
  const greptileOff = edit(current(SIGN_OFF_REVIEW), ANTIGRAVITY_FALLBACK, claudeCode);
  const deferred = edit(greptileOff, 'raised=0 fixed=0 dismissed=0 deferred=0', 'raised=1 fixed=0 dismissed=0 deferred=1');

  /** @type {[string, string, string | undefined, object, string[]][]} */
  const rows = [
    ['Claude Code for Codex, code tier, saved only', fallback, undefined, {}, []],
    ['Claude Code for Codex, matching saved and published', fallback, fallback, {}, []],
    ['Codex for Claude Code, code tier', withLine(codex), undefined, {}, []],
    ['Antigravity, model named by settings', withLine(antigravity), undefined, opus, []],
    ['Antigravity, claudeReviewFallback null', withLine(antigravity), undefined, { claudeReviewFallback: null }, ['check']],
    ['Claude Code for Codex, sign-off, Greptile off, both copies', greptileOff, greptileOff, opus, ['sign-off']],
    ['the same with a deferred finding', deferred, deferred, opus, ['check', 'sign-off']],
    ['cause owner', edit(fallback, 'cause=owner-approved', 'cause=owner'), undefined, {}, ['check']],
    ['cause owner-approved,quota', edit(fallback, 'cause=owner-approved', 'cause=owner-approved,quota'), undefined, {}, ['check']],
    ['empty evidence', edit(fallback, `evidence=${codexEvidence}`, 'evidence='), undefined, {}, ['check']],
    ['saved owner-approved, published quota', fallback, withLine(CLAUDE_CODE_FALLBACK), {}, ['check']],
    ['declaration only in the saved copy', fallback, CLEAR, {}, ['check']],
    ['document tier', edit(fallback, 'tier=code', 'tier=document'), undefined, {}, ['check']],
    ['a failed check', edit(fallback, 'Failed: none', 'Failed: lint, cause unknown'), undefined, {}, ['check']],
    ['card marked show-me-first', fallback, undefined, { marked: true }, ['show-me-first']],
  ];
  assert.deepEqual(rows.map(([label, saved, published, options]) => ({ label, held: held(saved, published, options) })),
    rows.map(([label, , , , expected]) => ({ label, held: expected })));
});

// new behaviour: card #406: the setting-approved cause clears the reviewer part of check only at the code tier, only with
// the derived autoReviewFallback option on, and only where both copies carry the same line.
test('ANTI-REGRESSION: a setting-approved reviewer fallback clears the routine review hold only when the autoReviewFallback option is on', (t) => {
  const { current, held } = antigravityReviewFolder(t);
  const codexEvidence = 'Codex reported its usage limit on dispatch; fetched main pre-approves this stand-in.';
  const settingApproved = (line) => edit(line, 'cause=quota', 'cause=setting-approved');
  const claudeCode = settingApproved(edit(CLAUDE_CODE_FALLBACK, CLAUDE_CODE_FALLBACK_EVIDENCE, codexEvidence));
  const opus = antigravitySettings(false);
  const on = { autoReviewFallback: true };
  const withLine = (line) => edit(CLEAR, REVIEW, `${REVIEW}\n\n${line}`);
  const fallback = withLine(claudeCode);
  const greptileOff = settingApproved(current(SIGN_OFF_REVIEW));
  const signOffClaudeCode = edit(current(SIGN_OFF_REVIEW), ANTIGRAVITY_FALLBACK, claudeCode);

  /** @type {[string, string, string | undefined, object, string[]][]} */
  const rows = [
    ['native code-tier line, saved only, option on', fallback, undefined, on, []],
    ['matching saved and published, option on', fallback, fallback, on, []],
    ['option off', fallback, undefined, { autoReviewFallback: false }, ['check']],
    ['option absent', fallback, undefined, {}, ['check']],
    ['sign-off, Greptile off, current head, both copies, option on', greptileOff, greptileOff, { ...opus, ...on }, ['check', 'sign-off']],
    ['sign-off with the Claude Code line, Greptile off, current head, both copies, option on', signOffClaudeCode, signOffClaudeCode, { ...opus, ...on }, ['check', 'sign-off']],
    ['saved setting-approved, published owner-approved, option on', fallback, edit(fallback, 'cause=setting-approved', 'cause=owner-approved'), on, ['check']],
    ['declaration only in the saved copy, option on', fallback, CLEAR, on, ['check']],
    ['cause setting-approved,quota, option on', edit(fallback, 'cause=setting-approved', 'cause=setting-approved,quota'), undefined, on, ['check']],
    ['empty evidence, option on', edit(fallback, `evidence=${codexEvidence}`, 'evidence='), undefined, on, ['check']],
    ['card marked show-me-first, option on', fallback, undefined, { ...on, marked: true }, ['show-me-first']],
  ];
  assert.deepEqual(rows.map(([label, saved, published, options]) => ({ label, held: held(saved, published, options) })),
    rows.map(([label, , , , expected]) => ({ label, held: expected })));
});

// new behaviour: card #406 review repair RF2
// oracle: owner-approved-fallback.md step 1, the standing approval covers only a Claude Code stand-in for a refused Codex reviewer.
test('ANTI-REGRESSION: a setting-approved fallback clears the review hold only for a Claude Code stand-in for a refused Codex reviewer', (t) => {
  const { held } = antigravityReviewFolder(t);
  const codexEvidence = 'Codex refused its reviewer charter before launch; fetched main pre-approves this stand-in.';
  const claudeEvidence = 'Claude Code refused its reviewer charter before launch; fetched main pre-approves this stand-in.';
  const settingApproved = (line) => edit(line, 'cause=quota', 'cause=setting-approved');
  const claudeCode = settingApproved(edit(CLAUDE_CODE_FALLBACK, CLAUDE_CODE_FALLBACK_EVIDENCE, codexEvidence));
  const codex = settingApproved(`Primary review fallback: completed=codex unavailable=claude-code cause=quota evidence=${claudeEvidence}`);
  const antigravity = settingApproved(edit(ANTIGRAVITY_FALLBACK, ANTIGRAVITY_EVIDENCE, claudeEvidence));
  const on = { autoReviewFallback: true };
  const withLine = (line) => edit(CLEAR, REVIEW, `${REVIEW}\n\n${line}`);

  /** @type {[string, string, string | undefined, object, string[]][]} */
  const rows = [
    ['Claude Code for Codex, code tier, option on', withLine(claudeCode), undefined, on, []],
    ['Codex for Claude Code, code tier, option on', withLine(codex), undefined, on, ['check']],
    ['Antigravity with its admitted model, code tier, option on', withLine(antigravity), undefined, { ...antigravitySettings(false), ...on }, ['check']],
  ];
  assert.deepEqual(rows.map(([label, saved, published, options]) => ({ label, held: held(saved, published, options) })),
    rows.map(([label, , , , expected]) => ({ label, held: expected })));
});

test('ANTI-REGRESSION: work on screen with no current screenshot, or one not attached to its pull request, holds under screenshot', (t) => {
  assert.deepEqual(waitReasons(ON_SCREEN, []), ['screenshot']);
  assert.deepEqual(waitReasons(ON_SCREEN, [SHOT_NAME]), []);

  const shotHash = '92e211a8620359c126ec6fa690ac2e18323cecc8';
  const { head, cwd, folder, git } = reviewFolder(t);
  writeFileSync(join(folder, 'body.md'), ON_SCREEN);
  const pullWith = (body) => heldReasons(7, cwd, {
    git,
    exec: (args) => {
      assert.equal(args.join(' '), 'pr view 12 --json body');
      return JSON.stringify({ body });
    },
  }, { number: 12, headRefOid: head }, { level: 'when-needed', marked: false });

  assert.deepEqual(heldReasons(7, cwd, { git }, undefined, { level: 'when-needed', marked: false }), ['screenshot'], 'no screenshot in the review folder');
  writeFileSync(join(folder, SHOT_NAME), 'Screenshot 1 of the logo in the header.\n');
  assert.deepEqual(heldReasons(7, cwd, { git }, undefined, { level: 'when-needed', marked: false }), [], 'a screenshot in the review folder');
  assert.deepEqual(pullWith(ON_SCREEN), ['screenshot'], 'the screenshot is not in the pull request body');
  const image = `![screenshot-1 ${shotHash}](https://github.com/user-attachments/assets/a1)`;
  assert.deepEqual(pullWith(edit(ON_SCREEN, '## Evidence\n\n', `## Evidence\n\n${image}\n`)), [], 'the screenshot is attached under its hash');

  writeFileSync(join(folder, 'body.md'), CLEAR);
  assert.deepEqual(pullWith(ON_SCREEN), ['screenshot'], 'the published body declares work on screen though the saved one says no visual change, and no image is attached');
  assert.deepEqual(pullWith(edit(ON_SCREEN, '## Evidence\n\n', `## Evidence\n\n${image}\n`)), [], 'the published body declares work on screen and the image is attached under its hash');
});

test('ANTI-REGRESSION: a card carrying show-me-first waits at every level, and at on-screen work on screen waits', (t) => {
  const { cwd, folder, git } = reviewFolder(t);
  const held = (level, marked) => heldReasons(7, cwd, { git }, undefined, { level, marked });

  writeFileSync(join(folder, 'body.md'), CLEAR);
  assert.deepEqual(held('always', true), ['show-me-first', EVERY_CARD_WAITS], 'marked, at always');
  assert.deepEqual(held('on-screen', true), ['show-me-first'], 'marked, at on-screen');
  assert.deepEqual(held('when-needed', true), ['show-me-first'], 'marked, at when-needed');
  assert.deepEqual(held('when-needed', false), [], 'unmarked, at when-needed');
  assert.deepEqual(held('on-screen', false), [], 'unmarked work with no visual change, at on-screen');

  writeFileSync(join(folder, 'body.md'), ON_SCREEN);
  writeFileSync(join(folder, SHOT_NAME), 'Screenshot 1 of the logo in the header.\n');
  assert.deepEqual(held('on-screen', false), ['on-screen'], 'unmarked work on screen, at on-screen');
  assert.deepEqual(held('when-needed', false), [], 'unmarked work on screen, at when-needed');
});

test('ANTI-REGRESSION: a Not done section other than Nothing holds under beyond-card', () => {
  assert.deepEqual(waitReasons(edit(CLEAR, 'Nothing', '- The Windows suite was skipped.'), []), ['beyond-card']);
});

test('ANTI-REGRESSION: a sign-off review tier holds under sign-off', () => {
  assert.deepEqual(waitReasons(edit(CLEAR, 'tier=code', 'tier=sign-off'), []), ['sign-off']);
});

test('ANTI-REGRESSION: an Undo answer of hard holds under hard-to-undo', () => {
  assert.deepEqual(waitReasons(edit(CLEAR, UNDO_EASY, UNDO_HARD), []), ['hard-to-undo']);
});

test('ANTI-REGRESSION: a write-up missing its Failed line, Untested line, Undo line or Not done section, giving its Review, Not done or Evidence section twice or under a heading in any other form, or holding an unclosed HTML comment, is unreadable, never clear', () => {
  const cases = [
    ['a second Not done section', `${CLEAR}\n## Not done\n\n- The owner must run the Windows suite.\n`, /more than one Not done/],
    ['a second Review section', `${CLEAR}\n## Review\n\nReview: tier=code rounds=1 raised=1 fixed=0 dismissed=0 deferred=1\n`, /more than one Review/],
    ['an unclosed HTML comment before the Failed line', edit(CLEAR, '## Evidence', '<!--\n## Evidence'), /unclosed HTML comment/],
    ['no Failed line', edit(CLEAR, 'Failed: none\n', ''), /Failed/],
    ['no Untested line', edit(CLEAR, 'Untested: none\n', ''), /Untested/],
    ['no Undo line', edit(CLEAR, `${UNDO_EASY}\n`, ''), /Undo/],
    ['an Undo line that is neither easy nor hard', edit(CLEAR, 'Undo: easy', 'Undo: maybe'), /Undo/],
    ['no Not done section', edit(CLEAR, '## Not done\n\nNothing\n\n', ''), /Not done/],
    ['a Not done heading with a closing sequence', `${CLEAR}\n## Not done ##\n\n- The owner must run the Windows suite.\n`, /Not done heading/],
    ['an indented Not done heading', `${CLEAR}\n   ## Not done\n\n- The owner must run the Windows suite.\n`, /Not done heading/],
    ['a Not done heading with a tab after its hashes', `${CLEAR}\n##\tNot done\n\n- The owner must run the Windows suite.\n`, /Not done heading/],
    ['a Not done heading at another level', `${CLEAR}\n### Not done\n\n- The owner must run the Windows suite.\n`, /Not done heading/],
    ['a setext Not done heading', `${CLEAR}\nNot done\n--------\n\n- The owner must run the Windows suite.\n`, /Not done heading/],
    ['a Review heading with a closing sequence', `${CLEAR}\n## Review ##\n\nReview: tier=code rounds=1 raised=1 fixed=0 dismissed=0 deferred=1\n`, /Review heading/],
    ['a setext Review heading', `${CLEAR}\nReview\n======\n\nReview: tier=code rounds=1 raised=1 fixed=0 dismissed=0 deferred=1\n`, /Review heading/],
    ['a second Evidence section', `${CLEAR}\n## Evidence\n\nThe dialog now shows the card.\n`, /more than one Evidence/],
    ['an Evidence heading with a closing sequence', `${CLEAR}\n## Evidence ##\n\nThe dialog now shows the card.\n`, /Evidence heading/],
    ['an unclosed HTML comment in inline code', edit(CLEAR, 'no visual change', 'no visual change; the template quotes `<!--` here'), /unclosed HTML comment/],
    ['an unclosed HTML comment in a fenced block', edit(CLEAR, '## Review', '```\n<!--\n```\n\n## Review'), /unclosed HTML comment/],
  ];
  for (const [name, body, missing] of cases) assert.throws(() => waitReasons(body, []), missing, name);
  assert.deepEqual(waitReasons(edit(CLEAR, '## Review', 'Not done\n\n---\n\n## Review'), []), waitReasons(CLEAR, []), 'a thematic break after a blank line is no heading');
  assert.deepEqual(waitReasons(edit(CLEAR, '## Evidence', '<!-- template note -->\n## Evidence'), []), waitReasons(CLEAR, []), 'a closed HTML comment stays readable');
});

// A git whose fetched main holds `text` as its settings file, or none where it is undefined.
function fetchedMainGit(text) {
  const oid = 'a'.repeat(40);
  return (args) => {
    const command = args.join(' ');
    if (command === 'rev-parse --verify --quiet refs/remotes/origin/main^{commit}') return `${oid}\n`;
    if (command === `ls-tree --full-tree --format=%(objectmode) ${oid} -- .agents/factory-settings.json`) return text === undefined ? '' : '100644\n';
    if (command === `show ${oid}:.agents/factory-settings.json`) return text;
    throw new Error(`unexpected git read: ${command}`);
  };
}

test('coordinator model and effort are read from fetched main', () => {
  const settings = (extra) => JSON.stringify({ version: 1, seats: {}, ...extra });
  assert.deepEqual(readCoordinator({ git: fetchedMainGit(undefined) }), { runtime: 'claude', model: 'opus', effort: 'medium' });
  assert.deepEqual(readCoordinator({ git: fetchedMainGit(settings({})) }), { runtime: 'claude', model: 'opus', effort: 'medium' });
  assert.deepEqual(readCoordinator({ git: fetchedMainGit(settings({ coordinator: { model: 'sonnet', effort: 'high' } })) }), { runtime: 'claude', model: 'sonnet', effort: 'high' });
  assert.deepEqual(readCoordinator({ git: fetchedMainGit(settings({ coordinator: { effort: 'max' } })) }), { runtime: 'claude', model: 'opus', effort: 'max' });
  assert.equal(readWaitLevel({ git: fetchedMainGit(settings({ waitForOwner: 'on-screen', coordinator: { effort: 'low' } })) }), 'on-screen');
  assert.throws(() => readCoordinator({ git: fetchedMainGit(settings({ coordinator: { effort: 'huge' } })) }), /pre-approved run setting unavailable on fetched main/);
});

// new behaviour
test('776 readCoordinator gives the default job runtime beside the installed runtimes', () => {
  const coordinator = { runtime: 'claude', model: 'sonnet', effort: 'high' };
  const saved = fetchedMainGit(JSON.stringify({ version: 1, coordinator, defaultJobRuntime: 'codex' }));
  const omitted = fetchedMainGit(JSON.stringify({ version: 1, coordinator }));
  assert.partialDeepStrictEqual(readCoordinator({ git: saved, includeInstalled: true }), { ...coordinator, defaultJobRuntime: 'codex' });
  assert.partialDeepStrictEqual(readCoordinator({ git: omitted, includeInstalled: true }), { ...coordinator, defaultJobRuntime: null });
  assert.deepEqual(readCoordinator({ git: saved }), coordinator);
});

// ── the settings verdict ─────────────────────────────────────────────────────
// `settingsVerdict` judges the settings file of a head against fetched main's in one real repository, whose main holds
// the job base's own `runtimes.mjs`. Imported at run time, through unknown, so the type check passes before the export
// exists.
/** @typedef {{ git: (args: string[]) => string, head: string, repository: { id: string, nameWithOwner: string } }} SettingsVerdictInput */
const importSettingsVerdict = async () => /** @type {{ settingsVerdict: (input: SettingsVerdictInput) => { change: string, policy: string } }} */ (
  /** @type {unknown} */ (await import('./merge-evidence.mjs'))).settingsVerdict;

// A real repository whose fetched main holds the settings text `settings` and the code under test's own classifier:
// `run` is a git call asserted to succeed, and `git` the reader the verdict is given.
/** @param {import('node:test').TestContext} t @param {string} settings */
function verdictRepository(t, settings) {
  const cwd = mkdtempSync(join(tmpdir(), 'settings-verdict-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const environment = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  const run = (...args) => {
    const result = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', env: environment });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  /** @type {(args: string[]) => string} */
  const git = (args) => {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: environment });
    if (result.status !== 0) throw new Error(result.stderr);
    return result.stdout;
  };
  const settingsPath = '.agents/factory-settings.json';

  run('init', '-q', '-b', 'main');
  mkdirSync(join(cwd, '.agents'));
  mkdirSync(join(cwd, 'scripts', 'lib'), { recursive: true });
  writeFileSync(join(cwd, settingsPath), settings);
  writeFileSync(join(cwd, 'scripts', 'lib', 'runtimes.mjs'), readFileSync(new URL('./runtimes.mjs', import.meta.url)));
  run('add', '.');
  run('commit', '-q', '-m', 'main');
  run('update-ref', 'refs/remotes/origin/main', 'HEAD');
  return { cwd, run, git, settingsPath, repository: { id: 'R_project', nameWithOwner: 'example/project' } };
}

// new behaviour: an entry that is not a regular file holds before any comparison, the verdict reads git's own objects
// past any local replacement, and a read that fails throws one line that carries none of the bytes it was given.
test('ANTI-REGRESSION: the settings verdict refuses a nonregular entry, reads past replacement objects and throws a fixed line for an unreadable read', async (t) => {
  const settingsVerdict = await importSettingsVerdict();
  const { cwd, run, git, settingsPath, repository } = verdictRepository(t, '{"version":1,"waitForOwner":"when-needed"}');
  const main = run('rev-parse', 'HEAD');
  const blob = run('rev-parse', `${main}:${settingsPath}`);

  // A head whose settings entry holds main's own blob under `mode`, so only the entry's mode differs from main's.
  const entryHead = (mode) => {
    run('update-index', '--cacheinfo', `${mode},${blob},${settingsPath}`);
    const commit = run('commit-tree', run('write-tree'), '-p', main, '-m', `settings entry ${mode}`);
    run('read-tree', main);
    return commit;
  };
  assert.equal(settingsVerdict({ git, head: entryHead('120000'), repository }).change, 'held', 'a symlink entry holds, though its blob is main\'s');
  assert.equal(settingsVerdict({ git, head: entryHead('100755'), repository }).change, 'none', 'an executable regular file holding main\'s blob is no change');

  // A Tier 4 change (greptile, the tier table's default case), then a local replacement that shows the head as main.
  writeFileSync(join(cwd, settingsPath), '{"version":1,"waitForOwner":"when-needed","greptile":true}');
  run('commit', '-q', '-am', 'greptile');
  const head = run('rev-parse', 'HEAD');
  run('replace', head, main);
  assert.equal(run('rev-parse', `${head}:${settingsPath}`), blob, 'the replacement is in force for a reader that does not skip it');
  assert.equal(settingsVerdict({ git, head, repository }).change, 'held', 'the head\'s own settings change is judged past the replacement');

  const marker = 'SETTINGS-ECHO-275';
  const failure = (reader) => {
    try {
      settingsVerdict({ git: reader, head, repository });
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
    return 'no throw';
  };
  const echoing = failure(() => {
    throw new Error(`fatal: {"version":1,"greptile":true} ${marker}\nsecond line`);
  });
  run('update-ref', '-d', 'refs/remotes/origin/main');
  const noFetchedMain = failure(git);
  assert.notEqual(echoing, 'no throw', 'a failing reader throws');
  assert.ok(!echoing.includes('\n') && !echoing.includes(marker) && !echoing.includes('greptile'), `one line without the reader's bytes: ${JSON.stringify(echoing)}`);
  assert.equal(noFetchedMain, echoing, 'a missing fetched main throws the same fixed line');
});

// new behaviour
test('ANTI-REGRESSION: a pull request changing only defaultJobRuntime clears the settings hold, and one that also changes another held key keeps it', async (t) => {
  const settingsVerdict = await importSettingsVerdict();
  const settingsOf = (extra) => JSON.stringify({ version: 1, waitForOwner: 'when-needed', ...extra });
  // The verdict on a head over fetched main, whose settings go from `before` to `after`.
  const changeOf = (before, after) => {
    const { cwd, run, git, settingsPath, repository } = verdictRepository(t, settingsOf(before));
    writeFileSync(join(cwd, settingsPath), settingsOf(after));
    run('commit', '-q', '-am', 'settings');
    return settingsVerdict({ git, head: run('rev-parse', 'HEAD'), repository }).change;
  };
  assert.equal(changeOf({}, { defaultJobRuntime: 'codex' }), 'clear', 'the key set');
  assert.equal(changeOf({ defaultJobRuntime: 'codex' }, {}), 'clear', 'the key cleared');
  assert.equal(changeOf({}, { defaultJobRuntime: 'codex', greptile: true }), 'held', 'beside an add-on');
  assert.equal(changeOf({}, { defaultJobRuntime: 'codex', jobHistory: true }), 'held', 'beside an untiered key');
});

// existing behaviour: every subprocess the settings hold starts, defaultRunner's git and gh reads and the settings
// verdict's classifier run, is bounded by SETTINGS_READ_TIMEOUT_MS, because a hook that runs out of time has its
// decision discarded. The real execFileSync runs each call; a pass-through stand-in records the options it was given.
test('every production subprocess of the settings reads passes SETTINGS_READ_TIMEOUT_MS as its time limit', async (t) => {
  const settingsVerdict = await importSettingsVerdict();
  const realExecFileSync = childProcess.execFileSync;
  /** @type {{ file: string, timeout: unknown }[]} */
  const calls = [];
  t.mock.method(childProcess, 'execFileSync', (file, args, options) => {
    calls.push({ file, timeout: options?.timeout });
    return realExecFileSync(file, args, options);
  });
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });

  assert.equal(defaultRunner(process.execPath, 'node', {})(['-e', 'process.stdout.write("read")']), 'read');
  assert.deepEqual(calls, [{ file: process.execPath, timeout: SETTINGS_READ_TIMEOUT_MS }], 'a git or gh read through defaultRunner');

  // A reader that serves fetched main's settings and real classifier, and a head whose settings turn greptile on.
  const [main, head, before, after, classifier] = ['1', '2', '3', '4', '5'].map((digit) => digit.repeat(40));
  const blobs = {
    [before]: '{"version":1,"waitForOwner":"when-needed"}',
    [after]: '{"version":1,"waitForOwner":"when-needed","greptile":true}',
    [classifier]: readFileSync(new URL('./runtimes.mjs', import.meta.url), 'utf8'),
  };
  const listing = '--format=%(objectmode) %(objectname) %(path) --end-of-options';
  /** @type {(args: string[]) => string} */
  const git = (args) => {
    const command = args.join(' ');
    if (command === '--no-replace-objects rev-parse --verify --quiet refs/remotes/origin/main^{commit}') return `${main}\n`;
    if (command === `--no-replace-objects ls-tree --full-tree ${listing} ${main} -- .agents/factory-settings.json scripts/lib/runtimes.mjs`) {
      return `100644 ${before} .agents/factory-settings.json\n100644 ${classifier} scripts/lib/runtimes.mjs\n`;
    }
    if (command === `--no-replace-objects ls-tree --full-tree ${listing} ${head} -- .agents/factory-settings.json`) return `100644 ${after} .agents/factory-settings.json\n`;
    const [, oid] = /^--no-replace-objects cat-file blob (\S+)$/.exec(command) ?? [];
    if (oid in blobs) return blobs[oid];
    throw new Error(`unexpected git read: ${command}`);
  };
  calls.length = 0;
  assert.equal(settingsVerdict({ git, head, repository: { id: 'R_project', nameWithOwner: 'example/project' } }).change, 'held', 'the real classifier judged the greptile change');
  assert.deepEqual(calls, [{ file: process.execPath, timeout: SETTINGS_READ_TIMEOUT_MS }], 'the settings verdict\'s classifier run');
});

// existing behaviour: a read that decides a merge judges a settings change by fetched main's classifier, never the
// running copy. Main's classifier calls every change Tier 4, the running copy calls the head's change Tier 2.
test('ANTI-REGRESSION: settingsOwed judges by fetched main\'s classifier, never the running copy', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'settings-owed-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const environment = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  const run = (...args) => {
    const result = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', env: environment });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const settingsPath = '.agents/factory-settings.json';
  const settingsOf = (waitForOwner) => JSON.stringify({ version: 1, waitForOwner });

  run('init', '-q', '-b', 'main');
  mkdirSync(join(cwd, '.agents'));
  mkdirSync(join(cwd, 'scripts', 'lib'), { recursive: true });
  writeFileSync(join(cwd, settingsPath), settingsOf('when-needed'));
  writeFileSync(join(cwd, 'scripts', 'lib', 'runtimes.mjs'), 'export const settingsChangeTiers = () => [{ key: "waitForOwner", tier: 4, direction: "change" }];\n');
  run('add', '.');
  run('commit', '-q', '-m', 'main');
  run('update-ref', 'refs/remotes/origin/main', 'HEAD');
  writeFileSync(join(cwd, settingsPath), settingsOf('always'));
  run('commit', '-q', '-am', 'tighten waitForOwner');
  const head = run('rev-parse', 'HEAD');

  const tiers = settingsChangeTiers(settingsOf('when-needed'), settingsOf('always'));
  assert.ok(tiers.length > 0 && tiers.every((entry) => entry.tier <= 2), 'the running copy calls the change no tier above 2');

  /** @type {(args: string[]) => string} */
  const git = (args) => {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: environment });
    if (result.status !== 0) throw new Error(result.stderr);
    return result.stdout;
  };
  const exec = () => JSON.stringify({ sha: head, total_count: 0, statuses: [] });
  const repository = () => ({ nameWithOwner: 'example/project' });
  assert.equal(settingsOwed(head, { git, exec, repository }), true, 'fetched main\'s Tier 4 classifier holds the change, with no approval on the head');
});

// new behaviour
// The reordered map comes first: a classifier that cannot read the key holds every change, so only an admitted
// reordering shows that the key itself is judged.
test('ANTI-REGRESSION: an enrolled project\'s securityProfiles change in either direction waits for the owner\'s approval at the exact head and base policy', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'security-profiles-owed-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const environment = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  const run = (...args) => {
    const result = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', env: environment });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const settingsPath = '.agents/factory-settings.json';
  const classifierPath = 'scripts/lib/runtimes.mjs';
  const settingsOf = (securityProfiles) => JSON.stringify({ version: 1, securityProfiles });
  const commitSettings = (text) => {
    writeFileSync(join(cwd, settingsPath), text);
    run('add', '.');
    run('commit', '-q', '--allow-empty', '-m', 'settings');
    return run('rev-parse', 'HEAD');
  };
  const fetchMain = (text) => run('update-ref', 'refs/remotes/origin/main', commitSettings(text));

  run('init', '-q', '-b', 'main');
  mkdirSync(join(cwd, '.agents'));
  mkdirSync(join(cwd, 'scripts', 'lib'), { recursive: true });
  writeFileSync(join(cwd, classifierPath), readFileSync(new URL('./runtimes.mjs', import.meta.url)));

  /** @type {(args: string[]) => string} */
  const git = (args) => {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: environment });
    if (result.status !== 0) throw new Error(result.stderr);
    return result.stdout;
  };
  const nameWithOwner = 'Example/Project';
  /** @type {Map<string, object[]>} */
  const statusesAt = new Map();
  /** @type {(args: string[]) => string} */
  const exec = ([, path]) => {
    const [, sha] = /^repos\/Example\/Project\/commits\/([0-9a-f]{40})\/status\?/.exec(path) ?? [];
    assert.ok(sha, `unexpected gh read: ${path}`);
    const statuses = statusesAt.get(sha) ?? [];
    return JSON.stringify({ sha, total_count: statuses.length, statuses });
  };
  const owed = (head) => settingsOwed(head, { git, exec, repository: () => ({ nameWithOwner }) });
  // Fetched main holding the map `before`, and a head over it holding `after`.
  const headOf = (before, after) => {
    fetchMain(settingsOf(before));
    return commitSettings(settingsOf(after));
  };
  const customer = 'customer-product';
  const personal = 'personal-tool';

  assert.equal(owed(headOf({ R_alpha: customer, R_beta: personal }, { R_beta: personal, R_alpha: customer })), false, 'reordering the same two entries');

  const cases = /** @type {[string, Record<string, string>, Record<string, string>][]} */ ([
    ['adding an entry with personal-tool', { R_alpha: customer }, { R_alpha: customer, R_beta: personal }],
    ['adding an entry with an explicit customer-product', { R_alpha: customer }, { R_alpha: customer, R_beta: customer }],
    ['personal-tool to customer-product', { R_alpha: personal }, { R_alpha: customer }],
    ['removing an entry', { R_alpha: customer, R_beta: personal }, { R_alpha: customer }],
    ['moving a value from one ID to another', { R_alpha: personal }, { R_beta: personal }],
  ]);
  for (const [label, before, after] of cases) assert.equal(owed(headOf(before, after)), true, label);

  const head = headOf({ R_alpha: customer }, { R_alpha: personal });
  assert.equal(owed(head), true, 'customer-product to personal-tool');
  const blobs = [settingsPath, classifierPath].map((path) => run('rev-parse', `refs/remotes/origin/main:${path}`));
  const policy = createHash('sha256').update(['example/project', ...blobs].join('\n')).digest('hex');
  statusesAt.set(head, [{ context: 'fabraik/owner-settings', state: 'success', description: `Owner approved settings change at policy ${policy}`, target_url: null }]);
  assert.equal(owed(head), false, 'customer-product to personal-tool, approved at this head and policy');

  const sameTree = run('commit-tree', `${head}^{tree}`, '-p', head, '-m', 'same tree');
  assert.equal(owed(sameTree), true, 'a new commit with the approved tree and no status of its own');
  // Main's settings keep their meaning and change only their bytes, so the policy alone ends the approval.
  fetchMain(`${settingsOf({ R_alpha: customer })}\n`);
  assert.equal(owed(head), true, 'the approved head once fetched main\'s settings blob changed');
});

// ── review findings records ──────────────────────────────────────────────────
// The record is three lines directly under the Review findings summary: its opening fence, one line of JSON and its
// closing fence. Every record and message below is written out literally from card #700's plan.
const RECORD_HEAD = '5ca1ab1e'.repeat(5);
const RECORD_OPENER = '```json fabraik-review-findings';
const recordOf = (json) => [RECORD_OPENER, json, '```'];
const NO_FINDINGS = '{"format":1,"findings":[]}';
const ONE_FINDING = '{"format":1,"findings":[{"id":"F1","disposition":"fixed"}]}';
const TWO_FINDINGS = '{"format":1,"findings":[{"id":"F1","disposition":"fixed"},{"id":"F3","disposition":"deferred","followUp":214}]}';
const countsLine = (raised, fixed, dismissed, deferred) => `Review: tier=code rounds=1 raised=${raised} fixed=${fixed} dismissed=${dismissed} deferred=${deferred}`;
// The lines of a Review section after its heading and the blank under it: the Review line and the collapsed findings.
const findingsSection = (line, record, bullets = ['- F1 fixed: the retry names its cause.']) => [line, '', '<details>', '',
  '<summary>Review findings</summary>', '', ...record, ...(record.length ? [''] : []), ...bullets, '', '</details>', ''];
// CLEAR naming the commit its review covered, its Review section holding `lines`.
const withReviewSection = (lines) => edit(edit(CLEAR, 'Untested: none', `Untested: none\nReviewed commit: ${RECORD_HEAD}`),
  `## Review\n\n${REVIEW}\n`, ['## Review', '', ...lines].join('\n'));
const PUBLISHED_SOURCE = 'the published body of pull request #12';
const unexpectedRead = (what) => () => assert.fail(`unexpected ${what} read`);
// What `run` returns, or the message it throws.
const returnedOrThrown = (run) => {
  try {
    return run();
  } catch (error) {
    return /** @type {Error} */ (error).message;
  }
};
/** @param {'ready' | 'merge'} stage @param {string} saved @param {string} published @param {() => { count: bigint } | null} [staleApproval] */
const readinessOf = (stage, saved, published, staleApproval = unexpectedRead('approval status')) => returnedOrThrown(() => approvalReadiness({
  stage, head: RECORD_HEAD, saved: ['the saved write-up', saved], published: [PUBLISHED_SOURCE, published],
  approval: unexpectedRead('approval'), staleApproval,
}));

// new behaviour: #701. The same A to R1 rebase must distinguish Chief's approval from the owner's.
test('701 ANTI-REGRESSION: Chief tracked deferrals never carry', (t) => {
  const { head, held } = deferralFixture(t);
  const section = ['## Review', '', ...findingsSection(countsLine(2, 1, 0, 1), recordOf(TWO_FINDINGS),
    ['- F1 fixed: the retry names its cause.', '- F3 deferred: the cache key ignores the locale. See #214.'])].join('\n');
  const body = edit(CLEAR, REVIEW_OF(`\n${REVIEW}\n`), section);
  const digest = fingerprint(section);
  const description = (hash) => `Chief approved 1 tracked deferral at review ${hash}`;
  const approved = approvalAt(CARRY_URL, description(digest));
  const judged = (status, text = body, at = head) => held(text, { [at]: statusReply(at, [status]) }, {}, undefined, text);
  assert.deepEqual(judged(approved), [], 'the exact Chief approval clears this tracked deferral');
  assert.deepEqual(judged({ ...approved, target_url: CARRY_URL.replace('/12', '/13') }), ['check'], 'another pull');
  assert.deepEqual(judged(approved, body, 'a'.repeat(40)), ['check'], 'another head');
  assert.deepEqual(judged(approved, edit(body, 'rounds=1', 'rounds=2')), ['check'], 'another review');
  assert.deepEqual(judged(approvalAt(CARRY_URL, `Chief approved 2 tracked deferrals at review ${digest}`)), ['check'], 'another count');
  assert.throws(() => judged(approvalAt(null, description(digest))), /malformed|no pull request/);
  const mixed = edit(body, 'Untested: none', GAPS_UNTESTED);
  assert.deepEqual(judged(approvalAt(CARRY_URL, description(fingerprint(`${GAPS_UNTESTED}\n${section}`))), mixed), ['check'], 'mixed review');
  assert.deepEqual(judged(approvalAt(CARRY_URL, description(fingerprint(REVIEW_OF(DEFERRED_SECTION)))), DEFERRED), ['check'], 'legacy review');

  const world = carryWorld(t);
  const verdict = carryVerdicts(world, 'R1', 'A', body).ordinary;
  const events = [forced(world.sha.A)];
  const carry = (status) => carryJudge(world, { head: 'R1', main: 'M1', statuses: { A: [status] }, requests: [], verdict,
    graphql: carryReply([carryNode({ head: world.sha.R1, events })]) });
  const owner = approvalAt(CARRY_URL, approvalOf(1, section));
  assert.deepEqual(carry(approved), ['check'], 'Chief approval ends at A');
  assert.deepEqual(carry(owner), [], 'the identical change still carries owner approval');

  const history = (at, status) => unverifiedApproval(
    { number: 12, url: CARRY_URL, headRefOid: world.sha.R1, mergedAt: '2026-06-02T10:00:00Z', body: verdict.saved },
    { count: 1n, fingerprint: digest }, { repository: DEFERRAL_REPOSITORY, exec: (args) => {
      if (args[1] === 'graphql') return JSON.stringify({ data: { repository: { id: DEFERRAL_REPOSITORY.id, pullRequest: {
        timelineItems: { nodes: events, pageInfo: { hasPreviousPage: false } },
      } } } });
      return JSON.stringify(args[1] === `repos/example/project/commits/${at}/statuses?per_page=100`
        ? [{ ...status, created_at: '2026-06-02T09:00:00Z' }] : []);
    } });
  assert.match(history(world.sha.R1, approved)?.cause ?? '', /records an approval/);
  assert.equal(history(world.sha.A, approved), undefined, 'an earlier Chief approval cannot cover the merged head');
  assert.match(history(world.sha.A, owner)?.cause ?? '', /records an approval/);
});

// new behaviour: #762. Changing only followUp changes both the review fingerprint and which Chief status can cover it.
test('762 ANTI-REGRESSION: Chief accepted deferrals cover only the exact review', (t) => {
  const { head, held } = deferralFixture(t);
  const section = ['## Review', '', ...findingsSection(countsLine(2, 1, 0, 1),
    recordOf(edit(TWO_FINDINGS, '214', '"accepted-wont-fix"')),
    ['- F1 fixed: the retry names its cause.', '- F3 deferred: debug spacing.'])].join('\n');
  const body = edit(CLEAR, REVIEW_OF(`\n${REVIEW}\n`), section);
  const digest = fingerprint(section);
  const approved = approvalAt(CARRY_URL, `Chief approved 1 structured deferral at review ${digest}`);
  const judged = (status, text = body, at = head) => held(text, { [at]: statusReply(at, [status]) }, {}, undefined, text);
  const tracked = (hash) => approvalAt(CARRY_URL, `Chief approved 1 tracked deferral at review ${hash}`);
  assert.deepEqual(judged(tracked(digest)), ['check'], 'a tracked approval cannot cover an accepted finding');
  assert.deepEqual(judged(approved), [], 'the exact structured approval clears the marked finding');
  assert.deepEqual(judged({ ...approved, target_url: CARRY_URL.replace('/12', '/13') }), ['check'], 'another pull');
  assert.deepEqual(judged(approved, body, 'a'.repeat(40)), ['check'], 'another head');
  assert.deepEqual(judged(approved, edit(body, 'debug spacing', 'debug colour')), ['check'], 'another fingerprint');
  assert.deepEqual(judged(approvalAt(CARRY_URL, `Chief approved 2 structured deferrals at review ${digest}`)), ['check'], 'another count');

  const numbered = edit(section, '"accepted-wont-fix"', '214');
  const changed = edit(body, section, numbered);
  assert.deepEqual(judged(approved, changed), ['check'], 'the marker changed');
  assert.deepEqual(judged(approvalAt(CARRY_URL, `Chief approved 1 structured deferral at review ${fingerprint(numbered)}`), changed),
    ['check'], 'a structured approval cannot cover an entirely numbered review even with its exact fingerprint');
  assert.deepEqual(judged(tracked(fingerprint(numbered)), changed), [], 'the tracked approval still covers numbered findings');

  const mixed = ['## Review', '', ...findingsSection(countsLine(2, 0, 0, 2),
    recordOf('{"format":1,"findings":[{"id":"F1","disposition":"deferred","followUp":214},{"id":"F3","disposition":"deferred","followUp":"accepted-wont-fix"}]}'),
    ['- F1 deferred: retry, see #214.', '- F3 deferred: debug spacing.'])].join('\n');
  assert.deepEqual(judged(approvalAt(CARRY_URL, `Chief approved 2 structured deferrals at review ${fingerprint(mixed)}`), edit(body, section, mixed)),
    [], 'a mixed review counts both deferrals');

  // Use the same rebase as #701 so an owner approval proves this particular record can carry.
  const world = carryWorld(t);
  const verdict = carryVerdicts(world, 'R1', 'A', body).ordinary;
  const graphql = carryReply([carryNode({ head: world.sha.R1, events: [forced(world.sha.A)] })]);
  const carry = (status) => carryJudge(world, { head: 'R1', main: 'M1', statuses: { A: [status] }, requests: [], verdict, graphql });
  assert.deepEqual(carry(approved), ['check'], 'Chief approval ends at A');
  assert.deepEqual(carry(approvalAt(CARRY_URL, approvalOf(1, section))), [], 'owner approval carries to R1');
});

// new behaviour: card #700 claim C1. A body with a line that opens or begins a review findings record is read only where
// that record is the only one, whole, in the renderer's form, directly under the Review findings summary and counted by
// the one visible Review: line, first in a Review section whose details blocks all close; anything else is refused,
// naming the body and why, by the assessor and by the ready check, whether the body is the saved one or the published
// one. A body with no such line is read as before. Oracle: the card's criteria and the plan's literal record and messages.
test('ANTI-REGRESSION: a damaged review findings record is refused before publication and a whole one is not', () => {
  const line = countsLine(2, 1, 0, 1);
  const bullets = ['- F1 fixed: the retry names its cause.', '- F3 deferred: the cache key ignores the locale; see #214.'];
  const section = (record, reviewLine = line, findings = bullets) => findingsSection(reviewLine, record, findings);
  const bodyOf = (record, reviewLine, findings) => withReviewSection(section(record, reviewLine, findings));
  const jsonBody = (json, reviewLine) => bodyOf(recordOf(json), reviewLine);
  const whole = bodyOf(recordOf(TWO_FINDINGS));
  const zero = countsLine(0, 0, 0, 0);
  const empty = bodyOf(recordOf(NO_FINDINGS), zero, []);
  const unrecorded = withReviewSection([zero, '']);
  const inlineLabel = bodyOf([], zero, ['- The `fabraik-review-findings` label names the record.']);
  const inlinePrefix = bodyOf([], zero, ['`{"format":1,"findings":` is how a record begins.']);
  const quoting = bodyOf(recordOf(TWO_FINDINGS), line, [
    '- F1 fixed: a body quoting ```json fabraik-review-findings mid-line was read as two records.',
    '- F3 deferred: the prefix `{"format":1,"findings":` in inline code was read as a record; see #214.',
    '`{"format":1,"findings":` is how a record begins.',
  ]);

  // Each accepted row: its label, the body as published and the saved body carrying the same record.
  const accepted = [
    ['two entries with a gap in ids', whole, whole],
    ['the same with CRLF line endings', whole.replaceAll('\n', '\r\n'), whole],
    ['an empty list with zero counts', empty, empty],
    ['no record', unrecorded, unrecorded],
    ['no record, the label in inline code', inlineLabel, inlineLabel],
    ['a whole record, its opening fence and JSON prefix quoted in finding text', quoting, whole],
    ['no record, the JSON prefix in inline code at a line start', inlinePrefix, inlinePrefix],
  ];

  const PLACE = 'it must stand once, whole, directly under the Review findings summary';
  const FORM = 'it is not in the form the renderer writes';
  const COUNTS = 'its entries do not match the counts of the Review: line';
  const VISIBLE = 'the body needs one visible Review: line, first in its Review section';
  const BALANCE = 'its Review section must close every <details> block it opens';
  const KEYS = 'must hold only id, disposition and, only where deferred, followUp';
  const ORDER = 'needs an id F<number> above the one before it';
  const record = recordOf(TWO_FINDINGS);
  const [opener, json, closer] = record;
  const fixed = '{"id":"F1","disposition":"fixed"}';
  const listOf = (...entries) => `{"format":1,"findings":[${entries.join(',')}]}`;
  const one = countsLine(1, 1, 0, 0);
  const oneDeferred = countsLine(1, 0, 0, 1);
  const two = countsLine(2, 2, 0, 0);
  // Each refused row: its label, the damaged body and why it is refused.
  const refused = /** @type {[string, string, string][]} */ ([
    ['two records', bodyOf([...record, '', ...record]), PLACE],
    ['a bare JSON line after a whole record', bodyOf([...record, '', json]), PLACE],
    ['a second record split off by lone carriage returns', bodyOf(record, line, [`- F1 fixed: x\r${record.join('\r')}`]), PLACE],
    ['the opening fence missing', bodyOf([json, closer]), PLACE],
    ['the opening label misspelt', bodyOf(['```json fabraik-review-finding', json, closer]), PLACE],
    ['a pretty-printed record', bodyOf([opener, ...JSON.stringify(JSON.parse(json), null, 2).split('\n'), closer]), PLACE],
    ['a record inside a comment', bodyOf(['<!--', ...record, '-->']), PLACE],
    ['a record inside an outer fence', bodyOf(['````', ...record, '````']), PLACE],
    ['the whole collapsed block inside an outer fence', withReviewSection([line, '', '````', ...findingsSection('', record, bullets).slice(2), '````', '']), PLACE],
    ['a record under another ## section', withReviewSection([line, '', '## Notes', '', ...findingsSection('The findings.', record, bullets)]), PLACE],
    ['a record outside the collapsed block', withReviewSection([line, '', ...record, '', '<details>', '', '<summary>Review findings</summary>', '', ...bullets, '', '</details>', '']), PLACE],
    ['a Review heading with a trailing space', edit(whole, '## Review\n', '## Review \n'), PLACE],
    ['a tilde fence', bodyOf(['~~~json fabraik-review-findings', json, '~~~']), FORM],
    ['an indented opening fence', bodyOf([` ${opener}`, json, closer]), FORM],
    ['the closing fence missing', bodyOf([opener, json]), FORM],
    ['one extra space in the JSON', jsonBody(TWO_FINDINGS.replace('[{', '[ {')), FORM],
    ['a repeated id key', jsonBody(TWO_FINDINGS.replace('"id":"F1",', '"id":"F1","id":"F1",')), FORM],
    ['broken JSON', jsonBody('{"format":1,"findings":['), 'it is not valid JSON'],
    ['an unknown key in the record', jsonBody('{"format":1,"findings":[],"note":1}', zero), 'it must hold only "format":1 and a "findings" list'],
    ['an unknown key in an entry', jsonBody(listOf('{"id":"F1","disposition":"fixed","note":1}'), one), `finding 1 ${KEYS}`],
    ['a null entry', jsonBody(listOf('null'), one), `finding 1 ${KEYS}`],
    ['a repeated id', jsonBody(listOf(fixed, fixed), two), `finding 2 ${ORDER}`],
    ['descending ids', jsonBody(listOf('{"id":"F3","disposition":"fixed"}', fixed), two), `finding 2 ${ORDER}`],
    ['an id without its F', jsonBody(listOf('{"id":"1","disposition":"fixed"}'), one), `finding 1 ${ORDER}`],
    ['the disposition open', jsonBody(listOf('{"id":"F1","disposition":"open"}'), one), 'finding 1 has a disposition other than fixed, dismissed or deferred'],
    ['a deferral without followUp', jsonBody(listOf('{"id":"F1","disposition":"deferred"}'), oneDeferred), `finding 1 ${KEYS}`],
    ['a deferral with followUp 0', jsonBody(listOf('{"id":"F1","disposition":"deferred","followUp":0}'), oneDeferred), 'finding 1 needs its follow-up card number'],
    ['an arbitrary followUp string', jsonBody(listOf('{"id":"F1","disposition":"deferred","followUp":"later"}'), oneDeferred), 'finding 1 needs its follow-up card number'],
    ['followUp on a fixed entry', jsonBody(listOf('{"id":"F1","disposition":"fixed","followUp":214}'), one), `finding 1 ${KEYS}`],
    ['accepted-wont-fix on a fixed entry', jsonBody(listOf('{"id":"F1","disposition":"fixed","followUp":"accepted-wont-fix"}'), one), `finding 1 ${KEYS}`],
    ['counts that differ by one', bodyOf(record, countsLine(3, 2, 0, 1)), COUNTS],
    ['a deferred count that differs alone', bodyOf(record, countsLine(2, 1, 0, 0)), COUNTS],
    ['no Review: line', edit(whole, `${line}\n`, ''), VISIBLE],
    ['the Review: line only inside the collapsed block', bodyOf(record, 'The findings.', [line, ...bullets]), VISIBLE],
    ['a conflicting Review: line in an earlier section', edit(whole, 'Failed: none', `Failed: none\n${countsLine(9, 9, 0, 0)}`), VISIBLE],
    ['a <details> left open above ## Review', edit(whole, '## Review\n', '<details>\n\n## Review\n'), VISIBLE],
    ['no closing </details>', edit(whole, '\n</details>', ''), BALANCE],
    ['a second </details>', edit(whole, '</details>', '</details>\n</details>'), BALANCE],
  ]);

  const damaged = (source, why) => `${source} has a damaged review findings record: ${why}. Render it again with node scripts/job-evidence.mjs and copy the whole block`;
  // Each body through the assessor, then the ready check with it as the saved body and, beside `saved`, as published.
  const judged = (body, saved) => {
    const assessed = returnedOrThrown(() => { assessReviewBody(body, []); return 'accepted'; });
    return { assessed, saved: readinessOf('ready', body, body), published: readinessOf('ready', saved, body) };
  };
  const actual = {};
  const expected = {};
  for (const [label, body, saved] of accepted) {
    actual[label] = judged(body, saved);
    expected[label] = { assessed: 'accepted', saved: [], published: [] };
  }
  for (const [label, body, why] of refused) {
    actual[label] = judged(body, whole);
    const saved = damaged('the saved write-up', why);
    expected[label] = { assessed: saved, saved, published: damaged(PUBLISHED_SOURCE, why) };
  }
  assert.deepEqual(actual, expected);
});

// new behaviour: card #700 review repair. A long line resembling a damaged record cannot stall the publication guard.
// A synchronous match cannot be interrupted in-process, so a child process runs the assessor and its limit only turns a
// stall into a failure; it asserts no timing. Oracle: the card's fourth criterion, a body with no record keeps today's
// hold, here the ordinary owner hold of a deferral.
test('ANTI-REGRESSION: a long malformed record line cannot stall the publication guard', () => {
  const script = `import { readFileSync } from 'node:fs';
import { assessReviewBody } from ${JSON.stringify(new URL('./merge-evidence.mjs', import.meta.url).href)};
console.log(JSON.stringify(assessReviewBody(readFileSync(0, 'utf8'), []).reasons));`;
  const rows = /** @type {[string, string][]} */ ([
    ['a backtick line repeating the label', '```' + 'fabraik-review-findings '.repeat(87_000) + '`'],
    ['a run of tildes', '~'.repeat(1_000_000)],
  ]);
  const actual = {};
  const expected = {};
  for (const [label, line] of rows) {
    const body = withReviewSection(findingsSection(countsLine(1, 0, 0, 1), [], [line]));
    const { status, stdout } = spawnSync(process.execPath, ['--input-type=module', '--eval', script], { input: body, encoding: 'utf8', timeout: 10_000 });
    actual[label] = { status, stdout };
    expected[label] = { status: 0, stdout: '["check"]\n' };
  }
  assert.deepEqual(actual, expected);
});

// new behaviour: `redact` reads a text as long as the largest ask. A synchronous match cannot be interrupted in-process, so a
// child process runs it and its limit only turns a stall into a failure; it asserts no timing.
test("ANTI-REGRESSION: redact reads a text of the largest ask size, and still hides a URL's user information", () => {
  const user = ['made', 'up', 'user'].join('-');
  const password = ['made', 'up', 'pass', '1'].join('-');
  // `1http` is no scheme, but the `http` within it is.
  const schemes = ['https://', 'svn+ssh://', 'h2://', '1http://'];
  const addresses = schemes.map((scheme) => scheme + [user, password].join(':') + '@example.invalid/path');
  const script = `import { readFileSync } from 'node:fs';
import { redact } from ${JSON.stringify(new URL('./merge-evidence.mjs', import.meta.url).href)};
const large = 'a'.repeat(1024 * 1024);
console.log(JSON.stringify({ unchanged: redact(large) === large, addresses: JSON.parse(readFileSync(0, 'utf8')).map(redact) }));`;
  const { status, stdout } = spawnSync(process.execPath, ['--input-type=module', '--eval', script], { input: JSON.stringify(addresses), encoding: 'utf8', timeout: 60_000 });
  assert.deepEqual({ status, stdout },
    { status: 0, stdout: JSON.stringify({ unchanged: true, addresses: schemes.map((scheme) => scheme + '[redacted]@example.invalid/path') }) + '\n' });
});

// new behaviour: card #700 claim C2. Where both bodies are read, at ready, at merge and with a pull request before
// delivery, they carry the same review findings record or neither carries one. Oracle: the card's "saved and published
// records must match" and the plan's literal message.
test('ANTI-REGRESSION: the saved and published review findings records must match before publication', (t) => {
  const { head, cwd, folder, git } = reviewFolder(t);
  assert.equal(head, RECORD_HEAD);
  const bodyOf = (reviewLine, record) => withReviewSection(findingsSection(reviewLine, record));
  const one = countsLine(1, 1, 0, 0);
  const recorded = bodyOf(one, recordOf(ONE_FINDING));
  const unrecorded = bodyOf(one, []);
  const deferredTo = (card) => bodyOf(countsLine(1, 0, 0, 1), recordOf(`{"format":1,"findings":[{"id":"F1","disposition":"deferred","followUp":${card}}]}`));
  const holdsOf = (saved, published) => returnedOrThrown(() => {
    writeFileSync(join(folder, 'body.md'), saved);
    const exec = (args) => {
      assert.equal(args.join(' '), 'pr view 12 --json body');
      return JSON.stringify({ body: published });
    };
    return reviewHolds(7, cwd, { git, exec }, { number: 12, headRefOid: head }, {}).reasons;
  });
  // The same two bodies, each declaring a passed check, read by the --before-merge route through the pinned snapshot.
  const declared = (body) => withEvidence(head, edit(body, `\nReviewed commit: ${head}`, ''), PASS_LINE(head), PASSED_SUMMARY, 'Untested: none');
  const pinnedOf = (saved, published) => returnedOrThrown(() => {
    writeFileSync(join(folder, 'body.md'), declared(saved));
    const exec = (args) => {
      if (args.join(' ') === `repo view --json id,nameWithOwner,defaultBranchRef -- ${DEFERRAL_ORIGIN}`) return JSON.stringify(DEFERRAL_REPOSITORY);
      assert.deepEqual(args.slice(0, 2), ['api', 'graphql']);
      return pinnedSnapshot(head, declared(published))();
    };
    return reviewHolds(7, cwd, { git: (args) => args[0] === 'remote' ? DEFERRAL_ORIGIN : git(args), exec }, undefined, { beforeMerge: 12 }).reasons;
  });
  // Each row: its label, the saved body, the published body and whether their records match.
  const rows = /** @type {[string, string, string, boolean][]} */ ([
    ['identical records', recorded, recorded, true],
    ['no record in either', unrecorded, unrecorded, true],
    ['a record in the saved body only', recorded, unrecorded, false],
    ['a record in the published body only', unrecorded, recorded, false],
    ['equal totals, one followUp apart', deferredTo(214), deferredTo(215), false],
  ]);
  const MISMATCH = `the saved write-up and ${PUBLISHED_SOURCE} carry different review findings records: publish the saved write-up again`;
  const refusal = [{ reason: 'review-record', detail: `publishes nothing: ${MISMATCH}` }];
  const actual = {};
  const expected = {};
  for (const [label, saved, published, match] of rows) {
    // A merge of matching clear bodies reads the approval status; a refusal reads neither it nor the approval.
    const staleApproval = match ? () => null : undefined;
    actual[label] = {
      ready: readinessOf('ready', saved, published, staleApproval),
      merge: readinessOf('merge', saved, published, staleApproval),
      holds: holdsOf(saved, published),
      pinned: pinnedOf(saved, published),
    };
    expected[label] = match ? { ready: [], merge: [], holds: [], pinned: [] } : { ready: refusal, merge: refusal, holds: MISMATCH, pinned: MISMATCH };
  }
  assert.deepEqual(actual, expected);
});
