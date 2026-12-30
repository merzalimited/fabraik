// Installs the Herdr queue panel from one verified release into the Herdr home and records it, beside an Inbox tab bar,
// a spaces list drawing each repository's logo, and an Agents list showing each job's delivery state and how long a
// nested job has run. It derives these mods and a layout from the machine's own Herdr files, then switches to that
// layout. A panel or derived path already in place is replaced, whole, only when the record proves this command
// installed it; anything else is refused, and nothing is written before the release is verified and the derivation
// succeeds. An owned panel's repository list can also be rewritten alone.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmdirSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { CANONICAL, loadRelease, quote, validateReceipt, validReleaseTag } from './fabraik-release.mjs';
import { isRecord, kindOf, LOCAL_HERDR_TERMINAL } from '../../src/scripts/lib/runtimes.mjs';

const PANEL_SOURCE = '.agents/herdr/fabraik-queue/';
const SHA256 = /^[0-9a-f]{64}$/;
// Herdr writes these files into a mod folder it shows.
const HERDR_FILES = ['gpui-kit.d.ts', 'jsconfig.json'];
const present = (path) => lstatSync(path, { throwIfNoEntry: false }) !== undefined;
const sha256 = (data) => createHash('sha256').update(data).digest('hex');
/** @typedef {{ path: string, hashes: Record<string, string>, identity: import('node:fs').Stats }} ModWrite */
/** @typedef {{ paths: [string, string, string], write?: ModWrite }} TrackedMod */
/** @typedef {[string, string | Buffer]} ModFile */
// The record's keys in each format it is read in; format 2 adds the derived files.
const RECORD_KEYS = { 1: 'files,format,release,repositories', 2: 'derived,files,format,release,repositories' };
// The derived files' record keys, relative to the Herdr home.
const TABS_KEY = 'mods/fabraik-tabs/';
const SPACES_KEY = 'mods/fabraik-spaces/';
const AGENTS_KEY = 'mods/fabraik-agents/';
const AGENTS_FILES = ['main.js', 'mod.json'];
const SHEET_TABS_FILES = [...AGENTS_FILES, 'sidebar.js'];
const SHEET_SIDE_FILES = [...AGENTS_FILES, 'agents.js', 'spaces.js', 'menus.js', 'sidebar.js'];
const LAYOUT_KEY = 'layouts/fabraik.json';
// A repository's project logo, by preference.
const LOGO_PATHS = ['.agents/herdr-logo.svg', '.agents/herdr-logo.png'];
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
// A PNG's last chunk: IEND's zero length, its type and its fixed CRC.
const PNG_END = Buffer.from('0000000049454e44ae426082', 'hex');
// What may come before an SVG's root element, one at a time: whitespace, an XML declaration, a comment or a doctype.
const SVG_PROLOG = /^(?:\s+|<\?xml[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE[^[>]*(?:\[[\s\S]*?\])?\s*>)/;
// The two lines of Herdr's shipped `mods/tabs/main.js` the Inbox tab bar edits, and what it makes of them.
const TABS_ENABLED = 'const enabled = shared("workspace.panels") ?? ["files", "changes"];';
const TABS_FILES = '.when(enabled.includes("files"), el => el.child(panelButton("files", "Files", "mods/files/file.svg")))';
const INBOX_ENABLED = 'const enabled = [...(shared("workspace.panels") ?? ["files", "changes"]), "fabraik-queue"];';
const INBOX_BUTTON = '.child(panelButton("fabraik-queue", "Inbox", "mods/fabraik-queue/inbox.svg"))';
// The two anchors of Herdr's shipped `mods/spaces/main.js` the derived spaces list edits: its gpui-kit import, and its
// letter tile, the `el.child(...)` argument of which the logo tile keeps as its fallback. Herdr draws the tile's letter
// either inline or through its `spaceAvatar` function.
const SPACES_IMPORT = 'import { View, div, svg } from "gpui-kit";';
const TILE_OPEN = '.when(!tree, el => el.child(';
const TILE_HEAD = 'h_flex().size(18).flex_none().rounded(5).bg(fill).items_center().justify_center().text_size(10.5).font_bold().text_color("#ffffff")';
const TILE_CHILDREN = ['[...w.name][0]?.toUpperCase() ?? "?"', 'spaceAvatar(w.name)'];
const spacesTile = (child) => `${TILE_HEAD}.child(${child})`;
const SWITCH = ['do', 'layout.switch', '--name', 'fabraik'];
// The real `herdr-app`, which talks to the open window and answers at once.
/** @typedef {(command: string, args: string[], options: { env: NodeJS.ProcessEnv }) => { status: number | null, stdout?: string, stderr?: string, error?: Error }} HerdrRun the fields of a spawnSync result that `runHerdr` reads */
/** @type {HerdrRun} */
const herdrApp = (command, args, options) => spawnSync(command, args, { encoding: 'utf8', env: options.env, timeout: 30_000 });

// Where a Herdr home keeps the panel, its record and the derived mods and layout. Staging sits outside mods/ and
// layouts/, so Herdr never docks or loads a half-written mod or layout.
export function panelPaths(home) {
  const mods = join(home, 'mods');
  const state = join(home, 'fabraik-queue');
  const agentsNew = join(state, 'agents-new');
  const agentsOld = join(state, 'agents-old');
  return {
    mods, panel: join(mods, 'fabraik-queue'), state, record: join(state, 'machine.json'),
    tabs: join(mods, 'fabraik-tabs'), spaces: join(mods, 'fabraik-spaces'), agents: join(mods, 'fabraik-agents'), layout: join(home, LAYOUT_KEY),
    agentsNew, agentsOld,
    staging: [...['panel-new', 'panel-old', 'machine.json.new', 'tabs-new', 'tabs-old', 'layout.json.new', 'spaces-new', 'spaces-old'].map((name) => join(state, name)), agentsNew, agentsOld],
  };
}

// Whether `folder` is a real folder holding exactly the files `hashes` names with those hashes, beside only Herdr's own
// files as regular files.
function holdsExactly(folder, hashes, names) {
  if (!lstatSync(folder).isDirectory()) return false;
  names ??= readdirSync(folder);
  const recorded = Object.keys(hashes);
  if (!recorded.every((name) => names.includes(name))) return false;
  if (names.some((name) => !recorded.includes(name) && !(HERDR_FILES.includes(name) && lstatSync(join(folder, name)).isFile()))) return false;
  return recorded.every((name) => lstatSync(join(folder, name)).isFile() && sha256(readFileSync(join(folder, name))) === hashes[name]);
}

// Remove only verified entries so an added file survives and makes rmdir report the remaining folder.
export function removeOwnedMod(folder, identity, hashes) {
  const stat = lstatSync(folder, { throwIfNoEntry: false });
  if (!stat) return;
  if (!stat.isDirectory() || stat.dev !== identity.dev || stat.ino !== identity.ino) throw new Error(`${folder} no longer holds the owned mod folder`);
  const names = readdirSync(folder);
  if (!holdsExactly(folder, hashes, names)) throw new Error(`${folder} no longer holds exactly the owned mod files`);
  for (const name of names) unlinkSync(join(folder, name));
  rmdirSync(folder);
}

const isHashes = (map) => isRecord(map) && Object.values(map).every((hash) => typeof hash === 'string' && SHA256.test(hash));
const agentsKeys = SHEET_SIDE_FILES.map((name) => `${AGENTS_KEY}${name}`);
const isDerivedKey = (key) => key === LAYOUT_KEY || agentsKeys.includes(key)
  || [TABS_KEY, SPACES_KEY].some((prefix) => key.startsWith(prefix) && /^[^/\\]+$/.test(key.slice(prefix.length)));

// The record when it is a valid entry of format 1 or 2 and the panel holds exactly its files with their recorded hashes,
// else null. A format 2 entry's `derived` maps each derived file, by its record key, to its hash.
export function ownedRecord(record, panel) {
  if (!lstatSync(record, { throwIfNoEntry: false })?.isFile() || !lstatSync(panel).isDirectory()) return null;
  let entry;
  try {
    entry = JSON.parse(readFileSync(record, 'utf8'));
    validateReceipt(entry?.release);
  } catch {
    return null;
  }
  // fabraik-release.mjs keeps its exact-key check private; this is the record's own.
  if ((entry.format !== 1 && entry.format !== 2) || Object.keys(entry).sort().join(',') !== RECORD_KEYS[entry.format] || !isHashes(entry.files)) return null;
  if (entry.format === 2) {
    if (!(isHashes(entry.derived) && Object.keys(entry.derived).every(isDerivedKey))) return null;
    const recorded = agentsKeys.filter((key) => Object.hasOwn(entry.derived, key));
    if (recorded.length && recorded.length !== agentsKeys.length
      && !isDeepStrictEqual(recorded, agentsKeys.slice(0, AGENTS_FILES.length))) return null;
  }
  if (!Array.isArray(entry.repositories) || entry.repositories.length === 0 || !entry.repositories.every((dir) => typeof dir === 'string' && isAbsolute(dir))) return null;
  return holdsExactly(panel, entry.files) ? entry : null;
}

// The derived path in the Herdr home that `owned`, an owned record or null, does not own, else null: an owned mod
// holds exactly its recorded files, an owned layout has its recorded hash, and a path the record
// names no file in must be absent, even an empty folder or one holding only Herdr's files.
function unownedDerived(home, owned) {
  const { tabs, spaces, agents, layout } = panelPaths(home);
  const derived = owned?.derived ?? {};
  for (const [folder, prefix] of [[tabs, TABS_KEY], [spaces, SPACES_KEY], [agents, AGENTS_KEY]]) {
    const hashes = recordedModHashes(derived, prefix);
    const recorded = Object.keys(hashes).length > 0;
    if (present(folder) ? !(recorded && holdsExactly(folder, hashes)) : recorded) return folder;
  }
  if (present(layout) ? !(lstatSync(layout).isFile() && sha256(readFileSync(layout)) === derived[LAYOUT_KEY]) : LAYOUT_KEY in derived) return layout;
  return null;
}

function recordedModHashes(derived, prefix) {
  return Object.fromEntries(Object.entries(derived).filter(([key]) => key.startsWith(prefix)).map(([key, hash]) => [key.slice(prefix.length), hash]));
}

// Whether Node parses `source` as an ES module; it is only parsed, never run; throws where the parser cannot run.
function parsesAsModule(source) {
  const result = spawnSync(process.execPath, ['--check', '--input-type=module'], { input: source, stdio: ['pipe', 'ignore', 'ignore'] });
  if (result.error) throw new Error(`Node's parser could not run: ${result.error.message}`);
  return result.status === 0;
}

// The index in `text`, the whole Herdr file, of `anchor`'s one occurrence within the range `from` to `to`; throws where
// the occurrence is not exactly once, where it is not live code as Node's parser reads the whole file (the file still
// parses with a stray control character at its first visible character); an anchor right after a backslash is
// refused, since no anchor's first visible character can continue a live escape.
function anchorAt(text, anchor, what, from = 0, to = text.length) {
  const within = text.slice(from, to);
  const count = within.split(anchor).length - 1;
  if (count !== 1) throw new Error(`Herdr's ${what} changed: ${anchor} found ${count} times`);
  const at = from + within.indexOf(anchor);
  if (!standsLive(text, at, anchor)) throw new Error(`Herdr's ${what} changed: ${anchor} found only outside live code`);
  return at;
}

// Whether `anchor`, found at `at` in the whole Herdr file `text`, is live code, as `anchorAt` reads it.
function standsLive(text, at, anchor) {
  const visible = at + anchor.length - anchor.trimStart().length;
  return text[visible - 1] !== '\\' && !parsesAsModule(text.slice(0, visible) + '\u0001' + text.slice(visible));
}

// The indexes of the occurrences of `anchor` in `text` that are live code.
function liveAnchors(text, anchor) {
  const found = [];
  for (let at = text.indexOf(anchor); at !== -1; at = text.indexOf(anchor, at + 1)) if (standsLive(text, at, anchor)) found.push(at);
  return found;
}

// Throws where Herdr's `what`, the whole file `text`, no longer parses.
function parsedWhole(text, what) {
  if (!parsesAsModule(text)) throw new Error(`Herdr's ${what} changed: it no longer parses`);
}

function editSheet(text, what, edits) {
  const located = edits.map(([anchor, replacement]) => ({ at: anchorAt(text, anchor, what), anchor, replacement }));
  const result = located.sort((a, b) => b.at - a.at).reduce((source, { at, anchor, replacement }) => (
    source.slice(0, at) + replacement + source.slice(at + anchor.length)
  ), text);
  parsedWhole(result, what);
  return result;
}

// Herdr's tab bar `main.js` text with the queue panel enabled and its Inbox button on its own line after Files.
export function deriveTabs(text) {
  anchorAt(text, TABS_ENABLED, 'tab bar');
  const files = anchorAt(text, TABS_FILES, 'tab bar');
  parsedWhole(text, 'tab bar');
  const start = text.lastIndexOf('\n', files) + 1;
  const indent = text.slice(start, files);
  const lineEnd = text.indexOf('\n', files);
  const end = lineEnd === -1 ? text.length : lineEnd;
  if (!/^[ \t]*$/.test(indent) || text.slice(files, end) !== TABS_FILES) {
    throw new Error(`Herdr's tab bar changed: the Files line ${quote(text.slice(start, end))} is not the anchor alone`);
  }
  return `${text.slice(0, end)}\n${indent}${INBOX_BUTTON}${text.slice(end)}`.replace(TABS_ENABLED, () => INBOX_ENABLED);
}

function deriveSheetTabs(text) {
  const labels = 'const panelWidths = (enabled.includes("files") ? 64 : 0) + (enabled.includes("changes") ? 86 : 0);';
  const icons = 'const iconWidths = enabled.filter(panel => panel === "files" || panel === "changes").length * 32;';
  const files = TABS_FILES.replace('when(enabled', 'when(panelIcons && enabled');
  return editSheet(text, 'sheet-tabs/main.js', [
    [TABS_ENABLED, INBOX_ENABLED],
    [labels, labels.replace(';', ' + (enabled.includes("fabraik-queue") ? 64 : 0);')],
    [icons, icons.replace('panel === "changes"', 'panel === "changes" || panel === "fabraik-queue"')],
    [files, `${files}\n        ${INBOX_BUTTON.replace('.child(', '.when(panelIcons, el => el.child(')})`],
  ]);
}

// Herdr's spaces list `main.js` text drawing, in a space's letter tile slot, the logo `logos` maps its repository's git
// info key to, a path under the Herdr home, and Herdr's letter tile where it maps none.
export function deriveSpaces(text, logos) {
  anchorAt(text, SPACES_IMPORT, 'spaces list');
  const forms = TILE_CHILDREN.map((child) => {
    const tile = `${TILE_OPEN}${spacesTile(child)}))`;
    return { child, tile, live: liveAnchors(text, tile) };
  });
  const drawn = forms.filter(({ live }) => live.length > 0);
  if (drawn.length > 1) throw new Error("Herdr's spaces list changed: the letter tile is found drawn both inline and through spaceAvatar");
  const { child, tile: shippedTile, live } = drawn[0] ?? forms[0];
  const letterTile = spacesTile(child);
  const at = live.length === 1 ? live[0] : anchorAt(text, shippedTile, 'spaces list');
  parsedWhole(text, 'spaces list');
  const header = [
    'import { View, div, svg, image } from "gpui-kit";',
    "// The project logos the Fabraik install copied beside this file, keyed as each place's git info keys its repo.",
    `const LOGOS = ${JSON.stringify(logos)};`,
  ].join('\n');
  const tile = `${TILE_OPEN}LOGOS[g?.repo] ? image(LOGOS[g.repo]).size(18).flex_none().rounded(5) : ${letterTile}))`;
  return `${text.slice(0, at)}${tile}${text.slice(at + shippedTile.length)}`.replace(SPACES_IMPORT, () => header);
}

function deriveSheetSpaces(text, logos) {
  const imports = 'import { div, svg } from "gpui-kit";';
  const letters = 'const letters = lettersOn();';
  const letter = '.when(!tree && letters, el => el.child(letterMark(w.name, fill, 18, 10.5)))';
  const color = '.when(!tree && !letters, el => el.child(h_flex().w(15).flex_none().items_center().justify_center()';
  return editSheet(text, 'sheet-side/spaces.js', [
    [imports, `${imports.replace('div, svg', 'div, svg, image')}\nconst LOGOS = ${JSON.stringify(logos)};`],
    [letters, `${letters}\n    const logo = !tree && LOGOS[g?.repo];`],
    [letter, `.when(Boolean(logo), el => el.child(image(logo).size(18).flex_none().rounded(5)))\n          ${letter.replace('!tree &&', '!logo && !tree &&')}`],
    [color, color.replace('!tree &&', '!logo && !tree &&')],
  ]);
}

// Shipped Agents expressions kept as anchors so an incompatible Herdr build is refused before staging.
const AGENTS_VIEW = 'export default class Agents extends View {';
const AGENTS_INIT = '  init(_props, cx) {\n    if (props()?.sortMenu) return;';
const AGENTS_IMPORT = 'import { agents, terminals, panes, focused, spaces, run, theme, shared, setShared, setAgentOrder, openOverlay, closeOverlay, props, window, layout } from "herdr";';
const AGENTS_SUB_ROW = '  subRow(t, s, shown, compact) {';
const AGENTS_SUB_ROW_START = '    return h_flex()\n      .id(`sub-${k.address}`)';
const AGENTS_SUB_ROW_STATUS = '.child(this.status(t, { status: st }, compact));';
const AGENTS_SUB_ROWS = '      return [r, ...subs.map((s) => this.subRow(t, s, shown, byPriority))];';
const AGENTS_ROW = 'const row = (a, i, subs = []) => {';
const AGENTS_EXPANDED_ROW = '      return h_flex()';
const AGENTS_RAIL_STATUS = '.child(h_flex().w(14).flex_none().items_center().justify_center().child(this.status(t, a, true)));';
const AGENTS_ROW_STATUS = '.child(this.status(t, a, byPriority && !isPinned));';
const AGENTS_SORT = 'openOverlay({ mod: "agents", kind: "popup", width: 200, height: 140, props: { sortMenu: true } })';
const AGENTS_TREE_KIDS = '    const kids = all.filter((k) => k.parent === addr && k.state === "live");';
const AGENTS_RENDER = '\n    return v_flex()\n';

const DELIVERY_VIEW = String.raw`
const DELIVERY_UNAVAILABLE = { phase: "unavailable", label: "Pull request state unavailable" };
const DELIVERY_SLUG = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?\/[A-Za-z0-9._-]{1,100}$/;

function deliveryFor(agent, terminalByAddress) {
  const terminal = terminalByAddress.get(agent.address);
  const raw = terminal?.labels?.["fabraik.delivery"];
  if (raw === undefined) return null;
  if (!${LOCAL_HERDR_TERMINAL}.test(agent.address) || terminal.state !== "live" || terminal.labels["fabraik.role"] !== "job"
    || typeof raw !== "string" || raw.length > 4096) return DELIVERY_UNAVAILABLE;
  let delivery;
  try { delivery = JSON.parse(raw); } catch { return DELIVERY_UNAVAILABLE; }
  if (!delivery || typeof delivery !== "object" || Array.isArray(delivery)) return DELIVERY_UNAVAILABLE;
  const { phase, repo, pr, reason } = delivery;
  const keys = Object.keys(delivery).sort().join(",");
  const validPull = typeof repo === "string" && DELIVERY_SLUG.test(repo) && !repo.endsWith("/.") && !repo.endsWith("/..")
    && Number.isSafeInteger(pr) && pr > 0;
  if ((phase === "open" || phase === "merged") && keys === "phase,pr,repo" && validPull) {
    return { phase, label: phase === "open" ? "Open" : "Merged", repo, pr };
  }
  const reasonKeys = keys === "phase,reason" || (phase === "waiting" && keys === "phase,pr,reason,repo" && validPull);
  if ((phase === "waiting" || phase === "stopped") && reasonKeys && typeof reason === "string"
    && reason.trim() && reason.length <= 500 && !/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(reason)) {
    return { phase, label: phase === "waiting" ? "Waiting" : "Stopped", reason };
  }
  return DELIVERY_UNAVAILABLE;
}

function activateDelivery(delivery, cx) {
  if (delivery.reason) notify({ title: delivery.label, body: delivery.reason });
  else cx.open_url("https://github.com/" + delivery.repo + "/pull/" + delivery.pr);
}

function deliveryControl(t, delivery, collapsed, address) {
  const fullLabel = delivery.reason ? delivery.label + ": " + delivery.reason
    : delivery.label + " pull request " + delivery.repo + " #" + delivery.pr;
  const control = (collapsed ? v_flex() : h_flex()).id("fabraik-delivery-" + address)
    .min_size(24).flex_none().items_center().justify_center().rounded(4).border_1()
    .gap(collapsed ? 0 : 4).px(collapsed ? 0 : 4).text_color(t.foreground).cursor_pointer()
    .role(delivery.reason ? "button" : "link").accessibility_label(fullLabel).tooltip(fullLabel)
    .on_click((_event, cx) => { cx.stop_propagation(); activateDelivery(delivery, cx); });
  if (delivery.reason) {
    return control.text_size(collapsed ? 10 : 11)
      .when(!collapsed, (el) => el.w_full().min_w(0).justify_start())
      .child(collapsed ? delivery.label : div().flex_1().min_w(0).truncate().child(delivery.reason));
  }
  return control.text_size(collapsed ? 10 : 11).whitespace_nowrap()
    .child(svg("mods/workspace-chrome/git-compare.svg").size(14).flex_none()
      .text_color(delivery.phase === "open" ? t.ansi2 : t.ansi5))
    .child(delivery.label);
}

function unavailableDelivery(t, collapsed) {
  return div().text_size(collapsed ? 10 : 11).text_color(t.foreground)
    .accessibility_label(DELIVERY_UNAVAILABLE.label).tooltip(DELIVERY_UNAVAILABLE.label)
    .child(collapsed ? "Unavailable" : DELIVERY_UNAVAILABLE.label);
}

// Repeats the Queue's jobRun start check and runDuration wording: the two mods cannot import each other.
function jobElapsed(t, terminal, shown) {
  if (terminal.labels?.["fabraik.role"] !== "job") return null;
  const runStart = terminal.labels["fabraik.runstart"];
  if (typeof runStart !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(runStart)) return null;
  const start = Date.parse(runStart);
  // Date.parse carries a day its month lacks into the next month, so the time must print back as the label.
  if (!(start <= Date.now()) || new Date(start).toISOString() !== runStart.replace("Z", ".000Z")) return null;
  const minutes = Math.floor((Date.now() - start) / 60000);
  const duration = minutes < 1 ? "under 1m" : minutes < 60 ? minutes + "m" : Math.floor(minutes / 60) + "h " + (minutes % 60) + "m";
  return div().flex_none().whitespace_nowrap().mx(6).text_size(11).text_color(shown ? t.foreground : t.muted)
    .accessibility_label("Running for " + duration).child(duration);
}
`;

const QUESTIONS_VIEW = String.raw`
const questionGeneration = (value) => Number.isSafeInteger(value) && value > 0;
const codexJobQuestion = (item) => item.answerable === true && item.role === "job"
  && item.kind === "question" && item.toolName === "request_user_input";

function questionTerminalReports(all) {
  const reports = new Map();
  for (const { address, pid, created_ms, state, report } of all) {
    if (${LOCAL_HERDR_TERMINAL}.test(address) && state === "live" && report?.app === "codex" && report.state === "working"
        && questionGeneration(pid) && questionGeneration(created_ms)) {
      reports.set(address, { address, pid, created_ms, state, report: { app: report.app, state: report.state } });
    }
  }
  return reports;
}

const questionMatches = (item, terminal) => item !== undefined && terminal !== undefined
  && item.terminal === terminal.address && item.terminalPid === terminal.pid && item.terminalCreatedMs === terminal.created_ms
  && item.deadline > Date.now();

async function readJobQuestions(home, reports) {
  let result;
  try {
    result = await exec("node", [home + "/mods/fabraik-queue/queue.mjs", "menus", JSON.stringify([...reports.values()]), "--home", home]);
  } catch {
    return { failure: "The Inbox reader did not complete." };
  }
  if (result.code !== 0) return { failure: "The Inbox reader could not read the waiting menus." };
  let read;
  try {
    read = JSON.parse(result.stdout);
  } catch {
    return { failure: "The Inbox reader printed invalid JSON." };
  }
  if (!Array.isArray(read?.items) || !Array.isArray(read.problems) || !read.problems.every((line) => typeof line === "string")
      || !read.items.every((item) => item?.category === "menu" && typeof item.terminal === "string"
        && typeof item.answerable === "boolean" && (!codexJobQuestion(item)
          || [item.terminalPid, item.terminalCreatedMs, item.deadline].every(questionGeneration)))) {
    return { failure: "The Inbox reader printed an invalid waiting-menu list." };
  }
  let current;
  try {
    current = questionTerminalReports(terminals());
  } catch {
    return { failure: "Herdr could not read the current terminals." };
  }
  const items = read.items.filter((item) => codexJobQuestion(item) && questionMatches(item, reports.get(item.terminal))
    && questionMatches(item, current.get(item.terminal)));
  return { items, failure: read.problems.length ? "Some waiting menus could not be read. Check the Inbox for details." : undefined };
}
`;

const QUESTIONS_METHODS = `
  close() {
    this.questionsClosed = true;
    this.questionWatch?.cancel();
    this.questionWake?.cancel();
  }

  questionReadNotice(failure) {
    if (failure && failure !== this.questionFailure) notify({ title: "Question status unavailable", body: failure, level: "warning" });
    this.questionFailure = failure;
  }

  syncQuestions(cx, reports, storeChanged = false) {
    const key = JSON.stringify([...reports].sort());
    if (key === this.questionReportsKey && !storeChanged) return;
    this.questionReportsKey = key;
    for (const [address, item] of this.questions) {
      if (!questionMatches(item, reports.get(address))) this.questions.delete(address);
    }
    if (!this.questionHome) {
      if (reports.size) {
        this.questionHome = appHome();
        this.watchQuestions(cx);
      }
      return;
    }
    this.readQuestions(cx, reports);
  }

  // A store batch or a new generation can supersede a read even while its process is still running.
  readQuestions(cx, reports) {
    this.questionRead = reports;
    if (this.questionReading || this.questionWatchFailed || !reports.size) return;
    this.questionReading = true;
    cx.spawn(async (cx) => {
      try {
        while (!this.questionsClosed && !this.questionWatchFailed && this.questionRead.size) {
          const request = this.questionRead;
          const { items = [], failure } = await readJobQuestions(this.questionHome, request);
          if (this.questionsClosed || this.questionWatchFailed) return;
          if (request !== this.questionRead) continue;
          this.questions = new Map(items.map((item) => [item.terminal, item]));
          this.questionReadNotice(failure);
          cx.notify();
          return;
        }
      } finally {
        this.questionReading = false;
      }
    });
  }

  watchQuestions(cx) {
    const home = this.questionHome;
    const data = home + "/data";
    const asks = data + "/fabraik-asks";
    cx.spawn(async (cx) => {
      let folder = asks;
      for (let read = true; !this.questionsClosed;) {
        const watch = watchFolder(folder);
        this.questionWatch = watch;
        if (read) this.syncQuestions(cx, questionTerminalReports(terminals()), true);
        let batch;
        try {
          batch = await watch;
        } catch {
          if (folder === home) {
            this.questionWatchFailed = true;
            this.questions.clear();
            this.questionReadNotice("Herdr could not watch the Inbox for changes.");
            cx.notify();
            return;
          }
          folder = folder === asks ? data : home;
          read = true;
          continue;
        } finally {
          this.questionWatch = undefined;
        }
        read = folder === asks || batch.some((path) => path === folder || path === data || path === asks || path.startsWith(asks + "/"));
        if (read) folder = asks;
      }
    });
  }

  wakeForQuestion(cx, deadline) {
    if (deadline === this.questionDeadline) return;
    this.questionWake?.cancel();
    this.questionDeadline = deadline;
    this.questionWake = deadline === undefined ? undefined : cx.timer.after(Math.max(0, deadline - Date.now()), (cx) => {
      this.questionDeadline = undefined;
      this.questionWake = undefined;
      cx.notify();
    });
  }
`;

const DELIVERY_FOCUS = `
    this.deliveryFocus = cx.focus_handle();
    cx.spawn(async (ctx) => {
      for (;;) {
        if (await nextCommand() === "focus") {
          this.deliveryFocus.focus();
          ctx.notify();
        }
      }
    });`;

const QUESTION_ROWS = `    const terminalByAddress = new Map(all.map((terminal) => [terminal.address, terminal]));
    const questionReports = questionTerminalReports(all);
    this.syncQuestions(cx, questionReports);
    let questionDeadline;
    const rowStatus = (address, agent, compact) => {
      const item = this.questions.get(address);
      if (!questionMatches(item, questionReports.get(address))) return this.status(t, agent, compact);
      questionDeadline = Math.min(questionDeadline ?? Infinity, item.deadline);
      return this.status(t, { status: "blocked" }, true).role("status").accessibility_label("Needs you");
    };`;

const REGISTER_DELIVERY = `    const renderedDelivery = new Set();
    const deliveryRows = [];
    const registerDelivery = (a) => {
      if (renderedDelivery.has(a.address)) return {};
      const delivery = deliveryFor(a, terminalByAddress);
      if (!delivery) return {};
      renderedDelivery.add(a.address);
      if (delivery.phase === "unavailable") return { delivery };
      const control = deliveryControl(t, delivery, collapsed, a.address);
      deliveryRows.push({ address: a.address, delivery, control });
      return { delivery, control };
    };`;

const DELIVERY_ROW = `${QUESTION_ROWS}
    const pinnedAddresses = new Set(list.filter((a) => a.pinned).map((a) => a.address));
${REGISTER_DELIVERY}
    ${AGENTS_ROW}
      const { delivery, control } = registerDelivery(a);
      const unavailable = delivery?.phase === "unavailable";`;

const DELIVERY_SELECTION = `
    if (!this.deliveryFocus.is_focused()) this.deliveryAddress = focused()?.agent;
    const selected = deliveryRows.find((row) => row.address === this.deliveryAddress) ?? deliveryRows[0];
    if (selected && this.deliveryFocus.is_focused()) selected.control.border_color(t.foreground);`;

const DELIVERY_KEYS = `      .track_focus(this.deliveryFocus)
      .on_key_down((event, cx) => {
        if (event.key === "escape") {
          cx.stop_propagation();
          run("pane.go", { direction: "right" });
          return;
        }
        if (!selected) return;
        if (event.key === "up" || event.key === "down") {
          const adjacent = deliveryRows[deliveryRows.indexOf(selected) + (event.key === "up" ? -1 : 1)];
          if (adjacent) this.deliveryAddress = adjacent.address;
          cx.stop_propagation();
          cx.notify();
        } else if (event.key === "enter" || event.key === "space") {
          cx.stop_propagation();
          activateDelivery(selected.delivery, cx);
        }
      })
`;

const DELIVERY_KEYBOARD = `
    this.wakeForQuestion(cx, questionDeadline);${DELIVERY_SELECTION}
${AGENTS_RENDER}${DELIVERY_KEYS}`;

// Derive the stock Agents view, retaining its group and row rendering and its own sort menu.
export function deriveAgents(text) {
  const rail = anchorAt(text, AGENTS_RAIL_STATUS, 'Agents rail status');
  const expanded = anchorAt(text, AGENTS_ROW_STATUS, 'Agents row status');
  const subRowStart = anchorAt(text, AGENTS_SUB_ROW, 'Agents child row', 0, rail);
  const subRowEnd = anchorAt(text, AGENTS_SUB_ROW_STATUS, 'Agents child row status', 0, rail);
  const subRowStop = subRowEnd + AGENTS_SUB_ROW_STATUS.length;
  const subRow = text.slice(subRowStart, subRowStop);
  anchorAt(text, AGENTS_SUB_ROW_START, 'Agents child row return', subRowStart, subRowStop);
  anchorAt(text, AGENTS_SUB_ROWS, 'Agents child rows', 0, rail);
  anchorAt(text, AGENTS_TREE_KIDS, 'Agents sub-agent filter', 0, rail);
  anchorAt(text, AGENTS_RENDER, 'Agents render root', expanded);
  anchorAt(text, AGENTS_EXPANDED_ROW, 'Agents expanded row', rail + AGENTS_RAIL_STATUS.length, expanded);
  const beforeRail = text.slice(0, rail);
  const range = text.slice(rail + AGENTS_RAIL_STATUS.length, expanded);
  const render = text.slice(expanded);
  for (const anchor of [AGENTS_IMPORT, AGENTS_VIEW, AGENTS_INIT, AGENTS_SORT, `    ${AGENTS_ROW}`]) anchorAt(text, anchor, 'Agents view');
  parsedWhole(text, 'Agents view');
  const subRowStatus = `.when(Boolean(elapsed), (el) => el.child(elapsed))
      .when(Boolean(control) && !delivery?.reason, (el) => el.child(control))
      .when(delivery?.phase === "unavailable", (el) => el.child(unavailableDelivery(t, false)))
      ${AGENTS_SUB_ROW_STATUS.replace('this.status(t,', 'rowStatus(k.address,')}
    return (delivery?.reason ? v_flex().flex_none().rounded(8)
      .when(on, (el) => el.bg(t.raised)).hover((s) => s.bg(t.hover))
      .child(agentRow).child(div().w_full().min_w(0).pl(39).pr(8).child(control)) : agentRow).id(\`sub-\${k.address}\`);`;
  const subRowWithDelivery = subRow
    .replace(AGENTS_SUB_ROW, '  subRow(t, s, shown, compact, rowStatus, { delivery, control }) {')
    .replace(AGENTS_SUB_ROW_START, '    const elapsed = jobElapsed(t, k, on);\n    const agentRow = h_flex()')
    .replace(AGENTS_SUB_ROW_STATUS, () => subRowStatus);
  const subRowsWithDelivery = `      return [r, ...subs.map((s) => this.subRow(t, s, shown, byPriority, rowStatus,
        pinnedAddresses.has(s.t.address) ? {} : registerDelivery(s.t)))];`;
  const railStatus = `.when(Boolean(delivery), (el) => el.flex_col().h_auto().px(2).py(2).gap(0))
          .when(Boolean(control), (el) => el.child(control))
          .when(unavailable, (el) => el.child(unavailableDelivery(t, true)))
          ${AGENTS_RAIL_STATUS.replace('this.status(t,', 'rowStatus(a.address,')}`;
  const rowStatus = `.when(Boolean(control) && !delivery?.reason, (el) => el.child(control))
        .when(unavailable, (el) => el.child(unavailableDelivery(t, false)))
        ${AGENTS_ROW_STATUS.replace('this.status(t,', 'rowStatus(a.address,')}
      return delivery?.reason ? v_flex().flex_none().rounded(8)
        .when(a.focused, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover))
        .child(agentRow).child(div().w_full().min_w(0).px(8).child(control)) : agentRow;`;
  return beforeRail
    .replace(AGENTS_IMPORT, (line) => line.replace('openOverlay,', 'openOverlay, nextCommand, notify, appHome, exec, watchFolder,'))
    .replace(AGENTS_VIEW, () => `${DELIVERY_VIEW}${QUESTIONS_VIEW}\n${AGENTS_VIEW}\n${QUESTIONS_METHODS}`)
    .replace(AGENTS_INIT, () => `${AGENTS_INIT}\n    this.questions = new Map();${DELIVERY_FOCUS}`)
    .replace(subRow, () => subRowWithDelivery)
    .replace(AGENTS_SUB_ROWS, () => subRowsWithDelivery)
    // Herdr's Program.agent marks an agent; plain commands an agent starts, such as a watch or a timer, get no row.
    .replace(AGENTS_TREE_KIDS, (line) => line.replace(');', ' && k.program?.agent);'))
    .replace(`    ${AGENTS_ROW}`, () => DELIVERY_ROW)
    + railStatus + range.replace(AGENTS_EXPANDED_ROW, '      const agentRow = h_flex()')
    + rowStatus + render.slice(AGENTS_ROW_STATUS.length)
      .replace(AGENTS_RENDER, () => DELIVERY_KEYBOARD)
      .replace(AGENTS_SORT, (line) => line.replace('mod: "agents"', 'mod: "fabraik-agents"'));
}

function deriveSheetAgents(text) {
  const imports = 'import { agents, terminals, panes, focused, spaces, hc, run, shared, setAgentOrder, window, layoutOptions } from "herdr";';
  const base = 'import { h_flex } from "gpui-base";';
  const view = 'export class AgentList {';
  const constructor = '  constructor(cx, persist) {';
  const row = '  row(t, a, { label, detail }, members, now, byPriority, folded, forced) {';
  const subRow = '  subRow(t, parent, { terminal: k, status, lines }, shown, listed, byPriority) {';
  const rowStart = 'return h_flex().id(`agent-${a.address}`).h(30)';
  const subStart = 'return h_flex().id(`helper-${parent}-${k.address}`).h(26)';
  const rowMark = '.child(mark(t, a.status, byPriority && !a.pinned));';
  const subMark = '.child(mark(t, status, byPriority));';
  const rows = '  rows(t, rail) {\n    const all = terminals();';
  const listed = 'const listed = new Map(list.map(a => [a.address, a.status]));';
  const families = 'if (!k.parent || k.state !== "live") continue;';
  const rail = 'if (rail) return ordered.map(({ agent: a }, i) => h_flex()';
  const railMark = '.child(mark(t, a.status, true))));';
  const header = 'const header = h_flex().id(`agent-section-${id}`)';
  const drawRow = 'this.row(t, a, titles.get(a.address), kids, now, byPriority, folded, forced)';
  const drawSubRow = 'this.subRow(t, a.address, k, shown, listed, byPriority)';
  const controls = `.when(Boolean(control) && !delivery?.reason, el => el.child(control))
      .when(delivery?.phase === "unavailable", el => el.child(unavailableDelivery(t, false)))`;
  const questionRows = QUESTION_ROWS.replace('this.syncQuestions(cx, questionReports);', 'if (this.persist) this.syncQuestions(cx, questionReports);')
    .replace('this.status(t, agent, compact)', 'mark(t, agent, compact)')
    .replace('this.status(t, { status: "blocked" }, true)', 'mark(t, "blocked", true)');
  const methods = `${QUESTIONS_METHODS.replace('close() {', 'close() {\n    this.deliveryFocus?.release();')}
  rows(t, rail, cx) {
    const all = terminals();
${questionRows}
${REGISTER_DELIVERY.replace('delivery, collapsed,', 'delivery, rail,')}
    const renderRows = this.visibleRows(t, rail, all, rowStatus, (agent, render) => {
      const entry = registerDelivery(agent);
      return () => render(entry);
    });
    // GPUI takes the control when the row attaches it, so focus styling must happen first.
    if (this.deliveryFocus) {${DELIVERY_SELECTION.replaceAll('\n    ', '\n      ')}
      this.deliveryRows = deliveryRows.map(({ address, delivery }) => ({ address, delivery }));
      this.selectedDeliveryIndex = deliveryRows.indexOf(selected);
    }
    const rows = renderRows.map(render => render());
    this.wakeForQuestion(cx, questionDeadline);
    return rows;
  }

  deliveryKeys(root) {
    if (!this.deliveryFocus) return root;
    const deliveryRows = this.deliveryRows;
    const selected = deliveryRows[this.selectedDeliveryIndex];
    return root
${DELIVERY_KEYS.trimEnd()};
  }
`;
  return editSheet(text, 'sheet-side/agents.js', [
    [imports, imports.replace('hc, run,', 'hc, nextCommand, notify, appHome, exec, watchFolder, run,')],
    [base, base.replace('h_flex', 'h_flex, v_flex')],
    [view, `${DELIVERY_VIEW}${QUESTIONS_VIEW}\n${view}\n${methods}`],
    [constructor, `${constructor}\n    this.questions = new Map();\n    if (persist) {${DELIVERY_FOCUS}\n    }`],
    [row, row.replace('forced)', 'forced, rowStatus, { delivery, control })')],
    [subRow, subRow.replace('byPriority)', 'byPriority, rowStatus, { delivery, control })')],
    [rowStart, 'const agentRow = h_flex().h(30)'],
    [subStart, 'const elapsed = jobElapsed(t, k, k.address === shown);\n    const agentRow = h_flex().h(26)'],
    [rowMark, `${controls}
      .child(rowStatus(a.address, a.status, byPriority && !a.pinned));
    return (delivery?.reason ? v_flex().flex_none().rounded(8)
      .when(a.focused, el => el.bg(t.selected)).hover(s => s.bg(t.hover))
      .child(agentRow).child(div().w_full().min_w(0).px(8).child(control)) : agentRow).id(\`agent-\${a.address}\`);`],
    [subMark, `.when(Boolean(elapsed), el => el.child(elapsed))
      ${controls}
      .child(rowStatus(k.address, status, byPriority));
    return (delivery?.reason ? v_flex().flex_none().rounded(8)
      .when(k.address === shown, el => el.bg(t.selected)).hover(s => s.bg(t.hover))
      .child(agentRow).child(div().w_full().min_w(0).pl(28).pr(8).child(control)) : agentRow).id(\`helper-\${parent}-\${k.address}\`);`],
    [rows, '  visibleRows(t, rail, all, rowStatus, deferDeliveryRow) {'],
    [listed, `${listed}\n    const pinnedAddresses = new Set(list.filter(a => a.pinned).map(a => a.address));`],
    // A pinned helper already has a top-level row. Plain commands get no agent row.
    [families, families.replace(') continue', ' || !k.program?.agent || pinnedAddresses.has(k.address)) continue')],
    [rail, 'if (rail) return ordered.map(({ agent: a }, i) => deferDeliveryRow(a, ({ delivery, control }) => h_flex()'],
    [railMark, `.when(Boolean(delivery), el => el.flex_col().h_auto().px(2).py(2).gap(0))
      .when(Boolean(control), el => el.child(control))
      .when(delivery?.phase === "unavailable", el => el.child(unavailableDelivery(t, true)))
      .child(rowStatus(a.address, a.status, true)))));`],
    [header, header.replace('h_flex()', '() => h_flex()')],
    [drawRow, `deferDeliveryRow(a, entry => ${drawRow.replace('forced)', 'forced, rowStatus, entry)')})`],
    [drawSubRow, `deferDeliveryRow(k.terminal, entry => ${drawSubRow.replace('byPriority)', 'byPriority, rowStatus, entry)')})`],
  ]);
}

function deriveSheetSide(text) {
  return editSheet(text, 'sheet-side/main.js', [
    ['  agentList(t, narrow) {', '  close() {\n    this.agents?.close();\n  }\n\n  agentList(t, narrow, cx) {'],
    ['.child(v_flex().id("sheet-agents")', '.child(this.agents.deliveryKeys(v_flex().id("sheet-agents")'],
    ['.children(this.agents.rows(t, narrow)))', '.children(this.agents.rows(t, narrow, cx))))'],
    ['  render() {', '  render(cx) {'],
    ['this.agentList(t, narrow)', 'this.agentList(t, narrow, cx)'],
  ]);
}

// Select one stock binding set before rewriting its three blocks. Mixing versions would load the wrong module graph.
function classifyLayout(json) {
  const layout = JSON.parse(json);
  const changed = (detail) => { throw new Error(`Herdr's main layout changed: ${detail}`); };
  const slots = new Map();
  const visit = (node) => {
    const id = node?.id;
    const mod = node?.content?.mod;
    if (['fabraik-tabs', 'fabraik-spaces', 'fabraik-agents', 'fabraik-queue'].includes(mod) || id === 'fabraik-queue') {
      changed('a Fabraik slot is already bound');
    }
    if (mod === 'agents' && id !== 'agents') slots.set('extra-agents', node);
    if (['tabs', 'spaces', 'agents', 'panel-body'].includes(id)) {
      if (slots.has(id)) changed(`duplicate ${id} slot`);
      const type = id === 'panel-body' ? 'stack' : 'block';
      if (node.type !== type) changed(`${id} must be a ${type}`);
      slots.set(id, node);
    }
    if (Array.isArray(node?.children)) for (const child of node.children) visit(child);
  };
  visit(layout);
  const tabs = slots.get('tabs');
  const spaces = slots.get('spaces');
  const agents = slots.get('agents');
  const stack = slots.get('panel-body');
  const sheet = tabs?.content?.mod === 'sheet-tabs';
  if (!sheet && tabs?.content?.mod !== 'tabs') changed('no tabs block shows the tabs mod');
  if (sheet) {
    for (const [id, block] of [['spaces', spaces], ['agents', agents]]) {
      if (block?.content?.mod !== 'sheet-side' || block.content.props?.part !== id) {
        changed(`sheet bindings require ${id} to show sheet-side with part ${id}`);
      }
    }
  } else {
    if (spaces?.content?.mod !== 'spaces') changed('no spaces block shows the spaces mod');
    if (agents?.content?.mod !== 'agents') changed('expected one agents block showing the agents mod');
  }
  if (slots.has('extra-agents')) changed('expected one agents block showing the agents mod');
  if (!Array.isArray(stack?.children)) changed('no panel-body stack');
  tabs.content.mod = 'fabraik-tabs';
  spaces.content.mod = 'fabraik-spaces';
  agents.content.mod = 'fabraik-agents';
  stack.children.push({ id: 'fabraik-queue', type: 'block', content: { mod: 'fabraik-queue' } });
  return { sheet, layout: `${JSON.stringify(layout, null, 2)}\n` };
}

export function deriveLayout(json) {
  return classifyLayout(json).layout;
}

// The files of Herdr's own `mod` folder, called its `what` in errors, as [name, data] without those Herdr writes,
// its main.js passed through `derive`; throws where they are not as the derivation expects.
function deriveMod(home, mod, what, derive) {
  const shipped = join(home, 'mods', mod);
  /** @type {ModFile[]} */
  const files = readdirSync(shipped, { withFileTypes: true }).filter(({ name }) => !HERDR_FILES.includes(name)).map((entry) => {
    if (!entry.isFile()) throw new Error(`Herdr's ${what} changed: ${join(shipped, entry.name)} is not a file`);
    const data = readFileSync(join(shipped, entry.name));
    return [entry.name, entry.name === 'main.js' ? derive(data.toString('utf8').replaceAll('\r\n', '\n')) : data];
  });
  if (!files.some(([name]) => name === 'main.js')) throw new Error(`Herdr's ${what} changed: ${join(shipped, 'main.js')} is missing`);
  return files;
}

function readSheetMod(home, mod, names) {
  const folder = join(home, 'mods', mod);
  if (!lstatSync(folder, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`${folder} is missing or is not a real folder`);
  return names.map((name) => {
    const path = join(folder, name);
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (!stat) throw new Error(`${path} is missing`);
    if (!stat.isFile()) throw new Error(`${path} is not a regular file`);
    const data = readFileSync(path);
    if (name.endsWith('.js')) parsedWhole(data.toString('utf8'), `${mod}/${name}`);
    else if (!isRecord(JSON.parse(data.toString('utf8')))) throw new Error(`${path} must contain an object manifest`);
    return /** @type {[string, Buffer]} */ ([name, data]);
  });
}

// Whether `data` is laid out as a PNG: the signature, then an IHDR chunk of 13 bytes with a non-zero width and height,
// ending with an IEND chunk. Checks no other chunk's CRC and decodes nothing.
const isPng = (data) => data.length >= 8 + 25 + 12 && data.subarray(0, 8).equals(PNG_SIGNATURE) && data.readUInt32BE(8) === 13
  && data.toString('latin1', 12, 16) === 'IHDR' && data.readUInt32BE(16) !== 0 && data.readUInt32BE(20) !== 0 && data.subarray(-12).equals(PNG_END);

// Whether `data` is an SVG: after an optional BOM and only whitespace, XML declarations, comments and doctypes, the root
// element is `<svg`, and the text closes it or the root is self-closed. Parses no XML.
function isSvg(data) {
  let text = data.toString('utf8').replace(/^\uFEFF/, '');
  for (let prolog = SVG_PROLOG.exec(text); prolog; prolog = SVG_PROLOG.exec(text)) text = text.slice(prolog[0].length);
  return /^<svg[\s>/]/.test(text) && (text.includes('</svg>') || /^<svg[^>]*\/>/.test(text));
}

// The logo of each repository in `list` that has one, as `{ logos }`: a Map from Herdr's key for that repository to the
// logo's file name and bytes, a later repository with the same key replacing an earlier one. Herdr keys a repository by
// git's absolute common directory with one terminating newline removed and nothing else, so a path ending in a space
// keeps it. Answers `{ cause, remedy }` instead for the first logo that is not one plain file of at most 1 MiB, laid out
// as its extension's image (isPng, isSvg), in a real `.agents` folder of a repository git can read. Reads only, never
// following a link.
function repositoryLogos(list) {
  const logos = new Map();
  const env = { ...process.env };
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_INDEX_FILE']) delete env[name];
  for (const dir of list) {
    const agents = join(dir, '.agents');
    const folder = lstatSync(agents, { throwIfNoEntry: false });
    if (!folder) continue;
    if (!folder.isDirectory()) return { cause: `${agents} is ${kindOf(folder)} where a real folder belongs`, remedy: 'move it aside, then retry' };
    const found = LOGO_PATHS.map((path) => join(dir, path)).filter(present);
    if (found.length === 0) continue;
    if (found.length > 1) return { cause: `${agents} holds both herdr-logo.svg and herdr-logo.png`, remedy: 'keep one, then retry' };
    const [logo] = found;
    const stat = lstatSync(logo);
    if (!stat.isFile()) return { cause: `${logo} is ${kindOf(stat)}, not a regular file`, remedy: 'replace it with the image itself, then retry' };
    if (stat.size > 1_048_576) return { cause: `${logo} is over 1 MiB`, remedy: 'use a smaller image, then retry' };
    const data = readFileSync(logo);
    const format = logo.endsWith('.png') ? isPng(data) : isSvg(data);
    if (!format) return { cause: `${logo} is not ${logo.endsWith('.png') ? 'a PNG' : 'an SVG'} image`, remedy: 'replace it with a PNG or SVG image, then retry' };
    const git = spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: dir, encoding: 'utf8', env, timeout: 30_000 });
    const common = git.error || git.status !== 0 ? '' : git.stdout.replace(/\n$/, '');
    if (!common) return { cause: `git could not read the repository at ${dir}`, remedy: 'name a git repository, then retry' };
    logos.set(JSON.stringify([null, common]), { name: `logo-${sha256(data).slice(0, 16)}.${logo.slice(-3)}`, data });
  }
  return { logos };
}

// The derived mod files as [name, data] and the layout's text. Reads only; throws where Herdr's files have changed.
/** @returns {{ sheet: boolean, layout: string, tabs: ModFile[], spaces: ModFile[], agents: ModFile[] }} */
function deriveFromHerdr(home, logos) {
  const byName = (a, b) => (a[0] < b[0] ? -1 : 1);
  const paths = Object.fromEntries([...logos].map(([key, { name }]) => [key, `${SPACES_KEY}${name}`]));
  const logoFiles = new Map([...logos.values()].map(({ name, data }) => [name, data]));
  const { sheet, layout } = classifyLayout(readFileSync(join(home, 'layouts', 'main.json'), 'utf8'));
  const focusable = (data) => `${JSON.stringify({ ...JSON.parse(data.toString()), focusable: true }, null, 2)}\n`;
  if (sheet) {
    const tabs = readSheetMod(home, 'sheet-tabs', SHEET_TABS_FILES);
    const side = readSheetMod(home, 'sheet-side', SHEET_SIDE_FILES);
    const edit = (data, derive) => derive(data.toString('utf8').replaceAll('\r\n', '\n'));
    return {
      sheet, layout,
      tabs: tabs.map(([name, data]) => [name, name === 'main.js' ? edit(data, deriveSheetTabs) : data]).sort(byName),
      spaces: [...side.map(([name, data]) => [name, name === 'spaces.js' ? edit(data, (text) => deriveSheetSpaces(text, paths)) : data]), ...logoFiles].sort(byName),
      agents: side.map(([name, data]) => [name, name === 'mod.json' ? focusable(data)
        : name === 'main.js' ? edit(data, deriveSheetSide) : name === 'agents.js' ? edit(data, deriveSheetAgents) : data]).sort(byName),
    };
  }
  const agents = deriveMod(home, 'agents', 'Agents mod', deriveAgents);
  if (agents.length !== AGENTS_FILES.length || !AGENTS_FILES.every((name) => agents.some(([file]) => name === file))) {
    throw new Error("Herdr's Agents mod changed: expected main.js and mod.json");
  }
  return {
    sheet, layout,
    tabs: deriveMod(home, 'tabs', 'tab bar', deriveTabs).sort(byName),
    spaces: [...deriveMod(home, 'spaces', 'spaces list', (text) => deriveSpaces(text, paths)), ...logoFiles].sort(byName),
    agents: agents.map(([name, data]) => [name, name === 'mod.json' ? focusable(data) : data]),
  };
}

// Writes `data` to `target` through `staged`, created new and then renamed. Where either step fails, the staged file this
// call created is removed before the error propagates; one found already in place was never this call's and stays. An
// error whose removal also failed names the staged file as its `remains`.
export function writeStaged(staged, target, data) {
  const discard = (/** @type {Error & { remains?: string }} */ error) => {
    try {
      rmSync(staged, { force: true });
    } catch {
      error.remains = staged;
    }
    throw error;
  };
  try {
    writeFileSync(staged, data, { flag: 'wx' });
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'EEXIST') throw error;
    discard(/** @type {Error} */ (error));
  }
  try {
    renameSync(staged, target);
  } catch (error) {
    discard(/** @type {Error} */ (error));
  }
}

