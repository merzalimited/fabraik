# TypeScript pack

## Rules

1. Optional legacy ratchet: where existing code cannot take the `tsconfig.json` settings below at
   once, a second `tsconfig` holding them extends the main one and lists in `include` only the
   folders already migrated, each once every file it imports passes too; a folder joins that list
   and never leaves it.
2. No explicit `any`, in type assertions included: use a specific type where the shape is known,
   and treat untyped input as `unknown`, narrowed by runtime checks before use. Where a TypeScript
   limitation or a required third-party type leaves no sound alternative, keep the exception at
   the smallest site with a one-line reason, and keep `any` from reaching callers.

## Tool config

`tsconfig.json`: strict, plus the two checks `strict` leaves off. `include` names the product
source and every first-party test folder, such as `tests/`, `e2e/` and `spec/`; put your own
folders there. A build that must leave tests out uses a second `tsconfig`.

```json
{
  "compilerOptions": {
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true
  },
  "include": ["src", "tests", "e2e", "spec"]
}
```

ESLint: in the flat config your product's own lint command reads, not
`scripts/lib/lint-config.mjs`, a disable comment that no longer disables anything is an error.
Your lint command reads the same folders; list only those that exist, since ESLint stops on a
missing one.

```js
{ linterOptions: { reportUnusedDisableDirectives: 'error' } }
```

`.npmrc`: npm runs no lifecycle script on install, a dependency's or this repository's own.
`npm run` still runs a named script, so after `npm ci` on a fresh clone, run `npm run prepare`
to turn the Git hooks on.

```ini
ignore-scripts=true
```
