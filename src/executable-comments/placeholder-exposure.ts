import type { AmbiguousQuoteChecks, CommentReader } from '../types.js';
import { ambiguousSql } from '../errors.js';
import { scanFlag, sqlModeFlag } from '../mode-flags.js';
import {
  createAmbiguousQuoteChecks,
  findNextConvertiblePastAmbiguousQuotes,
  findNextNamedOrPositional,
  readNameEnd,
  rejectPlaceholderPastDollarSign,
  startsName,
} from '../placeholders/named.js';
import { findSwallowedPlaceholder } from '../placeholders/swallowed.js';
import { charCode, MAY_OPEN_TEXT_OR_COMMENT } from '../scanning/characters.js';
import {
  hasExecutableCommentMarker,
  indexOfExecutableCommentOpener,
  indexOfHiddenCommentDelimiter,
  opensExecutableComment,
} from '../scanning/comment-syntax.js';
import {
  dollarSign,
  findOpenedTagEnd,
  findTextEnd,
  holdsContextDelimiter,
} from '../scanning/dollar-tags.js';
import {
  dollarSignsScanned,
  rejectAmbiguousQuote,
  skipSqlContext,
} from '../scanning/sql-context.js';
import { NOT_SEARCHED } from '../sentinels.js';
import { commentConflict, rejectCommentConflict } from './conflicts.js';
import { createCommentReader, recordConflict } from './reader-state.js';
import {
  advanceReader,
  isOutsideEveryComment,
  locateInComments,
  nextOpenerFrom,
  readAt,
} from './reader.js';
import {
  endComments,
  NESTING_STATES,
  NON_NESTING_SKIPPING_STATES,
  readingState,
  SKIPPING_STATES,
  TOKENIZING_STATES,
} from './reading-states.js';
import { serverReading } from './server-reading.js';
import { passSkippingReadings } from './skipped-text.js';
import { stackedSkipperNests } from './stacked-comments.js';

