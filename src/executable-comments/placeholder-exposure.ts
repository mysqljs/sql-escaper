import type { AmbiguousQuoteChecks, CommentReader } from '../types.js';
import { scanFlag, sqlModeFlag } from '../mode-flags.js';
import { createAmbiguousQuoteChecks } from '../placeholders/named.js';
import { findSwallowedPlaceholder } from '../placeholders/swallowed.js';
import { indexOfExecutableCommentOpener } from '../scanning/comment-syntax.js';
import { mayReadCommentsDifferently } from '../scanning/sql-context.js';
import { rejectCommentConflict } from './conflicts.js';
import { createCommentReader } from './reader-state.js';
import { advanceReader, locateInComments } from './reader.js';

// Blanks the / of each */* and /*/ at which a server ends a comment and goes on reading SQL, once the reader has read the whole query
export const blankOverlappingSlashes = (reader: CommentReader): string => {
  const sql = reader.sql;
  const slashes = reader.overlappingSlashes;
  const count = slashes.length;

  if (count === 0) return sql;

  let masked = '';
  let chunkStart = 0;

  for (let index = 0; index < count; index++) {
    const slash = slashes[index]!;

    masked += sql.slice(chunkStart, slash) + ' ';
    chunkStart = slash + 1;
  }

  return masked + sql.slice(chunkStart);
};

export const maskOverlappingSlashes = (
  sql: string,
  modeFlags: number,
  firstOpener: number
): string => {
  if (
    firstOpener === -1 ||
    (sql.indexOf('*/*', firstOpener) === -1 &&
      sql.indexOf('/*/', firstOpener) === -1)
  )
    return sql;

  const reader = createCommentReader(
    sql,
    modeFlags | scanFlag.reportAmbiguousQuote,
    firstOpener
  );

  advanceReader(reader, sql.length, false);

  return blankOverlappingSlashes(reader);
};

export const rejectSwallowedPlaceholder = (
  maskedSql: string,
  start: number,
  modeFlags: number,
  commentReader: CommentReader
): void => {
  const position = findSwallowedPlaceholder(maskedSql, start, modeFlags);

  if (position !== -1) locateInComments(commentReader, position);
};

// Rejects a placeholder that format reads in a string, identifier, or line comment, but that a server reads as SQL after it skipped a comment up to a */ hidden there
export const rejectExposedPlaceholder = (
  sql: string,
  modeFlags: number,
  firstOpener: number,
  start: number
): void => {
  const firstEnd = sql.indexOf('*/', start);

  if (
    firstEnd === -1 ||
    (sql.indexOf('?', firstEnd + 2) === -1 &&
      ((modeFlags & scanFlag.positionalReading) === 0 ||
        sql.indexOf(':', firstEnd + 2) === -1))
  )
    return;

  const reader = createCommentReader(
    sql,
    modeFlags | scanFlag.reportAmbiguousQuote,
    firstOpener
  );

  reader.exposedPlaceholder = -1;
  advanceReader(reader, sql.length, false);

  if (reader.exposedPlaceholder !== -1)
    rejectCommentConflict(sql, reader.conflict, reader.conflictPosition);
};

// Rejects a placeholder that format leaves without a value but that a server under noBackslashEscapes reads as SQL after an ambiguous quote
export const rejectPlaceholderPastAmbiguousQuotes = (
  commentReader: CommentReader,
  firstOpener: number,
  start: number
): void => {
  const sql = commentReader.sql;
  const scanFlags = commentReader.modeFlags | scanFlag.readAmbiguousQuoteInMode;
  const maskedSql = maskOverlappingSlashes(sql, scanFlags, firstOpener);

  if (maskedSql !== sql)
    rejectSwallowedPlaceholder(maskedSql, start, scanFlags, commentReader);

  rejectExposedPlaceholder(sql, scanFlags, firstOpener, start);
};

export const createPositionalQuoteChecks = (
  sql: string,
  modeFlags: number
): AmbiguousQuoteChecks =>
  createAmbiguousQuoteChecks(
    sql,
    modeFlags,
    maskOverlappingSlashes(
      sql,
      modeFlags & ~sqlModeFlag.noBackslashEscapes,
      indexOfExecutableCommentOpener(sql, 0)
    )
  );

// Reads the whole query as toPositional does, unless every server ends each comment at its first */ and reads on as SQL
export const readPositionalComments = (
  sql: string,
  modeFlags: number
): CommentReader | undefined => {
  const firstOpener = indexOfExecutableCommentOpener(sql, 0);

  if (!mayReadCommentsDifferently(sql, firstOpener, modeFlags))
    return undefined;

  const reader = createCommentReader(
    sql,
    (modeFlags & ~scanFlag.skipDollarQuotedText) | scanFlag.positionalReading,
    firstOpener
  );

  advanceReader(reader, sql.length, false);

  return reader;
};

// Rejects, once toPositional has converted every placeholder up to `end`, one after a conflict it cannot read past, as format rejects one it fills, or one that it leaves as written but that a server reads as SQL past a hidden */, as format does when a value is left over
export const rejectPlaceholderReadDifferently = (
  reader: CommentReader,
  end: number
): void => {
  const sql = reader.sql;
  const conflictPosition = reader.conflictPosition;

  if (conflictPosition === -1) return;
  if (conflictPosition < end)
    rejectCommentConflict(sql, reader.conflict, conflictPosition);

  rejectExposedPlaceholder(
    sql,
    reader.modeFlags,
    indexOfExecutableCommentOpener(sql, 0),
    end
  );
};
