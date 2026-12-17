// tracker.mjs — which tracker an install runs, whether it records a card's kind as a native issue
// type, what a card kinds record must hold, and how a card's identity prints and sorts. Pure and free
// of any configuration import, so every tool can share it.
//
// A GitHub card is identified by a positive integer.

// The trackers a release no longer carries, and the one cause every reader of a configured or answered tracker gives
// for them, so a configuration still naming one fails loudly with where to find it.
export const RETIRED_TRACKERS = ['linear', 'jira', 'azure', 'markdown'];
export const RETIRED_TRACKER_CAUSE = "is retired; GitHub Projects is the only supported tracker, and the retired trackers are kept in Fabraik's Git tag archive/multi-tracker-2026-12";

// A configuration without TRACKER is a GitHub install; any other value is refused, so a typo can
// never silently pick another tracker.
export function trackerOf(config) {
  const tracker = config.TRACKER === undefined ? 'github' : config.TRACKER;
  if (RETIRED_TRACKERS.includes(tracker)) {
    throw new Error(`scripts/lib/board-config.mjs: TRACKER ${JSON.stringify(tracker)} ${RETIRED_TRACKER_CAUSE}`);
  }
  if (tracker !== 'github') {
    throw new Error(`scripts/lib/board-config.mjs: TRACKER must be "github"; found ${JSON.stringify(config.TRACKER)}`);
  }
  return tracker;
}

export const KINDS = ['epic', 'feature', 'task', 'bug', 'docs'];

// A configuration without KIND_TYPES keeps its kinds as labels and answers null. One that exports it
// chooses GitHub native issue types, which only a GitHub organisation's repositories have, and is
// otherwise refused, so a misplaced map can never silently fall back to labels. It reads no TRACKER
// value, because a board tool evaluates it as its configuration loads: an unknown or retired value
// is left to the handled refusal trackerOf gives it. The map holds the five kinds, each
// a unique trimmed type name, because a type two kinds shared would make every such card an epic.
export function kindTypesOf(config) {
  const types = config.KIND_TYPES;
  if (types === undefined) return null;
  if (config.BOARD_OWNER_TYPE !== 'organization') {
    throw new Error(`scripts/lib/board-config.mjs: KIND_TYPES chooses GitHub native issue types, which only an organisation's repositories have, but BOARD_OWNER_TYPE is "${config.BOARD_OWNER_TYPE}"; remove KIND_TYPES`);
  }
  const valid = types !== null && typeof types === 'object' && !Array.isArray(types)
    && Object.keys(types).length === KINDS.length
    && KINDS.every((kind) => typeof types[kind] === 'string' && types[kind] !== '' && types[kind] === types[kind].trim())
    && new Set(Object.values(types)).size === KINDS.length;
  if (!valid) {
    throw new Error(`scripts/lib/board-config.mjs: KIND_TYPES must map exactly the kinds ${KINDS.join(', ')} to unique non-empty type names`);
  }
  return types;
}

// A configuration's card kinds in the shape a home records them: its labels, and its types where it chooses them.
export function cardKindsOf(config) {
  const types = kindTypesOf(config);
  return types ? { labels: config.KIND_LABELS, types } : { labels: config.KIND_LABELS };
}

// Why `value` is not a card kinds record, or undefined when it is one: `labels` maps the five kinds to unique non-empty
// strings and `types`, where present, maps them to unique non-empty trimmed names, as board-config.mjs's KIND_LABELS and
// KIND_TYPES do. No name holds a control or format character, since an untrusted repository's names reach the owner's
// terminal and the drafts a retro files.
/** @param {unknown} value @returns {string | undefined} */
export function cardKindsProblem(value) {
  const record = /** @type {{ labels?: unknown, types: Record<string, string> }} */ (value);
  if (record === null || typeof record !== 'object' || Array.isArray(record)) return 'is not an object';
  /** @param {any} map any because the value is unvalidated JSON being checked here */
  const mapsKinds = (map) => map !== null && typeof map === 'object' && !Array.isArray(map)
    && Object.keys(map).length === KINDS.length && KINDS.every((kind) => typeof map[kind] === 'string' && map[kind] !== '');
  if (!mapsKinds(record.labels)) return `needs labels mapping exactly the kinds ${KINDS.join(', ')} to non-empty strings`;
  const labels = /** @type {Record<string, string>} */ (record.labels);
  if (new Set(Object.values(labels)).size !== KINDS.length) return `has labels that do not map the kinds ${KINDS.join(', ')} to unique labels`;
  if ('types' in record) {
    const { types } = record;
    if (!mapsKinds(types) || KINDS.some((kind) => types[kind] !== types[kind].trim()) || new Set(Object.values(types)).size !== KINDS.length) {
      return `has types that do not map exactly the kinds ${KINDS.join(', ')} to unique, trimmed, non-empty names`;
    }
  }
  if (Object.keys(record).some((key) => key !== 'labels' && key !== 'types')) return 'has a key other than labels and types';
  if ([...Object.values(labels), ...Object.values(record.types ?? {})].some((name) => /[\p{Cc}\p{Cf}]/u.test(name))) {
    return 'has a name holding a control or format character';
  }
  return undefined;
}

// The card kinds record `text` holds, read from `source`, which every refusal names. A refusal never quotes the text, so
// one read from an untrusted file shows none of it.
/** @param {string} text @param {string} source @returns {{ labels: Record<string, string>, types?: Record<string, string> }} */
export function parseCardKinds(text, source) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error(`${source} is not JSON`);
  }
  const problem = cardKindsProblem(value);
  if (problem !== undefined) throw new Error(`${source} ${problem}`);
  return value;
}

// A card prints as `#<value>`, including the string sentinels `(summary)` and `?` that the
// unfielded rule supplies in place of a number.
export function cardRef(id) {
  return `#${id}`;
}

// Null sorts last. Numbers compare numerically.
export function compareCardIds(a, b) {
  if (a == null || b == null) return Number(a == null) - Number(b == null);
  return a - b;
}
