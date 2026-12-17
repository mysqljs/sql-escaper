import {
  commentEndAt,
  isInside,
  overlapLimit,
  readAcrossOverlaps,
  readAsPackage,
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
    rule: 'Dollar-quoted text: inside an optimizer hint, or an executable comment that a server may skip, a `*/` in such text ends the comment for a server that does not read the text, and a `/*` nests one in a versioned comment that it skips, so toPositional throws for a placeholder past it that both that server and format read',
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
  { format, toPositional, overlappingSlashes, mariaDbReads },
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
    readPastOverlap(template, sqlMode, slash),
    readsDollarQuotedText
      ? [
          ...leftAsWritten,
          ...readPastOverlap(template, sqlMode, slash, {
            readsDollarQuotedText,
          }).dollarQuotedTexts,
        ]
      : leftAsWritten
  );
};

/**
 * The first `?` that follows, in either SQL mode, the first quote that a string the reader reads holds after an odd number of backslashes, or Infinity. README, SQL mode and toPositional: under noBackslashEscapes, format and toPositional throw for such a quote when a placeholder follows it in either mode, including past a `*\/*` or `/*\/` at which a server ends a comment. Each mode is read past every one at which a server of the batch ends a comment, not only those that the package's reader of executable comments finds.
 */
const firstPlaceholderPastQuote = (template, packageMode, servers, options) => {
  if (!backslashQuote.test(template)) return Number.POSITIVE_INFINITY;

  const readInMode = (sqlMode) =>
    readAcrossOverlaps(
      template,
      sqlMode,
      readAsPackage(template, sqlMode, {
        overlaps: servers,
        followsEveryReading: true,
      }).overlappingSlashes,
      options
    );
  const inPackageMode = readInMode(packageMode);
  const quote = inPackageMode.ambiguousQuote;

  if (quote === Number.POSITIVE_INFINITY) return quote;

  const following = [
    ...inPackageMode.positions,
    ...readInMode({ ...packageMode, noBackslashEscapes: false }).positions,
  ].filter((position) => position > quote);

  return Math.min(...following);
};

/**
 * Reads the template as every server and as the package do, once for every server and both readers. Returns each server's reading, the README's readings of format and toPositional, the first `?` for which the README says each reader refuses the template, where the README stops vouching that the package reads as servers do past an overlap, the spans of the hints and executable comments that a server of some version skips, the `?` that format reads, also as a server that reads SQL past each overlap does, and whether the package reads backslash escapes otherwise than the servers.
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
  const format = readAsPackage(template, packageMode);
  const { overlappingSlashes } = readAsPackage(template, packageMode, {
    overlaps: [...servers, ...versions],
  });
  const toPositional = readAsToPositional(
    template,
    packageMode,
    overlappingSlashes
  );
  const formatAcrossOverlaps = readAcrossOverlaps(
    template,
    packageMode,
    overlappingSlashes
  );
  const refusalPastQuote = (options) =>
    packageMode.noBackslashEscapes
      ? firstPlaceholderPastQuote(template, packageMode, servers, options)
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
  };

  return {
    servers,
    format,
    toPositional,
    refusals: {
      format: Math.min(
        refusalOf(template, packageMode, refusalContext, 'format'),
        refusalPastQuote({})
      ),
      toPositional: Math.min(
        refusalOf(template, packageMode, refusalContext, 'toPositional'),
        refusalPastQuote({ readsDollarQuotedText: true })
      ),
    },
    limit: overlapLimit(template, servers, [format, toPositional]),
    skippable: [...servers, ...versions].flatMap(({ skipped }) => skipped),
    readByFormatAcrossOverlaps: new Set(formatAcrossOverlaps.positions),
    readsBackslashesOtherwise:
      packageMode.noBackslashEscapes && !serverMode.noBackslashEscapes,
  };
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
  const delimitersInText = [
    ...serverRead.commentEnds,
    ...serverRead.nestedOpeners,
  ].filter((delimiter) =>
    packageRead.dollarQuotedTexts.some(
      (text) =>
        isInside(delimiter, text) &&
        read.skippable.some(
          (comment) =>
            isInside(text.start, comment) && isInside(delimiter, comment)
        )
    )
  );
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
    if (delimitersInText.some((delimiter) => delimiter < position))
      return read.readByFormatAcrossOverlaps.has(position)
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
