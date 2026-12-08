import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const RULE_ID = 'fabraik/jsdoc-any-reason';
const eslint = new ESLint({ cwd: ROOT });

// Lints `lines` as one file at a virtual path through the repository config and returns the
// messages of this rule only, so the other configured rules never decide an assertion.
async function anyMessages(lines, filePath = 'scripts/lib/sample.mjs') {
  const [result] = await eslint.lintText(lines.join('\n'), { filePath: path.join(ROOT, filePath) });
  return result.messages.filter((message) => message.ruleId === RULE_ID);
}

const failCases = [
  ['a @param type', ['/**', ' * @param {any} x', ' */', 'export function f(x) { return x; }'], 2],
  ['a type argument', ['/**', ' * @returns {Promise<any>}', ' */', 'export function f() { return Promise.resolve(1); }'], 2],
  ['an inline cast', ['export const g = (v) => /** @type {any} */ (v);'], 1],
  ['an extends type argument', ['class Base {}', '/** @extends {Base<any>} */', 'export class Derived extends Base {}'], 2],
  ['an implements type argument', ['/** @implements {Box<any>} */', 'export class Impl {}'], 1],
  ['a template default', ['/** @template [T=any] */', 'export class Holder {}'], 1],
  [
    'an extends type argument after a quoted reason',
    ['class Base {}', "/** @extends {Base<'any because quoted'>} @type {any} */", 'export class Derived extends Base {}'],
    2,
    50,
  ],
  [
    'a continuation line of a multi-line type',
    ['/**', ' * @param {{', ' *   a: string,', ' *   b: any', ' * }} x', ' */', 'export function f(x) { return x; }'],
    4,
  ],
  ['a reason marker with nothing after it', ['/**', ' * @param {any} x any because', ' */', 'export function f(x) { return x; }'], 2],
  ['an unterminated type', ['/**', ' * @param {any', ' */', 'export function f(x) { return x; }'], 2],
  [
    'a type that opens on the line after its tag',
    ['/**', ' * @param', ' * {any} value', ' */', 'export function f(value) { return value; }'],
    3,
  ],
  ['a type after a quoted closing brace', ['/**', ' * @param {"}" | any} x', ' */', 'export function f(x) { return x; }'], 2],
  ['a reason marker followed only by the comment end', ['/** @param {any} x any because */', 'export function f(x) { return x; }'], 1],
  [
    'a type whose reason is inside a quoted string',
    ['/**', ' * @param {"any because sent" | any} x', ' */', 'export function f(x) { return x; }'],
    2,
  ],
  [
    'a conditional type branch',
    ['/**', ' * @template T', ' * @typedef {T extends string ? any : T} Result', ' */', 'export {};'],
    3,
  ],
  [
    'a file whose first line only resembles the opt-out',
    ['// @ts-nocheck-disabled', '/**', ' * @param {any} x', ' */', 'export function f(x) { return x; }'],
    3,
  ],
  [
    'a file that turns checking back on',
    ['// @ts-nocheck', '// @ts-check', '/**', ' * @param {any} x', ' */', 'export function f(x) { return x; }'],
    4,
  ],
  [
    'a file that turns checking back on with punctuation after the directive',
    ['// @ts-nocheck', '// @ts-check: re-enabled', '/**', ' * @param {any} x', ' */', 'export function f(x) { return x; }'],
    4,
  ],
  ['an inline cast whose reason is code', ['export const sample = /** @type {any} any because */(1);'], 1],
  [
    'a type on a continuation line without a star',
    ['/**', ' * @param', '   {any} x', ' */', 'export function f(x) { return x; }'],
    3,
  ],
  [
    'a type after a blank docblock line',
    ['/**', ' * @param', ' *', ' * {any} x', ' */', 'export function f(x) { return x; }'],
    4,
  ],
  [
    'a type excused only by a quoted reason in a neighbouring type',
    ['/** @param {"any because quoted"} first @param {any} second */', 'export function f(first, second) { return [first, second]; }'],
    1,
  ],
  [
    'a conditional branch wrapped before the any',
    ['/**', ' * @template T', ' * @typedef {T extends string ?', ' *   any : T} Result', ' */', 'export {};'],
    4,
  ],
  [
    'a file that turns checking back on with a triple-slash directive',
    ['// @ts-nocheck', '/// @ts-check', '/**', ' * @param {any} x', ' */', 'export function f(x) { return x; }'],
    4,
  ],
  [
    'a file that turns checking back on in capitals',
    ['// @ts-nocheck', '// @TS-CHECK', '/**', ' * @param {any} x', ' */', 'export function f(x) { return x; }'],
    4,
  ],
  [
    'a type excused only by a quoted reason in a separate comment',
    ["export const pair = [/** @type {\"any because unavailable\"} */ ('any because unavailable'), /** @type {any} */ ({})];"],
    1,
  ],
  [
    'a conditional branch that unions any',
    ['/**', ' * @template T', ' * @typedef {T extends string ? T | any : T} Result', ' */', 'export {};'],
    3,
  ],
  [
    'a nested conditional false branch',
    ['/**', ' * @template T', ' * @typedef {T extends string ? T extends "x" ? 1 : any : 0} Result', ' */', 'export {};'],
    3,
  ],
  [
    'a type tag after a prose brace',
    ['/**', ' * @remarks { marks the beginning of an object literal.', ' * @param {any} x', ' */', 'export function f(x) { return x; }'],
    3,
  ],
  [
    'a second tag joined to the previous parameter name',
    ['/** @param {string} first@param {any} second */', 'export function f(first, second) { return [first, second]; }'],
    1,
  ],
  [
    'a second tag after a quoted backtick type',
    ["/** @param {'`'} first @param {any} second */", 'export function f(first, second) { return [first, second]; }'],
    1,
  ],
  [
    'a second tag joined to its parameter name after a tab',
    ['/** @param {string}\tfirst@param {any} second */', 'export function f(first, second) { return [first, second]; }'],
    1,
  ],
];

