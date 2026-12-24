# Web interface pack

## Rules

1. Each view handles every state that applies to it: empty, loading, error and disabled.
2. The interface meets WCAG 2.2 level AA. Focus stays where the user expects it when content
   arrives asynchronously, when a view opens and when the user goes Back.
3. Interface work is verified visually, as `.agents/skills/resume/references/visual.md` says.
4. The built client bundle is scanned for secrets before it ships.

## Tool config

ESLint: add this object to the flat config your product's own lint command reads, not
`scripts/lib/lint-config.mjs`, which lints only the workflow's scripts, and make that command,
and your type-check command if you have one, cover the interface source and its first-party test
folders, such as `tests/`, `e2e/` and `spec/`. It reports `innerHTML` and `outerHTML`
assignments, `insertAdjacentHTML` calls, `dangerouslySetInnerHTML` and a hex colour string given
to a property, attribute or variable whose name names a colour, such as `color`, `fill` or
`borderTop`. It misses computed property access, template literals, a hex string anywhere else,
and `rgb()`, `hsl()` or named colours. For `.ts` and `.tsx`
files, add their patterns and set `languageOptions.parser` to `@typescript-eslint/parser`.
Where your config already sets `no-restricted-syntax` for these files, add the four selectors to
that rule's list instead, since a later object replaces the rule's options.

```js
{
  files: ['**/*.{js,jsx}'],
  languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
  rules: {
    'no-restricted-syntax': ['error',
      { selector: 'AssignmentExpression > MemberExpression.left[property.name=/^(innerHTML|outerHTML)$/]', message: 'Build nodes or set text; raw HTML is unsafe.' },
      { selector: 'CallExpression[callee.property.name="insertAdjacentHTML"]', message: 'Build nodes or set text; raw HTML is unsafe.' },
      { selector: 'JSXAttribute[name.name="dangerouslySetInnerHTML"]', message: 'Render through components; raw HTML is unsafe.' },
      { selector: ':matches(Property[key.name=/colou?r|background|fill|stroke|border|shadow|outline/i], Property[key.value=/colou?r|background|fill|stroke|border|shadow|outline/i], JSXAttribute[name.name=/colou?r|background|fill|stroke|border|shadow|outline/i], VariableDeclarator[id.name=/colou?r|background|fill|stroke|border|shadow|outline/i]) > Literal[value=/^#([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/]', message: 'Use a design-system token, not a raw colour.' },
    ],
  },
}
```

`playwright.config.ts`: a non-UTC time zone and reduced motion, so runs are deterministic.

```ts
import { defineConfig } from '@playwright/test';

export default defineConfig({
  use: { timezoneId: 'Pacific/Auckland', reducedMotion: 'reduce' },
});
```
