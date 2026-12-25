// herdr-queue-chief-home.test.mjs: which Herdr home Chief delegation accepts. Fixtures shared with the other Herdr queue test files are in herdr-queue-fixtures.mjs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
// Kept in each test file: the panel boundary scan forbids a shared module importing the panel.
import * as queueExports from '../../.agents/herdr/fabraik-queue/queue.mjs';
import { QUEUE, A, temporaryFolder, installRelease, releasedHome, approvalGit, repositoryWithJobs, CHIEF_WINDOW, HOUR_MS, openChiefWindow,
  SYNTHETIC_CREDENTIAL, homeRefusal, insideCheckout, NO_PANEL, realFolder, bytesUnder, plantStaleLock } from './herdr-queue-fixtures.mjs';

// --- Chief delegation: the wrong home ---
//
// Expectations from card #556's first acceptance criterion and its plan's frozen messages: every delegation command
// refuses a home inside a Git checkout, or with no installed queue panel, writing nothing.

const UNCHECKABLE = 'is not a folder that can be checked for a Git checkout';
const NOT_A_REAL_QUEUE_FOLDER = 'has a fabraik-queue that is not a real folder';

function realRepository(t) {
  const folder = realFolder(t);
  approvalGit(folder, 'init', '-q');
  return folder;
}

// Installs a release in `home`, with Chief's window open and a stale write lock.
function installOpenHome(home) {
  installRelease(home, [A]);
  openChiefWindow(join(home, 'fabraik-queue'));
  plantStaleLock(join(home, 'fabraik-queue'));
}

// Asserts that `delegate off` on the path `given` refuses it for `fault` and leaves every byte of `folder` as it was.
function refusesDelegateOff(row, { given, folder = given, fault }) {
  const before = bytesUnder(folder);
  assert.throws(() => queueExports.delegateOff({ home: given }), { message: homeRefusal(given, fault) }, row);
  assert.deepEqual(bytesUnder(folder), before, `${row}: nothing is written, opened or closed`);
}

// Asserts the same of the command line `run` against the home `home`.
async function refusedOnTheWire(row, home, fault, run) {
  const before = bytesUnder(home);
  const { status, stdout, stderr } = await run();
  assert.deepEqual({ status, stdout, stderr }, { status: 1, stdout: '', stderr: `queue: ${homeRefusal(home, fault)}\n` }, row);
  assert.deepEqual(bytesUnder(home), before, `${row}: nothing is written, opened or closed`);
}

// Runs `args` through the queue's own `main` in this process, reading what it prints as the command line would.
async function inProcess(t, args) {
  const printed = t.mock.method(console, 'error', () => {});
  const drawn = t.mock.method(console, 'log', () => {});
  const written = ({ mock }) => mock.calls.map(({ arguments: values }) => `${values.join(' ')}\n`).join('');
  try {
    const status = await queueExports.main(args);
    return { status, stdout: written(drawn), stderr: written(printed) };
  } finally {
    printed.mock.restore();
    drawn.mock.restore();
  }
}

// new behaviour
test('ANTI-REGRESSION: Chief delegation refuses a Herdr home inside a Git checkout, opening, closing and writing nothing', async (t) => {
  // A mode denies nothing on Windows or to root.
  const modesDeny = process.platform !== 'win32' && process.getuid?.() !== 0;
  const rows = {
    'a folder below a repository': () => {
      const repository = realRepository(t);
      const home = join(repository, 'herdr-app');
      installOpenHome(home);
      return { given: home, fault: insideCheckout(repository) };
    },
    'a link outside to a home inside a repository': () => {
      const repository = realRepository(t);
      const home = join(repository, 'herdr-app');
      installOpenHome(home);
      const link = join(realFolder(t), 'link');
      symlinkSync(home, link, 'junction');
      return { given: link, fault: insideCheckout(repository) };
    },
    'a link inside a repository to a home outside': () => {
      const repository = realRepository(t);
      const home = realFolder(t);
      installOpenHome(home);
      const link = join(repository, 'link');
      symlinkSync(home, link, 'junction');
      return { given: link, fault: insideCheckout(repository) };
    },
    ...(modesDeny && {
      'a home below a .git folder that cannot be looked into': () => {
        const repository = realRepository(t);
        const home = join(repository, 'herdr-app');
        installOpenHome(home);
        chmodSync(join(repository, '.git'), 0);
        return { given: home, fault: UNCHECKABLE, restore: () => chmodSync(join(repository, '.git'), 0o700) };
      },
    }),
    'a linked worktree whose fabraik-queue is a file': () => {
      const worktree = repositoryWithJobs(join(realFolder(t), 'main'), ['857'])['857'];
      writeFileSync(join(worktree, 'fabraik-queue'), 'not a folder\n');
      return { given: worktree, fault: insideCheckout(worktree) };
    },
  };
  for (const [row, make] of Object.entries(rows)) {
    const { restore, ...made } = make();
    try {
      refusesDelegateOff(row, made);
    } finally {
      restore?.();
    }
  }

  const checkout = realRepository(t);
  const until = new Date(Date.now() + 8 * HOUR_MS).toISOString();
  await refusedOnTheWire('delegate on on a checkout', checkout, insideCheckout(checkout),
    () => spawnSync(process.execPath, [QUEUE, 'delegate', 'on', 't3', until, '--home', checkout], { encoding: 'utf8' }));
  for (const verb of ['status', 'digest']) {
    await refusedOnTheWire(`delegate ${verb} on a checkout`, checkout, insideCheckout(checkout),
      () => inProcess(t, ['delegate', verb, '--home', checkout]));
  }
});

