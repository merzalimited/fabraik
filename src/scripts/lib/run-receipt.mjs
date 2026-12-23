// run-receipt.mjs — what a run-log receipt line is: the parser, the outcome-summary check it shares with the run-log
// reporters, which commands run-log reads outcomes from, and the Vitest reporter run-log names by this file's path, kept
// apart so the merge checks read a receipt without loading the run logger.

import { writeFileSync } from 'node:fs';
import { basename, win32 } from 'node:path';

export const OUTCOME_COUNTS = ['pass', 'skip', 'todo', 'cancelled', 'fail', 'nested'];
export const ROW_OUTCOMES = ['skip', 'todo', 'cancelled', 'fail', 'unloaded'];
export const MAX_REPORT_BYTES = 1048576;

// Whether `argv` starts Node: named `node`, `node.exe` on Windows, or this Node's own path.
export function nodeRunner(argv, platform = process.platform) {
  const nodeName = platform === 'win32' ? /^node(\.exe)?$/i.test(win32.basename(argv[0])) : basename(argv[0]) === 'node';
  return nodeName || argv[0] === process.execPath;
}

// `{ file }` for the one Vitest form run-log reads outcomes from: `npx vitest run` (`npx` in any case) or `vitest run`,
// the test file as the next word, and a nonblank `--reporter=<v>` or `--reporter <v>` (the value not another option)
// before the first `--`, since a reporter given on the command line replaces the configured ones; else null. It reads
// those fixed positions only.
function vitestRun(argv) {
  const at = /^npx$/i.test(argv[0]) ? 1 : 0;
  const file = argv[at + 2];
  if (argv[at] !== 'vitest' || argv[at + 1] !== 'run' || !file?.trim() || file.startsWith('-')) return null;
  const end = argv.indexOf('--', at + 3);
  const words = argv.slice(at + 3, end === -1 ? argv.length : end);
  const reporter = words.some((word, index) => word.startsWith('--reporter=') ? word.slice('--reporter='.length).trim() !== '' :
    word === '--reporter' && words[index + 1]?.trim() && !words[index + 1].startsWith('-'));
  return reporter ? { file } : null;
}

const PLAYWRIGHT_REPORTERS = ['list', 'line', 'dot', 'junit', 'null', 'github', 'blob'];

// `{ file, reporterAt, project }` for the one Playwright form run-log reads outcomes from, the whole word list being
// exactly `npx playwright test` (`npx` in any case) or `playwright test`, the test file, `--reporter=` naming only
// built-in reporters that read no configured options, comma-separated as Playwright splits them, `--grep` and a
// pattern not starting with `-`, and optionally `--project=<name>` last, its name one literal without `*`; else null.
// `reporterAt` is the reporter word's index in `argv`; `project` is null when no project is named. The project switch is
// last because its parser takes every following word as another project.
function playwrightRun(argv) {
  const at = /^npx$/i.test(argv[0]) ? 1 : 0;
  const [program, subcommand, file, reporter, grep, pattern, project, ...rest] = argv.slice(at);
  if (program !== 'playwright' || subcommand !== 'test' || !file || file.startsWith('-') || !reporter?.startsWith('--reporter=') ||
      !reporter.slice('--reporter='.length).split(',').every((name) => PLAYWRIGHT_REPORTERS.includes(name)) ||
      grep !== '--grep' || !pattern || pattern.startsWith('-') || rest.length) return null;
  if (project !== undefined && !/^--project=[^*]+$/.test(project)) return null;
  return { file, reporterAt: at + 3, project: project === undefined ? null : project.slice('--project='.length) };
}

const PGTAP_COMMAND = 'supabase test db';

// `{ file }` for the one pgTAP form run-log reads outcomes from, the whole word list being exactly the
// `supabase test db` command, after `npx` (in any case) or alone, the test file not starting with `-`, and `--debug`,
// without which the command prints no passing assertion; else null.
function pgTapRun(argv) {
  const at = /^npx$/i.test(argv[0]) ? 1 : 0;
  const words = PGTAP_COMMAND.split(' ');
  const [file, debug, ...rest] = argv.slice(at + words.length);
  if (!words.every((word, index) => argv[at + index] === word) || !file || file.startsWith('-') || debug !== '--debug' || rest.length) return null;
  return { file };
}

