import type { AmbiguousQuoteChecks } from '../types.js';
import { scanFlag, sqlModeFlag } from '../mode-flags.js';
import {
  charCode,
  isAsciiLetter,
  isDigit,
  isWordCharacter,
  MAY_OPEN_QUOTE_OR_COMMENT,
  MAY_OPEN_TEXT_OR_COMMENT,
} from '../scanning/characters.js';
import {
  createDollarQuoteReader,
  readThroughDivergence,
} from '../scanning/dollar-quoted-text.js';
import {
  rejectAmbiguousQuote,
  skipQuotedWithoutEscapes,
  skipSqlContext,
} from '../scanning/sql-context.js';
import { rejectValueAt } from './dollar-quoted-text.js';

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

    if (code < 128 && MAY_OPEN_TEXT_OR_COMMENT[code]) {
      const contextEnd = skipSqlContext(sql, position, modeFlags);

      if (contextEnd < -1) return contextEnd;
      if (contextEnd !== -1) position = contextEnd - 1;
    }
  }

  return -1;
};

export const startsName = (code: number): boolean =>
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

const rejectPlaceholderAfterAmbiguousQuote = (
  checks: AmbiguousQuoteChecks,
  quotePosition: number,
  searchStart: number
): void => {
  const sql = checks.sql;
  const modeFlags = checks.modeFlags;
  const masked = checks.maskedWithBackslashEscapes;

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
    ) ||
    (masked !== sql &&
      reachesPlaceholder(
        masked,
        searchStart,
        modeFlags & ~sqlModeFlag.noBackslashEscapes,
        checks.readMaskedWithBackslashEscapes
      ))
  )
    rejectAmbiguousQuote(quotePosition);
  if (!sql.includes('/*M!')) return;

  checks.readWithPlainMariaDbComments ??= new Uint8Array(sql.length);

  // Read in the mode, a /*M! comment that holds such a quote ends at its first */ right before *, as every server ends it
  if (
    reachesPlaceholder(
      sql,
      skipPastAmbiguousQuote(sql, quotePosition),
      modeFlags | scanFlag.readAmbiguousQuoteInMode,
      checks.readWithPlainMariaDbComments
    )
  )
    rejectAmbiguousQuote(quotePosition);
};

// Past a $ from which servers read the rest of the query differently, any placeholder throws as it does in format, whether MySQL 8.1 and later read it after the text or the other servers read it as format does, from the $ on, in the declared mode and, under noBackslashEscapes with rejectPastDollarStop, then as a server in the default mode reads it
export const rejectPlaceholderPastDollarSign = (
  sql: string,
  modeFlags: number,
  dollar: number
): void => {
  const reader = createDollarQuoteReader(sql, modeFlags);
  const divergence = readThroughDivergence(reader, dollar);
  const readingFlags =
    (modeFlags & ~scanFlag.skipDollarQuotedText) |
    scanFlag.readAmbiguousQuoteInMode;
  let placeholderPosition = findNextNamedOrPositional(
    sql,
    divergence,
    readingFlags
  );

  if (placeholderPosition >= 0) rejectValueAt(reader, placeholderPosition);

  let position =
    divergence >= sql.length ||
    (sql.indexOf('?', divergence) === -1 && sql.indexOf(':', divergence) === -1)
      ? divergence
      : dollar;

  while (position < divergence) {
    const code = sql.charCodeAt(position);
    const contextEnd =
      code < 128 && MAY_OPEN_QUOTE_OR_COMMENT[code]
        ? skipSqlContext(sql, position, readingFlags)
        : -1;

    position = contextEnd === -1 ? position + 1 : contextEnd;
  }

  // Both readings go on alike unless a string, an identifier, or a comment that opens in the text ends past it
  if (position !== divergence)
    placeholderPosition = findNextNamedOrPositional(
      sql,
      position,
      readingFlags
    );

  if (placeholderPosition >= 0) rejectValueAt(reader, placeholderPosition);
  if (
    (modeFlags & sqlModeFlag.noBackslashEscapes) !== 0 &&
    (modeFlags & scanFlag.rejectPastDollarStop) !== 0
  )
    rejectPlaceholderPastDollarSign(
      sql,
      modeFlags & ~sqlModeFlag.noBackslashEscapes,
      dollar
    );
};

// A scan stops at an ambiguous quote, or under skipDollarQuotedText at a $ from which servers read the query differently
const rejectPlaceholderPastStop = (
  checks: AmbiguousQuoteChecks,
  stop: number,
  searchStart: number
): void => {
  if (checks.sql.charCodeAt(stop) !== charCode.dollar) {
    if (checks.quoteStop === -1) checks.quoteStop = stop;

    rejectPlaceholderAfterAmbiguousQuote(checks, stop, searchStart);

    return;
  }

  if (checks.dollarStop === -1) checks.dollarStop = stop;

  rejectPlaceholderPastDollarSign(checks.sql, checks.modeFlags, stop);
};

// A MariaDB comment that only the declared mode ends right before *: its names stay as written, and its ambiguous quote rejects as it would were the comment read as SQL
const skipCommentWithAmbiguousQuote = (
  checks: AmbiguousQuoteChecks,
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

  rejectPlaceholderPastStop(checks, ~placeholder, searchStart);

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

export const createAmbiguousQuoteChecks = (
  sql: string,
  modeFlags: number,
  maskedWithBackslashEscapes: string
): AmbiguousQuoteChecks => ({
  sql,
  modeFlags,
  maskedWithBackslashEscapes,
  readWithCommentsAsSql: new Uint8Array(sql.length),
  readWithBackslashEscapes: new Uint8Array(sql.length),
  readMaskedWithBackslashEscapes: new Uint8Array(
    maskedWithBackslashEscapes === sql ? 0 : sql.length
  ),
  readWithPlainMariaDbComments: undefined,
  dollarStop: -1,
  quoteStop: -1,
});

export const findNextConvertiblePastAmbiguousQuotes = (
  checks: AmbiguousQuoteChecks,
  start: number,
  stop: number
): number => {
  const sql = checks.sql;
  let searchStart = start;
  let position = stop;

  while (position < -1 && sql.charCodeAt(~position) === charCode.slash) {
    searchStart = skipCommentWithAmbiguousQuote(checks, ~position);
    position = findNextNamedOrPositional(sql, searchStart, checks.modeFlags);
  }

  if (position >= -1) return position;

  rejectPlaceholderPastStop(checks, ~position, searchStart);

  return -1;
};
