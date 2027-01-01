// herdr-queue-fixtures.mjs: fixtures shared by the Herdr queue test files.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, utimesSync,
  writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const QUEUE = fileURLToPath(new URL('../../.agents/herdr/fabraik-queue/queue.mjs', import.meta.url));
// What `queue.mjs` prints on stderr, with exit 2, for any argument shape it does not take.
export const QUEUE_USAGE = 'usage: node queue.mjs refresh [<terminals>] --home <dir> | menus [<terminals>] --home <dir> | clear-digest --home <dir> | act <key> <action> <version> [<reply>|<proposal>] --home <dir> | undo <key> <action> <record> --home <dir> | move <key> <move> <version> [<place>] --home <dir> | report <key> --home <dir> | proof <key> <head> <identity> --home <dir> | show-first <key> on --home <dir> | show-first <key> off <terminals> [<head> <identity> [<terminal> <askId>]] --home <dir> | waiting-menu <terminal> --home <dir> | answer-menu <terminal> <askId> --answer <json> [--covers=<line> [--shown=<question>]] --home <dir> | notify [--initialize] --home <dir> | open-coordinator <repository> <claude|codex|antigravity> --home <dir> | delegate on <terminal> <until> --home <dir> | delegate <off|status> --home <dir> | delegate check <terminal> --home <dir> | delegate digest [<window>] --home <dir> | settings-read --home <dir> | settings-cap <off|n> --home <dir> | settings-save <repository> <change>... --home <dir> | settings-pull <repository> <change>... --home <dir> | settings-undo <repository> <commit> --home <dir> | settings-pulls <repository> [<number>...] --home <dir> | worker-menus <terminal>... | worker-answer <terminal> <askId> <digest> <generation> --answer <json> | remote-wait <seen> --home <dir> | remote-menus [<machine>...] --home <dir> | remote-answer <machine> <machineId> <terminal> <askId> <digest> <generation> --answer <json> --home <dir>\n';

export const A = join('/', 'repos', 'a');
export const B = join('/', 'repos', 'b');

export const RELEASE = { tag: 'v1.0.0', id: 1, assetId: 2, digest: `sha256:${'a'.repeat(64)}` };

// The panel files a release installs under <home>/mods/fabraik-queue/, which the machine record's `files` hash.
const PANEL_FILES = { 'main.js': 'panel drawing bytes', 'queue.mjs': 'panel aggregator bytes' };
export const sha256 = (text) => createHash('sha256').update(text).digest('hex');

// The release part of a machine record that matches PANEL_FILES.
export const releaseReceipt = () => ({
  format: 1,
  release: RELEASE,
  files: Object.fromEntries(Object.entries(PANEL_FILES).map(([name, bytes]) => [name, sha256(bytes)])),
});

export function writePanelFiles(home) {
  const panel = join(home, 'mods', 'fabraik-queue');
  mkdirSync(panel, { recursive: true });
  for (const [name, bytes] of Object.entries(PANEL_FILES)) writeFileSync(join(panel, name), bytes);
}

export function temporaryFolder(t, prefix) {
  const folder = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

// A temporary Herdr home with its state folder and, unless `record` is undefined, the machine record: `record` is
// written as JSON unless it is already text.
export function temporaryHome(t, record) {
  const home = temporaryFolder(t, 'herdr-queue-home-');
  const state = join(home, 'fabraik-queue');
  mkdirSync(state);
  if (record !== undefined) {
    writeFileSync(join(state, 'machine.json'), typeof record === 'string' ? record : JSON.stringify(record));
  }
  return { home, state, cache: () => JSON.parse(readFileSync(join(state, 'queue.json'), 'utf8')) };
}

// Installs a release in `home`: the record lists `repositories` and its receipt matches the panel files written there;
// `fields` override the record.
export function installRelease(home, repositories, fields) {
  mkdirSync(join(home, 'fabraik-queue'), { recursive: true });
  writeFileSync(join(home, 'fabraik-queue', 'machine.json'), JSON.stringify({ ...releaseReceipt(), repositories, ...fields }));
  writePanelFiles(home);
}

// A temporary home installed from a release.
export function releasedHome(t, repositories, fields) {
  const made = temporaryHome(t);
  installRelease(made.home, repositories, fields);
  return made;
}

export const collectorDocument = (fields) => ({
  format: 1,
  release: 'v1.0.0',
  host: 'this-machine',
  readAt: '2026-11-09T12:00:00Z',
  fetchedAt: null,
  sources: [{ name: 'board', ok: true }],
  items: [],
  digest: [],
  board: { cards: [] },
  ...fields,
});

// One herdr-core terminal as the panel passes it to a refresh: its address, its status report (`{ state, app }` or null)
// and the folder of its running program, left out where `folder` is undefined; and the list text a refresh is given.
export const terminal = (address, report, folder) => ({ address, report, folder });
export const terminalList = (list) => JSON.stringify(list);
export const NO_TERMINALS = terminalList([]);
// One coordinated job's terminal as Herdr's `terminals()` gives the panel, working on card 7 with the labels the coordinator
// writes; `fields` are labels over them.
export const jobTerminal = (address, fields = {}) => ({
  address, labels: { 'fabraik.role': 'job', 'fabraik.card': '7', 'fabraik.runstart': '2026-11-01T08:00:00Z', ...fields },
  report: { state: 'working', app: 'claude-code' }, program: CLAUDE_CODE, state: 'live',
});

export const PULLS_REPOSITORY = 'https://github.com/standin/settings';
export const pullUrl = (number) => `${PULLS_REPOSITORY}/pull/${number}`;

export const pullDoc = (number, fields = {}) => ({
  number, url: pullUrl(number), state: 'pending', hold: 'owed', changes: [{ key: 'planApproval', from: false, to: true }], ...fields,
});

export const MERGE_SHA = 'd'.repeat(40);

export const reportDocument = (fields) => ({
  format: 1,
  sha: MERGE_SHA,
  pull: { number: 12, title: 'Show the report', url: 'https://github.com/o/r/pull/12' },
  card: { number: 9, title: 'Merged work shows its report' },
  changed: 'The queue panel shows a report.',
  checks: ['Passed: the focused tests', 'Failed: none', 'Untested: nothing'],
  receipts: { unread: 'the saved write-up has no test receipts' },
  noScreen: false,
  outcome: 'nothing',
  level: 'when-needed',
  screenshots: [],
  ...fields,
});

// FNV-1a, 32 bits, as published (offset basis 0x811c9dc5, prime 0x01000193) over the UTF-16 code units of `text`, in BigInt
// so it shares nothing with the product's `Math.imul` form, as eight lowercase hex characters. The product names a kept
// report `<sha>-<digest of its repository>.json`; "a" hashes to e40c292c.
export function fnv1a32(text) {
  let hash = 0x811c9dc5n;
  for (let at = 0; at < text.length; at += 1) hash = ((hash ^ BigInt(text.charCodeAt(at))) * 0x01000193n) & 0xffffffffn;
  return hash.toString(16).padStart(8, '0');
}
export const keptNameOf = (repository, sha) => `${sha}-${fnv1a32(repository)}.json`;

// --- Enrolled projects read through their Home ---
//
// A registered repository holding `.agents/home-projects.json` is a Home: the panel reads its roster, `--projects`, and
// reads each enrolled clone through the Home's reader with `--project=<name> --clone=<clone>`, never through a script
// inside the product. The doubles record `(repository, via)`; a call for the clone with no `via` is a product read. Each
// source's titles are its own, so a product read shows in what the panel draws.

export const ENROLLED = 'enrolled';
export const ENROLLED_CARD = 27;
export const HOME_OWN_TITLE = "The Home's own card";
export const ENROLLED_TITLE = 'Enrolled card read through the Home';
export const PRODUCT_TITLE = "Card the product's own reader printed";
export const OTHER_TITLE = 'Card of a repository outside the Home';

// A Home repository with its project list, the enrolled clone under its `projects/`, and the documents each source gives.
export function homeRoute(t) {
  // eslint-disable-next-line no-restricted-syntax -- plain realpath: uncompared, test Home folder only joined and written under
  const base = realpathSync(temporaryFolder(t, 'herdr-queue-home-route-'));
  const homeRepository = join(base, 'home');
  const clone = join(homeRepository, 'projects', ENROLLED);
  const other = join(base, 'other');
  for (const folder of [join(homeRepository, '.agents'), join(homeRepository, 'scripts'), clone, other]) mkdirSync(folder, { recursive: true });
  writeFileSync(join(homeRepository, '.agents', 'home-projects.json'), JSON.stringify({ projects: [{ name: ENROLLED, path: clone,
    repository: 'enrolled-owner/enrolled', repositoryId: 'R_enrolled', board: { tracker: 'github', owner: 'enrolled-owner', project: 7 }, coordinated: true }] }));
  const version = 'c'.repeat(64);
  const card = (title) => ({ card: ENROLLED_CARD, title, category: 'merge', decisionCard: 'Ship it.', visual: 'none', version });
  const documents = {
    own: collectorDocument({ items: [{ card: 3, title: HOME_OWN_TITLE, category: 'question', question: 'Which one?' }] }),
    enrolled: collectorDocument({ items: [card(ENROLLED_TITLE)] }),
    product: collectorDocument({ items: [card(PRODUCT_TITLE)] }),
    other: collectorDocument({ items: [{ card: 4, title: OTHER_TITLE, category: 'question', question: 'Which other?' }] }),
  };
  const roster = { format: 1, projects: [{ name: ENROLLED, path: clone }] };
  const calls = [];
  const rosters = [];
  // `via` is optional so the double also takes the one-argument call a panel that never routes through the Home makes.
  /** @type {(repository: string, via?: { home: string, name: string }) => unknown} */
  const runCollector = (repository, via) => {
    calls.push({ repository, via });
    if (repository === homeRepository && via === undefined) return structuredClone(documents.own);
    if (repository === other && via === undefined) return structuredClone(documents.other);
    if (repository === clone && via === undefined) return structuredClone(documents.product);
    if (repository === clone && via?.home === homeRepository && via?.name === ENROLLED) return structuredClone(documents.enrolled);
    throw new Error(`no document for ${repository} ${JSON.stringify(via)}`);
  };
  const productReads = () => calls.filter(({ repository, via }) => repository === clone && via === undefined);
  const titles = (cache) => cache.items.map((item) => item.title).filter(Boolean);
  return { base, homeRepository, clone, other, version, documents, roster, calls, rosters, runCollector, productReads, titles };
}

// A stub reader that records each call's arguments and folder in `record` and prints `replies.own` with no argument, the
// roster for `--projects`, `replies.report` for `report`, `replies.proof` for `proof` and `replies.enrolled` for an enrolled read;
// any other call fails.
export function recordingReader(record, replies) {
  return [
    "import { appendFileSync } from 'node:fs';",
    'const args = process.argv.slice(2);',
    `appendFileSync(${JSON.stringify(record)}, JSON.stringify({ args, cwd: process.cwd(), notifications: process.env.FABRAIK_QUEUE_NOTIFICATIONS ?? null }) + '\\n');`,
    `const replies = ${JSON.stringify(replies)};`,
    "const reply = args.length === 0 ? replies.own : args[0] === '--projects' ? replies.projects"
      + " : args[0] === 'report' ? replies.report : args[0] === 'proof' ? replies.proof : args.some((arg) => arg.startsWith('--project=')) ? replies.enrolled : undefined;",
    "if (reply === undefined) { process.stderr.write('this stub takes no ' + args.join(' ')); process.exit(1); }",
    'process.stdout.write(JSON.stringify(reply));',
    '',
  ].join('\n');
}

// The panel (.agents/herdr/fabraik-queue/main.js) imports modules only Herdr's host provides. The test compiles its text
// with the three host imports replaced by one line that takes the same names from a stub passed in, so the
// panel's own render() and click handlers run. The stub kit follows the kit's own types (gpui-kit.d.ts): its elements
// record their children, calls, click and key handlers, and a table row, head or cell its one-based `index`; a switch
// records its `checked` and `on_change` as calls; `InputState` holds a value the test types; `cx` records the focus
// handles made; a `ScrollHandle` records each index it is asked to `scroll_to_item` and gives as its offset, view and content
// size the `at`, `view` and `content` a test sets, zero until then, and `host.scrolls` lists the handles made;
// a disabled button ignores a click.
const PANEL = fileURLToPath(new URL('../../.agents/herdr/fabraik-queue/main.js', import.meta.url));
const HOST_IMPORT = /^import \{ ([^}]*) \} from "(gpui-kit|gpui-base|herdr)";\n/gm;

// Each distinct panel source compiles once and runs anew per host: Node never frees an imported module, so importing a
// copy per host would fill the heap.
const programs = new Map();
function panelProgram(source, imports) {
  if (!programs.has(source)) {
    const names = imports.map((found) => found[1]).join(', ').replaceAll(' as ', ': ');
    const exported = /^export default class Queue /m;
    assert.ok(exported.test(source), 'the panel exports the class Queue as its default');
    const body = source.replace(HOST_IMPORT, '').replace(exported, 'class Queue ');
    programs.set(source, new Function(`'use strict';\nconst { ${names} } = arguments[0];\n${body}\nreturn Queue;`));
  }
  return programs.get(source);
}

export function element(kind, elementId, fields) {
  const record = { kind, elementId, kids: [], click: null, keyDown: null, linkClick: null, calls: [], ...fields };
  const self = new Proxy(record, {
    get(target, name) {
      if (typeof name !== 'string') return undefined;
      // An element is not a promise, so awaiting a tree returns it.
      if (name === 'then') return undefined;
      if (Object.hasOwn(target, name)) return target[name];
      if (name === 'child') return (kid) => { target.kids.push(kid); return self; };
      if (name === 'children') return (kids) => { target.kids.push(...kids); return self; };
      if (name === 'when') return (condition, build) => { if (condition) build(self); return self; };
      if (name === 'id') return (value) => { target.elementId = value; return self; };
      if (name === 'on_click') return (handler) => { target.click = handler; return self; };
      if (name === 'on_key_down') return (handler) => { target.keyDown = handler; return self; };
      if (name === 'on_link_click') return (handler) => { target.linkClick = handler; return self; };
      return (...args) => { target.calls.push([name, args]); return self; };
    },
  });
  return self;
}

