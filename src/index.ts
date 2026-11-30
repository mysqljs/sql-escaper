/*!
 * Adapted from https://github.com/mysqljs/sqlstring/blob/cd528556b4b6bcf300c3db515026935dedf7cfa1/lib/SqlString.js
 * MIT LICENSE: https://github.com/mysqljs/sqlstring/blob/cd528556b4b6bcf300c3db515026935dedf7cfa1/LICENSE
 */

import type {
  CommentReader,
  Expand,
  PositionalQuery,
  Raw,
  SetListReader,
  SqlMode,
  SqlValue,
  TemporalValue,
  Timezone,
} from './types.js';
import { Buffer } from 'buffer';

export type {
  Expand,
  PositionalQuery,
  Raw,
  SqlMode,
  SqlValue,
  TemporalValue,
  Timezone,
} from './types.js';

/** Owned by every value `expand()` marks, and shared through the global registry by the CommonJS build, the ESM build, and every installed copy. */
export const EXPAND_SYMBOL: unique symbol = Symbol.for('sql-escaper.expand');

const MAY_OPEN_QUOTE_OR_COMMENT = new Uint8Array(128);

const SET_CLAUSE_TERMINATORS_BY_FIRST: Record<number, string[]> = {};

const SET_CLAUSE_TERMINATORS = [
  'where',
  'order',
  'group',
  'having',
  'limit',
  'union',
  'returning',
  'into',
  'for',
  'lock',
  'offset',
  'window',
  'procedure',
  'on',
] as const;

