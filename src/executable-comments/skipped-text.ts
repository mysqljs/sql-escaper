import type { CommentReader } from '../types.js';
import { scanFlag, sqlModeFlag } from '../mode-flags.js';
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
  endComments,
  NESTING_STATES,
  nestInSkippedComments,
  SKIPPING_STATES,
  TOKENIZING_STATES,
} from './reading-states.js';
import { serverReading } from './server-reading.js';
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
      current = nestInSkippedComments(current);
      index++;
    } else if (closesBlockComment(code, nextCode)) {
      current = endComments(current);
      index++;

      if ((current & TOKENIZING_STATES) !== 0) return ~(index + 1);
    }
  }

  return current;
};

// Past the end, format's reading, with every /*M! read as the plain comment MySQL reads, then, where it finds nothing, the servers' own, whose result stays apart from format's
const recordExposedPlaceholder = (
  reader: CommentReader,
  sqlStart: number,
  skippingState: number,
  readsMariaDbMarker: boolean
): void => {
  if (reader.exposedPlaceholder !== -1) return;

  const sql = reader.sql;
  const formatReading = readsMariaDbMarker
    ? sql
    : sql.split('/*M!').join('/*  ');

  reader.exposedPlaceholder = findSwallowedPlaceholder(
    formatReading,
    sqlStart,
    reader.modeFlags
  );

  // Under noBackslashEscapes, toPositional's last check also reads past the end as a server in the default mode, where a quote after an odd number of backslashes ends no string
  if (
    reader.exposedPlaceholder === -1 &&
    (reader.modeFlags &
      (sqlModeFlag.noBackslashEscapes |
        scanFlag.positionalReading |
        scanFlag.rejectReadByServers)) ===
      (sqlModeFlag.noBackslashEscapes |
        scanFlag.positionalReading |
        scanFlag.rejectReadByServers)
  )
    reader.exposedPlaceholder = findSwallowedPlaceholder(
      formatReading,
      sqlStart,
      reader.modeFlags &
        ~(sqlModeFlag.noBackslashEscapes | scanFlag.readAmbiguousQuoteInMode)
    );

  // Without a comment, or a $ that MySQL 8.1 and later may read as dollar-quoted text, past the end, the servers read what format reads, past an ambiguous quote too, which format, plans, and toPositional read in the mode under noBackslashEscapes
  if (
    reader.exposedPlaceholder === -1 &&
    (sql.indexOf('/*', sqlStart) !== -1 ||
      (!readsMariaDbMarker && sql.indexOf('$', sqlStart) !== -1))
  )
    serverReading.search(reader, sqlStart, skippingState, readsMariaDbMarker);
};

export const passSkippingReadings = (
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
    const skippingState = skipping & -skipping;
    const state = passHiddenDelimiters(reader.sql, start, end, skippingState);

    if (state >= 0) passed |= state;
    else
      recordExposedPlaceholder(
        reader,
        ~state,
        skippingState,
        readsMariaDbMarker
      );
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
    reader.mySqlStates = nestInSkippedComments(reader.mySqlStates);
    reader.mariaDbStates = nestInSkippedComments(reader.mariaDbStates);

    return;
  }

  reader.mySqlStates &= ~SKIPPING_STATES;
  reader.mariaDbStates &= ~SKIPPING_STATES;
};
