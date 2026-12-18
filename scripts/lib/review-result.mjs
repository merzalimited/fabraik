// Decodes provider review results and native Codex thread identifiers.

export const COMPLETION_LINE = 'review delivered in full';
export const ROLELESS_REMAINDER = 'spawn_agent has no role parameter';
const ROLELESS_CAUSE = "the runtime's spawn_agent has no role parameter, so the launcher cannot start the seat in its role";

const FINDING_LENSES = ['correctness', 'honesty', 'quality', 'canon', 'constraint', 'evidence', 'spec'];
const nonblank = (value) => typeof value === 'string' && value.trim() !== '';

/** The first charter finding field, in charter order, that a findings entry lacks or holds wrongly. */
function missingFindingField(finding) {
  if (!nonblank(finding.file)) return 'file';
  if (!(Number.isInteger(finding.line) && finding.line > 0) && !nonblank(finding.line)) return 'line';
  if (finding.verdict !== 'CONFIRMED' && finding.verdict !== 'PLAUSIBLE') return 'verdict';
  if (!FINDING_LENSES.includes(finding.lens)) return 'lens';
  if (!nonblank(finding.summary)) return 'summary';
  if (!nonblank(finding.failure_scenario)) return 'failure_scenario';
  return null;
}

// The relay is external data: nothing in it is trusted until each part is present.
/**
 * Parses and validates one review response against the primary reviewer charter output contract.
 * @param {string} review
 * @returns {{ valid: boolean, cause: string | null, verdict: { findings: Record<string, unknown>[], dismissed: Record<string, unknown>[], advisory: Record<string, unknown>[], failure_trace: string } | null }}
 */
export function parseReviewVerdict(review) {
  const lines = review.split('\n').map((line) => line.trim()).filter((line) => line !== '');
  if (lines.at(-1) !== COMPLETION_LINE) {
    return { valid: false, cause: `the review lacks the completion line "${COMPLETION_LINE}" as its last line`, verdict: null };
  }
  const body = lines.slice(0, -1).join('\n');
  // Strip the last fenced JSON block when present so a fenced top-level array `[...]` is judged as an array, while
  // leading prose containing `[link](path)` before an unfenced `{...}` review still parses cleanly.
  const fencedMatches = [...body.matchAll(/```(?:json)?\s*\n([\s\S]*?)\n```/gi)];
  const candidate = (fencedMatches.at(-1)?.[1] ?? body).trim();
  const slice = candidate.startsWith('[')
    ? candidate
    : candidate.slice(candidate.indexOf('{'), candidate.lastIndexOf('}') + 1);
  let verdict;
  try {
    verdict = JSON.parse(slice);
  } catch {
    return { valid: false, cause: 'the review holds no parseable JSON review object', verdict: null };
  }
  if (verdict === null || typeof verdict !== 'object' || Array.isArray(verdict)) {
    return { valid: false, cause: 'the review is not one JSON review object', verdict: null };
  }
  for (const field of ['findings', 'dismissed']) {
    if (!Array.isArray(verdict[field])) {
      return { valid: false, cause: `the review JSON lacks a ${field} array`, verdict: null };
    }
    if (verdict[field].some((item) => item === null || typeof item !== 'object' || Array.isArray(item))) {
      return { valid: false, cause: `the review JSON ${field} array holds a non-object entry`, verdict: null };
    }
  }
  if (verdict.dismissed.some((entry) => !nonblank(entry.candidate) || !nonblank(entry.reason))) {
    return { valid: false, cause: 'the review JSON dismissed entry needs a nonblank string candidate and reason', verdict: null };
  }
  if (Object.hasOwn(verdict, 'advisory')) {
    if (!Array.isArray(verdict.advisory)) {
      return { valid: false, cause: 'the review JSON advisory is not an array', verdict: null };
    }
    if (verdict.advisory.some((entry) => entry === null || typeof entry !== 'object' || Array.isArray(entry)
      || !nonblank(entry.summary) || !nonblank(entry.reason))) {
      return {
        valid: false,
        cause: 'the review JSON advisory entry needs a nonblank string summary and reason',
        verdict: null,
      };
    }
  }
  for (const finding of verdict.findings) {
    const missing = missingFindingField(finding);
    if (missing) {
      return { valid: false, cause: `the review JSON findings entry lacks a valid ${missing}`, verdict: null };
    }
  }
  if (typeof verdict.failure_trace !== 'string' || verdict.failure_trace.trim() === '') {
    return { valid: false, cause: 'the review JSON lacks a nonblank failure_trace', verdict: null };
  }
  return {
    valid: true,
    cause: null,
    verdict: {
      findings: verdict.findings,
      dismissed: verdict.dismissed,
      advisory: Object.hasOwn(verdict, 'advisory') ? verdict.advisory : [],
      failure_trace: verdict.failure_trace,
    },
  };
}