const regex = {
  backtick: /`/g,
  backslash: /\\/g,
  dot: /\./g,
  timezone: /([+\-\s])(\d\d):?(\d\d)?/,
  escapeChars: /[\0\b\t\n\r\x1a"'\\]/g,
  setOrKeyUpdate: /\b(?:set|key\s+update)\b/i,
} as const;

const sqlModeFlag = {
  ansiQuotes: 1,
  noBackslashEscapes: 2,
} as const;

/** Not a SQL mode: makes the scan return the bitwise NOT of an ambiguous quote's position instead of throwing. */
const scanFlag = {
  reportAmbiguousQuote: 4,
} as const;

const sqlModeByFlags: readonly (Readonly<SqlMode> | undefined)[] = [
  undefined,
  Object.freeze({ ansiQuotes: true, noBackslashEscapes: false }),
  Object.freeze({ ansiQuotes: false, noBackslashEscapes: true }),
  Object.freeze({ ansiQuotes: true, noBackslashEscapes: true }),
];

const charCode = {
  singleQuote: 39,
  doubleQuote: 34,
  backtick: 96,
  backslash: 92,
  hash: 35,
  dash: 45,
  slash: 47,
  asterisk: 42,
  exclamation: 33,
  plus: 43,
  uppercaseM: 77,
  questionMark: 63,
  colon: 58,
  comma: 44,
  openParen: 40,
  closeParen: 41,
  semicolon: 59,
  newline: 10,
  space: 32,
  tab: 9,
  carriageReturn: 13,
} as const;

const NOT_SEARCHED = -2;

const LEFT_SET_LIST = -1;

const COMMENT_VERSION_DIGITS = 5;

const executableCommentLocation = {
  outside: 0,
  inside: 1,
  noneAhead: 2,
  afterEnd: 3,
} as const;

/** How one server reads the text at a point. */
const readingState = {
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

const OUTSIDE_STATES = readingState.outside | readingState.strayComment;

const TOKENIZING_STATES = readingState.outside | readingState.running;

const NESTING_STATES = readingState.skipped | readingState.skippedInRunning;

const NON_NESTING_SKIPPING_STATES =
  readingState.strayComment |
  readingState.commentInRunning |
  readingState.commentInSkippedInRunning |
  readingState.commentInSkipped |
  readingState.plain;

const COMMENT_IN_SQL_STATES =
  readingState.strayComment |
  readingState.commentInRunning |
  readingState.plain;

const SKIPPING_STATES = NESTING_STATES | NON_NESTING_SKIPPING_STATES;

const INSIDE_STATES = (READING_STATE_SETS - 1) & ~OUTSIDE_STATES;

const commentConflict = {
  hiddenDelimiter: 0,
  overlappingEnd: 1,
  overlappingStart: 2,
  divergentEnd: 3,
} as const;

const hasOwnProperty = Object.prototype.hasOwnProperty;

/** Counts the texts returned by `toSqlString`: any other value writes text that is empty or cannot form a comment with the characters around it. */
let sqlStringsWritten = 0;

// Counts the executable comment and optimizer hint openers that a scan reads as SQL: a */* or /*/ can only hide a placeholder after one
let executableOpenersScanned = 0;

MAY_OPEN_QUOTE_OR_COMMENT[charCode.singleQuote] = 1;
MAY_OPEN_QUOTE_OR_COMMENT[charCode.doubleQuote] = 1;
MAY_OPEN_QUOTE_OR_COMMENT[charCode.backtick] = 1;
MAY_OPEN_QUOTE_OR_COMMENT[charCode.hash] = 1;
MAY_OPEN_QUOTE_OR_COMMENT[charCode.dash] = 1;
MAY_OPEN_QUOTE_OR_COMMENT[charCode.slash] = 1;

for (const word of SET_CLAUSE_TERMINATORS) {
  const first = word.charCodeAt(0);
  const bucket = SET_CLAUSE_TERMINATORS_BY_FIRST[first];

  if (bucket) bucket.push(word);
  else SET_CLAUSE_TERMINATORS_BY_FIRST[first] = [word];
}

const buildTransition = (
  successorsOf: (state: number) => number
): Uint16Array => {
  const table = new Uint16Array(READING_STATE_SETS);

  for (let states = 1; states < READING_STATE_SETS; states++)
    table[states] =
      table[states & (states - 1)]! | successorsOf(states & -states);

  return table;
};

const endSkippedComment = (state: number): number => {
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

const nestInSkippedComment = (state: number): number => {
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

const SKIPPED_COMMENT_ENDS = buildTransition(endSkippedComment);

const COMMENT_ENDS = buildTransition(endComment);

const SKIPPED_COMMENT_NESTS = buildTransition(nestInSkippedComment);

const PLAIN_COMMENT_OPENS = buildTransition(openPlainComment);

const RUNNING_COMMENT_OPENS = buildTransition(openRunningComment);

const VERSIONED_COMMENT_OPENS = buildTransition(openVersionedComment);

const NON_NESTING_COMMENT_OPENS = buildTransition(openNonNestingComment);

const isRecord = (value: unknown): value is Record<string, SqlValue> =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  !(value instanceof Set) &&
  !(value instanceof Map);

const toLower = (code: number): number => code | 32;

const isDigit = (code: number): boolean => code >= 48 && code <= 57;

const isAsciiLetter = (code: number): boolean => {
  const lower = toLower(code);

  return lower >= 97 && lower <= 122;
};

const isWordChar = (code: number): boolean =>
  isAsciiLetter(code) || isDigit(code) || code === 95;

const isWhitespace = (code: number): boolean =>
  code === charCode.space ||
  code === charCode.tab ||
  code === charCode.newline ||
  code === charCode.carriageReturn;

const matchesWord = (
  sql: string,
  position: number,
  word: string,
  length: number
): boolean => {
  const wordLength = word.length;

  for (let offset = 0; offset < wordLength; offset++)
    if (toLower(sql.charCodeAt(position + offset)) !== word.charCodeAt(offset))
      return false;

  return (
    (position === 0 || !isWordChar(sql.charCodeAt(position - 1))) &&
    (position + wordLength >= length ||
      !isWordChar(sql.charCodeAt(position + wordLength)))
  );
};

const skipLineComment = (sql: string, start: number): number => {
  const lineBreak = sql.indexOf('\n', start);

  return lineBreak === -1 ? sql.length : lineBreak + 1;
};

const skipQuotedWithoutEscapes = (
  sql: string,
  position: number,
  quote: number
): number => {
  const length = sql.length;

  for (let cursor = position + 1; cursor < length; cursor++) {
    if (sql.charCodeAt(cursor) !== quote) continue;
    if (sql.charCodeAt(cursor + 1) !== quote) return cursor + 1;

    cursor++;
  }

  return length;
};

const followsOddBackslashRun = (sql: string, position: number): boolean => {
  let runStart = position;

  while (sql.charCodeAt(runStart - 1) === charCode.backslash) runStart--;

  return ((position - runStart) & 1) === 1;
};

const hasExecutableCommentMarker = (
  sql: string,
  commentStart: number
): boolean => {
  const marker = sql.charCodeAt(commentStart + 2);

  return (
    marker === charCode.exclamation ||
    marker === charCode.plus ||
    (marker === charCode.uppercaseM &&
      sql.charCodeAt(commentStart + 3) === charCode.exclamation)
  );
};

const opensExecutableComment = (sql: string, position: number): boolean =>
  sql.charCodeAt(position) === charCode.slash &&
  sql.charCodeAt(position + 1) === charCode.asterisk &&
  hasExecutableCommentMarker(sql, position);

const indexOfExecutableCommentOpener = (sql: string, start: number): number => {
  for (
    let commentStart = sql.indexOf('/*', start);
    commentStart !== -1;
    commentStart = sql.indexOf('/*', commentStart + 2)
  )
    if (hasExecutableCommentMarker(sql, commentStart)) return commentStart;

  return -1;
};

const opensBlockComment = (left: number, right: number): boolean =>
  left === charCode.slash && right === charCode.asterisk;

const closesBlockComment = (left: number, right: number): boolean =>
  left === charCode.asterisk && right === charCode.slash;

const formsCommentDelimiter = (left: number, right: number): boolean =>
  closesBlockComment(left, right) || opensBlockComment(left, right);

const opensDashComment = (afterDashes: number): boolean =>
  Number.isNaN(afterDashes) || afterDashes <= charCode.space;

const formsDashComment = (
  first: number,
  second: number,
  afterDashes: number
): boolean =>
  first === charCode.dash &&
  second === charCode.dash &&
  opensDashComment(afterDashes);

const lastCodeOf = (text: string, fallback: number): number =>
  text.length > 0 ? text.charCodeAt(text.length - 1) : fallback;

const joinsComment = (
  secondBefore: number,
  before: number,
  after: number,
  secondAfter: number
): boolean =>
  opensBlockComment(before, after) ||
  formsDashComment(secondBefore, before, after) ||
  formsDashComment(before, after, secondAfter);

const rejectJoinedComment = (placeholderPosition: number): never => {
  throw new TypeError(
    `argument sql has a placeholder at position ${placeholderPosition} whose value forms /* or -- with the characters around it, which starts a comment: separate the placeholder from those characters with a space or parentheses`
  );
};

const writesCommentDelimiter = (
  text: string,
  before: number,
  after: number
): boolean => {
  const length = text.length;
  let previous = before;

  for (let index = 0; index < length; index++) {
    const code = text.charCodeAt(index);

    if (formsCommentDelimiter(previous, code)) return true;

    previous = code;
  }

  return formsCommentDelimiter(previous, after);
};

const rejectCommentDelimiter = (
  sql: string,
  placeholderPosition: number,
  placeholderEnd: number,
  text: string
): void => {
  if (
    writesCommentDelimiter(
      text,
      sql.charCodeAt(placeholderPosition - 1),
      sql.charCodeAt(placeholderEnd)
    )
  )
    throw new TypeError(
      `argument sql has a placeholder at position ${placeholderPosition} inside an executable comment or optimizer hint, and its value forms */ or /*, which a server that skips the comment reads as comment syntax: move the placeholder out of the comment`
    );
};

const skipDigits = (sql: string, start: number): number => {
  let end = start;

  while (isDigit(sql.charCodeAt(end))) end++;

  return end;
};

const indexOfHiddenCommentDelimiter = (
  sql: string,
  contextStart: number,
  contextEnd: number,
  skipperNests: boolean
): number => {
  const last = contextEnd - 1;

  for (let index = contextStart + 1; index < last; index++) {
    const code = sql.charCodeAt(index);

    if (
      formsCommentDelimiter(code, sql.charCodeAt(index + 1)) &&
      (skipperNests || code === charCode.asterisk)
    )
      return index;
  }

  return -1;
};

const rejectPlaceholderInVersion = (position: number): never => {
  throw new TypeError(
    `argument sql has a placeholder at position ${position} in the version of an executable comment, where its value would decide which servers run the comment: move the placeholder out of the version`
  );
};

const rejectCommentConflict = (
  sql: string,
  conflict: number,
  position: number
): never => {
  switch (conflict) {
    case commentConflict.hiddenDelimiter:
      throw new TypeError(
        `argument sql has ${sql.slice(position, position + 2)} at position ${position} in a string, identifier, or line comment inside an executable comment or optimizer hint, which a server that skips the comment reads as comment syntax: remove it from the comment`
      );
    case commentConflict.overlappingEnd:
      throw new TypeError(
        `argument sql has */* at position ${position}, where a server ends an executable comment or optimizer hint but format reads the start of another comment: put a space between */ and *`
      );
    case commentConflict.overlappingStart:
      throw new TypeError(
        `argument sql has /*/ at position ${position}, where a server that does not nest comments ends one but format reads the start of another: put a space between / and */`
      );
    default:
      throw new TypeError(
        `argument sql has */ at position ${position}, which servers that run the executable comments around it and servers that skip them read as the end of different comments: remove the comment nested in the executable comment or optimizer hint`
      );
  }
};

const rejectAmbiguousQuote = (position: number): never => {
  throw new TypeError(
    `argument sql has a quote after an odd number of backslashes at position ${position}, which the SQL modes read differently: pass the string that holds it as a value instead`
  );
};

const skipUnambiguousString = (
  sql: string,
  position: number,
  quote: number,
  modeFlags: number
): number => {
  const length = sql.length;

  for (let cursor = position + 1; cursor < length; cursor++) {
    if (sql.charCodeAt(cursor) !== quote) continue;
    if (followsOddBackslashRun(sql, cursor))
      return (modeFlags & scanFlag.reportAmbiguousQuote) === 0
        ? rejectAmbiguousQuote(cursor)
        : ~cursor;
    if (sql.charCodeAt(cursor + 1) !== quote) return cursor + 1;

    cursor++;
  }

  return length;
};

const skipSqlContext = (
  sql: string,
  position: number,
  modeFlags: number
): number => {
  const currentChar = sql.charCodeAt(position);

  if (
    currentChar === charCode.singleQuote ||
    currentChar === charCode.doubleQuote
  ) {
    if (
      (modeFlags & sqlModeFlag.ansiQuotes) !== 0 &&
      currentChar === charCode.doubleQuote
    )
      return skipQuotedWithoutEscapes(sql, position, currentChar);

    if ((modeFlags & sqlModeFlag.noBackslashEscapes) !== 0)
      return skipUnambiguousString(sql, position, currentChar, modeFlags);

    const length = sql.length;

    for (let cursor = position + 1; cursor < length; cursor++) {
      const code = sql.charCodeAt(cursor);

      if (code === charCode.backslash) cursor++;
      else if (code === currentChar) return cursor + 1;
    }

    return length;
  }

  if (currentChar === charCode.backtick)
    return skipQuotedWithoutEscapes(sql, position, currentChar);

  if (currentChar === charCode.hash) return skipLineComment(sql, position + 1);

  const nextChar = sql.charCodeAt(position + 1);

  if (currentChar === charCode.dash && nextChar === charCode.dash) {
    if (opensDashComment(sql.charCodeAt(position + 2)))
      return skipLineComment(sql, position + 2);

    return -1;
  }

  if (currentChar === charCode.slash && nextChar === charCode.asterisk) {
    if (hasExecutableCommentMarker(sql, position)) {
      const commentEnd =
        sql.charCodeAt(position + 2) === charCode.uppercaseM
          ? plainMariaDbCommentEnd(sql, position, modeFlags)
          : -1;

      if (commentEnd === -1)
        executableOpenersScanned = (executableOpenersScanned + 1) | 0;

      return commentEnd;
    }

    const commentEnd = sql.indexOf('*/', position + 2);

    return commentEnd === -1 ? sql.length : commentEnd + 2;
  }

  return -1;
};

// Every server ends a /*M! at its first */ when no string, identifier, or line comment holds that */ and no comment opens before it, and MariaDB nests on any /* in a versioned one it skips
const plainMariaDbCommentEnd = (
  sql: string,
  opener: number,
  modeFlags: number
): number => {
  const contentStart = opener + 4;
  const isVersioned =
    skipDigits(sql, contentStart) - contentStart >= COMMENT_VERSION_DIGITS;
  const length = sql.length;

  for (let position = contentStart; position < length; position++) {
    const code = sql.charCodeAt(position);
    const nextCode = sql.charCodeAt(position + 1);

    if (closesBlockComment(code, nextCode))
      return sql.charCodeAt(position + 2) === charCode.asterisk
        ? position + 2
        : -1;

    if (code >= 128 || !MAY_OPEN_QUOTE_OR_COMMENT[code]) continue;
    if (opensBlockComment(code, nextCode)) return -1;

    const contextEnd = skipSqlContext(
      sql,
      position,
      modeFlags | scanFlag.reportAmbiguousQuote
    );

    if (contextEnd < -1) return -1;
    if (contextEnd === -1) continue;
    if (
      indexOfHiddenCommentDelimiter(sql, position, contextEnd, isVersioned) !==
      -1
    )
      return -1;

    position = contextEnd - 1;
  }

  return -1;
};

const findNextPlaceholder = (
  sql: string,
  start: number,
  modeFlags: number
): number => {
  const sqlLength = sql.length;

  for (let position = start; position < sqlLength; position++) {
    const code = sql.charCodeAt(position);

    if (code === charCode.questionMark) return position;

    if (code < 128 && MAY_OPEN_QUOTE_OR_COMMENT[code]) {
      const contextEnd = skipSqlContext(sql, position, modeFlags);

      if (contextEnd !== -1) position = contextEnd - 1;
    }
  }

  return -1;
};

const rejectAmbiguousStringsAfter = (
  sql: string,
  placeholderPosition: number,
  modeFlags: number
): void => {
  let position = placeholderPosition;

  while (position !== -1)
    position = findNextPlaceholder(sql, position + 1, modeFlags);
};

const findNextQuestionMarkOrColon = (
  sql: string,
  start: number,
  modeFlags: number
): number => {
  const sqlLength = sql.length;

  for (let position = start; position < sqlLength; position++) {
    const code = sql.charCodeAt(position);

    if (code === charCode.questionMark || code === charCode.colon)
      return position;

    if (code < 128 && MAY_OPEN_QUOTE_OR_COMMENT[code]) {
      const contextEnd = skipSqlContext(sql, position, modeFlags);

      if (contextEnd < -1) return contextEnd;
      if (contextEnd !== -1) position = contextEnd - 1;
    }
  }

  return -1;
};

const startsName = (code: number): boolean =>
  isDigit(code) || isAsciiLetter(code);

const mayHoldPlaceholder = (sql: string): boolean => {
  for (
    let colonPosition = sql.indexOf(':');
    colonPosition !== -1;
    colonPosition = sql.indexOf(':', colonPosition + 1)
  )
    if (startsName(sql.charCodeAt(colonPosition + 1))) return true;

  return sql.includes('?');
};

const findNextNamedOrPositional = (
  sql: string,
  start: number,
  modeFlags: number
): number => {
  let marker = findNextQuestionMarkOrColon(sql, start, modeFlags);

  while (
    marker >= 0 &&
    sql.charCodeAt(marker) === charCode.colon &&
    !startsName(sql.charCodeAt(marker + 1))
  )
    marker = findNextQuestionMarkOrColon(sql, marker + 1, modeFlags);

  return marker;
};

const readNameEnd = (sql: string, start: number): number => {
  let end = start + 1;

  if (isDigit(sql.charCodeAt(start))) {
    while (isDigit(sql.charCodeAt(end))) end++;

    return end;
  }

  while (isWordChar(sql.charCodeAt(end))) end++;

  return end;
};

const skipPastAmbiguousQuote = (sql: string, position: number): number => {
  const quote = sql.charCodeAt(position);

  return sql.charCodeAt(position + 1) === quote
    ? skipQuotedWithoutEscapes(sql, position + 1, quote)
    : position + 1;
};

const rejectPlaceholderAfterAmbiguousQuote = (
  sql: string,
  quotePosition: number,
  searchStart: number,
  modeFlags: number
): void => {
  const withBackslashEscapes = modeFlags & ~sqlModeFlag.noBackslashEscapes;
  let next = findNextNamedOrPositional(
    sql,
    skipPastAmbiguousQuote(sql, quotePosition),
    modeFlags
  );

  while (next < -1)
    next = findNextNamedOrPositional(
      sql,
      skipPastAmbiguousQuote(sql, ~next),
      modeFlags
    );

  if (
    next !== -1 ||
    findNextNamedOrPositional(sql, searchStart, withBackslashEscapes) !== -1
  )
    rejectAmbiguousQuote(quotePosition);
};

const endsWithBareColon = (
  sql: string,
  start: number,
  modeFlags: number
): boolean => {
  const last = sql.length - 1;

  if (sql.charCodeAt(last) !== charCode.colon) return false;

  let marker = findNextQuestionMarkOrColon(sql, start, modeFlags);

  while (marker >= 0 && marker < last)
    marker = findNextQuestionMarkOrColon(sql, marker + 1, modeFlags);

  return marker === last;
};

const findNextConvertible = (
  sql: string,
  start: number,
  modeFlags: number
): number => {
  const position = findNextNamedOrPositional(sql, start, modeFlags);

  if (position >= -1) return position;

  rejectPlaceholderAfterAmbiguousQuote(sql, ~position, start, modeFlags);

  return -1;
};

const nearestPosition = (left: number, right: number): number => {
  if (left === -1) return right;
  if (right === -1 || left <= right) return left;

  return right;
};

const rejectMissingValues = (
  placeholderPosition: number,
  values: null | undefined
): never => {
  throw new TypeError(
    `argument sql has a placeholder at position ${placeholderPosition}, but argument values is ${values}: pass an object that holds the value of each placeholder`
  );
};

const createSetListReader = (setEnd: number): SetListReader => ({
  setEnd,
  position: setEnd,
  depth: 0,
  sawContent: false,
  lastWasComma: false,
});

const leaveSetList = (list: SetListReader): false => {
  list.position = LEFT_SET_LIST;

  return false;
};

/** Resumes where the previous call on the same list stopped: each call must pass a later placeholder. */
const isInSetAssignmentList = (
  sql: string,
  list: SetListReader,
  placeholderPosition: number,
  modeFlags: number
): boolean => {
  if (list.position === LEFT_SET_LIST) return false;

  const length = sql.length;
  let position = list.position;
  let depth = list.depth;
  let sawContent = list.sawContent;
  let lastWasComma = list.lastWasComma;

  while (position < placeholderPosition) {
    const code = sql.charCodeAt(position);

    if (code < 128 && MAY_OPEN_QUOTE_OR_COMMENT[code]) {
      const contextEnd = skipSqlContext(sql, position, modeFlags);

      if (contextEnd !== -1) {
        position = contextEnd;
        sawContent = true;
        lastWasComma = false;

        continue;
      }
    }

    if (isWhitespace(code)) {
      position++;
      continue;
    }

    if (code === charCode.openParen) {
      depth++;
      sawContent = true;
      lastWasComma = false;
      position++;

      continue;
    }

    if (code === charCode.closeParen) {
      if (--depth < 0) return leaveSetList(list);

      sawContent = true;
      lastWasComma = false;
      position++;

      continue;
    }

    if (isWordChar(code)) {
      if (depth === 0 && !isDigit(code)) {
        const bucket = SET_CLAUSE_TERMINATORS_BY_FIRST[toLower(code)];

        if (bucket)
          for (const terminator of bucket)
            if (matchesWord(sql, position, terminator, length))
              return leaveSetList(list);
      }

      do {
        position++;
      } while (
        position < placeholderPosition &&
        isWordChar(sql.charCodeAt(position))
      );

      sawContent = true;
      lastWasComma = false;

      continue;
    }

    if (depth === 0) {
      if (code === charCode.semicolon) return leaveSetList(list);

      if (code === charCode.comma) {
        lastWasComma = true;
        sawContent = true;
        position++;

        continue;
      }
    }

    sawContent = true;
    lastWasComma = false;
    position++;
  }

  list.position = position;
  list.depth = depth;
  list.sawContent = sawContent;
  list.lastWasComma = lastWasComma;

  return depth === 0 && (!sawContent || lastWasComma);
};

const findSetKeyword = (
  sql: string,
  startFrom: number,
  modeFlags: number
): number => {
  const length = sql.length;

  for (let position = startFrom; position < length; position++) {
    const code = sql.charCodeAt(position);

    if (code < 128 && MAY_OPEN_QUOTE_OR_COMMENT[code]) {
      const contextEnd = skipSqlContext(sql, position, modeFlags);

      if (contextEnd < -1) return contextEnd;
      if (contextEnd !== -1) {
        position = contextEnd - 1;
        continue;
      }
    }

    const lower = toLower(code);

    if (lower === 115 && matchesWord(sql, position, 'set', length))
      return position + 3;

    if (lower === 107 && matchesWord(sql, position, 'key', length)) {
      let cursor = position + 3;

      while (cursor < length && isWhitespace(sql.charCodeAt(cursor))) cursor++;

      if (matchesWord(sql, cursor, 'update', length)) return cursor + 6;
    }
  }

  return -1;
};

const followsLetterOrComma = (
  sql: string,
  chunkIndex: number,
  placeholderPosition: number
): boolean => {
  let previous = placeholderPosition - 1;

  while (previous >= chunkIndex && isWhitespace(sql.charCodeAt(previous)))
    previous--;

  const previousChar =
    previous >= chunkIndex ? toLower(sql.charCodeAt(previous)) : 0;

  return isAsciiLetter(previousChar) || previousChar === charCode.comma;
};

/** An ambiguous quote that the search for the next keyword meets after the placeholder throws when the placeholder is in an assignment list, and with `rejectsQuoteAheadOutsideList` wherever it is. */
const createSetAssignmentTest = (sql: string, modeFlags: number) => {
  const searchFlags = modeFlags | scanFlag.reportAmbiguousQuote;
  let setIndex = NOT_SEARCHED;
  let nextSetIndex = -1;
  let list: SetListReader | undefined;

  return (
    chunkIndex: number,
    placeholderPosition: number,
    rejectsQuoteAheadOutsideList: boolean
  ): boolean => {
    if (!followsLetterOrComma(sql, chunkIndex, placeholderPosition))
      return false;

    if (setIndex === NOT_SEARCHED) {
      setIndex = findSetKeyword(sql, 0, searchFlags);
      nextSetIndex =
        setIndex < 0 ? -1 : findSetKeyword(sql, setIndex, searchFlags);
    }

    while (nextSetIndex >= 0 && nextSetIndex <= placeholderPosition) {
      setIndex = nextSetIndex;
      nextSetIndex = findSetKeyword(sql, nextSetIndex, searchFlags);
    }

    if (rejectsQuoteAheadOutsideList) {
      if (setIndex < -1) rejectAmbiguousQuote(~setIndex);
      if (nextSetIndex < -1) rejectAmbiguousQuote(~nextSetIndex);
    }

    if (setIndex < 0 || setIndex > placeholderPosition) return false;
    if (list === undefined || list.setEnd !== setIndex)
      list = createSetListReader(setIndex);
    if (!isInSetAssignmentList(sql, list, placeholderPosition, modeFlags))
      return false;
    if (nextSetIndex < -1) rejectAmbiguousQuote(~nextSetIndex);

    return true;
  };
};

const versionStartOf = (sql: string, opener: number): number =>
  sql.charCodeAt(opener + 2) === charCode.uppercaseM ? opener + 4 : opener + 3;

const versionEndOf = (sql: string, opener: number): number =>
  sql.charCodeAt(opener + 2) === charCode.plus
    ? -1
    : skipDigits(sql, versionStartOf(sql, opener));

const openingTransitionOf = (
  sql: string,
  opener: number,
  readsMariaDbMarker: boolean
): Uint16Array => {
  const marker = sql.charCodeAt(opener + 2);

  if (
    marker === charCode.plus ||
    (marker === charCode.uppercaseM && !readsMariaDbMarker)
  )
    return NON_NESTING_COMMENT_OPENS;

  const versionStart = versionStartOf(sql, opener);

  return skipDigits(sql, versionStart) - versionStart >= COMMENT_VERSION_DIGITS
    ? VERSIONED_COMMENT_OPENS
    : RUNNING_COMMENT_OPENS;
};

/** Follows every way MySQL and MariaDB may read the executable comments and optimizer hints, whatever their version, and keeps the first point after which those readings, or format, disagree on where a comment ends. */
const createCommentReader = (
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

const recordConflict = (
  reader: CommentReader,
  at: number,
  kind: number
): void => {
  if (reader.conflictPosition !== -1) return;

  reader.conflictPosition = at;
  reader.conflict = kind;
};

const enterStackedComment = (reader: CommentReader, opener: number): void => {
  const sql = reader.sql;
  const marker = sql.charCodeAt(opener + 2);
  const isHint = marker === charCode.plus;
  const isMariaDb = marker === charCode.uppercaseM;
  const versionStart = versionStartOf(sql, opener);
  const digitsEnd = isHint ? versionStart : skipDigits(sql, versionStart);
  const isVersioned = digitsEnd - versionStart >= COMMENT_VERSION_DIGITS;

  if (
    reader.stackedMariaDbDepth !== 0 ||
    (isMariaDb && reader.stackedDepth > 0)
  )
    reader.stacksWithMariaDbComment = true;

  reader.stackedDepth++;
  reader.stackedVersioned[reader.stackedDepth] = isVersioned;
  reader.stackedVersionEnd = isHint ? -1 : digitsEnd;

  if (isHint) reader.stackedHintDepth = reader.stackedDepth;
  if (isMariaDb && reader.stackedMariaDbDepth === 0)
    reader.stackedMariaDbDepth = reader.stackedDepth;
  if (
    reader.stackedSkippableDepth === 0 &&
    (isHint || isVersioned || isMariaDb)
  )
    reader.stackedSkippableDepth = reader.stackedDepth;
};

const leaveStackedComment = (reader: CommentReader, end: number): void => {
  const depth = reader.stackedDepth;

  if (reader.stackedHintDepth === depth) reader.stackedHintDepth = 0;
  if (reader.stackedSkippableDepth === depth) reader.stackedSkippableDepth = 0;
  if (reader.stackedMariaDbDepth === depth) reader.stackedMariaDbDepth = 0;

  reader.stackedDepth = depth - 1;

  if (depth > 1) return;

  // MySQL ends /*M! at its first */, and MariaDB ends a comment it runs at the first */ of a /*M! nested in it
  reader.stackedEnd = reader.stacksWithMariaDbComment ? -1 : end;
  reader.stacksWithMariaDbComment = false;
};

const stackedSkipperNests = (reader: CommentReader): boolean =>
  reader.stackedSkippableDepth !== 0 &&
  reader.stackedHintDepth === 0 &&
  (reader.stackedVersioned[reader.stackedDepth] === true ||
    (reader.stacksWithMariaDbComment &&
      reader.stackedVersioned[reader.stackedSkippableDepth] === true));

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

const endCommentsAt = (
  reader: CommentReader,
  end: number,
  transition: Uint16Array
): void => {
  const statesBefore = reader.mySqlStates | reader.mariaDbStates;

  reader.mySqlStates = transition[reader.mySqlStates]!;
  reader.mariaDbStates = transition[reader.mariaDbStates]!;

  settleEnd(reader, end, statesBefore);
};

const openStrayComment = (
  reader: CommentReader,
  opener: number,
  readsMariaDbMarker: boolean
): number => {
  if (opensExecutableComment(reader.sql, opener))
    return openingTransitionOf(reader.sql, opener, readsMariaDbMarker)[
      readingState.outside
    ]!;

  reader.strayCommentStart = opener + 2;

  return readingState.strayComment;
};

const endWalkedComments = (
  states: number,
  enders: number,
  strayStates: number
): number => {
  const ended =
    COMMENT_ENDS[states & enders]! | (states & ~enders & ~readingState.outside);

  return (states & readingState.outside) === 0 ? ended : ended | strayStates;
};

const readCommentEnd = (reader: CommentReader, end: number): number => {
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

  if (opensAfter) {
    recordConflict(reader, end, commentConflict.overlappingEnd);

    if (endsReading) reader.overlappingSlashes.push(end + 1);
  }

  if (!endsReading) return end + 1;

  const opensStray = opensAfter && (states & readingState.outside) !== 0;

  reader.mySqlStates = endWalkedComments(
    reader.mySqlStates,
    enders,
    opensStray ? openStrayComment(reader, end + 1, false) : readingState.outside
  );
  reader.mariaDbStates = endWalkedComments(
    reader.mariaDbStates,
    enders,
    opensStray ? openStrayComment(reader, end + 1, true) : readingState.outside
  );

  settleEnd(reader, end, states);

  return end + 2;
};

const openComment = (reader: CommentReader, opener: number): void => {
  const sql = reader.sql;

  if (((reader.mySqlStates | reader.mariaDbStates) & TOKENIZING_STATES) !== 0)
    reader.versionEnd = versionEndOf(sql, opener);

  reader.mySqlStates = openingTransitionOf(sql, opener, false)[
    reader.mySqlStates
  ]!;
  reader.mariaDbStates = openingTransitionOf(sql, opener, true)[
    reader.mariaDbStates
  ]!;
};

const readOpener = (reader: CommentReader, opener: number): void => {
  if (reader.stackedHintDepth === 0) enterStackedComment(reader, opener);

  openComment(reader, opener);
};

const readBlockComment = (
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
    openComment(reader, start);
    endCommentsAt(reader, end - 2, COMMENT_ENDS);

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

  reader.mySqlStates = PLAIN_COMMENT_OPENS[reader.mySqlStates]!;
  reader.mariaDbStates = PLAIN_COMMENT_OPENS[reader.mariaDbStates]!;

  if (
    end - 2 > start + 1 &&
    closesBlockComment(sql.charCodeAt(end - 2), sql.charCodeAt(end - 1))
  )
    endCommentsAt(reader, end - 2, SKIPPED_COMMENT_ENDS);
};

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

const readSkippedText = (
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

const readAt = (reader: CommentReader, at: number): number => {
  const sql = reader.sql;
  const code = sql.charCodeAt(at);

  if (code === charCode.asterisk)
    return sql.charCodeAt(at + 1) === charCode.slash
      ? readCommentEnd(reader, at)
      : at + 1;

  if (code >= 128 || !MAY_OPEN_QUOTE_OR_COMMENT[code]) return at + 1;

  const contextEnd = skipSqlContext(sql, at, reader.modeFlags);

  if (contextEnd === -1) {
    if (opensExecutableComment(sql, at)) readOpener(reader, at);

    return at + 1;
  }

  if (contextEnd < -1) return sql.length;
  if (code === charCode.slash) readBlockComment(reader, at, contextEnd);
  else readSkippedText(reader, at, contextEnd);

  return contextEnd;
};

const isOutsideEveryComment = (reader: CommentReader): boolean =>
  reader.stackedDepth === 0 &&
  ((reader.mySqlStates | reader.mariaDbStates) & ~readingState.outside) === 0;

const nextOpenerFrom = (reader: CommentReader, position: number): number => {
  if (reader.nextOpener !== -1 && reader.nextOpener < position)
    reader.nextOpener = indexOfExecutableCommentOpener(reader.sql, position);

  return reader.nextOpener;
};

const advanceReader = (
  reader: CommentReader,
  limit: number,
  stopsAtConflict: boolean
): void => {
  let position = reader.position;

  while (position < limit) {
    if (stopsAtConflict && reader.conflictPosition !== -1) break;

    if (isOutsideEveryComment(reader)) {
      const nextOpener = nextOpenerFrom(reader, position);

      if (nextOpener === -1 || nextOpener >= limit) {
        position = limit;
        break;
      }
    }

    position = readAt(reader, position);
  }

  reader.position = position;
};

const locateInComments = (
  reader: CommentReader,
  placeholderPosition: number
): number => {
  if (
    reader.conflictPosition === -1 &&
    isOutsideEveryComment(reader) &&
    nextOpenerFrom(reader, reader.position) === -1
  )
    return executableCommentLocation.noneAhead;

  advanceReader(reader, placeholderPosition, true);

  if (
    reader.conflictPosition !== -1 &&
    reader.conflictPosition < placeholderPosition
  )
    rejectCommentConflict(reader.sql, reader.conflict, reader.conflictPosition);

  if (
    placeholderPosition === reader.versionEnd ||
    placeholderPosition === reader.stackedVersionEnd
  )
    rejectPlaceholderInVersion(placeholderPosition);

  if (
    reader.stackedDepth > 0 ||
    ((reader.mySqlStates | reader.mariaDbStates) & INSIDE_STATES) !== 0
  )
    return executableCommentLocation.inside;

  return reader.agreedEnd === placeholderPosition &&
    reader.stackedEnd === placeholderPosition
    ? executableCommentLocation.afterEnd
    : executableCommentLocation.outside;
};

// Blanks the / of each */* and /*/ at which a server ends a comment and goes on reading SQL
const maskOverlappingSlashes = (
  sql: string,
  modeFlags: number,
  firstOpener: number
): string => {
  if (
    firstOpener === -1 ||
    (sql.indexOf('*/*', firstOpener) === -1 &&
      sql.indexOf('/*/', firstOpener) === -1)
  )
    return sql;

  const reader = createCommentReader(
    sql,
    modeFlags | scanFlag.reportAmbiguousQuote,
    firstOpener
  );

  advanceReader(reader, sql.length, false);

  const slashes = reader.overlappingSlashes;
  const count = slashes.length;

  if (count === 0) return sql;

  let masked = '';
  let chunkStart = 0;

  for (let index = 0; index < count; index++) {
    const slash = slashes[index]!;

    masked += sql.slice(chunkStart, slash) + ' ';
    chunkStart = slash + 1;
  }

  return masked + sql.slice(chunkStart);
};

const findNextSwallowed = (
  maskedSql: string,
  start: number,
  modeFlags: number
): number => {
  const position = findNextNamedOrPositional(
    maskedSql,
    start,
    modeFlags | scanFlag.reportAmbiguousQuote
  );

  return Math.max(position, -1);
};

const findSwallowedPlaceholder = (
  sql: string,
  start: number,
  modeFlags: number
): number => {
  let position = findNextSwallowed(sql, start, modeFlags);

  while (position !== -1) {
    let end = position + 1;

    while (sql.charCodeAt(end) === charCode.questionMark) end++;

    if (
      sql.charCodeAt(position) === charCode.questionMark &&
      end - position <= 2
    )
      return position;

    position = findNextSwallowed(sql, end, modeFlags);
  }

  return -1;
};

const rejectSwallowedPlaceholder = (
  maskedSql: string,
  start: number,
  modeFlags: number,
  commentReader: CommentReader
): void => {
  const position = findSwallowedPlaceholder(maskedSql, start, modeFlags);

  if (position !== -1) locateInComments(commentReader, position);
};

// Rejects a placeholder that format reads in a string, identifier, or line comment, but that a server reads as SQL after it skipped a comment up to a */ hidden there
const rejectExposedPlaceholder = (
  sql: string,
  modeFlags: number,
  firstOpener: number,
  start: number
): void => {
  const firstEnd = sql.indexOf('*/', start);

  if (firstEnd === -1 || sql.indexOf('?', firstEnd + 2) === -1) return;

  const reader = createCommentReader(
    sql,
    modeFlags | scanFlag.reportAmbiguousQuote,
    firstOpener
  );

  reader.exposedPlaceholder = -1;
  advanceReader(reader, sql.length, false);

  if (reader.exposedPlaceholder !== -1)
    rejectCommentConflict(sql, reader.conflict, reader.conflictPosition);
};

const closesOwnComment = (text: string, modeFlags: number): boolean => {
  const length = text.length;

  for (let position = 0; position < length; position++) {
    const code = text.charCodeAt(position);

    if (code >= 128 || !MAY_OPEN_QUOTE_OR_COMMENT[code]) continue;

    if (opensBlockComment(code, text.charCodeAt(position + 1))) {
      const commentEnd = text.indexOf('*/', position + 2);

      if (commentEnd === -1) return false;
      if (commentEnd + 2 === length) return true;

      position = commentEnd + 1;
      continue;
    }

    const contextEnd = skipSqlContext(
      text,
      position,
      modeFlags | scanFlag.reportAmbiguousQuote
    );

    if (contextEnd < -1) return false;
    if (contextEnd !== -1) position = contextEnd - 1;
  }

  return false;
};

const createJoinedCommentTest = (
  sql: string,
  modeFlags: number,
  firstExecutableCommentOpener: number
) => {
  let scanPosition = 0;
  let blockCommentEnd = -1;
  let commentReader: CommentReader | undefined;

  const closesCommentBefore = (placeholderPosition: number): boolean => {
    for (; scanPosition < placeholderPosition; scanPosition++) {
      const code = sql.charCodeAt(scanPosition);

      if (code >= 128 || !MAY_OPEN_QUOTE_OR_COMMENT[code]) continue;

      const contextEnd = skipSqlContext(sql, scanPosition, modeFlags);

      if (contextEnd === -1) continue;
      if (code === charCode.slash) blockCommentEnd = contextEnd;

      scanPosition = contextEnd - 1;
    }

    if (blockCommentEnd === placeholderPosition) return true;
    if (firstExecutableCommentOpener === -1) return false;
    if (commentReader === undefined)
      commentReader = createCommentReader(
        sql,
        modeFlags,
        firstExecutableCommentOpener
      );

    return (
      locateInComments(commentReader, placeholderPosition) ===
      executableCommentLocation.afterEnd
    );
  };

  return (
    placeholderPosition: number,
    placeholderEnd: number,
    text: string,
    secondBefore: number
  ): boolean => {
    const before = sql.charCodeAt(placeholderPosition - 1);
    const next = sql.charCodeAt(placeholderEnd);
    const afterNext = sql.charCodeAt(placeholderEnd + 1);
    const length = text.length;
    const first = length > 0 ? text.charCodeAt(0) : next;
    const second =
      length > 1 ? text.charCodeAt(1) : length === 1 ? next : afterNext;

    if (
      joinsComment(secondBefore, before, first, second) &&
      !(
        closesBlockComment(secondBefore, before) &&
        closesCommentBefore(placeholderPosition)
      )
    )
      return true;

    if (length === 0) return false;

    const last = text.charCodeAt(length - 1);
    const beforeLast = length > 1 ? text.charCodeAt(length - 2) : before;

    return (
      joinsComment(beforeLast, last, next, afterNext) &&
      !(
        closesBlockComment(beforeLast, last) &&
        closesOwnComment(text, modeFlags)
      )
    );
  };
};

const isDate = (value: unknown): value is Date =>
  Object.prototype.toString.call(value) === '[object Date]';

const isTemporal = (value: unknown): value is TemporalValue =>
  Object.prototype.toString.call(value).startsWith('[object Temporal.');

const hasSqlString = (value: unknown): value is Raw =>
  typeof value === 'object' &&
  value !== null &&
  'toSqlString' in value &&
  typeof value.toSqlString === 'function';

const isOwn = <Key extends PropertyKey>(
  value: object,
  key: Key
): value is Record<Key, unknown> => hasOwnProperty.call(value, key);

const isExpandable = (value: object): value is Expand['value'] =>
  !(
    Array.isArray(value) ||
    value instanceof Uint8Array ||
    value instanceof Date ||
    hasSqlString(value) ||
    isDate(value)
  ) &&
  (isRecord(value) || value instanceof Map);

const isMarkable = (value: unknown): value is Expand['value'] =>
  typeof value === 'object' &&
  value !== null &&
  isExpandable(value) &&
  !hasOwnProperty.call(value, EXPAND_SYMBOL);

const isMark = (value: object): value is Expand =>
  isOwn(value, EXPAND_SYMBOL) &&
  value[EXPAND_SYMBOL] === true &&
  isOwn(value, 'value') &&
  isMarkable(value.value);

const isColumnList = (columns: unknown): columns is readonly string[] => {
  if (!Array.isArray(columns)) return false;

  const length = columns.length;

  for (let index = 0; index < length; index++)
    if (typeof columns[index] !== 'string') return false;

  return true;
};

const pickColumns = (
  value: Expand['value'],
  columns: readonly string[]
): Map<string, SqlValue> => {
  const picked = new Map<string, SqlValue>();

  if (value instanceof Map) {
    for (const column of columns)
      if (value.has(column)) picked.set(column, value.get(column));

    return picked;
  }

  for (const column of columns)
    if (hasOwnProperty.call(value, column)) picked.set(column, value[column]);

  return picked;
};

const escapeString = (value: string): string => {
  const escapeChars = regex.escapeChars;

  escapeChars.lastIndex = 0;

  const first = escapeChars.exec(value);

  if (first === null) return `'${value}'`;

  const length = value.length;

  let result = "'" + value.slice(0, first.index);
  let chunkStart = first.index;

  for (let index = first.index; index < length; index++) {
    let escaped: string;

    switch (value.charCodeAt(index)) {
      case 0:
        escaped = '\\0';
        break;
      case 8:
        escaped = '\\b';
        break;
      case 9:
        escaped = '\\t';
        break;
      case 10:
        escaped = '\\n';
        break;
      case 13:
        escaped = '\\r';
        break;
      case 26:
        escaped = '\\Z';
        break;
      case 34:
        escaped = '\\"';
        break;
      case 39:
        escaped = "\\'";
        break;
      case 92:
        escaped = '\\\\';
        break;
      default:
        continue;
    }

    result += value.slice(chunkStart, index) + escaped;
    chunkStart = index + 1;
  }

  return result + value.slice(chunkStart) + "'";
};

const quoteByDoubling = (value: string): string => {
  let quotePosition = value.indexOf("'");

  if (quotePosition === -1) return `'${value}'`;

  let result = "'";
  let chunkStart = 0;

  while (quotePosition !== -1) {
    result += value.slice(chunkStart, quotePosition + 1) + "'";
    chunkStart = quotePosition + 1;
    quotePosition = value.indexOf("'", chunkStart);
  }

  return result + value.slice(chunkStart) + "'";
};

const quoteString = (value: string): string => {
  const literal = quoteByDoubling(value);

  if (!value.includes('\\')) return literal;

  return `REPLACE(${literal.replace(regex.backslash, '\\%')}, '\\%', LEFT('\\%', 1))`;
};

const readNoBackslashEscapes = (sqlMode: SqlMode): boolean => {
  if (!hasOwnProperty.call(sqlMode, 'noBackslashEscapes')) return false;

  const noBackslashEscapes = sqlMode.noBackslashEscapes;

  if (noBackslashEscapes === undefined) return false;
  if (typeof noBackslashEscapes !== 'boolean')
    throw new TypeError(
      `sqlMode.noBackslashEscapes must be a boolean, received ${noBackslashEscapes === null ? 'null' : typeof noBackslashEscapes}`
    );

  return noBackslashEscapes;
};

const toModeFlags = (sqlMode: SqlMode | undefined): number => {
  if (sqlMode === undefined || sqlMode === null) return 0;

  return (
    (sqlMode.ansiQuotes === true ? sqlModeFlag.ansiQuotes : 0) |
    (readNoBackslashEscapes(sqlMode) ? sqlModeFlag.noBackslashEscapes : 0)
  );
};

const escapeText = (value: string, modeFlags: number): string =>
  (modeFlags & sqlModeFlag.noBackslashEscapes) === 0
    ? escapeString(value)
    : quoteString(value);

const pad2 = (value: number): string => (value < 10 ? '0' + value : '' + value);

const pad3 = (value: number): string =>
  value < 10 ? '00' + value : value < 100 ? '0' + value : '' + value;

const pad4 = (value: number): string =>
  value < 10
    ? '000' + value
    : value < 100
      ? '00' + value
      : value < 1000
        ? '0' + value
        : '' + value;

const convertTimezone = (timezone: Timezone): number | false => {
  if (timezone === 'Z') return 0;

  const timezoneMatch = timezone.match(regex.timezone);

  if (timezoneMatch)
    return (
      (timezoneMatch[1] === '-' ? -1 : 1) *
      (Number.parseInt(timezoneMatch[2]!, 10) +
        (timezoneMatch[3] ? Number.parseInt(timezoneMatch[3], 10) : 0) / 60) *
      60
    );

  return false;
};

const writeDate = (
  date: Date,
  timezone: Timezone,
  modeFlags: number
): string => {
  if (Number.isNaN(date.getTime())) return 'NULL';

  let year: number;
  let month: number;
  let day: number;
  let hour: number;
  let minute: number;
  let second: number;
  let millisecond: number;

  if (timezone === 'local') {
    year = date.getFullYear();
    month = date.getMonth() + 1;
    day = date.getDate();
    hour = date.getHours();
    minute = date.getMinutes();
    second = date.getSeconds();
    millisecond = date.getMilliseconds();
  } else {
    const timezoneOffsetMinutes = convertTimezone(timezone);
    let time = date.getTime();

    if (timezoneOffsetMinutes !== false && timezoneOffsetMinutes !== 0)
      time += timezoneOffsetMinutes * 60000;

    const adjustedDate = new Date(time);

    year = adjustedDate.getUTCFullYear();
    month = adjustedDate.getUTCMonth() + 1;
    day = adjustedDate.getUTCDate();
    hour = adjustedDate.getUTCHours();
    minute = adjustedDate.getUTCMinutes();
    second = adjustedDate.getUTCSeconds();
    millisecond = adjustedDate.getUTCMilliseconds();
  }

  return escapeText(
    pad4(year) +
      '-' +
      pad2(month) +
      '-' +
      pad2(day) +
      ' ' +
      pad2(hour) +
      ':' +
      pad2(minute) +
      ':' +
      pad2(second) +
      '.' +
      pad3(millisecond),
    modeFlags
  );
};

export const dateToString = (
  date: Date,
  timezone: Timezone,
  sqlMode?: SqlMode
): string => writeDate(date, timezone, toModeFlags(sqlMode));

const writeTemporal = (
  value: TemporalValue,
  timezone: Timezone | undefined,
  modeFlags: number
): string => {
  if (typeof value.epochMilliseconds === 'number')
    return writeDate(
      new Date(value.epochMilliseconds),
      timezone || 'local',
      modeFlags
    );

  if (value[Symbol.toStringTag] === 'Temporal.PlainDateTime')
    return escapeText(value.toString().replace('T', ' '), modeFlags);

  return escapeText(value.toString(), modeFlags);
};

export const temporalToString = (
  value: TemporalValue,
  timezone?: Timezone,
  sqlMode?: SqlMode
): string => writeTemporal(value, timezone, toModeFlags(sqlMode));

export const escapeId = (
  value: SqlValue,
  forbidQualified?: boolean
): string => {
  if (Array.isArray(value)) {
    const length = value.length;
    let sql = '';

    for (let index = 0; index < length; index++) {
      if (index > 0) sql += ', ';

      sql += escapeId(value[index], forbidQualified);
    }

    return sql;
  }

  const identifier = String(value);

  if (identifier.indexOf('`') === -1) {
    if (
      forbidQualified ||
      identifier.indexOf('.') === -1 ||
      identifier.indexOf('->') !== -1
    )
      return `\`${identifier}\``;

    return `\`${identifier.replace(regex.dot, '`.`')}\``;
  }

  const quoted = identifier.replace(regex.backtick, '``');

  if (forbidQualified || identifier.indexOf('->') !== -1)
    return `\`${quoted}\``;

  return `\`${quoted.replace(regex.dot, '`.`')}\``;
};

