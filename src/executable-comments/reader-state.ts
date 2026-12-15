import type { CommentReader } from '../types.js';
import { scanFlag } from '../mode-flags.js';
import { NOT_SEARCHED } from '../sentinels.js';
import { commentConflict } from './conflicts.js';
import {
  COMMENT_IN_SQL_STATES,
  readingState,
  SKIPPING_STATES,
  TOKENIZING_STATES,
} from './reading-states.js';

/** Follows every way MySQL and MariaDB may read the executable comments and optimizer hints, whatever their version, and keeps the first point after which those readings, or format, disagree on where a comment ends, or under `positionalReading` the first one toPositional cannot read past, or an earlier end of a comment that format reads as the start of another, after which one reading is in a comment where another reads SQL, unless `readPastPartingOverlap` reads past it too. */
export const createCommentReader = (
  sql: string,
  modeFlags: number,
  firstOpener: number
): CommentReader => ({
  sql,
  modeFlags,
  overlappingSlashes: [],
  stackedVersioned: [],
  position: 0,
  mySqlStates: readingState.outside,
  mariaDbStates: readingState.outside,
  conflictPosition: -1,
  conflict: commentConflict.divergentEnd,
  versionEnd: -1,
  agreedEnd: -1,
  strayCommentStart: 0,
  nextOpener: firstOpener,
  stackedDepth: 0,
  stackedSkippableDepth: 0,
  stackedHintDepth: 0,
  stackedMariaDbDepth: 0,
  stacksWithMariaDbComment: false,
  stackedEnd: -1,
  exposedPlaceholder: NOT_SEARCHED,
});

export const recordConflict = (
  reader: CommentReader,
  at: number,
  kind: number
): void => {
  if (reader.conflictPosition !== -1) return;

  const modeFlags = reader.modeFlags;

  if (
    (modeFlags & scanFlag.positionalReading) !== 0 &&
    kind !== commentConflict.hiddenDelimiter &&
    kind !== commentConflict.delimiterInDollarQuotedText
  ) {
    const states = reader.mySqlStates | reader.mariaDbStates;

    // toPositional reads on past an end after which no reading skips text that another reads as SQL, and past a */* or /*/ after which no reading is in a comment where another reads SQL, or past any when it reads again for the conflicts after one
    if (
      (states & TOKENIZING_STATES) === 0 ||
      (kind === commentConflict.divergentEnd
        ? (states & SKIPPING_STATES) === 0
        : (modeFlags & scanFlag.readPastPartingOverlap) !== 0 ||
          (states & COMMENT_IN_SQL_STATES) === 0)
    )
      return;
  }

  reader.conflictPosition = at;
  reader.conflict = kind;
};
