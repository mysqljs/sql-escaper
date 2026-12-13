import type { CommentReader } from '../types.js';
import { scanFlag } from '../mode-flags.js';
import { NOT_SEARCHED } from '../sentinels.js';
import { commentConflict } from './conflicts.js';
import {
  readingState,
  SKIPPING_STATES,
  TOKENIZING_STATES,
} from './reading-states.js';

/** Follows every way MySQL and MariaDB may read the executable comments and optimizer hints, whatever their version, and keeps the first point after which those readings, or format, disagree on where a comment ends, or under `positionalReading` the first one toPositional cannot read past. */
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

  if (
    (reader.modeFlags & scanFlag.positionalReading) !== 0 &&
    kind !== commentConflict.hiddenDelimiter &&
    kind !== commentConflict.delimiterInDollarQuotedText
  ) {
    const states = reader.mySqlStates | reader.mariaDbStates;

    // toPositional converts what a server reads after a */* or /*/, and reads on past an end after which no reading skips text that another reads as SQL
    if (
      kind !== commentConflict.divergentEnd ||
      (states & TOKENIZING_STATES) === 0 ||
      (states & SKIPPING_STATES) === 0
    )
      return;
  }

  reader.conflictPosition = at;
  reader.conflict = kind;
};
