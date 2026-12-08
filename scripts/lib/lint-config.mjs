// The Node lint rules and the workflow-script block of the ESLint config, kept apart so the file is also a
// configuration by itself (`eslint --config scripts/lib/lint-config.mjs`) that never reads the repository's own.
import js from '@eslint/js';
import globals from 'globals';

export const rules = {
  ...js.configs.recommended.rules,

  // `catch {}` is used deliberately throughout to swallow expected errors.
  'no-empty': ['error', { allowEmptyCatch: true }],

  // Too noisy for this codebase's defensive "init then assign in branches"
  // style (`let x = null; if (...) x = ...`) — more false alarms than bugs.
  'no-useless-assignment': 'off',

  // These are standalone programs, so an unused first-party variable is a real defect and blocks.
  'no-unused-vars': ['error', {
    caughtErrors: 'none',
    argsIgnorePattern: '^_',
    varsIgnorePattern: '^_',
    // `({ linkProblem, ...correction }) => correction` strips a property on purpose.
    ignoreRestSiblings: true,
  }],

  // Existing `throw` sites drop the caught error; rewrapping them is its own campaign,
  // not this correctness gate.
  'preserve-caught-error': 'off',

  // Matchers for aligned CLI output legitimately contain literal runs of spaces.
  'no-regex-spaces': 'off',
};

export const workflowBlock = {
  files: [
    'scripts/**/*.mjs',
    '.claude/hooks/**/*.mjs',
    '.codex/hooks/**/*.mjs',
    '.agents/herdr/**/*.mjs',
  ],
  languageOptions: {
    ecmaVersion: 'latest',
    sourceType: 'module',
    globals: { ...globals.node },
  },
  rules,
};

// Plain realpath keeps a Windows 8.3 short name, so production scripts may not call it unreviewed.
// Known limit: a computed name built at run time is not read.
export const realpathBlock = {
  files: workflowBlock.files,
  ignores: [
    '**/*.test.mjs',
    'scripts/integration/**',
    'scripts/lib/board-toolkit-copy.mjs',
    'scripts/lib/coordinator-fixtures.mjs',
    'scripts/lib/pre-approved-fixture.mjs',
    // plain realpath: trust, both sides of its one comparison derive from the same Git-derived store path; a pinned contract, so the exemption cannot sit inline
    'scripts/lib/workflow-pin.mjs',
  ],
  rules: {
    'no-restricted-syntax': [
      'error',
      ...[
        "Identifier[name='realpathSync']:not(ImportSpecifier > Identifier, Property > Identifier.key, MemberExpression > Identifier.property, MemberExpression[property.name='native'] > Identifier.object)",
        "MemberExpression[computed=false][property.name=/^realpath(Sync)?$/]:not(MemberExpression[property.name='native'] > MemberExpression.object)",
        "MemberExpression[computed=true][property.value=/^realpath(Sync)?$/]:not(MemberExpression[property.name='native'] > MemberExpression.object)",
        "ImportDeclaration[source.value=/^(node:)?fs(.promises)?$/] > ImportSpecifier[imported.name='realpath']",
        "ImportDeclaration[source.value=/^(node:)?fs(.promises)?$/] > ImportSpecifier[imported.name='realpathSync'][local.name!='realpathSync']",
        'ObjectPattern > Property[key.name=/^realpath(Sync)?$/]',
        'ObjectPattern > Property[key.value=/^realpath(Sync)?$/]',
      ].map((selector) => ({
        selector,
        message:
          'Plain realpath keeps a Windows 8.3 short name: use .native or a long-path resolver, or exempt the call with "// eslint-disable-next-line no-restricted-syntax -- plain realpath: <class>, <reason>", where <class> is trust, entry, uncompared, not-windows, herdr-folder or fallback.',
      })),
    ],
  },
};

export default [workflowBlock, realpathBlock];