const writeAssignments = (
  object: Record<string, SqlValue> | Map<string, SqlValue>,
  timezone: Timezone | undefined,
  modeFlags: number,
  omittedKey?: string
): string => {
  let sql = '';

  if (object instanceof Map) {
    for (const [key, value] of object) {
      if (typeof value === 'function') continue;

      if (sql.length > 0) sql += ', ';
      sql += escapeId(String(key));
      sql += ' = ';
      sql += escapeValue(value, true, timezone, false, modeFlags);
    }

    return sql;
  }

  for (const key in object) {
    if (key === omittedKey || !hasOwnProperty.call(object, key)) continue;

    const value = object[key];

    if (typeof value === 'function') continue;

    if (sql.length > 0) sql += ', ';
    sql += escapeId(key);
    sql += ' = ';
    sql += escapeValue(value, true, timezone, false, modeFlags);
  }

  return sql;
};

const rejectNoColumnToSet = (): never => {
  throw new TypeError(
    'an object expanded into key = value pairs has no column to set: give it at least one column or skip the query'
  );
};

const writeNonEmptyAssignments = (
  object: Record<string, SqlValue> | Map<string, SqlValue>,
  timezone: Timezone | undefined,
  modeFlags: number,
  omittedKey?: string
): string => {
  const sql = writeAssignments(object, timezone, modeFlags, omittedKey);

  if (sql.length === 0) rejectNoColumnToSet();

  return sql;
};