// new behaviour
test('ANTI-REGRESSION: Chief delegation refuses a Herdr home with no installed queue panel, opening, closing and writing nothing', async (t) => {
  // Each row damages an installed home with an open window, and returns any other path to give in its place.
  const rows = {
    'a panel file that is a folder': { fault: NO_PANEL, damage: (home) => {
      const panel = join(home, 'mods', 'fabraik-queue', 'main.js');
      rmSync(panel);
      mkdirSync(panel);
    } },
    'a machine record holding a credential, not JSON': { fault: NO_PANEL, damage: (home) => {
      writeFileSync(join(home, 'fabraik-queue', 'machine.json'), `${SYNTHETIC_CREDENTIAL} is not JSON`);
    } },
    'no panel folder': { fault: NO_PANEL, damage: (home) => rmSync(join(home, 'mods', 'fabraik-queue'), { recursive: true }) },
    'no machine record': { fault: NO_PANEL, damage: (home) => rmSync(join(home, 'fabraik-queue', 'machine.json')) },
    'a machine record with a null release': { fault: NO_PANEL, damage: (home) => installRelease(home, [A], { release: null }) },
    'a linked queue folder': { fault: NOT_A_REAL_QUEUE_FOLDER, damage: (home) => {
      const real = join(home, 'queue-real');
      renameSync(join(home, 'fabraik-queue'), real);
      symlinkSync(real, join(home, 'fabraik-queue'), 'junction');
    } },
    // Windows reads a path below a file as missing, so the panel check refuses it there.
    'a home that is a file': { fault: process.platform === 'win32' ? NO_PANEL : UNCHECKABLE, damage: (home) => join(home, 'fabraik-queue', 'machine.json') },
  };
  for (const [row, { fault, damage }] of Object.entries(rows)) {
    const home = realFolder(t);
    installOpenHome(home);
    refusesDelegateOff(row, { given: damage(home) ?? home, folder: home, fault });
  }

  const empty = realFolder(t);
  for (const args of [['off'], ['check', 't1']]) {
    await refusedOnTheWire(`delegate ${args[0]} on an empty folder`, empty, NO_PANEL,
      () => inProcess(t, ['delegate', ...args, '--home', empty]));
  }
});

// existing behaviour
test('delegation still runs on an installed Herdr home whose panel files differ from its release or that sits below an empty .git folder', (t) => {
  const edited = releasedHome(t, [A]);
  writeFileSync(join(edited.home, 'mods', 'fabraik-queue', 'main.js'), 'edited by hand\n');
  const parent = realpathSync(temporaryFolder(t, 'herdr-empty-git-'));
  mkdirSync(join(parent, '.git'));
  const below = { home: join(parent, 'herdr-app') };
  installRelease(below.home, [A]);
  const rows = { 'panel files edited by hand': edited, 'below an empty .git folder': below };
  for (const { home } of Object.values(rows)) openChiefWindow(join(home, 'fabraik-queue'));
  for (const [row, { home }] of Object.entries(rows)) {
    const closed = JSON.parse(String(queueExports.delegateOff({ home })));
    assert.deepEqual(closed, { on: false, window: CHIEF_WINDOW, closedAt: closed.closedAt }, `${row}: delegate off closes the window`);
    assert.equal(JSON.parse(readFileSync(join(home, 'fabraik-queue', 'delegation.json'), 'utf8')).state, 'off', `${row}: the record reads off`);
  }
});
