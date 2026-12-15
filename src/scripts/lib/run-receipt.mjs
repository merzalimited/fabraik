// run-receipt.mjs — what a run-log receipt line is: the parser and the outcome-summary check it shares with the
// run-log reporter, kept apart so the merge checks read a receipt without loading the run logger.

export const OUTCOME_COUNTS = ['pass', 'skip', 'todo', 'cancelled', 'fail', 'nested'];
export const ROW_OUTCOMES = ['skip', 'todo', 'cancelled', 'fail', 'unloaded'];

// Why an outcome summary is not one the reporter could have written, or null when it is: shared by the report, whose
// rows add the code and message (`columns` 6), and the receipt field (`columns` 4).
export function outcomeSummaryProblem(summary, columns) {
  if (summary === null || typeof summary !== 'object' || Array.isArray(summary)) return 'the outcomes are not an object';
  const keys = Object.keys(summary);
  if (keys.length !== OUTCOME_COUNTS.length + 1 || ![...OUTCOME_COUNTS, 'notPassed'].every((key) => keys.includes(key))) return 'the outcomes do not have exactly the expected keys';
  if (!OUTCOME_COUNTS.every((key) => Number.isSafeInteger(summary[key]) && summary[key] >= 0)) return 'an outcome count is not a non-negative integer';
  const rows = summary.notPassed;
  if (!Array.isArray(rows) || !rows.every((row) => Array.isArray(row) && row.length === columns && typeof row[0] === 'string' &&
      typeof row[1] === 'string' && Number.isSafeInteger(row[2]) && row[2] >= 0 && ROW_OUTCOMES.includes(row[3]) &&
      row.slice(4).every((value) => typeof value === 'string'))) return 'an outcome row has the wrong shape';
  if (rows.some(([, , nesting, outcome]) => outcome === 'unloaded' && nesting > 0)) return 'an unloaded row is nested';
  const rowsOf = (outcome) => rows.filter((row) => row[3] === outcome).length;
  if (['skip', 'todo', 'cancelled'].some((outcome) => summary[outcome] !== rowsOf(outcome)) ||
      summary.fail !== rowsOf('fail') + rowsOf('unloaded')) return 'an outcome count disagrees with its rows';
  const nestedRows = rows.filter((row) => row[2] > 0).length;
  if (summary.nested < nestedRows || summary.nested > nestedRows + summary.pass) return 'the nested count disagrees with the rows and passes';
  return null;
}

const UNKNOWN_SCOPE_TRAILER_RE = / \| scope=unknown \| (?=head=\S+ tree=\S+ diff=\S+$)/;

// A receipt line's decoded fields, or null when it is not a whole valid receipt of this writer. The command is decoded
// from the writer's final fixed fields, so permitted label delimiters cannot supply it; the label is what lies before them.
// `tests` is null for a receipt without the field, `"unread"`, or the decoded outcomes. A timed-out receipt must carry
// `tests=unread`: the logger reads no outcomes from a command it ended, so any other form was not written by it.
export function parseReceipt(line) {
  const receipt = /^- \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z \| (.*) \| `([^`]*)` \| (exit -?\d+|spawn failed \([^)]*\)|killed by [A-Z0-9]+|timed out after [1-9]\d{0,5}s) \| completed=(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z) \| elapsedMs=([0-9]+(?:\.[0-9]+)?(?:e[+-]?\d+)?) \| rerunReason=`([^`]*)` \| (?:temp=[A-Za-z0-9_-]+ \| )?(?:tests=(unread|`[A-Za-z0-9\-_.!~*'()":,[\]%]*`) \| )?scope=root \| head=(\S+) tree=(\S+) diff=(\S+)$/.exec(line);
  if (!receipt) return null;
  try {
    const command = JSON.parse(receipt[2]);
    const reason = JSON.parse(receipt[6]);
    if (!Array.isArray(command) || command.length === 0 || !command.every((arg) => typeof arg === 'string') ||
        !(reason === null || typeof reason === 'string') || !Number.isFinite(Number(receipt[5]))) return null;
    if (receipt[3].startsWith('timed out') && receipt[7] !== 'unread') return null;
    let tests = receipt[7] ?? null;
    if (tests?.startsWith('`')) {
      if (Buffer.byteLength(tests) > 8192) return null;
      tests = JSON.parse(decodeURIComponent(tests.slice(1, -1)));
      if (outcomeSummaryProblem(tests, 4)) return null;
    }
    return { label: receipt[1], command, outcome: receipt[3], completed: receipt[4], tests, head: receipt[8], tree: receipt[9], diff: receipt[10] };
  } catch {
    return null;
  }
}

// `parseReceipt` plus the scope the writer recorded: `root`, or `unknown` when run-log.mjs ran from a subdirectory. The
// unknown form is anchored to the fixed trailer so a label containing `| scope=unknown |` is never altered instead.
export function parseReceiptAnyScope(line) {
  const root = parseReceipt(line);
  if (root) return { ...root, scope: 'root' };
  if (!UNKNOWN_SCOPE_TRAILER_RE.test(line)) return null;
  const asRoot = parseReceipt(line.replace(UNKNOWN_SCOPE_TRAILER_RE, ' | scope=root | '));
  return asRoot && { ...asRoot, scope: 'unknown' };
}
