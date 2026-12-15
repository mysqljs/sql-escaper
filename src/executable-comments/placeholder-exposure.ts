import type { AmbiguousQuoteChecks, CommentReader } from '../types.js';
import { scanFlag, sqlModeFlag } from '../mode-flags.js';
import {
  createAmbiguousQuoteChecks,
  findNextNamedOrPositional,
  readNameEnd,
} from '../placeholders/named.js';
import {
  findNextSwallowed,
  findSwallowedPlaceholder,
} from '../placeholders/swallowed.js';
import { charCode } from '../scanning/characters.js';
import {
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
  rejectAmbiguousQuote,
  skipSqlContext,
} from '../scanning/sql-context.js';
import { commentConflict, rejectCommentConflict } from './conflicts.js';
import { createCommentReader, recordConflict } from './reader-state.js';
import {
  advanceReader,
  isOutsideEveryComment,
  locateInComments,
  nextOpenerFrom,
  readAt,
} from './reader.js';
import { NESTING_STATES, SKIPPING_STATES } from './reading-states.js';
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

  advanceReader(reader, sql.length, false);

  return blanksAsterisks
    ? commentReading.blankSlashStar(
        reader,
        commentReading.findSlashStar(reader)
      )
    : commentReading.blankOverlappingSlashes(reader);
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

// Rejects a placeholder that format reads in a string, identifier, or line comment, or under positionalReading in dollar-quoted text, but that a server reads as SQL after it skipped a comment up to a */ hidden there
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

  if ((modeFlags & scanFlag.positionalReading) === 0)
    advanceReader(reader, sql.length, false);
  else commentReading.readToEnd(reader);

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
  const maskedSql = maskOverlappingSlashes(sql, scanFlags, firstOpener, false);

  if (maskedSql !== sql)
    rejectSwallowedPlaceholder(maskedSql, start, scanFlags, commentReader);

  rejectExposedPlaceholder(sql, scanFlags, firstOpener, start);
};

