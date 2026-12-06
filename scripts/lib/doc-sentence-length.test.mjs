import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { gitEnvironment } from './factory-sync.mjs';

const ROOT = resolve(import.meta.dirname, '../..');
const WITHIN_LIMIT = 'The guide shows how to review the report and update the project record before you share the final copy with the rest of the team.';
const BASELINE_WRAPPED = 'The handbook explains how to check each entry in the weekly report\nbefore you publish the final version for the people who support the entire project.';
const NEW_WRAPPED = 'The guide shows how to review the report and update the project record\nbefore you share the final copy with the rest of the whole team.';

test('docs lint rejects newly introduced over-limit prose', (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'doc-sentence-length-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const write = (rel, content) => {
    const file = join(root, rel);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  };
  const env = {
    ...gitEnvironment(),
    GIT_CONFIG_GLOBAL: join(root, '.git', 'no-global-config'),
    GIT_CONFIG_NOSYSTEM: '1',
    npm_config_ignore_scripts: 'false',
    npm_config_logs_dir: join(root, '.git', 'npm-logs'),
    npm_config_update_notifier: 'false',
  };
  const git = (...args) => execFileSync('git', args, { cwd: root, env });
  const commit = (message) => git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', message);
  // A Windows shell starts npm.cmd. The command and both arguments are fixed.
  const lintDocs = () => spawnSync('npm', ['run', 'lint:docs'], {
    cwd: root, env, encoding: 'utf8', shell: process.platform === 'win32',
  });

  cpSync(join(ROOT, 'package.json'), join(root, 'package.json'));
  cpSync(join(ROOT, 'scripts'), join(root, 'scripts'), {
    recursive: true,
    filter(source) {
      const rel = relative(ROOT, source).split(sep).join('/');
      return rel === 'scripts' || rel === 'scripts/lib' ||
        /^scripts\/(?:lib\/)?(?:doc-[^.]+|runtimes)\.mjs$/.test(rel) ||
        /^scripts\/lib\/(?:docs-route|check-agents|seat-settings)\.mjs$/.test(rel);
    },
  });
  symlinkSync(realpathSync(join(ROOT, 'node_modules')), join(root, 'node_modules'),
    process.platform === 'win32' ? 'junction' : 'dir');
  write('.gitignore', '/node_modules\n');
  // The original linter requires a tracked file in each of its scan sets.
  write('CLAUDE.md', 'The fixture manual.\n');
  write('.agents/skills/seed/SKILL.md', 'The fixture skill.\n');

  const baseline = BASELINE_WRAPPED.replace('\n', ' ');
  const guide = `# Guide\n\n${baseline}\n`;
  write('docs/guide.md', guide);
  write('docs/reflow.md', `${baseline}\n`);
  git('init', '-q', '--template=');
  git('add', '.');
  commit('Documentation baseline');

  write('docs/guide.md', `${guide}\n${WITHIN_LIMIT}\n`);
  write('docs/reflow.md', `${BASELINE_WRAPPED}\n`);
  write('docs/exempt.md', [
    '---yaml',
    `description: ${baseline}`,
    '', // Keep the closing delimiter from turning the prose into a Markdown heading.
    '---',
    '',
    `# ${baseline}`,
    '',
    '```text',
    baseline,
    '```',
    '',
    '| Notes |',
    '| --- |',
    `| ${baseline} |`,
    '',
    `Source: ${baseline}`,
    '',
    `Sources: ${baseline}`,
    '',
  ].join('\n'));
  write('docs/inline-clean.md', 'The maintainer checks each row in the report and sends the signed copy today. ' +
    '`npm run lint` checks links in every page before the team posts the finished guide.\n');
  write('docs/CODING-STANDARDS.md', `${baseline}\n`);
  write('docs/releases/v1.0.0.md', `${baseline}\n`);

  const clean = lintDocs();

  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  appendFileSync(join(root, 'docs/guide.md'), `\n${BASELINE_WRAPPED}\n`);
  git('add', 'docs/guide.md');
  commit('Duplicate a guide paragraph');
  write('docs/new.md', `---\ntitle: New guide\n\n---\n\n# New guide\n\n${NEW_WRAPPED}\n`);
  write('docs/inline-long.md', 'Before you update the production service, run `printf "Ready!"` ' +
    'from the project directory and wait for the final notice before you tell the release team to proceed.\n');

  const overLimit = lintDocs();
  assert.ifError(clean.error);
  assert.ifError(overLimit.error);
  const diagnostics = overLimit.stderr.split(/\r?\n/)
    .filter((line) => /^[^:]+\.md:\d+\b/.test(line))
    .map((line) => line.replace(/^([^:]+\.md:\d+: sentence has \d+ words \(maximum \d+\):).*$/, '$1'))
    .sort();
  assert.deepEqual({
    clean: { status: clean.status, stderr: clean.stderr },
    overLimit: { status: overLimit.status, diagnostics },
  }, {
    clean: { status: 0, stderr: '' },
    overLimit: {
      status: 1,
      diagnostics: [
        'docs/guide.md:7: sentence has 26 words (maximum 25):',
        'docs/inline-long.md:1: sentence has 27 words (maximum 25):',
        'docs/new.md:8: sentence has 26 words (maximum 25):',
      ],
    },
  }, `Clean lint (exit ${clean.status}):\n${clean.stdout}${clean.stderr}\n` +
    `Over-limit lint (exit ${overLimit.status}):\n${overLimit.stdout}${overLimit.stderr}`);
});
