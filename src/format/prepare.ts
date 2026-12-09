import type {
  CommentReader,
  EscapeOptions,
  Expand,
  QueryPlan,
  SegmentMap,
  SqlValue,
} from '../types.js';
import { invalidArgument } from '../errors.js';
import { writeDate } from '../escaping/date.js';
import { quoteIdentifier } from '../escaping/identifier.js';
import {
  assignmentsWritten,
  escapeNonDateObject,
  escapeValue,
  isExpandableIn,
  rejectListBufferOrDateToSet,
  sqlStringsWritten,
  writeBoundAssignments,
  writeNonEmptyAssignments,
  writeNumber,
  writeObjectAsText,
  writeObjectUnlessText,
} from '../escaping/value.js';
import {
  rejectCommentConflict,
  rejectCommentDelimiterBetween,
  rejectPlaceholderInVersion,
} from '../executable-comments/conflicts.js';
import {
  maskOverlappingSlashes,
  rejectExposedPlaceholder,
  rejectPlaceholderPastAmbiguousQuotes,
  rejectSwallowedPlaceholder,
} from '../executable-comments/placeholder-exposure.js';
import { createCommentReader } from '../executable-comments/reader-state.js';
import {
  executableCommentLocation,
  placeInComments,
} from '../executable-comments/reader.js';
import { optionFlag, scanFlag, sqlModeFlag } from '../mode-flags.js';
import {
  escapeOptions,
  readOptions,
  rejectArgumentAfterOptions,
} from '../options.js';
import { findNextNamedOrPositional } from '../placeholders/named.js';
import { charCode } from '../scanning/characters.js';
import { indexOfExecutableCommentOpener } from '../scanning/comment-syntax.js';
import { rejectAmbiguousQuote } from '../scanning/sql-context.js';
import { NOT_SEARCHED } from '../sentinels.js';
import { isDate, isExpandable, isMark, isTemporal } from '../value-kinds.js';
import { regex, rejectSqlNotString, rejectValuesNotArray } from './format.js';
import {
  createCommentCloseTest,
  joinedComment,
  joinedCommentAt,
  lastCodeOf,
  rejectJoinedComment,
} from './joined-comment.js';
import {
  createSetListSearch,
  followsLetterOrComma,
  isPlacedInSetList,
  mayStartAssignment,
  placeInSetList,
  rejectUnmarkedObjectToSet,
} from './set-assignment.js';

const placeholderKind = {
  identifier: 1,
  mayStartAssignment: 2,
  followsLetterOrComma: 4,
} as const;

const SURROUNDINGS_PER_PLACEHOLDER = 4;

// Marks a placeholder whose second character back is the last one written at the placeholder before it
const FROM_PREVIOUS_TEXT = -1;

const rejectArgumentAfterValues = (): never => {
  throw invalidArgument(
    new TypeError(
      'received an argument after values: a plan takes only the values, and the options go to prepare'
    )
  );
};

/** Answers a test that must see the placeholders in order for any placeholder, keeping each answer for the calls after it. */
const createOrderedAnswers = (
  starts: Int32Array,
  answerAt: (placeholderPosition: number) => number
) => {
  const answers = new Int32Array(starts.length);
  let known = 0;

  return (index: number): number => {
    for (; known <= index; known++) answers[known] = answerAt(starts[known]!);

    return answers[index]!;
  };
};

const endOf = (map: SegmentMap, index: number): number =>
  map.starts[index]! +
  ((map.kinds[index]! & placeholderKind.identifier) === 0 ? 1 : 2);

const followsSetKeyword = (map: SegmentMap, index: number): boolean => {
  if (map.setKeyword === NOT_SEARCHED)
    map.setKeyword = map.sql.search(regex.setOrKeyUpdate);

  return map.setKeyword !== -1 && map.setKeyword < map.starts[index]!;
};