// A cargo package or target name: a leading letter, digit or `_` refuses option words, and no other character allows a
// glob.
const CARGO_NAME = /^\w[\w-]*$/;

// `{ file, test }` for the one cargo form run-log reads outcomes from, the whole word list being exactly `cargo`,
// optionally `+<toolchain>`, `test`, optionally `--locked`, optionally `--manifest-path <path>`, `--package <name>`, one
// of `--lib`, `--bin <name>` or `--test <name>`, `--`, `--exact`, the test's path and optionally `--ignored`, no word
// holding a control character; else null. One package and one target make a whole run one libtest block of one test
// binary, and naming the package keeps a workspace's default members from choosing it. `file` is the manifest as
// written, or `Cargo.toml`.
function cargoRun(argv) {
  if (argv.some((word) => /\p{Cc}/u.test(word))) return null;
  let at = 0;
  if (argv[at++] !== 'cargo') return null;
  if (/^\+./.test(argv[at])) at++;
  if (argv[at++] !== 'test') return null;
  if (argv[at] === '--locked') at++;
  let file = 'Cargo.toml';
  if (argv[at] === '--manifest-path') {
    file = argv[at + 1];
    if (!file || file.startsWith('-')) return null;
    at += 2;
  }
  if (argv[at] !== '--package' || !CARGO_NAME.test(argv[at + 1] ?? '')) return null;
  at += 2;
  if (argv[at] === '--lib') at++;
  else if ((argv[at] === '--bin' || argv[at] === '--test') && CARGO_NAME.test(argv[at + 1] ?? '')) at += 2;
  else return null;
  const [separator, exact, test, ignored, ...rest] = argv.slice(at);
  if (separator !== '--' || exact !== '--exact' || !test || test.startsWith('-') || /\s/.test(test) ||
      (ignored !== undefined && ignored !== '--ignored') || rest.length) return null;
  return { file, test };
}

// The one-test command run-log reads outcomes from under --exact-test: a vitestRun, playwrightRun, pgTapRun or cargoRun
// command, with its runner named; else null.
/** @returns {{ runner: 'Vitest', file: string } | { runner: 'Playwright', file: string, reporterAt: number, project: string | null } | { runner: 'pgTAP', file: string } | { runner: 'cargo test', file: string, test: string } | null} */
export function singleTestRun(argv) {
  const vitest = vitestRun(argv);
  if (vitest) return { runner: 'Vitest', file: vitest.file };
  const playwright = playwrightRun(argv);
  if (playwright) return { runner: 'Playwright', ...playwright };
  const pgTap = pgTapRun(argv);
  if (pgTap) return { runner: 'pgTAP', file: pgTap.file };
  const cargo = cargoRun(argv);
  return cargo && { runner: 'cargo test', ...cargo };
}

// The runner a command's unread outcomes are named after: the program, or the one `npx` runs, after any `--yes` or `-y`,
// so any Vitest command reads `vitest`. Another npx option can take a value, so `npx` itself is then the runner.
export function unreadRunner(argv) {
  if (!/^npx$/i.test(argv[0])) return basename(argv[0]);
  const program = argv.slice(1).find((word) => word !== '--yes' && word !== '-y');
  return program && !program.startsWith('-') ? basename(program) : 'npx';
}

// The programs whose outcomes run-log reads under --exact-test.
const READ_RUNNERS = ['vitest', 'playwright', PGTAP_COMMAND.split(' ')[0], 'cargo'];

// Why the red run of a command that is not Node, outside a single-test form, has unread outcomes.
export function unreadCause(argv) {
  const runner = unreadRunner(argv);
  return READ_RUNNERS.includes(runner) ? `run-log reads ${runner} only under --exact-test, in a supported form` :
    `${runner} is an unsupported runner, whose outcomes run-log does not read`;
}

const VITEST_OUTCOMES = { passed: 'pass', failed: 'fail', skipped: 'skip', pending: 'cancelled' };

// A not-passed row's code and first message line, as the node --test reporter writes them.
function reasonOf(error) {
  const text = typeof error?.message === 'string' ? error.message.split(/\r?\n/)[0] : '';
  return [typeof error?.code === 'string' ? error.code : '', text.length > 160 ? `${text.slice(0, 160)}...` : text];
}

