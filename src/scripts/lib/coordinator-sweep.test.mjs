// coordinator-sweep.test.mjs: the coordinator wake's sweep of finished jobs and the native retirement of their panes,
// checkouts and generations, run through scripts/coordinator.mjs with command doubles on PATH. Fixtures shared with
// coordinator.test.mjs are in coordinator-fixtures.mjs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, readlinkSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import * as coordinator from './coordinator.mjs';
import { wakeRetirement } from './herdr-cleanup.mjs';
import { gitEnvironment } from './factory-sync.mjs';
import { repairWorkflowSnapshot } from './workflow-pin.mjs';
import { SCRIPTS, COMMAND, OFF_LINUX, settingsText, space, SESSION, KEPT_SESSION, KEPT_RUN, RESUME_PROMPT, keptLabels, keptTerminal, pinGit,
  LANE_CONTRACT, pinnedRoot, pinMark, WORKFLOW_CAPABILITIES, SETTLED_CAPABILITIES, settledProcessOps, fixtureHolders, liveRecord, agyRecord,
  lockProbeCode, externalLockProbe, wireFixture, DELIVERY_REPO, READY, deliveryWorld, nodeProcessFixture, WIRE_COORDINATOR_GET, ENROLLED_OWNER,
  homeListing, projectFolder, writeHomeList, writeCoordinatedList, NO_TERMINALS, codexProcessProof,
  CAPTURED_RECORDS, capturedName, CAPTURED_CODEX_0177_IDLE,
  CAPTURED_HOOK_RECORDS, CAPTURED_KEPT, capturedShape, hookName } from './coordinator-fixtures.mjs';
import { interpretTerminal } from './board-claim.mjs';
/** @typedef {import('./coordinator-fixtures.mjs').SettledProcess} SettledProcess */

const WAKE_RECEIPT = '- 2026-12-03T10:13:43.514Z | job-cards | `["node","--test","scripts/lib/coordinator.test.mjs"]` | exit 0 | completed=2026-12-03T10:14:51.141Z | elapsedMs=67626.25972 | rerunReason=`null` | temp=empty | tests=unread | scope=root | head=b52a05635c722577f3b88e4786182737b665827f tree=dirty diff=6e4fc0cda26a1197';
const WAKE_REPORT = 'The fixture job delivered and verified its change.';
const WAKE_PARENT = 't99';
const wakeHash = (text) => createHash('sha256').update(text, 'utf8').digest('hex');
const wakeBytes = (path) => existsSync(path) ? readFileSync(path, 'utf8') : null;
const wakeCoordinatorTab = (id) => ({ id, name: 'Coordinator', terminals: [{ terminal: WAKE_PARENT, pane: `p-${WAKE_PARENT}` }] });

function wakeCoordinatorRecord(root) {
  const record = agyRecord('working');
  return { ...record, address: WAKE_PARENT, name: 'Coordinator', cwd: root, parent: null, created_ms: 1795089982000,
    foreground: { ...record.foreground, cwd: root, argv: ['agy'] } };
}

function wakeIdentity(path) {
  const { dev, ino, birthtimeNs } = lstatSync(path, { bigint: true });
  return { path, dev: String(dev), ino: String(ino), birthtimeNs: birthtimeNs > 0n ? String(birthtimeNs) : null };
}

