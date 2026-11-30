import type { CommentReader } from '../types.js';
import { findSwallowedPlaceholder } from '../placeholders/swallowed.js';
import {
  closesBlockComment,
  indexOfHiddenCommentDelimiter,
  opensBlockComment,
} from '../scanning/comment-syntax.js';
import { NOT_SEARCHED } from '../sentinels.js';
import { commentConflict } from './conflicts.js';
import { recordConflict } from './reader-state.js';
import {
  endSkippedComment,
  NESTING_STATES,
  nestInSkippedComment,
  SKIPPED_COMMENT_NESTS,
  SKIPPING_STATES,
  TOKENIZING_STATES,
} from './reading-states.js';
import { stackedSkipperNests } from './stacked-comments.js';

// A server ends or nests a comment it skips at each */ or /*, even inside quotes or a line comment
const passHiddenDelimiters = (
  sql: string,
  start: number,
  end: number,
  state: number
): number => {
  const last = end - 1;
  let current = state;

  for (let index = start + 1; index < last; index++) {
    const code = sql.charCodeAt(index);
    const nextCode = sql.charCodeAt(index + 1);

    if ((current & NESTING_STATES) !== 0 && opensBlockComment(code, nextCode)) {
      current = nestInSkippedComment(current);
      index++;
    } else if (closesBlockComment(code, nextCode)) {
      current = endSkippedComment(current);
      index++;

      if ((current & TOKENIZING_STATES) !== 0) return ~(index + 1);
    }
  }

  return current;
};

// MySQL reads every /*M! as a plain comment
const blankMariaDbMarkers = (sql: string): string => {
  let marker = sql.indexOf('/*M!');

  if (marker === -1) return sql;

  let blanked = '';
  let chunkStart = 0;

  while (marker !== -1) {
    blanked += sql.slice(chunkStart, marker) + '/*  ';
    chunkStart = marker + 4;
    marker = sql.indexOf('/*M!', chunkStart);
  }

  return blanked + sql.slice(chunkStart);
};

const recordExposedPlaceholder = (
  reader: CommentReader,
  sqlStart: number,
  readsMariaDbMarker: boolean
): void => {
  if (reader.exposedPlaceholder !== -1) return;

  reader.exposedPlaceholder = findSwallowedPlaceholder(
    readsMariaDbMarker ? reader.sql : blankMariaDbMarkers(reader.sql),
    sqlStart,
    reader.modeFlags
  );
};

const passSkippingReadings = (
  reader: CommentReader,
  start: number,
  end: number,
  readsMariaDbMarker: boolean
): number => {
  const states = readsMariaDbMarker ? reader.mariaDbStates : reader.mySqlStates;
  let passed = states & ~SKIPPING_STATES;

  for (
    let skipping = states & SKIPPING_STATES;
    skipping !== 0;
    skipping &= skipping - 1
  ) {
    const state = passHiddenDelimiters(
      reader.sql,
      start,
      end,
      skipping & -skipping
    );

    if (state >= 0) passed |= state;
    else recordExposedPlaceholder(reader, ~state, readsMariaDbMarker);
  }

  return passed;
};

export const readSkippedText = (
  reader: CommentReader,
  start: number,
  end: number
): void => {
  const states = reader.mySqlStates | reader.mariaDbStates;
  const readingSkips = (states & SKIPPING_STATES) !== 0;

  if (!readingSkips && reader.stackedSkippableDepth === 0) return;

  const skipperNests =
    (states & NESTING_STATES) !== 0 || stackedSkipperNests(reader);
  const delimiter = indexOfHiddenCommentDelimiter(
    reader.sql,
    start,
    end,
    skipperNests
  );

  if (delimiter === -1) return;

  recordConflict(reader, delimiter, commentConflict.hiddenDelimiter);

  if (!readingSkips) return;

  if (reader.exposedPlaceholder !== NOT_SEARCHED) {
    reader.mySqlStates = passSkippingReadings(reader, start, end, false);
    reader.mariaDbStates = passSkippingReadings(reader, start, end, true);

    return;
  }

  if (
    skipperNests &&
    indexOfHiddenCommentDelimiter(reader.sql, start, end, false) === -1
  ) {
    reader.mySqlStates = SKIPPED_COMMENT_NESTS[reader.mySqlStates]!;
    reader.mariaDbStates = SKIPPED_COMMENT_NESTS[reader.mariaDbStates]!;

    return;
  }

  reader.mySqlStates &= ~SKIPPING_STATES;
  reader.mariaDbStates &= ~SKIPPING_STATES;
};