// The node --test report shape for the tests Vitest started (mode `run` or `only`, read at collection, so a test that
// skipped itself counts and one a filter skipped does not). Each `executed` row is `[file, name, fullName, outcome, id,
// insideIds, nesting]`, fullName joining its suites' names and its own with single spaces, insideIds always empty, and
// nesting its count of suite ancestors, which a passing row has no other place to carry. A module whose own errors()
// are not empty is an `unloaded` row. Throws on anything it cannot read.
function vitestReport(testModules) {
  const summary = { pass: 0, skip: 0, todo: 0, cancelled: 0, fail: 0, nested: 0, notPassed: /** @type {unknown[][]} */ ([]), executed: /** @type {unknown[][]} */ ([]) };
  let id = 0;
  for (const module of testModules) {
    const file = module.moduleId;
    if (typeof file !== 'string') throw new Error('unreadable module');
    const [moduleError] = module.errors();
    if (moduleError) {
      summary.fail += 1;
      summary.notPassed.push([file, file, 0, 'unloaded', ...reasonOf(moduleError)]);
    }
    for (const test of module.children.allTests()) {
      if (test.options.mode !== 'run' && test.options.mode !== 'only') continue;
      const names = [test.name];
      for (let parent = test.parent; parent.type === 'suite'; parent = parent.parent) names.unshift(parent.name);
      if (!names.every((name) => typeof name === 'string')) throw new Error('unreadable name');
      const result = test.result();
      const outcome = VITEST_OUTCOMES[result.state];
      if (!outcome) throw new Error('unreadable state');
      const nesting = names.length - 1;
      id += 1;
      if (nesting > 0) summary.nested += 1;
      summary[outcome] += 1;
      if (outcome !== 'pass') summary.notPassed.push([file, test.name, nesting, outcome, ...reasonOf(result.errors?.[0])]);
      summary.executed.push([file, test.name, names.join(' '), outcome, id, [], nesting]);
    }
  }
  return summary;
}

// The Vitest reporter run-log names, by this file's absolute path, to a Vitest run under --exact-test. It writes one JSON
// line, new and exclusive, to the path RUN_LOG_VITEST_REPORT names: the report vitestReport builds, or `{"broken":true}`
// when onInit never ran, the run replays reports (`mergeReports`) or watches (`watch`), as neither is one run of the
// test, or anything cannot be read or would pass MAX_REPORT_BYTES. It never throws or prints, so the run keeps its own
// output and exit result.
export default class VitestOutcomes {
  /** @type {boolean | undefined} whether onInit saw a single run */
  #singleRun;

  onInit(vitest) {
    try {
      this.#singleRun = !vitest.config.mergeReports && !vitest.config.watch;
    } catch {
      this.#singleRun = false;
    }
  }

  onTestRunEnd(testModules) {
    let line = '{"broken":true}';
    try {
      if (this.#singleRun) {
        const report = JSON.stringify(vitestReport(testModules));
        if (Buffer.byteLength(report) < MAX_REPORT_BYTES) line = report;
      }
    } catch {
      // An unreadable run reports broken.
    }
    try {
      writeFileSync(process.env.RUN_LOG_VITEST_REPORT ?? '', `${line}\n`, { flag: 'wx' });
    } catch {
      // An unwritable report reads as unread; the run keeps its own result.
    }
  }
}

