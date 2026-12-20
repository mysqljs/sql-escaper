import type {
  AssignmentReader,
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
  rejectCommentDelimiter,
  rejectPlaceholderInVersion,
} from '../executable-comments/conflicts.js';
import {
  commentReading,
  maskOverlappingSlashes,
  rejectSwallowedPlaceholder,
} from '../executable-comments/placeholder-exposure.js';
import { executableCommentLocation } from '../executable-comments/reader.js';
import { optionFlag, scanFlag, sqlModeFlag } from '../mode-flags.js';
import {
  escapeOptions,
  readOptions,
  rejectArgumentAfterOptions,
} from '../options.js';
import { rejectValuesAtDollarQuotedText } from '../placeholders/dollar-quoted-text.js';
import { rejectAmbiguousQuote } from '../scanning/sql-context.js';
import { NOT_SEARCHED } from '../sentinels.js';
import {
  isDate,
  isExpandable,
  isList,
  isListNotOneValue,
  isMark,
  isTemporal,
} from '../value-kinds.js';
import {
  leavesPlaceholderPastSlashStar,
  rejectSqlNotString,
  rejectValueLeftOver,
  rejectValuesNotArray,
} from './format.js';
import {
  createCommentCloseTest,
  joinedComment,
  joinedCommentAt,
  lastCodeOf,
  rejectJoinedComment,
} from './joined-comment.js';
import {
  FROM_PREVIOUS_TEXT,
  placeholderKind,
  readQuery,
  SURROUNDINGS_PER_PLACEHOLDER,
} from './segment-map.js';
import {
  createSetListSearch,
  isColumnValue,
  isPlacedInSetList,
  placeInSetList,
  regex,
  rejectListAsColumnValue,
  rejectUnmarkedObjectToSet,
} from './set-assignment.js';

