import type {
  AssignmentReader,
  EscapeOptions,
  Expand,
  SetListSearch,
  SqlValue,
} from '../types.js';
import { invalidArgument, typeOf } from '../errors.js';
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
} from '../executable-comments/conflicts.js';
import {
  commentReading,
  maskOverlappingSlashes,
  rejectSwallowedPlaceholder,
} from '../executable-comments/placeholder-exposure.js';
import { createCommentReader } from '../executable-comments/reader-state.js';
import {
  advanceReader,
  executableCommentLocation,
  locateInComments,
} from '../executable-comments/reader.js';
import { optionFlag, scanFlag, sqlModeFlag } from '../mode-flags.js';
import {
  checkOptionsArgument,
  escapeOptions,
  readOptions,
  rejectArgumentAfterOptions,
} from '../options.js';
import { rejectValuesAtDollarQuotedText } from '../placeholders/dollar-quoted-text.js';
import {
  findNextPlaceholder,
  rejectAmbiguousStringsAfter,
} from '../placeholders/positional.js';
import { charCode, toLower } from '../scanning/characters.js';
import { indexOfExecutableCommentOpener } from '../scanning/comment-syntax.js';
import {
  dollarSignsScanned,
  executableOpenersScanned,
} from '../scanning/sql-context.js';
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
  createCommentCloseTest,
  joinedComment,
  joinedCommentAt,
  lastCodeOf,
  rejectJoinedComment,
} from './joined-comment.js';
import {
  closesBeforeEquals,
  createSetAssignmentTest,
  createSetListSearch,
  followsLetterOrComma,
  isColumnValue,
  mayBeColumnValue,
  regex,
  rejectListAsColumnValue,
  rejectUnmarkedObjectToSet,
} from './set-assignment.js';

export const rejectSqlNotString = (): never => {
  throw invalidArgument(new TypeError('argument sql must be a string'));
};

const queryAsWritten = (sql: string, options: unknown): string => {
  checkOptionsArgument(options);

  if (typeof sql !== 'string') return rejectSqlNotString();

  return sql;
};

export const rejectValuesNotArray = (values: unknown): never => {
  throw invalidArgument(
    new TypeError(
      `argument values must be an array, or undefined for no values, received ${typeOf(values)}`
    )
  );
};

// With a value left over, format fills every placeholder it reads: where the last one ends
const endOfPlaceholders = (sql: string, modeFlags: number): number => {
  let end = 0;
  let position = findNextPlaceholder(sql, 0, modeFlags);

  while (position !== -1) {
    let runEnd = position + 1;

    while (sql.charCodeAt(runEnd) === charCode.questionMark) runEnd++;

    if (runEnd - position <= 2) end = runEnd;

    position = findNextPlaceholder(sql, runEnd, modeFlags);
  }

  return end;
};

export const leavesPlaceholderPastSlashStar = (
  sql: string,
  modeFlags: number
): boolean => {
  if (!sql.includes('/*/*')) return false;

  const maskedSql = maskOverlappingSlashes(
    sql,
    modeFlags,
    indexOfExecutableCommentOpener(sql, 0),
    false
  );

  return (
    maskedSql !== sql &&
    commentReading.leavesPlaceholderPastSlashStar(
      sql,
      maskedSql,
      endOfPlaceholders(sql, modeFlags),
      modeFlags
    )
  );
};

// Throws for a value left over, once format or a plan has checked everything else: under noBackslashEscapes a quote after an odd number of backslashes past a */* or /*/, then the first conflict that format reads among the executable comments, for a placeholder that a server reads past a /*/ right before * or that only the servers' own reading past a hidden */ reads, and otherwise the placeholder inside a /*M! comment that MySQL reads as a plain comment and MariaDB may run, then one that a reading which passed a hidden */ reads past a later */* or /*/
export const rejectValueLeftOver = (sql: string, modeFlags: number): never => {
  if ((modeFlags & sqlModeFlag.noBackslashEscapes) !== 0)
    commentReading.rejectAmbiguousQuotePastOverlaps(sql, modeFlags);
  if (!leavesPlaceholderPastSlashStar(sql, modeFlags)) {
    const end = endOfPlaceholders(sql, modeFlags);

    commentReading.rejectPlaceholderReadByServers(sql, modeFlags, end);
    commentReading.rejectPlaceholderInPlainMariaDbComment(
      sql,
      undefined,
      modeFlags
    );
    commentReading.rejectPlaceholderReadByServers(
      sql,
      modeFlags | scanFlag.rejectPastLaterOverlap,
      end
    );
  }

  const reader = createCommentReader(
    sql,
    modeFlags | scanFlag.reportAmbiguousQuote,
    indexOfExecutableCommentOpener(sql, 0)
  );

  advanceReader(reader, sql.length, false);

  return rejectCommentConflict(sql, reader.conflict, reader.conflictPosition);
};

