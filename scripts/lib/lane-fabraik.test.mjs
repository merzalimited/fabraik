// lane-fabraik.test.mjs — Fabraik's own lane tests, kept out of the shared manifest: the pages the retired hand lists
// named are instructions under the lane engine's instruction graph, in Fabraik's tree and in a fresh install.
//
// The two lists below are the oracle, copied verbatim from the helpers the lane engine replaced:
// `scripts/lib/docs-route.mjs` (INSTRUCTION_DOCUMENTS) and the base's `scripts/lib/init-docs-route.mjs`
// (INSTRUCTION_DOCUMENTS). They are literals here, never imported, so the engine is measured against what the hand
// lists refused, not against itself. The Fabraik case reads the committed tree at HEAD through one `git cat-file
// --batch`, about half a second.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { regionText } from './factory-sync.mjs';
import { starterIndex } from './init-documents.mjs';
import { instructionSet } from './lane/instructions.mjs';
import { parsePolicy } from './lane/policy.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

// docs-route.mjs, INSTRUCTION_DOCUMENTS, the Fabraik hand list.
const FABRAIK_LIST = [
  'docs/CODING-STANDARDS.md',
  'docs/TESTING-STRATEGY.md',
  'docs/DESIGN-SYSTEM.md',
  'docs/DESIGN-SYSTEM-SITE.md',
  'docs/DESIGN-SYSTEM-HERDR.md',
  'docs/DESIGN-SYSTEM-VIEWS.md',
  'docs/ISSUE-TRACKER.md',
  'docs/DOC-SWEEP.md',
  'docs/SWEEP-TRIAGE.md',
  'docs/LOCAL-CI.md',
  'docs/DOCS-CREDENTIAL.md',
];

// init-docs-route.mjs at 7b20b07c, INSTRUCTION_DOCUMENTS, the adopter hand list.
const INIT_LIST = [
  'docs/CODING-STANDARDS.md',
  'docs/TESTING-STRATEGY.md',
  'docs/DESIGN-SYSTEM.md',
  'docs/ISSUE-TRACKER.md',
  'docs/DOC-SWEEP.md',
  'docs/SWEEP-TRIAGE.md',
  'docs/LOCAL-CI.md',
  'docs/packs/cli-infra.md',
  'docs/packs/ui-web.md',
  'docs/packs/api-data.md',
  'docs/packs/typescript.md',
  'docs/packs/python.md',
];
const PACK_NAMES = ['cli-infra', 'ui-web', 'api-data', 'typescript', 'python'];

const fold = (path) => path.normalize('NFC').toLowerCase();

function policyOf(prose, instructionRoots) {
  return parsePolicy(
    `${JSON.stringify({ schema: 1, direct: [], settingsSave: 'render', assets: ['docs/'], reviewAssets: [], prose, releaseNotes: [], instructionRoots, citations: [] }, null, 2)}\n`,
  );
}

function git(args, input) {
  const result = spawnSync('git', args, { cwd: ROOT, input, maxBuffer: 512 * 1024 * 1024 });
  assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout;
}

// The text of each named path at HEAD, from one `git cat-file --batch`; a path that is no blob is absent.
function textsAtHead(paths) {
  const out = git(['cat-file', '--batch'], paths.map((path) => `HEAD:${path}\n`).join(''));
  const texts = new Map();
  let offset = 0;
  for (const path of paths) {
    const end = out.indexOf('\n', offset);
    const [, type, size] = out.subarray(offset, end).toString().split(' ');
    if (type !== 'blob') {
      offset = end + 1;
      continue;
    }
    texts.set(path, out.subarray(end + 1, end + 1 + Number(size)).toString());
    offset = end + 1 + Number(size) + 1;
  }
  return texts;
}

// new behaviour
test("ANTI-REGRESSION lane: every page the retired hand lists named is an instruction in Fabraik's tree and in a fresh install", () => {
  const names = git(['ls-tree', '-r', '-z', '--name-only', 'HEAD']).toString().split('\0').filter(Boolean);
  const readable = names.filter((path) => /\.(?:md|txt|ya?ml|toml)$/.test(path));
  const manifestPath = '.agents/factory-manifest.json';
  const texts = textsAtHead([...readable, manifestPath]);
  const manifestPaths = JSON.parse(texts.get(manifestPath) ?? '').entries.map(({ path }) => path);
  const fabraik = instructionSet({
    paths: names,
    readText: (path) => texts.get(path) ?? null,
    manifestPaths,
    policy: policyOf(['docs/', 'README.md', 'GLOSSARY.md'], []),
  });
  for (const path of FABRAIK_LIST) {
    assert.ok(fabraik.has(fold(path)), `Fabraik's tree reaches ${path}, which the retired hand list refused`);
  }

  const answers = { userInterface: true, docSweep: true, packs: PACK_NAMES };
  const files = new Map([
    ['AGENTS.md', regionText(readFileSync(new URL('../../src/AGENTS.md', import.meta.url), 'utf8'), 'AGENTS.md')],
    ['docs/README.md', starterIndex(answers)],
    ...['GLOSSARY.md', 'docs/packs/notes/extra.md', 'docs/packs/README.md', ...INIT_LIST].map((path) => /** @type {[string, string]} */ ([path, ''])),
  ]);
  const fresh = instructionSet({
    paths: [...files.keys()],
    readText: (path) => files.get(path) ?? null,
    manifestPaths: ['AGENTS.md'],
    policy: policyOf(['docs/', 'README.md', 'GLOSSARY.md'], ['docs/LOCAL-CI.md']),
  });
  for (const path of ['GLOSSARY.md', ...INIT_LIST, ...PACK_NAMES.map((name) => `docs/packs/${name}.md`)]) {
    assert.ok(fresh.has(fold(path)), `a fresh install reaches ${path}, which the retired hand list refused`);
  }
  for (const path of ['docs/packs/notes/extra.md', 'docs/packs/README.md']) {
    assert.equal(fresh.has(fold(path)), false, `a fresh install reaches ${path} through no instruction, as the hand list admitted it`);
  }
});