// What Herdr keeps of a field of a shared value: an absent one comes back as null, at every depth.
const asHerdrKeeps = (value) => {
  if (value === undefined) return null;
  if (Array.isArray(value)) return value.map(asHerdrKeeps);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([name, field]) => [name, asHerdrKeeps(field)]));
};

export const called = (node, name) => node.calls.filter(([found]) => found === name).map(([, args]) => args);
export const isDisabled = (node) => called(node, 'disabled').at(-1)?.[0] === true;

// Loads a fresh copy of the panel against a stub host whose `exec` records its calls and resolves `execResult`, or, when it is a
// function, what it returns given the call's arguments.
// `props()` gives the panel `props`, as Herdr gives a mod the props it was opened with; `run` records each Herdr command
// in `runs` and returns null, as Herdr's does, so a panel that imports it shows each command it ran; `openOverlay` records
// each spec in `overlays` and returns `overlay-<n>`, and `closeOverlay` records each id in `closedOverlays` and returns null.
// `shared()` reads `sharedState` and `setShared()` writes it, keeping an absent field inside the value as null, as Herdr
// does; each write is recorded in `sets` with the value as passed. `settings()` gives `settingsValue`,
// live, as Herdr's gives the person's settings, such as `zoom`; none unless a test sets it. `theme()` gives `theme`, live,
// or each role's own name unless a test sets it, and `themes()` gives `themes`, live, or no preset.
// `timers` records each `cx.timer.every` as `{ ms, handler, cancelled, cancel }`, which a test runs through `host.cx`.
// `oneShots` records each `cx.timer.after` still waiting as `{ ms, handler }`, apart from `timers`; none runs by itself,
// and `runDue()` runs those waiting once, in the order they were made.
// `window()` gives `windowValue`, live, a window that shows unless a test sets it.
// `terminals()` gives `terminalList` and `knownAgents()` resolves `agentPrograms`, each an empty list unless a test sets it,
// and each throws or rejects with it when it is an Error, as Herdr's do; `agents()` gives `agentList`, live, as Herdr's
// does, and `setAgentOrder` records each order in `agentOrders`. `panes()`, `spaces()` and `machines()` give `paneList`,
// `spaceList` and `machineList`, live: no pane or space, and this computer's layout read. `watchFolder` records each watch in `watches` as
// `{ path, settled, cancelled }`: it rejects at once where `refusedWatches` maps its path to a cause, `batch(path, paths)`
// resolves the open watch of `path` with that batch and settles what the panel started from it, and its `cancel()` resolves
// it with [], as Herdr's do. A task whose start opens a watch keeps watching for good, so no settle waits for it; `svg` and `image` record the path they draw.
// `exec` records a `remote-wait` in `waits`, not in `calls`, as `{ program, args, settled }`, and leaves it running, so no settle waits for
// the task whose start ran it either; `endWait(result)` ends the one open wait with that result and settles what the panel started from it.
// `setCache` sets the text `readTextFile` gives the panel's own `load()`, none where it is null; while `cacheGate` holds a
// promise, that read takes the text set at its call and resolves only once the promise does, as a slow read would. `files` maps any other path to its text, null where unset, and
// `writeTextFile` writes there only where the path still holds the expected text, null for no file, and the new text is at most 1 MiB, and
// else rejects, as Herdr's does.
// `checking()` gives `checkingValue`, false as in a live window unless a test sets it. `render` is the panel's render, which fails the
// test if it makes an `InputState`, as the kit forbids; `type` types into a drawn input and fires its change handlers, and
// `emit` fires the handlers of one of its other events, such as `focus`, `blur` and `submit`, which Enter fires.
// Focus handles hold focus one at a time, as a window does; `notified` counts `cx.notify` calls; `stopped` counts `cx.stop_propagation` calls; `opened` lists the
// address of each `cx.open_url`; a host import renamed
// with `as` keeps its new name. `bindings` records `cx.bind_keys`; `clipboard` is the text, or undefined, that `cx.read_from_clipboard` gives, and `clipboardReads` counts those reads.
// By default `init` runs at load with a `spawn` that starts nothing, so no start-up work runs. With `lifecycle`, `init` waits
// for `started()`, which runs it with the recording `cx`, so a test sets the cache first, and settles every task it started.
// `reopen()` starts a second view made from the module already loaded, as closing a view and opening it again does: the
// module's own state lasts, the view's does not.
/**
 * @typedef {{ code: number, stdout: string, stderr: string }} ExecResult
 * @typedef {ExecResult | ((program: string, args: string[], options?: { timeout?: number }) => ExecResult | Promise<ExecResult>)} Exec what the stub `exec` resolves
 * @typedef {any} PanelHost any because typing the host as an object with named members, or an index of unknown, fails tsc at about 700 uses (TS18046 'host.render' is of type 'unknown') across tests that set and read its fields freely
 */
/**
 * @param {Exec} execResult
 * @param {object} [props]
 * @param {{ lifecycle?: boolean }} [options]
 * @returns {Promise<PanelHost>}
 */
export async function loadPanel(execResult, props = {}, { lifecycle = false } = {}) {
  const source = readFileSync(PANEL, 'utf8');
  const imports = [...source.matchAll(HOST_IMPORT)];
  assert.deepEqual(imports.map((found) => found[2]), ['gpui-kit', 'gpui-base', 'herdr'], 'the panel imports the three host modules once each');
  const calls = [];
  const runs = [];
  const timers = [];
  const oneShots = [];
  const handles = [];
  const scrolls = [];
  const bindings = [];
  const madeWhileRendering = [];
  let cacheText;
  let rendering = false;
  // Real Herdr refuses a focus while a mod renders, so the fakes do too.
  const refuseFocusWhileRendering = () => {
    if (rendering) throw new Error('FocusHandle.focus() cannot run during render or layout; mutate state from an event handler');
  };
  // The task whose start is running, which a watch or a remote wait opened during it marks as a watcher.
  /** @type {{ watcher?: boolean } | null} */
  let starting = null;
  let host;
  const Queue = panelProgram(source, imports)({
    View: class {},
    // The kit's Select holds its Popup, which draws its trigger and, once given one, its content.
    Select: { new: (id) => element('select', id) },
    Popup: { new: (id, trigger) => element('popup', id, { kids: [trigger], content(body) { this.kids.push(body); return this; } }) },
    div: () => element('div'),
    svg: (path) => element('svg', undefined, { path }),
    image: (path) => element('image', undefined, { path }),
    v_flex: () => element('v_flex'),
    h_flex: () => element('h_flex'),
    TextView: { markdown: (id, text) => element('markdown', id).child(text) },
    Button: { new: (id) => element('button', id) },
    Switch: { new: (id) => element('switch', id) },
    Toggle: { new: (id) => element('toggle', id) },
    Input: { new: (state) => element('input', undefined, { state }) },
    InputState: {
      new: (options = {}) => {
        if (rendering) madeWhileRendering.push(options);
        const handlers = { change: [], focus: [], blur: [], submit: [], paste_other: [] };
        return {
          placeholder: options.placeholder,
          text: options.value ?? '',
          /** @type {{ start: number, end: number } | null} */
          selection: null,
          focused: false,
          handlers,
          value() { return this.text; },
          set_value(next) { this.text = typeof next === 'string' ? next : next.text; },
          // Typing and `replace` put the cursor after the text; a selection a test sets holds until then. Like the host's
          // documented minimum, `replace` fires no handler.
          replace(text) {
            const { start, end } = this.selected_range();
            this.text = this.text.slice(0, start) + text + this.text.slice(end);
            this.selection = { start: start + text.length, end: start + text.length };
          },
          selected_range() { return this.selection ?? { start: this.text.length, end: this.text.length }; },
          set_selected_range(range) { this.selection = range; },
          on(event, handler) { handlers[event].push(handler); return true; },
          focus() { refuseFocusWhileRendering(); this.focused = true; },
          release() { return true; },
        };
      },
    },
    // Herdr documents a scroll handle as made in `init()`, so one made while the panel renders fails the test.
    ScrollHandle: {
      new: () => {
        if (rendering) throw new Error('ScrollHandle.new() cannot run during render; create it in init()');
        /** @type {number[]} */
        const requests = [];
        const handle = { requests, scroll_to_item(index) { requests.push(index); },
          at: { x: 0, y: 0 }, view: { width: 0, height: 0 }, content: { width: 0, height: 0 },
          offset() { return this.at; }, viewport_size() { return this.view; }, content_size() { return this.content; } };
        scrolls.push(handle);
        return handle;
      },
    },
    Progress: { new: (id) => element('progress', id) },
    Table: { new: (id) => element('table', id) },
    TableHeader: { new: (id) => element('table-header', id) },
    TableBody: { new: (id) => element('table-body', id) },
    TableRow: { new: (id, index) => element('table-row', id, { index }) },
    TableHead: { new: (id, index) => element('table-head', id, { index }) },
    TableCell: { new: (id, index) => element('table-cell', id, { index }) },
    exec: async (/** @type {[string, string[], { timeout?: number }?]} */ ...call) => {
      const [program, args] = call;
      if (args[1] === 'remote-wait') {
        if (starting !== null) starting.watcher = true;
        return new Promise((resolve) => {
          const entry = { program, args, settled: false, resolve: (/** @type {ExecResult} */ result) => { entry.settled = true; resolve(result); } };
          host.waits.push(entry);
        });
      }
      calls.push(call);
      return typeof execResult === 'function' ? execResult(...call) : execResult;
    },
    appHome: () => '/herdr/home',
    props: () => props,
    window: () => host.windowValue,
    settings: () => host.settingsValue,
    run: (name, args) => { runs.push([name, args]); return null; },
    openOverlay: (spec) => { host.overlays.push(spec); return `overlay-${host.overlays.length}`; },
    closeOverlay: (id) => { host.closedOverlays.push(id); return null; },
    shared: (key) => host.sharedState[key],
    setShared: (key, value) => { host.sets.push([key, value]); host.sharedState[key] = asHerdrKeeps(value); },
    terminals: () => {
      if (host.terminalList instanceof Error) throw host.terminalList;
      return host.terminalList;
    },
    knownAgents: async () => {
      if (host.agentPrograms instanceof Error) throw host.agentPrograms;
      return host.agentPrograms;
    },
    agents: () => host.agentList,
    panes: () => host.paneList,
    spaces: () => host.spaceList,
    machines: () => host.machineList,
    setAgentOrder: (addresses) => { host.agentOrders.push(addresses); return null; },
    watchFolder: (path) => {
      if (starting !== null) starting.watcher = true;
      const entry = { path, settled: false, cancelled: false };
      /** @type {Promise<unknown> & { cancel?: () => void }} */
      const watch = new Promise((resolve, reject) => {
        entry.resolve = (paths) => { entry.settled = true; resolve(paths); };
        entry.reject = (error) => { entry.settled = true; reject(error); };
      });
      watch.cancel = () => { entry.cancelled = true; entry.resolve([]); };
      host.watches.push(entry);
      if (host.refusedWatches.has(path)) entry.reject(new Error(host.refusedWatches.get(path)));
      return watch;
    },
    theme: () => host.theme ?? new Proxy({}, { get: (_target, name) => String(name) }),
    themes: () => host.themes ?? [],
    readTextFile: async (path) => {
      if (path !== '/herdr/home/fabraik-queue/queue.json') return host.files[path] ?? null;
      assert.notEqual(cacheText, undefined, 'the test set no cache for the panel to read');
      const text = cacheText;
      if (host.cacheGate) await host.cacheGate;
      return text;
    },
    writeTextFile: async (path, text, expected) => {
      if (Buffer.byteLength(text) > 1_048_576) throw new Error(`${path} would be over 1 MiB`);
      if ((host.files[path] ?? null) !== expected) throw new Error(`${path} no longer holds the expected text`);
      host.files[path] = text;
      return null;
    },
    checking: () => host?.checkingValue ?? false,
  });
  const pending = [];
  const cx = {
    spawn: (run) => {
      const outer = starting;
      const task = {};
      starting = task;
      let done;
      try {
        done = run(cx);
      } finally {
        starting = outer;
      }
      if (!task.watcher) pending.push(done);
      return done;
    },
    notify() { host.notified += 1; },
    sleep: async () => {},
    timer: {
      every: (ms, handler) => { const timer = { ms, handler, cancelled: false, cancel() { this.cancelled = true; } }; timers.push(timer); return timer; },
      after: (ms, handler) => { oneShots.push({ ms, handler }); },
    },
    focus_handle: () => {
      const handle = { focused: false, focus() { refuseFocusWhileRendering(); for (const other of handles) other.focused = false; this.focused = true; }, is_focused() { return this.focused; }, release: () => true };
      handles.push(handle);
      return handle;
    },
    stop_propagation: () => { host.stopped += 1; },
    open_url: (url) => { host.opened.push(url); },
    bind_keys: (list) => { bindings.push(...list); return list.length; },
    read_from_clipboard: () => { host.clipboardReads += 1; return host.clipboard; },
  };
  let panel = new Queue();
  if (!lifecycle) panel.init({}, { ...cx, spawn() {} });
  // What the tasks a handler started are still doing, from the handler's own start.
  const settled = (before) => Promise.all(pending.slice(before));
  // Settles every task started since `before`, those the tasks started in turn included.
  const drain = async (before) => {
    for (let seen = 0; pending.length - before > seen;) {
      seen = pending.length - before;
      await settled(before);
    }
  };
  // Settles every task a start started.
  const task = async (start) => {
    const before = pending.length;
    start(cx);
    await drain(before);
  };
  // Ends a watch or a wait and settles what its task then starts: it runs on, to its next watch or wait, before the next turn.
  const runOn = async (end) => {
    const before = pending.length;
    end();
    await nextTurn();
    await drain(before);
  };
  const render = () => {
    rendering = true;
    let tree;
    try {
      tree = panel.render(cx);
    } finally {
      rendering = false;
    }
    assert.deepEqual(madeWhileRendering, [], 'the panel makes no InputState while it renders');
    return tree;
  };
  host = {
    panel,
    calls,
    runs,
    cx,
    timers,
    oneShots,
    runDue: () => { for (const { handler } of oneShots.splice(0)) handler(cx); },
    overlays: [],
    closedOverlays: [],
    sharedState: {},
    settingsValue: {},
    windowValue: { visible: true },
    files: {},
    checkingValue: false,
    cacheGate: null,
    sets: [],
    terminalList: [],
    agentPrograms: [],
    agentList: [],
    paneList: [],
    spaceList: [],
    machineList: [{ name: null, layout: 'ready' }],
    agentOrders: [],
    watches: [],
    waits: [],
    refusedWatches: new Map(),
    handles,
    scrolls,
    bindings,
    notified: 0,
    stopped: 0,
    clipboard: undefined,
    clipboardReads: 0,
    opened: [],
    render,
    task,
    started: () => task((recording) => panel.init({}, recording)),
    reopen: () => {
      panel = new Queue();
      host.panel = panel;
      return host.started();
    },
    setCache: (cache) => { cacheText = cache === null ? null : JSON.stringify(cache); },
    batch: async (path, paths) => {
      const open = host.watches.filter((watch) => watch.path === path && !watch.settled);
      assert.equal(open.length, 1, `one watch of ${path} is open, found ${open.length}`);
      await runOn(() => open[0].resolve(paths));
    },
    endWait: async (result) => {
      const open = host.waits.filter((wait) => !wait.settled);
      assert.equal(open.length, 1, `one remote wait is open, found ${open.length}`);
      await runOn(() => open[0].resolve(result));
    },
    click: (button) => {
      const before = pending.length;
      if (!isDisabled(button)) button.click({}, cx);
      return settled(before);
    },
    emit: (input, event) => { for (const handler of input.state.handlers[event]) handler({}, cx); },
    type: (input, text) => {
      input.state.text = text;
      for (const handler of input.state.handlers.change) handler({}, cx);
    },
    press: (keyName) => {
      const before = pending.length;
      const found = [...walk(render())].find(([node]) => node.keyDown);
      assert.ok(found, 'the panel root handles key presses');
      found[0].keyDown({ key: keyName, keystroke: keyName, key_char: keyName, modifiers: { shift: false, control: false, alt: false, platform: false, function: false } }, cx);
      return settled(before);
    },
  };
  return host;
}

