import type {
  CommentReader,
  DollarTagOccurrences,
  ServerReadings,
} from '../types.js';
import { scanFlag, sqlModeFlag } from '../mode-flags.js';
import {
  charCode,
  isAsciiLetter,
  isDigit,
  isWhitespace,
  MAY_OPEN_QUOTE_OR_COMMENT,
  MAY_OPEN_TEXT_OR_COMMENT,
  skipDigits,
  skipNameCharacters,
} from '../scanning/characters.js';
import {
  closesBlockComment,
  formsDashComment,
  isVersion,
  opensBlockComment,
  opensExecutableComment,
  versionEndOf,
  versionStartOf,
} from '../scanning/comment-syntax.js';
import { dollarSign, findOpenedTagEnd } from '../scanning/dollar-tags.js';
import { skipSqlContext } from '../scanning/sql-context.js';
import { NOT_SEARCHED } from '../sentinels.js';
import { createCommentReader } from './reader-state.js';
import {
  endComments,
  NESTING_STATES,
  nestInSkippedComments,
  openComments,
  openingOf,
  openPlainComments,
  readingState,
  SKIPPING_STATES,
  TOKENIZING_STATES,
} from './reading-states.js';

/** How format and each server family read the query past the end of a comment that a string, an identifier, or a line comment hides from format, and how each family reads the query that toPositional returns. One object, since each module-level binding declared before the identifier escaper moves its context slots. */
export const serverReading = {
  // Whether the characters between the $ at `runStart` and the next $ at `runEnd` match the start of the tag that follows `opener`, which no run longer than the tag does, since the tag ends at a $
  holdsTagStart: (
    sql: string,
    opener: number,
    runStart: number,
    runEnd: number
  ): boolean => {
    for (let offset = runEnd - runStart - 2; offset >= 0; offset--)
      if (
        sql.charCodeAt(runStart + 1 + offset) !==
        sql.charCodeAt(opener + 1 + offset)
      )
        return false;

    return true;
  },

  // MySQL looks for the closing tag without backtracking: a $ right after part of the tag ends that partial match as text, so the next $ starts a match again
  isPartOfTag: (
    sql: string,
    opener: number,
    runStart: number,
    runEnd: number
  ): boolean =>
    sql.charCodeAt(opener + runEnd - runStart) !== charCode.dollar &&
    serverReading.holdsTagStart(sql, opener, runStart, runEnd),

  isTag: (
    sql: string,
    opener: number,
    runStart: number,
    runEnd: number
  ): boolean =>
    sql.charCodeAt(opener + runEnd - runStart) === charCode.dollar &&
    serverReading.holdsTagStart(sql, opener, runStart, runEnd),

  indexDollarTags: (
    sql: string,
    start: number
  ): Map<string, DollarTagOccurrences> => {
    const occurrencesByTag = new Map<string, DollarTagOccurrences>();

    for (
      let dollar = sql.indexOf('$', start);
      dollar !== -1;
      dollar = sql.indexOf('$', dollar + 1)
    ) {
      const tagEnd = skipNameCharacters(sql, dollar + 1);

      if (sql.charCodeAt(tagEnd) !== charCode.dollar) continue;

      const tag = sql.slice(dollar + 1, tagEnd);
      const occurrences = occurrencesByTag.get(tag);

      if (occurrences === undefined)
        occurrencesByTag.set(tag, { positions: [dollar], next: 0 });
      else occurrences.positions.push(dollar);
    }

    return occurrencesByTag;
  },

  // Whether MySQL starts a match at an occurrence of the tag past the first $ its search meets, whatever $ that search started at
  startsMatch: (sql: string, opener: number, occurrence: number): boolean => {
    let runEnd = occurrence;
    let runStart = sql.lastIndexOf('$', runEnd - 1);
    let parts = 0;

    while (serverReading.isPartOfTag(sql, opener, runStart, runEnd)) {
      runEnd = runStart;
      runStart = sql.lastIndexOf('$', runEnd - 1);
      parts++;
    }

    return (parts & 1) === 0;
  },

  /** Where the dollar-quoted text that starts at `opener` ends, as `findTextEnd` finds it, for openers taken in the order of the query: each occurrence of a tag is read once, instead of the text after each opener. */
  findTextEnd: (
    sql: string,
    occurrencesByTag: Map<string, DollarTagOccurrences>,
    opener: number,
    tagEnd: number
  ): number => {
    let runStart = tagEnd;
    let runEnd = sql.indexOf('$', tagEnd + 1);
    let parts = 0;

    while (
      runEnd !== -1 &&
      serverReading.isPartOfTag(sql, opener, runStart, runEnd)
    ) {
      runStart = runEnd;
      runEnd = sql.indexOf('$', runEnd + 1);
      parts++;
    }

    if (runEnd === -1) return -1;
    if ((parts & 1) === 1 && serverReading.isTag(sql, opener, runStart, runEnd))
      return runEnd + 1;

    const occurrences = occurrencesByTag.get(sql.slice(opener + 1, tagEnd))!;
    const positions = occurrences.positions;
    const count = positions.length;
    let index = occurrences.next;

    while (
      index < count &&
      (positions[index]! < runEnd ||
        !serverReading.startsMatch(sql, opener, positions[index]!))
    )
      index++;

    occurrences.next = index;

    return index === count ? -1 : positions[index]! + tagEnd - opener + 1;
  },

  // The comment reader that the searches read for, one at a time since each reader is read to its end before the next, and what they found and read for it: a WeakMap of every reader's, or a field of every reader, cost format more CPU instructions on Node
  reader: undefined as CommentReader | undefined,
  readings: undefined as ServerReadings | undefined,

  /** The first placeholder that a server reads past a hidden end of `reader`, as `search` found it, or -1. */
  placeholderOf: (reader: CommentReader): number =>
    serverReading.reader === reader ? serverReading.readings!.placeholder : -1,

  /** Drops what the searches of `reader` found and read. */
  forget: (reader: CommentReader): void => {
    if (serverReading.reader !== reader) return;

    serverReading.reader = undefined;
    serverReading.readings = undefined;
  },

  /** What the searches past the hidden ends of `reader` found and read, made at its first end. */
  readingsOf: (reader: CommentReader): ServerReadings => {
    if (serverReading.reader === reader) return serverReading.readings!;

    const length = reader.sql.length;
    const readings: ServerReadings = {
      placeholder: -1,
      readingsAt: new Uint32Array(6 * length + 4),
      occurrencesByTag: undefined,
      tagsReadFrom: 0,
      plainMariaDbReading: undefined,
      formatFound: [],
      marks: undefined,
    };

    serverReading.reader = reader;
    serverReading.readings = readings;

    return readings;
  },

  /** The first placeholder at or after `start`, past a hidden end of `reader`, that format reads in `modeFlags` as `findSwallowedPlaceholder` finds it, or -1, with each `/*M!` read as the plain comment that MySQL reads unless `readsMariaDbMarker`. A search that reaches a position that an earlier search of the same reading read finds what that one found: searching again from each end cost a query of 2,000 versioned comments whose optimizer hint a string ends 1.3 seconds through `format` on Node. */
  findFormatPlaceholder: (
    reader: CommentReader,
    start: number,
    modeFlags: number,
    readsMariaDbMarker: boolean
  ): number => {
    const readings = serverReading.readingsOf(reader);
    const sql = reader.sql;
    const length = sql.length;

    if (!readsMariaDbMarker)
      readings.plainMariaDbReading ??= sql.split('/*M!').join('/*  ');

    const text = readsMariaDbMarker ? sql : readings.plainMariaDbReading!;
    const readingsAt = readings.readingsAt;
    const found = readings.formatFound;
    const offset =
      2 * (length + 2) +
      (readsMariaDbMarker ? 0 : length) +
      ((modeFlags & sqlModeFlag.noBackslashEscapes) === 0 ? 2 * length : 0);
    const readsNames = (modeFlags & scanFlag.positionalReading) !== 0;
    const contextFlags = modeFlags | scanFlag.reportAmbiguousQuote;
    let placeholder = -1;

    for (let position = start; position < length; position++) {
      const readBy = readingsAt[offset + position]!;

      if (readBy !== 0) {
        placeholder = found[readBy - 1]!;
        break;
      }

      readingsAt[offset + position] = found.length + 1;

      const code = text.charCodeAt(position);

      if (code === charCode.questionMark) {
        let runEnd = position + 1;

        while (text.charCodeAt(runEnd) === charCode.questionMark) runEnd++;

        if (readsNames || runEnd - position <= 2) {
          placeholder = position;
          break;
        }

        position = runEnd - 1;
      } else if (code === charCode.colon) {
        const nextCode = text.charCodeAt(position + 1);

        if (readsNames && (isDigit(nextCode) || isAsciiLetter(nextCode))) {
          placeholder = position;
          break;
        }
      } else if (code < 128 && MAY_OPEN_TEXT_OR_COMMENT[code] === 1) {
        const contextEnd = skipSqlContext(text, position, contextFlags);

        if (contextEnd < -1) break;
        if (contextEnd !== -1) position = contextEnd - 1;
      }
    }

    found.push(placeholder);

    return placeholder;
  },

  /**
   * Looks for the first placeholder at or after `start` that MySQL, or MariaDB when `readsMariaDbMarker`, reads as SQL in any reading its versions may make, once the comment it reads as `skippingState` ended right before `start`, unless one was found for `reader` already. Each position holds the set of readings that reach it, and a family follows only the readings that it did not reach from an earlier end: none of those reached a placeholder. With `marks` in the readings of `reader`, it reads on to the end of the query instead, keeps only the readings that `versionReadings` keeps, and marks in them each position marked 1 that a reading reaches (2, or 8 for MariaDB) and that a reading skips in a comment (4, or 16), and each other `?` that a reading reads as a parameter (2, or 8).
   *
   * A comment that does not run is read byte by byte up to its first `*\/`, with no quotes or line comments, and one that may nest holds one level of comments: consume_comment, MySQL 8.4.13 https://github.com/mysql/mysql-server/blob/mysql-8.4.13/sql/sql_lex.cc#L1315-L1351 and 9.7.4 https://github.com/mysql/mysql-server/blob/mysql-9.7.4/sql/sql_lex.cc#L1333-L1369, MariaDB 12.3.4 https://github.com/MariaDB/server/blob/mariadb-12.3.4/sql/sql_lex.cc#L1829-L1870 and 13.0.2 https://github.com/MariaDB/server/blob/mariadb-13.0.2/sql/sql_lex.cc#L1824-L1865. A hint is one of them: Hint_scanner::scan ends it at its first `*\/`, MySQL 8.4.13 https://github.com/mysql/mysql-server/blob/mysql-8.4.13/sql/sql_lex_hints.cc#L95-L101, and MariaDB ends it with consume_comment(0), 12.3.4 https://github.com/MariaDB/server/blob/mariadb-12.3.4/sql/sql_lex.cc#L2511-L2529.
   *
   * Which comments run, are skipped, or are plain, `/*M!` on MySQL and the reversed `/*!!` of MariaDB 13.0 included, is `openingOf`'s: MY_LEX_LONG_COMMENT, MySQL 8.4.13 https://github.com/mysql/mysql-server/blob/mysql-8.4.13/sql/sql_lex.cc#L1921-L2032, MariaDB 12.3.4 https://github.com/MariaDB/server/blob/mariadb-12.3.4/sql/sql_lex.cc#L2412-L2551 and 13.0.2 https://github.com/MariaDB/server/blob/mariadb-13.0.2/sql/sql_lex.cc#L2407-L2592. A comment that runs is read as SQL up to the first `*\/` read as a token: MY_LEX_END_LONG_COMMENT, MySQL 8.4.13 https://github.com/mysql/mysql-server/blob/mysql-8.4.13/sql/sql_lex.cc#L2033-L2061, MariaDB 12.3.4 https://github.com/MariaDB/server/blob/mariadb-12.3.4/sql/sql_lex.cc#L2552-L2567.
   *
   * Where it reads SQL, a `?` is a parameter unless a letter, a digit, `_`, `$`, or a character outside ASCII follows it: MY_LEX_CHAR, MySQL 8.4.13 https://github.com/mysql/mysql-server/blob/mysql-8.4.13/sql/sql_lex.cc#L1502-L1532, and MY_LEX_PLACEHOLDER, MariaDB 12.3.4 https://github.com/MariaDB/server/blob/mariadb-12.3.4/sql/sql_lex.cc#L2109-L2119, with ident_map, MySQL 8.4.13 https://github.com/mysql/mysql-server/blob/mysql-8.4.13/strings/sql_chars.cc#L100-L122 and MariaDB 12.3.4 https://github.com/MariaDB/server/blob/mariadb-12.3.4/mysys/charset.c#L85-L112. Strings, quoted names, and line comments are read in the declared mode, as `skipSqlContext` reads them, and MySQL 8.1 and later also read dollar-quoted text: MY_LEX_IDENT_OR_DOLLAR_QUOTED_TEXT, 8.4.13 https://github.com/mysql/mysql-server/blob/mysql-8.4.13/sql/sql_lex.cc#L2160-L2191.
   *
   * Each search for the end of a comment, a nested comment, or a line comment is kept and advanced: searching again from each position that a reading reaches cost a query of 20,000 versioned comments without an end over 3.7 seconds on Node.
   */
  search: (
    reader: CommentReader,
    start: number,
    skippingState: number,
    readsMariaDbMarker: boolean
  ): void => {
    const readings = serverReading.readingsOf(reader);

    if (readings.placeholder !== -1) return;

    const sql = reader.sql;
    const length = sql.length;
    const modeFlags = reader.modeFlags;
    const readingsAt = readings.readingsAt;
    const marks = readings.marks;
    const offset = readsMariaDbMarker ? length + 2 : 0;
    const readMark = readsMariaDbMarker ? 8 : 2;
    const readsNames = (modeFlags & scanFlag.positionalReading) !== 0;
    const contextFlags =
      (modeFlags & ~scanFlag.skipDollarQuotedText) |
      scanFlag.readAmbiguousQuoteInMode;
    let lastReached = start;
    let commentEnd = NOT_SEARCHED;
    let nestedOpener = NOT_SEARCHED;
    let lineEnd = NOT_SEARCHED;
    let skippedTo = 0;
    let resumed = skippingState;
    const reach = (position: number, reached: number): void => {
      const current = readingsAt[offset + position]!;
      const added = reached & ~current;

      if (added === 0) return;

      readingsAt[offset + position] = current | added | (added << 16);

      if (position > lastReached) lastReached = position;
    };

    while ((resumed & TOKENIZING_STATES) === 0) resumed = endComments(resumed);

    // The index of the tags serves dollar-quoted text taken in the order of the query
    if (start < readings.tagsReadFrom) readings.occurrencesByTag = undefined;

    reach(start, resumed);

    for (
      let position = start;
      position <= lastReached && position < length;
      position++
    ) {
      const pending = readingsAt[offset + position]! >>> 16;

      if (pending === 0) continue;

      readingsAt[offset + position] = readingsAt[offset + position]! & 0xffff;

      const skipping = pending & SKIPPING_STATES;

      if (skipping !== 0) {
        if (commentEnd !== -1 && commentEnd < position)
          commentEnd = sql.indexOf('*/', position);

        if (commentEnd !== -1) {
          const nesting = skipping & NESTING_STATES;

          if (nesting !== 0 && nestedOpener !== -1 && nestedOpener < position)
            nestedOpener = sql.indexOf('/*', position);

          reach(commentEnd + 2, endComments(skipping & ~NESTING_STATES));

          if (nesting !== 0 && nestedOpener !== -1 && nestedOpener < commentEnd)
            reach(nestedOpener + 2, nestInSkippedComments(nesting));
          else reach(commentEnd + 2, endComments(nesting));
        }

        const skippedEnd = commentEnd === -1 ? length : commentEnd + 2;

        if (marks !== undefined)
          for (
            let index = Math.max(position, skippedTo);
            index < skippedEnd;
            index++
          )
            if ((marks[index]! & 1) === 1)
              marks[index] = marks[index]! | (readMark << 1);

        skippedTo = skippedEnd;
      }

      if (marks !== undefined && (marks[position]! & 1) === 1)
        marks[position] = marks[position]! | readMark;

      const tokenizing = pending & TOKENIZING_STATES;

      if (tokenizing === 0) continue;

      const code = sql.charCodeAt(position);
      const nextCode = sql.charCodeAt(position + 1);

      if (code === charCode.questionMark) {
        let runEnd = position + 1;

        if (marks === undefined)
          while (sql.charCodeAt(runEnd) === charCode.questionMark) runEnd++;

        const runLength = runEnd - position;

        // As findSwallowedPlaceholder, a run of three or more is none of format's placeholders, and a lone ? that a name character follows is no parameter
        if (
          runLength === 2 ||
          (runLength > 2
            ? readsNames
            : nextCode !== charCode.dollar &&
              skipNameCharacters(sql, runEnd) === runEnd)
        ) {
          if (marks === undefined) {
            readings.placeholder = position;

            return;
          }

          marks[position] = marks[position]! | readMark;
        }

        reach(runEnd, tokenizing);

        continue;
      }

      if (
        readsNames &&
        code === charCode.colon &&
        (isDigit(nextCode) || isAsciiLetter(nextCode))
      ) {
        readings.placeholder = position;

        return;
      }

      if (opensBlockComment(code, nextCode)) {
        if (opensExecutableComment(sql, position)) {
          const versionStart = versionStartOf(sql, position);
          const isVersioned = isVersion(
            versionStart,
            versionEndOf(sql, position, versionStart)
          );
          const opened = openComments(
            tokenizing,
            openingOf(sql, position, isVersioned, readsMariaDbMarker)
          );

          reach(
            position + 2,
            marks === undefined
              ? opened
              : opened &
                  serverReading.versionReadings(
                    sql,
                    position,
                    modeFlags,
                    readsMariaDbMarker
                  )
          );
        } else {
          // A plain comment outside the others ends at its first */, as a stray comment does
          reach(
            position + 2,
            openPlainComments(tokenizing & ~readingState.outside) |
              ((tokenizing & readingState.outside) === 0
                ? 0
                : readingState.strayComment)
          );
        }

        continue;
      }

      if (closesBlockComment(code, nextCode)) {
        reach(position + 2, endComments(tokenizing & ~readingState.outside));
        reach(position + 1, tokenizing & readingState.outside);

        continue;
      }

      if (code === charCode.dollar) {
        const tagEnd =
          readsMariaDbMarker ||
          (marks !== undefined &&
            (modeFlags & scanFlag.skipDollarQuotedText) === 0)
            ? dollarSign.inName
            : findOpenedTagEnd(sql, position, false);

        if (tagEnd !== dollarSign.inName) {
          readings.occurrencesByTag ??= serverReading.indexDollarTags(
            sql,
            start
          );
          readings.tagsReadFrom = position;

          const textEnd = serverReading.findTextEnd(
            sql,
            readings.occurrencesByTag,
            position,
            tagEnd === dollarSign.divergent
              ? skipNameCharacters(sql, position + 1)
              : tagEnd
          );

          if (textEnd !== -1) reach(textEnd, tokenizing);
        }

        // MySQL 8.1 and later reject the query when the text never closes: ABORT_SYM, 8.4.13 https://github.com/mysql/mysql-server/blob/mysql-8.4.13/sql/sql_lex.cc#L2180-L2182
        if (marks === undefined || tagEnd < 0) reach(position + 1, tokenizing);

        continue;
      }

      if (
        code === charCode.hash ||
        formsDashComment(code, nextCode, sql.charCodeAt(position + 2))
      ) {
        if (lineEnd !== -1 && lineEnd < position)
          lineEnd = sql.indexOf('\n', position);

        reach(lineEnd === -1 ? length : lineEnd + 1, tokenizing);

        continue;
      }

      const contextEnd =
        code < 128 && MAY_OPEN_QUOTE_OR_COMMENT[code] === 1
          ? skipSqlContext(sql, position, contextFlags)
          : -1;

      reach(contextEnd === -1 ? position + 1 : contextEnd, tokenizing);
    }
  },

  /** Whether every MariaDB skips the `/*!` comment at `opener`. MariaDB 10.0.7 and later skip a `/*!` comment whose version, the five digits after `!` or six when a sixth digit follows them, runs from 50700 to 99999: MY_LEX_LONG_COMMENT, MariaDB 12.3.4 https://github.com/MariaDB/server/blob/mariadb-12.3.4/sql/sql_lex.cc#L2461-L2468, since MDEV-5009, https://github.com/MariaDB/server/commit/fa7faa2955cf6d6c0af294c3ad6714e206ee2889 and https://github.com/MariaDB/server/commit/e1b2de5f0b55badf3fe6d45db1d9306a4a33cf18. A build with Galera runs `/*!99997` as a consistency check, 12.3.4 https://github.com/MariaDB/server/blob/mariadb-12.3.4/sql/sql_lex.cc#L2479-L2489. */
  skipsEveryMariaDb: (sql: string, opener: number): boolean => {
    const version = serverReading.versionOf(sql, opener + 3, 6);

    return version >= 50700 && version <= 99999 && version !== 99997;
  },

  // The version at `versionStart` as a server that reads at most `digits` of its digits reads it, or -1 when it holds fewer than five
  versionOf: (sql: string, versionStart: number, digits: number): number => {
    const versionEnd = Math.min(
      skipDigits(sql, versionStart),
      versionStart + digits
    );
    let version = 0;

    if (!isVersion(versionStart, versionEnd)) return -1;

    for (let position = versionStart; position < versionEnd; position++)
      version = version * 10 + sql.charCodeAt(position) - charCode.zero;

    return version;
  },

  /** The readings of the comment at `opener` that the versions of the family that count make, as a mask of reading states. The oldest current series, MySQL 5.7 and MariaDB 10.6, and every later version count. MariaDB 10.6 and later run a `/*!` comment versioned below 50700 or from 100000 to 100600, and a `/*M!` comment versioned up to 100600, and none runs a `/*!` comment that every MariaDB skips: MY_LEX_LONG_COMMENT, MariaDB 12.3.4 https://github.com/MariaDB/server/blob/mariadb-12.3.4/sql/sql_lex.cc#L2453-L2468. Every MySQL runs a comment versioned 50701 or lower, since the first MySQL 5.7 is 5.7.1, https://github.com/mysql/mysql-server/blob/mysql-5.7.1/VERSION#L1-L3, and MySQL 8.1.0 and later one versioned 80100 or lower. MySQL 8.1.0 and later read a sixth digit followed by whitespace in the character set of the connection, 8.1.0 https://github.com/mysql/mysql-server/blob/mysql-8.1.0/sql/sql_lex.cc#L1431 and https://github.com/mysql/mysql-server/blob/mysql-8.1.0/sql/sql_lex.cc#L1917-L1919, which a character outside ASCII may be, so such a character counts as whitespace: the higher version that the six digits give makes every reading that the first five make. They also read dollar-quoted text, 8.1.0 https://github.com/mysql/mysql-server/blob/mysql-8.1.0/sql/sql_lex.cc#L2111, while older versions read five digits and no such text, 8.0.45 https://github.com/mysql/mysql-server/blob/mysql-8.0.45/sql/sql_lex.cc#L1865, and skip a comment versioned 80100 or later. A `search` of marks reads MySQL 8.1 and later under `skipDollarQuotedText`, and older versions without it. */
  versionReadings: (
    sql: string,
    opener: number,
    modeFlags: number,
    readsMariaDbMarker: boolean
  ): number => {
    const marker = sql.charCodeAt(opener + 2);

    if (readsMariaDbMarker) {
      const version =
        marker === charCode.plus
          ? -1
          : serverReading.versionOf(
              sql,
              marker === charCode.uppercaseM ? opener + 4 : opener + 3,
              6
            );

      if (version === -1 || version > 100600) return -1;
      if (marker === charCode.uppercaseM || version < 50700 || version > 99999)
        return TOKENIZING_STATES;

      return version === 99997 ? -1 : ~TOKENIZING_STATES;
    }
    if (marker !== charCode.exclamation) return -1;

    const readsDollarText = (modeFlags & scanFlag.skipDollarQuotedText) !== 0;
    const afterSixthDigit = sql.charCodeAt(opener + 9);
    const version = serverReading.versionOf(
      sql,
      opener + 3,
      readsDollarText &&
        (isWhitespace(afterSixthDigit) || afterSixthDigit >= 128)
        ? 6
        : 5
    );

    if (version === -1) return -1;
    if (version <= (readsDollarText ? 80100 : 50701)) return TOKENIZING_STATES;

    return readsDollarText || version < 80100 ? -1 : ~TOKENIZING_STATES;
  },

  // Whether a /*! comment holds five version digits from 50702 to 80100, which MySQL 8.1 and later run and older versions may skip
  mayBeSkippedOnlyBeforeMySql81: (sql: string): boolean => {
    for (
      let opener = sql.indexOf('/*!');
      opener !== -1;
      opener = sql.indexOf('/*!', opener + 3)
    ) {
      const version = serverReading.versionOf(sql, opener + 3, 5);

      if (version > 50701 && version <= 80100) return true;
    }

    return false;
  },

  /** Reads `sql` from its start as `search` does for each family, with `marks` in place of the first placeholder they read: MySQL before 8.1, only when `sql` holds a `$` or a comment that it may skip where 8.1 and later run it, since otherwise 8.1 and later make each of its readings, then MySQL 8.1 and later, and MariaDB. */
  mark: (sql: string, modeFlags: number, marks: Uint8Array): void => {
    if (sql.includes('$') || serverReading.mayBeSkippedOnlyBeforeMySql81(sql)) {
      const olderReader = createCommentReader(
        sql,
        modeFlags & ~scanFlag.skipDollarQuotedText,
        -1
      );

      serverReading.readingsOf(olderReader).marks = marks;
      serverReading.search(olderReader, 0, readingState.outside, false);
      serverReading.forget(olderReader);
    }

    const reader = createCommentReader(
      sql,
      modeFlags | scanFlag.skipDollarQuotedText,
      -1
    );

    serverReading.readingsOf(reader).marks = marks;
    serverReading.search(reader, 0, readingState.outside, false);
    serverReading.search(reader, 0, readingState.outside, true);
    serverReading.forget(reader);
  },
};
