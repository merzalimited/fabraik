import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const RULE_ID = 'no-restricted-syntax';
const eslint = new ESLint({ cwd: ROOT });

// Lints `text` at a virtual path through the repository config and returns this rule's messages
// only, so the other configured rules never decide an assertion.
async function restrictedMessages(text, filePath = 'scripts/lib/sample.mjs') {
  const [result] = await eslint.lintText(text, { filePath: path.join(ROOT, filePath) });
  return result.messages.filter((message) => message.ruleId === RULE_ID);
}

const ROW_1 = "import { realpathSync } from 'node:fs'; realpathSync('.');";

const rejected = [
  ['a named import', ROW_1],
  ['a default import member', "import fs from 'node:fs'; fs.realpathSync('.');"],
  ['a renamed import', "import { realpathSync as physical } from 'node:fs'; physical('.');"],
  ['a renamed destructuring', "import fs from 'node:fs'; const { realpathSync: physical } = fs; physical('.');"],
  ['a computed member', "import fs from 'node:fs'; fs['realpathSync']('.');"],
  ['the promises import', "import { realpath } from 'node:fs/promises'; await realpath('.');"],
  ['the promises member', "import fs from 'node:fs'; fs.promises.realpath('.');"],
  ['a quoted destructuring key', "import fs from 'node:fs'; const { 'realpathSync': physical } = fs; physical('.');"],
  ['a callback reference', "import { realpathSync } from 'node:fs'; ['.'].map(realpathSync);"],
];

// One path under each production surface the rule's `files` names besides scripts/.
const surfaces = ['.claude/hooks/sample.mjs', '.codex/hooks/sample.mjs', '.agents/herdr/sample.mjs', 'docs-site/sample.mjs'];

// The Docusaurus config is CommonJS, so an import would not parse there.
const COMMONJS_ROW = "const fs = require('node:fs'); fs.realpathSync('.');";

const accepted = [
  ['a native named import', "import { realpathSync } from 'node:fs'; realpathSync.native('.');"],
  ['a native default import member', "import fs from 'node:fs'; fs.realpathSync.native('.');"],
  [
    'an exempted call',
    [
      "import { realpathSync } from 'node:fs';",
      '// eslint-disable-next-line no-restricted-syntax -- plain realpath: uncompared, sample',
      "realpathSync('.');",
    ].join('\n'),
  ],
  ['a test file', ROW_1, 'scripts/lib/sample.test.mjs'],
  ['a native computed member', "import fs from 'node:fs'; fs['realpathSync'].native('.');"],
  ['an object key', 'const seams = { realpathSync: 1 };'],
];

test('realpath lint: production scripts reject plain path resolution and accept native or an exempted call', async (t) => {
  for (const [name, text] of rejected) {
    await t.test(`rejects ${name}`, async () => {
      const messages = await restrictedMessages(text);
      assert.equal(messages.length, 1, `expected one ${RULE_ID} message, got ${JSON.stringify(messages)}`);
      assert.match(messages[0].message, /plain realpath: <class>, <reason>/);
    });
  }
  for (const filePath of surfaces) {
    await t.test(`rejects a named import in ${filePath}`, async () => {
      assert.equal((await restrictedMessages(ROW_1, filePath)).length, 1);
    });
  }
  await t.test('rejects a plain call in docs-site/docusaurus.config.js', async () => {
    assert.equal((await restrictedMessages(COMMONJS_ROW, 'docs-site/docusaurus.config.js')).length, 1);
  });
  for (const [name, text, filePath] of accepted) {
    await t.test(`accepts ${name}`, async () => {
      assert.deepEqual(await restrictedMessages(text, filePath), []);
    });
  }
});
