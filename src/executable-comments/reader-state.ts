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

/** Follows every way MySQL and MariaDB may read the executable comments and optimizer hints, whatever their version, and keeps the first point after which those readings, or format, disagree on where a comment ends, or under `positionalReading` the first one toPositional cannot read past, and in `partingOverlap` the first end of a comment that format reads as the start of another, after which one reading is in a comment where another reads SQL. */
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
  partingOverlap: -1,
});

// toPositional reads on past an end after which no reading skips text that another reads as SQL, and keeps apart a */* or /*/ after which one reading is in a comment where another reads SQL
const keepsPositionalConflict = (
  reader: CommentReader,
  at: number,
  kind: number
): boolean => {
  const states = reader.mySqlStates | reader.mariaDbStates;

  if ((states & TOKENIZING_STATES) === 0) return false;
  if (kind === commentConflict.divergentEnd)
    return (states & SKIPPING_STATES) !== 0;
  if ((states & COMMENT_IN_SQL_STATES) !== 0 && reader.partingOverlap === -1)
    reader.partingOverlap = at;

  return false;
};

export const recordConflict = (
  reader: CommentReader,
  at: number,
  kind: number
): void => {
  if (reader.conflictPosition !== -1) return;
  if (
    (reader.modeFlags & scanFlag.positionalReading) !== 0 &&
    kind !== commentConflict.hiddenDelimiter &&
    kind !== commentConflict.delimiterInDollarQuotedText &&
    !keepsPositionalConflict(reader, at, kind)
  )
    return;

  reader.conflictPosition = at;
  reader.conflict = kind;
};