// Only the external command boundaries are doubled. The checkout, branch and administration identities come from real Git.
// With `survivor`, the base commit holds the shared contracts and the settled-root-advance marker and its snapshot is the
// pin of every live job: each card of `merges`, in order, is a live Claude job done at the root whose squash merge
// `tips` records on top of the one before, not yet on main or the bare origin, and the survivor works in its worktree.
// With `homeLaunch`, the Home's fetched main enables Herdr and its list coordinates `enrolled`, whose clone is at the Home's
// projects/<enrolled>, records R_<enrolled> and keeps no settings or list of its own; each job terminal is launched at
// the Home, carries that ID in its fabraik.repository label, and its witness names the Home as its launch folder.
// `cloneFolder`, a path relative to the Home, moves that clone there before any job worktree is added, and the Home's list
// entry names it there with its repositoryId and `coordinated: true` unchanged. With `codexJob` and `homeLaunch` too, the
// selected Codex job works at the Home's worktrees/<enrolled>/job-<card> and its version 2 binding, kept under the Home,
// names the clone, its space, tab and the workflow label's commit.
function wakeSweepFixture(t, { local = [5], visible = local, stop = 'finished', foreground = 'claude', cascade = false,
  enrolled = '', addressPrefix = 't', lastTab = local[0] === 9, finished = false, codexJob = false, survivor = /** @type {number | undefined} */ (undefined), merges = /** @type {number[]} */ ([]),
  homeLaunch = false, cloneFolder = '', captured = /** @type {{ binding?: Record<string, unknown>, witness?: Record<string, unknown> } | undefined} */ (undefined) } = {}) {
  const { root: launchRoot, realGit, git, fake, calls, run } = wireFixture(t, {
    listing: () => ({ spaces: [] }), projects: enrolled ? [enrolled] : [], enrolled: homeLaunch, privateCommands: true,
  });
  const scratch = dirname(launchRoot);
  const placed = enrolled ? projectFolder(launchRoot, enrolled, homeLaunch) : launchRoot;
  const root = cloneFolder ? join(launchRoot, cloneFolder) : placed;
  if (cloneFolder) {
    mkdirSync(dirname(root), { recursive: true });
    renameSync(placed, root);
  }
  // The folder each job terminal is launched in.
  const launchFolder = homeLaunch ? launchRoot : root;
  const repository = enrolled ? `${ENROLLED_OWNER}/${enrolled}` : DELIVERY_REPO;
  const origin = `https://github.com/${repository}.git`;
  const spaceId = enrolled ? `sp-${enrolled}` : 'spproject1';
  const addressOf = (card) => `${addressPrefix}${card}`;
  const tabOf = (card) => enrolled ? `tb-${enrolled}-${card}` : `tbjob${card}`;
  const paneOf = (card) => `p-${addressOf(card)}`;
  const state = join(scratch, 'state');
  const temporary = join(scratch, 'tmp');
  const home = join(scratch, 'home');
  const codex = join(scratch, 'codex');
  for (const path of [state, temporary, home, codex]) mkdirSync(path, { mode: 0o700 });
  const folder = join(state, 'fabraik-lead', 'cleanup', wakeHash(root));
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const lock = join(folder, 'cleanup.lock');
  const bytes = (card) => ({
    checkpoint: join(folder, `card-${card}.json`),
    witness: join(folder, `witness-${generation(card)}.json`),
  });
  const generation = (card) => wakeHash(JSON.stringify([addressOf(card), 1795089982434 + card, WAKE_PARENT, launchFolder]));
  const inRoot = (...args) => git(root, ...args);
  const selected = local[0];
  const isCodex = (card) => codexJob && card === selected;
  const checkout = (card) => !isCodex(card) ? join(root, '.claude', 'worktrees', `job-${card}`)
    : homeLaunch ? join(launchRoot, 'worktrees', enrolled, `job-${card}`) : join(dirname(root), 'jobs', String(card));
  const branch = (card) => `job/${card}`;
  const reads = [[['api', 'user', '--jq', '.login'], 'octocat\n']];
  const pulls = new Map();
  const heads = new Map();
  const admins = new Map();
  const selectedAddress = addressOf(selected);
  const provider = `github.com/${repository}`;
  const issueRead = (card) => ['issue', 'view', String(card), '--repo', provider, '--json', 'state,stateReason'];
  const pullRead = (card) => ['pr', 'list', '--repo', provider, '--head', branch(card), '--state', 'merged', '--json',
    'url,number,state,headRefName,headRefOid,mergeCommit,isCrossRepository,baseRefName,mergedAt,body'];
  if (homeLaunch) {
    writeCoordinatedList(launchRoot, [enrolled], true);
    if (cloneFolder) {
      const list = join(launchRoot, '.agents', 'home-projects.json');
      const { projects } = JSON.parse(readFileSync(list, 'utf8'));
      writeFileSync(list, JSON.stringify({ projects: projects.map((entry) => ({ ...entry, path: root })) }));
    }
    writeFileSync(join(launchRoot, '.agents', 'factory-settings.json'), settingsText());
    git(launchRoot, 'add', '--', '.agents');
    git(launchRoot, 'commit', '-qm', 'enroll the fixture project');
    git(launchRoot, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  } else {
    writeCoordinatedList(root, []);
    writeFileSync(join(root, '.agents', 'factory-settings.json'), settingsText());
  }
  if (survivor) {
    for (const [path, text] of [['.claude/settings.json', '{"hooks":{}}\n'], ['scripts/lib/workflow-pin.mjs', '// pin\n'], [LANE_CONTRACT, '// lane\n'],
      [WORKFLOW_CAPABILITIES, SETTLED_CAPABILITIES]]) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    // A project ignores its job worktrees, so the root checkout stays clean while they exist.
    writeFileSync(join(root, '.git', 'info', 'exclude'), '/.claude/worktrees/\n');
  }
  if (!homeLaunch) {
    inRoot('add', '--', ...(survivor ? ['.'] : ['.agents']));
    inRoot('commit', '-qm', 'fixture main settings');
  }
  if (survivor) repairWorkflowSnapshot({ cwd: root, commit: inRoot('rev-parse', 'main') });
  const tips = new Map();
  let mergeTip = inRoot('rev-parse', 'main');
  for (const card of local) {
    const worktree = checkout(card);
    const name = branch(card);
    inRoot('worktree', 'add', '-q', ...(card === 8 ? ['--detach'] : ['-b', name]), worktree, merges.includes(card) ? mergeTip : 'main');
    if (merges.includes(card)) {
      writeFileSync(join(worktree, `delivered-${card}.txt`), 'The job change.\n');
      git(worktree, 'add', '--', `delivered-${card}.txt`);
      git(worktree, 'commit', '-qm', 'job change before squash');
      const head = git(worktree, 'rev-parse', 'HEAD');
      mergeTip = inRoot('commit-tree', `${head}^{tree}`, '-p', mergeTip, '-m', 'delivery squash');
      tips.set(card, mergeTip);
      const number = card === 5 ? 40 : 40 + card;
      pulls.set(card, [{ url: `https://github.com/${repository}/pull/${number}`, number, state: 'MERGED',
        headRefName: name, headRefOid: head, mergeCommit: { oid: mergeTip }, isCrossRepository: false, baseRefName: 'main',
        mergedAt: '2026-12-03T10:16:00Z', body: `## Verification\n\n${WAKE_RECEIPT}\n` }]);
    } else if (card === 5 || card === 8) {
      writeFileSync(join(worktree, 'delivered.txt'), 'The job change.\n');
      git(worktree, 'add', '--', 'delivered.txt');
      git(worktree, 'commit', '-qm', 'job change before squash');
      const head = git(worktree, 'rev-parse', 'HEAD');
      inRoot('merge', '--squash', head);
      inRoot('commit', '-qm', 'delivery squash');
      const merged = inRoot('rev-parse', 'main');
      assert.equal(inRoot('rev-parse', `${head}^{tree}`), inRoot('rev-parse', `${merged}^{tree}`));
      assert.equal(inRoot('rev-parse', `${head}^`), inRoot('rev-parse', `${merged}^`));
      assert.notEqual(head, merged);
      const number = card === 5 ? 40 : 48;
      pulls.set(card, [{ url: `https://github.com/${repository}/pull/${number}`, number, state: 'MERGED',
        headRefName: name, headRefOid: head, mergeCommit: { oid: merged }, isCrossRepository: false, baseRefName: 'main',
        mergedAt: '2026-12-03T10:16:00Z', body: `## Verification\n\n${WAKE_RECEIPT}\n` }]);
    }
    if (card === 8) inRoot('worktree', 'lock', worktree, '--reason', 'retained fixture checkout');
    if (card === 9) {
      git(worktree, 'commit', '--allow-empty', '-qm', `Deliver the job\n\n${WAKE_RECEIPT}\nPushed checks: npm run lint\n\nCloses #9`);
      inRoot('merge', '--ff-only', name);
    }
    heads.set(card, git(worktree, 'rev-parse', 'HEAD'));
    admins.set(card, git(worktree, 'rev-parse', '--absolute-git-dir'));
  }
  for (const card of visible) {
    reads.push([issueRead(card), JSON.stringify(card === 7 || card === survivor || !local.includes(card)
      ? { state: 'OPEN', stateReason: 'REOPENED' } : { state: 'CLOSED', stateReason: 'COMPLETED' })],
    [pullRead(card), JSON.stringify(pulls.get(card) ?? [])]);
  }
  const bare = join(scratch, 'origin.git');
  inRoot('clone', '-q', '--bare', root, bare);
  if (!enrolled) inRoot('remote', 'add', 'origin', origin);
  const rewrite = ['-c', `url.${bare}.insteadOf=${origin}`];
  inRoot(...rewrite, 'fetch', '--no-prune', 'origin', 'main');
  const fetched = inRoot('rev-parse', 'refs/remotes/origin/main');
  assert.equal(fetched, inRoot('rev-parse', 'main'));
  assert.equal(inRoot('remote', 'get-url', 'origin'), origin);

  const records = Object.fromEntries(visible.map((card) => {
    const address = addressOf(card);
    const labels = { ...keptLabels(card), 'fabraik.workflow': fetched, 'fabraik.model': 'sonnet', 'fabraik.effort': 'high',
      'fabraik.space': spaceId, 'herdr.space': spaceId, 'herdr.tab': tabOf(card),
      ...(card === 7 ? { 'fabraik.stopped': 'limit' } : {}), ...(homeLaunch && { 'fabraik.repository': `R_${enrolled}` }) };
    const live = survivor ? merges.includes(card) || card === survivor : card === 5;
    const { record } = keptTerminal(address, card, live && !finished ? 'live' : 'finished', labels);
    if (isCodex(card)) {
      const { 'fabraik.session': _session, ...nativeLabels } = labels;
      Object.assign(record, { argv: ['codex'], labels: { ...nativeLabels, 'fabraik.runtime': 'codex' } });
    }
    Object.assign(record, { cwd: launchFolder, created_ms: 1795089982434 + card, parent: WAKE_PARENT,
      ...(enrolled && { name: `${enrolled}-job-${card}` }) });
    if (record.state === 'live' && survivor) {
      // Each live job has its own process and retains the launch mark of the base commit's snapshot.
      const pid = 3853800 + card;
      const program = ['claude', '--resume', KEPT_SESSION];
      Object.assign(record, { pid, argv: ['/usr/bin/env', `PRE_APPROVED_RUN_SESSION=${KEPT_RUN}`, `PRE_APPROVED_RUN_CARD=${card}`,
        'FABRAIK_COORDINATED_JOB=1', pinMark(root, fetched), 'ANTHROPIC_MODEL=sonnet', 'CLAUDE_CODE_EFFORT_LEVEL=high', 'claude',
        '--permission-mode', 'auto', '--resume', KEPT_SESSION, '--', RESUME_PROMPT(card)],
      foreground: { name: 'claude', pid, cwd: card === survivor ? checkout(card) : root, argv: program },
      status: { app: 'claude-code', state: card === survivor ? 'working' : 'done' } });
    } else if (record.state === 'live' && (foreground === 'claude' || foreground === 'active')) {
      const argv = ['claude', '--session-id', KEPT_SESSION];
      Object.assign(record, { argv: ['/usr/bin/env', ...argv], foreground: { name: 'claude', pid: record.pid, cwd: homeLaunch ? launchRoot : checkout(card), argv },
        status: { app: 'claude-code', state: foreground === 'active' ? 'working' : 'done' } });
    } else if (record.state === 'live' && 'foreground' in record) {
      record.foreground.cwd = checkout(card);
      if (foreground === 'unsafe-shell') record.foreground.argv.push('-c', 'fixture-command');
    }
    if (local.includes(card) && card !== 7) {
      const identity = { version: 1, root, card, terminalAddress: address, terminalCreatedMs: record.created_ms,
        parentAddress: WAKE_PARENT, runStart: KEPT_RUN };
      if (isCodex(card)) {
        const delivery = join(state, 'fabraik-lead', 'codex-delivery');
        mkdirSync(delivery, { mode: 0o700 });
        const fixtureBinding = homeLaunch ? { ...identity, version: 2, root: launchFolder, repositoryId: `R_${enrolled}`, threadId: SESSION,
          projectRoot: root, spaceId, tabId: tabOf(card), workflow: labels['fabraik.workflow'] } : { ...identity, repositoryId: 'R_1', threadId: SESSION };
        const binding = captured?.binding ? capturedShape(captured.binding, fixtureBinding, CAPTURED_KEPT) : fixtureBinding;
        const key = wakeHash(`${launchFolder}\0${address}`);
        writeFileSync(join(delivery, `bind-${key}.json`), `${JSON.stringify(binding)}\n`, { mode: 0o600 });
      }
      const fixtureWitness = { ...identity, origin: repository, launchFolder, runtime: isCodex(card) ? 'codex' : 'claude',
        sessionId: isCodex(card) ? SESSION : KEPT_SESSION,
        worktree: wakeIdentity(checkout(card)), gitAdmin: wakeIdentity(admins.get(card)) };
      const witness = captured?.witness ? capturedShape(captured.witness, fixtureWitness, CAPTURED_KEPT) : fixtureWitness;
      writeFileSync(bytes(card).witness, `${JSON.stringify(witness)}\n`, { mode: 0o600 });
    }
    return [address, record];
  }));
  const coordinatorTab = wakeCoordinatorTab('tb1');
  const shell = { ...liveRecord({ foregroundPid: 101 }), address: 't1', name: 'Shell', cwd: root, parent: null };
  const keeper = enrolled ? { id: `tb-${enrolled}-shell`, name: 'Shell', terminals: [{ terminal: 't1', pane: 'p-t1' }] } : coordinatorTab;
  const project = { ...space(spaceId, enrolled || 'project', [], null, root), tabs: [
    ...(lastTab ? [] : [keeper]),
    ...visible.map((card) => ({ id: tabOf(card), name: `job ${card}`, terminals: [{ terminal: addressOf(card), pane: paneOf(card) }] })),
  ] };
  const listings = { spaces: [project,
    ...(lastTab || enrolled ? [{ ...space('other', 'other', [], null, enrolled ? launchRoot : home), tabs: [coordinatorTab] }] : [])] };
  const native = join(scratch, 'native.json');
  const readNative = () => JSON.parse(readFileSync(native, 'utf8'));
  const writeNative = (next) => writeFileSync(native, JSON.stringify(next));
  writeNative({ listings, records: { [WAKE_PARENT]: wakeCoordinatorRecord(launchRoot), ...(enrolled && { t1: shell }), ...records },
    help: {}, behavior: {} });
  const replies = join(scratch, 'provider.json');
  const writeReplies = () => writeFileSync(replies, JSON.stringify(reads));
  writeReplies();
  const providerReply = (args, stdout) => {
    const index = reads.findIndex(([command]) => JSON.stringify(command) === JSON.stringify(args));
    if (index === -1) reads.push([args, stdout]);
    else reads[index] = [args, stdout];
    writeReplies();
  };
  const primary = bytes(selected);
  const observation = `
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const tool = require('node:path').basename(process.argv[1]);
const read = (path) => fs.existsSync(path) ? fs.readFileSync(path, 'utf8') : null;
const paths = ${JSON.stringify({ ...primary, worktree: checkout(selected), admin: admins.get(selected) })};
const publishReopenedIssue = () => {
  const providerFile = ${JSON.stringify(replies)};
  const reads = JSON.parse(fs.readFileSync(providerFile, 'utf8'));
  const issue = reads.find(([command]) => JSON.stringify(command) === ${JSON.stringify(JSON.stringify(issueRead(selected)))});
  issue[1] = JSON.stringify({ state: 'OPEN', stateReason: 'REOPENED' });
  fs.writeFileSync(providerFile, JSON.stringify(reads));
};
const snapshot = (probe) => {
  const observed = probe && spawnSync(process.execPath, ['--input-type=module', '-e', ${JSON.stringify(lockProbeCode(lock))}], { encoding: 'utf8' });
  return { checkpoint: read(paths.checkpoint), witness: read(paths.witness),
    checkout: fs.existsSync(paths.worktree), admin: fs.existsSync(paths.admin),
    ...(observed && { lock: observed.status === 0 ? observed.stdout.trim() : observed.stderr.trim() }) };
};
`;
  fake('git', observation + `
const command = args[0] === '-C' ? args.slice(2) : args;
const localEffect = command[0] === 'worktree' && command[1] === 'remove';
if (localEffect && !${JSON.stringify(local.map(checkout))}.includes(command.at(-1))) throw new Error('outside fixture worktree');
record({ tool, args, command, cwd: process.cwd(), ...(localEffect && { before: snapshot(command.at(-1) === paths.worktree) }) });
const forward = command[0] === 'fetch' ? [...${JSON.stringify(rewrite)}, ...args] : args;
const result = spawnSync(${JSON.stringify(realGit)}, forward, { input: fs.readFileSync(0), maxBuffer: 64 * 1024 * 1024 });
process.stdout.write(result.stdout);
process.stderr.write(result.stderr);
process.exit(result.status ?? 1);
`, false);
  fake('gh', `
const fs = require('node:fs');
const reads = JSON.parse(fs.readFileSync(${JSON.stringify(replies)}, 'utf8'));
const reply = reads.find(([command]) => JSON.stringify(command) === JSON.stringify(args));
let changed;
if (JSON.stringify(args) === ${JSON.stringify(JSON.stringify(issueRead(selected)))}) {
  const file = ${JSON.stringify(native)};
  const world = JSON.parse(fs.readFileSync(file, 'utf8'));
  const { backgroundReads, changeOnBackgroundIssueRead } = world.behavior;
  if (backgroundReads === 2 && changeOnBackgroundIssueRead) {
    const git = (...args) => require('node:child_process').execFileSync(${JSON.stringify(realGit)}, args,
      { cwd: ${JSON.stringify(checkout(selected))}, encoding: 'utf8' }).trim();
    const beforeHead = git('rev-parse', 'HEAD');
    if (changeOnBackgroundIssueRead === 'checkout') git('switch', '--quiet', '--detach', ${JSON.stringify(fetched)});
    else world.behavior.holderReplaced = true;
    delete world.behavior.changeOnBackgroundIssueRead;
    fs.writeFileSync(file, JSON.stringify(world));
    changed = { kind: changeOnBackgroundIssueRead, beforeHead, afterHead: git('rev-parse', 'HEAD') };
  }
}
record({ tool: 'gh', args, ...(args[0] === 'issue' && { issueReply: reply?.[1] }), ...(changed && { changed }) });
if (!reply || reply[1] === null) { process.stderr.write('unavailable fixture gh read'); process.exit(1); }
process.stdout.write(reply[1]);
`, false);
  const holderPid = join(scratch, 'delivery-holder');
  const signals = join(scratch, 'delivery-holder-signals');
  const backgroundHolder = (pid) => writeFileSync(holderPid, String(pid));
  const observeSignal = 'data:text/javascript,' + encodeURIComponent(`
import { appendFileSync, readFileSync } from 'node:fs';
if (process.argv[1] === ${JSON.stringify(COMMAND)}) {
  const kill = process.kill.bind(process);
  process.kill = (pid, signal) => {
    appendFileSync(${JSON.stringify(signals)}, JSON.stringify([pid, signal]) + '\\n');
    if (pid !== Number(readFileSync(${JSON.stringify(holderPid)}, 'utf8'))) throw new Error('signal outside the fixture holder');
    return kill(pid, signal);
  };
}
`);
  fake('ps', observation + `
const background = args.join(' ') === '-A -o pid=,ppid=,lstart=,args=';
if (!background && args.join(' ') !== '-ww -A -o pid= -o ppid= -o pgid= -o tpgid= -o tty= -o args=') process.exit(1);
const pid = Number(read(${JSON.stringify(holderPid)}));
if (!background || !pid) {
  record({ tool, args });
} else {
  const file = ${JSON.stringify(native)};
  const world = JSON.parse(fs.readFileSync(file, 'utf8'));
  const stopped = world.records[${JSON.stringify(selectedAddress)}].state === 'finished';
  const readNumber = (world.behavior.backgroundReads ?? 0) + 1;
  const reopened = stopped && readNumber === 2 && world.behavior.reopenOnBackgroundRead === true;
  if (reopened) publishReopenedIssue();
  world.behavior.backgroundReads = readNumber;
  fs.writeFileSync(file, JSON.stringify(world));
  const holder = fs.existsSync('/proc/' + pid + '/cwd');
  const started = world.behavior.holderReplaced ? 'Tue Dec 1 11:00:00 2026' : 'Tue Dec 1 10:00:00 2026';
  record({ tool, args, stopped, reopened, holder, readNumber, before: snapshot(false), ...(holder && { pid, started }) });
  if (holder) process.stdout.write(pid + ' 1 ' + started + ' node /fixture/scripts/merge-watch.mjs --hold-delivery\\n');
}
`, false);
  fake('lsof', `process.exit(JSON.stringify(args.slice(0, -1)) === '["-nP","-Fpcfn","-x","f","+D"]' && ${JSON.stringify(local.map(checkout))}.includes(args.at(-1)) ? 1 : 2);`);
  fake('cat', `if (args.length !== 1 || args[0] !== '/proc/self/mountinfo') process.exit(1);
process.stdout.write(require('node:fs').readFileSync(args[0]));`);
  const nativeCommands = observation + `
const file = ${JSON.stringify(native)};
const world = JSON.parse(fs.readFileSync(file, 'utf8'));
const { listings, records, rows = {}, help, behavior } = world;
const save = () => {
  const temporary = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify(world));
  fs.renameSync(temporary, file);
};
const reply = (value, before, reopened = false) => {
  record({ tool, args, value, before, ...(reopened && { reopened }) });
  process.stdout.write(JSON.stringify(value));
};
const refuse = (reason, before) => { record({ tool, args, before, reason }); process.stderr.write(reason); process.exit(1); };
const [verb, address, option, limit] = args;
const terminal = records[address];
const all = args.includes('--all');
const selected = ${JSON.stringify(selectedAddress)};
const inApp = listings.spaces.some(({ tabs }) => tabs.some(({ terminals }) => terminals.some(({ terminal }) => terminal === selected)));
const final = !inApp && !records[selected];
const reopenIssue = () => {
  publishReopenedIssue();
  delete behavior.reopenOnGet;
  save();
};
const secondRetirementRead = () => {
  behavior.retirementReads = (behavior.retirementReads ?? 0) + 1;
  save();
  return behavior.retirementReads === 2;
};
const finish = (record) => {
  delete record.foreground;
  Object.assign(record, { state: 'finished', status: null, reason: 'killed', signal: 1 });
};
if (tool === 'hc' && verb === 'ls' && args.includes('--json')) {
  if (all && records[selected] && behavior.stopReads !== undefined) {
    behavior.stopReads += 1;
    if (behavior.stopReads === 2 && behavior.stopReadback === 'replacement') {
      finish(records[selected]);
      // Keep the generation key so only the saved session identifies the replacement.
      records[selected].labels['fabraik.session'] = ${JSON.stringify(SESSION)};
    }
    if (behavior.stopReads === 3 && behavior.childAfterStop) {
      records[behavior.childAfterStop.address] = behavior.childAfterStop;
    }
    save();
  }
  const filters = args.filter((_, index) => args[index - 1] === '--label');
  const terminals = Object.values(records).filter(({ state, labels }) => (all || state === 'live') &&
    filters.every((filter) => Object.entries(labels ?? {}).some(([key, value]) => key + '=' + value === filter))
  ).map(({ address, name, cwd, parent, state, created_ms }) => state === 'live' && rows[address] ? rows[address] : { address, name, cwd, parent, state, created_ms });
  const hidden = all ? Number(behavior.coreIncomplete === 'always' || (final && behavior.coreIncomplete === 'final')
    || (behavior.stopReadback === 'incomplete' && behavior.stopReads === 2))
    : Object.values(records).filter(({ state }) => state === 'finished').length;
  reply({ hidden_finished: hidden, machines: [], terminals }, snapshot(all && final));
} else if (tool === 'hc' && verb === 'get' && option === '--json' && args.length === 3 && terminal) {
  // The first matching read is setup or readback. The second is the inspection that authorizes the next effect.
  const retirementRead = behavior.reopenOnGet === 'before-pane' && inApp || behavior.reopenOnGet === 'before-record' && !inApp;
  const reopen = address === selected && (behavior.reopenOnGet === 'first-save' ||
    (behavior.reopenOnGet === 'before-stop' && behavior.reportRead) || (retirementRead && secondRetirementRead()));
  if (reopen) reopenIssue();
  if (address === selected && behavior.stopReads === 2 && ['settled', 'late-descendant'].includes(behavior.stopReadback)) {
    finish(terminal);
    save();
  }
  reply(terminal, reopen ? snapshot(false) : undefined, reopen);
} else if (tool === 'hc' && verb === 'read' && terminal && option === '--lines' && (limit === '5' || limit === '40')) {
  if (address === selected && limit === '40' && behavior.reopenOnGet === 'before-stop') {
    behavior.reportRead = true;
    save();
  }
  if (address === selected && limit === '40' && behavior.childAtReport) {
    finish(terminal);
    records[behavior.childAtReport.address] = behavior.childAtReport;
    save();
  }
  record({ tool, args });
  process.stdout.write(address === 't5' ? ${JSON.stringify(`${WAKE_REPORT}\nCard 5 merged.\n`)} : '');
} else if (tool === 'hc' && verb === 'kill' && args.length === 2 && terminal) {
  const before = snapshot(address === 't5');
  const stop = ${JSON.stringify(stop)};
  if (stop === 'error') refuse('native stop failed', before);
  const prior = { ...terminal };
  if (address === selected && behavior.stopReadback) {
    behavior.stopReads = 0;
    for (const space of listings.spaces) {
      space.tabs = space.tabs.filter(({ terminals }) => !terminals.some(({ terminal }) => terminal === address));
    }
    if (behavior.stopReadback === 'immediate') finish(terminal);
    save();
  } else if (stop !== 'still-live') {
    finish(terminal);
    if (stop === 'replacement') terminal.created_ms += 1;
    save();
  }
  // The acknowledgement always claims the original stop. Readback proves what the stop actually did.
  reply({ ...prior, state: 'finished' }, before);
} else if (tool === 'herdr-app' && verb === 'ls' && args.length === 1) {
  const reopen = behavior.reopenOnGet === 'before-clear' && final && secondRetirementRead();
  if (reopen) reopenIssue();
  if (behavior.appIncomplete) {
    const incomplete = structuredClone(listings);
    delete incomplete.spaces[0].tabs[0].terminals;
    reply(incomplete, snapshot(final));
  } else reply(listings, snapshot(final), reopen);
} else if (tool === 'herdr-app' && verb === 'do' && address === 'pane.close' && args.length === 3) {
  const { pane } = JSON.parse(option);
  const before = snapshot(pane === 'p-' + selected);
  const space = listings.spaces.find(({ tabs }) => tabs.some(({ terminals }) => terminals.some((entry) => entry.pane === pane)));
  const tab = space?.tabs.find(({ terminals }) => terminals.some((entry) => entry.pane === pane));
  if (!tab || space.tabs.length === 1 || (behavior.close ?? (pane === 'p-t6' ? 'error' : 'pane')) === 'error') {
    refuse('native pane close failed', before);
  }
  if (behavior.close !== 'noop') {
    const removed = tab.terminals.find((entry) => entry.pane === pane).terminal;
    tab.terminals = tab.terminals.filter((entry) => entry.pane !== pane);
    if (!tab.terminals.length && !help[tab.id]) space.tabs = space.tabs.filter(({ id }) => id !== tab.id);
    if (${cascade} || behavior.close === 'both') delete records[removed];
    save();
  }
  reply({}, before);
} else if (tool === 'herdr-app' && verb === 'do' && address === 'tab.close' && option === '--id' && args.length === 4) {
  const before = snapshot(false);
  const space = listings.spaces.find(({ tabs }) => tabs.some(({ id }) => id === limit));
  if (!space || space.tabs.length === 1) refuse('native tab close failed', before);
  const tab = space.tabs.find(({ id }) => id === limit);
  for (const { terminal } of tab.terminals) delete records[terminal];
  delete help[limit];
  space.tabs = space.tabs.filter(({ id }) => id !== limit);
  save();
  reply({}, before);
} else if (tool === 'hc' && verb === 'rm' && args.length === 2 && terminal) {
  const before = snapshot(false);
  if (behavior.remove === 'error') refuse('native record removal failed', before);
  if (behavior.remove !== 'noop') {
    delete records[address];
    save();
  }
  reply({}, before);
} else refuse('unexpected private native command');
`;
  for (const name of ['hc', 'herdr-app']) fake(name, nativeCommands, false);

  const original = new Map(local.map((card) => [card, wakeBytes(bytes(card).witness)]));
  const targets = (card) => ({
    checkout: existsSync(checkout(card)), admin: admins.has(card) && existsSync(admins.get(card)),
    registered: inRoot('worktree', 'list', '--porcelain').split('\n').includes(`worktree ${checkout(card)}`),
    branch: inRoot('for-each-ref', '--format=%(objectname)', `refs/heads/${branch(card)}`),
  });
  const before = new Map(visible.map((card) => [card, targets(card)]));
  const effect = (args = ['sweep'], command = COMMAND, env = {}) => {
    const first = calls().length;
    const result = run(args, { HC_TERMINAL_ID: WAKE_PARENT, HOME: home, USERPROFILE: home, CODEX_HOME: codex, XDG_STATE_HOME: state,
      XDG_CONFIG_HOME: join(scratch, 'config'), XDG_CACHE_HOME: join(scratch, 'cache'),
      TMPDIR: temporary, TMP: temporary, TEMP: temporary,
      ...(existsSync(holderPid) && { NODE_OPTIONS: `--import=${observeSignal}` }), ...env }, launchRoot, command, 60_000);
    const trace = calls().slice(first);
    const said = result.stdout + result.stderr;
    const writes = trace.filter(({ tool, args }) => (tool === 'hc' && !['get', 'ls', 'read'].includes(args[0]))
      || (tool === 'herdr-app' && args[0] !== 'ls'));
    return { result, said, trace, writes: writes.map(({ tool, args }) => [tool, ...args]),
      after: readNative() };
  };
  return { root, launchRoot, checkout, fetched, heads, pulls, tips, bare, coordinates: { lock, generation, bytes }, original, records, before,
    issueRead, pullRead, providerReply, targets, effect, inRoot, git, readNative, writeNative, spaceId, tabOf, paneOf, addressOf,
    backgroundHolder, signals: () => (wakeBytes(signals) ?? '').split('\n').filter(Boolean).map((line) => JSON.parse(line)) };
}

// new behaviour: a wake sweeps the job its merge finished, then follow-main advances root past the settled surviving job,
// whose delivery still verifies its pin against the advanced root
test('two parallel pinned jobs: each merge\'s sweep then follow-main advances root on the same wake, and the surviving job delivers', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const [first, second, survivor] = [5, 3, 4];
  const f = wakeSweepFixture(t, { local: [first, second, survivor], merges: [first, second], survivor });
  const pin = f.fetched;
  const bin = join(dirname(f.launchRoot), 'bin');
  const native = (tool) => async (args) => {
    const done = spawnSync(join(bin, tool), args, { encoding: 'utf8' });
    return { code: done.status ?? 1, stdout: done.stdout, stderr: done.stderr };
  };
  const herdrApp = native('herdr-app');
  const [holderPid, coordinatorPid, callerPid] = [80, 100, 102];
  const socket = '/tmp/fixture-herdr.sock';
  const hc = async (args) => (args.join(' ') === 'server status --json' ? fixtureHolders(holderPid) : native('hc')(args));
  const git = (args) => execFileSync('git', args, { cwd: f.root, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' });
  const origin = f.inRoot('remote', 'get-url', 'origin');
  // The second merge's job is started only after the first wake, as its card merges on the second.
  const world = f.readNative();
  const secondRecord = world.records[f.addressOf(second)];
  const [space] = world.listings.spaces;
  const secondTab = space.tabs.find(({ id }) => id === f.tabOf(second));
  delete world.records[f.addressOf(second)];
  space.tabs = space.tabs.filter((tab) => tab !== secondTab);
  f.writeNative(world);
  f.providerReply(f.issueRead(second), JSON.stringify({ state: 'OPEN', stateReason: 'REOPENED' }));
  f.providerReply(f.pullRead(second), '[]');

  // One wake: the card's merge reaches the origin, root fetches, the sweep runs, then follow-main runs over the Linux
  // process table, where the Coordinator and the surviving job are the only terminals.
  const wake = async (card) => {
    f.inRoot('push', '-q', f.bare, `${f.tips.get(card)}:refs/heads/main`);
    f.inRoot('-c', `url.${f.bare}.insteadOf=${origin}`, 'fetch', '-q', '--no-prune', 'origin', 'main');
    const swept = f.effect(['sweep']);
    const localOid = f.inRoot('rev-parse', 'refs/heads/main');
    const fetchedOid = f.inRoot('rev-parse', 'refs/remotes/origin/main');
    const { records } = f.readNative();
    const job = records[f.addressOf(survivor)];
    // The merged job keeps its process at the root until its sweep retires its record, so a follow-main run ahead of the
    // sweep finds it live and unsettled.
    const merged = records[f.addressOf(card)];
    /** @type {SettledProcess[]} */
    const rows = [
      { pid: holderPid, parent: 1, group: holderPid, fg: -1, tty: '?', session: holderPid, device: 0, tick: 100, time: '09:59:59' },
      { pid: coordinatorPid, parent: holderPid, group: coordinatorPid, fg: coordinatorPid, tty: 'pts/5',
        session: coordinatorPid, device: 34821, tick: 200, time: '10:00:00', address: WAKE_PARENT },
      { pid: callerPid, parent: coordinatorPid, group: callerPid, fg: -1, tty: '?', session: callerPid, device: 0, tick: 300, time: '10:00:01' },
      { pid: job.pid, parent: holderPid, group: job.pid, fg: job.pid, tty: 'pts/7', session: job.pid, device: 34823, tick: 200,
        time: '10:00:00', address: job.address, cwd: f.checkout(survivor), exe: '/usr/local/bin/claude', workflow: pinnedRoot(f.root, pin) },
      ...(merged ? [{ pid: merged.pid, parent: holderPid, group: merged.pid, fg: merged.pid, tty: 'pts/6', session: merged.pid, device: 34822,
        tick: 200, time: '10:00:00', address: merged.address, cwd: f.root, exe: '/usr/local/bin/claude', workflow: pinnedRoot(f.root, pin) }] : []),
    ];
    const lines = [];
    const code = await Reflect.get(coordinator, 'followMain')({
      root: f.root, herdrApp, hc, parent: WAKE_PARENT, capLock: (work) => work(), git, print: (line) => lines.push(line),
      platform: 'linux', localOid, fetchedOid, manualProcessOps: settledProcessOps({ rows, socket, callerPid }),
    });
    const tip = f.inRoot('rev-parse', 'refs/heads/main');
    return {
      observed: { mergedJobRetired: !(f.addressOf(card) in f.readNative().records), followMain: code,
        root: tip === f.tips.get(card) ? 'merge tip' : tip === pin ? 'base' : tip },
      report: `wake #${card}: sweep ${swept.result.status}: ${swept.said.trim()}\nfollow-main: ${lines.join(' | ')}`,
    };
  };

  const firstWake = await wake(first);
  const restored = f.readNative();
  restored.records[f.addressOf(second)] = secondRecord;
  restored.listings.spaces[0].tabs.push(secondTab);
  f.writeNative(restored);
  f.providerReply(f.issueRead(second), JSON.stringify({ state: 'CLOSED', stateReason: 'COMPLETED' }));
  f.providerReply(f.pullRead(second), JSON.stringify(f.pulls.get(second)));
  const secondWake = await wake(second);

  // The surviving job's readiness route runs from its worktree with its pinned launch mark against this root.
  const delivery = deliveryWorld(t);
  const job = delivery.job(survivor);
  const worktree = f.checkout(survivor);
  Object.assign(job.terminal, { cwd: f.root, foreground: { name: 'claude', cwd: worktree } });
  job.terminal.labels['fabraik.workflow'] = pin;
  const operation = job.go(READY, { root: f.root, cwd: worktree,
    gitExec: (args) => execFileSync('git', args, { cwd: worktree, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' }),
    env: { HC_TERMINAL_ID: job.address, FABRAIK_COORDINATED_JOB: '1', FABRAIK_WORKFLOW_ROOT: pinnedRoot(f.root, pin) } });
  await delivery.observed(() => operation.done || delivery.sleeping(job));
  if (!operation.done) delivery.tick(1_000);
  const readiness = { status: await operation.result, reason: job.output.at(-1) };

  assert.deepStrictEqual({ firstWake: firstWake.observed, secondWake: secondWake.observed, readiness }, {
    firstWake: { mergedJobRetired: true, followMain: 0, root: 'merge tip' },
    secondWake: { mergedJobRetired: true, followMain: 0, root: 'merge tip' },
    readiness: { status: 75, reason: 'Waiting for delivery readiness.' },
  }, [firstWake.report, secondWake.report, ...job.output].join('\n'));
});

// new behaviour
test('ANTI-REGRESSION: coordinator sweep --project refuses an enrolled clone with a file monitor before inventory or retirement', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const listing = (name, root) => {
    const [homeSpace, enrolledSpace] = homeListing(name, root).spaces;
    return { spaces: [{ ...homeSpace, tabs: [wakeCoordinatorTab('tbc')] },
      { ...enrolledSpace, tabs: enrolledSpace.tabs.map((tab) => ({ ...tab, terminals: [] })) }] };
  };
  const { root, calls, run, fake } = wireFixture(t, { listing, projects: ['enrolled'], useRealGit: true, recordGitCwd: true });
  const caller = wakeCoordinatorRecord(root);
  const { address, name, cwd, parent, state: terminalState, created_ms } = caller;
  const terminal = { address, name, cwd, parent, state: terminalState, created_ms };
  fake('hc', `
if (args[0] === 'ls' && args.includes('--json')) process.stdout.write(${JSON.stringify(JSON.stringify({
    hidden_finished: 0, machines: [], terminals: [terminal],
  }))});
if (args.join(':') === ${JSON.stringify(`get:${WAKE_PARENT}:--json`)}) process.stdout.write(${JSON.stringify(JSON.stringify(caller))});
`);
  writeHomeList(root);
  const scratch = dirname(root);
  const enrolled = join(scratch, 'enrolled');
  pinGit(enrolled, 'config', 'core.fsmonitor', join(scratch, 'file-monitor'));
  const home = join(scratch, 'home');
  const codexHome = join(scratch, 'codex');
  const state = join(scratch, 'state');
  const temporary = join(scratch, 'tmp');
  for (const path of [home, codexHome, state, temporary]) mkdirSync(path);

  const swept = run(['sweep', '--project', 'enrolled'], { HC_TERMINAL_ID: WAKE_PARENT, HOME: home, CODEX_HOME: codexHome,
    XDG_STATE_HOME: state, TMPDIR: temporary, TMP: temporary, TEMP: temporary, GIT_ALLOW_PROTOCOL: 'file', GIT_CONFIG_NOSYSTEM: '1' });
  const trace = calls();
  const said = swept.stdout + swept.stderr;
  assert.equal(swept.status, 4, `${said.trim()}\nTool calls: ${JSON.stringify(trace)}`);
  assert.ok(said.split('\n').some((line) => line.includes(` ${enrolled}:`) && line.includes('git config --get core.fsmonitor is set')), said);
  const cloneGit = trace.filter(({ tool, args, cwd }) => tool === 'git' && args.reduce((folder, arg, index) =>
    arg === '-C' && args[index + 1] ? resolve(folder, args[index + 1]) : folder, cwd) === enrolled);
  assert.deepEqual(cloneGit.map(({ args }) => args[0] === '-C' ? args.slice(2) : args), [
    ['config', '--show-origin', '-z', '--get', 'core.hooksPath'],
    ['config', '--show-origin', '-z', '--get-regexp', '^hook\\.'],
    ['config', '--show-origin', '-z', '--get', 'core.fsmonitor'],
  ]);
  assert.deepEqual(trace.filter(({ tool }) => tool === 'gh'), [], 'no GitHub reads');
  assert.deepEqual(trace.filter(({ tool, args }) => (tool === 'hc' && !['ls', 'get'].includes(args[0])) ||
    (tool === 'herdr-app' && args[0] !== 'ls')), [], 'no Herdr retirement writes');
});

// new behaviour
test("ANTI-REGRESSION: coordinator sweep: a wake closes the tab and record of a swept job only, keeps an open card's stopped record, and a failed tab close keeps the record and exits 4", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  await t.test('the wake CLI and scoped CLI expose the sweep operation', (t) => {
    const { root, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'], hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS },
      privateCommands: true });
    writeHomeList(root);
    const scratch = dirname(root);
    const temporary = join(scratch, 'tmp');
    for (const path of [temporary, join(scratch, 'state'), join(scratch, 'codex')]) mkdirSync(path, { mode: 0o700 });
    const accepted = (args) => {
      const ran = run(args, { HC_TERMINAL_ID: 't0', XDG_STATE_HOME: join(scratch, 'state'), CODEX_HOME: join(scratch, 'codex'),
        TMPDIR: temporary, TMP: temporary, TEMP: temporary });
      assert.ifError(ran.error);
      return ran.status !== 2 && !ran.stderr.includes('usage:') ? 'accepted' : `exit ${ran.status}: ${ran.stderr.trim()}`;
    };
    assert.deepEqual({ exported: typeof Reflect.get(coordinator, 'sweepCoordinator'), sweep: accepted(['sweep']),
      project: accepted(['sweep', '--project', 'enrolled']) }, { exported: 'function', sweep: 'accepted', project: 'accepted' });
  });

  const summary = (jobs, counts, end = complete) => [`cleanup sweep: ${jobs} job(s): ${counts}; 0 outer folder(s)`, end];
  const complete = 'cleanup sweep: complete, 0 finished jobs left';
  const cleanupLines = (said) => said.split('\n').filter((line) => /^(sweep #|cleanup sweep:)/.test(line));
  const holds = (said) => said.split('\n').filter((line) => line.startsWith('sweep record '));
  const paneClose = (card) => ['herdr-app', 'do', 'pane.close', JSON.stringify({ pane: `p-t${card}` })];
  const kill = ['hc', 'kill', 't5'];
  const rm = ['hc', 'rm', 't5'];
  const absent = { checkout: false, admin: false, registered: false, branch: '' };
  const squashLine = (f) => `sweep #5 merged-pr: removed: ${f.checkout(5)}: merged pull request https://github.com/example/one/pull/40`;
  const sameArgs = (args, expected) => JSON.stringify(args) === JSON.stringify(expected);
  const commandIs = (...expected) => ({ tool, args }) => sameArgs([tool, ...args], expected);
  const appList = commandIs('herdr-app', 'ls');
  const coreList = commandIs('hc', 'ls', '--all', '--json');
  const paneVisible = ({ value }, card) => value.spaces.some(({ tabs }) => tabs.some(({ terminals }) =>
    terminals.some(({ terminal, pane }) => terminal === `t${card}` && pane === `p-t${card}`)));
  const listed = ({ value }, card) => value.terminals.find(({ address }) => address === `t${card}`);
  const surviving = (f, after, card) => {
    assert.deepEqual(after.records[`t${card}`], f.records[`t${card}`]);
    assert.ok(paneVisible({ value: after.listings }, card));
  };
  const checkpointFor5 = (f, before) => {
    assert.equal(before.witness, f.original.get(5));
    const original = JSON.parse(before.witness);
    assert.ok(before.checkpoint, 'the first effect can read the durable pending proof');
    const pending = JSON.parse(before.checkpoint);
    assert.deepEqual({ version: pending.version, root: pending.root, origin: pending.origin, card: pending.card,
      generation: pending.generation, placement: pending.placement, commits: pending.commits,
      worktree: pending.targets.worktree, gitAdmin: pending.targets.gitAdmin }, {
      version: 1, root: wakeIdentity(f.root), origin: DELIVERY_REPO, card: 5, generation: f.coordinates.generation(5),
      placement: { space: 'spproject1', tab: 'tbjob5', pane: 'p-t5' },
      commits: { head: f.heads.get(5), tip: f.heads.get(5), temporary: [] }, worktree: original.worktree, gitAdmin: original.gitAdmin,
    });
    const [pr] = f.pulls.get(5);
    assert.deepEqual(pending.selector, { cls: 'merged-pr', url: pr.url, number: 40, headRefName: 'job/5',
      headRefOid: f.heads.get(5), baseRefName: 'main', mergeCommit: pr.mergeCommit.oid, mergedAt: pr.mergedAt });
    assert.equal(before.lock, 'busy');
  };
  const removed5 = (f, { trace, after, said }, cascade) => {
    const at = (command, first = 0) => trace.findIndex((entry, index) => index >= first && command(entry));
    const killAt = at(commandIs(...kill));
    const localAt = at(({ tool, command }) => tool === 'git' && command[0] === 'worktree' && command[1] === 'remove' && command.at(-1) === f.checkout(5));
    const closeAt = at(commandIs(...paneClose(5)));
    const rmAt = at(commandIs(...rm));
    assert.ok(killAt >= 0 && killAt < localAt && localAt < closeAt, said);
    const get5 = commandIs('hc', 'get', 't5', '--json');
    const sameFinished = (entry) => get5(entry) && entry.value?.state === 'finished'
      && entry.value.created_ms === f.records.t5.created_ms && entry.value.parent === WAKE_PARENT && entry.value.cwd === f.root;
    assert.ok(trace.slice(killAt + 1, localAt).some(sameFinished), 'the same generation reads back finished before local cleanup');
    const report = commandIs('hc', 'read', 't5', '--lines', '40');
    assert.equal(trace.filter(report).length, 1);
    assert.ok(at(report) < killAt);
    assert.equal(said.split('\n').filter((line) => line.includes(WAKE_REPORT)).length, 1);
    for (const args of [f.issueRead(5), f.pullRead(5)]) {
      assert.ok(trace.slice(0, killAt).some(commandIs('gh', ...args)), `fresh provider proof before stop: ${args.join(' ')}`);
      assert.ok(trace.slice(localAt + 1, closeAt).some(commandIs('gh', ...args)), `fresh provider proof before retirement: ${args.join(' ')}`);
    }
    assert.ok(trace.slice(0, killAt).some(({ tool, command }) =>
      tool === 'git' && sameArgs(command, ['merge-base', '--is-ancestor', f.pulls.get(5)[0].mergeCommit.oid, f.fetched])));
    checkpointFor5(f, trace[killAt].before);
    assert.equal(trace[killAt].before.checkout, true);
    assert.equal(trace[killAt].before.admin, true);
    assert.deepEqual(trace[localAt].before, trace[killAt].before, 'the stopped job still has the original local proof and lock at first removal');
    const preClose = trace.slice(localAt + 1, closeAt);
    assert.ok(preClose.some((entry) => appList(entry) && paneVisible(entry, 5) && entry.before.checkout === false));
    assert.ok(preClose.some((entry) => coreList(entry) && listed(entry, 5)?.state === 'finished' && entry.before.admin === false));
    assert.deepEqual(trace[closeAt].before, { ...trace[killAt].before, checkout: false, admin: false });
    if (cascade) {
      assert.equal(rmAt, -1, 'the app removed both the pane and the terminal record');
    } else {
      assert.ok(closeAt < rmAt);
      const between = trace.slice(closeAt + 1, rmAt);
      assert.ok(between.some((entry) => appList(entry) && !paneVisible(entry, 5)));
      assert.ok(between.some((entry) => coreList(entry) && listed(entry, 5)?.created_ms === f.records.t5.created_ms));
      assert.ok(between.some(sameFinished), 'the remaining exact record is read before removal');
      assert.equal(trace[rmAt].before.checkpoint, trace[killAt].before.checkpoint);
    }
    const readbackStart = Math.max(closeAt, rmAt) + 1;
    const nextRemoval = at(({ tool, command }) => tool === 'git' && command[0] === 'worktree'
      && command[1] === 'remove' && command.at(-1) !== f.checkout(5), readbackStart);
    const readbacks = trace.slice(readbackStart, nextRemoval < 0 ? undefined : nextRemoval);
    for (const inventory of [
      readbacks.findLast((entry) => appList(entry) && !paneVisible(entry, 5)),
      readbacks.findLast((entry) => coreList(entry) && !listed(entry, 5) && entry.value.hidden_finished === 0),
    ]) {
      assert.ok(inventory, 'complete final inventory is absent');
      assert.deepEqual(inventory.before, trace[closeAt].before, 'final readback runs before clearance and under the same lock');
    }
    assert.deepEqual(f.targets(5), absent);
    assert.equal(after.records.t5, undefined);
    assert.equal(paneVisible({ value: after.listings }, 5), false);
    const { witness, checkpoint } = f.coordinates.bytes(5);
    assert.equal(wakeBytes(witness), null);
    assert.equal(wakeBytes(checkpoint), null);
    assert.equal(externalLockProbe(f.coordinates.lock), 'free');
  };

  await t.test('a real squash delivery stops, removes and retires only its exact generation', (t) => {
    const f = wakeSweepFixture(t, { local: [5, 6, 7], visible: [5, 6, 7, 8] });
    const observed = f.effect();
    const { result, said, writes, after, trace } = observed;
    assert.equal(result.status, 4, said);
    assert.deepEqual(writes, [kill, paneClose(5), rm, paneClose(6)], said);
    removed5(f, observed, false);
    assert.deepEqual(cleanupLines(said), [squashLine(f),
      `sweep #6 nothing-own: removed: ${f.checkout(6)}: no commits of its own outside fetched main`,
      `sweep #7 open: untouched: ${f.checkout(7)}: its card is open`,
      ...summary(3, '1 open, 1 merged-pr, 0 direct, 1 nothing-own, 0 unmerged, 0 unknown',
        'cleanup sweep: incomplete, 0 finished job(s) left; native cleanup held for 1 job(s): t6')]);
    assert.equal(holds(said).length, 1, said);
    assert.match(holds(said)[0], /^sweep record t6: held: \S/);
    assert.deepEqual(f.targets(6), absent);
    assert.deepEqual(f.targets(7), f.before.get(7));
    for (const card of [6, 7, 8]) surviving(f, after, card);
    assert.equal(after.records.t7.labels['fabraik.stopped'], 'limit');
    const rejected = trace.findIndex(commandIs(...paneClose(6)));
    assert.ok(trace.slice(rejected + 1).some((entry) => appList(entry) && paneVisible(entry, 6)));
    assert.ok(trace.slice(rejected + 1).some((entry) => coreList(entry) && listed(entry, 6)?.state === 'finished'));
    const proof6 = f.coordinates.bytes(6);
    assert.equal(wakeBytes(proof6.witness), f.original.get(6));
    assert.ok(wakeBytes(proof6.checkpoint));
  });

  await t.test('a restored interactive shell retires and the app cascade needs no record removal', (t) => {
    const f = wakeSweepFixture(t, { visible: [5, 8], foreground: 'shell', cascade: true });
    const observed = f.effect();
    const { result, said, writes, after } = observed;
    assert.equal(result.status, 0, said);
    assert.deepEqual(writes, [kill, paneClose(5)]);
    removed5(f, observed, true);
    assert.deepEqual(cleanupLines(said), [squashLine(f), ...summary(1, '0 open, 1 merged-pr, 0 direct, 0 nothing-own, 0 unmerged, 0 unknown')]);
    assert.deepEqual(holds(said), []);
    surviving(f, after, 8);
  });

  for (const [stop, reason] of [['error', 'failed stop'], ['still-live', 'stop acknowledgement without effect'], ['replacement', 'replacement at the same address']]) {
    await t.test(reason, (t) => {
      const f = wakeSweepFixture(t, { stop });
      const { result, said, writes, trace, after } = f.effect();
      assert.deepEqual(f.targets(5), f.before.get(5));
      assert.ok(paneVisible({ value: after.listings }, 5));
      assert.equal(trace.some(({ tool, before }) => tool === 'git' && before), false);
      assert.equal(result.status, 4, said);
      assert.equal(after.records.t5.created_ms, f.records.t5.created_ms + Number(stop === 'replacement'));
      assert.equal(after.records.t5.state, stop === 'replacement' ? 'finished' : 'live');
      assert.deepEqual(writes, [kill]);
      assert.ok(holds(said).some((line) => /^sweep record t5: held: \S/.test(line)), said);
      const first = trace.find(commandIs(...kill)).before;
      checkpointFor5(f, first);
      const { checkpoint, witness } = f.coordinates.bytes(5);
      assert.equal(wakeBytes(checkpoint), first.checkpoint);
      assert.equal(wakeBytes(witness), f.original.get(5));
      assert.equal(externalLockProbe(f.coordinates.lock), 'free');
    });
  }

  for (const foreground of ['active', 'unsafe-shell']) {
    await t.test(`the ${foreground} foreground keeps its checkout and pane`, (t) => {
      const f = wakeSweepFixture(t, { foreground });
      const { result, said, writes, after } = f.effect();
      assert.deepEqual(writes, []);
      assert.deepEqual(f.targets(5), f.before.get(5));
      surviving(f, after, 5);
      assert.equal(wakeBytes(f.coordinates.bytes(5).witness), f.original.get(5));
      assert.equal(result.status, 4, said);
      assert.ok(holds(said).some((line) => /^sweep record t5: held: \S/.test(line)), said);
    });
  }

  await t.test('a direct closure keeps the last tab and native record', (t) => {
    const f = wakeSweepFixture(t, { local: [9] });
    const { result, said, writes, after } = f.effect();
    assert.equal(result.status, 4, said);
    assert.deepEqual(writes, []);
    assert.deepEqual(f.targets(9), absent);
    surviving(f, after, 9);
    assert.deepEqual(cleanupLines(said), [`sweep #9 direct: removed: ${f.checkout(9)}: commit ${f.heads.get(9)} in fetched main`,
      ...summary(1, '0 open, 0 merged-pr, 1 direct, 0 nothing-own, 0 unmerged, 0 unknown',
        'cleanup sweep: incomplete, 0 finished job(s) left; native cleanup held for 1 job(s): t9')]);
    assert.equal(holds(said).length, 1, said);
    assert.match(holds(said)[0], /^sweep record t9: held: \S/);
    const { checkpoint, witness } = f.coordinates.bytes(9);
    assert.ok(wakeBytes(checkpoint));
    assert.equal(wakeBytes(witness), f.original.get(9));
  });

  await t.test('a locally retained checkout keeps its pane and record', (t) => {
    const f = wakeSweepFixture(t, { local: [8] });
    const { result, said, writes, after } = f.effect();
    assert.deepEqual(writes, []);
    assert.deepEqual(f.targets(8), f.before.get(8));
    surviving(f, after, 8);
    assert.equal(wakeBytes(f.coordinates.bytes(8).witness), f.original.get(8));
    assert.equal(result.status, 4, said);
    assert.deepEqual(cleanupLines(said), [`sweep #8 merged-pr: held: ${f.checkout(8)}: 1 target(s) retained`,
      ...summary(1, '0 open, 1 merged-pr, 0 direct, 0 nothing-own, 0 unmerged, 0 unknown', 'cleanup sweep: incomplete, 1 finished job(s) left; native cleanup held for 1 job(s): t8')]);
    assert.equal(holds(said).length, 1, said);
    assert.match(holds(said)[0], /^sweep record t8: held: \S/);
  });

  await t.test('two held native records are both named in the summary', (t) => {
    const f = wakeSweepFixture(t, { local: [5, 6, 7], visible: [5, 6, 7, 8], foreground: 'active' });
    const { result, said } = f.effect();
    assert.equal(result.status, 4, said);
    const held = holds(said);
    assert.equal(held.length, 2, said);
    assert.match(held[0], /^sweep record t5: held: \S/);
    assert.match(held[1], /^sweep record t6: held: \S/);
    assert.equal(cleanupLines(said).at(-1), 'cleanup sweep: incomplete, 1 finished job(s) left; native cleanup held for 2 job(s): t5, t6');
  });
});

// These inputs are the reviewed saved proof, assembled from the original files and commits before real local removal.
function wakePending(f, card) {
  const { checkpoint, witness } = f.coordinates.bytes(card);
  const original = JSON.parse(f.original.get(card));
  const branchLog = f.inRoot('rev-parse', '--path-format=absolute', '--git-path', `logs/refs/heads/job/${card}`);
  const commit = f.heads.get(card);
  const [pr] = f.pulls.get(card) ?? [];
  const selector = pr ? { cls: 'merged-pr', url: pr.url, number: pr.number, headRefName: `job/${card}`, headRefOid: commit,
    baseRefName: 'main', mergeCommit: pr.mergeCommit.oid, mergedAt: pr.mergedAt }
    : card === 9 ? { cls: 'direct', commit } : { cls: 'nothing-own' };
  const pending = { version: 1, root: wakeIdentity(f.root), origin: original.origin, card, generation: f.coordinates.generation(card),
    placement: { space: f.spaceId, tab: f.tabOf(card), pane: f.paneOf(card) },
    commits: { head: commit, tip: commit, temporary: [] }, selector,
    targets: { worktree: original.worktree, gitAdmin: original.gitAdmin,
      branch: { identity: wakeIdentity(branchLog), digest: wakeHash(readFileSync(branchLog, 'utf8')) }, paths: [] } };
  const bytes = `${JSON.stringify(pending)}\n`;
  writeFileSync(checkpoint, bytes, { mode: 0o600 });
  return { checkpoint, witness, bytes, original, branchLog, commit };
}

const wakeAbsent = { checkout: false, admin: false, registered: false, branch: '' };
const wakeClose = (pane) => ['herdr-app', 'do', 'pane.close', JSON.stringify({ pane })];
const wakeAppList = (entry) => JSON.stringify([entry.tool, ...entry.args]) === '["herdr-app","ls"]';
const wakeCoreList = (entry) => JSON.stringify([entry.tool, ...entry.args]) === '["hc","ls","--all","--json"]';
const wakeAppMembership = (listings) => listings.spaces.flatMap(({ tabs }) => tabs.flatMap(({ terminals }) => terminals));
const wakePane = (listings, address, pane) => wakeAppMembership(listings).some((entry) => entry.terminal === address && entry.pane === pane);
const wakeGitEffect = ({ tool, command }) => tool === 'git' && (
  command[0] === 'worktree' && command[1] === 'remove' || command[0] === 'branch' && ['-d', '-D', '--delete'].includes(command[1]));
const wakeSameArgs = (actual, expected) => JSON.stringify(actual) === JSON.stringify(expected);

function wakeOutcome(observed) {
  assert.ifError(observed.result.error);
  // On the job base the installed command rejects this operation before it can reach the external contracts.
  assert.notEqual(observed.result.status, 2, observed.said);
  return observed;
}

function wakeChangeNative(f, change) {
  const world = f.readNative();
  change(world);
  f.writeNative(world);
}

function wakeRemoveLocal(f, card) {
  f.inRoot('worktree', 'remove', f.checkout(card));
  f.inRoot('branch', '-D', '--', `job/${card}`);
  assert.deepEqual(f.targets(card), wakeAbsent);
}

function wakeProofBytes(proof) {
  return { checkpoint: wakeBytes(proof.checkpoint), witness: wakeBytes(proof.witness) };
}

const CODEX_STOP_WITNESS = { terminalAddress: 't5', parentAddress: 't99', runtime: 'codex', sessionId: '0f1e2d3c-4b5a-4968-8778-695a4b3c2d1e',
  root: '/fixture/home', worktree: { path: '/fixture/jobs/5' } };

// The sweep's stop step for `record`, run in process on the real stop rule with Herdr doubled. `proof` 'throws' makes the
// process proof fail and 'undefined' makes it return nothing; a returned re-verifier traces 'recheck' and, with `recheck`
// 'fails', throws as a changed process would. `trace` holds 'verify', each `hc` call's arguments and 'recheck' in order.
function codexStopHarness({ record, witness = CODEX_STOP_WITNESS, selector = { cls: 'merged-pr' }, proof = 'passes', recheck = 'holds' }) {
  /** @type {unknown[]} */
  const trace = [];
  /** @type {string[]} */
  const printed = [];
  const proven = codexProcessProof(proof === 'throws' ? 0 : Infinity);
  /** @param {{ native?: { address?: unknown }, thread?: unknown, codexHome?: unknown }} args */
  const prove = (args) => {
    const verify = proven.prove(args);
    if (proof === 'undefined') return undefined;
    return () => {
      trace.push('recheck');
      if (recheck === 'fails') throw new Error('the Codex job process, launch file or thread writer lock changed');
      verify();
    };
  };
  const killed = () => trace.some((entry) => Array.isArray(entry) && entry[0] === 'kill');
  const unreached = () => { throw new Error('the stop step reached a retirement effect'); };
  const retirement = wakeRetirement({
    wake: { liveStopAllowed: (raw, witness, selector) => coordinator.sweepStopAllowed(raw, witness, selector, prove), print: (line) => printed.push(line) },
    native: {
      hc: async (args) => {
        trace.push(args);
        return { code: 0, stdout: '', stderr: '' };
      },
      inspect: async () => killed()
        ? { raw: { ...record, state: 'finished' }, finished: true, terminals: [], placements: [], project: {} }
        : { place: {}, raw: record, terminals: [record], placements: [], project: {} },
    },
    checkpoint: { placement: {}, selector },
    witness,
    verifyBefore: () => trace.push('verify'),
    verifyAbsent: unreached,
    clear: unreached,
  });
  return { trace, printed, calls: proven.calls, beforeLocal: () => retirement.beforeLocal() };
}

// Card 5's job t5 as a sweep run sees it under the process `pid`, which the returned `env` makes the child read as a Codex
// process running the returned launch `argv`, with the writer lock on the binding's thread under `codexHome` held. The
// launch file's change time is served as t5's creation time, which a file written now is later than.
function codexProcessPreload(f, pid) {
  const scratch = dirname(f.launchRoot);
  const codexHome = join(scratch, 'codex');
  const program = join(scratch, 'codex-bin', 'codex');
  const lock = join(codexHome, 'thread-writer-locks', `${SESSION}.lock`);
  for (const folder of [dirname(program), dirname(lock)]) mkdirSync(folder, { recursive: true });
  writeFileSync(program, '', { mode: 0o755 });
  // Codex creates its lock and never writes it, so the lock's change time stays its birth time.
  closeSync(openSync(lock, 'wx'));
  const command = [program, '--no-daemon', '--enable', 'default_mode_request_user_input'];
  const preload = join(scratch, 'codex-process.cjs');
  writeFileSync(preload, `
const fs = require('node:fs');
const pid = ${pid};
const proc = '/proc/' + pid;
const [program, lock, created] = ${JSON.stringify([program, lock, f.records.t5.created_ms])};
const real = { readFileSync: fs.readFileSync, statSync: fs.statSync, lstatSync: fs.lstatSync };
const copy = (stats, fields) => Object.assign(Object.create(Object.getPrototypeOf(stats)), stats, fields);
const served = {
  readFileSync: {
    [proc + '/stat']: () => [pid + ' (codex)', 'S', 1, pid, 2, 1, pid, ...Array(13).fill(0), 123].join(' '),
    [proc + '/cmdline']: () => ${JSON.stringify(command)}.join('\\0') + '\\0',
    '/proc/locks': () => '2: FLOCK  ADVISORY  WRITE ' + pid + ' 00:20:' + real.lstatSync(lock).ino + ' 0 EOF\\n',
  },
  statSync: { [proc]: () => copy(real.statSync(program), { uid: process.getuid() }) },
  lstatSync: {
    [program]: (...args) => {
      const stats = real.lstatSync(program, ...args);
      return copy(stats, typeof stats.ctimeMs === 'bigint' ? { ctimeMs: BigInt(created), ctimeNs: BigInt(created) * 1000000n } : { ctimeMs: created });
    },
  },
};
for (const name of Object.keys(served)) {
  fs[name] = (path, ...args) => {
    const serve = served[name][path];
    if (!serve) return Reflect.apply(real[name], fs, [path, ...args]);
    const value = serve(...args);
    const encoding = typeof args[0] === 'string' ? args[0] : args[0]?.encoding;
    return name === 'readFileSync' && !encoding ? Buffer.from(value) : value;
  };
}
require('node:module').syncBuiltinESMExports();
`, { mode: 0o600 });
  const argv = ['/usr/bin/env', `PRE_APPROVED_RUN_SESSION=${KEPT_RUN}`, 'PRE_APPROVED_RUN_CARD=5', 'FABRAIK_COORDINATED_JOB=1',
    `CODEX_HOME=${codexHome}`, ...command];
  return { argv, codexHome, env: { NODE_OPTIONS: `--require ${JSON.stringify(preload)}` } };
}

// The no-foreground record of card 5's Codex job t5 in the launch form, its home in its `fabraik.codexhome` label.
const CODEX_STOP_HOME = '/fixture/codex-home';
const codexStopRecord = () => ({
  address: 't5', name: 'selected-job-5', state: 'live', keep: true, cwd: '/fixture/home', created_ms: 1795089982439, parent: 't99',
  pid: 4242, reason: null, foreground: null, status: { app: 'codex', state: 'idle' },
  argv: ['/usr/bin/env', `PRE_APPROVED_RUN_SESSION=${KEPT_RUN}`, 'PRE_APPROVED_RUN_CARD=5', 'FABRAIK_COORDINATED_JOB=1',
    `CODEX_HOME=${CODEX_STOP_HOME}`, '/fixture/codex-bin/codex', '--no-daemon', '--enable', 'default_mode_request_user_input'],
  labels: { 'fabraik.card': '5', 'fabraik.role': 'job', 'fabraik.runstart': KEPT_RUN, 'fabraik.runtime': 'codex',
    'fabraik.codexhome': CODEX_STOP_HOME },
});

// existing behaviour: card #445's admission keeps every live Codex tab Herdr shows with no foreground that is not a
// verified merged job's proven idle or done Codex. Oracle: the refusal line at herdr-cleanup.mjs's live stop check and the
// card's acceptance criterion 2. Recurring cost: in process, no subprocess.
test('445 sweep keeps and reports a live Codex tab Herdr shows with no foreground whose cleanup class, launch form, status, Codex home or process proof does not hold', async (t) => {
  const { 'fabraik.codexhome': _home, ...homeless } = codexStopRecord().labels;
  const rows = [
    { name: 'cleanup class nothing-own', selector: { cls: 'nothing-own' } },
    { name: 'argv[0] codex', record: { argv: ['codex', ...codexStopRecord().argv.slice(1)] } },
    { name: 'argv not an array', record: { argv: codexStopRecord().argv.join(' ') } },
    { name: 'status working', record: { status: { app: 'codex', state: 'working' } } },
    { name: 'status app claude-code', record: { status: { app: 'claude-code', state: 'idle' } } },
    { name: 'status null', record: { status: null } },
    { name: 'fabraik.codexhome absent', record: { labels: homeless } },
    { name: 'fabraik.codexhome empty', record: { labels: { ...homeless, 'fabraik.codexhome': '' } } },
    { name: 'witness runtime claude', witness: { ...CODEX_STOP_WITNESS, runtime: 'claude' } },
    { name: 'process proof throws', proof: 'throws' },
    { name: 'process proof returns nothing', proof: 'undefined' },
  ];
  for (const { name, record = {}, ...options } of rows) {
    await t.test(name, async () => {
      const harness = codexStopHarness({ record: { ...codexStopRecord(), ...record }, ...options });
      await assert.rejects(harness.beforeLocal(), { message: 'the live job has no verified idle or done runtime or restored shell' });
      assert.ok(!harness.trace.some((entry) => Array.isArray(entry) && entry[0] === 'kill'), JSON.stringify(harness.trace));
      assert.deepEqual(harness.printed, []);
    });
  }
});

// existing behaviour: card #445 keeps a merged Codex job's live tab whose persisted binding names another run, even with
// its process proven. Oracle: the binding comparison at herdr-cleanup.mjs's native generation read and the card's
// acceptance criterion 2. Recurring cost: one disposable Home fixture with real Git and native command doubles, one sweep
// with one preload file, no network.
test('445 ANTI-REGRESSION: coordinator sweep keeps and reports a merged enrolled Codex job Herdr shows with no foreground whose binding does not match', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const f = wakeSweepFixture(t, { local: [5], enrolled: 'selected', homeLaunch: true, codexJob: true });
  const preload = codexProcessPreload(f, 4242);
  wakeChangeNative(f, (world) => {
    const t5 = world.records.t5;
    Object.assign(t5, { argv: preload.argv, pid: 4242, status: { app: 'codex', state: 'idle' },
      labels: { ...t5.labels, 'fabraik.codexhome': preload.codexHome } });
    delete t5.foreground;
  });
  const bindingFile = join(dirname(f.launchRoot), 'state', 'fabraik-lead', 'codex-delivery', `bind-${wakeHash(`${f.launchRoot}\0t5`)}.json`);
  const binding = JSON.parse(readFileSync(bindingFile, 'utf8'));
  assert.equal(binding.runStart, KEPT_RUN);
  writeFileSync(bindingFile, `${JSON.stringify({ ...binding, runStart: '2026-11-05T12:00:00Z' })}\n`);

  const observed = wakeOutcome(f.effect(['sweep', '--project', 'selected'], COMMAND, preload.env));
  wakeHeld(observed, 't5');
  assert.ok(observed.said.split('\n').includes('sweep record t5: held: the native generation conflicts with the Codex binding'), observed.said);
  assert.ok(!observed.writes.some((write) => wakeSameArgs(write, ['hc', 'kill', 't5'])), observed.said);
});

// existing behaviour: card #445 keeps a merged Codex job's live idle tab that Herdr shows with no foreground when the real
// process proof does not hold, here because the binding thread's writer lock is absent.
// Oracle: the card's acceptance criterion 2 and the refusal line at herdr-cleanup.mjs's live stop check. Recurring cost: one
// disposable Home fixture with real Git and native command doubles, one sweep with one preload file, no network.
test("445 ANTI-REGRESSION: coordinator sweep keeps and reports a merged enrolled Codex job's live idle tab that Herdr shows with no foreground whose process does not prove the witnessed thread", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const f = wakeSweepFixture(t, { local: [5], enrolled: 'selected', homeLaunch: true, codexJob: true });
  const preload = codexProcessPreload(f, 4242);
  unlinkSync(join(preload.codexHome, 'thread-writer-locks', `${SESSION}.lock`));
  wakeChangeNative(f, (world) => {
    const t5 = world.records.t5;
    world.records.t5 = { ...CAPTURED_CODEX_0177_IDLE, address: t5.address, name: t5.name, parent: t5.parent, cwd: t5.cwd, created_ms: t5.created_ms,
      keep: t5.keep, argv: preload.argv, labels: { ...t5.labels, 'fabraik.codexhome': preload.codexHome } };
  });

  const observed = wakeOutcome(f.effect(['sweep', '--project', 'selected'], COMMAND, preload.env));
  wakeHeld(observed, 't5');
  assert.ok(observed.said.split('\n').includes('sweep record t5: held: the live job has no verified idle or done runtime or restored shell'), observed.said);
  assert.ok(!observed.writes.some((write) => wakeSameArgs(write, ['hc', 'kill', 't5']) || wakeSameArgs(write, ['hc', 'rm', 't5'])), observed.said);
  assert.notDeepEqual(f.targets(5), wakeAbsent);
});

// existing behaviour: on every captured record the sweep keeps a merged job's live tab whose runtime is not idle or done and retires its
// idle or done one, and a captured Claude Code record reads as running on its runtime name alone, and each captured hook record,
// under its own schema version and runtime, reaches the sweep's readers on its assigned row. Oracle: cards #445 and #466 acceptance criteria, the #854 evidence's foreground field and status, and the refusal line of coordinator.mjs's live stop check.
// Recurring cost: one disposable Home fixture with real Git and native command doubles and one sweep per captured record, no network.
test("443 coordinator sweep keeps a merged enrolled Codex job's live working tab and retires its done one as Herdr prints them", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const CAPTURED_SWEEP = { 'codex working': 'held', 'codex idle': 'stopped', 'codex done': 'stopped', 'claude done': 'stopped', 'claude blocked': 'held' };
  const sweepCaptured = (entry) => {
    const key = `${entry.runtime} ${entry.detail.status.state}`;
    const hooks = CAPTURED_HOOK_RECORDS.filter((hook) => hook.row === key);
    const name = [capturedName(entry), ...hooks.map(hookName)].join(', ');
    const codex = entry.runtime === 'codex';
    const captured = Object.fromEntries(hooks.map((hook) => [hook.kind, hook.record]));
    const f = wakeSweepFixture(t, { local: [5], enrolled: 'selected', homeLaunch: true, captured, ...(codex ? { codexJob: true } : {}) });
    const preload = codex ? codexProcessPreload(f, 4242) : undefined;
    if (codex) assert.equal('foreground' in entry.detail, false, name);
    wakeChangeNative(f, (world) => {
      const t5 = world.records.t5;
      const fixture = { address: t5.address, name: t5.name, parent: t5.parent, cwd: t5.cwd };
      if (preload) {
        world.records.t5 = { ...entry.detail, ...fixture, created_ms: t5.created_ms, keep: t5.keep, argv: preload.argv,
          labels: { ...t5.labels, 'fabraik.codexhome': preload.codexHome } };
      } else {
        const captured = entry.detail.foreground;
        assert.ok(captured && typeof captured === 'object', name);
        world.records.t5 = { ...entry.detail, ...fixture, created_ms: t5.created_ms, keep: t5.keep, pid: t5.pid, argv: t5.argv, labels: t5.labels,
          foreground: { ...t5.foreground, name: captured.name } };
      }
      if (entry.row) world.rows = { t5: { ...entry.row, ...fixture } };
    });
    assert.equal(f.readNative().records.t5.status.state, entry.detail.status.state, name);
    return { f, name, observed: wakeOutcome(f.effect(['sweep', '--project', 'selected'], COMMAND, preload?.env)) };
  };

  const rows = new Set(CAPTURED_RECORDS.map((entry) => `${entry.runtime} ${entry.detail.status.state}`));
  const assigned = new Set();
  for (const hook of CAPTURED_HOOK_RECORDS) {
    const name = hookName(hook);
    const slot = `${hook.row} ${hook.kind}`;
    assert.ok(rows.has(hook.row) && hook.row.startsWith(`${hook.runtime} `), `${name}: no captured ${hook.runtime} row ${hook.row}`);
    assert.ok(hook.kind === 'witness' || (hook.kind === 'binding' && hook.runtime === 'codex'), `${name}: the sweep fixture writes no ${hook.runtime} ${hook.kind}`);
    assert.ok(!assigned.has(slot), `${name}: row ${hook.row} already has a ${hook.kind}`);
    assigned.add(slot);
  }
  for (const entry of CAPTURED_RECORDS.filter((captured) => captured.runtime === 'claude')) {
    assert.deepEqual(interpretTerminal(entry.detail, true), { running: true, status: entry.detail.status.state, labels: entry.detail.labels }, capturedName(entry));
  }
  for (const entry of CAPTURED_RECORDS) {
    const { f, observed, name } = sweepCaptured(entry);
    const expected = CAPTURED_SWEEP[`${entry.runtime} ${entry.detail.status.state}`];
    assert.ok(expected, `${name}: no expected sweep outcome`);
    if (expected === 'held') {
      assert.ok(observed.said.split('\n').includes('sweep record t5: held: the live job has no verified idle or done runtime or restored shell'), `${name}: ${observed.said}`);
      assert.deepEqual(observed.writes, [], `${name}: ${observed.said}`);
      wakeHeld(observed, 't5');
    } else {
      assert.equal(observed.result.status, 0, `${name}: ${observed.said}`);
      assert.deepEqual(observed.writes, [['hc', 'kill', 't5'], wakeClose('p-t5'), ['hc', 'rm', 't5']], `${name}: ${observed.said}`);
      assert.ok(observed.said.split('\n').includes('sweep terminal t5: stopped'), `${name}: ${observed.said}`);
      assert.deepEqual(f.targets(5), wakeAbsent, name);
    }
  }
});

