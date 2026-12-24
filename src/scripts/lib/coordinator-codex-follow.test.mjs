// coordinator-codex-follow.test.mjs: follow-main past a standalone Codex job settled in its own worktree, and the process reads that prove it.
// Fixtures shared with the other coordinator test files are in coordinator-fixtures.mjs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { closeSync, mkdtempSync, openSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OFF_LINUX, BOUND_CAPABILITIES, settledJobFollow, NODE_REPL, NODE_REPL_PID, CODE_MODE_HOST_PID } from './coordinator-fixtures.mjs';

// ── a pinned Codex job settled in its own worktree ───────────────────────────
// The expected outcomes come from card #607's plan. On Linux a Codex job is settled only when its version declares
// settled-root-advance and codex-hook-dispatch, its stored copy verifies, its binding, launch and process prove it, its
// checkout witness is the record of this terminal, thread and worktree, and every process but Codex itself and a passive
// helper of it works in the worktree.
const CODEX_NOT_BOUND = 'its live process is not bound to its recorded workflow version';
const CODEX_NOT_SETTLED = 'not yet settled in its worktree';
const CODEX_WITNESS = 'its checkout witness is missing or does not match; run its HEAD check again';
const codexHeld = (reason) => ({ code: 7, line: `Root update held: the live job in terminal t5 is running: ${reason}.`, tip: 'local' });

// Follows main once for each row of the settled standalone Codex job and compares them together, so one run shows every
// row. The unmodified job is always the first row and must advance, which leaves a hold only its own row's fact as cause.
/** @param {import('node:test').TestContext} t @param {Record<string, { options: Parameters<typeof settledJobFollow>[1], expected: { code: number, line: string, tip: string } }>} rows */
async function assertCodexFollows(t, rows) {
  const control = await settledJobFollow(t, { codex: {} });
  /** @type {Record<string, object>} */
  const observed = { control: { code: control.code, tip: control.tip } };
  /** @type {Record<string, object>} */
  const expected = { control: { code: 0, tip: 'fetched' } };
  const reports = [`control: ${control.line}`];
  for (const [row, { options, expected: outcome }] of Object.entries(rows)) {
    const { code, line, tip } = await settledJobFollow(t, options);
    observed[row] = { code, line, tip };
    expected[row] = outcome;
    reports.push(`${row}: ${line}`);
  }
  assert.deepStrictEqual(observed, expected, reports.join('\n'));
}

// new behaviour: a proven Codex job at its launch root, with its two helpers there and its tool in the worktree, no longer
// holds a non-contract root update. existing behaviour: `node_repl` may also run with no argument. Recurring cost: two settled
// follow-main fixtures in process, no network.
test('607 follow-main advances past a settled pinned standalone Codex job with its two helpers at the root', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const both = await settledJobFollow(t, { codex: {} });
  const bare = await settledJobFollow(t, { codex: { processes: () => [{ pid: NODE_REPL_PID, argv: [NODE_REPL] }] } });
  assert.deepStrictEqual({ both: { code: both.code, tip: both.tip }, bare: { code: bare.code, tip: bare.tip } },
    { both: { code: 0, tip: 'fetched' }, bare: { code: 0, tip: 'fetched' } }, `both: ${both.line}\nbare: ${bare.line}`);
});

