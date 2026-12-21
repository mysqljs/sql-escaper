import {
  blankCharactersAt,
  commentEndAt,
  endsInLineComment,
  firstQuoteAfterOddBackslashes,
  isInside,
  isParameterAt,
  overlapLimit,
  readAcrossOverlaps,
  readAsPackage,
  readAsPackageFrom,
  readAsServer,
  readAsToPositional,
  readPastOverlap,
  serverReading,
} from './readings.js';

/** The kinds of difference between the parameters the package and a server read that a rule of the README explains, each with the section and the rule, from the most specific to the least: a difference that needs several rules counts under the first. */
export const explanations = [
  {
    kind: 'past a second overlap or a hidden end',
    rule: 'Where a comment ends: past a second `*/*` or `/*/`, or past a `*/` that a string, identifier, line comment, or dollar-quoted text hides after the first, both may read the placeholders otherwise than the servers',
  },
  {
    kind: 'past a quote the SQL modes read differently',
    rule: 'SQL mode: a string written in the query itself reads differently in each mode when it holds a backslash',
  },
  {
    kind: 'past a delimiter in dollar-quoted text',
    rule: 'Dollar-quoted text: inside an optimizer hint, or an executable comment that a server may skip, a `*/` in such text ends the comment for a server that does not read the text, and a `/*` nests one in a versioned comment that it skips, so toPositional throws for a placeholder past it that format reads when it reads on from there as SQL, as that server does',
  },
  {
    kind: 'in dollar-quoted text',
    rule: 'Dollar-quoted text: toPositional leaves the placeholders inside dollar-quoted text as written, and text that never closes runs to the end of the query',
  },
  {
    kind: 'in skipped comments',
    rule: 'Executable comments: the placeholders of executable comments and optimizer hints are replaced, and a server may still skip an executable comment as a plain comment',
  },
];

// Not servers: the package's own reader of executable comments, which the README's toPositional follows past an overlap as any server that ends a comment there does, and which runs or skips each versioned comment by its version alone, the range that every MariaDB skips included, so each family reads here every versioned comment, and none
const everyVersion = [
  serverReading('MySQL', 0),
  serverReading('MySQL', 999_999),
  serverReading('MariaDB', 0),
  serverReading('MariaDB', 999_999, { skipsMySqlOnlyVersions: false }),
];

// README, Executable comments: the versions that count where toPositional refuses a placeholder that a server skips are MySQL 5.7, MariaDB 10.6, and every later version, and since MySQL 8.1 and later read a sixth version digit only before whitespace, which a character outside ASCII may be in the character set of the connection, such a character counts both ways. Besides the servers of the batch, the judge reads as the first 5.7, 5.7.1, https://github.com/mysql/mysql-server/blob/mysql-5.7.1/VERSION#L1-L3, as 8.1.0, the first that reads a sixth version digit and dollar-quoted text, cited on serverReading, as 10.6.0, as 13.0.0, the first that reads reversed comments, and as the latest of each family, MariaDB also with Galera, and MySQL from 8.1.0 also with a character outside ASCII read as whitespace
const countedVersions = [
  serverReading('MySQL', 50_701),
  serverReading('MySQL', 80_100),
  serverReading('MySQL', 80_100, { readsNonAsciiAsSpace: true }),
  serverReading('MySQL', 999_999),
  serverReading('MySQL', 999_999, { readsNonAsciiAsSpace: true }),
  serverReading('MariaDB', 100_600),
  serverReading('MariaDB', 100_600, { runsGaleraCheck: true }),
  serverReading('MariaDB', 130_000),
  serverReading('MariaDB', 999_999),
  serverReading('MariaDB', 999_999, { runsGaleraCheck: true }),
];
const families = ['MySQL', 'MariaDB'];