// A press of a paste shortcut reaches the view's root as the action its binding names, in the context the root draws; with no
// binding for it the press does nothing, as the host's own Input takes it.
export const PASTE_KEYS = ['ctrl-shift-v', 'shift-insert'];
export function pasteWith(host, keystroke) {
  const binding = host.bindings.find((found) => found.keystroke === keystroke);
  if (!binding) return;
  const root = [...walk(host.render())].find(([node]) => node.keyDown)?.[0];
  assert.ok(root, 'the panel root handles key presses');
  assert.equal(called(root, 'key_context').at(-1)?.[0], binding.context, `${keystroke}: the root is the context its binding names`);
  const handler = called(root, 'on_action').find(([action]) => action === binding.action)?.[1];
  assert.ok(handler, `${keystroke}: the root handles ${binding.action}`);
  handler({ action: binding.action }, host.cx);
}

// What a read of the cache does for a view with no queue command: loads the cache the test set, then reads the Board's
// merge reports, as the end of a refresh does.
export const readCache = (host) => host.task((cx) => cx.spawn(async (cx) => { await host.panel.load(); host.panel.readMerges(cx); }));

export const textOf = (node) => (typeof node === 'string' ? node : node.kids.map(textOf).join(' '));
// A node's text as drawn on one line, its spans joined with no separator.
export const flatText = (node) => (typeof node === 'string' ? node : node.kids.map(flatText).join(''));
export function* walk(node, parent = null) {
  if (typeof node === 'string') return;
  yield [node, parent];
  for (const kid of node.kids) yield* walk(kid, node);
}
export const buttonsIn = (node) => [...walk(node)].map(([found]) => found).filter((found) => found.kind === 'button');
export const labelOf = (node) => called(node, 'accessibility_label').at(-1)?.[0];

// An item's controls: its response buttons hand the item's key, version and action to `queue.mjs act`. The expected
// buttons, texts and commands are written by hand from the plan's Responses, Marks, Progress and Drafts rules, never read
// off the panel.
export const OK = { code: 0, stdout: '', stderr: '' };
export const HOME = '/herdr/home';
export const CHANGED = 'f'.repeat(64);
const BODY = {
  merge: { decisionCard: 'Ship it.', visual: 'none' },
  question: { question: 'Which colour?' },
  suggested: { reason: 'The lead proposes it.' },
  failure: { reason: 'stopped' },
  'usage-limit': { reason: 'limit' },
};
export const digestEntry = { category: 'digest', repository: '/repos/a', sha: 's1', at: '2026-11-09T08:00:00Z', subject: 'merged s1' };

export const keyOf = (card) => `/repos/a#${card}`;
export const versionOf = (card) => card.toString(16).padStart(2, '0').repeat(32);
export const queueItem = (category, card, fields) => ({
  category, key: keyOf(card), card, repository: '/repos/a', title: `a${card}`, version: versionOf(card), ...BODY[category], ...fields,
});
export const panelCache = (items) => ({ format: 2, refreshedAt: new Date().toISOString(), fetchedAt: null, problems: [], digestUnread: [], items });

export async function reload(host, items) {
  host.setCache(panelCache(items));
  await host.panel.load();
}

export const nameOf = (button) => textOf(button).trim();

export const strings = (tree) => [...walk(tree)].flatMap(([node]) => node.kids.filter((kid) => typeof kid === 'string'));
export const nodesOf = (tree, kind) => [...walk(tree)].map(([node]) => node).filter((node) => node.kind === kind);
// What the stub exec was asked to run: queue.mjs with `args`, then `--home`.
export const queueCall = (...args) => ({ program: 'node', args: [`${HOME}/mods/fabraik-queue/queue.mjs`, ...args, '--home', HOME] });
export const ran = (host) => host.calls.map(([program, args]) => ({ program, args }));

export function named(tree, name) {
  const found = buttonsIn(tree).filter((button) => nameOf(button) === name || labelOf(button) === name);
  assert.equal(found.length, 1, `exactly one ${name} button is drawn, found ${found.length}`);
  return found[0];
}

// A control's name: its text, or its accessible label where it draws an icon only, as the send control does.
export const controlName = (button) => nameOf(button) || labelOf(button);
export const sendName = (card) => `Send answer for card ${card}`;
export const iconPaths = (button) => nodesOf(button, 'svg').map((icon) => icon.path);

export const MERGE_PLACEHOLDER = 'Your answer: yes, what to change, or no';

export const heldLine = (/** @type {string} */ machine) => `This question is waiting on ${machine}. Answer it in chat.`;
export const HELD_UNREAD_LINE = 'Answer this question in chat. The holding computer could not be read.';

// A weekly retro as the queue carries it: a suggested item with its write-up and its card drafts. Draft 1's problem is
// Markdown that would hide what it holds, a link whose address is the private text.
export const RETRO_DRAFT = { n: 1, repository: 'example-owner/a', title: 'Shorter refusals in the panel', label: 'enhancement', workstream: 'Platform',
  problem: '[Queue issue](PRIVATE_CLIENT_584)', build: 'One short line for each refusal.', criteria: ['Every refusal fits one line.', 'No refusal names a credential.'] };
export const RETRO_WRITE_UP = '## Proposals\n\n### Proposal 1 for example-owner/a\n\nSummary: Refusals are too long to read.';
export const retroItem = (fields) => queueItem('suggested', 60, { reason: '1 proposal and 0 places I think you were wrong', writeUp: RETRO_WRITE_UP, proposals: [RETRO_DRAFT], ...fields });

// Card #858, criterion 5: the queue reads its tracker only when opened or refreshed, so no view reads on a timer. The
// panel reads only the waiting menus and runs no `refresh` or `report`; an overlay view runs one `refresh` as it starts,
// over a saved read that is not young and clean, and one more at each press of its Refresh control. `minute` marks an
// overlay view that starts the timer that redraws it each minute, which reads nothing.
export const LIFECYCLE_VIEWS = [
  { name: 'Decisions', props: { view: 'decisions' } },
  { name: 'the Floor', props: { view: 'floor' }, minute: true },
  { name: 'the Board', props: { view: 'board', repository: '/repos/a' }, minute: true },
];
export const refreshesOf = (host) => ran(host).filter(({ args }) => args[1] === 'refresh');

// Card #327: each view keeps its own read. A read the test holds is one refresh the stub keeps waiting: `reached(n)` waits
// for refresh n to arrive, at most 100 turns of the event loop, then fails with "refresh n never arrived" so a missing read
// fails the test and does not hang it; the refresh waits until `release(n, cache)` has `write` set `cache`, as queue.mjs
// writes its read, and succeeds, or until `fail(n, cause)` fails it with `cause` as its last line; every other command
// succeeds at once. Ending a refresh that has not arrived fails the test.
export function heldReads(write) {
  const reads = [];
  const readOf = (n) => {
    while (reads.length < n) {
      const read = { arrived: false };
      read.result = new Promise((resolve) => { read.end = resolve; });
      reads.push(read);
    }
    return reads[n - 1];
  };
  const arrived = (n) => {
    const read = readOf(n);
    assert.ok(read.arrived, `refresh ${n} has arrived before the test ends it`);
    return read;
  };
  let made = 0;
  return {
    exec: (/** @type {string} */ _program, /** @type {string[]} */ args) => {
      if (args[1] !== 'refresh') return OK;
      const read = readOf((made += 1));
      read.arrived = true;
      return read.result;
    },
    reached: async (n) => {
      const read = readOf(n);
      for (let turns = 0; !read.arrived; turns += 1) {
        assert.ok(turns < 100, `refresh ${n} never arrived`);
        await nextTurn();
      }
    },
    release: (n, cache) => {
      const read = arrived(n);
      write(cache);
      read.end(OK);
    },
    fail: (n, cause) => { arrived(n).end({ code: 1, stdout: '', stderr: `${cause}\n` }); },
  };
}
// Waits one turn of the event loop, by which every promise already settling has run on, a held read's included.
export const nextTurn = () => new Promise((resolve) => { setImmediate(resolve); });
// A read of board a, card 5 in progress at the first place of its column, begun `age` ms before now, or giving no start
// where `age` is null.
export const readOfAge = (age, fields = {}) => ({
  ...panelCache([]), boards: [floorBoard('a', { cards: [floorCard(5, 'Ship it', 'In progress', { order: 1 })] })],
  ...(age === null ? {} : { readStartedAt: new Date(Date.now() - age).toISOString() }), ...fields,
});
// A view header's Refresh control, found by its icon whatever its label says.
export const REFRESH_ICON = 'mods/fabraik-queue/refresh.svg';
export function refreshControl(tree) {
  const found = buttonsIn(tree).filter((button) => iconPaths(button).includes(REFRESH_ICON));
  assert.equal(found.length, 1, `exactly one Refresh control is drawn, found ${found.length}`);
  return found[0];
}
// What a view header draws of its read: the texts before Refresh in its row, in order, the row itself, the colour its
// icon is drawn in (the last one set on the way down from the control to the icon), its label and whether it is off.
export function readHeader(tree) {
  const button = refreshControl(tree);
  const row = [...walk(tree)].find(([node]) => node === button)?.[1];
  const parents = new Map();
  for (const [node, parent] of walk(button)) parents.set(node, parent);
  const path = [];
  for (let node = nodesOf(button, 'svg')[0]; node; node = parents.get(node)) path.unshift(node);
  return {
    before: row.kids.slice(0, row.kids.indexOf(button)).map(flatText),
    row,
    icon: path.flatMap((node) => called(node, 'text_color')).at(-1)?.[0],
    label: labelOf(button),
    off: isDisabled(button),
  };
}

// The top bar of an overlay view, the one 48 high element.
export function headerOf(tree) {
  const bars = [...walk(tree)].map(([node]) => node).filter((node) => lastCall(node, 'h') === 48);
  assert.equal(bars.length, 1, `one 48 high header is drawn, found ${bars.length}`);
  return bars[0];
}
// The counts in the middle of the top bar, in draw order: each group holds a 7 round dot, given with its text on one line
// and the role the dot is filled in.
export function topCounts(tree) {
  const isDot = (node) => typeof node !== 'string' && (lastCall(node, 'size') === 7 || (lastCall(node, 'w') === 7 && lastCall(node, 'h') === 7));
  return [...walk(headerOf(tree))].map(([node]) => node).filter((node) => node.kids.some(isDot)).map((group) => {
    const dot = group.kids.find(isDot);
    return { group, dot, text: textOf(group).replace(/\s+/g, ' ').trim(), role: lastCall(dot, 'bg') };
  });
}
// The row drawn straight after the top bar: the Board's, 51 high, or the Settings view's, 34 high.
export function slimRowOf(tree) {
  const bar = headerOf(tree);
  const rows = [...walk(tree)].filter(([node]) => [34, 51].includes(lastCall(node, 'h')));
  assert.equal(rows.length, 1, `one 34 or 51 high row is drawn, found ${rows.length}`);
  const [[row, parent]] = rows;
  assert.equal(parent.kids.indexOf(row), parent.kids.indexOf(bar) + 1, 'the row is drawn straight under the top bar');
  return row;
}

// The shared header (card #112, plan S2): every view draws the Decisions, Floor and Board tabs, and a tab opens its view in
// the one overlay. The expected overlay calls are the owner's decision 1 and the plan's shared-header paragraph: the key
// `fabraik-queue-view`, the tab's name as `props.view`, and for the Board the Board's own project, else the selected card's
// project (the first waiting card is selected as Decisions opens), else the first project the read lists.
export const VIEW_TABS = ['Decisions', 'Floor', 'Board', 'Settings'];
export const tabsOf = (tree) => VIEW_TABS.map((name) => {
  const found = buttonsIn(tree).filter((button) => nameOf(button).split(' ')[0] === name || labelOf(button)?.split(',')[0] === name);
  assert.equal(found.length, 1, `one ${name} tab is drawn, found ${found.length}`);
  return found[0];
});

// The Decisions view: the same mod in a tab made with the props `{ view: 'decisions' }`. It draws each waiting item as a
// whole card, without a row to open, in one group per project. The expected controls, commands, group order and counts
// are written by hand from the plan's Decisions view rules, `owner-queue.mjs` ROUTES (the only actions `act` writes:
// park, answer, keep, drop and pick) and each fixture's own order, never read off the panel.
export const DECISIONS = { view: 'decisions' };
// Card #414, claim 8.3: the Proof Viewer's Test log and Diff read through `proof`.
export const QUEUE_COMMANDS = ['refresh', 'act', 'clear-digest', 'report', 'show-first', 'proof'];

