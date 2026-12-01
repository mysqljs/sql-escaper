import type { CommentQuoteChecks } from '../types.js';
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
        return code === charCode.slash ? ~position : contextEnd;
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

const reachesPlaceholder = (
  sql: string,
  start: number,
  readingFlags: number,
  alreadyRead: Uint8Array
): boolean => {
  const length = sql.length;

  for (let position = start; position < length; position++) {
    if (alreadyRead[position] === 1) return false;

    alreadyRead[position] = 1;

    const code = sql.charCodeAt(position);

    if (code === charCode.questionMark) return true;
    if (code === charCode.colon && startsName(sql.charCodeAt(position + 1)))
      return true;
    if (code >= 128 || !MAY_OPEN_QUOTE_OR_COMMENT[code]) continue;

    const contextEnd = skipSqlContext(sql, position, readingFlags);

    if (contextEnd === -1) continue;

    position =
      (contextEnd < -1
        ? skipPastAmbiguousQuote(sql, ~contextEnd)
        : contextEnd) - 1;
  }

  return false;
};

const rejectPlaceholderAfterQuoteInComment = (
  checks: CommentQuoteChecks,
  quotePosition: number,
  searchStart: number
): void => {
  const sql = checks.sql;
  const modeFlags = checks.modeFlags;

  if (
    reachesPlaceholder(
      sql,
      skipPastAmbiguousQuote(sql, quotePosition),
      modeFlags & ~scanFlag.reportAmbiguousCommentEnd,
      checks.readWithCommentsAsSql
    ) ||
    reachesPlaceholder(
      sql,
      searchStart,
      modeFlags & ~sqlModeFlag.noBackslashEscapes,
      checks.readWithBackslashEscapes
    )
  )
    rejectAmbiguousQuote(quotePosition);
};

// A MariaDB comment that only the declared mode ends right before *: its names stay as written, and its ambiguous quote rejects what it rejected when the comment was read as SQL
const skipCommentWithAmbiguousQuote = (
  checks: CommentQuoteChecks,
  opener: number
): number => {
  const sql = checks.sql;
  const modeFlags = checks.modeFlags;
  let searchStart = opener;
  let placeholder = findNextNamedOrPositional(sql, opener + 1, modeFlags);

  while (placeholder >= 0) {
    searchStart = placeholder + 1;
    placeholder = findNextNamedOrPositional(sql, searchStart, modeFlags);
  }

  rejectPlaceholderAfterQuoteInComment(checks, ~placeholder, searchStart);

  return skipSqlContext(
    sql,
    opener,
    modeFlags | scanFlag.readAmbiguousQuoteInMode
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

const endAtAmbiguousQuote = (
  sql: string,
  stop: number,
  start: number,
  modeFlags: number
): number => {
  if (sql.charCodeAt(~stop) === charCode.slash) return stop;

  rejectPlaceholderAfterAmbiguousQuote(sql, ~stop, start, modeFlags);

  return -1;
};

export const findNextConvertible = (
  sql: string,
  start: number,
  modeFlags: number
): number => {
  const position = findNextNamedOrPositional(sql, start, modeFlags);

  if (position >= -1) return position;

  return endAtAmbiguousQuote(sql, position, start, modeFlags);
};

export const createCommentQuoteChecks = (
  sql: string,
  modeFlags: number
): CommentQuoteChecks => ({
  sql,
  modeFlags,
  readWithCommentsAsSql: new Uint8Array(sql.length),
  readWithBackslashEscapes: new Uint8Array(sql.length),
});

export const findNextConvertiblePastComments = (
  checks: CommentQuoteChecks,
  stop: number
): number => {
  let position = stop;

  while (position < -1)
    position = findNextConvertible(
      checks.sql,
      skipCommentWithAmbiguousQuote(checks, ~position),
      checks.modeFlags
    );

  return position;
};