/** Turns every own key of the object into a column. For an object the code did not build, limit the columns with `escape(expand(object, columns))` instead. */
export const objectToValues = (
  object: Record<string, SqlValue> | Map<string, SqlValue>,
  timezone?: Timezone,
  sqlMode?: SqlMode
): string => writeAssignments(object, timezone, toModeFlags(sqlMode));

export const bufferToString = (buffer: Buffer): string =>
  `X${escapeString(buffer.toString('hex'))}`;

const writeList = (
  array: SqlValue[],
  timezone: Timezone | undefined,
  modeFlags: number
): string => {
  const length = array.length;
  let sql = '';

  for (let index = 0; index < length; index++) {
    if (index > 0) sql += ', ';

    const value = array[index];

    if (Array.isArray(value))
      sql += `(${writeList(value, timezone, modeFlags)})`;
    else if (value instanceof Set)
      sql += `(${writeList(Array.from(value), timezone, modeFlags)})`;
    else sql += escapeValue(value, true, timezone, false, modeFlags);
  }

  return sql;
};

export const arrayToList = (
  array: SqlValue[],
  timezone?: Timezone,
  sqlMode?: SqlMode
): string => writeList(array, timezone, toModeFlags(sqlMode));

// biome-ignore lint/complexity/useMaxParams: an options object would allocate on every escaped value
const escapeNonDateObject = (
  value: Extract<SqlValue, object>,
  stringifyObjects: boolean | undefined,
  timezone: Timezone | undefined,
  topLevel: boolean,
  modeFlags: number
): string => {
  if (isTemporal(value)) return writeTemporal(value, timezone, modeFlags);
  if (Array.isArray(value)) return writeList(value, timezone, modeFlags);
  if (value instanceof Set)
    return writeList(Array.from(value), timezone, modeFlags);
  if (Buffer.isBuffer(value)) return bufferToString(value);
  if (value instanceof Uint8Array) return bufferToString(Buffer.from(value));
  if (hasSqlString(value)) {
    sqlStringsWritten = (sqlStringsWritten + 1) | 0;

    return String(value.toSqlString(sqlModeByFlags[modeFlags]));
  }
  if (topLevel && isMark(value))
    return writeNonEmptyAssignments(value.value, timezone, modeFlags);
  if (!(stringifyObjects === undefined || stringifyObjects === null))
    return escapeText(String(value), modeFlags);
  if (isRecord(value) || value instanceof Map)
    return writeNonEmptyAssignments(value, timezone, modeFlags);

  return escapeText(String(value), modeFlags);
};