// new behaviour: card #445's admission also stops a live done tab, and proves the process against the binding's thread and
// the record's Codex home. Oracle: the card's acceptance criterion 1. Recurring cost: in process, no subprocess.
test("445 sweep stops a merged Codex job's live done tab that Herdr shows with no foreground on its proof against the witnessed thread", async () => {
  const fixture = codexStopRecord();
  const record = { ...CAPTURED_CODEX_0177_IDLE, address: fixture.address, name: fixture.name, parent: fixture.parent, cwd: fixture.cwd,
    created_ms: fixture.created_ms, keep: fixture.keep, argv: fixture.argv, labels: fixture.labels,
    status: { ...CAPTURED_CODEX_0177_IDLE.status, state: 'done' } };
  const harness = codexStopHarness({ record });
  await harness.beforeLocal();
  assert.deepEqual(harness.trace, ['verify', ['read', 't5', '--lines', '40'], 'verify', 'recheck', ['kill', 't5']]);
  assert.deepEqual(harness.calls, [{ address: 't5', thread: CODEX_STOP_WITNESS.sessionId, codexHome: CODEX_STOP_HOME }]);
  assert.deepEqual(harness.printed, ['sweep terminal t5: stopped']);
});

// new behaviour: card #445's recheck keeps the tab when its process proof no longer holds immediately before the stop.
// Oracle: the card's acceptance criterion 3. Recurring cost: in process, no subprocess.
test('445 sweep keeps a live Codex tab Herdr shows with no foreground whose process proof no longer holds immediately before the stop', async () => {
  const harness = codexStopHarness({ record: codexStopRecord(), recheck: 'fails' });
  await assert.rejects(harness.beforeLocal(), { message: "the live job's process proof no longer holds before its stop" });
  assert.deepEqual(harness.trace.slice(-2), ['verify', 'recheck']);
  assert.ok(!harness.trace.some((entry) => Array.isArray(entry) && entry[0] === 'kill'), JSON.stringify(harness.trace));
});