// The Herdr commands that make, show or close a space or tab, none of which a view control runs (card #858, criteria 1 and 5).
export const SPACE_COMMANDS = ['space.new', 'space.select', 'tab.new', 'tab.select', 'tab.close'];
// The one window overlay Herdr's overlay contract (herdr.d.ts, OverlaySpec) gives a view: keyed, so a second view replaces
// the first in place, and 0.94 by 0.9 of the window.
export const viewSpec = (view, repository, fields = {}) => ({ mod: 'fabraik-queue', props: { view, repository, ...fields }, kind: 'window', key: 'fabraik-queue-view', width: 0.94, height: 0.9 });
export const inRepository = (folder, category, card, fields) => queueItem(category, card, {
  repository: `/repos/${folder}`, key: `/repos/${folder}#${card}`, title: `${folder}${card}`, ...fields,
});

export async function decisionsScene(cache, /** @type {Exec} */ execResult = OK) {
  const host = await loadPanel(execResult, DECISIONS);
  host.setCache(cache);
  await host.panel.load();
  return host;
}

// The controls drawn for one item, which carry its key.
export const itemButtons = (tree, key) => buttonsIn(tree).filter((button) => button.elementId?.endsWith(`-${key}`));

export function buttonOf(tree, key, name) {
  const found = itemButtons(tree, key).filter((button) => controlName(button) === name);
  assert.equal(found.length, 1, `exactly one ${name} button is drawn for ${key}, found ${found.length}`);
  return found[0];
}

export function boxOf(tree, label) {
  const found = nodesOf(tree, 'input').filter((input) => labelOf(input) === label);
  assert.equal(found.length, 1, `exactly one box labelled ${label} is drawn, found ${found.length}`);
  return found[0];
}

export const itemNames = (tree, key) => itemButtons(tree, key).map(controlName).sort();
// Whether the view draws card `card` as a waiting item: it has a rail row, which a receipt has not.
export const hasCard = (tree, card) => railRowOf(tree, keyOf(card)) !== undefined;
// The card of one item drawn whole: the nearest element above its controls that holds its proof column, as the Decisions
// pane draws the selected one, and where none is drawn, as in the Inbox, the nearest one that clips.
export function cardOf(tree, key) {
  const parents = new Map(walk(tree));
  let node = itemButtons(tree, key)[0];
  assert.ok(node, `a control of ${key} is drawn`);
  const proof = nodeWithId(tree, `fabraik-queue-proof:${key}`);
  const holds = (held) => (proof ? [...walk(held)].some(([inner]) => inner === proof) : called(held, 'overflow_hidden').length > 0);
  while (node && !holds(node)) node = parents.get(node);
  assert.ok(node, `the card of ${key} is drawn`);
  return node;
}
// The Decisions rail row of the card `key`, and a press on it, which selects the card so the detail pane draws it whole.
export const railRowOf = (tree, key) => buttonsIn(tree).find((button) => button.elementId === `fabraik-queue-row:${key}`);
export async function selectCard(host, key) {
  const row = railRowOf(host.render(), key);
  assert.ok(row, `the rail row of ${key} is drawn`);
  await host.click(row);
}

export const itemScene = (items, /** @type {Exec} */ execResult = OK) => decisionsScene(panelCache(items), execResult);
// The Decisions view of these items with the item of `key` selected, so its detail pane draws it whole.
export async function selectedScene(items, key, /** @type {Exec} */ execResult = OK) {
  const host = await itemScene(items, execResult);
  await selectCard(host, key);
  return host;
}

// A waiting menu is a `menu` item queue.mjs lists for a job at one of Claude's menus. Each choice is a button, the approving one
// solid, beside the usual answer box; a menu of several questions or a multi-select draws toggles and a box for each question
// and one Send answers. Every send is one `queue.mjs answer-menu` call carrying one answer keyed by question text, and nothing
// types into a terminal. The expected labels, lines and records are written by hand from the plan's Visual direction and the
// answer record shape, never read off the panel.
// The version a deliver menu's job asked about, the head and identity a complete merge of its card carries as its proof.
export const DELIVER_VERSION = { head: '1'.repeat(40), identity: '2'.repeat(40) };

// Waiting menus as queue.mjs lists a hook's ask: the card is the string the job's mark holds, beside the repository of the
// job's main checkout (or why it could not be read) and, for a permission prompt, whether the panel shows its call whole.
// The expected lines and controls are the approved plan's shared ask contract and its queue and panel repairs.
export const menuAskId = (n) => n.toString(16).padStart(32, '0');
export const DELIVER_QUESTION = {
  question: 'Deliver card 5 now?', header: 'Deliver', multiSelect: false,
  options: [{ label: 'Yes, deliver', description: 'Merge it' }, { label: 'No, put aside', description: 'Hold it' }],
};
export const waitingMenu = (n, fields) => ({
  category: 'menu', key: `menu:t${n}/${menuAskId(n)}`, terminal: `t${n}`, askId: menuAskId(n), card: '5', repository: '/repos/a',
  kind: 'question', toolName: 'AskUserQuestion', askedAt: 1_795_000_000_000, questions: [DELIVER_QUESTION], answerable: true, ...fields,
});

// The decision cards a tree draws as Markdown.
export const decisionCards = (tree) => nodesOf(tree, 'markdown').map(textOf);

// Waiting menus by card, each with how many of its questions are multi-select and the items drawn beside it: the deliver
// menu beside the merge at the version it asked about, so it draws its answer box.
export const SINGLE_QUESTION = { question: 'Which colour do you pick?', header: 'Colour', multiSelect: false, options: [{ label: 'Red' }, { label: 'Blue' }] };
export const MULTI_QUESTION = { question: 'Which letters go in?', header: 'Letters', multiSelect: true, options: [{ label: 'A' }, { label: 'B' }, { label: 'C' }] };

export const COLOUR_QUESTION = { question: 'Which colour do you pick?', header: 'Colour', multiSelect: false, options: [{ label: 'Red' }, { label: 'Blue' }] };

// The inbox: the panel view, drawn live from Herdr's agent list (herdr.d.ts `agents()`), whose waiting menus come from
// `queue.mjs menus` at start-up, at each batch of a `watchFolder` of the ask folder and at each change in the blocked
// sessions, never on a timer and never from the tracker. The expected cards, lines, commands and Herdr commands are written
// by hand from card #858's criteria 2, 3 and 4, the plan's S3b and Visual direction and herdr.d.ts's live-read and
// watchFolder contract; the deliver safeguard is the Decisions view's, as the test above pins it.
export const ASKS_FOLDER = `${HOME}/data/fabraik-asks`;

export const CLAUDE_CODE = { key: 'claude', name: 'Claude Code', icon: null, tint: false, tile: null, color: null, shell: false, agent: true };
// Herdr's record of the session at `address`: in space `space-<n>` named `project<n>`, tab `tab-<n>` named `job <n>`.
export const herdrAgent = (address, status, n) => ({
  address, pane: `pane-${n}`, space: `space-${n}`, space_name: `project${n}`, tab: `tab-${n}`, tab_index: 1, tab_name: `job ${n}`,
  status, app: 'claude-code', program: CLAUDE_CODE, title: `job ${n}`, seq: n, pinned: false, focused: false,
});
export const READ_IN_DECISIONS = "Read it in Decisions";
// A queue whose `menus` prints `printed()`, a document or raw text, as it stands at each run; every other command succeeds.
// A document that names no stopped jobs prints an empty `stopped` list, as the queue always prints one; text is printed as is.
export const menusPrint = (/** @type {() => unknown} */ printed) => (/** @type {string} */ _program, /** @type {string[]} */ args) => {
  if (args[1] !== 'menus') return OK;
  const now = printed();
  return { code: 0, stdout: typeof now === 'string' ? now : `${JSON.stringify({ stopped: { items: [], problems: [] }, .../** @type {object} */ (now) })}\n`, stderr: '' };
};
export const commandsRun = (host) => ran(host).map(({ args }) => args[1]);

/** @param {{ agents: object[], printed?: () => unknown, cache?: object | null, execResult?: Exec }} options */
export async function inboxScene({ agents, printed = () => ({ items: [], problems: [] }), cache = panelCache([]), execResult = menusPrint(printed) }) {
  const host = await loadPanel(execResult, {}, { lifecycle: true });
  host.agentList = agents;
  host.setCache(cache);
  await host.started();
  return host;
}

export const COORDINATOR_RULES = { moves: true, places: true, coordinator: { runtime: 'claude', installed: ['claude', 'codex'] } };

// A Board host whose Coordinator controls have been pressed open.
export async function openCoordinatorControls(host) {
  const found = buttonsIn(host.render()).find((button) => labelOf(button) === 'Coordinator controls, closed');
  assert.ok(found, 'the Board draws its Coordinator controls button, closed');
  await host.click(found);
  return host;
}

// The Floor view: the same mod in a tab made with the props `{ view: 'floor' }`. It draws every project's open cards as a
// grid, one row per project and one column per stage. The expected cells, ids, tooltips, roles and lines are written by
// hand from the plan's Stage mapping and Project cell rules for each fixture, never read off the panel. Each board
// carries its folder and each card a null worktree, so no card shows an agent.
export const FLOOR = { view: 'floor' };
export const FLOOR_ID = 'fabraik-queue-floor-';

