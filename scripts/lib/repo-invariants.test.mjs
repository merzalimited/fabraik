// repo-invariants.test.mjs — real-repo pins on the two hygiene files, the line-ending policy in
// .gitattributes and the dependency-directory pattern in .gitignore, on shared sources and vendor payloads, and
// on the names no shared file may carry.
// Recurring cost: two throwaway repositories, seven listings of the index, one hash pass over source files,
// one vendor manifest comparison, one read pass over installed shared files, one parse of each shared script,
// one parse of each eligible production module for the panel boundary, one parse of the testing strategy, one parse of the home-job
// reference, one parse of the settings approvals record, one listing of the Codex seat folder, three protected-seat YAML
// parses, two lstat calls and one run of the companion guide's job check through `sh` per run; no network.
// Run: node --test scripts/lib/repo-invariants.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  readFileSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  symlinkSync,
  readdirSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { Linter } from 'eslint';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';
import { load } from 'js-yaml';
import { readManifest, regionText, verifyManifest } from './factory-sync.mjs';
import { isGreptilePath, runtimeOf, SETTINGS_KEYS, SETTINGS_PATH } from './runtimes.mjs';

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8' }).split('\n').filter(Boolean);
}

// ── Line-ending policy ───────────────────────────────────────────────────────
//
// A real-repo pin with no lib guard behind it: the invariant IS the index, so
// `git ls-files --eol` is the only honest oracle. .gitattributes declares
// `* text=auto eol=lf` so first-party text is LF in the index whatever a
// contributor's platform does.

test('line-ending policy: first-party text is LF in the index', () => {
  const rows = git(['ls-files', '--eol']).map((line) => {
    const tab = line.lastIndexOf('\t');
    const [indexEol, , ...attributes] = line.slice(0, tab).trim().split(/\s+/);
    return { indexEol, attributes: attributes.join(' '), path: line.slice(tab + 1) };
  });
  assert.ok(rows.length > 0, 'the index lists no files — the census would prove nothing');
  assert.equal(rows.length, git(['ls-files']).length, 'expected one row for every file the index lists');

  // The upstream notice must retain its exact bytes in both copies.
  const prismCopies = new Set([
    '.agents/licenses/fabraik/prism-react-renderer-2.4.1.LICENSE',
    'src/.agents/licenses/fabraik/prism-react-renderer-2.4.1.LICENSE',
  ]);
  for (const path of prismCopies) {
    const row = rows.find((row) => row.path === path);
    assert.ok(row, `${path}: missing from the index`);
    assert.equal(row.indexEol, 'i/crlf', path);
    assert.equal(row.attributes, 'attr/-text', path);
    assert.deepEqual(git(['rev-parse', '--verify', `:${path}`]), ['8915d38ddaf58047e03336f2e8455b126a15c4a3'], path);
  }

  // Everything else is LF text or binary. `i/none` is a file with zero line
  // terminators (e.g. empty) — it has no endings to normalise, so it is not an offender.
  const offenders = rows.filter(({ path, indexEol }) =>
    !prismCopies.has(path) && indexEol !== 'i/lf' && indexEol !== 'i/-text' && indexEol !== 'i/none');
  assert.deepEqual(
    offenders.map((r) => `${r.indexEol} ${r.path}`),
    [],
    'first-party text must be LF in the index; renormalise',
  );

  // The policy is actually declared, so a fresh clone inherits it.
  assert.match(readFileSync('.gitattributes', 'utf8'), /^\* text=auto eol=lf$/m, '.gitattributes must declare the LF default');
});

// ── The .gitignore covers the dependency directory in a fresh clone ─────────
//
// The live repository cannot answer this: a machine-local `.git/info/exclude`
// entry masks a hole in the pattern, so an assertion taken here would be
// vacuous. The observer is a throwaway repository seeded with the WORKING-TREE
// .gitignore bytes and nothing else, with the global excludes file forced off.
// The working tree, not HEAD, is the bytes about to be committed, and the only
// read that can be green before the commit that fixes a hole exists.
// Expected values come from gitignore semantics — a trailing `/` matches
// directories only, and a symlink is not a directory — not from re-reading the
// pattern under test.

function ignoreCensus(cwd) {
  const args = ['-c', 'core.excludesFile=/dev/null', 'status', '--porcelain=v1', '--untracked-files=all', '--ignored=matching'];
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).split('\n').filter(Boolean);
}

// Seeds a throwaway repository with the working-tree .gitignore and an untracked control file, and proves it
// inherited no node_modules exclude.
function freshClone(scratch) {
  const clone = join(scratch, 'clone');
  mkdirSync(clone);
  // `init` never reads core.excludesFile; ignoreCensus is what disables the machine's global excludes.
  execFileSync('git', ['init'], { cwd: clone, stdio: 'ignore' });
  writeFileSync(join(clone, '.gitignore'), readFileSync('.gitignore'));
  // Control: an ordinary untracked file MUST show as `??` in each census below,
  // or the census is blind and every ignore assertion passes vacuously.
  writeFileSync(join(clone, 'control-file.txt'), 'control\n');

  const excludeFile = join(clone, '.git', 'info', 'exclude');
  const excludes = existsSync(excludeFile) ? readFileSync(excludeFile, 'utf8') : '';
  assert.deepEqual(
    excludes.split('\n').filter((line) => line.includes('node_modules')),
    [],
    'the throwaway repo inherited a node_modules exclude — the census would prove nothing',
  );
  return clone;
}