// Every quote that an odd number of backslashes precedes comes right after a backslash
const backslashQuote = /\\['"]/;

const sameList = (left, right) =>
  left.length === right.length &&
  left.every((value, index) => value === right[index]);

/** The first `?` of a plain `/*M!` comment of the package's reading, other than inside a hint or a comment that no MariaDB runs, or inside a span of `leftAsWritten`, or Infinity. */
const firstPlaceholderOf = (
  { plainMariaDbComments, skippedByEveryMariaDb },
  leftAsWritten
) => {
  for (const { start, placeholders } of plainMariaDbComments) {
    if (skippedByEveryMariaDb.some((span) => isInside(start, span))) continue;

    const placeholder = placeholders.find(
      (position) => !leftAsWritten.some((span) => isInside(position, span))
    );

    if (placeholder !== undefined) return placeholder;
  }

  return Number.POSITIVE_INFINITY;
};

/**
 * The first `?` for which the README says the reader refuses the template, or Infinity. README, Executable comments: toPositional throws for a placeholder inside a `/*M! *\/` that every server ends right before `*`, and format does when a value is left over, as it always is here, since a current or later MariaDB may run that comment, unless it sits inside an optimizer hint, or inside a `/*!NNNNN *\/` from 50700 to 99999, other than 99997, that every MariaDB skips. Where a comment ends: past a `*\/*` or `/*\/` at which a server ends a comment, the package reads as a server that reads SQL there does, so past the first, up to a second, such a comment counts where a MariaDB ends a comment at that first one and reads SQL after it. Dollar-quoted text: toPositional leaves the placeholders inside such text as written, in either reading.
 */
const refusalOf = (
  template,
  sqlMode,
  { format, toPositional, overlappingSlashes, mariaDbReads, exemptsAt },
  reader
) => {
  const readsDollarQuotedText = reader === 'toPositional';
  const leftAsWritten = readsDollarQuotedText
    ? toPositional.dollarQuotedTexts
    : [];
  const inFormatReading = firstPlaceholderOf(format, leftAsWritten);

  if (
    inFormatReading !== Number.POSITIVE_INFINITY ||
    overlappingSlashes.length === 0
  )
    return inFormatReading;

  const [slash] = overlappingSlashes;
  const commentEnd = commentEndAt(template, slash);

  if (
    !mariaDbReads.some(({ endsBeforeSql }) =>
      endsBeforeSql.includes(commentEnd)
    )
  )
    return Number.POSITIVE_INFINITY;

  return firstPlaceholderOf(
    readPastOverlap(template, sqlMode, slash, { exemptsAt }),
    readsDollarQuotedText
      ? [
          ...leftAsWritten,
          ...readPastOverlap(template, sqlMode, slash, {
            readsDollarQuotedText,
            exemptsAt,
          }).dollarQuotedTexts,
        ]
      : leftAsWritten
  );
};

/**
 * The server reading with only the comment ends it reads up to a hint that it ends, inside a comment that it runs, at a `*\/` that the package reads inside a `#` or `--` comment opened in that hint, when neither the package nor any of the server readings reads a `?` past that `*\/`. Format's refusal past a quote reads no further for that server: past such a `*\/`, format does not yet refuse a quote after an odd number of backslashes that a later `*\/*` or `/*\/` exposes, a case the README covers that is left to a later change, so the judge expects no refusal there and compares the parameters that format reads as in any other template. README, Executable comments: format throws for a placeholder after a line comment inside a hint that holds `*\/`, and with a value left over for one that a server that ends the hint there reads as SQL, so where any of them reads one the judge expects the refusal past the quote too.
 */
const withoutEndsPastLineCommentInHint = (
  serverRead,
  template,
  sqlMode,
  serverReads
) => {
  const hint = serverRead.skipped.find(
    (comment) =>
      comment.marker === '+' &&
      comment.isInRunningComment &&
      comment.isClosed &&
      endsInLineComment(template, comment, sqlMode)
  );

  if (hint === undefined) return serverRead;

  const isPastHint = (position) => position > hint.end;

  if (
    [...serverReads, readAsPackage(template, sqlMode)].some(({ positions }) =>
      positions.some(isPastHint)
    )
  )
    return serverRead;

  const before = (ends) => ends.filter((end) => end < hint.end);

  return {
    ...serverRead,
    commentEnds: before(serverRead.commentEnds),
    sqlCommentEnds: before(serverRead.sqlCommentEnds),
  };
};

/** The `?` that toPositional reads in the default mode past a quote that the declared mode reads inside a `/*M!` comment, when the default mode ends that comment at a `*\/` right before `*` and a placeholder comes before the quote in it, or null otherwise: from right after the last such placeholder as format reads from there, and again with the slashes at which a server ends a comment blanked, other than the `/` of that `*\/*`, which it reads as the start of a comment where the servers read SQL. */
const readFromLastPlaceholderBeforeQuote = (
  template,
  defaultMode,
  quote,
  { positions, overlappingSlashes }
) => {
  const comment = readAsPackage(
    template,
    defaultMode
  ).plainMariaDbComments.find((span) => isInside(quote, span));

  if (comment === undefined) return null;

  const before = positions.filter((position) =>
    isInside(position, { start: comment.start, end: quote })
  );

  if (before.length === 0) return null;

  const searchStart = before.at(-1) + 1;
  const slashes = overlappingSlashes.filter(
    (slash) => slash !== comment.end - 1
  );
  const options = { readsDollarQuotedText: true };

  return [
    ...readAsPackageFrom(template, defaultMode, searchStart, options),
    ...(slashes.length === 0
      ? []
      : readAsPackageFrom(
          blankCharactersAt(template, slashes),
          defaultMode,
          searchStart,
          options
        )),
  ];
};

/** Whether toPositional refuses, by the rule of README, Executable comments, a placeholder past a `*\/` that the package reads inside a string, quoted name, or line comment, as it checks that rule in the declared mode and, with noBackslashEscapes, in the default mode: where a version of a server family ends a comment at that `*\/` and a version of the same family reads a `?` past it, and a `?` follows the first `*\/` past the last placeholder that toPositional converts. */
const refusesPastHiddenEnd = (
  template,
  packageMode,
  readings,
  { positions }
) => {
  const searchStart = (positions.at(-1) ?? -1) + 1;
  const firstEnd = template.indexOf('*/', searchStart);

  if (firstEnd === -1 || !template.includes('?', firstEnd + 2)) return false;

  const modes = packageMode.noBackslashEscapes
    ? [packageMode, { ...packageMode, noBackslashEscapes: false }]
    : [packageMode];

  return modes.some((sqlMode) => {
    const { hiddenEnds } = readAsPackage(template, sqlMode);

    return families.some((family) => {
      const familyReadings = [
        ...readings,
        ...everyVersion,
        ...countedVersions,
      ].filter((reading) => reading.family === family);
      const commentEnds = new Set(
        familyReadings.flatMap(
          (reading) => readAsServer(template, sqlMode, reading).commentEnds
        )
      );

      return hiddenEnds.some(
        (end) =>
          commentEnds.has(end) &&
          familyReadings.some(
            (reading) =>
              readAsServer(template.slice(end + 2), sqlMode, reading).positions
                .length > 0
          )
      );
    });
  });
};

/** The last placeholder that toPositional converts from the position up to the quote, or null. */
const lastPlaceholderBefore = (template, packageMode, start, quote) =>
  readAsPackageFrom(template, packageMode, start, {
    readsDollarQuotedText: true,
  })
    .filter((position) => position < quote)
    .at(-1) ?? null;

/** Whether toPositional's check of the quote reaches a `?`, as it reads dollar-quoted text as SQL: in the declared mode from right after the quote, and in the default mode from right after the last placeholder that it converts from `start` up to the quote, or from `resume` when there is none. */
const quoteCheckReaches = (
  template,
  packageMode,
  quote,
  { start, resume = start }
) => {
  const lastPlaceholder = lastPlaceholderBefore(
    template,
    packageMode,
    start,
    quote
  );

  return (
    readAsPackageFrom(template, packageMode, quote + 1).length > 0 ||
    readAsPackageFrom(
      template,
      { ...packageMode, noBackslashEscapes: false },
      lastPlaceholder === null ? resume : lastPlaceholder + 1
    ).length > 0
  );
};

/**
 * Whether toPositional reads no `?` past the quote in one of two shapes that the README covers and that are left to a later change, where it reads the `/` of the `*\/*` that ends a `/*M!` comment holding the quote as the start of a comment and a server reads SQL, and does not refuse by the rule that refusesPastHiddenEnd checks either. When the default mode ends that comment there and the declared mode reads a placeholder before the quote in it: toPositional reads the declared mode, and the default mode as readFromLastPlaceholderBeforeQuote does, a server that reads the declared mode, which ends the comment at a `*\/` that a string hides from toPositional, reads none of the `?` that only the default mode reads from the start of the comment, and every `?` that toPositional reads past a `*\/` that it reads inside a string, quoted name, line comment, or dollar-quoted text is one that such a server reads too, since the README, in Executable comments and Where a comment ends, has toPositional throw for a placeholder that a server that ends a comment at such a `*\/` reads as SQL and for one that a server skips where it reads SQL. When the declared mode ends that comment there: neither the comment past the quote nor the default mode holds a `?` past it, and toPositional's check of the quote, from the start of the comment, reaches none, so that only the declared mode reads one, past that `*\/*`, in a query that holds no other `*\/*` or `/*\/` at which a server ends a comment, past which toPositional reads the declared mode as such a server does. The judge then expects no refusal past the quote and compares the parameters that toPositional reads as in any other template.
 */
const missesDeferredRefusal = (
  template,
  {
    packageMode,
    quote,
    inPackageMode,
    inDefaultMode,
    inMariaDbComment,
    fromLastPlaceholder,
  },
  readings,
  toPositional
) => {
  const isPastQuote = (position) => position > quote;

  if (refusesPastHiddenEnd(template, packageMode, readings, toPositional))
    return false;

  if (inMariaDbComment !== null)
    return (
      inPackageMode.overlappingSlashes.length === 0 &&
      ![...inMariaDbComment.placeholders, ...inDefaultMode.positions].some(
        isPastQuote
      ) &&
      !quoteCheckReaches(template, packageMode, quote, {
        start: inMariaDbComment.start + 1,
        resume: inMariaDbComment.start,
      })
    );

  if (
    fromLastPlaceholder === null ||
    [...inPackageMode.positions, ...fromLastPlaceholder].some(isPastQuote)
  )
    return false;

  const onlyFromStart = inDefaultMode.positions.filter(
    (position) =>
      isPastQuote(position) && !fromLastPlaceholder.includes(position)
  );
  const serverReads = [...readings, ...everyVersion, ...countedVersions].map(
    (reading) => readAsServer(template, packageMode, reading)
  );
  const isReadByServer = (position) =>
    serverReads.some(({ positions }) => positions.includes(position));
  const firstHiddenEnd = Math.min(...inPackageMode.hiddenEnds);

  return (
    !onlyFromStart.some(isReadByServer) &&
    inPackageMode.positions.every(
      (position) => position < firstHiddenEnd || isReadByServer(position)
    )
  );
};

/** The plain `/*M!` comment of the package's reading that holds the position, with the `?` that a MariaDB that runs it reads in it, or null when none holds it. */
const plainMariaDbCommentAt = (template, sqlMode, position) =>
  readAsPackage(template, sqlMode).plainMariaDbComments.find((comment) =>
    isInside(position, comment)
  ) ?? null;

/** The first quote that a string the package reads, with dollar-quoted text, holds after an odd number of backslashes from the position on, or Infinity. */
const firstQuoteFrom = (template, sqlMode, start) => {
  const { ambiguousQuote, mariaDbAmbiguousQuote } = readAsPackage(
    template.slice(start),
    sqlMode,
    { readsDollarQuotedText: true }
  );

  return Math.min(ambiguousQuote, mariaDbAmbiguousQuote) + start;
};

/**
 * The first `?` that follows, in either SQL mode, the first quote that a string the reader reads holds after an odd number of backslashes, inside a `/*M!` comment that it reads as plain too, or Infinity. Where toPositional misses that refusal in a plain `/*M!` comment, the next such quote that it reads past that comment counts instead, and where its check of that next quote reaches a `?`, the refusal past the first quote counts as well. README, SQL mode and toPositional: under noBackslashEscapes, format and toPositional throw for such a quote when a placeholder follows it in either mode, including past a `*\/*` or `/*\/` at which a server ends a comment, and Executable comments: a current or later MariaDB may run a `/*M!` comment that every server ends right before `*`, so the `?` after the quote that such a MariaDB reads in it follow it too. Each mode is read past every one at which a server of the batch ends a comment in that same mode, not only those that the package's reader of executable comments finds, since a server reads its own strings up to the comment ends it reads. For format, also past those at which the package's own reader ends a comment, in each version it reads.
 */
const firstPlaceholderPastQuote = (
  template,
  packageMode,
  { serverMode, servers, readings, toPositional },
  reader
) => {
  if (!backslashQuote.test(template)) return Number.POSITIVE_INFINITY;

  const readsDollarQuotedText = reader === 'toPositional';
  const readInMode = (sqlMode) => {
    const serversInMode =
      sqlMode.noBackslashEscapes === serverMode.noBackslashEscapes
        ? servers
        : readings.map((reading) => readAsServer(template, sqlMode, reading));
    const serverReads = readsDollarQuotedText
      ? serversInMode
      : [
          ...serversInMode,
          ...everyVersion.map((reading) =>
            readAsServer(template, sqlMode, reading)
          ),
        ];
    const overlaps = readsDollarQuotedText
      ? serverReads
      : serverReads.map((serverRead) =>
          withoutEndsPastLineCommentInHint(
            serverRead,
            template,
            sqlMode,
            serverReads
          )
        );

    return readAcrossOverlaps(
      template,
      sqlMode,
      readAsPackage(template, sqlMode, { overlaps }).overlappingSlashes,
      { readsDollarQuotedText }
    );
  };
  const inPackageMode = readInMode(packageMode);
  const firstQuote = Math.min(
    inPackageMode.ambiguousQuote,
    inPackageMode.mariaDbAmbiguousQuote
  );

  if (firstQuote === Number.POSITIVE_INFINITY) return firstQuote;

  const defaultMode = { ...packageMode, noBackslashEscapes: false };
  const inDefaultMode = readInMode(defaultMode);
  const refusalAt = (quote) => {
    if (quote === Number.POSITIVE_INFINITY) return quote;

    const quoteContext = {
      packageMode,
      quote,
      inPackageMode,
      inDefaultMode,
      inMariaDbComment: plainMariaDbCommentAt(template, packageMode, quote),
      fromLastPlaceholder: readsDollarQuotedText
        ? readFromLastPlaceholderBeforeQuote(template, defaultMode, quote, {
            positions: inPackageMode.positions,
            overlappingSlashes: inDefaultMode.overlappingSlashes,
          })
        : null,
    };
    const { inMariaDbComment } = quoteContext;
    const refusal = Math.min(
      ...[
        ...inPackageMode.positions,
        ...(inMariaDbComment?.placeholders ?? []),
        ...inDefaultMode.positions,
        ...(quoteContext.fromLastPlaceholder ?? []),
      ].filter((position) => position > quote)
    );

    if (!(
      readsDollarQuotedText &&
      missesDeferredRefusal(template, quoteContext, readings, toPositional)
    ))
      return refusal;
    if (inMariaDbComment === null) return Number.POSITIVE_INFINITY;

    const nextQuote = firstQuoteFrom(
      template,
      packageMode,
      inMariaDbComment.end
    );

    if (nextQuote === Number.POSITIVE_INFINITY) return nextQuote;

    return quoteCheckReaches(template, packageMode, nextQuote, {
      start: inMariaDbComment.end,
    })
      ? refusal
      : refusalAt(nextQuote);
  };

  return refusalAt(firstQuote);
};

/** The first quote that a string format reads holds after an odd number of backslashes, where format reads on without the slashes of the overlaps blanked, or Infinity. README, SQL mode: with noBackslashEscapes, format throws where a quote follows an odd number of backslashes, and past a `*\/*` or `/*\/` at which a server ends a comment that format reads on, only when a placeholder follows it in either mode. */
const quoteReadByFormat = (
  packageMode,
  { ambiguousQuote, mariaDbAmbiguousQuote }
) =>
  packageMode.noBackslashEscapes
    ? Math.min(ambiguousQuote, mariaDbAmbiguousQuote)
    : Number.POSITIVE_INFINITY;

/** The first `?` that the reader reads past a `*\/` that the package reads inside a string, quoted name, or line comment and at which a server, in the package's mode, ends a hint or a comment that it skips, cited on readAsServer, or Infinity. README, Executable comments: format throws when a `*\/` in a string, identifier, or line comment inside an executable comment or hint could end that comment somewhere else and a placeholder follows it, and toPositional throws for a placeholder that servers read differently. */
const firstPlaceholderPastHiddenEnd = (
  hiddenEnds,
  serverReads,
  { positions }
) => {
  const commentEnds = new Set(
    serverReads.flatMap((serverRead) => serverRead.commentEnds)
  );
  const hiddenEnd = Math.min(
    ...hiddenEnds.filter((end) => commentEnds.has(end))
  );

  return (
    positions.find((position) => position > hiddenEnd) ??
    Number.POSITIVE_INFINITY
  );
};

/**
 * The first `?` that toPositional reads past a `$` at which it stops reading, or Infinity: as format reads from the end of the text that starts there, or from the position after a `$` at which servers may disagree on whether text starts, and as format reads from the `$` on, past that end, each in the SQL mode of the reading that stopped there. README, Dollar-quoted text: toPositional throws the same TypeError as format for a placeholder after text or a `$` that servers read differently, in the query and past the `*\/*` and `/*\/` at which a server ends a comment, and toPositional: with noBackslashEscapes, in either mode.
 */
const firstPlaceholderPastStop = (stops) => {
  let first = Number.POSITIVE_INFINITY;

  for (const { sql, sqlMode, stop, stopEnd } of stops) {
    if (stop === Number.POSITIVE_INFINITY) continue;

    const pastText = readAsPackageFrom(sql, sqlMode, stop).find(
      (position) => position >= stopEnd
    );

    first = Math.min(
      first,
      readAsPackageFrom(sql, sqlMode, stopEnd)[0] ?? Number.POSITIVE_INFINITY,
      pastText ?? Number.POSITIVE_INFINITY
    );

    if (sqlMode.noBackslashEscapes)
      first = Math.min(
        first,
        readAsPackageFrom(
          sql,
          { ...sqlMode, noBackslashEscapes: false },
          stopEnd
        )[0] ?? Number.POSITIVE_INFINITY
      );
  }

  return first;
};

/**
 * The stops of toPositional's readings: of each reading in the declared mode, and with noBackslashEscapes, once its reading of the query meets a quote that a string holds after an odd number of backslashes, of its reading of the query in the default mode, which reads that quote as escaped. README, toPositional: with noBackslashEscapes, such a quote throws only when a placeholder follows it in either mode, and Dollar-quoted text: toPositional throws for a placeholder after text or a `$` that servers read differently.
 */
const stopsOf = (template, packageMode, { stops }) => {
  const declared = stops.map((reading) => ({
    ...reading,
    sqlMode: packageMode,
  }));
  const [query] = stops;

  if (
    !packageMode.noBackslashEscapes ||
    Math.min(query.ambiguousQuote, query.mariaDbAmbiguousQuote) ===
      Number.POSITIVE_INFINITY
  )
    return declared;

  const defaultMode = { ...packageMode, noBackslashEscapes: false };

  return [
    ...declared,
    {
      sql: template,
      sqlMode: defaultMode,
      ...readAsPackage(template, defaultMode, { readsDollarQuotedText: true }),
    },
  ];
};

/** The `?` that toPositional leaves as written inside its dollar-quoted text and that a server would read as a parameter where it reads SQL. */
const leftInDollarQuotedText = (template, { positions, dollarQuotedTexts }) => {
  const left = [];

  for (const { start, end } of dollarQuotedTexts)
    for (
      let position = template.indexOf('?', start);
      position !== -1 && position < end;
      position = template.indexOf('?', position + 1)
    )
      if (!positions.includes(position) && isParameterAt(template, position))
        left.push(position);

  return left;
};

/**
 * The later of the first placeholder that toPositional converts where a version of a server family skips it and the first `?` that toPositional leaves as written inside its dollar-quoted text where a version of the same family reads it, or Infinity. README, Executable comments: no server reads a parameter inside an optimizer hint, or an executable comment that it skips, so toPositional throws for such a placeholder when some version of a server may skip it and some version of the same server may read a `?` that toPositional leaves as written, as inside dollar-quoted text. Each version reads in the package's mode, and skips a placeholder only in a hint or comment that it ends, since a server rejects one that does not, cited on readAsServer.
 */
const firstSkippedPlaceholder = (
  template,
  packageMode,
  readings,
  toPositional
) => {
  const left = leftInDollarQuotedText(template, toPositional);

  if (left.length === 0 || toPositional.positions.length === 0)
    return Number.POSITIVE_INFINITY;

  let first = Number.POSITIVE_INFINITY;

  for (const family of families) {
    const reads = [...readings, ...countedVersions]
      .filter((reading) => reading.family === family)
      .map((reading) => readAsServer(template, packageMode, reading));
    const read = left.find((position) =>
      reads.some(({ positions }) => positions.includes(position))
    );

    if (read === undefined) continue;

    const skipped = toPositional.positions.find((position) =>
      reads.some(({ skipped: comments }) =>
        comments.some(
          (comment) => comment.isClosed && isInside(position, comment)
        )
      )
    );

    if (skipped !== undefined) first = Math.min(first, Math.max(read, skipped));
  }

  return first;
};

/**
 * Whether a hint or a `/*!` comment that every MariaDB skips, opening at the position, holds no refusal of a `/*M!` comment. README, Executable comments: no server runs such a `/*M!`, unless a comment ends at the `*` right before that hint or comment, and with noBackslashEscapes one that opens right after `*` past a quote after an odd number of backslashes does not count either.
 */
const exemptionOf = (template, packageMode, servers) => {
  const endingStars = new Set(
    servers.flatMap(({ commentEnds }) => commentEnds)
  );
  const quote = packageMode.noBackslashEscapes
    ? firstQuoteAfterOddBackslashes(template)
    : Number.POSITIVE_INFINITY;

  return (position) =>
    template[position - 1] !== '*' ||
    (!endingStars.has(position - 1) && position < quote);
};

/**
 * Reads the template as every server and as the package do, once for every server and both readers. Returns each server's reading, the README's readings of format and toPositional, the first `?` for which the README says each reader refuses the template, where the README stops vouching that the package reads as servers do past an overlap, the `?` that format reads from a position on, and whether the package reads backslash escapes otherwise than the servers.
 */
export const readTemplate = (
  template,
  { packageMode, serverMode, readings }
) => {
  const servers = readings.map((reading) =>
    readAsServer(template, serverMode, reading)
  );
  const versions = everyVersion.map((reading) =>
    readAsServer(template, serverMode, reading)
  );
  const exemptsAt = exemptionOf(template, packageMode, servers);
  const format = readAsPackage(template, packageMode, { exemptsAt });
  const { overlappingSlashes } = readAsPackage(template, packageMode, {
    overlaps: [...servers, ...versions],
  });
  const toPositional = readAsToPositional(
    template,
    packageMode,
    overlappingSlashes
  );
  const refusalPastQuote = (reader) =>
    packageMode.noBackslashEscapes
      ? firstPlaceholderPastQuote(
          template,
          packageMode,
          { serverMode, servers, readings, toPositional },
          reader
        )
      : Number.POSITIVE_INFINITY;
  const refusalContext = {
    format,
    toPositional,
    overlappingSlashes,
    mariaDbReads: [
      ...servers.filter((_, server) => readings[server].family === 'MariaDB'),
      ...versions.filter(
        (_, version) => everyVersion[version].family === 'MariaDB'
      ),
    ],
    exemptsAt,
  };
  const readsInServerMode =
    Boolean(packageMode.noBackslashEscapes) === serverMode.noBackslashEscapes &&
    Boolean(packageMode.ansiQuotes) === serverMode.ansiQuotes;
  const serversInPackageMode = readsInServerMode
    ? [...servers, ...versions]
    : [...readings, ...everyVersion].map((reading) =>
        readAsServer(template, packageMode, reading)
      );
  const refusalPastHiddenEnd = (reader) =>
    firstPlaceholderPastHiddenEnd(
      format.hiddenEnds,
      serversInPackageMode,
      reader
    );
  const readFrom = new Map();

  return {
    servers,
    format,
    toPositional,
    refusals: {
      format: Math.min(
        refusalOf(template, packageMode, refusalContext, 'format'),
        quoteReadByFormat(packageMode, format),
        refusalPastQuote('format'),
        refusalPastHiddenEnd(format)
      ),
      toPositional: Math.min(
        refusalOf(template, packageMode, refusalContext, 'toPositional'),
        refusalPastQuote('toPositional'),
        firstPlaceholderPastStop(stopsOf(template, packageMode, toPositional)),
        firstSkippedPlaceholder(template, packageMode, readings, toPositional),
        refusalPastHiddenEnd(toPositional)
      ),
    },
    limit: overlapLimit(template, servers, [format, toPositional]),
    readByFormatFrom: (start) => {
      if (!readFrom.has(start))
        readFrom.set(
          start,
          new Set(readAsPackageFrom(template, packageMode, start))
        );

      return readFrom.get(start);
    },
    readsBackslashesOtherwise:
      packageMode.noBackslashEscapes && !serverMode.noBackslashEscapes,
  };
};

/** Where the server ends a hint or an executable comment that it skips, or nests a comment in it, inside dollar-quoted text of the reader that opens in it, each with where the server reads SQL again past that comment. */
const delimitersOf = (serverRead, { dollarQuotedTexts }) => {
  const comments = serverRead.skipped.filter(({ isClosed }) => isClosed);
  const delimiters = [];

  for (const text of dollarQuotedTexts)
    for (const comment of comments) {
      if (!isInside(text.start, comment)) continue;

      for (const delimiter of [
        comment.end - 2,
        ...serverRead.nestedOpeners.filter((opener) =>
          isInside(opener, comment)
        ),
      ])
        if (isInside(delimiter, text))
          delimiters.push({ delimiter, resume: comment.end });
    }

  return delimiters;
};

/**
 * Names the kind of difference between the positions where a reader of the package read parameters and those where a server read them, or tells why no rule explains it.
 *
 * The judge's reading of the server must give the server's count, the README must not say that the reader refuses the template, and the README's reading of the reader must give the positions it read, each up to where the README stops vouching for them. Then each `?` that one side reads and the other does not must sit where a rule puts it.
 */
export const explain = (read, { reader, server }, observed, serverCount) => {
  const serverRead = read.servers[server];
  const packageRead = read[reader];

  if (serverRead.positions.length !== serverCount)
    return { kind: 'unexplained', reason: 'server' };
  if (read.refusals[reader] < read.limit)
    return { kind: 'unexplained', reason: 'refusal' };

  const vouched = (positions) =>
    positions.filter((position) => position < read.limit);

  if (!sameList(vouched(observed), vouched(packageRead.positions)))
    return { kind: 'unexplained', reason: 'package' };

  const readByPackage = new Set(observed);
  const readByServer = new Set(serverRead.positions);
  const isInText = (position) =>
    packageRead.dollarQuotedTexts.some((span) => isInside(position, span));
  const delimitersInText = delimitersOf(serverRead, packageRead);
  const packageQuote = read.readsBackslashesOtherwise
    ? Math.min(packageRead.ambiguousQuote, packageRead.mariaDbAmbiguousQuote)
    : Number.POSITIVE_INFINITY;
  const serverQuote = read.readsBackslashesOtherwise
    ? serverRead.ambiguousQuote
    : Number.POSITIVE_INFINITY;
  // README, Dollar-quoted text: toPositional throws for a placeholder past a `$` that servers read differently, whatever quote a server reads before that placeholder
  const isPastQuote = (position) =>
    position > packageQuote ||
    (position > serverQuote && serverQuote < packageRead.stop);
  const limitFor = (position) => {
    if (position > read.limit) return 'past a second overlap or a hidden end';
    if (isPastQuote(position))
      return 'past a quote the SQL modes read differently';

    return null;
  };
  const ruleForPackageOnly = (position) =>
    serverRead.skipped.some((span) => isInside(position, span))
      ? 'in skipped comments'
      : limitFor(position);
  const ruleForServerOnly = (position) => {
    const past = delimitersInText.filter(
      ({ delimiter }) => delimiter < position
    );

    if (past.length > 0)
      return past.some(({ resume }) =>
        read.readByFormatFrom(resume).has(position)
      )
        ? limitFor(position)
        : 'past a delimiter in dollar-quoted text';
    if (isInText(position)) return 'in dollar-quoted text';

    return limitFor(position);
  };
  const kinds = new Set([
    ...observed
      .filter((position) => !readByServer.has(position))
      .map(ruleForPackageOnly),
    ...serverRead.positions
      .filter((position) => !readByPackage.has(position))
      .map(ruleForServerOnly),
  ]);

  if (kinds.size === 0) return { kind: 'agreed' };
  if (kinds.has(null)) return { kind: 'unexplained', reason: 'rule' };

  return { kind: explanations.find(({ kind }) => kinds.has(kind)).kind };
};