function reviewCause(review) {
  return parseReviewVerdict(review).cause;
}

export function parseCodexRelayEvents(seat, events) {
  let malformed = 0;
  /** @type {{ input_tokens?: number, cached_input_tokens?: number, output_tokens?: number, reasoning_output_tokens?: number } | null} */
  let usage = null;
  const threadIds = [];
  const paths = [];
  let failed = false;
  let roleless = false;
  const failurePrefix = `Named Codex seat failed: ${seat}: `;
  // Only a whole progress event counts: text quoted inside the relayed review or another message never does.
  const receipt = new RegExp(`^Named Codex seat completed: ${seat} \\(\\s*(\\S[^]*)\\)$`);
  for (const line of events.split('\n')) {
    if (line.trim() === '') continue;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      malformed += 1;
      continue;
    }
    if (event?.type === 'thread.started') threadIds.push(event.thread_id);
    if (event?.type === 'turn.completed' && event.usage && typeof event.usage === 'object') {
      usage = {
        input_tokens: typeof event.usage.input_tokens === 'number' ? event.usage.input_tokens : undefined,
        cached_input_tokens: typeof event.usage.cached_input_tokens === 'number' ? event.usage.cached_input_tokens : undefined,
        output_tokens: typeof event.usage.output_tokens === 'number' ? event.usage.output_tokens : undefined,
        reasoning_output_tokens: typeof event.usage.reasoning_output_tokens === 'number' ? event.usage.reasoning_output_tokens : undefined,
      };
    }
    if (event?.type !== 'item.completed' || event.item?.type !== 'agent_message' || typeof event.item.text !== 'string') continue;
    const text = event.item.text.trim();
    const path = receipt.exec(text)?.[1]?.trim();
    if (path) paths.push(path);
    if (text.startsWith(failurePrefix)) {
      const remainder = text.slice(failurePrefix.length).trim();
      if (remainder !== '') failed = true;
      if (remainder === ROLELESS_REMAINDER) roleless = true;
    }
  }
  return { malformed, threadIds, paths, failed, roleless, usage };
}

export function relayCause({ seat, exitCode, review }, { paths, failed, roleless }) {
  if (exitCode !== 0) return `the launcher exit status was ${exitCode}`;
  if (roleless) return ROLELESS_CAUSE;
  const reviewProblem = reviewCause(review);
  if (reviewProblem !== null) return reviewProblem;
  // Launcher diagnostics can quote private records. Their original text stays in the private events.
  if (failed) return 'the launcher reported: Named Codex seat failed (see private launcher events)';
  return paths.length ? null : `the events hold no receipt "Named Codex seat completed: ${seat} (<native-child-path>)"`;
}

/**
 * @typedef {{ valid: boolean, cause: any, malformed: number, threadId: string|null }} RelayVerdict `cause` is any because it is null when valid and a string otherwise, and callers match it as text
 * @param {{ seat: string, exitCode: number|null, review: string, events: string }} input
 * @param {ReturnType<typeof parseCodexRelayEvents>} [parsed]
 * @returns {RelayVerdict}
 */
