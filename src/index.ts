/**
 * Adapted from https://github.com/mysqljs/sqlstring/blob/cd528556b4b6bcf300c3db515026935dedf7cfa1/lib/SqlString.js
 * MIT LICENSE: https://github.com/mysqljs/sqlstring/blob/cd528556b4b6bcf300c3db515026935dedf7cfa1/LICENSE
 */

import type {
  Expand,
  PositionalQuery,
  Raw,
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

const COMMENT_VERSION_DIGITS = 5;

const executableCommentLocation = {
  outside: 0,
  inside: 1,
  noneAhead: 2,
  afterEnd: 3,
} as const;

const hasOwnProperty = Object.prototype.hasOwnProperty;

/** Counts the texts returned by `toSqlString`: any other value writes text that is empty or cannot form a comment with the characters around it. */
let sqlStringsWritten = 0;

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

const formsCommentDelimiter = (left: number, right: number): boolean =>
  (left === charCode.asterisk && right === charCode.slash) ||
  opensBlockComment(left, right);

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

const rejectHiddenCommentDelimiter = (
  sql: string,
  contextStart: number,
  contextEnd: number,
  skipperNests: boolean
): void => {
  const index = indexOfHiddenCommentDelimiter(
    sql,
    contextStart,
    contextEnd,
    skipperNests
  );

  if (index !== -1)
    throw new TypeError(
      `argument sql has ${sql.slice(index, index + 2)} at position ${index} in a string, identifier, or line comment inside an executable comment or optimizer hint, which a server that skips the comment reads as comment syntax: remove it from the comment`
    );
};

const rejectPlaceholderInVersion = (position: number): never => {
  throw new TypeError(
    `argument sql has a placeholder at position ${position} in the version of an executable comment, where its value would decide which servers run the comment: move the placeholder out of the version`
  );
};

const rejectOverlappingCommentEnd = (sql: string, commentEnd: number): void => {
  if (sql.charCodeAt(commentEnd + 2) === charCode.asterisk)
    throw new TypeError(
      `argument sql has */* at position ${commentEnd}, where a server ends an executable comment or optimizer hint but format reads the start of another comment: put a space between */ and *`
    );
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
    if (hasExecutableCommentMarker(sql, position))
      return sql.charCodeAt(position + 2) === charCode.uppercaseM
        ? plainMariaDbCommentEnd(sql, position, modeFlags)
        : -1;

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

    if (code === charCode.asterisk && nextCode === charCode.slash)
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

const rejectMissingValues = (
  placeholderPosition: number,
  values: null | undefined
): never => {
  throw new TypeError(
    `argument sql has a placeholder at position ${placeholderPosition}, but argument values is ${values}: pass an object that holds the value of each placeholder`
  );
};

const isInSetAssignmentList = (
  sql: string,
  setEnd: number,
  placeholderPosition: number,
  modeFlags: number
): boolean => {
  const length = sql.length;
  let depth = 0;
  let sawContent = false;
  let lastWasComma = false;

  for (let position = setEnd; position < placeholderPosition;) {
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
      if (--depth < 0) return false;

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
            if (matchesWord(sql, position, terminator, length)) return false;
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
      if (code === charCode.semicolon) return false;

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

const createSetAssignmentTest = (sql: string, modeFlags: number) => {
  let setIndex = NOT_SEARCHED;
  let nextSetIndex = -1;

  return (chunkIndex: number, placeholderPosition: number): boolean => {
    let previous = placeholderPosition - 1;

    while (previous >= chunkIndex && isWhitespace(sql.charCodeAt(previous)))
      previous--;

    const previousChar =
      previous >= chunkIndex ? toLower(sql.charCodeAt(previous)) : 0;
    const followsLetterOrComma =
      isAsciiLetter(previousChar) || previousChar === charCode.comma;

    if (!followsLetterOrComma) return false;

    if (setIndex === NOT_SEARCHED) {
      setIndex = findSetKeyword(sql, 0, modeFlags);
      nextSetIndex =
        setIndex === -1 ? -1 : findSetKeyword(sql, setIndex, modeFlags);
    }

    while (nextSetIndex !== -1 && nextSetIndex <= placeholderPosition) {
      setIndex = nextSetIndex;
      nextSetIndex = findSetKeyword(sql, nextSetIndex, modeFlags);
    }

    return (
      setIndex !== -1 &&
      setIndex <= placeholderPosition &&
      isInSetAssignmentList(sql, setIndex, placeholderPosition, modeFlags)
    );
  };
};

const createExecutableCommentLocator = (
  sql: string,
  modeFlags: number,
  firstOpener: number
) => {
  const versionedByDepth: boolean[] = [];

  let position = 0;
  let depth = 0;
  let skippableDepth = 0;
  let hintDepth = 0;
  let mariaDbDepth = 0;
  let nestsWithMariaDbComment = false;
  let versionEnd = -1;
  let commentEnd = -1;
  let nextOpener = firstOpener;

  const enterComment = (opener: number): void => {
    const marker = sql.charCodeAt(opener + 2);
    const isHint = marker === charCode.plus;
    const isMariaDb = marker === charCode.uppercaseM;
    const versionStart = isMariaDb ? opener + 4 : opener + 3;
    const digitsEnd = isHint ? versionStart : skipDigits(sql, versionStart);
    const isVersioned = digitsEnd - versionStart >= COMMENT_VERSION_DIGITS;

    if (mariaDbDepth !== 0 || (isMariaDb && depth > 0))
      nestsWithMariaDbComment = true;

    depth++;
    versionedByDepth[depth] = isVersioned;
    versionEnd = isHint ? -1 : digitsEnd;

    if (isHint) hintDepth = depth;
    if (isMariaDb && mariaDbDepth === 0) mariaDbDepth = depth;
    if (skippableDepth === 0 && (isHint || isVersioned || isMariaDb))
      skippableDepth = depth;
  };

  const leaveComment = (end: number): void => {
    if (hintDepth === depth) hintDepth = 0;
    if (skippableDepth === depth) skippableDepth = 0;
    if (mariaDbDepth === depth) mariaDbDepth = 0;

    depth--;

    if (depth > 0) return;

    // MySQL ends /*M! at its first */, and MariaDB ends a comment it runs at the first */ of a /*M! nested in it
    commentEnd = nestsWithMariaDbComment ? -1 : end;
    nestsWithMariaDbComment = false;
  };

  return (placeholderPosition: number): number => {
    if (depth === 0) {
      if (nextOpener !== -1 && nextOpener < position)
        nextOpener = indexOfExecutableCommentOpener(sql, position);

      if (nextOpener === -1) return executableCommentLocation.noneAhead;

      if (nextOpener > placeholderPosition) {
        position = placeholderPosition;

        return executableCommentLocation.outside;
      }
    }

    for (; position < placeholderPosition; position++) {
      const code = sql.charCodeAt(position);

      if (code === charCode.asterisk) {
        if (depth > 0 && sql.charCodeAt(position + 1) === charCode.slash) {
          rejectOverlappingCommentEnd(sql, position);
          leaveComment(position + 2);
        }

        continue;
      }

      if (code < 128 && MAY_OPEN_QUOTE_OR_COMMENT[code]) {
        const contextEnd = skipSqlContext(sql, position, modeFlags);

        if (contextEnd === -1) {
          if (hintDepth === 0 && opensExecutableComment(sql, position))
            enterComment(position);

          continue;
        }

        const isBlockComment = code === charCode.slash;

        if (
          isBlockComment &&
          depth > 0 &&
          (mariaDbDepth !== 0 || hasExecutableCommentMarker(sql, position))
        )
          nestsWithMariaDbComment = true;
        if (isBlockComment && hintDepth !== 0) leaveComment(contextEnd);

        if (!isBlockComment && skippableDepth !== 0)
          rejectHiddenCommentDelimiter(
            sql,
            position,
            contextEnd,
            hintDepth === 0 &&
              (versionedByDepth[depth] === true ||
                (nestsWithMariaDbComment &&
                  versionedByDepth[skippableDepth] === true))
          );

        position = contextEnd - 1;
      }
    }

    if (placeholderPosition === versionEnd)
      rejectPlaceholderInVersion(placeholderPosition);

    if (depth > 0) return executableCommentLocation.inside;

    return commentEnd === placeholderPosition
      ? executableCommentLocation.afterEnd
      : executableCommentLocation.outside;
  };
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
  let locateCommentEnd:
    ReturnType<typeof createExecutableCommentLocator> | undefined;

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
    if (locateCommentEnd === undefined)
      locateCommentEnd = createExecutableCommentLocator(
        sql,
        modeFlags,
        firstExecutableCommentOpener
      );

    return (
      locateCommentEnd(placeholderPosition) ===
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
        before === charCode.slash &&
        secondBefore === charCode.asterisk &&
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
        last === charCode.slash &&
        beforeLast === charCode.asterisk &&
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
  modeFlags: number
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
    if (!hasOwnProperty.call(object, key)) continue;

    const value = object[key];

    if (typeof value === 'function') continue;

    if (sql.length > 0) sql += ', ';
    sql += escapeId(key);
    sql += ' = ';
    sql += escapeValue(value, true, timezone, false, modeFlags);
  }

  return sql;
};

const writeNonEmptyAssignments = (
  object: Record<string, SqlValue> | Map<string, SqlValue>,
  timezone: Timezone | undefined,
  modeFlags: number
): string => {
  const sql = writeAssignments(object, timezone, modeFlags);

  if (sql.length === 0)
    throw new TypeError(
      'an object expanded into key = value pairs has no column to set: give it at least one column or skip the query'
    );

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

    case 'object': {
      if (isDate(value))
        return writeDate(value, timezone || 'local', modeFlags);
      if (isTemporal(value)) return writeTemporal(value, timezone, modeFlags);
      if (Array.isArray(value)) return writeList(value, timezone, modeFlags);
      if (value instanceof Set)
        return writeList(Array.from(value), timezone, modeFlags);
      if (Buffer.isBuffer(value)) return bufferToString(value);
      if (value instanceof Uint8Array)
        return bufferToString(Buffer.from(value));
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
    }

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

  let locateExecutableComment =
    firstExecutableCommentOpener === -1
      ? undefined
      : createExecutableCommentLocator(
          sql,
          modeFlags,
          firstExecutableCommentOpener
        );
  let isSetAssignment: ReturnType<typeof createSetAssignmentTest> | undefined;
  let isJoinedComment: ReturnType<typeof createJoinedCommentTest> | undefined;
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
    else if (!isExpandable(currentValue))
      escapedValue = escapeValue(
        currentValue,
        true,
        timezone,
        false,
        modeFlags
      );
    else if (isMark(currentValue))
      escapedValue = writeNonEmptyAssignments(
        currentValue.value,
        timezone,
        modeFlags
      );
    else {
      if (isSetAssignment === undefined)
        isSetAssignment = createSetAssignmentTest(sql, modeFlags);

      escapedValue = isSetAssignment(chunkIndex, placeholderPosition)
        ? writeNonEmptyAssignments(currentValue, timezone, modeFlags)
        : escapeValue(currentValue, true, timezone, false, modeFlags);
    }

    if (locateExecutableComment !== undefined) {
      const location = locateExecutableComment(placeholderPosition);

      if (location === executableCommentLocation.inside)
        rejectCommentDelimiter(
          sql,
          placeholderPosition,
          placeholderEnd,
          escapedValue
        );
      else if (location === executableCommentLocation.noneAhead)
        locateExecutableComment = undefined;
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
  if (!isMarkable(value))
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
  isExpandable(value);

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
  let placeholderPosition = findNextNamedOrPositional(sql, 0, modeFlags);

  if (placeholderPosition < 0) {
    if (placeholderPosition !== -1)
      rejectPlaceholderAfterAmbiguousQuote(
        sql,
        ~placeholderPosition,
        0,
        modeFlags
      );

    return { sql, values: [] };
  }

  if (values === undefined || values === null)
    return rejectMissingValues(placeholderPosition, values);

  const valuesByName = values as Readonly<Record<string, SqlValue>>;
  const positionalValues: SqlValue[] = [];
  let result = '';
  let chunkStart = 0;
  let questionMarks = 0;

  do {
    const isQuestionMark =
      sql.charCodeAt(placeholderPosition) === charCode.questionMark;
    const placeholderEnd = isQuestionMark
      ? placeholderPosition + 1
      : readNameEnd(sql, placeholderPosition + 1);
    const followsColon =
      placeholderPosition > chunkStart &&
      sql.charCodeAt(placeholderPosition - 1) === charCode.colon;

    positionalValues.push(
      isQuestionMark
        ? valuesByName[questionMarks++]
        : valuesByName[sql.slice(placeholderPosition + 1, placeholderEnd)]
    );

    result += followsColon
      ? sql.slice(chunkStart, placeholderPosition - 1) + '??'
      : sql.slice(chunkStart, placeholderPosition) + '?';
    chunkStart = placeholderEnd;
    placeholderPosition = findNextNamedOrPositional(
      sql,
      placeholderEnd,
      modeFlags
    );
  } while (placeholderPosition >= 0);

  if (placeholderPosition !== -1)
    rejectPlaceholderAfterAmbiguousQuote(
      sql,
      ~placeholderPosition,
      chunkStart,
      modeFlags
    );

  const length = sql.length;

  if (chunkStart < length)
    result += sql.slice(
      chunkStart,
      endsWithBareColon(sql, chunkStart, modeFlags) ? length - 1 : length
    );

  return { sql: result, values: positionalValues };
};