// new behaviour: each fact of a Codex job's settlement but its process tree's holds the root by itself, with its own reason.
// existing behaviour: a witness in a folder others can open holds. Recurring cost: 15 settled follow-main fixtures in process,
// no network.
test('ANTI-REGRESSION: 607 a pinned Codex job holds main until its version, process, checkout witness and process tree are all proven', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const predates = codexHeld('its workflow version predates settled root updates');
  const refusedProof = () => { throw new Error('the native Codex process could not be proven'); };
  await assertCodexFollows(t, {
    unpinned: { options: { codex: { unpinned: true } }, expected: predates },
    noHookDispatch: { options: { codex: {}, marker: BOUND_CAPABILITIES }, expected: predates },
    storedCopyDamaged: { options: { codex: { copy: 'damaged' } }, expected: codexHeld('its stored workflow version could not be verified') },
    bindingMissing: { options: { codex: { binding: 'missing' } }, expected: codexHeld(CODEX_NOT_BOUND) },
    bindingForAnotherWorkflow: { options: { codex: { binding: 'other-workflow' } }, expected: codexHeld(CODEX_NOT_BOUND) },
    launchCardDiffers: { options: { codex: { launchCard: 9 } }, expected: codexHeld(CODEX_NOT_BOUND) },
    processProofThrows: { options: { codex: {}, prove: refusedProof }, expected: codexHeld(CODEX_NOT_BOUND) },
    witnessMissing: { options: { codex: { witness: 'missing' } }, expected: codexHeld(CODEX_WITNESS) },
    witnessForAnotherThread: { options: { codex: { witness: 'other-thread' } }, expected: codexHeld(CODEX_WITNESS) },
    witnessSymlink: { options: { codex: { witness: 'symlink' } }, expected: codexHeld(CODEX_WITNESS) },
    witnessFolderOpenToOthers: { options: { codex: { witness: 'open-folder' } }, expected: codexHeld(CODEX_WITNESS) },
    // The job works in the same folder, which is then registered for card 9 and not for its own card.
    noRegisteredWorktree: { options: { codex: {}, worktree: 'other-card' }, expected: codexHeld(CODEX_NOT_SETTLED) },
    environNamesAnotherRoot: { options: { codex: {}, environ: 'other-root' }, expected: codexHeld(CODEX_NOT_BOUND) },
    // existing behaviour: only Linux settles a Codex job.
    macOS: { options: { codex: {}, platform: 'darwin' }, expected: codexHeld('Codex jobs hold the root in this release') },
  });
});

// new behaviour: a process at the root holds it unless it is exactly one of the two helpers, started by Codex, childless,
// unaltered and with no file open in the root. existing behaviour: an image only others can write, and the root itself held
// open, hold too. Recurring cost: 13 settled follow-main fixtures in process, no network.
test('ANTI-REGRESSION: 607 only an exact, childless, passive Codex helper of the proven process may stay at the root', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const extraPid = 4120;
  const shell = { exe: '/usr/bin/bash', argv: ['/usr/bin/bash'] };
  const renamed = `${NODE_REPL}-next`;
  const elsewhere = '/usr/lib/other/bin/codex-code-mode-host';
  /** @type {Record<string, NonNullable<NonNullable<Parameters<typeof settledJobFollow>[1]>['codex']>['processes']>} */
  const rows = {
    shellAtRoot: () => [{ pid: extraPid, ...shell }],
    renamedImage: () => [{ pid: NODE_REPL_PID, exe: renamed, argv: [renamed] }],
    userOwnedImage: () => [{ pid: NODE_REPL_PID, uid: 1000 }],
    groupWritableImage: () => [{ pid: NODE_REPL_PID, mode: 0o100775 }],
    otherWritableImage: () => [{ pid: NODE_REPL_PID, mode: 0o100757 }],
    extraArgument: () => [{ pid: NODE_REPL_PID, argv: [NODE_REPL, '--require-browser-access', '--extra'] }],
    helperWithChildInWorktree: ({ worktree }) => [{ pid: extraPid, parent: NODE_REPL_PID, cwd: worktree, ...shell }],
    // The tool shell is Codex's own child and works in the worktree.
    helperUnderShellInWorktree: () => [{ pid: NODE_REPL_PID, parent: 4101 }],
    codeModeHostFromAnotherFolder: () => [{ pid: CODE_MODE_HOST_PID, exe: elsewhere, argv: [elsewhere, '--listen', 'grpc+stdio://'] }],
    helperInRootSubfolder: ({ launchRoot }) => [{ pid: NODE_REPL_PID, cwd: join(launchRoot, 'scripts') }],
    helperWithOpenRootFile: ({ launchRoot }) => [{ pid: NODE_REPL_PID, openFiles: ['/dev/null', join(launchRoot, 'notes.txt')] }],
    helperWithRootItselfOpen: ({ launchRoot }) => [{ pid: NODE_REPL_PID, openFiles: ['/dev/null', launchRoot] }],
  };
  await assertCodexFollows(t, Object.fromEntries(Object.entries(rows).map(([row, processes]) =>
    [row, { options: { codex: { processes } }, expected: codexHeld(CODEX_NOT_SETTLED) }])));
});

