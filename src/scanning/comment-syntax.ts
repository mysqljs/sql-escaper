import { charCode, skipDigits } from './characters.js';

export const COMMENT_VERSION_DIGITS = 5;

export const hasExecutableCommentMarker = (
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

export const opensExecutableComment = (
  sql: string,
  position: number
): boolean =>
  sql.charCodeAt(position) === charCode.slash &&
  sql.charCodeAt(position + 1) === charCode.asterisk &&
  hasExecutableCommentMarker(sql, position);

export const indexOfExecutableCommentOpener = (
  sql: string,
  start: number
): number => {
  for (
    let commentStart = sql.indexOf('/*', start);
    commentStart !== -1;
    commentStart = sql.indexOf('/*', commentStart + 2)
  )
    if (hasExecutableCommentMarker(sql, commentStart)) return commentStart;

  return -1;
};

export const opensBlockComment = (left: number, right: number): boolean =>
  left === charCode.slash && right === charCode.asterisk;

export const closesBlockComment = (left: number, right: number): boolean =>
  left === charCode.asterisk && right === charCode.slash;

export const formsCommentDelimiter = (left: number, right: number): boolean =>
  closesBlockComment(left, right) || opensBlockComment(left, right);

export const opensDashComment = (afterDashes: number): boolean =>
  Number.isNaN(afterDashes) || afterDashes <= charCode.space;

export const formsDashComment = (
  first: number,
  second: number,
  afterDashes: number
): boolean =>
  first === charCode.dash &&
  second === charCode.dash &&
  opensDashComment(afterDashes);

export const indexOfHiddenCommentDelimiter = (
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

export const versionStartOf = (sql: string, opener: number): number =>
  sql.charCodeAt(opener + 2) === charCode.uppercaseM ? opener + 4 : opener + 3;

export const versionEndOf = (sql: string, opener: number): number =>
  sql.charCodeAt(opener + 2) === charCode.plus
    ? -1
    : skipDigits(sql, versionStartOf(sql, opener));
