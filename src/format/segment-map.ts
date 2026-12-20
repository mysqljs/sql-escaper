import type { CommentReader, SegmentMap } from '../types.js';
import { commentReading } from '../executable-comments/placeholder-exposure.js';
import { createCommentReader } from '../executable-comments/reader-state.js';
import {
  executableCommentLocation,
  placeInComments,
} from '../executable-comments/reader.js';
import { scanFlag, sqlModeFlag } from '../mode-flags.js';
import { findValueAtDollarQuotedText } from '../placeholders/dollar-quoted-text.js';
import { findNextNamedOrPositional } from '../placeholders/named.js';
import { charCode } from '../scanning/characters.js';
import { indexOfExecutableCommentOpener } from '../scanning/comment-syntax.js';
import { dollarSignsScanned } from '../scanning/sql-context.js';
import { NOT_SEARCHED } from '../sentinels.js';
import {
  followsLetterOrComma,
  mayBeColumnValue,
  mayFollowColumnEquals,
  mayStartAssignment,
} from './set-assignment.js';

export const placeholderKind = {
  identifier: 1,
  mayStartAssignment: 2,
  followsLetterOrComma: 4,
  mayBeColumnValue: 8,
  mayFollowColumnEquals: 16,
} as const;

export const SURROUNDINGS_PER_PLACEHOLDER = 4;

// Marks a placeholder whose second character back is the last one written at the placeholder before it
export const FROM_PREVIOUS_TEXT = -1;

// toPositional's search skips the strings, identifiers, and comments format skips, and returns the bitwise NOT of an ambiguous quote's position instead of throwing
const findNextPlaceholderOrQuote = (
  sql: string,
  start: number,
  scanFlags: number
): number => {
  let position = findNextNamedOrPositional(sql, start, scanFlags);

  while (position >= 0 && sql.charCodeAt(position) === charCode.colon)
    position = findNextNamedOrPositional(sql, position + 1, scanFlags);

  return position;
};

const findPlaceholders = (
  sql: string,
  modeFlags: number,
  starts: number[],
  ends: number[]
): number => {
  const scanFlags = modeFlags | scanFlag.reportAmbiguousQuote;
  let position = findNextPlaceholderOrQuote(sql, 0, scanFlags);

  while (position >= 0) {
    let end = position + 1;

    while (sql.charCodeAt(end) === charCode.questionMark) end++;

    if (end - position <= 2) {
      starts.push(position);
      ends.push(end);
    }

    position = findNextPlaceholderOrQuote(sql, end, scanFlags);
  }

  return position < -1 ? ~position : -1;
};

/** Places each placeholder among the executable comments as format does, up to the first one after which format reads no comment or throws: returns whether it placed them all. */
const placeAmongComments = (
  commentReader: CommentReader,
  starts: Int32Array,
  commentPlaces: Uint8Array
): boolean => {
  const placeholderCount = starts.length;

  for (let index = 0; index < placeholderCount; index++) {
    const place = placeInComments(commentReader, starts[index]!);

    commentPlaces[index] = place;

    if (
      place === executableCommentLocation.noneAhead ||
      place === executableCommentLocation.pastConflict ||
      place === executableCommentLocation.inVersion
    )
      return false;
  }

  return true;
};

export const mayHoldAmbiguousQuotePastOverlaps = (
  sql: string,
  modeFlags: number,
  firstExecutableCommentOpener: number,
  ambiguousQuote: number
): boolean =>
  ambiguousQuote === -1 &&
  firstExecutableCommentOpener !== -1 &&
  (modeFlags & sqlModeFlag.noBackslashEscapes) !== 0 &&
  commentReading.indexOfQuoteAfterOddBackslashes(sql) !== -1;

/** The index of the first placeholder whose value servers would read differently around dollar-quoted text, or the number of placeholders when there is none. */
const indexOfValueAtDollarQuotedText = (
  sql: string,
  modeFlags: number,
  starts: Int32Array
): number => {
  const placeholderCount = starts.length;
  const placeholderPosition = findValueAtDollarQuotedText(
    sql,
    modeFlags,
    placeholderCount
  );

  return placeholderPosition === -1
    ? placeholderCount
    : starts.indexOf(placeholderPosition);
};