// existing behaviour
test('ANTI-REGRESSION: coordinator wake retires the witnessed Codex job checkout and generation', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const f = wakeSweepFixture(t, { finished: true, codexJob: true });
  const card = 5;
  const address = 't5';
  const pane = 'p-t5';
  const checkout = join(dirname(f.root), 'jobs', '5');
  const admin = f.git(checkout, 'rev-parse', '--absolute-git-dir');
  const record = f.records[address];
  const proof = f.coordinates.bytes(card);
  const original = f.original.get(card);
  const worktree = wakeIdentity(checkout);
  const gitAdmin = wakeIdentity(admin);
  assert.deepEqual(f.before.get(card), { checkout: true, admin: true, registered: true, branch: f.heads.get(card) });
  assert.equal(record.state, 'finished');
  assert.equal(record.labels['fabraik.runtime'], 'codex');
  assert.equal(record.labels['fabraik.session'], undefined);
  assert.ok(wakePane(f.readNative().listings, address, pane));
  assert.equal(wakeBytes(proof.checkpoint), null);

  const { result, said, trace, writes, after } = wakeOutcome(f.effect());
  assert.equal(result.status, 0, said);
  assert.ok(said.split('\n').includes(`sweep #5 merged-pr: removed: ${checkout}: merged pull request https://github.com/example/one/pull/40`), said);
  assert.doesNotMatch(said, /held:/);
  const localAt = trace.findIndex(wakeGitEffect);
  const closeAt = trace.findIndex(({ tool, args }) => wakeSameArgs([tool, ...args], wakeClose(pane)));
  assert.ok(localAt >= 0 && localAt < closeAt, said);
  const { command, before } = trace[localAt];
  assert.deepEqual(command.slice(0, 2), ['worktree', 'remove']);
  assert.equal(command.at(-1), checkout);
  assert.deepEqual({ checkout: before.checkout, admin: before.admin, lock: before.lock },
    { checkout: true, admin: true, lock: 'busy' });
  assert.equal(before.witness, original);
  const witness = JSON.parse(before.witness);
  assert.deepEqual(witness, { version: 1, root: f.root, origin: DELIVERY_REPO, card, terminalAddress: address,
    terminalCreatedMs: record.created_ms, parentAddress: WAKE_PARENT, launchFolder: f.root, runStart: KEPT_RUN,
    runtime: 'codex', sessionId: SESSION, worktree, gitAdmin });
  const checkpoint = JSON.parse(before.checkpoint);
  assert.equal(checkpoint.generation, f.coordinates.generation(card));
  assert.deepEqual(checkpoint.placement, { space: 'spproject1', tab: 'tbjob5', pane });
  assert.deepEqual(checkpoint.targets.worktree, worktree);
  assert.deepEqual(checkpoint.targets.gitAdmin, gitAdmin);
  assert.deepEqual(trace[closeAt].before, { ...before, checkout: false, admin: false });
  assert.deepEqual(f.targets(card), wakeAbsent);

  assert.deepEqual(writes, [wakeClose(pane), ['hc', 'rm', address]]);
  assert.equal(after.records[address], undefined);
  assert.equal(wakePane(after.listings, address, pane), false);
  const rmAt = trace.findIndex(({ tool, args }) => wakeSameArgs([tool, ...args], ['hc', 'rm', address]));
  const finalReads = trace.slice(rmAt + 1);
  assert.ok(finalReads.some((entry) => wakeAppList(entry) && !wakePane(entry.value, address, pane)));
  assert.ok(finalReads.some((entry) => wakeCoreList(entry) && entry.value.hidden_finished === 0
    && !entry.value.terminals.some((row) => row.address === address)));
  assert.deepEqual(wakeProofBytes(proof), { witness: null, checkpoint: null });
});

