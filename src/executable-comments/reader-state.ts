import type { CommentReader } from '../types.js';
import { NOT_SEARCHED } from '../sentinels.js';
import { commentConflict } from './conflicts.js';
import { readingState } from './reading-states.js';

/** Follows every way MySQL and MariaDB may read the executable comments and optimizer hints, whatever their version, and keeps the first point after which those readings, or format, disagree on where a comment ends. */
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
  stackedVersionEnd: -1,
  stackedEnd: -1,
  exposedPlaceholder: NOT_SEARCHED,
});

export const recordConflict = (
  reader: CommentReader,
  at: number,
  kind: number
): void => {
  if (reader.conflictPosition !== -1) return;

  reader.conflictPosition = at;
  reader.conflict = kind;
};
