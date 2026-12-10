import { charCode } from '../scanning/characters.js';

/** How one server reads the text at a point. */
export const readingState = {
  outside: 1,
  strayComment: 2,
  running: 4,
  commentInRunning: 8,
  skippedInRunning: 16,
  commentInSkippedInRunning: 32,
  skipped: 64,
  commentInSkipped: 128,
  plain: 256,
} as const;

const READING_STATE_SETS = 512;

export const OUTSIDE_STATES = readingState.outside | readingState.strayComment;

export const TOKENIZING_STATES = readingState.outside | readingState.running;

export const NESTING_STATES =
  readingState.skipped | readingState.skippedInRunning;

export const NON_NESTING_SKIPPING_STATES =
  readingState.strayComment |
  readingState.commentInRunning |
  readingState.commentInSkippedInRunning |
  readingState.commentInSkipped |
  readingState.plain;

export const COMMENT_IN_SQL_STATES =
  readingState.strayComment |
  readingState.commentInRunning |
  readingState.plain;

export const SKIPPING_STATES = NESTING_STATES | NON_NESTING_SKIPPING_STATES;

export const INSIDE_STATES = (READING_STATE_SETS - 1) & ~OUTSIDE_STATES;

const buildTransition = (
  successorsOf: (state: number) => number
): Uint16Array => {
  const table = new Uint16Array(READING_STATE_SETS);

  for (let states = 1; states < READING_STATE_SETS; states++)
    table[states] =
      table[states & (states - 1)]! | successorsOf(states & -states);

  return table;
};

export const endSkippedComment = (state: number): number => {
  switch (state) {
    case readingState.strayComment:
    case readingState.skipped:
    case readingState.plain:
      return readingState.outside;
    case readingState.commentInRunning:
    case readingState.skippedInRunning:
      return readingState.running;
    case readingState.commentInSkippedInRunning:
      return readingState.skippedInRunning;
    case readingState.commentInSkipped:
      return readingState.skipped;
    default:
      return state;
  }
};

const endComment = (state: number): number =>
  state === readingState.running
    ? readingState.outside
    : endSkippedComment(state);

export const nestInSkippedComment = (state: number): number => {
  if (state === readingState.skipped) return readingState.commentInSkipped;
  if (state === readingState.skippedInRunning)
    return readingState.commentInSkippedInRunning;

  return state;
};

const openPlainComment = (state: number): number =>
  state === readingState.running
    ? readingState.commentInRunning
    : nestInSkippedComment(state);

const openRunningComment = (state: number): number =>
  state === readingState.outside
    ? readingState.running
    : nestInSkippedComment(state);

const openVersionedComment = (state: number): number => {
  if (state === readingState.outside)
    return readingState.running | readingState.skipped;
  if (state === readingState.running)
    return readingState.running | readingState.skippedInRunning;

  return nestInSkippedComment(state);
};

const openNonNestingComment = (state: number): number =>
  state === readingState.outside ? readingState.plain : openPlainComment(state);

export const SKIPPED_COMMENT_ENDS = buildTransition(endSkippedComment);

export const COMMENT_ENDS = buildTransition(endComment);

export const SKIPPED_COMMENT_NESTS = buildTransition(nestInSkippedComment);

export const PLAIN_COMMENT_OPENS = buildTransition(openPlainComment);

const RUNNING_COMMENT_OPENS = buildTransition(openRunningComment);

const VERSIONED_COMMENT_OPENS = buildTransition(openVersionedComment);

const NON_NESTING_COMMENT_OPENS = buildTransition(openNonNestingComment);

/** How MySQL, or MariaDB when `readsMariaDbMarker`, opens the executable comment or hint at `opener`, where `isVersioned` tells whether MariaDB reads a version in it. */
export const openingTransitionOf = (
  sql: string,
  opener: number,
  isVersioned: boolean,
  readsMariaDbMarker: boolean
): Uint16Array => {
  const marker = sql.charCodeAt(opener + 2);

  if (
    marker === charCode.plus ||
    (marker === charCode.uppercaseM && !readsMariaDbMarker)
  )
    return NON_NESTING_COMMENT_OPENS;

  // MySQL runs /*!! as an executable comment without a version
  return isVersioned &&
    (readsMariaDbMarker || sql.charCodeAt(opener + 3) !== charCode.exclamation)
    ? VERSIONED_COMMENT_OPENS
    : RUNNING_COMMENT_OPENS;
};