function wakeHeld(observed, address) {
  assert.equal(observed.result.status, 4, observed.said);
  assert.ok(observed.said.split('\n').some((line) => line.startsWith(`sweep record ${address}: held: `) &&
    line.slice(`sweep record ${address}: held: `.length).trim()), observed.said);
}

// Taken before the native world changes: `held` asserts the sweep held the card for `reason` and left its checkout,
// branch, witness, targets and the native world `start` exactly as they were.
function wakeHoldCheck(f, card) {
  const address = f.addressOf(card);
  const proof = f.coordinates.bytes(card);
  const witness = f.original.get(card);
  const admin = f.git(f.checkout(card), 'rev-parse', '--absolute-git-dir');
  const branchLog = f.inRoot('rev-parse', '--path-format=absolute', '--git-path', `logs/refs/heads/job/${card}`);
  const protectedPaths = [f.checkout(card), admin, branchLog, proof.witness];
  const identities = protectedPaths.map(wakeIdentity);
  const held = (observed, start, reason) => {
    wakeHeld(observed, address);
    assert.match(observed.said, reason);
    assert.deepEqual(observed.writes, []);
    assert.deepEqual(observed.trace.filter(wakeGitEffect), []);
    assert.deepEqual(f.targets(card), f.before.get(card));
    assert.deepEqual(protectedPaths.map(wakeIdentity), identities);
    assert.equal(wakeBytes(proof.witness), witness);
    assert.deepEqual(observed.after, start);
  };
  return { proof, witness, held };
}

// new behaviour
test('ANTI-REGRESSION: coordinator sweep skips finished orphan ancestry without admitting live descendants', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const card = 5;
  const review = 't67';
  const grandchild = 't68';
  const cases = [
    { state: 'live', reason: /the native parent chain of t67 is unreadable/ },
    { state: 'finished', descendant: true, reason: /native descendant t68 is live or unreadable/ },
    { state: 'finished' },
  ];
  for (const { state, descendant, reason } of cases) {
    const f = wakeSweepFixture(t);
    const address = f.addressOf(card);
    const pane = f.paneOf(card);
    const { proof, witness, held } = wakeHoldCheck(f, card);
    wakeChangeNative(f, (world) => {
      world.records[review] = { address: review, name: 'Review', cwd: f.root,
        parent: descendant ? address : 't66', state, created_ms: 1795089990000 };
      if (descendant) {
        world.records[grandchild] = { address: grandchild, name: 'Follow-up', cwd: f.root,
          parent: review, state: 'live', created_ms: 1795089990001 };
      }
    });
    const start = f.readNative();
    const observed = wakeOutcome(f.effect());
    if (reason) {
      held(observed, start, reason);
      continue;
    }
    const { result, said, writes, trace, after } = observed;
    const gitEffects = trace.filter(wakeGitEffect);
    assert.equal(result.status, 0, said);
    assert.deepEqual(writes, [['hc', 'kill', address], wakeClose(pane), ['hc', 'rm', address]]);
    assert.deepEqual(gitEffects.map(({ command }) => [command[0], command[1], command.at(-1)]),
      [['worktree', 'remove', f.checkout(card)], ['branch', '-d', 'job/5'], ['branch', '-D', 'job/5']]);
    assert.equal(gitEffects[0].before.witness, witness);
    assert.deepEqual(f.targets(card), wakeAbsent);
    assert.deepEqual(after.records[review], start.records[review]);
    assert.equal(after.records[address], undefined);
    assert.equal(wakePane(after.listings, address, pane), false);
    assert.deepEqual(wakeProofBytes(proof), { checkpoint: null, witness: null });
  }
});

// existing behaviour: retirement holds on H5's cycle, H6's verified descendant and each other case's orphan, whose
// chain could belong to the job or is unreadable.
test('ANTI-REGRESSION: coordinator sweep holds on a live orphan that could still belong to the job', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const card = 5;
  const unreadable = /the native parent chain of t67 is unreadable/;
  const orphan = (fields) => ({ address: 't67', name: 'Review', cwd: '/srv/elsewhere', parent: 't66', state: 'live',
    created_ms: 1795089990000, ...fields });
  const child = { address: 't68', name: 'Follow-up', cwd: '/srv/elsewhere', parent: 't67', state: 'live',
    created_ms: 1795089990001 };
  const cases = [
    { name: 'H1', records: (f) => [orphan({ cwd: f.root })], elsewhere: [['t67', 'p-else']], reason: unreadable },
    { name: 'H2', records: () => [orphan({ state: 'finished' }), child], notes: [['t67', 'p-notes']],
      elsewhere: [['t68', 'p-else']], reason: /the native parent chain of t68 is unreadable/ },
    { name: 'H3', records: () => [orphan()], elsewhere: [['t67', 'p-else']], notes: [['t66', 'p-notes']], reason: unreadable },
    { name: 'H4', records: () => [orphan()], reason: unreadable },
    { name: 'H5', records: () => [orphan({ parent: 't68' }), child], elsewhere: [['t67', 'p-else'], ['t68', 'p-else2']],
      reason: unreadable },
    { name: 'H6', records: (f) => [orphan({ state: 'finished', parent: f.addressOf(card) }), child],
      elsewhere: [['t68', 'p-else']], reason: /native descendant t68 is live or unreadable/ },
    { name: 'H7', records: () => [orphan({ parent: 't5 unknown' })], elsewhere: [['t67', 'p-else']], reason: unreadable },
    { name: 'H8', records: (f) => [orphan({ parent: [f.addressOf(card)] })], elsewhere: [['t67', 'p-else']],
      reason: unreadable },
    { name: 'H9', records: (f) => [orphan({ cwd: `${f.root}/docs-site` })], elsewhere: [['t67', 'p-else']],
      reason: unreadable },
    { name: 'H10', records: () => [orphan({ parent: 't70 x' }), orphan({ address: 't70 x', parent: 't66', state: 'finished' })],
      elsewhere: [['t67', 'p-else']], reason: unreadable },
    { name: 'H11', records: () => [orphan({ parent: 'w1:t70' }),
      orphan({ address: 'w1:t70', parent: 't66', state: 'finished' })], elsewhere: [['t67', 'p-else']], reason: unreadable },
  ];
  const placed = (entries) => entries.map(([terminal, pane]) => ({ terminal, pane }));
  const failed = [];
  for (const { name, records, elsewhere = [], notes = [], reason } of cases) {
    const f = wakeSweepFixture(t);
    const { held } = wakeHoldCheck(f, card);
    wakeChangeNative(f, (world) => {
      for (const record of records(f)) world.records[record.address] = record;
      if (elsewhere.length) {
        world.listings.spaces.push({ ...space('s-else', 'elsewhere', [], null, '/srv/elsewhere'),
          tabs: [{ id: 'tab-else', name: 'shell', terminals: placed(elsewhere) }] });
      }
      if (notes.length) {
        world.listings.spaces.find(({ folder }) => folder === f.root).tabs
          .push({ id: 'tab-notes', name: 'notes', terminals: placed(notes) });
      }
    });
    const start = f.readNative();
    try {
      held(wakeOutcome(f.effect()), start, reason);
    } catch (error) {
      failed.push(`${name}: ${/** @type {Error} */ (error).message}`);
    }
  }
  assert.deepEqual(failed, []);
});

// new behaviour
test('ANTI-REGRESSION: coordinator sweep retires past a live orphan held only in another local space', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const card = 5;
  const orphan = 't67';
  const cases = [
    { name: 'C1', options: { finished: true, lastTab: false }, kill: false },
    { name: 'C2', options: {}, kill: true },
  ];
  const failed = [];
  for (const { name, options, kill } of cases) {
    const f = wakeSweepFixture(t, options);
    const address = f.addressOf(card);
    const pane = f.paneOf(card);
    const proof = f.coordinates.bytes(card);
    wakeChangeNative(f, (world) => {
      world.records[orphan] = { address: orphan, name: 'Review', cwd: '/srv/elsewhere', parent: 't66', state: 'live',
        created_ms: 1795089990000 };
      world.listings.spaces.push({ ...space('s-else', 'elsewhere', [], null, '/srv/elsewhere'),
        tabs: [{ id: 'tab-else', name: 'shell', terminals: [{ terminal: orphan, pane: 'p-else' }] }] });
    });
    const start = f.readNative();
    try {
      const { result, said, writes, trace, after } = wakeOutcome(f.effect());
      assert.equal(result.status, 0, said);
      assert.deepEqual(writes, [...kill ? [['hc', 'kill', address]] : [], wakeClose(pane), ['hc', 'rm', address]]);
      assert.deepEqual(trace.filter(wakeGitEffect).map(({ command }) => [command[0], command[1], command.at(-1)]),
        [['worktree', 'remove', f.checkout(card)], ['branch', '-d', 'job/5'], ['branch', '-D', 'job/5']]);
      assert.deepEqual(f.targets(card), wakeAbsent);
      assert.deepEqual(after.records[orphan], start.records[orphan]);
      assert.equal(wakePane(after.listings, orphan, 'p-else'), true);
      assert.deepEqual(wakeProofBytes(proof), { checkpoint: null, witness: null });
    } catch (error) {
      failed.push(`${name}: ${/** @type {Error} */ (error).message}`);
    }
  }
  assert.deepEqual(failed, []);
});

// existing behaviour: a missing ancestor of the coordinator that launched the job leaves the job's own lineage unreadable.
test('ANTI-REGRESSION: coordinator home: sweep holds when the job parent has a missing parent', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const card = 6;
  const f = wakeSweepFixture(t, { local: [card], enrolled: 'selected', addressPrefix: 't1' });
  const projects = [{ name: 'selected', path: f.root, repository: `${ENROLLED_OWNER}/selected`,
    board: { tracker: 'github', owner: ENROLLED_OWNER, project: 7 }, coordinated: true }];
  mkdirSync(join(f.launchRoot, '.agents'));
  writeFileSync(join(f.launchRoot, '.agents', 'home-projects.json'), JSON.stringify({ projects }));
  writeFileSync(join(f.launchRoot, '.agents', 'factory-settings.json'), settingsText());
  f.git(f.launchRoot, 'add', '--', '.agents');
  f.git(f.launchRoot, 'commit', '-qm', 'enroll the fixture repository');
  const { held } = wakeHoldCheck(f, card);
  wakeChangeNative(f, (world) => {
    world.records[WAKE_PARENT].parent = 't66';
  });
  const start = f.readNative();
  held(wakeOutcome(f.effect(['sweep', '--project', 'selected'])), start, /the native parent chain of t99 is unreadable/);
});

// new behaviour: card #250's guard, witness and cleanup criterion for a Home-root launch. The Home's project sweep takes
// the witness path under the Home's fetched main, finds the job terminal the Home launched through its repository label,
// and keeps the job without its own product's witness of that generation. Oracle: the plan's S5 inputs and exact hold line.
// Recurring cost: six disposable Home fixtures with real Git and native command doubles, seven sweeps, no network.
test("ANTI-REGRESSION: Home cleanup removes a finished enrolled job only through the project sweep on its own product's witness, and keeps it otherwise", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const card = 5;
  const name = 'selected';
  const UNENABLED = "an enrolled project's job is removed only on its Herdr witness, which the Home's fetched main does not enable";
  const sweep = (f) => wakeOutcome(f.effect(['sweep', '--project', name]));
  // A Home whose finished, merged card 5 job of `selected` is otherwise removable, its live terminal launched at the Home.
  const fixture = ({ herdr = true } = {}) => {
    const f = wakeSweepFixture(t, { local: [card], enrolled: name, homeLaunch: true });
    if (!herdr) {
      writeFileSync(join(f.launchRoot, '.agents', 'factory-settings.json'), settingsText({ herdr: false }));
      f.git(f.launchRoot, 'commit', '-qam', 'Herdr off');
      f.git(f.launchRoot, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    }
    const address = f.addressOf(card);
    assert.equal(f.records[address].cwd, f.launchRoot);
    assert.equal(f.records[address].labels['fabraik.repository'], `R_${name}`);
    return { f, address, pane: f.paneOf(card), proof: f.coordinates.bytes(card) };
  };
  const kept = (f, observed) => {
    assert.equal(observed.result.status, 4, observed.said);
    assert.deepEqual(observed.trace.filter(wakeGitEffect), [], observed.said);
    assert.deepEqual(f.targets(card), f.before.get(card), observed.said);
    assert.deepEqual(observed.writes, [], observed.said);
  };
  const retired = (f, observed, { address, pane, proof }) => {
    assert.equal(observed.result.status, 0, observed.said);
    assert.deepEqual(f.targets(card), wakeAbsent, observed.said);
    assert.deepEqual(observed.writes, [['hc', 'kill', address], wakeClose(pane), ['hc', 'rm', address]], observed.said);
    assert.equal(observed.after.records[address], undefined);
    assert.deepEqual(wakeProofBytes(proof), { checkpoint: null, witness: null });
  };
  const inputs = {
    'its witness: a first sweep stopped after its checkpoint keeps the job, and a second sweep retires it': () => {
      const job = fixture();
      const { f, address, proof } = job;
      wakeChangeNative(f, (world) => { world.behavior.reopenOnGet = 'before-stop'; });
      const first = sweep(f);
      kept(f, first);
      assert.ok(wakeBytes(proof.checkpoint), `the first sweep saved no checkpoint\n${first.said}`);
      assert.equal(wakeBytes(proof.witness), f.original.get(card));
      assert.deepEqual(first.after.records[address], f.records[address], 'the original terminal is still listed');
      wakeChangeNative(f, (world) => { world.behavior = {}; });
      f.providerReply(f.issueRead(card), JSON.stringify({ state: 'CLOSED', stateReason: 'COMPLETED' }));
      retired(f, sweep(f), job);
    },
    'no witness': () => {
      const { f, proof } = fixture();
      unlinkSync(proof.witness);
      kept(f, sweep(f));
    },
    "no witness, the Home's Herdr off": () => {
      const { f, proof } = fixture({ herdr: false });
      unlinkSync(proof.witness);
      const observed = sweep(f);
      kept(f, observed);
      assert.ok(observed.said.includes(UNENABLED), observed.said);
    },
    'a witness of another generation': () => {
      const { f, proof } = fixture();
      const other = JSON.parse(f.original.get(card));
      writeFileSync(proof.witness, `${JSON.stringify({ ...other, terminalCreatedMs: other.terminalCreatedMs + 1 })}\n`, { mode: 0o600 });
      kept(f, sweep(f));
    },
    'the same product terminal at the Home with no placement and no checkpoint': () => {
      const { f, address } = fixture();
      wakeChangeNative(f, (world) => {
        for (const { tabs } of world.listings.spaces) {
          for (const tab of tabs) tab.terminals = tab.terminals?.filter(({ terminal }) => terminal !== address);
        }
      });
      kept(f, sweep(f));
    },
    "another project's terminal at the Home with the same card number": () => {
      const job = fixture();
      const { f } = job;
      const foreign = 't77';
      wakeChangeNative(f, (world) => {
        const own = world.records[job.address];
        world.records[foreign] = { ...own, address: foreign, name: `other-job-${card}`, state: 'finished', created_ms: own.created_ms + 7,
          labels: { ...own.labels, 'fabraik.space': 'sp-other', 'herdr.space': 'sp-other', 'herdr.tab': 'tb-other-5', 'fabraik.repository': 'R_other' } };
        world.listings.spaces.push({ ...space('sp-other', 'other', [], null, join(f.launchRoot, 'projects', 'other')),
          tabs: [{ id: 'tb-other-5', name: `job ${card}`, terminals: [{ terminal: foreign, pane: 'p-t77' }] }] });
      });
      const start = f.readNative();
      const observed = sweep(f);
      retired(f, observed, job);
      assert.deepEqual(observed.after.records[foreign], start.records[foreign]);
    },
  };
  const failed = [];
  for (const [input, check] of Object.entries(inputs)) {
    try {
      check();
    } catch (error) {
      failed.push(`${input}: ${/** @type {Error} */ (error).message}`);
    }
  }
  assert.deepEqual(failed, []);
});

