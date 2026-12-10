import {
  charCode,
  isDigit,
  joinsFollowingDollar,
  MAY_OPEN_QUOTE_OR_COMMENT,
  skipNameCharacters,
} from './characters.js';
import { formsCommentDelimiter, formsDashComment } from './comment-syntax.js';

// The characters that start a quote, a comment, or the end of a comment
const DELIMITER_STARTS = MAY_OPEN_QUOTE_OR_COMMENT.slice();

DELIMITER_STARTS[charCode.asterisk] = 1;

export const dollarSign = {
  inName: -1,
  divergent: -2,
} as const;

const findTagEnd = (sql: string, dollar: number): number => {
  const tagEnd = skipNameCharacters(sql, dollar + 1);

  return sql.charCodeAt(tagEnd) === charCode.dollar ? tagEnd : -1;
};

// Whether MySQL reads a $ right after these as part of a name depends on the number they end or on the character set
const mayJoinFollowingDollar = (code: number): boolean =>
  code >= 128 || isDigit(code) || code === charCode.dot;

// Only some character sets take a character outside ASCII in a tag
const holdsNonAscii = (sql: string, start: number, end: number): boolean => {
  for (let position = start; position < end; position++)
    if (sql.charCodeAt(position) >= 128) return true;

  return false;
};

export const indexOfDollarTag = (sql: string, start: number): number => {
  for (
    let dollar = sql.indexOf('$', start);
    dollar !== -1;
    dollar = sql.indexOf('$', dollar + 1)
  )
    if (findTagEnd(sql, dollar) !== -1) return dollar;

  return -1;
};

/** Where the tag of the dollar-quoted text that MySQL 8.1 and later start at the `$` ends, at its closing `$`: `dollarSign.inName` when they read the `$` as part of a name, and `dollarSign.divergent` when that depends on the number or the character set before it, or on the character set of the tag. A `$` that follows text starts a token, as after a space. */
export const findOpenedTagEnd = (
  sql: string,
  dollar: number,
  followsText: boolean
): number => {
  const previousCode = sql.charCodeAt(dollar - 1);

  if (!followsText && joinsFollowingDollar(previousCode))
    return dollarSign.inName;

  const tagEnd = findTagEnd(sql, dollar);

  if (tagEnd === -1) return dollarSign.inName;
  if (
    holdsNonAscii(sql, dollar + 1, tagEnd) ||
    (!followsText && mayJoinFollowingDollar(previousCode))
  )
    return dollarSign.divergent;

  return tagEnd;
};

/** Where the dollar-quoted text that starts at `opener` ends, after its closing tag, or -1 when it never closes. MySQL looks for the closing tag without backtracking: the character that breaks a partial match is text, even a `$`. */
export const findTextEnd = (
  sql: string,
  opener: number,
  tagEnd: number
): number => {
  const length = sql.length;
  const charactersToMatch = tagEnd - opener;
  let matched = -1;

  for (let position = tagEnd + 1; position < length; position++) {
    const code = sql.charCodeAt(position);

    if (matched === -1) {
      if (code === charCode.dollar) matched = 0;
    } else if (code === sql.charCodeAt(opener + 1 + matched)) {
      matched++;

      if (matched === charactersToMatch) return position + 1;
    } else matched = -1;
  }

  return -1;
};

/** Whether the text from `start` to `end` holds what servers without dollar-quoted text read as the start or the end of a string, an identifier, or a comment. */
export const holdsContextDelimiter = (
  sql: string,
  start: number,
  end: number
): boolean => {
  for (let position = start; position < end; position++) {
    const code = sql.charCodeAt(position);

    if (code >= 128 || DELIMITER_STARTS[code] === 0) continue;

    const nextCode = sql.charCodeAt(position + 1);

    if (
      code === charCode.dash
        ? formsDashComment(code, nextCode, sql.charCodeAt(position + 2))
        : code === charCode.slash || code === charCode.asterisk
          ? formsCommentDelimiter(code, nextCode)
          : true
    )
      return true;
  }

  return false;
};