for (const [name, lines, line, column] of failCases) {
  test(`jsdoc-any-reason reports an explicit any in ${name}`, async () => {
    const messages = await anyMessages(lines);
    assert.deepEqual(
      messages.map((message) => message.line),
      [line],
    );
    if (column !== undefined) {
      assert.deepEqual(
        messages.map((message) => message.column),
        [column],
      );
    }
  });
}

const passCases = [
  ['unknown', ['/**', ' * @param {unknown} x', ' */', 'export function f(x) { return x; }']],
  ['a name that contains any', ['/**', ' * @param {Company} x', ' */', 'export function f(x) { return x; }']],
  ['a name that starts with any', ['/**', ' * @param {anyOf} x', ' */', 'export function f(x) { return x; }']],
  ['prose outside braces', ['/**', ' * Returns any value the caller passes.', ' */', 'export function f(x) { return x; }']],
  ['a link tag', ['/**', ' * See {@link any} for details.', ' * @param {string} x', ' */', 'export function f(x) { return x; }']],
  [
    'a same-line reason on a tag',
    ["/**", " * @param {any} cx any because Herdr's kit ships no declarations", ' */', 'export function f(cx) { return cx; }'],
  ],
  [
    'a same-line reason on an inline cast',
    ['export const g = (x) => /** @type {any} */ (x); // any because the value is opaque'],
  ],
  ['a quoted string any', ['/**', " * @param {'any' | 'owned'} x", ' */', 'export function f(x) { return x; }']],
  ['a property named any', ['/**', ' * @param {{ any: string }} x', ' */', 'export function f(x) { return x; }']],
  ['an optional property named any', ['/**', ' * @param {{ any?: string }} x', ' */', 'export function f(x) { return x; }']],
  ['a quoted tag spelling inside a type', ['/** @type {"@type {any}"} */', 'export const s = "@type {any}";']],
  ['a readonly property named any', ['/**', ' * @param {{ readonly any: string }} x', ' */', 'export function f(x) { return x; }']],
  [
    'a callback parameter named any',
    ['/**', ' * @param {(any: string) => string} fn', ' */', 'export function f(fn) { return fn; }'],
  ],
  [
    'a wrapped example block',
    ['/**', ' * @example', ' *', ' * {', ' *   const any = [true].some(Boolean);', ' *   console.log(any);', ' * }', ' */', 'export {};'],
  ],
  [
    'an object member named any after a line break',
    ['/**', ' * @typedef {{', ' *   enabled: boolean', ' *   any: string', ' * }} Options', ' */', 'export {};'],
  ],
  ['a tuple member named any after a line break', ['/**', ' * @typedef {[', ' *   any: string', ' * ]} Pair', ' */', 'export {};']],
  [
    'a quoted tag spelling inside a wrapped example',
    ['/**', ' * @example', ' *', ' * {', " *   console.log('@type {any}');", ' * }', ' */', 'export {};'],
  ],
  [
    'a member named any after a generic member',
    ['/**', ' * @typedef {{', ' *   items: Array<string>', ' *   any: string', ' * }} Options', ' */', 'export {};'],
  ],
  [
    'a tag spelling in a code span inside a wrapped example',
    ['/**', ' * @example', ' *', ' * {', ' *   console.log(`use @type {any} to reproduce`);', ' * }', ' */', 'export {};'],
  ],
  ['a rest tuple label named any', ['/** @type {[...any: string[]]} */', "export const arr = ['a'];"]],
  ['a rest parameter named any', ['/** @type {(...any: string[]) => number} */', 'export const f = (...args) => args.length;']],
  [
    'a prose word joined to a tag spelling',
    ['/**', ' * Mail admin@type {any} for help.', ' * @param {string} x', ' */', 'export function f(x) { return x; }'],
  ],
  [
    'a prose word joined to a tag spelling after a type',
    ['/** @returns {string} admin@type {any} for help. */', 'export function f() { return 1; }'],
  ],
];

