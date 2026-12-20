import type {
  AmbiguousQuoteChecks,
  EscapeOptions,
  PositionalQuery,
  SqlValue,
} from './types.js';
import { invalidArgument } from './errors.js';
import { commentReading } from './executable-comments/placeholder-exposure.js';
import { scanFlag } from './mode-flags.js';
import {
  checkOptionsArgument,
  readOptions,
  sqlModeOptions,
} from './options.js';
import {
  endsWithBareColon,
  findNextConvertiblePastAmbiguousQuotes,
  findNextNamedOrPositional,
  mayHoldPlaceholder,
  readNameEnd,
  rejectPlaceholderPastDollarSign,
} from './placeholders/named.js';
import { charCode } from './scanning/characters.js';
import { executableOpenersScanned } from './scanning/sql-context.js';

// The search of the masked query, on the right, holds the bitwise NOT of the $ at which it stopped, or -1 when it reads no placeholder
const nearestPosition = (left: number, right: number): number => {
  if (left === -1) return right;
  if (right < 0 || left <= right) return left;

  return right;
};

const rejectMissingValues = (
  placeholderPosition: number,
  values: null | undefined
): never => {
  throw invalidArgument(
    new TypeError(
      `argument sql has a placeholder at position ${placeholderPosition}, but argument values is ${values}: pass an object that holds the value of each placeholder`
    )
  );
};