const isInSetListAt = (
  map: SegmentMap,
  index: number,
  rejectsQuoteAheadOutsideList: boolean
): boolean => {
  if ((map.kinds[index]! & placeholderKind.followsLetterOrComma) === 0)
    return false;

  if (map.setListPlacementAt === undefined) {
    const search = createSetListSearch(map.sql, map.modeFlags);

    map.setListPlacementAt = createOrderedAnswers(
      map.starts,
      (placeholderPosition) => placeInSetList(search, placeholderPosition)
    );
  }

  return isPlacedInSetList(
    map.setListPlacementAt(index),
    rejectsQuoteAheadOutsideList
  );
};

const writeObjectWithoutExpansion = (
  map: SegmentMap,
  index: number,
  value: Extract<SqlValue, object>,
  sqlStringsBefore: number
): string => {
  const modeFlags = map.modeFlags;
  const assignmentsBefore = assignmentsWritten;
  const written = isDate(value)
    ? writeDate(value, modeFlags)
    : writeObjectUnlessText(value, true, modeFlags);

  if (
    (written === undefined ||
      (sqlStringsWritten === sqlStringsBefore &&
        assignmentsWritten === assignmentsBefore)) &&
    (map.kinds[index]! & placeholderKind.mayStartAssignment) !== 0 &&
    followsSetKeyword(map, index) &&
    (written !== undefined || isExpandable(value)) &&
    isInSetListAt(map, index, false)
  ) {
    if (written === undefined) rejectUnmarkedObjectToSet();

    rejectListBufferOrDateToSet();
  }

  return written === undefined ? writeObjectAsText(value, modeFlags) : written;
};

const writeObjectNotExpandable = (
  map: SegmentMap,
  index: number,
  value: Extract<SqlValue, object>,
  sqlStringsBefore: number
): string => {
  const modeFlags = map.modeFlags;
  const kind = map.kinds[index]!;

  if (isDate(value)) {
    if (
      (kind & placeholderKind.followsLetterOrComma) !== 0 &&
      followsSetKeyword(map, index) &&
      isInSetListAt(map, index, false)
    )
      rejectListBufferOrDateToSet();

    return writeDate(value, modeFlags);
  }

  const escapedValue = escapeNonDateObject(value, false, modeFlags);

  if (
    sqlStringsWritten === sqlStringsBefore &&
    (kind & placeholderKind.mayStartAssignment) !== 0 &&
    followsSetKeyword(map, index) &&
    isInSetListAt(map, index, false)
  )
    rejectListBufferOrDateToSet();

  return escapedValue;
};

const writeValueAt = (
  map: SegmentMap,
  index: number,
  value: SqlValue,
  sqlStringsBefore: number
): string => {
  const modeFlags = map.modeFlags;

  if ((map.kinds[index]! & placeholderKind.identifier) !== 0)
    return quoteIdentifier(value, modeFlags);
  if (typeof value === 'number') return writeNumber(value);
  if (typeof value === 'bigint') return `${value}`;
  if (typeof value !== 'object' || value === null)
    return escapeValue(value, true, modeFlags);
  if ((modeFlags & optionFlag.expandObjects) === 0)
    return writeObjectWithoutExpansion(map, index, value, sqlStringsBefore);
  if (!isExpandableIn(value, modeFlags))
    return writeObjectNotExpandable(map, index, value, sqlStringsBefore);

  if (!isMark(value))
    return isInSetListAt(map, index, true)
      ? writeBoundAssignments(value, modeFlags)
      : escapeValue(value, false, modeFlags);

  if (isTemporal(value)) {
    const mark: Expand = value;

    return isInSetListAt(map, index, true)
      ? writeBoundAssignments(mark, modeFlags, 'value')
      : escapeValue(value, false, modeFlags);
  }

  return writeNonEmptyAssignments(value.value, modeFlags);
};

