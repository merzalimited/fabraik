// board-read.mjs — the board command's two reads: readBoard reads the board's items, readDetails reads the details of
// the cards a listing names. Each calls the GitHub reader and passes its result through unchanged. A caller may hand
// either read the outcomes of the reads it started itself, `opening` as fetchBoard takes it and `started` as
// fetchCardDetails does, and the board read the `pause` fetchBoard waits through between retries, the card `kinds`
// whose type field fetchBoard reads, and `withoutDone`, which leaves Done cards out of its listing. Both reads take the
// `board` identity they read, the configured board unless a home passes that of a project the home lists, whose
// repository answers the detail reads.

import { CONFIGURED_BOARD, fetchBoard, fetchCardDetails } from './board.mjs';

/** @typedef {NonNullable<Parameters<typeof fetchBoard>[1]>} FetchOptions */
/** @typedef {import('./board.mjs').GhExecutor} GhExecutor */
/** @typedef {Array<(() => string) | undefined>} StartedDetails each a started batch read, in `cardDetailRequests` order */

/**
 * @param {{ executor: GhExecutor, onOmission?: (advisory: string) => void, opening?: FetchOptions['opening'], pause?: FetchOptions['pause'], budget?: FetchOptions['budget'], board?: FetchOptions['board'], kinds?: FetchOptions['kinds'], withoutDone?: FetchOptions['withoutDone'] }} readers
 */
export function readBoard({ executor, onOmission, opening, pause, budget, board = CONFIGURED_BOARD, kinds, withoutDone }) {
  return { items: fetchBoard(executor, { onOmission, opening, pause, budget, board, kinds, withoutDone }) };
}

/**
 * @param {{ executor: GhExecutor, started?: StartedDetails, board?: FetchOptions['board'] }} readers
 * @param {number[]} numbers
 */
export function readDetails({ executor, started, board = CONFIGURED_BOARD }, numbers) {
  return fetchCardDetails(executor, numbers, started, board);
}
