import { scanFlag, sqlModeFlag } from '../mode-flags.js';
import {
  charCode,
  isAsciiLetter,
  isDigit,
  isWordCharacter,
  MAY_OPEN_QUOTE_OR_COMMENT,
} from '../scanning/characters.js';
import {
  rejectAmbiguousQuote,
  skipQuotedWithoutEscapes,
  skipSqlContext,
} from '../scanning/sql-context.js';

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

      if (contextEnd < -1)
        return code === charCode.slash
          ? findNextConvertiblePastComment(
              sql,
              position,
              ~contextEnd,
              modeFlags
            )
          : contextEnd;
      if (contextEnd !== -1) position = contextEnd - 1;
    }
  }

  return -1;
};

const startsName = (code: number): boolean =>
  isDigit(code) || isAsciiLetter(code);

export const mayHoldPlaceholder = (sql: string): boolean => {
  for (
    let colonPosition = sql.indexOf(':');
    colonPosition !== -1;
    colonPosition = sql.indexOf(':', colonPosition + 1)
  )
    if (startsName(sql.charCodeAt(colonPosition + 1))) return true;

  return sql.includes('?');
};

export const findNextNamedOrPositional = (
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

export const readNameEnd = (sql: string, start: number): number => {
  let end = start + 1;

  if (isDigit(sql.charCodeAt(start))) {
    while (isDigit(sql.charCodeAt(end))) end++;

    return end;
  }

  while (isWordCharacter(sql.charCodeAt(end))) end++;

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
  const withCommentsAsSql = modeFlags & ~scanFlag.reportAmbiguousCommentEnd;
  const withBackslashEscapes = modeFlags & ~sqlModeFlag.noBackslashEscapes;
  let next = findNextNamedOrPositional(
    sql,
    skipPastAmbiguousQuote(sql, quotePosition),
    withCommentsAsSql
  );

  while (next < -1)
    next = findNextNamedOrPositional(
      sql,
      skipPastAmbiguousQuote(sql, ~next),
      withCommentsAsSql
    );

  if (
    next !== -1 ||
    findNextNamedOrPositional(sql, searchStart, withBackslashEscapes) !== -1
  )
    rejectAmbiguousQuote(quotePosition);
};

// A MariaDB comment that only the declared mode ends right before *: its names stay as written, and its ambiguous quote rejects what it rejected when the comment was read as SQL
const findNextConvertiblePastComment = (
  sql: string,
  opener: number,
  quotePosition: number,
  modeFlags: number
): number => {
  let searchStart = opener;
  let placeholder = findNextNamedOrPositional(sql, opener + 1, modeFlags);

  while (placeholder >= 0) {
    searchStart = placeholder + 1;
    placeholder = findNextNamedOrPositional(sql, searchStart, modeFlags);
  }

  rejectPlaceholderAfterAmbiguousQuote(
    sql,
    quotePosition,
    searchStart,
    modeFlags
  );

  return findNextConvertible(
    sql,
    skipSqlContext(sql, opener, modeFlags | scanFlag.readAmbiguousQuoteInMode),
    modeFlags
  );
};

export const endsWithBareColon = (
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

export const findNextConvertible = (
  sql: string,
  start: number,
  modeFlags: number
): number => {
  const position = findNextNamedOrPositional(sql, start, modeFlags);

  if (position >= -1) return position;

  rejectPlaceholderAfterAmbiguousQuote(sql, ~position, start, modeFlags);

  return -1;
};