// Rewrites only the repositories an owned panel's record lists, staged then renamed; throws, writing nothing, where the
// panel is not owned or an earlier install stopped part way.
export function writePanelRepositories({ home, repositories }) {
  const { panel, record, staging } = panelPaths(home);
  const leftover = staging.find(present);
  if (leftover) throw new Error(`${leftover} exists: an earlier install stopped part way`);
  const owned = present(panel) ? ownedRecord(record, panel) : null;
  if (!owned) throw new Error(`${panel} does not match the panel ${record} records`);
  const [, , recordNew] = staging;
  writeStaged(recordNew, record, `${JSON.stringify({ ...owned, repositories }, null, 2)}\n`);
}

// `run(command, args, { env })` answers `{ status, stdout, stderr, error? }` as spawnSync does; it reaches `herdr-app`.
// A tracked mod exposes its current directory and successful writes to setup's undo. `expectedRecord`, where given, is
// the panel record setup decided on, which this command's own first read must equal.
export async function runHerdr({ tag, canonical = CANONICAL, expectedReceipt = /** @type {ReturnType<typeof validateReceipt> | undefined} */ (undefined), expectedRecord = /** @type {object | undefined} */ (undefined), repositories, env, exec, run = herdrApp, log, onTrackedMod = /** @type {((mod: TrackedMod) => void) | undefined} */ (undefined) }) {
  if (!validReleaseTag(tag)) { log('usage: herdr TAG requires a numbered release tag'); return 2; }
  for (const dir of repositories) {
    if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) { log(`usage: herdr --repository ${quote(dir)} is not an existing folder`); return 2; }
  }
  const home = resolve(env.HERDR_APP_HOME || join(homedir(), '.config', 'herdr-app'));
  const { mods, panel, state, record, tabs, spaces, agents, agentsNew, agentsOld, layout, staging } = panelPaths(home);
  const [panelNew, panelOld, recordNew, tabsNew, tabsOld, layoutNew, spacesNew, spacesOld] = staging;
  const refuse = (cause, remedy) => { log(`herdr: refused (${quote(cause)}); nothing was written; ${remedy}`); return 1; };
  if (!statSync(home, { throwIfNoEntry: false })) return refuse(`the Herdr home ${home} does not exist`, 'install Herdr or set HERDR_APP_HOME, then retry');
  const unsafePaths = () => {
    // checkContained's remedy names git, and the Herdr home is no repository.
    for (const folder of [mods, state, join(home, 'layouts')]) {
      const stat = lstatSync(folder, { throwIfNoEntry: false });
      if (stat && !stat.isDirectory()) return refuse(`${folder} is ${kindOf(stat)} where a real folder belongs`, 'move it aside, then retry');
    }
    const leftover = staging.find(present);
    if (leftover) return refuse(`${leftover} exists: an earlier install stopped part way`, 'remove it, then retry');
    return 0;
  };
  if (unsafePaths()) return 1;
  const panelPresent = present(panel);
  if (present(record) && !panelPresent) return refuse(`${record} records a panel that is not at ${panel}`, 'move the record aside, then retry');
  const owned = panelPresent ? ownedRecord(record, panel) : null;
  if (panelPresent && !owned) return refuse(`${panel} does not match the panel ${record} records`, 'move it aside, then retry');
  if (expectedRecord && !isDeepStrictEqual(owned, expectedRecord)) return refuse('the panel record changed since setup read it', 'rerun herdr-setup');
  const unowned = unownedDerived(home, owned);
  if (unowned) return refuse(`${unowned} is not owned by the queue panel record ${record}`, 'move it aside, then retry');
  const list = repositories.length > 0 ? [...new Set(repositories.map((dir) => resolve(dir)))] : owned?.repositories ?? [];
  if (list.length === 0) { log('usage: herdr needs at least one --repository on a first install'); return 2; }
  const { logos, cause, remedy } = repositoryLogos(list);
  if (!logos) return refuse(cause, remedy);
  let release;
  try {
    release = await loadRelease({ tag, exec, canonical });
  } catch (error) {
    return refuse(/** @type {Error} */ (error).message, 'restore GitHub read access or choose another release, then retry');
  }
  if (expectedReceipt && !isDeepStrictEqual(expectedReceipt, release.metadata)) {
    return refuse('the installed release receipt differs from the verified release metadata', 'restore the installed manifest from its release before retrying');
  }
  const files = [...release.files].filter(([path]) => path.startsWith(PANEL_SOURCE) && !path.slice(PANEL_SOURCE.length).includes('/'))
    .map(([path, data]) => [path.slice(PANEL_SOURCE.length), data]);
  if (files.length === 0) return refuse(`release ${tag} carries no queue panel files`, 'choose a release that carries the panel, then retry');
  let derived;
  try {
    derived = deriveFromHerdr(home, logos);
  } catch (error) {
    return refuse(/** @type {Error} */ (error).message, 'install Herdr, or use a Fabraik release that supports this Herdr version, then retry');
  }
  if (unsafePaths()) return 1;
  const currentPanel = present(panel);
  if (owned ? !currentPanel || !isDeepStrictEqual(ownedRecord(record, panel), owned) : currentPanel || present(record)) {
    return refuse(`${panel} or its record ${record} changed during release retrieval`, 'check their ownership, then retry');
  }
  const changedDerived = unownedDerived(home, owned);
  if (changedDerived) return refuse(`${changedDerived} is not owned by the queue panel record ${record}`, 'move it aside, then retry');
  const previous = owned?.derived ?? {};
  const previousSheet = agentsKeys.every((key) => Object.hasOwn(previous, key));
  const derivedMods = [
    { target: tabs, fresh: tabsNew, old: tabsOld, prefix: TABS_KEY, entries: derived.tabs, track: derived.sheet },
    { target: spaces, fresh: spacesNew, old: spacesOld, prefix: SPACES_KEY, entries: derived.spaces, track: derived.sheet },
    { target: agents, fresh: agentsNew, old: agentsOld, prefix: AGENTS_KEY, entries: derived.agents, track: true },
  ];
  /** @type {Map<string, TrackedMod>} */
  const tracked = new Map();
  for (const { target, fresh, old, track } of derivedMods) {
    if (!track) continue;
    /** @type {TrackedMod} */
    const mod = { paths: [target, fresh, old] };
    tracked.set(target, mod);
    onTrackedMod?.(mod);
  }
  try {
    if (!present(state)) mkdirSync(state);
    mkdirSync(panelNew);
    for (const [name, data] of files) writeFileSync(join(panelNew, name), data, { flag: 'wx' });
    /** @type {Record<string, string>} */
    const recorded = {};
    for (const { target, fresh, entries, prefix } of derivedMods) {
      mkdirSync(fresh);
      const mod = tracked.get(target);
      /** @type {ModWrite | undefined} */
      const write = mod && { path: fresh, hashes: {}, identity: lstatSync(fresh) };
      if (mod) mod.write = write;
      for (const [name, data] of entries) {
        writeFileSync(join(fresh, name), data, { flag: 'wx' });
        const hash = sha256(data);
        if (write) write.hashes[name] = hash;
        recorded[prefix + name] = hash;
      }
    }
    writeFileSync(layoutNew, derived.layout, { flag: 'wx' });
    recorded[LAYOUT_KEY] = sha256(derived.layout);
    const entry = {
      format: 2, release: release.metadata, files: Object.fromEntries(files.map(([name, data]) => [name, sha256(data)])), repositories: list,
      derived: recorded,
    };
    writeFileSync(recordNew, `${JSON.stringify(entry, null, 2)}\n`, { flag: 'wx' });
    if (owned) renameSync(panel, panelOld);
    const oldMods = [];
    for (const { target, old, prefix, track } of derivedMods) {
      if (track || previousSheet) {
        if (present(old)) throw new Error(`${old} appeared during installation`);
        const hashes = recordedModHashes(previous, prefix);
        if (Object.keys(hashes).length > 0) {
          renameSync(target, old);
          const identity = lstatSync(old);
          if (!holdsExactly(old, hashes)) throw new Error(`${old} no longer holds exactly the recorded mod files`);
          oldMods.push({ path: old, identity, hashes });
        }
        if (present(target)) throw new Error(`${target} appeared during installation`);
      } else if (present(target)) renameSync(target, old);
    }
    renameSync(panelNew, panel);
    for (const { target, fresh } of derivedMods) {
      renameSync(fresh, target);
      const write = tracked.get(target)?.write;
      if (write) write.path = target;
    }
    renameSync(layoutNew, layout);
    renameSync(recordNew, record);
    rmSync(panelOld, { recursive: true, force: true });
    for (const { old, track } of derivedMods) if (!track && !previousSheet) rmSync(old, { recursive: true, force: true });
    for (const { path, identity, hashes } of oldMods) removeOwnedMod(path, identity, hashes);
  } catch (error) {
    log(`herdr: incomplete (${quote(/** @type {Error} */ (error).message)}); left in place ${staging.filter(present).map(quote).join(', ')}; remove them, then retry. No rollback was performed.`);
    return 4;
  }
  log(`herdr: installed the queue panel from release ${tag} at ${panel}; repositories ${list.map(quote).join(', ')}`);
  // The install stands without a window to show it: the switch is left to the owner, by the command it names.
  const switched = run('herdr-app', SWITCH, { env });
  if (switched.status !== 0) {
    const cause = switched.error?.message || switched.stderr?.trim() || switched.stdout?.trim() || `herdr-app exited ${switched.status}`;
    log(`herdr: the Herdr window was not switched to the fabraik layout (${quote(cause)}); with Herdr open, run herdr-app ${SWITCH.join(' ')}`);
  }
  return 0;
}
