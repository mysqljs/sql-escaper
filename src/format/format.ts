import type { Expand, SqlMode, SqlValue, Timezone } from '../types.js';
import { writeDate } from '../escaping/date.js';
import { escapeId } from '../escaping/identifier.js';
import {
  assignmentsWritten,
  escapeNonDateObject,
  escapeValue,
  rejectListBufferOrDateToSet,
  sqlStringsWritten,
  writeBoundAssignments,
  writeNonEmptyAssignments,
  writeNumber,
  writeObjectAsText,
  writeObjectUnlessText,
} from '../escaping/value.js';
import { rejectCommentDelimiter } from '../executable-comments/conflicts.js';
import {
  maskOverlappingSlashes,
  rejectExposedPlaceholder,
  rejectPlaceholderPastAmbiguousQuotes,
  rejectSwallowedPlaceholder,
} from '../executable-comments/placeholder-exposure.js';
import { createCommentReader } from '../executable-comments/reader-state.js';
import {
  executableCommentLocation,
  locateInComments,
} from '../executable-comments/reader.js';
import { sqlModeFlag, toModeFlags } from '../mode-flags.js';
import {
  findNextPlaceholder,
  rejectAmbiguousStringsAfter,
} from '../placeholders/positional.js';
import { charCode, toLower } from '../scanning/characters.js';
import { indexOfExecutableCommentOpener } from '../scanning/comment-syntax.js';
import { NOT_SEARCHED } from '../sentinels.js';
import { isDate, isExpandable, isMark, isTemporal } from '../value-kinds.js';
import {
  createJoinedCommentTest,
  lastCodeOf,
  rejectJoinedComment,
} from './joined-comment.js';
import {
  createSetAssignmentTest,
  followsLetterOrComma,
  rejectUnmarkedObjectToSet,
} from './set-assignment.js';

const regex = {
  setOrKeyUpdate: /\b(?:set|key\s+update)\b/i,
} as const;