// biome-ignore lint/complexity/useMaxParams: an options object would allocate on every escaped value
const escapeValue = (
  value: SqlValue,
  stringifyObjects: boolean | undefined,
  timezone: Timezone | undefined,
  topLevel: boolean,
  modeFlags: number
): string => {
  if (value === undefined || value === null) return 'NULL';

  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false';

    case 'number':
    case 'bigint':
      return value + '';

    case 'object':
      return isDate(value)
        ? writeDate(value, timezone || 'local', modeFlags)
        : escapeNonDateObject(
            value,
            stringifyObjects,
            timezone,
            topLevel,
            modeFlags
          );

    case 'string':
      return escapeText(value, modeFlags);

    default:
      return escapeText(String(value), modeFlags);
  }
};

export const escape = (
  value: SqlValue,
  stringifyObjects?: boolean,
  timezone?: Timezone,
  sqlMode?: SqlMode
): string =>
  escapeValue(value, stringifyObjects, timezone, true, toModeFlags(sqlMode));

// biome-ignore lint/complexity/useMaxParams: the first four parameters keep sqlstring's positional API
export const format = (
  sql: string,
  values?: SqlValue | SqlValue[],
  stringifyObjects?: boolean,
  timezone?: Timezone,
  sqlMode?: SqlMode
): string => {
  if (values === undefined || values === null) return sql;

  const valuesArray: SqlValue[] = Array.isArray(values) ? values : [values];
  const length = valuesArray.length;

  if (length === 0) return sql;

  const modeFlags = toModeFlags(sqlMode);
  const firstExecutableCommentOpener = indexOfExecutableCommentOpener(sql, 0);
  let commentReader =
    firstExecutableCommentOpener === -1
      ? undefined
      : createCommentReader(sql, modeFlags, firstExecutableCommentOpener);
  let isSetAssignment: ReturnType<typeof createSetAssignmentTest> | undefined;
  let isJoinedComment: ReturnType<typeof createJoinedCommentTest> | undefined;
  let firstPossibleKeyword = NOT_SEARCHED;
  let result = '';
  let previousText = '';
  let previousPosition = 0;
  let chunkIndex = 0;
  let valuesIndex = 0;
  let placeholderPosition = findNextPlaceholder(sql, 0, modeFlags);

  while (valuesIndex < length && placeholderPosition !== -1) {
    let placeholderEnd = placeholderPosition + 1;

    while (sql.charCodeAt(placeholderEnd) === charCode.questionMark)
      placeholderEnd++;

    const placeholderLength = placeholderEnd - placeholderPosition;

    if (placeholderLength > 2) {
      placeholderPosition = findNextPlaceholder(sql, placeholderEnd, modeFlags);
      continue;
    }

    const currentValue = valuesArray[valuesIndex];
    const sqlStringsBefore = sqlStringsWritten;
    let escapedValue: string;

    if (placeholderLength === 2) escapedValue = escapeId(currentValue);
    else if (
      typeof currentValue === 'number' ||
      typeof currentValue === 'bigint'
    )
      escapedValue = `${currentValue}`;
    else if (
      typeof currentValue !== 'object' ||
      currentValue === null ||
      stringifyObjects
    )
      escapedValue = escapeValue(
        currentValue,
        stringifyObjects,
        timezone,
        true,
        modeFlags
      );
    else if (!isExpandable(currentValue)) {
      if (isDate(currentValue)) {
        if (followsLetterOrComma(sql, chunkIndex, placeholderPosition)) {
          if (firstPossibleKeyword === NOT_SEARCHED)
            firstPossibleKeyword = sql.search(regex.setOrKeyUpdate);

          if (
            firstPossibleKeyword !== -1 &&
            firstPossibleKeyword < placeholderPosition
          ) {
            if (isSetAssignment === undefined)
              isSetAssignment = createSetAssignmentTest(sql, modeFlags);
            if (isSetAssignment(chunkIndex, placeholderPosition, false))
              rejectNoColumnToSet();
          }
        }

        escapedValue = writeDate(currentValue, timezone || 'local', modeFlags);
      } else
        escapedValue = escapeNonDateObject(
          currentValue,
          true,
          timezone,
          false,
          modeFlags
        );
    } else if (!isMark(currentValue)) {
      if (isSetAssignment === undefined)
        isSetAssignment = createSetAssignmentTest(sql, modeFlags);

      escapedValue = isSetAssignment(chunkIndex, placeholderPosition, true)
        ? writeNonEmptyAssignments(currentValue, timezone, modeFlags)
        : escapeValue(currentValue, true, timezone, false, modeFlags);
    } else if (isTemporal(currentValue)) {
      const mark: Expand = currentValue;

      if (isSetAssignment === undefined)
        isSetAssignment = createSetAssignmentTest(sql, modeFlags);

      escapedValue = isSetAssignment(chunkIndex, placeholderPosition, true)
        ? writeNonEmptyAssignments(mark, timezone, modeFlags, 'value')
        : escapeValue(currentValue, true, timezone, false, modeFlags);
    } else
      escapedValue = writeNonEmptyAssignments(
        currentValue.value,
        timezone,
        modeFlags
      );

    if (commentReader !== undefined) {
      const location = locateInComments(commentReader, placeholderPosition);

      if (location === executableCommentLocation.inside)
        rejectCommentDelimiter(
          sql,
          placeholderPosition,
          placeholderEnd,
          escapedValue
        );
      else if (location === executableCommentLocation.noneAhead)
        commentReader = undefined;
    }

    if (escapedValue.length === 0 || sqlStringsWritten !== sqlStringsBefore) {
      if (isJoinedComment === undefined)
        isJoinedComment = createJoinedCommentTest(
          sql,
          modeFlags,
          firstExecutableCommentOpener
        );

      if (
        isJoinedComment(
          placeholderPosition,
          placeholderEnd,
          escapedValue,
          placeholderPosition - 1 > chunkIndex
            ? sql.charCodeAt(placeholderPosition - 2)
            : lastCodeOf(previousText, sql.charCodeAt(previousPosition - 1))
        )
      )
        rejectJoinedComment(placeholderPosition);
    }

    result += sql.slice(chunkIndex, placeholderPosition);
    result += escapedValue;
    previousText = escapedValue;
    previousPosition = placeholderPosition;
    chunkIndex = placeholderEnd;
    valuesIndex++;
    placeholderPosition = findNextPlaceholder(sql, placeholderEnd, modeFlags);
  }

  if (valuesIndex < length && commentReader !== undefined) {
    const maskedSql = maskOverlappingSlashes(
      sql,
      modeFlags,
      firstExecutableCommentOpener
    );

    if (maskedSql !== sql)
      rejectSwallowedPlaceholder(
        maskedSql,
        chunkIndex,
        modeFlags,
        commentReader
      );

    rejectExposedPlaceholder(
      sql,
      modeFlags,
      firstExecutableCommentOpener,
      chunkIndex
    );
  }

  if ((modeFlags & sqlModeFlag.noBackslashEscapes) !== 0)
    rejectAmbiguousStringsAfter(sql, placeholderPosition, modeFlags);

  if (chunkIndex === 0) return sql;
  if (chunkIndex < sql.length) return result + sql.slice(chunkIndex);

  return result;
};