export const UNREADABLE_ENTRY = 'Board unreadable: its board entry is not one this view can read';
const TILE_ID = /^fabraik-queue-floor-\/repos\/[a-z0-9]+[#@]/;
// A board entry and a card as queue.mjs gives them, with the folder read and no job worktree.
export const floorBoard = (folder, fields) => ({ repository: `/repos/${folder}`, folder: `/repos/${folder}`, cards: [], merged: [], ...fields });
export const floorCard = (card, title, column, fields) => ({ card, title, column, blockers: [], claim: null, waitsOn: null, worktree: null, ...fields });
// This computer's spaces, their tabs and the panes in them, as Herdr's `spaces()` and `panes()` give them (herdr.d.ts).
export const herdrTab = (id, name) => ({
  id, index: 1, name, named: true, active: true, status: null, panes: 1, zoomed: false, settled: false, settled_at: null, changed_at: null, working_since: null,
});
export const herdrSpace = (id, folder, tabs) => ({ id, index: 1, name: basename(folder), named: false, folder, machine: null, branch: null, active: false, status: null, tabs });

export const herdrPane = (pane, tab, status, program = CLAUDE_CODE) => ({
  pane, terminal: `term-${pane}`, tab, title: program.name, cwd: null, branch: null, status, app: program.agent ? 'claude-code' : null, program,
  focused: false, zoomed: false, movable: false,
});
// A local time on a day of November 2026, as the cache writes it.
export const localTime = (day, hours, minutes = 0) => new Date(2026, 10, day, hours, minutes).toISOString();
export const NOON_12TH = new Date(2026, 10, 12, 12).getTime();

export async function floorScene(cache, /** @type {Exec} */ execResult = OK) {
  const host = await loadPanel(execResult, FLOOR);
  host.setCache(cache);
  await host.panel.load();
  return host;
}

export const inColumnOrder = (parts) => parts.sort((first, second) => first.index - second.index);

// Each body row of the grid as its cells in column order, and as those cells' strings.
export const floorRows = (tree) => nodesOf(tree, 'table-body').flatMap((body) => nodesOf(body, 'table-row'))
  .map((row) => inColumnOrder(nodesOf(row, 'table-cell')));
export const floorGrid = (tree) => floorRows(tree).map((cells) => cells.map(strings));
export const floorTileFace = (tile) => tile.kids[0];
// The tiles: the elements, outside the table's own parts, whose id names a project's card or merge.
export const floorTiles = (tree) => [...walk(tree)].map(([node]) => node)
  .filter((node) => !node.kind.startsWith('table') && TILE_ID.test(node.elementId ?? ''));
export const tooltipOf = (node) => called(node, 'tooltip').at(-1)?.[0];

// The elements from `node` down to the one holding `text`, which must be drawn.
export function pathTo(node, text) {
  const below = (from) => {
    if (from.kids.includes(text)) return [from];
    for (const kid of from.kids.filter((found) => typeof found !== 'string')) {
      const path = below(kid);
      if (path) return [from, ...path];
    }
    return null;
  };
  const path = below(node);
  assert.ok(path, `${text} is drawn`);
  return path;
}

// The colour and the size `text` is drawn in: the innermost of each set on the path from `node` to the element holding it.
export const colourOf = (node, text) => pathTo(node, text).flatMap((found) => called(found, 'text_color')).at(-1)?.[0];
export const sizeOf = (node, text) => pathTo(node, text).flatMap((found) => called(found, 'text_size')).at(-1)?.[0];

// The sheet tests' expectations are written by hand from the plan's S4 section and card #668's AC 2: a card tile opens
// a dialog named "<folder> card <ref>" over a chrome shade at a 99 alpha; Esc, Close and a press outside close it, and
// focus goes back to the opening tile, or to the Floor where that tile is no longer drawn.
export const SHEET_ID = `${FLOOR_ID}sheet`;
export const SHEET_CLOSE_ID = `${FLOOR_ID}sheet-close`;
export const SHEET_PANEL_ID = `${FLOOR_ID}sheet-panel`;

export const SHEET_CARDS = [floorCard(2, 'Build it', 'Ready'), floorCard(5, 'Ship it', 'Awaiting push', { waitsOn: 'merge' })];
export const sheetCache = (cards) => ({ ...panelCache([]), boards: [floorBoard('a', { cards, merged: [{ sha: 'm2', at: localTime(12, 0, 1), subject: 'Merged one (#10)' }] })] });
export const nodeWithId = (tree, id) => [...walk(tree)].map(([node]) => node).find((node) => node.elementId === id);
export const HANDLED_ID = 'fabraik-queue-handled';
// Presses the Inbox's Handled today line, which opens its rows or closes them.
export async function pressHandled(host) {
  const line = nodeWithId(host.render(), HANDLED_ID);
  assert.ok(line, 'the Handled today line is drawn');
  await host.click(line);
}
// The Decisions rail's switch between its Waiting and Handled today lists.
export const switchHalves = (tree) => buttonsIn(tree).filter((button) => /^(Waiting|Handled today) \(/.test(labelOf(button) ?? nameOf(button)));
export const switchNames = (tree) => switchHalves(tree).map((button) => labelOf(button) ?? nameOf(button));
async function openList(host, name) {
  const half = switchHalves(host.render()).find((button) => (labelOf(button) ?? nameOf(button)).startsWith(`${name} (`));
  assert.ok(half, `the rail switch draws its ${name} half`);
  await host.click(half);
}
export const openHandled = (host) => openList(host, 'Handled today');
export const openWaiting = (host) => openList(host, 'Waiting');
export const cardTileOf = (tree, card) => floorTiles(tree).find((tile) => tile.elementId === `${FLOOR_ID}/repos/a#${card}`);
export const hasShade = (tree) => [...walk(tree)].some(([node]) => called(node, 'bg').some(([colour]) => colour === 'chromea6'));
export const trackedFocused = (node) => called(node, 'track_focus').at(-1)?.[0]?.is_focused() === true;
export const onlyRefreshes = (host) => ran(host).every(({ args }) => args[1] === 'refresh');
export const pressOutsideSheet = (host) => host.task((cx) => {
  const outside = handlerOf(nodeWithId(host.render(), SHEET_ID), 'on_mouse_down_out');
  assert.ok(outside, 'the sheet takes a press outside it');
  outside({ button: 'left', click_count: 1, position: { x: 0, y: 0 } }, cx);
});

export const sheetLines = (host) => strings(nodeWithId(host.render(), SHEET_ID));

export function assertLines(shown, expected, absent, why) {
  for (const line of expected) assert.ok(shown.includes(line), `${why}: ${line} is drawn: ${shown.join(' | ')}`);
  for (const line of absent) assert.ok(!shown.includes(line), `${why}: ${line} is not drawn: ${shown.join(' | ')}`);
}

// The Tab test's steps are written by hand from the plan's S10 section and card #668's AC 2 and AC 4: with the sheet open,
// Tab and Shift+Tab go through its controls in Herdr's order, Close first, and wrap at both ends whatever its body draws. The
// scripted window stands in for Herdr's order, which the plan's probes checked live.
export const SHEET_END_ID = `${FLOOR_ID}sheet-end`;

export const CLAUDE = { key: 'claude', name: 'Claude', icon: 'icons/claude.svg', tint: true, agent: true };
export const CODEX = { key: 'codex', name: 'Codex', icon: 'icons/codex.svg', tint: false, agent: true };

// The agents Herdr's knownAgents() gives, each with the menu fields it adds to a program.
export const KNOWN_AGENTS = [{ ...CLAUDE, run: ['claude'], installed: true }, { ...CODEX, run: ['codex'], installed: true }];

export async function decisionsAgentScene(items, boards, agentPrograms = KNOWN_AGENTS) {
  const host = await loadPanel(OK, DECISIONS);
  host.agentPrograms = agentPrograms;
  host.setCache({ ...panelCache(items), boards });
  await host.panel.load();
  return host;
}

export const SPINNER = 'mods/workspace-chrome/spinner.svg';

// Each mark under a node: an svg or image other than the spinner, with the label on it or around it.
export function marksIn(node) {
  const marks = [];
  const visit = (found, label) => {
    const own = labelOf(found) ?? label;
    if (['svg', 'image'].includes(found.kind) && found.path !== SPINNER) marks.push({ kind: found.kind, path: found.path, label: own });
    for (const kid of found.kids.filter((part) => typeof part !== 'string')) visit(kid, own);
  };
  visit(node, undefined);
  return marks;
}

// A card's agent marks: Herdr's program icons, not the glyphs of its controls.
export const agentMarksIn = (node) => marksIn(node).filter((mark) => mark.path.startsWith('icons/'));

// The mark of the icon at `path` under `root`: the tooltip on it or around it below `root`, and its size, an image's width
// then height.
export function markOf(root, path) {
  const parents = new Map(walk(root));
  const icon = [...parents.keys()].find((node) => ['svg', 'image'].includes(node.kind) && node.path === path);
  assert.ok(icon, `${path} is drawn`);
  let tooltip;
  for (let node = icon; node !== root; node = parents.get(node)) tooltip ??= tooltipOf(node);
  const sizes = (icon.kind === 'svg' ? ['size'] : ['w', 'h']).map((name) => called(icon, name).at(-1)?.[0]);
  return { icon, tooltip, sizes };
}

export const BOARD_ID = 'fabraik-queue-board-';

export const boardOf = (folder, cards, fields) => floorBoard(folder, { cards, ...fields });
export const boardCard = (card, title, column, order, fields) => floorCard(card, title, column, { order, ...fields });
export const boardColumnOf = (tree, column) => nodeWithId(tree, `${BOARD_ID}column-${column}`);

export const titleOf = (tree, card) => nodeWithId(tree, `${BOARD_ID}title-${card}`);

export const boardCardOf = (tree, card) => nodeWithId(tree, `${BOARD_ID}card-${card}`);

export async function boardScene(repository, cache, /** @type {Exec} */ execResult = OK) {
  const host = await loadPanel(execResult, { view: 'board', repository });
  host.setCache(cache);
  await host.panel.load();
  return host;
}

export const lastCall = (node, name) => called(node, name).at(-1)?.[0];
// Each focus declare applied to a fresh element, as the kit applies it while the element has focus.
export const declared = (node) => called(node, 'focus').flatMap(([declare]) => {
  const style = element('div');
  declare(style);
  return style.calls;
});

// Board moves: the controls a GitHub board's cards carry and what a press runs and draws. The expected names, commands,
// lines and guards are written by hand from the plan's Moves and Move run contract and each fixture's own columns and
// places, never read off the panel. Each card carries its own version, so a neighbour's sent in its place would show.
export const MOVED_TO_READY = 'Moved to Ready; the board confirms on its next read';

// Card 1 in Backlog, the proposal 2 beside it, cards 4 and 6 ranked 1 and 2 in Ready, card 8 in progress.
export const MOVE_CARDS = [
  boardCard(1, 'Later', 'Backlog', 1, { version: versionOf(1) }),
  boardCard(2, 'Proposed: An idea', 'Backlog', 2, { version: versionOf(2) }),
  boardCard(4, 'Top work', 'Ready', 1, { version: versionOf(4) }),
  boardCard(6, 'Second work', 'Ready', 2, { version: versionOf(6) }),
  boardCard(8, 'Running', 'In progress', 1, { version: versionOf(8) }),
];

export const moveCache = (cards = MOVE_CARDS, fields = {}, items = []) => ({ ...panelCache(items), boards: [boardOf('a', cards, { moves: true, places: true, ...fields })] });

// Board drags. The kit has no drag API, so the Board follows a drag through its cards', its columns' and its root's
// mouse handlers, which a test fires as the window does: a press fires the card's on_mouse_down, then the root's; a move
// fires the card under the pointer, then its column, then the root; a release fires the column's on_mouse_up, then the
// root's. Each event carries its position and the receiving element's own bounds, each handler gets the stub's cx with a
// notify that records the redraw it asks for, and the tree is drawn again only after a step that asked for one. The
// bounds, positions, places, marks and commands are written by hand from the plan's event model and gap rule, never read
// off the panel: Ready cards are 72 high with the list's 8 between them.
const DRAG_COLUMNS = { backlog: { x: 300, y: 100, width: 280, height: 600 }, ready: { x: 590, y: 100, width: 280, height: 600 } };
const readyAt = (rank) => ({ x: 598, y: 160 + 80 * (rank - 1), width: 264, height: 72 });
// Card 1 first in Backlog; cards 4, 6 and 7 at Ready ranks 1, 2 and 3.
export const DRAG_CARDS = { 1: { x: 308, y: 160, width: 264, height: 72 }, 4: readyAt(1), 6: readyAt(2), 7: readyAt(3) };
const WINDOW_BOUNDS = { x: 0, y: 0, width: 1600, height: 900 };
export const centreOf = (card) => ({ x: DRAG_CARDS[card].x + 132, y: DRAG_CARDS[card].y + 36 });

// Each column below its cards, and a point past the Board.
export const IN_READY = { x: 700, y: 500 };

const inside = (point, box) => point.x >= box.x && point.x <= box.x + box.width && point.y >= box.y && point.y <= box.y + box.height;
export const handlerOf = (node, name) => called(node, name).at(-1)?.at(-1);

// Fires a drag's events at a Board as the window does; `columnFirst` fires a move's column before its card. `asked` says
// whether the last step asked for a redraw, and `tree` is the tree drawn after the last step that did.
export function dragOn(host, { columnFirst = false } = {}) {
  let asked = false;
  const cx = { ...host.cx, notify: () => { asked = true; } };
  const drag = { tree: host.render(), asked: false };
  const fire = (node, name, position, bounds) => handlerOf(node, name)?.({ button: 'left', click_count: 1, position, bounds }, cx);
  const settle = () => {
    drag.asked = asked;
    if (asked) drag.tree = host.render();
    asked = false;
  };
  const cardUnder = (position) => Object.keys(DRAG_CARDS).map(Number)
    .find((card) => inside(position, DRAG_CARDS[card]) && boardCardOf(drag.tree, card) !== undefined);
  const columnUnder = (position) => Object.keys(DRAG_COLUMNS).find((column) => inside(position, DRAG_COLUMNS[column]));
  drag.press = (card, position) => {
    if (card !== null) fire(boardCardOf(drag.tree, card), 'on_mouse_down', position, DRAG_CARDS[card]);
    fire(drag.tree, 'on_mouse_down', position, WINDOW_BOUNDS);
    settle();
  };
  drag.move = (position) => {
    const card = cardUnder(position);
    const column = columnUnder(position);
    const steps = [
      ...(card === undefined ? [] : [() => fire(boardCardOf(drag.tree, card), 'on_mouse_move', position, DRAG_CARDS[card])]),
      ...(column === undefined ? [] : [() => fire(boardColumnOf(drag.tree, column), 'on_mouse_move', position, DRAG_COLUMNS[column])]),
    ];
    for (const step of columnFirst ? steps.reverse() : steps) step();
    fire(drag.tree, 'on_mouse_move', position, WINDOW_BOUNDS);
    settle();
  };
  drag.release = async (position) => {
    const column = columnUnder(position);
    await host.task(() => {
      if (column !== undefined) fire(boardColumnOf(drag.tree, column), 'on_mouse_up', position, DRAG_COLUMNS[column]);
      fire(drag.tree, 'on_mouse_up', position, WINDOW_BOUNDS);
    });
    settle();
  };
  drag.pressOutside = (position) => {
    fire(drag.tree, 'on_mouse_down_out', position, WINDOW_BOUNDS);
    settle();
  };
  return drag;
}

// The mockup's colours for each theme, written by hand from the theme variables of the Queue panel's master prototype
// under Herdr's role names, never read off the panel: `ansi2` is the theme's `done`, and `dim` is its passing shade from
// the Herdr design system page's text shade table.
export const MOCKUP = {
  graphite: {
    surface: '#1b1d21', canvas: '#14161a', raised: '#22252b', popover: '#262a31', chrome: '#16181c', selected: '#2c313a',
    hover: '#2a2e36', background: '#121417', foreground: '#e6e8ec', muted: '#98a0ad', dim: '#89919e', border: '#313640',
    input: '#3c4350', accent: '#6aa6ff', accent_foreground: '#0d131d', blocked: '#f06a6a', working: '#e6b450', done: '#56c288',
    idle: '#7b8494', ansi5: '#b48ef7', solid: '#e6e8ec', solid_foreground: '#14161a', ansi2: '#56c288',
  },
  ink: {
    surface: '#151c27', canvas: '#0f151e', raised: '#1c2533', popover: '#212c3c', chrome: '#111722', selected: '#253347',
    hover: '#233043', background: '#0c1118', foreground: '#e7eef8', muted: '#93a6be', dim: '#8393a9', border: '#2a394e',
    input: '#374a64', accent: '#7cc4fa', accent_foreground: '#0c1520', blocked: '#f27474', working: '#f0be67', done: '#58c996',
    idle: '#7c90aa', ansi5: '#c19bf8', solid: '#e7eef8', solid_foreground: '#0f151e', ansi2: '#58c996',
  },
  paper: {
    surface: '#ffffff', canvas: '#f4f6f9', raised: '#ffffff', popover: '#f8f9fb', chrome: '#eef1f5', selected: '#e5eaf1',
    hover: '#edf0f5', background: '#ffffff', foreground: '#182230', muted: '#556375', dim: '#637284', border: '#d5dce6',
    input: '#bcc6d4', accent: '#1864ab', accent_foreground: '#ffffff', blocked: '#c92a2a', working: '#b4690e', done: '#1f7a4c',
    idle: '#68778a', ansi5: '#7048e8', solid: '#182230', solid_foreground: '#ffffff', ansi2: '#1f7a4c',
  },
};
// Each role's passing text shade, from the plan's text shade table.
export const MOCKUP_SHADES = {
  graphite: { blocked: '#f28181', working: '#e6b450', done: '#56c288', accent: '#6fa9ff', idle: '#9ba2ae', ansi5: '#b995f8' },
  ink: { blocked: '#f48484', working: '#f0be67', done: '#58c996', accent: '#7cc4fa', idle: '#96a6bb', ansi5: '#c19bf8' },
  paper: { blocked: '#bc2727', working: '#93560b', done: '#1d7247', accent: '#1864ab', idle: '#596576', ansi5: '#6b41e7' },
};
// Every colour role Herdr's `theme()` names (gpui-kit.d.ts).
export const HERDR_ROLES = ['background', 'surface', 'canvas', 'chrome', 'popover', 'raised', 'hover', 'selected', 'border', 'input',
  'foreground', 'muted', 'dim', 'accent', 'accent_foreground', 'solid', 'solid_foreground', 'selection', 'working', 'blocked',
  'done', 'idle', 'unknown', ...Array.from({ length: 16 }, (_, index) => `ansi${index}`)];
// Herdr made to show its preset `name`: `theme()` gives that preset's colours and `themes()` lists it. Each role has its
// own hex led by `lead`, which no mockup colour or shade uses, so a drawn colour names the role and its source.
export const presetScene = (name, lead) => {
  const colors = Object.fromEntries(HERDR_ROLES.map((role, index) => [role, `#${lead}00${index.toString(16).padStart(2, '0')}`]));
  return { theme: { ...colors }, themes: [{ name, light: name === 'paper', colors }] };
};
export const GRAPHITE_SCENE = presetScene('graphite', '10');
export const PAPER_SCENE = presetScene('paper', '30');

const SHEET_SHOW_FIRST_ID = `${FLOOR_ID}sheet-show-first`;
// Card 1, marked, in Backlog; the proposal 2 in the Ready column, which the Board draws in Backlog; cards 4, marked, and
// 6 ranked 1 and 2 in Ready; card 8, marked, in progress; card 7 merging; card 5 awaiting a yes, its labels not read.
export const SHOW_CARDS = [
  boardCard(1, 'Later', 'Backlog', 1, { version: versionOf(1), showFirst: true }),
  boardCard(2, 'Proposed: An idea', 'Ready', 1, { version: versionOf(2), showFirst: false }),
  boardCard(4, 'Top work', 'Ready', 2, { version: versionOf(4), showFirst: true }),
  boardCard(6, 'Second work', 'Ready', 3, { version: versionOf(6), showFirst: false }),
  boardCard(8, 'Running', 'In progress', 1, { version: versionOf(8), showFirst: true }),
  boardCard(7, 'Merging one', 'In review', 1, { version: versionOf(7), showFirst: false }),
  boardCard(5, 'Ship it', 'Awaiting push', 1, { version: versionOf(5), showFirst: { unread: 'its labels are not text' } }),
];

export const switchesIn = (node) => nodesOf(node, 'toggle');

export function switchOf(tree, card) {
  const found = nodeWithId(tree, `${BOARD_ID}show-first-${card}`);
  assert.equal(found?.kind, 'toggle', `card ${card} draws a Show me first toggle`);
  return found;
}

export function sheetSwitchOf(tree) {
  const found = nodeWithId(nodeWithId(tree, SHEET_ID), SHEET_SHOW_FIRST_ID);
  assert.equal(found?.kind, 'toggle', 'the sheet draws a Show me first toggle');
  return found;
}

// The merge sheet's expectations are written by hand from card #759's acceptance criterion 2, the sheet rules in
// docs/DESIGN-SYSTEM.md and the plan's Shade safety and Visual direction: each merged digest line, Floor tile and Board
// entry is a button that opens a dialog named "<folder> merge <sha7>" and runs `queue.mjs report <repository>@<sha>`,
// never a refresh; while the sheet is open no control beneath takes a press or Tab and no key reaches the view; Esc, Close
// and a press outside give focus back to the opener, or to the view where it is gone; a failed run reads "Report not read:
// <cause>" with Try again and Mark as seen. The reading line's words are not fixed, so only its "Reading" start is.
export const mergeOf = (sha, subject, time) => ({ sha, at: localTime(12, 9, Number(time.slice(3))), subject, time });
export const MERGES = [
  mergeOf('1a2b3c4d5e6f7a8b9c0d1a2b3c4d5e6f7a8b9c0d', 'Show the report (#12)', '09:05'),
  mergeOf('fedcba9876543210fedcba9876543210fedcba98', 'Mark it seen (#13)', '09:20'),
];
export const mergeCache = (merges = MERGES, items = []) => ({
  ...panelCache([...items, ...merges.map(({ sha, at, subject }) => ({ category: 'digest', repository: '/repos/a', sha, at, subject }))]),
  boards: [floorBoard('a', { merged: merges.map(({ sha, at, subject }) => ({ sha, at, subject })) })],
});
export const mergeKey = (merge) => `/repos/a@${merge.sha}`;

export const reportRead = (merge) => ({ code: 0, stdout: `${JSON.stringify(reportDocument({ sha: merge.sha }))}\n`, stderr: '' });
// Card #415: the receipt lines a saved write-up holds, and what a merge's or a waiting card's sheet draws of them. The words
// are written by hand from the card's criterion 3 and the plan's "Test results row" table.
export const NON_ZERO_NOTE = 'A non-zero exit can be a test broken on purpose; the receipt does not say.';
export const receiptLine = ({ label, command = '["node","--test"]', outcome = 'exit 0', elapsed = '1000', reason = 'null', extra = '', scope = 'root' }) =>
  `- 2026-12-12T08:00:00.000Z | ${label} | \`${command}\` | ${outcome} | completed=2026-12-12T08:00:01.000Z | elapsedMs=${elapsed} | rerunReason=\`${reason}\` | ${extra}scope=${scope} | head=abc123 tree=def456 diff=0a1b2c`;
export const receiptsOf = (lines) => ({ text: lines.join('\n'), lines: lines.length, shown: lines.length });
export const bodyOf = (host) => nodeWithId(host.render(), SHEET_BODY_ID);
// What the sheet's body draws from the "Test results" heading down, the group being the body's last.
export const resultsOf = (host) => {
  const flow = flowOf(bodyOf(host));
  assert.ok(flow.includes('Test results'), `the Test results group is drawn: ${JSON.stringify(flow)}`);
  return flow.slice(flow.indexOf('Test results'));
};
// A badge's colours: the innermost of each set on the path from `node` to its word.
export const badgeColoursOf = (node, word) => {
  const path = pathTo(node, word);
  return ['text_color', 'bg', 'border_color'].map((name) => path.flatMap((found) => called(found, name)).at(-1)?.[0] ?? '');
};
export const inDone = (colour) => /^(ansi2|done)/.test(colour);
// The sheet's head and its foot, the rows of its panel ruled off below and above.
const ruledRow = (tree, rule) => nodeWithId(tree, SHEET_PANEL_ID).kids.find((kid) => typeof kid !== 'string' && called(kid, rule).length > 0);
export const sheetHeadOf = (tree) => ruledRow(tree, 'border_b');
export const sheetFootOf = (tree) => ruledRow(tree, 'border_t');
// Card #415, criterion 6: an outlined control of the sheet, `muted` at rest and `foreground` while it has the keyboard.
export function assertSheetControl(button, what) {
  assertControl(button, what);
  assert.equal(lastCall(button, 'border_color'), 'muted', `${what} is outlined in muted at rest`);
  assert.deepEqual(declared(button).filter(([name]) => name === 'border_color').at(-1), ['border_color', ['foreground']], `${what} is outlined in foreground on focus`);
}

// Card #414, claim 9.1: a chip of the Merged today bar, or its row once the bar is open, keeps the digest line's element id.
export const DIGEST_ID = 'fabraik-queue-digest-';
export const digestOpener = (tree, merge) => buttonsIn(tree).find((button) => button.elementId === `${DIGEST_ID}${mergeKey(merge)}`);
// Card #414, claims 9.1 and 9.2: the bar's one line, the 37 high element of the Decisions view, and its name button, a
// press of which opens or closes the rows.
export function mergedLineOf(tree) {
  const lines = [...walk(tree)].map(([node]) => node).filter((node) => lastCall(node, 'h') === 37);
  assert.equal(lines.length, 1, `one 37 high Merged today line is drawn, found ${lines.length}`);
  return lines[0];
}
export const mergedName = (tree) => buttonsIn(tree).find((button) => flatText(button).startsWith('Merged today ('));
export async function pressMergedBar(host) {
  const name = mergedName(host.render());
  assert.ok(name, 'the Merged today bar draws its name button');
  await host.click(name);
}
// Each view with its scene from a whole cache and the button that opens a merge in it, undefined where none is drawn.
// `chipRow` is the element that carries the unseen mark: the opener, whose first child is the New chip on the Floor and
// which holds a dot in Decisions (card #414, claim 9.1), or on the Board the merged entry's bottom line, led by the chip.
export const floorTileOf = (tree, merge) => floorTiles(tree).find((tile) => tile.elementId === `${FLOOR_ID}${mergeKey(merge)}` && tile.kind === 'button');

// A key as the kit delivers it while focus is in the sheet: to each key handler drawn, innermost first, as it bubbles
// from the sheet out to the view's root, until a handler stops it.
export const keyIn = (host, keyName) => host.task((cx) => {
  const modifiers = { shift: false, control: false, alt: false, platform: false, function: false };
  const stopped = host.stopped;
  for (const [node] of [...walk(host.render())].reverse()) {
    if (host.stopped > stopped) break;
    node.keyDown?.({ key: keyName, keystroke: keyName, key_char: keyName, modifiers }, cx);
  }
});

// Settings view (card #104, plan S3). The stub exec prints what `queue.mjs settings-read`, `settings-cap` and `settings-save`
// print, written by hand from the plan: the read is `{ readAt, cap: {value}|{problem}, projects: [...] }` and a cap save
// prints its line on success or fails with its text on stderr. The copy is the plan's Visual direction and the Settings
// section of DESIGN-SYSTEM-VIEWS.md.
export const SETTINGS_VIEW = { view: 'settings' };

const SETTINGS_SCHEMA = { efforts: ['low', 'medium', 'high', 'xhigh', 'max'], waitLevels: [], claudeFallbackModels: [], seats: { claude: { models: ['opus'], settings: ['model', 'effort', 'maxTurns'] } } };
export const settingsProject = (folder, fields) => ({ repository: `/repos/${folder}`, folder, clone: null, runtimes: ['claude', 'codex'], schema: SETTINGS_SCHEMA, seats: [], ...fields });
export const settingsReadOf = (fields) => ({ readAt: '2026-12-14T14:02:00.000Z', cap: { value: 'off' }, projects: [settingsProject('flowgauge')], ...fields });

// What settings-read prints for the read `read`.
export const readReply = (read) => ({ code: 0, stdout: JSON.stringify(read), stderr: '' });
// A Settings view that has started, its exec printing `read` for settings-read (or, where it is a function, what it returns
// at each read, so a test changes main between reads), `cap` for settings-cap (a function of the value, so a test changes
// the reply between presses) and `save` for settings-save, with no settings pull request open, opened with `props`.
export async function settingsScene(/** @type {unknown} */ read, /** @type {(value: string) => ExecResult} */ cap = () => ({ code: 0, stdout: 'The cap is saved and applies at once.\n', stderr: '' }),
  /** @type {() => ExecResult | Promise<ExecResult>} */ save = () => OK, props = SETTINGS_VIEW) {
  const host = await loadPanel((program, args) => {
    if (args[1] === 'settings-read') return typeof read === 'function' ? read() : readReply(read);
    if (args[1] === 'settings-cap') return cap(args[2]);
    if (args[1] === 'settings-save') return save();
    if (args[1] === 'settings-pulls') return { code: 0, stdout: '{"pulls":[]}\n', stderr: '' };
    return OK;
  }, props, { lifecycle: true });
  host.setCache(panelCache([]));
  await host.started();
  return host;
}

// Seats editor (card #104, plan S4). Each seat's shipped values are the discovery's shipped-defaults table and its
// `turnCap` the card's caps (oracle 90, security-reviewer 150), null for a seat with none, as the reader prints them; only
// oracle's saved override, 60 turns, differs from its release default. The copy is the plan's and the Settings section of
// DESIGN-SYSTEM-VIEWS.md. A save is `queue.mjs settings-save <repository> <change>...`, which prints `{"saved":"<commit>"}`
// or fails with its text.
const SEAT_SCHEMA = {
  efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
  waitLevels: ['always', 'on-screen', 'when-needed'],
  claudeFallbackModels: [],
  seats: {
    claude: { models: ['opus', 'sonnet', 'haiku', 'fable'], settings: ['model', 'effort', 'maxTurns'], turnCaps: { oracle: 90, 'security-reviewer': 150 } },
    codex: { models: ['gpt-6-astra', 'gpt-6-sol', 'gpt-6.1-sol', 'gpt-6.1-terra', 'gpt-6-luna', 'gpt-6.2-sol', 'gpt-6.3-astra'], settings: ['model', 'model_reasoning_effort'] },
  },
};
const claudeSeat = (seat, model, effort, maxTurns, turnCap, override = {}, changed = []) => (
  { runtime: 'claude', seat, shipped: { model, effort, maxTurns }, override, changed, turnCap });
const codexSeat = (seat, model, effort) => ({ runtime: 'codex', seat, shipped: { model, model_reasoning_effort: effort }, override: {}, changed: [] });
export const CLAUDE_SEATS = [
  claudeSeat('architect', 'opus', 'high', 150, null),
  claudeSeat('builder', 'sonnet', 'high', 150, null),
  claudeSeat('explorer', 'haiku', 'medium', 80, null),
  claudeSeat('oracle', 'fable', 'high', 90, 90, { maxTurns: 60 }, ['maxTurns']),
  claudeSeat('security-reviewer', 'opus', 'xhigh', 150, 150),
];
export const CODEX_SEATS = [
  codexSeat('architect', 'gpt-6.2-sol', 'high'),
  codexSeat('builder', 'gpt-6.1-terra', 'high'),
  codexSeat('oracle', 'gpt-6.3-astra', 'high'),
  codexSeat('security-reviewer', 'gpt-6.2-sol', 'xhigh'),
];
export const SEAT_NAMES = CLAUDE_SEATS.map(({ seat }) => seat);

export const seatProject = (folder, fields) => settingsProject(folder, { schema: SEAT_SCHEMA, seats: [...CLAUDE_SEATS, ...CODEX_SEATS], ...fields });
export const seatRead = (projects = [seatProject('flowgauge')]) => settingsReadOf({ projects });

// A control the owner presses: a button, or a toggle, which takes its press through `on_change`.
export const controlsIn = (tree) => [...walk(tree)].map(([node]) => node).filter((node) => node.kind === 'button' || node.kind === 'toggle');
export const spoken = (node) => textOf(node).replace(/\s+/g, ' ').trim();
export function control(tree, name) {
  const found = controlsIn(tree).filter((node) => spoken(node) === name);
  assert.equal(found.length, 1, `exactly one ${name} control is drawn, found ${found.length}`);
  return found[0];
}
export const isCurrent = (node) => (node.kind === 'toggle' ? called(node, 'pressed').at(-1)?.[0] === true : node.click === null);
// Presses a control and settles every task the press started.
export const press = (host, node) => host.task((cx) => {
  if (isDisabled(node)) return;
  if (node.kind === 'toggle') called(node, 'on_change').at(-1)[0](!isCurrent(node), cx);
  else node.click({}, cx);
});

export const collapsesIn = (tree) => controlsIn(tree).filter((node) => spoken(node) === 'Collapse');

// Each drawn seat's row, keyed by seat: the nearest ancestor of its Edit or Collapse control that names a seat.
export function seatRows(tree) {
  const parents = new Map([...walk(tree)].map(([node, parent]) => [node, parent]));
  const rows = new Map();
  for (const button of controlsIn(tree).filter((node) => ['Edit', 'Collapse'].includes(spoken(node)))) {
    let row = parents.get(button);
    while (row && !strings(row).some((text) => SEAT_NAMES.includes(text))) row = parents.get(row);
    assert.ok(row, 'an Edit or Collapse control sits in a row naming its seat');
    rows.set(strings(row).find((text) => SEAT_NAMES.includes(text)), { row, button });
  }
  return rows;
}

// A runtime's segment, which reads "<n> unsaved" while it holds a draft.
export function runtimeControl(tree, name) {
  const found = controlsIn(tree).filter((node) => spoken(node) === name || new RegExp(`^${name} \\d+ unsaved$`).test(spoken(node)));
  assert.equal(found.length, 1, `exactly one ${name} runtime control is drawn, found ${found.length}`);
  return found[0];
}
export async function showRuntime(host, name) {
  const found = runtimeControl(host.render(), name);
  if (!isCurrent(found)) await press(host, found);
}
export async function openSeat(host, seat) {
  const found = seatRows(host.render()).get(seat);
  assert.ok(found, `the ${seat} seat's row is drawn`);
  if (spoken(found.button) === 'Edit') await press(host, found.button);
}

export const FLOWGAUGE = '/repos/flowgauge';
export const FALLBACKS = ['claude-opus-5-5-low', 'claude-opus-5-5-medium', 'claude-opus-5-5-high', 'claude-sonnet-5-5-low', 'claude-sonnet-5-5-medium', 'claude-sonnet-5-5-high'];

export const choice = (key, value, tier, direction) => ({ key, value, tier, direction });
// The choices of a project at On screen, with no plan approval, no fallback and the default supplemental seat.
const REST_CHOICES = {
  wait: [choice('waitForOwner', 'always', 2, 'tighten'), choice('waitForOwner', 'when-needed', 3, 'loosen')],
  plan: [choice('planApproval', true, 2, 'tighten')],
  fallback: FALLBACKS.map((model) => choice('claudeReviewFallback', model, 3, 'loosen')),
  supplemental: [choice('supplementalReviewer', 'antigravity', 2, null)],
};

// A read whose flowgauge holds `values` over that project's, judged as REST_CHOICES with `judged` in place of a key's own.
export const choiceProject = (values = {}, judged = {}, fields = {}) => seatProject('flowgauge', {
  schema: { ...SEAT_SCHEMA, claudeFallbackModels: FALLBACKS },
  values: { waitForOwner: 'on-screen', planApproval: false, claudeReviewFallback: null, supplementalReviewer: null, greptile: false,
    herdr: false, docsSite: 'off', crossFamilyReview: false, runtimes: ['claude', 'codex'], ...values },
  choices: Object.values({ ...REST_CHOICES, ...judged }).flat(),
  ...fields,
});
export const choiceRead = (values = {}, judged = {}, fields = {}) => seatRead([choiceProject(values, judged, fields)]);

/** @type {(document: object) => ExecResult} */
export const printed = (document) => ({ code: 0, stdout: `${JSON.stringify(document)}\n`, stderr: '' });
/** @type {(cause: string) => ExecResult} */
export const refusedWith = (cause) => ({ code: 1, stdout: '', stderr: `queue: ${cause}\n` });
// A Settings view that has started, `read` giving what each settings-read prints and `replies` what each other settings
// command prints for its operands. A command with no reply is refused, but settings-pulls, which then reads each
// pull request named to it as pending and lists no other.
export async function choiceScene(/** @type {() => object} */ read, /** @type {Record<string, (operands: string[]) => ExecResult | Promise<ExecResult>>} */ replies = {}, props = SETTINGS_VIEW) {
  const host = await loadPanel((program, [, command, ...rest]) => {
    if (command === 'settings-read') return readReply(read());
    if (replies[command] !== undefined) return replies[command](rest.slice(0, -2));
    if (command === 'settings-pulls') return printed({ pulls: rest.slice(1, -2).map((number) => pullDoc(Number(number))) });
    return command.startsWith('settings-') ? refusedWith(`this stub takes no ${command}`) : OK;
  }, props, { lifecycle: true });
  host.setCache(panelCache([]));
  await host.started();
  return host;
}

// A toggle's name, less the word the view's toggles may end with while on.
export const optionName = (node) => (labelOf(node) ?? spoken(node)).replace(', chosen', '');
export const optionsOf = (tree, group) => controlsIn(tree).filter((node) => optionName(node).startsWith(`${group}, `));

export const actionsIn = (tree, name) => controlsIn(tree).filter((node) => labelOf(node) === name || spoken(node) === name);
export function action(tree, name) {
  const found = actionsIn(tree, name);
  assert.equal(found.length, 1, `exactly one "${name}" control is drawn, found ${found.length}`);
  return found[0];
}

// Add-ons (card #105, plan S4). Expectations are written by hand from the plan's Visual direction and claims table and the
// settled preview. The stub replies are what `queue.mjs` prints; `branchWork` is the flag settings-pull prints on its own.
export const ADD_REST = 'Open pull request, choose add-on changes';

export const ADD_MAIN = { herdr: true, greptile: false, docsSite: 'local', crossFamilyReview: true, runtimes: ['claude', 'codex'] };

export const openEditor = (host) => press(host, action(host.render(), ADD_REST));

// What the sheet draws, top to bottom: its strings and, for each image, `image <path>`.
export const flowOf = (node) => (typeof node === 'string' ? [node] : node.kind === 'image' ? [`image ${node.path}`] : node.kids.flatMap(flowOf));

export const assertInOrder = (flow, expected, message) => {
  const text = flow.join('\n');
  const places = expected.map((line) => text.indexOf(line));
  const astray = expected.filter((_line, at) => places[at] < 0 || (at > 0 && places[at] <= places[at - 1]));
  assert.deepEqual(astray, [], `${message}: missing or out of order in ${JSON.stringify(flow)}`);
};

// The New mark's expectations are written by hand from card #759's acceptance criterion 3, the owner's answer to when a
// merge stops being New ("Once its report is read"), the plan's D1 and seen store, and Herdr's documented persistence of
// `shared()`: an unseen merge carries the chip in every view; a report that loaded clears it and its sheet then says "Seen";
// a failed report stays New until Mark as seen; the marks live in `shared("fabraik-queue.seen")` as
// { "<repository>@<sha>": "<ISO time>" }, so a restarted copy and every other view find them, and each write drops marks older
// than 48 hours; a store the panel cannot read is named and shows every merge as New. The unreadable-store line's words are
// not fixed, so only that it says "seen" and "not read" is.
export const SEEN_KEY = 'fabraik-queue.seen';
export const SEEN_NOW = new Date(NOON_12TH).toISOString();

// Each view's props, in MERGE_VIEWS order.
export const MERGE_VIEW_PROPS = [DECISIONS, FLOOR, { view: 'board', repository: '/repos/a' }];

// A scene as `MERGE_VIEWS` makes one, with `sharedState` in place before the panel reads, as a restarted copy finds it.
export async function seenScene(props, cache, /** @type {Exec} */ execResult, sharedState) {
  const host = await loadPanel(execResult, props);
  host.sharedState = sharedState;
  host.setCache(cache);
  await host.panel.load();
  return host;
}

export const SHEET_BODY_ID = `${FLOOR_ID}sheet-body`;

export const SHEET_PULL_ID = `${FLOOR_ID}sheet-pull`;

// Whether `inner` is `outer` or drawn beneath it.
export const drawnIn = (outer, inner) => [...walk(outer)].some(([node]) => node === inner);

// --- Waiting menus: the delivery states the queue reports ---
//
// A coordinated job that waits at one of Claude's menus records its ask under
// <home>/data/fabraik-asks/<terminal>/<askId>/ (ask.json, then answer.json, taken.json, rejected.json and end.json, in the
// shapes scripts/lib/owner-menu.mjs writes), and `refresh` lists each as a `menu` item among the cache's items: `terminal`,
// `askId`, `answerable` (true only where it can be answered now), `delivery` (`sent`, `delivered` or `undelivered`) and, for an
// undelivered one, its `cause`. The expected states are the approved plan's delivery-state table, never read off the
// aggregator.

export const MENU_START = 1_795_000_000_000;
export const COLOUR = {
  question: 'Which colour do you pick?', header: 'Colour', multiSelect: false,
  options: [{ label: 'Red', description: 'The warm one' }, { label: 'Blue', description: 'The cool one' }],
};

export const askIdOf = (n) => n.toString(16).padStart(32, '0');
export const askFolder = (home, terminalName, id) => join(home, 'data', 'fabraik-asks', terminalName, id);
// The pid of a program that has ended, so the hook that held it is gone.
export const GONE_PID = spawnSync(process.execPath, ['-e', '']).pid;
export const blockedAt = (...addresses) => terminalList(addresses.map((address) => terminal(address, { state: 'blocked', app: 'claude-code' })));

// Writes ask number `n` of `terminalName` under `home` with the files named in `files` (a record is written as JSON, text as
// it is), and returns its id. The ask is shaped as the hook writes it: its card the string the job's mark holds, and the
// repository of the job's main checkout. `fields` override the ask record; a field set to undefined is left out.
export function writeAsk(home, terminalName, n, { fields = {}, files = {} } = {}) {
  const id = askIdOf(n);
  const folder = askFolder(home, terminalName, id);
  mkdirSync(folder, { recursive: true });
  const ask = {
    format: 1, id, terminal: terminalName, pid: process.pid, worktree: '/jobs/job-857', repository: A, card: '857', kind: 'question',
    toolName: 'AskUserQuestion', questions: [COLOUR], askedAt: MENU_START + n * 1000, ...fields,
  };
  const text = (content) => (typeof content === 'string' ? content : `${JSON.stringify(content)}\n`);
  writeFileSync(join(folder, 'ask.json'), text(ask));
  for (const [name, content] of Object.entries(files)) writeFileSync(join(folder, `${name}.json`), text(content));
  return id;
}

export const PERMISSION = { kind: 'permission', toolName: 'Bash', questions: undefined, input: 'npm test', whole: true };
export const TAKEN = { takenAt: MENU_START + 5000 };
export const DELIVERED = { reason: 'delivered', via: 'panel' };
export const TAB = { reason: "answered in the job's tab" };

export const menuItem = (queue, id) => queue.items.find((item) => item.category === 'menu' && item.askId === id);

export function codexAnswerCommand(t, home) {
  const env = { ...process.env };
  // An empty config folder, since `menus` reads the lead file there and this computer's own may name workers.
  env.XDG_CONFIG_HOME = temporaryFolder(t, 'herdr-queue-config-');
  const commandCanReadTerminal = process.platform !== 'win32';
  const terminalFile = join(home, 'terminal.json');
  const showTerminal = (record) => writeFileSync(terminalFile, JSON.stringify(record));
  const chiefFile = join(home, 'chief-terminal.json');
  const showChief = (record) => writeFileSync(chiefFile, JSON.stringify(record));
  showChief(CHIEF_TERMINAL);
  if (commandCanReadTerminal) {
    const bin = temporaryFolder(t, 'herdr-queue-bin-');
    const files = { t1: terminalFile, t3: chiefFile };
    const executable = [
      '#!' + process.execPath,
      'const files = ' + JSON.stringify(files) + ';',
      'const [verb, address, flag, ...extra] = process.argv.slice(2);',
      "if (verb !== 'get' || !Object.hasOwn(files, address) || flag !== '--json' || extra.length > 0) process.exit(2);",
      'process.stdout.write(require("node:fs").readFileSync(files[address]));',
    ].join('\n');
    writeFileSync(join(bin, 'hc'), executable, { mode: 0o755 });
    env.PATH = bin + delimiter + (env.PATH ?? '');
  }
  const run = (...args) => spawnSync(process.execPath, [QUEUE, ...args, '--home', home], { encoding: 'utf8', env });
  return { commandCanReadTerminal, showTerminal, showChief, run, env };
}

// The home's Chief terminal `t3` as the stand-in hc serves it: live, its process this test's parent and its foreground
// runtime this test, so a queue command this test spawns descends from Chief's foreground process.
export const CHIEF_TERMINAL = { state: 'live', created_ms: 1_794_999_999_000, pid: process.ppid, foreground: { pid: process.pid, name: 'node' } };

export const DEFER_LABEL = 'Merge and defer these findings';
export const SETTINGS_LABEL = 'Approve this settings change';

const approvalGitEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
export function approvalGit(cwd, ...args) {
  const result = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd, encoding: 'utf8', env: approvalGitEnv });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}