export const readQuery = (sql: string, modeFlags: number): SegmentMap => {
  const placeholderStarts: number[] = [];
  const placeholderEnds: number[] = [];
  const dollarSignsBefore = dollarSignsScanned.count;
  const ambiguousQuote = findPlaceholders(
    sql,
    modeFlags,
    placeholderStarts,
    placeholderEnds
  );
  const readsDollarQuotedText =
    ambiguousQuote === -1 && dollarSignsScanned.count !== dollarSignsBefore;
  const placeholderCount = placeholderStarts.length;
  const starts = new Int32Array(placeholderCount);
  const kinds = new Uint8Array(placeholderCount);
  const surroundings = new Float64Array(
    placeholderCount * SURROUNDINGS_PER_PLACEHOLDER
  );
  const chunks: string[] = [];
  const firstExecutableCommentOpener = indexOfExecutableCommentOpener(sql, 0);
  let chunkStart = 0;

  for (let index = 0; index < placeholderCount; index++) {
    const start = placeholderStarts[index]!;
    const end = placeholderEnds[index]!;
    const offset = index * SURROUNDINGS_PER_PLACEHOLDER;

    starts[index] = start;
    kinds[index] =
      (end - start === 2 ? placeholderKind.identifier : 0) |
      (mayStartAssignment(sql, start)
        ? placeholderKind.mayStartAssignment
        : 0) |
      (followsLetterOrComma(sql, chunkStart, start)
        ? placeholderKind.followsLetterOrComma
        : 0) |
      (mayBeColumnValue(sql, start, end, firstExecutableCommentOpener)
        ? placeholderKind.mayBeColumnValue
        : 0) |
      (mayFollowColumnEquals(sql, start)
        ? placeholderKind.mayFollowColumnEquals
        : 0);
    surroundings[offset] =
      index === 0 || start - 1 > chunkStart
        ? sql.charCodeAt(start - 2)
        : FROM_PREVIOUS_TEXT;
    surroundings[offset + 1] = sql.charCodeAt(start - 1);
    surroundings[offset + 2] = sql.charCodeAt(end);
    surroundings[offset + 3] = sql.charCodeAt(end + 1);
    chunks.push(sql.slice(chunkStart, start));
    chunkStart = end;
  }

  chunks.push(sql.slice(chunkStart));

  const commentPlaces = new Uint8Array(placeholderCount);
  const commentReader =
    firstExecutableCommentOpener === -1
      ? undefined
      : createCommentReader(sql, modeFlags, firstExecutableCommentOpener);
  const placesEvery =
    commentReader !== undefined &&
    placeAmongComments(commentReader, starts, commentPlaces);

  return {
    sql,
    modeFlags,
    firstExecutableCommentOpener,
    placeholderCount,
    starts,
    kinds,
    commentPlaces,
    surroundings,
    chunks,
    ambiguousQuote,
    ambiguousQuotePastOverlaps: mayHoldAmbiguousQuotePastOverlaps(
      sql,
      modeFlags,
      firstExecutableCommentOpener,
      ambiguousQuote
    )
      ? commentReading.findAmbiguousQuotePastOverlaps(sql, modeFlags)
      : -1,
    firstValueAtDollarQuotedText: readsDollarQuotedText
      ? indexOfValueAtDollarQuotedText(sql, modeFlags, starts)
      : placeholderCount,
    conflict: commentReader === undefined ? 0 : commentReader.conflict,
    conflictPosition:
      commentReader === undefined ? -1 : commentReader.conflictPosition,
    commentReader:
      placesEvery && ambiguousQuote === -1 ? commentReader : undefined,
    setKeyword: NOT_SEARCHED,
    setListPlacementAt: undefined,
    columnValueAt: undefined,
    commentClosesBeforeAt: undefined,
  };
};