export function validateRelay(input, parsed = parseCodexRelayEvents(input.seat, input.events)) {
  const cause = relayCause(input, parsed);
  const threadId = parsed.threadIds.filter((id) => typeof id === 'string').at(-1) ?? null;
  return { valid: cause === null, cause, malformed: parsed.malformed, threadId };
}

/**
 * Validates an Antigravity (`agy --output-format stream-json`) review stream against the review contract.
 * @param {{ exitCode: number|null, events: string }} input
 * @returns {{ valid: boolean, cause: string|null, malformed: number, threadId: string|null, response: string }}
 */
export function validateAntigravityResult({ exitCode, events }) {
  let malformed = 0;
  /** @type {string | null} */
  let threadId = null;
  /** @type {{ conversation_id?: unknown, status?: unknown, response?: unknown, error?: unknown, denied_actions?: unknown } | null} */
  let resultEvent = null;
  for (const line of events.split('\n')) {
    if (line.trim() === '') continue;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      malformed += 1;
      continue;
    }
    if (event?.event === 'init' && typeof event.conversation_id === 'string' && event.conversation_id !== '') {
      threadId = event.conversation_id;
    }
    if (event?.event === 'result' && event.result && typeof event.result === 'object') {
      resultEvent = event.result;
      if (typeof event.result.conversation_id === 'string' && event.result.conversation_id !== '') {
        threadId = event.result.conversation_id;
      }
    }
  }
  const response = typeof resultEvent?.response === 'string' ? resultEvent.response : '';
  const denied = Array.isArray(resultEvent?.denied_actions)
    ? resultEvent.denied_actions.map((a) => (a && typeof a === 'object' ? String(a.display_name ?? a.action ?? '') : '')).filter(Boolean)
    : [];
  /** @type {string | null} */
  let cause = null;
  if (resultEvent?.status === 'ERROR') {
    const detail = typeof resultEvent.error === 'string' && resultEvent.error.trim() !== '' ? resultEvent.error.trim() : 'Antigravity reported ERROR';
    cause = detail;
  } else if (exitCode !== 0) {
    cause = `the antigravity exit status was ${exitCode}`;
  } else if (!resultEvent) {
    cause = 'the events hold no final result event';
  } else if (resultEvent.status !== 'SUCCESS') {
    cause = `the antigravity result status was ${String(resultEvent.status)}`;
  } else if (response.trim() === '' && denied.length > 0) {
    cause = `Antigravity produced no output after denying required actions: ${denied.join(', ')}`;
  } else {
    cause = reviewCause(response);
  }
  return { valid: cause === null, cause, malformed, threadId, response };
}

/**
 * Validates a Claude Code (`claude -p --output-format json`) review output against the review contract.
 * @param {{ exitCode: number|null, raw: string }} input
 * @returns {{ valid: boolean, cause: string|null, threadId: string|null, response: string }}
 */
export function validateClaudeResult({ exitCode, raw }) {
  /** @type {{ session_id?: unknown, result?: unknown, is_error?: unknown } | null} */
  let payload = null;
  try {
    payload = JSON.parse(raw);
  } catch {
    payload = null;
  }
  const threadId = typeof payload?.session_id === 'string' && payload.session_id !== '' ? payload.session_id : null;
  const response = typeof payload?.result === 'string' ? payload.result : '';
  /** @type {string | null} */
  let cause = null;
  if (exitCode !== 0) {
    cause = payload?.is_error && response.trim() !== '' ? response.trim() : `the claude exit status was ${exitCode}`;
  } else if (!payload || typeof payload !== 'object') {
    cause = 'the claude output is not parseable JSON';
  } else if (payload.is_error) {
    cause = response.trim() || 'claude reported an error';
  } else {
    cause = reviewCause(response);
  }
  return { valid: cause === null, cause, threadId, response };
}