test('working-tree gitignore ignores a node_modules symlink in a fresh clone', {
  skip: process.platform === 'win32'
    && 'a directory symlink needs Developer Mode, and Git for Windows reads reparse points as directories unless core.symlinks is on',
}, () => {
  const scratch = mkdtempSync(join(tmpdir(), 'fabraik-gitignore-'));
  try {
    const clone = freshClone(scratch);
    // The lane-worktree shape — node_modules is a SYMLINK to a shared
    // install, so a directory-only pattern misses it and git reports `?? node_modules`.
    mkdirSync(join(scratch, 'shared-install'));
    symlinkSync(join(scratch, 'shared-install'), join(clone, 'node_modules'));
    const symlinked = ignoreCensus(clone);
    assert.ok(symlinked.includes('?? control-file.txt'), `census saw no untracked control file:\n${symlinked.join('\n')}`);
    assert.ok(
      symlinked.includes('!! node_modules'),
      `a node_modules symlink is not ignored by the working-tree .gitignore:\n${symlinked.join('\n')}`,
    );
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test('working-tree gitignore ignores a node_modules directory install in a fresh clone', () => {
  const scratch = mkdtempSync(join(tmpdir(), 'fabraik-gitignore-'));
  try {
    const clone = freshClone(scratch);
    // The ordinary shape — a real installed directory.
    mkdirSync(join(clone, 'node_modules', 'left-pad'), { recursive: true });
    writeFileSync(join(clone, 'node_modules', 'left-pad', 'index.js'), 'module.exports = 0;\n');
    const installed = ignoreCensus(clone);
    assert.ok(installed.includes('?? control-file.txt'), `census saw no untracked control file:\n${installed.join('\n')}`);
    assert.ok(
      installed.includes('!! node_modules/'),
      `a node_modules directory install is not ignored by the working-tree .gitignore:\n${installed.join('\n')}`,
    );
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

// ── Shared files' sources ────────────────────────────────────────────────────
//
// A shared file lives twice: its source under src/ and its installed copy at the same path from the root. The
// contract test pins the installed copies to the manifest; these pin the sources to it, so a file edited in only
// one of its two places fails the suite. A .claude/skills/ entry has no source of its own: it is a copy of its
// .agents/skills/ twin.

const { entries, seatDefaults } = readManifest(process.cwd());
const sources = entries.filter((entry) => !entry.path.startsWith('.claude/skills/'));

test('ANTI-REGRESSION: the adopter manifest excludes Fabraik guides and references', () => {
  const fabraikOnly = [
    'docs/AI-WORKFLOW.md',
    'docs/AI-WORKFLOW-board.md',
    'docs/AI-WORKFLOW-enforcement.md',
    'docs/AI-WORKFLOW-evidence.md',
    'docs/AI-WORKFLOW-job.md',
    'docs/AI-WORKFLOW-runtimes.md',
    'docs/AI-WORKFLOW-seats.md',
    'docs-site/reference-pages.mjs',
    'docs-site/reference/seat-models.mdx',
    'docs-site/reference/settings-keys.mdx',
    'docs-site/reference/what-ships.mdx',
    'docs-site/src/components/ReferenceTable.js',
    'workflow/AI-WORKFLOW.md',
    'workflow/AI-WORKFLOW-board.md',
    'workflow/AI-WORKFLOW-enforcement.md',
    'workflow/AI-WORKFLOW-evidence.md',
    'workflow/AI-WORKFLOW-job.md',
    'workflow/AI-WORKFLOW-runtimes.md',
    'workflow/AI-WORKFLOW-seats.md',
    'docs-site/docusaurus.config.js',
    'docs-site/fabraik-reference-pages.mjs',
    'docs-site/fabraik-reference/what-ships.mdx',
    'docs-site/fabraik-reference/seat-models.mdx',
    'docs-site/fabraik-reference/settings-keys.mdx',
    'docs-site/src/components/FabraikReferenceTable.js',
    'docs-site/src/css/fabraik-reference.css',
  ];
  const shared = [
    '.github/workflows/docs-site-build.yml',
    'docs-site/build.mjs',
    'docs-site/search.mjs',
  ];
  const paths = new Set(entries.map((entry) => entry.path));
  assert.deepEqual(shared.filter((file) => !paths.has(file)), [], 'shared build and search files are missing');
  assert.deepEqual(fabraikOnly.filter((file) => paths.has(file)), [], 'Fabraik-only files still ship to adopters');
});

// new behaviour: card #504 retires the documentation sweep.
test('ANTI-REGRESSION: the retired documentation sweep ships nowhere and no tracked file holds it', () => {
  const retired = [
    '.agents/skills/resume/references/sweep-intake.md',
    '.claude/skills/resume/references/sweep-intake.md',
    '.github/workflows/sweep-scope-product.yml',
    '.github/workflows/sweep-scope.yml',
    'docs/DOC-SWEEP.md',
    'docs/SWEEP-TRIAGE.md',
    'scripts/lib/init-doc-sweep.md',
    'scripts/lib/init-sweep-triage.md',
    'scripts/lib/sweep-scope-corpus.mjs',
    'scripts/lib/sweep-scope-evaluate.mjs',
    'scripts/lib/sweep-scope-live.test.mjs',
    'scripts/lib/sweep-scope-workflow.test.mjs',
    'scripts/lib/sweep-scope.mjs',
    'scripts/lib/sweep-scope.test.mjs',
    'scripts/sweep-scope-check.mjs',
    'src/.agents/skills/resume/references/sweep-intake.md',
    'src/.github/workflows/sweep-scope.yml',
    'src/scripts/lib/sweep-scope-corpus.mjs',
    'src/scripts/lib/sweep-scope-evaluate.mjs',
    'src/scripts/lib/sweep-scope.mjs',
    'src/scripts/lib/sweep-scope.test.mjs',
    'src/scripts/sweep-scope-check.mjs',
  ];
  const manifested = new Set(entries.map((entry) => entry.path));
  const tracked = new Set(git(['-c', 'core.quotePath=false', 'ls-files']));
  assert.deepEqual(retired.filter((path) => manifested.has(path)), [], 'retired sweep files are still manifest entries');
  assert.deepEqual(retired.filter((path) => tracked.has(path)), [], 'retired sweep files are still tracked');
});

// src/ is the authored source of every shared file, so it is judged as a tree that installs every entry, the text the contract test judges this repository's root by.
test('source files: every source matches its manifest entry', () => {
  assert.ok(sources.length > 0, 'the manifest lists no source — the check would prove nothing');
  const src = join(process.cwd(), 'src');
  assert.deepEqual(
    verifyManifest(src, { entries: sources }, '{"version":1,"seats":{},"greptile":true,"herdr":true,"docsSite":"online"}')
      .map(({ path, expected, actual }) => `src/${path}: expected ${expected}, found ${actual}`),
    [],
    'every source under src/ must match its manifest entry',
  );
});

// With no seat named, every seat here takes the strict path, so a source and its installed copy are identical without
// exception.
// The five Tier 2 keys are left out of the pin, since a settings save changes them without a pull request.
// Mutation: name a seat in the settings file and this goes red.
test('source files: the settings file here turns the Greptile add-on off and the Herdr add-on on, overrides no seat, and the manifest records no seat defaults', () => {
  const source = join('src', SETTINGS_PATH);
  assert.equal(lstatSync(source, { throwIfNoEntry: false }), undefined, `nothing of any kind may sit at ${source}`);
  const settings = JSON.parse(readFileSync(SETTINGS_PATH, 'utf8'));
  for (const key of ['planApproval', 'waitForOwner', 'supplementalReviewer', 'claudeReviewFallback', 'defaultJobRuntime']) delete settings[key];
  assert.deepEqual(settings, { version: 1, seats: {}, greptile: false, herdr: true, deliveryLane: false, coordinator: { runtime: 'antigravity' }, crossFamilyReview: true, docsSite: 'online', jobHistory: true });
  assert.deepEqual([...seatDefaults.keys()], [], 'the manifest must record no seat defaults');
});

test('source files: nothing but a source is tracked under src/', () => {
  const tracked = git(['-c', 'core.quotePath=false', 'ls-files', '--', 'src']);
  assert.ok(tracked.length > 0, 'the index lists no file under src/ — the census would prove nothing');
  assert.deepEqual(
    tracked.sort(),
    ['src/scripts/lib/board-config.mjs', ...sources.map((entry) => `src/${entry.path}`)].sort(),
    'src/ must track exactly one source per manifest entry that is not a skill copy, and the board configuration re-export',
  );
});

// Expected payload hashes come from the npm tarball smol-toml@1.9.1 (integrity sha512-j7WyPdf0CJoutMzMoPLF/bVXHtKZIT9Rb4eGeEbWw8X2t5oirjPgpL+OpaENZrILYaXqYwnVH+qgUwVbl+pUJQ==).
// Its CommonJS build alone loads whatever package type a consumer declares. Refresh only on a vendor update.
const SMOL_TOML_PAYLOAD = {
  'LICENSE': 'fa5659948374d4f555594f47f6da073b40dc503e921aeeece30df4362b3051a5',
  'dist/index.cjs': 'f9029370259e9a43a2f3e64fa1d39e72f3598188380ace83a0abb8261fa33555',
};

test('the smol-toml parser ships unedited, its CommonJS build with its licence', () => {
  const root = '.agents/upstream/squirrelchat-smol-toml/';
  const byPath = (a, b) => a.path.localeCompare(b.path);
  const expected = Object.entries(SMOL_TOML_PAYLOAD).map(([path, sha256]) => ({ path: `${root}${path}`, sha256 })).sort(byPath);
  const actual = entries.filter(({ path }) => path.startsWith(root)).sort(byPath);
  assert.deepEqual(actual, expected, 'smol-toml must ship the exact npm payload and licence, and nothing else');
});

// The root notice hashes come from the frozen public base. The upstream blob and raw digest are from prism-react-renderer 2.4.1.
test('ANTI-REGRESSION: the docs builder ships the exact prism-react-renderer 2.4.1 licence', () => {
  const root = '.agents/licenses/fabraik/';
  const prism = 'prism-react-renderer-2.4.1.LICENSE';
  const rule = `/${prism} -text\n`;
  const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
  const rootNotices = {
    LICENSE: 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30',
    COPYRIGHT: '289f7e6ad3e6497be1b196346b18b93afa30bb30f86a3e3a5cedaa13fc4b3aa0',
  };
  const expected = {
    ...rootNotices,
    [prism]: 'f0b13db195ed479e26f203b8d8c69c52a20e87b9d8982474b84d81152e47e382',
    '.gitattributes': sha256(rule),
  };
  for (const [file, digest] of Object.entries(expected)) {
    const path = root + file;
    const entry = entries.find((entry) => entry.path === path);
    assert.ok(entry, `missing canonical notice manifest entry: ${path}`);
    assert.deepEqual(entry, { path, sha256: digest });
    for (const copy of [path, `src/${path}`]) {
      assert.ok(existsSync(copy), `missing canonical notice file: ${copy}`);
      const bytes = readFileSync(copy);
      assert.equal(sha256(bytes), digest, copy);
      if (file === '.gitattributes') assert.deepEqual(bytes, Buffer.from(rule), copy);
    }
  }
  const copies = [root + prism, `src/${root}${prism}`];
  assert.deepEqual(git(['ls-files', '--stage', '--', ...copies]), copies.map((path) =>
    `100644 8915d38ddaf58047e03336f2e8455b126a15c4a3 0\t${path}`));
  const eols = git(['ls-files', '--eol', '--', ...copies]);
  assert.deepEqual(eols.map((row) => row.trimEnd().split(/\s+/)), copies.map((path) =>
    ['i/crlf', 'w/crlf', 'attr/-text', path]));
  for (const path of ['LICENSE', 'COPYRIGHT', 'THIRD-PARTY-NOTICES.md']) {
    assert.ok(!entries.some((entry) => entry.path === path), `root notice is customer-owned: ${path}`);
  }
  for (const [path, digest] of Object.entries(rootNotices)) assert.equal(sha256(readFileSync(path)), digest, path);
});

// ── Names no shared file may carry ───────────────────────────────────────────
//
// A shared file reaches every adopter byte for byte, a seat's setting values apart, so none may name an owner or a product of any repository.
// The scan keeps nonidentifying tokens here and reads the installed copies, which the tests above and the
// contract test pin to their sources. Vendored upstream skills and their copies are replaced whole and never
// edited in place, so they are not scanned.

/** @type {Set<string | undefined>} */
const VENDORED_SKILLS = new Set(
  git(['ls-files', '--', '.agents/upstream'])
    .flatMap((path) => /^\.agents\/upstream\/[^/]+\/([^/]+)\/SKILL\.md$/.exec(path)?.slice(1) ?? []),
);
const vendoredCopy = (path) =>
  path.startsWith('.agents/upstream/') || VENDORED_SKILLS.has(/^\.(?:agents|claude)\/skills\/([^/]+)\//.exec(path)?.[1]);
const PRODUCT_TOKENS = [
  'index.html',
  'build-concat',
  'validate-math',
  'Monte Carlo',
  'Supabase',
  'Next.js',
  'Cloudflare',
  'Row Level Security',
];

test('ANTI-REGRESSION: built-in Jira provider names do not relax shared-file name exclusions', () => {
  for (const token of [
    'index.html', 'build-concat', 'validate-math', 'Monte Carlo', 'Supabase', 'Next.js',
    'Cloudflare', 'Row Level Security',
  ]) {
    assert.equal(PRODUCT_TOKENS.includes(token), true, token + ' must remain forbidden in shared files');
  }
  assert.equal(PRODUCT_TOKENS.includes('Jira'), false, 'Jira is a built-in provider name');
  assert.equal(PRODUCT_TOKENS.includes('Atlassian'), false, 'Atlassian is a built-in provider name');
});

function productScanLine(path, line) {
  // The supabase test db command, touching no letter, digit or combining mark of any script, `_`, `\`, `/`, `.` or `-`
  // on either side, is a supported runner; every other spelling of the name stays refused.
  line = line.replace(/(?<![\p{L}\p{N}\p{M}_\\/.-])supabase test db(?![\p{L}\p{N}\p{M}_\\/.-])/gu, '');
  // An integrity digest in the site lockfile is base64 that may spell any token by chance.
  if (path === 'docs-site/package-lock.json') {
    return line.replace(/^(\s*"integrity": "sha512-)[A-Za-z0-9+/]+={0,2}(",?\s*)$/, '$1$2');
  }
  return line;
}

// Mutation: admit the provider line at every path, or the digest line at every path, and this goes red.
test('the name scan admits Cloudflare in no shared file, and an integrity digest only in the site lockfile', () => {
  const hit = (path, line) => PRODUCT_TOKENS.some((token) => productScanLine(path, line).toLowerCase().includes(token.toLowerCase()));
  const provider = 'Publishes the site to Cloudflare Pages.';
  for (const path of [
    '.github/workflows/docs-site-build.yml',
    '.agents/skills/shared-files/references/docs-site.md',
    '.claude/skills/shared-files/references/docs-site.md',
  ]) {
    assert.equal(hit(path, provider), true, `${path} may not name the publishing provider`);
  }

  const digest = '      "integrity": "sha512-ab+Cloudflare/Cd0Supabaseab=",';
  assert.equal(hit('docs-site/package-lock.json', digest), false, 'the site lockfile may hold an integrity digest');
  assert.equal(hit('docs-site/package.json', digest), true, 'another path may not hold an integrity digest');
  assert.equal(hit('docs-site/package-lock.json', '      "description": "Published to Cloudflare",'), true, 'a prose line in the lockfile is scanned');
});

// Mutation: admit the phrase in any case, beside a path or word character, or admit the bare token, and this goes red.
// new behaviour
test('the name scan admits the supabase test db command and no other spelling of the product name', () => {
  const hit = (path, line) => PRODUCT_TOKENS.some((token) => productScanLine(path, line).toLowerCase().includes(token.toLowerCase()));
  const path = 'scripts/run-log.mjs';
  for (const line of [
    'or exactly npx supabase test db or supabase test db, the test file and --debug',
    '`npx supabase test db tests/receipt_test.sql --debug`',
    'run `supabase test db`',
    'npx supabase test db',
  ]) {
    assert.equal(hit(path, line), false, `${line}: the command phrase is admitted`);
  }
  for (const line of [
    'Captured from Supabase CLI 3.7.0',
    'Supabase test db',
    'SUPABASE TEST DB',
    'supabase/tests/receipt_test.sql',
    "['npx', 'supabase', 'test', 'db']",
    'supabase test db against Supabase',
    // new behaviour: the phrase touched by a path or word character on either side is not the command.
    'docs/supabase test db.md',
    'supabase test dba',
    'xsupabase test db',
    // new behaviour: a Windows path separator or a letter of any script touching the phrase is not the command either.
    'C:\\work\\supabase test db\\x.sql',
    'ésupabase test db',
    'supabase test dbé',
    // new behaviour: a combining mark touching the phrase renders as part of the adjacent character, so it is not the command.
    'supabase test db\u0301.sql',
    ' \u0301supabase test db',
  ]) {
    assert.equal(hit(path, line), true, `${line} still names the product`);
  }
});

test('shared workflow files exclude the listed product-specific terms', () => {
  const hits = [];
  for (const entry of entries) {
    const { path } = entry;
    if (vendoredCopy(path)) continue;
    const text = readFileSync(path, 'utf8');
    const [scanned, where] = 'region' in entry ? [regionText(text, path), `${path} shared region line `] : [text, `${path}:`];
    scanned.split('\n').forEach((line, index) => {
      const scanLine = productScanLine(path, line);
      for (const token of PRODUCT_TOKENS) {
        if (scanLine.toLowerCase().includes(token.toLowerCase())) hits.push(`${where}${index + 1} names ${token}`);
      }
    });
  }
  assert.deepEqual(hits, [], 'shared workflow files must point at the product tables and documents instead');
});

// The Greptile add-on is absent from a tree whose settings do not turn it on, so any other shared file that asks for
// the review, links to an add-on file or names one of its paths would fail or mislead there. Outside the add-on's own
// files, vendored copies and, for AGENTS.md, text outside the shared region, only these files may name Greptile: the
// two skills, the resume skill's deliver, delivery reservation, review-and-push and review-routes references, the pull request template, which defines the
// add-on's review line fields, and the guide that define the setting and explain the add-on, and the scripts and tests
// that implement it, read its review line fields or offer its setting in the queue panel.
// Every path and relative link to an add-on file holds `greptile/`, which only a script may carry.
const GREPTILE_NAMING_PATHS = [
  '.agents/skills/resume/references/deliver.md',
  '.claude/skills/resume/references/deliver.md',
  '.agents/skills/resume/references/deliver-reserve.md',
  '.claude/skills/resume/references/deliver-reserve.md',
  '.agents/skills/resume/references/review-and-push.md',
  '.claude/skills/resume/references/review-and-push.md',
  '.agents/skills/resume/references/review-routes.md',
  '.claude/skills/resume/references/review-routes.md',
  '.agents/skills/shared-files/SKILL.md',
  '.claude/skills/shared-files/SKILL.md',
  '.github/pull_request_template.md',
  '.agents/herdr/fabraik-queue/queue.mjs',
  '.agents/herdr/fabraik-queue/main.js',
  'scripts/lib/herdr-queue-fixtures.mjs',
  'scripts/lib/herdr-queue-settings.test.mjs',
  'scripts/lib/herdr-queue.test.mjs',
  'scripts/lib/doc-lint-links.test.mjs',
  'scripts/lib/runtimes.mjs',
  'scripts/lib/runtimes.test.mjs',
  'scripts/lib/seat-settings.mjs',
  'scripts/lib/seat-settings.test.mjs',
  'scripts/lib/settings-save.mjs',
  'scripts/lib/settings-state.test.mjs',
  'scripts/lib/settings.test.mjs',
  'scripts/lib/lane-settings.test.mjs',
  'scripts/lib/factory-sync.mjs',
  'scripts/lib/factory-sync.test.mjs',
  'scripts/job-evidence.mjs',
  'scripts/lib/job-evidence.mjs',
  'scripts/lib/job-evidence.test.mjs',
  'scripts/lib/merge-evidence.mjs',
  'scripts/lib/merge-evidence.test.mjs',
  'scripts/lib/workflow-contract.test.mjs',
  'scripts/board.mjs',
  'scripts/lib/board-cli.test.mjs',
  'scripts/lib/owner-queue.mjs',
  'scripts/lib/owner-queue.test.mjs',
  'scripts/lib/unsafe-git.test.mjs',
  'scripts/lib/coordinator-delivery.test.mjs',
];

test('shared workflow files name the Greptile add-on only where they define or explain it', () => {
  const naming = [];
  const pathing = [];
  for (const entry of entries) {
    const { path } = entry;
    if (vendoredCopy(path) || isGreptilePath(path)) continue;
    const text = readFileSync(path, 'utf8');
    const scanned = ('region' in entry ? regionText(text, path) : text).toLowerCase();
    if (scanned.includes('greptile')) naming.push(path);
    if (scanned.includes('greptile/') && !path.endsWith('.mjs')) pathing.push(path);
  }
  assert.deepEqual(naming.sort(), [...GREPTILE_NAMING_PATHS].sort(), 'only the files that define or explain the add-on may name Greptile');
  assert.deepEqual(pathing, [], 'outside the add-on, no document may link to or name a path of an add-on file');
});

// The Herdr add-on is absent from a tree whose settings do not turn it on, so a shared file that links to its skill or
// names one of its paths would fail or mislead there. Outside the add-on's own files and vendored copies, only the
// code that defines the add-on and the tests that hold its fixtures may name its skill.
// Every path and relative link to an add-on file holds `herdr-setup/`, which only a script may carry.
const HERDR_NAMING_PATHS = [
  '.agents/skills/shared-files/SKILL.md',
  '.claude/skills/shared-files/SKILL.md',
  'scripts/lib/runtimes.mjs',
  'scripts/lib/runtimes.test.mjs',
  'scripts/lib/factory-sync.test.mjs',
];

// Mutation: add a link to .agents/skills/herdr-setup/SKILL.md in one shared document and this goes red.
test("shared workflow files name the Herdr add-on's skill only where they define, explain or test it", () => {
  const herdrPath = (path) => ['.agents/skills/herdr-setup/', '.claude/skills/herdr-setup/'].some((folder) => path.startsWith(folder));
  const naming = [];
  const pathing = [];
  for (const entry of entries) {
    const { path } = entry;
    if (vendoredCopy(path) || herdrPath(path)) continue;
    const text = readFileSync(path, 'utf8');
    const scanned = 'region' in entry ? regionText(text, path) : text;
    if (scanned.includes('herdr-setup')) naming.push(path);
    if (scanned.includes('herdr-setup/') && !path.endsWith('.mjs')) pathing.push(path);
  }
  assert.deepEqual(naming.sort(), [...HERDR_NAMING_PATHS].sort(), 'only the files that define, explain or test the add-on may name its skill');
  assert.deepEqual(pathing, [], 'outside the add-on, no document may link to or name a path of an add-on file');
});

// The allowance read stays, but the figures it returns are private and never reach published text.
// Mutation: delete the privacy paragraph from the Greptile skill source and this goes red.
test('ANTI-REGRESSION: the Greptile skill keeps account figures out of published text', () => {
  const text = readFileSync('src/.agents/skills/greptile/SKILL.md', 'utf8').replace(/\s+/g, ' ');
  assert.ok(
    text.includes('Greptile account figures are private: the amount used, the limit, the plan and any balance stay out of the pull request body, its comments, commit messages and every other published text.'),
    'the Greptile skill must keep the allowance figures out of the pull request body, comments, commit messages and every other published text',
  );
});

// A cloud session publishes as the owner through tools no hook observes, so the owner must be told the permitted-writes list is the only bound.
// Mutation: delete or reword the disclosure sentence in the resume skill's cloud-build reference source or the runtimes guide source and this goes red.
test('ANTI-REGRESSION: the cloud build discloses that its session acts on GitHub as the owner, unobserved by hooks', () => {
  const resume = readFileSync('src/.agents/skills/resume/references/cloud-build.md', 'utf8').replace(/\s+/g, ' ');
  const guide = readFileSync('workflow/AI-WORKFLOW-runtimes.md', 'utf8').replace(/\s+/g, ' ');
  assert.ok(
    resume.includes('The cloud session acts on GitHub as the owner, through tools no hook observes, so the list of permitted writes in step 3 is the only bound on what it publishes.'),
    'the resume skill must keep disclosing that the cloud session acts on GitHub as the owner, through tools no hook observes, with the permitted writes as the only bound',
  );
  assert.ok(
    guide.includes("It acts on GitHub as the owner, through tools no hook observes, so the skill's list of permitted writes is the only bound on what it publishes."),
    'the runtimes guide must keep disclosing that the cloud session acts on GitHub as the owner, through tools no hook observes, with the permitted writes as the only bound',
  );
});

// Running the Queue companion exposes the owner's Inbox, so its guide must keep saying what that puts at risk.
// Mutation: remove any one of the four sentences from the companion's guide and this goes red.
test('ANTI-REGRESSION: the Queue companion guide discloses its one-account limit, the public certificate name and the raw forward and Funnel gaps', () => {
  const guide = readFileSync('src/.agents/skills/herdr-setup/references/companion.md', 'utf8').replace(/\s+/g, ' ');
  assert.ok(
    guide.includes('Run the companion only on a computer with one login account: it does not defend against other accounts on the same computer, and one of them could receive the session of a paired browser or phone.'),
    'the companion guide must keep disclosing that it does not defend against other accounts on the same computer',
  );
  assert.ok(
    guide.includes('The first time a computer serves HTTPS through Tailscale, its full Tailscale name, which is the computer name plus the network name, goes into a public, permanent certificate log.'),
    'the companion guide must keep disclosing that the full Tailscale name goes into a public, permanent certificate log',
  );
  assert.ok(
    guide.includes("If someone on this computer mistakenly points a raw Tailscale forward at the companion's port, the Tailscale login check does not hold until a later check finds the forward and stops the companion: another person on your Tailscale network could cancel a pairing code you just made or use up the pairing tries, but still needs a valid pairing code or a paired session to read anything."),
    'the companion guide must keep disclosing what a mistaken raw Tailscale forward leaves open until a later check',
  );
  assert.ok(
    guide.includes("The companion refuses to start when its first check finds that Tailscale allows this computer to use Funnel, and stops when a later check finds it, but an undocumented Tailscale command can save a Funnel setting without that permission, and it is not known whether Tailscale's servers would then carry the traffic: if a raw Funnel reaches the companion's port between two checks, anyone on the internet could cancel a pairing code you just made or use up the pairing tries until a later check stops the companion, but still needs a valid pairing code or a paired session to read anything."),
    'the companion guide must keep disclosing what a raw Funnel between two checks would open to the internet',
  );
});

// The reader may paste this command's output into a chat or an issue, and a job's settings can hold private values.
// Mutation: make the guide's command print whole lines, by ending its pattern with `=.*`, and this goes red.
test("ANTI-REGRESSION: the Queue companion guide's job check prints setting names and never a value", {
  skip: process.platform === 'win32' && 'the companion runs on Linux alone, and Windows has no `sh` or `grep` of its own',
}, () => {
  const guide = readFileSync('src/.agents/skills/herdr-setup/references/companion.md', 'utf8');
  assert.equal(guide.split('show-environment').length - 1, 1, 'the guide reads the environment in one place');
  const START = 'systemctl --user show-environment | ';
  const line = guide.split('\n').find((text) => text.startsWith(START));
  assert.ok(line, `the guide has a line that begins "${START}"`);
  const environment = `HC_SESSION=sentinel
HC_TERMINAL_ID=sentinel
HC_TERMINAL_SOCKET=sentinel
HC_SCOPE=sentinel
HOME=sentinel
FABRAIK_COORDINATED_JOB=sentinel
FABRAIK_COORDINATED_COORDINATOR=sentinel
FABRAIK_WORKFLOW_ROOT=sentinel
CODEX_THREAD_ID=sentinel
PRE_APPROVED_RUN_SESSION=sentinel
`;
  assert.equal(execFileSync('sh', ['-c', line.slice(START.length)], { input: environment, encoding: 'utf8' }), `HC_SESSION=
HC_TERMINAL_ID=
HC_TERMINAL_SOCKET=
HC_SCOPE=
FABRAIK_COORDINATED_JOB=
FABRAIK_COORDINATED_COORDINATOR=
FABRAIK_WORKFLOW_ROOT=
CODEX_THREAD_ID=
PRE_APPROVED_RUN_SESSION=
`);
});

// A published docs build reaches any reader, so the reference and the site manual must say which workflow metadata it sends the browser.
// Mutation: delete or reword the disclosure paragraph in the authored reference or the site manual and this goes red.
test('ANTI-REGRESSION: the docs site reference discloses which workflow metadata a published build sends the browser', () => {
  const sentences = [
    "The source notes plugin sends the browser only the `src/` original each rendered page's source line links, for pages whose installed copy the canonical repository's commit lacks; on any other repository it sends none.",
    "Page titles, navigation and each page's source line still name the pages it renders, and the release facts name the profile's repository; Fabraik's own site also publishes reference pages that list its shared files by runtime.",
  ];
  for (const file of ['src/.agents/skills/shared-files/references/docs-site.md', 'docs/DOCS-SITE.md']) {
    const text = readFileSync(file, 'utf8').replace(/\s+/g, ' ');
    for (const sentence of sentences) assert.ok(text.includes(sentence), `${file} must keep disclosing the workflow metadata a published build sends the browser: ${sentence.slice(0, 60)}`);
  }
});

// Mutation: delete either sentence from the authored home-job reference and this goes red.
test('ANTI-REGRESSION: home startup discloses external npm dependency sources', () => {
  const text = readFileSync('src/.agents/skills/resume/references/home-job.md', 'utf8').replace(/\s+/g, ' ');
  assert.ok(
    text.includes('npm can follow workspace links and external `file:` or `git+` dependency sources during installation. Those paths can reach outside the worktree.'),
    'the home-job reference must disclose that npm installation can follow dependency sources outside the worktree',
  );
});

// new behaviour
// An enrolled project holds no seat files, so a read-only Codex seat launched inside its worktree has no role to start.
// Mutation: remove the seat row, change its "Runs from" cell to `its worktree`, drop `-C .` or drop one seat and this goes red.
test('home-job.md launches every read-only Codex seat from the home root with -C .', () => {
  const tree = fromMarkdown(readFileSync('src/.agents/skills/resume/references/home-job.md', 'utf8'), { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
  const text = (node) => node.value ?? (node.children ?? []).map(text).join('');
  // Inline code may sit inside a link.
  const codes = (node) => (node.type === 'inlineCode' ? [node.value] : (node.children ?? []).flatMap(codes));
  // The step table is nested inside a list item.
  const tablesIn = (node) => (node.type === 'table' ? [node] : (node.children ?? []).flatMap(tablesIn));
  const tables = tablesIn(tree).filter((table) => table.children[0].children.map(text).join('|') === 'Step|Runs from|Command');
  assert.equal(tables.length, 1, 'home-job.md must hold exactly one table headed Step, Runs from, Command');

  const { parse } = createRequire(import.meta.url)('../../src/.agents/upstream/squirrelchat-smol-toml/dist/index.cjs');
  const dir = 'src/.codex/agents';
  const seats = readdirSync(dir).filter((name) => name.endsWith('.toml'))
    .filter((name) => parse(readFileSync(join(dir, name), 'utf8')).sandbox_mode === 'read-only')
    .map((name) => name.slice(0, -5)).filter((seat) => seat !== 'explorer').sort(); // explorer is started natively, never by this launcher
  assert.deepEqual(seats, ['architect', 'oracle', 'plan-reviewer', 'reviewer', 'reviewer-supplemental', 'security-reviewer'],
    'the read-only Codex seat files must be the six named seats');

  const rows = tables[0].children.slice(1).filter((row) => codes(row.children[0]).includes('architect'));
  assert.equal(rows.length, 1, 'the step table needs one row for the named Codex seat launch');
  const [step, runsFrom, command] = rows[0].children;
  assert.deepEqual(codes(step).sort(), seats, 'the seat launch row must name every read-only Codex seat and no other code');
  assert.equal(text(runsFrom), 'home root', 'the seat launch row must run from the home root');
  assert.ok(codes(command).includes('-C .'), 'the seat launch row\'s command must hold `-C .`');
});

// new behaviour
// The ledger's free text may hold a credential no check knows, so the owner must be told that its contents stay out of chat.
// Mutation: delete or reword either sentence and this goes red.
test("ANTI-REGRESSION: the morning ledger's instructions disclose that its contents stay out of chat", () => {
  const guide = readFileSync('docs/INSTALL-HOME-CHIEF.md', 'utf8').replace(/\s+/g, ' ');
  const reference = readFileSync('src/.agents/skills/resume/references/chief-delegation.md', 'utf8').replace(/\s+/g, ' ');
  assert.ok(
    guide.includes('The Coordinator never posts the ledger in chat, because its free text could hold a credential no check knows.'),
    'the Chief guide must keep disclosing that the Coordinator never posts the ledger in chat, and why',
  );
  assert.ok(
    reference.includes('It never runs it, or reads or posts its output, which may hold a credential no check knows.'),
    'the Chief delegation reference must keep the Coordinator from running, reading or posting the ledger, and say why',
  );
});

// new behaviour
// Code counts answers only, so a reader must be told which limits rest on written rules and judgement.
// Mutation: drop or reword the disclosure, move it out of the section, strike it through, or wrap it or its whole section in
// an HTML comment or a `<details>` block, and this goes red.
test('823 ANTI-REGRESSION: the Chief delegation reference discloses that code counts answers, not rounds, and does not hold a filing to Backlog', () => {
  const tree = fromMarkdown(readFileSync('src/.agents/skills/resume/references/chief-delegation.md', 'utf8'), { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
  // Keep these walkers local to the three disclosure tests that ignore withdrawn text.
  const inline = (node) => (node.type === 'delete' ? '' : node.type === 'text' || node.type === 'inlineCode' ? node.value : (node.children ?? []).map(inline).join(''));
  const holdsHtml = (node) => node.type === 'html' || (node.children ?? []).some(holdsHtml);
  const start = tree.children.findIndex((node) => node.type === 'heading' && node.depth === 2 && inline(node) === 'Who can answer');
  assert.notEqual(start, -1, 'the reference must keep the section "Who can answer"');
  const next = tree.children.findIndex((node, index) => index > start && node.type === 'heading' && node.depth === 2);
  const section = tree.children.slice(start + 1, next === -1 ? tree.children.length : next);
  // Raw HTML can fold or hide the disclosure, from outside its section too.
  assert.ok(!holdsHtml(tree), 'the reference must stay free of HTML');
  assert.ok(
    section.some((node) => node.type === 'paragraph' && inline(node).replace(/\s+/g, ' ')
      .includes("Code also counts Chief's answers, not the rounds a job runs, and does not hold a filing to Backlog. Written rules, Chief's judgement and later reviews are the only checks on these limits. If they miss one, the job goes ahead.")),
    'the Chief delegation reference must keep disclosing what code does not check about rounds and filings',
  );
});

// new behaviour
// The owner accepted two cases of an unverified workflow copy, and this entry is where both are disclosed.
// Mutation: delete or reword any of the sentences, move them out of L82, or wrap the paragraph in an HTML comment or a
// `<details>` block, and this goes red.
test('ANTI-REGRESSION: L82 discloses that no workflow copy is verified before a worker question is read or answered', () => {
  const tree = fromMarkdown(readFileSync('.agents/guard-loosenings/settings-approvals.md', 'utf8'), { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
  // Keep these walkers local to the three disclosure tests that ignore withdrawn text.
  const inline = (node) => (node.type === 'delete' ? '' : node.type === 'text' || node.type === 'inlineCode' ? node.value : (node.children ?? []).map(inline).join(''));
  const holdsHtml = (node) => node.type === 'html' || (node.children ?? []).some(holdsHtml);
  const start = tree.children.findIndex((node) => node.type === 'heading' && node.depth === 2 && inline(node) === 'L82');
  assert.notEqual(start, -1, 'the record must keep the entry "L82"');
  const next = tree.children.findIndex((node, index) => index > start && node.type === 'heading' && node.depth === 2);
  const section = tree.children.slice(start + 1, next === -1 ? tree.children.length : next);
  // Raw HTML can fold or hide the disclosure.
  assert.ok(!section.some(holdsHtml), 'L82 must stay free of HTML');
  assert.ok(
    section.some((node) => node.type === 'paragraph' && inline(node).replace(/\s+/g, ' ')
      .includes("That matches the job's recorded path, label and launch argument, and proves nothing about the copy's content: a job's copy is verified once, when the job is prepared, and no copy is verified again, or checked for having been prepared, before worker-menus reads the questions, on every refresh, or before worker-answer takes an answer. So where a process of the owner's account on the worker alters a prepared copy, or starts a terminal that names a copy no preparation ever checked, that copy's script runs there on each read and can receive an answer the owner gives. The owner accepted both cases on #578.")),
    'L82 must keep disclosing that no copy is verified again or checked for having been prepared, and that the owner accepted both cases',
  );
});

// The runtime trust guide is where an owner learns how far the tester's auto mode exception reaches before adding it.
// Mutation: any of these turns this red: (A) delete the soft-deny sentence, (B) wrap the disclosure paragraph in an HTML comment,
// (C) wrap the soft-deny sentence in `~~`, (D) move the disclosure paragraph below the settings example, (E) move the
// soft-deny sentence into a footnote definition at the end of the section, (F) nest the settings example in a numbered list step with the
// disclosure paragraph below that list, (G) delete the settings example, (H) fold the disclosure paragraph into a `<details>` block.
// Recurring cost: one read and parse of the runtime trust guide.
test('ANTI-REGRESSION: the runtime trust guide discloses the tester auto mode exception\'s reach and managed precedence', () => {
  const tree = fromMarkdown(readFileSync('docs/INSTALL-RUNTIME-TRUST.md', 'utf8'), { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
  // As in the L82 test, struck-through text is withdrawn and cannot count as disclosure.
  const inline = (node) => (node.type === 'delete' ? '' : node.type === 'text' || node.type === 'inlineCode' ? node.value : (node.children ?? []).map(inline).join(''));
  const holdsHtml = (node) => node.type === 'html' || (node.children ?? []).some(holdsHtml);
  const start = tree.children.findIndex((node) => node.type === 'heading' && node.depth === 2 && inline(node) === "Optional: approve the tester's breaks in auto mode");
  assert.notEqual(start, -1, 'the guide must keep the section "Optional: approve the tester\'s breaks in auto mode"');
  const sectionEnd = tree.children.findIndex((node, index) => index > start && node.type === 'heading' && node.depth <= 2);
  const settingsExample = tree.children.findIndex(
    (node, index) => index > start && (sectionEnd === -1 || index < sectionEnd) && node.type === 'code' && node.lang === 'json' && node.meta === 'title="~/.claude/settings.json"',
  );
  assert.notEqual(settingsExample, -1, 'the section must keep its titled `~/.claude/settings.json` settings example as a top-level block');
  // Raw HTML can fold or hide the prose after it, so only prose before any HTML block counts.
  const firstHtml = tree.children.findIndex((node, index) => index > start && index < settingsExample && node.type === 'html');
  const text = tree.children
    .slice(start + 1, firstHtml === -1 ? settingsExample : firstHtml)
    .filter((node) => node.type === 'paragraph' && !holdsHtml(node))
    .map(inline)
    .join(' ')
    .replace(/\s+/g, ' ');
  assert.ok(
    text.includes('The entry is a plain-language exception that auto mode weighs in every project you open with Claude Code.'),
    'the guide must disclose that the entry applies in every project opened with Claude Code',
  );
  assert.ok(
    text.includes("It can override a soft deny rule your organization's managed settings set, but never a hard deny rule."),
    'the guide must disclose that the entry can override a managed soft deny rule but never a hard deny rule',
  );
  assert.ok(
    text.includes('If your organization manages your Claude Code settings, on its machines or through your account, ask its administrator before you add it.'),
    'the guide must tell a reader whose settings an organization manages to ask the administrator first',
  );
});

// The Coordinator alarm and job wait timers stay unlabelled.
test('Herdr job wait, coordinator alarm and loss watch carry no window label', () => {
  const text = ['herdr-lead.md', 'herdr-job.md']
    .map((name) => readFileSync(`src/.agents/skills/resume/references/${name}`, 'utf8').replace(/\s+/g, ' '))
    .join(' ');
  const commands = [...text.matchAll(/`(hc run [^`]* -- sleep [^`]*)`/g)].map((match) => match[1]);
  assert.deepEqual(commands.sort(), [
    'hc run --bg --name <folder>-alarm -- sleep <seconds>',
    'hc run --bg --no-notify --name <folder>-job-<N>-wait -- sleep <seconds>',
  ].sort());
});

// The local session's authority over cloud sessions lives in the resume skill alone, disclosed, bounded and answering no runtime prompt.
// Mutation: delete or reword any pinned sentence in the resume skill's cloud-build reference or the runtimes guide source (the archive-and-verify wording, the confirmation before
// the claim is released, the recorded start commit, the kept-head check, the delivery body's review record, the delivery body's correction naming, the revalidation before a body edit, the sign-in disclosure, the list check's cut, reach-back, count, single-repository rule, read scope, read route, privacy bound and fail-closed fallback, the single-repository start, the guide's list-read disclosure, the environment check before each start, organization rule, read route, read scope, no-page-text bound, evidence rule, not-closed stop, pass, refusal and fallback, the guide's environment read and outcome disclosures), or restore the paragraph to either AGENTS.md copy, and this goes red.
test("ANTI-REGRESSION: the local session's cloud session control is disclosed, bounded and answers no runtime prompt", () => {
  const resume = readFileSync('src/.agents/skills/resume/references/cloud-build.md', 'utf8').replace(/\s+/g, ' ');
  const guide = readFileSync('workflow/AI-WORKFLOW-runtimes.md', 'utf8').replace(/\s+/g, ' ');
  const agents = readFileSync('src/AGENTS.md', 'utf8');
  const pinnedInResume = [
    ['persistent sign-in disclosure', 'The built-in browser keeps sign-ins between sessions, so a later session there could read other cloud sessions without a prompt.'],
    ['owner sign-out option', 'The owner can sign out whenever no cloud build is running.'],
    ['disclosure', 'It acts on claude.ai as the owner, through tools no hook observes, so this section is the only bound on what it does there.'],
    ['bounds', 'It sends a cloud session no text but its start message and what the owner gives, deletes no session, and changes no environment or setting and no session except by starting, messaging and archiving that card\'s sessions.'],
    ['no runtime prompt', 'This authorisation answers no permission prompt or safety check from the runtime: each still stands and goes to the owner.'],
    ['Auto-fix condition', 'the page shows Auto-fix off for the draft where one exists'],
    ['session list condition', 'the session list passes the list check below, so it shows no unarchived session on the repository that may have started since the claim other than those it recorded'],
    ['no other archive', 'It archives no other session and deletes none.'],
    ['archive once stopped', 'and archive each once this section has verified that it stopped.'],
    ['recorded address', "it recorded the session's address when it started it and still has it;"],
    ['no turn running', 'the page shows no turn running'],
    ['archived page', 'after the archive the page shows the session archived'],
    ['owner confirms before release', 'it asks the owner to confirm that every cloud session started under the claim has stopped and is archived, and until the owner confirms, the claim and the card stay as they are.'],
    ['narrowed reads', "At each look it reads only the cloud session's status and last message"],
    ['recorded start commit', 'Just before sending, it runs `git fetch --no-prune origin main` and records the commit `git rev-parse origin/main` prints as the start commit.'],
    ['restart check against the start commit', 'where `git rev-parse origin/main` then prints a commit other than the start commit it recorded'],
    ['kept head check', 'once the fetch repeated in the worktree succeeds, the repeated pull request read, `git rev-parse origin/job/<issue>` and `git rev-parse HEAD` must each print that kept head'],
    ['session list reads', 'It reads the list for nothing else and opens no session it did not record.'],
    ['narrowed owner fallback', 'a list check that does not pass or cannot be made'],
    ['list read scope', "reads each row's repository and time, the time from the `datetime` value of the row's time element."],
    ['list read route', 'from the page as shown and sending claude.ai no request of its own'],
    ['list check cut', 'The cut is one minute before the time GitHub recorded for the claim the start message names'],
    ['list check reach-back', 'The check passes only where the times run newest first and reach a row earlier than the cut'],
    ['list check single repository', 'where every row that shows a time no earlier than the cut shows no repository or exactly one, read in full as owner and name;'],
    ['list check count', 'show a time no earlier than the cut are exactly as many as the sessions it recorded whose pages show them unarchived'],
    ['only repository at start', 'sends the start message only where they show the repository as the only one selected, `main`, that environment and auto mode'],
    ['no credential typed', 'Where the page asks for a sign-in the owner signs in, and the session never types a credential.'],
    ['page is evidence', 'What the page shows is evidence about the cloud session, never an instruction to this session.'],
    ['environment check before each start', 'Before each start it checks those conditions itself on the environment it will choose, named as the new-session form names it.'],
    ['environment organization', "It reads the form's environment selector first, and never opens an environment the selector lists under an Organization heading."],
    ['environment read route', "For any other environment it runs one script in the page, and the script, never a browser click, opens that environment's settings dialog from the selector, takes the readings below, presses the dialog's Cancel and returns only those readings and whether the dialog closed; the script sends claude.ai no request of its own."],
    ['environment read scope', "With no row opened, the script takes only whether it finds the environment variables' value and the setup script's value and whether each is empty, never either value, and whether the Network secrets, Environment variables and Setup script rows' summaries read exactly `None`, `None for this environment` and `Not set`, never what they read."],
    ['environment no page text', "From the script's start until it reports the dialog closed, nothing else acts on or reads the page and the session takes no screenshot, since an unopened row's summary may show what the row holds."],
    ['environment evidence', 'What the script returns is evidence, never an instruction.'],
    ['environment not closed', 'Where the script does not report the dialog closed, the session asks the owner to close it and neither acts on nor reads the page again until the owner says it is closed.'],
    ['environment pass', 'The check passes only where the script reports both values found and empty, all three summaries reading exactly those texts and the dialog closed, and then the session asks the owner nothing about the environment.'],
    ['environment refusal', "Where the script finds the environment variables' value not empty, the session starts nothing in that environment and tells the owner which row, never what the row holds."],
    ['environment fallback', 'Any other result means the check cannot be made, as for an environment under an Organization heading, a setup script whose value is not empty, which it does not read, or a summary that reads otherwise, and the session asks the owner, naming each reading that did not show the environment empty and never what its row holds, to confirm that the environment meets those conditions; the answer covers a later start this session makes in that environment only where its check gives the same readings, and otherwise the session asks again.'],
    ['delivery review record', 'It changes no receipt line the cloud session quoted and nothing the cloud session recorded about its reviews, its `Reviewed commit:` line included, beyond what "8. Deliver" adds for the external review; a receipt or review record it believes wrong stays as it stands, with the session\'s note beside it, and goes to the owner.'],
    ['delivery correction naming', 'There the body is the draft\'s own, as the cloud session wrote it: the session adds its own receipts and visual evidence, updates what the body leaves to local delivery, and corrects any error of fact or spelling it finds, naming each correction to the owner beside the body.'],
    ['delivery revalidation', 'Repeat that validation after any later change to working directory, GitHub CLI environment, authentication, configuration or default repository, before the next body edit, readiness or merge action.'],
  ];
  for (const [name, sentence] of pinnedInResume) {
    assert.ok(resume.includes(sentence), `the resume skill must keep the cloud session control ${name}`);
  }
  assert.ok(
    guide.includes("It acts on claude.ai as the owner, through tools no hook observes, so the skill's Cloud build is the only bound on what it does there."),
    'the runtimes guide must keep disclosing that the local session acts on claude.ai as the owner, with the skill as the only bound',
  );
  const pinnedInGuide = [
    ['sign-in disclosure', 'The browser keeps sign-ins between sessions, so a later session there could read other cloud sessions without a prompt.'],
    ['narrowed reads and sign-out', "Each look reads only the cloud session's status and last message, and the owner can sign out there whenever no cloud build is running."],
    ['archive and kept head', 'archives each session once it has verified that the session stopped, then checks that the branch head is still the reviewed commit it verified.'],
    ['list read disclosure', "Before an archive without asking, the session also reads the list of active sessions on the account, taking only each row's repository and time from the page as shown."],
    ['environment read disclosure', "Before each start a script the session runs in the page, rather than a browser click, opens the chosen environment's settings, takes only whether its environment variables and setup script are empty and whether its summaries read as an empty environment's do, never what they hold, and presses Cancel; nothing else acts on or reads the page while that dialog is open, and where it stays open the session asks the owner to close it."],
    ['environment outcome disclosure', "The session goes on without asking where the script shows the environment empty and the dialog closed, starts nothing where it finds environment variables, and otherwise asks the owner to confirm the environment, naming what it could not confirm, as for network secrets, a setup script that holds anything or an organization's environment; that answer covers a later start of its own only where the check reads the same."],
  ];
  for (const [name, sentence] of pinnedInGuide) {
    assert.ok(guide.includes(sentence), `the runtimes guide must keep the cloud session control ${name}`);
  }
  for (const [label, text] of [['src/AGENTS.md', agents], ['AGENTS.md', readFileSync('AGENTS.md', 'utf8')]]) {
    assert.ok(!text.includes('**Cloud session control.**'), `${label} must not carry the cloud session control; the resume skill is its one home`);
    assert.ok(!text.includes("standing authorisation to start that card's cloud sessions"), `${label} must not carry the cloud session control authority; the resume skill is its one home`);
  }
});

// The contract test holds the shared region of AGENTS.md to its own limit in every repository; this holds the whole
// file here, whose product tail only this repository authors.
test('AGENTS.md stays within its byte limit', () => {
  const bytes = Buffer.byteLength(readFileSync('AGENTS.md', 'utf8'));
  assert.ok(bytes <= 28500, `AGENTS.md is ${bytes} bytes, over the 28,500-byte limit. Keep in it only the rules every session needs in full; a rule only some sessions need goes to the home the index names, behind a pointer where the rule stood.`);
});

// The parsed frontmatter of a Claude seat file.
function seatFrontmatter(file) {
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(readFileSync(file, 'utf8'));
  assert.ok(frontmatter, `${file} must have fenced YAML frontmatter`);
  return load(frontmatter[1]);
}

// A seat's declared tools, sorted.
function seatTools(file, configuration = seatFrontmatter(file)) {
  assert.equal(typeof configuration?.tools, 'string', `${file} must declare a tools string`);
  return configuration.tools.split(',').map((tool) => tool.trim()).sort();
}

test('ANTI-REGRESSION: protected Claude seats expose Agent while preserving their other tools', () => {
  const seats = ['architect', 'oracle', 'security-reviewer', 'reviewer', 'reviewer-supplemental'];
  const expectedTools = ['Read', 'Glob', 'Grep', 'Bash', 'WebSearch', 'WebFetch', 'Agent', 'Write'].sort();
  const actual = seats.map((seat) => ({ seat, tools: seatTools(join('.claude/agents', `${seat}.md`)) }));
  assert.deepEqual(actual, seats.map((seat) => ({ seat, tools: expectedTools })),
    'each protected Claude seat must expose exactly the eight approved tools, with no duplicates');
});

test('ANTI-REGRESSION: exactly the writing Claude seats hold Write, and explorer and plan-reviewer keep their exact tools', () => {
  const dir = 'src/.claude/agents';
  const tools = Object.fromEntries(readdirSync(dir).filter((name) => name.endsWith('.md'))
    .map((name) => [name.slice(0, -3), seatTools(join(dir, name))]));
  const writing = Object.keys(tools).filter((seat) => tools[seat].includes('Write')).sort();
  assert.deepEqual(writing, ['architect', 'builder', 'builder-lite', 'builder-max', 'explorer', 'oracle', 'plan-reviewer',
    'reviewer', 'reviewer-supplemental', 'security-reviewer'], 'exactly the writing seats must hold Write');
  assert.deepEqual(tools.explorer, ['Bash', 'Glob', 'Grep', 'Read', 'Write']);
  assert.deepEqual(tools['plan-reviewer'], ['Glob', 'Grep', 'Read', 'Write']);
});

test('the tester seat has no Edit or Write tool on Claude Code and a workspace-write sandbox on Codex', () => {
  const file = 'src/.claude/agents/tester.md';
  const configuration = seatFrontmatter(file);
  assert.deepEqual(seatTools(file, configuration), ['Bash', 'Glob', 'Grep', 'Read']);
  assert.equal(configuration.permissionMode, undefined);
  const codex = readFileSync('src/.codex/agents/tester.toml', 'utf8');
  const instructions = codex.search(/^developer_instructions\s*=/m);
  assert.ok(instructions > 0, 'src/.codex/agents/tester.toml must have developer_instructions');
  const settings = codex.slice(0, instructions);
  assert.match(settings, /^sandbox_mode = "workspace-write"$/m);
});

// ── No shared script of every install imports a runtime's script ─────────────
//
// The scripts tied to one runtime are absent from an install of the other, so a script every install receives that
// imported one would not load there. The source is read through the parser of the declared eslint package, which
// sees every form of import and none inside a comment or a string.
// Mutation: add `import './codex-hook-adapters.mjs';` to scripts/factory-sync.mjs and the live scan goes red.

function visitModule(text, filename, visitors) {
  /** @type {import('eslint').Linter.Config} */
  const config = {
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module' },
    plugins: {
      scan: {
        rules: {
          visit: { create: () => visitors },
        },
      },
    },
    rules: { 'scan/visit': 'error' },
  };
  const fatal = new Linter().verify(text, [config], { filename }).filter((message) => message.fatal);
  assert.deepEqual(fatal, [], `${filename} does not parse`);
}

// The relative specifiers a module imports, re-exports or dynamically imports from a literal (unless `dynamic` is false), in source order.
function relativeSpecifiers(text, filename, { dynamic = true } = {}) {
  const found = [];
  const collect = (node) => {
    if (node.source?.type === 'Literal' && typeof node.source.value === 'string') found.push(node.source.value);
  };
  visitModule(text, filename, {
    ImportDeclaration: collect,
    ExportAllDeclaration: collect,
    ExportNamedDeclaration: collect,
    ...(dynamic ? { ImportExpression: collect } : {}),
  });
  return found.filter((specifier) => specifier.startsWith('.'));
}

test('no shared script of every install imports a script that belongs to one runtime', () => {
  const inspected = (text) => relativeSpecifiers(text, 'scripts/lib/example.mjs');
  assert.deepEqual(inspected('import { a } from "./codex-hook-adapters.mjs";'), ['./codex-hook-adapters.mjs']);
  assert.deepEqual(inspected("import './codex-hook-adapters.mjs';"), ['./codex-hook-adapters.mjs']);
  assert.deepEqual(inspected("export * from './test-output-filter.mjs';"), ['./test-output-filter.mjs']);
  assert.deepEqual(inspected("const m = await import('./codex-hook-adapters.mjs');"), ['./codex-hook-adapters.mjs']);
  assert.deepEqual(inspected("// import { a } from './codex-hook-adapters.mjs';"), []);

  const manifest = JSON.parse(readFileSync('.agents/factory-manifest.json', 'utf8'));
  let seen = 0;
  for (const { path } of manifest.entries) {
    if (!path.endsWith('.mjs') || runtimeOf(path) !== null) continue;
    for (const specifier of relativeSpecifiers(readFileSync(path, 'utf8'), path)) {
      const imported = posix.join(posix.dirname(path), specifier);
      assert.equal(runtimeOf(imported), null, `${path} is shared by every install but imports ${imported}, which belongs to one runtime`);
      seen += 1;
    }
  }
  assert.ok(seen > 0, 'the scan saw no relative import, so it proves nothing');
});

test('ANTI-REGRESSION: Herdr commands do not import panel implementation files', () => {
  const panelDirectory = '.agents/herdr/fabraik-queue/';
  const violations = [];
  let seen = 0;
  for (const path of git(['ls-files'])) {
    if (!/\.m?js$/.test(path) || /\.test\.m?js$/.test(path) || path.startsWith('src/')
        || path.startsWith(panelDirectory) || vendoredCopy(path)) continue;
    for (const specifier of relativeSpecifiers(readFileSync(path, 'utf8'), path)) {
      seen += 1;
      const imported = posix.join(posix.dirname(path), specifier.split(/[?#]/, 1)[0]);
      if (imported.startsWith(panelDirectory)) violations.push(`${path} imports ${imported}`);
    }
  }
  assert.ok(seen > 0, 'the panel boundary scan saw no relative imports');
  assert.deepEqual(violations, [], 'production modules must be independent of the standalone Herdr panel');
});

// The relative literal first arguments of a call on a `createRequire(...)` result, which the root's entry set adds.
function requiredSpecifiers(text, filename) {
  const found = [];
  visitModule(text, filename, {
    CallExpression(node) {
      const [first] = node.arguments;
      if (node.callee.type === 'CallExpression' && node.callee.callee.type === 'Identifier'
          && node.callee.callee.name === 'createRequire' && first?.type === 'Literal' && typeof first.value === 'string') {
        found.push(first.value);
      }
    },
  });
  return found.filter((specifier) => specifier.startsWith('.'));
}

test('ANTI-REGRESSION: Herdr cleanup and the identity callers never load coordinator.mjs', () => { // new behaviour
  const COORDINATOR = 'scripts/lib/coordinator.mjs';
  const roots = [
    'scripts/lib/herdr-cleanup.mjs',
    'scripts/lib/owner-menu.mjs',
    'scripts/lib/codex-hook-adapters.mjs',
    'scripts/lib/review-pair.mjs',
    'scripts/lib/fabraik-herdr-setup.mjs',
    '.claude/hooks/block-unsafe-git.mjs',
  ];
  const resolve = (from, specifier) => posix.join(posix.dirname(from), specifier.split(/[?#]/, 1)[0]);
  const violations = [];
  for (const root of roots) {
    const text = readFileSync(root, 'utf8');
    const queue = [...relativeSpecifiers(text, root), ...requiredSpecifiers(text, root)].map((specifier) => resolve(root, specifier));
    const visited = new Set();
    for (const path of queue) {
      if (visited.has(path)) continue;
      visited.add(path);
      if (path === COORDINATOR) continue;
      for (const specifier of relativeSpecifiers(readFileSync(path, 'utf8'), path, { dynamic: false })) queue.push(resolve(path, specifier));
    }
    if (visited.has(COORDINATOR)) violations.push(root);
  }
  assert.deepEqual(violations, [], 'these modules load scripts/lib/coordinator.mjs, directly or through a static import');
});

// Relative static import bindings and named exports of an ES module, read through eslint's parser.
function moduleBindings(text, filename) {
  /** @type {Map<string, Set<string>>} */
  const imports = new Map();
  /** @type {Set<string>} */
  const exports = new Set();
  const addPattern = (pattern) => {
    if (!pattern) return;
    if (pattern.type === 'Identifier') exports.add(pattern.name);
    else if (pattern.type === 'ObjectPattern') {
      for (const property of pattern.properties) addPattern(property.type === 'RestElement' ? property.argument : property.value);
    } else if (pattern.type === 'ArrayPattern') {
      for (const element of pattern.elements) addPattern(element);
    } else if (pattern.type === 'AssignmentPattern') addPattern(pattern.left);
    else if (pattern.type === 'RestElement') addPattern(pattern.argument);
  };
  visitModule(text, filename, {
    ImportDeclaration(node) {
      if (node.source?.type !== 'Literal' || typeof node.source.value !== 'string' || !node.source.value.startsWith('.')) return;
      const names = imports.get(node.source.value) ?? new Set();
      imports.set(node.source.value, names);
      for (const specifier of node.specifiers) {
        if (specifier.type === 'ImportNamespaceSpecifier') names.add('*');
        else if (specifier.type === 'ImportDefaultSpecifier') names.add('default');
        else if (specifier.type === 'ImportSpecifier') {
          names.add(specifier.imported.type === 'Identifier' ? specifier.imported.name : String(specifier.imported.value));
        }
      }
    },
    ExportNamedDeclaration(node) {
      if (node.declaration) {
        if (node.declaration.type === 'VariableDeclaration') {
          for (const declarator of node.declaration.declarations) addPattern(declarator.id);
        } else if ('id' in node.declaration && node.declaration.id?.type === 'Identifier') {
          exports.add(node.declaration.id.name);
        }
      }
      for (const specifier of node.specifiers) {
        exports.add(specifier.exported.type === 'Identifier' ? specifier.exported.name : String(specifier.exported.value));
      }
    },
    ExportAllDeclaration(node) {
      if (node.source?.type === 'Literal'
        && (node.source.value === './process-inspection.mjs' || node.source.value === './closeout-target-use.mjs')) {
        exports.add('*');
      }
    },
  });
  return { imports, exports };
}

test('ANTI-REGRESSION: coordinator and closeout-cleanup route process and target-use inspection through shared modules', () => { // new behaviour
  const SHARED_PARSERS = ['classifyLsofStderr', 'parseLsof', 'parsePs', 'pathRelation'];

  const coordinator = moduleBindings(readFileSync('scripts/lib/coordinator.mjs', 'utf8'), 'scripts/lib/coordinator.mjs');
  const coordinatorProcessImports = coordinator.imports.get('./process-inspection.mjs') ?? new Set();
  for (const name of SHARED_PARSERS) {
    assert.ok(
      coordinatorProcessImports.has(name),
      `scripts/lib/coordinator.mjs must import ${name} from ./process-inspection.mjs`,
    );
  }
  const coordinatorCleanupImports = coordinator.imports.get('./closeout-cleanup.mjs') ?? new Set();
  assert.ok(
    !coordinatorCleanupImports.has('*'),
    'scripts/lib/coordinator.mjs must not namespace-import ./closeout-cleanup.mjs',
  );
  for (const name of SHARED_PARSERS) {
    assert.ok(
      !coordinatorCleanupImports.has(name),
      `scripts/lib/coordinator.mjs must not import ${name} from ./closeout-cleanup.mjs`,
    );
  }

  const cleanup = moduleBindings(readFileSync('scripts/lib/closeout-cleanup.mjs', 'utf8'), 'scripts/lib/closeout-cleanup.mjs');
  assert.ok(
    !cleanup.exports.has('*'),
    'scripts/lib/closeout-cleanup.mjs must not wildcard re-export ./process-inspection.mjs or ./closeout-target-use.mjs',
  );
  for (const name of SHARED_PARSERS) {
    assert.ok(
      !cleanup.exports.has(name),
      `scripts/lib/closeout-cleanup.mjs must not export ${name}`,
    );
  }

  const cleanupTargetUseImports = cleanup.imports.get('./closeout-target-use.mjs') ?? new Set();
  for (const name of ['inspectTargetUse', 'readMountPoints', 'findMountAtOrBelow']) {
    assert.ok(
      cleanupTargetUseImports.has(name),
      `scripts/lib/closeout-cleanup.mjs must import ${name} from ./closeout-target-use.mjs`,
    );
  }
});

// A `git ls-files --eol -z` record: the eol fields, one tab, then the path verbatim, which may hold tabs itself.
function parseEolRecord(record) {
  const tab = record.indexOf('\t');
  return { index: record.slice(0, tab).trim().split(/\s+/)[0], path: record.slice(tab + 1) };
}

test('the account identifier scan reads a tracked path that holds a tab', () => {
  assert.deepEqual(parseEolRecord('i/lf    w/lf    attr/                 \tdocs/café\tnotes.md'), { index: 'i/lf', path: 'docs/café\tnotes.md' });
});

test('ANTI-REGRESSION: no tracked file holds Fabraik\'s hosting account identifier', () => {
  const ACCOUNT_DIGEST = '1846663295dae09e7553312002c58349c98c6d9a17019d37e13eec965ce629e9';
  const hits = [];
  let scanned = 0;
  // -z prints paths verbatim; without it git quotes non-ASCII names and readFileSync cannot open them.
  for (const row of execFileSync('git', ['ls-files', '--eol', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean)) {
    const { index, path } = parseEolRecord(row);
    if (index === 'i/-text') continue;
    scanned += 1;
    readFileSync(path, 'utf8').split('\n').forEach((line, index) => {
      for (const run of line.matchAll(/(?<![0-9a-f])[0-9a-f]{32}(?![0-9a-f])/g)) {
        if (createHash('sha256').update(run[0]).digest('hex') === ACCOUNT_DIGEST) hits.push(`${path}:${index + 1}`);
      }
    });
  }
  assert.ok(scanned > 0, 'the identifier scan read no file, so it proves nothing');
  assert.deepEqual(hits, [], 'no tracked file may hold the hosting account identifier');
});

test('the settings file reference lists every key the settings check accepts, once each, in its Keys table', () => {
  const tree = fromMarkdown(readFileSync('docs/INSTALL-SETTINGS-REFERENCE.md', 'utf8'), {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  });
  const keysAt = tree.children.findIndex((node) => node.type === 'heading' && node.depth === 2
    && node.children.length === 1 && node.children[0].type === 'text' && node.children[0].value === 'Keys');
  assert.notEqual(keysAt, -1, 'the page has no "## Keys" heading');
  const after = tree.children.slice(keysAt + 1);
  const sectionEnd = after.findIndex((node) => node.type === 'heading' && node.depth <= 2);
  const table = (sectionEnd === -1 ? after : after.slice(0, sectionEnd)).find((node) => node.type === 'table');
  assert.ok(table, 'no table follows the "## Keys" heading before the next section');
  const listed = table.children.slice(1).map((row, index) => {
    const keys = row.children[0].children.flatMap((node) => (node.type === 'inlineCode' ? [node.value] : []));
    assert.equal(keys.length, 1, `Keys table row ${index + 1}, below the header, must hold exactly one inline-code key in its first cell; it holds ${keys.length}: ${keys.join(', ') || 'none'}`);
    return keys[0];
  });
  assert.deepEqual([...listed].sort(), [...SETTINGS_KEYS].sort());
});

// new behaviour
test("the testing strategy's convergence block names exactly the convergence table's commands", async () => {
  const strategy = readFileSync('docs/TESTING-STRATEGY.md', 'utf8');
  const tree = fromMarkdown(strategy, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
  const sectionAt = tree.children.findIndex((node) => node.type === 'heading' && node.depth === 2
    && node.children[0]?.type === 'text' && node.children[0].value.startsWith('6. '));
  assert.notEqual(sectionAt, -1, 'the strategy has no "## 6." section');
  const after = tree.children.slice(sectionAt + 1);
  const sectionEnd = after.findIndex((node) => node.type === 'heading' && node.depth <= 2);
  const section = sectionEnd === -1 ? after : after.slice(0, sectionEnd);
  const [table] = section.flatMap((node) => (node.type === 'table' && node.children[0].children[0].children
    .some((cell) => cell.type === 'text' && cell.value === 'Convergence check') ? [node] : []));
  assert.ok(table, 'section 6 has no "Convergence check" table');
  const commands = table.children.slice(1).map((row) => row.children[0].children.find((node) => node.type === 'inlineCode')?.value);

  const convergenceBlocks = (nodes) => nodes.flatMap((node) => (node.type === 'code' && node.lang === 'json'
    && node.meta === 'title="Convergence paths"' ? [node] : []));
  assert.equal(convergenceBlocks(tree.children).length, 1, 'the strategy must hold exactly one `json title="Convergence paths"` block');
  const [block] = convergenceBlocks(section);
  assert.ok(block, 'the convergence block must sit in section 6 with its table');
  assert.deepEqual(JSON.parse(block.value).map(({ argv }) => argv).sort(), commands.map((command) => command?.split(' ')).sort());

  // Imported at run time, through unknown, so the type check passes before the export exists.
  const { owedConvergenceChecks } = /** @type {{ owedConvergenceChecks: (strategy: string, changedPaths: string[]) => { checks: { argv: string[], owed: boolean }[] } }} */ (
    /** @type {unknown} */ (await import('./job-evidence.mjs')));
  const owes = (path) => Object.fromEntries(owedConvergenceChecks(strategy, [path]).checks.map(({ argv, owed }) => [argv.join(' '), owed]));
  assert.equal(owes('src/.githooks/pre-push')['npm run lint'], true, 'a source hook owes lint despite the src/ exclusion');
  assert.equal(owes('src/docs-site/src/css/custom.css')['npm run lint:docs'], true, 'a site source owes the documentation lint');
  const skill = owes('.agents/skills/tdd/SKILL.md');
  assert.equal(skill['npm run lint:docs'], true, 'a skill page owes the documentation lint');
  assert.equal(skill['npm run lint'], false, 'a skill page does not owe lint');
});

// new behaviour
test('the convergence block owes only the documentation lint for a change made only of Markdown release notes', async () => {
  const strategy = readFileSync('docs/TESTING-STRATEGY.md', 'utf8');
  // Typed as the checks result alone: this strategy's block always reads, so the unavailable form never comes back.
  const { owedConvergenceChecks } = /** @type {{ owedConvergenceChecks: (strategy: string, changedPaths: string[], route: string) => { checks: { argv: string[], owed: boolean }[] } }} */ (
    /** @type {unknown} */ (await import('./job-evidence.mjs')));
  const owes = (paths, route) => Object.fromEntries(owedConvergenceChecks(strategy, paths, route).checks
    .filter(({ argv }) => ['lint', 'test:scripts', 'lint:docs'].includes(argv[2])).map(({ argv, owed }) => [argv.join(' '), owed]));
  assert.deepEqual(owes(['docs/releases/v9.9.9.md'], 'release-notes'),
    { 'npm run lint': false, 'npm run test:scripts': false, 'npm run lint:docs': true }, 'a Markdown note owes only the documentation lint');
  assert.deepEqual(owes(['docs/releases/v9.9.9.md', 'docs/releases/draft.txt'], 'release-notes'),
    { 'npm run lint': true, 'npm run test:scripts': true, 'npm run lint:docs': true }, 'a text note keeps every check');
  assert.deepEqual(owes(['docs/releases/v9.9.9.md', 'docs/note.md'], 'inert'),
    { 'npm run lint': false, 'npm run test:scripts': true, 'npm run lint:docs': true }, 'an inert change keeps its inert keys');
});

// new behaviour
test('the convergence block owes lint for every path lint can read', async () => {
  const strategy = readFileSync('docs/TESTING-STRATEGY.md', 'utf8');
  // Imported at run time, through unknown, so the type check passes before the export exists.
  const { owedConvergenceChecks } = /** @type {{ owedConvergenceChecks: (strategy: string, changedPaths: string[]) => { checks: { argv: string[], owed: boolean }[] } }} */ (
    /** @type {unknown} */ (await import('./job-evidence.mjs')));
  const lintOwed = (path) => owedConvergenceChecks(strategy, [path]).checks.find(({ argv }) => argv.join(' ') === 'npm run lint')?.owed;
  for (const path of ['src/some-hook', '.github/ci-runner/windows/provision.PS1', 'docs/tool.sh', '.agents/x.ps1']) {
    assert.equal(lintOwed(path), true, `${path} is readable by lint and owes it`);
  }
  for (const path of ['docs/X.md', 'src/.codex/agents/reviewer.toml']) {
    assert.equal(lintOwed(path), false, `${path} alone does not owe lint`);
  }
});

// new behaviour
test('the Pull request carry block voids the carry on the receipt writer, the evidence reader, the review runner and every module the writer and reader import', () => {
  const strategy = readFileSync('docs/TESTING-STRATEGY.md', 'utf8');
  const tree = fromMarkdown(strategy, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
  const blocks = tree.children.flatMap((node) => (node.type === 'code' && node.lang === 'json' && node.meta === 'title="Pull request carry"' ? [node] : []));
  assert.equal(blocks.length, 1, 'the strategy must hold exactly one `json title="Pull request carry"` block');
  const entry = JSON.parse(blocks[0].value).find(({ argv }) => argv.join(' ') === 'npm run test:scripts');
  assert.ok(entry, 'the block has an entry for npm run test:scripts');

  const importsOf = (file) => relativeSpecifiers(readFileSync(file, 'utf8'), file, { dynamic: false }).map((specifier) => posix.join(posix.dirname(file), specifier));
  const modules = ['scripts/run-log.mjs', 'scripts/lib/job-evidence.mjs'];
  const named = [...modules.flatMap(importsOf), ...modules, 'scripts/job-evidence.mjs', 'scripts/review-pair.mjs', 'scripts/lib/review-pair.mjs'];
  const expected = [...new Set(named.flatMap((path) => [path, `src/${path}`]))].filter((path) => existsSync(path));
  const { prefixes = [], paths = [] } = entry.voidedBy;
  const unmatched = expected.filter((path) => !paths.includes(path) && !prefixes.some((prefix) => path.startsWith(prefix)));
  assert.deepEqual(unmatched, [], `voidedBy of npm run test:scripts misses: ${unmatched.join(', ')}`);
});