// biome-ignore lint/complexity/useMaxParams: the first four parameters keep sqlstring's positional API
export const format = (
  sql: string,
  values?: SqlValue | SqlValue[],
  stringifyObjects?: boolean,
  timezone?: Timezone,
  sqlMode?: SqlMode
): string => {
  if (values === undefined || values === null) return sql;

  const valuesArray: SqlValue[] = Array.isArray(values) ? values : [values];
  const length = valuesArray.length;

  if (length === 0) return sql;

  const modeFlags = toModeFlags(sqlMode);
  const firstExecutableCommentOpener = indexOfExecutableCommentOpener(sql, 0);
  let commentReader =
    firstExecutableCommentOpener === -1
      ? undefined
      : createCommentReader(sql, modeFlags, firstExecutableCommentOpener);
  let isSetAssignment: ReturnType<typeof createSetAssignmentTest> | undefined;
  let isJoinedComment: ReturnType<typeof createJoinedCommentTest> | undefined;
  let firstPossibleKeyword = NOT_SEARCHED;
  // Sharing the Date check's keyword search and assignment test here measured 2% slower on Node.
  let isObjectInAssignmentList:
    ReturnType<typeof createSetAssignmentTest> | undefined;
  let firstKeywordBeforeObject = NOT_SEARCHED;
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

    if (placeholderLength === 2) escapedValue = escapeId(currentValue);
    else if (typeof currentValue === 'number')
      escapedValue = writeNumber(currentValue);
    else if (typeof currentValue === 'bigint') escapedValue = `${currentValue}`;
    else if (typeof currentValue !== 'object' || currentValue === null)
      escapedValue = escapeValue(
        currentValue,
        stringifyObjects,
        timezone,
        true,
        modeFlags
      );
    else if (stringifyObjects) {
      const assignmentsBefore = assignmentsWritten;
      const written = isDate(currentValue)
        ? writeDate(currentValue, timezone || 'local', modeFlags)
        : writeObjectUnlessText(
            currentValue,
            stringifyObjects,
            timezone,
            true,
            modeFlags
          );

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
      }

      escapedValue =
        written === undefined
          ? writeObjectAsText(currentValue, modeFlags)
          : written;
    } else if (!isExpandable(currentValue)) {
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

        escapedValue = writeDate(currentValue, timezone || 'local', modeFlags);
      } else {
        escapedValue = escapeNonDateObject(
          currentValue,
          true,
          timezone,
          false,
          modeFlags
        );

        if (sqlStringsWritten === sqlStringsBefore) {
          const before = sql.charCodeAt(placeholderPosition - 1);
          const previousCode =
            before === charCode.space
              ? sql.charCodeAt(placeholderPosition - 2)
              : before;
          const previousLower = toLower(previousCode);

          // Sharing this test with the stringifyObjects branch as one function measured 3% slower on Node for a list in IN (?).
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
        }
      }
    } else if (!isMark(currentValue)) {
      if (isSetAssignment === undefined)
        isSetAssignment = createSetAssignmentTest(sql, modeFlags);

      escapedValue = isSetAssignment(chunkIndex, placeholderPosition, true)
        ? writeBoundAssignments(currentValue, timezone, modeFlags)
        : escapeValue(currentValue, true, timezone, false, modeFlags);
    } else if (isTemporal(currentValue)) {
      const mark: Expand = currentValue;

      if (isSetAssignment === undefined)
        isSetAssignment = createSetAssignmentTest(sql, modeFlags);

      escapedValue = isSetAssignment(chunkIndex, placeholderPosition, true)
        ? writeBoundAssignments(mark, timezone, modeFlags, 'value')
        : escapeValue(currentValue, true, timezone, false, modeFlags);
    } else
      escapedValue = writeNonEmptyAssignments(
        currentValue.value,
        timezone,
        modeFlags
      );

    if (commentReader !== undefined) {
      const location = locateInComments(commentReader, placeholderPosition);

      if (location === executableCommentLocation.inside)
        rejectCommentDelimiter(
          sql,
          placeholderPosition,
          placeholderEnd,
          escapedValue
        );
      else if (location === executableCommentLocation.noneAhead)
        commentReader = undefined;
    }

    if (escapedValue.length === 0 || sqlStringsWritten !== sqlStringsBefore) {
      if (isJoinedComment === undefined)
        isJoinedComment = createJoinedCommentTest(
          sql,
          modeFlags,
          firstExecutableCommentOpener
        );

      if (
        isJoinedComment(
          placeholderPosition,
          placeholderEnd,
          escapedValue,
          placeholderPosition - 1 > chunkIndex
            ? sql.charCodeAt(placeholderPosition - 2)
            : lastCodeOf(previousText, sql.charCodeAt(previousPosition - 1))
        )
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

  if (valuesIndex < length && commentReader !== undefined) {
    const maskedSql = maskOverlappingSlashes(
      sql,
      modeFlags,
      firstExecutableCommentOpener
    );

    if (maskedSql !== sql)
      rejectSwallowedPlaceholder(
        maskedSql,
        chunkIndex,
        modeFlags,
        commentReader
      );

    rejectExposedPlaceholder(
      sql,
      modeFlags,
      firstExecutableCommentOpener,
      chunkIndex
    );

    if ((modeFlags & sqlModeFlag.noBackslashEscapes) !== 0)
      rejectPlaceholderPastAmbiguousQuotes(
        commentReader,
        firstExecutableCommentOpener,
        chunkIndex
      );
  }

  if ((modeFlags & sqlModeFlag.noBackslashEscapes) !== 0)
    rejectAmbiguousStringsAfter(sql, placeholderPosition, modeFlags);

  if (chunkIndex === 0) return sql;
  if (chunkIndex < sql.length) return result + sql.slice(chunkIndex);

  return result;
};