export const NATIVE_THREAD_ID_PATTERN = '[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}';
const THREAD_ID = new RegExp(`^${NATIVE_THREAD_ID_PATTERN}$`);

export function isNativeThreadId(value) {
  return typeof value === 'string' && THREAD_ID.test(value);
}

/** @param {string | Buffer} events @param {string | Buffer} review @param {string} [expectedThreadId] */
export function directEventResult(events, review, expectedThreadId) {
  const refuse = (cause, proofCause = cause) => ({ cause, proofCause, threadId: null, verdict: null, usage: null });
  const malformed = () => refuse('the standalone stream reports a failed or malformed event', 'events.jsonl contains a malformed or failed Codex event');
  let records;
  try {
    records = new TextDecoder('utf8', { fatal: true, ignoreBOM: true })
      .decode(typeof events === 'string' ? Buffer.from(events) : events)
      .split('\n').filter((line) => line.trim() !== '').map((line) => JSON.parse(line));
  } catch {
    return refuse('the standalone review events are not valid JSON Lines', 'events.jsonl is not valid JSON Lines');
  }
  if (records.some((row) => typeof row?.type !== 'string' || !row.type.trim() || row.type === 'turn.failed')) return malformed();
  // Codex emits this typed notice even when the turn succeeds under a different model.
  if (records.some(({ type, item }) => type === 'item.completed' && item?.type === 'error'
    && typeof item.message === 'string' && item.message.startsWith('model rerouted: '))) {
    return refuse('events.jsonl reports a Codex model reroute');
  }
  const threads = records.filter(({ type }) => type === 'thread.started');
  const threadId = threads[0]?.thread_id;
  if (threads.length !== 1 || !isNativeThreadId(threadId) || (expectedThreadId !== undefined && threadId !== expectedThreadId)) {
    return refuse('the standalone stream does not show one scoped successful thread and turn', 'events.jsonl does not identify the unique standalone thread');
  }
  const starts = records.filter(({ type }) => type === 'turn.started');
  const finishes = records.filter(({ type }) => type === 'turn.completed');
  const start = records.indexOf(starts[0]);
  const finish = records.indexOf(finishes[0]);
  if (starts.length !== 1 || finishes.length !== 1 || finishes[0].error != null
    || records.indexOf(threads[0]) >= start || start >= finish) {
    return refuse('the standalone stream does not show one scoped successful thread and turn', 'events.jsonl does not show one successful standalone turn');
  }
  const final = records.findLast(({ type, item }) => type === 'item.completed' && item?.type === 'agent_message');
  const last = records.indexOf(final);
  const message = final?.item.text;
  const reviewBytes = typeof review === 'string' ? Buffer.from(review) : review;
  // The native last-message file can append one LF to the streamed text.
  if (last <= start || last >= finish || typeof message !== 'string'
    || !['', '\n'].some((ending) => reviewBytes.equals(Buffer.from(message + ending)))) {
    return refuse('the final standalone stream message differs from the saved review', 'the final standalone message differs from review.md');
  }
  // Codex flattens recovered errors into the same record as other errors, without the retry flag.
  if (records.some((row, index) => row.type === 'error'
    && (index <= start || index >= last || typeof row.message !== 'string' || !row.message.trim()))) return malformed();
  const { cause, verdict } = parseReviewVerdict(reviewBytes.toString());
  const rawUsage = finishes[0].usage;
  const usage = rawUsage && typeof rawUsage === 'object' ? Object.fromEntries(
    ['input_tokens', 'cached_input_tokens', 'output_tokens', 'reasoning_output_tokens']
      .filter((field) => typeof rawUsage[field] === 'number').map((field) => [field, rawUsage[field]]),
  ) : null;
  return { cause, proofCause: cause, threadId, verdict, usage };
}