// A repository at `path` with one commit and a worktree for each card in `cards`, on its branch job/<card>.
export function repositoryWithJobs(path, cards) {
  approvalGit(dirname(path), 'init', '-q', '-b', 'main', path);
  approvalGit(path, 'commit', '-q', '--allow-empty', '-m', 'start');
  return Object.fromEntries(cards.map((card) => {
    const worktree = `${path}-job-${card}`;
    approvalGit(path, 'worktree', 'add', '-q', '-b', `job/${card}`, worktree);
    return [card, worktree];
  }));
}

// Card #414, claim 8.6: a screenshot as the queue's copy of it is named, `digit` repeated to the length of a sha256.
export const storedShot = (digit, extension = 'png') => `fabraik-queue/shots/${digit.repeat(64)}.${extension}`;

// Card #414, claims 8.1, 8.2, 8.4 and 8.5: the buttons of `tree` that draw the image at `path`, in drawing order.
export const pressesOf = (tree, path) => buttonsIn(tree).filter((button) => nodesOf(button, 'image').some((image) => image.path === path));

// The largest side `node` declares along `axis`, `w` or `h`, by itself, as a minimum or as its size.
export const sideOf = (node, axis) => Math.max(0, ...[axis, `min_${axis}`, 'size']
  .flatMap((name) => called(node, name).map(([value]) => (typeof value === 'number' ? value : 0))));