const rejectByCommentPlace = (
  map: SegmentMap,
  index: number,
  text: string
): void => {
  const place = map.commentPlaces[index];

  if (place === executableCommentLocation.inside) {
    const offset = index * SURROUNDINGS_PER_PLACEHOLDER;

    rejectCommentDelimiterBetween(
      text,
      map.surroundings[offset + 1]!,
      map.surroundings[offset + 2]!,
      map.starts[index]!
    );
  } else if (place === executableCommentLocation.pastConflict)
    rejectCommentConflict(map.sql, map.conflict, map.conflictPosition);
  else if (place === executableCommentLocation.inVersion)
    rejectPlaceholderInVersion(map.starts[index]!);
};

const closesCommentBeforeAt = (map: SegmentMap, index: number): boolean => {
  if (map.commentClosesBeforeAt === undefined) {
    const closesCommentBefore = createCommentCloseTest(
      map.sql,
      map.modeFlags,
      map.firstExecutableCommentOpener
    );

    map.commentClosesBeforeAt = createOrderedAnswers(
      map.starts,
      (placeholderPosition) =>
        closesCommentBefore(placeholderPosition) ? 1 : 0
    );
  }

  return map.commentClosesBeforeAt(index) === 1;
};

const rejectJoinedCommentAt = (
  map: SegmentMap,
  index: number,
  text: string,
  previousText: string
): void => {
  const surroundings = map.surroundings;
  const offset = index * SURROUNDINGS_PER_PLACEHOLDER;
  const secondBefore = surroundings[offset]!;
  const joined = joinedCommentAt(
    text,
    {
      secondBefore:
        secondBefore === FROM_PREVIOUS_TEXT
          ? lastCodeOf(previousText, surroundings[offset - 3]!)
          : secondBefore,
      before: surroundings[offset + 1]!,
      next: surroundings[offset + 2]!,
      afterNext: surroundings[offset + 3]!,
    },
    map.modeFlags
  );

  if (
    joined === joinedComment.formed ||
    (joined === joinedComment.formedUnlessCommentClosesBefore &&
      !closesCommentBeforeAt(map, index))
  )
    rejectJoinedComment(map.starts[index]!);
};

const rejectHiddenPlaceholdersOnce = (
  map: SegmentMap,
  commentReader: CommentReader
): void => {
  const sql = map.sql;
  const modeFlags = map.modeFlags;
  const firstOpener = map.firstExecutableCommentOpener;
  const placeholderCount = map.placeholderCount;
  const start = placeholderCount === 0 ? 0 : endOf(map, placeholderCount - 1);
  const maskedSql = maskOverlappingSlashes(sql, modeFlags, firstOpener);

  if (maskedSql !== sql)
    rejectSwallowedPlaceholder(maskedSql, start, modeFlags, commentReader);

  rejectExposedPlaceholder(sql, modeFlags, firstOpener, start);

  if ((modeFlags & sqlModeFlag.noBackslashEscapes) !== 0)
    rejectPlaceholderPastAmbiguousQuotes(commentReader, firstOpener, start);

  map.commentReader = undefined;
};

const writeQuery = (map: SegmentMap, valuesArray: SqlValue[]): string => {
  const length = valuesArray.length;
  const placeholderCount = map.placeholderCount;
  const count = Math.min(length, placeholderCount);
  const chunks = map.chunks;
  let result = '';
  let previousText = '';

  for (let index = 0; index < count; index++) {
    const sqlStringsBefore = sqlStringsWritten;
    const text = writeValueAt(map, index, valuesArray[index], sqlStringsBefore);

    rejectByCommentPlace(map, index, text);

    if (text.length === 0 || sqlStringsWritten !== sqlStringsBefore)
      rejectJoinedCommentAt(map, index, text, previousText);

    result += chunks[index];
    result += text;
    previousText = text;
  }

  if (map.ambiguousQuote !== -1) rejectAmbiguousQuote(map.ambiguousQuote);
  if (length > placeholderCount && map.commentReader !== undefined)
    rejectHiddenPlaceholdersOnce(map, map.commentReader);

  if (count === 0) return map.sql;
  if (count === placeholderCount) return result + chunks[count];

  return result + map.sql.slice(endOf(map, count - 1));
};

