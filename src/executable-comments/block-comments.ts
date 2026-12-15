import type { CommentReader } from '../types.js';
import { charCode } from '../scanning/characters.js';
import {
  closesBlockComment,
  hasExecutableCommentMarker,
  isVersion,
  opensExecutableComment,
  versionEndOf,
  versionStartOf,
} from '../scanning/comment-syntax.js';
import { commentConflict } from './conflicts.js';
import { recordConflict } from './reader-state.js';
import {
  COMMENT_IN_SQL_STATES,
  endComments,
  INSIDE_STATES,
  NON_NESTING_SKIPPING_STATES,
  openComments,
  openingOf,
  openPlainComments,
  OUTSIDE_STATES,
  readingState,
  TOKENIZING_STATES,
} from './reading-states.js';
import {
  enterStackedComment,
  leaveStackedComment,
} from './stacked-comments.js';

const settleEnd = (
  reader: CommentReader,
  end: number,
  statesBefore: number
): void => {
  const states = reader.mySqlStates | reader.mariaDbStates;

  if ((states & INSIDE_STATES) === 0) {
    if ((statesBefore & OUTSIDE_STATES) === 0) reader.agreedEnd = end + 2;

    return;
  }

  if ((states & OUTSIDE_STATES) !== 0)
    recordConflict(reader, end, commentConflict.divergentEnd);
};

const endCommentsAt = (reader: CommentReader, end: number): void => {
  const statesBefore = reader.mySqlStates | reader.mariaDbStates;

  reader.mySqlStates = endComments(reader.mySqlStates);
  reader.mariaDbStates = endComments(reader.mariaDbStates);

  settleEnd(reader, end, statesBefore);
};

const openStrayComment = (
  reader: CommentReader,
  opener: number,
  readsMariaDbMarker: boolean
): number => {
  const sql = reader.sql;

  if (opensExecutableComment(sql, opener)) {
    const versionStart = versionStartOf(sql, opener);
    const isVersioned = isVersion(
      versionStart,
      versionEndOf(sql, opener, versionStart)
    );

    return openComments(
      readingState.outside,
      openingOf(sql, opener, isVersioned, readsMariaDbMarker)
    );
  }

  reader.strayCommentStart = opener + 2;

  return readingState.strayComment;
};

const endWalkedComments = (
  states: number,
  enders: number,
  strayStates: number
): number => {
  const ended =
    endComments(states & enders) | (states & ~enders & ~readingState.outside);

  return (states & readingState.outside) === 0 ? ended : ended | strayStates;
};

export const readCommentEnd = (reader: CommentReader, end: number): number => {
  const endsStacked = reader.stackedDepth > 0;
  const enders =
    end < reader.strayCommentStart
      ? INSIDE_STATES
      : INSIDE_STATES | readingState.strayComment;
  const states = reader.mySqlStates | reader.mariaDbStates;
  const endsReading = (states & enders) !== 0;

  if (endsStacked) leaveStackedComment(reader, end + 2);
  if (!(endsReading || endsStacked)) return end + 1;

  const opensAfter = reader.sql.charCodeAt(end + 2) === charCode.asterisk;

  if (endsReading) {
    const opensStray = opensAfter && (states & readingState.outside) !== 0;

    reader.mySqlStates = endWalkedComments(
      reader.mySqlStates,
      enders,
      opensStray
        ? openStrayComment(reader, end + 1, false)
        : readingState.outside
    );
    reader.mariaDbStates = endWalkedComments(
      reader.mariaDbStates,
      enders,
      opensStray
        ? openStrayComment(reader, end + 1, true)
        : readingState.outside
    );
  }

  if (opensAfter) {
    recordConflict(reader, end, commentConflict.overlappingEnd);

    if (endsReading) reader.overlappingSlashes.push(end + 1);
  }

  if (!endsReading) return end + 1;

  settleEnd(reader, end, states);

  return end + 2;
};

const openComment = (
  reader: CommentReader,
  opener: number,
  stacks: boolean
): void => {
  const sql = reader.sql;
  const versionStart = versionStartOf(sql, opener);
  const versionEnd = versionEndOf(sql, opener, versionStart);
  const isVersioned = isVersion(versionStart, versionEnd);

  if (stacks) enterStackedComment(reader, opener, isVersioned);
  if (((reader.mySqlStates | reader.mariaDbStates) & TOKENIZING_STATES) !== 0)
    reader.versionEnd = versionEnd;

  reader.mySqlStates = openComments(
    reader.mySqlStates,
    openingOf(sql, opener, isVersioned, false)
  );
  reader.mariaDbStates = openComments(
    reader.mariaDbStates,
    openingOf(sql, opener, isVersioned, true)
  );
};

export const readOpener = (reader: CommentReader, opener: number): void =>
  openComment(reader, opener, reader.stackedHintDepth === 0);

export const readBlockComment = (
  reader: CommentReader,
  start: number,
  end: number
): void => {
  const sql = reader.sql;
  const isMariaDbFallback = hasExecutableCommentMarker(sql, start);

  if (
    reader.stackedDepth > 0 &&
    (reader.stackedMariaDbDepth !== 0 || isMariaDbFallback)
  )
    reader.stacksWithMariaDbComment = true;
  if (reader.stackedHintDepth !== 0) leaveStackedComment(reader, end);

  if (isMariaDbFallback) {
    openComment(reader, start, false);
    endCommentsAt(reader, end - 2);

    return;
  }

  const states = reader.mySqlStates | reader.mariaDbStates;

  if (
    sql.charCodeAt(start + 2) === charCode.slash &&
    (states & NON_NESTING_SKIPPING_STATES) !== 0
  ) {
    recordConflict(reader, start, commentConflict.overlappingStart);

    if ((states & COMMENT_IN_SQL_STATES) !== 0)
      reader.overlappingSlashes.push(start);

    reader.mySqlStates &= ~NON_NESTING_SKIPPING_STATES;
    reader.mariaDbStates &= ~NON_NESTING_SKIPPING_STATES;
  }

  reader.mySqlStates = openPlainComments(reader.mySqlStates);
  reader.mariaDbStates = openPlainComments(reader.mariaDbStates);

  if (
    end - 2 > start + 1 &&
    closesBlockComment(sql.charCodeAt(end - 2), sql.charCodeAt(end - 1))
  )
    endCommentsAt(reader, end - 2);
};
