// doc-sentence-length.mjs: apply Fabraik's prose limit to new or reworded sentences.
// A per-file baseline keeps historical prose from blocking unrelated documentation edits.

import { spawnSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';
import { docsRouteRefusals } from './lib/docs-route.mjs';

const MAX_WORDS = 25;
const ROOT_DOCUMENTS = new Set(['README.md', 'GLOSSARY.md']);
const SENTENCES = new Intl.Segmenter('en', { granularity: 'sentence' });
const WORDS = new Intl.Segmenter('en', { granularity: 'word' });
const MARKDOWN = { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] };

function git(args, missingStatus = 0) {
  const result = spawnSync('git', args, { encoding: 'utf8' });
  if (result.status === 0 || result.status === missingStatus) return result;
  const cause = result.error?.message || result.stderr.trim() || result.signal || 'exit ' + result.status;
  throw new Error('git ' + args.join(' ') + ' failed: ' + cause);
}

function baselineCommit() {
  const ref = 'refs/remotes/origin/main';
  // Existence and resolution are separate so a broken remote ref cannot trigger the HEAD fallback.
  const { status } = git(['show-ref', '--exists', ref], 2);
  return status === 2
    ? git(['rev-parse', '--verify', 'HEAD^{commit}']).stdout.trim()
    : git(['merge-base', 'HEAD', ref]).stdout.trim();
}

function candidatePaths(base) {
  const changed = git(['diff', '--name-only', '-z', '--no-renames', '--diff-filter=d', base, '--']).stdout;
  const untracked = git(['ls-files', '--others', '--exclude-standard', '-z']).stdout;
  const candidates = [...new Set([...changed.split('\0'), ...untracked.split('\0')])].filter((path) =>
    ROOT_DOCUMENTS.has(path) || (
      path.startsWith('docs/') && path.toLowerCase().endsWith('.md') &&
      !path.startsWith('docs/releases/')
    ));
  const refused = new Set(docsRouteRefusals(candidates, [], () => undefined).map(({ path }) => path));
  return candidates.filter((path) => !refused.has(path)).sort();
}

function baselineText(base, path) {
  const { stdout } = git(['--literal-pathspecs', 'ls-tree', '-z', base, '--', path]);
  const blob = stdout.match(/^100(?:644|755) blob ([0-9a-f]+)\t/)?.[1];
  return blob ? git(['cat-file', 'blob', blob]).stdout : '';
}

/** @returns {Generator<import('mdast').Paragraph>} */
function* paragraphs(node) {
  if (node.type === 'paragraph') yield node;
  else {
    for (const child of node.children ?? []) yield* paragraphs(child);
  }
}

/** @param {import('mdast').PhrasingContent} node */
function inlineText(node, maskCode) {
  if (node.type === 'text') return node.value;
  if (node.type === 'inlineCode') return maskCode ? 'X'.repeat(node.value.length) : node.value;
  if (node.type === 'image' || node.type === 'imageReference') return node.alt ?? '';
  if (node.type === 'break') return ' ';
  return 'children' in node ? node.children.map((child) => inlineText(child, maskCode)).join('') : '';
}

function* longSentences(source) {
  const markdown = source.replace(/\r\n?/g, '\n');
  const frontMatter = markdown.match(/^\uFEFF?---[ \t]*(?:ya?ml[ \t]*)?\n(?:.*\n)*?---[ \t]*(?:\n|$)/i)?.[0] ?? '';
  const lineOffset = frontMatter.split('\n').length - 1;
  const tree = fromMarkdown(markdown.slice(frontMatter.length), MARKDOWN);
  for (const paragraph of paragraphs(tree)) {
    const text = paragraph.children.map((node) => inlineText(node, false)).join('');
    if (/^\s*Sources?:/.test(text)) continue;
    // Mask command punctuation while keeping sentence indices aligned with the visible text.
    const projection = paragraph.children.map((node) => inlineText(node, true)).join('').replace(/\s/g, ' ');
    const { start } = /** @type {import('unist').Position} */ (paragraph.position);
    for (const { index, segment } of SENTENCES.segment(projection)) {
      const sentence = text.slice(index, index + segment.length).replace(/\s+/g, ' ').trim();
      let count = 0;
      for (const word of WORDS.segment(sentence)) {
        if (word.isWordLike) count += 1;
      }
      if (count > MAX_WORDS) yield { sentence, count, line: start.line + lineOffset };
    }
  }
}

function checkFile(base, path) {
  if (!lstatSync(path, { throwIfNoEntry: false })?.isFile()) return;
  const current = readFileSync(path, 'utf8');
  const remaining = new Map();
  for (const { sentence } of longSentences(baselineText(base, path))) {
    remaining.set(sentence, (remaining.get(sentence) ?? 0) + 1);
  }
  for (const { sentence, count, line } of longSentences(current)) {
    const occurrences = remaining.get(sentence) ?? 0;
    if (occurrences > 0) {
      remaining.set(sentence, occurrences - 1);
      continue;
    }
    const excerpt = sentence.length > 100 ? sentence.slice(0, 97) + '...' : sentence;
    console.error(path + ':' + line + ': sentence has ' + count + ' words (maximum ' + MAX_WORDS + '): ' + excerpt);
    process.exitCode = 1;
  }
}

try {
  const base = baselineCommit();
  for (const path of candidatePaths(base)) checkFile(base, path);
} catch (error) {
  console.error('doc-sentence-length: ' + /** @type {Error} */ (error).message);
  process.exitCode = 1;
}