// Why an outcome summary is not one the reporter could have written, or null when it is: shared by the report, whose
// rows add the code and message (`columns` 6), and the receipt field (`columns` 4).
export function outcomeSummaryProblem(summary, columns) {
  if (summary === null || typeof summary !== 'object' || Array.isArray(summary)) return 'the outcomes are not an object';
  const keys = Object.keys(summary);
  if (keys.length !== OUTCOME_COUNTS.length + 1 || ![...OUTCOME_COUNTS, 'notPassed'].every((key) => keys.includes(key))) return 'the outcomes do not have exactly the expected keys';
  if (!OUTCOME_COUNTS.every((key) => Number.isSafeInteger(summary[key]) && summary[key] >= 0)) return 'an outcome count is not a non-negative integer';
  const rows = summary.notPassed;
  if (!Array.isArray(rows) || !rows.every((row) => Array.isArray(row) && row.length === columns && typeof row[0] === 'string' &&
      typeof row[1] === 'string' && Number.isSafeInteger(row[2]) && row[2] >= 0 && ROW_OUTCOMES.includes(row[3]) &&
      row.slice(4).every((value) => typeof value === 'string'))) return 'an outcome row has the wrong shape';
  if (rows.some(([, , nesting, outcome]) => outcome === 'unloaded' && nesting > 0)) return 'an unloaded row is nested';
  const rowsOf = (outcome) => rows.filter((row) => row[3] === outcome).length;
  if (['skip', 'todo', 'cancelled'].some((outcome) => summary[outcome] !== rowsOf(outcome)) ||
      summary.fail !== rowsOf('fail') + rowsOf('unloaded')) return 'an outcome count disagrees with its rows';
  const nestedRows = rows.filter((row) => row[2] > 0).length;
  if (summary.nested < nestedRows || summary.nested > nestedRows + summary.pass) return 'the nested count disagrees with the rows and passes';
  return null;
}

// Whether `summary` is `total` passes under exactly `exit 0`, or one of them failed, as `row`, under exactly `failExit`.
function passOrOneFail(summary, outcome, total, failExit, row) {
  const passed = { pass: total, skip: 0, todo: 0, cancelled: 0, fail: 0, nested: 0, notPassed: [] };
  const recorded = JSON.stringify(summary);
  return (outcome === 'exit 0' && recorded === JSON.stringify(passed)) ||
    (outcome === failExit && recorded === JSON.stringify({ ...passed, pass: total - 1, fail: 1, notPassed: [row] }));
}