const rejectArgumentAfterValues = (): never => {
  throw invalidArgument(
    new TypeError(
      'received an argument after values: a plan takes only the values, and the options go to compile'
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

const endOfPlaceholders = (map: SegmentMap): number =>
  map.placeholderCount === 0 ? 0 : endOf(map, map.placeholderCount - 1);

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

const isColumnValueAt = (map: SegmentMap, index: number): boolean => {
  if (map.columnValueAt === undefined) {
    const search = createSetListSearch<AssignmentReader>(
      map.sql,
      map.modeFlags
    );

    map.columnValueAt = createOrderedAnswers(
      map.starts,
      (placeholderPosition) =>
        isColumnValue(search, placeholderPosition) ? 1 : 0
    );
  }

  return map.columnValueAt(index) === 1;
};

const writeObjectWithoutExpansion = (
  map: SegmentMap,
  index: number,
  value: Extract<SqlValue, object>,
  sqlStringsBefore: number
): string => {
  const modeFlags = map.modeFlags;
  const kind = map.kinds[index]!;
  const assignmentsBefore = assignmentsWritten;
  const isDateValue = isDate(value);
  const written = isDateValue
    ? writeDate(value, modeFlags)
    : writeObjectUnlessText(value, true, modeFlags);
  const writesOnlyValues =
    written === undefined ||
    (sqlStringsWritten === sqlStringsBefore &&
      assignmentsWritten === assignmentsBefore);

  if (
    writesOnlyValues &&
    (kind & placeholderKind.mayStartAssignment) !== 0 &&
    followsSetKeyword(map, index) &&
    (written !== undefined || isExpandable(value)) &&
    isInSetListAt(map, index, false)
  ) {
    if (written === undefined) rejectUnmarkedObjectToSet();

    rejectListBufferOrDateToSet();
  }

  if (
    !isDateValue &&
    (kind & placeholderKind.mayFollowColumnEquals) !== 0 &&
    writesOnlyValues &&
    isList(value) &&
    isListNotOneValue(value) &&
    (kind & placeholderKind.mayBeColumnValue) !== 0 &&
    followsSetKeyword(map, index) &&
    isColumnValueAt(map, index)
  )
    rejectListAsColumnValue();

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

  if (
    (kind & placeholderKind.mayFollowColumnEquals) !== 0 &&
    sqlStringsWritten === sqlStringsBefore &&
    isList(value) &&
    isListNotOneValue(value) &&
    (kind & placeholderKind.mayBeColumnValue) !== 0 &&
    followsSetKeyword(map, index) &&
    isColumnValueAt(map, index)
  )
    rejectListAsColumnValue();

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

    rejectCommentDelimiter(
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
  const start = endOfPlaceholders(map);
  const maskedSql = maskOverlappingSlashes(sql, modeFlags, firstOpener, false);

  if (maskedSql !== sql)
    rejectSwallowedPlaceholder(maskedSql, start, modeFlags, commentReader);

  // As format, after the checks the writer runs once writeQuery returns: with a value left over, the one for dollar-quoted text throws whenever a placeholder sits in such text, and the one for an ambiguous quote past an overlap always throws
  if (
    (commentReading.rejectExposedPlaceholders(
      commentReader,
      firstOpener,
      start
    ) ||
      commentReading.readsPastLaterOverlap(
        sql,
        modeFlags,
        firstOpener,
        start
      )) &&
    map.firstValueAtDollarQuotedText === map.placeholderCount &&
    map.ambiguousQuotePastOverlaps === -1
  )
    rejectValueLeftOver(sql, modeFlags);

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
    const value = valuesArray[index];
    const sqlStringsBefore = sqlStringsWritten;
    const text = writeValueAt(map, index, value, sqlStringsBefore);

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

// Checked once every value is written, as format does: the check inside writeQuery cost a plan with 100 strings 0.4% more CPU instructions on Node
const writeQueryAroundDollarQuotedText = (
  map: SegmentMap,
  valuesArray: SqlValue[]
): string => {
  const length = valuesArray.length;
  const query = writeQuery(map, valuesArray);

  if (length > map.firstValueAtDollarQuotedText)
    rejectValuesAtDollarQuotedText(map.sql, map.modeFlags, length);

  return query;
};

// Throws once the values and the dollar-quoted text are checked, as format does
const writeQueryPastOverlaps = (
  map: SegmentMap,
  valuesArray: SqlValue[]
): string => {
  if (map.firstValueAtDollarQuotedText === map.placeholderCount)
    writeQuery(map, valuesArray);
  else writeQueryAroundDollarQuotedText(map, valuesArray);

  return rejectAmbiguousQuote(map.ambiguousQuotePastOverlaps);
};

// Throws for a value left over once the writer it wraps has checked everything else, as format does
const withValueLeftOverRejected =
  (write: typeof writeQuery): typeof writeQuery =>
  (map, valuesArray) => {
    const length = valuesArray.length;
    const query = write(map, valuesArray);

    return length > map.placeholderCount
      ? rejectValueLeftOver(map.sql, map.modeFlags)
      : query;
  };

const holdsPlaceholderInPlainMariaDbComment = (map: SegmentMap): boolean =>
  map.firstExecutableCommentOpener !== -1 &&
  map.sql.includes('*/*', map.firstExecutableCommentOpener) &&
  commentReading.findPlainMariaDbReading(map.sql, undefined, map.modeFlags) !==
    undefined;

const plainWriterOf = (map: SegmentMap): typeof writeQuery => {
  if (map.ambiguousQuotePastOverlaps !== -1) return writeQueryPastOverlaps;

  return map.firstValueAtDollarQuotedText === map.placeholderCount
    ? writeQuery
    : writeQueryAroundDollarQuotedText;
};

// Throws once the writer it wraps has checked everything else, as format does for a quote after an odd number of backslashes past a */* or /*/ that follows a hidden */
const withQuotePastHiddenEndsRejected =
  (write: typeof writeQuery, quote: number): typeof writeQuery =>
  (map, valuesArray) => {
    write(map, valuesArray);

    return rejectAmbiguousQuote(quote);
  };

const findAmbiguousQuotePastHiddenEnds = (map: SegmentMap): number =>
  map.ambiguousQuote !== -1 ||
  map.ambiguousQuotePastOverlaps !== -1 ||
  map.firstExecutableCommentOpener === -1 ||
  (map.modeFlags & sqlModeFlag.noBackslashEscapes) === 0 ||
  commentReading.indexOfQuoteAfterOddBackslashes(map.sql) === -1
    ? -1
    : commentReading.findAmbiguousQuotePastOverlaps(
        map.sql,
        map.modeFlags | scanFlag.rejectPastLaterOverlap
      );

const writerOf = (map: SegmentMap): typeof writeQuery => {
  const write =
    (map.commentReader !== undefined &&
      leavesPlaceholderPastSlashStar(map.sql, map.modeFlags)) ||
    holdsPlaceholderInPlainMariaDbComment(map)
      ? withValueLeftOverRejected(plainWriterOf(map))
      : plainWriterOf(map);
  const quotePastHiddenEnds = findAmbiguousQuotePastHiddenEnds(map);

  return quotePastHiddenEnds === -1
    ? write
    : withQuotePastHiddenEndsRejected(write, quotePastHiddenEnds);
};

// Returned unnamed: a transpiler that keeps function names would name each plan's function through a descriptor that a get or a set on Object.prototype breaks
const createPlanFormat =
  (map: SegmentMap, write: typeof writeQuery) =>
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

    return write(map, values);
  };

/**
 * Reads the query once and returns a frozen plan, whose `format` writes the query with each array of values as `format` writes it with the same options.
 *
 * It throws only for an argument after the options, for options that `format` rejects when it has values to write, and for a query that is not a string, with the errors `format` throws for them: every other error comes from the plan's `format`. The plan keeps the options as they were read, so keep one plan for each query and each connection or SQL mode.
 *
 * @see https://github.com/mysqljs/sql-escaper#compile
 */
export const compile: (sql: string, options?: EscapeOptions) => QueryPlan = (
  sql,
  options,
  afterOptions?: unknown,
  secondAfterOptions?: unknown
) => {
  if (afterOptions !== undefined || secondAfterOptions !== undefined)
    rejectArgumentAfterOptions(options);

  const modeFlags = readOptions(options, escapeOptions);

  if (typeof sql !== 'string') return rejectSqlNotString();

  const map = readQuery(sql, modeFlags);

  return Object.freeze({
    format: createPlanFormat(map, writerOf(map)),
  });
};