export const raw = (sql: string): Raw => {
  if (typeof sql !== 'string')
    throw new TypeError('argument sql must be a string');

  return {
    toSqlString: () => sql,
  };
};

export const expand = (
  value: Record<string, unknown> | Map<string, SqlValue>,
  columns?: readonly string[]
): Expand => {
  if (!isMarkable(value) || isTemporal(value))
    throw new TypeError('argument value must be an object or a Map');

  if (columns === undefined) return { [EXPAND_SYMBOL]: true, value };

  if (!isColumnList(columns))
    throw new TypeError('argument columns must be an array of strings');

  return { [EXPAND_SYMBOL]: true, value: pickColumns(value, columns) };
};

/** Tells whether `format` and `escape` write the value as a mark of `expand()`, including one made by another installed copy. */
export const isExpand = (value: unknown): value is Expand =>
  typeof value === 'object' &&
  value !== null &&
  isMark(value) &&
  isExpandable(value) &&
  !isTemporal(value);

const maskForPositional = (sql: string, modeFlags: number): string =>
  maskOverlappingSlashes(
    sql,
    modeFlags,
    indexOfExecutableCommentOpener(sql, 0)
  );

/** Turns `:name` into `?` and `::name` into `??`, with the values in placeholder order and nothing escaped. A placeholder inside a string, an identifier, or a comment is left as written. */
export const toPositional = (
  sql: string,
  values?: object,
  sqlMode?: SqlMode
): PositionalQuery => {
  if (typeof sql !== 'string')
    throw new TypeError('argument sql must be a string');

  if (!mayHoldPlaceholder(sql)) return { sql, values: [] };

  const modeFlags = toModeFlags(sqlMode) | scanFlag.reportAmbiguousQuote;
  const openersBefore = executableOpenersScanned;
  let placeholderPosition = findNextConvertible(sql, 0, modeFlags);
  let readsOverlaps = executableOpenersScanned === openersBefore;
  let maskedSql = readsOverlaps ? sql : maskForPositional(sql, modeFlags);
  let swallowedPosition =
    maskedSql === sql ? -1 : findNextSwallowed(maskedSql, 0, modeFlags);
  let position = nearestPosition(placeholderPosition, swallowedPosition);

  if (position === -1) return { sql, values: [] };

  if (values === undefined || values === null)
    return rejectMissingValues(position, values);

  const valuesByName = values as Readonly<Record<string, SqlValue>>;
  const positionalValues: SqlValue[] = [];
  let result = '';
  let chunkStart = 0;
  let questionMarks = 0;

  do {
    const isQuestionMark = sql.charCodeAt(position) === charCode.questionMark;
    const placeholderEnd = isQuestionMark
      ? position + 1
      : readNameEnd(sql, position + 1);
    const followsColon =
      position > chunkStart && sql.charCodeAt(position - 1) === charCode.colon;

    positionalValues.push(
      isQuestionMark
        ? valuesByName[questionMarks++]
        : valuesByName[sql.slice(position + 1, placeholderEnd)]
    );

    result += followsColon
      ? sql.slice(chunkStart, position - 1) + '??'
      : sql.slice(chunkStart, position) + '?';
    chunkStart = placeholderEnd;

    if (position === placeholderPosition)
      placeholderPosition = findNextConvertible(sql, placeholderEnd, modeFlags);

    if (position === swallowedPosition)
      swallowedPosition = findNextSwallowed(
        maskedSql,
        placeholderEnd,
        modeFlags
      );

    if (readsOverlaps && executableOpenersScanned !== openersBefore) {
      readsOverlaps = false;
      maskedSql = maskForPositional(sql, modeFlags);

      if (maskedSql !== sql)
        swallowedPosition = findNextSwallowed(
          maskedSql,
          placeholderEnd,
          modeFlags
        );
    }

    position = nearestPosition(placeholderPosition, swallowedPosition);
  } while (position !== -1);

  const length = sql.length;

  if (chunkStart < length)
    result += sql.slice(
      chunkStart,
      endsWithBareColon(sql, chunkStart, modeFlags) ? length - 1 : length
    );

  return { sql: result, values: positionalValues };
};
