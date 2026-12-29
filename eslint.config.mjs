// ESLint config for Fabraik's first-party programs: workflow scripts, browser assets, the Herdr queue panel and hook shells
// that gate every Bash and Agent tool call, which the agent platforms spawn from dot-directories
// that read like configuration. It catches mistakes (an undefined name, an unused variable, a
// duplicate key); it is NOT a style enforcer.
//
// Run it with:  npm run lint
import globals from 'globals';
import { rules, workflowBlock, realpathBlock } from './scripts/lib/lint-config.mjs';
import jsdocAnyReason from './scripts/lib/jsdoc-any-rule.mjs';

export default [
  { ignores: ['docs-site/.docusaurus/**'] },
  { ...workflowBlock, files: [...workflowBlock.files, 'fabraik-run.mjs'] },
  {
    plugins: { fabraik: { rules: { 'jsdoc-any-reason': jsdocAnyReason } } },
    rules: { 'fabraik/jsdoc-any-reason': 'error' },
  },
  {
    files: ['docs-site/*.mjs'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.node },
    },
    rules,
  },
  {
    files: ['docs-site/docusaurus.config.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'commonjs',
      globals: { ...globals.node },
    },
    rules,
  },
  {
    files: ['docs-site/src/**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.browser },
    },
    rules,
  },
  // Herdr runs a panel's main.js as an ES module with only these globals (its gpui-kit.d.ts); it has no timers.
  {
    files: ['.agents/herdr/**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        console: 'readonly',
        fetch: 'readonly',
        process: 'readonly',
        window: 'readonly',
        localStorage: 'readonly',
        sessionStorage: 'readonly',
      },
    },
    rules,
  },
  // The shared realpath rule also covers the launcher and the docs-site programs that run in Node.
  { ...realpathBlock, files: [...realpathBlock.files, 'fabraik-run.mjs', 'docs-site/*.mjs', 'docs-site/docusaurus.config.js'] },
];