// Kept apart from format: the options reader, inlined into this loop, took the inlining budget its callees need. Returns undefined for a value left over for a placeholder that a server reads past a /*/ right before *, that only the servers' own reading past a hidden */ reads, inside a /*M! comment that MySQL reads as a plain comment and MariaDB may run, or that a reading which passed a hidden */ reads past a later */* or /*/, which format rejects after its other checks
const writeQuery = (
  sql: string,
  valuesArray: SqlValue[],
  modeFlags: number
): string | undefined => {
  if (typeof sql !== 'string') return rejectSqlNotString();

  const length = valuesArray.length;
  const plainMariaDbCommentsBefore =
    executableOpenersScanned.plainMariaDbComments;
  const firstExecutableCommentOpener = indexOfExecutableCommentOpener(sql, 0);
  let commentReader =
    firstExecutableCommentOpener === -1
      ? undefined
      : createCommentReader(sql, modeFlags, firstExecutableCommentOpener);
  let isSetAssignment: ReturnType<typeof createSetAssignmentTest> | undefined;
  let closesCommentBefore:
    ReturnType<typeof createCommentCloseTest> | undefined;
  let firstPossibleKeyword = NOT_SEARCHED;
  // Sharing the Date check's keyword search and assignment test here measured 2% slower on Node.
  let isObjectInAssignmentList:
    ReturnType<typeof createSetAssignmentTest> | undefined;
  let firstKeywordBeforeObject = NOT_SEARCHED;
  let columnValueSearch: SetListSearch<AssignmentReader> | undefined;
  let result = '';
  let previousText = '';
  let previousPosition = 0;
  let chunkIndex = 0;
  let valuesIndex = 0;
  let placeholderPosition = findNextPlaceholder(sql, 0, modeFlags);

  while (valuesIndex < length && placeholderPosition !== -1) {
    let placeholderEnd = placeholderPosition + 1;

    while (sql.charCodeAt(placeholderEnd) === charCode.questionMark)
      placeholderEnd++;

    const placeholderLength = placeholderEnd - placeholderPosition;

    if (placeholderLength > 2) {
      placeholderPosition = findNextPlaceholder(sql, placeholderEnd, modeFlags);
      continue;
    }

    const currentValue = valuesArray[valuesIndex];
    const sqlStringsBefore = sqlStringsWritten;
    let escapedValue: string;

    if (placeholderLength === 2)
      escapedValue = quoteIdentifier(currentValue, modeFlags);
    else if (typeof currentValue === 'number')
      escapedValue = writeNumber(currentValue);
    else if (typeof currentValue === 'bigint') escapedValue = `${currentValue}`;
    else if (typeof currentValue !== 'object' || currentValue === null)
      escapedValue = escapeValue(currentValue, true, modeFlags);
    else if ((modeFlags & optionFlag.expandObjects) === 0) {
      const assignmentsBefore = assignmentsWritten;
      const isDateValue = isDate(currentValue);
      const written = isDateValue
        ? writeDate(currentValue, modeFlags)
        : writeObjectUnlessText(currentValue, true, modeFlags);

      if (
        written === undefined ||
        (sqlStringsWritten === sqlStringsBefore &&
          assignmentsWritten === assignmentsBefore)
      ) {
        const before = sql.charCodeAt(placeholderPosition - 1);
        const previousCode =
          before === charCode.space
            ? sql.charCodeAt(placeholderPosition - 2)
            : before;
        const previousLower = toLower(previousCode);

        // Only a comma, whitespace, or the last letter of SET or UPDATE comes right before a placeholder that starts an assignment.
        if (
          previousCode === charCode.comma ||
          previousCode <= charCode.space ||
          previousLower === charCode.lowercaseT ||
          previousLower === charCode.lowercaseE
        ) {
          if (firstKeywordBeforeObject === NOT_SEARCHED)
            firstKeywordBeforeObject = sql.search(regex.setOrKeyUpdate);

          if (
            firstKeywordBeforeObject !== -1 &&
            firstKeywordBeforeObject < placeholderPosition &&
            (written !== undefined || isExpandable(currentValue))
          ) {
            if (isObjectInAssignmentList === undefined)
              isObjectInAssignmentList = createSetAssignmentTest(
                sql,
                modeFlags
              );
            if (
              isObjectInAssignmentList(chunkIndex, placeholderPosition, false)
            ) {
              if (written === undefined) rejectUnmarkedObjectToSet();

              rejectListBufferOrDateToSet();
            }
          }
        }

        if (
          !isDateValue &&
          (previousCode === charCode.equals
            ? !closesBeforeEquals(sql, placeholderPosition, before)
            : previousCode <= charCode.space) &&
          isList(currentValue) &&
          isListNotOneValue(currentValue) &&
          mayBeColumnValue(
            sql,
            placeholderPosition,
            placeholderEnd,
            firstExecutableCommentOpener
          )
        ) {
          if (firstKeywordBeforeObject === NOT_SEARCHED)
            firstKeywordBeforeObject = sql.search(regex.setOrKeyUpdate);

          if (
            firstKeywordBeforeObject !== -1 &&
            firstKeywordBeforeObject < placeholderPosition
          ) {
            columnValueSearch ??= createSetListSearch(sql, modeFlags);

            if (isColumnValue(columnValueSearch, placeholderPosition))
              rejectListAsColumnValue();
          }
        }
      }

      escapedValue =
        written === undefined
          ? writeObjectAsText(currentValue, modeFlags)
          : written;
    } else if (!isExpandableIn(currentValue, modeFlags)) {
      if (isDate(currentValue)) {
        if (followsLetterOrComma(sql, chunkIndex, placeholderPosition)) {
          if (firstPossibleKeyword === NOT_SEARCHED)
            firstPossibleKeyword = sql.search(regex.setOrKeyUpdate);

          if (
            firstPossibleKeyword !== -1 &&
            firstPossibleKeyword < placeholderPosition
          ) {
            if (isSetAssignment === undefined)
              isSetAssignment = createSetAssignmentTest(sql, modeFlags);
            if (isSetAssignment(chunkIndex, placeholderPosition, false))
              rejectListBufferOrDateToSet();
          }
        }

        escapedValue = writeDate(currentValue, modeFlags);
      } else {
        escapedValue = escapeNonDateObject(currentValue, false, modeFlags);

        if (sqlStringsWritten === sqlStringsBefore) {
          const before = sql.charCodeAt(placeholderPosition - 1);
          const previousCode =
            before === charCode.space
              ? sql.charCodeAt(placeholderPosition - 2)
              : before;
          const previousLower = toLower(previousCode);

          // Sharing this test with the branch that writes unmarked objects as text, as one function, measured 3% slower on Node for a list in IN (?).
          if (
            previousCode === charCode.comma ||
            previousCode <= charCode.space ||
            previousLower === charCode.lowercaseT ||
            previousLower === charCode.lowercaseE
          ) {
            if (firstPossibleKeyword === NOT_SEARCHED)
              firstPossibleKeyword = sql.search(regex.setOrKeyUpdate);

            if (
              firstPossibleKeyword !== -1 &&
              firstPossibleKeyword < placeholderPosition
            ) {
              if (isSetAssignment === undefined)
                isSetAssignment = createSetAssignmentTest(sql, modeFlags);
              if (isSetAssignment(chunkIndex, placeholderPosition, false))
                rejectListBufferOrDateToSet();
            }
          }

          if (
            (previousCode === charCode.equals
              ? !closesBeforeEquals(sql, placeholderPosition, before)
              : previousCode <= charCode.space) &&
            isList(currentValue) &&
            isListNotOneValue(currentValue) &&
            mayBeColumnValue(
              sql,
              placeholderPosition,
              placeholderEnd,
              firstExecutableCommentOpener
            )
          ) {
            if (firstPossibleKeyword === NOT_SEARCHED)
              firstPossibleKeyword = sql.search(regex.setOrKeyUpdate);

            if (
              firstPossibleKeyword !== -1 &&
              firstPossibleKeyword < placeholderPosition
            ) {
              columnValueSearch ??= createSetListSearch(sql, modeFlags);

              if (isColumnValue(columnValueSearch, placeholderPosition))
                rejectListAsColumnValue();
            }
          }
        }
      }
    } else if (!isMark(currentValue)) {
      if (isSetAssignment === undefined)
        isSetAssignment = createSetAssignmentTest(sql, modeFlags);

      escapedValue = isSetAssignment(chunkIndex, placeholderPosition, true)
        ? writeBoundAssignments(currentValue, modeFlags)
        : escapeValue(currentValue, false, modeFlags);
    } else if (isTemporal(currentValue)) {
      const mark: Expand = currentValue;

      if (isSetAssignment === undefined)
        isSetAssignment = createSetAssignmentTest(sql, modeFlags);

      escapedValue = isSetAssignment(chunkIndex, placeholderPosition, true)
        ? writeBoundAssignments(mark, modeFlags, 'value')
        : escapeValue(currentValue, false, modeFlags);
    } else
      escapedValue = writeNonEmptyAssignments(currentValue.value, modeFlags);

    if (commentReader !== undefined) {
      const location = locateInComments(commentReader, placeholderPosition);

      if (location === executableCommentLocation.inside)
        rejectCommentDelimiter(
          escapedValue,
          sql.charCodeAt(placeholderPosition - 1),
          sql.charCodeAt(placeholderEnd),
          placeholderPosition
        );
      else if (location === executableCommentLocation.noneAhead)
        commentReader = undefined;
    }

    if (escapedValue.length === 0 || sqlStringsWritten !== sqlStringsBefore) {
      const joined = joinedCommentAt(
        escapedValue,
        {
          secondBefore:
            placeholderPosition - 1 > chunkIndex
              ? sql.charCodeAt(placeholderPosition - 2)
              : lastCodeOf(previousText, sql.charCodeAt(previousPosition - 1)),
          before: sql.charCodeAt(placeholderPosition - 1),
          next: sql.charCodeAt(placeholderEnd),
          afterNext: sql.charCodeAt(placeholderEnd + 1),
        },
        modeFlags
      );

      if (joined === joinedComment.formedUnlessCommentClosesBefore)
        closesCommentBefore ??= createCommentCloseTest(
          sql,
          modeFlags,
          firstExecutableCommentOpener
        );

      if (
        joined === joinedComment.formed ||
        (joined === joinedComment.formedUnlessCommentClosesBefore &&
          !closesCommentBefore!(placeholderPosition))
      )
        rejectJoinedComment(placeholderPosition);
    }

    result += sql.slice(chunkIndex, placeholderPosition);
    result += escapedValue;
    previousText = escapedValue;
    previousPosition = placeholderPosition;
    chunkIndex = placeholderEnd;
    valuesIndex++;
    placeholderPosition = findNextPlaceholder(sql, placeholderEnd, modeFlags);
  }

  // Stays the query when format has dropped its comment reader, which it does only where no conflict, an overlapping slash included, comes before
  let maskedSql = sql;

  if (valuesIndex < length && commentReader !== undefined) {
    maskedSql = maskOverlappingSlashes(
      sql,
      modeFlags,
      firstExecutableCommentOpener,
      false
    );

    if (maskedSql !== sql)
      rejectSwallowedPlaceholder(
        maskedSql,
        chunkIndex,
        modeFlags,
        commentReader
      );

    if (
      commentReading.rejectExposedPlaceholders(
        commentReader,
        firstExecutableCommentOpener,
        chunkIndex
      ) ||
      (sql.includes('/*/*') &&
        maskedSql !== sql &&
        commentReading.leavesPlaceholderPastSlashStar(
          sql,
          maskedSql,
          chunkIndex,
          modeFlags
        )) ||
      commentReading.readsPastLaterOverlap(
        sql,
        modeFlags,
        firstExecutableCommentOpener,
        chunkIndex
      )
    )
      return undefined;
  }

  if (
    valuesIndex < length &&
    executableOpenersScanned.plainMariaDbComments !==
      plainMariaDbCommentsBefore &&
    commentReading.findPlainMariaDbReading(sql, maskedSql, modeFlags) !==
      undefined
  )
    return undefined;

  if ((modeFlags & sqlModeFlag.noBackslashEscapes) !== 0)
    rejectAmbiguousStringsAfter(sql, placeholderPosition, modeFlags);

  if (chunkIndex === 0) return sql;
  if (chunkIndex < sql.length) return result + sql.slice(chunkIndex);

  return result;
};

