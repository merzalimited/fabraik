// board-read.mjs — the board command's two reads, chosen by tracker: readBoard reads the board's items
// (and, for a markdown install, the cards and claims readDetails reads its details from), readDetails
// reads the details of the cards a listing names. Each branch calls its tracker's own reader and passes
// its result through unchanged. On GitHub a caller may hand either read the outcomes of the reads it
// started itself, `opening` as fetchBoard takes it and `started` as fetchCardDetails does, and the board read the
// `pause` fetchBoard waits through between retries, the card `kinds` whose type field fetchBoard reads, and `withoutDone`, which leaves Done cards out of its listing. Both reads take the `board` identity they read, the configured
// board unless a home passes that of a project the home lists, whose repository answers the detail reads.

import { CONFIGURED_BOARD, fetchBoard, fetchCardDetails } from './board.mjs';
import { markdownCardDetails, readMarkdownBoard } from './board-markdown.mjs';

/** @typedef {NonNullable<Parameters<typeof fetchBoard>[1]>} FetchOptions */
/** @typedef {import('./board.mjs').GhExecutor} GhExecutor */
/** @typedef {{ github: number, markdown: number }} IdentifierByTracker what each tracker's card identifier is */
/** @typedef {Array<(() => string) | undefined>} StartedDetails each a started batch read, in `cardDetailRequests` order */
/**
 * @template T
 * @typedef {T extends keyof IdentifierByTracker ? Array<IdentifierByTracker[T]> : never} IdentifiersFor one identifier list per tracker, distributed over a union T
 */

/**
 * @param {string} tracker
 * @param {{ executor: GhExecutor, onOmission?: (advisory: string) => void, opening?: FetchOptions['opening'], pause?: FetchOptions['pause'], budget?: FetchOptions['budget'], board?: FetchOptions['board'], kinds?: FetchOptions['kinds'], withoutDone?: FetchOptions['withoutDone'] }} readers
 */
export function readBoard(tracker, { executor, onOmission, opening, pause, budget, board = CONFIGURED_BOARD, kinds, withoutDone }) {
  /** @type {ReturnType<typeof readMarkdownBoard> | null} */
  let markdown = null;
  let items;
  if (tracker === 'markdown') {
    markdown = readMarkdownBoard(executor);
    ({ items } = markdown);
  } else {
    items = fetchBoard(executor, { onOmission, opening, pause, budget, board, kinds, withoutDone });
  }
  return { items, markdown };
}

/**
 * @template {keyof IdentifierByTracker} T
 * @param {T} tracker
 * @param {{ executor: GhExecutor, markdown?: ReturnType<typeof readMarkdownBoard> | null, started?: StartedDetails, board?: FetchOptions['board'] }} readers
 * @param {IdentifiersFor<T>} numbers
 */
export function readDetails(tracker, { executor, markdown, started, board = CONFIGURED_BOARD }, numbers) {
  return {
    markdown: () => {
      if (markdown == null) throw new Error('readDetails: a markdown details read needs the board snapshot readBoard returned');
      return markdownCardDetails(markdown.cards, numbers, markdown.refs);
    },
    github: () => fetchCardDetails(executor, numbers, started, board),
  }[tracker]();
}