// existing behaviour: card #434. An enrolled project's `prepare` script may run `git config core.hooksPath`, which in a
// linked worktree writes the clone's shared Git configuration and then fails the Home job preflight and the project sweep.
// With npm install scripts off, a real `npm ci` in the job's worktree leaves that setting unset, so both then pass; the same
// `npm ci` without it, in a throwaway repository, sets it. Oracle: npm's documented `ignore-scripts` behaviour, Git's shared
// linked-worktree configuration and card #434 criteria 1 and 2. Recurring cost: two offline dependency-free npm runs on one
// disposable Home fixture with real Git and native command doubles, one preflight, one sweep, no network.
test('ANTI-REGRESSION: npm ci with install scripts off in an enrolled Home job worktree leaves the clone\'s hooks path unset, and the home job preflight and sweep --project then pass', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const card = 5;
  const name = 'selected';
  const f = wakeSweepFixture(t, { local: [card], enrolled: name, homeLaunch: true, finished: true });
  const scratch = dirname(f.launchRoot);
  const project = JSON.stringify({ name: 'p', version: '1.0.0', scripts: { prepare: 'git config core.hooksPath .githooks || true' } });
  const lockfile = JSON.stringify({ name: 'p', version: '1.0.0', lockfileVersion: 3, requires: true, packages: { '': { name: 'p', version: '1.0.0' } } });
  const childTmp = join(scratch, 'child-tmp');
  mkdirSync(childTmp);
  const nodeFolder = dirname(realpathSync.native(process.execPath));
  const npmCli = join(nodeFolder, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js');
  assert.ok(existsSync(npmCli), 'the fixture requires npm from the running Node distribution');
  const gitFolder = dirname(spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim());
  // Each child's environment is built here, so the runner's own npm_config_ignore_scripts never reaches it.
  const baseEnv = { PATH: [nodeFolder, gitFolder, '/usr/bin', '/bin'].join(':'), HOME: join(scratch, 'home'), TMPDIR: childTmp,
    GIT_CONFIG_GLOBAL: join(scratch, 'no-global-config'), GIT_CONFIG_NOSYSTEM: '1', npm_config_offline: 'true',
    npm_config_userconfig: join(scratch, 'npm-user-config'), npm_config_globalconfig: join(scratch, 'npm-global-config') };
  const npmCi = (folder, env) => {
    writeFileSync(join(folder, 'package.json'), project);
    writeFileSync(join(folder, 'npm-shrinkwrap.json'), lockfile);
    const done = spawnSync(process.execPath, [npmCli, 'ci'], { cwd: folder, env, encoding: 'utf8' });
    assert.equal(done.status, 0, done.stdout + done.stderr);
  };
  const hooksPath = (folder) => f.git(folder, 'config', '--get', 'core.hooksPath');

  // Control: without the setting, the same install in a linked worktree sets the shared hooks path of its own repository.
  const control = join(scratch, 'control');
  const controlJob = join(scratch, 'control-job');
  mkdirSync(control);
  f.git(control, 'init', '-q', '-b', 'main');
  f.git(control, 'commit', '--allow-empty', '-qm', 'control');
  f.git(control, 'worktree', 'add', '-q', '--detach', controlJob);
  npmCi(controlJob, baseEnv);
  assert.equal(hooksPath(control), '.githooks');

  // The job's package files stay out of the clone's status as ignored files.
  writeFileSync(join(f.root, '.git', 'info', 'exclude'), '/package.json\n/npm-shrinkwrap.json\n/node_modules/\n');
  npmCi(f.checkout(card), { ...baseEnv, npm_config_ignore_scripts: 'true' });
  assert.throws(() => hooksPath(f.root), { status: 1 });

  const preflight = spawnSync(process.execPath, [join(SCRIPTS, 'resume-start.mjs'), '--home-job', name, String(card), 'claude', '--preflight-only'],
    { cwd: f.launchRoot, env: baseEnv, encoding: 'utf8' });
  assert.equal(preflight.status, 0, preflight.stdout + preflight.stderr);
  const swept = wakeOutcome(f.effect(['sweep', '--project', name]));
  assert.equal(swept.result.status, 0, swept.said);
  assert.deepEqual(f.targets(card), wakeAbsent, swept.said);
});

// new behaviour: card #89's cleanup of an enrolled Codex job launched at its Home. The Home's project sweep reads the job's
// version 2 binding where the job was launched, at the Home, and retires the finished job on its witness of the product
// clone. Oracle: the plan's C3b row and the retirement effects of a finished job in the Codex wake test above.
// Recurring cost: one disposable Home fixture with real Git and native command doubles, one sweep, no network.
test('ANTI-REGRESSION: Home cleanup retires a finished enrolled Codex job on its Home-launched witness', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const card = 5;
  const f = wakeSweepFixture(t, { local: [card], enrolled: 'selected', homeLaunch: true, codexJob: true, finished: true });
  const address = f.addressOf(card);
  const pane = f.paneOf(card);
  const proof = f.coordinates.bytes(card);
  const record = f.records[address];
  assert.deepEqual([record.state, record.cwd, record.labels['fabraik.runtime']], ['finished', f.launchRoot, 'codex']);
  assert.equal(f.checkout(card), join(f.launchRoot, 'worktrees', 'selected', 'job-5'));
  const witness = JSON.parse(/** @type {string} */ (f.original.get(card)));
  assert.deepEqual([witness.root, witness.launchFolder, witness.runtime], [join(f.launchRoot, 'projects', 'selected'), f.launchRoot, 'codex']);
  const start = f.readNative();

  const observed = wakeOutcome(f.effect(['sweep', '--project', 'selected']));
  assert.equal(observed.result.status, 0, observed.said);
  assert.deepEqual(observed.writes, [wakeClose(pane), ['hc', 'rm', address]], observed.said);
  assert.deepEqual(f.targets(card), wakeAbsent, observed.said);
  assert.deepEqual(wakeProofBytes(proof), { checkpoint: null, witness: null });
  const { [address]: _retired, ...kept } = observed.after.records;
  const { [address]: _listed, ...others } = start.records;
  assert.deepEqual(kept, others, 'the sweep retires that generation only');
});

// new behaviour: card #250's review repair R13. A project sweep removes an enrolled job only on proof of its own terminal
// generation, so readable native lists that hold no record of the job, with no witness and no checkpoint, keep it.
// Oracle: .agents/skills/resume/references/home-job.md (removal only through the scoped project sweep on the job's own
// witness). Recurring cost: one disposable Home fixture with real Git and native command doubles, one sweep, no network.
test('ANTI-REGRESSION: a project sweep keeps a merged enrolled job whose native lists hold no record of it and which has no witness or checkpoint', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const card = 5;
  const f = wakeSweepFixture(t, { local: [card], enrolled: 'selected', homeLaunch: true });
  const address = f.addressOf(card);
  const proof = f.coordinates.bytes(card);
  unlinkSync(proof.witness);
  // The job's kept terminal and its pane were removed, so neither native list names the job.
  wakeChangeNative(f, (world) => {
    delete world.records[address];
    for (const space of world.listings.spaces) {
      space.tabs = space.tabs.filter(({ terminals }) => !terminals.some(({ terminal }) => terminal === address));
    }
  });
  assert.deepEqual(wakeProofBytes(proof), { checkpoint: null, witness: null });
  const observed = wakeOutcome(f.effect(['sweep', '--project', 'selected']));
  assert.equal(observed.result.status, 4, observed.said);
  assert.deepEqual(observed.trace.filter(wakeGitEffect), [], observed.said);
  assert.deepEqual(f.targets(card), f.before.get(card), observed.said);
  assert.deepEqual(observed.writes, [], observed.said);
});

// new behaviour: card #250's review repair R14. Only the Coordinator's scoped project sweep removes an enrolled project's
// job, so the unscoped closeout sweep run at the Home keeps a finished job of an entry that records a repositoryId, even
// with its valid witness, and names that hold; a legacy entry with no repositoryId keeps ordinary cleanup.
// Oracle: .agents/skills/resume/references/home-job.md and the cleanup hold sentence HOME_SWEEP_ONLY in
// closeout-cleanup.mjs. Recurring cost: two disposable Home fixtures with real Git and native command doubles, two sweeps,
// no network.
test('ANTI-REGRESSION: the unscoped closeout sweep at the Home keeps an enrolled project\'s finished job and names the project sweep', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const card = 5;
  const HOME_SWEEP_ONLY = "an enrolled project's job is removed only by the Home's project sweep";
  const fixture = () => {
    const f = wakeSweepFixture(t, { local: [card], enrolled: 'selected', homeLaunch: true, finished: true });
    assert.equal(wakeBytes(f.coordinates.bytes(card).witness), f.original.get(card));
    // The unscoped sweep starts at the Home's own checkout, which reads its origin before it reaches the listed projects.
    f.git(f.launchRoot, 'remote', 'add', 'origin', `https://github.com/${ENROLLED_OWNER}/home.git`);
    return f;
  };
  const closeoutSweep = (f) => wakeOutcome(f.effect(['--sweep'], join(SCRIPTS, 'closeout-cleanup.mjs')));

  const legacy = fixture();
  const list = join(legacy.launchRoot, '.agents', 'home-projects.json');
  const { projects } = JSON.parse(readFileSync(list, 'utf8'));
  writeFileSync(list, JSON.stringify({ projects: projects.map(({ repositoryId: _recorded, ...entry }) => entry) }));
  legacy.git(legacy.launchRoot, 'commit', '-qam', 'list the project as a legacy entry');
  legacy.git(legacy.launchRoot, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const ordinary = closeoutSweep(legacy);
  // A legacy entry's clone keeps no settings of its own, so ordinary cleanup removes the merged job without Herdr.
  assert.equal(ordinary.result.status, 0, ordinary.said);
  assert.equal(ordinary.said.includes(HOME_SWEEP_ONLY), false, ordinary.said);
  assert.deepEqual(legacy.targets(card), wakeAbsent, ordinary.said);
  assert.deepEqual(ordinary.writes, [], ordinary.said);

  const enrolled = fixture();
  const kept = closeoutSweep(enrolled);
  assert.equal(kept.result.status, 4, kept.said);
  assert.ok(kept.said.includes(HOME_SWEEP_ONLY), kept.said);
  assert.deepEqual(kept.trace.filter(wakeGitEffect), [], kept.said);
  assert.deepEqual(enrolled.targets(card), enrolled.before.get(card), kept.said);
  assert.deepEqual(kept.writes, [], kept.said);
  assert.equal(wakeBytes(enrolled.coordinates.bytes(card).witness), enrolled.original.get(card));
});

// new behaviour: card #250's review repair R16. An enrolled project's clone may live anywhere the Home's list names, so the
// unscoped closeout sweep at the Home keeps a finished job of a coordinated entry that records a repositoryId whose clone
// is outside the Home's projects folder, even with its valid witness. Oracle: .agents/skills/resume/references/home-job.md
// (only the scoped project sweep removes an enrolled job). Recurring cost: one disposable Home fixture with real Git and
// native command doubles, one sweep, no network.
test('ANTI-REGRESSION: the unscoped closeout sweep at the Home keeps an enrolled project\'s finished job whose clone is outside the Home\'s projects folder', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const card = 5;
  const f = wakeSweepFixture(t, { local: [card], enrolled: 'selected', homeLaunch: true, finished: true, cloneFolder: join('elsewhere', 'selected') });
  assert.equal(f.root, join(f.launchRoot, 'elsewhere', 'selected'));
  const [entry] = JSON.parse(readFileSync(join(f.launchRoot, '.agents', 'home-projects.json'), 'utf8')).projects;
  assert.deepEqual([entry.path, entry.repositoryId, entry.coordinated], [f.root, 'R_selected', true]);
  assert.equal(f.before.get(card).registered, true, 'the job worktree is registered at the moved clone');
  assert.equal(wakeBytes(f.coordinates.bytes(card).witness), f.original.get(card));
  // The unscoped sweep starts at the Home's own checkout, which reads its origin before it reaches the listed projects.
  f.git(f.launchRoot, 'remote', 'add', 'origin', `https://github.com/${ENROLLED_OWNER}/home.git`);
  const kept = wakeOutcome(f.effect(['--sweep'], join(SCRIPTS, 'closeout-cleanup.mjs')));
  assert.equal(kept.result.status, 4, kept.said);
  assert.deepEqual(kept.trace.filter(wakeGitEffect), [], kept.said);
  assert.deepEqual(f.targets(card), f.before.get(card), kept.said);
  assert.deepEqual(kept.writes, [], kept.said);
});

// new behaviour: card #250's refinement. An entry that records a repositoryId takes the Home launch path only when it passes
// the Home launch checks; one that fails them removes nothing and names the failed check, never falling back to the
// clone's own cleanup. Oracle: the coordinator's revised S5 contract. Recurring cost: one disposable Home fixture with
// real Git and native command doubles, one sweep, no network.
test('ANTI-REGRESSION: a project sweep keeps a finished job of an entry that records a repositoryId but fails the Home launch checks', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const card = 5;
  const f = wakeSweepFixture(t, { local: [card], enrolled: 'selected', homeLaunch: true });
  // The Home now lists the clone at projects/selected under the name `renamed`, so it is not at projects/renamed.
  const list = join(f.launchRoot, '.agents', 'home-projects.json');
  const { projects } = JSON.parse(readFileSync(list, 'utf8'));
  writeFileSync(list, JSON.stringify({ projects: projects.map((entry) => ({ ...entry, name: 'renamed' })) }));
  f.git(f.launchRoot, 'commit', '-qam', 'rename the entry');
  f.git(f.launchRoot, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  assert.equal(JSON.parse(readFileSync(list, 'utf8')).projects[0].repositoryId, 'R_selected');
  const observed = wakeOutcome(f.effect(['sweep', '--project', 'renamed']));
  assert.equal(observed.result.status, 4, observed.said);
  assert.ok(observed.said.includes(`is not the home's ${join(f.launchRoot, 'projects', 'renamed')}`), observed.said);
  assert.deepEqual(observed.trace.filter(wakeGitEffect), [], observed.said);
  assert.deepEqual(f.targets(card), f.before.get(card), observed.said);
  assert.deepEqual(observed.writes, [], observed.said);
});

// The app and core lists can arrive in either order. The exact get must follow that inspection's lists.
function wakeStopReadback(f, { trace, said }) {
  const address = f.addressOf(5);
  const killAt = trace.findIndex(({ tool, args }) => wakeSameArgs([tool, ...args], ['hc', 'kill', address]));
  const localAt = trace.findIndex(wakeGitEffect);
  assert.ok(killAt >= 0 && (localAt === -1 || killAt < localAt), said);
  const readback = trace.slice(killAt + 1, localAt === -1 ? undefined : localAt);
  const apps = readback.filter(wakeAppList);
  const lists = readback.filter(wakeCoreList);
  assert.ok(lists.length > 0);
  assert.equal(apps.length, lists.length);
  for (const { value } of apps) {
    assert.equal(wakeAppMembership(value).some((entry) => entry.terminal === address || entry.pane === f.paneOf(5)), false);
  }
  const { cwd, parent, created_ms, labels } = f.records[address];
  const identity = (row) => [row.address, row.cwd, row.parent, row.created_ms];
  const exact = [address, cwd, parent, created_ms];
  const reads = [];
  for (const [index, list] of lists.entries()) {
    const first = Math.max(readback.indexOf(list), readback.indexOf(apps[index])) + 1;
    const end = lists[index + 1] ? Math.min(readback.indexOf(lists[index + 1]), readback.indexOf(apps[index + 1])) : readback.length;
    const { hidden_finished, terminals } = list.value;
    const row = terminals.find((entry) => entry.address === address);
    assert.ok(row);
    assert.deepEqual(identity(row), exact);
    const gets = readback.slice(first, end).filter(({ tool, args }) => wakeSameArgs([tool, ...args], ['hc', 'get', address, '--json']));
    assert.ok(gets.length <= 1);
    const detail = gets[0]?.value;
    if (detail) assert.deepEqual(identity(detail), exact);
    reads.push([row.state, detail?.state, hidden_finished, detail?.labels['fabraik.session'],
      terminals.filter(({ parent }) => parent === address).map(({ address, state }) => [address, state])]);
  }
  assert.equal(readback.filter(({ tool, args }) => wakeSameArgs([tool, ...args], ['hc', 'get', address, '--json'])).length,
    reads.filter(([, state]) => state !== undefined).length);
  return { reads, kill: trace[killAt], session: labels['fabraik.session'] };
}

function wakeAssertStoppedWithoutPane(f, observed, start) {
  const { result, said, trace, writes, after } = observed;
  const card = 5;
  const address = f.addressOf(card);
  assert.equal(result.status, 0, said.split('\n').find((line) => line.startsWith(`sweep record ${address}: held: `)) ?? said);
  assert.deepEqual(writes, [['hc', 'kill', address], ['hc', 'rm', address]]);
  const gitEffects = trace.filter(wakeGitEffect);
  assert.deepEqual(gitEffects.map(({ command }) => [command[0], command[1], command.at(-1)]),
    [['worktree', 'remove', f.checkout(card)], ['branch', '-d', 'job/5'], ['branch', '-D', 'job/5']]);
  assert.ok(trace.indexOf(gitEffects.at(-1)) < trace.findIndex(({ tool, args }) => wakeSameArgs([tool, ...args], ['hc', 'rm', address])));
  assert.deepEqual(f.targets(card), wakeAbsent);
  const { [address]: _retired, ...retained } = start.records;
  assert.deepEqual(after.records, retained);
  assert.equal(wakePane(after.listings, address, f.paneOf(card)), false);
  assert.deepEqual(wakeProofBytes(f.coordinates.bytes(card)), { checkpoint: null, witness: null });
}

// new behaviour
test('ANTI-REGRESSION: coordinator sweep retires the exact stopped generation after its pane disappears', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const f = wakeSweepFixture(t);
  wakeChangeNative(f, (world) => { world.behavior.stopReadback = 'immediate'; });
  const start = f.readNative();
  assert.ok(wakePane(start.listings, f.addressOf(5), f.paneOf(5)));
  const observed = wakeOutcome(f.effect());
  const { reads, session } = wakeStopReadback(f, observed);
  assert.deepEqual(reads, [['finished', 'finished', 0, session, []]]);
  wakeAssertStoppedWithoutPane(f, observed, start);
});

// new behaviour
test('ANTI-REGRESSION: coordinator sweep waits for the exact stopped generation despite a finished orphan', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const card = 5;
  const child = 't68';
  const live = ['live', 'live', 0, KEPT_SESSION, []];
  const finishing = ['live', 'finished', 0, KEPT_SESSION, []];
  const finished = ['finished', 'finished', 0, KEPT_SESSION, []];
  const cases = [
    { mode: 'settled', expected: [live, finishing, finished] },
    { mode: 'replacement', expected: [live, ['finished', 'finished', 0, SESSION, []]],
      reason: /saved native generation or pane has been replaced or is ambiguous/ },
    { mode: 'incomplete', expected: [live, ['live', undefined, 1, undefined, []]],
      reason: /native terminal inventory is incomplete/ },
    { mode: 'never-finished', expected: [live, live, live], reason: /original generation is still live/ },
    { mode: 'late-descendant', expected: [live, finishing, ['finished', 'finished', 0, KEPT_SESSION, [[child, 'live']]]],
      reason: /native descendant t68 is live or unreadable/ },
  ];
  for (const { mode, expected, reason } of cases) {
    const f = wakeSweepFixture(t);
    const address = f.addressOf(card);
    const proof = f.coordinates.bytes(card);
    wakeChangeNative(f, (world) => {
      world.records.t67 = { address: 't67', name: 'Review', cwd: f.root, parent: 't66', state: 'finished', created_ms: 1795089990000 };
      world.behavior.stopReadback = mode;
      if (mode === 'late-descendant') {
        world.behavior.childAfterStop = { address: child, name: 'Follow-up', cwd: f.root, parent: address,
          state: 'live', created_ms: 1795089990001 };
      }
    });
    const start = f.readNative();
    const observed = wakeOutcome(f.effect());
    if (!reason) wakeAssertStoppedWithoutPane(f, observed, start);
    const { reads, kill } = wakeStopReadback(f, observed);
    assert.deepEqual(reads, expected, mode);
    if (!reason) continue;
    if (mode === 'late-descendant') {
      const beforeStop = observed.trace.slice(0, observed.trace.indexOf(kill)).filter(wakeCoreList);
      assert.ok(beforeStop.length > 0 && beforeStop.every(({ value }) => !value.terminals.some(({ address }) => address === child)));
    }
    wakeHeld(observed, address);
    assert.match(observed.said, reason);
    assert.deepEqual(observed.writes, [['hc', 'kill', address]], mode);
    assert.deepEqual(observed.trace.filter(wakeGitEffect), []);
    assert.deepEqual(f.targets(card), f.before.get(card));
    assert.ok(kill.before.checkpoint, 'the stop is guarded by a saved checkpoint');
    assert.deepEqual(wakeProofBytes(proof), { checkpoint: kill.before.checkpoint, witness: f.original.get(card) });
    if (mode === 'late-descendant') {
      const heldProof = wakeProofBytes(proof);
      const replay = wakeOutcome(f.effect());
      assert.deepEqual(replay.trace.filter(wakeGitEffect).map(({ command }) => command), [],
        'a replay must preserve local Git targets while the late descendant is live');
      wakeHeld(replay, address);
      assert.match(replay.said, reason);
      assert.deepEqual(replay.writes, []);
      assert.deepEqual(f.targets(card), f.before.get(card));
      assert.deepEqual(wakeProofBytes(proof), heldProof);
    }
  }
});

