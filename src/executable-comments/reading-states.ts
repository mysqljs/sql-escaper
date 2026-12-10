import { charCode } from '../scanning/characters.js';

const COMMENT_IN_SHIFT = 1;

const commentIn = (readings: number): number => readings << COMMENT_IN_SHIFT;

const outside = 1;

const running = 4;

const skippedInRunning = 16;

const skipped = 64;

const plain = 256;

const strayComment = commentIn(outside);

const commentInRunning = commentIn(running);

const commentInSkippedInRunning = commentIn(skippedInRunning);

const commentInSkipped = commentIn(skipped);

/** How one server reads the text at a point. A set of them holds a reading for each way the versions of that server may read the query. */
export const readingState = {
  outside,
  strayComment,
  running,
  commentInRunning,
  skippedInRunning,
  commentInSkippedInRunning,
  skipped,
  commentInSkipped,
  plain,
} as const;

const READING_STATE_BITS = 9;

const READING_STATES = (1 << READING_STATE_BITS) - 1;

export const OUTSIDE_STATES = outside | strayComment;

export const TOKENIZING_STATES = outside | running;

export const NESTING_STATES = skipped | skippedInRunning;

export const NON_NESTING_SKIPPING_STATES =
  strayComment |
  commentInRunning |
  commentInSkippedInRunning |
  commentInSkipped |
  plain;

export const COMMENT_IN_SQL_STATES = strayComment | commentInRunning | plain;

export const SKIPPING_STATES = NESTING_STATES | NON_NESTING_SKIPPING_STATES;

export const INSIDE_STATES = READING_STATES & ~OUTSIDE_STATES;

const COMMENT_IN_STATES = commentIn(TOKENIZING_STATES | NESTING_STATES);

const shiftBetween = (from: number, to: number): number =>
  Math.clz32(to) - Math.clz32(from);

const RUNNING_TO_OUTSIDE = shiftBetween(running, outside);

const SKIPPED_IN_RUNNING_TO_RUNNING = shiftBetween(skippedInRunning, running);

const SKIPPED_TO_OUTSIDE = shiftBetween(skipped, outside);

const PLAIN_TO_OUTSIDE = shiftBetween(plain, outside);

const toOpening = (fromOutside: number, fromRunning: number): number =>
  fromOutside | (fromRunning << READING_STATE_BITS);

const PLAIN_COMMENT_OPENING = toOpening(outside, commentInRunning);

const NON_NESTING_COMMENT_OPENING = toOpening(plain, commentInRunning);

const RUNNING_COMMENT_OPENING = toOpening(running, running);

const VERSIONED_COMMENT_OPENING = toOpening(
  running | skipped,
  running | skippedInRunning
);

const movedTo = (states: number, from: number, to: number): number =>
  (states & from) === 0 ? 0 : to;

export const nestInSkippedComments = (states: number): number =>
  (states & ~NESTING_STATES) | commentIn(states & NESTING_STATES);

export const endComments = (states: number): number =>
  (states & outside) |
  ((states & COMMENT_IN_STATES) >>> COMMENT_IN_SHIFT) |
  ((states & running) >>> RUNNING_TO_OUTSIDE) |
  ((states & skippedInRunning) >>> SKIPPED_IN_RUNNING_TO_RUNNING) |
  ((states & skipped) >>> SKIPPED_TO_OUTSIDE) |
  ((states & plain) >>> PLAIN_TO_OUTSIDE);

/** The readings of one server after a comment that server reads as `opening` opens. */
export const openComments = (states: number, opening: number): number =>
  nestInSkippedComments(states & ~TOKENIZING_STATES) |
  movedTo(states, outside, opening & READING_STATES) |
  movedTo(states, running, opening >>> READING_STATE_BITS);

export const openPlainComments = (states: number): number =>
  openComments(states, PLAIN_COMMENT_OPENING);

/** How MySQL, or MariaDB when `readsMariaDbMarker`, opens the executable comment or hint at `opener`, where `isVersioned` tells whether MariaDB reads a version in it. */
export const openingOf = (
  sql: string,
  opener: number,
  isVersioned: boolean,
  readsMariaDbMarker: boolean
): number => {
  const marker = sql.charCodeAt(opener + 2);

  if (
    marker === charCode.plus ||
    (marker === charCode.uppercaseM && !readsMariaDbMarker)
  )
    return NON_NESTING_COMMENT_OPENING;

  // MySQL runs /*!! as an executable comment without a version
  return isVersioned &&
    (readsMariaDbMarker || sql.charCodeAt(opener + 3) !== charCode.exclamation)
    ? VERSIONED_COMMENT_OPENING
    : RUNNING_COMMENT_OPENING;
};