// Returned unnamed: a transpiler that keeps function names would name each plan's function through a descriptor that a get or a set on Object.prototype breaks
const createPlanFormat =
  (map: SegmentMap) =>
  (
    values?: SqlValue[],
    afterValues?: unknown,
    secondAfterValues?: unknown
  ): string => {
    if (afterValues !== undefined || secondAfterValues !== undefined)
      rejectArgumentAfterValues();
    if (values === undefined) return map.sql;
    if (!Array.isArray(values)) return rejectValuesNotArray(values);
    if (values.length === 0) return map.sql;

    return writeQuery(map, values);
  };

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
  identifiers: boolean[]
): number => {
  const scanFlags = modeFlags | scanFlag.reportAmbiguousQuote;
  let position = findNextPlaceholderOrQuote(sql, 0, scanFlags);

  while (position >= 0) {
    let end = position + 1;

    while (sql.charCodeAt(end) === charCode.questionMark) end++;

    if (end - position <= 2) {
      starts.push(position);
      identifiers.push(end - position === 2);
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

const readQuery = (sql: string, modeFlags: number): SegmentMap => {
  const placeholderStarts: number[] = [];
  const identifiers: boolean[] = [];
  const ambiguousQuote = findPlaceholders(
    sql,
    modeFlags,
    placeholderStarts,
    identifiers
  );
  const placeholderCount = placeholderStarts.length;
  const starts = new Int32Array(placeholderCount);
  const kinds = new Uint8Array(placeholderCount);
  const surroundings = new Float64Array(
    placeholderCount * SURROUNDINGS_PER_PLACEHOLDER
  );
  const chunks: string[] = [];
  let chunkStart = 0;

  for (let index = 0; index < placeholderCount; index++) {
    const start = placeholderStarts[index]!;
    const end = identifiers[index] ? start + 2 : start + 1;
    const offset = index * SURROUNDINGS_PER_PLACEHOLDER;

    starts[index] = start;
    kinds[index] =
      (identifiers[index] ? placeholderKind.identifier : 0) |
      (mayStartAssignment(sql, start)
        ? placeholderKind.mayStartAssignment
        : 0) |
      (followsLetterOrComma(sql, chunkStart, start)
        ? placeholderKind.followsLetterOrComma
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

  const firstExecutableCommentOpener = indexOfExecutableCommentOpener(sql, 0);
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
    conflict: commentReader === undefined ? 0 : commentReader.conflict,
    conflictPosition:
      commentReader === undefined ? -1 : commentReader.conflictPosition,
    commentReader:
      placesEvery && ambiguousQuote === -1 ? commentReader : undefined,
    setKeyword: NOT_SEARCHED,
    setListPlacementAt: undefined,
    commentClosesBeforeAt: undefined,
  };
};

/**
 * Reads the query once and returns a frozen plan, whose `format` writes the query with each array of values as `format` writes it with the same options.
 *
 * It throws only for an argument after the options, for options that `format` rejects when it has values to write, and for a query that is not a string, with the errors `format` throws for them: every other error comes from the plan's `format`. The plan keeps the options as they were read, so keep one plan for each query and each connection or SQL mode.
 *
 * @see https://github.com/mysqljs/sql-escaper#prepare
 */
export const prepare: (sql: string, options?: EscapeOptions) => QueryPlan = (
  sql,
  options,
  afterOptions?: unknown,
  secondAfterOptions?: unknown
) => {
  if (afterOptions !== undefined || secondAfterOptions !== undefined)
    rejectArgumentAfterOptions(options);

  const modeFlags = readOptions(options, escapeOptions);

  if (typeof sql !== 'string') return rejectSqlNotString();

  return Object.freeze({ format: createPlanFormat(readQuery(sql, modeFlags)) });
};