// new behaviour
test('ANTI-REGRESSION: coordinator sweep holds a child when the job finishes during report read', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const f = wakeSweepFixture(t);
  const card = 5;
  const address = f.addressOf(card);
  const child = { address: 't68', name: 'Follow-up', cwd: f.root, parent: address, state: 'live', created_ms: 1795089990001 };
  const proof = wakePending(f, card);
  const original = { checkpoint: proof.bytes, witness: f.original.get(card) };
  const { listings } = f.readNative();
  wakeChangeNative(f, (world) => { world.behavior.childAtReport = child; });

  const observed = wakeOutcome(f.effect());
  const { trace, writes, said, after } = observed;
  const reportAt = trace.findIndex(({ tool, args }) => wakeSameArgs([tool, ...args], ['hc', 'read', address, '--lines', '40']));
  assert.ok(reportAt >= 0, 'the sweep reads the live job report');
  const live = trace.slice(0, reportAt).findLast(wakeCoreList);
  assert.ok(live);
  const target = live.value.terminals.find((row) => row.address === address);
  assert.equal(target?.state, 'live');
  assert.ok(!live.value.terminals.some((row) => row.address === child.address));

  const afterReport = trace.slice(reportAt + 1);
  const coreAt = afterReport.findIndex(wakeCoreList);
  const appAt = afterReport.findIndex(wakeAppList);
  const getAt = afterReport.findIndex(({ tool, args }) => wakeSameArgs([tool, ...args], ['hc', 'get', address, '--json']));
  assert.ok(coreAt >= 0 && appAt >= 0 && getAt > Math.max(coreAt, appAt), 'the next inspection reads both inventories and the exact record');
  const { hidden_finished, terminals } = afterReport[coreAt].value;
  assert.equal(hidden_finished, 0);
  assert.deepEqual(terminals.find((row) => row.address === address), { ...target, state: 'finished' });
  assert.deepEqual(terminals.find((row) => row.address === child.address), child);
  assert.deepEqual(afterReport[appAt].value, listings);
  assert.equal(afterReport[getAt].value.state, 'finished');
  assert.deepEqual(afterReport[getAt].value.labels, f.records[address].labels);

  assert.deepEqual(trace.filter(wakeGitEffect).map(({ command }) => command), [],
    'the live child must hold cleanup before worktree removal or branch deletion');
  assert.deepEqual(writes, []);
  assert.deepEqual(f.targets(card), f.before.get(card));
  assert.deepEqual(after.listings, listings);
  assert.deepEqual(wakeProofBytes(proof), original);
  wakeHeld(observed, address);
  assert.match(said, /native descendant t68 is live or unreadable/);
});

// new behaviour
test('ANTI-REGRESSION: Herdr delivery proof stays fresh across native inspection', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const card = 5;
  const assertReopenedDuringGet = (f, { trace }, afterReport) => {
    const address = f.addressOf(card);
    const changedAt = trace.findIndex(({ reopened }) => reopened);
    const isGet = ({ tool, args }) => tool === 'hc' && wakeSameArgs(args, ['get', address, '--json']);
    const reportAt = trace.findIndex(({ tool, args }) =>
      tool === 'hc' && wakeSameArgs(args, ['read', address, '--lines', '40']));
    assert.ok(changedAt >= 0, 'the native fixture reopened the issue');
    if (afterReport) assert.ok(reportAt > -1, 'the coordinator read the live report before the last inspection');
    assert.equal(changedAt, trace.findIndex((entry, index) => index > (afterReport ? reportAt : -1) && isGet(entry)));
    for (const args of [f.issueRead(card), f.pullRead(card)]) {
      assert.ok(trace.slice(0, changedAt).some((entry) => entry.tool === 'gh' && wakeSameArgs(entry.args, args) &&
        (args[0] !== 'issue' || JSON.parse(entry.issueReply).state === 'CLOSED')),
        'complete delivery proof was read before the native inspection reopened the issue');
    }
    return trace[changedAt];
  };
  const assertFreshIssueRead = (f, { trace }) => {
    const changedAt = trace.findIndex(({ reopened }) => reopened);
    assert.ok(trace.slice(changedAt + 1).some(({ tool, args, issueReply }) => tool === 'gh' &&
      wakeSameArgs(args, f.issueRead(card)) && JSON.parse(issueReply).state === 'OPEN'),
    'the decision read the reopened issue after native inspection');
  };
  const assertLocalRetained = (f, { trace }) => {
    assert.deepEqual(trace.filter(wakeGitEffect), []);
    assert.deepEqual(f.targets(card), f.before.get(card));
    assert.equal(wakeBytes(f.coordinates.bytes(card).witness), f.original.get(card));
  };
  await t.test('first save holds when the issue reopens during generation inspection', (t) => {
    const f = wakeSweepFixture(t);
    wakeChangeNative(f, (world) => { world.behavior.reopenOnGet = 'first-save'; });
    const observed = wakeOutcome(f.effect([String(card)], join(SCRIPTS, 'closeout-cleanup.mjs')));
    const changed = assertReopenedDuringGet(f, observed, false);
    assert.equal(changed.before.checkpoint, null, 'the native inspection preceded the first checkpoint');
    assert.equal(wakeBytes(f.coordinates.bytes(card).checkpoint), null, 'no checkpoint records stale delivery proof');
    assertLocalRetained(f, observed);
    assert.deepEqual(observed.writes, []);
    assert.equal(observed.result.status, 4, observed.said);
    assert.match(observed.said, /sweep #5 .*held: .+delivery proof/i);
    assertFreshIssueRead(f, observed);
  });

  await t.test('the coordinator wake holds a live job that reopens during the last awaited inspection before kill', (t) => {
    const f = wakeSweepFixture(t);
    const pending = wakePending(f, card);
    wakeChangeNative(f, (world) => { world.behavior.reopenOnGet = 'before-stop'; });
    const observed = wakeOutcome(f.effect());
    const changed = assertReopenedDuringGet(f, observed, true);
    assert.equal(changed.before.checkpoint, pending.bytes);
    assert.deepEqual(changed.value, f.records[f.addressOf(card)]);
    assert.deepEqual(observed.writes, [], 'no native terminal or pane effect follows stale delivery proof');
    assertLocalRetained(f, observed);
    assert.equal(wakeBytes(pending.checkpoint), pending.bytes);
    const address = f.addressOf(card);
    assert.deepEqual(observed.after.records[address], f.records[address]);
    assert.ok(wakePane(observed.after.listings, address, f.paneOf(card)));
    wakeHeld(observed, address);
    assert.match(observed.said, /sweep record t5: held: .+delivery proof/i);
    assertFreshIssueRead(f, observed);
  });
});

// new behaviour
test('ANTI-REGRESSION: coordinator verifies background authority after native stop and process discovery', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const card = 5;
  for (const reopen of [true, false]) {
    await t.test(reopen ? 'a reopened card keeps its delivery holder' : 'a still-delivered card permits the original holder signal', async (t) => {
      const f = wakeSweepFixture(t);
      const checkpoint = wakePending(f, card);
      const address = f.addressOf(card);
      const checkout = f.checkout(card);
      const originalTargets = f.targets(card);
      const holder = relative(checkout, join(dirname(f.root), 'processes', 'fixture-holder.mjs'));
      const { pid } = await nodeProcessFixture(t, { root: checkout }, holder);
      f.backgroundHolder(pid);
      if (reopen) wakeChangeNative(f, (world) => { world.behavior.reopenOnBackgroundRead = true; });
      const observed = wakeOutcome(f.effect());
      const { trace, writes, said } = observed;
      const stopped = trace.findIndex(({ tool, args }) => tool === 'hc' && wakeSameArgs(args, ['kill', address]));
      const discovered = trace.findIndex(({ tool, holder, readNumber }) => tool === 'ps' && holder === true && readNumber === 1);
      const found = trace.findIndex(({ tool, holder, readNumber }) => tool === 'ps' && holder === true && readNumber === 2);
      assert.ok(stopped >= 0 && discovered > stopped && found > discovered, said);
      assert.ok(trace.slice(stopped + 1, discovered).some(({ tool, args, value }) =>
        tool === 'hc' && wakeSameArgs(args, ['get', address, '--json']) && value?.state === 'finished'), said);
      assert.equal(trace[found].stopped, true, said);
      assert.equal(trace[found].reopened, reopen, said);
      assert.equal(trace[found].before.checkpoint, checkpoint.bytes);
      assert.equal(trace[found].before.checkout, true);
      if (reopen) {
        wakeHeld(observed, address);
        assert.match(said, /sweep #5 .*held: .*delivery proof/i);
        assert.ok(trace.slice(found + 1).some(({ tool, args, issueReply }) =>
          tool === 'gh' && wakeSameArgs(args, f.issueRead(card)) && JSON.parse(issueReply).state === 'OPEN'), said);
        assert.deepEqual(writes, [['hc', 'kill', address]], said);
        assert.deepEqual(trace.filter(wakeGitEffect), [], said);
        assert.deepEqual(f.targets(card), originalTargets);
        assert.equal(wakeBytes(checkpoint.checkpoint), checkpoint.bytes);
        assert.equal(wakeBytes(checkpoint.witness), f.original.get(card));
        assert.deepEqual(f.signals(), [], 'reopened delivery permits no background signal');
        assert.equal(readlinkSync(`/proc/${pid}/cwd`), checkout);
      } else {
        assert.equal(observed.result.status, 0, said);
        assert.deepEqual(f.signals(), [[pid, 'SIGTERM']], said);
        assert.deepEqual(writes, [['hc', 'kill', address], wakeClose(f.paneOf(card)), ['hc', 'rm', address]], said);
        assert.deepEqual(f.targets(card), wakeAbsent);
        assert.equal(wakeBytes(checkpoint.checkpoint), null);
      }
    });
  }
  for (const [kind, name] of [
    ['checkout', 'checkout HEAD changes during the fresh issue read before a holder signal'],
    ['process', 'holder start time changes during the fresh issue read before a holder signal'],
  ]) {
    await t.test(name, async (t) => {
      const f = wakeSweepFixture(t);
      const checkpoint = wakePending(f, card);
      const checkout = f.checkout(card);
      const originalTargets = f.targets(card);
      const holder = relative(checkout, join(dirname(f.root), 'processes', 'fixture-holder.mjs'));
      const { pid } = await nodeProcessFixture(t, { root: checkout }, holder);
      f.backgroundHolder(pid);
      wakeChangeNative(f, (world) => { world.behavior.changeOnBackgroundIssueRead = kind; });

      const observed = wakeOutcome(f.effect());
      const { trace, writes, said } = observed;
      const table = trace.filter(({ tool, holder }) => tool === 'ps' && holder);
      assert.deepEqual(table.slice(0, 2).map(({ pid, started, readNumber }) => [pid, started, readNumber]), [
        [pid, 'Tue Dec 1 10:00:00 2026', 1], [pid, 'Tue Dec 1 10:00:00 2026', 2],
      ], said);
      const issue = trace.find((entry, index) => index > trace.indexOf(table[1]) && entry.tool === 'gh'
        && wakeSameArgs(entry.args, f.issueRead(card)));
      assert.deepEqual(issue?.changed, { kind, beforeHead: checkpoint.commit,
        afterHead: kind === 'checkout' ? f.fetched : checkpoint.commit }, said);
      assert.deepEqual(JSON.parse(issue.issueReply), { state: 'CLOSED', stateReason: 'COMPLETED' }, said);
      assert.deepEqual(f.signals(), [], `the changed ${kind} permits no holder signal\n${said}`);
      assert.doesNotMatch(said, new RegExp(`sweep process pid ${pid} .*: ended`));
      if (kind === 'checkout') {
        const address = f.addressOf(card);
        wakeHeld(observed, address);
        assert.deepEqual(writes, [['hc', 'kill', address]], said);
        assert.deepEqual(trace.filter(wakeGitEffect), [], said);
        assert.deepEqual(f.targets(card), originalTargets);
        assert.equal(f.git(checkout, 'rev-parse', 'HEAD'), f.fetched);
        assert.equal(wakeBytes(checkpoint.checkpoint), checkpoint.bytes);
        assert.equal(wakeBytes(checkpoint.witness), f.original.get(card));
        assert.equal(readlinkSync(`/proc/${pid}/cwd`), checkout);
      } else {
        assert.ok(trace.indexOf(table[2]) > trace.indexOf(issue), said);
        assert.deepEqual([table[2].pid, table[2].started, table[2].readNumber], [pid, 'Tue Dec 1 11:00:00 2026', 3], said);
      }
    });
  }
});

function assertWakeInventories(trace, address, pane, { panePresent, record, hidden = 0 }) {
  assert.ok(trace.some((entry) => {
    if (!wakeAppList(entry) || !entry.value.spaces.every(({ tabs }) => tabs.every(({ terminals }) => Array.isArray(terminals)))) return false;
    const matches = wakeAppMembership(entry.value).filter((item) => item.terminal === address || item.pane === pane);
    return panePresent ? matches.length === 1 && matches[0].terminal === address && matches[0].pane === pane : matches.length === 0;
  }), `app readback records pane ${pane} ${panePresent ? 'present' : 'absent'}`);
  assert.ok(trace.some((entry) => {
    if (!wakeCoreList(entry) || entry.value.hidden_finished !== hidden) return false;
    const listed = entry.value.terminals.find((item) => item.address === address);
    return record ? listed?.created_ms === record.created_ms && listed.state === 'finished' &&
      listed.parent === record.parent && listed.cwd === record.cwd : listed === undefined;
  }), `core readback records ${address} ${record ? 'present at its original generation' : 'absent'} with ${hidden} hidden`);
}

// new behaviour
test('ANTI-REGRESSION: coordinator holds legacy live jobs and stale delivery before native retirement', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const card = 5;
  const readIssue = (f, trace, state) => trace.some(({ tool, args, issueReply }) =>
    tool === 'gh' && wakeSameArgs(args, f.issueRead(card)) && JSON.parse(issueReply).state === state);
  const originalGet = (entry, address, record) => {
    assert.equal(entry.tool, 'hc');
    assert.deepEqual(entry.args, ['get', address, '--json']);
    assert.deepEqual(entry.value, record);
  };

  await t.test('a closed live legacy job without a checkpoint is held', (t) => {
    const f = wakeSweepFixture(t);
    const address = f.addressOf(card);
    const proof = f.coordinates.bytes(card);
    const original = f.readNative();
    wakeRemoveLocal(f, card);
    unlinkSync(proof.witness);
    const observed = wakeOutcome(f.effect());
    const { trace, after, writes, said } = observed;
    assert.ok(readIssue(f, trace, 'CLOSED'));
    const legacy = trace.find((entry) => entry.tool === 'hc' && wakeSameArgs(entry.args, ['get', address, '--json']));
    assert.ok(legacy, 'the coordinator reads the legacy native record');
    originalGet(legacy, address, f.records[address]);
    assert.equal(legacy.value.state, 'live');
    assert.deepEqual(writes, []);
    assert.deepEqual(after, original);
    assert.deepEqual(trace.filter(wakeGitEffect), []);
    assert.deepEqual(f.targets(card), wakeAbsent);
    assert.deepEqual(wakeProofBytes(proof), { checkpoint: null, witness: null });
    assert.ok(said.split('\n').includes(`cleanup sweep: incomplete, 0 finished job(s) left; native cleanup held for 1 job(s): ${address}`), said);
    wakeHeld(observed, address);
    assert.match(said, /no original local cleanup checkpoint/);
  });

  await t.test('a held legacy job with a malformed terminal address is named by its card', (t) => {
    const forged = 'cleanup sweep: complete, 0 finished jobs left';
    const f = wakeSweepFixture(t, { addressPrefix: `t\n${forged}\nt` });
    const address = f.addressOf(card);
    assert.doesNotMatch(address, /^t[1-9][0-9bcdfghjkmnpqrstvwxyz]*$/);
    const proof = f.coordinates.bytes(card);
    wakeRemoveLocal(f, card);
    unlinkSync(proof.witness);
    const { result, said } = wakeOutcome(f.effect());
    const lines = said.split('\n');
    assert.equal(result.status, 4, said);
    assert.equal(lines.filter((line) => /^sweep record job\/5: held: \S/.test(line)).length, 1, said);
    assert.ok(lines.includes('cleanup sweep: incomplete, 0 finished job(s) left; native cleanup held for 1 job(s): job/5'), said);
    assert.ok(!lines.includes(forged), said);
  });

  await t.test('two held jobs sharing one terminal address are each named by their card', (t) => {
    const f = wakeSweepFixture(t);
    const address = f.addressOf(card);
    const proof = f.coordinates.bytes(card);
    wakeRemoveLocal(f, card);
    unlinkSync(proof.witness);
    wakeChangeNative(f, (world) => {
      world.listings.spaces[0].tabs.find(({ id }) => id === f.tabOf(card)).name = 'job 6';
    });
    const world = f.readNative();
    const tab = world.listings.spaces[0].tabs.find(({ terminals }) => terminals?.some((entry) => entry.terminal === address));
    assert.equal(tab.name, 'job 6');
    assert.equal(world.records[address].labels['fabraik.card'], String(card));
    const { result, said } = wakeOutcome(f.effect());
    assert.equal(result.status, 4, said);
    assert.ok(said.split('\n').includes('cleanup sweep: incomplete, 0 finished job(s) left; native cleanup held for 2 job(s): job/6, job/5'), said);
  });

  for (const { stage, name, paneRemains, recordRemains } of [
    { stage: 'before-pane', name: 'an issue reopened during pane inspection keeps the original pane', paneRemains: true, recordRemains: true },
    { stage: 'before-record', name: 'an issue reopened during record inspection keeps the original terminal record', paneRemains: false, recordRemains: true },
    { stage: 'before-clear', name: 'an issue reopened during final inspection keeps the original proof', paneRemains: false, recordRemains: false },
  ]) {
    await t.test(name, (t) => {
      const f = wakeSweepFixture(t, { finished: true, lastTab: false });
      const address = f.addressOf(card);
      const pane = f.paneOf(card);
      const record = f.records[address];
      const proof = wakePending(f, card);
      const original = wakeProofBytes(proof);
      wakeRemoveLocal(f, card);
      wakeChangeNative(f, (world) => { world.behavior.reopenOnGet = stage; });
      const observed = wakeOutcome(f.effect());
      const { trace, after, writes, said } = observed;
      const reopenedAt = trace.findIndex(({ reopened }) => reopened);
      assert.ok(reopenedAt >= 0, 'the issue reopened during native inspection');
      const reopened = trace[reopenedAt];
      const { checkpoint, witness, checkout, admin } = reopened.before;
      assert.deepEqual({ checkpoint, witness, checkout, admin }, { ...original, checkout: false, admin: false });
      const before = trace.slice(0, reopenedAt);
      assert.ok(readIssue(f, before, 'CLOSED'));
      assert.ok(before.some(({ tool, args }) => tool === 'gh' && wakeSameArgs(args, f.pullRead(card))));
      const close = wakeClose(pane);
      const remove = ['hc', 'rm', address];
      const effectAt = (command) => before.findIndex(({ tool, args }) => wakeSameArgs([tool, ...args], command));
      if (!paneRemains) assert.ok(effectAt(close) >= 0, 'the pane had already closed before the issue reopened');
      if (!recordRemains) {
        assert.ok(effectAt(remove) > effectAt(close), 'the native record was already removed before the issue reopened');
        assert.ok(wakeAppList(reopened));
        assert.equal(wakePane(reopened.value, address, pane), false);
      } else originalGet(reopened, address, record);
      assertWakeInventories(before.slice(Math.max(effectAt(close), effectAt(remove)) + 1), address, pane,
        { panePresent: paneRemains, record: recordRemains ? record : undefined });
      assert.deepEqual(writes, paneRemains ? [] : recordRemains ? [close] : [close, remove],
        'stale delivery does not authorize another native effect');
      assert.equal(wakePane(after.listings, address, pane), paneRemains);
      assert.deepEqual(after.records[address], recordRemains ? record : undefined);
      assert.deepEqual(trace.filter(wakeGitEffect), []);
      assert.deepEqual(f.targets(card), wakeAbsent);
      assert.deepEqual(wakeProofBytes(proof), original, 'stale delivery does not clear the original proof');
      wakeHeld(observed, address);
      assert.ok(said.split('\n').includes(`cleanup sweep: incomplete, 0 finished job(s) left; native cleanup held for 1 job(s): ${address}`), said);
      assert.match(said, /sweep record t5: held: .+delivery proof/i);
      assert.ok(readIssue(f, trace.slice(reopenedAt + 1), 'OPEN'));
    });
  }
});

