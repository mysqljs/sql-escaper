import type { Expand, SqlMode, SqlValue, Timezone } from '../types.js';
import { writeDate } from '../escaping/date.js';
import { escapeId } from '../escaping/identifier.js';
import {
  escapeNonDateObject,
  escapeValue,
  rejectNoColumnToSet,
  rejectNonFiniteNumber,
  sqlStringsWritten,
  writeNonEmptyAssignments,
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
import { charCode } from '../scanning/characters.js';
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
    else if (typeof currentValue === 'number') {
      if (!Number.isFinite(currentValue)) rejectNonFiniteNumber(currentValue);

      escapedValue = `${currentValue}`;
    } else if (typeof currentValue === 'bigint')
      escapedValue = `${currentValue}`;
    else if (
      typeof currentValue !== 'object' ||
      currentValue === null ||
      stringifyObjects
    )
      escapedValue = escapeValue(
        currentValue,
        stringifyObjects,
        timezone,
        true,
        modeFlags
      );
    else if (!isExpandable(currentValue)) {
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
              rejectNoColumnToSet();
          }
        }

        escapedValue = writeDate(currentValue, timezone || 'local', modeFlags);
      } else
        escapedValue = escapeNonDateObject(
          currentValue,
          true,
          timezone,
          false,
          modeFlags
        );
    } else if (!isMark(currentValue)) {
      if (isSetAssignment === undefined)
        isSetAssignment = createSetAssignmentTest(sql, modeFlags);

      escapedValue = isSetAssignment(chunkIndex, placeholderPosition, true)
        ? writeNonEmptyAssignments(currentValue, timezone, modeFlags)
        : escapeValue(currentValue, true, timezone, false, modeFlags);
    } else if (isTemporal(currentValue)) {
      const mark: Expand = currentValue;

      if (isSetAssignment === undefined)
        isSetAssignment = createSetAssignmentTest(sql, modeFlags);

      escapedValue = isSetAssignment(chunkIndex, placeholderPosition, true)
        ? writeNonEmptyAssignments(mark, timezone, modeFlags, 'value')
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