// new behaviour: what was proven before the process observation is proven again after it, and a helper is judged in both of
// its samples; a change leaves the update unavailable. existing behaviour: a binding rewritten after its first read, a helper
// or a tool in the worktree that closes a changed root file between its samples, and a helper whose open files cannot be
// read, leave it unavailable too. Recurring cost: eight settled follow-main fixtures in process, no network.
test('ANTI-REGRESSION: 607 a Codex proof or helper that changes during the observation leaves main untouched', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const unavailable = (stage) => ({ code: 1, tip: 'local',
    line: `Root update unavailable: terminal worktree activity could not be verified (stage: ${stage}).` });
  // The proof and the re-verifier it returned both throw once the process has gone.
  let gone = false;
  const verify = () => { if (gone) throw new Error('the proven Codex process has gone'); };
  await assertCodexFollows(t, {
    processProofFailsOnRecheck: { expected: unavailable('Codex job recheck'), options: {
      prove: () => { verify(); return verify; }, codex: { change: { at: 'observation', apply: () => { gone = true; } } } } },
    witnessReplaced: { expected: unavailable('Codex job recheck'), options: { codex: { change: { at: 'observation', apply: ({ witness }) => {
      const record = JSON.parse(readFileSync(witness, 'utf8'));
      writeFileSync(witness, `${JSON.stringify({ ...record, sessionId: '7c1e2a90-5b3d-4f6e-8a21-000000000000' })}\n`);
    } } } } },
    // Nothing else about a standalone job reads the binding's repository ID, so only comparing the whole record sees it.
    bindingReplaced: { expected: unavailable('Codex job recheck'), options: { codex: { change: { at: 'observation', apply: ({ binding }) => {
      const record = JSON.parse(readFileSync(binding, 'utf8'));
      writeFileSync(binding, JSON.stringify({ ...record, repositoryId: 'R_replaced' }));
    } } } } },
    helperOpensRootFile: { expected: unavailable('sample comparison'), options: { codex: { change: { at: 'between-samples', apply: ({ launchRoot, rows }) => {
      rows.find(({ pid }) => pid === NODE_REPL_PID)?.openFiles?.push(join(launchRoot, 'notes.txt'));
    } } } } },
    helperClosesRootFile: { expected: unavailable('sample comparison'), options: { codex: {
      processes: ({ launchRoot }) => [{ pid: NODE_REPL_PID, openFiles: ['/dev/null', join(launchRoot, 'notes.txt')] }],
      change: { at: 'between-samples', apply: ({ rows }) => { rows.find(({ pid }) => pid === NODE_REPL_PID)?.openFiles?.pop(); } } } } },
    // 4101 is the job's tool shell in the worktree, which the rooted-helper rules do not judge.
    toolClosesChangedRootFile: { expected: unavailable('sample comparison'), options: { codex: {
      processes: ({ launchRoot }) => [{ pid: 4101, openFiles: ['/dev/null', join(launchRoot, 'notes.txt')] }],
      change: { at: 'between-samples', apply: ({ rows }) => { rows.find(({ pid }) => pid === 4101)?.openFiles?.pop(); } } } } },
    descriptorUnreadable: { options: { codex: { processes: () => [{ pid: NODE_REPL_PID, openFilesError: 'EACCES' }] } }, expected: { code: 1, tip: 'local',
      line: `Root update unavailable: terminal worktree activity could not be verified (stage: working directories; terminal: t5; pid: ${NODE_REPL_PID}; errno: EACCES).` } },
  });
});

// new behaviour: a Codex contract that changes from local main to fetched main holds a standalone Codex pin, though fetched
// main restores the pin's own bytes: the job's registered hooks run from the root. Oracle: card #607's criterion 3, a hold
// "when a merge touches `CODEX_SHARED_CONTRACTS`". The control moves a Claude-only contract the same way. Recurring cost: two
// settled follow-main fixtures in process, no network.
test('ANTI-REGRESSION: 607 a Codex contract change from local main holds a standalone Codex pin that already equals fetched main', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const follow = async (path) => {
    const pinned = '{"hooks":{}}\n';
    const { code, line, tip } = await settledJobFollow(t, { runtime: 'codex',
      retained: { path, from: pinned, local: '{"hooks":{"Stop":[]}}\n', to: pinned } });
    return { code, tip, ...(code === 0 ? {} : { line }) };
  };
  assert.deepStrictEqual({ claudeOnly: await follow('.claude/settings.json'), codexContract: await follow('.codex/hooks.json') }, {
    claudeOnly: { code: 0, tip: 'fetched' },
    codexContract: { code: 7, tip: 'local',
      line: 'Root update held: retained job record t5 must drain before the workflow pin contract changes.' },
  });
});

