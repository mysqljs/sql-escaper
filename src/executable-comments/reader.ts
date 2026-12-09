import type { CommentReader } from '../types.js';
import { charCode, MAY_OPEN_QUOTE_OR_COMMENT } from '../scanning/characters.js';
import {
  indexOfExecutableCommentOpener,
  opensExecutableComment,
} from '../scanning/comment-syntax.js';
import { skipSqlContext } from '../scanning/sql-context.js';
import {
  readBlockComment,
  readCommentEnd,
  readOpener,
} from './block-comments.js';
import {
  rejectCommentConflict,
  rejectPlaceholderInVersion,
} from './conflicts.js';
import { INSIDE_STATES, readingState } from './reading-states.js';
import { readSkippedText } from './skipped-text.js';

export const executableCommentLocation = {
  outside: 0,
  inside: 1,
  noneAhead: 2,
  afterEnd: 3,
  pastConflict: 4,
  inVersion: 5,
} as const;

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

export const advanceReader = (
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

export const locateInComments = (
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

/** Reads as `locateInComments` does, but returns `pastConflict` or `inVersion` where it throws. */
export const placeInComments = (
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
    return executableCommentLocation.pastConflict;

  if (
    placeholderPosition === reader.versionEnd ||
    placeholderPosition === reader.stackedVersionEnd
  )
    return executableCommentLocation.inVersion;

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