export const maskOverlappingSlashes = (
  sql: string,
  modeFlags: number,
  firstOpener: number,
  blanksAsterisks: boolean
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

  // A placeholder found past the end follows every reading past a hidden */ and searches for none
  if ((modeFlags & scanFlag.rejectPastLaterOverlap) !== 0)
    reader.exposedPlaceholder = sql.length;

  advanceReader(reader, sql.length, false);

  const maskedSql = commentReading.blankOverlappingSlashes(reader);

  return blanksAsterisks &&
    maskedSql !== sql &&
    commentReading.opensSlashStar(sql, reader.overlappingSlashes[0]!)
    ? commentReading.blankSlashStar(maskedSql, reader.overlappingSlashes[0]!)
    : maskedSql;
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

/** Rejects a placeholder that format reads in a string, identifier, or line comment, or under positionalReading in dollar-quoted text, but that a server reads as SQL after it skipped a comment up to a `*\/` hidden there. Returns whether only the servers' own reading of the comments past that `*\/` reads one, or under `rejectPastLaterOverlap` a reading which passed it reads one past a later `*\/*` or `/*\/`, which format and plans reject after their other checks, and toPositional, or a call with `rejectReadByServers`, at once. */
const rejectExposedPlaceholder = (
  sql: string,
  modeFlags: number,
  firstOpener: number,
  start: number
): boolean => {
  const firstEnd = sql.indexOf('*/', start);

  if (
    firstEnd === -1 ||
    (sql.indexOf('?', firstEnd + 2) === -1 &&
      ((modeFlags & scanFlag.positionalReading) === 0 ||
        sql.indexOf(':', firstEnd + 2) === -1))
  )
    return false;

  const reader = createCommentReader(
    sql,
    modeFlags | scanFlag.reportAmbiguousQuote,
    firstOpener
  );

  reader.exposedPlaceholder = -1;

  if ((modeFlags & scanFlag.positionalReading) === 0)
    advanceReader(reader, sql.length, false);
  else commentReading.readToEnd(reader);

  const readByServers = serverReading.placeholderOf(reader);

  serverReading.forget(reader);

  if (reader.exposedPlaceholder !== -1)
    rejectCommentConflict(sql, reader.conflict, reader.conflictPosition);
  if (
    readByServers === -1 &&
    ((modeFlags & scanFlag.rejectPastLaterOverlap) === 0 ||
      reader.overlappingSlashes.length === 0 ||
      commentReading.findSwallowedPastQuote(
        commentReading.blankOverlappingSlashes(reader),
        start,
        (modeFlags & scanFlag.positionalReading) === 0
          ? reader.modeFlags
          : reader.modeFlags | scanFlag.skipDollarQuotedText
      ) === -1)
  )
    return false;
  if (
    (modeFlags &
      (scanFlag.positionalReading | scanFlag.rejectReadByServers)) !==
    0
  )
    rejectCommentConflict(sql, reader.conflict, reader.conflictPosition);

  return true;
};

// Rejects a placeholder that format leaves without a value but that a server under noBackslashEscapes reads as SQL after an ambiguous quote. Returns whether only the servers' own reading past a hidden */ reads one
const rejectPlaceholderPastAmbiguousQuotes = (
  commentReader: CommentReader,
  firstOpener: number,
  start: number
): boolean => {
  const sql = commentReader.sql;
  const scanFlags = commentReader.modeFlags | scanFlag.readAmbiguousQuoteInMode;
  const maskedSql = maskOverlappingSlashes(sql, scanFlags, firstOpener, false);

  if (maskedSql !== sql)
    rejectSwallowedPlaceholder(maskedSql, start, scanFlags, commentReader);

  return rejectExposedPlaceholder(sql, scanFlags, firstOpener, start);
};

/** What toPositional reads of the executable comments and optimizer hints beyond format's reading, its last checks for a placeholder past a `$` from which servers read the rest of the query differently, the blanking of overlapping slashes that both use, the tests for a placeholder that a server reads past the asterisk right after an overlapping slash, the check under `noBackslashEscapes` for a quote after an odd number of backslashes past those slashes, which format, a plan, and toPositional run last, the search for a placeholder in a `/*M!` comment that MySQL reads as a plain comment and MariaDB runs, and toPositional's check of a placeholder that a server skips where a `?` it leaves as written may take its value. One object, since each module-level binding declared before the identifier escaper moves its context slots. */
export const commentReading = {
  // What may open a string, an identifier, dollar-quoted text, or a comment, or end a comment: walking the characters by hand instead cost toPositional 5.5% more CPU instructions on Node for a query with an optimizer hint and an executable comment. mayReadDifferently leaves it past the end of the last comment when it returns false
  contextOrCommentEnd: /['"`#$]|--|\/\*|\*\//g,

  // Every server ends each executable comment and optimizer hint where format does and reads on as SQL when the only comments that open in it are plain ones in a /*! comment, no string, identifier, line comment, or dollar-quoted text in it holds a */ or a /*, and no * follows its */
  mayReadDifferently: (
    sql: string,
    firstOpener: number,
    modeFlags: number
  ): boolean => {
    const search = commentReading.contextOrCommentEnd;
    let opener = firstOpener;

    while (opener !== -1) {
      let end = -1;

      search.lastIndex = opener + 2;

      while (search.test(sql)) {
        const matchEnd = search.lastIndex;
        const lastCode = sql.charCodeAt(matchEnd - 1);

        if (lastCode === charCode.slash) {
          end = matchEnd - 2;
          break;
        }

        if (lastCode === charCode.asterisk) {
          const nestedEnd = commentReading.endOfNestedComment(
            sql,
            opener,
            matchEnd - 2
          );

          if (nestedEnd === -1) return true;

          search.lastIndex = nestedEnd;
          continue;
        }

        const contextStart =
          lastCode === charCode.dash ? matchEnd - 2 : matchEnd - 1;
        const contextEnd = skipSqlContext(sql, contextStart, modeFlags);

        if (contextEnd === -1) {
          search.lastIndex = contextStart + 1;
          continue;
        }

        if (
          contextEnd < -1 ||
          indexOfHiddenCommentDelimiter(sql, contextStart, contextEnd, true) !==
            -1
        )
          return true;

        search.lastIndex = contextEnd;
      }

      if (end === -1 || sql.charCodeAt(end + 2) === charCode.asterisk)
        return true;

      opener = indexOfExecutableCommentOpener(sql, end + 2);
    }

    return false;
  },

  // Every server ends a plain comment nested in a /*! comment at its first */ when no /* opens in it, whether it runs the /*! comment or skips it as a versioned one. Returns the end of the nested comment, or -1
  endOfNestedComment: (sql: string, opener: number, start: number): number => {
    if (
      sql.charCodeAt(opener + 2) !== charCode.exclamation ||
      opensExecutableComment(sql, start)
    )
      return -1;

    const end = sql.indexOf('*/', start + 2);

    return end === -1 || sql.lastIndexOf('/*', end - 1) !== start
      ? -1
      : end + 2;
  },

  // Blanks the / of each */* and /*/ at which a server ends a comment and goes on reading SQL, once the reader has read the whole query
  blankOverlappingSlashes: (reader: CommentReader): string => {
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
  },

  createQuoteChecks: (sql: string, modeFlags: number): AmbiguousQuoteChecks =>
    createAmbiguousQuoteChecks(
      sql,
      modeFlags,
      maskOverlappingSlashes(
        sql,
        modeFlags & ~sqlModeFlag.noBackslashEscapes,
        indexOfExecutableCommentOpener(sql, 0),
        false
      )
    ),

  indexOfQuoteAfterOddBackslashes: (sql: string): number => {
    let runStart = sql.indexOf('\\');

    while (runStart !== -1) {
      let runEnd = runStart + 1;

      while (sql.charCodeAt(runEnd) === charCode.backslash) runEnd++;

      const code = sql.charCodeAt(runEnd);

      if (
        ((runEnd - runStart) & 1) === 1 &&
        (code === charCode.singleQuote || code === charCode.doubleQuote)
      )
        return runEnd;

      runStart = sql.indexOf('\\', runEnd + 1);
    }

    return -1;
  },

  // Under noBackslashEscapes, the first quote after an odd number of backslashes that a server which ends a comment at a */* or /*/ reads as SQL, when a placeholder follows it in either mode, or -1. Under positionalReading, a placeholder includes a name
  findAmbiguousQuotePastOverlaps: (sql: string, modeFlags: number): number => {
    const quote = commentReading.findAmbiguousQuoteInMask(
      sql,
      modeFlags,
      false
    );

    return quote !== -1 || !sql.includes('/*/*')
      ? quote
      : commentReading.findAmbiguousQuoteInMask(sql, modeFlags, true);
  },

  findAmbiguousQuoteInMask: (
    sql: string,
    modeFlags: number,
    blanksAsterisks: boolean
  ): number => {
    const firstOpener = indexOfExecutableCommentOpener(sql, 0);
    const readingFlags = modeFlags & ~scanFlag.reportAmbiguousCommentEnd;
    const inModeFlags = readingFlags | scanFlag.readAmbiguousQuoteInMode;
    const maskedInMode = maskOverlappingSlashes(
      sql,
      inModeFlags,
      firstOpener,
      blanksAsterisks
    );

    if (maskedInMode === sql) return -1;

    const searchFlags = readingFlags | scanFlag.reportAmbiguousQuote;
    let searchStart = 0;
    let stop = findNextNamedOrPositional(maskedInMode, 0, searchFlags);

    while (stop >= 0) {
      searchStart = stop + 1;
      stop = findNextNamedOrPositional(maskedInMode, searchStart, searchFlags);
    }

    if (stop === -1 || sql.charCodeAt(~stop) === charCode.dollar) return -1;
    if (
      commentReading.findSwallowedPastQuote(
        maskedInMode,
        searchStart,
        inModeFlags
      ) !== -1
    )
      return ~stop;

    const withBackslashEscapes = readingFlags & ~sqlModeFlag.noBackslashEscapes;
    const maskedWithBackslashEscapes = maskOverlappingSlashes(
      sql,
      withBackslashEscapes,
      firstOpener,
      blanksAsterisks
    );
    const placeholderWithBackslashEscapes =
      commentReading.findSwallowedPastQuote(
        maskedWithBackslashEscapes,
        searchStart,
        withBackslashEscapes
      );

    return placeholderWithBackslashEscapes === -1 ? -1 : ~stop;
  },

  // Searches past an ambiguous quote, under positionalReading as toPositional searches a masked query
  findSwallowedPastQuote: (
    maskedSql: string,
    start: number,
    modeFlags: number
  ): number =>
    (modeFlags & scanFlag.positionalReading) === 0
      ? findSwallowedPlaceholder(maskedSql, start, modeFlags)
      : commentReading.findNextSwallowedBeforeStop(maskedSql, start, modeFlags),

  // The next placeholder of toPositional's search of a masked query, or -1, as at a $ from which servers read the rest of the query differently, a stop that it counts and past which, under rejectPastDollarStop, it rejects any placeholder. Apart from findNextSwallowed: one search for both made findSwallowedPlaceholder too large for V8 to inline into format's check of a value left over past a /*/*, which cost format 0.5% more CPU instructions per process on Node
  findNextSwallowedBeforeStop: (
    maskedSql: string,
    start: number,
    modeFlags: number
  ): number => {
    const position = findNextNamedOrPositional(
      maskedSql,
      start,
      modeFlags | scanFlag.reportAmbiguousQuote
    );

    if (position >= -1) return position;
    if (maskedSql.charCodeAt(~position) === charCode.dollar) {
      if ((modeFlags & scanFlag.rejectPastDollarStop) !== 0)
        rejectPlaceholderPastDollarSign(maskedSql, modeFlags, ~position);

      dollarSignsScanned.swallowedStops =
        (dollarSignsScanned.swallowedStops + 1) | 0;
    }

    return -1;
  },

  // The format call whose rejection of a value left over waits until this check has run, which then rejects no quote past a hidden */ for it
  pendingValueLeftOver: undefined as string | undefined,

  rejectAmbiguousQuotePastOverlaps: (sql: string, modeFlags: number): void => {
    if (commentReading.indexOfQuoteAfterOddBackslashes(sql) === -1) return;

    const rejectsValueLeftOver = commentReading.pendingValueLeftOver === sql;

    commentReading.pendingValueLeftOver = undefined;

    const quote = commentReading.findAmbiguousQuotePastOverlaps(sql, modeFlags);

    if (quote !== -1) rejectAmbiguousQuote(quote);
    if (rejectsValueLeftOver || (modeFlags & scanFlag.positionalReading) !== 0)
      return;

    commentReading.rejectAmbiguousQuotePastHiddenEnds(sql, modeFlags);
  },

  // Last of the checks of format and plans: past a later */* or /*/ at which a server that passed a */ hidden in a string, identifier, or line comment ends a comment
  rejectAmbiguousQuotePastHiddenEnds: (
    sql: string,
    modeFlags: number
  ): void => {
    const quote = commentReading.findAmbiguousQuotePastOverlaps(
      sql,
      modeFlags | scanFlag.rejectPastLaterOverlap
    );

    if (quote !== -1) rejectAmbiguousQuote(quote);
  },

  // Whether an overlapping slash starts a /*/ right before *: a server that ends the comment there reads that * as SQL, and the mask leaves a */* whose / a search reads as the start of another comment. The / of a */* follows a *
  opensSlashStar: (sql: string, slash: number): boolean =>
    sql.charCodeAt(slash - 1) !== charCode.asterisk &&
    sql.charCodeAt(slash + 3) === charCode.asterisk,

  // Also blanks the * after an overlapping slash that starts a /*/ right before it
  blankSlashStar: (maskedSql: string, slash: number): string =>
    maskedSql.slice(0, slash + 3) + ' ' + maskedSql.slice(slash + 4),

  // The first overlapping slash of a mask that blanked at least one
  firstBlankedSlash: (sql: string, maskedSql: string): number => {
    let slash = indexOfExecutableCommentOpener(sql, 0);

    while (maskedSql.charCodeAt(slash) !== charCode.space)
      slash = sql.indexOf('/', slash + 1);

    return slash;
  },

  // Whether a server that ends a comment at the first overlapping slash, a /*/ right before *, reads as SQL a placeholder past `start` that format leaves without a value, for a mask that blanked at least one slash
  leavesPlaceholderPastSlashStar: (
    sql: string,
    maskedSql: string,
    start: number,
    modeFlags: number
  ): boolean => {
    const slash = commentReading.firstBlankedSlash(sql, maskedSql);

    return (
      commentReading.opensSlashStar(sql, slash) &&
      sql.indexOf('?', slash + 4) !== -1 &&
      findSwallowedPlaceholder(
        commentReading.blankSlashStar(maskedSql, slash),
        start,
        modeFlags
      ) !== -1
    );
  },

  // Throws, once toPositional has read the masked query, where the first placeholder its search reads past a /*/ right before * is not the one it reads with that * read as SQL, as a server that ends the comment at that /*/ does
  rejectReadPastSlashStar: (reader: CommentReader, modeFlags: number): void => {
    const sql = reader.sql;
    const slash = reader.overlappingSlashes[0];

    if (
      slash === undefined ||
      !commentReading.opensSlashStar(sql, slash) ||
      (sql.indexOf('?', slash + 4) === -1 && sql.indexOf(':', slash + 4) === -1)
    )
      return;

    const maskedSql = commentReading.blankOverlappingSlashes(reader);
    const read = commentReading.findSwallowedAfter(maskedSql, slash, modeFlags);
    const readByServer = commentReading.findSwallowedAfter(
      commentReading.blankSlashStar(maskedSql, slash),
      slash,
      modeFlags
    );

    if (read !== readByServer)
      rejectCommentConflict(sql, commentConflict.overlappingStart, slash);
  },

  // A server that ends a comment at a */* or /*/ may read the query past it differently than toPositional. Returns whether a search stopped at a $ from which servers read the rest of the query differently
  rejectPastOverlaps: (
    commentReader: CommentReader | undefined,
    sql: string,
    searchStopped: boolean,
    modeFlags: number
  ): boolean => {
    const swallowedStopsBefore = dollarSignsScanned.swallowedStops;
    const inModeFlags = modeFlags | scanFlag.readAmbiguousQuoteInMode;
    const noBackslashEscapes =
      (modeFlags & sqlModeFlag.noBackslashEscapes) !== 0;

    if (
      commentReader !== undefined &&
      commentReader.overlappingSlashes.length > 0
    ) {
      if (noBackslashEscapes)
        commentReading.rejectAmbiguousQuotePastOverlaps(
          sql,
          modeFlags | scanFlag.positionalReading
        );
      commentReading.rejectReadPastSlashStar(commentReader, inModeFlags);
    }
    if (searchStopped && noBackslashEscapes)
      commentReading.rejectEscapedReadPastSlashStar(sql, inModeFlags);

    return dollarSignsScanned.swallowedStops !== swallowedStopsBefore;
  },

  // Last of toPositional's checks, once a search of its masked query stopped at a $ from which servers read the rest of the query differently: the searches past the overlaps, read again to reject a placeholder past such a $, then a placeholder in a /*M! comment that no scan may have reached
  rejectPastSwallowedStops: (
    commentReader: CommentReader | undefined,
    sql: string,
    searchStopped: boolean,
    modeFlags: number
  ): void => {
    commentReading.rejectPastOverlaps(
      commentReader,
      sql,
      searchStopped,
      modeFlags | scanFlag.rejectPastDollarStop
    );
    commentReading.rejectPlaceholderInPlainMariaDbComment(
      sql,
      commentReader === undefined
        ? sql
        : commentReading.blankOverlappingSlashes(commentReader),
      modeFlags | scanFlag.positionalReading
    );
  },

  // Last of toPositional's checks under noBackslashEscapes, once its search stopped at a $ from which servers read the rest of the query differently: a placeholder past that $ as a server in the default mode reads it
  rejectPastDollarStopInDefaultMode: (checks: AmbiguousQuoteChecks): void => {
    if (
      checks.dollarStop !== -1 &&
      (checks.modeFlags & sqlModeFlag.noBackslashEscapes) !== 0
    )
      rejectPlaceholderPastDollarSign(
        checks.sql,
        checks.modeFlags & ~sqlModeFlag.noBackslashEscapes,
        checks.dollarStop
      );
  },

  // Last of toPositional's checks once its search stopped at a quote after an odd number of backslashes, past which it reads no further: the search of the whole query with that quote read in the declared mode, then in the default mode, as the search of a masked query reads it, rejects a placeholder past the $ at which it stops
  rejectPastQuoteStopLast: (checks: AmbiguousQuoteChecks): void => {
    if (checks.quoteStop === -1) return;

    const sql = checks.sql;
    const modeFlags = checks.modeFlags;

    commentReading.rejectPastDollarStopOf(
      sql,
      modeFlags | scanFlag.readAmbiguousQuoteInMode
    );
    commentReading.rejectPastDollarStopOf(
      sql,
      modeFlags & ~sqlModeFlag.noBackslashEscapes
    );
  },

  rejectPastDollarStopOf: (sql: string, readingFlags: number): void => {
    let position = findNextNamedOrPositional(sql, 0, readingFlags);

    while (position >= 0)
      position = findNextNamedOrPositional(
        sql,
        commentReading.placeholderEnd(sql, position),
        readingFlags
      );

    if (position < -1 && sql.charCodeAt(~position) === charCode.dollar)
      rejectPlaceholderPastDollarSign(sql, readingFlags, ~position);
  },

  // Under noBackslashEscapes, a server that reads backslash escapes may reach a comment past a quote that ends no string in the declared mode
  rejectEscapedReadPastSlashStar: (sql: string, inModeFlags: number): void => {
    if (!sql.includes('/*/*')) return;

    const escapingFlags =
      inModeFlags &
      ~(sqlModeFlag.noBackslashEscapes | scanFlag.readAmbiguousQuoteInMode);
    const escapingReader = commentReading.read(sql, escapingFlags);

    if (escapingReader !== undefined)
      commentReading.rejectReadPastSlashStar(escapingReader, escapingFlags);
  },

  placeholderEnd: (sql: string, position: number): number =>
    sql.charCodeAt(position) === charCode.questionMark
      ? position + 1
      : readNameEnd(sql, position + 1),

  // The first placeholder past `after` that a search of the masked query from its start reads, or -1: a search that starts inside a comment would read it as SQL
  findSwallowedAfter: (
    maskedSql: string,
    after: number,
    modeFlags: number
  ): number => {
    let position = commentReading.findNextSwallowedBeforeStop(
      maskedSql,
      0,
      modeFlags
    );

    while (position !== -1 && position <= after)
      position = commentReading.findNextSwallowedBeforeStop(
        maskedSql,
        commentReading.placeholderEnd(maskedSql, position),
        modeFlags
      );

    return position;
  },

  // Last of toPositional's checks: a placeholder that a reading which passed a hidden */ reads past a later */* or /*/, or past a */ in dollar-quoted text that format does not fill, and under noBackslashEscapes one that a server in the default mode reads past a hidden */
  rejectExposedPlaceholdersLast: (reader: CommentReader, end: number): void => {
    const sql = reader.sql;
    const modeFlags =
      reader.modeFlags |
      scanFlag.rejectReadByServers |
      scanFlag.rejectPastLaterOverlap;

    if (reader.conflictPosition !== -1)
      rejectExposedPlaceholder(
        sql,
        modeFlags,
        indexOfExecutableCommentOpener(sql, 0),
        end
      );
    // Under noBackslashEscapes, a server in the default mode may find a hidden */ that the declared mode reads outside a string
    if (
      (modeFlags & sqlModeFlag.noBackslashEscapes) !== 0 &&
      commentReading.indexOfQuoteAfterOddBackslashes(sql) !== -1
    )
      rejectExposedPlaceholder(
        sql,
        modeFlags &
          ~(sqlModeFlag.noBackslashEscapes | scanFlag.readAmbiguousQuoteInMode),
        indexOfExecutableCommentOpener(sql, 0),
        end
      );
  },

  // Reads the whole query as toPositional does, unless every server ends each comment at its first */ and reads on as SQL
  read: (sql: string, modeFlags: number): CommentReader | undefined => {
    const firstOpener = indexOfExecutableCommentOpener(sql, 0);

    if (!commentReading.mayReadDifferently(sql, firstOpener, modeFlags))
      return undefined;

    const reader = createCommentReader(
      sql,
      (modeFlags & ~scanFlag.skipDollarQuotedText) | scanFlag.positionalReading,
      firstOpener
    );

    commentReading.readToEnd(reader);

    return reader;
  },

  // Reads as advanceReader does, and at each $ also reads the dollar-quoted text that starts there as MySQL 8.1 and later do, while format's reading of each character inside goes on
  readToEnd: (reader: CommentReader): void => {
    const sql = reader.sql;
    const length = sql.length;
    let position = reader.position;
    let textEnd = -1;

    while (position < length) {
      if (
        isOutsideEveryComment(reader) &&
        nextOpenerFrom(reader, position) === -1
      ) {
        position = length;
        break;
      }

      if (sql.charCodeAt(position) === charCode.dollar && position >= textEnd)
        textEnd = commentReading.readDollarQuotedText(
          reader,
          position,
          position === textEnd
        );

      position = readAt(reader, position);
    }

    reader.position = position;
  },

  // A server that skips the comment around dollar-quoted text ends or nests that comment at a */ or /* in the text. Returns where the text ends, -1 for a $ in a name, or the end of the query past a $ from which servers read the rest differently, where toPositional's search stops reading such text
  readDollarQuotedText: (
    reader: CommentReader,
    dollar: number,
    followsText: boolean
  ): number => {
    const sql = reader.sql;
    const tagEnd = findOpenedTagEnd(sql, dollar, followsText);

    if (tagEnd === dollarSign.inName) return -1;
    if (tagEnd === dollarSign.divergent) return sql.length;

    const closingEnd = findTextEnd(sql, dollar, tagEnd);
    const textEnd =
      closingEnd === -1 ||
      holdsContextDelimiter(sql, dollar, tagEnd, closingEnd)
        ? sql.length
        : closingEnd;
    const states = reader.mySqlStates | reader.mariaDbStates;
    const readingSkips = (states & SKIPPING_STATES) !== 0;

    if (!readingSkips && reader.stackedSkippableDepth === 0) return textEnd;

    const bodyEnd = closingEnd === -1 ? sql.length : closingEnd;
    const delimiter = indexOfHiddenCommentDelimiter(
      sql,
      dollar,
      bodyEnd,
      (states & NESTING_STATES) !== 0 || stackedSkipperNests(reader)
    );

    if (delimiter === -1) return textEnd;

    recordConflict(
      reader,
      delimiter,
      commentConflict.delimiterInDollarQuotedText
    );

    if (readingSkips && reader.exposedPlaceholder === -1) {
      const readByServersBefore = serverReading.placeholderOf(reader);

      passSkippingReadings(reader, dollar, bodyEnd, false);
      passSkippingReadings(reader, dollar, bodyEnd, true);

      const exposed = reader.exposedPlaceholder;
      const readByServers = serverReading.placeholderOf(reader);

      // toPositional's last check keeps every placeholder that format's reading past the */ reads, filled or not
      if (
        exposed !== -1 &&
        (reader.modeFlags &
          (scanFlag.positionalReading | scanFlag.rejectReadByServers)) !==
          (scanFlag.positionalReading | scanFlag.rejectReadByServers) &&
        !commentReading.fillsInText(reader, dollar, exposed)
      )
        reader.exposedPlaceholder = -1;
      if (
        readByServers !== readByServersBefore &&
        !commentReading.fillsInText(reader, dollar, readByServers)
      )
        serverReading.forget(reader);
    }

    return textEnd;
  },

  // format refuses only a placeholder it reads, and so fills, in the text that starts at `dollar`
  fillsInText: (
    reader: CommentReader,
    dollar: number,
    placeholder: number
  ): boolean => {
    const sql = reader.sql;
    let position = findNextNamedOrPositional(sql, dollar, reader.modeFlags);

    while (position >= 0 && position < placeholder)
      position = findNextNamedOrPositional(sql, position + 1, reader.modeFlags);

    return position === placeholder;
  },

  /** Rejects the placeholders that format leaves without a value but that a server reads as SQL past a hidden `*\/`, in the declared mode and, under noBackslashEscapes, past an ambiguous quote. Returns whether only the servers' own reading of the comments past such a `*\/` reads one, which format and plans reject after their other checks. */
  rejectExposedPlaceholders: (
    commentReader: CommentReader,
    firstOpener: number,
    start: number
  ): boolean => {
    const readByServersOnly = rejectExposedPlaceholder(
      commentReader.sql,
      commentReader.modeFlags,
      firstOpener,
      start
    );

    return (
      ((commentReader.modeFlags & sqlModeFlag.noBackslashEscapes) !== 0 &&
        rejectPlaceholderPastAmbiguousQuotes(
          commentReader,
          firstOpener,
          start
        )) ||
      readByServersOnly
    );
  },

  /** With a value left over, whether a reading which passed a hidden `*\/` reads a placeholder past `start` and a later `*\/*` or `/*\/`, in the declared mode and, under noBackslashEscapes, with the ambiguous quotes read in it, which format and plans reject after their other checks. */
  readsPastLaterOverlap: (
    sql: string,
    modeFlags: number,
    firstOpener: number,
    start: number
  ): boolean =>
    (sql.indexOf('*/*', firstOpener) !== -1 ||
      sql.indexOf('/*/', firstOpener) !== -1) &&
    (rejectExposedPlaceholder(
      sql,
      modeFlags | scanFlag.rejectPastLaterOverlap,
      firstOpener,
      start
    ) ||
      ((modeFlags & sqlModeFlag.noBackslashEscapes) !== 0 &&
        rejectExposedPlaceholder(
          sql,
          modeFlags |
            scanFlag.rejectPastLaterOverlap |
            scanFlag.readAmbiguousQuoteInMode,
          firstOpener,
          start
        ))),

  /** Throws, once format or a plan has checked everything else, for a placeholder past `start` that only the servers' own reading of the comments past a hidden `*\/` reads: in the declared mode, then under noBackslashEscapes with the ambiguous quotes read in it. */
  rejectPlaceholderReadByServers: (
    sql: string,
    modeFlags: number,
    start: number
  ): void => {
    const firstOpener = indexOfExecutableCommentOpener(sql, 0);

    rejectExposedPlaceholder(
      sql,
      modeFlags | scanFlag.rejectReadByServers,
      firstOpener,
      start
    );

    if ((modeFlags & sqlModeFlag.noBackslashEscapes) !== 0)
      rejectExposedPlaceholder(
        sql,
        modeFlags |
          scanFlag.readAmbiguousQuoteInMode |
          scanFlag.rejectReadByServers,
        firstOpener,
        start
      );
  },

  // Throws, once toPositional has converted every placeholder up to `end`, where format throws for the same reading: as format does for a placeholder that only format reads after a */* or /*/, for a placeholder after a conflict that toPositional cannot read past, for one that toPositional leaves as written but a server reads as SQL past a hidden */, and for one after a */* or /*/ past which one server reads a comment where another reads SQL
  rejectReadDifferently: (
    reader: CommentReader,
    end: number,
    readsFormatOnly: boolean
  ): void => {
    const sql = reader.sql;

    if (readsFormatOnly) {
      const formatReader = createCommentReader(
        sql,
        reader.modeFlags & ~scanFlag.positionalReading,
        indexOfExecutableCommentOpener(sql, 0)
      );

      advanceReader(formatReader, end, true);
      rejectCommentConflict(
        sql,
        formatReader.conflict,
        formatReader.conflictPosition
      );
    }

    const conflictPosition = reader.conflictPosition;

    if (conflictPosition === -1) return;
    if (
      reader.conflict === commentConflict.overlappingEnd ||
      reader.conflict === commentConflict.overlappingStart
    ) {
      commentReading.rejectPastPartingOverlap(reader, end);

      return;
    }
    if (conflictPosition < end)
      rejectCommentConflict(sql, reader.conflict, conflictPosition);

    rejectExposedPlaceholder(
      sql,
      reader.modeFlags,
      indexOfExecutableCommentOpener(sql, 0),
      end
    );
  },

  // Throws as rejectReadDifferently does for a reading past the */* or /*/ that the reader kept in place of a conflict, then for that */* or /*/
  rejectPastPartingOverlap: (reader: CommentReader, end: number): void => {
    const sql = reader.sql;
    const pastOverlapReader = createCommentReader(
      sql,
      reader.modeFlags | scanFlag.readPastPartingOverlap,
      indexOfExecutableCommentOpener(sql, 0)
    );
    const partingOverlap = reader.conflictPosition;

    commentReading.readToEnd(pastOverlapReader);
    commentReading.rejectReadDifferently(pastOverlapReader, end, false);

    if (partingOverlap < end)
      rejectCommentConflict(sql, reader.conflict, partingOverlap);
  },

  // Whether a ?, or under positionalReading a :, stands between a /*M! and the first */ after it, where that */ comes right before *: a /*M! comment that a scan reads as plain ends there, so one without either holds no placeholder. Each search is kept and advanced, whatever the number of openers
  mayHoldPlaceholderInPlainMariaDbComment: (
    sql: string,
    scanFlags: number
  ): boolean => {
    let end = NOT_SEARCHED;
    let questionMark = NOT_SEARCHED;
    let colon =
      (scanFlags & scanFlag.positionalReading) === 0 ? -1 : NOT_SEARCHED;

    for (
      let opener = sql.indexOf('/*M!');
      opener !== -1;
      opener = sql.indexOf('/*M!', opener + 4)
    ) {
      const bodyStart = opener + 4;

      if (end < bodyStart) end = sql.indexOf('*/', bodyStart);
      if (end === -1) return false;
      if (sql.charCodeAt(end + 2) !== charCode.asterisk) continue;
      if (questionMark !== -1 && questionMark < bodyStart)
        questionMark = sql.indexOf('?', bodyStart);
      if (questionMark !== -1 && questionMark < end) return true;
      if (colon !== -1 && colon < bodyStart)
        colon = sql.indexOf(':', bodyStart);
      if (colon !== -1 && colon < end) return true;
    }

    return false;
  },

  // Quotes in the declared mode and a $ as part of a name, as MariaDB reads them
  mariaDbReadingFlags: (scanFlags: number): number =>
    (scanFlags & ~scanFlag.skipDollarQuotedText) |
    scanFlag.readAmbiguousQuoteInMode,

  // The first placeholder inside the /*M! comment at `opener`, which the scan reads as plain up to `end`, or -1. Under positionalReading a placeholder includes a name and any ?
  findPlaceholderInComment: (
    sql: string,
    opener: number,
    end: number,
    readingFlags: number
  ): number => {
    const bodyStart = opener + 4;
    const placeholder = findSwallowedPlaceholder(
      sql.slice(bodyStart, end - 2),
      0,
      readingFlags
    );

    return placeholder === -1 ? -1 : bodyStart + placeholder;
  },

  createMariaDbReader: (sql: string, scanFlags: number): CommentReader =>
    createCommentReader(
      sql,
      commentReading.mariaDbReadingFlags(scanFlags) |
        scanFlag.reportAmbiguousQuote,
      indexOfExecutableCommentOpener(sql, 0)
    ),

  // The MariaDB readings that end a comment at the overlapping slash, as they read past it: at a */* every reading inside a comment, and at a /*/ only one inside a comment that does not nest
  mariaDbStatesPast: (
    sql: string,
    slash: number,
    scanFlags: number
  ): number => {
    const opensComment = sql.charCodeAt(slash - 1) !== charCode.asterisk;
    const reader = commentReading.createMariaDbReader(sql, scanFlags);

    advanceReader(reader, opensComment ? slash : slash - 1, false);

    return endComments(
      reader.mariaDbStates &
        (opensComment ? NON_NESTING_SKIPPING_STATES : ~readingState.outside)
    );
  },

  // The query as a MariaDB reading that ends a comment at the overlapping slash reads it up to a second one: with that slash blanked, and the * it reads as SQL right after a /*/, or, when it reads outside every comment, the * of a */ right after a */*
  readingPastOverlap: (
    sql: string,
    slash: number,
    readsOutside: boolean
  ): string => {
    const pastSlash = sql.slice(0, slash) + ' ' + sql.slice(slash + 1);

    if (commentReading.opensSlashStar(sql, slash))
      return commentReading.blankSlashStar(pastSlash, slash);

    return readsOutside &&
      sql.charCodeAt(slash - 1) === charCode.asterisk &&
      sql.charCodeAt(slash + 2) === charCode.slash
      ? pastSlash.slice(0, slash + 1) + ' ' + pastSlash.slice(slash + 2)
      : pastSlash;
  },

  // The opener of the first /*M! comment that `reading` holds as the plain comment MySQL reads, since it ends right before *, with a placeholder inside, or -1: a MariaDB version runs that comment and reads the placeholder as SQL, unless every MariaDB skips a comment or an optimizer hint around it, which ends where the query ends it
  findPlainMariaDbCommentIn: (
    sql: string,
    reading: string,
    scanFlags: number
  ): number => {
    const length = sql.length;
    const readingFlags = commentReading.mariaDbReadingFlags(scanFlags);
    let skippedByMariaDbUntil = 0;
    let commentEndReader: CommentReader | undefined;
    let ambiguousQuote = NOT_SEARCHED;

    for (let position = 0; position < length; position++) {
      const code = reading.charCodeAt(position);

      if (code >= 128 || MAY_OPEN_TEXT_OR_COMMENT[code] !== 1) continue;

      const contextEnd = skipSqlContext(reading, position, readingFlags);

      if (contextEnd === -1) {
        if (code !== charCode.slash || position < skippedByMariaDbUntil)
          continue;

        // Right after a *, a / opens nothing where it ends a comment that a server runs or skips, or an optimizer hint: MY_LEX_END_LONG_COMMENT, MariaDB 12.3.4 https://github.com/MariaDB/server/blob/mariadb-12.3.4/sql/sql_lex.cc#L2552-L2566, and consume_comment, 12.3.4 https://github.com/MariaDB/server/blob/mariadb-12.3.4/sql/sql_lex.cc#L1829-L1870
        if (reading.charCodeAt(position - 1) === charCode.asterisk) {
          // Under noBackslashEscapes, a server in the default mode may read a string or a comment over that * past a quote after an odd number of backslashes
          if (ambiguousQuote === NOT_SEARCHED)
            ambiguousQuote =
              (scanFlags & sqlModeFlag.noBackslashEscapes) === 0
                ? -1
                : commentReading.indexOfQuoteAfterOddBackslashes(reading);
          if (ambiguousQuote !== -1 && ambiguousQuote < position) continue;

          commentEndReader ??= commentReading.createMariaDbReader(
            sql,
            scanFlags
          );

          advanceReader(commentEndReader, position - 1, false);

          if (!isOutsideEveryComment(commentEndReader)) continue;
        }

        skippedByMariaDbUntil = commentReading.endSkippedByMariaDb(
          sql,
          reading,
          position
        );

        continue;
      }

      if (
        code === charCode.slash &&
        position >= skippedByMariaDbUntil &&
        hasExecutableCommentMarker(reading, position) &&
        commentReading.findPlaceholderInComment(
          reading,
          position,
          contextEnd,
          readingFlags
        ) !== -1
      )
        return position;

      position = contextEnd - 1;
    }

    return -1;
  },

  // The reading in which a /*M! comment that MySQL reads as plain holds a placeholder, or undefined: format's reading of the query, then the reading past the first overlapping slash of a MariaDB that ends a comment there and reads SQL after it. `maskedSql` is the caller's mask, or undefined for format's, which it computes only once format's reading holds none
  findPlainMariaDbReading: (
    sql: string,
    maskedSql: string | undefined,
    scanFlags: number
  ): string | undefined => {
    if (!commentReading.mayHoldPlaceholderInPlainMariaDbComment(sql, scanFlags))
      return undefined;
    if (commentReading.findPlainMariaDbCommentIn(sql, sql, scanFlags) !== -1)
      return sql;

    const masked =
      maskedSql ??
      maskOverlappingSlashes(
        sql,
        scanFlags,
        indexOfExecutableCommentOpener(sql, 0),
        false
      );

    if (masked === sql) return undefined;

    const slash = commentReading.firstBlankedSlash(sql, masked);
    const statesPast = commentReading.mariaDbStatesPast(sql, slash, scanFlags);

    if ((statesPast & TOKENIZING_STATES) === 0) return undefined;

    const reading = commentReading.readingPastOverlap(
      sql,
      slash,
      statesPast === readingState.outside
    );

    return commentReading.findPlainMariaDbCommentIn(sql, reading, scanFlags) ===
      -1
      ? undefined
      : reading;
  },

  /**
   * Where the comment at `opener` ends, when every MariaDB skips it, as `serverReading.skipsEveryMariaDb` tells, or `opener` itself. A `/` opens no comment when no `*` follows it, MariaDB 12.3.4 https://github.com/MariaDB/server/blob/mariadb-12.3.4/sql/sql_lex.cc#L2412-L2417. A skipped comment ends at its first `*\/` outside the comments nested one level in it, with no quotes or line comments: consume_comment, 12.3.4 https://github.com/MariaDB/server/blob/mariadb-12.3.4/sql/sql_lex.cc#L1829-L1870. Every server ends an optimizer hint at its first `*\/`, quotes included, and runs no comment inside it: MySQL's hint scanner, MySQL 8.4.13 https://github.com/mysql/mysql-server/blob/mysql-8.4.13/sql/sql_lex_hints.cc#L95-L101, or a plain comment where no hint may stand, 8.4.13 https://github.com/mysql/mysql-server/blob/mysql-8.4.13/sql/sql_lex.cc#L1999-L2011, and MariaDB's consume_comment(0), as a plain comment up to 11.8, 11.8.10 https://github.com/MariaDB/server/blob/mariadb-11.8.10/sql/sql_lex.cc#L2506-L2513, and as HINT_COMMENT from 12.0, 12.3.4 https://github.com/MariaDB/server/blob/mariadb-12.3.4/sql/sql_lex.cc#L2511-L2529. `reading` holds the opener as the scan reads it.
   */
  endSkippedByMariaDb: (
    sql: string,
    reading: string,
    opener: number
  ): number => {
    if (reading.charCodeAt(opener + 1) !== charCode.asterisk) return opener;

    const marker = reading.charCodeAt(opener + 2);

    if (marker === charCode.plus) {
      const end = sql.indexOf('*/', opener + 2);

      return end === -1 ? sql.length : end + 2;
    }
    if (
      marker !== charCode.exclamation ||
      !serverReading.skipsEveryMariaDb(sql, opener)
    )
      return opener;

    const length = sql.length;
    let position = opener + 3;

    while (position < length) {
      const end = sql.indexOf('*/', position);
      const nestedOpener = sql.indexOf('/*', position);

      if (end === -1) return length;
      if (nestedOpener === -1 || end < nestedOpener) return end + 2;

      const nestedEnd = sql.indexOf('*/', nestedOpener + 2);

      if (nestedEnd === -1) return length;

      position = nestedEnd + 2;
    }

    return length;
  },

  rejectPlaceholderInPlainMariaDbComment: (
    sql: string,
    maskedSql: string | undefined,
    scanFlags: number
  ): void => {
    const reading = commentReading.findPlainMariaDbReading(
      sql,
      maskedSql,
      scanFlags
    );

    if (reading === undefined) return;

    const opener = commentReading.findPlainMariaDbCommentIn(
      sql,
      reading,
      scanFlags
    );
    const readingFlags = commentReading.mariaDbReadingFlags(scanFlags);
    const placeholder = commentReading.findPlaceholderInComment(
      reading,
      opener,
      skipSqlContext(reading, opener, readingFlags),
      readingFlags
    );

    throw ambiguousSql(
      new TypeError(
        `argument sql has a placeholder at position ${placeholder} inside the /*M! comment at position ${opener}, which MySQL reads as a plain comment, since it ends right before *, but a current or later MariaDB version runs: move the placeholder out of the comment`
      )
    );
  },

  // Whether a ?, or a : before a name, stands between the first /* and the last */: a server that skips a placeholder inside a comment that never ends rejects the query
  mayHoldCommentPlaceholder: (sql: string): boolean => {
    const start = sql.indexOf('/*');
    const end = sql.lastIndexOf('*/');

    if (start === -1 || end <= start) return false;

    const questionMark = sql.indexOf('?', start + 2);

    if (questionMark !== -1 && questionMark < end) return true;

    for (
      let colon = sql.indexOf(':', start + 2);
      colon !== -1 && colon < end;
      colon = sql.indexOf(':', colon + 1)
    )
      if (startsName(sql.charCodeAt(colon + 1))) return true;

    return false;
  },

  // Whether more ? stand in the query than toPositional converted
  leavesQuestionMark: (sql: string, questionMarks: number): boolean => {
    let count = 0;

    for (
      let position = sql.indexOf('?');
      position !== -1;
      position = sql.indexOf('?', position + 1)
    )
      if (++count > questionMarks) return true;

    return false;
  },

  // The positions of the placeholders toPositional converted, merged in the order of the query from its searches of the query and of the masked query
  convertedPlaceholders: (
    sql: string,
    maskedSql: string,
    modeFlags: number
  ): number[] => {
    const inModeFlags = modeFlags | scanFlag.readAmbiguousQuoteInMode;
    const found: number[] = [];
    let checks: AmbiguousQuoteChecks | undefined;
    let searchStart = 0;
    let position = findNextNamedOrPositional(sql, 0, modeFlags);

    while (position !== -1) {
      if (position < -1) {
        checks ??= commentReading.createQuoteChecks(sql, modeFlags);
        position = findNextConvertiblePastAmbiguousQuotes(
          checks,
          searchStart,
          position
        );

        continue;
      }

      found.push(position);
      searchStart = commentReading.placeholderEnd(sql, position);
      position = findNextNamedOrPositional(sql, searchStart, modeFlags);
    }

    if (maskedSql === sql) return found;

    const merged: number[] = [];
    let index = 0;
    let swallowed = findNextNamedOrPositional(maskedSql, 0, inModeFlags);

    while (index < found.length || swallowed >= 0) {
      if (
        swallowed < 0 ||
        (index < found.length && found[index]! < swallowed)
      ) {
        merged.push(found[index++]!);

        continue;
      }

      if (found[index] === swallowed) index++;

      merged.push(swallowed);
      swallowed = findNextNamedOrPositional(
        maskedSql,
        commentReading.placeholderEnd(maskedSql, swallowed),
        inModeFlags
      );
    }

    return merged;
  },

  /** Throws where a server family may read as many parameters in `converted`, the query toPositional returns for `sql`, as it gives values, in other places: some reading of the family skips a placeholder toPositional converted, and some reading reads a ? it left as written. Under noBackslashEscapes, a server in the default mode reads a quote after an odd number of backslashes otherwise. `maskedSql` is undefined when every server ends each comment where toPositional does, so that only dollar-quoted text, or that quote, may let a server read a ? it left as written. */
  rejectUnmatchedConversion: (
    sql: string,
    maskedSql: string | undefined,
    converted: string,
    modeFlags: number
  ): void => {
    if (
      (maskedSql === undefined &&
        !sql.includes('$') &&
        ((modeFlags & sqlModeFlag.noBackslashEscapes) === 0 ||
          commentReading.indexOfQuoteAfterOddBackslashes(sql) === -1)) ||
      !commentReading.mayHoldCommentPlaceholder(sql)
    )
      return;

    const length = converted.length;
    const marks = new Uint8Array(length);
    const sourceOf = new Int32Array(length);
    let written = 0;
    let chunkStart = 0;

    for (const position of commentReading.convertedPlaceholders(
      sql,
      maskedSql ?? sql,
      modeFlags
    )) {
      const copyEnd =
        position > chunkStart && sql.charCodeAt(position - 1) === charCode.colon
          ? position - 1
          : position;

      for (let index = chunkStart; index < copyEnd; index++)
        sourceOf[written++] = index;

      for (let index = copyEnd; index <= position; index++) {
        marks[written] = 1;
        sourceOf[written++] = position;
      }

      chunkStart = commentReading.placeholderEnd(sql, position);
    }

    for (let index = chunkStart; written < length; index++)
      sourceOf[written++] = index;

    serverReading.mark(converted, modeFlags, marks);

    if (
      (modeFlags & sqlModeFlag.noBackslashEscapes) !== 0 &&
      commentReading.indexOfQuoteAfterOddBackslashes(converted) !== -1
    )
      serverReading.mark(
        converted,
        modeFlags & ~sqlModeFlag.noBackslashEscapes,
        marks
      );

    for (const readMark of [2, 8]) {
      let skippedPlaceholder = -1;
      let leftQuestionMark = -1;

      for (let index = 0; index < length; index++) {
        const mark = marks[index]!;

        if ((mark & 1) === 0) {
          if (leftQuestionMark === -1 && (mark & readMark) !== 0)
            leftQuestionMark = index;
        } else if (
          skippedPlaceholder === -1 &&
          (mark & (readMark | (readMark << 1))) !== readMark
        )
          skippedPlaceholder = index;
      }

      if (skippedPlaceholder !== -1 && leftQuestionMark !== -1)
        throw ambiguousSql(
          new TypeError(
            `argument sql has a placeholder at position ${sourceOf[skippedPlaceholder]} inside an executable comment or optimizer hint that ${readMark === 2 ? 'MySQL' : 'MariaDB'} may skip, and a ? at position ${sourceOf[leftQuestionMark]} that toPositional leaves as written and that server may read as a parameter in its place: move the placeholder out of the comment, or the ? out of the query`
          )
        );
    }
  },
};