// Card #414, claims 8.1, 8.2, 8.4 and 8.5: a new control of the Proof Viewer or the Lightbox has a name, is at least 24 high
// and is outlined in `muted`, `accent` or `foreground`. A control whose text does not set its width declares it too.
export function assertControl(button, what) {
  assert.ok((labelOf(button) ?? nameOf(button)).length > 0, `${what} has a name`);
  assert.ok(sideOf(button, 'h') >= 24, `${what} is at least 24 high`);
  if (nameOf(button) === '') assert.ok(sideOf(button, 'w') >= 24, `${what} is at least 24 wide`);
  assert.ok(['muted', 'accent', 'foreground'].includes(lastCall(button, 'border_color')), `${what} is outlined: ${lastCall(button, 'border_color')}`);
  assert.ok(called(button, 'border_1').length + called(button, 'border_2').length > 0, `${what} draws its outline`);
}

// An image press declares a minimum of 24 by 24, since its content sets its size.
export function assertImagePress(button, what) {
  assert.ok(button, `${what} is a press target`);
  assertControl(button, what);
  for (const side of ['min_w', 'min_h']) assert.ok(lastCall(button, side) >= 24, `${what} declares ${side} of at least 24`);
}

// Card #105 review repair R3d. A press of Tab in Settings or Decisions ends by dispatching REVEAL, which Herdr hands to the
// element holding the keyboard and then to each element above it; the nearest that handles it, a row of the column, scrolls
// itself into view, as Herdr's scroll does not follow the keyboard. Herdr drops the keyboard from a handling
// element whose id changes, so each id is named for what its element holds, never its position, and is the same when content
// changes or a note or another row appears above it. The test host's `dispatch_action` records instead of dispatching, so a
// test finds the holder from the control it says took the keyboard.
export const REVEAL = 'fabraik-queue-reveal';
export const revealOf = (node) => called(node, 'on_action').find(([name]) => name === REVEAL)?.[1];
export const focusablesIn = (tree) => [...walk(tree)].map(([node]) => node).filter((node) => ['button', 'toggle', 'input'].includes(node.kind));
// The element a dispatch of REVEAL reaches from `node`: the nearest one at or above it that handles it.
export function revealHolder(tree, node) {
  const parents = new Map(walk(tree));
  for (let at = node; at; at = parents.get(at)) if (revealOf(at)) return at;
  return undefined;
}
export const revealIds = (tree) => [...walk(tree)].map(([node]) => node).filter(revealOf).map((node) => node.elementId);
// Each control of `inside` by its id, with the id of the element that scrolls for it.
export const holdersOf = (tree, inside) => new Map(focusablesIn(inside).filter((node) => node.elementId !== undefined).map((node) => [node.elementId, revealHolder(tree, node)?.elementId]));
// What a change to the drawing took from the ids that handle the reveal: those gone, and the controls whose holder is another.
export const idsLost = (before, after) => [
  ...revealIds(before).filter((id) => !revealIds(after).includes(id)).map((id) => `${id} is gone`),
  ...[...holdersOf(before, before)].filter(([control, holder]) => holdersOf(after, after).has(control) && holdersOf(after, after).get(control) !== holder)
    .map(([control]) => `${control} has another holder`),
];

