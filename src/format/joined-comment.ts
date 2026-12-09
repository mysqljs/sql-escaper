import type { CommentReader, PlaceholderSurroundings } from '../types.js';
import { ambiguousSql } from '../errors.js';
import { createCommentReader } from '../executable-comments/reader-state.js';
import {
  executableCommentLocation,
  locateInComments,
} from '../executable-comments/reader.js';
import { scanFlag } from '../mode-flags.js';
import { charCode, MAY_OPEN_QUOTE_OR_COMMENT } from '../scanning/characters.js';
import {
  closesBlockComment,
  formsDashComment,
  opensBlockComment,
} from '../scanning/comment-syntax.js';
import { skipSqlContext } from '../scanning/sql-context.js';

export const joinedComment = {
  none: 0,
  formed: 1,
  formedUnlessCommentClosesBefore: 2,
} as const;

export const lastCodeOf = (text: string, fallback: number): number =>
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

export const rejectJoinedComment = (placeholderPosition: number): never => {
  throw ambiguousSql(
    new TypeError(
      `argument sql has a placeholder at position ${placeholderPosition} whose value forms /* or -- with the characters around it, which starts a comment: separate the placeholder from those characters with a space or parentheses`
    )
  );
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

export const createJoinedCommentTest = (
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

/** Answers, for each placeholder in turn, whether a block comment, executable or not, ends right before it: each call must pass a later placeholder, and its answer is the same whichever placeholders came before it. */
export const createCommentCloseTest = (
  sql: string,
  modeFlags: number,
  firstExecutableCommentOpener: number
) => {
  let scanPosition = 0;
  let blockCommentEnd = -1;
  let commentReader: CommentReader | undefined;

  return (placeholderPosition: number): boolean => {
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
};

/** Whether `text`, written at a placeholder, joins the characters around it into a comment: `formedUnlessCommentClosesBefore` leaves the answer to whether a comment ends right before the placeholder. */
export const joinedCommentAt = (
  text: string,
  around: PlaceholderSurroundings,
  modeFlags: number
): number => {
  const before = around.before;
  const next = around.next;
  const afterNext = around.afterNext;
  const length = text.length;
  const first = length > 0 ? text.charCodeAt(0) : next;
  const second =
    length > 1 ? text.charCodeAt(1) : length === 1 ? next : afterNext;
  const last = length > 0 ? text.charCodeAt(length - 1) : before;
  const beforeLast = length > 1 ? text.charCodeAt(length - 2) : before;
  const joinsAfter =
    length > 0 &&
    joinsComment(beforeLast, last, next, afterNext) &&
    !(
      closesBlockComment(beforeLast, last) && closesOwnComment(text, modeFlags)
    );

  if (!joinsComment(around.secondBefore, before, first, second))
    return joinsAfter ? joinedComment.formed : joinedComment.none;

  return joinsAfter || !closesBlockComment(around.secondBefore, before)
    ? joinedComment.formed
    : joinedComment.formedUnlessCommentClosesBefore;
};
