import {
  isInside,
  isSkippedByEveryMariaDb,
  overlapLimit,
  readAsPackage,
  readAsServer,
  readAsToPositional,
  serverReading,
} from './readings.js';

/** The kinds of difference between the parameters the package and a server read that a rule of the README explains, each with the section and the rule, from the most specific to the least: a difference that needs several rules counts under the first. */
export const explanations = [
  {
    kind: 'past a second overlap',
    rule: 'Where a comment ends: past a second `*/*` or `/*/`, both may read the placeholders otherwise than the servers',
  },
  {
    kind: 'past a quote the SQL modes read differently',
    rule: 'SQL mode: a string written in the query itself reads differently in each mode when it holds a backslash',
  },
  {
    kind: 'past a delimiter in dollar-quoted text',
    rule: 'Dollar-quoted text: a `*/` in such text ends the comment for a server that does not read the text, and a `/*` nests one in a versioned comment that it skips, so toPositional throws for a placeholder past it that both that server and format read',
  },
  {
    kind: 'in dollar-quoted text',
    rule: 'Dollar-quoted text: toPositional leaves the placeholders inside dollar-quoted text as written',
  },
  {
    kind: 'in skipped comments',
    rule: 'Executable comments: the placeholders of executable comments and optimizer hints are replaced, and a server may still skip an executable comment as a plain comment',
  },
];

// The README's toPositional reads past an overlap as any server that ends a comment there does, so the overlaps also take a version of each family older and one newer than every versioned comment
const everyVersion = [
  serverReading('MySQL', 0),
  serverReading('MySQL', 999_999),
  serverReading('MariaDB', 0),
  serverReading('MariaDB', 999_999),
];

/** The first quote right after an odd number of backslashes, which ends a string in one SQL mode and not in the other, or Infinity. */
const quoteAfterOddBackslashes = (sql, { ansiQuotes }) => {
  for (let position = 1; position < sql.length; position++) {
    const character = sql[position];

    if (character !== "'" && (character !== '"' || ansiQuotes)) continue;

    let backslashes = 0;

    while (sql[position - 1 - backslashes] === '\\') backslashes++;

    if (backslashes % 2 === 1) return position;
  }

  return Number.POSITIVE_INFINITY;
};

const sameList = (left, right) =>
  left.length === right.length &&
  left.every((value, index) => value === right[index]);

/** The first `?` that a plain `/*M!` comment of the list holds, other than inside a comment that every MariaDB skips, or Infinity. */
const firstPlaceholderOf = (plainMariaDbComments, skippedByMariaDb) => {
  for (const { start, placeholders } of plainMariaDbComments)
    if (
      placeholders.length > 0 &&
      !skippedByMariaDb.some((span) => isInside(start, span))
    )
      return placeholders[0];

  return Number.POSITIVE_INFINITY;
};

/**
 * The first `?` for which the README says each reader refuses the template, or Infinity. README, Executable comments: toPositional throws for a placeholder inside a `/*M! *\/` that every server ends right before `*`, and format does when a value is left over, since a current or later MariaDB may run that comment, unless it sits inside a `/*!NNNNN *\/` from 50700 to 99999, other than 99997, that every MariaDB skips. Past a `*\/*` or `/*\/` at which a server ends a comment, where toPositional reads as a server that reads SQL there, such a comment counts only where a MariaDB of the judge reads its opener.
 */
const refusalsOf = (format, toPositional, mariaDbReads) => {
  const skippedByMariaDb = mariaDbReads.flatMap(({ skipped }) =>
    skipped.filter(isSkippedByEveryMariaDb)
  );
  const mariaDbOpeners = new Set(
    mariaDbReads.flatMap(({ openers }) => openers)
  );

  return {
    format: firstPlaceholderOf(format.plainMariaDbComments, skippedByMariaDb),
    toPositional: Math.min(
      firstPlaceholderOf(toPositional.plainMariaDbComments, skippedByMariaDb),
      firstPlaceholderOf(
        toPositional.plainMariaDbCommentsPastOverlaps.filter(({ start }) =>
          mariaDbOpeners.has(start)
        ),
        skippedByMariaDb
      )
    ),
  };
};

/**
 * Reads the template as every server and as the package do, once for every server and both readers. Returns each server's reading, the README's readings of format and toPositional, the first `?` for which the README says each refuses the template, where the README stops vouching that the package reads as servers do past an overlap, and, when the package reads backslash escapes otherwise than the servers, the first quote the two modes read differently.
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
  const overlaps = {
    commentEnds: new Set(
      [...servers, ...versions].flatMap(({ commentEnds }) => commentEnds)
    ),
    sqlCommentEnds: new Set(
      [...servers, ...versions].flatMap(({ sqlCommentEnds }) => sqlCommentEnds)
    ),
  };
  const format = readAsPackage(template, packageMode);
  const { overlappingSlashes } = readAsPackage(template, packageMode, {
    overlaps,
  });
  const toPositional = readAsToPositional(
    template,
    packageMode,
    overlappingSlashes
  );

  return {
    servers,
    format,
    toPositional,
    refusals: refusalsOf(
      format,
      toPositional,
      servers.filter((_, server) => readings[server].family === 'MariaDB')
    ),
    limit: overlapLimit(template, servers, [format, toPositional]),
    ambiguousQuote:
      packageMode.noBackslashEscapes && !serverMode.noBackslashEscapes
        ? quoteAfterOddBackslashes(template, packageMode)
        : Number.POSITIVE_INFINITY,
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
  const limitFor = (position) => {
    if (position > read.limit) return 'past a second overlap';
    if (position > read.ambiguousQuote)
      return 'past a quote the SQL modes read differently';

    return null;
  };
  const ruleForPackageOnly = (position) =>
    serverRead.skipped.some((span) => isInside(position, span))
      ? 'in skipped comments'
      : limitFor(position);
  const ruleForServerOnly = (position) => {
    if (packageRead.dollarQuotedTexts.some((span) => isInside(position, span)))
      return 'in dollar-quoted text';
    if (
      !read.format.positions.includes(position) &&
      [...serverRead.commentEnds, ...serverRead.nestedOpeners].some(
        (delimiter) =>
          delimiter < position &&
          packageRead.dollarQuotedTexts.some((span) =>
            isInside(delimiter, span)
          )
      )
    )
      return 'past a delimiter in dollar-quoted text';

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