// What the scroll area `scrolling` and the elements that handle REVEAL in `tree` owe the keyboard: one tracked handle, a handler
// on each direct child that asks for the child's own index, ids that are set and distinct, and every control in one child. The
// view, named `view`, whose Tab trap has the id `trapId`, handles the reveal and asks for nothing.
export function revealProblems(host, tree, scrolling, scene, trapId, view) {
  const tracked = called(scrolling, 'track_scroll');
  if (tracked.length !== 1 || !host.scrolls.includes(tracked[0][0])) return [`${scene}: the scroll area tracks ${tracked.length} scroll handles of the panel, not one`];
  const handle = tracked[0][0];
  const problems = [];
  scrolling.kids.forEach((kid, index) => {
    const ask = revealOf(kid);
    if (!ask) {
      problems.push(`${scene}: child ${index} does not handle the reveal`);
      return;
    }
    handle.requests.length = 0;
    ask({ action: REVEAL }, host.cx);
    if (JSON.stringify(handle.requests) !== JSON.stringify([index])) problems.push(`${scene}: child ${index} asked for ${JSON.stringify(handle.requests)}`);
  });
  const ids = revealIds(tree);
  if (ids.some((id) => !id)) problems.push(`${scene}: an element that handles the reveal has no id`);
  const repeated = ids.filter((id, at) => id && ids.indexOf(id) !== at);
  if (repeated.length > 0) problems.push(`${scene}: ids shared by elements that handle the reveal: ${repeated.join(', ')}`);
  for (const node of focusablesIn(scrolling)) {
    const holding = scrolling.kids.filter((kid) => drawnIn(kid, node)).length;
    if (holding !== 1) problems.push(`${scene}: ${node.elementId ?? node.kind} lies in ${holding} children`);
  }
  const trap = revealOf(nodeWithId(tree, trapId));
  handle.requests.length = 0;
  if (!trap) problems.push(`${scene}: the ${view} view does not handle the reveal`);
  else trap({ action: REVEAL }, host.cx);
  if (handle.requests.length > 0) problems.push(`${scene}: the ${view} view asked for ${JSON.stringify(handle.requests)}`);
  return problems;
}

// A window standing in for Herdr's until the test ends, whose dispatch reaches the reveal's holder. Gives a press of Tab,
// the action `next` of the trap `trapId`, with the keyboard landing on `control` of `tree`, and gives back what it dispatched.
export function tabWindow(t) {
  /** @type {any} any because the stand-in host and trees are the test's own loose objects */
  let taking = null;
  const dispatched = [];
  const scripted = {
    focus_next() {},
    focus_prev() {},
    dispatch_action: (name) => {
      dispatched.push(name);
      const holder = taking && revealHolder(taking.tree, taking.landed);
      if (holder) revealOf(holder)({ action: name }, taking.host.cx);
    },
  };
  // @ts-expect-error a scripted window stands in for Herdr's
  globalThis.window = scripted;
  // @ts-expect-error the scripted window is removed again
  t.after(() => { delete globalThis.window; });
  return (host, tree, trapId, next, control) => {
    taking = { host, tree, landed: control };
    dispatched.length = 0;
    called(nodeWithId(tree, trapId), 'on_action').find(([name]) => name === next)[1]({ action: next }, host.cx);
    return [...dispatched];
  };
}

// WCAG 2.1's relative luminance and contrast ratio, of a `#rrggbb` or `#rrggbbaa` colour laid over an opaque ground.
export const over = (colour, ground) => {
  const alpha = colour.length === 9 ? parseInt(colour.slice(7), 16) / 255 : 1;
  return [1, 3, 5].map((at, index) => parseInt(colour.slice(at, at + 2), 16) * alpha + ground[index] * (1 - alpha));
};
const luminance = (rgb) => rgb.map((channel) => channel / 255)
  .map((channel) => (channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
  .reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
export const contrast = (text, ground) => {
  const [light, dark] = [luminance(text), luminance(ground)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
};

// Chief's delegation window opened by hand, and its audit.
export const CHIEF = { address: 't3', createdMs: CHIEF_TERMINAL.created_ms, pid: 4242, start: '777' };
export const CHIEF_WINDOW = 'c4'.repeat(16);
export const HOUR_MS = 60 * 60 * 1000;
export const chiefAuditFile = (state) => join(state, 'delegation-audit.jsonl');
export const appendChiefAudit = (state, line) => appendFileSync(chiefAuditFile(state), `${JSON.stringify({ format: 1, ...line })}\n`);

// Opens Chief's window in the queue folder `state` by hand, as `delegate on` writes it: from an hour before `now` to eight
// hours after; `fields` override the record.
export function openChiefWindow(state, { now = Date.now(), ...fields } = {}) {
  const record = { format: 1, window: CHIEF_WINDOW, state: 'on', chief: CHIEF, openedAt: now - HOUR_MS, until: now + 8 * HOUR_MS, ...fields };
  writeFileSync(join(state, 'delegation.json'), JSON.stringify(record));
  appendChiefAudit(state, { event: 'opened', window: record.window, chief: CHIEF, openedAt: record.openedAt, until: record.until });
  return record;
}

// A synthetic credential of a shape `redact` replaces, test data only.
export const SYNTHETIC_CREDENTIAL = 'ghp_abcdefghijklmnopqrstuvwxyz0123456789';

// Card #556's frozen refusal of a home Chief delegation does not accept, its reasons and what the refusal leaves alone.
const WRONG_HOME_ADVICE = 'Chief delegation takes the Herdr app config directory, ${HERDR_APP_HOME:-$HOME/.config/herdr-app}, '
  + 'with the queue panel installed and outside any Git checkout, never a Fabraik Home checkout. Nothing was written, and a '
  + 'window already open here was not closed';
export const homeRefusal = (home, fault) => `${home} ${fault}. ${WRONG_HOME_ADVICE}`;
export const insideCheckout = (folder) => `is inside a Git checkout: ${folder} holds .git`;
export const NO_PANEL = 'has no installed queue panel: its mods/fabraik-queue folder is missing, or its fabraik-queue/machine.json is '
  + 'missing or damaged';

export const realFolder = (t) => realpathSync.native(temporaryFolder(t, 'herdr-wrong-home-'));

// Every path under `folder` with what it is: a folder, a link's target or a file's bytes.
export const bytesUnder = (folder) => Object.fromEntries(readdirSync(folder, { recursive: true, encoding: 'utf8' }).map((name) => {
  const path = join(folder, name);
  const stats = lstatSync(path);
  if (stats.isSymbolicLink()) return [name, { link: readlinkSync(path) }];
  return [name, stats.isDirectory() ? 'folder' : { file: readFileSync(path, 'base64') }];
}));

// A command that takes the queue's write lock deletes a stale one, so a sentinel still there shows none was taken.
export function plantStaleLock(state) {
  const lock = join(state, 'write.lock');
  mkdirSync(lock);
  writeFileSync(join(lock, 'sentinel'), 'held\n');
  // Set after the sentinel is written, which would otherwise renew the folder's age.
  const stale = new Date(Date.now() - 2 * 60_000);
  utimesSync(lock, stale, stale);
}

// --- A stand-in Herdr that reaches worker machines (card #578) ---
//
// Its replies are those the installed hc 0.1.23 gave the card's probes. `world` is plain JSON, so the same answers serve a test in
// its own process and the stand-in `hc` program: `machines` holds the rows of `hc machine ls`; `versions`, by machine, the
// version of the document fabraik.inbox; `jobs`, by machine, the record of each address that machine's own job list names; and
// `runs`, by machine, the finished run of a queue command there, by its words after the script's path, or by `worker-answer`
// alone. A version or record that is a string is the kind of the error Herdr gives, and a machine without jobs or without the
// run fails that command. `get` and `exec` take a machine by its name or, as `machines` holds it, its permanent id.

// The finished `hc exec --json` run of a worker command that printed `printed`; `fields` replace fields of its reply.
export function workerRun(printed, fields = {}) {
  return { code: 0, stderr: '', stdout: JSON.stringify({ code: 0, ms: 114, signal: null, stderr: '',
    stdout: Buffer.from(printed).toString('base64'), timed_out: false, truncated: false, ...fields }) };
}

// The finished run of `hc <args>`.
export function herdrRun(world, args) {
  const printed = (reply) => ({ code: 0, stdout: JSON.stringify(reply), stderr: '' });
  const [verb, target] = args;
  const named = (word) => world.machines.find((row) => row.id === word)?.name ?? word;
  if (args.join(' ') === 'machine ls --json') return printed({ machines: world.machines });
  if (verb === 'get' && args.length === 3 && args[2] === '--json') {
    const [machine, address] = target.split('/');
    const record = world.jobs[named(machine)]?.[address] ?? 'not_found';
    if (typeof record !== 'string') return printed({ ...record, address: target });
    return { code: record === 'not_found' ? 3 : 1, stdout: '', stderr: JSON.stringify({ error: { kind: record, message: record + ' ' + target } }) };
  }
  if (verb === 'exec' && target === '--on') {
    const machine = named(args[2]);
    const words = args.slice(args.indexOf('--') + 1);
    const jobs = world.jobs[machine];
    if (words[0] === 'hc' && jobs) {
      return workerRun(JSON.stringify({ hidden_finished: 0, machines: [], terminals: Object.keys(jobs).map((address) => ({ address, state: 'live' })) }));
    }
    const run = world.runs[machine]?.[words[2] === 'worker-answer' ? words[2] : words.slice(2).join(' ')];
    return run ?? workerRun('', { code: 1 });
  }
  return { code: 2, stdout: '', stderr: 'unexpected hc ' + args.join(' ') };
}

// What `hc connect` replies to one JSON-RPC `request`.
export function herdrReply(world, { id, method, params }) {
  if (method === 'events.subscribe') return { jsonrpc: '2.0', id, result: { channel: null, seq: 6, terminals: [] } };
  const version = method === 'doc.get' ? world.versions[params.on] ?? 'machine_unknown' : 'unknown_method';
  if (typeof version !== 'string') return { jsonrpc: '2.0', id, result: { value: null, version } };
  return { jsonrpc: '2.0', id, error: { code: -32000, data: { kind: version }, message: version } };
}

// A folder whose `hc` program answers from `world`, and the argument list of each time it ran.
export function standInHerdr(t, world) {
  const bin = temporaryFolder(t, 'herdr-relay-bin-');
  const record = join(bin, 'calls');
  writeFileSync(record, '');
  writeFileSync(join(bin, 'hc'), [
    '#!' + process.execPath,
    workerRun, herdrRun, herdrReply,
    'const world = ' + JSON.stringify(world) + ';',
    'const args = process.argv.slice(2);',
    'require("node:fs").appendFileSync(' + JSON.stringify(record) + ', JSON.stringify(args) + "\\n");',
    'if (args.join(" ") === "connect") {',
    '  require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => console.log(JSON.stringify(herdrReply(world, JSON.parse(line)))));',
    '} else {',
    '  const run = herdrRun(world, args);',
    '  process.stdout.write(run.stdout);',
    '  process.stderr.write(run.stderr);',
    '  process.exitCode = run.code;',
    '}',
  ].join('\n'), { mode: 0o755 });
  return { bin, calls: () => readFileSync(record, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) };
}

// A configuration folder whose lead file holds `lead`, written as JSON unless it is already text, or no lead file where undefined.
export function leadFolder(t, lead) {
  const folder = temporaryFolder(t, 'herdr-relay-config-');
  if (lead === undefined) return folder;
  mkdirSync(join(folder, 'fabraik'));
  writeFileSync(join(folder, 'fabraik', 'lead.json'), typeof lead === 'string' ? lead : JSON.stringify(lead));
  return folder;
}
