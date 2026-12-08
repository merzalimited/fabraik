// ESLint rule `fabraik/jsdoc-any-reason`: an explicit `any` in a JSDoc type is reported unless its
// source line carries `any because <reason>`. TypeScript's own parser reads the JSDoc types.
import path from 'node:path';
import { SyntaxKind } from 'typescript/unstable/ast';
import { createVirtualFileSystem } from 'typescript/unstable/fs';
import { API } from 'typescript/unstable/sync';

const TS_DIRECTIVE = /^@ts-(check|nocheck)(?![a-z-])/i;
const REASON = /\bany because \S/;
const ROOT = '/fabraik-jsdoc-any';
const CONFIG = `${ROOT}/tsconfig.json`;
const STRING_KINDS = new Set([
  SyntaxKind.StringLiteral,
  SyntaxKind.NoSubstitutionTemplateLiteral,
  SyntaxKind.TemplateLiteralType,
]);

// One TypeScript server per ESLint process, started on the first file that needs it; TypeScript stops it on exit.
// Each file is a fresh virtual name, because a reused name returns the stale tree.
let session;
let fileCount = 0;

function sourceFileOf(snapshot, name) {
  try {
    return snapshot.getProject(CONFIG).program.getSourceFile(name);
  } finally {
    snapshot.dispose();
  }
}

function parse(text, extension) {
  const name = `${ROOT}/f${fileCount++}${extension}`;
  if (!session) {
    const config = { compilerOptions: { allowJs: true, noLib: true, noResolve: true, types: [] }, include: ['*'] };
    const fs = createVirtualFileSystem({ [CONFIG]: JSON.stringify(config), [name]: text });
    session = { api: new API({ fs }), fs, name };
    return sourceFileOf(session.api.updateSnapshot({ openProjects: [CONFIG] }), name);
  }
  const { api, fs, name: previous } = session;
  fs.writeFile(name, text);
  fs.removeFile(previous);
  session.name = name;
  return sourceFileOf(api.updateSnapshot({ fileChanges: { created: [name], deleted: [previous] } }), name);
}

// The start of every `any` keyword, and the range of every string, that TypeScript reads inside a JSDoc comment of `text`.
function jsdocTypes(text, extension) {
  const anys = [];
  const strings = [];
  const seen = new Set();
  function walk(node, inDoc) {
    if (inDoc && node.kind === SyntaxKind.AnyKeyword) anys.push(node.end - 3);
    if (inDoc && STRING_KINDS.has(node.kind)) strings.push([node.getStart(), node.end]);
    for (const doc of node.jsDoc ?? []) {
      if (seen.has(doc.pos)) continue;
      seen.add(doc.pos);
      walk(doc, true);
    }
    node.forEachChild((child) => walk(child, inDoc));
  }
  walk(parse(text, extension), false);
  return { anys, strings };
}

// TypeScript lets the last `//` or `///` `@ts-check` or `@ts-nocheck`, in any letter case, before the first token decide;
// this returns that comment when it is a `@ts-nocheck`, and `undefined` otherwise.
function noCheckDirective(sourceCode) {
  const firstToken = sourceCode.ast.tokens[0]?.range[0] ?? Infinity;
  let deciding;
  for (const comment of sourceCode.getAllComments()) {
    if (comment.type !== 'Line' || comment.range[0] > firstToken) continue;
    const directive = TS_DIRECTIVE.exec(comment.value.replace(/^\//, '').trimStart());
    if (directive) deciding = directive[1].toLowerCase() === 'nocheck' ? comment : undefined;
  }
  return deciding;
}

export default {
  meta: {
    type: 'problem',
    docs: {
      description: 'Require a same-line reason for an explicit `any` in a JSDoc type, and refuse a `@ts-nocheck` directive',
    },
    schema: [],
    messages: {
      explicitAny:
        'Explicit `any` in a JSDoc type: use a specific type or `unknown`, or add `any because <reason>` on this line.',
      noCheck:
        'A `@ts-nocheck` directive turns off the type check every first-party file takes: remove it and fix the type errors.',
    },
  },
  create(context) {
    const { sourceCode } = context;
    const comments = sourceCode.getAllComments();

    return {
      Program() {
        const directive = noCheckDirective(sourceCode);
        if (directive) context.report({ loc: directive.loc, messageId: 'noCheck' });
        const { anys, strings } = jsdocTypes(sourceCode.text, path.extname(context.filename));
        // A string in a type, or an apostrophe in the prose after one, is never a reason.
        let masked = sourceCode.text;
        for (const [start, end] of strings) {
          masked = masked.slice(0, start) + masked.slice(start, end).replace(/[^\n]/g, ' ') + masked.slice(end);
        }

        // The comment text on one source line; code outside comments never counts as a reason.
        function commentTextOnLine(lineNumber) {
          const lineStart = sourceCode.getIndexFromLoc({ line: lineNumber, column: 0 });
          const lineEnd = lineStart + sourceCode.lines[lineNumber - 1].length;
          const parts = [];
          for (const comment of comments) {
            const from = Math.max(comment.range[0] + 2, lineStart);
            const to = Math.min(comment.type === 'Block' ? comment.range[1] - 2 : comment.range[1], lineEnd);
            if (from < to) parts.push(masked.slice(from, to));
          }
          return parts.join('\n');
        }

        for (const index of anys) {
          const loc = sourceCode.getLocFromIndex(index);
          if (REASON.test(commentTextOnLine(loc.line))) continue;
          context.report({ loc, messageId: 'explicitAny' });
        }
      },
    };
  },
};