/** Turns `:name` into `?` and `::name` into `??`, with the values in placeholder order and nothing escaped. A placeholder inside a string, an identifier, a comment, or dollar-quoted text is left as written. */
export const toPositional = (
  sql: string,
  values?: object,
  options?: Pick<EscapeOptions, 'sqlMode'>
): PositionalQuery => {
  if (typeof sql !== 'string')
    throw invalidArgument(new TypeError('argument sql must be a string'));

  if (!mayHoldPlaceholder(sql)) {
    checkOptionsArgument(options);

    return { sql, values: [] };
  }

  const modeFlags =
    (options === undefined ? 0 : readOptions(options, sqlModeOptions)) |
    scanFlag.reportAmbiguousQuote |
    scanFlag.reportAmbiguousCommentEnd |
    scanFlag.skipDollarQuotedText;
  const inModeFlags = modeFlags | scanFlag.readAmbiguousQuoteInMode;
  const openersBefore = executableOpenersScanned.count;
  const plainMariaDbCommentsBefore =
    executableOpenersScanned.plainMariaDbComments;
  let ambiguousQuoteChecks: AmbiguousQuoteChecks | undefined;
  let placeholderPosition = findNextNamedOrPositional(sql, 0, modeFlags);

  if (placeholderPosition < -1) {
    ambiguousQuoteChecks = commentReading.createQuoteChecks(sql, modeFlags);
    placeholderPosition = findNextConvertiblePastAmbiguousQuotes(
      ambiguousQuoteChecks,
      0,
      placeholderPosition
    );
  }

  let commentsUnread = executableOpenersScanned.count === openersBefore;
  let commentReader = commentsUnread
    ? undefined
    : commentReading.read(sql, inModeFlags);
  // When read returns no reader, its search stops past the last executable comment, past which no server skips a placeholder, and a read in the loop comes after the first one. Keeping that end in a property instead cost toPositional 0.7% more CPU instructions on Node for a query with a hint
  const mayLeaveSkippedPlaceholder =
    commentsUnread ||
    commentReader !== undefined ||
    placeholderPosition < commentReading.contextOrCommentEnd.lastIndex;
  let maskedSql =
    commentReader === undefined
      ? sql
      : commentReading.blankOverlappingSlashes(commentReader);
  let swallowedPosition =
    maskedSql === sql
      ? -1
      : findNextNamedOrPositional(maskedSql, 0, inModeFlags);
  let position = nearestPosition(placeholderPosition, swallowedPosition);

  if (position < 0) {
    if (commentReader !== undefined)
      commentReading.rejectReadDifferently(commentReader, 0, false);

    const stoppedPastOverlaps =
      (maskedSql !== sql || ambiguousQuoteChecks !== undefined) &&
      commentReading.rejectPastOverlaps(
        commentReader,
        sql,
        ambiguousQuoteChecks !== undefined,
        modeFlags
      );

    if (
      executableOpenersScanned.plainMariaDbComments !==
      plainMariaDbCommentsBefore
    )
      commentReading.rejectPlaceholderInPlainMariaDbComment(
        sql,
        maskedSql,
        modeFlags | scanFlag.positionalReading
      );
    if (swallowedPosition < -1)
      rejectPlaceholderPastDollarSign(
        maskedSql,
        modeFlags | scanFlag.rejectPastDollarStop,
        ~swallowedPosition
      );
    if (swallowedPosition < -1 || stoppedPastOverlaps)
      commentReading.rejectPastSwallowedStops(
        commentReader,
        sql,
        ambiguousQuoteChecks !== undefined,
        modeFlags
      );
    if (ambiguousQuoteChecks !== undefined)
      commentReading.rejectPastDollarStopInDefaultMode(ambiguousQuoteChecks);

    if (commentReader !== undefined)
      commentReading.rejectExposedPlaceholdersLast(commentReader, 0);
    if (ambiguousQuoteChecks !== undefined)
      commentReading.rejectPastQuoteStopLast(ambiguousQuoteChecks);

    return { sql, values: [] };
  }

  if (values === undefined || values === null)
    return rejectMissingValues(position, values);

  const valuesByName = values as Readonly<Record<string, SqlValue>>;
  const positionalValues: SqlValue[] = [];
  let result = '';
  let chunkStart = 0;
  let questionMarks = 0;
  let firstOverlap =
    maskedSql === sql ? -1 : commentReader!.overlappingSlashes[0]!;
  let readsFormatOnly = false;

  do {
    const isQuestionMark = sql.charCodeAt(position) === charCode.questionMark;
    const placeholderEnd = isQuestionMark
      ? position + 1
      : readNameEnd(sql, position + 1);
    const followsColon =
      position > chunkStart && sql.charCodeAt(position - 1) === charCode.colon;

    positionalValues.push(
      isQuestionMark
        ? valuesByName[questionMarks++]
        : valuesByName[sql.slice(position + 1, placeholderEnd)]
    );

    result += followsColon
      ? sql.slice(chunkStart, position - 1) + '??'
      : sql.slice(chunkStart, position) + '?';
    chunkStart = placeholderEnd;

    if (position === placeholderPosition)
      placeholderPosition = findNextNamedOrPositional(
        sql,
        placeholderEnd,
        modeFlags
      );

    if (placeholderPosition < -1) {
      if (ambiguousQuoteChecks === undefined)
        ambiguousQuoteChecks = commentReading.createQuoteChecks(sql, modeFlags);

      placeholderPosition = findNextConvertiblePastAmbiguousQuotes(
        ambiguousQuoteChecks,
        placeholderEnd,
        placeholderPosition
      );
    }

    if (firstOverlap !== -1) {
      if (position === swallowedPosition)
        swallowedPosition = findNextNamedOrPositional(
          maskedSql,
          placeholderEnd,
          inModeFlags
        );
      else if (position > firstOverlap) readsFormatOnly = true;
    }

    if (commentsUnread && executableOpenersScanned.count !== openersBefore) {
      commentsUnread = false;
      commentReader = commentReading.read(sql, inModeFlags);

      if (commentReader !== undefined)
        maskedSql = commentReading.blankOverlappingSlashes(commentReader);

      if (maskedSql !== sql) {
        firstOverlap = commentReader!.overlappingSlashes[0]!;
        swallowedPosition = findNextNamedOrPositional(
          maskedSql,
          placeholderEnd,
          inModeFlags
        );
      }
    }

    position = nearestPosition(placeholderPosition, swallowedPosition);
  } while (position >= 0);

  if (commentReader !== undefined)
    commentReading.rejectReadDifferently(
      commentReader,
      chunkStart,
      readsFormatOnly
    );

  const stoppedPastOverlaps =
    (maskedSql !== sql || ambiguousQuoteChecks !== undefined) &&
    commentReading.rejectPastOverlaps(
      commentReader,
      sql,
      ambiguousQuoteChecks !== undefined,
      modeFlags
    );

  if (
    executableOpenersScanned.plainMariaDbComments !== plainMariaDbCommentsBefore
  )
    commentReading.rejectPlaceholderInPlainMariaDbComment(
      sql,
      maskedSql,
      modeFlags | scanFlag.positionalReading
    );
  if (swallowedPosition < -1)
    rejectPlaceholderPastDollarSign(
      maskedSql,
      modeFlags | scanFlag.rejectPastDollarStop,
      ~swallowedPosition
    );
  if (swallowedPosition < -1 || stoppedPastOverlaps)
    commentReading.rejectPastSwallowedStops(
      commentReader,
      sql,
      ambiguousQuoteChecks !== undefined,
      modeFlags
    );
  if (ambiguousQuoteChecks !== undefined)
    commentReading.rejectPastDollarStopInDefaultMode(ambiguousQuoteChecks);

  if (commentReader !== undefined)
    commentReading.rejectExposedPlaceholdersLast(commentReader, chunkStart);

  const length = sql.length;

  if (chunkStart < length)
    result += sql.slice(
      chunkStart,
      endsWithBareColon(sql, chunkStart, inModeFlags) ? length - 1 : length
    );

  if (
    !commentsUnread &&
    mayLeaveSkippedPlaceholder &&
    commentReading.leavesQuestionMark(sql, questionMarks)
  )
    commentReading.rejectUnmatchedConversion(
      sql,
      commentReader === undefined ? undefined : maskedSql,
      result,
      modeFlags
    );
  if (ambiguousQuoteChecks !== undefined)
    commentReading.rejectPastQuoteStopLast(ambiguousQuoteChecks);

  return { sql: result, values: positionalValues };
};
