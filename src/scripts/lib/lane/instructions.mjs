// instructions.mjs — the instruction graph: which paths an instruction file reaches by a link, an import or a named
// path, transitively, and the chain that reaches each. Prose an instruction reaches is never `document`.
//
//   instructionSet({ paths, readText, manifestPaths, policy })   a Map from folded path to its chain of paths
//
// `paths` is the tree's paths, `readText(path)` a file's text or null, `manifestPaths` the manifest's entries and
// `policy` a parsed policy. The roots are fixed and no policy entry removes one. Edges come from Markdown and text
// files in the set, and from a workflow, YAML or TOML root by its path tokens; never from code, tests or JSON. A
// target missing from the tree still enters the set. The returned Map carries `tooLarge`, the paths of instruction
// files over 1 MiB that were not read: a caller escalates every prose path when it is not empty.

const MAX_TEXT_BYTES = 1024 * 1024;
const LOADER_NAMES = new Set(['agents.md', 'agents.override.md', 'claude.md', 'claude.local.md', 'gemini.md', 'skill.md']);
const TESTING_STRATEGY = 'docs/testing-strategy.md';
const INDEX = 'docs/readme.md';
const SKIPPED_KINDS = new Set(['explanation', 'record']);
const PROSE = /\.(?:md|txt)$/;
const CONFIGURATION = /\.(?:ya?ml|toml)$/;
const SCHEME = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

// An angle-bracket destination is read whole to its closing `>`, so it may hold a space.
const INLINE_LINK = /\]\(\s*(?:<([^<>\n]+)>|<?([^\s)>]+))/g;
const DEFINITION = /^ {0,3}\[[^\]]+\]:\s*(?:<([^<>\n]+)>|<?(\S+?)>?(?:\s|$))/gm;
const IMPORT = /(?:^|\s)@([^\s`]+)/g;
// eslint-disable-next-line no-useless-escape -- the bracket class lists the delimiters a path token stops at
const TOKEN = /[^\s`()<>\[\]"'|,;]+\.(?:md|txt)(?![A-Za-z0-9_])/gi;

const fold = (path) => path.normalize('NFC').toLowerCase();
const SOURCE_PREFIX = 'src/';

function isRoot(folded, { manifest, policy }) {
  const segments = folded.split('/');
  const stripped = folded.startsWith(SOURCE_PREFIX) ? folded.slice(SOURCE_PREFIX.length) : folded;
  return (
    segments.some((segment) => segment.startsWith('.')) ||
    LOADER_NAMES.has(segments[segments.length - 1]) ||
    stripped === TESTING_STRATEGY ||
    manifest.has(folded) ||
    policy.instructionRoots.some((location) => (location.endsWith('/') ? folded.startsWith(fold(location)) : folded === fold(location)))
  );
}

// The text of the index with its explanation and record rows removed: such a row adds no edge.
function indexText(text) {
  let kindColumn = -1;
  return text
    .split('\n')
    .filter((line) => {
      if (!line.trimStart().startsWith('|')) {
        kindColumn = -1;
        return true;
      }
      const cells = line.trim().replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim().toLowerCase());
      if (cells.includes('kind')) kindColumn = cells.indexOf('kind');
      return kindColumn < 0 || !SKIPPED_KINDS.has(cells[kindColumn]);
    })
    .join('\n');
}

// Every path-like target a text names, before resolution.
function targets(text, configuration) {
  const found = new Set();
  const patterns = configuration ? [TOKEN] : [INLINE_LINK, DEFINITION, IMPORT, TOKEN];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) found.add((match[1] ?? match[2] ?? match[0]).replace(/^@/, ''));
  }
  return [...found].filter((target) => !SCHEME.test(target));
}

// The paths a target resolves to from a file's folder and from the repository root, with its anchor and query dropped.
function resolve(target, folder) {
  const bare = target.replace(/[#?].*$/, '');
  if (bare === '') return [];
  const forms = [bare];
  try {
    const decoded = decodeURIComponent(bare);
    if (decoded !== bare) forms.push(decoded);
  } catch {
    // an undecodable target is read as written
  }
  const resolved = new Set();
  for (const form of forms) {
    for (const base of form.startsWith('/') ? [[]] : [folder, []]) {
      const segments = [...base];
      for (const segment of form.split('/')) {
        if (segment === '..') segments.pop();
        else if (segment !== '' && segment !== '.') segments.push(segment);
      }
      if (segments.length > 0) resolved.add(segments.join('/'));
    }
  }
  return [...resolved];
}

/**
 * @param {{ paths: string[], readText: (path: string) => string | null, manifestPaths: string[], policy: { instructionRoots: string[], citations: { from: string, to: string }[] } }} input
 * @returns {Map<string, string[]> & { tooLarge: string[] }}
 */
export function instructionSet({ paths, readText, manifestPaths, policy }) {
  const manifest = new Set(manifestPaths.map(fold));
  const cited = new Set(policy.citations.map(({ from, to }) => JSON.stringify([fold(from), fold(to)])));
  const shown = new Map(paths.map((path) => [fold(path), path]));
  /** @type {Map<string, { path: string, parent: string | null, root: boolean }>} */
  const reached = new Map();
  const queue = [];
  const reach = (path, parent, root) => {
    const folded = fold(path);
    if (reached.has(folded)) return;
    reached.set(folded, { path: shown.get(folded) ?? path, parent, root });
    queue.push(folded);
  };
  for (const path of [...paths, ...manifestPaths]) if (isRoot(fold(path), { manifest, policy })) reach(path, null, true);
  for (const location of policy.instructionRoots) if (!location.endsWith('/')) reach(location, null, true);

  const tooLarge = [];
  for (let index = 0; index < queue.length; index += 1) {
    const folded = queue[index];
    const { path, root } = /** @type {{ path: string, root: boolean }} */ (reached.get(folded));
    const configuration = root && CONFIGURATION.test(folded);
    if (!configuration && !PROSE.test(folded)) continue;
    const text = readText(path);
    if (text === null) continue;
    if (Buffer.byteLength(text) > MAX_TEXT_BYTES) {
      tooLarge.push(path);
      continue;
    }
    const folder = path.split('/').slice(0, -1);
    for (const target of targets(folded === INDEX ? indexText(text) : text, configuration)) {
      for (const resolved of resolve(target, folder)) {
        if (!cited.has(JSON.stringify([folded, fold(resolved)]))) reach(resolved, folded, false);
      }
    }
  }

  const chains = new Map();
  for (const folded of reached.keys()) {
    const chain = [];
    /** @type {string | null} */
    let step = folded;
    while (step !== null) {
      const { path, parent } = /** @type {{ path: string, parent: string | null }} */ (reached.get(step));
      chain.unshift(path);
      step = parent;
    }
    chains.set(folded, chain);
  }
  return Object.assign(chains, { tooLarge });
}