// Whether outcomes ending with `exact` are exactly the pass of that one test, or its fail when `outcome` is not `exit 0`.
// A Playwright `exact` must also be the command's file, a fullName joining its suites and name, and the project the
// command names, compared as Playwright matches project names, under an outcome that is an exit code. A pgTAP `exact`,
// `[file, name, fullName, nesting, number, plan]`, must be the command's file, a name run-log can write (nonblank, with
// no `#`, control character or line separator) equal to its fullName, nesting 0 and an assertion number within the
// plan, over the plan's passes under exactly `exit 0` or that one assertion's fail and the other passes under exactly
// `exit 1`. A cargo test `exact` must be the command's manifest, its test path as name and fullName and nesting 0, over
// one pass under exactly `exit 0` or that test's fail under exactly `exit 101`.
function exactOutcomes({ exact, ...summary }, outcome, single) {
  if (single.runner === 'pgTAP') {
    if (!Array.isArray(exact) || exact.length !== 6) return false;
    const [file, name, fullName, nesting, number, plan] = exact;
    // eslint-disable-next-line no-control-regex -- run-log refuses a title holding any control character.
    if (file !== single.file || typeof name !== 'string' || !name.trim() || /[#\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(name) ||
        name !== fullName || nesting !== 0 || !Number.isSafeInteger(plan) ||
        !Number.isSafeInteger(number) || number < 1 || number > plan) return false;
    return passOrOneFail(summary, outcome, plan, 'exit 1', [file, name, 0, 'fail']);
  }
  if (single.runner === 'cargo test') {
    return JSON.stringify(exact) === JSON.stringify([single.file, single.test, single.test, 0]) &&
      passOrOneFail(summary, outcome, 1, 'exit 101', [single.file, single.test, 0, 'fail']);
  }
  const playwright = single.runner === 'Playwright';
  if (!Array.isArray(exact) || exact.length !== (playwright ? 7 : 4) || !exact.slice(0, 3).every((value) => typeof value === 'string') ||
      !Number.isSafeInteger(exact[3]) || exact[3] < 0) return false;
  const [file, name, fullName, nesting, projectId, suites, projectName] = exact;
  if (playwright && (!/^exit (?:0|-?[1-9]\d*)$/.test(outcome) || typeof projectId !== 'string' || typeof projectName !== 'string' ||
      !Array.isArray(suites) || suites.length !== nesting || !suites.every((title) => typeof title === 'string') ||
      file !== single.file || fullName !== [...suites, name].join(' ') ||
      (single.project !== null && projectName.toLocaleLowerCase() !== single.project.toLocaleLowerCase()))) return false;
  const counts = { pass: 0, skip: 0, todo: 0, cancelled: 0, fail: 0, nested: nesting > 0 ? 1 : 0 };
  const recorded = JSON.stringify(summary);
  return recorded === JSON.stringify({ ...counts, pass: 1, notPassed: [] }) ||
    (outcome !== 'exit 0' && recorded === JSON.stringify({ ...counts, fail: 1, notPassed: [[file, name, nesting, 'fail']] }));
}

const UNKNOWN_SCOPE_TRAILER_RE = / \| scope=unknown \| (?=head=\S+ tree=\S+ diff=\S+$)/;

// A receipt line's decoded fields, or null when it is not a whole valid receipt of this writer. The command is decoded
// from the writer's final fixed fields, so permitted label delimiters cannot supply it; the label is what lies before them.
// `tests` is null for a receipt without the field, `"unread"`, or the decoded outcomes. A timed-out receipt must carry
// `tests=unread`: the logger reads no outcomes from a command it ended, so any other form was not written by it.
// Only a singleTestRun command's outcomes may end with `exact`, `[file, name, fullName, nesting]` for Vitest,
// `[file, name, fullName, nesting, projectId, suites, projectName]` for Playwright,
// `[file, name, fullName, nesting, number, plan]` for pgTAP and `[file, path, path, 0]` for cargo test; a Vitest or
// Playwright `exact` must then be the pass or, unless the exit was 0, the fail of that one test, and a pgTAP or cargo
// test `exact` one of the two shapes exactOutcomes names.
export function parseReceipt(line) {
  const receipt = /^- \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z \| (.*) \| `([^`]*)` \| (exit -?\d+|spawn failed \([^)]*\)|killed by [A-Z0-9]+|timed out after [1-9]\d{0,5}s) \| completed=(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z) \| elapsedMs=([0-9]+(?:\.[0-9]+)?(?:e[+-]?\d+)?) \| rerunReason=`([^`]*)` \| (?:temp=[A-Za-z0-9_-]+ \| )?(?:tests=(unread|`[A-Za-z0-9\-_.!~*'()":,[\]%]*`) \| )?scope=root \| head=(\S+) tree=(\S+) diff=(\S+)$/.exec(line);
  if (!receipt) return null;
  try {
    const command = JSON.parse(receipt[2]);
    const reason = JSON.parse(receipt[6]);
    if (!Array.isArray(command) || command.length === 0 || !command.every((arg) => typeof arg === 'string') ||
        !(reason === null || typeof reason === 'string') || !Number.isFinite(Number(receipt[5]))) return null;
    if (receipt[3].startsWith('timed out') && receipt[7] !== 'unread') return null;
    let tests = receipt[7] ?? null;
    if (tests?.startsWith('`')) {
      if (Buffer.byteLength(tests) > 8192) return null;
      tests = JSON.parse(decodeURIComponent(tests.slice(1, -1)));
      if (tests !== null && typeof tests === 'object' && Object.keys(tests).at(-1) === 'exact') {
        const single = singleTestRun(command);
        if (!single || !exactOutcomes(tests, receipt[3], single)) return null;
      } else if (outcomeSummaryProblem(tests, 4)) return null;
    }
    return { label: receipt[1], command, outcome: receipt[3], completed: receipt[4], tests, head: receipt[8], tree: receipt[9], diff: receipt[10] };
  } catch {
    return null;
  }
}

// `parseReceipt` plus the scope the writer recorded: `root`, or `unknown` when run-log.mjs ran from a subdirectory. The
// unknown form is anchored to the fixed trailer so a label containing `| scope=unknown |` is never altered instead.
export function parseReceiptAnyScope(line) {
  const root = parseReceipt(line);
  if (root) return { ...root, scope: 'root' };
  if (!UNKNOWN_SCOPE_TRAILER_RE.test(line)) return null;
  const asRoot = parseReceipt(line.replace(UNKNOWN_SCOPE_TRAILER_RE, ' | scope=root | '));
  return asRoot && { ...asRoot, scope: 'unknown' };
}
