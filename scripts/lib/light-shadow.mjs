// light-shadow.mjs — the Light shadow sample: how Full and Light review findings match, the one line a pull request
// body carries, and the catch rate over merged pull requests. scripts/light-shadow.mjs is the report command.

/** The Light shadow's pinned reviewer-supplemental model per family: an alias for Claude, whose run records the concrete ID. */
export const LIGHT_MODELS = Object.freeze({ claude: 'sonnet', codex: 'gpt-6.1-terra' });

const WINDOW = 3;
const CAUSES = ['no Full attempt on the light head', 'light seat invalid', 'model not the pin'];
const MEASURED = /^Light shadow: head=([0-9a-f]{40}|[0-9a-f]{64}) runtime=(claude|codex) model=([A-Za-z0-9._-]+) full=(\d+) light=(\d+) caught=(\d+)$/;
const UNAVAILABLE = /^Light shadow: unavailable \((.+)\)$/;

const fold = (file) => file.normalize('NFC').toLowerCase();
const LINE_RANGE = /^\s*L?(\d+)\s*(?:-\s*L?(\d+)\s*)?$/;

/** A finding's line as `[start, end]`: a positive safe integer, or a line, range or `L`-labelled line in text whose
 *  endpoints are safe integers, positive and running forward; else null. */
function interval(line) {
  if (Number.isSafeInteger(line) && line > 0) return [line, line];
  const match = typeof line === 'string' ? LINE_RANGE.exec(line) : null;
  if (!match) return null;
  const [start, end] = [Number(match[1]), Number(match[2] ?? match[1])];
  return Number.isSafeInteger(start) && Number.isSafeInteger(end) && start > 0 && end >= start ? [start, end] : null;
}

/** How far apart two findings' lines are, or null when they cannot match: a line without an interval matches only
 *  another without one whose trimmed text is equal. */
function distanceOf(a, b) {
  const [aSpan, bSpan] = [interval(a), interval(b)];
  if (aSpan && bSpan) return Math.max(0, aSpan[0] - bSpan[1], bSpan[0] - aSpan[1]);
  return !aSpan && !bSpan && String(a).trim() === String(b).trim() ? 0 : null;
}

/** Counts Full findings (deduplicated by the folded file and line interval, or trimmed text where a line has none, kept as
 *  a pair so no separator joins two findings), Light
 *  findings, and the Full ones a Light finding caught: same folded file, line intervals within 3, each finding used
 *  once, nearest pairs first. */
export function compareFindings(full, light) {
  const key = ({ file, line }) => JSON.stringify([fold(file), interval(line) ?? String(line).trim()]);
  const fullFindings = [...new Map(full.map((finding) => [key(finding), finding])).values()];
  const pairs = [];
  fullFindings.forEach((fullFinding, fullIndex) => light.forEach((lightFinding, lightIndex) => {
    const distance = distanceOf(fullFinding.line, lightFinding.line);
    if (fold(fullFinding.file) === fold(lightFinding.file) && distance !== null && distance <= WINDOW) pairs.push({ fullIndex, lightIndex, distance });
  }));
  pairs.sort((a, b) => a.distance - b.distance);
  const usedFull = new Set();
  const usedLight = new Set();
  for (const { fullIndex, lightIndex } of pairs) {
    if (usedFull.has(fullIndex) || usedLight.has(lightIndex)) continue;
    usedFull.add(fullIndex);
    usedLight.add(lightIndex);
  }
  return { full: fullFindings.length, light: light.length, caught: usedFull.size };
}

/** The line a pull request body carries for a measured, not-run or unavailable shadow. */
export function shadowLine(shadow) {
  if (shadow.state === 'not run') return 'Light shadow: not run';
  if (shadow.state === 'unavailable') return `Light shadow: unavailable (${shadow.cause})`;
  const { head, runtime, model, full, light, caught } = shadow;
  return `Light shadow: head=${head} runtime=${runtime} model=${model} full=${full} light=${light} caught=${caught}`;
}

/** Parses one shadow line, or returns null for anything that is not exactly one of the three forms. */
export function parseShadowLine(text) {
  if (text === 'Light shadow: not run') return { state: 'not run' };
  const unavailable = UNAVAILABLE.exec(text);
  if (unavailable) return CAUSES.includes(unavailable[1]) ? { state: 'unavailable', cause: unavailable[1] } : null;
  const match = MEASURED.exec(text);
  if (!match) return null;
  const [full, light, caught] = match.slice(4).map(Number);
  if (![full, light, caught].every(Number.isSafeInteger) || caught > full || caught > light) return null;
  return { head: match[1], runtime: match[2], model: match[3], full, light, caught };
}

/** Reads the shadow lines of merged pull requests `[{number, body}]` into the catch-rate summary. */
export function summarise(pulls) {
  const measured = [];
  let skipped = 0;
  for (const { number, body } of pulls) {
    const lines = (body ?? '').split(/\r?\n/).filter((text) => text.startsWith('Light shadow:'));
    if (lines.length === 0) continue;
    const parsed = lines.length === 1 ? parseShadowLine(lines[0]) : null;
    if (!parsed) skipped += 1;
    else if (parsed.head) measured.push({ number, ...parsed });
  }
  const full = measured.reduce((sum, shadow) => sum + shadow.full, 0);
  const caught = measured.reduce((sum, shadow) => sum + shadow.caught, 0);
  const missed = measured.filter((shadow) => shadow.caught < shadow.full).map((shadow) => shadow.number);
  const models = [...new Set(measured.map((shadow) => shadow.model))].sort();
  return { shadowed: measured.length, full, caught, missed, models, skipped };
}