// biome-ignore-start lint/complexity/useMaxParams: the last two parameters catch an argument given after the options
/** Replaces each `?` with an escaped value and each `??` with an escaped identifier, leaving the placeholders inside strings, identifiers, and comments as written. With no values, it returns the query as written. */
export const format: (
  sql: string,
  values?: SqlValue[],
  options?: EscapeOptions
) => string = (
  sql,
  values,
  options,
  afterOptions?: unknown,
  secondAfterOptions?: unknown
) => {
  if (afterOptions !== undefined || secondAfterOptions !== undefined)
    rejectArgumentAfterOptions(options);

  if (values === undefined) return queryAsWritten(sql, options);
  if (!Array.isArray(values)) return rejectValuesNotArray(values);
  if (values.length === 0) return queryAsWritten(sql, options);

  const modeFlags = readOptions(options, escapeOptions);
  const valueCount = values.length;
  const dollarSignsBefore = dollarSignsScanned.count;
  const openersBefore = executableOpenersScanned.count;
  const query = writeQuery(sql, values, modeFlags);

  if (dollarSignsScanned.count !== dollarSignsBefore)
    rejectValuesAtDollarQuotedText(sql, modeFlags, valueCount);
  if (query === undefined) return rejectValueLeftOver(sql, modeFlags);
  if (
    (modeFlags & sqlModeFlag.noBackslashEscapes) !== 0 &&
    executableOpenersScanned.count !== openersBefore
  )
    commentReading.rejectAmbiguousQuotePastHiddenEnds(sql, modeFlags);

  return query;
};
// biome-ignore-end lint/complexity/useMaxParams: the last two parameters catch an argument given after the options