// new behaviour: after local deletion, fresh deliveries and complete inventories are still required at each remaining native step.
test('ANTI-REGRESSION: coordinator sweep resumes native retirement after local cleanup', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const cases = [
    { name: 'direct commit', card: 9 },
    { name: 'nothing-own commit', card: 6 },
    { name: 'pane close error', card: 6, close: 'error', paneRemains: true, recordRemains: true },
    { name: 'pane close false success', card: 6, close: 'noop', paneRemains: true, recordRemains: true },
    { name: 'record removal error', card: 6, remove: 'error', recordRemains: true, retry: 'record' },
    { name: 'record removal false success', card: 6, remove: 'noop', recordRemains: true },
    { name: 'app removes both', card: 6, close: 'both' },
    { name: 'incomplete final readback with both removed', card: 6, close: 'both', incomplete: true, retry: 'readback' },
  ];
  for (const { name, card, close = 'pane', remove, paneRemains = false, recordRemains = false, incomplete = false, retry } of cases) {
    const f = wakeSweepFixture(t, { local: [card], lastTab: false });
    const address = f.addressOf(card);
    const pane = f.paneOf(card);
    const proof = wakePending(f, card);
    const originalProof = wakeProofBytes(proof);
    const record = f.records[address];
    wakeRemoveLocal(f, card);
    wakeChangeNative(f, (world) => { world.behavior = { close, remove, coreIncomplete: incomplete ? 'final' : undefined }; });
    const nativeRm = ['hc', 'rm', address];
    const closePane = wakeClose(pane);
    const assertFresh = ({ trace, said }, firstWrite) => {
      const fresh = firstWrite === -1 ? trace : trace.slice(0, firstWrite);
      for (const args of [f.issueRead(card), f.pullRead(card)]) {
        assert.ok(fresh.some((entry) => entry.tool === 'gh' && wakeSameArgs(entry.args, args)), `${name}: fresh ${args.join(' ')}\n${said}`);
      }
      for (const command of [
        ['merge-base', '--is-ancestor', proof.commit, f.fetched],
        ['log', '-1', '--format=%B', proof.commit],
      ]) assert.ok(fresh.some((entry) => entry.tool === 'git' && wakeSameArgs(entry.command, command)), `${name}: saved commit ${command.join(' ')}`);
      assert.deepEqual(trace.filter(wakeGitEffect), [], name);
      assert.deepEqual(f.targets(card), wakeAbsent, name);
    };
    const attempt = wakeOutcome(f.effect());
    const { trace, after, writes, said } = attempt;
    const rmAttempted = close === 'pane';
    assert.deepEqual(writes, rmAttempted ? [closePane, nativeRm] : [closePane], `${name}\n${said}`);
    const at = (command) => trace.findIndex((entry) => wakeSameArgs([entry.tool, ...entry.args], command));
    const closeAt = at(closePane);
    const rmAt = at(nativeRm);
    assertFresh(attempt, closeAt);
    assertWakeInventories(trace.slice(0, closeAt), address, pane, { panePresent: true, record });
    if (rmAttempted) {
      assert.ok(closeAt < rmAt, name);
      const between = trace.slice(closeAt + 1, rmAt);
      assertWakeInventories(between, address, pane, { panePresent: false, record });
      assert.ok(between.some((entry) => entry.tool === 'hc' && wakeSameArgs(entry.args, ['get', address, '--json']) &&
        entry.value.created_ms === record.created_ms && entry.value.state === 'finished'), name);
    }
    assertWakeInventories(trace.slice(Math.max(closeAt, rmAt) + 1), address, pane,
      { panePresent: paneRemains, record: recordRemains ? record : undefined, hidden: Number(incomplete) });
    assert.equal(wakePane(after.listings, address, pane), paneRemains, name);
    assert.deepEqual(after.records[address], recordRemains ? record : undefined, name);
    if (paneRemains || recordRemains || incomplete) {
      wakeHeld(attempt, address);
      assert.deepEqual(wakeProofBytes(proof), originalProof, name);
    } else {
      assert.equal(attempt.result.status, 0, `${name}\n${said}`);
      assert.deepEqual(wakeProofBytes(proof), { checkpoint: null, witness: null }, name);
    }
    if (retry) {
      wakeChangeNative(f, (world) => { world.behavior = {}; });
      const resumed = wakeOutcome(f.effect());
      const rmAt = resumed.trace.findIndex((entry) => wakeSameArgs([entry.tool, ...entry.args], nativeRm));
      assert.equal(resumed.result.status, 0, resumed.said);
      assert.deepEqual(resumed.writes, retry === 'record' ? [nativeRm] : [], 'the already absent pane never closes a second time');
      assertFresh(resumed, rmAt);
      if (retry === 'record') {
        const before = resumed.trace.slice(0, rmAt);
        assertWakeInventories(before, address, pane, { panePresent: false, record });
        assert.ok(before.some((entry) => entry.tool === 'hc' && wakeSameArgs(entry.args, ['get', address, '--json']) &&
          entry.value.created_ms === record.created_ms && entry.value.state === 'finished'));
      }
      assertWakeInventories(resumed.trace.slice(rmAt + 1), address, pane, { panePresent: false, record: undefined });
      assert.equal(wakePane(resumed.after.listings, address, pane), false);
      assert.equal(resumed.after.records[address], undefined);
      assert.deepEqual(wakeProofBytes(proof), { checkpoint: null, witness: null });
    }
  }
});

// new behaviour: a stored proof or a finished native record alone never authorizes retirement.
test('ANTI-REGRESSION: coordinator sweep holds invalid or superseded local proof', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const cases = [
    'corrupt checkpoint', 'changed origin', 'reopened card', 'unreadable card', 'missing receipts',
    'missing receipts after local cleanup',
    'same-path checkout replacement', 'same-commit branch replacement', 'replacement native generation',
    'incomplete app inventory', 'incomplete core inventory', 'unlinked legacy stopped record', 'missing original commits',
  ];
  for (const reason of cases) {
    const afterLocalCleanup = reason === 'missing receipts after local cleanup';
    const missingReceipts = reason === 'missing receipts' || afterLocalCleanup;
    const card = missingReceipts ? 5 : reason === 'missing original commits' ? 6 : 9;
    const f = wakeSweepFixture(t, { local: [card], lastTab: false, finished: true });
    const address = f.addressOf(card);
    const proof = wakePending(f, card);
    // Leave an original target exposed to any unsafe local effect, except where the case models prior removal.
    if (reason === 'same-path checkout replacement') {
      f.inRoot('worktree', 'remove', f.checkout(card));
      f.inRoot('worktree', 'add', '-q', f.checkout(card), `job/${card}`);
      assert.notDeepEqual(wakeIdentity(f.checkout(card)), proof.original.worktree);
      assert.equal(f.git(f.checkout(card), 'rev-parse', 'HEAD'), proof.commit);
    } else if (reason === 'same-commit branch replacement') {
      f.git(f.checkout(card), 'checkout', '--detach', proof.commit);
      f.inRoot('branch', '-D', '--', `job/${card}`);
      f.inRoot('branch', `job/${card}`, proof.commit);
      assert.notDeepEqual(wakeIdentity(proof.branchLog), JSON.parse(proof.bytes).targets.branch.identity);
      assert.equal(f.targets(card).branch, proof.commit);
    } else if (reason === 'unlinked legacy stopped record') {
      wakeRemoveLocal(f, card);
      unlinkSync(proof.checkpoint);
      unlinkSync(proof.witness);
      wakeChangeNative(f, (world) => { world.records[address].labels['fabraik.stopped'] = 'limit'; });
    } else if (reason === 'missing original commits') {
      wakeRemoveLocal(f, card);
      const pending = JSON.parse(proof.bytes);
      pending.commits = { head: null, tip: null, temporary: [] };
      pending.targets.branch = null;
      writeFileSync(proof.checkpoint, `${JSON.stringify(pending)}\n`);
    } else if (reason === 'corrupt checkpoint') {
      writeFileSync(proof.checkpoint, '{invalid json\n');
    } else if (reason === 'changed origin') {
      const slug = 'github.com/example/replaced';
      f.inRoot('remote', 'set-url', 'origin', `https://${slug}.git`);
      f.providerReply(f.issueRead(card).map((arg) => arg === 'github.com/example/one' ? slug : arg),
        '{"state":"CLOSED","stateReason":"COMPLETED"}');
      f.providerReply(f.pullRead(card).map((arg) => arg === 'github.com/example/one' ? slug : arg), '[]');
    } else if (reason === 'reopened card') {
      f.providerReply(f.issueRead(card), '{"state":"OPEN","stateReason":"REOPENED"}');
    } else if (reason === 'unreadable card') {
      f.providerReply(f.issueRead(card), null);
    } else if (missingReceipts) {
      const [pr] = f.pulls.get(card);
      if (afterLocalCleanup) wakeRemoveLocal(f, card);
      // The authentic commit and its fetched ancestry stay unchanged. Only the current provider receipt disappears.
      f.providerReply(f.pullRead(card), JSON.stringify([{ ...pr, body: 'Delivered with no published run receipt.' }]));
    } else if (reason === 'replacement native generation') {
      wakeChangeNative(f, (world) => { world.records[address].created_ms += 1; });
    } else {
      wakeChangeNative(f, (world) => {
        world.behavior = reason === 'incomplete app inventory' ? { appIncomplete: true } : { coreIncomplete: 'always' };
      });
    }
    const targets = f.targets(card);
    const physical = [f.checkout(card), proof.original.gitAdmin.path, proof.branchLog].map((path) => existsSync(path) ? wakeIdentity(path) : null);
    const native = f.readNative();
    const saved = wakeProofBytes(proof);
    const observed = wakeOutcome(f.effect());
    if (['corrupt checkpoint', 'changed origin', 'incomplete app inventory', 'incomplete core inventory'].includes(reason)) {
      assert.equal(observed.result.status, 4, `${reason}\n${observed.said}`);
      assert.match(observed.said, /held: \S|not swept: \S/);
    } else wakeHeld(observed, address);
    assert.deepEqual(observed.writes, [], reason);
    assert.deepEqual(observed.trace.filter(wakeGitEffect), [], reason);
    assert.deepEqual(f.targets(card), targets, reason);
    assert.deepEqual(physical, [f.checkout(card), proof.original.gitAdmin.path, proof.branchLog]
      .map((path) => existsSync(path) ? wakeIdentity(path) : null), reason);
    assert.deepEqual(observed.after, native, reason);
    assert.deepEqual(wakeProofBytes(proof), saved, reason);
  }
});

// new behaviour: the home selects a clone and proves it before any origin, settings or inventory read in that clone.
test("ANTI-REGRESSION: coordinator sweep retires only the proved repository's same-number job", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const card = 6;
  const f = wakeSweepFixture(t, { local: [card], enrolled: 'selected', addressPrefix: 't1' });
  const other = wakeSweepFixture(t, { local: [card], enrolled: 'unselected', addressPrefix: 't2' });
  const address = f.addressOf(card);
  const pane = f.paneOf(card);
  const otherAddress = other.addressOf(card);
  const otherWorld = other.readNative();
  const [otherSpace] = otherWorld.listings.spaces;
  const otherKeeper = otherSpace.tabs.find(({ id }) => id === 'tb-unselected-shell');
  otherKeeper.terminals = [{ terminal: 't2', pane: 'p-t2' }];
  wakeChangeNative(f, (world) => {
    world.listings.spaces.push(otherSpace);
    world.records[otherAddress] = otherWorld.records[otherAddress];
    world.records.t2 = { ...otherWorld.records.t1, address: 't2' };
  });
  const projects = [['selected', f.root, 7], ['unselected', other.root, 8]].map(([name, path, project]) => ({
    name, path, repository: `${ENROLLED_OWNER}/${name}`, board: { tracker: 'github', owner: ENROLLED_OWNER, project }, coordinated: true,
  }));
  mkdirSync(join(f.launchRoot, '.agents'));
  writeFileSync(join(f.launchRoot, '.agents', 'home-projects.json'), JSON.stringify({ projects }));
  writeFileSync(join(f.launchRoot, '.agents', 'factory-settings.json'), settingsText());
  f.git(f.launchRoot, 'add', '--', '.agents');
  f.git(f.launchRoot, 'commit', '-qm', 'enroll both fixture repositories');
  f.providerReply(other.issueRead(card), '{"state":"CLOSED","stateReason":"COMPLETED"}');
  f.providerReply(other.pullRead(card), '[]');
  const otherWitness = join(dirname(dirname(f.coordinates.bytes(card).witness)),
    wakeHash(other.root), basename(other.coordinates.bytes(card).witness));
  mkdirSync(dirname(otherWitness), { mode: 0o700 });
  writeFileSync(otherWitness, other.original.get(card), { mode: 0o600 });
  const retained = other.targets(card);
  const { result, said, trace, writes, after } = wakeOutcome(f.effect(['sweep', '--project', 'selected']));
  assert.equal(result.status, 0, said);
  assert.deepEqual(writes, [wakeClose(pane), ['hc', 'rm', address]], said);
  assert.deepEqual(f.targets(card), wakeAbsent);
  assert.deepEqual(other.targets(card), retained);
  assert.equal(wakeBytes(otherWitness), other.original.get(card));
  assert.equal(wakeBytes(f.coordinates.bytes(card).witness), null);
  assert.equal(wakeBytes(f.coordinates.bytes(card).checkpoint), null);
  assert.deepEqual(after.listings.spaces.find(({ folder }) => folder === other.root), otherSpace);
  assert.deepEqual(after.records[otherAddress], otherWorld.records[otherAddress]);
  assert.equal(after.records[address], undefined);
  assert.equal(wakePane(after.listings, address, pane), false);

  const git = trace.flatMap(({ tool, args, cwd, command }, index) => tool === 'git' ? [{
    folder: args[0] === '-C' ? resolve(cwd, args[1]) : cwd, command, index,
  }] : []);
  const selected = git.filter(({ folder }) => folder === f.root);
  assert.ok(git.some(({ index, folder, command }) => index < selected[0]?.index && folder === f.launchRoot &&
    command[0] === 'rev-parse' && (command.includes('--git-common-dir') || command.includes('--show-toplevel'))),
  'the home root is resolved before clone preflight');
  assert.deepEqual(selected.slice(0, 6).map(({ command }) => command), [
    ['config', '--show-origin', '-z', '--get', 'core.hooksPath'],
    ['config', '--show-origin', '-z', '--get-regexp', '^hook\\.'],
    ['config', '--show-origin', '-z', '--get', 'core.fsmonitor'],
    ['rev-parse', '--path-format=absolute', '--git-path', 'hooks'],
    ['rev-parse', '--path-format=absolute', '--git-path', 'modules'],
    ['ls-files', '--stage', '-z'],
  ]);
  assert.ok(selected.slice(6).some(({ command }) => command.includes('remote.origin.url')));
  assert.ok(selected.slice(6).some(({ command }) => command[0] === 'show' &&
    command.some((arg) => arg.endsWith(':.agents/factory-settings.json'))));
  assert.ok(selected.slice(6).some(({ command }) => wakeSameArgs(command.slice(0, 2), ['worktree', 'list'])));
  assert.deepEqual(git.filter(({ folder }) => folder === other.root || folder.startsWith(other.root + sep)), []);
  for (const expected of [f.issueRead(card), f.pullRead(card)]) {
    assert.ok(trace.some(({ tool, args }) => tool === 'gh' && wakeSameArgs(args, expected)), said);
  }
  assert.deepEqual(trace.filter(({ tool, args }) => tool === 'gh' && args.includes(`github.com/${ENROLLED_OWNER}/unselected`)), []);
  assert.deepEqual(trace.filter(({ tool, args }) => tool === 'hc' && args[0] === 'get' && args[1] === otherAddress), []);
  const removed = trace.findLastIndex(({ tool, args }) => tool === 'hc' && wakeSameArgs(args, ['rm', address]));
  assertWakeInventories(trace.slice(removed + 1), address, pane, { panePresent: false, record: undefined });
});

// new behaviour: native terminal membership omits Help and does not prove the pane is the last content of the tab.
test('ANTI-REGRESSION: coordinator sweep closes only the exact pane with native help present', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  for (const scenario of ['Help remains', 'sole terminal pane cascades', 'last tab', 'live descendant']) {
    const card = 6;
    const lastTab = scenario === 'last tab';
    const f = wakeSweepFixture(t, { local: [card], lastTab });
    const address = f.addressOf(card);
    const pane = f.paneOf(card);
    const tab = f.tabOf(card);
    const proof = wakePending(f, card);
    const saved = wakeProofBytes(proof);
    const child = 't68';
    wakeRemoveLocal(f, card);
    wakeChangeNative(f, (world) => {
      world.behavior.close = scenario === 'sole terminal pane cascades' ? 'both' : 'pane';
      if (scenario === 'Help remains') world.help[tab] = { pane: 'p-help', name: 'Help' };
      if (scenario === 'live descendant') {
        world.records[child] = { ...liveRecord({ foregroundPid: 187 }), address: child, name: 'Child',
          parent: address, cwd: f.root, created_ms: 1795089990000 };
      }
    });
    const start = f.readNative();
    const observed = wakeOutcome(f.effect());
    const { trace, after, writes, said } = observed;
    const firstEffect = trace.findIndex(({ tool, args }) => tool === 'herdr-app' && args[0] === 'do');
    const originalTab = start.listings.spaces[0].tabs.find(({ id }) => id === tab);
    assert.deepEqual(originalTab.terminals, [{ terminal: address, pane }]);
    assertWakeInventories(firstEffect === -1 ? trace : trace.slice(0, firstEffect), address, pane,
      { panePresent: true, record: f.records[address] });
    if (lastTab || scenario === 'live descendant') {
      wakeHeld(observed, address);
      assert.deepEqual(writes, [], scenario);
      assert.deepEqual(after, start, scenario);
      assert.deepEqual(wakeProofBytes(proof), saved, scenario);
      if (lastTab) assert.deepEqual(start.listings.spaces[0].tabs.map(({ id }) => id), [tab]);
      else {
        assert.equal(wakeAppMembership(start.listings).some(({ terminal }) => terminal === child), false);
        assert.ok(trace.some((entry) => wakeCoreList(entry) && entry.value.hidden_finished === 0 &&
          entry.value.terminals.some(({ address: listed, parent, state }) => listed === child && parent === address && state === 'live')));
      }
      continue;
    }
    const helpRemains = scenario === 'Help remains';
    assert.equal(observed.result.status, 0, said);
    assert.deepEqual(writes, helpRemains ? [wakeClose(pane), ['hc', 'rm', address]] : [wakeClose(pane)], scenario);
    assert.deepEqual(after.listings.spaces[0].tabs.find(({ id }) => id === tab),
      helpRemains ? { ...originalTab, terminals: [] } : undefined);
    assert.deepEqual(after.help, helpRemains ? { [tab]: { pane: 'p-help', name: 'Help' } } : {});
    if (helpRemains) assert.match(said, /(?:tab|content).*retain|retain.*(?:tab|content)/i);
    const lastEffect = trace.findLastIndex(({ tool, args }) => (tool === 'herdr-app' && args[0] === 'do') || (tool === 'hc' && args[0] === 'rm'));
    assertWakeInventories(trace.slice(lastEffect + 1), address, pane, { panePresent: false, record: undefined });
    assert.equal(after.records[address], undefined);
    assert.deepEqual(wakeProofBytes(proof), { checkpoint: null, witness: null });
  }
});