// new behaviour: the product gate a Codex job's Stop hook runs from its launch root holds that root when the update removes
// it, changes only its mode or changes its content. Oracle: card #607's plan, repair row S2. The Home test in
// coordinator-home-follow.test.mjs shows the same change advancing a root the job was not launched at. Recurring cost: four
// settled follow-main fixtures in process, no network.
test('ANTI-REGRESSION: 607 a changed product gate holds the root its settled Codex job was launched at', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const expected = codexHeld('the update changes scripts/gates/stop, which its Stop hook runs from this root');
  await assertCodexFollows(t, {
    removed: { options: { codex: {}, gate: 'removed' }, expected },
    modeOnly: { options: { codex: {}, gate: 'mode' }, expected },
    content: { options: { codex: {}, gate: 'content' }, expected },
  });
});

// new behaviour: a settled Codex job's process that works in the worktree still holds the root while it has open a file there
// that the update changes, and not for a file of its worktree or a root file the update leaves alone; a path is compared as
// written. Oracle: card #607's criterion 2, "without exempting real root-checkout work". Recurring cost: four settled
// follow-main fixtures in process, no network.
test("ANTI-REGRESSION: 607 a settled Codex job's process with a file open that the update changes holds main", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  /** @param {(job: import('./coordinator-fixtures.mjs').CodexJobState) => string} held */
  const follow = async (held) => {
    // 4101 is the job's tool shell in the worktree; the update changes only notes.txt.
    const { code, line, tip } = await settledJobFollow(t, { codex: { processes: (job) => [{ pid: 4101, openFiles: ['/dev/null', held(job)] }] } });
    return { code, tip, ...(code === 0 ? {} : { line }) };
  };
  assert.deepStrictEqual({
    worktreeFile: await follow(({ worktree }) => join(worktree, 'notes.txt')),
    unchangedRootFile: await follow(({ launchRoot }) => join(launchRoot, 'scripts/lib/workflow-pin.mjs')),
    rootFileWithDeletedSuffix: await follow(({ launchRoot }) => `${join(launchRoot, 'notes.txt')} (deleted)`),
    changedRootFile: await follow(({ launchRoot }) => join(launchRoot, 'notes.txt')),
  }, {
    worktreeFile: { code: 0, tip: 'fetched' },
    unchangedRootFile: { code: 0, tip: 'fetched' },
    rootFileWithDeletedSuffix: { code: 0, tip: 'fetched' },
    changedRootFile: codexHeld(CODEX_NOT_SETTLED),
  });
});

// new behaviour: the Linux process reader reports the running image's own metadata, not that of the /proc link to it, and the
// path of every open file. Oracle: the image Node names as its own and a file this test holds open. Recurring cost: none.
test('607 the Linux process reader reports the owner, mode and open files of a running process', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  /** @type {Record<string, unknown>} */
  const module = await import('./coordinator.mjs');
  assert.equal(typeof module.openLinuxProcess, 'function', 'coordinator.mjs exports openLinuxProcess');
  const open = /** @type {(pid: number) => { imageStat: () => { uid: number, mode: number, file: boolean }, openFiles: () => string[], close: () => void }} */ (module.openLinuxProcess);
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'coordinator-open-files-')));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const path = join(folder, 'held.txt');
  const held = openSync(path, 'w');
  t.after(() => closeSync(held));
  const reader = open(process.pid);
  t.after(() => reader.close());
  const { uid, mode, file } = reader.imageStat();
  const image = statSync(process.execPath);
  assert.deepStrictEqual({ uid, permissions: mode & 0o7777, file }, { uid: image.uid, permissions: image.mode & 0o7777, file: true });
  assert.ok(reader.openFiles().includes(path), 'the open file is listed by its path');
});