/** What toPositional reads of the executable comments and optimizer hints beyond format's reading, the blanking of overlapping slashes that both use, and the check under `noBackslashEscapes` for a quote after an odd number of backslashes past those slashes, which format, a plan, and toPositional run last. One object, since each module-level binding declared before the identifier escaper moves its context slots. */
export const commentReading = {
  // What may open a string, an identifier, dollar-quoted text, or a comment, or end a comment: walking the characters by hand instead cost toPositional 5.5% more CPU instructions on Node for a query with an optimizer hint and an executable comment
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

  holdsQuoteAfterOddBackslashes: (sql: string): boolean => {
    let runStart = sql.indexOf('\\');

    while (runStart !== -1) {
      let runEnd = runStart + 1;

      while (sql.charCodeAt(runEnd) === charCode.backslash) runEnd++;

      const code = sql.charCodeAt(runEnd);

      if (
        ((runEnd - runStart) & 1) === 1 &&
        (code === charCode.singleQuote || code === charCode.doubleQuote)
      )
        return true;

      runStart = sql.indexOf('\\', runEnd + 1);
    }

    return false;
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
    if (findSwallowedPlaceholder(maskedInMode, searchStart, inModeFlags) !== -1)
      return ~stop;

    const withBackslashEscapes = readingFlags & ~sqlModeFlag.noBackslashEscapes;
    const maskedWithBackslashEscapes = maskOverlappingSlashes(
      sql,
      withBackslashEscapes,
      firstOpener,
      blanksAsterisks
    );
    const placeholderWithBackslashEscapes = findSwallowedPlaceholder(
      maskedWithBackslashEscapes,
      searchStart,
      withBackslashEscapes
    );

    return placeholderWithBackslashEscapes === -1 ? -1 : ~stop;
  },

  rejectAmbiguousQuotePastOverlaps: (sql: string, modeFlags: number): void => {
    if (!commentReading.holdsQuoteAfterOddBackslashes(sql)) return;

    const quote = commentReading.findAmbiguousQuotePastOverlaps(sql, modeFlags);

    if (quote !== -1) rejectAmbiguousQuote(quote);
  },

  // The * right after the first overlapping slash when that slash opens a /*/, which a server that ends the comment there reads as SQL, or -1. The / of a */* follows a *
  findSlashStar: (reader: CommentReader): number => {
    const sql = reader.sql;
    const slash = reader.overlappingSlashes[0];

    return slash !== undefined &&
      sql.charCodeAt(slash - 1) !== charCode.asterisk &&
      sql.charCodeAt(slash + 2) === charCode.slash &&
      sql.charCodeAt(slash + 3) === charCode.asterisk
      ? slash + 3
      : -1;
  },

  // Blanks the overlapping slashes and that *, which would otherwise leave a */* whose / a search reads as the start of another comment
  blankSlashStar: (reader: CommentReader, slashStar: number): string => {
    const masked = commentReading.blankOverlappingSlashes(reader);

    return slashStar === -1
      ? masked
      : masked.slice(0, slashStar) + ' ' + masked.slice(slashStar + 1);
  },

  // Throws, after every other check of format or a plan with values left over, for a placeholder that format leaves without a value but that a server reads as SQL past a /*/ right before *, where it ends the comment and reads the * as SQL
  rejectPlaceholderPastSlashStar: (
    sql: string,
    modeFlags: number,
    start: number
  ): void => {
    const firstOpener = indexOfExecutableCommentOpener(sql, 0);
    const reader = createCommentReader(
      sql,
      modeFlags | scanFlag.reportAmbiguousQuote,
      firstOpener
    );

    advanceReader(reader, sql.length, false);

    const slashStar = commentReading.findSlashStar(reader);

    if (slashStar === -1) return;

    let placeholder = findSwallowedPlaceholder(
      commentReading.blankSlashStar(reader, slashStar),
      start,
      modeFlags
    );

    if (
      placeholder === -1 &&
      (modeFlags & sqlModeFlag.noBackslashEscapes) !== 0
    ) {
      const inModeFlags = modeFlags | scanFlag.readAmbiguousQuoteInMode;
      const inModeReader = createCommentReader(
        sql,
        inModeFlags | scanFlag.reportAmbiguousQuote,
        firstOpener
      );

      advanceReader(inModeReader, sql.length, false);
      placeholder = findSwallowedPlaceholder(
        commentReading.blankSlashStar(
          inModeReader,
          commentReading.findSlashStar(inModeReader)
        ),
        start,
        inModeFlags
      );
    }

    if (placeholder !== -1)
      rejectCommentConflict(sql, reader.conflict, reader.conflictPosition);
  },

  // Throws, once toPositional has read the masked query, where it reads the placeholders past a /*/ right before * otherwise than a server that ends the comment at that /*/ and reads the * as SQL
  rejectReadPastSlashStar: (reader: CommentReader, modeFlags: number): void => {
    const sql = reader.sql;
    const slashStar = commentReading.findSlashStar(reader);

    if (slashStar === -1) return;

    const slash = slashStar - 3;
    const maskedSql = commentReading.blankOverlappingSlashes(reader);
    const readMasked = commentReading.blankSlashStar(reader, slashStar);
    let read = commentReading.findSwallowedAfter(maskedSql, slash, modeFlags);
    let readByServer = commentReading.findSwallowedAfter(
      readMasked,
      slash,
      modeFlags
    );

    while (read === readByServer && read !== -1) {
      const end = commentReading.placeholderEnd(sql, read);

      read = findNextSwallowed(maskedSql, end, modeFlags);
      readByServer = findNextSwallowed(readMasked, end, modeFlags);
    }

    if (read !== readByServer)
      rejectCommentConflict(sql, commentConflict.overlappingStart, slash);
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
    let position = findNextSwallowed(maskedSql, 0, modeFlags);

    while (position !== -1 && position <= after)
      position = findNextSwallowed(
        maskedSql,
        commentReading.placeholderEnd(maskedSql, position),
        modeFlags
      );

    return position;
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
      passSkippingReadings(reader, dollar, bodyEnd, false);
      passSkippingReadings(reader, dollar, bodyEnd, true);

      const exposed = reader.exposedPlaceholder;
      let placeholder =
        exposed === -1
          ? -1
          : findNextNamedOrPositional(sql, dollar, reader.modeFlags);

      while (placeholder >= 0 && placeholder < exposed)
        placeholder = findNextNamedOrPositional(
          sql,
          placeholder + 1,
          reader.modeFlags
        );

      // format refuses only a placeholder it reads, and so fills, in the text
      if (placeholder !== exposed) reader.exposedPlaceholder = -1;
    }

    return textEnd;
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
};
