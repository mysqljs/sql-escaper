import { ambiguousSql } from '../errors.js';
import { scanFlag, sqlModeFlag } from '../mode-flags.js';
import {
  charCode,
  MAY_OPEN_QUOTE_OR_COMMENT,
  skipDigits,
} from './characters.js';
import {
  closesBlockComment,
  COMMENT_VERSION_DIGITS,
  hasExecutableCommentMarker,
  indexOfHiddenCommentDelimiter,
  opensBlockComment,
  opensDashComment,
  versionStartOf,
} from './comment-syntax.js';

// Counts the executable comment and optimizer hint openers that a scan reads as SQL: a */* or /*/ can only hide a placeholder after one
export let executableOpenersScanned = 0;

const skipLineComment = (sql: string, start: number): number => {
  const lineBreak = sql.indexOf('\n', start);

  return lineBreak === -1 ? sql.length : lineBreak + 1;
};

export const skipQuotedWithoutEscapes = (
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

export const rejectAmbiguousQuote = (position: number): never => {
  throw ambiguousSql(
    new TypeError(
      `argument sql has a quote after an odd number of backslashes at position ${position}, which the SQL modes read differently: pass the string that holds it as a value instead`
    )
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

export const skipSqlContext = (
  sql: string,
  position: number,
  modeFlags: number
): number => {
  const currentCode = sql.charCodeAt(position);

  if (
    currentCode === charCode.singleQuote ||
    currentCode === charCode.doubleQuote
  ) {
    if (
      (modeFlags & sqlModeFlag.ansiQuotes) !== 0 &&
      currentCode === charCode.doubleQuote
    )
      return skipQuotedWithoutEscapes(sql, position, currentCode);

    if ((modeFlags & sqlModeFlag.noBackslashEscapes) !== 0)
      return (modeFlags & scanFlag.readAmbiguousQuoteInMode) === 0
        ? skipUnambiguousString(sql, position, currentCode, modeFlags)
        : skipQuotedWithoutEscapes(sql, position, currentCode);

    const length = sql.length;

    for (let cursor = position + 1; cursor < length; cursor++) {
      const code = sql.charCodeAt(cursor);

      if (code === charCode.backslash) cursor++;
      else if (code === currentCode) return cursor + 1;
    }

    return length;
  }

  if (currentCode === charCode.backtick)
    return skipQuotedWithoutEscapes(sql, position, currentCode);

  if (currentCode === charCode.hash) return skipLineComment(sql, position + 1);

  const nextCode = sql.charCodeAt(position + 1);

  if (currentCode === charCode.dash && nextCode === charCode.dash) {
    if (opensDashComment(sql.charCodeAt(position + 2)))
      return skipLineComment(sql, position + 2);

    return -1;
  }

  if (currentCode === charCode.slash && nextCode === charCode.asterisk) {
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
  const versionStart = versionStartOf(sql, opener);
  const isVersioned =
    skipDigits(sql, versionStart) - versionStart >= COMMENT_VERSION_DIGITS;
  const length = sql.length;
  let holdsAmbiguousQuote = false;

  for (let position = versionStart; position < length; position++) {
    const code = sql.charCodeAt(position);
    const nextCode = sql.charCodeAt(position + 1);

    if (closesBlockComment(code, nextCode)) {
      if (sql.charCodeAt(position + 2) !== charCode.asterisk) return -1;

      return holdsAmbiguousQuote ? ~opener : position + 2;
    }

    if (code >= 128 || !MAY_OPEN_QUOTE_OR_COMMENT[code]) continue;
    if (opensBlockComment(code, nextCode)) return -1;

    let contextEnd = skipSqlContext(
      sql,
      position,
      modeFlags | scanFlag.reportAmbiguousQuote
    );

    if (contextEnd < -1) {
      if ((modeFlags & scanFlag.reportAmbiguousCommentEnd) === 0) return -1;

      holdsAmbiguousQuote = true;
      contextEnd = skipSqlContext(
        sql,
        position,
        modeFlags | scanFlag.readAmbiguousQuoteInMode
      );
    }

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
