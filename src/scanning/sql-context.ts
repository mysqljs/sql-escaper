import { ambiguousSql } from '../errors.js';
import { scanFlag, sqlModeFlag } from '../mode-flags.js';
import {
  charCode,
  joinsFollowingDollar,
  MAY_OPEN_QUOTE_OR_COMMENT,
  skipDigits,
  skipNameCharacters,
  skipNameCharactersBefore,
} from './characters.js';
import {
  closesBlockComment,
  hasExecutableCommentMarker,
  indexOfExecutableCommentOpener,
  indexOfHiddenCommentDelimiter,
  isVersion,
  opensBlockComment,
  opensDashComment,
  versionStartOf,
} from './comment-syntax.js';
import {
  dollarSign,
  findOpenedTagEnd,
  findTextEnd,
  holdsContextDelimiter,
} from './dollar-tags.js';

// Counts the executable comment and optimizer hint openers that a scan reads as SQL: a */* or /*/ can only hide a placeholder after one
export let executableOpenersScanned = 0;

// Counts the $ that a scan reads as SQL where MySQL 8.1 and later may read a value after or next to it differently. A property and not a module variable: reading a module variable before and after a call cost format about 17 more CPU instructions per call on Node, and this property none measurable
export const dollarSignsScanned = { count: 0 };

// Returns the end of the name that holds the $, which a placeholder search reads past
const skipDollarSign = (sql: string, dollar: number): number => {
  const startsToken = !joinsFollowingDollar(sql.charCodeAt(dollar - 1));
  const before = skipNameCharactersBefore(sql, dollar);
  const previousCode = sql.charCodeAt(before);
  const after = skipNameCharacters(sql, dollar + 1);
  const nextCode = sql.charCodeAt(after);

  if (
    previousCode === charCode.questionMark ||
    nextCode === charCode.questionMark ||
    (startsToken && nextCode === charCode.dollar) ||
    (before === dollar - 1 &&
      previousCode === charCode.dot &&
      sql.charCodeAt(skipNameCharactersBefore(sql, before)) ===
        charCode.questionMark)
  )
    dollarSignsScanned.count = (dollarSignsScanned.count + 1) | 0;

  return after;
};

// Returns the end of the dollar-quoted text that starts at the $, and of any that starts right after it, or of the name that holds the $, or the bitwise NOT of the $ from which servers read the rest of the query differently
const skipDollarQuotedText = (sql: string, dollar: number): number => {
  let opener = dollar;
  let tagEnd = findOpenedTagEnd(sql, opener, false);

  while (tagEnd >= 0) {
    const textEnd = findTextEnd(sql, opener, tagEnd);

    if (textEnd === -1) return sql.length;
    if (holdsContextDelimiter(sql, opener, tagEnd, textEnd)) return ~opener;

    opener = textEnd;
    tagEnd =
      sql.charCodeAt(textEnd) === charCode.dollar
        ? findOpenedTagEnd(sql, textEnd, true)
        : dollarSign.inName;
  }

  if (tagEnd === dollarSign.divergent) return ~opener;

  return opener === dollar ? skipDollarSign(sql, dollar) : opener;
};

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

  if (currentCode === charCode.dollar)
    return (modeFlags & scanFlag.skipDollarQuotedText) === 0
      ? skipDollarSign(sql, position)
      : skipDollarQuotedText(sql, position);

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
  const versionEnd = skipDigits(sql, versionStart);
  const isVersioned = isVersion(versionStart, versionEnd);
  const length = sql.length;
  let holdsAmbiguousQuote = false;

  for (let position = versionEnd; position < length; position++) {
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

// One search, reused across the comments of a query: walking their characters by hand cost toPositional 14% more CPU instructions on Node for a query with an optimizer hint
const MAY_OPEN_CONTEXT = /['"`#]|--|\/\*/g;

// The start of the first quote, backtick, #, --, or /* at or after `from`, or -1
const findContextStart = (sql: string, from: number): number => {
  MAY_OPEN_CONTEXT.lastIndex = from;

  if (!MAY_OPEN_CONTEXT.test(sql)) return -1;

  const matchEnd = MAY_OPEN_CONTEXT.lastIndex;
  const lastCode = sql.charCodeAt(matchEnd - 1);

  return lastCode === charCode.dash || lastCode === charCode.asterisk
    ? matchEnd - 2
    : matchEnd - 1;
};

// Every server ends each executable comment and optimizer hint at its first */ and reads on as SQL when no comment nests in it, each string, identifier, and line comment in it closes before that */ and holds no /*, and no * follows that */
export const mayReadCommentsDifferently = (
  sql: string,
  firstOpener: number,
  modeFlags: number
): boolean => {
  let contextStart = findContextStart(sql, firstOpener + 2);
  let opener = firstOpener;

  while (opener !== -1 && contextStart !== -1) {
    const end = sql.indexOf('*/', opener + 2);

    if (end === -1 || sql.charCodeAt(end + 2) === charCode.asterisk)
      return true;

    while (contextStart !== -1 && contextStart < end) {
      if (sql.charCodeAt(contextStart) === charCode.slash) return true;

      const contextEnd = skipSqlContext(sql, contextStart, modeFlags);

      if (contextEnd === -1) {
        contextStart = findContextStart(sql, contextStart + 1);
        continue;
      }

      if (
        contextEnd < -1 ||
        contextEnd > end ||
        indexOfHiddenCommentDelimiter(sql, contextStart, contextEnd, true) !==
          -1
      )
        return true;

      contextStart = findContextStart(sql, contextEnd);
    }

    // Every opener after this comment starts with a /* that the context search stops at
    if (contextStart !== -1)
      opener = indexOfExecutableCommentOpener(sql, contextStart);
  }

  return false;
};