for (const [name, lines] of passCases) {
  test(`jsdoc-any-reason passes ${name}`, async () => {
    assert.deepEqual(await anyMessages(lines), []);
  });
}

/** @type {[name: string, lines: string[], line: number, filePath?: string][]} */
const noCheckCases = [
  ['a file opted out of type checking', ['// @ts-nocheck', '/**', ' * @param {any} x', ' */', 'export function f(x) { return x; }'], 1],
  [
    'a file opted out after a leading comment',
    ['// Copyright notice', '// @ts-nocheck', '/**', ' * @param {any} x', ' */', 'export function f(x) { return x; }'],
    2,
  ],
  ['a file opted out with a triple-slash directive', ['/// @ts-nocheck', '/**', ' * @param {any} x', ' */', 'export function f(x) { return x; }'], 1],
  ['a file opted out in capitals', ['// @TS-NOCHECK', '/**', ' * @param {any} x', ' */', 'export function f(x) { return x; }'], 1],
  [
    'a file opted out with punctuation after the directive',
    ['// @ts-nocheck: legacy', '/**', ' * @param {any} x', ' */', 'export function f(x) { return x; }'],
    1,
  ],
  ['the root ESLint config', ['// @ts-nocheck', 'export default [];'], 1, 'eslint.config.mjs'],
];

for (const [name, lines, line, filePath] of noCheckCases) {
  test(`jsdoc-any-reason reports a @ts-nocheck directive in ${name}`, async () => {
    const messages = await anyMessages(lines, filePath);
    assert.deepEqual(
      messages.filter((message) => message.messageId === 'noCheck').map((message) => message.line),
      [line],
    );
  });
}

const sourceTrees = [
  ['scripts/lib', 'scripts/lib/sample.mjs'],
  ['the Herdr queue panel', '.agents/herdr/fabraik-queue/sample.js'],
  ['docs-site/src', 'docs-site/src/sample.js'],
];

for (const [name, filePath] of sourceTrees) {
  test(`jsdoc-any-reason is wired for files under ${name}`, async () => {
    const messages = await anyMessages(['/**', ' * @param {any} x', ' */', 'export function f(x) { return x; }'], filePath);
    assert.deepEqual(
      messages.map((message) => message.line),
      [2],
    );
  });
}

test('jsdoc-any-reason fails the lint when TypeScript cannot start', () => {
  const hook =
    'import { registerHooks } from "node:module"; registerHooks({ resolve(specifier, context, next) { if (specifier.startsWith("@typescript/typescript-")) throw new Error("blocked " + specifier); return next(specifier, context); } });';
  const result = spawnSync(
    process.execPath,
    [
      '--import',
      `data:text/javascript,${encodeURIComponent(hook)}`,
      path.join(ROOT, 'node_modules/eslint/bin/eslint.js'),
      '--stdin',
      '--stdin-filename',
      'scripts/lib/sample.mjs',
    ],
    { cwd: ROOT, input: '/** @param {string} x */\nexport function f(x) { return x; }\n', encoding: 'utf8' },
  );
  assert.equal(result.status, 2);
  assert.match(result.stderr, /Unable to resolve @typescript\/typescript-/);
});
